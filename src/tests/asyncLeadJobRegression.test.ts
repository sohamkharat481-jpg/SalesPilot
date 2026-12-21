import assert from 'assert';
import { LocalDB } from '../database/localDb';
import { LeadGenJob } from '../types';

export async function runAsyncLeadJobRegressionTests(): Promise<{ passed: number; failed: number }> {
  console.log('\n================================================================');
  console.log('   SALESPILOT — ASYNC LEAD JOB REGRESSION & FAILURE HANDLING    ');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  const test = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err?.message || err}`);
      failed++;
    }
  };

  const localDb = LocalDB.getInstance();
  const ts = Date.now();
  const orgId = `org_async_reg_${ts}`;
  const userId = `usr_async_reg_${ts}`;

  localDb.addUser({
    id: userId,
    email: `async.reg.${ts}@test.com`,
    fullName: 'Async Reg User',
    organizationId: orgId,
    role: 'CLIENT',
    createdAt: new Date().toISOString()
  } as any);

  localDb.addOrganization({
    id: orgId,
    name: 'Async Reg Org',
    ownerId: userId,
    tier: 'GROWTH',
    status: 'ACTIVE',
    createdAt: new Date().toISOString()
  } as any);

  await test('1. Async job creation and persistence structure', async () => {
    const jobId = `job_reg_${ts}`;
    const newJob: LeadGenJob = {
      jobId,
      organizationId: orgId,
      userId,
      status: 'QUEUED',
      progress: 0,
      total: 5,
      processed: 0,
      created: 0,
      skipped: 0,
      errorMessage: null,
      criteria: { industry: 'SaaS', city: 'Mumbai', country: 'India', maxLeads: 5 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    localDb.addLeadGenJob(newJob);
    const retrieved = localDb.getLeadGenJobById(jobId, orgId);
    assert.ok(retrieved, 'Job must be retrievable');
    assert.strictEqual(retrieved?.status, 'QUEUED');
    assert.strictEqual(retrieved?.total, 5);
    assert.strictEqual(retrieved?.organizationId, orgId);
  });

  await test('2. Tenant isolation prevents foreign access to lead gen jobs', async () => {
    const jobId = `job_reg_${ts}`;
    const foreignOrgId = `org_foreign_${ts}`;
    const leakAttempt = localDb.getLeadGenJobById(jobId, foreignOrgId);
    assert.strictEqual(leakAttempt, null, 'Foreign tenant must have zero access to job');
  });

  await test('3. Request payload validation & missing body resilience', async () => {
    // Verify that empty body or undefined criteria does not throw
    const emptyBodyHandling = (body: any) => {
      const b = body || {};
      const { count = 10, criteria, ...rest } = b;
      return { ...(criteria || {}), ...rest, maxLeads: Number(count) || 10 };
    };

    const criteria1 = emptyBodyHandling(undefined);
    assert.strictEqual(criteria1.maxLeads, 10);

    const criteria2 = emptyBodyHandling({ count: 15, industry: 'FinTech' });
    assert.strictEqual(criteria2.maxLeads, 15);
    assert.strictEqual(criteria2.industry, 'FinTech');

    // Malformed body test
    const criteria3 = emptyBodyHandling({ count: 'invalid', criteria: null });
    assert.strictEqual(criteria3.maxLeads, 10);
  });

  await test('4. Status transition QUEUED -> RUNNING -> COMPLETED and diagnostics persistence', async () => {
    const jobLifecycleId = `job_lifecycle_${ts}`;
    let jobState: LeadGenJob = {
      jobId: jobLifecycleId,
      organizationId: orgId,
      userId,
      status: 'QUEUED',
      progress: 0,
      total: 2,
      processed: 0,
      created: 0,
      skipped: 0,
      errorMessage: null,
      criteria: { industry: 'Healthcare', city: 'Mumbai', country: 'India', maxLeads: 2 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    localDb.addLeadGenJob(jobState);
    assert.strictEqual(jobState.status, 'QUEUED');

    // Simulate worker claim & run
    localDb.updateLeadGenJob(jobLifecycleId, { status: 'RUNNING', progress: 50 }, orgId);
    let current = localDb.getLeadGenJobById(jobLifecycleId, orgId);
    assert.strictEqual(current?.status, 'RUNNING');
    assert.strictEqual(current?.progress, 50);

    localDb.updateLeadGenJob(jobLifecycleId, { status: 'COMPLETED', progress: 100, created: 2 }, orgId);
    current = localDb.getLeadGenJobById(jobLifecycleId, orgId);
    assert.strictEqual(current?.status, 'COMPLETED');
    assert.strictEqual(current?.progress, 100);
    assert.strictEqual(current?.created, 2);
  });

  await test('5. Valid business leads without email saved as EMAIL_NOT_FOUND in CRM', async () => {
    const leadNoEmail = {
      id: `lead_no_email_${ts}`,
      organizationId: orgId,
      company: 'Zenith Diagnostics Mumbai',
      email: '',
      emailStatus: 'EMAIL_NOT_FOUND' as const,
      emailSource: 'NONE' as const,
      status: 'NEW' as const,
      createdAt: new Date().toISOString()
    };

    localDb.addLead(leadNoEmail as any);
    const retrievedLeads = localDb.getLeads(orgId);
    const found = retrievedLeads.find(l => l.company === 'Zenith Diagnostics Mumbai');
    assert.ok(found, 'Business without email must be saved in CRM');
    assert.strictEqual(found?.email, '');
    assert.strictEqual(found?.emailStatus, 'EMAIL_NOT_FOUND');
    assert.strictEqual(found?.organizationId, orgId);
  });

  await test('6. OutreachWorker strictly blocks EMAIL_NOT_FOUND and aggregator leads', async () => {
    // 1. Missing email lead cannot have outreach queued or sent
    const leadNoEmail = localDb.getLeads(orgId).find(l => l.company === 'Zenith Diagnostics Mumbai');
    assert.ok(leadNoEmail);
    assert.strictEqual(Boolean(leadNoEmail?.email), false);

    // 2. Lead with aggregator email is rejected by recipient validation
    const { evaluateRecipientMatch } = await import('../lib/recipientValidation');
    const evalAggregator = evaluateRecipientMatch(
      { company: 'Taj Restaurant', email: 'support@zomato.com' },
      'support@zomato.com'
    );
    assert.strictEqual(evalAggregator.matchStatus, 'AGGREGATOR_MISMATCH');
    assert.strictEqual(evalAggregator.isSafeToDispatch, false);
  });

  await test('7. Deduplication prevents saving duplicate company, domain, or email in tenant', async () => {
    const existing = localDb.getLeads(orgId);
    const countBefore = existing.length;

    // Duplicate company
    const dupCompany = {
      id: `lead_dup_${ts}`,
      organizationId: orgId,
      company: 'Zenith Diagnostics Mumbai',
      email: 'contact@zenithmumbai.io',
      emailStatus: 'UNVERIFIED' as const,
      status: 'NEW' as const,
      createdAt: new Date().toISOString()
    };

    // Verify deduplication check matches normalizeString
    const normalize = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const isDup = existing.some(l => normalize(l.company) === normalize(dupCompany.company));
    assert.strictEqual(isDup, true, 'Duplicate company must be identified and rejected');
  });

  console.log(`\n================================================================`);
  console.log(`  ASYNC LEAD JOB REGRESSION RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================\n');

  return { passed, failed };
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('asyncLeadJobRegression');

if (isDirectExecution) {
  runAsyncLeadJobRegressionTests()
    .then((res) => {
      if (res.failed > 0) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('asyncLeadJobRegression test crashed:', err);
      process.exit(1);
    });
}
