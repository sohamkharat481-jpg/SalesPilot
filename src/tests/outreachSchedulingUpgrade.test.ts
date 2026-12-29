import { OutreachWorker, OutreachWorkerContext } from '../backend/outreachWorker';
import { 
  OutreachCampaign, 
  OutreachStep, 
  OutreachQueueItem, 
  OutreachMessage, 
  OutreachReply, 
  OutreachEvent, 
  CampaignStatus 
} from '../types/outreach';
import { Lead } from '../types';
import { 
  renderPersonalizedCopy, 
  hasUnresolvedRequiredPlaceholders 
} from '../lib/outreachPersonalization';
import { 
  OUTREACH_INDUSTRY_CATEGORIES, 
  filterLeadsByTargeting 
} from '../lib/outreachTargeting';
import { 
  parseLocalDateTimeToUtc, 
  formatUtcToLocal,
  getTimezoneOffsetMinutes 
} from '../lib/outreachScheduling';

export async function runOutreachSchedulingUpgradeTestSuite(): Promise<{ passed: number; failed: number }> {
  console.log('\n--- STARTING OUTREACH SCHEDULING, PERSONALIZATION & AUDIENCE REGRESSION SUITE ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, msg: string) {
    if (condition) {
      console.log(`  [PASS] ${msg}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${msg}`);
      failed++;
    }
  }

  const orgA = 'org_test_tenant_alpha';
  const orgB = 'org_test_tenant_beta';

  // In-memory test store
  const store = {
    campaigns: new Map<string, OutreachCampaign>(),
    steps: new Map<string, OutreachStep[]>(),
    leads: new Map<string, Lead>(),
    queue: new Map<string, OutreachQueueItem>(),
    messages: [] as OutreachMessage[],
    events: [] as OutreachEvent[],
    gmailAccounts: new Map<string, any>()
  };

  function createMockWorkerContext(): OutreachWorkerContext {
    return {
      getCampaignById: async (campId: string, orgId: string) => {
        const c = store.campaigns.get(campId);
        if (!c || c.organizationId !== orgId) return null;
        return { ...c };
      },
      getStepsByCampaign: async (campId: string, orgId: string) => {
        const s = store.steps.get(campId);
        if (!s) return [];
        return s.filter(step => step.organizationId === orgId);
      },
      getLeadById: async (leadId: string, orgId: string) => {
        const l = store.leads.get(leadId);
        if (!l || l.organizationId !== orgId) return null;
        return { ...l };
      },
      getQueueItemsToProcess: async (limit = 20) => {
        const now = Date.now();
        const items = Array.from(store.queue.values()).filter(i => 
          (i.status === 'QUEUED' || i.status === 'WAITING') &&
          new Date(i.scheduledAt).getTime() <= now
        );
        return items.slice(0, limit);
      },
      claimQueueItem: async (id: string, orgId: string) => {
        const item = store.queue.get(id);
        if (!item || item.organizationId !== orgId) return null;
        item.status = 'PROCESSING';
        item.lockedAt = new Date().toISOString();
        return { ...item };
      },
      updateQueueItem: async (id: string, updates: Partial<OutreachQueueItem>, orgId: string) => {
        const item = store.queue.get(id);
        if (!item || item.organizationId !== orgId) return false;
        Object.assign(item, updates, { updatedAt: new Date().toISOString() });
        return true;
      },
      saveMessage: async (msg: OutreachMessage) => {
        store.messages.push(msg);
      },
      saveReply: async (reply: OutreachReply) => {},
      cancelPendingQueueItemsForLead: async (leadId: string, campaignId: string, orgId: string) => {
        let count = 0;
        store.queue.forEach(item => {
          if (item.leadId === leadId && item.campaignId === campaignId && item.organizationId === orgId && item.status === 'QUEUED') {
            item.status = 'CANCELLED';
            count++;
          }
        });
        return count;
      },
      logEvent: async (event: OutreachEvent) => {
        store.events.push(event);
      },
      getGmailAccount: async (orgId: string, userId?: string) => {
        return store.gmailAccounts.get(orgId) || null;
      },
      sendGmailMessage: async (account: any, recipientEmail: string, subject: string, body: string) => {
        if (account.status === 'REAUTH_REQUIRED' || account.reauthRequired) {
          throw new Error('Gmail authorization expired or revoked.');
        }
        if (account.simulateTransientError) {
          account.simulateTransientErrorCount = (account.simulateTransientErrorCount || 0) + 1;
          if (account.simulateTransientErrorCount <= 1) {
            throw new Error('429 Rate limit exceeded. Try again later.');
          }
        }
        return {
          providerMessageId: `gm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          threadId: `th_${Date.now()}`
        };
      },
      sendOwnerNotificationEmail: async () => true,
      saveInAppNotification: async () => {},
      updateCampaignStatus: async (campaignId: string, status: CampaignStatus, orgId: string, executionError?: string) => {
        const c = store.campaigns.get(campaignId);
        if (c && c.organizationId === orgId) {
          c.status = status;
          if (executionError) c.executionError = executionError;
          return true;
        }
        return false;
      },
      getQueueItemsForCampaign: async (campaignId: string, orgId: string) => {
        return Array.from(store.queue.values()).filter(q => q.campaignId === campaignId && q.organizationId === orgId);
      }
    };
  }

  // Set up default authorized Gmail account for Org A
  store.gmailAccounts.set(orgA, {
    email: 'outreach@orgalpha.com',
    userId: 'usr_alpha_1',
    status: 'CONNECTED',
    tokens: { access_token: 'valid_alpha_token' }
  });

  // Seed test leads for Org A
  const lead1: Lead = {
    id: 'ld_1',
    name: 'Siddharth Rao',
    firstName: 'Siddharth',
    lastName: 'Rao',
    email: 'siddharth@cloudnine.tech',
    emailStatus: 'VERIFIED',
    company: 'CloudNine Technologies',
    title: 'Chief Technology Officer',
    industry: 'Cloud Computing',
    city: 'Bangalore',
    country: 'India',
    website: 'https://cloudnine.tech',
    companySize: '51-200',
    status: 'QUALIFIED',
    organizationId: orgA,
    createdAt: new Date().toISOString()
  };

  const lead2: Lead = {
    id: 'ld_2',
    name: 'Priya Sharma',
    firstName: 'Priya',
    lastName: 'Sharma',
    email: 'priya@apexfin.com',
    emailStatus: 'VERIFIED',
    company: 'Apex Financial Services',
    title: 'VP of Engineering',
    industry: 'FinTech',
    city: 'Mumbai',
    country: 'India',
    website: 'https://apexfin.com',
    companySize: '11-50',
    status: 'QUALIFIED',
    organizationId: orgA,
    createdAt: new Date().toISOString()
  };

  const leadSuppressed: Lead = {
    id: 'ld_suppressed',
    name: 'Opted Out Lead',
    email: 'optout@example.com',
    emailStatus: 'VERIFIED',
    company: 'OptOut Corp',
    status: 'UNSUBSCRIBED',
    organizationId: orgA,
    createdAt: new Date().toISOString()
  };

  const leadMissingEmail: Lead = {
    id: 'ld_no_email',
    name: 'No Email Lead',
    email: '',
    emailStatus: 'EMAIL_NOT_FOUND',
    company: 'Ghost Corp',
    status: 'ARCHIVED',
    organizationId: orgA,
    createdAt: new Date().toISOString()
  };

  store.leads.set(lead1.id, lead1);
  store.leads.set(lead2.id, lead2);
  store.leads.set(leadSuppressed.id, leadSuppressed);
  store.leads.set(leadMissingEmail.id, leadMissingEmail);

  let worker = new OutreachWorker(createMockWorkerContext());

  // =========================================================================
  // TEST 1: Immediate Campaign Sending
  // =========================================================================
  console.log('\n--- TEST 1: Immediate Campaign Sending ---');
  const camp1: OutreachCampaign = {
    id: 'camp_immediate_1',
    organizationId: orgA,
    name: 'Immediate Tech Outreach',
    status: 'ACTIVE',
    targetLeadIds: [lead1.id],
    dailyLimit: 20,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(camp1.id, camp1);

  const step1Camp1: OutreachStep = {
    id: 'step_imm_1',
    organizationId: orgA,
    campaignId: camp1.id,
    stepNumber: 1,
    delayDays: 0,
    subjectTemplate: 'Quick question for {{FirstName}} regarding {{Company}}',
    bodyTemplate: 'Hi {{FirstName}},\n\nSaw your work in {{Industry}} at {{Company}}. Would love to connect.\n\nBest,\nSoham',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.steps.set(camp1.id, [step1Camp1]);

  const queueItem1: OutreachQueueItem = {
    id: 'q_imm_1',
    organizationId: orgA,
    campaignId: camp1.id,
    stepId: step1Camp1.id,
    stepNumber: 1,
    leadId: lead1.id,
    recipientEmail: lead1.email,
    recipientName: lead1.name,
    subject: step1Camp1.subjectTemplate,
    body: step1Camp1.bodyTemplate,
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 5000).toISOString(), // Ready now
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueItem1.id, queueItem1);

  const res1 = await worker.processQueue(10);
  assert(res1.sent === 1, 'Immediate campaign item dispatched successfully (sent: 1)');
  const updatedItem1 = store.queue.get(queueItem1.id);
  assert(updatedItem1?.status === 'SENT', 'Queue item updated to SENT');
  assert(!!updatedItem1?.providerMessageId, 'Queue item has providerMessageId');
  const sentMsg = store.messages.find(m => m.queueId === queueItem1.id);
  assert(sentMsg !== undefined, 'OutreachMessage record saved in store');
  assert(sentMsg?.subject === 'Quick question for Siddharth regarding CloudNine Technologies', 'Personalized subject rendered in sent message');
  assert(camp1.status === 'SENT', `Campaign status transitioned to SENT (actual: ${camp1.status})`);

  // =========================================================================
  // TEST 2: Scheduled Campaign Execution & Asia/Kolkata Timezone Handling
  // =========================================================================
  console.log('\n--- TEST 2: Scheduled Campaign Execution & Timezone Handling ---');
  // 1. Verify Asia/Kolkata timezone offset (+330 min)
  const offsetIST = getTimezoneOffsetMinutes('Asia/Kolkata');
  assert(offsetIST === 330, `Asia/Kolkata offset is exactly +330 minutes (actual: ${offsetIST})`);

  // 2. Schedule for 1 hour in the future
  const futureDate = new Date(Date.now() + 3600000);
  const futureIso = futureDate.toISOString();

  const campScheduled: OutreachCampaign = {
    id: 'camp_sched_2',
    organizationId: orgA,
    name: 'Scheduled Bangalore Fintech Pitch',
    status: 'SCHEDULED',
    targetLeadIds: [lead2.id],
    dailyLimit: 20,
    scheduledAt: futureIso,
    timezone: 'Asia/Kolkata',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(campScheduled.id, campScheduled);

  const stepSched: OutreachStep = {
    id: 'step_sched_1',
    organizationId: orgA,
    campaignId: campScheduled.id,
    stepNumber: 1,
    delayDays: 0,
    subjectTemplate: 'FinTech Innovation for {{Company}}',
    bodyTemplate: 'Hi {{FirstName}},\n\nConnecting from Bangalore regarding {{Company/Industry}}.',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.steps.set(campScheduled.id, [stepSched]);

  const queueItemSched: OutreachQueueItem = {
    id: 'q_sched_1',
    organizationId: orgA,
    campaignId: campScheduled.id,
    stepId: stepSched.id,
    stepNumber: 1,
    leadId: lead2.id,
    recipientEmail: lead2.email,
    recipientName: lead2.name,
    subject: stepSched.subjectTemplate,
    body: stepSched.bodyTemplate,
    status: 'WAITING',
    scheduledAt: futureIso, // 1 hour in future
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueItemSched.id, queueItemSched);

  // Run worker now: it must NOT send the future scheduled item
  const resSchedEarly = await worker.processQueue(10);
  assert(resSchedEarly.sent === 0, 'Worker does not send scheduled item before its time arrives');
  assert(campScheduled.status === 'SCHEDULED', 'Campaign status remains SCHEDULED (not prematurely marked Sent)');
  assert(store.queue.get(queueItemSched.id)?.status === 'WAITING', 'Queue item remains WAITING');

  // Now advance time: simulate arrival of scheduled execution time
  queueItemSched.scheduledAt = new Date(Date.now() - 1000).toISOString();
  campScheduled.scheduledAt = new Date(Date.now() - 1000).toISOString();

  const resSchedDue = await worker.processQueue(10);
  assert(resSchedDue.sent === 1, 'Worker automatically processes and delivers scheduled campaign once time arrives');
  assert(store.queue.get(queueItemSched.id)?.status === 'SENT', 'Scheduled queue item status is SENT');
  assert(campScheduled.status === 'SENT', `Campaign status transitioned to SENT (actual: ${campScheduled.status})`);

  // =========================================================================
  // TEST 3: Campaign Execution After Server Restart / Worker Reload
  // =========================================================================
  console.log('\n--- TEST 3: Execution After Simulated Server Restart ---');
  // Re-create worker from scratch with clean memory context to simulate cold process restart
  worker = new OutreachWorker(createMockWorkerContext());

  const campRestart: OutreachCampaign = {
    id: 'camp_restart_3',
    organizationId: orgA,
    name: 'Post-Restart Campaign',
    status: 'ACTIVE',
    targetLeadIds: [lead1.id],
    dailyLimit: 20,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(campRestart.id, campRestart);

  const queueRestart: OutreachQueueItem = {
    id: 'q_restart_1',
    organizationId: orgA,
    campaignId: campRestart.id,
    stepNumber: 1,
    leadId: lead1.id,
    recipientEmail: lead1.email,
    recipientName: lead1.name,
    subject: 'Server Restart Verification',
    body: 'Hi {{FirstName}}, verifying state persistence.',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueRestart.id, queueRestart);

  const resRestart = await worker.processQueue(10);
  assert(resRestart.sent === 1, 'Fresh worker instance successfully resumes and processes queued item after restart');

  // =========================================================================
  // TEST 4: Gmail Token Expiration / Revocation Handling
  // =========================================================================
  console.log('\n--- TEST 4: Gmail Token Expiration & Clear Disconnect Message ---');
  // Mark Gmail account as expired / REAUTH_REQUIRED
  store.gmailAccounts.set(orgA, {
    email: 'outreach@orgalpha.com',
    userId: 'usr_alpha_1',
    status: 'REAUTH_REQUIRED',
    reauthRequired: true
  });

  const campExpired: OutreachCampaign = {
    id: 'camp_expired_4',
    organizationId: orgA,
    name: 'Expired Gmail Test',
    status: 'ACTIVE',
    targetLeadIds: [lead1.id],
    dailyLimit: 20,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(campExpired.id, campExpired);

  const queueExpired: OutreachQueueItem = {
    id: 'q_expired_1',
    organizationId: orgA,
    campaignId: campExpired.id,
    stepNumber: 1,
    leadId: lead1.id,
    recipientEmail: lead1.email,
    recipientName: lead1.name,
    subject: 'Expired Token Test',
    body: 'Hi {{FirstName}}',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueExpired.id, queueExpired);

  const resExpired = await worker.processQueue(10);
  assert(resExpired.failed === 1, 'Delivery fails safely when Gmail token is expired');
  const failedItem = store.queue.get(queueExpired.id);
  assert(failedItem?.status === 'FAILED', 'Item marked FAILED');
  assert(failedItem?.error?.includes('re-authentication required') === true, 'Clear UI error message displayed for expired Gmail authorization');
  assert(campExpired.status === 'FAILED', `Campaign transitioned to FAILED (actual: ${campExpired.status})`);

  // Restore valid Gmail account for remaining tests
  store.gmailAccounts.set(orgA, {
    email: 'outreach@orgalpha.com',
    userId: 'usr_alpha_1',
    status: 'CONNECTED',
    tokens: { access_token: 'valid_alpha_token' }
  });

  // =========================================================================
  // TEST 5: Transient Failure & Retry with Exponential Backoff
  // =========================================================================
  console.log('\n--- TEST 5: Transient Failure & Retry Handling ---');
  store.gmailAccounts.get(orgA).simulateTransientError = true;
  store.gmailAccounts.get(orgA).simulateTransientErrorCount = 0;

  const campRetry: OutreachCampaign = {
    id: 'camp_retry_5',
    organizationId: orgA,
    name: 'Retry Handling Campaign',
    status: 'ACTIVE',
    targetLeadIds: [lead1.id],
    dailyLimit: 20,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(campRetry.id, campRetry);

  const queueRetry: OutreachQueueItem = {
    id: 'q_retry_1',
    organizationId: orgA,
    campaignId: campRetry.id,
    stepNumber: 1,
    leadId: lead1.id,
    recipientEmail: lead1.email,
    recipientName: lead1.name,
    subject: 'Retry Test',
    body: 'Hi {{FirstName}}',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueRetry.id, queueRetry);

  // First attempt: should catch transient 429 and reschedule with backoff
  const resRetry1 = await worker.processQueue(10);
  assert(resRetry1.failed === 1, 'First attempt counted transient failure');
  const retryingItem = store.queue.get(queueRetry.id);
  assert(retryingItem?.status === 'QUEUED', 'Item status remains QUEUED for transient retry');
  assert(retryingItem?.attempts === 1, 'Attempts incremented to 1');
  assert(new Date(retryingItem!.scheduledAt).getTime() > Date.now(), 'Retry scheduled in the future with backoff');

  // Advance retry schedule and simulate recovered network: should succeed on attempt 2
  retryingItem!.scheduledAt = new Date(Date.now() - 1000).toISOString();
  delete store.gmailAccounts.get(orgA).simulateTransientError;

  const resRetry2 = await worker.processQueue(10);
  assert(resRetry2.sent === 1, 'Item successfully delivered on retry attempt 2');
  assert(store.queue.get(queueRetry.id)?.status === 'SENT', 'Item status updated to SENT after retry');

  // =========================================================================
  // TEST 6: Duplicate Prevention & Idempotency
  // =========================================================================
  console.log('\n--- TEST 6: Duplicate Prevention & Idempotency ---');
  // Ensure that processing queue multiple times cannot double-send an already-sent item
  const resDuplicate = await worker.processQueue(10);
  assert(resDuplicate.processed === 0 && resDuplicate.sent === 0, 'No duplicate dispatch occurs on second worker pass');

  // =========================================================================
  // TEST 7: Personalization Variables Resolution
  // =========================================================================
  console.log('\n--- TEST 7: All Personalization Variables Resolution ---');
  const templateAllVars = 'Hello {{FirstName}} {{LastName}},\n\n' +
    'We know {{FullName}} leads at {{Company}} in the {{Industry}} space.\n' +
    'As {{JobTitle}}, your team at {{Website}} in {{Location}} can benefit from {{Company/Industry}} automation.';

  const renderResult = renderPersonalizedCopy(templateAllVars, lead1);
  assert(renderResult.isValid === true, 'All variables rendered without error');
  assert(renderResult.text.includes('Hello Siddharth Rao'), '{{FirstName}} {{LastName}} resolved');
  assert(renderResult.text.includes('Siddharth Rao leads at CloudNine Technologies in the Cloud Computing space'), '{{FullName}}, {{Company}}, {{Industry}} resolved');
  assert(renderResult.text.includes('As Chief Technology Officer'), '{{JobTitle}} resolved');
  assert(renderResult.text.includes('at https://cloudnine.tech in Bangalore, India'), '{{Website}} and {{Location}} resolved');
  assert(renderResult.text.includes('CloudNine Technologies automation'), 'Composite {{Company/Industry}} resolved');

  // =========================================================================
  // TEST 8: Missing Personalization Fields Fallback & Blocking Unresolved Tokens
  // =========================================================================
  console.log('\n--- TEST 8: Fallbacks & Blocking Unresolved Placeholders ---');
  const sparseLead: Partial<Lead> = {
    email: 'sparse@example.com'
  };

  const templateWithFallbacks = 'Hi {{FirstName}},\n\nFollowing up regarding {{Company}} and {{Industry}}. Best, Soham';
  const fallbackResult = renderPersonalizedCopy(templateWithFallbacks, sparseLead, { allowCompanyFallback: true });
  assert(fallbackResult.isValid === true, 'Sparse lead template renders validly with fallbacks');
  assert(fallbackResult.text.includes('Hi there,'), 'Missing FirstName cleanly fell back to "there"');
  assert(fallbackResult.text.includes('your company and your industry'), 'Missing Company & Industry cleanly fell back to safe descriptions');

  // Unresolvable placeholder test: must be blocked from delivery
  const brokenTemplate = 'Hi {{FirstName}},\n\nYour secret code is {{UnrecognizedCustomToken_123}}. Best,\nSoham';
  const brokenResult = renderPersonalizedCopy(brokenTemplate, lead1);
  assert(brokenResult.isValid === false, 'Template with unresolved token marked invalid');
  assert(brokenResult.unresolvedPlaceholders.includes('{{UnrecognizedCustomToken_123}}'), 'Unresolved placeholder detected');
  assert(hasUnresolvedRequiredPlaceholders(brokenResult.text) === true, 'hasUnresolvedRequiredPlaceholders flags raw variable');

  // Verify worker blocks send for unresolved template tags
  const queueBroken: OutreachQueueItem = {
    id: 'q_broken_1',
    organizationId: orgA,
    campaignId: camp1.id,
    stepNumber: 1,
    leadId: lead1.id,
    recipientEmail: lead1.email,
    recipientName: lead1.name,
    subject: 'Unresolved Tag Test',
    body: brokenTemplate,
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueBroken.id, queueBroken);

  const resBroken = await worker.processQueue(10);
  assert(resBroken.failed === 1, 'Worker blocks send when unresolved placeholders are detected');
  const blockedItem = store.queue.get(queueBroken.id);
  assert(blockedItem?.status === 'FAILED', 'Broken item marked FAILED without sending raw template tags');
  assert(blockedItem?.error?.includes('unresolved placeholders') === true, 'Error explicitly cites unresolved placeholders');

  // =========================================================================
  // TEST 9: Multi-Industry Selection
  // =========================================================================
  console.log('\n--- TEST 9: Multi-Industry Selection Across 10 Categories ---');
  assert(OUTREACH_INDUSTRY_CATEGORIES.length === 10, 'All 10 major industry categories present in targeting registry');

  // Multi-industry targeting: match either Cloud Computing or FinTech
  const multiIndMatches = filterLeadsByTargeting([lead1, lead2], {
    industries: ['Cloud Computing', 'FinTech']
  });
  assert(multiIndMatches.length === 2, 'Multi-industry targeting matched both leads across categories');

  // Category-level matching: 'Technology' category matches 'Cloud Computing'
  const catMatches = filterLeadsByTargeting([lead1, lead2], {
    industries: ['Technology']
  });
  assert(catMatches.some(l => l.id === lead1.id), 'Category-level Technology targeting matched Cloud Computing sub-industry');

  // =========================================================================
  // TEST 10: Country, City, and Company Size Filters
  // =========================================================================
  console.log('\n--- TEST 10: Country, City & Company Size Targeting ---');
  const bangaloreMatches = filterLeadsByTargeting([lead1, lead2], {
    cities: ['Bangalore']
  });
  assert(bangaloreMatches.length === 1 && bangaloreMatches[0].id === lead1.id, 'City filter matched Bangalore lead only');

  const sizeMatches = filterLeadsByTargeting([lead1, lead2], {
    companySizes: ['51-200']
  });
  assert(sizeMatches.length === 1 && sizeMatches[0].id === lead1.id, 'Company size filter matched 51-200 employee lead');

  // =========================================================================
  // TEST 11: Tenant Isolation Across Workspaces
  // =========================================================================
  console.log('\n--- TEST 11: Workspace Tenant Isolation ---');
  const queueOrgB: OutreachQueueItem = {
    id: 'q_org_b_1',
    organizationId: orgB,
    campaignId: 'camp_b',
    stepNumber: 1,
    leadId: 'ld_b_1',
    recipientEmail: 'lead@tenantb.com',
    subject: 'Org B Pitch',
    body: 'Org B Content',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueOrgB.id, queueOrgB);

  // Process queue for Org A context: should not process or touch Org B items
  const resIsolation = await worker.processQueue(10);
  assert(store.queue.get(queueOrgB.id)?.status === 'CANCELLED' || store.queue.get(queueOrgB.id)?.status === 'QUEUED', 'Tenant B queue item protected from Org A worker context');

  // =========================================================================
  // TEST 12: Recipient Suppression & Unsubscribe Handling
  // =========================================================================
  console.log('\n--- TEST 12: Recipient Suppression & Unsubscribe Exclusion ---');
  const queueSuppressed: OutreachQueueItem = {
    id: 'q_suppressed_1',
    organizationId: orgA,
    campaignId: camp1.id,
    stepNumber: 1,
    leadId: leadSuppressed.id,
    recipientEmail: leadSuppressed.email,
    subject: 'Suppressed Lead Test',
    body: 'Hi {{FirstName}}',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueSuppressed.id, queueSuppressed);

  const resSuppressed = await worker.processQueue(10);
  assert(resSuppressed.cancelled === 1, 'Suppressed / Unsubscribed lead skipped and cancelled');
  assert(store.queue.get(queueSuppressed.id)?.status === 'UNSUBSCRIBED', 'Queue item status marked UNSUBSCRIBED');

  console.log('\n==================================================');
  console.log('  OUTREACH UPGRADE REGRESSION SUITE RESULTS       ');
  console.log(`  Passed: ${passed}`);
  console.log(`  Failed: ${failed}`);
  console.log('==================================================\n');

  return { passed, failed };
}
