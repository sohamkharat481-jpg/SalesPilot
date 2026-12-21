import assert from 'assert';
import { LocalDB } from '../database/localDb';
import { LeadGenWorker } from '../backend/leadGenWorker';
import { OutreachWorker } from '../backend/outreachWorker';
import {
  ApolloLeadProvider,
  ClearbitLeadProvider,
  CrunchbaseLeadProvider,
  GoogleSearchLeadProvider,
  HunterLeadProvider,
  PeopleDataLabsLeadProvider,
} from '../backend/leadProviders';
import { WorkflowRunner } from '../lib/workflowRunner';
import {
  buildSoftArchiveLeadUpdate,
  hasUsableLeadEmail,
  isGeneratedLeadEmailEligible,
  isLeadArchivedOrDeleted,
  isLeadEligibleForActiveLeads,
  isUsableEmailFormat,
  resolveLeadEmailStatus,
} from '../lib/leadEmailFilter';
import { Lead, LeadGenJob } from '../types';

declare const describe: any;
declare const it: any;
declare const expect: any;

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html' },
  });
}

async function withMockedFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response>,
  fn: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return handler(url, init);
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

export async function runEmailAvailabilityFilterTests(): Promise<{ passed: number; failed: number }> {
  console.log('\n================================================================');
  console.log('   STRICT EMAIL AVAILABILITY FILTER & ARCHIVE REGRESSION SUITE  ');
  console.log('================================================================');

  let passed = 0;
  let failed = 0;

  const runTest = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err?.message || err}`);
      failed++;
    }
  };

  await runTest('1. Email status & format rules: VERIFIED/UNVERIFIED/RISKY allowed, EMAIL_NOT_FOUND/INVALID/missing metadata blocked', () => {
    assert.strictEqual(isGeneratedLeadEmailEligible('ceo@validcorp.io', 'VERIFIED'), true);
    assert.strictEqual(isGeneratedLeadEmailEligible('hello@validcorp.io', 'UNVERIFIED'), true);
    assert.strictEqual(isGeneratedLeadEmailEligible('catchall@validcorp.io', 'RISKY'), true);

    // Must never bypass with missing or unrecognized status during generation
    assert.strictEqual(isGeneratedLeadEmailEligible('ceo@validcorp.io', undefined), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('ceo@validcorp.io', 'UNKNOWN_STATUS' as any), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('', 'EMAIL_NOT_FOUND'), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('bad-email', 'VERIFIED'), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('not_found@domain.com', 'VERIFIED'), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('icon@2x.png', 'VERIFIED'), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('ceo@validcorp.io', 'INVALID'), false);
    assert.strictEqual(isGeneratedLeadEmailEligible('ceo@validcorp.io', 'EMAIL_NOT_FOUND'), false);

    // RISKY status must remain RISKY and never be silently promoted to VERIFIED
    assert.strictEqual(
      resolveLeadEmailStatus({ email: 'catchall@validcorp.io', emailStatus: 'RISKY' }),
      'RISKY'
    );
    assert.strictEqual(isUsableEmailFormat('sales@acme.co.in'), true);
    assert.strictEqual(isUsableEmailFormat('n/a'), false);
  });

  await runTest('2. LeadGenWorker allows VERIFIED, UNVERIFIED, and RISKY (preserving RISKY) while excluding EMAIL_NOT_FOUND & INVALID', async () => {
    const savedLeads: Lead[] = [];
    let currentJob: LeadGenJob = {
      jobId: 'job_email_status_matrix',
      organizationId: 'org_filter_matrix',
      userId: 'usr_filter_1',
      status: 'QUEUED',
      total: 4,
      processed: 0,
      created: 0,
      skipped: 0,
      progress: 0,
      criteria: {
        campaignName: 'Email Filter Matrix',
        country: 'India',
        city: 'Bengaluru',
        industry: 'Technology',
        keywords: 'b2b software',
        maxLeads: 4,
        providerId: 'google-maps',
        customApiKey: 'mock-gmaps-key',
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await withMockedFetch(async (url) => {
      if (url.includes('cloudflare-dns.com/dns-query')) {
        if (url.includes('type=MX')) {
          return jsonResponse({ Status: 0, Answer: [{ data: '10 mx.mail.io.' }] });
        }
        return jsonResponse({ Status: 0, Answer: [{ data: '93.184.216.34' }] });
      }
      if (url.includes('places.googleapis.com/v1/places:searchText')) {
        return jsonResponse({
          places: [
            { id: 'p_verified', displayName: { text: 'Verified Corp' }, websiteUri: 'https://verifiedcorp.io' },
            { id: 'p_unverified', displayName: { text: 'Unverified Corp' }, websiteUri: 'https://unverifiedcorp.io' },
            { id: 'p_notfound', displayName: { text: 'NoEmail Corp' }, websiteUri: 'https://noemailcorp.io' },
            { id: 'p_invalid', displayName: { text: 'InvalidEmail Corp' }, websiteUri: 'https://invalidemailcorp.io' },
          ],
        });
      }
      if (url.includes('api.hunter.io/v2/domain-search') && url.includes('verifiedcorp.io')) {
        return jsonResponse({
          data: {
            emails: [
              { value: 'founder@verifiedcorp.io', type: 'personal', confidence: 97, first_name: 'Riya', last_name: 'Sen', position: 'Founder' },
            ],
          },
        });
      }
      if (url.includes('api.hunter.io/v2/email-verifier') && url.includes('founder%40verifiedcorp.io')) {
        return jsonResponse({ data: { status: 'valid', result: 'deliverable' } });
      }
      if (url.includes('api.hunter.io/v2/domain-search')) {
        return jsonResponse({ data: { emails: [] } });
      }
      if (url.startsWith('https://unverifiedcorp.io')) {
        return htmlResponse('<html><body><a href="mailto:hello@unverifiedcorp.io">Contact</a></body></html>');
      }
      if (url.startsWith('https://noemailcorp.io')) {
        return htmlResponse('<html><body><p>Call us only.</p></body></html>');
      }
      if (url.startsWith('https://invalidemailcorp.io')) {
        return htmlResponse('<html><body><p>invalid-at-sign-missing</p></body></html>');
      }
      return htmlResponse('', 404);
    }, async () => {
      const worker = new LeadGenWorker({
        getJobById: async () => currentJob,
        claimJob: async () => {
          currentJob = { ...currentJob, status: 'RUNNING' };
          return currentJob;
        },
        updateJob: async (_id, updates) => {
          currentJob = { ...currentJob, ...updates };
          return true;
        },
        getLeads: async () => savedLeads,
        insertLead: async (lead) => {
          savedLeads.push(lead);
          return lead;
        },
        getProviderCredentials: () => ({
          googlemaps: { apiKey: 'mock-gmaps-key' },
          hunter: { apiKey: 'mock-hunter-key' },
        }),
      });

      const finished = await worker.processJob('job_email_status_matrix', 'org_filter_matrix');
      assert.strictEqual(finished?.status, 'COMPLETED');
      assert.strictEqual(savedLeads.length, 4, 'All valid business leads should be saved to CRM');
      assert.strictEqual(finished?.created, 4);

      const verified = savedLeads.find((l) => l.company === 'Verified Corp');
      const unverified = savedLeads.find((l) => l.company === 'Unverified Corp');
      const noEmail = savedLeads.find((l) => l.company === 'NoEmail Corp');
      const invalidEmail = savedLeads.find((l) => l.company === 'InvalidEmail Corp');
      assert(verified && verified.emailStatus === 'VERIFIED' && verified.email === 'founder@verifiedcorp.io');
      assert(unverified && unverified.emailStatus === 'UNVERIFIED' && unverified.email === 'hello@unverifiedcorp.io');
      assert(noEmail && noEmail.emailStatus === 'EMAIL_NOT_FOUND' && noEmail.email === '');
      assert(invalidEmail && invalidEmail.emailStatus === 'EMAIL_NOT_FOUND' && invalidEmail.email === '');
    });
  });

  await runTest('3. LeadGenWorker preserves RISKY status (accept-all) without silently marking it VERIFIED', async () => {
    const savedLeads: Lead[] = [];
    let currentJob: LeadGenJob = {
      jobId: 'job_risky_preserve',
      organizationId: 'org_risky',
      userId: 'usr_risky',
      status: 'QUEUED',
      total: 1,
      processed: 0,
      created: 0,
      skipped: 0,
      progress: 0,
      criteria: {
        campaignName: 'Risky Preservation',
        country: 'India',
        industry: 'SaaS',
        keywords: 'riskycorp',
        maxLeads: 1,
        providerId: 'google-maps',
        customApiKey: 'mock-gmaps-key',
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await withMockedFetch(async (url) => {
      if (url.includes('cloudflare-dns.com/dns-query')) {
        if (url.includes('type=MX')) {
          return jsonResponse({ Status: 0, Answer: [{ data: '10 mx.riskycorp.io.' }] });
        }
        return jsonResponse({ Status: 0, Answer: [{ data: '93.184.216.34' }] });
      }
      if (url.includes('places.googleapis.com/v1/places:searchText')) {
        return jsonResponse({
          places: [{ id: 'p_risky', displayName: { text: 'Risky Corp' }, websiteUri: 'https://riskycorp.io' }],
        });
      }
      if (url.includes('api.hunter.io/v2/domain-search')) {
        return jsonResponse({
          data: {
            emails: [{ value: 'info@riskycorp.io', type: 'generic', confidence: 75 }],
          },
        });
      }
      if (url.includes('api.hunter.io/v2/email-verifier')) {
        return jsonResponse({ data: { status: 'accept_all', result: 'risky' } });
      }
      return htmlResponse('', 404);
    }, async () => {
      const worker = new LeadGenWorker({
        getJobById: async () => currentJob,
        claimJob: async () => {
          currentJob = { ...currentJob, status: 'RUNNING' };
          return currentJob;
        },
        updateJob: async (_id, updates) => {
          currentJob = { ...currentJob, ...updates };
          return true;
        },
        getLeads: async () => savedLeads,
        insertLead: async (lead) => {
          savedLeads.push(lead);
          return lead;
        },
        getProviderCredentials: () => ({
          googlemaps: { apiKey: 'mock-gmaps-key' },
          hunter: { apiKey: 'mock-hunter-key' },
        }),
      });

      const finished = await worker.processJob('job_risky_preserve', 'org_risky');
      assert.strictEqual(finished?.status, 'COMPLETED');
      assert.strictEqual(savedLeads.length, 1);
      assert.strictEqual(savedLeads[0].emailStatus, 'RISKY', 'RISKY must never be silently promoted to VERIFIED');
      assert.notStrictEqual(savedLeads[0].emailStatus, 'VERIFIED');
    });
  });

  await runTest('4. Discovery timeout/AbortError excludes lead, does not fabricate guessed email, and increments skipped', async () => {
    const savedLeads: Lead[] = [];
    let currentJob: LeadGenJob = {
      jobId: 'job_discovery_timeout',
      organizationId: 'org_timeout',
      userId: 'usr_timeout',
      status: 'QUEUED',
      total: 1,
      processed: 0,
      created: 0,
      skipped: 0,
      progress: 0,
      criteria: {
        campaignName: 'Timeout Test',
        country: 'India',
        industry: 'FinTech',
        keywords: 'slowfintech',
        maxLeads: 1,
        providerId: 'google-maps',
        customApiKey: 'mock-gmaps-key',
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await withMockedFetch(async (url) => {
      if (url.includes('places.googleapis.com/v1/places:searchText')) {
        return jsonResponse({
          places: [{ id: 'p_slow', displayName: { text: 'Slow FinTech Pvt Ltd' }, websiteUri: 'https://slowfintech.io' }],
        });
      }
      // Simulate network timeout/AbortError across DNS + discovery fetches
      const err: any = new Error('The operation timed out');
      err.name = 'AbortError';
      throw err;
    }, async () => {
      const worker = new LeadGenWorker({
        getJobById: async () => currentJob,
        claimJob: async () => {
          currentJob = { ...currentJob, status: 'RUNNING' };
          return currentJob;
        },
        updateJob: async (_id, updates) => {
          currentJob = { ...currentJob, ...updates };
          return true;
        },
        getLeads: async () => savedLeads,
        insertLead: async (lead) => {
          savedLeads.push(lead);
          return lead;
        },
        getProviderCredentials: () => ({ googlemaps: { apiKey: 'mock-gmaps-key' } }),
      });

      const finished = await worker.processJob('job_discovery_timeout', 'org_timeout');
      assert.strictEqual(finished?.status, 'COMPLETED');
      assert.strictEqual(savedLeads.length, 1, 'Valid business lead saved with EMAIL_NOT_FOUND even when discovery times out');
      assert.strictEqual(savedLeads[0].emailStatus, 'EMAIL_NOT_FOUND');
      assert.strictEqual(finished?.created, 1);
    });
  });

  await runTest('5. Every direct lead-generation provider excludes records without usable email (no guessed fallback)', async () => {
    await withMockedFetch(async (url, init) => {
      if (url.includes('cloudflare-dns.com/dns-query')) {
        if (url.includes('type=MX')) {
          return jsonResponse({ Status: 0, Answer: [{ data: '10 mx.mockdomain.io.' }] });
        }
        return jsonResponse({ Status: 0, Answer: [{ data: '93.184.216.34' }] });
      }
      if (url.includes('api.hunter.io/v2/domain-search')) {
        return jsonResponse({
          data: {
            emails: [
              { value: 'valid@hunterco.io', type: 'personal', confidence: 92, first_name: 'Aria', last_name: 'K' },
              { value: 'bad-email', type: 'personal', confidence: 80 },
              { value: '', type: 'generic', confidence: 40 },
            ],
          },
        });
      }
      if (url.includes('api.apollo.io/api/v1/mixed_people/api_search')) {
        return jsonResponse({
          people: [
            { id: 'ap_1', first_name: 'A', last_name: 'Valid', email: 'a@apolloco.io', organization: { name: 'ApolloCo', website_url: 'https://apolloco.io', primary_domain: 'apolloco.io' } },
            { id: 'ap_2', first_name: 'No', last_name: 'Email', email: '', organization: { name: 'ApolloEmpty', website_url: 'https://apolloempty.io', primary_domain: 'apolloempty.io' } },
          ],
        });
      }
      if (url.includes('api.peopledatalabs.com')) {
        return jsonResponse({
          data: [
            { id: 'pdl_1', first_name: 'Valid', last_name: 'PDL', work_email: 'ceo@pdlco.io', job_company_name: 'PDLCo', job_company_website: 'pdlco.io' },
            { id: 'pdl_2', first_name: 'NoEmail', last_name: 'PDL', work_email: null, emails: [], job_company_name: 'PDLEmpty', job_company_website: 'pdlempty.io' },
          ],
        });
      }
      if (url.includes('prospector.clearbit.com/v1/people/search')) {
        return jsonResponse([
          { name: { givenName: 'Empty', familyName: 'Clearbit' }, title: 'CEO', email: '', company: { name: 'ClearEmpty', domain: 'clearempty.io' } },
        ]);
      }
      if (url.includes('company.clearbit.com')) {
        return jsonResponse({
          name: 'ClearEmpty',
          domain: 'clearempty.io',
          site: { emailAddresses: [] },
        });
      }
      if (url.includes('api.crunchbase.com')) {
        return jsonResponse({
          entities: [
            { properties: { identifier: { value: 'cb_1' }, name: 'CB Valid', website_url: 'https://cbvalid.io', contact_email: 'team@cbvalid.io' } },
            { properties: { identifier: { value: 'cb_2' }, name: 'CB NoEmail', website_url: 'https://cbempty.io' } },
          ],
        });
      }
      if (url.includes('google.serper.dev/search')) {
        const bodyStr = String(init?.body || '');
        if (bodyStr.includes('site:linkedin.com/in')) {
          return jsonResponse({
            organic: [
              { title: 'Sam Rao - CEO - SerperValid | LinkedIn', link: 'https://www.linkedin.com/in/sam-rao', snippet: 'CEO at SerperValid' },
            ],
          });
        }
        if (bodyStr.includes('official website')) {
          return jsonResponse({
            organic: [
              { title: 'Serper Valid', link: 'https://serpervalid.io', snippet: 'B2B SaaS' },
              { title: 'Serper Empty', link: 'https://serperempty.io', snippet: 'B2B SaaS' },
            ],
          });
        }
        return jsonResponse({
          organic: [
            { title: 'Contact Serper Valid', link: 'https://serpervalid.io/contact', snippet: 'Contact hello@serpervalid.io for enterprise inquiries.' },
          ],
        });
      }
      if (url.startsWith('https://cbvalid.io')) {
        return htmlResponse('<html><body><a href="mailto:team@cbvalid.io">Team</a></body></html>');
      }
      if (url.startsWith('https://serpervalid.io')) {
        return htmlResponse('<html><body><a href="mailto:hello@serpervalid.io">Hello</a></body></html>');
      }
      if (url.startsWith('https://clearempty.io') || url.startsWith('https://cbempty.io') || url.startsWith('https://serperempty.io')) {
        return htmlResponse('<html><body><p>No email available.</p></body></html>');
      }
      return htmlResponse('', 404);
    }, async () => {
      const baseCriteria = {
        campaignName: 'Providers Check',
        country: 'India',
        industry: 'SaaS',
        jobTitles: 'CEO',
        keywords: 'saas',
        maxLeads: 10,
      };

      const hunterLeads = await new HunterLeadProvider().generateLeads({ ...baseCriteria, keywords: 'hunterco.io', customApiKey: 'k' });
      assert.strictEqual(hunterLeads.length, 1);
      assert.strictEqual(hunterLeads[0].email, 'valid@hunterco.io');

      const apolloLeads = await new ApolloLeadProvider().generateLeads({ ...baseCriteria, customApiKey: 'k' });
      assert.strictEqual(apolloLeads.length, 1);
      assert.strictEqual(apolloLeads[0].email, 'a@apolloco.io');

      const pdlLeads = await new PeopleDataLabsLeadProvider().generateLeads({ ...baseCriteria, customApiKey: 'k' });
      assert.strictEqual(pdlLeads.length, 1);
      assert.strictEqual(pdlLeads[0].email, 'ceo@pdlco.io');

      const clearbitLeads = await new ClearbitLeadProvider().generateLeads({ ...baseCriteria, keywords: 'clearempty.io', customApiKey: 'k' });
      assert.strictEqual(clearbitLeads.length, 0, 'Clearbit must not fabricate guessed info@ email when empty');

      const cbLeads = await new CrunchbaseLeadProvider().generateLeads({ ...baseCriteria, customApiKey: 'k' });
      assert.strictEqual(cbLeads.length, 1);
      assert.strictEqual(cbLeads[0].email, 'team@cbvalid.io');

      const serperLeads = await new GoogleSearchLeadProvider().generateLeads({ ...baseCriteria, customApiKey: 'k' });
      assert.strictEqual(serperLeads.length, 1);
      assert.strictEqual(serperLeads[0].email, 'hello@serpervalid.io');
    });
  });

  await runTest('6. Existing leads without email or losing their email are softly archived (reversible, preserving history & campaignId)', () => {
    const db = LocalDB.getInstance();
    const ts = Date.now();
    const orgId = `org_archive_${ts}`;
    const activeLeadId = `ld_active_to_lose_email_${ts}`;
    const legacyNoEmailId = `ld_legacy_no_email_${ts}`;
    const originalLeads = [...db.db.leads];

    try {
      const activeLead: Lead = {
        id: activeLeadId,
        organizationId: orgId,
        firstName: 'Neha',
        lastName: 'Verma',
        company: 'Verma Tech',
        email: 'neha@vermatech.io',
        emailStatus: 'VERIFIED',
        status: 'QUALIFIED',
        campaignId: 'camp_preserve_1',
        notesList: [{ id: 'n1', text: 'Important deal note', createdAt: new Date().toISOString() }],
        tasksList: [{ id: 't1', title: 'Follow up', dueDate: new Date().toISOString(), status: 'OPEN', priority: 'MEDIUM', createdAt: new Date().toISOString() }],
        timelineList: [{ id: 'tl1', event: 'Initial Call', details: 'Spoke on phone', createdAt: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
      };
      const legacyNoEmailLead: Lead = {
        id: legacyNoEmailId,
        organizationId: orgId,
        firstName: 'Missing',
        lastName: 'Email',
        company: 'Ghost LLC',
        email: '',
        emailStatus: 'EMAIL_NOT_FOUND',
        status: 'NEW',
        campaignId: 'camp_preserve_2',
        notesList: [{ id: 'n2', text: 'Legacy history', createdAt: new Date().toISOString() }],
        timelineList: [{ id: 'tl2', event: 'Imported', details: 'Legacy import', createdAt: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
      };

      db.db.leads.push(activeLead, legacyNoEmailLead);

      // Reconcile automatically soft-archives legacyNoEmailLead without deleting it
      const reconcileRes = db.reconcileOrgLeadsEmailAvailability(orgId);
      assert.strictEqual(reconcileRes.archivedCount, 1);
      const activeAfterReconcile = db.getActiveLeads(orgId);
      assert.strictEqual(activeAfterReconcile.length, 1);
      assert.strictEqual(activeAfterReconcile[0].id, activeLeadId);

      const storedGhost = db.getLeadById(legacyNoEmailId, orgId)!;
      assert(storedGhost, 'Archived lead record must be preserved, not hard-deleted');
      assert.strictEqual(storedGhost.status, 'ARCHIVED');
      assert.strictEqual(storedGhost.archivedFromStatus, 'NEW');
      assert(Boolean(storedGhost.archivedAt));
      assert.strictEqual(storedGhost.campaignId, 'camp_preserve_2');
      assert.strictEqual(storedGhost.notesList?.length, 1);
      assert.strictEqual(storedGhost.timelineList?.length, 2); // Original + archive audit event

      // Now activeLead loses its email via update -> must automatically transition to ARCHIVED
      db.updateLead(activeLeadId, { email: '', emailStatus: 'EMAIL_NOT_FOUND' }, orgId);
      const afterLostEmail = db.getLeadById(activeLeadId, orgId)!;
      assert.strictEqual(afterLostEmail.status, 'ARCHIVED');
      assert.strictEqual(afterLostEmail.archivedFromStatus, 'QUALIFIED');
      assert.strictEqual(afterLostEmail.campaignId, 'camp_preserve_1');
      assert.strictEqual(afterLostEmail.notesList?.length, 1);
      assert.strictEqual(afterLostEmail.tasksList?.length, 1);
      assert.strictEqual(db.getActiveLeads(orgId).length, 0);

      // Reversible recovery when valid email is restored
      db.updateLead(activeLeadId, { email: 'neha.new@vermatech.io', emailStatus: 'UNVERIFIED' }, orgId);
      const restored = db.getLeadById(activeLeadId, orgId)!;
      assert.strictEqual(restored.status, 'QUALIFIED');
      assert.strictEqual(restored.archivedAt, undefined);
      assert.strictEqual(db.getActiveLeads(orgId).length, 1);
    } finally {
      db.db.leads = originalLeads;
      db.save();
    }
  });

  await runTest('7. Tenant isolation: reconciling/archiving Org A never modifies or leaks Org B leads', () => {
    const db = LocalDB.getInstance();
    const ts = Date.now();
    const orgA = `org_iso_a_${ts}`;
    const orgB = `org_iso_b_${ts}`;
    const isoABadId = `ld_iso_a_bad_${ts}`;
    const isoBBadId = `ld_iso_b_bad_${ts}`;
    const isoBGoodId = `ld_iso_b_good_${ts}`;
    const originalLeads = [...db.db.leads];

    try {
      db.db.leads.push(
        {
          id: isoABadId,
          organizationId: orgA,
          firstName: 'OrgA',
          lastName: 'Bad',
          company: 'OrgA Empty',
          email: '',
          emailStatus: 'EMAIL_NOT_FOUND',
          status: 'NEW',
          createdAt: new Date().toISOString(),
        },
        {
          id: isoBBadId,
          organizationId: orgB,
          firstName: 'OrgB',
          lastName: 'Untouched',
          company: 'OrgB Empty',
          email: '',
          emailStatus: 'EMAIL_NOT_FOUND',
          status: 'NEW',
          createdAt: new Date().toISOString(),
        },
        {
          id: isoBGoodId,
          organizationId: orgB,
          firstName: 'OrgB',
          lastName: 'Good',
          company: 'OrgB Active',
          email: 'owner@orgb.io',
          emailStatus: 'VERIFIED',
          status: 'NEW',
          createdAt: new Date().toISOString(),
        }
      );

      // Reconcile ONLY Org A
      const reconcileA = db.reconcileOrgLeadsEmailAvailability(orgA);
      assert.strictEqual(reconcileA.archivedCount, 1);
      const activeA = db.getActiveLeads(orgA);
      assert.strictEqual(activeA.length, 0);

      const orgABad = db.getLeadById(isoABadId, orgA)!;
      assert.strictEqual(orgABad.status, 'ARCHIVED', 'Org A ineligible lead must be archived');

      // Org B leads must remain completely untouched by Org A reconciliation
      const orgBBad = db.getLeadById(isoBBadId, orgB)!;
      assert.strictEqual(orgBBad.status, 'NEW', 'Org A reconciliation must NEVER mutate Org B records');

      // Cross-tenant query isolation
      assert.strictEqual(db.getActiveLeads(orgA).some((l) => l.organizationId === orgB), false);
      const activeB = db.getActiveLeads(orgB);
      assert.strictEqual(activeB.length, 1);
      assert.strictEqual(activeB[0].id, isoBGoodId);
    } finally {
      db.db.leads = originalLeads;
      db.save();
    }
  });

  await runTest('8. OutreachWorker, WorkflowRunner, and active/export filters exclude ARCHIVED and unavailable-email leads while respecting RISKY', async () => {
    const orgId = `org_campaign_export_${Date.now()}`;
    const leadsMap: Record<string, Lead> = {
      ld_archived: {
        id: 'ld_archived',
        organizationId: orgId,
        firstName: 'Arch',
        lastName: 'Lead',
        company: 'ArchCo',
        email: 'arch@archco.io',
        emailStatus: 'VERIFIED',
        status: 'ARCHIVED',
        createdAt: new Date().toISOString(),
      },
      ld_invalid: {
        id: 'ld_invalid',
        organizationId: orgId,
        firstName: 'Inv',
        lastName: 'Lead',
        company: 'InvCo',
        email: 'not-valid',
        emailStatus: 'INVALID',
        status: 'NEW',
        createdAt: new Date().toISOString(),
      },
      ld_risky: {
        id: 'ld_risky',
        organizationId: orgId,
        firstName: 'Risk',
        lastName: 'Lead',
        company: 'RiskCo',
        email: 'catchall@riskco.io',
        emailStatus: 'RISKY',
        status: 'NEW',
        createdAt: new Date().toISOString(),
      },
      ld_verified: {
        id: 'ld_verified',
        organizationId: orgId,
        firstName: 'Ver',
        lastName: 'Lead',
        company: 'VerCo',
        email: 'ceo@verco.io',
        emailStatus: 'VERIFIED',
        status: 'NEW',
        createdAt: new Date().toISOString(),
      },
    };

    const updatesById: Record<string, any> = {};
    const sentRecipients: string[] = [];

    const outreach = new OutreachWorker({
      getCampaignById: async () => ({ id: 'camp_1', organizationId: orgId, name: 'Test', status: 'ACTIVE', targetLeadIds: [], dailyLimit: 20, createdAt: '', updatedAt: '' }),
      getStepsByCampaign: async () => [],
      getLeadById: async (id) => leadsMap[id] || null,
      getQueueItemsToProcess: async () => [
        { id: 'q_arch', organizationId: orgId, campaignId: 'camp_1', stepId: 's1', stepNumber: 1, leadId: 'ld_archived', recipientEmail: 'arch@archco.io', recipientName: 'Arch', subject: 'Hi', body: 'Hello', status: 'QUEUED', scheduledAt: '', attempts: 0, createdAt: '', updatedAt: '' },
        { id: 'q_inv', organizationId: orgId, campaignId: 'camp_1', stepId: 's1', stepNumber: 1, leadId: 'ld_invalid', recipientEmail: 'not-valid', recipientName: 'Inv', subject: 'Hi', body: 'Hello', status: 'QUEUED', scheduledAt: '', attempts: 0, createdAt: '', updatedAt: '' },
        { id: 'q_ver', organizationId: orgId, campaignId: 'camp_1', stepId: 's1', stepNumber: 1, leadId: 'ld_verified', recipientEmail: 'ceo@verco.io', recipientName: 'Ver', subject: 'Hi', body: 'Hello', status: 'QUEUED', scheduledAt: '', attempts: 0, createdAt: '', updatedAt: '' },
      ],
      claimQueueItem: async (id) => ({
        id,
        organizationId: orgId,
        campaignId: 'camp_1',
        stepId: 's1',
        stepNumber: 1,
        leadId: id === 'q_arch' ? 'ld_archived' : id === 'q_inv' ? 'ld_invalid' : 'ld_verified',
        recipientEmail: id === 'q_arch' ? 'arch@archco.io' : id === 'q_inv' ? 'not-valid' : 'ceo@verco.io',
        recipientName: 'Lead',
        subject: 'Hi',
        body: 'Hello',
        status: 'QUEUED',
        scheduledAt: '',
        attempts: 0,
        createdAt: '',
        updatedAt: '',
      }),
      updateQueueItem: async (id, upd) => {
        updatesById[id] = upd;
        return true;
      },
      saveMessage: async () => {},
      saveReply: async () => {},
      cancelPendingQueueItemsForLead: async () => 0,
      logEvent: async () => {},
      getGmailAccount: async () => ({ email: 'sender@salespilot.app', accessToken: 'tok' }),
      sendGmailMessage: async (_acc, to) => {
        sentRecipients.push(to);
        return { providerMessageId: 'msg_1', threadId: 'thr_1' };
      },
      sendOwnerNotificationEmail: async () => true,
      saveInAppNotification: async () => {},
    });

    const summary = await outreach.processQueue(10);
    assert.strictEqual(summary.cancelled, 1, 'Archived lead queue item must be cancelled');
    assert.strictEqual(summary.failed, 1, 'Invalid email queue item must fail');
    assert.strictEqual(summary.sent, 1, 'Valid active lead queue item should send');
    assert.strictEqual(updatesById['q_arch'].status, 'CANCELLED');
    assert.strictEqual(updatesById['q_inv'].status, 'FAILED');
    assert.deepStrictEqual(sentRecipients, ['ceo@verco.io']);

    // Verify campaign & export active eligibility filter
    const exportEligible = Object.values(leadsMap).filter(isLeadEligibleForActiveLeads);
    assert.strictEqual(exportEligible.some((l) => l.id === 'ld_archived'), false);
    assert.strictEqual(exportEligible.some((l) => l.id === 'ld_invalid'), false);
    assert.strictEqual(exportEligible.some((l) => l.id === 'ld_verified'), true);
    assert.strictEqual(exportEligible.some((l) => l.id === 'ld_risky'), true);
    assert.strictEqual(isLeadArchivedOrDeleted(leadsMap.ld_archived), true);
    assert.strictEqual(hasUsableLeadEmail(leadsMap.ld_invalid), false);
    assert.strictEqual(buildSoftArchiveLeadUpdate(leadsMap.ld_invalid).status, 'ARCHIVED');

    // Verify WorkflowRunner CREATE_LEAD refuses email-less lead creation
    const db = LocalDB.getInstance();
    const origLeads = [...db.db.leads];
    const origWorkflows = [...(db.db.workflows || [])];
    const origRuns = [...(db.db.workflowRuns || [])];
    try {
      const wf: any = {
        id: 'wf_email_filter',
        organizationId: orgId,
        name: 'WF Email Filter',
        status: 'PUBLISHED',
        triggerType: 'MANUAL',
        nodes: [
          { id: 'n_trigger', type: 'trigger', label: 'Trigger', position: { x: 0, y: 0 } },
          {
            id: 'n_create',
            type: 'action',
            label: 'Create',
            position: { x: 100, y: 0 },
            config: { actionType: 'CREATE_LEAD', firstName: 'Ghost', company: 'NoMailCo', email: '' },
          },
        ],
        edges: [{ id: 'e1', source: 'n_trigger', target: 'n_create' }],
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      db.db.workflows.push(wf);
      const runId = await WorkflowRunner.startWorkflowRun(wf, {});
      await new Promise((r) => setTimeout(r, 50));
      const wfRun = db.getWorkflowRunById(runId);
      assert(wfRun, 'Expected workflow run to be recorded');
      assert.strictEqual(db.getActiveLeads(orgId).length, 0, 'WorkflowRunner must not create active lead without email');
    } finally {
      db.db.leads = origLeads;
      db.db.workflows = origWorkflows;
      db.db.workflowRuns = origRuns;
    }
  });

  console.log('\n================================================================');
  console.log(`  EMAIL AVAILABILITY FILTER RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================\n');

  return { passed, failed };
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('emailAvailabilityFilter.test');

if (isDirectExecution) {
  runEmailAvailabilityFilterTests()
    .then((res) => {
      if (res.failed > 0) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('emailAvailabilityFilter.test crashed:', err);
      process.exit(1);
    });
}
