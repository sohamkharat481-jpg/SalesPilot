-- =========================================================================
-- SALESPILOT PRODUCTION DATABASE MIGRATION: 20261209000001_archive_ineligible_leads.sql
-- Purpose: Add optional email/archive audit columns and safely soft-archive
--          existing leads lacking a usable email address while preserving
--          all lead history and campaign relationships.
-- Target Platform: Supabase / PostgreSQL
-- Safety: 100% Idempotent, Non-Destructive (No DELETE statements)
-- =========================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'leads'
  ) THEN
    -- 1. Optional metadata columns for email verification & reversible archiving
    ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS email_status TEXT;
    ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_from_status TEXT;
    ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
    ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archive_reason TEXT;

    -- 2. Partial index for active leads per organization
    CREATE INDEX IF NOT EXISTS idx_leads_org_active_status
      ON public.leads (organization_id, status)
      WHERE status IS DISTINCT FROM 'ARCHIVED' AND status IS DISTINCT FROM 'DELETED';

    -- 3. Non-destructive, reversible archive of existing leads without usable emails
    UPDATE public.leads
    SET
      archived_from_status = COALESCE(archived_from_status, NULLIF(status, 'ARCHIVED'), 'NEW'),
      archived_at = COALESCE(archived_at, NOW()),
      archive_reason = COALESCE(archive_reason, 'Auto-archived by migration: missing or unavailable email address'),
      email_status = COALESCE(
        NULLIF(UPPER(TRIM(COALESCE(email_status, custom_fields->>'emailStatus', ''))), ''),
        'EMAIL_NOT_FOUND'
      ),
      status = 'ARCHIVED',
      updated_at = NOW()
    WHERE
      status IS DISTINCT FROM 'ARCHIVED'
      AND status IS DISTINCT FROM 'DELETED'
      AND (
        NULLIF(TRIM(COALESCE(email, business_email, '')), '') IS NULL
        OR LOWER(TRIM(COALESCE(email, business_email, ''))) IN ('email_not_found', 'not_found', 'none', 'null', 'undefined', 'n/a', 'na')
        OR COALESCE(email, business_email, '') !~* '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$'
        OR UPPER(TRIM(COALESCE(email_status, custom_fields->>'emailStatus', ''))) IN ('EMAIL_NOT_FOUND', 'INVALID')
      );
  END IF;
END $$;
