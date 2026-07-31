-- Add email-change columns to email_users table.
-- These three columns support the two-step email address change flow:
--   1. pending_email      — the new address waiting to be confirmed
--   2. email_change_code  — SHA-256 hash of the 6-digit code sent to the new address
--   3. email_change_expiry — when the code expires (10 minutes from issue)

ALTER TABLE "email_users"
  ADD COLUMN IF NOT EXISTS "pending_email" text,
  ADD COLUMN IF NOT EXISTS "email_change_code" text,
  ADD COLUMN IF NOT EXISTS "email_change_expiry" timestamp with time zone;
