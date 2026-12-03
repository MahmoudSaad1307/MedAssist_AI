-- =====================================================================
-- 004 : duplicate detection, education media and safety flags (Nourhan)
--
-- ADDITIONS TO THE SHARED SCHEMA (listed in CONTRACT_NOTES.md). No existing
-- column is changed or removed.
--   knowledge_documents.file_hash   SHA-256 of the uploaded file. A second upload of
--                                   the same bytes is refused (409 DUPLICATE_DOCUMENT).
--   education_content.key_points    3 short points shown on the generated image card.
--   education_content.safety_flags  Findings of the automatic safety/grounding screen,
--                                   shown to the reviewing doctor. [] = nothing found.
-- =====================================================================
ALTER TABLE knowledge_documents ADD COLUMN IF NOT EXISTS file_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_kdoc_file_hash ON knowledge_documents (file_hash) WHERE file_hash IS NOT NULL;

ALTER TABLE education_content ADD COLUMN IF NOT EXISTS key_points jsonb;
ALTER TABLE education_content ADD COLUMN IF NOT EXISTS safety_flags jsonb NOT NULL DEFAULT '[]'::jsonb;
