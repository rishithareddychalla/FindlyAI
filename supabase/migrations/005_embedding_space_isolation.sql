-- =============================================================================
-- FINDLY AI — PHASE 4 MIGRATION: EMBEDDING MODEL-SPACE ISOLATION & RE-EMBEDDING
-- Prevents mixing incompatible 384-d vector spaces (SentenceTransformer all-MiniLM-L6-v2
-- vs Gemini gemini-embedding-001:384) or mismatched vision encoders in pgvector queries.
-- =============================================================================

-- 1. Enrich image_embeddings with provider & dimension metadata + composite index
ALTER TABLE image_embeddings
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'openclip',
  ADD COLUMN IF NOT EXISTS dimension INTEGER NOT NULL DEFAULT 512;

CREATE INDEX IF NOT EXISTS idx_image_embeddings_inst_model
  ON image_embeddings(institution_id, model_name);

-- 2. Enrich text_embeddings with provider, model_version & dimension metadata,
--    and replace single-model UNIQUE(item_id) with UNIQUE(item_id, model_name)
--    so re-embedding backfills can coexist during zero-downtime model migrations.
ALTER TABLE text_embeddings
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'sentence_transformers',
  ADD COLUMN IF NOT EXISTS model_version TEXT NOT NULL DEFAULT 'v1',
  ADD COLUMN IF NOT EXISTS dimension INTEGER NOT NULL DEFAULT 384;

UPDATE text_embeddings
SET provider = 'gemini',
    model_version = '001'
WHERE model_name LIKE 'gemini-embedding%'
  AND provider = 'sentence_transformers';

DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT c.conname INTO v_constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'text_embeddings'
    AND c.contype = 'u'
    AND array_length(c.conkey, 1) = 1
    AND (
      SELECT a.attname
      FROM pg_attribute a
      WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1]
    ) = 'item_id';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.text_embeddings DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE text_embeddings
  DROP CONSTRAINT IF EXISTS text_embeddings_item_id_model_name_key;

ALTER TABLE text_embeddings
  ADD CONSTRAINT text_embeddings_item_id_model_name_key UNIQUE (item_id, model_name);

CREATE INDEX IF NOT EXISTS idx_text_embeddings_inst_model
  ON text_embeddings(institution_id, model_name);

-- 3. Replace pgvector similarity RPCs to enforce strict model-space filtering
DROP FUNCTION IF EXISTS match_image_embeddings(vector(512), UUID, item_type, INTEGER);
CREATE OR REPLACE FUNCTION match_image_embeddings(
  query_embedding vector(512),
  p_institution_id UUID,
  p_target_type item_type,
  p_limit INTEGER DEFAULT 20,
  p_model_name TEXT DEFAULT 'ViT-B-32'
)
RETURNS TABLE (
  item_id UUID,
  image_id UUID,
  similarity DOUBLE PRECISION,
  model_name TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT DISTINCT ON (ie.item_id)
    ie.item_id,
    ie.image_id,
    1 - (ie.embedding <=> query_embedding) AS similarity,
    ie.model_name
  FROM image_embeddings ie
  JOIN items i ON i.id = ie.item_id
  WHERE ie.institution_id = p_institution_id
    AND ie.model_name = p_model_name
    AND i.type = p_target_type
    AND i.is_draft = FALSE
    AND i.is_removed = FALSE
    AND i.status NOT IN ('recovered', 'closed', 'archived')
  ORDER BY ie.item_id, (ie.embedding <=> query_embedding) ASC
  LIMIT p_limit;
$$;

DROP FUNCTION IF EXISTS match_text_embeddings(vector(384), UUID, item_type, INTEGER);
CREATE OR REPLACE FUNCTION match_text_embeddings(
  query_embedding vector(384),
  p_institution_id UUID,
  p_target_type item_type,
  p_limit INTEGER DEFAULT 20,
  p_model_name TEXT DEFAULT 'all-MiniLM-L6-v2'
)
RETURNS TABLE (
  item_id UUID,
  similarity DOUBLE PRECISION,
  model_name TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    te.item_id,
    1 - (te.embedding <=> query_embedding) AS similarity,
    te.model_name
  FROM text_embeddings te
  JOIN items i ON i.id = te.item_id
  WHERE te.institution_id = p_institution_id
    AND te.model_name = p_model_name
    AND te.dimension = 384
    AND i.type = p_target_type
    AND i.is_draft = FALSE
    AND i.is_removed = FALSE
    AND i.status NOT IN ('recovered', 'closed', 'archived')
  ORDER BY (te.embedding <=> query_embedding) ASC
  LIMIT p_limit;
$$;

DROP FUNCTION IF EXISTS match_hybrid_candidates(UUID, item_type, vector(512), vector(384), INTEGER);
CREATE OR REPLACE FUNCTION match_hybrid_candidates(
  p_institution_id UUID,
  p_target_type item_type,
  p_query_image_embedding vector(512) DEFAULT NULL,
  p_query_text_embedding vector(384) DEFAULT NULL,
  p_limit INTEGER DEFAULT 25,
  p_image_model_name TEXT DEFAULT 'ViT-B-32',
  p_text_model_name TEXT DEFAULT 'all-MiniLM-L6-v2'
)
RETURNS TABLE (
  item_id UUID,
  max_visual_similarity DOUBLE PRECISION,
  text_similarity DOUBLE PRECISION,
  hybrid_score DOUBLE PRECISION
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH img_scores AS (
    SELECT
      ie.item_id,
      MAX(1 - (ie.embedding <=> p_query_image_embedding)) AS visual_sim
    FROM image_embeddings ie
    JOIN items i ON i.id = ie.item_id
    WHERE p_query_image_embedding IS NOT NULL
      AND ie.institution_id = p_institution_id
      AND ie.model_name = p_image_model_name
      AND i.type = p_target_type
      AND i.is_draft = FALSE
      AND i.is_removed = FALSE
      AND i.status NOT IN ('recovered', 'closed', 'archived')
    GROUP BY ie.item_id
  ),
  txt_scores AS (
    SELECT
      te.item_id,
      1 - (te.embedding <=> p_query_text_embedding) AS txt_sim
    FROM text_embeddings te
    JOIN items i ON i.id = te.item_id
    WHERE p_query_text_embedding IS NOT NULL
      AND te.institution_id = p_institution_id
      AND te.model_name = p_text_model_name
      AND te.dimension = 384
      AND i.type = p_target_type
      AND i.is_draft = FALSE
      AND i.is_removed = FALSE
      AND i.status NOT IN ('recovered', 'closed', 'archived')
  )
  SELECT
    i.id AS item_id,
    img.visual_sim AS max_visual_similarity,
    txt.txt_sim AS text_similarity,
    COALESCE(img.visual_sim * 0.62, 0.0) + COALESCE(txt.txt_sim * 0.38, 0.0) AS hybrid_score
  FROM items i
  LEFT JOIN img_scores img ON img.item_id = i.id
  LEFT JOIN txt_scores txt ON txt.item_id = i.id
  WHERE i.institution_id = p_institution_id
    AND i.type = p_target_type
    AND i.is_draft = FALSE
    AND i.is_removed = FALSE
    AND i.status NOT IN ('recovered', 'closed', 'archived')
    AND (img.visual_sim IS NOT NULL OR txt.txt_sim IS NOT NULL)
  ORDER BY hybrid_score DESC
  LIMIT p_limit;
$$;
