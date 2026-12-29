import React, { useState, useEffect, useMemo } from 'react';
import { 
  Sparkles, Mail, Linkedin, MessageSquare, Phone, Plus, Trash2, 
  Calendar, Clock, Globe, Shield, RefreshCw, AlertCircle, CheckSquare, Square, 
  Users, Search, X, Filter, Eye, Check, Briefcase, Building2, MapPin, 
  SlidersHorizontal, Bookmark, ChevronDown, ChevronUp, AlertTriangle
} from 'lucide-react';
import { isLeadEligibleForActiveLeads } from '../../lib/leadEmailFilter';
import { 
  OUTREACH_INDUSTRY_CATEGORIES, 
  filterLeadsByTargeting, 
  OutreachTargetingFilters 
} from '../../lib/outreachTargeting';
import { 
  renderPersonalizedCopy, 
  hasUnresolvedRequiredPlaceholders,
  normalizePlaceholders,
  SenderProfileContext
} from '../../lib/outreachPersonalization';
import { 
  SUPPORTED_TIMEZONES, 
  parseLocalDateTimeToUtc, 
  formatUtcToLocal 
} from '../../lib/outreachScheduling';
import { 
  evaluateRecipientMatch, 
  evaluateRecipientBatch, 
  RecipientMatchStatus, 
  RecipientMatchEvaluation 
} from '../../lib/recipientValidation';
import { Lead } from '../../types';
import { useAuth } from '../../authentication/AuthContext';

interface CampaignCreatorProps {
  onSaveCampaign: (campaign: any) => void;
  onCancel: () => void;
}

export function CampaignCreator({ onSaveCampaign, onCancel }: CampaignCreatorProps) {
  const { user, organization } = useAuth();

  // Campaign Core Info
  const [name, setName] = useState('');
  const [dailyLimit, setDailyLimit] = useState(20);
  const [priority, setPriority] = useState('MEDIUM');
  const [channels, setChannels] = useState<string[]>(['email']);

  // Sender Identity Profile State
  const [senderProfile, setSenderProfile] = useState<SenderProfileContext | null>(null);

  useEffect(() => {
    const fetchSender = async () => {
      try {
        const token = localStorage.getItem('salespilot_token') || localStorage.getItem('salespilot_session_token');
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (organization?.id || user?.organizationId) headers['x-organization-id'] = organization?.id || user?.organizationId || '';
        const res = await fetch('/api/v1/outreach/profile', { headers });
        if (res.ok) {
          const data = await res.json();
          if (data?.profile) {
            setSenderProfile({
              senderDisplayName: data.profile.senderDisplayName || user?.fullName || organization?.name || 'Sales Representative',
              senderJobTitle: data.profile.senderJobTitle || 'Sales Representative',
              businessName: data.profile.businessName || organization?.name || user?.companyName || 'SalesPilot',
              website: data.profile.website || '',
              signature: data.profile.signature || '',
              senderEmail: data.profile.senderEmail || user?.email || ''
            });
          }
        }
      } catch {
        // ignore
      }
    };
    fetchSender();
  }, [organization?.id, user]);

  const effectiveSender = useMemo<SenderProfileContext>(() => {
    return senderProfile || {
      senderDisplayName: user?.fullName || organization?.name || 'Sales Representative',
      senderJobTitle: 'Sales Representative',
      businessName: organization?.name || user?.companyName || 'SalesPilot',
      website: '',
      signature: '',
      senderEmail: user?.email || ''
    };
  }, [senderProfile, user, organization]);

  // Scheduling State
  const [scheduleType, setScheduleType] = useState<'IMMEDIATE' | 'SCHEDULED'>('IMMEDIATE');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [scheduleTime, setScheduleTime] = useState('10:00');
  const [timezone, setTimezone] = useState('Asia/Kolkata');

  // Targeting Filters
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>([]);
  const [industrySearch, setIndustrySearch] = useState('');
  const [industryDropdownOpen, setIndustryDropdownOpen] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState<string>('');
  const [selectedCity, setSelectedCity] = useState<string>('');
  const [selectedCompanySizes, setSelectedCompanySizes] = useState<string[]>([]);
  const [hasWebsiteOnly, setHasWebsiteOnly] = useState<boolean>(false);
  const [jobTitleKeyword, setJobTitleKeyword] = useState<string>('');
  const [emailStatusFilter, setEmailStatusFilter] = useState<string[]>([]);
  const [targetingSavedNotice, setTargetingSavedNotice] = useState(false);

  // Database Leads State
  const [availableLeads, setAvailableLeads] = useState<Lead[]>([]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(true);
  const [recipientPreviewOpen, setRecipientPreviewOpen] = useState(false);
  const [recipientSearchQuery, setRecipientSearchQuery] = useState('');

  // Gmail Connection Check
  const [gmailConnected, setGmailConnected] = useState<boolean | null>(null);
  const [checkingGmail, setCheckingGmail] = useState(true);

  // Template Sequence Steps
  const [steps, setSteps] = useState([
    { 
      id: '1', 
      stepNumber: 1, 
      type: 'EMAIL', 
      delayDays: 0, 
      subject: 'Scaling Outbound Pipelines for {{Company}}', 
      bodyTemplate: 'Hi {{FirstName}},\n\nI was reviewing {{Company}} and loved your market focus.\n\nQuick question: Are you open for a brief 5-minute chat regarding automated client acquisition pipelines for {{Company/Industry}}?\n\nBest,\n{{Signature}}' 
    },
    { 
      id: '2', 
      stepNumber: 2, 
      type: 'EMAIL', 
      delayDays: 2, 
      subject: 'Re: Scaling Outbound Pipelines for {{Company}}', 
      bodyTemplate: 'Hi {{FirstName}},\n\nJust bumping this brief note. We helped similar {{Industry}} companies scale warm booked calls by 3x.\n\nWould love to share a 2-minute video overview if interested.\n\nBest,\n{{SenderName}}' 
    },
    { 
      id: '3', 
      stepNumber: 3, 
      type: 'EMAIL', 
      delayDays: 5, 
      subject: 'Case study: 14 Warm Meetings in 7 Days', 
      bodyTemplate: 'Hi {{FirstName}},\n\nThought you might find this relevant—our latest SDR automation generated 14 warm decision-maker meetings in 7 days.\n\nOpen to reviewing the blueprint for {{Company}}?\n\nBest,\n{{SenderName}}' 
    }
  ]);

  // Live Copy Preview State
  const [activePreviewStep, setActivePreviewStep] = useState(1);
  const [previewLeadId, setPreviewLeadId] = useState<string>('sample');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // 1. Fetch Tenant Qualified Leads
  useEffect(() => {
    const fetchLeads = async () => {
      try {
        setLoadingLeads(true);
        const token = localStorage.getItem('salespilot_token') || localStorage.getItem('salespilot_session_token');
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch('/api/v1/leads', { headers });
        const data = await res.json();
        if (data && data.leads) {
          const valid = data.leads.filter((l: any) => {
            if (!isLeadEligibleForActiveLeads(l)) return false;
            const st = (l.status || '').toUpperCase();
            return !['UNSUBSCRIBED', 'SUPPRESSED', 'BOUNCED', 'NOT_INTERESTED', 'CONVERTED', 'ARCHIVED', 'DELETED'].includes(st);
          });
          setAvailableLeads(valid);
          setSelectedLeadIds(valid.map((l: any) => l.id));
        }
      } catch (err) {
        console.error('Failed to fetch leads for campaign:', err);
      } finally {
        setLoadingLeads(false);
      }
    };
    fetchLeads();
  }, []);

  // 2. Check Gmail Integration
  useEffect(() => {
    const checkGmailStatus = async () => {
      try {
        setCheckingGmail(true);
        const token = localStorage.getItem('salespilot_token') || localStorage.getItem('salespilot_session_token');
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch('/api/v1/integrations', { headers });
        if (res.ok) {
          const data = await res.json();
          const gmailInt = (data.integrations || []).find((i: any) => i.id === 'gmail' || i.name === 'Gmail');
          const isConn = !!(gmailInt && (gmailInt.connected || gmailInt.status === 'CONNECTED'));
          setGmailConnected(isConn);
        } else {
          setGmailConnected(true); // Don't block if endpoint unavailable
        }
      } catch {
        setGmailConnected(true);
      } finally {
        setCheckingGmail(false);
      }
    };
    checkGmailStatus();
  }, []);

  // 3. Load Saved Targeting Preset if available
  useEffect(() => {
    try {
      const saved = localStorage.getItem('salespilot_targeting_preset');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.industries)) setSelectedIndustries(parsed.industries);
        if (parsed.country) setSelectedCountry(parsed.country);
        if (parsed.city) setSelectedCity(parsed.city);
        if (Array.isArray(parsed.companySizes)) setSelectedCompanySizes(parsed.companySizes);
        if (parsed.hasWebsite !== undefined) setHasWebsiteOnly(parsed.hasWebsite);
      }
    } catch (e) {
      // ignore
    }
  }, []);

  // 4. Compute Filtered Leads dynamically based on comprehensive targeting
  const currentFilters: OutreachTargetingFilters = useMemo(() => ({
    industries: selectedIndustries,
    countries: selectedCountry ? [selectedCountry] : undefined,
    cities: selectedCity ? [selectedCity] : undefined,
    companySizes: selectedCompanySizes.length > 0 ? selectedCompanySizes : undefined,
    jobTitleKeywords: jobTitleKeyword ? [jobTitleKeyword] : undefined,
    hasWebsite: hasWebsiteOnly ? true : undefined,
    emailStatuses: emailStatusFilter.length > 0 ? emailStatusFilter : undefined
  }), [selectedIndustries, selectedCountry, selectedCity, selectedCompanySizes, jobTitleKeyword, hasWebsiteOnly, emailStatusFilter]);

  const targetedLeads = useMemo(() => {
    return filterLeadsByTargeting(availableLeads, currentFilters);
  }, [availableLeads, currentFilters]);

  // Keep selectedLeadIds synchronized when targeting filters change
  useEffect(() => {
    const validTargetedIds = targetedLeads.map(l => l.id);
    setSelectedLeadIds(validTargetedIds);
  }, [targetedLeads]);

  // Derived unique locations from available leads for filter dropdowns
  const availableCountries = useMemo(() => {
    const set = new Set<string>();
    availableLeads.forEach(l => {
      const c = l.country || l.enrichment?.country;
      if (c && c.trim()) set.add(c.trim());
    });
    return Array.from(set).sort();
  }, [availableLeads]);

  const availableCities = useMemo(() => {
    const set = new Set<string>();
    availableLeads.forEach(l => {
      const c = l.city || (l.enrichment as any)?.city;
      if (c && c.trim()) set.add(c.trim());
    });
    return Array.from(set).sort();
  }, [availableLeads]);

  // Handle Multi-Select Industries
  const toggleIndustry = (industryName: string) => {
    if (selectedIndustries.includes(industryName)) {
      setSelectedIndustries(selectedIndustries.filter(i => i !== industryName));
    } else {
      setSelectedIndustries([...selectedIndustries, industryName]);
    }
  };

  const removeIndustry = (industryName: string) => {
    setSelectedIndustries(selectedIndustries.filter(i => i !== industryName));
  };

  const clearAllFilters = () => {
    setSelectedIndustries([]);
    setSelectedCountry('');
    setSelectedCity('');
    setSelectedCompanySizes([]);
    setHasWebsiteOnly(false);
    setJobTitleKeyword('');
    setEmailStatusFilter([]);
  };

  const saveTargetingPreset = () => {
    try {
      localStorage.setItem('salespilot_targeting_preset', JSON.stringify({
        industries: selectedIndustries,
        country: selectedCountry,
        city: selectedCity,
        companySizes: selectedCompanySizes,
        hasWebsite: hasWebsiteOnly
      }));
      setTargetingSavedNotice(true);
      setTimeout(() => setTargetingSavedNotice(false), 3000);
    } catch (e) {
      console.warn('Failed to save targeting preset:', e);
    }
  };

  const toggleCompanySize = (size: string) => {
    if (selectedCompanySizes.includes(size)) {
      setSelectedCompanySizes(selectedCompanySizes.filter(s => s !== size));
    } else {
      setSelectedCompanySizes([...selectedCompanySizes, size]);
    }
  };

  // Lead Selection
  const toggleSelectAll = () => {
    if (selectedLeadIds.length === targetedLeads.length) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(targetedLeads.map(l => l.id));
    }
  };

  const toggleSelectLead = (id: string) => {
    if (selectedLeadIds.includes(id)) {
      setSelectedLeadIds(selectedLeadIds.filter(i => i !== id));
    } else {
      setSelectedLeadIds([...selectedLeadIds, id]);
    }
  };

  // Recipient Match & Domain Association Evaluation
  const selectedLeadObjects = useMemo(() => {
    return availableLeads.filter(l => selectedLeadIds.includes(l.id));
  }, [availableLeads, selectedLeadIds]);

  const recipientBatchResult = useMemo(() => {
    return evaluateRecipientBatch(selectedLeadObjects);
  }, [selectedLeadObjects]);

  const targetedLeadsEvaluations = useMemo(() => {
    const map = new Map<string, RecipientMatchEvaluation>();
    for (const l of targetedLeads) {
      map.set(l.id, evaluateRecipientMatch(l));
    }
    return map;
  }, [targetedLeads]);

  const handleExcludeMismatchedLeads = () => {
    const fatalIds = new Set(recipientBatchResult.fatalMismatchLeads.map(f => f.leadId));
    setSelectedLeadIds(selectedLeadIds.filter(id => !fatalIds.has(id)));
  };

  // Step Management
  const handleAddStep = () => {
    const nextNum = steps.length + 1;
    setSteps([...steps, {
      id: `${Date.now()}`,
      stepNumber: nextNum,
      type: 'EMAIL',
      delayDays: nextNum === 2 ? 2 : nextNum === 3 ? 5 : 7,
      subject: `Follow-up #${nextNum} regarding {{Company}}`,
      bodyTemplate: `Hi {{FirstName}},\n\nFollowing up regarding our outbound automation blueprint for {{Company}}.\n\nBest,\n{{SenderName}}`
    }]);
  };

  const handleDeleteStep = (id: string) => {
    if (steps.length > 1) {
      setSteps(steps.filter(s => s.id !== id).map((s, idx) => ({ ...s, stepNumber: idx + 1 })));
      if (activePreviewStep > steps.length - 1) {
        setActivePreviewStep(Math.max(1, steps.length - 1));
      }
    }
  };

  const handleUpdateStepValue = (id: string, key: string, value: any) => {
    setSteps(steps.map(s => s.id === id ? { ...s, [key]: value } : s));
  };

  const insertVariableIntoStep = (stepId: string, token: string) => {
    setSteps(steps.map(s => {
      if (s.id !== stepId) return s;
      return {
        ...s,
        bodyTemplate: `${s.bodyTemplate} {{${token}}}`
      };
    }));
  };

  // Gemini Sequence Generation
  const handleAutoGenerateAI = async () => {
    if (!name) {
      setError('Please provide a campaign name first to guide the AI writer.');
      return;
    }
    setError('');
    setIsGenerating(true);
    try {
      const targetIndustryLabel = selectedIndustries.length > 0 ? selectedIndustries.join(', ') : 'B2B Services';
      const res = await fetch('/api/v1/outreach/ai-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: name, leadIndustry: targetIndustryLabel, stepNumber: 1 })
      });
      const data = await res.json();
      if (data && data.subject && data.body) {
        setSteps(prev => prev.map((s, idx) => idx === 0 ? { ...s, subject: data.subject, bodyTemplate: data.body } : s));
      }
    } catch (err) {
      console.error(err);
      setError('Failed to trigger Gemini sequence generator. Keeping existing templates.');
    } finally {
      setIsGenerating(false);
    }
  };

  // Selected Lead for Live Copy Preview
  const previewLeadObj: Partial<Lead> = useMemo(() => {
    if (previewLeadId === 'sample') {
      return {
        name: 'Arjun Mehta',
        firstName: 'Arjun',
        lastName: 'Mehta',
        company: 'Zephyr Innovations',
        title: 'VP of Growth',
        industry: selectedIndustries[0] || 'Software Development',
        city: 'Bangalore',
        country: 'India',
        email: 'arjun.mehta@zephyr.example.com',
        website: 'https://zephyrinnovations.example.com'
      };
    }
    const found = availableLeads.find(l => l.id === previewLeadId);
    return found || {
      name: 'Alex Johnson',
      firstName: 'Alex',
      company: 'Apex Digital',
      industry: 'Digital Marketing'
    };
  }, [previewLeadId, availableLeads, selectedIndustries]);

  // Live Rendered Preview Output for the currently selected step
  const currentStepForPreview = steps.find(s => s.stepNumber === activePreviewStep) || steps[0];

  const renderedSubjectResult = useMemo(() => {
    if (!currentStepForPreview) return { text: '', unresolvedPlaceholders: [], resolvedTokens: {}, isValid: true };
    return renderPersonalizedCopy(currentStepForPreview.subject, previewLeadObj, { sender: effectiveSender });
  }, [currentStepForPreview, previewLeadObj, effectiveSender]);

  const renderedBodyResult = useMemo(() => {
    if (!currentStepForPreview) return { text: '', unresolvedPlaceholders: [], resolvedTokens: {}, isValid: true };
    return renderPersonalizedCopy(currentStepForPreview.bodyTemplate, previewLeadObj, { sender: effectiveSender });
  }, [currentStepForPreview, previewLeadObj, effectiveSender]);

  const hasUnresolvedPlaceholders = !renderedSubjectResult.isValid || !renderedBodyResult.isValid;

  // Wall-Clock Schedule Display
  const computedScheduledTimeDisplay = useMemo(() => {
    if (scheduleType !== 'SCHEDULED') return 'Immediately on launch';
    try {
      const utcDate = parseLocalDateTimeToUtc(startDate, scheduleTime, timezone);
      return formatUtcToLocal(utcDate, timezone, {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return `${startDate} at ${scheduleTime} (${timezone})`;
    }
  }, [scheduleType, startDate, scheduleTime, timezone]);

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !name.trim()) {
      setError('Campaign Name is required');
      return;
    }
    if (selectedLeadIds.length === 0) {
      setError('Please select at least 1 lead from your database to launch this campaign.');
      return;
    }

    // Normalize and validate templates for unresolved raw tokens
    const normalizedSteps = steps.map(s => ({
      ...s,
      subject: normalizePlaceholders(s.subject),
      bodyTemplate: normalizePlaceholders(s.bodyTemplate)
    }));

    for (const step of normalizedSteps) {
      if (hasUnresolvedRequiredPlaceholders(step.subject) || hasUnresolvedRequiredPlaceholders(step.bodyTemplate)) {
        setError(`Sequence Step ${step.stepNumber} contains unresolved raw placeholders. Please resolve or remove before launching.`);
        return;
      }
    }

    // Validate recipients: strictly block aggregator platforms & mismatched addresses
    if (recipientBatchResult.hasFatalMismatches) {
      const summaryList = recipientBatchResult.fatalMismatchLeads
        .map(f => `"${f.businessName}" (${f.email})`)
        .join(', ');
      setError(`Cannot launch campaign: ${recipientBatchResult.aggregatorMismatchCount} recipient(s) are associated with directory/aggregator platforms (${summaryList}). Sending pitches to platform support desks is strictly prohibited. Click "Exclude Blocked Leads" to proceed.`);
      return;
    }

    setIsSubmitting(true);
    setError('');
    setSuccessMsg('');

    try {
      const token = localStorage.getItem('salespilot_token') || localStorage.getItem('salespilot_session_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      let scheduledAtIso: string | undefined = undefined;
      if (scheduleType === 'SCHEDULED') {
        scheduledAtIso = parseLocalDateTimeToUtc(startDate, scheduleTime, timezone).toISOString();
      }

      // 1. Create Campaign
      const createRes = await fetch('/api/v1/outreach/campaigns', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: name.trim(),
          targetLeadIds: selectedLeadIds,
          dailyLimit,
          scheduledAt: scheduledAtIso,
          startDate,
          scheduleTime,
          timezone,
          targetIndustries: selectedIndustries,
          targetingFilters: currentFilters,
          steps: normalizedSteps.map(s => ({
            stepNumber: s.stepNumber,
            delayDays: s.delayDays,
            subjectTemplate: s.subject,
            bodyTemplate: s.bodyTemplate
          }))
        })
      });

      const createData = await createRes.json();
      if (!createRes.ok || !createData.campaign) {
        throw new Error(createData.error || 'Failed to create campaign sequence.');
      }

      const campaign = createData.campaign;

      // 2. Start or Schedule Campaign
      const startRes = await fetch(`/api/v1/outreach/campaigns/${campaign.id}/start`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          scheduledAt: scheduledAtIso,
          startDate,
          scheduleTime,
          timezone
        })
      });

      const startData = await startRes.json();
      if (!startRes.ok) {
        throw new Error(startData.error || 'Failed to schedule campaign dispatch.');
      }

      const finalCampaign = {
        ...campaign,
        status: startData.status || campaign.status,
        scheduledAt: startData.scheduledAt || scheduledAtIso
      };

      setSuccessMsg(startData.message || 'Campaign sequence created and scheduled successfully!');
      setTimeout(() => {
        onSaveCampaign(finalCampaign);
      }, 1000);

    } catch (err: any) {
      console.error('[CAMPAIGN CREATOR ERROR]', err);
      setError(err.message || 'Failed to configure outreach campaign.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Mail className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            Outreach Sequence & Campaign Architect
          </h2>
          <p className="text-xs text-slate-500">Configure multi-industry audience targeting, dynamic variable personalization, and durable scheduling.</p>
        </div>
        <div className="flex items-center gap-2">
          <button 
            type="button"
            onClick={onCancel}
            className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 font-mono px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 transition"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Gmail Disconnected Warning */}
      {!checkingGmail && gmailConnected === false && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start gap-3 text-amber-800 dark:text-amber-300 text-xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Gmail Account Disconnected or Authorization Expired</p>
            <p className="text-amber-700 dark:text-amber-400 text-[11px]">
              No authorized Gmail sender was found for your workspace. You can still design and schedule this campaign, but emails will fail to dispatch until you reconnect your Gmail account in the Integrations hub.
            </p>
          </div>
        </div>
      )}

      {/* Error / Success Notifications */}
      {error && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 rounded-lg text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2 font-mono">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 rounded-lg text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2 font-mono">
          <Check className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Campaign Basics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 space-y-1">
            <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-500">Campaign Name *</label>
            <input 
              type="text" 
              placeholder="e.g. Q4 FinTech & SaaS Decision Maker Outbound"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
              required
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-500">Daily Dispatch Limit</label>
            <select 
              value={dailyLimit}
              onChange={(e) => setDailyLimit(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
            >
              <option value={10}>10 emails/day (Warmup tier)</option>
              <option value={20}>20 emails/day (Recommended safe)</option>
              <option value={35}>35 emails/day (Growth cadence)</option>
              <option value={50}>50 emails/day (Max safe quota)</option>
            </select>
          </div>
        </div>

        {/* SECTION 1: SEARCHABLE INDUSTRY & AUDIENCE TARGETING */}
        <div className="p-4 bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Audience & Industry Targeting ({selectedIndustries.length} Selected)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={saveTargetingPreset}
                className="text-[11px] text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1 font-mono transition"
                title="Save current filters as default preset"
              >
                <Bookmark className="w-3.5 h-3.5" />
                {targetingSavedNotice ? 'Saved!' : 'Save Preset'}
              </button>
              {(selectedIndustries.length > 0 || selectedCountry || selectedCity || selectedCompanySizes.length > 0 || hasWebsiteOnly || jobTitleKeyword) && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 font-mono"
                >
                  <X className="w-3 h-3" /> Clear Filters
                </button>
              )}
            </div>
          </div>

          {/* Industry Search & Categories Dropdown */}
          <div className="space-y-2">
            <div className="relative">
              <div className="flex items-center gap-2 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search 10 major industries & sub-industries (e.g. FinTech, SaaS, Healthcare, Real Estate, Consulting)..."
                  value={industrySearch}
                  onChange={(e) => {
                    setIndustrySearch(e.target.value);
                    setIndustryDropdownOpen(true);
                  }}
                  onFocus={() => setIndustryDropdownOpen(true)}
                  className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 focus:outline-none placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setIndustryDropdownOpen(!industryDropdownOpen)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {industryDropdownOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              </div>

              {/* Expandable Category & Sub-industry Picker */}
              {industryDropdownOpen && (
                <div className="absolute z-30 top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl max-h-72 overflow-y-auto p-3 space-y-3">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-[10px] font-mono uppercase text-slate-500">10 Major Industry Categories</span>
                    <button
                      type="button"
                      onClick={() => setIndustryDropdownOpen(false)}
                      className="text-xs text-slate-400 hover:text-slate-600"
                    >
                      Close
                    </button>
                  </div>

                  <div className="space-y-3">
                    {OUTREACH_INDUSTRY_CATEGORIES.map(category => {
                      const matchesSearch = !industrySearch || 
                        category.name.toLowerCase().includes(industrySearch.toLowerCase()) ||
                        category.subIndustries.some(sub => sub.toLowerCase().includes(industrySearch.toLowerCase()));

                      if (!matchesSearch) return null;

                      const filteredSub = industrySearch
                        ? category.subIndustries.filter(sub => 
                            sub.toLowerCase().includes(industrySearch.toLowerCase()) || 
                            category.name.toLowerCase().includes(industrySearch.toLowerCase())
                          )
                        : category.subIndustries;

                      return (
                        <div key={category.id} className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                              {category.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const allInCat = category.subIndustries;
                                const isAllSelected = allInCat.every(s => selectedIndustries.includes(s));
                                if (isAllSelected) {
                                  setSelectedIndustries(selectedIndustries.filter(s => !allInCat.includes(s)));
                                } else {
                                  setSelectedIndustries(Array.from(new Set([...selectedIndustries, ...allInCat])));
                                }
                              }}
                              className="text-[10px] font-mono text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              Select Category
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {filteredSub.map(sub => {
                              const isSelected = selectedIndustries.includes(sub);
                              return (
                                <button
                                  type="button"
                                  key={sub}
                                  onClick={() => toggleIndustry(sub)}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer flex items-center gap-1 ${
                                    isSelected
                                      ? 'bg-blue-600 text-white shadow-xs'
                                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3 h-3" />}
                                  {sub}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Selected Industry Chips */}
            {selectedIndustries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] font-mono uppercase text-slate-400 mr-1">Targeting:</span>
                {selectedIndustries.map(ind => (
                  <span
                    key={ind}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-full text-[11px] font-medium"
                  >
                    {ind}
                    <button
                      type="button"
                      onClick={() => removeIndustry(ind)}
                      className="text-blue-400 hover:text-blue-600 dark:hover:text-blue-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Granular Filters: Country, City, Company Size, Website, Title */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-slate-200/60 dark:border-slate-800/60">
            {/* Country */}
            <div className="space-y-1">
              <label className="block text-[10px] font-mono uppercase text-slate-500">Country</label>
              <select
                value={selectedCountry}
                onChange={(e) => setSelectedCountry(e.target.value)}
                className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="">All Countries</option>
                {availableCountries.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* City */}
            <div className="space-y-1">
              <label className="block text-[10px] font-mono uppercase text-slate-500">City</label>
              <select
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="">All Cities</option>
                {availableCities.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Job Title Keyword */}
            <div className="space-y-1">
              <label className="block text-[10px] font-mono uppercase text-slate-500">Decision-Maker Title</label>
              <input
                type="text"
                placeholder="e.g. CEO, Founder, VP"
                value={jobTitleKeyword}
                onChange={(e) => setJobTitleKeyword(e.target.value)}
                className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Website Checkbox */}
            <div className="space-y-1 flex flex-col justify-end">
              <label className="inline-flex items-center gap-2 cursor-pointer pt-2">
                <input
                  type="checkbox"
                  checked={hasWebsiteOnly}
                  onChange={(e) => setHasWebsiteOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">Has Website Only</span>
              </label>
            </div>
          </div>

          {/* Company Size Chips */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[10px] font-mono uppercase text-slate-500">Company Size / Headcount:</span>
            <div className="flex flex-wrap gap-1.5">
              {['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'].map(size => {
                const isSelected = selectedCompanySizes.includes(size);
                return (
                  <button
                    type="button"
                    key={size}
                    onClick={() => toggleCompanySize(size)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium transition cursor-pointer border ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900'
                        : 'bg-white dark:bg-slate-850 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    {size} emp
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* SECTION 2: LIVE ESTIMATED AUDIENCE & RECIPIENT PREVIEW */}
        <div className="p-4 bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Estimated Audience: {targetedLeads.length} Matching Leads
                </span>
                <span className="text-xs text-slate-500 ml-2">
                  ({selectedLeadIds.length} of {targetedLeads.length} Selected for sequence)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setRecipientPreviewOpen(!recipientPreviewOpen)}
                className="text-xs text-blue-600 dark:text-blue-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                {recipientPreviewOpen ? 'Hide Recipient List' : 'Preview Recipients'}
              </button>
              {targetedLeads.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="text-xs text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1 cursor-pointer"
                >
                  {selectedLeadIds.length === targetedLeads.length ? <Square className="w-3.5 h-3.5" /> : <CheckSquare className="w-3.5 h-3.5" />}
                  {selectedLeadIds.length === targetedLeads.length ? 'Deselect All' : 'Select All'}
                </button>
              )}
            </div>
          </div>

          {/* Expandable Recipient Confirmation Preview Table */}
          {recipientPreviewOpen && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              {/* Aggregator / Fatal Mismatch Safety Warning Banner */}
              {recipientBatchResult.hasFatalMismatches && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-xl flex items-center justify-between text-xs text-rose-900 dark:text-rose-200 gap-3">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      <strong>Blocked Recipient Mismatch Detected:</strong> {recipientBatchResult.aggregatorMismatchCount} selected lead(s) have emails associated with directory or aggregator platforms (e.g., EazyDiner, Magicpin). Outbound pitches to platform support desks are strictly blocked.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExcludeMismatchedLeads}
                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold shrink-0 transition cursor-pointer"
                  >
                    Exclude Blocked Leads ({recipientBatchResult.aggregatorMismatchCount})
                  </button>
                </div>
              )}

              {/* Match Verification Metrics Summary */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="text-slate-500">Recipient Verification:</span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-800/40">
                  {recipientBatchResult.verifiedCount} Verified Corporate
                </span>
                {recipientBatchResult.genericSupportCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 font-bold border border-amber-200 dark:border-amber-800/40">
                    {recipientBatchResult.genericSupportCount} Generic Support
                  </span>
                )}
                {recipientBatchResult.uncertainCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-yellow-50 dark:bg-yellow-950/50 text-yellow-700 dark:text-yellow-400 font-bold border border-yellow-200 dark:border-yellow-800/40">
                    {recipientBatchResult.uncertainCount} Uncertain Domain
                  </span>
                )}
                {recipientBatchResult.aggregatorMismatchCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 font-bold border border-rose-200 dark:border-rose-800/40 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    {recipientBatchResult.aggregatorMismatchCount} Aggregator Blocked
                  </span>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Filter recipients by business name, email, or domain..."
                  value={recipientSearchQuery}
                  onChange={(e) => setRecipientSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg text-xs"
                />
              </div>

              {targetedLeads.length === 0 ? (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 rounded-lg text-xs">
                  No active database leads match this specific targeting configuration. Try broadening industries or clearing filters.
                </div>
              ) : (
                <div className="max-h-64 overflow-x-auto overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-850">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                        <th className="p-2.5 w-8">
                          <input
                            type="checkbox"
                            checked={targetedLeads.length > 0 && selectedLeadIds.length === targetedLeads.length}
                            onChange={toggleSelectAll}
                            className="rounded text-blue-600 cursor-pointer"
                          />
                        </th>
                        <th className="p-2.5">Business Name</th>
                        <th className="p-2.5">Email</th>
                        <th className="p-2.5">Website</th>
                        <th className="p-2.5">Source</th>
                        <th className="p-2.5">Match Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                      {targetedLeads
                        .filter(l => {
                          if (!recipientSearchQuery) return true;
                          const q = recipientSearchQuery.toLowerCase();
                          return (l.name || '').toLowerCase().includes(q) ||
                                 (l.company || '').toLowerCase().includes(q) ||
                                 (l.email || '').toLowerCase().includes(q);
                        })
                        .map(lead => {
                          const isSelected = selectedLeadIds.includes(lead.id);
                          const evalResult = targetedLeadsEvaluations.get(lead.id) || evaluateRecipientMatch(lead);
                          const isAggregator = evalResult.matchStatus === 'AGGREGATOR_MISMATCH';
                          const isBlocked = evalResult.matchStatus === 'MISMATCH_BLOCKED';

                          return (
                            <tr
                              key={lead.id}
                              onClick={() => toggleSelectLead(lead.id)}
                              className={`cursor-pointer transition ${
                                (isAggregator || isBlocked) && isSelected
                                  ? 'bg-rose-50/80 dark:bg-rose-950/40 hover:bg-rose-100/80'
                                  : isSelected
                                  ? 'bg-blue-50/40 dark:bg-blue-950/20 hover:bg-blue-50/60'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="p-2.5" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSelectLead(lead.id)}
                                  className="rounded text-blue-600 cursor-pointer"
                                />
                              </td>
                              <td className="p-2.5">
                                <span className="font-bold text-slate-900 dark:text-slate-100 block">
                                  {evalResult.businessName}
                                </span>
                                {lead.name && lead.name !== evalResult.businessName && (
                                  <span className="text-[10px] text-slate-400 block font-normal">
                                    Contact: {lead.name}
                                  </span>
                                )}
                              </td>
                              <td className="p-2.5 font-mono text-slate-700 dark:text-slate-300">
                                {lead.email}
                              </td>
                              <td className="p-2.5 text-slate-500 max-w-[150px] truncate">
                                {lead.website || lead.enrichment?.website || '—'}
                              </td>
                              <td className="p-2.5 text-slate-500 font-mono text-[10px]">
                                {evalResult.source}
                              </td>
                              <td className="p-2.5">
                                {evalResult.matchStatus === 'VERIFIED_MATCH' && (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-bold text-[10px] flex items-center gap-1 w-fit border border-emerald-200 dark:border-emerald-800/50">
                                    <Check className="w-3 h-3 text-emerald-600" /> Verified Match
                                  </span>
                                )}
                                {evalResult.matchStatus === 'AGGREGATOR_MISMATCH' && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold text-[10px] flex items-center gap-1 w-fit border border-rose-300 dark:border-rose-800">
                                    <AlertTriangle className="w-3 h-3 text-rose-600" /> Aggregator (BLOCKED)
                                  </span>
                                )}
                                {evalResult.matchStatus === 'GENERIC_SUPPORT' && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 font-bold text-[10px] flex items-center gap-1 w-fit border border-amber-200 dark:border-amber-800/50">
                                    <AlertCircle className="w-3 h-3 text-amber-600" /> Generic Support
                                  </span>
                                )}
                                {evalResult.matchStatus === 'UNCERTAIN_ASSOCIATION' && (
                                  <span className="px-2 py-0.5 rounded-full bg-yellow-50 dark:bg-yellow-950/50 text-yellow-700 dark:text-yellow-400 font-bold text-[10px] flex items-center gap-1 w-fit border border-yellow-200 dark:border-yellow-800/50">
                                    <AlertCircle className="w-3 h-3 text-yellow-600" /> Uncertain Domain
                                  </span>
                                )}
                                {evalResult.matchStatus === 'MISMATCH_BLOCKED' && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold text-[10px] flex items-center gap-1 w-fit border border-rose-300 dark:border-rose-800">
                                    <AlertTriangle className="w-3 h-3 text-rose-600" /> Blocked Mismatch
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* SECTION 3: DURABLE SCHEDULING & TIMEZONE */}
        <div className="p-4 bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Dispatch Scheduling & Timezone
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {computedScheduledTimeDisplay}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className={`p-3 border rounded-xl flex items-start gap-2.5 cursor-pointer transition ${
              scheduleType === 'IMMEDIATE'
                ? 'bg-white dark:bg-slate-850 border-blue-500 ring-1 ring-blue-500/20 shadow-xs'
                : 'bg-transparent border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}>
              <input
                type="radio"
                name="scheduleType"
                checked={scheduleType === 'IMMEDIATE'}
                onChange={() => setScheduleType('IMMEDIATE')}
                className="mt-0.5 text-blue-600"
              />
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block">Immediate Delivery</span>
                <span className="text-[11px] text-slate-500 block">Dispatch Step 1 to queue immediately when campaign is created.</span>
              </div>
            </label>

            <label className={`p-3 border rounded-xl flex items-start gap-2.5 cursor-pointer transition ${
              scheduleType === 'SCHEDULED'
                ? 'bg-white dark:bg-slate-850 border-blue-500 ring-1 ring-blue-500/20 shadow-xs'
                : 'bg-transparent border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}>
              <input
                type="radio"
                name="scheduleType"
                checked={scheduleType === 'SCHEDULED'}
                onChange={() => setScheduleType('SCHEDULED')}
                className="mt-0.5 text-blue-600"
              />
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block">Schedule For Future Date & Time</span>
                <span className="text-[11px] text-slate-500 block">Durable wall-clock delivery. Campaign status stays 'SCHEDULED' until time arrives.</span>
              </div>
            </label>
          </div>

          {scheduleType === 'SCHEDULED' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1">
                <label className="block text-[10px] font-mono uppercase text-slate-500">Dispatch Date *</label>
                <input
                  type="date"
                  value={startDate}
                  min={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[10px] font-mono uppercase text-slate-500">Dispatch Time *</label>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[10px] font-mono uppercase text-slate-500">Timezone *</label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  {SUPPORTED_TIMEZONES.map(tz => (
                    <option key={tz.value} value={tz.value}>{tz.label}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* SECTION 4: SEQUENCE STEPS & LIVE COPY PREVIEW */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-5">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Sequence Templates & Personalization Engine
              </h3>
              <p className="text-[11px] text-slate-500">Compose sequence copies. Raw template variables are strictly validated and previewed live below.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoGenerateAI}
                disabled={isGenerating}
                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/20 dark:hover:bg-blue-900/30 dark:text-blue-400 text-xs font-mono font-bold rounded-lg border border-blue-200 dark:border-blue-900/50 flex items-center gap-1.5 cursor-pointer"
              >
                {isGenerating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Gemini Sequence Write
              </button>
              <button
                type="button"
                onClick={handleAddStep}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Step
              </button>
            </div>
          </div>

          {/* Sequence Steps Cards */}
          <div className="space-y-4">
            {steps.map((step, index) => (
              <div key={step.id} className="p-4 bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold flex items-center justify-center">
                      {index + 1}
                    </span>
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Step {index + 1} Sequence Email
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-mono text-slate-400">Delay:</span>
                      <input 
                        type="number"
                        min={0}
                        value={step.delayDays}
                        onChange={(e) => handleUpdateStepValue(step.id, 'delayDays', Number(e.target.value))}
                        className="w-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-xs font-mono text-center text-slate-900 dark:text-slate-100"
                      />
                      <span className="text-[10px] font-mono text-slate-400">days</span>
                    </div>

                    {steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteStep(step.id)}
                        className="text-slate-400 hover:text-rose-500 transition cursor-pointer"
                        title="Delete Step"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Subject Line */}
                <div className="space-y-1">
                  <label className="block text-[9px] font-mono uppercase text-slate-400">Subject Line</label>
                  <input 
                    type="text"
                    value={step.subject}
                    onChange={(e) => handleUpdateStepValue(step.id, 'subject', e.target.value)}
                    placeholder="e.g. Scaling client acquisition for {{Company}}"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    required
                  />
                </div>

                {/* Body Template & Quick Token Chips */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label className="block text-[9px] font-mono uppercase text-slate-400">
                      Email Body Template
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[9px] font-mono text-slate-400">Insert Tag:</span>
                      {['FirstName', 'FullName', 'Company', 'Industry', 'Company/Industry', 'JobTitle', 'Location', 'Website'].map(tag => (
                        <button
                          type="button"
                          key={tag}
                          onClick={() => insertVariableIntoStep(step.id, tag)}
                          className="px-1.5 py-0.5 rounded bg-slate-200/70 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[9px] font-mono transition"
                        >
                          +{`{{${tag}}}`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    rows={4}
                    value={step.bodyTemplate}
                    onChange={(e) => handleUpdateStepValue(step.id, 'bodyTemplate', e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono leading-normal text-slate-900 dark:text-slate-100"
                    required
                  />
                </div>
              </div>
            ))}
          </div>

          {/* SECTION 5: LIVE RENDERED PREVIEW CARD */}
          <div className="p-4 bg-slate-900 text-white rounded-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider">
                  Live Rendered Email Preview
                </span>
                {hasUnresolvedPlaceholders ? (
                  <span className="px-2 py-0.5 bg-rose-500/20 text-rose-400 border border-rose-500/40 rounded text-[9px] font-mono">
                    Unresolved Placeholders Found
                  </span>
                ) : (
                  <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 rounded text-[9px] font-mono">
                    All Variables Resolved Cleanly
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {/* Step Selector for Preview */}
                <div className="flex rounded-lg bg-slate-800 p-0.5 text-[10px] font-mono">
                  {steps.map(s => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setActivePreviewStep(s.stepNumber)}
                      className={`px-2.5 py-1 rounded-md transition ${
                        activePreviewStep === s.stepNumber ? 'bg-blue-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Step {s.stepNumber}
                    </button>
                  ))}
                </div>

                {/* Recipient Lead Selector for Preview */}
                <select
                  value={previewLeadId}
                  onChange={(e) => setPreviewLeadId(e.target.value)}
                  className="bg-slate-800 border border-slate-700 text-xs rounded-lg px-2.5 py-1 text-slate-200"
                >
                  <option value="sample">Sample Recipient (Arjun Mehta - Zephyr)</option>
                  {availableLeads.slice(0, 10).map(l => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.company || 'N/A'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Rendered Subject & Body Display */}
            <div className="space-y-2 font-mono text-xs">
              <div className="p-2.5 bg-slate-950/70 border border-slate-800 rounded-lg">
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Subject:</span>
                <span className="text-emerald-300 font-medium">
                  {renderedSubjectResult.text || '(Empty subject)'}
                </span>
              </div>

              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg whitespace-pre-wrap leading-relaxed text-slate-200">
                {renderedBodyResult.text || '(Empty email body)'}
              </div>
            </div>

            {/* Resolved Variables & Warnings */}
            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between text-[11px] font-mono">
              <div className="flex flex-wrap items-center gap-1.5 text-slate-400">
                <span>Resolved Tokens:</span>
                {Object.entries({ ...renderedSubjectResult.resolvedTokens, ...renderedBodyResult.resolvedTokens }).map(([k, v]) => (
                  <span key={k} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                    {k}: <strong className="text-white">{v}</strong>
                  </span>
                ))}
              </div>

              {hasUnresolvedPlaceholders && (
                <span className="text-rose-400 flex items-center gap-1 text-[11px]">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Missing tokens: {[...renderedSubjectResult.unresolvedPlaceholders, ...renderedBodyResult.unresolvedPlaceholders].join(', ')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
            <Shield className="w-3.5 h-3.5 text-emerald-500" /> 
            Strict tenant isolation & email availability compliance enabled.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-lg transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || hasUnresolvedPlaceholders || selectedLeadIds.length === 0 || recipientBatchResult.hasFatalMismatches}
              className={`px-5 py-2 font-bold text-xs rounded-lg shadow-sm transition cursor-pointer flex items-center gap-1.5 ${
                recipientBatchResult.hasFatalMismatches
                  ? 'bg-rose-700 text-white opacity-80 cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white'
              }`}
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  {scheduleType === 'SCHEDULED' ? 'Scheduling Campaign...' : 'Launching Campaign...'}
                </>
              ) : recipientBatchResult.hasFatalMismatches ? (
                `Blocked (${recipientBatchResult.aggregatorMismatchCount} Aggregator Lead${recipientBatchResult.aggregatorMismatchCount > 1 ? 's' : ''})`
              ) : (
                scheduleType === 'SCHEDULED' ? 'Schedule Outreach Campaign' : 'Launch Outreach Campaign'
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
