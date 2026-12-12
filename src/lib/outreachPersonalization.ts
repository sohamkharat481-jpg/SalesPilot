import { Lead } from '../types';

export interface RenderedCopyResult {
  text: string;
  unresolvedPlaceholders: string[];
  resolvedTokens: Record<string, string>;
  isValid: boolean;
  error?: string;
}

export interface PersonalizationOptions {
  allowFallbacks?: boolean;
  preview?: boolean;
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
  return lead.company || (lead as any).companyName || '';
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
 * Render template with personalized tokens and smart fallbacks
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
      resolvedTokens: {},
      isValid: true
    };
  }

  const allowFallbacks = options.allowFallbacks !== false; // default true
  const resolvedTokens: Record<string, string> = {};

  const firstName = extractFirstName(lead);
  const lastName = extractLastName(lead);
  const fullName = extractFullName(lead);
  const company = extractCompany(lead);
  const jobTitle = extractJobTitle(lead);
  const industry = lead.industry || '';
  const website = lead.website || (lead as any).companyWebsite || '';
  const location = extractLocation(lead);
  const city = lead.city || '';
  const country = lead.country || '';

  let rendered = template;

  // 1. Resolve composite placeholders: {{Company/Industry}}, {{Company / Industry}}, {{company_or_industry}}
  const compositeCompanyIndustryRegex = /\{\{\s*(?:Company\s*[\/\-_|]\s*Industry|company\s*[\/\-_|]\s*industry|CompanyOrIndustry)\s*\}\}/gi;
  const compositeVal = company || industry || (allowFallbacks ? 'your company' : '');
  rendered = rendered.replace(compositeCompanyIndustryRegex, () => {
    resolvedTokens['Company/Industry'] = compositeVal;
    return compositeVal;
  });

  const compositeIndustryCompanyRegex = /\{\{\s*(?:Industry\s*[\/\-_|]\s*Company|industry\s*[\/\-_|]\s*company)\s*\}\}/gi;
  const compositeIndustryVal = industry || company || (allowFallbacks ? 'your industry' : '');
  rendered = rendered.replace(compositeIndustryCompanyRegex, () => {
    resolvedTokens['Industry/Company'] = compositeIndustryVal;
    return compositeIndustryVal;
  });

  // Also handle single-brace composite: {Company/Industry}
  rendered = rendered.replace(/\{(?:\s*Company\s*[\/\-_|]\s*Industry\s*)\}/gi, () => {
    resolvedTokens['Company/Industry'] = compositeVal;
    return compositeVal;
  });

  // 2. Token definitions with respective fallbacks
  const tokenMap: Array<{
    patterns: RegExp[];
    value: string;
    fallback: string;
    name: string;
  }> = [
    {
      name: 'FirstName',
      patterns: [
        /\{\{\s*first_?name\s*\}\}/gi,
        /\{\{\s*fname\s*\}\}/gi,
        /\{\{\s*first\s*\}\}/gi,
        /\{first_?name\}/gi,
        /\{FirstName\}/g
      ],
      value: firstName,
      fallback: 'there'
    },
    {
      name: 'LastName',
      patterns: [
        /\{\{\s*last_?name\s*\}\}/gi,
        /\{\{\s*lname\s*\}\}/gi,
        /\{\{\s*last\s*\}\}/gi,
        /\{last_?name\}/gi,
        /\{LastName\}/g
      ],
      value: lastName,
      fallback: ''
    },
    {
      name: 'FullName',
      patterns: [
        /\{\{\s*full_?name\s*\}\}/gi,
        /\{\{\s*name\s*\}\}/gi,
        /\{full_?name\}/gi,
        /\{FullName\}/g,
        /\{name\}/gi
      ],
      value: fullName,
      fallback: firstName || 'there'
    },
    {
      name: 'Company',
      patterns: [
        /\{\{\s*company(?:_name)?\s*\}\}/gi,
        /\{\{\s*organization\s*\}\}/gi,
        /\{company(?:_name)?\}/gi,
        /\{Company\}/g
      ],
      value: company,
      fallback: 'your company'
    },
    {
      name: 'JobTitle',
      patterns: [
        /\{\{\s*(?:job_?)?title\s*\}\}/gi,
        /\{\{\s*role\s*\}\}/gi,
        /\{(?:job_?)?title\}/gi,
        /\{JobTitle\}/g
      ],
      value: jobTitle,
      fallback: 'decision maker'
    },
    {
      name: 'Industry',
      patterns: [
        /\{\{\s*industry\s*\}\}/gi,
        /\{\{\s*sector\s*\}\}/gi,
        /\{industry\}/gi,
        /\{Industry\}/g
      ],
      value: industry,
      fallback: 'your industry'
    },
    {
      name: 'Website',
      patterns: [
        /\{\{\s*(?:company_?)?website\s*\}\}/gi,
        /\{\{\s*url\s*\}\}/gi,
        /\{(?:company_?)?website\}/gi,
        /\{Website\}/g
      ],
      value: website,
      fallback: 'your website'
    },
    {
      name: 'Location',
      patterns: [
        /\{\{\s*location\s*\}\}/gi,
        /\{location\}/gi,
        /\{Location\}/g
      ],
      value: location,
      fallback: 'your area'
    },
    {
      name: 'City',
      patterns: [
        /\{\{\s*city\s*\}\}/gi,
        /\{city\}/gi,
        /\{City\}/g
      ],
      value: city,
      fallback: 'your city'
    },
    {
      name: 'Country',
      patterns: [
        /\{\{\s*country\s*\}\}/gi,
        /\{country\}/gi,
        /\{Country\}/g
      ],
      value: country,
      fallback: 'your region'
    }
  ];

  for (const token of tokenMap) {
    const finalValue = token.value || (allowFallbacks ? token.fallback : '');
    for (const regex of token.patterns) {
      if (regex.test(rendered)) {
        resolvedTokens[token.name] = finalValue;
        rendered = rendered.replace(regex, finalValue);
      }
    }
  }

  // Smooth out double-spaces or awkward grammar around fallbacks (e.g., "Hi  ," -> "Hi there,")
  rendered = rendered.replace(/\bHi\s*,/gi, 'Hi there,');
  rendered = rendered.replace(/\bHey\s*,/gi, 'Hey there,');
  rendered = rendered.replace(/\bHello\s*,/gi, 'Hello there,');

  // Find any remaining raw placeholders
  const unresolvedMatches = rendered.match(/\{\{\s*[^}]+\s*\}\}/g) || [];
  const singleBraceUnresolved = (rendered.match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) || []).filter(
    m => !m.startsWith('{') || !m.endsWith('}') ? false : true
  );

  const allUnresolved = Array.from(new Set([...unresolvedMatches, ...singleBraceUnresolved]));

  const isValid = allUnresolved.length === 0;

  return {
    text: rendered,
    unresolvedPlaceholders: allUnresolved,
    resolvedTokens,
    isValid,
    error: isValid ? undefined : `Template contains unresolved placeholders: ${allUnresolved.join(', ')}`
  };
}

/**
 * Supported token patterns for validation
 */
const SUPPORTED_TOKEN_PATTERNS = [
  /\{\{\s*first_?name\s*\}\}/gi,
  /\{\{\s*fname\s*\}\}/gi,
  /\{\{\s*first\s*\}\}/gi,
  /\{\{\s*last_?name\s*\}\}/gi,
  /\{\{\s*lname\s*\}\}/gi,
  /\{\{\s*last\s*\}\}/gi,
  /\{\{\s*full_?name\s*\}\}/gi,
  /\{\{\s*name\s*\}\}/gi,
  /\{\{\s*company(?:_name)?\s*\}\}/gi,
  /\{\{\s*organization\s*\}\}/gi,
  /\{\{\s*(?:job_?)?title\s*\}\}/gi,
  /\{\{\s*role\s*\}\}/gi,
  /\{\{\s*industry\s*\}\}/gi,
  /\{\{\s*sector\s*\}\}/gi,
  /\{\{\s*(?:company_?)?website\s*\}\}/gi,
  /\{\{\s*url\s*\}\}/gi,
  /\{\{\s*location\s*\}\}/gi,
  /\{\{\s*city\s*\}\}/gi,
  /\{\{\s*country\s*\}\}/gi,
  /\{\{\s*(?:Company\s*[\/\-_|]\s*Industry|company\s*[\/\-_|]\s*industry|CompanyOrIndustry)\s*\}\}/gi,
  /\{\{\s*(?:Industry\s*[\/\-_|]\s*Company|industry\s*[\/\-_|]\s*company)\s*\}\}/gi
];

/**
 * Checks whether text contains unresolved or unsupported placeholders
 */
export function hasUnresolvedRequiredPlaceholders(text: string): boolean {
  if (!text) return false;
  const matches = text.match(/\{\{\s*[^}]+\s*\}\}/g);
  if (!matches || matches.length === 0) return false;

  for (const match of matches) {
    let isSupported = false;
    for (const pattern of SUPPORTED_TOKEN_PATTERNS) {
      pattern.lastIndex = 0;
      if (pattern.test(match)) {
        isSupported = true;
        break;
      }
    }
    if (!isSupported) {
      return true; // Found an unsupported / unresolved placeholder
    }
  }
  return false;
}

