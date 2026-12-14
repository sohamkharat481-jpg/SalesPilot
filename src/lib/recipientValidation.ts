import { Lead } from '../types';

export type RecipientMatchStatus =
  | 'VERIFIED_MATCH'
  | 'GENERIC_SUPPORT'
  | 'AGGREGATOR_MISMATCH'
  | 'UNCERTAIN_ASSOCIATION'
  | 'MISMATCH_BLOCKED';

/**
 * Aggregator, directory, food delivery, and booking platform domains.
 * Pitches intended for an individual business must NEVER be dispatched to these domains.
 */
export const KNOWN_AGGREGATOR_DOMAINS = new Set<string>([
  'eazydiner.com',
  'eazydiner.in',
  'magicpin.in',
  'magicpin.com',
  'zomato.com',
  'zomato.in',
  'swiggy.com',
  'swiggy.in',
  'dineout.co.in',
  'dineout.com',
  'petpooja.com',
  'dotpe.in',
  'mydukaan.io',
  'dukaan.com',
  'opentable.com',
  'opentable.co.uk',
  'opentable.de',
  'opentable.jp',
  'resy.com',
  'doordash.com',
  'ubereats.com',
  'grubhub.com',
  'deliveroo.co.uk',
  'deliveroo.com',
  'foodpanda.com',
  'foodpanda.in',
  'menulog.com.au',
  'justdial.com',
  'sulekha.com',
  'indiamart.com',
  'tradeindia.com',
  'yellowpages.com',
  'yelp.com',
  'tripadvisor.com',
  'tripadvisor.in',
  'tripadvisor.co.uk',
  'bark.com',
  'thumbtack.com',
  'angi.com',
  'angieslist.com',
  'fresha.com',
  'treatwell.com',
  'treatwell.co.uk',
  'booksy.com',
  'vagaro.com',
  'mindbodyonline.com',
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'google.com',
  'maps.google.com',
]);

/**
 * Common generic support and role-based prefixes
 */
export const GENERIC_SUPPORT_PREFIXES = new Set<string>([
  'support',
  'care',
  'customercare',
  'help',
  'helpdesk',
  'info',
  'contact',
  'contactus',
  'admin',
  'billing',
  'office',
  'hello',
  'enquiry',
  'enquiries',
  'inquiry',
  'inquiries',
  'feedback',
  'team',
  'service',
  'services',
  'reservations',
  'booking',
  'bookings',
  'partner',
  'partners',
  'operations',
  'desk',
  'general',
  'frontdesk',
]);

/**
 * Free consumer webmail domains
 */
export const FREE_WEBMAIL_DOMAINS = new Set<string>([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'protonmail.com',
  'proton.me',
  'rediffmail.com',
  'zoho.com',
  'aol.com',
]);

export interface RecipientMatchEvaluation {
  leadId: string;
  businessName: string;
  email: string;
  website: string;
  source: string;
  matchStatus: RecipientMatchStatus;
  isSafeToDispatch: boolean;
  requiresManualApproval: boolean;
  reason: string;
  domain: string;
  localPart: string;
  isGenericRole: boolean;
  isAggregatorDomain: boolean;
  aggregatorPlatformName?: string;
}

export interface RecipientBatchEvaluationResult {
  total: number;
  verifiedCount: number;
  genericSupportCount: number;
  aggregatorMismatchCount: number;
  uncertainCount: number;
  blockedCount: number;
  safeToDispatchCount: number;
  hasFatalMismatches: boolean;
  fatalMismatchLeads: RecipientMatchEvaluation[];
  evaluations: Record<string, RecipientMatchEvaluation>;
}

/**
 * Normalizes domain string from URL or email hostname
 */
export function normalizeDomain(input?: string | null): string {
  if (!input || typeof input !== 'string') return '';
  let str = input.trim().toLowerCase();
  if (str.includes('@')) {
    str = str.split('@').pop() || '';
  }
  str = str.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].split(':')[0];
  return str.trim();
}

/**
 * Extracts registrable root domain (e.g. magicpin.in from www.magicpin.in, or eazydiner.com)
 */
export function getRegistrableRootDomain(domain: string): string {
  const clean = normalizeDomain(domain);
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;

  const multiTlds = new Set([
    'co.in', 'org.in', 'net.in', 'co.uk', 'org.uk', 'com.au', 'net.au', 'co.jp', 'com.sg'
  ]);
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (multiTlds.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

/**
 * Determines whether a domain belongs to a known aggregator, booking platform, or directory.
 */
export function isAggregatorOrDirectoryDomain(domainOrUrl: string): boolean {
  const norm = normalizeDomain(domainOrUrl);
  if (!norm) return false;
  const root = getRegistrableRootDomain(norm);
  if (KNOWN_AGGREGATOR_DOMAINS.has(norm) || KNOWN_AGGREGATOR_DOMAINS.has(root)) {
    return true;
  }
  for (const agg of KNOWN_AGGREGATOR_DOMAINS) {
    if (norm === agg || norm.endsWith(`.${agg}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Identifies human-readable platform name from domain
 */
export function getAggregatorPlatformName(domainOrUrl: string): string {
  const root = getRegistrableRootDomain(domainOrUrl);
  const nameMap: Record<string, string> = {
    'eazydiner.com': 'EazyDiner',
    'eazydiner.in': 'EazyDiner',
    'magicpin.in': 'Magicpin',
    'magicpin.com': 'Magicpin',
    'zomato.com': 'Zomato',
    'zomato.in': 'Zomato',
    'swiggy.com': 'Swiggy',
    'swiggy.in': 'Swiggy',
    'dineout.co.in': 'Dineout',
    'dineout.com': 'Dineout',
    'petpooja.com': 'Petpooja',
    'dotpe.in': 'DotPe',
    'opentable.com': 'OpenTable',
    'resy.com': 'Resy',
    'doordash.com': 'DoorDash',
    'ubereats.com': 'Uber Eats',
    'grubhub.com': 'Grubhub',
    'justdial.com': 'Justdial',
    'sulekha.com': 'Sulekha',
    'indiamart.com': 'IndiaMART',
    'tripadvisor.com': 'TripAdvisor',
    'yelp.com': 'Yelp',
  };
  return nameMap[root] || root;
}

/**
 * Checks if email has a generic role or support mailbox prefix
 */
export function isGenericSupportEmail(email: string): boolean {
  if (!email || !email.includes('@')) return false;
  const localPart = email.split('@')[0].toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  if (GENERIC_SUPPORT_PREFIXES.has(localPart)) return true;
  for (const prefix of GENERIC_SUPPORT_PREFIXES) {
    if (localPart === prefix || localPart.startsWith(`${prefix}_`) || localPart.startsWith(`${prefix}.`)) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts meaningful clean brand tokens from a company name
 */
export function extractCompanyBrandTokens(companyName?: string): string[] {
  if (!companyName) return [];
  const noiseWords = new Set([
    'the', 'restaurant', 'cafe', 'bar', 'lounge', 'dining', 'kitchen', 'hotel', 'resort',
    'bistro', 'food', 'foods', 'hospitality', 'pvt', 'ltd', 'private', 'limited', 'inc',
    'co', 'corp', 'corporation', 'enterprises', 'group', 'services', 'solutions', 'india'
  ]);
  return companyName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 3 && !noiseWords.has(t));
}

/**
 * Authoritatively evaluates recipient match against intended business lead
 */
export function evaluateRecipientMatch(
  lead: Partial<Lead>,
  overrideEmail?: string
): RecipientMatchEvaluation {
  const leadId = lead.id || 'unknown';
  const businessName = (lead.company || (lead as any).companyName || lead.name || 'Unnamed Business').trim();
  const email = (overrideEmail || lead.email || '').trim().toLowerCase();
  const website = lead.website || lead.enrichment?.website || '';
  const source = lead.emailSource || (lead as any).source || 'CRM';

  if (!email || !email.includes('@')) {
    return {
      leadId,
      businessName,
      email,
      website,
      source,
      matchStatus: 'MISMATCH_BLOCKED',
      isSafeToDispatch: false,
      requiresManualApproval: false,
      reason: 'No valid recipient email address present.',
      domain: '',
      localPart: '',
      isGenericRole: false,
      isAggregatorDomain: false
    };
  }

  const [localPart, emailDomainRaw] = email.split('@');
  const emailDomain = normalizeDomain(emailDomainRaw);
  const emailRoot = getRegistrableRootDomain(emailDomain);
  const websiteDomain = normalizeDomain(website);
  const websiteRoot = websiteDomain ? getRegistrableRootDomain(websiteDomain) : '';

  const isAggregator = isAggregatorOrDirectoryDomain(emailDomain) || isAggregatorOrDirectoryDomain(websiteDomain);
  const isGeneric = isGenericSupportEmail(email);
  const isWebmail = FREE_WEBMAIL_DOMAINS.has(emailDomain) || FREE_WEBMAIL_DOMAINS.has(emailRoot);

  // 1. FATAL AGGREGATOR MISMATCH: Recipient email is on a known aggregator/directory platform
  if (isAggregatorOrDirectoryDomain(emailDomain)) {
    const platformName = getAggregatorPlatformName(emailDomain);
    return {
      leadId,
      businessName,
      email,
      website,
      source,
      matchStatus: 'AGGREGATOR_MISMATCH',
      isSafeToDispatch: false,
      requiresManualApproval: false,
      reason: `Recipient email belongs to ${platformName} (${emailDomain}), NOT the intended business "${businessName}". Sending pitches to platform support desks is strictly prohibited.`,
      domain: emailDomain,
      localPart,
      isGenericRole: isGeneric,
      isAggregatorDomain: true,
      aggregatorPlatformName: platformName
    };
  }

  // 2. Lead's website itself is an aggregator listing (e.g. eazydiner.com/guwahati/...) but email is NOT aggregator
  // If email domain contradicts, block or require review
  const isWebsiteAggregator = isAggregatorOrDirectoryDomain(websiteDomain);

  // 3. Domain matching evaluation
  const companyTokens = extractCompanyBrandTokens(businessName);
  const emailBrandToken = emailRoot.split('.')[0].replace(/[^a-z0-9]/g, '');

  const domainHasBrandMatch = companyTokens.some(token => emailBrandToken.includes(token));
  const websiteMatchesEmail = websiteRoot && emailRoot === websiteRoot && !isWebsiteAggregator;

  // 4. Check if manually confirmed by user or verified in CRM
  const isManuallyApproved = Boolean(
    (lead as any).recipientVerified || 
    (lead as any).manualApproval || 
    (lead as any).matchConfirmed ||
    lead.emailStatus === 'VERIFIED' ||
    (lead as any).status === 'QUALIFIED'
  );

  // 5. Categorize based on match confidence
  if (websiteMatchesEmail || domainHasBrandMatch) {
    if (isGeneric) {
      return {
        leadId,
        businessName,
        email,
        website,
        source,
        matchStatus: 'GENERIC_SUPPORT',
        isSafeToDispatch: true, // Safe because domain verified matches company
        requiresManualApproval: !isManuallyApproved,
        reason: `Generic role address (${email}) on verified domain for "${businessName}". Delivery allowed with notice.`,
        domain: emailDomain,
        localPart,
        isGenericRole: true,
        isAggregatorDomain: false
      };
    }

    return {
      leadId,
      businessName,
      email,
      website,
      source,
      matchStatus: 'VERIFIED_MATCH',
      isSafeToDispatch: true,
      requiresManualApproval: false,
      reason: `Verified corporate domain match for "${businessName}" (${emailDomain}).`,
      domain: emailDomain,
      localPart,
      isGenericRole: false,
      isAggregatorDomain: false
    };
  }

  // 6. Free webmail (@gmail.com, etc.)
  if (isWebmail) {
    const localHasBrand = companyTokens.some(token => localPart.includes(token));
    if (localHasBrand) {
      return {
        leadId,
        businessName,
        email,
        website,
        source,
        matchStatus: 'UNCERTAIN_ASSOCIATION',
        isSafeToDispatch: isManuallyApproved,
        requiresManualApproval: true,
        reason: `Webmail address (${email}) contains business token, but lacks custom corporate domain. Review recommended.`,
        domain: emailDomain,
        localPart,
        isGenericRole: false,
        isAggregatorDomain: false
      };
    }

    return {
      leadId,
      businessName,
      email,
      website,
      source,
      matchStatus: 'UNCERTAIN_ASSOCIATION',
      isSafeToDispatch: isManuallyApproved,
      requiresManualApproval: true,
      reason: `Consumer webmail (${email}) does not match verified domain for "${businessName}". Manual approval required.`,
      domain: emailDomain,
      localPart,
      isGenericRole: false,
      isAggregatorDomain: false
    };
  }

  // 7. Generic support on unknown domain
  if (isGeneric) {
    return {
      leadId,
      businessName,
      email,
      website,
      source,
      matchStatus: 'GENERIC_SUPPORT',
      isSafeToDispatch: isManuallyApproved,
      requiresManualApproval: true,
      reason: `Generic role address on unverified domain (${emailDomain}). Review required.`,
      domain: emailDomain,
      localPart,
      isGenericRole: true,
      isAggregatorDomain: false
    };
  }

  // 8. Custom domain with no token match
  // If company tokens exist and domain completely mismatches, treat as UNCERTAIN or MISMATCH
  if (companyTokens.length > 0 && !domainHasBrandMatch) {
    return {
      leadId,
      businessName,
      email,
      website,
      source,
      matchStatus: 'UNCERTAIN_ASSOCIATION',
      isSafeToDispatch: isManuallyApproved,
      requiresManualApproval: true,
      reason: `Domain "${emailDomain}" does not match business name tokens for "${businessName}". Manual confirmation required.`,
      domain: emailDomain,
      localPart,
      isGenericRole: false,
      isAggregatorDomain: false
    };
  }

  // Default: Verified Match for valid corporate domain
  return {
    leadId,
    businessName,
    email,
    website,
    source,
    matchStatus: 'VERIFIED_MATCH',
    isSafeToDispatch: true,
    requiresManualApproval: false,
    reason: `Corporate email address for "${businessName}".`,
    domain: emailDomain,
    localPart,
    isGenericRole: false,
    isAggregatorDomain: false
  };
}

/**
 * Batch evaluates all target leads for a campaign
 */
export function evaluateRecipientBatch(leads: Array<Partial<Lead>>): RecipientBatchEvaluationResult {
  const evaluations: Record<string, RecipientMatchEvaluation> = {};
  const fatalMismatchLeads: RecipientMatchEvaluation[] = [];

  let verifiedCount = 0;
  let genericSupportCount = 0;
  let aggregatorMismatchCount = 0;
  let uncertainCount = 0;
  let blockedCount = 0;
  let safeToDispatchCount = 0;

  for (const lead of leads) {
    const evalResult = evaluateRecipientMatch(lead);
    evaluations[evalResult.leadId] = evalResult;

    switch (evalResult.matchStatus) {
      case 'VERIFIED_MATCH':
        verifiedCount++;
        break;
      case 'GENERIC_SUPPORT':
        genericSupportCount++;
        break;
      case 'AGGREGATOR_MISMATCH':
        aggregatorMismatchCount++;
        fatalMismatchLeads.push(evalResult);
        break;
      case 'UNCERTAIN_ASSOCIATION':
        uncertainCount++;
        break;
      case 'MISMATCH_BLOCKED':
        blockedCount++;
        fatalMismatchLeads.push(evalResult);
        break;
    }

    if (evalResult.isSafeToDispatch) {
      safeToDispatchCount++;
    }
  }

  return {
    total: leads.length,
    verifiedCount,
    genericSupportCount,
    aggregatorMismatchCount,
    uncertainCount,
    blockedCount,
    safeToDispatchCount,
    hasFatalMismatches: fatalMismatchLeads.length > 0,
    fatalMismatchLeads,
    evaluations
  };
}
