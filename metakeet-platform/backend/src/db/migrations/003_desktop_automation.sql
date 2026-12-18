-- METAKEET AI Platform — Desktop Companion & n8n Automation Migration (003_desktop_automation.sql)

CREATE TABLE IF NOT EXISTS desktop_meeting_triggers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  meeting_id UUID REFERENCES meetings(id) ON DELETE SET NULL,
  graph_event_id TEXT NOT NULL,
  title TEXT NOT NULL,
  start_time TIMESTAMPTZ,
  end_time TIMESTAMPTZ,
  join_url TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'n8n',
  status TEXT NOT NULL CHECK (status IN ('pending', 'prompted', 'accepted', 'recording', 'completed', 'dismissed')) DEFAULT 'pending',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, graph_event_id)
);

CREATE INDEX IF NOT EXISTS idx_desktop_triggers_company_status
  ON desktop_meeting_triggers (company_id, status, triggered_at DESC);
