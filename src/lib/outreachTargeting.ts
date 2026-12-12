import { Lead } from '../types';
import { isLeadEligibleForActiveLeads } from './leadEmailFilter';

export interface IndustryCategory {
  id: string;
  name: string;
  subIndustries: string[];
}

export const OUTREACH_INDUSTRY_CATEGORIES: IndustryCategory[] = [
  {
    id: 'technology',
    name: 'Technology',
    subIndustries: [
      'SaaS',
      'Software Development',
      'IT Services',
      'Cybersecurity',
      'AI',
      'Cloud Computing',
      'FinTech',
      'EdTech',
      'HealthTech',
      'MarTech',
      'E-commerce Technology'
    ]
  },
  {
    id: 'professional_services',
    name: 'Professional Services',
    subIndustries: [
      'Consulting',
      'Digital Marketing',
      'Advertising Agencies',
      'Web Development Agencies',
      'Accounting',
      'Legal Services',
      'Recruitment',
      'HR Services',
      'Business Consulting',
      'Management Consulting'
    ]
  },
  {
    id: 'retail_ecommerce',
    name: 'Retail & E-commerce',
    subIndustries: [
      'Fashion',
      'Apparel',
      'Beauty',
      'Cosmetics',
      'Electronics',
      'Furniture',
      'Home Decor',
      'Jewellery',
      'Grocery',
      'Online Retail'
    ]
  },
  {
    id: 'food_hospitality',
    name: 'Food & Hospitality',
    subIndustries: [
      'Restaurants',
      'Cafes',
      'Hotels',
      'Resorts',
      'Cloud Kitchens',
      'Bakeries',
      'Catering',
      'Travel Agencies',
      'Event Management'
    ]
  },
  {
    id: 'healthcare',
    name: 'Healthcare',
    subIndustries: [
      'Hospitals',
      'Clinics',
      'Dental Clinics',
      'Diagnostics',
      'Pharmacies',
      'Physiotherapy',
      'Wellness Centres',
      'Medical Equipment'
    ]
  },
  {
    id: 'real_estate_construction',
    name: 'Real Estate & Construction',
    subIndustries: [
      'Real Estate Agencies',
      'Property Developers',
      'Construction Companies',
      'Architecture Firms',
      'Interior Designers',
      'Contractors',
      'Property Management'
    ]
  },
  {
    id: 'education',
    name: 'Education',
    subIndustries: [
      'Schools',
      'Colleges',
      'Universities',
      'Coaching Institutes',
      'Training Centres',
      'Online Education',
      'Skill Development'
    ]
  },
  {
    id: 'manufacturing_industrial',
    name: 'Manufacturing & Industrial',
    subIndustries: [
      'Automotive',
      'Electronics Manufacturing',
      'Machinery',
      'Chemicals',
      'Textiles',
      'Packaging',
      'Industrial Equipment',
      'Logistics',
      'Warehousing',
      'Supply Chain'
    ]
  },
  {
    id: 'finance_insurance',
    name: 'Finance & Insurance',
    subIndustries: [
      'Banks',
      'Insurance Agencies',
      'Financial Consulting',
      'Investment Services',
      'Payment Services',
      'Accounting Firms'
    ]
  },
  {
    id: 'other_industries',
    name: 'Other Industries',
    subIndustries: [
      'Agriculture',
      'Automotive Dealerships',
      'Fitness Centres',
      'Gyms',
      'Salons',
      'Beauty Studios',
      'Photography',
      'Media & Entertainment',
      'NGOs',
      'Nonprofits',
      'Telecom',
      'Renewable Energy',
      'Import & Export',
      'Security Services',
      'Repair & Maintenance'
    ]
  }
];

export const ALL_SUB_INDUSTRIES: string[] = OUTREACH_INDUSTRY_CATEGORIES.flatMap(c => c.subIndustries);

export interface OutreachTargetingFilters {
  industries?: string[];
  countries?: string[];
  cities?: string[];
  companySizes?: string[];
  jobTitleKeywords?: string[];
  hasWebsite?: boolean | null;
  emailStatuses?: string[];
  searchQuery?: string;
}

/**
 * Filter leads based on comprehensive multi-industry and attribute targeting
 */
export function filterLeadsByTargeting(leads: Lead[], filters: OutreachTargetingFilters): Lead[] {
  if (!Array.isArray(leads)) return [];

  return leads.filter(lead => {
    // 1. Must be eligible for active leads (strict email availability filter)
    if (!isLeadEligibleForActiveLeads(lead)) return false;

    // 2. Exclude suppressed / unsubscribed / bounced leads
    const statusUpper = (lead.status || '').toUpperCase();
    if (['UNSUBSCRIBED', 'SUPPRESSED', 'BOUNCED', 'NOT_INTERESTED', 'CONVERTED', 'ARCHIVED', 'DELETED'].includes(statusUpper)) {
      return false;
    }

    const leadTags = Array.isArray(lead.tags) ? lead.tags.map(t => t.toUpperCase()) : [];
    if (leadTags.includes('UNSUBSCRIBED') || leadTags.includes('SUPPRESSED') || leadTags.includes('BOUNCED')) {
      return false;
    }

    // 3. Search query filter (matches name, company, email, title, industry)
    if (filters.searchQuery && filters.searchQuery.trim()) {
      const q = filters.searchQuery.toLowerCase().trim();
      const leadText = [
        lead.name || '',
        lead.firstName || '',
        lead.lastName || '',
        lead.company || lead.companyName || '',
        lead.email || '',
        lead.title || (lead as any).jobTitle || '',
        lead.industry || '',
        lead.city || '',
        lead.country || ''
      ].join(' ').toLowerCase();

      if (!leadText.includes(q)) return false;
    }

    // 4. Industry filter (multi-select)
    if (filters.industries && filters.industries.length > 0) {
      const selectedIndustriesLower = filters.industries.map(i => i.toLowerCase().trim());
      const leadIndustry = (lead.industry || '').toLowerCase().trim();
      const leadCompany = (lead.company || lead.companyName || '').toLowerCase().trim();
      const leadTagsStr = leadTags.join(' ').toLowerCase();

      const matchesIndustry = selectedIndustriesLower.some(ind => {
        if (!ind) return false;
        // Direct industry match
        if (leadIndustry && (leadIndustry.includes(ind) || ind.includes(leadIndustry))) return true;
        // Check category-level matching
        const cat = OUTREACH_INDUSTRY_CATEGORIES.find(c => c.name.toLowerCase() === ind || c.id === ind);
        if (cat) {
          if (leadIndustry && cat.subIndustries.some(sub => leadIndustry.includes(sub.toLowerCase()) || sub.toLowerCase().includes(leadIndustry))) {
            return true;
          }
        }
        // Substring in company or tags
        if (leadCompany.includes(ind)) return true;
        if (leadTagsStr.includes(ind)) return true;
        return false;
      });

      if (!matchesIndustry) return false;
    }

    // 5. Country filter
    if (filters.countries && filters.countries.length > 0) {
      const selectedCountriesLower = filters.countries.map(c => c.toLowerCase().trim());
      const leadCountry = (lead.country || (lead as any).enrichment?.country || '').toLowerCase().trim();
      if (!leadCountry || !selectedCountriesLower.some(c => leadCountry.includes(c) || c.includes(leadCountry))) {
        return false;
      }
    }

    // 6. City filter
    if (filters.cities && filters.cities.length > 0) {
      const selectedCitiesLower = filters.cities.map(c => c.toLowerCase().trim());
      const leadCity = (lead.city || (lead as any).enrichment?.city || '').toLowerCase().trim();
      if (!leadCity || !selectedCitiesLower.some(c => leadCity.includes(c) || c.includes(leadCity))) {
        return false;
      }
    }

    // 7. Company size filter
    if (filters.companySizes && filters.companySizes.length > 0) {
      const leadSize = (lead.companySize || (lead as any).enrichment?.companySize || (lead as any).employeeCount || '').toString().toLowerCase().trim();
      const matchesSize = filters.companySizes.some(size => {
        if (size === '1-10' && (leadSize.includes('1-10') || leadSize === 'small' || leadSize.includes('micro'))) return true;
        if (size === '11-50' && (leadSize.includes('11-50') || leadSize.includes('10-50'))) return true;
        if (size === '51-200' && (leadSize.includes('51-200') || leadSize.includes('50-200') || leadSize.includes('mid'))) return true;
        if (size === '201-500' && (leadSize.includes('201-500') || leadSize.includes('200-500'))) return true;
        if (size === '501-1000' && (leadSize.includes('501-1000') || leadSize.includes('500-1000'))) return true;
        if (size === '1000+' && (leadSize.includes('1000') || leadSize.includes('enterprise'))) return true;
        return leadSize.includes(size.toLowerCase());
      });
      if (!matchesSize) return false;
    }

    // 8. Job title keywords filter
    if (filters.jobTitleKeywords && filters.jobTitleKeywords.length > 0) {
      const leadTitle = (lead.title || (lead as any).jobTitle || '').toLowerCase().trim();
      const matchesTitle = filters.jobTitleKeywords.some(keyword => leadTitle.includes(keyword.toLowerCase().trim()));
      if (!matchesTitle) return false;
    }

    // 9. Website availability filter
    if (filters.hasWebsite === true) {
      const website = lead.website || (lead as any).companyWebsite;
      if (!website || !website.trim()) return false;
    }

    // 10. Email verification status filter
    if (filters.emailStatuses && filters.emailStatuses.length > 0) {
      const leadEmailStatus = (lead.emailStatus || 'UNVERIFIED').toUpperCase();
      if (!filters.emailStatuses.includes(leadEmailStatus)) return false;
    }

    return true;
  });
}
