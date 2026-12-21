-- METAKEET AI Platform — Security, Status & Search Index Hardening (006_security_and_stability.sql)

-- Allow 'Cancelled' action item status as required by the platform specification
ALTER TABLE action_items DROP CONSTRAINT IF EXISTS action_items_status_check;
ALTER TABLE action_items
  ADD CONSTRAINT action_items_status_check
  CHECK (status IN ('Pending', 'In Progress', 'Completed', 'Overdue', 'Cancelled'));

-- Full-text search and filtering indexes (no paid external search service required)
CREATE INDEX IF NOT EXISTS idx_transcripts_fulltext_gin
  ON transcripts USING GIN (to_tsvector('english', COALESCE(full_text, '')));

CREATE INDEX IF NOT EXISTS idx_meetings_company_status_date
  ON meetings (company_id, status, meeting_date DESC);

CREATE INDEX IF NOT EXISTS idx_action_items_company_assignee
  ON action_items (company_id, assigned_user_id);

CREATE INDEX IF NOT EXISTS idx_voice_notes_company_user_created
  ON voice_notes (company_id, user_id, created_at DESC);
