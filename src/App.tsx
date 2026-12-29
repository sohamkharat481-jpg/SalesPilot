/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  fetchWithTimeout,
  safeParseJson,
  createDeduplicatedRunner,
  DASHBOARD_FETCH_TIMEOUT_MS,
  DASHBOARD_BOOT_FALLBACK_MS,
} from './lib/dashboardBoot';
import { 
  Sparkles, Layers, Users, Award, Calendar, CreditCard, 
  Settings, Loader2, LogOut, Check, ChevronRight, ChevronLeft, Menu, X, ArrowUpRight, ShieldAlert,
  Bell, Search, Bot, FileText, TrendingUp, Sun, Moon, Clock, Activity, Send, Briefcase, ShieldCheck,
  Rocket, Building2, Terminal, HelpCircle, PhoneCall, Smartphone, Globe, Lock, Chrome, CheckCircle2
} from 'lucide-react';
import { Lead, Campaign, Deal, Appointment, IntegrationCredentials, 
  WorkspaceUser, SubscriptionTier, DealStage, SequenceStep, SalesPilotNotification 
 } from './types';
import { isLeadEligibleForActiveLeads } from './lib/leadEmailFilter';
import { DashboardView } from './components/DashboardView';
import { LeadsView } from './components/LeadsView';
import { CampaignsView } from './components/CampaignsView';
import { PipelineView } from './components/PipelineView';
import { SchedulerView } from './components/SchedulerView';
import { BillingView } from './components/BillingView';
import { IntegrationsView } from './components/IntegrationsView';
import { OutreachView } from './components/OutreachView';
import { AnalyticsView } from './components/AnalyticsView';
import { ReportsView } from './components/ReportsView';
import { AiAgentsView } from './components/AiAgentsView';
import { OpenAiSuiteView } from './components/OpenAiSuiteView';
import { ClientPortalView } from './components/ClientPortalView';
import { SuperAdminView } from './components/SuperAdminView';
import { LaunchCenterView } from './components/LaunchCenterView';
import WorkspaceView from './components/WorkspaceView';
import { useAuth } from './authentication/AuthContext';
import { AuthView } from './components/AuthView';
import { OnboardingWizard } from './components/OnboardingWizard';
import { AutomationView } from './components/AutomationView';
import { DeveloperPortalView } from './components/DeveloperPortalView';
import { LaunchHelpCenter } from './components/LaunchHelpCenter';
import { AiSalesCopilotWidget } from './components/copilot/AiSalesCopilotWidget';
import { VoiceCallingView } from './components/VoiceCallingView';
import { MobileHubView } from './components/MobileHubView';
import { AuthDiagnosticBar } from './components/AuthDiagnosticBar';
import { isVerifiedFounderEmail } from './security/founderAllowlist';
import { WhiteLabelView } from './components/WhiteLabelView';
import { EnterpriseSecurityView } from './components/EnterpriseSecurityView';
import { RevenueIntelligenceView } from './components/RevenueIntelligenceView';
import { MarketplaceView } from './components/MarketplaceView';
import { ComplianceView } from './components/ComplianceView';
import { BetaProgramView } from './components/BetaProgramView';
import { ChromeExtensionView } from './components/ChromeExtensionView';
import { AiMemoryManagerView } from './components/copilot/AiMemoryManagerView';
import { HyperscaleInfraView } from './components/HyperscaleInfraView';
import { GlobalLaunchHub } from './components/GlobalLaunchHub';
import { WorkDoneView } from './components/WorkDoneView';
import { NotificationsView } from './components/NotificationsView';
import { PublicStatusPageModal } from './components/PublicStatusPageModal';
import { LegalPrivacyModal } from './components/LegalPrivacyModal';
import { GlobalProductionReportModal } from './components/GlobalProductionReportModal';
import { ExpiredSubscriptionScreen } from './components/billing/ExpiredSubscriptionScreen';
import { Brain, Server } from 'lucide-react';
import { ErrorBoundary } from './reliability/ErrorBoundary';
import { OfflineBanner } from './reliability/OfflineBanner';
import { EnvDiagnosticBanner } from './reliability/EnvDiagnosticBanner';
import { authenticatedFetch, getAuthHeaders } from './utils/apiAuth';

function RestrictedViewPlaceholder({ 
  title, 
  description, 
  icon: Icon, 
  onResumeSetup 
}: { 
  title: string; 
  description: string; 
  icon: any; 
  onResumeSetup: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-24 px-6 max-w-md mx-auto text-center space-y-6 animate-fade-in">
      <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-slate-900 border border-amber-100 dark:border-slate-800 flex items-center justify-center text-amber-500 shadow-sm">
        <Icon className="w-8 h-8" />
      </div>
      <div className="space-y-2">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">{title} Integration Required</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {description}
        </p>
      </div>
      <button
        onClick={onResumeSetup}
        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-xl shadow-lg shadow-blue-500/10 transition-all flex items-center gap-1.5 cursor-pointer"
      >
        <Sparkles className="w-4 h-4 animate-pulse" />
        Connect in Setup Wizard
      </button>
    </div>
  );
}

export default function App() {
  console.log("Stage B: App.tsx rendered");
  const { user, organization, logout, isLoading: authLoading, isSandbox } = useAuth();
  const authReady = !authLoading;
  const workspaceId = user?.organizationId || organization?.id || '';

  const isFounderUser = Boolean(
    user && isVerifiedFounderEmail(user.email)
  );

  const isEnterpriseUser = Boolean(
    user && (
      isFounderUser ||
      user.tier === 'ENTERPRISE' ||
      user.subscriptionStatus === 'ACTIVE' ||
      user.subscriptionStatus === 'LIFETIME'
    )
  );

  const parseTabFromHash = (hashRaw: string): string | null => {
    if (!hashRaw) return null;
    const clean = hashRaw.replace(/^#\/?/, '').split('?')[0].toLowerCase().trim();
    if (clean === 'appointments') return 'scheduler';
    const validTabs = [
      'dashboard', 'leads', 'campaigns', 'pipeline', 'scheduler', 
      'analytics', 'voice', 'voice-calling', 'automation', 'crm', 
      'billing', 'settings', 'integrations', 'notifications-inbox', 
      'openai-suite', 'ai-agents', 'mobile-app', 'client-portal', 
      'super-admin', 'white-label', 'enterprise-security', 
      'revenue-intelligence', 'marketplace'
    ];
    return validTabs.includes(clean) ? clean : null;
  };

  const [activeTab, setActiveTab] = useState<string>(() => {
    const parsed = typeof window !== 'undefined' ? parseTabFromHash(window.location.hash) : null;
    if (parsed) return parsed;
    const saved = typeof window !== 'undefined' ? sessionStorage.getItem('salespilot_active_tab') : null;
    return saved || 'dashboard';
  });

  useEffect(() => {
    if (authLoading) return;
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('salespilot_active_tab', activeTab);
      const currentParsed = parseTabFromHash(window.location.hash);
      if (currentParsed !== activeTab) {
        window.location.hash = `#${activeTab}`;
      }
      console.info('[ROUTE_CHANGED] Active view switched to:', activeTab);
    }
  }, [activeTab, authLoading]);

  useEffect(() => {
    const handleHashChange = () => {
      const parsed = parseTabFromHash(window.location.hash);
      if (parsed && parsed !== activeTab) {
        setActiveTab(parsed);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [activeTab]);
  const [showHelpCenter, setShowHelpCenter] = useState(false);
  const [trialTimeRemaining, setTrialTimeRemaining] = useState(() => {
    if (user?.trialExpiresAt) {
      const expiresMs = new Date(user.trialExpiresAt).getTime();
      return Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
    }
    const saved = localStorage.getItem('salespilot_trial_time');
    return saved ? parseInt(saved, 10) : 86400;
  });
  const [trialActive, setTrialActive] = useState(() => {
    if (user?.trialExpiresAt) {
      const expiresMs = new Date(user.trialExpiresAt).getTime();
      return expiresMs > Date.now();
    }
    const saved = localStorage.getItem('salespilot_trial_active');
    return saved === null ? true : saved === 'true';
  });

  // Server-authoritative trial countdown interval timer (bypassed for Founder & Enterprise accounts)
  useEffect(() => {
    if (isFounderUser || isEnterpriseUser) return;
    const updateTimer = () => {
      if (user?.trialExpiresAt) {
        const expiresMs = new Date(user.trialExpiresAt).getTime();
        const remaining = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
        setTrialTimeRemaining(remaining);
        const active = remaining > 0;
        setTrialActive(active);
        try {
          localStorage.setItem('salespilot_trial_time', String(remaining));
          localStorage.setItem('salespilot_trial_active', String(active));
        } catch (_) {}
      } else {
        setTrialTimeRemaining(prev => {
          const next = Math.max(0, prev - 1);
          if (next <= 0) {
            setTrialActive(false);
            try { localStorage.setItem('salespilot_trial_active', 'false'); } catch (_) {}
            return 0;
          }
          return next;
        });
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [user, isFounderUser, isEnterpriseUser]);

  const formatTrialTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h}h ${m}m ${s}s`;
  };

  const [leads, setLeads] = useState<Lead[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationCredentials>({});
  const [loading, setLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetrying, setInitRetrying] = useState(false);
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const bootRunnerRef = useRef(createDeduplicatedRunner());
  const loadRequestIdRef = useRef(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => localStorage.getItem('theme') !== 'light');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showActivities, setShowActivities] = useState(false);

  // Clear workspace-specific data whenever active workspace or user identity switches
  useEffect(() => {
    loadRequestIdRef.current += 1;
    bootRunnerRef.current.reset();
    setLeads([]);
    setCampaigns([]);
    setDeals([]);
    setAppointments([]);
    setNotifications([]);
    setActivities([]);
    setInitError(null);
    setLoadingTimedOut(false);
  }, [workspaceId, user?.id]);
  
  // Modals for Global Enterprise Launch & Status
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  
  // Custom SaaS Layout Specs
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(256);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [rightPanelWidth, setRightPanelWidth] = useState(320);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizingRightPanel, setIsResizingRightPanel] = useState(false);

  // Right Panel AI Chat
  const [aiChatMessages, setAiChatMessages] = useState<Array<{id: string; sender: 'user' | 'bot'; text: string; time: string}>>([
    { id: 'm1', sender: 'bot', text: 'Welcome to SalesPilot strategy control. I am your specialized AI Agent. Let me help you write sequences, find leads, or review your pipeline metrics!', time: 'Just now' }
  ]);
  const [aiChatQuery, setAiChatQuery] = useState('');
  const [isAiResponding, setIsAiResponding] = useState(false);
  const [promptHistory, setPromptHistory] = useState<string[]>([
    'Research Indian marketing agencies response rates',
    'Write a cold follow-up sequence for IT staff',
    'Compile pipeline health review'
  ]);
  
  const [notifications, setNotifications] = useState<SalesPilotNotification[]>([]);
  const [activities, setActivities] = useState<Array<{ id: string; text: string; time: string; icon: string; color: string }>>([]);

  // Redirect non-subscribers/non-founders to billing immediately
  useEffect(() => {
    if (isFounderUser || isEnterpriseUser) return; // Founder & Enterprise accounts bypass all billing redirects
    if (user && !user.isFounder && user.subscriptionStatus !== 'ACTIVE' && user.subscriptionStatus !== 'TRIAL' && !trialActive) {
      if (activeTab !== 'billing') {
        setActiveTab('billing');
      }
    }
  }, [isFounderUser, isEnterpriseUser, user, activeTab, trialActive]);

  // Synchronize Dark Mode on Document Element
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  // Handle Dragging / Resizing controls for Sidebar & Right Panel
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizingSidebar) {
        const newWidth = Math.max(160, Math.min(360, e.clientX));
        setSidebarWidth(newWidth);
      }
      if (isResizingRightPanel) {
        const newWidth = Math.max(240, Math.min(480, window.innerWidth - e.clientX));
        setRightPanelWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      setIsResizingRightPanel(false);
    };

    if (isResizingSidebar || isResizingRightPanel) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingSidebar, isResizingRightPanel]);

  const loadDashboardData = useCallback(
    async (options?: { force?: boolean; isRetry?: boolean }) => {
      if (!authReady) {
        return;
      }

      const loadKey = `${user?.id || 'anon'}:${workspaceId || 'default'}`;
      if (options?.isRetry) {
        setInitRetrying(true);
        setInitError(null);
      }

      return bootRunnerRef.current.run(
        loadKey,
        async () => {
          const requestId = ++loadRequestIdRef.current;
          const isStale = () => loadRequestIdRef.current !== requestId;
          const failedSections: string[] = [];

          const requestJson = async <T,>(
            url: string,
            label: string,
            fallback: T
          ): Promise<{ ok: boolean; status: number; data: T }> => {
            try {
              const res = await fetchWithTimeout(
                authenticatedFetch,
                url,
                {},
                DASHBOARD_FETCH_TIMEOUT_MS
              );
              if (!res.ok) {
                failedSections.push(label);
                return { ok: false, status: res.status, data: fallback };
              }
              const parsed = await safeParseJson<T>(res, fallback);
              return { ok: true, status: res.status, data: parsed };
            } catch (err) {
              console.warn(`[DASHBOARD_BOOT] ${label} fetch failed/timed out:`, err);
              failedSections.push(label);
              return { ok: false, status: 0, data: fallback };
            }
          };

          try {
            console.log(`[TELEMETRY RELOAD] fetchStarted: true`);
            const leadsUrl = workspaceId
              ? `/api/v1/leads?organizationId=${encodeURIComponent(workspaceId)}`
              : '/api/v1/leads';

            const [leadsOut, campsOut, dealsOut, aptsOut, configOut, notOut, actOut] = await Promise.all([
              requestJson<{ leads?: Lead[] }>(leadsUrl, 'leads', {}),
              requestJson<{ campaigns?: Campaign[]; outreachCampaigns?: Campaign[] }>('/api/v1/campaigns', 'campaigns', {}),
              requestJson<{ deals?: Deal[] }>('/api/v1/deals', 'deals', {}),
              requestJson<{ appointments?: Appointment[] }>('/api/v1/appointments', 'appointments', {}),
              requestJson<{ integrations?: IntegrationCredentials }>('/api/v1/integrations', 'integrations', {}),
              requestJson<{ success?: boolean; notifications?: SalesPilotNotification[] }>('/api/v1/notifications?limit=25', 'notifications', {}),
              requestJson<{ success?: boolean; activities?: any[] }>('/api/v1/dashboard/activities', 'activities', {}),
            ]);

            if (isStale()) return;

            console.log(`[TELEMETRY RELOAD] fetchHttpStatus: ${leadsOut.status}`);

            // Only update each collection when its fetch succeeded so partial failures never overwrite existing CRM data
            if (leadsOut.ok) {
              const loadedLeads = (Array.isArray(leadsOut.data?.leads) ? leadsOut.data.leads : []).filter(isLeadEligibleForActiveLeads);
              console.log(`[TELEMETRY RELOAD] databaseReturnedCount: ${loadedLeads.length}`);
              setLeads(loadedLeads);
            }

            if (campsOut.ok) {
              const loadedCamps = Array.isArray(campsOut.data?.campaigns)
                ? campsOut.data.campaigns
                : Array.isArray(campsOut.data?.outreachCampaigns)
                  ? campsOut.data.outreachCampaigns
                  : [];
              setCampaigns(loadedCamps);

              // Non-blocking fallback for outreach campaigns so it never delays dashboard render
              if (loadedCamps.length === 0) {
                fetchWithTimeout(authenticatedFetch, '/api/v1/outreach/campaigns', {}, DASHBOARD_FETCH_TIMEOUT_MS)
                  .then(async (ocRes) => {
                    if (!ocRes.ok || isStale()) return;
                    const ocData = await safeParseJson<any>(ocRes, {});
                    const found = Array.isArray(ocData?.campaigns)
                      ? ocData.campaigns
                      : Array.isArray(ocData?.outreachCampaigns)
                        ? ocData.outreachCampaigns
                        : [];
                    if (found.length > 0 && !isStale()) {
                      setCampaigns(found);
                    }
                  })
                  .catch(() => {});
              }
            }

            if (dealsOut.ok) {
              setDeals(Array.isArray(dealsOut.data?.deals) ? dealsOut.data.deals : []);
            }

            if (aptsOut.ok) {
              setAppointments(Array.isArray(aptsOut.data?.appointments) ? aptsOut.data.appointments : []);
            }

            if (configOut.ok && configOut.data?.integrations) {
              setIntegrations(configOut.data.integrations);
            }

            if (notOut.ok && notOut.data?.success && Array.isArray(notOut.data.notifications)) {
              setNotifications(notOut.data.notifications);
            }

            if (actOut.ok && actOut.data?.success && Array.isArray(actOut.data.activities)) {
              setActivities(
                actOut.data.activities.map((a: any, idx: number) => ({
                  id: a.id ? `${a.id}-${idx}` : `act-${idx}`,
                  text: a.text,
                  time: a.time,
                  icon: a.type === 'LEAD_CREATED' ? 'Users' : a.type === 'MEETING_BOOKED' ? 'Calendar' : 'Activity',
                  color: a.type === 'MEETING_BOOKED' ? 'text-emerald-500' : 'text-blue-500',
                }))
              );
            }

            const coreFailures = failedSections.filter((s) =>
              ['leads', 'campaigns', 'deals', 'appointments'].includes(s)
            );
            if (coreFailures.length > 0) {
              setInitError(
                `Some workspace data could not be loaded (${coreFailures.join(', ')}). Existing records were preserved.`
              );
            } else {
              setInitError(null);
            }
          } catch (err) {
            console.error('Failed to preload live SalesPilot records:', err);
            if (!isStale()) {
              setInitError('Could not load workspace data. Please check your connection and try again.');
            }
          } finally {
            if (!isStale()) {
              setLoading(false);
              setInitRetrying(false);
              setLoadingTimedOut(false);
            }
          }
        },
        { force: options?.force }
      );
    },
    [authReady, workspaceId, user?.id]
  );

  // Load initial data from Express Server with bounded fallback so loading never hangs indefinitely
  useEffect(() => {
    if (!authReady) {
      return;
    }

    loadDashboardData();

    const fallbackTimer = setTimeout(() => {
      setLoadingTimedOut(true);
      setLoading(false);
      setInitError((prev) =>
        prev || 'Workspace initialization is taking longer than expected. Showing dashboard shell — click Retry to refresh.'
      );
    }, DASHBOARD_BOOT_FALLBACK_MS);

    // BFCache / pageshow listener to reload database state on browser Back navigation
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      console.log('[APP_DEBUG] pageshow event received', { persisted: event.persisted });
      loadDashboardData();
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      clearTimeout(fallbackTimer);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [authReady, loadDashboardData]);

  // Safety net if authReady itself remains false for too long with a cached session
  useEffect(() => {
    if (!loading) return;
    const authWaitTimer = setTimeout(() => {
      setLoadingTimedOut(true);
      setLoading(false);
      setInitError((prev) =>
        prev || 'Connection to authentication or database timed out. Click Retry to load your workspace.'
      );
    }, DASHBOARD_BOOT_FALLBACK_MS);
    return () => clearTimeout(authWaitTimer);
  }, [loading]);

  // Real Lead addition handler
  const handleAddLead = async (leadData: Partial<Lead>) => {
    if (user?.role === 'VIEWER') {
      alert('Permission Denied: Read-only Viewer permissions active.');
      return;
    }
    try {
      const response = await authenticatedFetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leadData)
      });
      const newLead = await response.json();
      if (!response.ok) {
        alert(newLead?.error || 'Could not add lead: a valid, usable email address is required.');
        return;
      }
      if (!isLeadEligibleForActiveLeads(newLead)) {
        return;
      }
      setLeads(prev => [newLead, ...prev]);
      
      // Telemetry log and notification push
      setActivities(prev => [{ id: `act-${Date.now()}`, text: `Lead "${newLead.fullName}" created manually.`, time: 'Just now', icon: 'Users', color: 'text-emerald-500' }, ...prev]);
      setNotifications(prev => [{
        id: `not-${Date.now()}`,
        organizationId: workspaceId || '',
        userId: user?.id || '',
        type: 'NEW_LEAD',
        title: 'New Lead Added',
        message: `New lead "${newLead.fullName}" added.`,
        entityType: 'LEAD',
        entityId: newLead.id,
        priority: 'LOW',
        isRead: false,
        createdAt: new Date().toISOString()
      }, ...prev]);
    } catch (err) {
      console.error(err);
    }
  };

  // Real Lead enrich handler (using server Gemini)
  const handleEnrichLead = async (leadId: string) => {
    if (user?.role === 'VIEWER') {
      alert('Permission Denied: Read-only Viewer permissions active.');
      return;
    }
    try {
      const response = await fetch(`/api/v1/leads/${leadId}/enrich`, {
        method: 'POST'
      });
      const updatedLead = await response.json();
      setLeads(prev => prev.map(l => l.id === leadId ? updatedLead : l));

      // Telemetry log and notification push
      setActivities(prev => [{ id: `act-${Date.now()}`, text: `Lead "${updatedLead.fullName}" enriched via Gemini AI.`, time: 'Just now', icon: 'Bot', color: 'text-cyan-500' }, ...prev]);
      setNotifications(prev => [{
        id: `not-${Date.now()}`,
        organizationId: workspaceId || '',
        userId: user?.id || '',
        type: 'INTERESTED_LEAD',
        title: 'Lead Enriched via AI',
        message: `Gemini enriched lead "${updatedLead.fullName}".`,
        entityType: 'LEAD',
        entityId: leadId,
        priority: 'MEDIUM',
        isRead: false,
        createdAt: new Date().toISOString()
      }, ...prev]);
    } catch (err) {
      console.error(err);
    }
  };

  // Real Campaign Addition
  const handleAddCampaign = async (campaignData: Partial<Campaign>) => {
    const role = (user?.role || '').toUpperCase();
    if (role === 'VIEWER') {
      alert('Permission Denied: Read-only Viewer permissions active.');
      return;
    }
    try {
      const response = await fetch('/api/v1/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(campaignData)
      });
      const newCamp = await response.json();
      setCampaigns(prev => [newCamp, ...prev]);

      // Telemetry log and notification push
      setActivities(prev => [{ id: `act-${Date.now()}`, text: `Campaign "${newCamp.name}" successfully created.`, time: 'Just now', icon: 'Sparkles', color: 'text-blue-500' }, ...prev]);
      setNotifications(prev => [{
        id: `not-${Date.now()}`,
        organizationId: workspaceId || '',
        userId: user?.id || '',
        type: 'NEW_LEAD',
        title: 'Campaign Launched',
        message: `Campaign "${newCamp.name}" launched.`,
        priority: 'MEDIUM',
        isRead: false,
        createdAt: new Date().toISOString()
      }, ...prev]);
    } catch (err) {
      console.error(err);
    }
  };

  // Soft-delete campaign with tenant verification & UI sync
  const handleDeleteCampaign = async (id: string): Promise<boolean> => {
    const role = (user?.role || '').toUpperCase();
    if (role === 'VIEWER') {
      return false;
    }
    try {
      const token = localStorage.getItem('salespilot_token') || localStorage.getItem('salespilot_session_token');
      const headers: Record<string, string> = {
        Accept: 'application/json'
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (workspaceId) headers['x-organization-id'] = workspaceId;

      const response = await fetch(`/api/v1/outreach/campaigns/${id}`, {
        method: 'DELETE',
        headers
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return false;
      }

      const deletedName = campaigns.find(c => c.id === id)?.name || 'Campaign';
      setCampaigns(prev => prev.filter(c => c.id !== id));
      setActivities(prev => [{ id: `act-${Date.now()}`, text: `Campaign "${deletedName}" deleted.`, time: 'Just now', icon: 'Trash2', color: 'text-rose-500' }, ...prev]);
      return true;
    } catch (err) {
      console.error('Failed to delete campaign:', err);
      return false;
    }
  };

  // Real AI Sequence Generator (using server Gemini)
  const handleGenerateAISequence = async (campaignName: string, targetAudience: string) => {
    const role = (user?.role || '').toUpperCase();
    if (role === 'VIEWER') {
      alert('Permission Denied: Read-only Viewer permissions active.');
      return [];
    }
    try {
      const response = await fetch('/api/v1/ai/generate-sequence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignName, targetAudience })
      });
      const data = await response.json();
      
      // Telemetry log
      setActivities(prev => [{ id: `act-${Date.now()}`, text: `AI sequence generated for "${campaignName}".`, time: 'Just now', icon: 'Bot', color: 'text-purple-500' }, ...prev]);
      
      return data.steps || [];
    } catch (err) {
      console.error(err);
      return [];
    }
  };

  // Real Deal Stage Update
  const handleUpdateDealStage = async (dealId: string, stage: DealStage) => {
    if (user?.role === 'VIEWER') {
      alert('Permission Denied: Read-only Viewer permissions active.');
      return;
    }
    try {
      const token = localStorage.getItem('salespilot_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(`/api/v1/deals/${dealId}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ stage })
      });
      const updatedDeal = await response.json();
      setDeals(prev => prev.map(d => d.id === dealId ? { ...d, ...updatedDeal } : d));

      // Telemetry log and notification push
      setActivities(prev => [{ id: `act-${Date.now()}`, text: `Deal stage advanced to ${stage}.`, time: 'Just now', icon: 'Award', color: 'text-indigo-500' }, ...prev]);
      setNotifications(prev => [{
        id: `not-${Date.now()}`,
        organizationId: workspaceId || '',
        userId: user?.id || '',
        type: 'DEAL_STAGE_CHANGED',
        title: 'Deal Stage Changed',
        message: `Deal stage advanced to ${stage}.`,
        entityType: 'DEAL',
        entityId: dealId,
        priority: 'HIGH',
        isRead: false,
        createdAt: new Date().toISOString()
      }, ...prev]);
    } catch (err) {
      console.error(err);
    }
  };

  // Real Meeting Booking Linker
  const handleBookMeeting = async (leadId: string, dateTime: string, notes: string) => {
    if (user?.role === 'VIEWER') {
      alert('Permission Denied: Read-only Viewer permissions active.');
      return;
    }
    try {
      const response = await fetch('/api/v1/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, dateTime, notes })
      });
      
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Failed to book meeting');
      }

      const newApt = await response.json();
      setAppointments(prev => [newApt, ...prev]);
      
      // Since booking automatically changes Lead status to contacted, refresh leads as well
      const updatedLead = leads.find(l => l.id === leadId);
      if (updatedLead) {
        setLeads(prev => prev.map(l => l.id === leadId ? { ...l, status: 'CONTACTED' } : l));
        
        // Also automatically spin up a deal pipeline card representing this booked demo!
        const dealResponse = await fetch('/api/v1/deals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leadId, valueInr: 50000, stage: 'DEMO_SCHEDULED', notes: `Demo scheduled via booking link. Link: ${newApt.meetingLink}` })
        });
        const newDeal = await dealResponse.json();
        setDeals(prev => [...prev, newDeal]);

        // Telemetry log and notification push
        setActivities(prev => [{ id: `act-${Date.now()}`, text: `Google Meet scheduled with ${updatedLead.fullName}.`, time: 'Just now', icon: 'Calendar', color: 'text-emerald-500' }, ...prev]);
        setNotifications(prev => [{
          id: `not-${Date.now()}`,
          organizationId: workspaceId || '',
          userId: user?.id || '',
          type: 'MEETING_BOOKED',
          title: 'Meeting Booked',
          message: `Meeting scheduled with ${updatedLead.fullName}.`,
          entityType: 'MEETING',
          entityId: newApt.id,
          priority: 'HIGH',
          isRead: false,
          createdAt: new Date().toISOString()
        }, ...prev]);
      }
      return newApt;
    } catch (err: any) {
      console.error('Booking failed:', err);
      throw err;
    }
  };

  // Real Credentials Integrations Saver
  const handleSaveCredentials = async (creds: Partial<IntegrationCredentials>) => {
    const role = (user?.role || '').toUpperCase();
    if (role !== 'ADMIN' && role !== 'OWNER' && role !== 'SUPER_ADMIN') {
      alert('Permission Denied: Settings configuration is restricted to Workspace Administrators and Owners.');
      return;
    }
    try {
      const response = await fetch('/api/v1/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(creds)
      });
      const data = await response.json();
      setIntegrations(data.integrations);
    } catch (err) {
      console.error(err);
    }
  };

  // Tier billing updater
  const handleUpdateTier = (newTier: SubscriptionTier) => {
    if (user) {
      user.tier = newTier; // Mutate locally for instant visual feedback
    }
  };

  if (authLoading && !user) {
    return (
      <div className="h-screen w-screen bg-slate-950 flex flex-col items-center justify-center space-y-4">
        <Loader2 className="w-10 h-10 animate-spin text-blue-500" />
        <p className="text-xs font-mono text-slate-500">Authenticating SalesPilot session...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  if (isFounderUser) {
    if (!user.isFounder || !user.companyName || user.subscriptionStatus !== 'LIFETIME' || user.tier !== 'ENTERPRISE') {
      console.log("Founder detected. Enforcing lifetime access and skipping onboarding.");
      user.isFounder = true;
      user.companyName = user.companyName || 'SalesPilot';
      user.subscriptionStatus = 'LIFETIME';
      user.tier = 'ENTERPRISE';
      user.onboardingCompleted = true;
    }
  }

  if (user && !user.companyName && !user.onboardingCompleted) {
    return (
      <OnboardingWizard 
        user={user} 
        onComplete={(orgData) => {
          user.companyName = orgData.companyName;
          user.industry = orgData.industry;
          user.onboardingCompleted = true;
          // Force state update to trigger re-render
          setLeads([...leads]);
        }} 
      />
    );
  }

  if (loading && leads.length === 0 && campaigns.length === 0 && deals.length === 0 && appointments.length === 0) {
    return (
      <div className="h-screen w-screen bg-slate-950 flex flex-col items-center justify-center space-y-4 px-6 text-center">
        <Loader2 className="w-10 h-10 animate-spin text-blue-500" />
        <p className="text-xs font-mono text-slate-400">
          {loadingTimedOut ? 'Workspace is taking longer than expected to respond.' : 'Loading workspace records...'}
        </p>
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              setLoadingTimedOut(false);
              loadDashboardData({ force: true, isRetry: true });
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg transition cursor-pointer"
          >
            {initRetrying ? 'Retrying...' : 'Retry'}
          </button>
          <button
            type="button"
            onClick={() => setLoading(false)}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold rounded-lg transition cursor-pointer"
          >
            Open Dashboard
          </button>
        </div>
      </div>
    );
  }

  const checkIntegration = (id: 'gmail' | 'calendar' | 'ai' | 'cashfree') => {
    return true; // Always allow access for authenticated workspace users
  };

  const isSubscriber = isFounderUser || user?.isFounder || user?.subscriptionStatus === 'ACTIVE' || user?.subscriptionStatus === 'LIFETIME' || user?.subscriptionStatus === 'TRIAL' || trialActive;

  const navItems = isSubscriber ? [
    { id: 'dashboard', label: 'Dashboard', icon: Layers },
    { id: 'leads', label: 'Lead Engine', icon: Users, badge: leads.length },
    { id: 'openai-suite', label: 'Research', icon: Sparkles },
    { id: 'campaigns', label: 'Campaigns', icon: Sparkles },
    { id: 'automation', label: 'Workflows', icon: Activity },
    { id: 'chrome-extension', label: 'Chrome Extension', icon: Chrome },
    { id: 'outreach', label: 'Outreach', icon: Send },
    { id: 'scheduler', label: 'Appointments', icon: Calendar, badge: appointments.filter(a => a.status === 'SCHEDULED').length },
    { id: 'pipeline', label: 'CRM', icon: Award },
    { id: 'notifications-inbox', label: 'Notifications', icon: Bell, badge: notifications.filter(n => !n.isRead).length },
    { id: 'voice-calling', label: 'AI Voice Calling', icon: PhoneCall },
    { id: 'mobile-app', label: 'Mobile Workspace', icon: Smartphone },
    { id: 'ai-agents', label: 'AI Agents', icon: Bot },
    { id: 'analytics', label: 'Analytics', icon: TrendingUp },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'work-done', label: 'Implementation Progress', icon: CheckCircle2 },
    { id: 'billing', label: 'Billing', icon: CreditCard },
    { id: 'integrations', label: 'Integrations', icon: Settings },
    { id: 'developer-portal', label: 'API & Developer Hub', icon: Terminal },
    { id: 'revenue-intelligence', label: 'AI Revenue Intel', icon: Sparkles },
    { id: 'marketplace', label: 'App Marketplace', icon: Layers },
    { id: 'white-label', label: 'White Labeling', icon: Globe },
    { id: 'enterprise-security', label: 'Enterprise Security', icon: Lock },
    { id: 'compliance', label: 'Compliance Center', icon: ShieldCheck },
    { id: 'beta-program', label: 'Beta Control Center', icon: Rocket },
    { id: 'launch-center', label: 'Enterprise Launch', icon: Rocket },
    { id: 'ai-memory', label: 'AI Memory Store', icon: Brain },
    { id: 'hyperscale', label: 'Hyperscale Infra', icon: Server },
    { id: 'global-launch', label: 'Global Launch Hub', icon: Globe },
    { id: 'workspace', label: 'Workspace Hub', icon: Building2 },
    { id: 'client-portal', label: 'Client Portal', icon: Briefcase },
    ...((user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN' || user?.role === 'OWNER') ? [{ id: 'super-admin', label: 'Admin (Owner Only)', icon: ShieldCheck }] : [])
  ] : [
    { id: 'billing', label: 'Pricing & Plans', icon: CreditCard }
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col antialiased">
      <AuthDiagnosticBar user={user} />
      
      {/* 1-Day Trial Status Banner Alert - Bypassed for Founder Accounts */}
      {!isFounderUser && (
        trialActive ? (
          <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 text-white px-6 py-2.5 text-xs flex flex-col sm:flex-row items-center justify-between gap-2 shadow-inner">
            <div className="flex items-center gap-2 font-mono">
              <Sparkles className="w-3.5 h-3.5 text-blue-300 animate-pulse shrink-0" />
              <span>
                <strong>1-Day Free Trial (Active):</strong> Full feature access is unlocked. Connect Gmail and CRM to execute your outbound AI-SDR campaigns.
              </span>
            </div>
            <div className="flex items-center gap-4">
              <div className="bg-white/10 px-2.5 py-0.5 rounded font-mono font-bold text-[10px] tracking-wide border border-white/20">
                ⏰ {formatTrialTime(trialTimeRemaining)} remaining
              </div>
              <button 
                onClick={() => setActiveTab('billing')}
                className="px-3 py-1 bg-white text-blue-700 hover:bg-slate-50 font-bold rounded font-sans text-[10px] transition cursor-pointer"
              >
                Upgrade Plan
              </button>
              <button
                onClick={() => {
                  setTrialTimeRemaining(0);
                  setTrialActive(false);
                  localStorage.setItem('salespilot_trial_active', 'false');
                  localStorage.setItem('salespilot_trial_time', '0');
                  setActiveTab('billing');
                  alert("Trial has been ended. Secure subscription status to continue workspace access.");
                }}
                className="text-white/70 hover:text-white underline font-mono text-[9px] cursor-pointer"
                title="Instantly expire trial to test checkout redirect and upgrade flow"
              >
                Test Expiry Redirect
              </button>
            </div>
          </div>
        ) : (
          localStorage.getItem('salespilot_trial_time') === '0' && (
            <div className="bg-red-600 text-white px-6 py-2.5 text-xs flex flex-col sm:flex-row items-center justify-between gap-2 shadow-md">
              <div className="flex items-center gap-2 font-mono">
                <ShieldAlert className="w-4 h-4 text-red-200 animate-bounce shrink-0" />
                <span>
                  <strong>Your 1-Day Free Trial has expired!</strong> Workspace features are locked. Secure a Subscription Plan via Direct UPI Scan & Pay to resume campaign scheduling.
                </span>
              </div>
              <button 
                onClick={() => setActiveTab('billing')}
                className="px-4 py-1.5 bg-white text-red-700 hover:bg-slate-50 font-bold rounded-xl font-sans text-xs shadow-md shadow-red-950/25 transition cursor-pointer animate-pulse"
              >
                Upgrade & Reactivate Workspace
              </button>
            </div>
          )
        )
      )}
      
      {/* Top Header bar */}
      <header className="sticky top-0 z-40 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-2.5 sm:py-4 h-14 sm:h-16 flex items-center justify-between gap-2 max-w-full">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="w-7 h-7 sm:w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold font-display text-sm sm:text-base shadow-sm shrink-0">
            SP
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-display font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-1 sm:gap-1.5 truncate">
              SalesPilot <span className="text-[9px] sm:text-[10px] font-mono font-medium px-1 py-0.2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded">v1.0</span>
            </h1>
            <p className="text-[10px] text-slate-500 font-mono hidden sm:block truncate">AI-Powered Sales Pipeline Engine</p>
          </div>
        </div>

        {/* Search, Notifications, Dark Mode, Profile Dropdowns */}
        <div className="flex items-center gap-1.5 sm:gap-3 text-xs shrink-0">
          {/* Instant Search Bar */}
          <div className="relative hidden lg:block w-72">
            <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </div>
            <input 
              type="text"
              placeholder="Search leads, campaigns..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowSearch(true);
              }}
              onFocus={() => setShowSearch(true)}
              className="w-full pl-9 pr-8 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-900 dark:text-white"
            />
            {searchQuery && (
              <button 
                onClick={() => { setSearchQuery(''); setShowSearch(false); }}
                className="absolute inset-y-0 right-2 flex items-center text-slate-400 hover:text-slate-600 font-mono text-[10px] uppercase font-bold"
              >
                Clear
              </button>
            )}

            {/* Instant Search Dropdown Popover */}
            {showSearch && searchQuery && (
              <div className="absolute top-10 left-0 right-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl p-3 z-50 max-h-64 overflow-y-auto space-y-3">
                {/* Match Leads */}
                <div>
                  <div className="text-[9px] font-mono font-bold text-slate-400 uppercase tracking-wider mb-1.5">Leads matched</div>
                  {leads.filter(l => l.fullName.toLowerCase().includes(searchQuery.toLowerCase()) || l.companyName.toLowerCase().includes(searchQuery.toLowerCase())).length > 0 ? (
                    leads.filter(l => l.fullName.toLowerCase().includes(searchQuery.toLowerCase()) || l.companyName.toLowerCase().includes(searchQuery.toLowerCase())).slice(0, 3).map(l => (
                      <button 
                        key={l.id}
                        onClick={() => {
                          setActiveTab('leads');
                          setShowSearch(false);
                          setSearchQuery('');
                        }}
                        className="w-full text-left p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 rounded flex items-center justify-between text-xs transition"
                      >
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{l.fullName}</span>
                        <span className="text-[10px] text-slate-500 font-mono">{l.companyName}</span>
                      </button>
                    ))
                  ) : (
                    <div className="text-[10px] text-slate-400 font-mono pl-1">No leads found</div>
                  )}
                </div>

                {/* Match Campaigns */}
                <div>
                  <div className="text-[9px] font-mono font-bold text-slate-400 uppercase tracking-wider mb-1.5">Campaigns matched</div>
                  {campaigns.filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase())).length > 0 ? (
                    campaigns.filter(c => c.name.toLowerCase().includes(searchQuery.toLowerCase())).slice(0, 3).map(c => (
                      <button 
                        key={c.id}
                        onClick={() => {
                          setActiveTab('campaigns');
                          setShowSearch(false);
                          setSearchQuery('');
                        }}
                        className="w-full text-left p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 rounded flex items-center justify-between text-xs transition"
                      >
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</span>
                        <span className="text-[10px] text-slate-500 font-mono">{c.channels.join(', ')}</span>
                      </button>
                    ))
                  ) : (
                    <div className="text-[10px] text-slate-400 font-mono pl-1">No campaigns found</div>
                  )}
                </div>
              </div>
            )}
            
            {showSearch && !searchQuery && (
              <div 
                className="fixed inset-0 z-40" 
                onClick={() => setShowSearch(false)}
              />
            )}
          </div>

          {/* Help & Product Tour Hub button */}
          <button 
            onClick={() => setShowHelpCenter(true)}
            className="flex items-center gap-1 px-2 sm:px-3 py-1.5 bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/10 hover:bg-blue-600/25 rounded-lg font-bold text-[10px] sm:text-[11px] transition cursor-pointer shrink-0"
            title="Launch Interactive Product Tour & Support Help Desk"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span className="hidden md:inline">Help & Tour</span>
          </button>

          {/* System Status Page Button */}
          <button 
            onClick={() => setShowStatusModal(true)}
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 rounded-lg font-bold text-[11px] transition cursor-pointer"
            title="View Live Operational Status"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-500" />
            <span>Status</span>
          </button>

          {/* Enterprise Production Certificate Button */}
          <button 
            onClick={() => setShowReportModal(true)}
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 hover:bg-purple-500/20 rounded-lg font-bold text-[11px] transition cursor-pointer"
            title="View Enterprise Audit Certificate"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-purple-500" />
            <span>Audit Cert</span>
          </button>

          {/* AI Assistant Button */}
          <button 
            onClick={() => setRightPanelOpen(!rightPanelOpen)}
            className={`p-1.5 sm:p-2 border rounded-lg transition cursor-pointer relative shrink-0 ${rightPanelOpen ? 'bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border-purple-300' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'}`}
            title="Toggle Ask SalesPilot AI Strategist Panel"
          >
            <Bot className="w-4 h-4 animate-bounce" />
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-purple-500 rounded-full" />
          </button>

          {/* Dark/Light Theme Toggle */}
          <button 
            onClick={() => setIsDarkMode(!isDarkMode)}
            className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition cursor-pointer shrink-0"
            title="Toggle Visual Theme"
          >
            {isDarkMode ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>

          {/* Notifications Bell Control */}
          <div className="relative shrink-0">
            <button 
              onClick={() => {
                setShowNotifications(!showNotifications);
                setShowProfileDropdown(false);
                setShowActivities(false);
              }}
              className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition cursor-pointer relative"
              title="View system notices"
            >
              <Bell className="w-4 h-4" />
              {notifications.filter(n => !n.isRead).length > 0 && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 sm:w-4 sm:h-4 bg-rose-500 text-white font-bold font-mono text-[8px] sm:text-[9px] rounded-full flex items-center justify-center animate-bounce">
                  {notifications.filter(n => !n.isRead).length}
                </span>
              )}
            </button>

            {showNotifications && (
              <>
                <div className="fixed inset-0 z-45" onClick={() => setShowNotifications(false)} />
                <div className="fixed sm:absolute right-2 sm:right-0 top-14 sm:top-10 w-[calc(100vw-1rem)] sm:w-80 max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-4 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-blue-500" /> Active Alerts
                    </span>
                    <button 
                      onClick={async () => {
                        const token = sessionStorage.getItem('salespilot_token');
                        const workspaceId = sessionStorage.getItem('salespilot_workspace_id');
                        const headers: Record<string, string> = {};
                        if (token) headers['Authorization'] = `Bearer ${token}`;
                        if (workspaceId) headers['x-organization-id'] = workspaceId;
                        
                        await fetch('/api/v1/notifications/read-all', { method: 'POST', headers }).catch(() => null);
                        setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
                      }}
                      className="text-[9px] font-mono text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Read All
                    </button>
                  </div>
                  <div className="space-y-2.5 max-h-60 overflow-y-auto scrollbar-none">
                    {notifications.slice(0, 10).map(n => (
                      <div 
                        key={n.id}
                        onClick={async () => {
                          const token = sessionStorage.getItem('salespilot_token');
                          const workspaceId = sessionStorage.getItem('salespilot_workspace_id');
                          const headers: Record<string, string> = {};
                          if (token) headers['Authorization'] = `Bearer ${token}`;
                          if (workspaceId) headers['x-organization-id'] = workspaceId;
                          
                          await fetch(`/api/v1/notifications/${n.id}/read`, { method: 'POST', headers }).catch(() => null);
                          setNotifications(prev => prev.map(item => item.id === n.id ? { ...item, isRead: true } : item));
                          setShowNotifications(false);
                          
                          // Handle deep linking based on type
                          if (n.entityId && n.entityType) {
                            if (n.entityType === 'LEAD') {
                              setActiveTab('leads');
                            } else if (n.entityType === 'DEAL') {
                              setActiveTab('pipeline');
                            } else if (n.entityType === 'MEETING') {
                              setActiveTab('scheduler');
                            } else if (n.entityType === 'FOLLOW_UP') {
                              setActiveTab('leads');
                            } else if (n.entityType === 'CALL') {
                              setActiveTab('voice-calling');
                            }
                          } else {
                            setActiveTab('notifications-inbox');
                          }
                        }}
                        className={`p-2 rounded-lg text-xs leading-normal transition cursor-pointer ${n.isRead ? 'bg-slate-50/50 dark:bg-slate-800/20 text-slate-500' : 'bg-blue-50/40 dark:bg-blue-950/20 border-l-2 border-blue-500 text-slate-800 dark:text-slate-100'}`}
                      >
                        <div className="font-bold text-[10px] text-slate-900 dark:text-white mb-0.5">{n.title}</div>
                        <div>{n.message}</div>
                        <div className="text-[9px] text-slate-400 font-mono mt-1 flex items-center gap-1 justify-between">
                          <span className="flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" /> {new Date(n.createdAt).toLocaleTimeString()}
                          </span>
                          <span className="px-1 bg-slate-100 dark:bg-slate-800 rounded font-bold uppercase text-[8px]">
                            {n.priority}
                          </span>
                        </div>
                      </div>
                    ))}
                    {notifications.length === 0 && (
                      <div className="p-4 text-center text-[10px] font-mono text-slate-400">
                        No active notices.
                      </div>
                    )}
                  </div>
                  <div className="border-t border-slate-100 dark:border-slate-800 pt-2 text-center">
                    <button
                      onClick={() => {
                        setActiveTab('notifications-inbox');
                        setShowNotifications(false);
                      }}
                      className="w-full text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Open Notification Control Inbox
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Recent Activities Drawer Trigger */}
          <div className="relative shrink-0">
            <button 
              onClick={() => {
                setShowActivities(!showActivities);
                setShowNotifications(false);
                setShowProfileDropdown(false);
              }}
              className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition cursor-pointer"
              title="Recent Activities telemetry"
            >
              <Activity className="w-4 h-4 text-blue-500 animate-pulse" />
            </button>

            {showActivities && (
              <>
                <div className="fixed inset-0 z-45" onClick={() => setShowActivities(false)} />
                <div className="fixed sm:absolute right-2 sm:right-0 top-14 sm:top-10 w-[calc(100vw-1rem)] sm:w-80 max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-4 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-blue-500" /> Recent Activities
                    </span>
                    <button 
                      onClick={() => setActivities([{ id: 'act-0', text: 'Telemetry logs reset.', time: 'Just now', icon: 'Clock', color: 'text-slate-500' }])}
                      className="text-[9px] font-mono text-slate-400 hover:text-slate-600"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="space-y-3 max-h-60 overflow-y-auto scrollbar-none pl-1">
                    {activities.map((act, idx) => (
                      <div key={act.id ? `${act.id}-${idx}` : `act-${idx}`} className="relative pl-5 before:absolute before:left-1.5 before:top-2 before:bottom-0 before:w-[1px] before:bg-slate-200 dark:before:bg-slate-800">
                        <span className={`absolute left-0 top-1 w-3.5 h-3.5 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                        </span>
                        <div className="text-xs text-slate-700 dark:text-slate-200 font-medium leading-normal">{act.text}</div>
                        <div className="text-[9px] text-slate-400 font-mono">{act.time}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* User Profile Dropdown */}
          <div className="relative shrink-0">
            <button 
              onClick={() => {
                setShowProfileDropdown(!showProfileDropdown);
                setShowNotifications(false);
                setShowActivities(false);
              }}
              className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-3 border-l border-slate-200 dark:border-slate-800 shrink-0 text-left"
            >
              {user?.avatarUrl ? (
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full overflow-hidden border border-slate-200 dark:border-slate-800 shrink-0">
                  <img src={user.avatarUrl} alt={user.fullName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                </div>
              ) : (
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 flex items-center justify-center font-bold text-[10px] sm:text-xs text-blue-700 dark:text-blue-300 shrink-0">
                  {user?.fullName ? user.fullName.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase() : 'SP'}
                </div>
              )}
              <div className="hidden md:block">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1 uppercase text-[10px]">
                  {user?.role}
                </div>
                <div className="text-[9px] text-slate-400 font-mono">
                  {user?.fullName}
                </div>
              </div>
            </button>

            {showProfileDropdown && (
              <>
                <div className="fixed inset-0 z-45" onClick={() => setShowProfileDropdown(false)} />
                <div className="fixed sm:absolute right-2 sm:right-0 top-14 sm:top-10 w-[calc(100vw-1rem)] sm:w-56 max-w-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-4 z-50 space-y-3">
                  <div className="border-b border-slate-100 dark:border-slate-800 pb-2 text-left space-y-1">
                    <div className="font-bold text-xs text-slate-900 dark:text-slate-100">{user?.fullName}</div>
                    <div className="text-[10px] text-slate-400 font-mono truncate">{user?.companyName || user?.email}</div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold">{user?.tier} Plan</span>
                      <span className="text-[9px] font-mono font-semibold px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded border border-slate-200 dark:border-slate-700 uppercase">
                        {user?.role}
                      </span>
                    </div>
                  </div>

                  <div className="pt-1 flex justify-between items-center">
                    <button 
                      onClick={() => logout()}
                      className="w-full py-1.5 bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/20 dark:hover:bg-red-900/30 font-bold text-[10px] rounded-lg flex items-center justify-center gap-1 cursor-pointer transition"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Sign Out Session
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Mobile menu trigger */}
          <button 
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-1.5 sm:p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg ml-0.5 cursor-pointer shrink-0"
            title="Open navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Role-Based Workspace Access Status Alerts */}
      {user?.role === 'VIEWER' && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/40 px-3 sm:px-6 py-2 text-[10px] sm:text-[11px] text-amber-800 dark:text-amber-300 flex items-start sm:items-center gap-2 font-mono">
          <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
          <span><strong>Read-Only Access:</strong> Viewer mode is active. You can monitor pipeline statistics and sequences, but all state-changing actions are disabled.</span>
        </div>
      )}
      {user?.role === 'SALES' && (
        <div className="bg-blue-50 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900/40 px-3 sm:px-6 py-2 text-[10px] sm:text-[11px] text-blue-800 dark:text-blue-300 flex items-start sm:items-center gap-2 font-mono">
          <ShieldAlert className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
          <span><strong>Sales Outbound Access:</strong> You can manage leads, campaigns, book demos, and move deal stages. Billing and Master Settings remain restricted to Admins.</span>
        </div>
      )}
      {user?.role === 'MANAGER' && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900/40 px-3 sm:px-6 py-2 text-[10px] sm:text-[11px] text-emerald-800 dark:text-emerald-300 flex items-start sm:items-center gap-2 font-mono">
          <ShieldAlert className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
          <span><strong>Manager Access:</strong> Full workspace sequence, campaign, scheduler, and pipeline boards active. Master integration settings and Billing plans are read-only.</span>
        </div>
      )}
      {user?.role === 'CLIENT' && (
        <div className="bg-indigo-50 dark:bg-indigo-950/30 border-b border-indigo-200 dark:border-indigo-900/40 px-3 sm:px-6 py-2 text-[10px] sm:text-[11px] text-indigo-800 dark:text-indigo-300 flex items-start sm:items-center gap-2 font-mono">
          <ShieldAlert className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
          <span><strong>Client Workspace Access:</strong> Standard client feature suite active. Manage your workspace leads, campaigns, CRM pipeline, Gmail/Calendar integrations, and billing.</span>
        </div>
      )}
      {user?.role === 'SUPER_ADMIN' && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-900/40 px-3 sm:px-6 py-2 text-[10px] sm:text-[11px] text-rose-800 dark:text-rose-300 flex items-start sm:items-center gap-2 font-mono">
          <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
          <span><strong>Super Admin System Access:</strong> Real-time multitenant command center loaded. Execute root parameter adjustments, refund transactions, edit model weights, and override feature flags.</span>
        </div>
      )}

      {/* Main Container Layout */}
      <div className="flex-1 flex flex-col md:flex-row relative min-w-0 max-w-full">
        
        {/* Mobile Navigation Drawer Backdrop & Panel */}
        {mobileMenuOpen && (
          <div 
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-50 md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div 
              className="w-72 max-w-[85vw] h-full bg-slate-950 border-r border-slate-800 p-4 flex flex-col justify-between shadow-2xl animate-slide-right overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold font-display text-sm shadow-sm">
                      SP
                    </div>
                    <span className="font-display font-bold text-white text-sm">SalesPilot Menu</span>
                  </div>
                  <button 
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-900 transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-1">
                  <span className="block text-[10px] font-mono text-slate-500 uppercase tracking-widest px-3 mb-2">
                    Navigation Panel
                  </span>
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 rounded-lg text-xs flex items-center justify-between transition-all ${
                          isActive 
                            ? 'bg-blue-600/15 text-blue-400 font-medium border border-blue-500/20' 
                            : 'text-slate-400 hover:bg-slate-900/60 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-400' : 'text-slate-500'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge !== undefined && item.badge > 0 && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 bg-slate-900 border border-slate-800 text-slate-300 rounded-full">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Drawer Footer summary */}
              <div className="space-y-3 pt-3 border-t border-slate-800 mt-6">
                <div className="bg-slate-900/60 rounded-lg p-3 space-y-1 border border-slate-800/50">
                  <div className="text-[10px] uppercase font-semibold text-slate-400">Pipeline Value</div>
                  <div className="text-sm font-bold text-white font-mono">
                    ₹{deals.reduce((sum, d) => d.stage !== 'CLOSED_LOST' ? sum + d.valueInr : sum, 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <button 
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full py-2 bg-red-950/20 hover:bg-red-900/30 text-red-400 border border-red-900/30 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Left Sidebar Navigation (Desktop) */}
        <aside 
          style={{ width: sidebarCollapsed ? '64px' : `${sidebarWidth}px` }}
          className="hidden md:flex sticky top-[64px] bottom-0 left-0 bg-slate-950 border-r border-slate-800 p-4 flex-col justify-between z-30 transition-all duration-300 shrink-0 h-[calc(100vh-64px)] overflow-y-auto scrollbar-none"
        >
          {/* Resizing handlebar */}
          {!sidebarCollapsed && (
            <div 
              onMouseDown={() => setIsResizingSidebar(true)} 
              className="absolute right-0 top-0 bottom-0 w-1 bg-slate-800/20 hover:bg-blue-500 cursor-col-resize transition z-50"
            />
          )}

          <div className="space-y-1.5 overflow-y-auto scrollbar-none flex-1">
            <span className="block text-[10px] font-mono text-slate-500 uppercase tracking-widest px-3 mb-2 mt-2">
              {sidebarCollapsed ? 'NAV' : 'Navigation Panel'}
            </span>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  title={item.label}
                  className={`w-full text-left px-3 py-2.5 rounded-md text-xs flex items-center justify-between transition-all ${
                    isActive 
                      ? 'bg-blue-600/10 text-blue-400 font-medium border border-blue-500/20' 
                      : 'text-slate-400 hover:bg-slate-900/50 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-400' : 'text-slate-500'}`} />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && item.badge !== undefined && item.badge > 0 && (
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 bg-slate-900 border border-slate-800 text-slate-300 rounded-full">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Sidebar collapse button and workspace summary */}
          <div className="space-y-3 pt-3 border-t border-slate-800 mt-auto">
            {!sidebarCollapsed && (
              <div className="bg-slate-900/50 rounded-lg p-3 space-y-1.5 border border-slate-800/50">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Pipeline Value</div>
                <div className="text-sm font-bold text-white font-mono">
                  ₹{deals.reduce((sum, d) => d.stage !== 'CLOSED_LOST' ? sum + d.valueInr : sum, 0).toLocaleString('en-IN')}
                </div>
                <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 rounded-full" style={{ width: '75%' }}></div>
                </div>
              </div>
            )}

            {/* Sidebar toggle */}
            <button 
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="w-full py-2 bg-slate-900/40 hover:bg-slate-900 border-t border-slate-800/80 text-slate-400 hover:text-white flex items-center justify-center gap-2 cursor-pointer transition text-[10px] font-mono uppercase tracking-wider rounded-md"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="w-4 h-4 text-blue-500" />
              ) : (
                <div className="flex items-center gap-1.5">
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Collapse bar</span>
                </div>
              )}
            </button>
          </div>
        </aside>

        {/* Primary Content View Stage */}
        <main className="flex-1 p-3.5 sm:p-6 md:p-8 overflow-y-auto max-w-7xl w-full min-w-0 overflow-x-hidden">
          <ErrorBoundary>
          {initError && (
            <div
              role="alert"
              className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
            >
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="break-words">{initError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={initRetrying}
                  onClick={() => loadDashboardData({ force: true, isRetry: true })}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-semibold transition cursor-pointer"
                >
                  {initRetrying ? 'Retrying...' : 'Retry'}
                </button>
                <button
                  type="button"
                  onClick={() => setInitError(null)}
                  className="p-1.5 rounded-lg hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 transition cursor-pointer"
                  aria-label="Dismiss warning"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {!isSubscriber && activeTab !== 'billing' ? (
            <ExpiredSubscriptionScreen 
              user={user} 
              onRenew={() => setActiveTab('billing')} 
              onLogout={logout} 
            />
          ) : (
            <>
          {activeTab === 'dashboard' && (
            <DashboardView 
              leads={leads} 
              campaigns={campaigns} 
              deals={deals} 
              appointments={appointments} 
              setActiveTab={setActiveTab} 
              user={user}
              onReopenOnboarding={() => setShowOnboarding(true)}
            />
          )}

          {activeTab === 'leads' && (
            <LeadsView 
              leads={leads} 
              setLeads={setLeads}
              campaigns={campaigns}
              onAddLead={handleAddLead} 
              onEnrichLead={handleEnrichLead} 
              onBookMeeting={handleBookMeeting} 
              workspaceId={workspaceId}
              authReady={authReady}
            />
          )}

          {activeTab === 'campaigns' && (
            checkIntegration('gmail') ? (
              <CampaignsView 
                campaigns={campaigns} 
                onAddCampaign={handleAddCampaign} 
                onGenerateAISequence={handleGenerateAISequence}
                onDeleteCampaign={handleDeleteCampaign}
              />
            ) : (
              <RestrictedViewPlaceholder 
                title="Gmail Integration" 
                description="Campaign orchestration, automatic sequence sending, and automated sequence drips require an active Gmail connection." 
                icon={Send} 
                onResumeSetup={() => setShowOnboarding(true)} 
              />
            )
          )}

          {activeTab === 'automation' && (
            <AutomationView />
          )}

          {activeTab === 'chrome-extension' && (
            <ChromeExtensionView onLeadAdded={(newLead) => setLeads([newLead, ...leads])} />
          )}

          {activeTab === 'outreach' && (
            checkIntegration('gmail') ? (
              <OutreachView
                initialCampaigns={campaigns}
                onCampaignDeleted={(deletedId) => setCampaigns(prev => prev.filter(c => c.id !== deletedId))}
              />
            ) : (
              <RestrictedViewPlaceholder 
                title="Gmail Connection" 
                description="Sending personalized cold emails, answering lead threads, and checking inbox delivery require a connected Gmail account." 
                icon={Send} 
                onResumeSetup={() => setShowOnboarding(true)} 
              />
            )
          )}

          {activeTab === 'notifications-inbox' && (
            <NotificationsView 
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'pipeline' && (
            <PipelineView 
              deals={deals} 
              onUpdateDealStage={handleUpdateDealStage} 
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'scheduler' && (
            checkIntegration('calendar') ? (
              <SchedulerView 
                appointments={appointments} 
                leads={leads}
                setAppointments={setAppointments}
                setLeads={setLeads}
                setDeals={setDeals}
                setActiveTab={setActiveTab} 
              />
            ) : (
              <RestrictedViewPlaceholder 
                title="Google Calendar Connection" 
                description="Scheduling lead follow-ups, managing prospect bookings, and syncing real-time calendars require a Google Calendar connection." 
                icon={Calendar} 
                onResumeSetup={() => setShowOnboarding(true)} 
              />
            )
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView 
              leads={leads}
              campaigns={campaigns}
              deals={deals}
              appointments={appointments}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView />
          )}
          
          {activeTab === 'openai-suite' && (
            checkIntegration('ai') ? (
              <OpenAiSuiteView />
            ) : (
              <RestrictedViewPlaceholder 
                title="AI Service Connection" 
                description="AI lead enrichment, research tools, personalized email writing, and AI-assisted campaigns require a connected OpenAI or Gemini API key." 
                icon={Sparkles} 
                onResumeSetup={() => setShowOnboarding(true)} 
              />
            )
          )}

          {activeTab === 'ai-agents' && (
            checkIntegration('ai') ? (
              <AiAgentsView />
            ) : (
              <RestrictedViewPlaceholder 
                title="AI SDR Agent Provider" 
                description="Hiring or starting autonomous SDR agents like Astra or Vesper requires connecting an OpenAI or Gemini API key." 
                icon={Bot} 
                onResumeSetup={() => setShowOnboarding(true)} 
              />
            )
          )}

          {activeTab === 'voice-calling' && (
            <VoiceCallingView 
              leads={leads}
              setLeads={setLeads}
              appointments={appointments}
              setAppointments={setAppointments}
              deals={deals}
              setDeals={setDeals}
            />
          )}

          {activeTab === 'mobile-app' && (
            <MobileHubView 
              leads={leads}
              setLeads={setLeads}
              appointments={appointments}
              setAppointments={setAppointments}
              deals={deals}
              setDeals={setDeals}
            />
          )}

          {activeTab === 'client-portal' && (
            <ClientPortalView 
              leads={leads}
              campaigns={campaigns}
              appointments={appointments}
              user={user}
            />
          )}

          {activeTab === 'super-admin' && (
            <SuperAdminView 
              leads={leads}
              campaigns={campaigns}
              appointments={appointments}
              user={user}
            />
          )}

          {activeTab === 'white-label' && (
            <WhiteLabelView />
          )}

          {activeTab === 'enterprise-security' && (
            <EnterpriseSecurityView />
          )}

          {activeTab === 'revenue-intelligence' && (
            <RevenueIntelligenceView />
          )}

          {activeTab === 'marketplace' && (
            <MarketplaceView />
          )}

          {activeTab === 'compliance' && (
            <ComplianceView />
          )}

          {activeTab === 'beta-program' && (
            <BetaProgramView 
              user={user}
              leads={leads}
              setLeads={setLeads}
              campaigns={campaigns}
              setCampaigns={setCampaigns}
              deals={deals}
              setDeals={setDeals}
              onSelectTab={setActiveTab}
              onShowOnboarding={() => setShowOnboarding(true)}
            />
          )}

          {activeTab === 'launch-center' && (
            <LaunchCenterView />
          )}

          {activeTab === 'ai-memory' && (
            <AiMemoryManagerView />
          )}

          {activeTab === 'hyperscale' && (
            <HyperscaleInfraView />
          )}

          {activeTab === 'global-launch' && (
            <GlobalLaunchHub 
              onOpenStatusPage={() => setShowStatusModal(true)}
              onOpenLegalPrivacy={() => setShowLegalModal(true)}
            />
          )}

          {activeTab === 'workspace' && (
            <WorkspaceView 
              user={user} 
              leads={leads}
              deals={deals}
              onRefreshUser={async () => {
                // Trigger profile refresh if needed
                console.log('Refreshing user context in Workspace Hub');
              }}
            />
          )}

          {activeTab === 'billing' && (
            checkIntegration('cashfree') ? (
              <BillingView 
                user={user} 
                onUpdateTier={handleUpdateTier} 
              />
            ) : (
              <RestrictedViewPlaceholder 
                title="Cashfree Setup" 
                description="SaaS billing management, checkout forms, custom invoices, and recurring subscription setup require an active Cashfree integration." 
                icon={CreditCard} 
                onResumeSetup={() => setShowOnboarding(true)} 
              />
            )
          )}

          {activeTab === 'integrations' && (
            <IntegrationsView 
              credentials={integrations} 
              onSaveCredentials={handleSaveCredentials} 
              onReopenOnboarding={() => setShowOnboarding(true)}
            />
          )}

          {activeTab === 'developer-portal' && (
            <DeveloperPortalView />
          )}

          {activeTab === 'work-done' && (
            <WorkDoneView />
          )}
          </>
          )}
          </ErrorBoundary>
        </main>

        {/* Right AI Panel (Ask SalesPilot / Strategist Chat) */}
        {rightPanelOpen && (
          <aside 
            style={{ width: `${rightPanelWidth}px` }}
            className="hidden xl:flex flex-col bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shrink-0 h-[calc(100vh-64px)] sticky top-[64px] right-0 z-25 relative overflow-hidden"
          >
            {/* Resizing handlebar */}
            <div 
              onMouseDown={() => setIsResizingRightPanel(true)} 
              className="absolute left-0 top-0 bottom-0 w-1 bg-slate-200 dark:bg-slate-800 hover:bg-purple-500 cursor-col-resize transition z-50"
            />

            {/* AI Panel Header */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-purple-600 dark:text-purple-400 animate-pulse" />
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase font-mono tracking-wider">Ask SalesPilot</h3>
                  <div className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span className="text-[9px] text-slate-400 font-mono">Gemini Outbound AI active</span>
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setRightPanelOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition"
                title="Hide right panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Scrollable Panel Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin">
              
              {/* Dynamic Chat Dialog */}
              <div className="space-y-3">
                {aiChatMessages.map((msg) => (
                  <div 
                    key={msg.id} 
                    className={`p-3 rounded-xl text-xs space-y-1 max-w-[90%] transition-all ${
                      msg.sender === 'user' 
                        ? 'bg-blue-600 text-white ml-auto rounded-tr-none' 
                        : 'bg-slate-100 dark:bg-slate-850 text-slate-800 dark:text-slate-200 mr-auto rounded-tl-none border border-slate-200/40 dark:border-slate-800'
                    }`}
                  >
                    <p className="leading-relaxed whitespace-pre-line">{msg.text}</p>
                    <span className="block text-[8px] opacity-70 text-right font-mono">{msg.time}</span>
                  </div>
                ))}

                {isAiResponding && (
                  <div className="p-3 bg-slate-50 dark:bg-slate-850 text-slate-400 rounded-xl rounded-tl-none mr-auto text-xs flex items-center gap-2 max-w-[80%]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-500" />
                    <span className="font-mono">Strategizing outbound payload...</span>
                  </div>
                )}
              </div>

              {/* Dynamic Suggested Actions */}
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-850 pt-3">
                <span className="block text-[9px] font-mono text-slate-400 uppercase tracking-wider font-bold">Suggested AI actions</span>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'Generate Leads', query: 'Generate active high-intent marketing leads in Pune.' },
                    { label: 'Research Company', query: 'Conduct full background research on Apex Tech Solutions India.' },
                    { label: 'Write Cold Email', query: 'Write a hyper-personalized email series introducing growth scaling services.' },
                    { label: 'Analyze CRM Pipeline', query: 'Review my CRM pipeline and identify risk categories.' }
                  ].map((act, i) => (
                    <button
                      key={i}
                      onClick={async () => {
                        const userMsgId = `um-${Date.now()}`;
                        const botMsgId = `bm-${Date.now()}`;
                        setAiChatMessages(prev => [
                          ...prev, 
                          { id: userMsgId, sender: 'user', text: act.query, time: 'Just now' }
                        ]);
                        setIsAiResponding(true);
                        try {
                          const res = await fetch('/api/v1/ai/ask-insights', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ 
                              query: act.query, 
                              leadsCount: leads.length, 
                              campaignsCount: campaigns.length, 
                              dealsValue: deals.reduce((sum, d) => d.stage !== 'CLOSED_LOST' ? sum + d.valueInr : sum, 0) 
                            })
                          });
                          const data = await res.json();
                          if (res.ok && data.answer) {
                            setAiChatMessages(prev => [
                              ...prev, 
                              { id: botMsgId, sender: 'bot', text: data.answer, time: 'Just now' }
                            ]);
                          } else {
                            setAiChatMessages(prev => [
                              ...prev, 
                              { id: botMsgId, sender: 'bot', text: `Error contacting AI: ${data.error || 'Server error occurred.'}`, time: 'Just now' }
                            ]);
                          }
                        } catch (e: any) {
                          setAiChatMessages(prev => [
                            ...prev, 
                            { id: botMsgId, sender: 'bot', text: `Error contacting AI: ${e.message || String(e)}`, time: 'Just now' }
                          ]);
                        } finally {
                          setIsAiResponding(false);
                        }
                      }}
                      className="p-2 bg-slate-50 hover:bg-slate-100 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-[10px] font-mono border border-slate-200/50 dark:border-slate-800 transition text-left shrink-0 cursor-pointer"
                    >
                      {act.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Prompt History list */}
              <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-850 pt-3">
                <span className="block text-[9px] font-mono text-slate-400 uppercase tracking-wider font-bold">Prompt History</span>
                <div className="space-y-1.5">
                  {promptHistory.map((h, idx) => (
                    <button
                      key={idx}
                      onClick={() => setAiChatQuery(h)}
                      className="w-full text-left p-1.5 hover:bg-slate-50 dark:hover:bg-slate-850 rounded text-[10px] text-slate-500 truncate font-mono"
                    >
                      ⚡ {h}
                    </button>
                  ))}
                </div>
              </div>

            </div>

            {/* AI Panel Chat input */}
            <form 
              onSubmit={async (e) => {
                e.preventDefault();
                if (!aiChatQuery.trim()) return;
                const queryStr = aiChatQuery;
                setAiChatQuery('');
                
                const userMsgId = `um-${Date.now()}`;
                const botMsgId = `bm-${Date.now()}`;

                setAiChatMessages(prev => [...prev, { id: userMsgId, sender: 'user', text: queryStr, time: 'Just now' }]);
                setIsAiResponding(true);

                 try {
                  const res = await fetch('/api/v1/ai/ask-insights', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ 
                      query: queryStr, 
                      leadsCount: leads.length, 
                      campaignsCount: campaigns.length, 
                      dealsValue: deals.reduce((sum, d) => d.stage !== 'CLOSED_LOST' ? sum + d.valueInr : sum, 0) 
                    })
                  });
                  const data = await res.json();
                  if (res.ok && data.answer) {
                    setAiChatMessages(prev => [...prev, { id: botMsgId, sender: 'bot', text: data.answer, time: 'Just now' }]);
                  } else {
                    setAiChatMessages(prev => [...prev, { id: botMsgId, sender: 'bot', text: `Error contacting AI: ${data.error || 'Server error occurred.'}`, time: 'Just now' }]);
                  }
                } catch (err: any) {
                  setAiChatMessages(prev => [...prev, { id: botMsgId, sender: 'bot', text: `Error contacting AI: ${err.message || String(err)}`, time: 'Just now' }]);
                } finally {
                  setIsAiResponding(false);
                }
              }}
              className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 flex gap-2"
            >
              <input 
                type="text"
                placeholder="Ask SalesPilot..."
                value={aiChatQuery}
                onChange={(e) => setAiChatQuery(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-purple-500"
              />
              <button 
                type="submit"
                disabled={isAiResponding}
                className="p-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-lg transition"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </aside>
        )}

      </div>

      {showOnboarding && (
        <div className="fixed inset-0 z-50 bg-slate-950 overflow-y-auto">
          <div className="absolute top-4 right-4 z-50">
            <button
              onClick={() => setShowOnboarding(false)}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white rounded-xl border border-slate-800 text-xs font-semibold shadow-md active:scale-95 transition-all cursor-pointer"
            >
              Exit Wizard
            </button>
          </div>
          <OnboardingWizard
            user={user}
            onComplete={(orgData) => {
              user.companyName = orgData.companyName;
              user.industry = orgData.industry;
              setShowOnboarding(false);
              // Force state update to trigger re-render
              setLeads([...leads]);
            }}
          />
        </div>
      )}

      {showHelpCenter && (
        <LaunchHelpCenter 
          isOpen={showHelpCenter} 
          onClose={() => setShowHelpCenter(false)} 
          user={user} 
          leads={leads}
          setLeads={setLeads}
          campaigns={campaigns}
          setCampaigns={setCampaigns}
          deals={deals}
          setDeals={setDeals}
          onSelectTab={(tabId) => setActiveTab(tabId)}
          onShowOnboarding={() => setShowOnboarding(true)}
          onTriggerToast={(msg) => alert(msg)}
        />
      )}
      <AiSalesCopilotWidget 
        leads={leads}
        deals={deals}
        appointments={appointments}
        campaigns={campaigns}
        activeTab={activeTab}
        onNavigateTab={(tab) => setActiveTab(tab)}
      />
      <OfflineBanner />
      <EnvDiagnosticBanner />
      <PublicStatusPageModal 
        isOpen={showStatusModal} 
        onClose={() => setShowStatusModal(false)} 
      />
      <LegalPrivacyModal 
        isOpen={showLegalModal} 
        onClose={() => setShowLegalModal(false)} 
      />
      <GlobalProductionReportModal 
        isOpen={showReportModal} 
        onClose={() => setShowReportModal(false)} 
      />
    </div>
  );
}
