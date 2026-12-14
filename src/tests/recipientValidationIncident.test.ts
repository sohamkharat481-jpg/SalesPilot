import { OutreachWorker, OutreachWorkerContext } from '../backend/outreachWorker';
import { 
  OutreachCampaign, 
  OutreachStep, 
  OutreachQueueItem, 
  OutreachMessage, 
  OutreachEvent,
  QueueItemStatus 
} from '../types/outreach';
import { Lead } from '../types';
import { 
  evaluateRecipientMatch, 
  evaluateRecipientBatch, 
  isAggregatorOrDirectoryDomain, 
  isGenericSupportEmail, 
  KNOWN_AGGREGATOR_DOMAINS 
} from '../lib/recipientValidation';
import { 
  isEmailRelevantToBusiness, 
  extractNormalizedDomain 
} from '../backend/emailDiscoveryService';
import { validateWebsite } from '../backend/leadProviders';

export async function runRecipientValidationIncidentTestSuite(): Promise<{ passed: number; failed: number }> {
  console.log('\n--- STARTING RECIPIENT VALIDATION & INCIDENT REGRESSION SUITE ---');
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

  const orgA = 'org_restaurant_test_alpha';
  const orgB = 'org_growcurve_saas';

  // In-memory test store
  const store = {
    campaigns: new Map<string, OutreachCampaign>(),
    steps: new Map<string, OutreachStep[]>(),
    leads: new Map<string, Lead>(),
    queue: new Map<string, OutreachQueueItem>(),
    messages: [] as OutreachMessage[],
    events: [] as OutreachEvent[],
    sentEmails: [] as Array<{ to: string; subject: string; body: string }>,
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
        return s.filter(st => st.organizationId === orgId);
      },
      getLeadById: async (leadId: string, orgId: string) => {
        const l = store.leads.get(leadId);
        if (!l || (l as any).organizationId !== orgId) return null;
        return { ...l };
      },
      getQueueItemsToProcess: async (limit = 20) => {
        const now = Date.now();
        const items = Array.from(store.queue.values()).filter(q => {
          if (q.status !== 'QUEUED') return false;
          const sched = new Date(q.scheduledAt).getTime();
          return sched <= now;
        });
        return items.slice(0, limit);
      },
      claimQueueItem: async (id: string, orgId: string) => {
        const item = store.queue.get(id);
        if (!item || item.organizationId !== orgId) return null;
        if (item.status !== 'QUEUED') return null;
        item.status = 'PROCESSING';
        item.updatedAt = new Date().toISOString();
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
      saveReply: async () => {},
      cancelPendingQueueItemsForLead: async () => 0,
      logEvent: async (evt: OutreachEvent) => {
        store.events.push(evt);
      },
      getGmailAccount: async (orgId: string) => {
        return store.gmailAccounts.get(orgId) || null;
      },
      sendGmailMessage: async (account: any, to: string, subject: string, body: string) => {
        store.sentEmails.push({ to, subject, body });
        return {
          providerMessageId: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          threadId: `thread_${Date.now()}`
        };
      },
      updateCampaignStatus: async (campId: string, status: any) => {
        const c = store.campaigns.get(campId);
        if (c) c.status = status;
      }
    };
  }

  // Set up authorized sender for orgA
  store.gmailAccounts.set(orgA, {
    email: 'outbound@restaurantpilot.com',
    status: 'ACTIVE',
    accessToken: 'mock_token',
    reauthRequired: false
  });

  store.gmailAccounts.set(orgB, {
    email: 'alex@growcurve.com',
    status: 'ACTIVE',
    accessToken: 'mock_token_growcurve',
    reauthRequired: false
  });

  // =========================================================================
  // TEST 1: Guwahati Heights versus EazyDiner Mismatch Detection
  // =========================================================================
  console.log('\n--- TEST 1: Guwahati Heights vs EazyDiner ---');
  const guwahatiHeightsLead: Lead = {
    id: 'lead_guwahati_heights',
    name: 'Guwahati Heights',
    company: 'Guwahati Heights',
    email: 'support@eazydiner.com', // Mismatched aggregator support email
    emailStatus: 'VERIFIED',
    emailSource: 'WEBSITE_CRAWLER',
    website: 'https://www.eazydiner.com/guwahati/guwahati-heights-beltola',
    enrichment: {
      website: 'https://www.eazydiner.com/guwahati/guwahati-heights-beltola',
      industry: 'Restaurants & Hospitality'
    },
    status: 'READY'
  };
  (guwahatiHeightsLead as any).organizationId = orgA;
  store.leads.set(guwahatiHeightsLead.id, guwahatiHeightsLead);

  const evalGuwahati = evaluateRecipientMatch(guwahatiHeightsLead);
  assert(evalGuwahati.matchStatus === 'AGGREGATOR_MISMATCH', 'Guwahati Heights with support@eazydiner.com flags AGGREGATOR_MISMATCH');
  assert(evalGuwahati.isSafeToDispatch === false, 'isSafeToDispatch is strictly FALSE for aggregator domain');
  assert(evalGuwahati.isAggregatorDomain === true, 'isAggregatorDomain flag is TRUE');
  assert(evalGuwahati.reason.includes('EazyDiner'), 'Reason explicitly mentions EazyDiner');
  assert(evalGuwahati.reason.includes('strictly prohibited'), 'Reason notes dispatch is strictly prohibited');

  // Verify OutreachWorker halts dispatch and NEVER calls sendGmailMessage
  const campGuwahati: OutreachCampaign = {
    id: 'camp_guwahati_pitch',
    organizationId: orgA,
    name: 'Guwahati Dining Partners Outbound',
    status: 'PROCESSING',
    targetLeadIds: [guwahatiHeightsLead.id],
    dailyLimit: 10,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(campGuwahati.id, campGuwahati);

  const queueItemGuwahati: OutreachQueueItem = {
    id: 'q_guwahati_1',
    organizationId: orgA,
    campaignId: campGuwahati.id,
    stepNumber: 1,
    leadId: guwahatiHeightsLead.id,
    recipientEmail: guwahatiHeightsLead.email,
    recipientName: guwahatiHeightsLead.name,
    subject: 'Partnership proposition for {{Company}}',
    body: 'Hi {{FirstName}},\n\nWe want to help {{Company}} drive 30% more diners this season.',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 5000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(queueItemGuwahati.id, queueItemGuwahati);

  const worker = new OutreachWorker(createMockWorkerContext());
  const resGuwahati = await worker.processQueue(5);
  assert(resGuwahati.failed === 1 && resGuwahati.sent === 0, 'OutreachWorker blocked dispatch to support@eazydiner.com');
  assert(store.sentEmails.length === 0, 'Zero emails dispatched to Gmail');
  const storedGuwahatiQueue = store.queue.get(queueItemGuwahati.id);
  assert(storedGuwahatiQueue?.status === 'FAILED', 'Queue item marked FAILED');
  assert(storedGuwahatiQueue?.error?.includes('AGGREGATOR_MISMATCH') === true, 'Queue item error explicitly states AGGREGATOR_MISMATCH');

  // =========================================================================
  // TEST 2: Olive Garden versus Magicpin Support Mismatch Detection
  // =========================================================================
  console.log('\n--- TEST 2: Olive Garden vs Magicpin Support ---');
  const oliveGardenLead: Lead = {
    id: 'lead_olive_garden',
    name: 'Olive Garden',
    company: 'Olive Garden',
    email: 'support@magicpin.in', // Mismatched Magicpin Support
    emailStatus: 'VERIFIED',
    emailSource: 'WEBSITE_CRAWLER',
    website: 'https://magicpin.in/Delhi/Olive-Garden/store',
    enrichment: {
      website: 'https://magicpin.in/Delhi/Olive-Garden/store',
      industry: 'Restaurants'
    },
    status: 'READY'
  };
  (oliveGardenLead as any).organizationId = orgA;
  store.leads.set(oliveGardenLead.id, oliveGardenLead);

  const evalOliveGarden = evaluateRecipientMatch(oliveGardenLead);
  assert(evalOliveGarden.matchStatus === 'AGGREGATOR_MISMATCH', 'Olive Garden with support@magicpin.in flags AGGREGATOR_MISMATCH');
  assert(evalOliveGarden.isSafeToDispatch === false, 'isSafeToDispatch is FALSE for Magicpin');
  assert(evalOliveGarden.reason.includes('Magicpin'), 'Reason notes Magicpin');

  // Test care@magicpin.in and help@magicpin.com
  const evalCareMagicpin = evaluateRecipientMatch(oliveGardenLead, 'care@magicpin.in');
  assert(evalCareMagicpin.matchStatus === 'AGGREGATOR_MISMATCH', 'care@magicpin.in flags AGGREGATOR_MISMATCH');
  const evalHelpMagicpin = evaluateRecipientMatch(oliveGardenLead, 'help@magicpin.com');
  assert(evalHelpMagicpin.matchStatus === 'AGGREGATOR_MISMATCH', 'help@magicpin.com flags AGGREGATOR_MISMATCH');

  // Verify email discovery service rejects magicpin as business email for Olive Garden
  const isRelevantMagicpin = isEmailRelevantToBusiness('support@magicpin.in', 'magicpin.in', 'Olive Garden');
  assert(isRelevantMagicpin === false, 'isEmailRelevantToBusiness rejects support@magicpin.in for Olive Garden even if domain was magicpin');

  // =========================================================================
  // TEST 3: Similar Business Names Differentiation
  // =========================================================================
  console.log('\n--- TEST 3: Similar Business Names Differentiation ---');
  // "The Olive Tree Cafe" should not match "olivegarden.com"
  const oliveTreeLead: Lead = {
    id: 'lead_olive_tree',
    company: 'The Olive Tree Cafe',
    email: 'info@olivegarden.com',
    status: 'READY'
  };
  const evalOliveTree = evaluateRecipientMatch(oliveTreeLead);
  assert(evalOliveTree.matchStatus === 'UNCERTAIN_ASSOCIATION' || evalOliveTree.matchStatus === 'GENERIC_SUPPORT', 'Olive Tree Cafe with olivegarden.com email requires review / is uncertain');

  // Legitimate Olive Garden corporate email should verify
  const genuineOliveGardenLead: Lead = {
    id: 'lead_genuine_og',
    company: 'Olive Garden',
    email: 'manager@olivegarden.com',
    website: 'https://www.olivegarden.com',
    status: 'READY'
  };
  const evalGenuineOg = evaluateRecipientMatch(genuineOliveGardenLead);
  assert(evalGenuineOg.matchStatus === 'VERIFIED_MATCH', 'manager@olivegarden.com for Olive Garden is VERIFIED_MATCH');
  assert(evalGenuineOg.isSafeToDispatch === true, 'Genuine corporate email is safe to dispatch');

  // =========================================================================
  // TEST 4: Generic Support Addresses Handling
  // =========================================================================
  console.log('\n--- TEST 4: Generic Support Addresses ---');
  assert(isGenericSupportEmail('support@acme.com') === true, 'support@ is identified as generic support');
  assert(isGenericSupportEmail('care@acme.com') === true, 'care@ is identified as generic support');
  assert(isGenericSupportEmail('help@acme.com') === true, 'help@ is identified as generic support');
  assert(isGenericSupportEmail('info@acme.com') === true, 'info@ is identified as generic support');
  assert(isGenericSupportEmail('contact@acme.com') === true, 'contact@ is identified as generic support');
  assert(isGenericSupportEmail('sarah.miller@acme.com') === false, 'Named corporate email is NOT generic support');

  // Generic support on verified domain
  const genericOnDomainLead: Lead = {
    id: 'lead_generic_domain',
    company: 'CloudWorks Tech',
    email: 'info@cloudworks.com',
    website: 'https://cloudworks.com',
    status: 'READY'
  };
  const evalGenericDomain = evaluateRecipientMatch(genericOnDomainLead);
  assert(evalGenericDomain.matchStatus === 'GENERIC_SUPPORT', 'info@ on verified domain classified as GENERIC_SUPPORT');
  assert(evalGenericDomain.isGenericRole === true, 'isGenericRole is true');

  // =========================================================================
  // TEST 5: Multiple Contacts Belonging to One Business
  // =========================================================================
  console.log('\n--- TEST 5: Multiple Contacts for One Business ---');
  const bizLeadDirect: Lead = {
    id: 'lead_contact_direct',
    company: 'Starlight Bistro',
    name: 'Priya Sharma (Owner)',
    email: 'priya@starlightbistro.in',
    website: 'https://starlightbistro.in',
    status: 'READY'
  };
  const bizLeadDesk: Lead = {
    id: 'lead_contact_desk',
    company: 'Starlight Bistro',
    name: 'Front Desk',
    email: 'reservations@starlightbistro.in',
    website: 'https://starlightbistro.in',
    status: 'READY'
  };
  (bizLeadDirect as any).organizationId = orgA;
  (bizLeadDesk as any).organizationId = orgA;
  store.leads.set(bizLeadDirect.id, bizLeadDirect);
  store.leads.set(bizLeadDesk.id, bizLeadDesk);

  const evalDirect = evaluateRecipientMatch(bizLeadDirect);
  const evalDesk = evaluateRecipientMatch(bizLeadDesk);

  assert(evalDirect.matchStatus === 'VERIFIED_MATCH', 'Direct owner email is VERIFIED_MATCH');
  assert(evalDesk.matchStatus === 'GENERIC_SUPPORT', 'Reservations role email is GENERIC_SUPPORT');
  assert(evalDirect.isSafeToDispatch === true && evalDesk.isSafeToDispatch === true, 'Both are safe for legitimate business domain');

  // =========================================================================
  // TEST 6: Incorrect Lead-to-Email Associations
  // =========================================================================
  console.log('\n--- TEST 6: Incorrect Lead-to-Email Associations ---');
  // Retail lead with zomato partner email
  const retailZomatoLead: Lead = {
    id: 'lead_retail_zomato',
    company: 'Bakehouse Deli',
    email: 'merchant@zomato.com',
    status: 'READY'
  };
  const evalRetailZomato = evaluateRecipientMatch(retailZomatoLead);
  assert(evalRetailZomato.matchStatus === 'AGGREGATOR_MISMATCH', 'merchant@zomato.com flags AGGREGATOR_MISMATCH');
  assert(evalRetailZomato.isSafeToDispatch === false, 'Cannot dispatch to Zomato email');

  // Lead with completely unrelated domain
  const mismatchedDomainLead: Lead = {
    id: 'lead_mismatched_corp',
    company: 'Acme Software',
    email: 'sales@tataelxsi.com',
    status: 'READY'
  };
  const evalMismatchedDomain = evaluateRecipientMatch(mismatchedDomainLead);
  assert(evalMismatchedDomain.matchStatus === 'UNCERTAIN_ASSOCIATION', 'Unrelated domain requires manual confirmation');

  // =========================================================================
  // TEST 7: Batch Evaluation & Exclusion
  // =========================================================================
  console.log('\n--- TEST 7: Batch Evaluation ---');
  const batchLeads: Lead[] = [
    guwahatiHeightsLead,
    oliveGardenLead,
    genuineOliveGardenLead,
    bizLeadDirect
  ];
  const batchResult = evaluateRecipientBatch(batchLeads);
  assert(batchResult.total === 4, 'Batch evaluated 4 leads');
  assert(batchResult.aggregatorMismatchCount === 2, 'Found 2 aggregator mismatches (Guwahati & Olive Garden)');
  assert(batchResult.verifiedCount === 2, 'Found 2 verified corporate matches');
  assert(batchResult.hasFatalMismatches === true, 'hasFatalMismatches is TRUE');
  assert(batchResult.fatalMismatchLeads.length === 2, 'fatalMismatchLeads contains 2 items');

  // =========================================================================
  // TEST 8: Website Validator Rejects Aggregator URLs
  // =========================================================================
  console.log('\n--- TEST 8: Website Validator Rejects Aggregators ---');
  const valEazyDiner = await validateWebsite('https://www.eazydiner.com/guwahati/restaurant');
  assert(valEazyDiner.isValid === false, 'validateWebsite rejects EazyDiner as official business website');
  assert(valEazyDiner.reason.includes('aggregator/directory'), 'Reason identifies aggregator');

  const valMagicpin = await validateWebsite('https://magicpin.in/Delhi/Olive-Garden');
  assert(valMagicpin.isValid === false, 'validateWebsite rejects Magicpin as official business website');

  const valZomato = await validateWebsite('https://www.zomato.com/bangalore/restaurants');
  assert(valZomato.isValid === false, 'validateWebsite rejects Zomato as official business website');

  // =========================================================================
  // TEST 9: Scheduled Campaigns Survive Restart & Enforce Safety
  // =========================================================================
  console.log('\n--- TEST 9: Scheduled Campaigns After Restart ---');
  // Create a scheduled campaign with an aggregator lead and a legitimate lead
  const campScheduled: OutreachCampaign = {
    id: 'camp_scheduled_safety',
    organizationId: orgA,
    name: 'Scheduled Dining Outreach',
    status: 'SCHEDULED',
    targetLeadIds: [guwahatiHeightsLead.id, bizLeadDirect.id],
    dailyLimit: 20,
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(campScheduled.id, campScheduled);

  // Queue items simulating wake-up after restart
  const qItemAggregator: OutreachQueueItem = {
    id: 'q_restart_aggregator',
    organizationId: orgA,
    campaignId: campScheduled.id,
    stepNumber: 1,
    leadId: guwahatiHeightsLead.id,
    recipientEmail: guwahatiHeightsLead.email,
    recipientName: guwahatiHeightsLead.name,
    subject: 'Special offer for {{Company}}',
    body: 'Hi {{FirstName}},\n\nOffer for {{Company}}.',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  const qItemGenuine: OutreachQueueItem = {
    id: 'q_restart_genuine',
    organizationId: orgA,
    campaignId: campScheduled.id,
    stepNumber: 1,
    leadId: bizLeadDirect.id,
    recipientEmail: bizLeadDirect.email,
    recipientName: bizLeadDirect.name,
    subject: 'Special offer for {{Company}}',
    body: 'Hi {{FirstName}},\n\nOffer for {{Company}}.',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(qItemAggregator.id, qItemAggregator);
  store.queue.set(qItemGenuine.id, qItemGenuine);

  // Fresh worker instance after restart
  const freshWorker = new OutreachWorker(createMockWorkerContext());
  const restartRun = await freshWorker.processQueue(10);

  assert(restartRun.processed === 2, 'Worker processed both queue items');
  assert(restartRun.failed === 1, 'Aggregator item was failed/blocked');
  assert(restartRun.sent === 1, 'Genuine item was sent successfully');

  const postRestartAggItem = store.queue.get(qItemAggregator.id);
  assert(postRestartAggItem?.status === 'FAILED', 'Aggregator item status is FAILED');
  assert(postRestartAggItem?.error?.includes('AGGREGATOR_MISMATCH') === true, 'Aggregator item error cites AGGREGATOR_MISMATCH');

  const postRestartGenuineItem = store.queue.get(qItemGenuine.id);
  assert(postRestartGenuineItem?.status === 'SENT', 'Genuine business item status is SENT');

  // Verify sent message went ONLY to priya@starlightbistro.in, NEVER to support@eazydiner.com
  const dispatchedToEazyDiner = store.sentEmails.some(e => e.to === 'support@eazydiner.com');
  const dispatchedToGenuine = store.sentEmails.some(e => e.to === 'priya@starlightbistro.in');
  assert(dispatchedToEazyDiner === false, 'CRITICAL: No email was ever sent to EazyDiner');
  assert(dispatchedToGenuine === true, 'Genuine email delivered to business owner');

  // =========================================================================
  // TEST 10: Unrelated GrowCurve SaaS Campaigns Remain Intact
  // =========================================================================
  console.log('\n--- TEST 10: GrowCurve SaaS Campaigns Unaffected ---');
  const growCurveLead: Lead = {
    id: 'lead_growcurve_target',
    name: 'Marcus Vance',
    company: 'Apex Cloud Solutions',
    email: 'marcus@apexcloud.io',
    website: 'https://apexcloud.io',
    status: 'READY'
  };
  (growCurveLead as any).organizationId = orgB;
  store.leads.set(growCurveLead.id, growCurveLead);

  const growCurveCamp: OutreachCampaign = {
    id: 'camp_growcurve_q4',
    organizationId: orgB,
    name: 'GrowCurve Enterprise Outbound Q4',
    status: 'PROCESSING',
    targetLeadIds: [growCurveLead.id],
    dailyLimit: 50,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.campaigns.set(growCurveCamp.id, growCurveCamp);

  const qGrowCurve: OutreachQueueItem = {
    id: 'q_growcurve_1',
    organizationId: orgB,
    campaignId: growCurveCamp.id,
    stepNumber: 1,
    leadId: growCurveLead.id,
    recipientEmail: growCurveLead.email,
    recipientName: growCurveLead.name,
    subject: 'Scaling outbound for {{Company}}',
    body: 'Hi {{FirstName}},\n\nSaw what {{Company}} is building.',
    status: 'QUEUED',
    scheduledAt: new Date(Date.now() - 2000).toISOString(),
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store.queue.set(qGrowCurve.id, qGrowCurve);

  const growCurveEval = evaluateRecipientMatch(growCurveLead);
  assert(growCurveEval.matchStatus === 'VERIFIED_MATCH', 'GrowCurve SaaS target evaluated as VERIFIED_MATCH');
  assert(growCurveEval.isSafeToDispatch === true, 'GrowCurve dispatch is safe');

  const growCurveRun = await freshWorker.processQueue(5);
  assert(growCurveRun.sent >= 1, 'GrowCurve campaign dispatch proceeded normally');
  assert(store.queue.get(qGrowCurve.id)?.status === 'SENT', 'GrowCurve queue item marked SENT');
  assert(store.sentEmails.some(e => e.to === 'marcus@apexcloud.io') === true, 'GrowCurve email reached valid recipient');

  console.log('\n==================================================');
  console.log('  RECIPIENT VALIDATION REGRESSION SUITE RESULTS   ');
  console.log(`        Passed: ${passed}  Failed: ${failed}`);
  console.log('==================================================\n');

  return { passed, failed };
}
