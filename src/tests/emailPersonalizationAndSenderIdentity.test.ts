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
  normalizePlaceholders, 
  hasUnresolvedRequiredPlaceholders, 
  detectUnresolvedPlaceholders,
  formatSenderSignature,
  SenderProfileContext 
} from '../lib/outreachPersonalization';

export async function runEmailPersonalizationAndSenderIdentityTestSuite(): Promise<{ passed: number; failed: number }> {
  console.log('\n--- STARTING EMAIL PERSONALIZATION & SENDER IDENTITY REGRESSION SUITE ---');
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

  // Sample Leads
  const leadWithFullData: Partial<Lead> = {
    id: 'lead_alpha',
    organizationId: 'org_test_1',
    firstName: 'Priya',
    lastName: 'Sharma',
    name: 'Priya Sharma',
    email: 'priya@techcorp.example.com',
    company: 'TechCorp Solutions',
    industry: 'Financial Technology',
    title: 'Chief Technology Officer',
    city: 'Mumbai',
    country: 'India',
    website: 'https://techcorp.example.com'
  };

  const leadMissingCompany: Partial<Lead> = {
    id: 'lead_beta',
    organizationId: 'org_test_1',
    firstName: 'Rahul',
    lastName: 'Verma',
    name: 'Rahul Verma',
    email: 'rahul@rahulverma.example.com',
    website: 'https://rahulverma.example.com',
    company: '', // Missing company!
    industry: 'Healthcare',
    title: 'Head of Operations',
    city: 'Delhi'
  };

  const leadMissingNameAndJob: Partial<Lead> = {
    id: 'lead_gamma',
    organizationId: 'org_test_1',
    email: 'director@innovate.example.com',
    company: 'Innovate AI',
    industry: '',
    title: ''
  };

  const customSender: SenderProfileContext = {
    senderDisplayName: 'Marcus Vance',
    senderJobTitle: 'Director of Strategic Partnerships',
    businessName: 'Vance Dynamics',
    website: 'https://vancedynamics.com',
    signature: 'Marcus Vance\nDirector of Strategic Partnerships | Vance Dynamics\nhttps://vancedynamics.com',
    senderEmail: 'marcus@vancedynamics.com'
  };

  // =========================================================================
  // TEST 1: Legacy [Company] and Bracket Normalization
  // =========================================================================
  console.log('\n--- TEST 1: Legacy [Company] and Bracket Normalization ---');
  const legacyTemplate = 'Hi [First Name],\n\nI was reviewing [Company] and wanted to connect with your team in [Industry].\n\nBest,\n[Signature]';
  const normalized = normalizePlaceholders(legacyTemplate);
  assert(normalized.includes('{{FirstName}}'), 'Normalized [First Name] to {{FirstName}}');
  assert(normalized.includes('{{Company}}'), 'Normalized [Company] to {{Company}}');
  assert(normalized.includes('{{Industry}}'), 'Normalized [Industry] to {{Industry}}');
  assert(normalized.includes('{{Signature}}'), 'Normalized [Signature] to {{Signature}}');

  const renderedLegacy = renderPersonalizedCopy(legacyTemplate, leadWithFullData, { sender: customSender });
  assert(renderedLegacy.isValid === true, 'Rendered legacy bracket template is valid');
  assert(renderedLegacy.text.includes('TechCorp Solutions'), 'Rendered [Company] as actual company name');
  assert(renderedLegacy.text.includes('Hi Priya,'), 'Rendered [First Name] as Priya');
  assert(renderedLegacy.text.includes('Marcus Vance'), 'Rendered [Signature] using dynamic custom sender');

  // =========================================================================
  // TEST 2: Missing Data Protection: Missing Company Blocks Recipient
  // =========================================================================
  console.log('\n--- TEST 2: Missing Company Information Protection ---');
  const companyTemplate = 'Quick question regarding scaling outbound sequences at {{Company}}.';
  const missingCompanyResult = renderPersonalizedCopy(companyTemplate, leadMissingCompany, { sender: customSender });
  assert(missingCompanyResult.isValid === false, 'Template with missing company is marked INVALID');
  assert(missingCompanyResult.missingRequiredFields.includes('Company'), 'Missing required field list includes "Company"');
  assert(!missingCompanyResult.text.includes('TechCorp'), 'Did not invent company name');
  assert(!missingCompanyResult.text.includes('undefined'), 'Did not output string "undefined"');

  // Also test with legacy [Company] bracket format
  const legacyCompanyTemplate = 'Would love to discuss enterprise features for [Company].';
  const legacyMissingResult = renderPersonalizedCopy(legacyCompanyTemplate, leadMissingCompany, { sender: customSender });
  assert(legacyMissingResult.isValid === false, 'Legacy [Company] with missing company is marked INVALID');
  assert(legacyMissingResult.missingRequiredFields.includes('Company'), 'Legacy missing required fields identifies Company');

  // =========================================================================
  // TEST 3: Optional Fields Use Natural Fallbacks
  // =========================================================================
  console.log('\n--- TEST 3: Optional Fields Natural Fallbacks ---');
  const optionalFieldsTemplate = 'Hi {{FirstName}},\n\nI saw your work as {{JobTitle}} in {{Industry}} around {{Location}} at {{Company}}.\n\nBest,\n{{SenderName}}';
  const fallbackRender = renderPersonalizedCopy(optionalFieldsTemplate, leadMissingNameAndJob, { sender: customSender });
  assert(fallbackRender.isValid === true, 'Lead with company but missing optional fields is VALID');
  assert(fallbackRender.text.includes('Hi there,'), 'Missing FirstName naturally fell back to "there"');
  assert(fallbackRender.text.includes('your role'), 'Missing JobTitle naturally fell back to "your role"');
  assert(fallbackRender.text.includes('your industry'), 'Missing Industry naturally fell back to "your industry"');
  assert(fallbackRender.text.includes('Innovate AI'), 'Preserved valid company name');
  assert(fallbackRender.text.includes('Marcus Vance'), 'Rendered dynamic sender name');

  // =========================================================================
  // TEST 4: Sender Identity and Dynamic Signature Formatting
  // =========================================================================
  console.log('\n--- TEST 4: Sender Identity and Dynamic Signature Formatting ---');
  const defaultSignature = formatSenderSignature(customSender);
  assert(defaultSignature.includes('Marcus Vance'), 'Signature includes sender display name');
  assert(defaultSignature.includes('Director of Strategic Partnerships'), 'Signature includes sender job title');
  assert(defaultSignature.includes('Vance Dynamics'), 'Signature includes business name');
  assert(defaultSignature.includes('https://vancedynamics.com'), 'Signature includes website');

  // Verify legacy founder references are cleanly normalized when a different sender is configured
  const legacyFounderTemplate = 'Hi {{FirstName}},\n\nWould love to connect regarding {{Company}}.\n\nBest,\nSoham | SalesPilot AI';
  const normalizedFounderRender = renderPersonalizedCopy(legacyFounderTemplate, leadWithFullData, { sender: customSender });
  assert(!normalizedFounderRender.text.includes('Soham'), 'Hardcoded founder name was replaced');
  assert(normalizedFounderRender.text.includes('Marcus Vance'), 'Replaced with active sender name Marcus Vance');

  // =========================================================================
  // TEST 5: Unresolved Placeholder Detection
  // =========================================================================
  console.log('\n--- TEST 5: Unresolved Placeholder Detection & Blocking ---');
  const textWithRawDoubleBraces = 'Hello {{UnrecognizedPlaceholder_99}}, welcome!';
  assert(hasUnresolvedRequiredPlaceholders(textWithRawDoubleBraces) === true, 'Double braces detected as unresolved');

  const textWithRawBrackets = 'Hello [UnresolvedBracket_123], welcome!';
  assert(hasUnresolvedRequiredPlaceholders(textWithRawBrackets) === true, 'Bracket placeholders detected as unresolved');

  const cleanText = 'Hello Priya, welcome to Vance Dynamics!';
  assert(hasUnresolvedRequiredPlaceholders(cleanText) === false, 'Clean text has zero unresolved placeholders');
  assert(detectUnresolvedPlaceholders(cleanText).length === 0, 'detectUnresolvedPlaceholders returns empty list for clean text');

  // =========================================================================
  // TEST 6: OutreachWorker Halts Dispatch on Missing Company (Queue Item FAILED)
  // =========================================================================
  console.log('\n--- TEST 6: OutreachWorker Missing Company Safeguard ---');
  let sentMessageCount = 0;
  let loggedEvents: OutreachEvent[] = [];
  let updatedQueueItems: Record<string, { status: string; error?: string }> = {};

  const queueItemsStore: OutreachQueueItem[] = [
    {
      id: 'q_valid',
      organizationId: 'org_test_1',
      campaignId: 'camp_1',
      leadId: 'lead_alpha',
      stepId: 'step_1',
      stepNumber: 1,
      recipientEmail: leadWithFullData.email!,
      recipientName: leadWithFullData.name,
      subject: 'Exploring automation at {{Company}}',
      body: 'Hi {{FirstName}},\n\nI was reviewing {{Company}}.\n\nBest,\n{{Signature}}',
      scheduledAt: new Date(Date.now() - 1000).toISOString(),
      status: 'QUEUED',
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: 'q_missing_company',
      organizationId: 'org_test_1',
      campaignId: 'camp_1',
      leadId: 'lead_beta', // Missing company!
      stepId: 'step_1',
      stepNumber: 1,
      recipientEmail: leadMissingCompany.email!,
      recipientName: leadMissingCompany.name,
      subject: 'Exploring automation at {{Company}}',
      body: 'Hi {{FirstName}},\n\nI was reviewing {{Company}}.\n\nBest,\n{{Signature}}',
      scheduledAt: new Date(Date.now() - 1000).toISOString(),
      status: 'QUEUED',
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ];

  const mockContext: OutreachWorkerContext = {
    getQueueItemsToProcess: async () => queueItemsStore.filter(q => q.status === 'QUEUED'),
    claimQueueItem: async (id: string) => {
      const item = queueItemsStore.find(q => q.id === id);
      if (!item || item.status !== 'QUEUED') return null;
      item.status = 'PROCESSING';
      return { ...item };
    },
    getCampaignById: async () => ({
      id: 'camp_1',
      organizationId: 'org_test_1',
      name: 'B2B Enterprise Sequence',
      status: 'ACTIVE' as CampaignStatus,
      targetLeadIds: ['lead_alpha', 'lead_beta'],
      dailyLimit: 50,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }),
    getStepsByCampaign: async () => [
      {
        id: 'step_1',
        organizationId: 'org_test_1',
        campaignId: 'camp_1',
        stepNumber: 1,
        delayDays: 0,
        subjectTemplate: 'Exploring automation at {{Company}}',
        bodyTemplate: 'Hi {{FirstName}},\n\nI was reviewing {{Company}}.\n\nBest,\n{{Signature}}',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    ],
    getLeadById: async (leadId: string) => {
      if (leadId === 'lead_alpha') return leadWithFullData as Lead;
      if (leadId === 'lead_beta') return leadMissingCompany as Lead;
      return null;
    },
    getGmailAccount: async () => ({
      email: 'marcus@vancedynamics.com',
      fullName: 'Marcus Vance',
      accessToken: 'mock_token_valid',
      status: 'CONNECTED',
      scopes: ['https://www.googleapis.com/auth/gmail.send']
    }),
    getSenderProfile: async () => customSender,
    sendGmailMessage: async () => {
      sentMessageCount++;
      return { providerMessageId: `gm_${Date.now()}`, threadId: `th_${Date.now()}` };
    },
    updateQueueItem: async (id, updates) => {
      const item = queueItemsStore.find(q => q.id === id);
      if (item) Object.assign(item, updates);
      if (updates.status) {
        updatedQueueItems[id] = { status: updates.status, error: updates.error };
      }
      return true;
    },
    saveMessage: async () => {},
    saveReply: async () => {},
    cancelPendingQueueItemsForLead: async () => 0,
    logEvent: async (event) => {
      loggedEvents.push(event);
    },
    sendOwnerNotificationEmail: async () => true,
    saveInAppNotification: async () => {},
    getQueueItemsForCampaign: async () => queueItemsStore
  };

  const worker = new OutreachWorker(mockContext);
  await worker.processQueue();

  assert(sentMessageCount === 1, 'Only 1 message was dispatched to Gmail API (valid lead only)');
  assert(updatedQueueItems['q_valid']?.status === 'SENT', 'Valid lead queue item marked SENT');
  assert(updatedQueueItems['q_missing_company']?.status === 'FAILED', 'Missing company queue item marked FAILED');
  assert(
    updatedQueueItems['q_missing_company']?.error?.toLowerCase().includes('missing required personalization field') === true &&
      updatedQueueItems['q_missing_company']?.error?.includes('Company') === true,
    'Failed queue item explicitly states missing Company requirement'
  );

  // =========================================================================
  // TEST 7: Sequence Follow-Up Personalization (Step 2 & Step 3)
  // =========================================================================
  console.log('\n--- TEST 7: Sequence Follow-Up Personalization ---');
  const step2Template = {
    subject: 'Re: Exploring automation at {{Company}}',
    body: 'Hi {{FirstName}},\n\nBumping this brief note regarding {{Company}}. We helped similar firms in {{Industry}}.\n\nBest,\n{{SenderName}}'
  };
  const step2Rendered = renderPersonalizedCopy(step2Template.body, leadWithFullData, { sender: customSender });
  assert(step2Rendered.isValid === true, 'Step 2 follow-up renders validly');
  assert(step2Rendered.text.includes('TechCorp Solutions'), 'Step 2 preserves recipient company');
  assert(step2Rendered.text.includes('Marcus Vance'), 'Step 2 preserves dynamic sender identity');

  // =========================================================================
  // TEST 8: Multiple Recipients with Different Company Details (No Cross-Contamination)
  // =========================================================================
  console.log('\n--- TEST 8: Multiple Recipients Cross-Contamination Test ---');
  const leadsBatch: Partial<Lead>[] = [
    { firstName: 'Alice', company: 'Acme Corp', industry: 'Retail' },
    { firstName: 'Bob', company: 'ByteCraft', industry: 'Software' },
    { firstName: 'Charlie', company: 'CloudWave', industry: 'Infrastructure' }
  ];

  const batchTemplate = 'Hey {{FirstName}}, how is {{Company}} scaling its {{Industry}} operations? Regards, {{SenderName}}';
  const renderedBatch = leadsBatch.map(l => renderPersonalizedCopy(batchTemplate, l, { sender: customSender }).text);

  assert(renderedBatch[0].includes('Alice') && renderedBatch[0].includes('Acme Corp') && renderedBatch[0].includes('Retail'), 'Recipient 0 personalized correctly');
  assert(renderedBatch[1].includes('Bob') && renderedBatch[1].includes('ByteCraft') && renderedBatch[1].includes('Software'), 'Recipient 1 personalized correctly');
  assert(renderedBatch[2].includes('Charlie') && renderedBatch[2].includes('CloudWave') && renderedBatch[2].includes('Infrastructure'), 'Recipient 2 personalized correctly');
  assert(!renderedBatch[0].includes('ByteCraft') && !renderedBatch[1].includes('CloudWave'), 'Zero cross-contamination between batch recipients');

  console.log('\n==================================================');
  console.log(`Email Personalization & Sender Identity: ${passed} passed, ${failed} failed`);
  console.log('==================================================');

  return { passed, failed };
}
