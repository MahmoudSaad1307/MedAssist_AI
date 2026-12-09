-- ====================================================================
-- MedAssist AI: Migration 006_medical_knowledge.sql
-- Author: Nourhan / Integration Phase 1
-- Purpose: Add Medical Knowledge (RAG) & Patient Education tables,
--          pgvector support (1024-dim multilingual embeddings), dedup
--          hash index, safety flags, and source-citation constraints.
-- Preserves: 001_init.sql .. 005_marwan_medical_records.sql untouched.
-- ====================================================================

BEGIN;

-- 1. Enable pgvector (supported on pgvector/pgvector:pg16 & Neon PostgreSQL)
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Sequences & ID / timestamp helpers (idempotent, non-conflicting)
CREATE SEQUENCE IF NOT EXISTS kdoc_seq;
CREATE SEQUENCE IF NOT EXISTS chunk_seq;
CREATE SEQUENCE IF NOT EXISTS edu_seq;

CREATE OR REPLACE FUNCTION gen_id(prefix TEXT, seq REGCLASS, width INTEGER DEFAULT 4)
RETURNS TEXT LANGUAGE sql VOLATILE AS $$
    SELECT prefix || '_' || lpad(nextval(seq)::text, width, '0')
$$;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END $$;

-- 3. KNOWLEDGE DOCUMENTS (N2–N6)
CREATE TABLE IF NOT EXISTS knowledge_documents (
    document_id       TEXT PRIMARY KEY DEFAULT gen_id('kdoc', 'kdoc_seq', 4),
    title             TEXT NOT NULL,
    organization      TEXT,
    year              INTEGER CHECK (year BETWEEN 1900 AND 2100),
    topic             TEXT,
    language          TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('ar', 'en')),
    original_filename TEXT,
    file_url          TEXT NOT NULL,
    file_hash         TEXT,
    status            TEXT NOT NULL DEFAULT 'uploaded'
                      CHECK (status IN ('uploaded', 'extracting', 'chunking', 'embedding', 'stored', 'failed')),
    chunk_count       INTEGER NOT NULL DEFAULT 0,
    error_message     TEXT,
    uploaded_by       TEXT,
    uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kdoc_topic ON knowledge_documents (topic, uploaded_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kdoc_file_hash ON knowledge_documents (file_hash)
    WHERE file_hash IS NOT NULL;

DROP TRIGGER IF EXISTS trg_upd_kdoc ON knowledge_documents;
CREATE TRIGGER trg_upd_kdoc
    BEFORE UPDATE ON knowledge_documents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. KNOWLEDGE CHUNKS + VECTOR EMBEDDINGS (N1, N2, N6, X1)
-- NOTE: vector(1024) matches EMBEDDING_DIM=1024 for hosted multilingual embeddings
-- (e.g. Jina jina-embeddings-v3 or Cohere embed-multilingual-v3.0).
-- Gateway S3 (/api/embed) keeps its separate 768-dim Ollama/local behavior.
CREATE TABLE IF NOT EXISTS knowledge_chunks (
    chunk_id        TEXT PRIMARY KEY DEFAULT gen_id('chunk', 'chunk_seq', 6),
    document_id     TEXT NOT NULL REFERENCES knowledge_documents(document_id) ON DELETE CASCADE,
    chunk_index     INTEGER NOT NULL,
    page            INTEGER,
    text            TEXT NOT NULL,
    embedding       vector(1024),
    embedding_model TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw
    ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

-- 5. EDUCATION CONTENT (N7–N10, X2, S4)
-- NOTE: reviewed_by is TEXT (matching public.approvals, patient_summaries, and
-- lab_explanation_drafts) so both doctors and admin/service reviewers integrate cleanly;
-- doctor-role enforcement happens at the gateway RBAC layer.
CREATE TABLE IF NOT EXISTS education_content (
    content_id        TEXT PRIMARY KEY DEFAULT gen_id('edu', 'edu_seq', 4),
    topic             TEXT NOT NULL,
    language          TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    translation_group TEXT,
    title             TEXT NOT NULL,
    text              TEXT NOT NULL,
    caption           TEXT,
    image_url         TEXT,
    image_alt_text    TEXT,
    audio_url         TEXT,
    audio_transcript  TEXT NOT NULL,
    key_points        JSONB,
    safety_flags      JSONB NOT NULL DEFAULT '[]'::jsonb,
    review_status     TEXT NOT NULL DEFAULT 'pending'
                      CHECK (review_status IN ('pending', 'approved', 'rejected')),
    reviewed_by       TEXT,
    reviewed_at       TIMESTAMPTZ,
    review_reason     TEXT,
    requested_by      TEXT,
    model             TEXT,
    prompt_version    TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (image_url IS NULL OR (image_alt_text IS NOT NULL AND caption IS NOT NULL)),
    CHECK (review_status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_edu_status ON education_content (review_status, created_at);
CREATE INDEX IF NOT EXISTS idx_edu_topic_lang ON education_content (topic, language);

DROP TRIGGER IF EXISTS trg_upd_edu ON education_content;
CREATE TRIGGER trg_upd_edu
    BEFORE UPDATE ON education_content
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 6. EDUCATION SOURCES SNAPSHOT (N8, N9, N10, N5 DOCUMENT_IN_USE)
-- ON DELETE RESTRICT ensures documents cited by education content cannot be deleted.
CREATE TABLE IF NOT EXISTS education_sources (
    source_id    BIGSERIAL PRIMARY KEY,
    content_id   TEXT NOT NULL REFERENCES education_content(content_id) ON DELETE CASCADE,
    document_id  TEXT NOT NULL REFERENCES knowledge_documents(document_id) ON DELETE RESTRICT,
    chunk_id     TEXT REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL,
    page         INTEGER,
    passage_text TEXT NOT NULL,
    position     INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_edusrc_content ON education_sources (content_id, position);
CREATE INDEX IF NOT EXISTS idx_edusrc_document ON education_sources (document_id);

COMMIT;
