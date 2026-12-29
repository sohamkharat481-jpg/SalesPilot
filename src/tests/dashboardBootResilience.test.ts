import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  withTimeout,
  fetchWithTimeout,
  createDeduplicatedRunner,
  safeParseJson,
  BootTimeoutError,
} from '../lib/dashboardBoot';

export async function runDashboardBootResilienceTests() {
  console.log('\n======================================================');
  console.log('TEST SUITE: Dashboard & Auth Boot Resilience');
  console.log('======================================================');

  let passed = 0;
  let failed = 0;

  const test = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  FAIL: ${name} ->`, err?.message || err);
      failed++;
    }
  };

  await test('withTimeout resolves fast promise', async () => {
    const val = await withTimeout(Promise.resolve('ok'), 200, 'fast-op');
    assert.strictEqual(val, 'ok');
  });

  await test('withTimeout rejects unresolved/slow promise with BootTimeoutError', async () => {
    await assert.rejects(
      () => withTimeout(new Promise(() => {}), 30, 'slow-supabase'),
      (err: any) => err instanceof BootTimeoutError && err.code === 'BOOT_TIMEOUT' && err.label === 'slow-supabase'
    );
  });

  await test('fetchWithTimeout aborts stalled fetch requests', async () => {
    let signalAborted = false;
    const hangingFetcher = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          signalAborted = true;
          reject(new Error('aborted'));
        });
      });

    await assert.rejects(
      () => fetchWithTimeout(hangingFetcher, '/api/v1/leads', {}, 35),
      (err: any) => err instanceof BootTimeoutError && err.label === '/api/v1/leads'
    );
    assert.strictEqual(signalAborted, true, 'AbortSignal should have fired on timeout');
  });

  await test('createDeduplicatedRunner prevents duplicate concurrent loads and allows force retry & tenant switch', async () => {
    const runner = createDeduplicatedRunner();
    let invocations = 0;

    const p1 = runner.run('userA:orgA', async () => {
      invocations++;
      await new Promise(r => setTimeout(r, 25));
      return 'orgA-result';
    });
    const p2 = runner.run('userA:orgA', async () => {
      invocations++;
      return 'duplicate-should-not-run';
    });
    assert.strictEqual(runner.isRunning('userA:orgA'), true);
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.strictEqual(invocations, 1, 'Duplicate concurrent run for same tenant key must coalesce');
    assert.strictEqual(r1, 'orgA-result');
    assert.strictEqual(r2, 'orgA-result');
    assert.strictEqual(runner.isRunning(), false);

    // Forced retry executes fresh call
    const retryRes = await runner.run('userA:orgA', async () => {
      invocations++;
      return 'retry-result';
    }, { force: true });
    assert.strictEqual(invocations, 2);
    assert.strictEqual(retryRes, 'retry-result');

    // Different tenant key is never blocked by prior key
    const tenantBRes = await runner.run('userB:orgB', async () => {
      invocations++;
      return 'orgB-result';
    });
    assert.strictEqual(invocations, 3);
    assert.strictEqual(tenantBRes, 'orgB-result');
  });

  await test('safeParseJson handles malformed/HTML error responses without throwing', async () => {
    const htmlRes = new Response('<html>504 Gateway Timeout</html>', { status: 504 });
    const parsed = await safeParseJson(htmlRes, { leads: [] });
    assert.deepStrictEqual(parsed, { leads: [] });

    const nullParsed = await safeParseJson(null, { ok: false });
    assert.deepStrictEqual(nullParsed, { ok: false });
  });

  await test('App.tsx removes blocking seed message, yellow popup banner, and retry screen while preserving timeouts and CRM state', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.strictEqual(appSrc.includes('Compiling sleek layout & seed records...'), false);
    assert.strictEqual(appSrc.includes('Workspace initialization is taking longer than expected'), false, 'Yellow popup banner must not exist in App.tsx');
    assert.strictEqual(appSrc.includes('Loading workspace records...'), false, 'Blocking retry screen must not exist in App.tsx');
    assert.strictEqual(appSrc.includes('Open Dashboard'), false, 'Blocking retry screen Open Dashboard button must not exist in App.tsx');
    assert.ok(appSrc.includes('DASHBOARD_FETCH_TIMEOUT_MS'), 'App.tsx must use bounded fetch timeout');
    assert.ok(appSrc.includes('createDeduplicatedRunner'), 'App.tsx must deduplicate concurrent preload calls');
    assert.ok(appSrc.includes('if (leadsOut.ok)'), 'Leads state must only update when leads fetch succeeded');
  });

  await test('AuthContext.tsx bounds auth initialization, prevents deadlocks in onAuthStateChange, and preserves strict logout when unauthenticated', () => {
    const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/authentication/AuthContext.tsx'), 'utf8');
    assert.ok(authSrc.includes('AUTH_INIT_TIMEOUT_MS'), 'AuthContext must apply auth init timeout');
    assert.ok(authSrc.includes('initInFlightRef'), 'AuthContext must deduplicate initAuth runs');
    assert.ok(authSrc.includes('hasCachedSession'), 'AuthContext must not flip isLoading=true over an already-hydrated session');
    assert.ok(authSrc.includes('finally {'), 'initAuth must always clear loading state in finally');
    assert.ok(authSrc.includes('setTimeout(async () => {'), 'onAuthStateChange must defer profile resolution outside callback lock');
    assert.ok(authSrc.includes("setAuthView('login');"), 'Unauthenticated users must still be routed to login');
  });

  await test('apiAuth.ts bounds Supabase getSession/refreshSession calls with timeout', () => {
    const apiAuthSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/apiAuth.ts'), 'utf8');
    const occurrences = (apiAuthSrc.match(/withTimeout\(/g) || []).length;
    assert.ok(occurrences >= 4, `Expected at least 4 bounded Supabase auth calls in apiAuth.ts, found ${occurrences}`);
  });

  await test('server.ts bounds reconcileOrganizationLeadsAsync writes while preserving tenant isolation', () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    assert.ok(serverSrc.includes('const toArchive: Lead[] = [];'), 'reconcileOrganizationLeadsAsync must batch archive writes');
    assert.ok(serverSrc.includes('if ((l as any).organizationId !== orgId) continue;'), 'Tenant isolation filter must remain intact');
    assert.ok(serverSrc.includes('if (isLeadEligibleForActiveLeads(l))'), 'Email eligibility filter must remain intact');
  });

  console.log(`\nDashboard Boot Resilience Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed };
}

if (process.argv[1]?.includes('dashboardBootResilience.test')) {
  runDashboardBootResilienceTests().then(({ failed }) => {
    if (failed > 0) process.exit(1);
  });
}
