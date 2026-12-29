import { GoogleGenAI } from '@google/genai';
import { 
  OutreachCampaign, 
  OutreachStep, 
  OutreachQueueItem, 
  OutreachMessage, 
  OutreachReply, 
  OutreachEvent, 
  ReplyClassification,
  QueueItemStatus,
  CampaignStatus
} from '../types/outreach';
import { Lead } from '../types';
import {
  isLeadArchivedOrDeleted,
  hasUsableLeadEmail,
  resolveLeadEmailStatus,
} from '../lib/leadEmailFilter';
import { 
  renderPersonalizedCopy, 
  hasUnresolvedRequiredPlaceholders,
  SenderProfileContext
} from '../lib/outreachPersonalization';
import { evaluateRecipientMatch } from '../lib/recipientValidation';

export interface OutreachWorkerContext {
  getCampaignById: (campaignId: string, orgId: string) => Promise<OutreachCampaign | null>;
  getStepsByCampaign: (campaignId: string, orgId: string) => Promise<OutreachStep[]>;
  getLeadById: (leadId: string, orgId: string) => Promise<Lead | null>;
  getQueueItemsToProcess: (limit?: number) => Promise<OutreachQueueItem[]>;
  claimQueueItem: (id: string, orgId: string, staleTimeoutMs?: number) => Promise<OutreachQueueItem | null>;
  updateQueueItem: (id: string, updates: Partial<OutreachQueueItem>, orgId: string) => Promise<boolean>;
  saveMessage: (msg: OutreachMessage) => Promise<void>;
  saveReply: (reply: OutreachReply) => Promise<void>;
  cancelPendingQueueItemsForLead: (leadId: string, campaignId: string, orgId: string, reason: string) => Promise<number>;
  logEvent: (event: OutreachEvent) => Promise<void>;
  getGmailAccount: (orgId: string, userId?: string, senderEmail?: string) => Promise<any>;
  getSenderProfile?: (orgId: string, userId?: string) => Promise<SenderProfileContext | null>;
  sendGmailMessage: (
    account: any, 
    recipientEmail: string, 
    subject: string, 
    body: string, 
    options?: { senderDisplayName?: string }
  ) => Promise<{ providerMessageId: string; threadId: string }>;
  sendOwnerNotificationEmail: (ownerEmail: string, subject: string, htmlBody: string) => Promise<boolean>;
  saveInAppNotification: (orgId: string, title: string, message: string, meta?: any) => Promise<void>;
  updateLeadStatus?: (leadId: string, status: string, orgId: string) => Promise<boolean>;
  updateCampaignStatus?: (campaignId: string, status: CampaignStatus, orgId: string, executionError?: string) => Promise<boolean>;
  getQueueItemsForCampaign?: (campaignId: string, orgId: string) => Promise<OutreachQueueItem[]>;
}

export class OutreachWorker {
  public context: OutreachWorkerContext;
  private aiClient: GoogleGenAI | null = null;

  constructor(context: OutreachWorkerContext) {
    this.context = context;
    if (process.env.GEMINI_API_KEY) {
      this.aiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    }
  }

  public setContext(context: OutreachWorkerContext): void {
    this.context = context;
  }

  /**
   * Safely substitute personalization variables in outreach template
   */
  public substituteVariables(template: string, lead: Lead, sender?: SenderProfileContext): string {
    return renderPersonalizedCopy(template, lead, { sender }).text;
  }

  /**
   * Reconciles authoritative campaign lifecycle status based on queue items
   */
  public async reconcileCampaignLifecycleStatus(campaignId: string, orgId: string): Promise<CampaignStatus | null> {
    if (!this.context.getQueueItemsForCampaign || !this.context.updateCampaignStatus) {
      return null;
    }

    try {
      const campaign = await this.context.getCampaignById(campaignId, orgId);
      if (!campaign || campaign.deletedAt || (campaign as any).deleted_at || (campaign.status as string) === 'DELETED') {
        return null;
      }

      // Do not alter manual user pauses or cancelled status unless resumed
      if (campaign.status === 'PAUSED' || campaign.status === 'CANCELLED') {
        return campaign.status;
      }

      const items = await this.context.getQueueItemsForCampaign(campaignId, orgId);
      if (!items || items.length === 0) return campaign.status;

      const queuedCount = items.filter(i => i.status === 'QUEUED').length;
      const processingCount = items.filter(i => i.status === 'PROCESSING').length;
      const waitingCount = items.filter(i => i.status === 'WAITING').length;
      const sentCount = items.filter(i => i.status === 'SENT').length;
      const failedCount = items.filter(i => i.status === 'FAILED').length;
      const cancelledCount = items.filter(i => i.status === 'CANCELLED').length;

      let newStatus: CampaignStatus = campaign.status;

      if (queuedCount > 0 || processingCount > 0) {
        newStatus = 'PROCESSING';
      } else if (waitingCount > 0) {
        newStatus = sentCount > 0 ? 'ACTIVE' : 'SCHEDULED';
      } else {
        // No items queued, processing, or waiting
        if (sentCount > 0 && failedCount === 0) {
          newStatus = 'SENT';
        } else if (sentCount > 0 && (failedCount > 0 || cancelledCount > 0)) {
          newStatus = 'PARTIALLY_SENT';
        } else if (sentCount === 0 && failedCount > 0) {
          newStatus = 'FAILED';
        } else if (sentCount === 0 && cancelledCount > 0) {
          newStatus = 'CANCELLED';
        } else {
          newStatus = 'COMPLETED';
        }
      }

      if (newStatus !== campaign.status) {
        await this.context.updateCampaignStatus(campaignId, newStatus, orgId);
      }

      return newStatus;
    } catch (err) {
      console.warn(`[OUTREACH WORKER RECONCILE ERROR] Campaign ${campaignId}:`, err);
      return null;
    }
  }

  /**
   * Process pending items in the durable outreach queue
   */
  public async processQueue(batchLimit: number = 20): Promise<{ processed: number; sent: number; failed: number; cancelled: number }> {
    let processed = 0;
    let sent = 0;
    let failed = 0;
    let cancelled = 0;
    const affectedCampaigns = new Set<string>();
    const orgByCampaign = new Map<string, string>();

    try {
      const pendingItems = await this.context.getQueueItemsToProcess(batchLimit);
      if (!pendingItems || pendingItems.length === 0) {
        return { processed: 0, sent: 0, failed: 0, cancelled: 0 };
      }

      for (const item of pendingItems) {
        // 1. Atomically claim queue item
        const claimed = await this.context.claimQueueItem(item.id, item.organizationId, 180000); // 3 min lock
        if (!claimed) continue;

        processed++;
        affectedCampaigns.add(claimed.campaignId);
        orgByCampaign.set(claimed.campaignId, claimed.organizationId);

        // 2. Verify campaign status (strictly ignore and cancel items for deleted campaigns)
        const campaign = await this.context.getCampaignById(claimed.campaignId, claimed.organizationId);
        if (!campaign || campaign.deletedAt || (campaign as any).deleted_at || (campaign.status as string) === 'DELETED') {
          await this.context.updateQueueItem(
            claimed.id,
            {
              status: 'CANCELLED',
              lockedAt: undefined,
              error: campaign ? 'Campaign was deleted' : 'Campaign not found'
            },
            claimed.organizationId
          );
          cancelled++;
          continue;
        }

        // Handle paused or cancelled campaigns
        if (campaign.status === 'PAUSED') {
          // Keep item waiting, unclaim lock
          await this.context.updateQueueItem(claimed.id, { status: 'WAITING', lockedAt: undefined }, claimed.organizationId);
          continue;
        }

        if (campaign.status === 'CANCELLED' || campaign.status === 'STOPPED') {
          await this.context.updateQueueItem(claimed.id, { status: 'CANCELLED', lockedAt: undefined, error: `Campaign is ${campaign.status}` }, claimed.organizationId);
          cancelled++;
          continue;
        }

        // If campaign is SCHEDULED and its scheduled time has arrived, activate/mark PROCESSING
        if (campaign.status === 'SCHEDULED') {
          const campSchedTime = campaign.scheduledAt ? new Date(campaign.scheduledAt).getTime() : 0;
          const itemSchedTime = new Date(claimed.scheduledAt).getTime();
          const targetTime = campSchedTime || itemSchedTime;
          if (targetTime > Date.now()) {
            // Not yet time, unlock and keep in queue
            await this.context.updateQueueItem(claimed.id, { status: 'WAITING', lockedAt: undefined }, claimed.organizationId);
            continue;
          }
          // Scheduled time has arrived! Transition campaign to PROCESSING
          if (this.context.updateCampaignStatus) {
            await this.context.updateCampaignStatus(campaign.id, 'PROCESSING', claimed.organizationId);
          }
        }

        // 3. Verify lead eligibility & tenant isolation
        const lead = await this.context.getLeadById(claimed.leadId, claimed.organizationId);
        if (!lead || lead.organizationId !== claimed.organizationId) {
          await this.context.updateQueueItem(claimed.id, { status: 'CANCELLED', error: 'Lead not found or tenant mismatch' }, claimed.organizationId);
          cancelled++;
          continue;
        }

        const leadStatus = (lead.status || '').toUpperCase();
        const leadTags = Array.isArray(lead.tags) ? lead.tags.map(t => t.toUpperCase()) : [];

        // Archived / Deleted exclusion
        if (isLeadArchivedOrDeleted(lead)) {
          await this.context.updateQueueItem(
            claimed.id,
            {
              status: 'CANCELLED',
              error: `Lead is archived/deleted and excluded from outreach campaigns (Status: ${leadStatus || 'ARCHIVED'})`,
            },
            claimed.organizationId
          );
          cancelled++;
          continue;
        }

        // Suppression & Eligibility checks
        if (
          leadStatus === 'UNSUBSCRIBED' || 
          leadStatus === 'SUPPRESSED' || 
          leadStatus === 'BOUNCED' || 
          leadStatus === 'NOT_INTERESTED' ||
          leadStatus === 'CONVERTED' ||
          leadTags.includes('UNSUBSCRIBED') ||
          leadTags.includes('SUPPRESSED') ||
          leadTags.includes('BOUNCED')
        ) {
          await this.context.updateQueueItem(claimed.id, { status: 'UNSUBSCRIBED', error: `Lead ineligible (Status: ${leadStatus})` }, claimed.organizationId);
          cancelled++;
          await this.context.logEvent({
            id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            organizationId: claimed.organizationId,
            campaignId: claimed.campaignId,
            leadId: claimed.leadId,
            eventType: 'unsubscribe_detected',
            details: { reason: `Lead status ${leadStatus}`, itemQueueId: claimed.id },
            createdAt: new Date().toISOString()
          });
          continue;
        }

        // 3.5. Validate lead email address (Reject missing, INVALID, EMAIL_NOT_FOUND, or malformed addresses; preserve RISKY rules)
        const resolvedEmailStatus = resolveLeadEmailStatus(lead);
        if (!hasUsableLeadEmail(lead)) {
          await this.context.updateQueueItem(claimed.id, { 
            status: 'FAILED', 
            error: `Lead email is missing, invalid, or unavailable (email: "${lead.email || 'None'}", status: "${lead.emailStatus || resolvedEmailStatus || 'NONE'}")`,
            attempts: (claimed.attempts || 0) + 1
          }, claimed.organizationId);
          failed++;
          continue;
        }

        // 3.6. Enforce strict recipient domain & business match validation (Block aggregator platforms & mismatched businesses)
        const recipientMatch = evaluateRecipientMatch(lead, claimed.recipientEmail);
        if (!recipientMatch.isSafeToDispatch) {
          const matchErrorMsg = `Outreach blocked: ${recipientMatch.reason} (Status: ${recipientMatch.matchStatus})`;
          await this.context.updateQueueItem(claimed.id, {
            status: 'FAILED',
            error: matchErrorMsg,
            attempts: (claimed.attempts || 0) + 1
          }, claimed.organizationId);

          await this.context.logEvent({
            id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            organizationId: claimed.organizationId,
            campaignId: claimed.campaignId,
            leadId: claimed.leadId,
            eventType: 'email_failed',
            details: {
              error: matchErrorMsg,
              matchStatus: recipientMatch.matchStatus,
              businessName: recipientMatch.businessName,
              recipientEmail: claimed.recipientEmail,
              domain: recipientMatch.domain
            },
            createdAt: new Date().toISOString()
          });

          failed++;
          continue;
        }

        // 4. Retrieve connected Gmail account for sender strictly scoped to user + org
        const senderUserId = claimed.userId || campaign.userId || (campaign as any).createdById;
        const gmailAcc = await this.context.getGmailAccount(claimed.organizationId, senderUserId);
        
        // Check if Gmail account is missing or expired
        const isAuthExpired = !gmailAcc || !gmailAcc.email || gmailAcc.status === 'REAUTH_REQUIRED' || gmailAcc.reauthRequired;
        if (isAuthExpired) {
          const authErrorMsg = (!gmailAcc || !gmailAcc.email)
            ? 'Connect your Gmail account before sending outreach.'
            : 'Gmail authorization expired or re-authentication required. Reconnect your Gmail account in Integrations.';

          await this.context.updateQueueItem(claimed.id, { 
            status: 'FAILED', 
            error: authErrorMsg,
            attempts: (claimed.attempts || 0) + 1
          }, claimed.organizationId);

          if (this.context.updateCampaignStatus) {
            await this.context.updateCampaignStatus(claimed.campaignId, 'FAILED', claimed.organizationId, authErrorMsg);
          }

          failed++;
          continue;
        }

        // 4.5. Resolve sender profile for display name, business name, and signature
        let senderProfile: SenderProfileContext | null = null;
        if (this.context.getSenderProfile) {
          try {
            senderProfile = await this.context.getSenderProfile(claimed.organizationId, senderUserId);
          } catch (spErr) {
            console.warn('[OUTREACH WORKER] Notice resolving sender profile:', spErr);
          }
        }

        const effectiveDisplayName = (senderProfile?.senderDisplayName || gmailAcc.fullName || '').trim();
        const effectiveSender: SenderProfileContext = {
          senderDisplayName: effectiveDisplayName,
          senderName: effectiveDisplayName || gmailAcc.fullName || '',
          senderFirstName: (effectiveDisplayName || gmailAcc.fullName || '').split(/\s+/)[0] || '',
          businessName: senderProfile?.businessName || (campaign as any).businessName || '',
          website: senderProfile?.website || '',
          jobTitle: senderProfile?.jobTitle || '',
          signature: senderProfile?.signature || '',
          senderEmail: gmailAcc.email
        };

        // 5. Render Subject & Body templates with unified personalization engine
        const subjectRender = renderPersonalizedCopy(claimed.subject, lead, { 
          sender: effectiveSender, 
          requireCompany: true 
        });
        const bodyRender = renderPersonalizedCopy(claimed.body, lead, { 
          sender: effectiveSender, 
          requireCompany: true 
        });

        // Enforce zero unparsed template tags & missing required fields
        if (!subjectRender.isValid || !bodyRender.isValid || 
            hasUnresolvedRequiredPlaceholders(subjectRender.text) || 
            hasUnresolvedRequiredPlaceholders(bodyRender.text)) {
          const unresolvedTags = Array.from(new Set([
            ...subjectRender.unresolvedPlaceholders, 
            ...bodyRender.unresolvedPlaceholders
          ]));
          const missingFields = Array.from(new Set([
            ...subjectRender.missingRequiredFields,
            ...bodyRender.missingRequiredFields
          ]));

          let failReason = '';
          if (missingFields.length > 0) {
            failReason = `Outreach blocked: missing required personalization field(s) (${missingFields.join(', ')}) for recipient "${lead.name || lead.email}". Sending cancelled to prevent malformed or impersonal outreach.`;
          } else {
            failReason = `Outreach blocked: email copy contains unresolved placeholders (${unresolvedTags.join(', ')}). Template delivery halted to prevent sending raw variable tags.`;
          }

          await this.context.updateQueueItem(claimed.id, {
            status: 'FAILED',
            error: failReason,
            attempts: (claimed.attempts || 0) + 1
          }, claimed.organizationId);

          await this.context.logEvent({
            id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            organizationId: claimed.organizationId,
            campaignId: claimed.campaignId,
            leadId: claimed.leadId,
            eventType: 'email_failed',
            details: { 
              error: failReason, 
              stepNumber: claimed.stepNumber,
              missingFields,
              unresolvedTags
            },
            createdAt: new Date().toISOString()
          });

          failed++;
          continue;
        }

        const renderedSubject = subjectRender.text;
        const renderedBody = bodyRender.text;

        // 5.5. Final race-condition guard right before Gmail dispatch:
        // Ensure campaign was not deleted, paused, or cancelled concurrently while validating lead/profile
        const latestCampaign = await this.context.getCampaignById(claimed.campaignId, claimed.organizationId);
        if (
          !latestCampaign ||
          latestCampaign.deletedAt ||
          (latestCampaign as any).deleted_at ||
          (latestCampaign.status as string) === 'DELETED' ||
          latestCampaign.status === 'CANCELLED' ||
          latestCampaign.status === 'STOPPED'
        ) {
          await this.context.updateQueueItem(
            claimed.id,
            {
              status: 'CANCELLED',
              lockedAt: undefined,
              error: 'Campaign was deleted or cancelled prior to dispatch.'
            },
            claimed.organizationId
          );
          cancelled++;
          continue;
        }
        if (latestCampaign.status === 'PAUSED') {
          await this.context.updateQueueItem(claimed.id, { status: 'WAITING', lockedAt: undefined }, claimed.organizationId);
          continue;
        }

        // 6. Execute Gmail Send with authenticated sender display name
        try {
          const sendResult = await this.context.sendGmailMessage(
            gmailAcc, 
            claimed.recipientEmail, 
            renderedSubject, 
            renderedBody,
            { senderDisplayName: effectiveSender.senderDisplayName }
          );

          const sentAt = new Date().toISOString();

          // Mark Queue Item SENT
          await this.context.updateQueueItem(claimed.id, {
            status: 'SENT',
            sentAt,
            providerMessageId: sendResult.providerMessageId,
            error: undefined
          }, claimed.organizationId);

          // Record Sent Outreach Message with authoritative sender identity
          const msgRecord: OutreachMessage = {
            id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            organizationId: claimed.organizationId,
            campaignId: claimed.campaignId,
            leadId: claimed.leadId,
            userId: senderUserId || gmailAcc.userId,
            senderUserId: senderUserId || gmailAcc.userId,
            senderGmailAccountId: gmailAcc.id || `ga_${gmailAcc.email}`,
            senderEmailSnapshot: gmailAcc.email,
            queueId: claimed.id,
            stepNumber: claimed.stepNumber,
            senderEmail: gmailAcc.email,
            recipientEmail: claimed.recipientEmail,
            subject: renderedSubject,
            body: renderedBody,
            providerMessageId: sendResult.providerMessageId,
            threadId: sendResult.threadId,
            status: 'SENT',
            sentAt,
            createdAt: sentAt
          };

          await this.context.saveMessage(msgRecord);

          // Audit Event
          await this.context.logEvent({
            id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            organizationId: claimed.organizationId,
            campaignId: claimed.campaignId,
            leadId: claimed.leadId,
            eventType: 'email_sent',
            details: { stepNumber: claimed.stepNumber, providerMessageId: sendResult.providerMessageId },
            createdAt: sentAt
          });

          sent++;

          // 7. Schedule Next Sequence Step if available and campaign is still active (not deleted/paused/cancelled)
          const postSendCampaign = await this.context.getCampaignById(claimed.campaignId, claimed.organizationId);
          const campaignStillActive = Boolean(
            postSendCampaign &&
            !postSendCampaign.deletedAt &&
            !(postSendCampaign as any).deleted_at &&
            (postSendCampaign.status as string) !== 'DELETED' &&
            postSendCampaign.status !== 'CANCELLED' &&
            postSendCampaign.status !== 'STOPPED' &&
            postSendCampaign.status !== 'PAUSED'
          );

          const steps = campaignStillActive
            ? await this.context.getStepsByCampaign(claimed.campaignId, claimed.organizationId)
            : [];
          const nextStep = steps.find(s => s.stepNumber === claimed.stepNumber + 1);

          if (nextStep) {
            const delayMs = (nextStep.delayDays || 1) * 24 * 60 * 60 * 1000;
            const scheduledAt = new Date(Date.now() + delayMs).toISOString();

            const nextQueueItem: OutreachQueueItem = {
              id: `q_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              organizationId: claimed.organizationId,
              campaignId: claimed.campaignId,
              userId: claimed.userId || senderUserId,
              stepId: nextStep.id,
              stepNumber: nextStep.stepNumber,
              leadId: claimed.leadId,
              recipientEmail: claimed.recipientEmail,
              recipientName: lead.name || `${lead.firstName || ''} ${lead.lastName || ''}`.trim(),
              subject: nextStep.subjectTemplate,
              body: nextStep.bodyTemplate,
              status: 'WAITING',
              scheduledAt,
              attempts: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };

            // Queue next item
            await this.context.updateQueueItem(nextQueueItem.id, nextQueueItem, claimed.organizationId);

            await this.context.logEvent({
              id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              organizationId: claimed.organizationId,
              campaignId: claimed.campaignId,
              leadId: claimed.leadId,
              eventType: 'followup_scheduled',
              details: { nextStepNumber: nextStep.stepNumber, scheduledAt },
              createdAt: new Date().toISOString()
            });
          }

        } catch (sendErr: any) {
          console.error(`[OUTREACH WORKER SEND ERROR] Item ${claimed.id}:`, sendErr);
          const errMsg = sendErr.message || String(sendErr);
          const currentAttempts = (claimed.attempts || 0) + 1;
          const isTransient = /timeout|503|429|rate\s*limit|network|econnreset/i.test(errMsg);

          if (isTransient && currentAttempts < 3) {
            // Transient error: retry with exponential backoff
            const backoffMs = Math.pow(2, currentAttempts) * 60000;
            const retryScheduledAt = new Date(Date.now() + backoffMs).toISOString();
            await this.context.updateQueueItem(claimed.id, {
              status: 'QUEUED',
              error: `Transient error (attempt ${currentAttempts}): ${errMsg}. Retrying in ${backoffMs / 1000}s.`,
              attempts: currentAttempts,
              scheduledAt: retryScheduledAt,
              lockedAt: undefined
            }, claimed.organizationId);
          } else {
            // Non-transient or exhausted attempts
            await this.context.updateQueueItem(claimed.id, {
              status: 'FAILED',
              error: errMsg,
              attempts: currentAttempts
            }, claimed.organizationId);
          }

          await this.context.logEvent({
            id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            organizationId: claimed.organizationId,
            campaignId: claimed.campaignId,
            leadId: claimed.leadId,
            eventType: 'email_failed',
            details: { error: errMsg, stepNumber: claimed.stepNumber, attempts: currentAttempts },
            createdAt: new Date().toISOString()
          });

          failed++;
        }
      }

      // Reconcile status for all affected campaigns
      for (const cid of affectedCampaigns) {
        const orgId = orgByCampaign.get(cid);
        if (orgId) {
          await this.reconcileCampaignLifecycleStatus(cid, orgId);
        }
      }


    } catch (err) {
      console.error('[OUTREACH WORKER QUEUE PROCESSOR ERROR]', err);
    }

    return { processed, sent, failed, cancelled };
  }

  /**
   * AI Reply Classification using Gemini
   */
  public async classifyReplyText(replyText: string, subject?: string): Promise<{ classification: ReplyClassification; summary: string }> {
    if (!replyText) {
      return { classification: 'UNCLEAR', summary: 'Empty reply content' };
    }

    if (this.aiClient) {
      try {
        const prompt = `You are an expert sales reply analyzer for SalesPilot B2B CRM.
Analyze the following email reply received from a prospect in response to an outreach campaign:

Subject: ${subject || 'Outreach'}
Body:
${replyText}

Classify the intent into EXACTLY ONE of the following tags:
- INTERESTED: Prospect wants to learn more, pricing, demo, or continue discussion.
- MEETING_REQUEST: Prospect asks for a calendar link, meeting, call, or time slot.
- NEEDS_MORE_INFO: Prospect asks specific questions about product capabilities or details.
- NOT_INTERESTED: Prospect declines, says no thanks, or expresses no interest.
- UNSUBSCRIBE: Prospect explicitly asks to unsubscribe, stop emailing, or remove from list.
- OUT_OF_OFFICE: Automatic auto-responder or OOO message.
- UNCLEAR: Ambiguous reply or cannot determine clear intent.

CRITICAL RULE: Never treat uncertainty as interest.

Return JSON strictly in this format:
{
  "classification": "INTERESTED" | "MEETING_REQUEST" | "NEEDS_MORE_INFO" | "NOT_INTERESTED" | "UNSUBSCRIBE" | "OUT_OF_OFFICE" | "UNCLEAR",
  "summary": "1 sentence concise summary of prospect response and suggested next action"
}`;

        const response = await this.aiClient.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
          config: {
            responseMimeType: 'application/json'
          }
        });

        if (response && response.text) {
          const parsed = JSON.parse(response.text.trim());
          if (parsed && parsed.classification) {
            return {
              classification: parsed.classification as ReplyClassification,
              summary: parsed.summary || 'Analyzed reply'
            };
          }
        }
      } catch (err) {
        console.warn('[GEMINI REPLY CLASSIFY WARNING] Falling back to rule-based parser:', err);
      }
    }

    // Rule-based fallback
    const lower = replyText.toLowerCase();
    if (lower.includes('unsubscribe') || lower.includes('remove me') || lower.includes('stop emailing') || lower.includes('do not contact')) {
      return { classification: 'UNSUBSCRIBE', summary: 'Prospect requested to opt out.' };
    }
    if (lower.includes('not interested') || lower.includes('no thanks') || lower.includes('pass') || lower.includes('take me off')) {
      return { classification: 'NOT_INTERESTED', summary: 'Prospect expressed no interest.' };
    }
    if (lower.includes('out of office') || lower.includes('auto-reply') || lower.includes('vacation')) {
      return { classification: 'OUT_OF_OFFICE', summary: 'Out of office auto-responder.' };
    }
    if (lower.includes('book') || lower.includes('calendar') || lower.includes('demo') || lower.includes('call') || lower.includes('time')) {
      return { classification: 'MEETING_REQUEST', summary: 'Prospect requested a meeting or call.' };
    }
    if (lower.includes('yes') || lower.includes('tell me more') || lower.includes('send details') || lower.includes('interested')) {
      return { classification: 'INTERESTED', summary: 'Prospect showed positive interest.' };
    }

    return { classification: 'UNCLEAR', summary: 'Received response from prospect.' };
  }

  /**
   * Handle incoming prospect reply
   */
  public async handleIncomingReply(params: {
    organizationId: string;
    campaignId: string;
    leadId: string;
    senderEmail: string;
    recipientEmail: string;
    subject: string;
    body: string;
    snippet?: string;
    gmailMessageId?: string;
    gmailThreadId?: string;
  }): Promise<OutreachReply> {
    const { classification, summary } = await this.classifyReplyText(params.body, params.subject);

    const replyRecord: OutreachReply = {
      id: `rep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      organizationId: params.organizationId,
      campaignId: params.campaignId,
      leadId: params.leadId,
      senderEmail: params.senderEmail,
      recipientEmail: params.recipientEmail,
      subject: params.subject,
      snippet: params.snippet || params.body.substring(0, 150),
      body: params.body,
      classification,
      aiSummary: summary,
      gmailMessageId: params.gmailMessageId,
      gmailThreadId: params.gmailThreadId,
      receivedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
    };

    // Save reply record
    await this.context.saveReply(replyRecord);

    // Stop all pending follow-up steps immediately
    await this.context.cancelPendingQueueItemsForLead(
      params.leadId, 
      params.campaignId, 
      params.organizationId, 
      `Reply received (${classification})`
    );

    // Update Lead Status if applicable
    if (classification === 'UNSUBSCRIBE') {
      if (this.context.updateLeadStatus) {
        await this.context.updateLeadStatus(params.leadId, 'UNSUBSCRIBED', params.organizationId);
      }
    } else if (classification === 'NOT_INTERESTED') {
      if (this.context.updateLeadStatus) {
        await this.context.updateLeadStatus(params.leadId, 'NOT_INTERESTED', params.organizationId);
      }
    } else if (classification === 'INTERESTED' || classification === 'MEETING_REQUEST') {
      if (this.context.updateLeadStatus) {
        await this.context.updateLeadStatus(params.leadId, 'QUALIFIED', params.organizationId);
      }
    }

    // Audit Event
    await this.context.logEvent({
      id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      organizationId: params.organizationId,
      campaignId: params.campaignId,
      leadId: params.leadId,
      eventType: 'reply_received',
      details: { classification, summary, gmailMessageId: params.gmailMessageId },
      createdAt: new Date().toISOString()
    });

    // Notify Account Owner if Interested or Meeting Requested
    if (classification === 'INTERESTED' || classification === 'MEETING_REQUEST') {
      const lead = await this.context.getLeadById(params.leadId, params.organizationId);
      const campaign = await this.context.getCampaignById(params.campaignId, params.organizationId);

      const ownerEmail = 'sohamkharat481@gmail.com';
      const notificationSubject = `🔥 SalesPilot High Intent Lead Alert: ${lead?.name || params.senderEmail} (${classification})`;
      const notificationBody = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="padding-bottom: 16px; border-bottom: 2px solid #10b981;">
            <h2 style="color: #065f46; margin: 0; font-size: 20px;">🔥 High Intent Reply Detected!</h2>
            <p style="color: #047857; margin: 4px 0 0 0; font-size: 14px;">Classification: <strong>${classification}</strong></p>
          </div>

          <div style="margin: 20px 0; background: #f8fafc; padding: 16px; border-radius: 8px;">
            <p style="margin: 4px 0;"><strong>Prospect:</strong> ${lead?.name || 'Lead'} (${lead?.title || 'Decision Maker'})</p>
            <p style="margin: 4px 0;"><strong>Company:</strong> ${lead?.company || lead?.companyName || 'N/A'}</p>
            <p style="margin: 4px 0;"><strong>Email:</strong> ${params.senderEmail}</p>
            <p style="margin: 4px 0;"><strong>Campaign:</strong> ${campaign?.name || 'Outreach Campaign'}</p>
          </div>

          <div style="margin: 20px 0;">
            <p style="font-weight: 600; color: #1e293b; margin-bottom: 6px;">AI Summary & Suggested Next Action:</p>
            <p style="background-color: #ecfdf5; border-left: 4px solid #10b981; padding: 12px; color: #065f46; margin: 0; border-radius: 4px;">${summary}</p>
          </div>

          <div style="margin: 20px 0;">
            <p style="font-weight: 600; color: #1e293b; margin-bottom: 6px;">Original Outreach Subject:</p>
            <p style="color: #64748b; margin: 0;">${params.subject || 'SalesPilot Outreach'}</p>
          </div>

          <div style="margin: 20px 0;">
            <p style="font-weight: 600; color: #1e293b; margin-bottom: 6px;">Latest Reply Content:</p>
            <div style="background: #f1f5f9; padding: 16px; border-radius: 8px; font-size: 14px; color: #334155; white-space: pre-wrap;">${params.body}</div>
          </div>

          <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; text-align: center;">
            <a href="${process.env.APP_URL || 'https://salespilot.ai'}" style="background-color: #10b981; color: white; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Open SalesPilot CRM</a>
          </div>
        </div>
      `;

      // Dispatch Email & In-App Notification
      await this.context.sendOwnerNotificationEmail(ownerEmail, notificationSubject, notificationBody);
      await this.context.saveInAppNotification(
        params.organizationId,
        `🔥 High-Intent Prospect Reply: ${lead?.name || params.senderEmail}`,
        `Reply classified as ${classification}. Summary: ${summary}`,
        { leadId: params.leadId, campaignId: params.campaignId, replyId: replyRecord.id }
      );

      await this.context.logEvent({
        id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        organizationId: params.organizationId,
        campaignId: params.campaignId,
        leadId: params.leadId,
        eventType: 'interest_detected',
        details: { classification, ownerNotified: ownerEmail },
        createdAt: new Date().toISOString()
      });
    }

    return replyRecord;
  }
}
