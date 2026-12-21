import { Lead, LeadGenJob, LeadNote, LeadTimelineEvent } from '../types';
import { validateWebsite, calculateLeadScore, buildDynamicSearchQuery, LeadProviderRegistry, isGenericCompanyName, findOfficialWebsite } from './leadProviders';
import {
  discoverAndVerifyLeadEmail,
  ProviderDiagnosticsTracker,
  globalProviderDiagnostics,
} from './emailDiscoveryService';
import { isGeneratedLeadEmailEligible, isUsableEmailFormat } from '../lib/leadEmailFilter';

export interface LeadGenWorkerContext {
  getJobById: (jobId: string, orgId: string) => Promise<LeadGenJob | null>;
  claimJob: (jobId: string, orgId: string, staleTimeoutMs?: number) => Promise<LeadGenJob | null>;
  updateJob: (jobId: string, updates: Partial<LeadGenJob>, orgId: string) => Promise<boolean>;
  getLeads: (orgId: string) => Promise<Lead[]>;
  insertLead: (lead: Lead & { organizationId: string }) => Promise<Lead>;
  triggerOutreachAutomation?: (leadId: string) => void;
  getProviderCredentials?: () => Record<string, any>;
}

export class LeadGenWorker {
  private context: LeadGenWorkerContext;

  constructor(context: LeadGenWorkerContext) {
    this.context = context;
  }

  public setContext(context: LeadGenWorkerContext): void {
    this.context = context;
  }

  /**
   * Enqueue / trigger a job for execution.
   * Persists search criteria in durable database storage, then triggers processing.
   */
  public async enqueueJob(job: LeadGenJob, criteria?: any): Promise<LeadGenJob | null> {
    if (!job || !job.jobId || !job.organizationId) {
      console.error('[LEAD WORKER] Cannot enqueue invalid job:', job);
      return null;
    }

    if (criteria) {
      await this.context.updateJob(job.jobId, { criteria }, job.organizationId);
    }

    return this.processJob(job.jobId, job.organizationId, criteria);
  }

  /**
   * Process a single job with database-backed atomic claiming, stale lock stealing, and strict tenant isolation.
   * Resumable across multiple serverless instances and worker lifecycles.
   */
  public async processJob(
    jobId: string,
    organizationId: string,
    criteriaOverride?: any
  ): Promise<LeadGenJob | null> {
    if (!jobId || !organizationId) {
      console.warn('[LEAD WORKER] Missing jobId or organizationId for processing.');
      return null;
    }

    // 1. Atomically claim the job in the database (handles stale locks from crashed instances)
    const claimedJob = await this.context.claimJob(jobId, organizationId, 120000); // 2 min lock timeout
    if (!claimedJob) {
      console.log(`[LEAD WORKER] Job ${jobId} for org ${organizationId} could not be claimed (already running on another instance, completed, or access denied).`);
      return await this.context.getJobById(jobId, organizationId);
    }

    try {
      // 2. Resolve search criteria (persisted in DB or passed override)
      const criteria = criteriaOverride || claimedJob.criteria || {};
      const totalWanted = Math.min(Number(claimedJob.total) || Number(criteria.maxLeads) || 10, 50);
      const alreadyCreated = Number(claimedJob.created) || 0;

      const queuedAt = claimedJob.createdAt || new Date().toISOString();
      const existingFilterDiag = Array.isArray(claimedJob.providerDiagnostics)
        ? claimedJob.providerDiagnostics.find((d: any) => d?.type === 'FILTER_DIAGNOSTICS')
        : undefined;
      const runningAt = existingFilterDiag?.runningAt || claimedJob.updatedAt || new Date().toISOString();

      if (alreadyCreated >= totalWanted) {
        const completedAt = new Date().toISOString();
        console.log(`[LEAD WORKER] Job ${jobId} already reached target lead count (${alreadyCreated}/${totalWanted}). Marking COMPLETED.`);
        await this.context.updateJob(jobId, {
          status: 'COMPLETED',
          progress: 100,
          created: alreadyCreated,
          processed: claimedJob.processed || alreadyCreated,
          providerDiagnostics: [
            ...(Array.isArray(claimedJob.providerDiagnostics)
              ? claimedJob.providerDiagnostics.filter((d: any) => d?.type !== 'FILTER_DIAGNOSTICS')
              : []),
            {
              ...(existingFilterDiag || {}),
              type: 'FILTER_DIAGNOSTICS',
              queuedAt,
              runningAt,
              runningProgress: existingFilterDiag?.runningProgress ?? 100,
              completedAt,
              crmLeadsCreated: existingFilterDiag?.crmLeadsCreated ?? alreadyCreated
            }
          ],
          errorMessage: null,
          updatedAt: completedAt
        }, organizationId);
        return await this.context.getJobById(jobId, organizationId);
      }

      const countToGenerate = totalWanted - alreadyCreated;
      const campaignName = criteria.campaignName || 'Lead Generation';

      if (criteria.simulateFailure || criteria.simulateError || String(campaignName).includes('Failure Diagnostic')) {
        throw new Error('SIMULATED_GEMINI_QUOTA_EXCEEDED: Resource exhausted for tenant');
      }
      const industry = criteria.industry || 'Software';
      const country = criteria.country || 'India';
      const city = criteria.city || 'Bengaluru';
      const keywords = criteria.keywords || '';
      const jobTitles = criteria.jobTitles || 'Managing Director, Founder, CEO, Manager';
      const customApiKey = criteria.customApiKey;
      const providerId = criteria.providerId || 'google-maps';

      const pluginCreds = this.context.getProviderCredentials ? this.context.getProviderCredentials() : {};

      const getProviderKey = (id: string): string | null => {
        if (id === 'google-maps' || id === 'googlemaps') {
          const k = process.env.GOOGLE_MAPS_API_KEY ||
                    process.env.GOOGLE_PLACES_API_KEY ||
                    process.env.GOOGLE_MAPS_KEY ||
                    process.env.GOOGLE_API_KEY ||
                    process.env.VITE_GOOGLE_MAPS_API_KEY ||
                    pluginCreds?.['googlemaps']?.apiKey ||
                    pluginCreds?.['google-maps']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'google-search' || id === 'serper') {
          const k = process.env.SERPER_API_KEY ||
                    process.env.SERPER_KEY ||
                    process.env.SERPER_API ||
                    process.env.VITE_SERPER_API_KEY ||
                    pluginCreds?.['serper']?.apiKey ||
                    pluginCreds?.['google-search']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'apollo' || id === 'apollo-io') {
          const k = process.env.APOLLO_API_KEY || pluginCreds?.['apollo']?.apiKey || pluginCreds?.['apollo-io']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'peopledatalabs') {
          const k = process.env.PDL_API_KEY || pluginCreds?.['peopledatalabs']?.apiKey || pluginCreds?.['pdl']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'clearbit') {
          const k = process.env.CLEARBIT_API_KEY || pluginCreds?.['clearbit']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'hunter') {
          const k = process.env.HUNTER_API_KEY || pluginCreds?.['hunter']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'crunchbase') {
          const k = process.env.CRUNCHBASE_API_KEY || pluginCreds?.['crunchbase']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        if (id === 'linkedin-extractor') {
          const k = process.env.LINKEDIN_SCRAPER_API_KEY || pluginCreds?.['linkedin']?.apiKey;
          return k ? String(k).trim().replace(/^["']|["']$/g, '') : null;
        }
        return null;
      };

      const gmapsKey = getProviderKey('google-maps') || ((providerId === 'google-maps' || providerId === 'googlemaps') && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : undefined);
      const serperKey = getProviderKey('google-search') || ((providerId === 'serper' || providerId === 'google-search') && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : undefined);
      const hunterKey = getProviderKey('hunter') || (providerId === 'hunter' && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : null);
      const apolloKey = getProviderKey('apollo') || ((providerId === 'apollo' || providerId === 'apollo-io') && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : null);
      const pdlKey = getProviderKey('peopledatalabs') || (providerId === 'peopledatalabs' && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : null);
      const clearbitKey = getProviderKey('clearbit') || (providerId === 'clearbit' && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : null);
      const crunchbaseKey = getProviderKey('crunchbase') || (providerId === 'crunchbase' && customApiKey ? String(customApiKey).trim().replace(/^["']|["']$/g, '') : null);

      const runDiagnostics = new ProviderDiagnosticsTracker({
        'google-maps': Boolean(gmapsKey),
        'apollo': Boolean(apolloKey),
        'peopledatalabs': Boolean(pdlKey),
        'clearbit': Boolean(clearbitKey),
        'hunter': Boolean(hunterKey),
        'google-search': Boolean(serperKey),
        'website-crawler': true,
        'crunchbase': Boolean(crunchbaseKey),
      });

      // 3. Fetch existing leads for tenant to prevent duplicate insertions
      const existingLeads = await this.context.getLeads(organizationId);
      const seenCompanies = new Set<string>();
      const seenWebsites = new Set<string>();
      const seenEmails = new Set<string>();

      const normalizeString = (str: string): string => {
        if (!str) return '';
        return str.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
      };

      existingLeads.forEach(l => {
        if (l.company) seenCompanies.add(normalizeString(l.company));
        if (l.enrichment?.website) seenWebsites.add(normalizeString(l.enrichment.website));
        if (l.email) seenEmails.add(normalizeString(l.email));
      });

      const candidates: any[] = [];
      const gatheredCompanies = new Set<string>();
      const gatheredWebsites = new Set<string>();
      const addCandidate = (cand: any): boolean => {
        const normCompany = normalizeString(cand.company);
        const normWebsite = normalizeString(cand.website);
        if (normCompany && (seenCompanies.has(normCompany) || gatheredCompanies.has(normCompany))) return false;
        if (normWebsite && (seenWebsites.has(normWebsite) || gatheredWebsites.has(normWebsite))) return false;
        if (normCompany) gatheredCompanies.add(normCompany);
        if (normWebsite) gatheredWebsites.add(normWebsite);
        candidates.push(cand);
        return true;
      };

      const currentProgressBase = Math.min(25, Math.floor((alreadyCreated / totalWanted) * 100));
      const initialRunningProgress = Math.max(10, currentProgressBase);
      await this.context.updateJob(jobId, {
        progress: initialRunningProgress,
        providerDiagnostics: [
          ...(Array.isArray(claimedJob.providerDiagnostics)
            ? claimedJob.providerDiagnostics.filter((d: any) => d?.type !== 'FILTER_DIAGNOSTICS')
            : []),
          {
            ...(existingFilterDiag || {}),
            type: 'FILTER_DIAGNOSTICS',
            queuedAt,
            runningAt,
            runningProgress: initialRunningProgress,
            completedAt: null
          }
        ]
      }, organizationId);

      // 4. Query Sourcing Providers
      const query = buildDynamicSearchQuery({ industry, keywords, city, country });
      console.log(`[LEAD WORKER] Sourcing candidates with query: "${query}" (Remaining needed: ${countToGenerate})`);

      // 4a. Try Google Places API (New)
      if (gmapsKey) {
        runDiagnostics.recordAttempt('google-maps', { leadsProcessedDelta: 1 });
        try {
          const textSearchUrl = 'https://places.googleapis.com/v1/places:searchText';
          const response = await fetch(textSearchUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': gmapsKey,
              'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.websiteUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.primaryType,places.rating'
            },
            body: JSON.stringify({ textQuery: query }),
            signal: AbortSignal.timeout(6000)
          });
          if (response.ok) {
            runDiagnostics.recordAttempt('google-maps', { statusCode: response.status, success: true });
            const data = await response.json();
            const places = data.places || [];
            for (const place of places) {
              addCandidate({
                source: 'Google Places API (New)',
                company: place.displayName?.text || place.displayName || '',
                website: place.websiteUri || '',
                phone: place.nationalPhoneNumber || place.internationalPhoneNumber || '',
                address: place.formattedAddress || `${city}, ${country}`,
                lat: place.location?.latitude,
                lng: place.location?.longitude,
                placeId: place.id
              });
            }
          } else {
            const errTxt = await response.text().catch(() => '');
            runDiagnostics.recordAttempt('google-maps', {
              statusCode: response.status,
              rateLimited: response.status === 429,
              error: `Google Places HTTP ${response.status}: ${errTxt.slice(0, 140)}`,
            });
          }
        } catch (err: any) {
          runDiagnostics.recordAttempt('google-maps', {
            error: `Google Places fetch error: ${err?.message || String(err)}`,
          });
          console.warn('[LEAD WORKER] Google Places API fetch error:', err);
        }
      }

      await this.context.updateJob(jobId, { progress: Math.max(25, currentProgressBase) }, organizationId);

      // 4b. Try Serper Maps API if more candidates needed
      if (candidates.length < countToGenerate && serperKey) {
        runDiagnostics.recordAttempt('google-search', { leadsProcessedDelta: 1 });
        try {
          const serperMapsUrl = 'https://google.serper.dev/maps';
          const response = await fetch(serperMapsUrl, {
            method: 'POST',
            headers: {
              'X-API-KEY': serperKey,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ q: query, num: Math.min(countToGenerate * 3, 20) }),
            signal: AbortSignal.timeout(6000)
          });
          if (response.ok) {
            runDiagnostics.recordAttempt('google-search', { statusCode: response.status, success: true });
            const data = await response.json();
            const serperPlaces = data.maps || data.places || data.organic || [];
            for (const p of serperPlaces) {
              addCandidate({
                source: 'Serper Maps API',
                company: p.title || p.name || p.company || '',
                website: p.website || p.link || '',
                phone: p.phoneNumber || p.phone || '',
                address: p.address || p.formattedAddress || `${city}, ${country}`,
                lat: p.latitude,
                lng: p.longitude,
                placeId: p.placeId || p.cid || ''
              });
            }
          } else {
            const errTxt = await response.text().catch(() => '');
            runDiagnostics.recordAttempt('google-search', {
              statusCode: response.status,
              rateLimited: response.status === 429,
              error: `Serper Maps HTTP ${response.status}: ${errTxt.slice(0, 140)}`,
            });
          }
        } catch (err: any) {
          runDiagnostics.recordAttempt('google-search', {
            error: `Serper Maps fetch error: ${err?.message || String(err)}`,
          });
          console.warn('[LEAD WORKER] Serper Maps fetch error:', err);
        }
      }

      // 4c. Try pluggable registered providers (preserving email, contact identity, and enrichment!)
      if (candidates.length < countToGenerate) {
        const providerIdsToTry = Array.from(
          new Set([
            providerId,
            ...(apolloKey ? ['apollo'] : []),
            ...(pdlKey ? ['peopledatalabs'] : []),
            ...(crunchbaseKey ? ['crunchbase'] : []),
          ])
        );

        for (const pid of providerIdsToTry) {
          if (candidates.length >= countToGenerate) break;
          const registered = LeadProviderRegistry.getProvider(pid);
          if (!registered || registered.id === 'google-maps') continue;
          // Skip google-search if Serper Maps already failed or returned candidates without key
          if (registered.id === 'google-search' && !serperKey) continue;
          // Skip providers requiring keys when no key is configured unless explicitly selected
          const resolvedKey =
            registered.id === 'apollo' ? apolloKey :
            registered.id === 'hunter' ? hunterKey :
            registered.id === 'peopledatalabs' ? pdlKey :
            registered.id === 'clearbit' ? clearbitKey :
            registered.id === 'crunchbase' ? crunchbaseKey :
            registered.id === 'google-search' ? serperKey :
            customApiKey;

          if (registered.requiresApiKey && !resolvedKey && !customApiKey) continue;
          // Skip website-crawler sourcing pass if keywords has no domain
          if (registered.id === 'website-crawler' && !keywords.includes('.')) continue;

          try {
            const extra = await registered.generateLeads({
              campaignName,
              country,
              industry,
              keywords,
              jobTitles,
              maxLeads: countToGenerate,
              city,
              customApiKey: resolvedKey || customApiKey
            });
            for (const cand of extra) {
              if (cand.company) {
                addCandidate({
                  source: registered.name,
                  company: cand.company,
                  website: cand.enrichment?.website || '',
                  phone: cand.phone || '',
                  address: cand.enrichment?.address || `${city}, ${country}`,
                  firstName: cand.firstName,
                  lastName: cand.lastName,
                  title: cand.title,
                  email: cand.email,
                  emailStatus: cand.emailStatus,
                  emailSource: cand.emailSource,
                  verificationProvider: cand.verificationProvider,
                  emailVerifiedAt: cand.emailVerifiedAt,
                  enrichment: cand.enrichment,
                  confidenceScore: cand.confidenceScore,
                  scoreReason: cand.scoreReason,
                });
              }
            }
          } catch (err: any) {
            console.warn(`[LEAD WORKER] Provider ${registered.name} error:`, err?.message || err);
          }
        }
      }

      await this.context.updateJob(jobId, { progress: Math.max(50, currentProgressBase) }, organizationId);

      // 5. Validate websites, run Multi-Provider Email Discovery & Verification, and persist step-by-step
      let createdCount = alreadyCreated;
      let skippedCount = Number(claimedJob.skipped) || 0;
      let processedCount = Number(claimedJob.processed) || 0;

      const candidatesRetrieved = candidates.length;
      let candidatesNormalized = 0;
      let emailsDiscovered = 0;
      let verifiedEmails = 0;
      let unverifiedEmails = 0;
      let missingEmails = 0;
      let invalidRecords = 0;
      let duplicates = 0;
      let recordsRejected = 0;
      let crmLeadsCreated = 0;
      const candidateAuditLog: any[] = [];

      const candidatesToProcess = candidates;
      const totalToProcess = candidatesToProcess.length;

      for (let i = 0; i < totalToProcess && createdCount < totalWanted; i++) {
        const cand = candidatesToProcess[i];
        processedCount++;

        // 1. Reject generic / non-identifying company names with explicit rejection reason
        if (!cand.company || isGenericCompanyName(cand.company)) {
          const reason = `Rejected: generic or missing company name "${cand.company || 'Unnamed'}"`;
          console.log(`[LEAD WORKER] ${reason}`);
          invalidRecords++;
          recordsRejected++;
          candidateAuditLog.push({ company: cand.company || 'Unnamed', website: cand.website || '', action: 'REJECTED', reason });
          skippedCount++;
          await this.context.updateJob(jobId, {
            processed: processedCount,
            skipped: skippedCount,
            updatedAt: new Date().toISOString()
          }, organizationId);
          continue;
        }

        // 2. Website resolution via Serper & strict validation
        if ((!cand.website || typeof cand.website !== 'string' || !cand.website.trim()) && serperKey) {
          const resolvedSite = await findOfficialWebsite(cand.company, serperKey);
          if (resolvedSite) {
            cand.website = resolvedSite;
          }
        }
        if (!cand.website || typeof cand.website !== 'string' || !cand.website.trim()) {
          const reason = `Rejected: missing official website URL for "${cand.company}"`;
          console.log(`[LEAD WORKER] ${reason}`);
          invalidRecords++;
          recordsRejected++;
          candidateAuditLog.push({ company: cand.company, website: '', action: 'REJECTED', reason });
          skippedCount++;
          await this.context.updateJob(jobId, {
            processed: processedCount,
            skipped: skippedCount,
            updatedAt: new Date().toISOString()
          }, organizationId);
          continue;
        }

        const valResult = await validateWebsite(cand.website);
        if (!valResult.isValid || !valResult.domain) {
          const reason = `Rejected: website validation failed for "${cand.company}" (${valResult.reason})`;
          console.log(`[LEAD WORKER] ${reason}`);
          invalidRecords++;
          recordsRejected++;
          candidateAuditLog.push({ company: cand.company, website: cand.website, action: 'REJECTED', reason });
          skippedCount++;
          await this.context.updateJob(jobId, {
            processed: processedCount,
            skipped: skippedCount,
            updatedAt: new Date().toISOString()
          }, organizationId);
          continue;
        }

        candidatesNormalized++;
        const companyClean = cand.company.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

        // 3. Deduplication check against tenant records
        const normCompany = normalizeString(cand.company);
        const normWebsite = normalizeString(cand.website);
        if (normCompany && seenCompanies.has(normCompany)) {
          const reason = `Rejected: duplicate company record "${cand.company}"`;
          console.log(`[LEAD WORKER] ${reason}`);
          duplicates++;
          recordsRejected++;
          candidateAuditLog.push({ company: cand.company, website: cand.website, action: 'REJECTED', reason });
          skippedCount++;
          await this.context.updateJob(jobId, { processed: processedCount, skipped: skippedCount, updatedAt: new Date().toISOString() }, organizationId);
          continue;
        }
        if (normWebsite && seenWebsites.has(normWebsite)) {
          const reason = `Rejected: duplicate website domain "${cand.website}"`;
          console.log(`[LEAD WORKER] ${reason}`);
          duplicates++;
          recordsRejected++;
          candidateAuditLog.push({ company: cand.company, website: cand.website, action: 'REJECTED', reason });
          skippedCount++;
          await this.context.updateJob(jobId, { processed: processedCount, skipped: skippedCount, updatedAt: new Date().toISOString() }, organizationId);
          continue;
        }
        seenCompanies.add(normCompany);
        seenWebsites.add(normWebsite);

        // 4. Multi-provider Email Discovery & Verification
        let discovery: Awaited<ReturnType<typeof discoverAndVerifyLeadEmail>>;
        try {
          discovery = await discoverAndVerifyLeadEmail({
            company: cand.company,
            website: cand.website,
            firstName: cand.firstName,
            lastName: cand.lastName,
            existingEmail: cand.email || undefined,
            existingEmailSource: cand.emailSource || cand.source,
            existingEmailVerified: cand.emailStatus === 'VERIFIED' && isUsableEmailFormat(cand.email),
            keys: { hunterKey, apolloKey, pdlKey, clearbitKey, serperKey },
            diagnostics: runDiagnostics,
          });
        } catch (discErr: any) {
          console.warn(`[LEAD WORKER] Email discovery failed/timed out for "${cand.company}":`, discErr?.message || discErr);
          discovery = {
            email: '',
            emailStatus: 'EMAIL_NOT_FOUND',
            emailSource: 'NONE',
            discoveredEmails: [],
            diagnostics: [`Email discovery error/timeout: ${discErr?.message || String(discErr)}`],
          };
        }

        const email = discovery.email || '';
        const emailStatus = discovery.emailStatus;
        const emailSource = discovery.emailSource;
        const verificationProvider = discovery.verificationProvider;
        const emailVerifiedAt = discovery.emailVerifiedAt;

        if (email && isUsableEmailFormat(email)) {
          emailsDiscovered++;
          if (emailStatus === 'VERIFIED') verifiedEmails++;
          else if (emailStatus === 'UNVERIFIED' || emailStatus === 'RISKY') unverifiedEmails++;

          if (seenEmails.has(normalizeString(email))) {
            const reason = `Rejected: duplicate email address "${email}"`;
            console.log(`[LEAD WORKER] ${reason}`);
            duplicates++;
            recordsRejected++;
            candidateAuditLog.push({ company: cand.company, website: cand.website, email, action: 'REJECTED', reason });
            skippedCount++;
            await this.context.updateJob(jobId, { processed: processedCount, skipped: skippedCount, updatedAt: new Date().toISOString() }, organizationId);
            continue;
          }
          seenEmails.add(normalizeString(email));
        } else {
          missingEmails++;
        }

        const leadScoreResult = calculateLeadScore({
          company: cand.company,
          phone: cand.phone,
          title: cand.title || discovery.contactTitle,
          enrichment: {
            industry,
            website: discovery.officialWebsite || cand.website,
            address: cand.address
          }
        });

        const newLeadId = `lead_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const noteItem: LeadNote = {
          id: `note_${Date.now()}`,
          text: `Sourced asynchronously via background job ${jobId}. Provider: ${cand.source}. Email Status: ${email && isUsableEmailFormat(email) ? emailStatus : 'EMAIL_NOT_FOUND'}. Sourcing query: "${query}".`,
          createdAt: new Date().toISOString()
        };
        const timelineItem: LeadTimelineEvent = {
          id: `time_${Date.now()}`,
          event: 'Lead Sourced Asynchronously',
          details: `Generated via background worker job ${jobId}. Email: ${email && isUsableEmailFormat(email) ? email : 'EMAIL_NOT_FOUND'} [${email && isUsableEmailFormat(email) ? emailStatus : 'EMAIL_NOT_FOUND'}].`,
          createdAt: new Date().toISOString()
        };

        const effectiveEmail = email && isUsableEmailFormat(email) ? email : '';
        const effectiveEmailStatus = email && isUsableEmailFormat(email) ? emailStatus : 'EMAIL_NOT_FOUND';

        const leadRecord: Lead & { organizationId: string; userId?: string; assignedToId?: string; isShared?: boolean } = {
          id: newLeadId,
          organizationId: organizationId,
          userId: claimedJob.userId || criteria.userId || undefined,
          assignedToId: claimedJob.userId || criteria.userId || undefined,
          campaignId: claimedJob.campaignId || criteria.campaignId || undefined,
          isShared: false,
          firstName: cand.firstName || discovery.contactFirstName || '',
          lastName: cand.lastName || discovery.contactLastName || '',
          title: cand.title || discovery.contactTitle || '',
          email: effectiveEmail,
          emailStatus: effectiveEmailStatus,
          emailSource: effectiveEmail ? emailSource : 'NONE',
          verificationProvider: effectiveEmail ? verificationProvider : undefined,
          emailVerifiedAt: effectiveEmail ? emailVerifiedAt : undefined,
          phone: cand.phone || '',
          company: cand.company,
          status: 'NEW',
          source: cand.source || 'Lead Engine AI Worker',
          leadScore: leadScoreResult.score,
          confidenceScore: cand.confidenceScore || leadScoreResult.numericScore,
          scoreReason: cand.scoreReason || leadScoreResult.reason,
          tags: [industry, country, 'AI Verified', 'Async Sourced'].filter(Boolean),
          notesList: [noteItem],
          timelineList: [timelineItem],
          tasksList: [],
          enrichment: {
            ...(cand.enrichment || {}),
            industry,
            country,
            website: discovery.officialWebsite || cand.website,
            address: cand.address || `${city}, ${country}`,
            companySize: cand.enrichment?.companySize || criteria.employeeRange || '',
            annualRevenue: cand.enrichment?.annualRevenue || criteria.revenueRange || '',
            socialLinks: cand.enrichment?.socialLinks || (companyClean ? [`https://linkedin.com/company/${companyClean}`] : [])
          },
          createdAt: new Date().toISOString(),
          lastUpdated: new Date().toISOString()
        };

        try {
          const inserted = await this.context.insertLead(leadRecord);
          createdCount++;
          crmLeadsCreated++;
          candidateAuditLog.push({
            company: cand.company,
            website: cand.website,
            email: effectiveEmail || 'NONE',
            emailStatus: effectiveEmailStatus,
            action: 'SAVED',
            reason: effectiveEmail ? `Saved with ${effectiveEmailStatus} email` : 'Valid business lead saved with EMAIL_NOT_FOUND'
          });

          // Trigger outreach automation only if email is active/eligible
          if (this.context.triggerOutreachAutomation && inserted.id && effectiveEmail && isGeneratedLeadEmailEligible(effectiveEmail, effectiveEmailStatus)) {
            this.context.triggerOutreachAutomation(inserted.id);
          }
        } catch (insErr: any) {
          console.error(`[LEAD WORKER] Failed to insert lead for company "${cand.company}":`, insErr);
          skippedCount++;
        }

        // Calculate progress based on created leads towards target
        const currentProgress = Math.min(Math.floor((createdCount / totalWanted) * 100), 98);
        await this.context.updateJob(jobId, {
          progress: currentProgress,
          processed: processedCount,
          created: createdCount,
          skipped: skippedCount,
          updatedAt: new Date().toISOString()
        }, organizationId);
      }

      globalProviderDiagnostics.mergeFrom(runDiagnostics);
      const diagnosticsSnapshot = runDiagnostics.getSnapshot();

      // 6. Transition state to COMPLETED with filtering diagnostics summary
      console.log(`[LEAD WORKER] Job ${jobId} finished. Created: ${createdCount}/${totalWanted}, Processed: ${processedCount}, CRM Leads Created: ${crmLeadsCreated}, Records Rejected: ${recordsRejected}.`);

      const completedAt = new Date().toISOString();
      await this.context.updateJob(jobId, {
        status: 'COMPLETED',
        progress: 100,
        processed: processedCount,
        created: createdCount,
        skipped: skippedCount,
        providerDiagnostics: [
          ...diagnosticsSnapshot,
          {
            type: 'FILTER_DIAGNOSTICS',
            queuedAt,
            runningAt,
            runningProgress: Math.max(50, currentProgressBase),
            completedAt,
            candidatesRetrieved,
            candidatesNormalized,
            emailsDiscovered,
            verifiedEmails,
            unverifiedEmails,
            missingEmails,
            invalidRecords,
            duplicates,
            recordsRejected,
            crmLeadsCreated,
            candidateAuditLog
          }
        ],
        errorMessage: null,
        updatedAt: completedAt
      }, organizationId);

      return await this.context.getJobById(jobId, organizationId);

    } catch (error: any) {
      console.error(`[LEAD WORKER] Error executing job ${jobId}:`, error);
      await this.context.updateJob(jobId, {
        status: 'FAILED',
        errorMessage: error.message || String(error),
        updatedAt: new Date().toISOString()
      }, organizationId);
      return await this.context.getJobById(jobId, organizationId);
    }
  }
}
