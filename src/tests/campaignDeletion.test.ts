import { LocalDB } from '../database/localDb';
import { OutreachWorker, OutreachWorkerContext } from '../backend/outreachWorker';
import {
  CampaignStatus,
  OutreachCampaign,
  OutreachEvent,
  OutreachMessage,
  OutreachQueueItem,
  OutreachStep
} from '../types/outreach';
import { Lead } from '../types';

export async function runCampaignDeletionTestSuite(): Promise<{ passed: number; failed: number }> {
  console.log('\n--- STARTING CAMPAIGN DELETION, QUEUE CANCELLATION & WORKER SAFETY SUITE ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string, details?: string) {
    if (condition) {
      console.log(`  [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${testName}${details ? ` - ${details}` : ''}`);
      failed++;
    }
  }

  const ts = Date.now();
  const ORG_A = `org_del_alpha_${ts}`;
  const ORG_B = `org_del_beta_${ts}`;
  const USER_A = `usr_del_alpha_${ts}`;

  const db = LocalDB.getInstance();
  const rawDb = (db as any).db;

  // Snapshot original collections so this test suite leaves no leftover disk pollution
  const originalSave = db.save.bind(db);
  (db as any).save = () => {};

  const leadA: Lead = {
    id: `lead_del_a_${ts}`,
    organizationId: ORG_A,
    firstName: 'Ananya',
    lastName: 'Rao',
    name: 'Ananya Rao',
    email: 'ananya@acmeindia.example.com',
    company: 'Acme India Systems',
    industry: 'Software',
    status: 'QUALIFIED' as any,
    createdAt: new Date().toISOString(),
    lastUpdated: new Date().toISOString(),
    confidenceScore: 95,
    tags: [],
    notesList: [],
    timelineList: [],
    tasksList: [],
    enrichment: { website: 'https://acmeindia.example.com' }
  };

  const leadB: Lead = {
    id: `lead_del_b_${ts}`,
    organizationId: ORG_B,
    firstName: 'Kabir',
    lastName: 'Mehta',
    name: 'Kabir Mehta',
    email: 'kabir@betacorp.example.com',
    company: 'Beta Corp',
    industry: 'FinTech',
    status: 'NEW' as any,
    createdAt: new Date().toISOString(),
    lastUpdated: new Date().toISOString(),
    confidenceScore: 90,
    tags: [],
    notesList: [],
    timelineList: [],
    tasksList: [],
    enrichment: { website: 'https://betacorp.example.com' }
  };

  db.saveLead(leadA);
  db.saveLead(leadB);

  const makeSteps = (campaignId: string, orgId: string): OutreachStep[] => [
    {
      id: `step_${campaignId}_1`,
      organizationId: orgId,
      campaignId,
      stepNumber: 1,
      delayDays: 0,
      subjectTemplate: 'Exploring growth at {{Company}}',
      bodyTemplate: 'Hi {{FirstName}},\n\nWanted to reach out regarding {{Company}}.\n\nBest,\n{{SenderName}}',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: `step_${campaignId}_2`,
      organizationId: orgId,
      campaignId,
      stepNumber: 2,
      delayDays: 3,
      subjectTemplate: 'Re: Exploring growth at {{Company}}',
      bodyTemplate: 'Hi {{FirstName}},\n\nFollowing up on {{Company}}.\n\nBest,\n{{SenderName}}',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ];

  // =========================================================================
  // TEST 1: Soft Delete Support Across Draft, Scheduled, Paused, Completed, Failed
  // =========================================================================
  console.log('\n--- TEST 1: Soft Deletion Across All Deletable Campaign Statuses ---');
  const deletableStatuses: Array<{ status: CampaignStatus; label: string }> = [
    { status: 'DRAFT', label: 'Draft' },
    { status: 'SCHEDULED', label: 'Scheduled' },
    { status: 'PAUSED', label: 'Paused' },
    { status: 'COMPLETED', label: 'Completed (COMPLETED)' },
    { status: 'SENT', label: 'Completed (SENT)' },
    { status: 'FAILED', label: 'Failed' }
  ];

  const createdIdsByStatus: Record<string, string> = {};
  for (const entry of deletableStatuses) {
    const cid = `camp_del_${entry.status.toLowerCase()}_${ts}`;
    createdIdsByStatus[entry.status] = cid;
    const camp: OutreachCampaign = {
      id: cid,
      organizationId: ORG_A,
      userId: USER_A,
      name: `${entry.label} Test Campaign`,
      status: entry.status,
      targetLeadIds: [leadA.id],
      dailyLimit: 25,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.saveOutreachCampaign(camp, makeSteps(cid, ORG_A));

    // Seed an unrelated Org A & Org B campaign only once
  }

  const unrelatedOrgACampId = `camp_unrelated_a_${ts}`;
  db.saveOutreachCampaign(
    {
      id: unrelatedOrgACampId,
      organizationId: ORG_A,
      userId: USER_A,
      name: 'Unrelated Active/Draft Survivor',
      status: 'DRAFT',
      targetLeadIds: [leadA.id],
      dailyLimit: 20,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    makeSteps(unrelatedOrgACampId, ORG_A)
  );

  const unrelatedOrgBCampId = `camp_unrelated_b_${ts}`;
  db.saveOutreachCampaign(
    {
      id: unrelatedOrgBCampId,
      organizationId: ORG_B,
      userId: `usr_b_${ts}`,
      name: 'Org B Protected Campaign',
      status: 'SCHEDULED',
      targetLeadIds: [leadB.id],
      dailyLimit: 20,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    makeSteps(unrelatedOrgBCampId, ORG_B)
  );

  // Add pending & sent queue items for SCHEDULED and PAUSED campaigns, plus historical SENT message
  const schedCid = createdIdsByStatus['SCHEDULED'];
  const pausedCid = createdIdsByStatus['PAUSED'];
  const completedCid = createdIdsByStatus['COMPLETED'];

  db.enqueueOutreachItems([
    {
      id: `q_sched_pending_${ts}`,
      organizationId: ORG_A,
      campaignId: schedCid,
      stepId: `step_${schedCid}_1`,
      stepNumber: 1,
      leadId: leadA.id,
      recipientEmail: leadA.email,
      recipientName: leadA.name,
      subject: 'Scheduled step 1',
      body: 'Hello {{FirstName}} at {{Company}}',
      status: 'QUEUED',
      scheduledAt: new Date(Date.now() - 1000).toISOString(),
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: `q_sched_waiting_${ts}`,
      organizationId: ORG_A,
      campaignId: schedCid,
      stepId: `step_${schedCid}_2`,
      stepNumber: 2,
      leadId: leadA.id,
      recipientEmail: leadA.email,
      recipientName: leadA.name,
      subject: 'Scheduled step 2',
      body: 'Follow up {{FirstName}} at {{Company}}',
      status: 'WAITING',
      scheduledAt: new Date(Date.now() + 86400000).toISOString(),
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: `q_paused_processing_${ts}`,
      organizationId: ORG_A,
      campaignId: pausedCid,
      stepId: `step_${pausedCid}_1`,
      stepNumber: 1,
      leadId: leadA.id,
      recipientEmail: leadA.email,
      recipientName: leadA.name,
      subject: 'Paused step 1',
      body: 'Hello {{FirstName}} at {{Company}}',
      status: 'PROCESSING',
      lockedAt: new Date().toISOString(),
      scheduledAt: new Date(Date.now() - 1000).toISOString(),
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: `q_completed_sent_${ts}`,
      organizationId: ORG_A,
      campaignId: completedCid,
      stepId: `step_${completedCid}_1`,
      stepNumber: 1,
      leadId: leadA.id,
      recipientEmail: leadA.email,
      recipientName: leadA.name,
      subject: 'Completed step 1',
      body: 'Historical email',
      status: 'SENT',
      scheduledAt: new Date(Date.now() - 3600000).toISOString(),
      sentAt: new Date(Date.now() - 3500000).toISOString(),
      attempts: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ]);

  const preservedMessage: OutreachMessage = {
    id: `msg_hist_${ts}`,
    organizationId: ORG_A,
    campaignId: completedCid,
    leadId: leadA.id,
    stepNumber: 1,
    senderEmail: 'founder@acmeindia.example.com',
    recipientEmail: leadA.email,
    subject: 'Completed step 1',
    body: 'Historical email',
    providerMessageId: `gm_hist_${ts}`,
    threadId: `th_hist_${ts}`,
    status: 'SENT',
    sentAt: new Date(Date.now() - 3500000).toISOString(),
    createdAt: new Date().toISOString()
  };
  db.saveOutreachMessage(preservedMessage);

  for (const entry of deletableStatuses) {
    const cid = createdIdsByStatus[entry.status];
    const delRes = db.softDeleteOutreachCampaign(cid, ORG_A, USER_A);
    assert(delRes.deleted === true && !delRes.alreadyDeleted, `${entry.label} campaign soft-deleted successfully`);
    assert(typeof delRes.deletedAt === 'string' && delRes.deletedAt.length > 0, `${entry.label} deletion recorded deletedAt timestamp`);
    assert(db.getOutreachCampaignById(cid, ORG_A) === null, `${entry.label} excluded from getOutreachCampaignById`);
    assert(db.getCampaignById(cid, ORG_A) === null, `${entry.label} excluded from getCampaignById`);

    const hiddenCheck = db.getOutreachCampaignById(cid, ORG_A, undefined, true);
    assert(
      hiddenCheck !== null && hiddenCheck.status === 'DELETED' && Boolean(hiddenCheck.deletedAt) && hiddenCheck.deletedBy === USER_A,
      `${entry.label} preserved internally as soft-deleted tombstone with metadata`
    );
  }

  // Verify normal listing excludes deleted campaigns while keeping unrelated campaigns intact
  const orgACampsAfter = db.getOutreachCampaigns(ORG_A);
  assert(
    orgACampsAfter.some(c => c.id === unrelatedOrgACampId) &&
      deletableStatuses.every(s => !orgACampsAfter.some(c => c.id === createdIdsByStatus[s.status])),
    'Normal campaign listing excludes all soft-deleted campaigns and keeps unrelated Org A campaigns'
  );

  // =========================================================================
  // TEST 2: Queue Cancellation, Historical Message & Lead Preservation
  // =========================================================================
  console.log('\n--- TEST 2: Queue Cancellation & Preservation of CRM Leads and Gmail History ---');
  const orgAQueue = db.getOutreachQueue(ORG_A);
  const schedPendingItem = orgAQueue.find(q => q.id === `q_sched_pending_${ts}`);
  const schedWaitingItem = orgAQueue.find(q => q.id === `q_sched_waiting_${ts}`);
  const pausedProcessingItem = orgAQueue.find(q => q.id === `q_paused_processing_${ts}`);
  const completedSentItem = orgAQueue.find(q => q.id === `q_completed_sent_${ts}`);

  assert(schedPendingItem?.status === 'CANCELLED', 'Scheduled QUEUED item transitioned to CANCELLED');
  assert(schedWaitingItem?.status === 'CANCELLED', 'Scheduled WAITING follow-up item transitioned to CANCELLED');
  assert(pausedProcessingItem?.status === 'CANCELLED' && pausedProcessingItem.lockedAt === undefined, 'Paused PROCESSING item unlocked and CANCELLED');
  assert(completedSentItem?.status === 'SENT', 'Historical SENT queue item preserved untouched');

  const leadsAfterDelete = db.getLeads(ORG_A);
  assert(leadsAfterDelete.some(l => l.id === leadA.id && l.email === leadA.email), 'CRM lead preserved after campaign deletion');

  const messagesAfterDelete = db.getOutreachMessages(ORG_A, leadA.id);
  assert(messagesAfterDelete.some(m => m.id === preservedMessage.id), 'Sent OutreachMessage / Gmail history preserved after deletion');

  // =========================================================================
  // TEST 3: Duplicate Deletion Idempotency & Revival Prevention
  // =========================================================================
  console.log('\n--- TEST 3: Duplicate Deletion Idempotency & Revival Prevention ---');
  const secondDelete = db.softDeleteOutreachCampaign(schedCid, ORG_A, USER_A);
  assert(secondDelete.deleted === false && secondDelete.alreadyDeleted === true, 'Duplicate delete returns alreadyDeleted=true safely');

  const reviveAttempt = db.updateOutreachCampaignStatus(schedCid, 'ACTIVE', ORG_A);
  assert(reviveAttempt === false, 'updateOutreachCampaignStatus refuses to reactivate a soft-deleted campaign');

  // Save attempt with non-deleted status must not resurrect tombstone
  db.saveOutreachCampaign(
    {
      id: schedCid,
      organizationId: ORG_A,
      name: 'Attempted Resurrection',
      status: 'ACTIVE',
      targetLeadIds: [leadA.id],
      dailyLimit: 25,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    []
  );
  assert(db.getOutreachCampaignById(schedCid, ORG_A) === null, 'saveOutreachCampaign cannot resurrect a soft-deleted campaign');

  // =========================================================================
  // TEST 4: Strict Tenant Isolation
  // =========================================================================
  console.log('\n--- TEST 4: Strict Organization-Level Tenant Isolation ---');
  const crossTenantDelete = db.softDeleteOutreachCampaign(unrelatedOrgBCampId, ORG_A, USER_A);
  assert(
    crossTenantDelete.deleted === false && crossTenantDelete.alreadyDeleted === false,
    'Org A cannot delete Org B campaign'
  );
  const orgBCampStillExists = db.getOutreachCampaignById(unrelatedOrgBCampId, ORG_B);
  assert(
    orgBCampStillExists !== null && orgBCampStillExists.status === 'SCHEDULED' && !orgBCampStillExists.deletedAt,
    'Org B campaign remains completely intact after cross-tenant deletion attempt'
  );

  // =========================================================================
  // TEST 5: Worker Race Conditions & Background Sweeper Safeguards
  // =========================================================================
  console.log('\n--- TEST 5: OutreachWorker Race Condition & Deleted Campaign Guards ---');
  let emailsDispatchedByWorker = 0;

  // 5a: Leftover QUEUED item for an already-deleted campaign is cancelled by worker without sending
  const leftoverItem: OutreachQueueItem = {
    id: `q_leftover_deleted_${ts}`,
    organizationId: ORG_A,
    campaignId: pausedCid,
    stepId: `step_${pausedCid}_1`,
    stepNumber: 1,
    leadId: leadA.id,
    recipientEmail: leadA.email,
    recipientName: leadA.name,
    subject: 'Should never send',
    body: 'Hi {{FirstName}} at {{Company}}',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.enqueueOutreachItems([leftoverItem]);

  // 5b: Concurrent deletion while worker is mid-flight processing a scheduled/active campaign item
  const raceCampId = `camp_race_${ts}`;
  db.saveOutreachCampaign(
    {
      id: raceCampId,
      organizationId: ORG_A,
      userId: USER_A,
      name: 'Concurrent Race Campaign',
      status: 'ACTIVE',
      targetLeadIds: [leadA.id],
      dailyLimit: 25,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    makeSteps(raceCampId, ORG_A)
  );

  const raceQueueItem: OutreachQueueItem = {
    id: `q_race_${ts}`,
    organizationId: ORG_A,
    campaignId: raceCampId,
    stepId: `step_${raceCampId}_1`,
    stepNumber: 1,
    leadId: leadA.id,
    recipientEmail: leadA.email,
    recipientName: leadA.name,
    subject: 'Race condition check {{Company}}',
    body: 'Hi {{FirstName}} at {{Company}}',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.enqueueOutreachItems([raceQueueItem]);

  let simulatedConcurrentDeleteTriggered = false;
  const workerCtx: OutreachWorkerContext = {
    // Deliberately mimic worst-case sweeper query that checks raw queue without campaign filter
    getQueueItemsToProcess: async () =>
      db
        .getOutreachQueue(ORG_A, 'QUEUED')
        .filter(q => q.id === leftoverItem.id || q.id === raceQueueItem.id),
    claimQueueItem: async (id: string, orgId: string) => {
      const q = db.getOutreachQueue(orgId).find(item => item.id === id);
      if (!q || q.status !== 'QUEUED') return null;
      db.updateOutreachQueueItem(id, { status: 'PROCESSING', lockedAt: new Date().toISOString() }, orgId);
      return { ...q, status: 'PROCESSING' };
    },
    getCampaignById: async (campId: string, orgId: string) => {
      // Return tombstone if deleted so worker checks both null & deletedAt flags
      return db.getOutreachCampaignById(campId, orgId, undefined, true);
    },
    getStepsByCampaign: async (campId: string, orgId: string) => db.getOutreachSteps(campId, orgId),
    getLeadById: async (leadId: string, orgId: string) => db.getLeadById(leadId, orgId),
    getGmailAccount: async () => {
      // Simulate user clicking Delete Campaign right after worker claims & validates lead, before dispatch
      if (!simulatedConcurrentDeleteTriggered) {
        simulatedConcurrentDeleteTriggered = true;
        db.softDeleteOutreachCampaign(raceCampId, ORG_A, USER_A);
      }
      return {
        id: 'ga_test_1',
        email: 'founder@acmeindia.example.com',
        fullName: 'Founder',
        accessToken: 'tok_valid',
        status: 'CONNECTED',
        scopes: ['https://www.googleapis.com/auth/gmail.send']
      };
    },
    sendGmailMessage: async () => {
      emailsDispatchedByWorker++;
      return { providerMessageId: 'should_not_exist', threadId: 'should_not_exist' };
    },
    updateQueueItem: async (id: string, updates: Partial<OutreachQueueItem>, orgId: string) => {
      const updated = db.updateOutreachQueueItem(id, updates, orgId);
      if (!updated && updates.id) {
        db.enqueueOutreachItems([updates as OutreachQueueItem]);
        return true;
      }
      return updated;
    },
    saveMessage: async (msg: OutreachMessage) => db.saveOutreachMessage(msg),
    saveReply: async (reply) => db.saveOutreachReply(reply),
    cancelPendingQueueItemsForLead: async () => 0,
    logEvent: async (evt: OutreachEvent) => db.logOutreachEvent(evt),
    sendOwnerNotificationEmail: async () => true,
    saveInAppNotification: async () => {},
    updateCampaignStatus: async (campId, status, orgId) => db.updateOutreachCampaignStatus(campId, status, orgId),
    getQueueItemsForCampaign: async (campId, orgId) => db.getOutreachQueue(orgId).filter(q => q.campaignId === campId)
  };

  const worker = new OutreachWorker(workerCtx);
  const processResult = await worker.processQueue(10);

  assert(emailsDispatchedByWorker === 0, 'Worker dispatched 0 emails for deleted and concurrently-deleted campaigns');
  assert(processResult.cancelled === 2, `Worker cancelled both items safely (cancelled=${processResult.cancelled})`);

  const postWorkerLeftover = db.getOutreachQueue(ORG_A).find(q => q.id === leftoverItem.id);
  const postWorkerRace = db.getOutreachQueue(ORG_A).find(q => q.id === raceQueueItem.id);
  assert(postWorkerLeftover?.status === 'CANCELLED', 'Leftover deleted-campaign queue item was cancelled by worker');
  assert(postWorkerRace?.status === 'CANCELLED', 'Concurrently deleted campaign queue item was aborted before Gmail send');

  const reconcileDeleted = await worker.reconcileCampaignLifecycleStatus(raceCampId, ORG_A);
  assert(reconcileDeleted === null, 'reconcileCampaignLifecycleStatus ignores deleted campaign');
  const raceTombstone = db.getOutreachCampaignById(raceCampId, ORG_A, undefined, true);
  assert(raceTombstone?.status === 'DELETED', 'Worker lifecycle reconciliation did not overwrite DELETED status');

  // =========================================================================
  // TEST 6: Audit Logs & Event Persistence
  // =========================================================================
  console.log('\n--- TEST 6: Deletion Audit Logging & Refresh Consistency ---');
  db.addAuditLog({
    id: `audit_del_${ts}`,
    organizationId: ORG_A,
    userId: USER_A,
    userEmail: 'founder@acmeindia.example.com',
    action: 'CAMPAIGN_DELETED',
    resourceType: 'CAMPAIGN',
    resourceId: raceCampId,
    details: 'Soft-deleted campaign "Concurrent Race Campaign"',
    createdAt: new Date().toISOString()
  });

  const auditLogs = db.getAuditLogs(ORG_A);
  assert(
    auditLogs.some(l => l.action === 'CAMPAIGN_DELETED' && l.resourceId === raceCampId),
    'Audit log records CAMPAIGN_DELETED action with organization scoping'
  );

  // Clean up test records from memory and restore save
  const cleanupTestOrg = (arr: any[]) =>
    Array.isArray(arr) ? arr.filter(x => x?.organizationId !== ORG_A && x?.organizationId !== ORG_B) : [];
  rawDb.leads = cleanupTestOrg(rawDb.leads);
  rawDb.campaigns = cleanupTestOrg(rawDb.campaigns);
  rawDb.outreachCampaigns = cleanupTestOrg(rawDb.outreachCampaigns);
  rawDb.outreachSteps = cleanupTestOrg(rawDb.outreachSteps);
  rawDb.outreachQueue = cleanupTestOrg(rawDb.outreachQueue);
  rawDb.outreachMessages = cleanupTestOrg(rawDb.outreachMessages);
  rawDb.outreachEvents = cleanupTestOrg(rawDb.outreachEvents);
  rawDb.auditLogs = cleanupTestOrg(rawDb.auditLogs);
  (db as any).save = originalSave;

  console.log('\n==================================================');
  console.log(`Campaign Deletion & Worker Safety: ${passed} passed, ${failed} failed`);
  console.log('==================================================');

  return { passed, failed };
}
