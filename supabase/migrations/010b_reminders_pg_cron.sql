-- ============================================================
-- BBCCILEIFE — Migration 010b: Supabase pg_cron Schedule for Reminders
--
-- Runs every 15 minutes via Supabase pg_cron + pg_net (NOT Vercel Cron).
-- Calls /api/cron/process-reminders with your shared CRON_SECRET.
--
-- SETUP (run once in Supabase SQL Editor after deploying the app):
-- 1. Enable extensions pg_cron and pg_net (Database → Extensions).
-- 2. Store your site URL and CRON_SECRET in Supabase Vault (or replace
--    the placeholders below with your deployed URL & CRON_SECRET).
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Remove existing schedule if re-running this script
DO $$
BEGIN
  PERFORM cron.unschedule('bbcc-process-reminders');
EXCEPTION
  WHEN OTHERS THEN NULL;
END;
$$;

-- Option A (Recommended): Using Supabase Vault secrets named
--   'bbcc_site_url'   (e.g. https://your-domain.com)
--   'bbcc_cron_secret' (exact same value as CRON_SECRET in Vercel)
--
-- First create the secrets once:
--   SELECT vault.create_secret('https://your-domain.com', 'bbcc_site_url');
--   SELECT vault.create_secret('your-strong-cron-secret', 'bbcc_cron_secret');

SELECT cron.schedule(
  'bbcc-process-reminders',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'bbcc_site_url' LIMIT 1) || '/api/cron/process-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'bbcc_cron_secret' LIMIT 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
  $$
);
