import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../lib/supabase.server';
import { 
  WorkspaceUser, Organization, OrganizationMember, TeamMember, Lead, Campaign, Deal, Appointment, UserRole,
  AiCompanyResearch, AiContactProfile, AiEmailGeneration, AiFollowup, AiMeetingBrief, AiProposal, AiScore,
  OrgRole, OrgPermission, OrgMemberPermission, OrgNotification, OrgAuditLog, OrgTeamActivity, OrgInvitation,
  AutomationWorkflow, WorkflowVersion, WorkflowRun, WorkflowLog, ScheduledJob, AutomationHistory,
  ApiKey, OAuthClient, OAuthToken, WebhookEndpoint, WebhookDelivery, IntegrationConfig, MarketplaceApp, DeveloperLog,
  OutreachCampaign, OutreachStep, OutreachQueueItem, OutreachMessage, OutreachEvent, OutreachReply,
  VoiceCallRecord, VoiceCallEvent, CallStatus, ManualCallActivity, ManualCallOutcome, CallingNumber,
  SalesPilotNotification, AiOutreachProfile
} from '../types';
import { AIAgent, AgentTask, AgentMemory, AgentLog, AgentWorkflow, AgentPermission } from '../types/brain';
import { LeadGenJob } from '../types';
import { isVerifiedFounderEmail } from '../security/founderAllowlist';
import {
  isLeadEligibleForActiveLeads,
  isLeadArchivedOrDeleted,
  hasUsableLeadEmail,
  buildSoftArchiveLeadUpdate,
  resolveLeadEmailStatus,
} from '../lib/leadEmailFilter';

const DB_FILE_PATH = path.join(process.cwd(), 'salespilot_db.json');
const GOOGLE_ACCOUNTS_FILE_PATH = path.join(process.cwd(), 'google_accounts_store.json');

export function isProductionDiskPersistenceDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const isProd =
    env.NODE_ENV === 'production' ||
    Boolean(env.VERCEL) ||
    env.ENVIRONMENT === 'production';
  return isProd && env.ALLOW_LOCALDB_FALLBACK_IN_PRODUCTION !== 'true';
}

export interface DBStructure {
  users: any[];
  organizations: Organization[];
  organizationMembers?: OrganizationMember[];
  teamMembers: TeamMember[];
  leads: Lead[];
  campaigns: Campaign[];
  deals: Deal[];
  appointments: Appointment[];
  sessions: Record<string, { userId: string; expiresAt: number }>;
  oauthNonces?: Record<string, { userId: string; organizationId?: string; expiresAt: number; createdAt: number }>;
  activityLogs: any[];
  loginHistory: any[];
  calendarAccounts: any[];
  gmailAccounts: any[];
  aiCompanyResearch: AiCompanyResearch[];
  aiContactProfiles: AiContactProfile[];
  aiEmailGenerations: AiEmailGeneration[];
  aiFollowups: AiFollowup[];
  aiMeetingBriefs: AiMeetingBrief[];
  aiProposals: AiProposal[];
  aiScores: AiScore[];
  roles?: OrgRole[];
  permissions?: OrgPermission[];
  memberPermissions?: OrgMemberPermission[];
  notifications?: OrgNotification[];
  auditLogs?: OrgAuditLog[];
  teamActivities?: OrgTeamActivity[];
  invitations?: OrgInvitation[];
  workflows?: AutomationWorkflow[];
  workflowVersions?: WorkflowVersion[];
  workflowRuns?: WorkflowRun[];
  workflowLogs?: WorkflowLog[];
  scheduledJobs?: ScheduledJob[];
  automationHistory?: AutomationHistory[];
  apiKeys?: ApiKey[];
  oauthClients?: OAuthClient[];
  oauthTokens?: OAuthToken[];
  webhookEndpoints?: WebhookEndpoint[];
  webhookDeliveries?: WebhookDelivery[];
  integrationConfigs?: IntegrationConfig[];
  marketplaceApps?: MarketplaceApp[];
  developerLogs?: DeveloperLog[];
  aiAgents?: AIAgent[];
  agentTasks?: AgentTask[];
  agentMemories?: AgentMemory[];
  agentLogs?: AgentLog[];
  agentWorkflows?: AgentWorkflow[];
  agentPermissions?: AgentPermission[];
  leadGenJobs?: LeadGenJob[];
  outreachCampaigns?: OutreachCampaign[];
  outreachSteps?: OutreachStep[];
  outreachQueue?: OutreachQueueItem[];
  outreachMessages?: OutreachMessage[];
  outreachEvents?: OutreachEvent[];
  outreachReplies?: OutreachReply[];
  voiceCalls?: VoiceCallRecord[];
  voiceCallEvents?: VoiceCallEvent[];
  manualCallActivities?: ManualCallActivity[];
  callingNumbers?: CallingNumber[];
  followUps?: any[];
  salesPilotNotifications?: SalesPilotNotification[];
  payments?: any[];
  subscriptions?: any[];
  invoices?: any[];
  aiOutreachProfiles?: AiOutreachProfile[];
}

export function isValidCallStateTransition(from: CallStatus, to: CallStatus): boolean {
  if (from === to) return true;

  const validMap: Record<CallStatus, CallStatus[]> = {
    QUEUED: ['DIALING', 'FAILED', 'CANCELLED'],
    DIALING: ['RINGING', 'IN_PROGRESS', 'FAILED', 'CANCELLED'],
    RINGING: ['IN_PROGRESS', 'NO_ANSWER', 'BUSY', 'FAILED', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED', 'FAILED', 'CANCELLED'],
    COMPLETED: [],
    NO_ANSWER: [],
    BUSY: [],
    FAILED: [],
    CANCELLED: []
  };

  const allowed = validMap[from] || [];
  return allowed.includes(to);
}

export class LocalDB {
  private static instance: LocalDB;
  public db: DBStructure = {
    users: [],
    organizations: [],
    organizationMembers: [],
    teamMembers: [],
    leads: [],
    campaigns: [],
    deals: [],
    appointments: [],
    sessions: {},
    oauthNonces: {},
    activityLogs: [],
    loginHistory: [],
    calendarAccounts: [],
    gmailAccounts: [],
    aiCompanyResearch: [],
    aiContactProfiles: [],
    aiEmailGenerations: [],
    aiFollowups: [],
    aiMeetingBriefs: [],
    aiProposals: [],
    aiScores: [],
    roles: [],
    permissions: [],
    memberPermissions: [],
    notifications: [],
    auditLogs: [],
    teamActivities: [],
    invitations: [],
    workflows: [],
    workflowVersions: [],
    workflowRuns: [],
    workflowLogs: [],
    scheduledJobs: [],
    automationHistory: [],
    apiKeys: [],
    oauthClients: [],
    oauthTokens: [],
    webhookEndpoints: [],
    webhookDeliveries: [],
    integrationConfigs: [],
    marketplaceApps: [],
    developerLogs: [],
    aiAgents: [],
    agentTasks: [],
    agentMemories: [],
    agentLogs: [],
    agentWorkflows: [],
    agentPermissions: [],
    outreachCampaigns: [],
    outreachSteps: [],
    outreachQueue: [],
    outreachMessages: [],
    outreachEvents: [],
    outreachReplies: [],
    followUps: [],
    payments: [],
    subscriptions: [],
    invoices: []
  };

  private supabase: SupabaseClient | null = null;
  private isSyncing = false;

  private constructor() {
    this.initialize();
  }

  public static getInstance(): LocalDB {
    if (!LocalDB.instance) {
      LocalDB.instance = new LocalDB();
    }
    return LocalDB.instance;
  }

  private initialize(): void {
    // 1. Try to load existing DB from disk (disabled in production/Vercel runtimes)
    if (!isProductionDiskPersistenceDisabled() && fs.existsSync(DB_FILE_PATH)) {
      try {
        const data = fs.readFileSync(DB_FILE_PATH, 'utf-8');
        this.db = JSON.parse(data);
        
        // Ensure new AI collections exist to avoid undefined crashes
        if (this.db.appointments) {
          this.db.appointments.forEach(a => {
            if ((a as any).googleEventId && String((a as any).googleEventId).startsWith('mock_')) {
              (a as any).googleEventId = '';
              a.googleSynced = false;
              (a as any).syncStatus = 'PENDING_SYNC';
            }
          });
        }
        if (!this.db.aiContactProfiles) this.db.aiContactProfiles = [];
        if (!this.db.aiEmailGenerations) this.db.aiEmailGenerations = [];
        if (!this.db.aiFollowups) this.db.aiFollowups = [];
        if (!this.db.aiMeetingBriefs) this.db.aiMeetingBriefs = [];
        if (!this.db.aiProposals) this.db.aiProposals = [];
        if (!this.db.aiScores) this.db.aiScores = [];
        if (!this.db.roles) this.db.roles = [];
        if (!this.db.permissions) this.db.permissions = [];
        if (!this.db.memberPermissions) this.db.memberPermissions = [];
        if (!this.db.oauthNonces) this.db.oauthNonces = {};
        if (!this.db.notifications) this.db.notifications = [];
        if (!this.db.auditLogs) this.db.auditLogs = [];
        if (!this.db.teamActivities) this.db.teamActivities = [];
        if (!this.db.invitations) this.db.invitations = [];
        if (!this.db.workflows) this.db.workflows = [];
        if (!this.db.workflowVersions) this.db.workflowVersions = [];
        if (!this.db.workflowRuns) this.db.workflowRuns = [];
        if (!this.db.workflowLogs) this.db.workflowLogs = [];
        if (!this.db.scheduledJobs) this.db.scheduledJobs = [];
        if (!this.db.automationHistory) this.db.automationHistory = [];
        if (!this.db.apiKeys) this.db.apiKeys = [];
        if (!this.db.oauthClients) this.db.oauthClients = [];
        if (!this.db.oauthTokens) this.db.oauthTokens = [];
        if (!this.db.webhookEndpoints) this.db.webhookEndpoints = [];
        if (!this.db.webhookDeliveries) this.db.webhookDeliveries = [];
        if (!this.db.integrationConfigs) this.db.integrationConfigs = [];
        if (!this.db.marketplaceApps) this.db.marketplaceApps = [];
        if (!this.db.developerLogs) this.db.developerLogs = [];
        if (!this.db.aiAgents) this.db.aiAgents = [];
        if (!this.db.agentTasks) this.db.agentTasks = [];
        if (!this.db.agentMemories) this.db.agentMemories = [];
        if (!this.db.agentLogs) this.db.agentLogs = [];
        if (!this.db.agentWorkflows) this.db.agentWorkflows = [];
        if (!this.db.agentPermissions) this.db.agentPermissions = [];
        if (!this.db.organizationMembers) this.db.organizationMembers = [];
        if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];
        if (!this.db.outreachSteps) this.db.outreachSteps = [];
        if (!this.db.outreachQueue) this.db.outreachQueue = [];
        if (!this.db.outreachMessages) this.db.outreachMessages = [];
        if (!this.db.outreachReplies) this.db.outreachReplies = [];
        if (!this.db.outreachEvents) this.db.outreachEvents = [];
        if (!this.db.voiceCalls) this.db.voiceCalls = [];
        if (!this.db.voiceCallEvents) this.db.voiceCallEvents = [];
        if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
        if (!this.db.callingNumbers) this.db.callingNumbers = [];
        if (!this.db.followUps) this.db.followUps = [];
        if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];
        if (!this.db.payments) this.db.payments = [];
        if (!this.db.subscriptions) this.db.subscriptions = [];
        if (!this.db.invoices) this.db.invoices = [];

        this.ensureDefaultWorkspacesAndMemberships();

        console.log(`[LocalDB] Loaded database with ${this.db.users?.length || 0} users and ${this.db.leads?.length || 0} leads.`);
      } catch (err) {
        console.error('[LocalDB] Error reading local db file, fallback initialization:', err);
        this.buildDefaultSchema();
      }
    } else {
      this.buildDefaultSchema();
    }

    this.runSafeLegacyDataMigration();

    // 2. Synchronize existing google_accounts_store.json (development backward-compatibility only)
    if (!isProductionDiskPersistenceDisabled()) {
      this.syncGoogleAccountsStore();
    }

    // 3. Initialize Supabase client and perform async auto-migration
    this.initSupabaseClientAndMigrate();
  }

  public runSafeLegacyDataMigration(): void {
    console.log('[LEGACY MIGRATION] Running safe legacy-data migration check...');
    const defaultOrgId = 'org_salespilot_lifetime';
    let migrationLogs: any[] = [];

    if (this.db.leads) {
      for (const lead of this.db.leads) {
        let oldOrg = (lead as any).organizationId;
        let oldUser = (lead as any).userId || (lead as any).assignedToId;
        let resolvedOrg = oldOrg;
        let resolvedUser = oldUser;
        let status = 'SUCCESS';
        let reason = 'Already correctly scoped.';

        if (!resolvedOrg) {
          if (lead.campaignId) {
            const camp = this.db.campaigns?.find(c => c.id === lead.campaignId);
            if ((camp as any)?.organizationId) {
              resolvedOrg = (camp as any).organizationId;
              reason = 'Resolved organization from associated campaign.';
            }
          }
          if (!resolvedOrg) {
            if (oldUser) {
              const owningUser = this.db.users?.find(u => u.id === oldUser);
              if (owningUser?.organizationId) {
                resolvedOrg = owningUser.organizationId;
                reason = 'Resolved organization from owning user.';
              }
            }
            if (!resolvedOrg) {
              resolvedOrg = defaultOrgId;
              reason = 'Assigned to default lifetime organization.';
            }
          }
        }

        if (!resolvedUser) {
          const orgUsers = this.db.users?.filter(u => u.organizationId === resolvedOrg);
          if (orgUsers && orgUsers.length === 1) {
            resolvedUser = orgUsers[0].id;
            reason += ' Assigned sole organization user ownership.';
          } else {
            (lead as any).isShared = true;
            status = 'RESOLVED_ORGANIZATION_ONLY';
            reason += ' User ownership ambiguous; marked shared across organization without random assignment.';
          }
        }

        (lead as any).organizationId = resolvedOrg;
        if (resolvedUser) {
          (lead as any).userId = resolvedUser;
          (lead as any).assignedToId = resolvedUser;
        }

        migrationLogs.push({
          recordType: 'LEAD',
          recordId: lead.id,
          oldOwnership: { organizationId: oldOrg, userId: oldUser },
          resolvedUserId: resolvedUser || null,
          resolvedOrganizationId: resolvedOrg,
          migrationStatus: status,
          reason
        });
      }
    }

    if (this.db.campaigns) {
      for (const camp of this.db.campaigns) {
        if (!(camp as any).organizationId) {
          (camp as any).organizationId = defaultOrgId;
        }
      }
    }
    if (this.db.deals) {
      for (const deal of this.db.deals) {
        if (!(deal as any).organizationId) {
          (deal as any).organizationId = defaultOrgId;
        }
      }
    }
    if (this.db.appointments) {
      for (const apt of this.db.appointments) {
        if (!(apt as any).organizationId) {
          (apt as any).organizationId = defaultOrgId;
        }
      }
    }

    if (migrationLogs.length > 0) {
      console.log(`[LEGACY MIGRATION] Completed safe migration for ${migrationLogs.length} records.`);
    }
    this.save();
  }

  private buildDefaultSchema(): void {
    console.log('[LocalDB] Generating fresh local multi-tenant schema.');
    const isProduction = process.env.NODE_ENV === 'production';

    const roles: OrgRole[] = [
      { id: 'role_owner', organizationId: 'system', name: 'Owner', description: 'Full access to all settings and financial billing controls', isCustom: false, createdAt: new Date().toISOString() },
      { id: 'role_admin', organizationId: 'system', name: 'Admin', description: 'Administrative controls excluding primary ownership changes', isCustom: false, createdAt: new Date().toISOString() },
      { id: 'role_sales_manager', organizationId: 'system', name: 'Sales Manager', description: 'Directs lead distribution, deal pipelines, and CRM performance', isCustom: false, createdAt: new Date().toISOString() },
      { id: 'role_sales_rep', organizationId: 'system', name: 'Sales Representative', description: 'Handles assigned outbound campaigns, lead enrichment, and booked introductions', isCustom: false, createdAt: new Date().toISOString() },
      { id: 'role_marketing', organizationId: 'system', name: 'Marketing', description: 'Designs sequences and builds incoming lead campaign structures', isCustom: false, createdAt: new Date().toISOString() },
      { id: 'role_support', organizationId: 'system', name: 'Support', description: 'Handles customer-facing tickets and helps debug configurations', isCustom: false, createdAt: new Date().toISOString() },
      { id: 'role_viewer', organizationId: 'system', name: 'Viewer', description: 'Read-only access to dashboards, reports, and timeline streams', isCustom: false, createdAt: new Date().toISOString() }
    ];

    const permissions: OrgPermission[] = [
      { id: 'perm_view_crm', name: 'View CRM', description: 'Can view leads, deals, and appointments' },
      { id: 'perm_edit_crm', name: 'Edit CRM', description: 'Can create and update leads, deals, and appointments' },
      { id: 'perm_delete_crm', name: 'Delete CRM', description: 'Can delete leads, deals, and appointments' },
      { id: 'perm_manage_campaigns', name: 'Manage Campaigns', description: 'Can manage outbox sequence campaigns' },
      { id: 'perm_manage_billing', name: 'Manage Billing', description: 'Can manage billing, invoices, and subscriptions' },
      { id: 'perm_manage_ai', name: 'Manage AI', description: 'Can trigger research profiles and email generators' },
      { id: 'perm_manage_integrations', name: 'Manage Integrations', description: 'Can connect Google and third-party keys' },
      { id: 'perm_view_reports', name: 'View Reports', description: 'Can view organization dashboards and statistics' },
      { id: 'perm_manage_team', name: 'Manage Team', description: 'Can invite, update, or remove workspace members' },
      { id: 'perm_manage_settings', name: 'Manage Settings', description: 'Can change company domain, logo, and metadata' }
    ];

    if (isProduction) {
      console.log('[LocalDB] Production environment detected. Initializing strictly empty multi-tenant store.');
      this.db = {
        users: [],
        organizations: [],
        organizationMembers: [],
        teamMembers: [],
        leads: [],
        campaigns: [],
        deals: [],
        appointments: [],
        sessions: {},
        activityLogs: [],
        loginHistory: [],
        calendarAccounts: [],
        gmailAccounts: [],
        aiCompanyResearch: [],
        aiContactProfiles: [],
        aiEmailGenerations: [],
        aiFollowups: [],
        aiMeetingBriefs: [],
        aiProposals: [],
        aiScores: [],
        roles,
        permissions,
        memberPermissions: [],
        notifications: [],
        auditLogs: [],
        teamActivities: [],
        invitations: [],
        outreachCampaigns: [],
        outreachSteps: [],
        outreachQueue: [],
        outreachMessages: [],
        outreachReplies: [],
        outreachEvents: [],
        salesPilotNotifications: []
      };
      this.save();
      return;
    }

    const salt = bcrypt.genSaltSync(10);
    const defaultPasswordHash = bcrypt.hashSync('password123', salt);

    // Initial users (development only)
    const users = [
      {
        id: 'usr_81927391',
        email: 'sohamkharat481@gmail.com',
        fullName: 'Soham Kharat',
        companyName: 'SalesPilot',
        industry: 'SaaS & Software',
        tier: 'ENTERPRISE',
        role: 'OWNER',
        organizationId: 'org_salespilot_lifetime',
        isVerified: true,
        phone: '',
        timezone: 'Asia/Kolkata',
        language: 'English',
        notificationPrefs: { email: true, push: true, weeklyReport: true },
        passwordHash: defaultPasswordHash,
        isFounder: true,
        subscriptionStatus: 'LIFETIME',
        createdAt: new Date().toISOString()
      },
      {
        id: 'usr_ayesha_13008',
        email: 'ayesha.kashif13008@gmail.com',
        fullName: 'Ayesha Kashif',
        companyName: 'SalesPilot',
        industry: 'SaaS & Software',
        tier: 'ENTERPRISE',
        role: 'OWNER',
        organizationId: 'org_ayesha_lifetime',
        isVerified: true,
        phone: '',
        timezone: 'Asia/Kolkata',
        language: 'English',
        notificationPrefs: { email: true, push: true, weeklyReport: true },
        passwordHash: defaultPasswordHash,
        isFounder: true,
        subscriptionStatus: 'LIFETIME',
        createdAt: new Date().toISOString()
      },
      {
        id: 'usr_demo_101',
        email: 'soham@gmail.com',
        fullName: 'Soham Kharat',
        companyName: 'SalesPilot',
        industry: 'SaaS & Software',
        tier: 'ENTERPRISE',
        role: 'OWNER',
        organizationId: 'org_salespilot_lifetime',
        isVerified: true,
        phone: '',
        timezone: 'Asia/Kolkata',
        language: 'English',
        notificationPrefs: { email: true, push: true, weeklyReport: true },
        passwordHash: defaultPasswordHash,
        isFounder: true,
        subscriptionStatus: 'LIFETIME',
        createdAt: new Date().toISOString()
      }
    ];

    // Initial Organizations (development only)
    const organizations: Organization[] = [
      {
        id: 'org_salespilot_lifetime',
        name: 'SalesPilot',
        domain: 'salespilot.co',
        industry: 'SaaS & Software',
        createdAt: new Date().toISOString()
      },
      {
        id: 'org_ayesha_lifetime',
        name: "Ayesha's Workspace",
        domain: 'salespilot.co',
        industry: 'SaaS & Software',
        ownerId: 'usr_ayesha_13008',
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      },
      {
        id: 'org_pordigy_enterprise',
        name: 'Pordigy Enterprise',
        domain: 'pordigy.ai',
        industry: 'AI & Enterprise Software',
        ownerId: 'usr_pordigy_auth_01',
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      }
    ];

    // Initial Team Members (never seeded in production)
    const teamMembers: TeamMember[] = [];
    if (process.env.SALESPILOT_ENABLE_LOCAL_DEMO === 'true' && !isProduction && process.env.NODE_ENV !== 'production') {
      organizations.push({
        id: 'org_demo_starter',
        name: 'Demo Workspace',
        domain: 'demo.workspace',
        industry: 'Marketing Agency',
        createdAt: new Date().toISOString()
      });
      teamMembers.push(
        {
          id: 'tm_1',
          email: 'ankit@horizon.media',
          fullName: 'Ankit Patel',
          role: 'SALES',
          status: 'ACTIVE',
          joinedAt: new Date().toISOString()
        },
        {
          id: 'tm_2',
          email: 'sarah@horizon.media',
          fullName: 'Sarah Jenkins',
          role: 'MANAGER',
          status: 'ACTIVE',
          joinedAt: new Date().toISOString()
        }
      );
    }

    this.db = {
      users,
      organizations,
      teamMembers,
      leads: [],
      campaigns: [],
      deals: [],
      appointments: [],
      sessions: {},
      activityLogs: [
        {
          id: 'al_1',
          userId: 'usr_81927391',
          action: 'Workspace Configured',
          module: 'System',
          timestamp: new Date(Date.now() - 3500000).toISOString(),
          browser: 'Chrome',
          ipAddress: '157.51.92.14',
          device: 'Desktop'
        }
      ],
      loginHistory: [
        {
          id: 'lh_1',
          userId: 'usr_81927391',
          email: 'sohamkharat481@gmail.com',
          ipAddress: '157.51.92.14',
          browser: 'Chrome 122.0.0',
          os: 'macOS Sonoma',
          country: 'India',
          device: 'Desktop',
          loginTime: new Date(Date.now() - 3600000).toISOString()
        }
      ],
      calendarAccounts: [],
      gmailAccounts: [],
      aiCompanyResearch: [],
      aiContactProfiles: [],
      aiEmailGenerations: [],
      aiFollowups: [],
      aiMeetingBriefs: [],
      aiProposals: [],
      aiScores: [],
      roles,
      permissions,
      memberPermissions: [],
      notifications: [],
      auditLogs: [],
      teamActivities: [],
      invitations: [],
      outreachCampaigns: [],
      outreachSteps: [],
      outreachQueue: [],
      outreachMessages: [],
      outreachReplies: [],
      outreachEvents: []
    };

    this.save();
  }

  private syncGoogleAccountsStore(): void {
    if (isProductionDiskPersistenceDisabled()) return;
    if (fs.existsSync(GOOGLE_ACCOUNTS_FILE_PATH)) {
      try {
        const fileContent = fs.readFileSync(GOOGLE_ACCOUNTS_FILE_PATH, 'utf-8');
        const store = JSON.parse(fileContent);
        let modified = false;

        if (store.calendarAccounts && Array.isArray(store.calendarAccounts)) {
          for (const ca of store.calendarAccounts) {
            if (!this.db.calendarAccounts.some(existing => existing.email === ca.email)) {
              this.db.calendarAccounts.push(ca);
              modified = true;
            }
          }
        }

        if (store.gmailAccounts && Array.isArray(store.gmailAccounts)) {
          for (const ga of store.gmailAccounts) {
            if (!this.db.gmailAccounts.some(existing => existing.email === ga.email)) {
              this.db.gmailAccounts.push(ga);
              modified = true;
            }
          }
        }

        if (modified) {
          console.log('[LocalDB] Successfully imported Google OAuth accounts from google_accounts_store.json.');
          this.save();
        }
      } catch (err) {
        console.error('[LocalDB] Error reading google_accounts_store.json:', err);
      }
    }
  }

  private initSupabaseClientAndMigrate(): void {
    this.supabase = getSupabaseClient();

    if (!this.supabase) {
      console.warn('[LocalDB] Supabase is not configured yet. Running in offline-first developer mode.');
      return;
    }

    console.log('[LocalDB] Supabase production client attached from singleton.');
    this.runBackgroundMigration();
  }

  /**
   * Safe execution wrapper with exponential retry logic on transient errors
   */
  private async retryWithBackoff<T>(operation: () => Promise<T>, retries = 3, delay = 100): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (retries <= 0) throw error;
      console.warn(`[DB RETRY] Operation failed. Retrying in ${delay}ms... (Attempts left: ${retries})`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return this.retryWithBackoff(operation, retries - 1, delay * 2);
    }
  }

  /**
   * Automatically migrates local storage JSON contents into live PostgreSQL instance in Supabase
   */
  private async runBackgroundMigration(): Promise<void> {
    if (!this.supabase || this.isSyncing) return;
    this.isSyncing = true;
    console.log('[MIGRATION] Commencing automatic data migration from local storage to PostgreSQL...');

    try {
      // 1. Migrate Organizations
      for (const org of this.db.organizations) {
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('organizations')
            .upsert({
              id: org.id,
              name: org.name,
              domain: org.domain,
              industry: org.industry,
              company_name: org.companyName || org.name,
              slug: org.slug || '',
              website: org.website || '',
              gst_number: org.gstNumber || '',
              country: org.country || 'India',
              timezone: org.timezone || 'Asia/Kolkata',
              currency: org.currency || 'INR',
              logo: org.logo || '',
              owner_id: org.ownerId || null,
              subscription_plan: org.subscriptionPlan || 'STARTER',
              status: org.status || 'ACTIVE',
              created_at: org.createdAt || new Date().toISOString()
            });
        });
      }

      // 2. Migrate Users / Profiles
      for (const user of this.db.users) {
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('users')
            .upsert({
              id: user.id,
              email: user.email,
              full_name: user.fullName || '',
              company_name: user.companyName || '',
              industry: user.industry || '',
              tier: user.tier || 'STARTER',
              role: user.role || 'OWNER',
              organization_id: user.organizationId || null,
              is_verified: !!user.isVerified,
              phone: user.phone || '',
              timezone: user.timezone || 'Asia/Kolkata',
              language: user.language || 'English',
              notification_prefs: user.notificationPrefs || { email: true, push: true, weeklyReport: true },
              password_hash: user.passwordHash || '',
              is_founder: !!user.isFounder,
              subscription_status: user.subscriptionStatus || 'ACTIVE',
              created_at: user.createdAt || new Date().toISOString()
            });
        });
      }

      // 3. Migrate Team Members
      for (const tm of this.db.teamMembers) {
        if (!(tm as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('team_members')
            .upsert({
              id: tm.id,
              organization_id: (tm as any).organizationId,
              user_id: (tm as any).userId || null,
              email: tm.email,
              full_name: tm.fullName || '',
              role: tm.role || 'SALES',
              status: tm.status || 'ACTIVE',
              joined_at: tm.joinedAt || new Date().toISOString()
            });
        });
      }

      // 4. Migrate Leads
      for (const lead of this.db.leads) {
        if (!(lead as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('leads')
            .upsert({
              id: lead.id,
              organization_id: (lead as any).organizationId,
              first_name: lead.firstName,
              last_name: lead.lastName || '',
              email: lead.email || '',
              phone: lead.phone || '',
              company: lead.company || '',
              website: lead.enrichment?.website || '',
              status: lead.status || 'NEW',
              source: lead.source || 'Direct',
              score: lead.confidenceScore || 0,
              campaign_id: lead.campaignId || null,
              notes: lead.notesList?.map(n => n.text).join('\n') || '',
              tags: lead.tags || [],
              custom_fields: (lead as any).customFields || lead.enrichment || {},
              created_at: lead.createdAt || new Date().toISOString(),
              updated_at: lead.lastUpdated || lead.createdAt || new Date().toISOString()
            });
        });
      }

      // 5. Migrate Campaigns
      for (const camp of this.db.campaigns) {
        if (!(camp as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('campaigns')
            .upsert({
              id: camp.id,
              organization_id: (camp as any).organizationId,
              name: camp.name,
              target_audience: camp.targetAudience || 'GENERAL',
              status: camp.status || 'DRAFT',
              subject: (camp as any).subject || camp.steps?.[0]?.subject || '',
              body: (camp as any).body || camp.steps?.[0]?.bodyTemplate || '',
              schedule_time: (camp as any).scheduleTime || null,
              steps: camp.steps || [],
              total_sent: camp.totalSent || 0,
              total_opened: camp.totalOpened || 0,
              total_replied: camp.totalReplied || 0,
              created_at: camp.createdAt || new Date().toISOString(),
              updated_at: (camp as any).updatedAt || camp.createdAt || new Date().toISOString()
            });
        });
      }

      // 6. Migrate Deals
      for (const deal of this.db.deals) {
        if (!(deal as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('deals')
            .upsert({
              id: deal.id,
              organization_id: (deal as any).organizationId,
              lead_id: deal.leadId,
              lead_name: deal.leadName || '',
              company: deal.company || '',
              value_inr: deal.valueInr || 0,
              stage: deal.stage,
              created_at: (deal as any).createdAt || deal.updatedAt || new Date().toISOString(),
              updated_at: deal.updatedAt || new Date().toISOString()
            });
        });
      }

      // 7. Migrate Appointments
      for (const apt of this.db.appointments) {
        if (!(apt as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('appointments')
            .upsert({
              id: apt.id,
              organization_id: (apt as any).organizationId,
              lead_id: apt.leadId,
              lead_name: apt.leadName || '',
              company: apt.company || '',
              email: apt.email || '',
              title: (apt as any).title || ('Meeting with ' + apt.leadName),
              time: apt.dateTime,
              duration_mins: apt.durationMins || 30,
              status: apt.status || 'scheduled',
              meeting_link: apt.meetingLink || '',
              notes: apt.notes || '',
              timezone: apt.timezone || 'Asia/Kolkata',
              google_synced: !!apt.googleSynced,
              google_event_id: apt.googleEventId || '',
              gmail_message_id: apt.gmailMessageId || '',
              reminder_sent: !!apt.reminderSent,
              timeline: apt.timelineList || [],
              created_at: (apt as any).createdAt || new Date().toISOString()
            });
        });
      }

      // 8. Google accounts are managed exclusively and authoritatively via persistAuthoritativeGoogleAccount
      // to guarantee strict foreign-key integrity (google_accounts_user_id_fkey, google_accounts_organization_id_fkey)
      // and prevent unverified background writes.

      // 9. Backport any newer updates from PostgreSQL to memory cache
      console.log('[MIGRATION] Auto-migration successfully executed. Downloading latest updates from PostgreSQL...');
      await this.downloadLatestFromPostgreSQL();

    } catch (err: any) {
      console.error('[MIGRATION ERROR] Failed to complete auto-migration with Supabase:', err.message || err);
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Pulls all records from PostgreSQL back into LocalDB memory to guarantee 100% data freshness
   */
  private async downloadLatestFromPostgreSQL(): Promise<void> {
    if (!this.supabase) return;

    try {
      const { data: orgs } = await this.supabase.from('organizations').select('*');
      if (orgs && orgs.length > 0) {
        this.db.organizations = orgs.map(o => ({
          id: o.id,
          name: o.name,
          domain: o.domain,
          industry: o.industry,
          companyName: o.company_name,
          slug: o.slug,
          website: o.website,
          gstNumber: o.gst_number,
          country: o.country,
          timezone: o.timezone,
          currency: o.currency,
          logo: o.logo,
          ownerId: o.owner_id,
          subscriptionPlan: o.subscription_plan,
          status: o.status,
          createdAt: o.created_at
        }));
      }

      const { data: users } = await this.supabase.from('users').select('*');
      if (users && users.length > 0) {
        this.db.users = users.map(u => {
          const existing = (this.db.users || []).find(loc => loc.id === u.id || loc.email === u.email);
          return {
            id: u.id,
            supabaseAuthId: existing?.supabaseAuthId || (u as any).supabase_auth_id || (u as any).supabaseAuthId,
            email: u.email,
            fullName: u.full_name,
            companyName: u.company_name,
            industry: u.industry,
            tier: u.tier,
            role: u.role,
            organizationId: u.organization_id,
            isVerified: u.is_verified,
            phone: u.phone,
            timezone: u.timezone,
            language: u.language,
            notificationPrefs: u.notification_prefs,
            passwordHash: u.password_hash,
            isFounder: u.is_founder,
            subscriptionStatus: u.subscription_status,
            createdAt: u.created_at
          };
        });
      }

      const { data: members } = await this.supabase.from('team_members').select('*');
      if (members && members.length > 0) {
        this.db.teamMembers = members.map(m => ({
          id: m.id,
          email: m.email,
          fullName: m.full_name,
          role: m.role,
          status: m.status,
          joinedAt: m.joined_at,
          organizationId: m.organization_id,
          userId: m.user_id
        }));
      }

      const { data: leads } = await this.supabase.from('leads').select('*');
      if (leads && leads.length > 0) {
        const remoteLeads = leads.map(l => {
          let parsedNotes: any = {};
          if (typeof l.notes === 'string' && l.notes.startsWith('{')) {
            try {
              parsedNotes = JSON.parse(l.notes);
            } catch (_) {}
          }
          const customFields = typeof l.custom_fields === 'object' && l.custom_fields !== null ? l.custom_fields : {};
          const resolvedEmail = l.email || l.business_email || '';
          const emailStatus = resolveLeadEmailStatus({
            email: resolvedEmail,
            emailStatus: l.email_status || customFields.emailStatus || parsedNotes.emailStatus,
          });
          return {
            id: String(l.id),
            organizationId: l.organization_id,
            firstName: l.first_name || parsedNotes.firstName || l.lead_name?.split(' ')[0] || 'Prospect',
            lastName: l.last_name || parsedNotes.lastName || l.lead_name?.split(' ').slice(1).join(' ') || '',
            email: resolvedEmail,
            emailStatus,
            emailSource: l.email_source || customFields.emailSource || parsedNotes.emailSource || (resolvedEmail ? (l.source || 'Database') : 'NONE'),
            verificationProvider: l.verification_provider || customFields.verificationProvider || parsedNotes.verificationProvider,
            emailVerifiedAt: l.email_verified_at || customFields.emailVerifiedAt || parsedNotes.emailVerifiedAt,
            phone: l.phone || '',
            company: l.company || 'Company',
            status: l.status || 'NEW',
            createdAt: l.created_at || new Date().toISOString(),
            campaignId: l.campaign_id || customFields.campaignId || parsedNotes.campaignId,
            tags: l.tags || parsedNotes.tags || [],
            source: l.source || parsedNotes.source || 'Database',
            lastUpdated: l.updated_at || new Date().toISOString(),
            confidenceScore: l.score || parsedNotes.confidenceScore || 80,
            notesList: parsedNotes.notesList || (l.notes && typeof l.notes === 'string' && !l.notes.startsWith('{') ? [{ id: 'n_' + Date.now(), text: l.notes, createdAt: l.created_at || new Date().toISOString() }] : []),
            timelineList: parsedNotes.timelineList || [],
            tasksList: parsedNotes.tasksList || [],
            archivedFromStatus: customFields.archivedFromStatus || parsedNotes.archivedFromStatus,
            archivedAt: customFields.archivedAt || parsedNotes.archivedAt,
            archiveReason: customFields.archiveReason || parsedNotes.archiveReason,
            enrichment: parsedNotes.enrichment || { website: l.website }
          };
        });
        const existingMap = new Map(this.db.leads.map(l => [l.id, l]));
        remoteLeads.forEach(rl => existingMap.set(rl.id, rl));
        this.db.leads = Array.from(existingMap.values());
      }

      const { data: camps } = await this.supabase.from('campaigns').select('*');
      if (camps && camps.length > 0) {
        if (!this.db.campaigns) this.db.campaigns = [];
        if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];

        const remoteCamps = camps.map(c => ({
          id: c.id,
          name: c.name,
          targetAudience: c.target_audience,
          status: c.status,
          steps: c.steps || [],
          totalSent: c.total_sent || 0,
          totalOpened: c.total_opened || 0,
          totalReplied: c.total_replied || 0,
          createdAt: c.created_at,
          organizationId: c.organization_id || 'org_salespilot_lifetime',
          deletedAt: c.deleted_at || undefined,
          deletedBy: c.deleted_by || undefined
        }));

        const existingCampMap = new Map(this.db.campaigns.map(c => [c.id, c]));
        remoteCamps.forEach(rc => {
          const prev = existingCampMap.get(rc.id);
          const effectiveDeletedAt = prev?.deletedAt || (prev as any)?.deleted_at || rc.deletedAt;
          const effectiveDeletedBy = prev?.deletedBy || (prev as any)?.deleted_by || rc.deletedBy;
          existingCampMap.set(rc.id, {
            ...prev,
            ...rc,
            status: effectiveDeletedAt ? 'DELETED' : rc.status,
            deletedAt: effectiveDeletedAt,
            deletedBy: effectiveDeletedBy
          });
        });
        this.db.campaigns = Array.from(existingCampMap.values());

        // Also merge into outreachCampaigns
        const existingOutreachMap = new Map(this.db.outreachCampaigns.map(o => [o.id, o]));
        remoteCamps.forEach(rc => {
          let targetLeadIds: string[] = [];
          if (rc.targetAudience) {
            try {
              if (typeof rc.targetAudience === 'string' && rc.targetAudience.startsWith('[')) {
                targetLeadIds = JSON.parse(rc.targetAudience);
              }
            } catch (e) {}
          }
          const prev = existingOutreachMap.get(rc.id);
          const effectiveDeletedAt = prev?.deletedAt || (prev as any)?.deleted_at || rc.deletedAt;
          const effectiveDeletedBy = prev?.deletedBy || (prev as any)?.deleted_by || rc.deletedBy;
          existingOutreachMap.set(rc.id, {
            id: rc.id,
            organizationId: rc.organizationId,
            name: rc.name,
            status: (effectiveDeletedAt ? 'DELETED' : rc.status) as any,
            targetLeadIds: prev?.targetLeadIds?.length ? prev.targetLeadIds : targetLeadIds,
            dailyLimit: prev?.dailyLimit || 30,
            createdAt: rc.createdAt,
            updatedAt: prev?.updatedAt || rc.createdAt,
            deletedAt: effectiveDeletedAt,
            deletedBy: effectiveDeletedBy,
            stats: prev?.stats
          });
        });
        this.db.outreachCampaigns = Array.from(existingOutreachMap.values());
      }

      const { data: deals } = await this.supabase.from('deals').select('*');
      if (deals && deals.length > 0) {
        this.db.deals = deals.map(d => ({
          id: d.id,
          organizationId: d.organization_id || d.organizationId,
          leadId: d.lead_id || d.leadId,
          leadName: d.lead_name || d.leadName,
          company: d.company,
          contactName: d.contact_name || d.contactName,
          value: d.value !== undefined ? Number(d.value) : Number(d.value_inr || 0),
          valueInr: Number(d.value_inr || d.value || 0),
          currency: d.currency || 'INR',
          stage: d.stage,
          probability: d.probability !== undefined ? Number(d.probability) : undefined,
          expectedCloseDate: d.expected_close_date || d.expectedCloseDate,
          assignedUserId: d.assigned_user_id || d.assignedUserId,
          assignedUserName: d.assigned_user_name || d.assignedUserName,
          source: d.source || 'MANUAL',
          description: d.description || '',
          notes: d.notes || '',
          nextAction: d.next_action || d.nextAction,
          createdAt: d.created_at || d.createdAt || d.updated_at || new Date().toISOString(),
          updatedAt: d.updated_at || d.updatedAt || new Date().toISOString(),
          wonAt: d.won_at || d.wonAt,
          lostAt: d.lost_at || d.lostAt,
          lostReason: d.lost_reason || d.lostReason
        }));
      }

      const { data: apts } = await this.supabase.from('appointments').select('*');
      if (apts && apts.length > 0) {
        this.db.appointments = apts.map(a => {
          let gEventId = a.google_event_id || '';
          let synced = !!a.google_synced;
          if (gEventId.startsWith('mock_')) {
            gEventId = '';
            synced = false;
          }
          return {
            id: a.id,
            leadId: a.lead_id,
            leadName: a.lead_name,
            company: a.company,
            email: a.email || '',
            dateTime: a.time,
            durationMins: a.duration_mins,
            status: a.status,
            meetingLink: a.meeting_link || '',
            notes: a.notes || '',
            timezone: a.timezone || 'Asia/Kolkata',
            googleSynced: synced,
            googleEventId: gEventId,
            gmailMessageId: a.gmail_message_id || '',
            reminderSent: !!a.reminder_sent,
            timelineList: a.timeline || []
          };
        });
      }

      // Sync local file in development only
      if (!isProductionDiskPersistenceDisabled()) {
        fs.writeFileSync(DB_FILE_PATH, JSON.stringify(this.db, null, 2), 'utf-8');
      }
    } catch (err: any) {
      console.error('[DB SYNC] Failed to download latest data from PostgreSQL:', err.message || err);
    }
  }

  public save(): void {
    try {
      // 1. Keep local cache in development only; never write tokens/DB to serverless disk in production
      if (!isProductionDiskPersistenceDisabled()) {
        fs.writeFileSync(DB_FILE_PATH, JSON.stringify(this.db, null, 2), 'utf-8');

        const oauthStore = {
          calendarAccounts: this.db.calendarAccounts,
          gmailAccounts: this.db.gmailAccounts
        };
        fs.writeFileSync(GOOGLE_ACCOUNTS_FILE_PATH, JSON.stringify(oauthStore, null, 2), 'utf-8');
      }

      // 2. Perform live async push to Supabase PostgreSQL with Retry and Transactional Safety
      if (this.supabase && !this.isSyncing) {
        this.pushLocalUpdatesToPostgreSQL().catch(err => {
          console.error('[DATABASE PUSH ERROR] Failed to stream live writes to PostgreSQL:', err);
        });
      }
    } catch (err) {
      console.error('[LocalDB] Error saving db to disk:', err);
    }
  }

  /**
   * Scans and upserts local changes to PostgreSQL asynchronously
   */
  private async pushLocalUpdatesToPostgreSQL(): Promise<void> {
    if (!this.supabase) return;

    // Process leads, deals, appointments, campaigns, team members, google accounts dynamically
    // Wrapped in optimistic locking constraints and backoff retries
    try {
      // Organizations
      for (const org of this.db.organizations) {
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('organizations')
            .upsert({
              id: org.id,
              name: org.name,
              domain: org.domain,
              industry: org.industry,
              company_name: org.companyName || org.name,
              slug: org.slug || '',
              website: org.website || '',
              gst_number: org.gstNumber || '',
              country: org.country || 'India',
              timezone: org.timezone || 'Asia/Kolkata',
              currency: org.currency || 'INR',
              logo: org.logo || '',
              owner_id: org.ownerId || null,
              subscription_plan: org.subscriptionPlan || 'STARTER',
              status: org.status || 'ACTIVE',
              created_at: org.createdAt || new Date().toISOString()
            });
        });
      }

      // Users
      for (const user of this.db.users) {
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('users')
            .upsert({
              id: user.id,
              email: user.email,
              full_name: user.fullName || '',
              company_name: user.companyName || '',
              industry: user.industry || '',
              tier: user.tier || 'STARTER',
              role: user.role || 'OWNER',
              organization_id: user.organizationId || null,
              is_verified: !!user.isVerified,
              phone: user.phone || '',
              timezone: user.timezone || 'Asia/Kolkata',
              language: user.language || 'English',
              notification_prefs: user.notificationPrefs || {},
              password_hash: user.passwordHash || '',
              is_founder: !!user.isFounder,
              subscription_status: user.subscriptionStatus || 'ACTIVE',
              created_at: user.createdAt || new Date().toISOString()
            });
        });
      }

      // Leads with Optimistic Locking Check
      for (const lead of this.db.leads) {
        await this.retryWithBackoff(async () => {
          // Optimistic locking check: check if the remote lead has a newer updated_at timestamp
          const { data: existingRemote } = await this.supabase!
            .from('leads')
            .select('updated_at')
            .eq('id', lead.id)
            .maybeSingle();

          const remoteTime = existingRemote?.updated_at ? new Date(existingRemote.updated_at).getTime() : 0;
          const localTime = (lead as any).lastUpdated || lead.createdAt ? new Date((lead as any).lastUpdated || lead.createdAt).getTime() : 0;
          if (remoteTime > localTime) {
            console.warn(`[OPTIMISTIC LOCK] Remote lead ${lead.id} is newer than local. Skipping write to avoid overwrite.`);
            return;
          }

          if (!(lead as any).organizationId) return;
          await this.supabase!
            .from('leads')
            .upsert({
              id: lead.id,
              organization_id: (lead as any).organizationId,
              first_name: lead.firstName,
              last_name: lead.lastName || '',
              email: lead.email || '',
              phone: lead.phone || '',
              company: lead.company || '',
              website: lead.enrichment?.website || '',
              status: lead.status || 'NEW',
              source: lead.source || 'Direct',
              score: lead.confidenceScore || 0,
              campaign_id: lead.campaignId || null,
              notes: lead.notesList?.map(n => n.text).join('\n') || '',
              tags: lead.tags || [],
              custom_fields: (lead as any).customFields || lead.enrichment || {},
              created_at: lead.createdAt || new Date().toISOString(),
              updated_at: (lead as any).lastUpdated || lead.createdAt || new Date().toISOString()
            });
        });
      }

      // Deals
      for (const deal of this.db.deals) {
        if (!(deal as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('deals')
            .upsert({
              id: deal.id,
              organization_id: (deal as any).organizationId,
              lead_id: deal.leadId,
              lead_name: deal.leadName || '',
              company: deal.company || '',
              value_inr: deal.valueInr || 0,
              stage: deal.stage,
              created_at: (deal as any).createdAt || deal.updatedAt || new Date().toISOString(),
              updated_at: deal.updatedAt || new Date().toISOString()
            });
        });
      }

      // Appointments
      for (const apt of this.db.appointments) {
        if (!(apt as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('appointments')
            .upsert({
              id: apt.id,
              organization_id: (apt as any).organizationId,
              lead_id: apt.leadId,
              lead_name: apt.leadName || '',
              company: apt.company || '',
              email: apt.email || '',
              title: (apt as any).title || ('Meeting with ' + apt.leadName),
              time: apt.dateTime,
              duration_mins: apt.durationMins || 30,
              status: apt.status || 'scheduled',
              meeting_link: apt.meetingLink || '',
              notes: apt.notes || '',
              timezone: apt.timezone || 'Asia/Kolkata',
              google_synced: !!apt.googleSynced,
              google_event_id: apt.googleEventId || '',
              gmail_message_id: apt.gmailMessageId || '',
              reminder_sent: !!apt.reminderSent,
              timeline: apt.timelineList || [],
              created_at: (apt as any).createdAt || new Date().toISOString()
            });
        });
      }

      // Campaigns
      for (const camp of this.db.campaigns) {
        if (!(camp as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('campaigns')
            .upsert({
              id: camp.id,
              organization_id: (camp as any).organizationId,
              name: camp.name,
              target_audience: camp.targetAudience || 'GENERAL',
              status: camp.status || 'DRAFT',
              subject: (camp as any).subject || camp.steps?.[0]?.subject || '',
              body: (camp as any).body || camp.steps?.[0]?.bodyTemplate || '',
              schedule_time: (camp as any).scheduleTime || null,
              steps: camp.steps || [],
              total_sent: camp.totalSent || 0,
              total_opened: camp.totalOpened || 0,
              total_replied: camp.totalReplied || 0,
              created_at: camp.createdAt || new Date().toISOString(),
              updated_at: (camp as any).updatedAt || camp.createdAt || new Date().toISOString()
            });
        });
      }

      // Team members
      for (const tm of this.db.teamMembers) {
        if (!(tm as any).organizationId) continue;
        await this.retryWithBackoff(async () => {
          await this.supabase!
            .from('team_members')
            .upsert({
              id: tm.id,
              organization_id: (tm as any).organizationId,
              user_id: (tm as any).userId || null,
              email: tm.email,
              full_name: tm.fullName || '',
              role: tm.role || 'SALES',
              status: tm.status || 'ACTIVE',
              joined_at: tm.joinedAt || new Date().toISOString()
            });
        });
      }

      // Google Accounts are persisted authoritatively via persistAuthoritativeGoogleAccount
      // to enforce strict foreign key constraints (public.users, public.organizations) and prevent 23503 errors.
    } catch (pushErr: any) {
      console.error('[DB LIVE STREAM PUSH FAILED]', pushErr.message || pushErr);
    }
  }

  // --- Users Operations ---
  public getUserByEmail(email: string): any | null {
    if (!email) return null;
    return this.db.users.find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
  }

  public getUserById(id: string): any | null {
    return this.db.users.find(u => u.id === id) || null;
  }

  public getWorkspaceUsers(organizationId: string): any[] {
    if (!this.db.users) this.db.users = [];
    return this.db.users.filter(u => u.organizationId === organizationId);
  }

  public addUser(user: any): void {
    this.db.users.push(user);
    this.save();
  }

  public updateUser(id: string, data: Partial<any>): boolean {
    const idx = this.db.users.findIndex(u => u.id === id);
    if (idx !== -1) {
      this.db.users[idx] = { ...this.db.users[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  // --- Organizations Operations ---
  public getOrganizationById(id: string): Organization | null {
    return this.db.organizations.find(o => o.id === id) || null;
  }

  public addOrganization(org: Organization): void {
    this.db.organizations.push(org);
    this.save();
  }

  public updateOrganization(id: string, data: Partial<Organization>): boolean {
    const idx = this.db.organizations.findIndex(o => o.id === id);
    if (idx !== -1) {
      this.db.organizations[idx] = { ...this.db.organizations[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  // --- Organization Members Operations ---
  public getOrganizationMembers(organizationId?: string): OrganizationMember[] {
    if (!this.db.organizationMembers) this.db.organizationMembers = [];
    if (!organizationId) return [];
    return this.db.organizationMembers.filter(m => Boolean(m.organizationId) && m.organizationId === organizationId);
  }

  public getOrganizationMembersByUserId(userId: string): OrganizationMember[] {
    if (!this.db.organizationMembers) this.db.organizationMembers = [];
    if (!userId) return [];
    return this.db.organizationMembers.filter(m => m.userId === userId);
  }

  public getMemberByUserId(userId: string): OrganizationMember | null {
    if (!this.db.organizationMembers) this.db.organizationMembers = [];
    return this.db.organizationMembers.find(m => m.userId === userId) || null;
  }

  public addOrUpdateOrganizationMember(member: OrganizationMember): OrganizationMember {
    if (!this.db.organizationMembers) this.db.organizationMembers = [];
    const idx = this.db.organizationMembers.findIndex(m => m.userId === member.userId && m.organizationId === member.organizationId);
    if (idx >= 0) {
      this.db.organizationMembers[idx] = { ...this.db.organizationMembers[idx], ...member };
    } else {
      this.db.organizationMembers.push(member);
    }
    this.save();
    return member;
  }

  public getOrganizationByUserId(userId: string): Organization | null {
    const member = this.getMemberByUserId(userId);
    if (member) {
      return this.getOrganizationById(member.organizationId);
    }
    const user = this.getUserById(userId);
    if (user?.organizationId) {
      return this.getOrganizationById(user.organizationId);
    }
    return null;
  }

  public ensureDefaultWorkspacesAndMemberships(): void {
    if (!this.db.organizationMembers) this.db.organizationMembers = [];
    if (!this.db.organizations) this.db.organizations = [];
    if (!this.db.users) this.db.users = [];

    // 1. Soham Kharat workspace & membership
    const sohamUser = this.db.users.find(u => u.email?.toLowerCase() === 'sohamkharat481@gmail.com' || u.id === 'usr_81927391');
    if (sohamUser) {
      sohamUser.organizationId = 'org_salespilot_lifetime';
      sohamUser.role = 'OWNER';
      sohamUser.tier = 'ENTERPRISE';
      sohamUser.isFounder = true;
      sohamUser.subscriptionStatus = 'LIFETIME';
    }

    // 1b. Ayesha Kashif workspace & membership
    const ayeshaUser = this.db.users.find(u => u.email?.toLowerCase() === 'ayesha.kashif13008@gmail.com' || u.id === 'usr_ayesha_13008');
    if (ayeshaUser) {
      ayeshaUser.organizationId = 'org_ayesha_lifetime';
      ayeshaUser.role = 'OWNER';
      ayeshaUser.tier = 'ENTERPRISE';
      ayeshaUser.isFounder = true;
      ayeshaUser.subscriptionStatus = 'LIFETIME';
    }

    let ayeshaOrg = this.getOrganizationById('org_ayesha_lifetime');
    if (!ayeshaOrg) {
      ayeshaOrg = {
        id: 'org_ayesha_lifetime',
        name: "Ayesha's Workspace",
        companyName: 'SalesPilot',
        domain: 'salespilot.co',
        industry: 'SaaS & Software',
        ownerId: ayeshaUser ? ayeshaUser.id : 'usr_ayesha_13008',
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.organizations.push(ayeshaOrg);
    } else {
      ayeshaOrg.ownerId = ayeshaUser ? ayeshaUser.id : 'usr_ayesha_13008';
      ayeshaOrg.subscriptionPlan = 'ENTERPRISE';
    }

    let sohamOrg = this.getOrganizationById('org_salespilot_lifetime');
    if (!sohamOrg) {
      sohamOrg = {
        id: 'org_salespilot_lifetime',
        name: 'SalesPilot',
        companyName: 'SalesPilot',
        domain: 'salespilot.co',
        industry: 'SaaS & Software',
        ownerId: sohamUser ? sohamUser.id : 'usr_81927391',
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: '2026-07-23T06:56:37.176+00:00'
      };
      this.db.organizations.push(sohamOrg);
    } else {
      sohamOrg.ownerId = sohamUser ? sohamUser.id : 'usr_81927391';
      sohamOrg.subscriptionPlan = 'ENTERPRISE';
    }

    const sohamUserId = sohamUser ? sohamUser.id : 'usr_81927391';
    const sohamMemberIdx = this.db.organizationMembers.findIndex(m => m.userId === sohamUserId && m.organizationId === 'org_salespilot_lifetime');
    if (sohamMemberIdx === -1) {
      this.db.organizationMembers.push({
        id: `orgm_${sohamUserId}_org_salespilot_lifetime`,
        organizationId: 'org_salespilot_lifetime',
        userId: sohamUserId,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });
    }

    const ayeshaUserId = ayeshaUser ? ayeshaUser.id : 'usr_ayesha_13008';
    const ayeshaMemberIdx = this.db.organizationMembers.findIndex(m => m.userId === ayeshaUserId && m.organizationId === 'org_ayesha_lifetime');
    if (ayeshaMemberIdx === -1) {
      this.db.organizationMembers.push({
        id: `orgm_${ayeshaUserId}_org_ayesha_lifetime`,
        organizationId: 'org_ayesha_lifetime',
        userId: ayeshaUserId,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });
    }

    // 1c. Anjana Padhi Lifetime Enterprise workspace & membership
    let anjanaUser = this.db.users.find(u => u.email?.toLowerCase() === 'anjanapadhi21@gmail.com' || u.id === 'usr_anjana_21');
    if (!anjanaUser) {
      const salt = bcrypt.genSaltSync(10);
      anjanaUser = {
        id: 'usr_anjana_21',
        email: 'anjanapadhi21@gmail.com',
        fullName: 'Anjana Padhi',
        companyName: "Anjana's Workspace",
        industry: 'SaaS & Software',
        tier: 'ENTERPRISE',
        role: 'OWNER',
        organizationId: 'org_anjana_21',
        isVerified: true,
        phone: '',
        timezone: 'Asia/Kolkata',
        language: 'English',
        notificationPrefs: { email: true, push: true, weeklyReport: true },
        passwordHash: bcrypt.hashSync('Anjana2026!', salt),
        isFounder: false,
        subscriptionStatus: 'LIFETIME',
        createdAt: new Date().toISOString()
      };
      this.db.users.push(anjanaUser);
    } else {
      anjanaUser.organizationId = 'org_anjana_21';
      anjanaUser.role = 'OWNER';
      anjanaUser.tier = 'ENTERPRISE';
      anjanaUser.isFounder = false;
      anjanaUser.subscriptionStatus = 'LIFETIME';
    }

    let anjanaOrg = this.getOrganizationById('org_anjana_21');
    if (!anjanaOrg) {
      anjanaOrg = {
        id: 'org_anjana_21',
        name: "Anjana's Workspace",
        companyName: "Anjana's Workspace",
        domain: 'gmail.com',
        industry: 'SaaS & Software',
        ownerId: anjanaUser.id,
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.organizations.push(anjanaOrg);
    } else {
      anjanaOrg.ownerId = anjanaUser.id;
      anjanaOrg.subscriptionPlan = 'ENTERPRISE';
    }

    const anjanaMemberIdx = this.db.organizationMembers.findIndex(m => m.userId === anjanaUser.id && m.organizationId === 'org_anjana_21');
    if (anjanaMemberIdx === -1) {
      this.db.organizationMembers.push({
        id: `orgm_${anjanaUser.id}_org_anjana_21`,
        organizationId: 'org_anjana_21',
        userId: anjanaUser.id,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });
    }

    if (!this.getSubscriptionByOrgId('org_anjana_21')) {
      this.saveSubscription({
        id: 'sub_anjana_lifetime',
        organization_id: 'org_anjana_21',
        plan_id: 'ENTERPRISE',
        status: 'ACTIVE',
        subscription_type: 'LIFETIME',
        current_period_start: new Date().toISOString(),
        current_period_end: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }

    // 2. Pordigy Enterprise workspace & membership
    let pordigyUser = this.db.users.find(u => u.email?.toLowerCase() === 'pordigyai@gmail.com' || u.id === 'usr_pordigy_auth_01');
    if (!pordigyUser) {
      const salt = bcrypt.genSaltSync(10);
      pordigyUser = {
        id: 'usr_pordigy_auth_01',
        email: 'pordigyai@gmail.com',
        fullName: 'Pordigy Enterprise',
        companyName: 'Pordigy AI',
        industry: 'AI & Enterprise Software',
        tier: 'ENTERPRISE',
        role: 'OWNER',
        organizationId: 'org_pordigy_enterprise',
        isVerified: true,
        phone: '',
        timezone: 'Asia/Kolkata',
        language: 'English',
        notificationPrefs: { email: true, push: true, weeklyReport: true },
        passwordHash: bcrypt.hashSync('pordigy2026!', salt),
        isFounder: false,
        subscriptionStatus: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.users.push(pordigyUser);
    } else {
      pordigyUser.organizationId = 'org_pordigy_enterprise';
      pordigyUser.role = 'OWNER';
      pordigyUser.tier = 'ENTERPRISE';
      pordigyUser.isFounder = false;
      pordigyUser.subscriptionStatus = 'ACTIVE';
    }

    let pordigyOrg = this.getOrganizationById('org_pordigy_enterprise');
    if (!pordigyOrg) {
      pordigyOrg = {
        id: 'org_pordigy_enterprise',
        name: 'Pordigy Enterprise',
        companyName: 'Pordigy Enterprise',
        domain: 'pordigy.ai',
        industry: 'AI & Enterprise Software',
        ownerId: pordigyUser.id,
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.organizations.push(pordigyOrg);
    } else {
      pordigyOrg.ownerId = pordigyUser.id;
      pordigyOrg.subscriptionPlan = 'ENTERPRISE';
    }

    const pordigyMemberIdx = this.db.organizationMembers.findIndex(m => m.userId === pordigyUser.id && m.organizationId === 'org_pordigy_enterprise');
    if (pordigyMemberIdx === -1) {
      this.db.organizationMembers.push({
        id: `orgm_${pordigyUser.id}_org_pordigy_enterprise`,
        organizationId: 'org_pordigy_enterprise',
        userId: pordigyUser.id,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });
    }

    // 3. Customer Test Acme workspace & membership
    let customerUser = this.db.users.find(u => u.email?.toLowerCase() === 'customer.test@company.com' || u.id === 'usr_customer_acme_01');
    if (!customerUser) {
      const salt = bcrypt.genSaltSync(10);
      customerUser = {
        id: 'usr_customer_acme_01',
        email: 'customer.test@company.com',
        fullName: 'Acme Test Customer',
        companyName: 'Acme Corp',
        industry: 'General Software',
        tier: 'STARTER',
        role: 'OWNER',
        organizationId: 'org_customer_acme',
        isVerified: true,
        phone: '',
        timezone: 'Asia/Kolkata',
        language: 'English',
        notificationPrefs: { email: true, push: true, weeklyReport: true },
        passwordHash: bcrypt.hashSync('Customer2026!', salt),
        isFounder: false,
        subscriptionStatus: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.users.push(customerUser);
    } else {
      customerUser.organizationId = 'org_customer_acme';
      customerUser.role = 'OWNER';
      customerUser.tier = 'STARTER';
      customerUser.isFounder = false;
    }

    let customerOrg = this.getOrganizationById('org_customer_acme');
    if (!customerOrg) {
      customerOrg = {
        id: 'org_customer_acme',
        name: 'Acme Corp',
        companyName: 'Acme Corp',
        domain: 'acme.test',
        industry: 'General Software',
        ownerId: customerUser.id,
        subscriptionPlan: 'STARTER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.organizations.push(customerOrg);
    } else {
      customerOrg.name = customerOrg.name || 'Acme Corp';
    }

    const customerMemberIdx = this.db.organizationMembers.findIndex(m => m.userId === customerUser.id && m.organizationId === 'org_customer_acme');
    if (customerMemberIdx === -1) {
      this.db.organizationMembers.push({
        id: `orgm_${customerUser.id}_org_customer_acme`,
        organizationId: 'org_customer_acme',
        userId: customerUser.id,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });
    }

    // Ensure database state is saved
    this.save();
  }

  /**
   * Reconcile founder identity to a single canonical provider ID and organization
   */
  public reconcileFounderCanonicalId(canonicalUserId: string, email: string): WorkspaceUser | null {
    if (!canonicalUserId || email.toLowerCase() !== 'sohamkharat481@gmail.com') return null;
    const emailLower = email.toLowerCase();
    
    // Find all records matching this founder
    const matchingUsers = this.db.users.filter(u => u.email?.toLowerCase() === emailLower || u.id === canonicalUserId || u.id === 'usr_81927391');
    
    // Ensure one canonical founder record exists
    let canonical = this.db.users.find(u => u.id === canonicalUserId);
    if (!canonical) {
      const template = matchingUsers[0];
      canonical = {
        id: canonicalUserId,
        email: emailLower,
        fullName: template?.fullName || 'Soham Kharat',
        companyName: template?.companyName || 'SalesPilot',
        industry: template?.industry || 'SaaS & Software',
        tier: 'ENTERPRISE',
        role: 'OWNER',
        organizationId: 'org_salespilot_lifetime',
        isVerified: true,
        phone: template?.phone || '',
        timezone: template?.timezone || 'Asia/Kolkata',
        language: template?.language || 'English',
        isFounder: true,
        subscriptionStatus: 'LIFETIME',
        createdAt: template?.createdAt || new Date().toISOString()
      };
      this.db.users.push(canonical);
    }

    canonical.id = canonicalUserId;
    canonical.email = emailLower;
    canonical.organizationId = 'org_salespilot_lifetime';
    canonical.role = 'OWNER';
    canonical.tier = 'ENTERPRISE';
    canonical.isFounder = true;
    canonical.subscriptionStatus = 'LIFETIME';

    // Remove legacy duplicates from users array
    this.db.users = this.db.users.filter(u => u.id === canonicalUserId || u.email?.toLowerCase() !== emailLower);
    this.db.users.push(canonical);

    // Reconcile dependent entities from legacy IDs ('usr_81927391', etc.) to canonicalUserId
    const legacyIds = new Set(['usr_81927391', ...matchingUsers.map(u => u.id)]);
    legacyIds.delete(canonicalUserId);

    if (legacyIds.size > 0) {
      this.db.leads.forEach(l => {
        if (l.userId && legacyIds.has(l.userId)) l.userId = canonicalUserId;
        if (l.organizationId === 'org_13ba0bdd' || (l.userId === canonicalUserId && !l.organizationId)) {
          l.organizationId = 'org_salespilot_lifetime';
        }
      });

      this.db.campaigns.forEach(c => {
        if ((c as any).userId && legacyIds.has((c as any).userId)) (c as any).userId = canonicalUserId;
        if (c.organizationId === 'org_13ba0bdd') c.organizationId = 'org_salespilot_lifetime';
      });

      this.db.deals.forEach(d => {
        if ((d as any).userId && legacyIds.has((d as any).userId)) (d as any).userId = canonicalUserId;
        if (d.organizationId === 'org_13ba0bdd') d.organizationId = 'org_salespilot_lifetime';
      });

      this.db.appointments.forEach(a => {
        if ((a as any).userId && legacyIds.has((a as any).userId)) (a as any).userId = canonicalUserId;
        if (a.organizationId === 'org_13ba0bdd') a.organizationId = 'org_salespilot_lifetime';
      });

      this.db.leadGenJobs.forEach(j => {
        if (j.userId && legacyIds.has(j.userId)) j.userId = canonicalUserId;
        if (j.organizationId === 'org_13ba0bdd') j.organizationId = 'org_salespilot_lifetime';
      });

      this.db.organizationMembers = this.db.organizationMembers.filter(m => !legacyIds.has(m.userId) || m.organizationId !== 'org_salespilot_lifetime');
    }

    // Ensure org_salespilot_lifetime has ownerId = canonicalUserId
    let org = this.getOrganizationById('org_salespilot_lifetime');
    if (!org) {
      org = {
        id: 'org_salespilot_lifetime',
        name: 'SalesPilot Lifetime',
        companyName: 'SalesPilot',
        domain: 'salespilot.co',
        industry: 'SaaS & Software',
        ownerId: canonicalUserId,
        subscriptionPlan: 'ENTERPRISE',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      this.db.organizations.push(org);
    } else {
      org.ownerId = canonicalUserId;
      org.subscriptionPlan = 'ENTERPRISE';
      org.status = 'ACTIVE';
    }

    // Clean up any stale org_13ba0bdd
    this.db.organizations = this.db.organizations.filter(o => o.id !== 'org_13ba0bdd');

    // Ensure organization membership
    const memberIdx = this.db.organizationMembers.findIndex(m => m.userId === canonicalUserId && m.organizationId === 'org_salespilot_lifetime');
    if (memberIdx === -1) {
      this.db.organizationMembers.push({
        id: `orgm_${canonicalUserId}_org_salespilot_lifetime`,
        organizationId: 'org_salespilot_lifetime',
        userId: canonicalUserId,
        role: 'OWNER',
        status: 'ACTIVE',
        createdAt: new Date().toISOString()
      });
    }

    this.save();
    return canonical;
  }

  // --- Team Members Operations ---
  public addTeamMember(member: TeamMember): void {
    this.db.teamMembers.push(member);
    this.save();
  }

  public updateTeamMember(id: string, data: Partial<TeamMember>): boolean {
    const idx = this.db.teamMembers.findIndex(tm => tm.id === id);
    if (idx !== -1) {
      this.db.teamMembers[idx] = { ...this.db.teamMembers[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  public deleteTeamMember(id: string): boolean {
    const initialLen = this.db.teamMembers.length;
    this.db.teamMembers = this.db.teamMembers.filter(tm => tm.id !== id);
    if (this.db.teamMembers.length !== initialLen) {
      this.save();
      if (this.supabase) {
        this.supabase.from('team_members').delete().eq('id', id).then();
      }
      return true;
    }
    return false;
  }

  // --- Leads Operations with Tenants & User isolation ---
  public getLeads(organizationId: string | undefined, userId?: string): Lead[] {
    if (!organizationId) return [];
    return this.db.leads.filter(l => {
      const orgMatch = Boolean((l as any).organizationId) && (l as any).organizationId === organizationId;
      if (!orgMatch) return false;
      if (userId) {
        const leadUser = (l as any).userId || (l as any).user_id || (l as any).createdBy || (l as any).assignedTo;
        if (leadUser && leadUser !== userId) return false;
      }
      return true;
    });
  }

  /**
   * Automatically archives (soft-deletes) existing leads within a single organization
   * that have no usable email address (EMAIL_NOT_FOUND, INVALID, empty, or malformed).
   * Never reads or modifies any other organization's leads. Preserves history and campaignId.
   */
  public reconcileOrgLeadsEmailAvailability(organizationId: string): { archivedCount: number; archivedLeadIds: string[] } {
    if (!organizationId) return { archivedCount: 0, archivedLeadIds: [] };
    const archivedLeadIds: string[] = [];
    for (let i = 0; i < this.db.leads.length; i++) {
      const lead = this.db.leads[i];
      if ((lead as any).organizationId !== organizationId) continue;
      if (isLeadArchivedOrDeleted(lead)) continue;
      if (!hasUsableLeadEmail(lead)) {
        const archivePatch = buildSoftArchiveLeadUpdate(lead);
        this.db.leads[i] = { ...lead, ...archivePatch };
        archivedLeadIds.push(lead.id);
      }
    }
    if (archivedLeadIds.length > 0) {
      this.save();
    }
    return { archivedCount: archivedLeadIds.length, archivedLeadIds };
  }

  /**
   * Returns active, email-eligible leads for an organization after reconciling
   * any email-less active leads via reversible archiving.
   */
  public getActiveLeads(organizationId: string | undefined, userId?: string): Lead[] {
    if (!organizationId) return [];
    this.reconcileOrgLeadsEmailAvailability(organizationId);
    return this.getLeads(organizationId, userId).filter(l => isLeadEligibleForActiveLeads(l));
  }

  public getAllLeads(): Lead[] {
    return this.db.leads;
  }

  public getLeadById(id: string, organizationId?: string, userId?: string): Lead | null {
    const lead = this.db.leads.find(l => l.id === id);
    if (!lead) return null;
    if (organizationId && (lead as any).organizationId !== organizationId) return null;
    if (userId) {
      const leadUser = (lead as any).userId || (lead as any).user_id || (lead as any).createdBy || (lead as any).assignedTo;
      if (leadUser && leadUser !== userId) return null;
    }
    return lead;
  }

  public saveLead(lead: Lead & { organizationId?: string; userId?: string }): Lead {
    const idx = this.db.leads.findIndex(l => l.id === lead.id);
    if (idx >= 0) {
      this.db.leads[idx] = { ...this.db.leads[idx], ...lead };
    } else {
      this.db.leads.push(lead);
    }
    this.save();
    return lead;
  }

  public addLead(lead: Lead & { organizationId?: string; userId?: string }): void {
    this.db.leads.push(lead);
    this.save();
  }

  public updateLead(id: string, data: Partial<Lead>, organizationId?: string, userId?: string): boolean {
    const idx = this.db.leads.findIndex(l => l.id === id);
    if (idx !== -1) {
      if (organizationId && (this.db.leads[idx] as any).organizationId !== organizationId) {
        return false;
      }
      if (userId) {
        const leadUser = (this.db.leads[idx] as any).userId || (this.db.leads[idx] as any).user_id || (this.db.leads[idx] as any).createdBy || (this.db.leads[idx] as any).assignedTo;
        if (leadUser && leadUser !== userId) return false;
      }
      const currentLead = this.db.leads[idx];
      const nextLead: Lead = { ...currentLead, ...data };
      if (!isLeadArchivedOrDeleted(nextLead) && !hasUsableLeadEmail(nextLead)) {
        const archivePatch = buildSoftArchiveLeadUpdate(nextLead);
        Object.assign(nextLead, archivePatch);
      } else if (
        isLeadArchivedOrDeleted(currentLead) &&
        currentLead.archivedAt &&
        data.email !== undefined &&
        data.status === undefined &&
        hasUsableLeadEmail(nextLead)
      ) {
        nextLead.status = currentLead.archivedFromStatus || 'NEW';
        nextLead.archivedAt = undefined;
        nextLead.archiveReason = undefined;
        nextLead.archivedFromStatus = undefined;
      }
      this.db.leads[idx] = nextLead;
      this.save();
      return true;
    }
    return false;
  }

  public deleteLead(id: string, organizationId?: string, userId?: string): boolean {
    const idx = this.db.leads.findIndex(l => l.id === id);
    if (idx !== -1) {
      if (organizationId && (this.db.leads[idx] as any).organizationId !== organizationId) {
        return false;
      }
      if (userId) {
        const leadUser = (this.db.leads[idx] as any).userId || (this.db.leads[idx] as any).user_id || (this.db.leads[idx] as any).createdBy || (this.db.leads[idx] as any).assignedTo;
        if (leadUser && leadUser !== userId) return false;
      }
      this.db.leads.splice(idx, 1);
      this.save();
      if (this.supabase) {
        this.supabase.from('leads').delete().eq('id', id).then();
      }
      return true;
    }
    return false;
  }

  private isCampaignSoftDeleted(c: any): boolean {
    if (!c) return false;
    return Boolean(c.deletedAt || c.deleted_at || String(c.status || '').toUpperCase() === 'DELETED');
  }

  // --- Campaigns Operations with Tenant & User isolation ---
  public getCampaigns(organizationId: string | undefined, userId?: string, includeDeleted: boolean = false): Campaign[] {
    if (!organizationId) return [];
    return this.db.campaigns.filter(c => {
      if (!includeDeleted && this.isCampaignSoftDeleted(c)) return false;
      if ((c as any).organizationId !== organizationId && (c as any).organization_id !== organizationId) return false;
      if (userId) {
        const cUser = (c as any).userId || (c as any).user_id || (c as any).createdBy;
        if (cUser && cUser !== userId) return false;
      }
      return true;
    });
  }

  public getAllCampaigns(includeDeleted: boolean = false): Campaign[] {
    if (includeDeleted) return this.db.campaigns;
    return this.db.campaigns.filter(c => !this.isCampaignSoftDeleted(c));
  }

  public getCampaignById(id: string, organizationId?: string, userId?: string, includeDeleted: boolean = false): Campaign | null {
    const c = this.db.campaigns.find(camp => camp.id === id);
    if (!c) return null;
    if (!includeDeleted && this.isCampaignSoftDeleted(c)) return null;
    if (organizationId && (c as any).organizationId !== organizationId && (c as any).organization_id !== organizationId) return null;
    if (userId) {
      const cUser = (c as any).userId || (c as any).user_id || (c as any).createdBy;
      if (cUser && cUser !== userId) return null;
    }
    return c;
  }

  public addCampaign(campaign: Campaign & { organizationId?: string; userId?: string }): void {
    const idx = this.db.campaigns.findIndex(c => c.id === campaign.id);
    if (idx !== -1) {
      this.db.campaigns[idx] = campaign;
    } else {
      this.db.campaigns.push(campaign);
    }
    this.save();
  }

  public updateCampaign(id: string, data: Partial<Campaign>, organizationId?: string, userId?: string): boolean {
    const idx = this.db.campaigns.findIndex(c => c.id === id);
    if (idx !== -1) {
      if (this.isCampaignSoftDeleted(this.db.campaigns[idx])) {
        return false;
      }
      if (organizationId && (this.db.campaigns[idx] as any).organizationId !== organizationId) {
        return false;
      }
      if (userId) {
        const cUser = (this.db.campaigns[idx] as any).userId || (this.db.campaigns[idx] as any).user_id || (this.db.campaigns[idx] as any).createdBy;
        if (cUser && cUser !== userId) return false;
      }
      this.db.campaigns[idx] = { ...this.db.campaigns[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  public deleteCampaign(id: string, organizationId?: string, userId?: string): boolean {
    const idx = this.db.campaigns.findIndex(c => c.id === id);
    if (idx !== -1) {
      const camp = this.db.campaigns[idx] as any;
      if (organizationId && camp.organizationId !== organizationId && camp.organization_id !== organizationId) {
        return false;
      }
      if (userId) {
        const cUser = camp.userId || camp.user_id || camp.createdBy;
        if (cUser && cUser !== userId) return false;
      }
      if (this.isCampaignSoftDeleted(camp)) {
        return false;
      }
      const now = new Date().toISOString();
      camp.previousStatus = camp.status;
      camp.status = 'DELETED';
      camp.deletedAt = now;
      camp.deletedBy = userId;
      camp.updatedAt = now;

      // Mirror soft deletion to outreachCampaigns and cancel pending queue items
      const ocIdx = (this.db.outreachCampaigns || []).findIndex(
        oc => oc.id === id && (!organizationId || oc.organizationId === organizationId)
      );
      if (ocIdx !== -1 && this.db.outreachCampaigns) {
        this.db.outreachCampaigns[ocIdx].previousStatus = this.db.outreachCampaigns[ocIdx].status;
        this.db.outreachCampaigns[ocIdx].status = 'DELETED';
        this.db.outreachCampaigns[ocIdx].deletedAt = now;
        this.db.outreachCampaigns[ocIdx].deletedBy = userId;
        this.db.outreachCampaigns[ocIdx].updatedAt = now;
      }

      if (this.db.outreachQueue) {
        for (const qItem of this.db.outreachQueue) {
          if (
            qItem.campaignId === id &&
            (!organizationId || qItem.organizationId === organizationId) &&
            (qItem.status === 'QUEUED' || qItem.status === 'WAITING' || qItem.status === 'PROCESSING')
          ) {
            qItem.status = 'CANCELLED';
            qItem.lockedAt = undefined;
            qItem.error = `Campaign "${camp.name}" was deleted.`;
            qItem.updatedAt = now;
          }
        }
      }

      this.save();
      if (this.supabase) {
        this.supabase
          .from('campaigns')
          .update({ deleted_at: now, deleted_by: userId || null, status: 'DELETED', updated_at: now })
          .eq('id', id)
          .then(({ error }) => {
            if (error) {
              this.supabase?.from('campaigns').update({ status: 'DELETED', updated_at: now }).eq('id', id).then();
            }
          });
      }
      return true;
    }
    return false;
  }

  // --- Deals Operations ---
  public getDeals(organizationId: string | undefined, userId?: string): Deal[] {
    if (!organizationId) return [];
    return this.db.deals.filter(d => {
      if ((d as any).organizationId !== organizationId) return false;
      if (userId) {
        const dUser = (d as any).userId || (d as any).user_id || (d as any).assignedTo;
        if (dUser && dUser !== userId) return false;
      }
      return true;
    });
  }

  public getAllDeals(): Deal[] {
    return this.db.deals;
  }

  public getDealById(id: string, organizationId?: string, userId?: string): Deal | null {
    const deal = this.db.deals.find(d => d.id === id);
    if (!deal) return null;
    if (organizationId && (deal as any).organizationId !== organizationId) return null;
    if (userId) {
      const dUser = (deal as any).userId || (deal as any).user_id || (deal as any).assignedTo;
      if (dUser && dUser !== userId) return null;
    }
    return deal;
  }

  public addDeal(deal: Deal & { organizationId?: string; userId?: string }): void {
    this.db.deals.push(deal);
    this.save();
  }

  public updateDeal(id: string, data: Partial<Deal>, organizationId?: string, userId?: string): boolean {
    const idx = this.db.deals.findIndex(d => d.id === id);
    if (idx !== -1) {
      if (organizationId && (this.db.deals[idx] as any).organizationId !== organizationId) {
        return false;
      }
      if (userId) {
        const dUser = (this.db.deals[idx] as any).userId || (this.db.deals[idx] as any).user_id || (this.db.deals[idx] as any).assignedTo;
        if (dUser && dUser !== userId) return false;
      }
      this.db.deals[idx] = { ...this.db.deals[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  public deleteDeal(id: string, organizationId?: string, userId?: string): boolean {
    const idx = this.db.deals.findIndex(d => d.id === id);
    if (idx !== -1) {
      if (organizationId && (this.db.deals[idx] as any).organizationId !== organizationId) {
        return false;
      }
      if (userId) {
        const dUser = (this.db.deals[idx] as any).userId || (this.db.deals[idx] as any).user_id || (this.db.deals[idx] as any).assignedTo;
        if (dUser && dUser !== userId) return false;
      }
      this.db.deals.splice(idx, 1);
      this.save();
      return true;
    }
    return false;
  }

  // --- Appointments Operations ---
  public getAppointments(organizationId: string | undefined, userId?: string): Appointment[] {
    if (!organizationId) return [];
    return this.db.appointments.filter(a => {
      if ((a as any).organizationId !== organizationId) return false;
      if (userId) {
        const aUser = (a as any).userId || (a as any).user_id || (a as any).hostUserId;
        if (aUser && aUser !== userId) return false;
      }
      return true;
    });
  }

  public getAllAppointments(): Appointment[] {
    return this.db.appointments;
  }

  public getAppointmentById(id: string, organizationId?: string, userId?: string): Appointment | null {
    const apt = this.db.appointments.find(a => a.id === id);
    if (!apt) return null;
    if (organizationId && (apt as any).organizationId !== organizationId) return null;
    if (userId) {
      const aUser = (apt as any).userId || (apt as any).user_id || (apt as any).hostUserId;
      if (aUser && aUser !== userId) return null;
    }
    return apt;
  }

  public addAppointment(appointment: Appointment & { organizationId?: string }): void {
    this.db.appointments.push(appointment);
    this.save();
  }

  public saveAppointment(appointment: Appointment & { organizationId?: string }): Appointment {
    const idx = this.db.appointments.findIndex(a => a.id === appointment.id);
    if (idx >= 0) {
      this.db.appointments[idx] = { ...this.db.appointments[idx], ...appointment };
    } else {
      this.db.appointments.push(appointment);
    }
    this.save();
    return appointment;
  }

  public getAppointmentsByLeadId(leadId: string): Appointment[] {
    return this.db.appointments.filter(a => a.leadId === leadId);
  }

  public addLeadActivity(activity: any): void {
    if (!this.db.activityLogs) this.db.activityLogs = [];
    this.db.activityLogs.unshift(activity);
    this.save();
  }

  public updateAppointment(id: string, data: Partial<Appointment>, organizationId?: string): boolean {
    const idx = this.db.appointments.findIndex(a => a.id === id);
    if (idx !== -1) {
      if (organizationId && (this.db.appointments[idx] as any).organizationId !== organizationId) {
        return false;
      }
      this.db.appointments[idx] = { ...this.db.appointments[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  // --- Sessions Operations ---
  public getSession(token: string): { userId: string; expiresAt: number } | null {
    if (!token || typeof token !== 'string') return null;
    const session = this.db.sessions[token];
    if (!session || typeof session.userId !== 'string' || !session.userId.trim()) return null;
    if (typeof session.expiresAt !== 'number' || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) {
      return null;
    }
    return session;
  }

  public createSession(token: string, userId: string, durationMs: number): void {
    this.db.sessions[token] = {
      userId,
      expiresAt: Date.now() + durationMs
    };
    this.save();
    if (this.supabase) {
      this.supabase.from('sessions').insert({
        token,
        user_id: userId,
        expires_at: new Date(Date.now() + durationMs).toISOString()
      }).then();
    }
  }

  public cleanupExpiredOAuthNonces(nowMs: number = Date.now()): number {
    if (!this.db.oauthNonces) {
      this.db.oauthNonces = {};
      return 0;
    }
    let removed = 0;
    for (const [nonceKey, record] of Object.entries(this.db.oauthNonces)) {
      if (!record || typeof record.expiresAt !== 'number' || !Number.isFinite(record.expiresAt) || record.expiresAt < nowMs) {
        delete this.db.oauthNonces[nonceKey];
        removed++;
      }
    }
    if (removed > 0) {
      this.save();
    }
    return removed;
  }

  public consumeOAuthNonce(
    nonce: string,
    userId: string,
    organizationId: string | undefined,
    expiresAtMs: number
  ): boolean {
    const cleanNonce = typeof nonce === 'string' ? nonce.trim() : '';
    if (!cleanNonce || !userId || !Number.isFinite(expiresAtMs)) return false;
    if (!this.db.oauthNonces) this.db.oauthNonces = {};

    const nowMs = Date.now();
    // Safely purge only expired nonces without ever clearing active nonces
    this.cleanupExpiredOAuthNonces(nowMs);

    if (this.db.oauthNonces[cleanNonce]) {
      return false;
    }

    this.db.oauthNonces[cleanNonce] = {
      userId,
      organizationId: organizationId || undefined,
      expiresAt: expiresAtMs,
      createdAt: nowMs
    };
    this.save();
    return true;
  }

  public deleteSession(token: string): void {
    if (this.db.sessions[token]) {
      delete this.db.sessions[token];
      this.save();
      if (this.supabase) {
        this.supabase.from('sessions').delete().eq('token', token).then();
      }
    }
  }

  // --- Logs & History Operations ---
  public getActivityLogs(userId?: string): any[] {
    if (userId) {
      return this.db.activityLogs.filter(log => log.userId === userId);
    }
    return this.db.activityLogs;
  }

  public addActivityLog(log: any): void {
    this.db.activityLogs.unshift(log);
    if (this.db.activityLogs.length > 200) {
      this.db.activityLogs = this.db.activityLogs.slice(0, 200);
    }
    this.save();
    if (this.supabase) {
      this.supabase.from('activity_logs').insert({
        id: log.id || `al_${Date.now()}`,
        user_id: log.userId,
        action: log.action,
        module: log.module,
        timestamp: log.timestamp || new Date().toISOString(),
        browser: log.browser || '',
        ip_address: log.ipAddress || '',
        device: log.device || ''
      }).then();
    }
  }

  public getLoginHistory(userId?: string): any[] {
    if (userId) {
      return this.db.loginHistory.filter(lh => lh.userId === userId);
    }
    return this.db.loginHistory;
  }

  public addLoginHistory(lh: any): void {
    this.db.loginHistory.unshift(lh);
    if (this.db.loginHistory.length > 200) {
      this.db.loginHistory = this.db.loginHistory.slice(0, 200);
    }
    this.save();
    if (this.supabase) {
      this.supabase.from('activity_logs').insert({
        id: lh.id || `lh_${Date.now()}`,
        user_id: lh.userId,
        action: `LOGIN: ${lh.email}`,
        module: 'Authentication',
        timestamp: lh.loginTime || new Date().toISOString(),
        browser: lh.browser || '',
        ip_address: lh.ipAddress || '',
        device: lh.device || ''
      }).then();
    }
  }

  // --- Google OAuth Integration Accounts Operations ---
  public getCalendarAccounts(organizationId?: string, userId?: string): any[] {
    if (!this.db.calendarAccounts) this.db.calendarAccounts = [];
    return this.db.calendarAccounts.filter(c => {
      if (organizationId && c.organizationId && c.organizationId !== organizationId) return false;
      if (userId && c.userId && c.userId !== userId) return false;
      return true;
    });
  }

  public saveCalendarAccount(account: any): void {
    if (!this.db.calendarAccounts) this.db.calendarAccounts = [];
    const idx = this.db.calendarAccounts.findIndex(existing => {
      if (account.userId && existing.userId) {
        return existing.userId === account.userId && existing.email.toLowerCase() === account.email.toLowerCase();
      }
      return existing.email.toLowerCase() === account.email.toLowerCase();
    });
    if (idx !== -1) {
      this.db.calendarAccounts[idx] = { ...this.db.calendarAccounts[idx], ...account };
    } else {
      this.db.calendarAccounts.push(account);
    }
    this.save();
  }

  public getGmailAccounts(organizationId?: string, userId?: string): any[] {
    if (!this.db.gmailAccounts) this.db.gmailAccounts = [];
    return this.db.gmailAccounts.filter(g => {
      const gOrgId = g.organizationId || g.organization_id;
      const gUserId = g.userId || g.user_id;
      if (organizationId && gOrgId && gOrgId !== organizationId) return false;
      if (userId && gUserId && gUserId !== userId) return false;
      return true;
    });
  }

  public saveGmailAccount(account: any): void {
    if (!this.db.gmailAccounts) this.db.gmailAccounts = [];
    const idx = this.db.gmailAccounts.findIndex(existing => {
      const exUser = existing.userId || existing.user_id;
      const accUser = account.userId || account.user_id;
      if (accUser && exUser) {
        return exUser === accUser && (existing.email || '').toLowerCase() === (account.email || '').toLowerCase();
      }
      return (existing.email || '').toLowerCase() === (account.email || '').toLowerCase();
    });
    if (idx !== -1) {
      this.db.gmailAccounts[idx] = { ...this.db.gmailAccounts[idx], ...account };
    } else {
      this.db.gmailAccounts.push(account);
    }
    this.save();
  }

  // --- AI SDR Operations with Tenant Isolation ---
  public getAiCompanyResearch(organizationId: string | undefined): AiCompanyResearch[] {
    if (!organizationId) return [];
    return this.db.aiCompanyResearch.filter(r => r.organizationId === organizationId);
  }
  public getAiCompanyResearchByLeadId(leadId: string): AiCompanyResearch | null {
    return this.db.aiCompanyResearch.find(r => r.leadId === leadId) || null;
  }
  public addAiCompanyResearch(item: AiCompanyResearch): void {
    const idx = this.db.aiCompanyResearch.findIndex(r => r.id === item.id || r.leadId === item.leadId);
    if (idx !== -1) {
      this.db.aiCompanyResearch[idx] = item;
    } else {
      this.db.aiCompanyResearch.push(item);
    }
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_company_research').upsert({
        id: item.id,
        lead_id: item.leadId,
        organization_id: item.organizationId,
        summary: item.summary,
        industry: item.industry,
        products_services: item.productsServices,
        website_analysis: item.websiteAnalysis,
        team_size: item.teamSize || null,
        technologies: item.technologies,
        pain_points: item.painPoints,
        recent_news: item.recentNews || [],
        icp_fit_score: item.icpFitScore,
        created_at: item.createdAt
      }).then();
    }
  }

  public getAiContactProfiles(organizationId: string | undefined): AiContactProfile[] {
    if (!organizationId) return [];
    return this.db.aiContactProfiles.filter(p => p.organizationId === organizationId);
  }
  public getAiContactProfileByLeadId(leadId: string): AiContactProfile | null {
    return this.db.aiContactProfiles.find(p => p.leadId === leadId) || null;
  }
  public addAiContactProfile(item: AiContactProfile): void {
    const idx = this.db.aiContactProfiles.findIndex(p => p.id === item.id || p.leadId === item.leadId);
    if (idx !== -1) {
      this.db.aiContactProfiles[idx] = item;
    } else {
      this.db.aiContactProfiles.push(item);
    }
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_contact_profiles').upsert({
        id: item.id,
        lead_id: item.leadId,
        organization_id: item.organizationId,
        name: item.name,
        role: item.role,
        decision_maker_score: item.decisionMakerScore,
        buying_intent_estimate: item.buyingIntentEstimate,
        talking_points: item.talkingPoints,
        created_at: item.createdAt
      }).then();
    }
  }

  public getAiEmailGenerations(organizationId: string | undefined): AiEmailGeneration[] {
    if (!organizationId) return [];
    return this.db.aiEmailGenerations.filter(e => e.organizationId === organizationId);
  }
  public getAiEmailGenerationsByLeadId(leadId: string): AiEmailGeneration[] {
    return this.db.aiEmailGenerations.filter(e => e.leadId === leadId);
  }
  public addAiEmailGeneration(item: AiEmailGeneration): void {
    this.db.aiEmailGenerations.push(item);
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_email_generations').insert({
        id: item.id,
        lead_id: item.leadId,
        organization_id: item.organizationId,
        subject: item.subject,
        body: item.body,
        tone: item.tone,
        prompt_used: item.promptUsed || null,
        status: item.status,
        created_at: item.createdAt
      }).then();
    }
  }
  public updateAiEmailGeneration(id: string, data: Partial<AiEmailGeneration>): boolean {
    const idx = this.db.aiEmailGenerations.findIndex(e => e.id === id);
    if (idx !== -1) {
      this.db.aiEmailGenerations[idx] = { ...this.db.aiEmailGenerations[idx], ...data };
      this.save();
      if (this.supabase) {
        const item = this.db.aiEmailGenerations[idx];
        this.supabase.from('ai_email_generations').update({
          subject: item.subject,
          body: item.body,
          tone: item.tone,
          status: item.status
        }).eq('id', id).then();
      }
      return true;
    }
    return false;
  }

  public getAiFollowups(organizationId: string | undefined): AiFollowup[] {
    if (!organizationId) return [];
    return this.db.aiFollowups.filter(f => f.organizationId === organizationId);
  }
  public getAiFollowupsByLeadId(leadId: string): AiFollowup[] {
    return this.db.aiFollowups.filter(f => f.leadId === leadId);
  }
  public addAiFollowup(item: AiFollowup): void {
    this.db.aiFollowups.push(item);
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_followups').insert({
        id: item.id,
        lead_id: item.leadId,
        organization_id: item.organizationId,
        sequence_id: item.sequenceId || null,
        step_number: item.stepNumber,
        subject: item.subject || null,
        body: item.body,
        delay_days: item.delayDays,
        status: item.status,
        created_at: item.createdAt
      }).then();
    }
  }
  public updateAiFollowup(id: string, data: Partial<AiFollowup>): boolean {
    const idx = this.db.aiFollowups.findIndex(f => f.id === id);
    if (idx !== -1) {
      this.db.aiFollowups[idx] = { ...this.db.aiFollowups[idx], ...data };
      this.save();
      if (this.supabase) {
        const item = this.db.aiFollowups[idx];
        this.supabase.from('ai_followups').update({
          status: item.status,
          body: item.body,
          subject: item.subject
        }).eq('id', id).then();
      }
      return true;
    }
    return false;
  }

  public getAiMeetingBriefs(organizationId: string | undefined): AiMeetingBrief[] {
    if (!organizationId) return [];
    return this.db.aiMeetingBriefs.filter(b => b.organizationId === organizationId);
  }
  public getAiMeetingBriefByAppointmentId(appointmentId: string): AiMeetingBrief | null {
    return this.db.aiMeetingBriefs.find(b => b.appointmentId === appointmentId) || null;
  }
  public addAiMeetingBrief(item: AiMeetingBrief): void {
    const idx = this.db.aiMeetingBriefs.findIndex(b => b.id === item.id || b.appointmentId === item.appointmentId);
    if (idx !== -1) {
      this.db.aiMeetingBriefs[idx] = item;
    } else {
      this.db.aiMeetingBriefs.push(item);
    }
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_meeting_briefs').upsert({
        id: item.id,
        appointment_id: item.appointmentId,
        organization_id: item.organizationId,
        company_overview: item.companyOverview,
        contact_overview: item.contactOverview,
        key_discussion_points: item.keyDiscussionPoints,
        suggested_questions: item.suggestedQuestions,
        possible_objections: item.possibleObjections,
        meeting_strategy: item.meetingStrategy,
        created_at: item.createdAt
      }).then();
    }
  }

  public getAiProposals(organizationId: string | undefined): AiProposal[] {
    if (!organizationId) return [];
    return this.db.aiProposals.filter(p => p.organizationId === organizationId);
  }
  public getAiProposalsByLeadId(leadId: string): AiProposal[] {
    return this.db.aiProposals.filter(p => p.leadId === leadId);
  }
  public addAiProposal(item: AiProposal): void {
    this.db.aiProposals.push(item);
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_proposals').insert({
        id: item.id,
        lead_id: item.leadId,
        organization_id: item.organizationId,
        title: item.title,
        scope: item.scope,
        pricing_summary: item.pricingSummary,
        next_steps: item.nextSteps,
        markdown_content: item.markdownContent,
        created_at: item.createdAt
      }).then();
    }
  }

  public getAiScores(organizationId: string | undefined): AiScore[] {
    if (!organizationId) return [];
    return this.db.aiScores.filter(s => s.organizationId === organizationId);
  }
  public getAiScoresByLeadId(leadId: string): AiScore[] {
    return this.db.aiScores.filter(s => s.leadId === leadId);
  }
  public addAiScore(item: AiScore): void {
    this.db.aiScores.push(item);
    this.save();
    if (this.supabase) {
      this.supabase.from('ai_scores').insert({
        id: item.id,
        lead_id: item.leadId,
        organization_id: item.organizationId,
        score_type: item.scoreType,
        score_value: item.scoreValue,
        reasoning: item.reasoning,
        created_at: item.createdAt
      }).then();
    }
  }

  // --- Enterprise Team Workspace Data Access Methods ---

  public getOrganizations(): Organization[] {
    return this.db.organizations || [];
  }

  public saveOrganization(org: Organization): void {
    if (!this.db.organizations) this.db.organizations = [];
    const idx = this.db.organizations.findIndex(o => o.id === org.id);
    if (idx !== -1) {
      this.db.organizations[idx] = org;
    } else {
      this.db.organizations.push(org);
    }
    this.save();
  }

  public getUsers(): any[] {
    return this.db.users || [];
  }

  public saveUser(user: any): void {
    if (!this.db.users) this.db.users = [];
    const idx = this.db.users.findIndex(u => u.id === user.id);
    if (idx !== -1) {
      this.db.users[idx] = user;
    } else {
      this.db.users.push(user);
    }
    this.save();
  }

  public getTeamMembers(organizationId?: string): TeamMember[] {
    const list = this.db.teamMembers || [];
    if (organizationId) {
      return list.filter((m: any) => Boolean((m as any).organizationId) && (m as any).organizationId === organizationId);
    }
    return [];
  }

  public saveTeamMember(member: TeamMember): void {
    if (!this.db.teamMembers) this.db.teamMembers = [];
    const idx = this.db.teamMembers.findIndex(m => m.id === member.id);
    if (idx !== -1) {
      this.db.teamMembers[idx] = member;
    } else {
      this.db.teamMembers.push(member);
    }
    this.save();
  }

  public removeTeamMember(id: string): void {
    if (!this.db.teamMembers) this.db.teamMembers = [];
    this.db.teamMembers = this.db.teamMembers.filter(m => m.id !== id);
    this.save();
  }

  public getRoles(organizationId?: string): OrgRole[] {
    const roles = this.db.roles || [];
    if (organizationId) {
      return roles.filter(r => r.organizationId === 'system' || r.organizationId === organizationId);
    }
    return roles;
  }

  public addRole(role: OrgRole): void {
    if (!this.db.roles) this.db.roles = [];
    this.db.roles.push(role);
    this.save();
  }

  public deleteRole(id: string): void {
    if (!this.db.roles) this.db.roles = [];
    this.db.roles = this.db.roles.filter(r => r.id !== id);
    this.save();
  }

  public getPermissions(): OrgPermission[] {
    return this.db.permissions || [];
  }

  public getMemberPermissions(memberId: string): OrgMemberPermission[] {
    const perms = this.db.memberPermissions || [];
    return perms.filter(p => p.memberId === memberId);
  }

  public saveMemberPermissions(memberId: string, permissions: OrgMemberPermission[]): void {
    if (!this.db.memberPermissions) this.db.memberPermissions = [];
    // Remove existing
    this.db.memberPermissions = this.db.memberPermissions.filter(p => p.memberId !== memberId);
    // Add new
    this.db.memberPermissions.push(...permissions);
    this.save();
  }

  public getNotifications(userId: string): OrgNotification[] {
    const notifications = this.db.notifications || [];
    return notifications.filter(n => n.userId === userId);
  }

  public addNotification(notification: OrgNotification): void {
    if (!this.db.notifications) this.db.notifications = [];
    this.db.notifications.push(notification);
    this.save();
  }

  public markNotificationRead(id: string): void {
    if (!this.db.notifications) this.db.notifications = [];
    const notification = this.db.notifications.find(n => n.id === id);
    if (notification) {
      notification.read = true;
      this.save();
    }
  }

  public getAuditLogs(organizationId: string): OrgAuditLog[] {
    const logs = this.db.auditLogs || [];
    return logs.filter(l => l.organizationId === organizationId);
  }

  public addAuditLog(log: OrgAuditLog): void {
    if (!this.db.auditLogs) this.db.auditLogs = [];
    this.db.auditLogs.push(log);
    this.save();
  }

  public getTeamActivities(organizationId: string): OrgTeamActivity[] {
    const acts = this.db.teamActivities || [];
    return acts.filter(a => a.organizationId === organizationId);
  }

  public addTeamActivity(activity: OrgTeamActivity): void {
    if (!this.db.teamActivities) this.db.teamActivities = [];
    this.db.teamActivities.push(activity);
    this.save();
  }

  public getInvitations(organizationId: string): OrgInvitation[] {
    const invitations = this.db.invitations || [];
    return invitations.filter(i => i.organizationId === organizationId);
  }

  public addInvitation(inv: OrgInvitation): void {
    if (!this.db.invitations) this.db.invitations = [];
    this.db.invitations.push(inv);
    this.save();
  }

  public updateInvitationStatus(id: string, status: 'ACCEPTED' | 'DECLINED'): void {
    if (!this.db.invitations) this.db.invitations = [];
    const inv = this.db.invitations.find(i => i.id === id);
    if (inv) {
      inv.status = status;
      this.save();
    }
  }

  // --- Workflow Engine Operations ---
  public getWorkflows(organizationId: string): AutomationWorkflow[] {
    const list = this.db.workflows || [];
    return list.filter(w => w.organizationId === organizationId);
  }

  public getWorkflowById(id: string): AutomationWorkflow | null {
    const list = this.db.workflows || [];
    return list.find(w => w.id === id) || null;
  }

  public addWorkflow(workflow: AutomationWorkflow): void {
    if (!this.db.workflows) this.db.workflows = [];
    this.db.workflows.push(workflow);
    this.save();
  }

  public updateWorkflow(id: string, data: Partial<AutomationWorkflow>): boolean {
    if (!this.db.workflows) this.db.workflows = [];
    const idx = this.db.workflows.findIndex(w => w.id === id);
    if (idx !== -1) {
      this.db.workflows[idx] = { ...this.db.workflows[idx], ...data, updatedAt: new Date().toISOString() };
      this.save();
      return true;
    }
    return false;
  }

  public deleteWorkflow(id: string): boolean {
    if (!this.db.workflows) this.db.workflows = [];
    const initialLen = this.db.workflows.length;
    this.db.workflows = this.db.workflows.filter(w => w.id !== id);
    if (this.db.workflows.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public getWorkflowVersions(workflowId: string): WorkflowVersion[] {
    const list = this.db.workflowVersions || [];
    return list.filter(v => v.workflowId === workflowId);
  }

  public addWorkflowVersion(version: WorkflowVersion): void {
    if (!this.db.workflowVersions) this.db.workflowVersions = [];
    this.db.workflowVersions.push(version);
    this.save();
  }

  public getWorkflowRuns(organizationId: string): WorkflowRun[] {
    const list = this.db.workflowRuns || [];
    return list.filter(r => r.organizationId === organizationId);
  }

  public getWorkflowRunById(id: string): WorkflowRun | null {
    const list = this.db.workflowRuns || [];
    return list.find(r => r.id === id) || null;
  }

  public addWorkflowRun(run: WorkflowRun): void {
    if (!this.db.workflowRuns) this.db.workflowRuns = [];
    this.db.workflowRuns.push(run);
    this.save();
  }

  public updateWorkflowRun(id: string, data: Partial<WorkflowRun>): boolean {
    if (!this.db.workflowRuns) this.db.workflowRuns = [];
    const idx = this.db.workflowRuns.findIndex(r => r.id === id);
    if (idx !== -1) {
      this.db.workflowRuns[idx] = { ...this.db.workflowRuns[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  public getWorkflowLogs(workflowId?: string, runId?: string): WorkflowLog[] {
    const list = this.db.workflowLogs || [];
    return list.filter(log => {
      if (workflowId && log.workflowId !== workflowId) return false;
      if (runId && log.runId !== runId) return false;
      return true;
    });
  }

  public addWorkflowLog(log: WorkflowLog): void {
    if (!this.db.workflowLogs) this.db.workflowLogs = [];
    this.db.workflowLogs.push(log);
    this.save();
  }

  public getScheduledJobs(organizationId: string): ScheduledJob[] {
    const list = this.db.scheduledJobs || [];
    return list.filter(j => j.organizationId === organizationId);
  }

  public getAllScheduledJobs(): ScheduledJob[] {
    return this.db.scheduledJobs || [];
  }

  public addScheduledJob(job: ScheduledJob): void {
    if (!this.db.scheduledJobs) this.db.scheduledJobs = [];
    this.db.scheduledJobs.push(job);
    this.save();
  }

  public updateScheduledJob(id: string, data: Partial<ScheduledJob>): boolean {
    if (!this.db.scheduledJobs) this.db.scheduledJobs = [];
    const idx = this.db.scheduledJobs.findIndex(j => j.id === id);
    if (idx !== -1) {
      this.db.scheduledJobs[idx] = { ...this.db.scheduledJobs[idx], ...data };
      this.save();
      return true;
    }
    return false;
  }

  public getAutomationHistory(organizationId: string): AutomationHistory[] {
    const list = this.db.automationHistory || [];
    return list.filter(h => h.organizationId === organizationId);
  }

  public addAutomationHistory(history: AutomationHistory): void {
    if (!this.db.automationHistory) this.db.automationHistory = [];
    this.db.automationHistory.push(history);
    this.save();
  }

  // ==========================================
  // Public API, Webhooks, OAuth, Integrations
  // ==========================================

  public getApiKeys(organizationId?: string): ApiKey[] {
    if (!this.db.apiKeys) this.db.apiKeys = [];
    if (organizationId) {
      return this.db.apiKeys.filter(k => k.organizationId === organizationId);
    }
    return this.db.apiKeys;
  }

  public getApiKeyBySecret(secret: string): ApiKey | null {
    if (!this.db.apiKeys) this.db.apiKeys = [];
    return this.db.apiKeys.find(k => k.secretKey === secret && k.status === 'ACTIVE') || null;
  }

  public addApiKey(key: ApiKey): void {
    if (!this.db.apiKeys) this.db.apiKeys = [];
    this.db.apiKeys.push(key);
    this.save();
  }

  public updateApiKey(id: string, updates: Partial<ApiKey>): boolean {
    if (!this.db.apiKeys) this.db.apiKeys = [];
    const idx = this.db.apiKeys.findIndex(k => k.id === id);
    if (idx !== -1) {
      this.db.apiKeys[idx] = { ...this.db.apiKeys[idx], ...updates };
      this.save();
      return true;
    }
    return false;
  }

  public deleteApiKey(id: string): boolean {
    if (!this.db.apiKeys) this.db.apiKeys = [];
    const initialLen = this.db.apiKeys.length;
    this.db.apiKeys = this.db.apiKeys.filter(k => k.id !== id);
    if (this.db.apiKeys.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public getOAuthClients(organizationId?: string): OAuthClient[] {
    if (!this.db.oauthClients) this.db.oauthClients = [];
    if (organizationId) {
      return this.db.oauthClients.filter(c => c.organizationId === organizationId);
    }
    return this.db.oauthClients;
  }

  public getOAuthClientById(id: string): OAuthClient | null {
    if (!this.db.oauthClients) this.db.oauthClients = [];
    return this.db.oauthClients.find(c => c.id === id) || null;
  }

  public addOAuthClient(client: OAuthClient): void {
    if (!this.db.oauthClients) this.db.oauthClients = [];
    this.db.oauthClients.push(client);
    this.save();
  }

  public updateOAuthClient(id: string, updates: Partial<OAuthClient>): boolean {
    if (!this.db.oauthClients) this.db.oauthClients = [];
    const idx = this.db.oauthClients.findIndex(c => c.id === id);
    if (idx !== -1) {
      this.db.oauthClients[idx] = { ...this.db.oauthClients[idx], ...updates };
      this.save();
      return true;
    }
    return false;
  }

  public deleteOAuthClient(id: string): boolean {
    if (!this.db.oauthClients) this.db.oauthClients = [];
    const initialLen = this.db.oauthClients.length;
    this.db.oauthClients = this.db.oauthClients.filter(c => c.id !== id);
    if (this.db.oauthClients.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public getOAuthTokenByAccessToken(accessToken: string): OAuthToken | null {
    if (!this.db.oauthTokens) this.db.oauthTokens = [];
    return this.db.oauthTokens.find(t => t.accessToken === accessToken) || null;
  }

  public addOAuthToken(token: OAuthToken): void {
    if (!this.db.oauthTokens) this.db.oauthTokens = [];
    this.db.oauthTokens.push(token);
    this.save();
  }

  public getWebhookEndpoints(organizationId?: string): WebhookEndpoint[] {
    if (!this.db.webhookEndpoints) this.db.webhookEndpoints = [];
    if (organizationId) {
      return this.db.webhookEndpoints.filter(w => w.organizationId === organizationId);
    }
    return this.db.webhookEndpoints;
  }

  public addWebhookEndpoint(endpoint: WebhookEndpoint): void {
    if (!this.db.webhookEndpoints) this.db.webhookEndpoints = [];
    this.db.webhookEndpoints.push(endpoint);
    this.save();
  }

  public updateWebhookEndpoint(id: string, updates: Partial<WebhookEndpoint>): boolean {
    if (!this.db.webhookEndpoints) this.db.webhookEndpoints = [];
    const idx = this.db.webhookEndpoints.findIndex(w => w.id === id);
    if (idx !== -1) {
      this.db.webhookEndpoints[idx] = { ...this.db.webhookEndpoints[idx], ...updates };
      this.save();
      return true;
    }
    return false;
  }

  public deleteWebhookEndpoint(id: string): boolean {
    if (!this.db.webhookEndpoints) this.db.webhookEndpoints = [];
    const initialLen = this.db.webhookEndpoints.length;
    this.db.webhookEndpoints = this.db.webhookEndpoints.filter(w => w.id !== id);
    if (this.db.webhookEndpoints.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public getWebhookDeliveries(organizationId?: string, endpointId?: string): WebhookDelivery[] {
    if (!this.db.webhookDeliveries) this.db.webhookDeliveries = [];
    return this.db.webhookDeliveries.filter(d => {
      if (organizationId && d.organizationId !== organizationId) return false;
      if (endpointId && d.endpointId !== endpointId) return false;
      return true;
    });
  }

  public addWebhookDelivery(delivery: WebhookDelivery): void {
    if (!this.db.webhookDeliveries) this.db.webhookDeliveries = [];
    this.db.webhookDeliveries.push(delivery);
    this.save();
  }

  public updateWebhookDelivery(id: string, updates: Partial<WebhookDelivery>): boolean {
    if (!this.db.webhookDeliveries) this.db.webhookDeliveries = [];
    const idx = this.db.webhookDeliveries.findIndex(d => d.id === id);
    if (idx !== -1) {
      this.db.webhookDeliveries[idx] = { ...this.db.webhookDeliveries[idx], ...updates };
      this.save();
      return true;
    }
    return false;
  }

  public getIntegrationConfigs(organizationId: string): IntegrationConfig[] {
    if (!this.db.integrationConfigs) this.db.integrationConfigs = [];
    return this.db.integrationConfigs.filter(c => c.organizationId === organizationId);
  }

  public getIntegrationConfig(organizationId: string, integrationId: string): IntegrationConfig | null {
    if (!this.db.integrationConfigs) this.db.integrationConfigs = [];
    return this.db.integrationConfigs.find(c => c.organizationId === organizationId && c.integrationId === integrationId) || null;
  }

  public addIntegrationConfig(config: IntegrationConfig): void {
    if (!this.db.integrationConfigs) this.db.integrationConfigs = [];
    // Clean duplicates
    this.db.integrationConfigs = this.db.integrationConfigs.filter(
      c => !(c.organizationId === config.organizationId && c.integrationId === config.integrationId)
    );
    this.db.integrationConfigs.push(config);
    this.save();
  }

  public updateIntegrationConfig(organizationId: string, integrationId: string, updates: Partial<IntegrationConfig>): boolean {
    if (!this.db.integrationConfigs) this.db.integrationConfigs = [];
    const idx = this.db.integrationConfigs.findIndex(
      c => c.organizationId === organizationId && c.integrationId === integrationId
    );
    if (idx !== -1) {
      this.db.integrationConfigs[idx] = { ...this.db.integrationConfigs[idx], ...updates };
      this.save();
      return true;
    }
    return false;
  }

  public deleteIntegrationConfig(organizationId: string, integrationId: string): boolean {
    if (!this.db.integrationConfigs) this.db.integrationConfigs = [];
    const initialLen = this.db.integrationConfigs.length;
    this.db.integrationConfigs = this.db.integrationConfigs.filter(
      c => !(c.organizationId === organizationId && c.integrationId === integrationId)
    );
    if (this.db.integrationConfigs.length !== initialLen) {
      this.save();
      return true;
    }
    return false;
  }

  public getMarketplaceApps(organizationId: string): MarketplaceApp[] {
    // Return standard apps with enriched real-time installation status
    const standardApps: Omit<MarketplaceApp, 'isInstalled'>[] = [
      { id: 'slack', name: 'Slack Integration', description: 'Dispatches real-time alerts and notifications into slack channels upon CRM updates.', category: 'Communication', developer: 'SalesPilot Dev', requiredScopes: ['leads:read', 'deals:read'] },
      { id: 'ms_teams', name: 'Microsoft Teams', description: 'Dispatches lead summaries and deal achievements directly to MS Teams rooms.', category: 'Communication', developer: 'SalesPilot Dev', requiredScopes: ['leads:read'] },
      { id: 'notion', name: 'Notion Sync', description: 'Automatically syncs your CRM leads, pipeline changes, and activity notes to a master database.', category: 'Productivity', developer: 'SalesPilot Dev', requiredScopes: ['leads:read', 'leads:write'] },
      { id: 'trello', name: 'Trello Cards', description: 'Converts won deals or scheduled appointments into visual Trello action items.', category: 'Productivity', developer: 'SalesPilot Dev', requiredScopes: ['deals:read', 'meetings:read'] },
      { id: 'asana', name: 'Asana Workflows', description: 'Triggers new task templates inside Asana upon pipeline step updates.', category: 'Productivity', developer: 'SalesPilot Dev', requiredScopes: ['tasks:write'] },
      { id: 'zapier', name: 'Zapier Webhook App', description: 'Connects your outbound outreach flow to thousands of third party SaaS apps.', category: 'Automation', developer: 'SalesPilot Dev', requiredScopes: ['leads:read', 'deals:read', 'meetings:read'] },
      { id: 'make', name: 'Make.com Scenario Sync', description: 'Visual automation trigger to execute advanced multi-step outreach pathways.', category: 'Automation', developer: 'SalesPilot Dev', requiredScopes: ['leads:read', 'leads:write'] },
      { id: 'hubspot', name: 'HubSpot Import/Export', description: 'Effortlessly import older CRM histories or export new deals to HubSpot Hubs.', category: 'CRM Sync', developer: 'SalesPilot Dev', requiredScopes: ['leads:read', 'leads:write', 'deals:all'] },
      { id: 'salesforce', name: 'Salesforce Enterprise Sync', description: 'Bulk synchronizes companies, deal values, and contacts with Salesforce CRM.', category: 'CRM Sync', developer: 'SalesPilot Dev', requiredScopes: ['leads:read', 'leads:write', 'deals:all'] },
      { id: 'google_drive', name: 'Google Drive Archiver', description: 'Saves drafted AI sales proposals, meeting briefs, and briefs to cloud storage.', category: 'Storage', developer: 'SalesPilot Dev', requiredScopes: ['proposals:read'] },
      { id: 'dropbox', name: 'Dropbox Sync', description: 'Automatically archives generated PDF outlines and outlines straight to Dropbox.', category: 'Storage', developer: 'SalesPilot Dev', requiredScopes: ['proposals:read'] },
      { id: 'whatsapp', name: 'WhatsApp Business API', description: 'Future-ready bulk notification dispatcher to text contacts directly over WhatsApp.', category: 'Outreach', developer: 'SalesPilot Dev', requiredScopes: ['leads:read'] }
    ];

    return standardApps.map(app => {
      const config = this.getIntegrationConfig(organizationId, app.id);
      return {
        ...app,
        isInstalled: config ? config.status === 'CONNECTED' : false
      };
    });
  }

  public getDeveloperLogs(organizationId: string): DeveloperLog[] {
    if (!this.db.developerLogs) this.db.developerLogs = [];
    return this.db.developerLogs.filter(l => l.organizationId === organizationId);
  }

  public addDeveloperLog(log: DeveloperLog): void {
    if (!this.db.developerLogs) this.db.developerLogs = [];
    this.db.developerLogs.push(log);
    this.save();
  }

  public getLeadGenJobs(organizationId: string): LeadGenJob[] {
    if (!this.db.leadGenJobs) this.db.leadGenJobs = [];
    return this.db.leadGenJobs.filter(j => j.organizationId === organizationId);
  }

  public getLeadGenJobById(jobId: string, organizationId: string): LeadGenJob | null {
    if (!this.db.leadGenJobs) this.db.leadGenJobs = [];
    let job = this.db.leadGenJobs.find(j => j.jobId === jobId);
    if (!job) {
      this.initialize();
      job = (this.db.leadGenJobs || []).find(j => j.jobId === jobId);
    }
    if (!job || job.organizationId !== organizationId) return null;
    return job;
  }

  public addLeadGenJob(job: LeadGenJob): void {
    if (!this.db.leadGenJobs) this.db.leadGenJobs = [];
    this.db.leadGenJobs.push(job);
    this.save();
  }

  public updateLeadGenJob(jobId: string, data: Partial<LeadGenJob>, organizationId: string): boolean {
    if (!this.db.leadGenJobs) this.db.leadGenJobs = [];
    const idx = this.db.leadGenJobs.findIndex(j => j.jobId === jobId && j.organizationId === organizationId);
    if (idx !== -1) {
      this.db.leadGenJobs[idx] = {
        ...this.db.leadGenJobs[idx],
        ...data,
        updatedAt: new Date().toISOString()
      };
      this.save();
      return true;
    }
    return false;
  }

  // OUTREACH ENGINE HELPER METHODS
  public getOutreachCampaigns(organizationId: string, userId?: string, includeDeleted: boolean = false): OutreachCampaign[] {
    if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];
    return this.db.outreachCampaigns.filter(c => {
      if (!includeDeleted && this.isCampaignSoftDeleted(c)) return false;
      if (c.organizationId !== organizationId) return false;
      if (userId) {
        const cUser = c.userId || (c as any).createdById || (c as any).createdBy;
        if (cUser && cUser !== userId) return false;
      }
      return true;
    });
  }

  public getOutreachCampaignById(
    campaignId: string,
    organizationId: string,
    userId?: string,
    includeDeleted: boolean = false
  ): OutreachCampaign | null {
    if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];
    const c = this.db.outreachCampaigns.find(camp => {
      if (camp.id !== campaignId || camp.organizationId !== organizationId) return false;
      if (!includeDeleted && this.isCampaignSoftDeleted(camp)) return false;
      if (userId) {
        const cUser = camp.userId || (camp as any).createdById || (camp as any).createdBy;
        if (cUser && cUser !== userId) return false;
      }
      return true;
    });
    return c || null;
  }

  public saveOutreachCampaign(campaign: OutreachCampaign, steps: OutreachStep[]): void {
    if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];
    if (!this.db.outreachSteps) this.db.outreachSteps = [];

    const existingIdx = this.db.outreachCampaigns.findIndex(c => c.id === campaign.id && c.organizationId === campaign.organizationId);
    if (existingIdx !== -1) {
      if (this.isCampaignSoftDeleted(this.db.outreachCampaigns[existingIdx]) && !this.isCampaignSoftDeleted(campaign)) {
        return; // Prevent accidentally resurrecting a deleted campaign
      }
      this.db.outreachCampaigns[existingIdx] = campaign;
    } else {
      this.db.outreachCampaigns.push(campaign);
    }

    // Replace steps for this campaign
    this.db.outreachSteps = this.db.outreachSteps.filter(s => s.campaignId !== campaign.id);
    this.db.outreachSteps.push(...steps);

    // Also synchronize to this.db.campaigns
    if (!this.db.campaigns) this.db.campaigns = [];
    const campEntry = {
      id: campaign.id,
      name: campaign.name,
      targetAudience: JSON.stringify(campaign.targetLeadIds || []),
      status: campaign.status as any,
      steps: (steps || []).map((s, idx) => ({
        id: s.id,
        stepNumber: s.stepNumber || (idx + 1),
        type: 'EMAIL' as const,
        subject: s.subjectTemplate,
        bodyTemplate: s.bodyTemplate,
        delayDays: s.delayDays
      })),
      totalSent: campaign.stats?.sent || 0,
      totalOpened: 0,
      totalReplied: campaign.stats?.replied || 0,
      createdAt: campaign.createdAt,
      organizationId: campaign.organizationId,
      deletedAt: campaign.deletedAt,
      deletedBy: campaign.deletedBy
    };
    const cIdx = this.db.campaigns.findIndex(c => c.id === campaign.id);
    if (cIdx !== -1) {
      this.db.campaigns[cIdx] = campEntry;
    } else {
      this.db.campaigns.push(campEntry);
    }

    this.save();
  }

  public updateOutreachCampaignStatus(campaignId: string, status: any, organizationId: string): boolean {
    if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];
    const idx = this.db.outreachCampaigns.findIndex(c => c.id === campaignId && c.organizationId === organizationId);
    if (idx !== -1) {
      // Never allow background workers or state endpoints to revive/overwrite a deleted campaign
      if (this.isCampaignSoftDeleted(this.db.outreachCampaigns[idx])) {
        return false;
      }
      this.db.outreachCampaigns[idx].status = status;
      this.db.outreachCampaigns[idx].updatedAt = new Date().toISOString();
      if (this.db.campaigns) {
        const cIdx = this.db.campaigns.findIndex(c => c.id === campaignId && (((c as any).organizationId === organizationId) || ((c as any).organization_id === organizationId)));
        if (cIdx !== -1 && !this.isCampaignSoftDeleted(this.db.campaigns[cIdx])) {
          this.db.campaigns[cIdx].status = status;
        }
      }
      this.save();
      return true;
    }
    return false;
  }

  public softDeleteOutreachCampaign(
    campaignId: string,
    organizationId: string,
    deletedBy?: string
  ): {
    deleted: boolean;
    alreadyDeleted: boolean;
    cancelledQueueCount: number;
    campaignName?: string;
    previousStatus?: string;
    deletedAt?: string;
  } {
    if (!this.db.outreachCampaigns) this.db.outreachCampaigns = [];
    if (!this.db.campaigns) this.db.campaigns = [];
    if (!this.db.outreachQueue) this.db.outreachQueue = [];

    const ocIdx = this.db.outreachCampaigns.findIndex(
      c => c.id === campaignId && c.organizationId === organizationId
    );
    const cIdx = this.db.campaigns.findIndex(
      c => c.id === campaignId && (((c as any).organizationId === organizationId) || ((c as any).organization_id === organizationId))
    );

    if (ocIdx === -1 && cIdx === -1) {
      return { deleted: false, alreadyDeleted: false, cancelledQueueCount: 0 };
    }

    const oc = ocIdx !== -1 ? this.db.outreachCampaigns[ocIdx] : null;
    const gc = cIdx !== -1 ? (this.db.campaigns[cIdx] as any) : null;

    if ((oc && this.isCampaignSoftDeleted(oc)) || (gc && this.isCampaignSoftDeleted(gc))) {
      return {
        deleted: false,
        alreadyDeleted: true,
        cancelledQueueCount: 0,
        campaignName: oc?.name || gc?.name,
        previousStatus: oc?.previousStatus || gc?.previousStatus || oc?.status || gc?.status,
        deletedAt: oc?.deletedAt || gc?.deletedAt
      };
    }

    const now = new Date().toISOString();
    const campaignName = oc?.name || gc?.name || 'Campaign';
    const previousStatus = String(oc?.status || gc?.status || 'DRAFT');

    if (oc) {
      oc.previousStatus = oc.status;
      oc.status = 'DELETED';
      oc.deletedAt = now;
      oc.deletedBy = deletedBy;
      oc.updatedAt = now;
    }

    if (gc) {
      gc.previousStatus = gc.status;
      gc.status = 'DELETED';
      gc.deletedAt = now;
      gc.deletedBy = deletedBy;
      gc.updatedAt = now;
    }

    // Cancel all queued, waiting, or locked processing queue items for this campaign;
    // preserve SENT messages, leads, and audit history.
    let cancelledQueueCount = 0;
    for (const qItem of this.db.outreachQueue) {
      if (
        qItem.campaignId === campaignId &&
        qItem.organizationId === organizationId &&
        (qItem.status === 'QUEUED' || qItem.status === 'WAITING' || qItem.status === 'PROCESSING')
      ) {
        qItem.status = 'CANCELLED';
        qItem.lockedAt = undefined;
        qItem.error = `Campaign "${campaignName}" was deleted by user.`;
        qItem.updatedAt = now;
        cancelledQueueCount++;
      }
    }

    this.save();
    return {
      deleted: true,
      alreadyDeleted: false,
      cancelledQueueCount,
      campaignName,
      previousStatus,
      deletedAt: now
    };
  }

  public deleteOutreachCampaign(campaignId: string, organizationId: string, deletedBy?: string): boolean {
    const res = this.softDeleteOutreachCampaign(campaignId, organizationId, deletedBy);
    return res.deleted;
  }

  public getOutreachSteps(campaignId: string, organizationId: string): OutreachStep[] {
    if (!this.db.outreachSteps) this.db.outreachSteps = [];
    return this.db.outreachSteps.filter(s => s.campaignId === campaignId && s.organizationId === organizationId)
      .sort((a, b) => a.stepNumber - b.stepNumber);
  }

  public getOutreachQueue(organizationId: string, status?: string): OutreachQueueItem[] {
    if (!this.db.outreachQueue) this.db.outreachQueue = [];
    return this.db.outreachQueue.filter(item => {
      if (item.organizationId !== organizationId) return false;
      if (status && item.status !== status) return false;
      return true;
    });
  }

  public enqueueOutreachItems(items: OutreachQueueItem[]): void {
    if (!this.db.outreachQueue) this.db.outreachQueue = [];
    this.db.outreachQueue.push(...items);
    this.save();
  }

  public updateOutreachQueueItem(id: string, updates: Partial<OutreachQueueItem>, organizationId: string): boolean {
    if (!this.db.outreachQueue) this.db.outreachQueue = [];
    const idx = this.db.outreachQueue.findIndex(item => item.id === id && item.organizationId === organizationId);
    if (idx !== -1) {
      this.db.outreachQueue[idx] = {
        ...this.db.outreachQueue[idx],
        ...updates,
        updatedAt: new Date().toISOString()
      };
      this.save();
      return true;
    }
    return false;
  }

  public getOutreachMessages(organizationId: string, leadId?: string): OutreachMessage[] {
    if (!this.db.outreachMessages) this.db.outreachMessages = [];
    return this.db.outreachMessages.filter(m => {
      if (m.organizationId !== organizationId) return false;
      if (leadId && m.leadId !== leadId) return false;
      return true;
    });
  }

  public saveOutreachMessage(msg: OutreachMessage): void {
    if (!this.db.outreachMessages) this.db.outreachMessages = [];
    this.db.outreachMessages.push(msg);
    this.save();
  }

  public saveOutreachReply(reply: OutreachReply): void {
    if (!this.db.outreachReplies) this.db.outreachReplies = [];
    this.db.outreachReplies.push(reply);
    this.save();
  }

  public getOutreachReplies(organizationId: string): OutreachReply[] {
    if (!this.db.outreachReplies) this.db.outreachReplies = [];
    return this.db.outreachReplies.filter(r => r.organizationId === organizationId);
  }

  public logOutreachEvent(event: OutreachEvent): void {
    if (!this.db.outreachEvents) this.db.outreachEvents = [];
    this.db.outreachEvents.push(event);
    this.save();
  }

  public getOutreachEvents(organizationId: string): OutreachEvent[] {
    if (!this.db.outreachEvents) this.db.outreachEvents = [];
    return this.db.outreachEvents.filter(e => e.organizationId === organizationId);
  }

  // --- Voice Calling Module Methods ---

  public getVoiceCalls(organizationId: string): VoiceCallRecord[] {
    if (!this.db.voiceCalls) this.db.voiceCalls = [];
    return this.db.voiceCalls.filter(c => c.organizationId === organizationId);
  }

  public getVoiceCallById(id: string, organizationId?: string): VoiceCallRecord | undefined {
    if (!this.db.voiceCalls) this.db.voiceCalls = [];
    return this.db.voiceCalls.find(c => c.id === id && (!organizationId || c.organizationId === organizationId));
  }

  public getVoiceCallByProviderId(providerCallId: string): VoiceCallRecord | undefined {
    if (!this.db.voiceCalls) this.db.voiceCalls = [];
    return this.db.voiceCalls.find(c => c.providerCallId === providerCallId);
  }

  public saveVoiceCall(callRecord: VoiceCallRecord): VoiceCallRecord {
    if (!this.db.voiceCalls) this.db.voiceCalls = [];
    const existingIdx = this.db.voiceCalls.findIndex(c => c.id === callRecord.id);
    const updated = { ...callRecord, updatedAt: new Date().toISOString() };
    if (existingIdx >= 0) {
      this.db.voiceCalls[existingIdx] = updated;
    } else {
      this.db.voiceCalls.unshift(updated);
    }
    this.save();
    return updated;
  }

  public updateVoiceCallStatus(
    callId: string,
    status: CallStatus,
    organizationId?: string,
    extra?: Partial<VoiceCallRecord>
  ): VoiceCallRecord | undefined {
    if (!this.db.voiceCalls) this.db.voiceCalls = [];
    const call = this.db.voiceCalls.find(c => c.id === callId && (!organizationId || c.organizationId === organizationId));
    if (!call) return undefined;

    const fromStatus = call.status;

    if (!isValidCallStateTransition(fromStatus, status)) {
      throw new Error(`Invalid call state transition from ${fromStatus} to ${status}`);
    }

    call.status = status;
    call.updatedAt = new Date().toISOString();
    if (extra) {
      Object.assign(call, extra);
    }

    // Record state transition event
    this.addVoiceCallEvent({
      organizationId: call.organizationId,
      callId: call.id,
      fromStatus,
      toStatus: status,
      details: extra?.summary ? { summary: extra.summary } : undefined
    });

    this.save();
    return call;
  }

  public getVoiceCallEvents(callId: string, organizationId?: string): VoiceCallEvent[] {
    if (!this.db.voiceCallEvents) this.db.voiceCallEvents = [];
    return this.db.voiceCallEvents.filter(e => e.callId === callId && (!organizationId || e.organizationId === organizationId));
  }

  public addVoiceCallEvent(event: Omit<VoiceCallEvent, 'id' | 'createdAt'>): VoiceCallEvent {
    if (!this.db.voiceCallEvents) this.db.voiceCallEvents = [];
    const fullEvent: VoiceCallEvent = {
      ...event,
      id: 'vce_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      createdAt: new Date().toISOString()
    };
    this.db.voiceCallEvents.push(fullEvent);
    this.save();
    return fullEvent;
  }

  // --- Manual Phone Calls ---
  public getManualCallActivities(organizationId: string, leadId?: string): ManualCallActivity[] {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    return this.db.manualCallActivities.filter(a => {
      if (a.organizationId !== organizationId) return false;
      if (leadId && a.leadId !== leadId) return false;
      return true;
    });
  }

  public getManualCallActivityById(id: string, organizationId: string): ManualCallActivity | undefined {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    return this.db.manualCallActivities.find(a => a.id === id && a.organizationId === organizationId);
  }

  public getManualCallActivityByProviderId(providerCallId: string): ManualCallActivity | undefined {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    return this.db.manualCallActivities.find(a => a.providerCallId === providerCallId);
  }

  public updateManualCallActivityStatus(
    id: string,
    status: CallStatus | 'INITIATED_FROM_SALES_PILOT' | 'COMPLETED',
    organizationId?: string,
    updates?: Partial<ManualCallActivity>
  ): ManualCallActivity | undefined {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    const activity = this.db.manualCallActivities.find(a => a.id === id && (!organizationId || a.organizationId === organizationId));
    if (!activity) return undefined;

    activity.status = status;
    activity.updatedAt = new Date().toISOString();
    if (updates) {
      if (updates.durationSeconds !== undefined) activity.durationSeconds = updates.durationSeconds;
      if (updates.recordingUrl) activity.recordingUrl = updates.recordingUrl;
      if (updates.transcript) activity.transcript = updates.transcript;
      if (updates.providerStatus) activity.providerStatus = updates.providerStatus;
      if (updates.outcome) activity.outcome = updates.outcome;
      if (updates.endedAt) activity.endedAt = updates.endedAt;
      if (updates.notes) activity.notes = updates.notes;
    }

    if (!activity.auditHistory) activity.auditHistory = [];
    activity.auditHistory.push({
      timestamp: activity.updatedAt,
      action: 'STATUS_UPDATED' as any,
      details: `Call status transitioned to ${status}`
    });

    this.save();
    return activity;
  }

  public addManualCallActivity(activity: ManualCallActivity): ManualCallActivity {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    if (!activity.auditHistory || activity.auditHistory.length === 0) {
      activity.auditHistory = [{
        timestamp: activity.createdAt || new Date().toISOString(),
        action: 'INITIATED',
        actorId: activity.userId,
        details: `Call initiated from SalesPilot device dialer to ${activity.phoneNumber}`
      }];
    }
    this.db.manualCallActivities.unshift(activity);
    this.save();
    return activity;
  }

  public updateManualCallOutcome(
    id: string,
    organizationId: string,
    outcome: ManualCallOutcome,
    notes?: string,
    actorId?: string,
    actorName?: string
  ): ManualCallActivity | undefined {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    const activity = this.db.manualCallActivities.find(a => a.id === id && a.organizationId === organizationId);
    if (!activity) return undefined;

    activity.outcome = outcome;
    if (notes !== undefined && notes !== '') activity.notes = notes;
    activity.status = 'COMPLETED';
    activity.updatedAt = new Date().toISOString();

    if (!activity.auditHistory) activity.auditHistory = [];
    activity.auditHistory.push({
      timestamp: activity.updatedAt,
      action: 'OUTCOME_UPDATED',
      actorId: actorId || activity.userId,
      actorName: actorName,
      details: `Outcome updated to ${outcome}${notes ? `. Notes: ${notes}` : ''}`
    });

    this.save();
    return activity;
  }

  public updateManualCallNotes(
    id: string,
    organizationId: string,
    notes: string,
    actorId?: string,
    actorName?: string
  ): ManualCallActivity | undefined {
    if (!this.db.manualCallActivities) this.db.manualCallActivities = [];
    const activity = this.db.manualCallActivities.find(a => a.id === id && a.organizationId === organizationId);
    if (!activity) return undefined;

    activity.notes = notes;
    activity.updatedAt = new Date().toISOString();

    if (!activity.auditHistory) activity.auditHistory = [];
    activity.auditHistory.push({
      timestamp: activity.updatedAt,
      action: 'NOTES_UPDATED',
      actorId: actorId || activity.userId,
      actorName: actorName,
      details: 'Call notes updated'
    });

    this.save();
    return activity;
  }

  // --- Multi-User Calling Numbers ---
  public getCallingNumbers(organizationId: string, userId: string): CallingNumber[] {
    if (!this.db.callingNumbers) this.db.callingNumbers = [];
    return this.db.callingNumbers.filter(cn => cn.organizationId === organizationId && cn.userId === userId);
  }

  public getCallingNumberById(id: string, organizationId: string, userId?: string): CallingNumber | undefined {
    if (!this.db.callingNumbers) this.db.callingNumbers = [];
    return this.db.callingNumbers.find(cn => {
      if (cn.id !== id || cn.organizationId !== organizationId) return false;
      if (userId && cn.userId !== userId) return false;
      return true;
    });
  }

  public addCallingNumber(data: {
    userId: string;
    organizationId: string;
    phoneNumber: string;
    countryCode: string;
    isVerified?: boolean;
    isDefault?: boolean;
  }): CallingNumber {
    if (!this.db.callingNumbers) this.db.callingNumbers = [];

    // Check duplicate number for same user in same organization
    const existing = this.db.callingNumbers.find(
      cn => cn.organizationId === data.organizationId && 
            cn.userId === data.userId && 
            cn.phoneNumber === data.phoneNumber
    );
    if (existing) {
      throw new Error("Duplicate phone number: This calling number already exists for your account in this workspace.");
    }

    const userNumbers = this.db.callingNumbers.filter(
      cn => cn.organizationId === data.organizationId && cn.userId === data.userId
    );

    const shouldBeDefault = userNumbers.length === 0 || Boolean(data.isDefault);

    if (shouldBeDefault) {
      // Unset isDefault on existing numbers for this user/org
      for (const cn of userNumbers) {
        cn.isDefault = false;
        cn.updatedAt = new Date().toISOString();
      }
    }

    const now = new Date().toISOString();
    const newCallingNumber: CallingNumber = {
      id: 'cn_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      userId: data.userId,
      organizationId: data.organizationId,
      phoneNumber: data.phoneNumber,
      countryCode: data.countryCode || '+1',
      isVerified: data.isVerified ?? true,
      isDefault: shouldBeDefault,
      createdAt: now,
      updatedAt: now
    };

    this.db.callingNumbers.unshift(newCallingNumber);
    this.save();
    return newCallingNumber;
  }

  public updateCallingNumber(
    id: string,
    userId: string,
    organizationId: string,
    updates: Partial<{ phoneNumber: string; countryCode: string; isVerified: boolean; isDefault: boolean }>
  ): CallingNumber | undefined {
    if (!this.db.callingNumbers) this.db.callingNumbers = [];

    const target = this.db.callingNumbers.find(
      cn => cn.id === id && cn.organizationId === organizationId && cn.userId === userId
    );

    if (!target) return undefined;

    if (updates.phoneNumber && updates.phoneNumber !== target.phoneNumber) {
      const existing = this.db.callingNumbers.find(
        cn => cn.organizationId === organizationId && 
              cn.userId === userId && 
              cn.phoneNumber === updates.phoneNumber && 
              cn.id !== id
      );
      if (existing) {
        throw new Error("Duplicate phone number: This calling number already exists for your account in this workspace.");
      }
      target.phoneNumber = updates.phoneNumber;
    }

    if (updates.countryCode) target.countryCode = updates.countryCode;
    if (updates.isVerified !== undefined) target.isVerified = updates.isVerified;

    if (updates.isDefault === true) {
      const userNumbers = this.db.callingNumbers.filter(
        cn => cn.organizationId === organizationId && cn.userId === userId
      );
      for (const cn of userNumbers) {
        cn.isDefault = (cn.id === id);
        cn.updatedAt = new Date().toISOString();
      }
    }

    target.updatedAt = new Date().toISOString();
    this.save();
    return target;
  }

  public setDefaultCallingNumber(id: string, userId: string, organizationId: string): CallingNumber | undefined {
    return this.updateCallingNumber(id, userId, organizationId, { isDefault: true });
  }

  public removeCallingNumber(id: string, userId: string, organizationId: string): CallingNumber[] {
    if (!this.db.callingNumbers) this.db.callingNumbers = [];

    const target = this.db.callingNumbers.find(
      cn => cn.id === id && cn.organizationId === organizationId && cn.userId === userId
    );

    if (!target) {
      return this.getCallingNumbers(organizationId, userId);
    }

    const wasDefault = target.isDefault;

    // Remove target number (do NOT delete historical call activities)
    this.db.callingNumbers = this.db.callingNumbers.filter(cn => cn.id !== id);

    // If removed number was default, automatically select another number for this user/org as default
    if (wasDefault) {
      const remaining = this.db.callingNumbers.filter(
        cn => cn.organizationId === organizationId && cn.userId === userId
      );
      if (remaining.length > 0) {
        remaining[0].isDefault = true;
        remaining[0].updatedAt = new Date().toISOString();
      }
    }

    this.save();
    return this.getCallingNumbers(organizationId, userId);
  }

  // --- Follow-Up Operations ---
  public addFollowUp(followUp: any): void {
    if (!this.db.followUps) this.db.followUps = [];
    this.db.followUps.push(followUp);
    this.save();
  }

  public getFollowUps(organizationId: string, userId?: string): any[] {
    if (!this.db.followUps) this.db.followUps = [];
    return this.db.followUps.filter(f => {
      if (f.organizationId !== organizationId) return false;
      if (userId && f.userId && f.userId !== userId) return false;
      return true;
    });
  }

  public getFollowUpById(id: string, organizationId: string, userId?: string): any | null {
    if (!this.db.followUps) this.db.followUps = [];
    return this.db.followUps.find(f => {
      if (f.id !== id || f.organizationId !== organizationId) return false;
      if (userId && f.userId && f.userId !== userId) return false;
      return true;
    }) || null;
  }

  public updateFollowUp(id: string, organizationId: string, updates: any): any | null {
    if (!this.db.followUps) this.db.followUps = [];
    const idx = this.db.followUps.findIndex(f => f.id === id && f.organizationId === organizationId);
    if (idx !== -1) {
      const updated = { ...this.db.followUps[idx], ...updates, updatedAt: new Date().toISOString() };
      this.db.followUps[idx] = updated;
      this.save();
      return updated;
    }
    return null;
  }

  public addLeadTimelineEvent(leadId: string, organizationId: string, event: string, details: string): void {
    const lead = this.getLeadById(leadId, organizationId);
    if (lead) {
      if (!lead.timelineList) lead.timelineList = [];
      lead.timelineList.push({
        id: 'evt_' + Math.random().toString(36).substring(2, 11),
        event,
        details,
        createdAt: new Date().toISOString()
      });
      this.saveLead(lead);
    }
  }

  // --- SalesPilot Notification Helper Methods ---
  public addSalesPilotNotification(notification: {
    organizationId: string;
    userId: string;
    type: SalesPilotNotification['type'];
    title: string;
    message: string;
    entityType?: SalesPilotNotification['entityType'];
    entityId?: string;
    priority: SalesPilotNotification['priority'];
    metadata?: any;
    idempotencyKey?: string;
  }): SalesPilotNotification {
    if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];

    // Generate deterministic idempotencyKey if not specified
    const eventVersion = notification.metadata?.eventVersion || '1';
    const finalIdempotencyKey = notification.idempotencyKey || 
      `${notification.organizationId}_${notification.userId}_${notification.type}_${notification.entityId || ''}_v${eventVersion}`;

    // Look for existing notification with same idempotency key
    const existing = this.db.salesPilotNotifications.find(n => n.idempotencyKey === finalIdempotencyKey);
    if (existing) {
      console.log(`[LocalDB] Duplicate notification prevented. Returning existing notification: ${existing.id}`);
      return existing;
    }

    const newNtf: SalesPilotNotification = {
      id: 'ntf_' + crypto.randomUUID().replace(/-/g, ''),
      organizationId: notification.organizationId,
      userId: notification.userId,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      entityType: notification.entityType,
      entityId: notification.entityId,
      priority: notification.priority,
      isRead: false,
      createdAt: new Date().toISOString(),
      readAt: null,
      metadata: notification.metadata || {},
      idempotencyKey: finalIdempotencyKey
    };

    this.db.salesPilotNotifications.push(newNtf);
    this.save();
    console.log(`[LocalDB] Persisted notification: ${newNtf.id} (type: ${newNtf.type}, user: ${newNtf.userId})`);
    return newNtf;
  }

  public getSalesPilotNotifications(
    organizationId: string, 
    userId: string, 
    filters: { 
      type?: string; 
      priority?: string; 
      isRead?: boolean; 
      entityType?: string; 
      startDate?: string; 
      endDate?: string;
    } = {}
  ): SalesPilotNotification[] {
    if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];

    return this.db.salesPilotNotifications.filter(n => {
      // Basic tenant and user isolation
      if (n.organizationId !== organizationId) return false;
      if (n.userId !== userId) return false;

      // Filter by type
      if (filters.type && n.type !== filters.type) return false;

      // Filter by priority
      if (filters.priority && n.priority !== filters.priority) return false;

      // Filter by isRead state
      if (filters.isRead !== undefined && n.isRead !== filters.isRead) return false;

      // Filter by entityType
      if (filters.entityType && n.entityType !== filters.entityType) return false;

      // Filter by date range
      if (filters.startDate && new Date(n.createdAt) < new Date(filters.startDate)) return false;
      if (filters.endDate && new Date(n.createdAt) > new Date(filters.endDate)) return false;

      return true;
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getUnreadSalesPilotNotificationCount(organizationId: string, userId: string): number {
    if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];
    return this.db.salesPilotNotifications.filter(
      n => n.organizationId === organizationId && n.userId === userId && !n.isRead
    ).length;
  }

  public getSalesPilotNotificationById(id: string, organizationId: string, userId: string): SalesPilotNotification | null {
    if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];
    return this.db.salesPilotNotifications.find(
      n => n.id === id && n.organizationId === organizationId && n.userId === userId
    ) || null;
  }

  public updateSalesPilotNotification(id: string, organizationId: string, userId: string, updates: Partial<SalesPilotNotification>): SalesPilotNotification | null {
    if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];
    const idx = this.db.salesPilotNotifications.findIndex(
      n => n.id === id && n.organizationId === organizationId && n.userId === userId
    );

    if (idx !== -1) {
      const updated = { 
        ...this.db.salesPilotNotifications[idx], 
        ...updates 
      };
      if (updates.isRead !== undefined) {
        updated.readAt = updates.isRead ? new Date().toISOString() : null;
      }
      this.db.salesPilotNotifications[idx] = updated;
      this.save();
      return updated;
    }
    return null;
  }

  public markSalesPilotNotificationRead(id: string, organizationId: string, userId: string, isRead: boolean): SalesPilotNotification | null {
    return this.updateSalesPilotNotification(id, organizationId, userId, { isRead });
  }

  public markAllSalesPilotNotificationsRead(organizationId: string, userId: string): void {
    if (!this.db.salesPilotNotifications) this.db.salesPilotNotifications = [];
    let changed = false;

    this.db.salesPilotNotifications.forEach((n, idx) => {
      if (n.organizationId === organizationId && n.userId === userId && !n.isRead) {
        this.db.salesPilotNotifications![idx] = {
          ...n,
          isRead: true,
          readAt: new Date().toISOString()
        };
        changed = true;
      }
    });

    if (changed) {
      this.save();
    }
  }

  // =========================================================================
  // PAYMENTS, SUBSCRIPTIONS & INVOICES
  // =========================================================================
  public getPayments(): any[] {
    if (!this.db.payments) this.db.payments = [];
    return this.db.payments;
  }

  public getPaymentById(id: string): any | null {
    return this.getPayments().find(p => p.id === id) || null;
  }

  public addPayment(payment: any): void {
    if (!this.db.payments) this.db.payments = [];
    const idx = this.db.payments.findIndex(p => p.id === payment.id);
    if (idx >= 0) {
      this.db.payments[idx] = payment;
    } else {
      this.db.payments.unshift(payment);
    }
    this.save();
  }

  public updatePayment(id: string, updates: any): any | null {
    if (!this.db.payments) this.db.payments = [];
    const idx = this.db.payments.findIndex(p => p.id === id);
    if (idx >= 0) {
      this.db.payments[idx] = { ...this.db.payments[idx], ...updates };
      this.save();
      return this.db.payments[idx];
    }
    return null;
  }

  public getSubscriptions(): any[] {
    if (!this.db.subscriptions) this.db.subscriptions = [];
    return this.db.subscriptions;
  }

  public getSubscriptionByOrgId(orgId: string): any | null {
    return this.getSubscriptions().find(s => s.organization_id === orgId) || null;
  }

  public saveSubscription(sub: any): void {
    if (!this.db.subscriptions) this.db.subscriptions = [];
    const idx = this.db.subscriptions.findIndex(s => s.organization_id === sub.organization_id);
    if (idx >= 0) {
      this.db.subscriptions[idx] = sub;
    } else {
      this.db.subscriptions.push(sub);
    }
    this.save();
  }

  public getInvoices(): any[] {
    if (!this.db.invoices) this.db.invoices = [];
    return this.db.invoices;
  }

  public addInvoice(invoice: any): void {
    if (!this.db.invoices) this.db.invoices = [];
    const idx = this.db.invoices.findIndex(i => i.id === invoice.id);
    if (idx >= 0) {
      this.db.invoices[idx] = invoice;
    } else {
      this.db.invoices.unshift(invoice);
    }
    this.save();
  }

  // --- AI Outreach Profile (Business Context) ---
  public getAiOutreachProfile(organizationId: string): AiOutreachProfile | null {
    if (!this.db.aiOutreachProfiles) this.db.aiOutreachProfiles = [];
    const found = this.db.aiOutreachProfiles.find(p => p.organizationId === organizationId);
    return found || null;
  }

  public saveAiOutreachProfile(profile: AiOutreachProfile): AiOutreachProfile {
    if (!this.db.aiOutreachProfiles) this.db.aiOutreachProfiles = [];
    const isConfigured = Boolean(
      profile.businessName?.trim() && 
      (profile.businessDescription?.trim() || profile.valueProposition?.trim() || profile.productsServices?.trim())
    );
    const enriched: AiOutreachProfile = {
      ...profile,
      isConfigured,
      updatedAt: new Date().toISOString()
    };
    const idx = this.db.aiOutreachProfiles.findIndex(p => p.organizationId === profile.organizationId);
    if (idx >= 0) {
      this.db.aiOutreachProfiles[idx] = enriched;
    } else {
      this.db.aiOutreachProfiles.push(enriched);
    }
    this.save();
    return enriched;
  }
}

