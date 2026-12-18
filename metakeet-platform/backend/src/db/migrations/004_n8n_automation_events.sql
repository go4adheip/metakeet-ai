-- METAKEET AI Platform — n8n Automation Events, Retries & Action Item Reminders (004_n8n_automation_events.sql)

ALTER TABLE action_items
  ADD COLUMN IF NOT EXISTS reminder_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;

ALTER TABLE email_drafts
  ADD COLUMN IF NOT EXISTS automation_status TEXT NOT NULL DEFAULT 'manual';

CREATE TABLE IF NOT EXISTS automation_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  meeting_id UUID REFERENCES meetings(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  target_url TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'retrying', 'failed')) DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_http_status INTEGER,
  last_error TEXT DEFAULT '',
  next_retry_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_events_retry
  ON automation_webhook_events (company_id, status, next_retry_at);

CREATE TABLE IF NOT EXISTS action_item_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  action_item_id UUID NOT NULL REFERENCES action_items(id) ON DELETE CASCADE,
  meeting_id UUID REFERENCES meetings(id) ON DELETE SET NULL,
  reminder_type TEXT NOT NULL CHECK (reminder_type IN ('upcoming_due', 'due_today', 'overdue')),
  dedupe_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL DEFAULT 'n8n',
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'sent', 'skipped', 'failed')) DEFAULT 'scheduled',
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  last_error TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_action_item_reminders_company
  ON action_item_reminders (company_id, status, scheduled_for DESC);
