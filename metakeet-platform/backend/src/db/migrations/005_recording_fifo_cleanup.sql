ALTER TABLE recordings
  ADD COLUMN IF NOT EXISTS storage_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storage_deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cleanup_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS cleanup_reason TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_recordings_company_fifo
  ON recordings (company_id, created_at ASC, id ASC)
  WHERE storage_deleted = FALSE;
