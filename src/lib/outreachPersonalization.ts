import { Lead } from '../types';

export interface SenderProfileContext {
  senderDisplayName?: string;
  senderName?: string;
  senderFirstName?: string;
  businessName?: string;
  website?: string;
  jobTitle?: string;
  senderJobTitle?: string;
  signature?: string;
  senderEmail?: string;
}

export interface RenderedCopyResult {
  text: string;
  unresolvedPlaceholders: string[];
  missingRequiredFields: string[];
  resolvedTokens: Record<string, string>;
  isValid: boolean;
  error?: string;
}

export interface PersonalizationOptions {
  allowFallbacks?: boolean;
  preview?: boolean;
  requireCompany?: boolean;
  allowCompanyFallback?: boolean;
  sender?: SenderProfileContext;
}

/**
 * Extracts first name from lead or full name string
 */
export function extractFirstName(lead: Partial<Lead>): string {
  if (lead.firstName && lead.firstName.trim()) return lead.firstName.trim();
  if (lead.name && lead.name.trim()) {
    const parts = lead.name.trim().split(/\s+/);
    return parts[0] || '';
  }
  return '';
}

/**
 * Extracts last name from lead or full name string
 */
export function extractLastName(lead: Partial<Lead>): string {
  if (lead.lastName && lead.lastName.trim()) return lead.lastName.trim();
  if (lead.name && lead.name.trim()) {
    const parts = lead.name.trim().split(/\s+/);
    if (parts.length > 1) {
      return parts.slice(1).join(' ');
    }
  }
  return '';
}

/**
 * Extracts full name
 */
export function extractFullName(lead: Partial<Lead>): string {
  if (lead.name && lead.name.trim()) return lead.name.trim();
  const first = extractFirstName(lead);
  const last = extractLastName(lead);
  if (first && last) return `${first} ${last}`;
  return first || last || '';
}

/**
 * Extracts company name
 */
export function extractCompany(lead: Partial<Lead>): string {
  const c = lead.company || (lead as any).companyName || '';
  const trimmed = typeof c === 'string' ? c.trim() : '';
  const genericPlaceholders = new Set(['n/a', 'na', 'none', 'unknown', 'null', 'undefined', '-']);
  if (genericPlaceholders.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

/**
 * Extracts job title
 */
export function extractJobTitle(lead: Partial<Lead>): string {
  return lead.title || (lead as any).jobTitle || (lead as any).role || '';
}

/**
 * Extracts location
 */
export function extractLocation(lead: Partial<Lead>): string {
  if (lead.city && lead.country) return `${lead.city}, ${lead.country}`;
  return lead.city || lead.country || (lead as any).location || '';
}

/**
 * Cleanly formats a consistent, professional sender signature
 */
export function formatSenderSignature(sender?: SenderProfileContext): string {
  if (!sender) return '';
  if (sender.signature && sender.signature.trim()) {
    return sender.signature.trim();
  }

  const lines: string[] = [];
  const name = (sender.senderDisplayName || sender.senderName || '').trim();
  if (name) lines.push(name);

  const title = sender.jobTitle?.trim() || '';
  const company = sender.businessName?.trim() || '';
  if (title && company) {
    lines.push(`${title} | ${company}`);
  } else if (title) {
    lines.push(title);
  } else if (company) {
    lines.push(company);
  }

  if (sender.website && sender.website.trim()) {
    lines.push(sender.website.trim());
  }

  return lines.join('\n');
}

/**
 * Normalizes legacy square-bracket [Company] and single-brace {company} placeholders
 * into canonical double-curly format {{Company}} before rendering.
 */
export function normalizePlaceholders(template: string): string {
  if (!template) return '';

  let normalized = template;

  // 1. Composite placeholders
  normalized = normalized.replace(/\[\s*(?:Company\s*[\/\-_|]\s*Industry|CompanyOrIndustry)\s*\]/gi, '{{Company/Industry}}');
  normalized = normalized.replace(/(?<!\{)\{\s*(?:Company\s*[\/\-_|]\s*Industry|CompanyOrIndustry)\s*\}(?!\})/gi, '{{Company/Industry}}');
  normalized = normalized.replace(/\{\{\s*(?:Company\s*[\/\-_|]\s*Industry|company\s*[\/\-_|]\s*industry|CompanyOrIndustry)\s*\}\}/gi, '{{Company/Industry}}');

  // 2. Lead recipient tokens
  // Company
  normalized = normalized.replace(/\[\s*company(?:\s*name)?\s*\]/gi, '{{Company}}');
  normalized = normalized.replace(/\[\s*organization\s*\]/gi, '{{Company}}');
  normalized = normalized.replace(/(?<!\{)\{company(?:\s*_?name)?\}(?!\})/gi, '{{Company}}');
  normalized = normalized.replace(/\{\{\s*company(?:_name)?\s*\}\}/gi, '{{Company}}');
  normalized = normalized.replace(/\{\{\s*organization\s*\}\}/gi, '{{Company}}');

  // First Name
  normalized = normalized.replace(/\[\s*first(?:\s*name)?\s*\]/gi, '{{FirstName}}');
  normalized = normalized.replace(/\[\s*fname\s*\]/gi, '{{FirstName}}');
  normalized = normalized.replace(/(?<!\{)\{first_?name\}(?!\})/gi, '{{FirstName}}');
  normalized = normalized.replace(/(?<!\{)\{fname\}(?!\})/gi, '{{FirstName}}');
  normalized = normalized.replace(/\{\{\s*first_?name\s*\}\}/gi, '{{FirstName}}');
  normalized = normalized.replace(/\{\{\s*fname\s*\}\}/gi, '{{FirstName}}');

  // Last Name
  normalized = normalized.replace(/\[\s*last(?:\s*name)?\s*\]/gi, '{{LastName}}');
  normalized = normalized.replace(/\[\s*lname\s*\]/gi, '{{LastName}}');
  normalized = normalized.replace(/(?<!\{)\{last_?name\}(?!\})/gi, '{{LastName}}');
  normalized = normalized.replace(/(?<!\{)\{lname\}(?!\})/gi, '{{LastName}}');
  normalized = normalized.replace(/\{\{\s*last_?name\s*\}\}/gi, '{{LastName}}');
  normalized = normalized.replace(/\{\{\s*lname\s*\}\}/gi, '{{LastName}}');

  // Full Name
  normalized = normalized.replace(/\[\s*full(?:\s*name)?\s*\]/gi, '{{FullName}}');
  normalized = normalized.replace(/\[\s*name\s*\]/gi, '{{FullName}}');
  normalized = normalized.replace(/(?<!\{)\{full_?name\}(?!\})/gi, '{{FullName}}');
  normalized = normalized.replace(/(?<!\{)\{name\}(?!\})/gi, '{{FullName}}');
  normalized = normalized.replace(/\{\{\s*full_?name\s*\}\}/gi, '{{FullName}}');

  // Job Title
  normalized = normalized.replace(/\[\s*(?:job\s*)?title\s*\]/gi, '{{JobTitle}}');
  normalized = normalized.replace(/\[\s*role\s*\]/gi, '{{JobTitle}}');
  normalized = normalized.replace(/(?<!\{)\{(?:job_?)?title\}(?!\})/gi, '{{JobTitle}}');
  normalized = normalized.replace(/(?<!\{)\{role\}(?!\})/gi, '{{JobTitle}}');
  normalized = normalized.replace(/\{\{\s*(?:job_?)?title\s*\}\}/gi, '{{JobTitle}}');
  normalized = normalized.replace(/\{\{\s*role\s*\}\}/gi, '{{JobTitle}}');

  // Industry
  normalized = normalized.replace(/\[\s*industry\s*\]/gi, '{{Industry}}');
  normalized = normalized.replace(/\[\s*sector\s*\]/gi, '{{Industry}}');
  normalized = normalized.replace(/(?<!\{)\{industry\}(?!\})/gi, '{{Industry}}');
  normalized = normalized.replace(/(?<!\{)\{sector\}(?!\})/gi, '{{Industry}}');
  normalized = normalized.replace(/\{\{\s*industry\s*\}\}/gi, '{{Industry}}');
  normalized = normalized.replace(/\{\{\s*sector\s*\}\}/gi, '{{Industry}}');

  // Website
  normalized = normalized.replace(/\[\s*(?:company\s*)?website\s*\]/gi, '{{Website}}');
  normalized = normalized.replace(/\[\s*url\s*\]/gi, '{{Website}}');
  normalized = normalized.replace(/(?<!\{)\{(?:company_?)?website\}(?!\})/gi, '{{Website}}');
  normalized = normalized.replace(/(?<!\{)\{url\}(?!\})/gi, '{{Website}}');
  normalized = normalized.replace(/\{\{\s*(?:company_?)?website\s*\}\}/gi, '{{Website}}');
  normalized = normalized.replace(/\{\{\s*url\s*\}\}/gi, '{{Website}}');

  // Location / City / Country
  normalized = normalized.replace(/\[\s*location\s*\]/gi, '{{Location}}');
  normalized = normalized.replace(/(?<!\{)\{location\}(?!\})/gi, '{{Location}}');
  normalized = normalized.replace(/\{\{\s*location\s*\}\}/gi, '{{Location}}');

  normalized = normalized.replace(/\[\s*city\s*\]/gi, '{{City}}');
  normalized = normalized.replace(/(?<!\{)\{city\}(?!\})/gi, '{{City}}');
  normalized = normalized.replace(/\{\{\s*city\s*\}\}/gi, '{{City}}');

  normalized = normalized.replace(/\[\s*country\s*\]/gi, '{{Country}}');
  normalized = normalized.replace(/(?<!\{)\{country\}(?!\})/gi, '{{Country}}');
  normalized = normalized.replace(/\{\{\s*country\s*\}\}/gi, '{{Country}}');

  // 3. Sender tokens & Signature
  normalized = normalized.replace(/\[\s*signature\s*\]/gi, '{{Signature}}');
  normalized = normalized.replace(/(?<!\{)\{signature\}(?!\})/gi, '{{Signature}}');
  normalized = normalized.replace(/\{\{\s*signature\s*\}\}/gi, '{{Signature}}');

  normalized = normalized.replace(/\[\s*sender(?:\s*name|\s*full\s*name)?\s*\]/gi, '{{SenderName}}');
  normalized = normalized.replace(/(?<!\{)\{sender_?(?:name|full_name)\}(?!\})/gi, '{{SenderName}}');
  normalized = normalized.replace(/\{\{\s*sender_?(?:name|full_name)\s*\}\}/gi, '{{SenderName}}');

  normalized = normalized.replace(/\[\s*sender\s*first\s*name\s*\]/gi, '{{SenderFirstName}}');
  normalized = normalized.replace(/(?<!\{)\{sender_?first_?name\}(?!\})/gi, '{{SenderFirstName}}');
  normalized = normalized.replace(/\{\{\s*sender_?first_?name\s*\}\}/gi, '{{SenderFirstName}}');

  normalized = normalized.replace(/\[\s*sender(?:\s*company|\s*business)?\s*\]/gi, '{{SenderCompany}}');
  normalized = normalized.replace(/(?<!\{)\{sender_?(?:company|business)\}(?!\})/gi, '{{SenderCompany}}');
  normalized = normalized.replace(/\{\{\s*sender_?(?:company|business)\s*\}\}/gi, '{{SenderCompany}}');

  normalized = normalized.replace(/\[\s*sender\s*website\s*\]/gi, '{{SenderWebsite}}');
  normalized = normalized.replace(/(?<!\{)\{sender_?website\}(?!\})/gi, '{{SenderWebsite}}');
  normalized = normalized.replace(/\{\{\s*sender_?website\s*\}\}/gi, '{{SenderWebsite}}');

  normalized = normalized.replace(/\[\s*sender(?:\s*title|\s*job\s*title|\s*role)?\s*\]/gi, '{{SenderTitle}}');
  normalized = normalized.replace(/(?<!\{)\{sender_?(?:title|job_title|role)\}(?!\})/gi, '{{SenderTitle}}');
  normalized = normalized.replace(/\{\{\s*sender_?(?:title|job_title|role)\s*\}\}/gi, '{{SenderTitle}}');

  return normalized;
}

/**
 * Detects any raw, unresolved placeholders in text (double braces, square brackets, or single braces)
 */
export function detectUnresolvedPlaceholders(text: string): string[] {
  if (!text) return [];

  // Match double curly braces {{...}}
  const doubleMatches = text.match(/\{\{\s*[^}]+\s*\}\}/g) || [];

  // Match legacy bracket placeholders like [Company], [First Name], [JobTitle], [UnresolvedBracket_123]
  // Note: we exclude markdown links [text](url) and numeric citations [1]
  const bracketMatches = (
    text.match(/\[\s*(?:Company|Company\s*Name|First\s*Name|FirstName|Last\s*Name|LastName|Full\s*Name|FullName|Name|Industry|Sector|Website|Company\s*Website|Job\s*Title|JobTitle|Title|Role|Location|City|Country|Signature|Sender[A-Za-z]+|[A-Za-z][A-Za-z0-9_ ]{1,40})\s*\]/gi) || []
  ).filter(match => {
    const idx = text.indexOf(match);
    if (idx >= 0 && text[idx + match.length] === '(') return false; // markdown link
    return true;
  });

  // Match single curly braces {token}
  const singleMatches = (text.match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) || []).filter(
    m => !m.startsWith('{{') && !m.endsWith('}}')
  );

  return Array.from(new Set([...doubleMatches, ...bracketMatches, ...singleMatches]));
}

/**
 * Render template with personalized tokens, strict missing-field protection,
 * legacy placeholder normalization, and configurable sender signature.
 */
export function renderPersonalizedCopy(
  template: string,
  lead: Partial<Lead>,
  options: PersonalizationOptions = {}
): RenderedCopyResult {
  if (!template) {
    return {
      text: '',
      unresolvedPlaceholders: [],
      missingRequiredFields: [],
      resolvedTokens: {},
      isValid: true
    };
  }

  const allowFallbacks = options.allowFallbacks !== false; // default true
  const allowCompanyFallback = options.allowCompanyFallback === true;
  const resolvedTokens: Record<string, string> = {};
  const missingRequiredFields: string[] = [];

  const firstName = extractFirstName(lead);
  const lastName = extractLastName(lead);
  const fullName = extractFullName(lead);
  const company = extractCompany(lead);
  const jobTitle = extractJobTitle(lead);
  const industry = lead.industry ? lead.industry.trim() : '';
  const website = lead.website ? lead.website.trim() : (lead as any).companyWebsite ? String((lead as any).companyWebsite).trim() : '';
  const location = extractLocation(lead);
  const city = lead.city ? lead.city.trim() : '';
  const country = lead.country ? lead.country.trim() : '';

  const sender = options.sender;
  const formattedSignature = formatSenderSignature(sender);
  const senderDisplayName = sender?.senderDisplayName || sender?.senderName || 'Sales Leader';
  const senderFirstName = sender?.senderFirstName || (senderDisplayName.split(/\s+/)[0] || 'Sales Leader');
  const senderCompany = sender?.businessName || 'Our Team';
  const senderWebsite = sender?.website || '';
  const senderTitle = sender?.jobTitle || 'Representative';

  // 1. Normalize legacy placeholders into canonical format before rendering
  let rendered = normalizePlaceholders(template);

  // 2. Normalize legacy hardcoded founder signatures if the active sender is different
  if (senderDisplayName && senderDisplayName !== 'Soham Kharat') {
    rendered = rendered.replace(/\bSoham\s*\|\s*SalesPilot(?:\s*AI)?/gi, `${senderDisplayName}${senderCompany ? ` | ${senderCompany}` : ''}`);
    rendered = rendered.replace(/\bSoham Kharat\b/gi, senderDisplayName);
    rendered = rendered.replace(/\bBest,\s*\n\s*Soham\b/gi, `Best,\n${senderDisplayName}`);
    rendered = rendered.replace(/\bWarmly,\s*\n\s*Soham\b/gi, `Warmly,\n${senderDisplayName}`);
  }

  // 3. Resolve composite placeholders: {{Company/Industry}}
  const hasCompanyIndustryToken = /\{\{\s*Company\/Industry\s*\}\}/i.test(rendered);
  if (hasCompanyIndustryToken) {
    if (company) {
      resolvedTokens['Company/Industry'] = company;
      rendered = rendered.replace(/\{\{\s*Company\/Industry\s*\}\}/gi, company);
    } else if (industry) {
      resolvedTokens['Company/Industry'] = industry;
      rendered = rendered.replace(/\{\{\s*Company\/Industry\s*\}\}/gi, industry);
    } else if (allowFallbacks && allowCompanyFallback) {
      resolvedTokens['Company/Industry'] = 'your company';
      rendered = rendered.replace(/\{\{\s*Company\/Industry\s*\}\}/gi, 'your company');
    } else {
      missingRequiredFields.push('Company/Industry');
    }
  }

  // 4. Resolve Company (Strict missing data protection)
  const hasCompanyToken = /\{\{\s*Company\s*\}\}/i.test(rendered);
  if (hasCompanyToken) {
    if (company) {
      resolvedTokens['Company'] = company;
      rendered = rendered.replace(/\{\{\s*Company\s*\}\}/gi, company);
    } else if (allowCompanyFallback) {
      resolvedTokens['Company'] = 'your company';
      rendered = rendered.replace(/\{\{\s*Company\s*\}\}/gi, 'your company');
    } else {
      // Company is a required field: never send raw {{Company}} or invented details
      missingRequiredFields.push('Company');
    }
  }

  // 5. Resolve First Name (Optional with natural fallback "there")
  const hasFirstNameToken = /\{\{\s*FirstName\s*\}\}/i.test(rendered);
  if (hasFirstNameToken) {
    if (firstName) {
      resolvedTokens['FirstName'] = firstName;
      rendered = rendered.replace(/\{\{\s*FirstName\s*\}\}/gi, firstName);
    } else if (allowFallbacks) {
      resolvedTokens['FirstName'] = 'there';
      rendered = rendered.replace(/\{\{\s*FirstName\s*\}\}/gi, 'there');
    } else {
      missingRequiredFields.push('FirstName');
    }
  }

  // 6. Resolve Last Name
  const hasLastNameToken = /\{\{\s*LastName\s*\}\}/i.test(rendered);
  if (hasLastNameToken) {
    resolvedTokens['LastName'] = lastName;
    rendered = rendered.replace(/\{\{\s*LastName\s*\}\}/gi, lastName);
  }

  // 7. Resolve Full Name
  const hasFullNameToken = /\{\{\s*FullName\s*\}\}/i.test(rendered);
  if (hasFullNameToken) {
    const finalFullName = fullName || firstName || (allowFallbacks ? 'there' : '');
    resolvedTokens['FullName'] = finalFullName;
    rendered = rendered.replace(/\{\{\s*FullName\s*\}\}/gi, finalFullName);
  }

  // 8. Resolve Job Title (Optional with natural fallback "your role")
  const hasJobTitleToken = /\{\{\s*JobTitle\s*\}\}/i.test(rendered);
  if (hasJobTitleToken) {
    if (jobTitle) {
      resolvedTokens['JobTitle'] = jobTitle;
      rendered = rendered.replace(/\{\{\s*JobTitle\s*\}\}/gi, jobTitle);
    } else if (allowFallbacks) {
      resolvedTokens['JobTitle'] = 'your role';
      rendered = rendered.replace(/\{\{\s*JobTitle\s*\}\}/gi, 'your role');
    } else {
      missingRequiredFields.push('JobTitle');
    }
  }

  // 9. Resolve Industry (Optional with natural fallback "your industry")
  const hasIndustryToken = /\{\{\s*Industry\s*\}\}/i.test(rendered);
  if (hasIndustryToken) {
    if (industry) {
      resolvedTokens['Industry'] = industry;
      rendered = rendered.replace(/\{\{\s*Industry\s*\}\}/gi, industry);
    } else if (allowFallbacks) {
      resolvedTokens['Industry'] = 'your industry';
      rendered = rendered.replace(/\{\{\s*Industry\s*\}\}/gi, 'your industry');
    } else {
      missingRequiredFields.push('Industry');
    }
  }

  // 10. Resolve Website (Optional with natural fallback "your website")
  const hasWebsiteToken = /\{\{\s*Website\s*\}\}/i.test(rendered);
  if (hasWebsiteToken) {
    if (website) {
      resolvedTokens['Website'] = website;
      rendered = rendered.replace(/\{\{\s*Website\s*\}\}/gi, website);
    } else if (allowFallbacks) {
      resolvedTokens['Website'] = 'your website';
      rendered = rendered.replace(/\{\{\s*Website\s*\}\}/gi, 'your website');
    } else {
      missingRequiredFields.push('Website');
    }
  }

  // 11. Resolve Location / City / Country
  const hasLocationToken = /\{\{\s*Location\s*\}\}/i.test(rendered);
  if (hasLocationToken) {
    const finalLoc = location || (allowFallbacks ? 'your area' : '');
    resolvedTokens['Location'] = finalLoc;
    rendered = rendered.replace(/\{\{\s*Location\s*\}\}/gi, finalLoc);
  }

  const hasCityToken = /\{\{\s*City\s*\}\}/i.test(rendered);
  if (hasCityToken) {
    const finalCity = city || (allowFallbacks ? 'your city' : '');
    resolvedTokens['City'] = finalCity;
    rendered = rendered.replace(/\{\{\s*City\s*\}\}/gi, finalCity);
  }

  const hasCountryToken = /\{\{\s*Country\s*\}\}/i.test(rendered);
  if (hasCountryToken) {
    const finalCountry = country || (allowFallbacks ? 'your country' : '');
    resolvedTokens['Country'] = finalCountry;
    rendered = rendered.replace(/\{\{\s*Country\s*\}\}/gi, finalCountry);
  }

  // 12. Resolve Sender Identity and Signature tokens
  const hasSignatureToken = /\{\{\s*Signature\s*\}\}/i.test(rendered);
  if (hasSignatureToken) {
    resolvedTokens['Signature'] = formattedSignature;
    rendered = rendered.replace(/\{\{\s*Signature\s*\}\}/gi, formattedSignature);
  }

  const hasSenderNameToken = /\{\{\s*SenderName\s*\}\}/i.test(rendered);
  if (hasSenderNameToken) {
    resolvedTokens['SenderName'] = senderDisplayName;
    rendered = rendered.replace(/\{\{\s*SenderName\s*\}\}/gi, senderDisplayName);
  }

  const hasSenderFirstNameToken = /\{\{\s*SenderFirstName\s*\}\}/i.test(rendered);
  if (hasSenderFirstNameToken) {
    resolvedTokens['SenderFirstName'] = senderFirstName;
    rendered = rendered.replace(/\{\{\s*SenderFirstName\s*\}\}/gi, senderFirstName);
  }

  const hasSenderCompanyToken = /\{\{\s*SenderCompany\s*\}\}/i.test(rendered);
  if (hasSenderCompanyToken) {
    resolvedTokens['SenderCompany'] = senderCompany;
    rendered = rendered.replace(/\{\{\s*SenderCompany\s*\}\}/gi, senderCompany);
  }

  const hasSenderWebsiteToken = /\{\{\s*SenderWebsite\s*\}\}/i.test(rendered);
  if (hasSenderWebsiteToken) {
    resolvedTokens['SenderWebsite'] = senderWebsite;
    rendered = rendered.replace(/\{\{\s*SenderWebsite\s*\}\}/gi, senderWebsite);
  }

  const hasSenderTitleToken = /\{\{\s*SenderTitle\s*\}\}/i.test(rendered);
  if (hasSenderTitleToken) {
    resolvedTokens['SenderTitle'] = senderTitle;
    rendered = rendered.replace(/\{\{\s*SenderTitle\s*\}\}/gi, senderTitle);
  }

  // 13. Natural grammar smoothing around fallbacks (e.g. "Hi  ," -> "Hi there,")
  rendered = rendered.replace(/\bHi\s*,\s*/gi, 'Hi there, ');
  rendered = rendered.replace(/\bHey\s*,\s*/gi, 'Hey there, ');
  rendered = rendered.replace(/\bHello\s*,\s*/gi, 'Hello there, ');

  // 14. Scan for any remaining unresolved placeholders
  const unresolvedPlaceholders = detectUnresolvedPlaceholders(rendered);
  const isValid = unresolvedPlaceholders.length === 0 && missingRequiredFields.length === 0;

  let error: string | undefined = undefined;
  if (!isValid) {
    if (missingRequiredFields.length > 0) {
      error = `Missing required personalization field: ${missingRequiredFields.join(', ')} for lead "${lead.name || lead.email || 'recipient'}".`;
    } else {
      error = `Template contains unresolved placeholders: ${unresolvedPlaceholders.join(', ')}`;
    }
  }

  return {
    text: rendered,
    unresolvedPlaceholders,
    missingRequiredFields,
    resolvedTokens,
    isValid,
    error
  };
}

/**
 * Checks whether text contains unresolved placeholders (canonical {{...}}, legacy [...], or single braces {...})
 */
export function hasUnresolvedRequiredPlaceholders(text: string): boolean {
  if (!text) return false;
  const unresolved = detectUnresolvedPlaceholders(text);
  return unresolved.length > 0;
}
