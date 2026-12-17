-- METAKEET AI Platform — Company Free Unlimited Subscription Migration (002_free_unlimited_plan.sql)
-- Every internal company workspace receives full, unrestricted access at ₹0/month
-- (subject only to local infrastructure hardware capacity).

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'free_unlimited',
  ADD COLUMN IF NOT EXISTS plan_name TEXT NOT NULL DEFAULT 'Free Unlimited',
  ADD COLUMN IF NOT EXISTS monthly_price_inr INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS seat_limit INTEGER DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS entitlements_json JSONB NOT NULL DEFAULT '{
    "universalVoiceToText": true,
    "liveMeetingIntelligence": true,
    "aiTranscription": true,
    "audioVideoIntelligence": true,
    "aiMeetingSummaries": true,
    "meetingMemory": true,
    "actionItems": true,
    "commitmentTracker": true,
    "aiWriter": true,
    "emailCenter": true,
    "microsoftTeamsSync": true,
    "companyManagement": true,
    "unlimitedUsage": true
  }'::jsonb;

UPDATE companies
SET
  plan_tier = 'free_unlimited',
  plan_name = 'Free Unlimited',
  monthly_price_inr = 0,
  seat_limit = NULL,
  entitlements_json = '{
    "universalVoiceToText": true,
    "liveMeetingIntelligence": true,
    "aiTranscription": true,
    "audioVideoIntelligence": true,
    "aiMeetingSummaries": true,
    "meetingMemory": true,
    "actionItems": true,
    "commitmentTracker": true,
    "aiWriter": true,
    "emailCenter": true,
    "microsoftTeamsSync": true,
    "companyManagement": true,
    "unlimitedUsage": true
  }'::jsonb;

CREATE INDEX IF NOT EXISTS idx_meetings_company_teams_id
  ON meetings (company_id, teams_meeting_id)
  WHERE teams_meeting_id <> '';
