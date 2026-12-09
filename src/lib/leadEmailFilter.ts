import { Lead, LeadStatus, LeadTimelineEvent } from '../types';

export type CanonicalEmailStatus =
  | 'VERIFIED'
  | 'UNVERIFIED'
  | 'RISKY'
  | 'INVALID'
  | 'EMAIL_NOT_FOUND';

export const ALLOWED_ACTIVE_EMAIL_STATUSES: ReadonlySet<CanonicalEmailStatus> = new Set([
  'VERIFIED',
  'UNVERIFIED',
  'RISKY',
]);

export const EXCLUDED_EMAIL_STATUSES: ReadonlySet<CanonicalEmailStatus> = new Set([
  'EMAIL_NOT_FOUND',
  'INVALID',
]);

export const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const SENTINEL_EMAIL_VALUES = new Set([
  '',
  'email_not_found',
  'not_found',
  'none',
  'null',
  'undefined',
  'n/a',
  'na',
  'unknown',
  'no email',
  '-',
]);

const ASSET_EXTENSION_REGEX =
  /\.(png|jpe?g|gif|svg|webp|ico|bmp|tiff|css|js|mjs|cjs|jsx|tsx|ts|map|woff2?|ttf|eot|otf|pdf|zip|gz|tar|mp4|mp3|wav|avi|mov|xml|json)$/i;

/**
 * Validates that a string represents a syntactically usable, non-placeholder email address.
 */
export function isUsableEmailFormat(email?: string | null): boolean {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || SENTINEL_EMAIL_VALUES.has(trimmed)) return false;
  if (trimmed.length > 254) return false;
  if (!STRICT_EMAIL_REGEX.test(trimmed)) return false;

  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0 || atIdx >= 65) return false;
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);

  if (!local || !domain) return false;
  if (SENTINEL_EMAIL_VALUES.has(local)) return false;
  if (local.includes('..') || domain.includes('..')) return false;
  if (local.startsWith('.') || local.endsWith('.')) return false;
  if (domain.startsWith('.') || domain.endsWith('.')) return false;
  if (ASSET_EXTENSION_REGEX.test(domain)) return false;

  return true;
}

/**
 * Resolves the canonical email verification status for a lead or discovery record.
 *
 * - Missing or malformed email ALWAYS resolves to EMAIL_NOT_FOUND (or INVALID if explicitly marked INVALID).
 * - Explicit EMAIL_NOT_FOUND or INVALID ALWAYS excludes even if an email string is present.
 * - Unrecognized/corrupt status metadata fails closed (INVALID) so corrupt metadata cannot bypass the filter.
 * - RISKY is preserved as RISKY and never silently promoted to VERIFIED.
 * - When `requireExplicitStatus` is true (e.g. during lead generation / discovery),
 *   missing `emailStatus` metadata ALSO fails closed instead of bypassing.
 */
export function resolveLeadEmailStatus(
  record: {
    email?: string | null;
    emailStatus?: string | null;
    email_status?: string | null;
    custom_fields?: any;
    customFields?: any;
  } | null | undefined,
  options?: { requireExplicitStatus?: boolean }
): CanonicalEmailStatus {
  if (!record) return 'EMAIL_NOT_FOUND';

  const rawStatusVal =
    record.emailStatus ??
    record.email_status ??
    record.customFields?.emailStatus ??
    record.custom_fields?.emailStatus;

  const normalizedRawStatus =
    typeof rawStatusVal === 'string' && rawStatusVal.trim()
      ? rawStatusVal.trim().toUpperCase()
      : '';

  if (!isUsableEmailFormat(record.email)) {
    return normalizedRawStatus === 'INVALID' ? 'INVALID' : 'EMAIL_NOT_FOUND';
  }

  if (normalizedRawStatus) {
    if (normalizedRawStatus === 'VERIFIED') return 'VERIFIED';
    if (normalizedRawStatus === 'UNVERIFIED') return 'UNVERIFIED';
    if (normalizedRawStatus === 'RISKY') return 'RISKY';
    if (normalizedRawStatus === 'INVALID') return 'INVALID';
    if (normalizedRawStatus === 'EMAIL_NOT_FOUND') return 'EMAIL_NOT_FOUND';
    // Any unrecognized status value must fail closed rather than bypass
    return 'INVALID';
  }

  if (options?.requireExplicitStatus) {
    return 'EMAIL_NOT_FOUND';
  }

  // Legacy CRM records that already hold a valid email address without status metadata
  // default conservatively to UNVERIFIED (never VERIFIED).
  return 'UNVERIFIED';
}

/**
 * Returns true if the candidate generated during lead discovery has an available,
 * non-excluded email AND explicit non-excluded emailStatus.
 */
export function isGeneratedLeadEmailEligible(
  email?: string | null,
  emailStatus?: string | null
): boolean {
  const resolved = resolveLeadEmailStatus(
    { email, emailStatus },
    { requireExplicitStatus: true }
  );
  return ALLOWED_ACTIVE_EMAIL_STATUSES.has(resolved);
}

/**
 * Returns true if a lead/record has a usable email address and allowed email status.
 */
export function hasUsableLeadEmail(
  lead: {
    email?: string | null;
    emailStatus?: string | null;
    email_status?: string | null;
    custom_fields?: any;
    customFields?: any;
  } | null | undefined,
  options?: { requireExplicitStatus?: boolean }
): boolean {
  if (!lead) return false;
  const resolved = resolveLeadEmailStatus(lead, options);
  return ALLOWED_ACTIVE_EMAIL_STATUSES.has(resolved);
}

/**
 * Returns true if a lead has already been archived or soft-deleted.
 */
export function isLeadArchivedOrDeleted(lead: Partial<Lead> & { is_deleted?: boolean; isDeleted?: boolean } | null | undefined): boolean {
  if (!lead) return true;
  if (lead.isDeleted === true || lead.is_deleted === true) return true;
  const st = String(lead.status || '').trim().toUpperCase();
  return st === 'ARCHIVED' || st === 'DELETED';
}

/**
 * Master active Leads gate:
 * Lead must not be ARCHIVED/DELETED and must have a usable, non-excluded email.
 */
export function isLeadEligibleForActiveLeads(
  lead: (Partial<Lead> & { email_status?: string | null; is_deleted?: boolean; isDeleted?: boolean; custom_fields?: any; customFields?: any }) | null | undefined
): boolean {
  if (!lead) return false;
  if (isLeadArchivedOrDeleted(lead)) return false;
  return hasUsableLeadEmail(lead);
}

/**
 * Builds a non-destructive, reversible archive update for an existing lead whose email
 * is missing, EMAIL_NOT_FOUND, or INVALID.
 * Preserves lead history (timelineList, notesList, tasksList) and campaignId.
 */
export function buildSoftArchiveLeadUpdate(
  lead: Lead,
  reason?: string
): Partial<Lead> {
  const nowIso = new Date().toISOString();
  const resolvedStatus = resolveLeadEmailStatus(lead);
  const effectiveReason =
    reason ||
    (resolvedStatus === 'INVALID'
      ? 'Auto-archived: lead email marked INVALID.'
      : 'Auto-archived: lead has no usable email address (EMAIL_NOT_FOUND).');

  const prevStatus =
    lead.status && String(lead.status).toUpperCase() !== 'ARCHIVED'
      ? lead.status
      : lead.archivedFromStatus || 'NEW';

  const existingTimeline: LeadTimelineEvent[] = Array.isArray(lead.timelineList)
    ? [...lead.timelineList]
    : [];

  const alreadyLoggedArchive =
    String(lead.status || '').toUpperCase() === 'ARCHIVED' &&
    existingTimeline.some((e) => e.event === 'Auto-Archived (Unavailable Email)');

  if (!alreadyLoggedArchive) {
    existingTimeline.unshift({
      id: `tl_archive_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      event: 'Auto-Archived (Unavailable Email)',
      details: `Moved from active status "${prevStatus}" to ARCHIVED. ${effectiveReason} Lead history and campaign relationships preserved.`,
      createdAt: nowIso,
    });
  }

  return {
    status: 'ARCHIVED' as LeadStatus,
    emailStatus: resolvedStatus,
    archivedFromStatus: prevStatus,
    archivedAt: lead.archivedAt || nowIso,
    archiveReason: effectiveReason,
    lastUpdated: nowIso,
    timelineList: existingTimeline,
  };
}
