-- =====================================================================
-- 002 : pgvector for the knowledge base   (replaces 02_knowledge_vectors_optional.sql)
--
-- ADDITION TO THE SHARED SCHEMA (see CONTRACT_NOTES.md):
--   * knowledge_chunks.embedding        vector(N)   N = EMBEDDING_DIM from .env
--   * knowledge_chunks.embedding_model  text        which model produced the vector
--
-- {{EMBEDDING_DIM}} is replaced by scripts/migrate.py with the value from .env.
-- Open item #4: the vector size is fixed by the embedding model. If you change the
-- model later you must re-create this column and re-ingest every document.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding vector({{EMBEDDING_DIM}});
ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS embedding_model text;

-- Cosine-distance index for fast search. (HNSW supports up to 2000 dimensions;
-- migrate.py skips this statement automatically for bigger vectors.)
CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);
