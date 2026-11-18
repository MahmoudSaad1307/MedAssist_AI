-- =====================================================================
-- 003 : small, non-breaking additions needed by the Python backend
-- (listed in CONTRACT_NOTES.md). No existing table or column is changed.
-- =====================================================================

-- Find the reminders that belong to one appointment / medication / follow-up
-- (cancel, reschedule and the medication scheduler use this lookup).
CREATE INDEX IF NOT EXISTS idx_rem_related ON reminders (related_type, related_id);

-- Stops the scheduler from creating the same medication reminder twice
-- if two app instances run at the same time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_rem_related_time
  ON reminders (related_type, related_id, scheduled_at)
  WHERE related_type = 'medication';
