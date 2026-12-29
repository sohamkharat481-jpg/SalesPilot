import { runNotificationsAutomationTestSuite } from './notificationsTaskAutomation.test';
import { runOutreachCampaignTestSuite } from './outreachCampaigns.test';
import { runOutreachCronTestSuite } from './outreachCron.test';
import { runDashboardTelemetryAuthTestSuite } from './dashboardTelemetryAuth.test';
import { runPersonalCallingIdentityTestSuite } from './personalCallingIdentity.test';
import { runDirectDialCallingTestSuite } from './directDialCalling.test';
import { runEdesyTelephonyTestSuite } from './edesyTelephony.test';
import { runFinalProductionVerificationTestSuite } from './finalProductionVerification.test';
import { runMultiUserIsolationIntegrationsTestSuite } from './multiUserIsolationIntegrations.test';
import { runGoogleCalendarWriteTestSuite } from './googleCalendarWrite.test';
import { runExpiredTrialCheckoutTestSuite } from './expiredTrialCheckout.test';
import { runUpiTestModeTestSuite } from './upiTestMode.test';
import { runBillingAuditTestSuite } from './billingAudit.test';
import { runAdminBillingAuthTestSuite } from './adminBillingAuth.test';
import { runNoRoleSimulatorTestSuite } from './noRoleSimulator.test';
import { runProductionBillingCheckoutTestSuite } from './productionBillingCheckout.test';
import { runHeaderImpersonationSecurityTestSuite } from './headerImpersonationSecurity.test';
import { runNoRoleCrossoverTestSuite } from './noRoleCrossover.test';
import { runFinalProductionSmokeTestSuite } from './finalProductionSmokeTest';
import { runFinal3FlowVerificationTestSuite } from './final3FlowVerification.test';
import { runGoogleLoginProductionAuditTestSuite } from './googleLoginProductionAudit.test';
import { runCampaignPermissionsAuditTestSuite } from './campaignPermissionsAudit.test';
import { runClientPermissionBaselineTestSuite } from './clientPermissionBaseline.test';
import { runClientFacingProductionHardeningTestSuite } from './clientFacingProductionHardening.test';
import { runLiveProductionClientE2ETestSuite } from './liveProductionClientE2E.test';
import { runSubscriptionExpiryAccessTestSuite } from './subscriptionExpiryAccess.test';
import { runGoogleOAuthAndAsyncLeadGenTestSuite } from './googleOAuthAndAsyncLeadGen.test';
import { runGmailResolutionTests } from './gmailResolution.test';
import { runOutreachTestEmailSuite } from './outreachTestEmail.test';
import { runGoogleOAuthCallbackDiagnosticsTests } from './googleOAuthCallbackDiagnostics.test';
import { runEmailDiscoveryPipelineTests } from './emailDiscoveryPipeline.test';
import { runGoogleMapsM2mAccessTests } from './googleMapsM2mAccess.test';
import { runEmailAvailabilityFilterTests } from './emailAvailabilityFilter.test';
import { runOutreachSchedulingUpgradeTestSuite } from './outreachSchedulingUpgrade.test';
import { runRecipientValidationIncidentTestSuite } from './recipientValidationIncident.test';
import { runAsyncLeadJobRegressionTests } from './asyncLeadJobRegression.test';
import { runDashboardBootResilienceTests } from './dashboardBootResilience.test';
import { runEmailPersonalizationAndSenderIdentityTestSuite } from './emailPersonalizationAndSenderIdentity.test';
import { runCampaignDeletionTestSuite } from './campaignDeletion.test';

async function runAllTests() {
  console.log('==================================================');
  console.log('      SALESPILOT MASTER INTEGRATED TEST RUNNER     ');
  console.log('==================================================');

  let totalPassed = 0;
  let totalFailed = 0;

  // 1. Phase 9: Notifications & Task Automation Suite
  try {
    const res = await runNotificationsAutomationTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Phase 9 Notification test suite crashed:', err);
    totalFailed++;
  }

  // 2. Phase 7: Outreach Campaigns Suite
  try {
    const res = await runOutreachCampaignTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Phase 7 Outreach Campaign test suite crashed:', err);
    totalFailed++;
  }

  // 3. Phase 8: Outreach Cron Safety Suite
  try {
    const res = await runOutreachCronTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Phase 8 Outreach Cron test suite crashed:', err);
    totalFailed++;
  }

  // 4. Dashboard Telemetry Authentication & Tenant Isolation Suite
  try {
    const res = await runDashboardTelemetryAuthTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Dashboard Telemetry test suite crashed:', err);
    totalFailed++;
  }

  // 5. Personal Calling Identity Suite
  try {
    const res = await runPersonalCallingIdentityTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Personal Calling Identity test suite crashed:', err);
    totalFailed++;
  }

  // 6. Direct Dial Calling Suite
  try {
    const res = await runDirectDialCallingTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Direct Dial Calling test suite crashed:', err);
    totalFailed++;
  }

  // 7. Edesy Telephony Suite
  try {
    const res = await runEdesyTelephonyTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Edesy Telephony test suite crashed:', err);
    totalFailed++;
  }

  // 8. Founder & Final Production Verification Suite
  try {
    const res = await runFinalProductionVerificationTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Final Production Verification test suite crashed:', err);
    totalFailed++;
  }

  // 9. Multi-User Isolation & Integrations Suite
  try {
    const res = await runMultiUserIsolationIntegrationsTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Multi-User Isolation test suite crashed:', err);
    totalFailed++;
  }

  // 10. Google Calendar Write & Sync Suite
  try {
    const res = await runGoogleCalendarWriteTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Google Calendar Write test suite crashed:', err);
    totalFailed++;
  }

  // 11. Phase 15: Billing & Subscription Audit Suite
  try {
    const res = await runBillingAuditTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Billing Audit test suite crashed:', err);
    totalFailed++;
  }

  // 12. UPI Test Mode Suite
  try {
    const res = await runUpiTestModeTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('UPI Test Mode test suite crashed:', err);
    totalFailed++;
  }

  // 13. Admin Billing Auth Suite
  try {
    const res = await runAdminBillingAuthTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Admin Billing Auth test suite crashed:', err);
    totalFailed++;
  }

  // 14. No Role Simulator & RBAC Suite
  try {
    const res = await runNoRoleSimulatorTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('No Role Simulator test suite crashed:', err);
    totalFailed++;
  }

  // 15. Production Billing Checkout Suite
  try {
    const res = await runProductionBillingCheckoutTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Production Billing Checkout test suite crashed:', err);
    totalFailed++;
  }

  // 16. Header Impersonation Security Suite
  try {
    const res = await runHeaderImpersonationSecurityTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Header Impersonation Security test suite crashed:', err);
    totalFailed++;
  }

  // 17. Multi-Tenant Role Crossover Regression Suite
  try {
    const res = await runNoRoleCrossoverTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Multi-Tenant Role Crossover test suite crashed:', err);
    totalFailed++;
  }

  // 17. Final Production Smoke Test Suite
  try {
    const res = await runFinalProductionSmokeTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Final Production Smoke test suite crashed:', err);
    totalFailed++;
  }

  // 18. Final 3-Flow Production Verification Suite
  try {
    const res = await runFinal3FlowVerificationTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Final 3-Flow Verification test suite crashed:', err);
    totalFailed++;
  }

  // 19. Google Login Production Auth Audit Suite
  try {
    const res = await runGoogleLoginProductionAuditTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Google Login Production Auth Audit test suite crashed:', err);
    totalFailed++;
  }

  // 20. Campaign Management Permissions Audit Suite
  try {
    const res = await runCampaignPermissionsAuditTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Campaign Management Permissions test suite crashed:', err);
    totalFailed++;
  }

  // 21. Client Account Permission Baseline Suite
  try {
    const res = await runClientPermissionBaselineTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Client Account Permission Baseline test suite crashed:', err);
    totalFailed++;
  }

  // 22. Client-Facing Production Hardening Suite
  try {
    const res = await runClientFacingProductionHardeningTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Client-Facing Production Hardening test suite crashed:', err);
    totalFailed++;
  }

  // 23. Live Production Client E2E Verification Suite
  try {
    const res = await runLiveProductionClientE2ETestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Live Production Client E2E Verification test suite crashed:', err);
    totalFailed++;
  }

  // 24. Subscription Expiry & Access Control Suite
  try {
    const res = await runSubscriptionExpiryAccessTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Subscription Expiry Access test suite crashed:', err);
    totalFailed++;
  }

  // 25. Google OAuth & Async Lead Gen Workspace Audit Suite
  try {
    const res = await runGoogleOAuthAndAsyncLeadGenTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Google OAuth & Async Lead Gen test suite crashed:', err);
    totalFailed++;
  }

  // 26. Authoritative Gmail Resolution & Persistence Regression Suite
  try {
    const res = await runGmailResolutionTests();
    totalPassed += res.passedCount;
    totalFailed += res.totalCount - res.passedCount;
  } catch (err) {
    console.error('Gmail Resolution regression suite crashed:', err);
    totalFailed++;
  }

  // 27. Controlled Test Email & OutreachWorker Isolation Suite
  try {
    const res = await runOutreachTestEmailSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Outreach Test Email suite crashed:', err);
    totalFailed++;
  }

  // 28. Google OAuth Callback Error Transparency & Sync Diagnostics Suite
  try {
    const res = await runGoogleOAuthCallbackDiagnosticsTests();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Google OAuth Callback Diagnostics suite crashed:', err);
    totalFailed++;
  }

  // 29. Multi-Provider Email Discovery & Accuracy Diagnostics Suite
  try {
    const res = await runEmailDiscoveryPipelineTests();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Email Discovery Pipeline suite crashed:', err);
    totalFailed++;
  }

  // 30. Google Maps M2M Access & Security Suite
  try {
    const res = await runGoogleMapsM2mAccessTests();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Google Maps M2M Access suite crashed:', err);
    totalFailed++;
  }

  // 31. Strict Email Availability Filter & Soft-Archive Suite
  try {
    const res = await runEmailAvailabilityFilterTests();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Email Availability Filter suite crashed:', err);
    totalFailed++;
  }

  // 32. Outreach Engine Complete Scheduling, Personalization & Targeting Suite
  try {
    const res = await runOutreachSchedulingUpgradeTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Outreach Scheduling Upgrade suite crashed:', err);
    totalFailed++;
  }

  // 36. Email Personalization & Sender Identity Regression Suite
  try {
    const res = await runEmailPersonalizationAndSenderIdentityTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Email Personalization & Sender Identity test suite crashed:', err);
    totalFailed++;
  }

  // 33. Recipient Validation & Incident Regression Suite
  try {
    const res = await runRecipientValidationIncidentTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Recipient Validation Incident suite crashed:', err);
    totalFailed++;
  }

  // 34. Async Lead Job Regression Suite
  try {
    const res = await runAsyncLeadJobRegressionTests();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Async Lead Job Regression suite crashed:', err);
    totalFailed++;
  }

  // 35. Dashboard & Auth Boot Resilience Suite
  try {
    const res = await runDashboardBootResilienceTests();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Dashboard Boot Resilience suite crashed:', err);
    totalFailed++;
  }

  // 37. Campaign Deletion, Queue Cancellation & Worker Safety Suite
  try {
    const res = await runCampaignDeletionTestSuite();
    totalPassed += res.passed;
    totalFailed += res.failed;
  } catch (err) {
    console.error('Campaign Deletion & Worker Safety suite crashed:', err);
    totalFailed++;
  }

  console.log('\n==================================================');
  console.log('                 FINAL TEST RESULTS               ');
  console.log(`  Passed: ${totalPassed}`);
  console.log(`  Failed: ${totalFailed}`);
  console.log('==================================================');

  if (totalFailed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runAllTests().catch((err) => {
  console.error('Master test runner crashed:', err);
  process.exit(1);
});
