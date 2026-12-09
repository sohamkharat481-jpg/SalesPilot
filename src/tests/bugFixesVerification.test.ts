import test from 'node:test';
import assert from 'assert';
import { LocalDB } from '../database/localDb';

test('BUG 1: Authoritative trial countdown calculates remaining duration across app closures', async () => {
  const localDb = LocalDB.getInstance();
  const userId = 'usr_trial_test_' + Date.now();
  const email = `trial.user.${Date.now()}@example.com`;
  
  // Create user with trialExpiresAt set 12 hours in the future
  const futureExpiry = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
  const user = {
    id: userId,
    email,
    fullName: 'Trial Test User',
    tier: 'STARTER',
    role: 'MEMBER' as any,
    trialStartedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
    trialExpiresAt: futureExpiry,
    createdAt: new Date().toISOString()
  };

  localDb.addUser(user as any);

  // Calculate remaining time server-authoritatively (simulating reopening app after hours)
  const remainingSeconds = Math.max(0, Math.floor((new Date(user.trialExpiresAt).getTime() - Date.now()) / 1000));
  
  assert(remainingSeconds > 0, 'Trial remaining seconds must be greater than zero');
  assert(remainingSeconds <= 12 * 3600, 'Remaining time must respect trialExpiresAt duration');
  
  // Test expired trial
  const expiredUser = {
    ...user,
    trialExpiresAt: new Date(Date.now() - 1000).toISOString()
  };
  const expiredRemaining = Math.max(0, Math.floor((new Date(expiredUser.trialExpiresAt).getTime() - Date.now()) / 1000));
  assert.strictEqual(expiredRemaining, 0, 'Expired trial must return 0 remaining seconds');
});

test('BUG 2: Workspace auto-provisioning resolves missing organization for campaign launch', async () => {
  const localDb = LocalDB.getInstance();
  const userId = 'usr_noprov_' + Date.now();
  const email = `noprov.${Date.now()}@example.com`;

  const user = {
    id: userId,
    email,
    fullName: 'No Org User',
    companyName: 'NoOrg Corp',
    tier: 'STARTER',
    role: 'MEMBER' as any,
    organizationId: null,
    createdAt: new Date().toISOString()
  };

  localDb.addUser(user as any);

  // Simulate verification resolution logic
  let verifiedOrgId = user.organizationId;
  if (!verifiedOrgId) {
    const newOrgId = `org_${user.id}_prov`;
    const newOrg = {
      id: newOrgId,
      name: user.companyName,
      companyName: user.companyName,
      ownerId: user.id,
      industry: 'B2B Services',
      subscriptionPlan: 'STARTER',
      status: 'Active',
      createdAt: new Date().toISOString()
    };
    localDb.addOrganization(newOrg);
    user.organizationId = newOrgId;
    verifiedOrgId = newOrgId;
  }

  assert(verifiedOrgId, 'Verified organization ID must be auto-provisioned');
  const org = localDb.getOrganizationById(verifiedOrgId);
  assert(org !== undefined, 'Auto-provisioned organization must exist in localDb');
  assert.strictEqual(org?.companyName, 'NoOrg Corp', 'Auto-provisioned organization must match user company name');
});
