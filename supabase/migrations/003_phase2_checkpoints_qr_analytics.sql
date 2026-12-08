-- =============================================================================
-- FINDLY AI — PHASE 2 MIGRATION: DURABLE LANGGRAPH CHECKPOINTS, ONE-TIME QR
-- HANDOVER, CONVERSATIONAL REPORTING, AND HOTSPOT ANALYTICS
-- =============================================================================

-- 1. Durable LangGraph Checkpoints (survives server restarts & supports human review pause/resume)
CREATE TABLE IF NOT EXISTS langgraph_checkpoints (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  checkpoint_id TEXT NOT NULL,
  parent_checkpoint_id TEXT,
  checkpoint_type TEXT NOT NULL DEFAULT 'msgpack',
  checkpoint_blob BYTEA NOT NULL,
  metadata_blob BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
);

CREATE INDEX IF NOT EXISTS idx_lg_checkpoints_thread
  ON langgraph_checkpoints (thread_id, checkpoint_ns, created_at DESC);

CREATE TABLE IF NOT EXISTS langgraph_checkpoint_writes (
  thread_id TEXT NOT NULL,
  checkpoint_ns TEXT NOT NULL DEFAULT '',
  checkpoint_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  channel TEXT NOT NULL,
  value_type TEXT NOT NULL,
  value_blob BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);

-- 2. Secure One-Time QR Handover Columns on recovery_requests
ALTER TABLE recovery_requests
  ADD COLUMN IF NOT EXISTS qr_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS qr_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qr_used_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS qr_verified_by UUID REFERENCES profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_recovery_qr_hash ON recovery_requests(qr_token_hash)
  WHERE qr_token_hash IS NOT NULL;

-- 3. Conversational Reporting Sessions
CREATE TABLE IF NOT EXISTS conversational_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  report_type item_type NOT NULL,
  extracted_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  created_item_id UUID REFERENCES items(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conv_reports_user ON conversational_reports(user_id, created_at DESC);
ALTER TABLE conversational_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "conv_reports_own" ON conversational_reports
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE TRIGGER trg_conv_reports_updated_at
  BEFORE UPDATE ON conversational_reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. Hybrid Image + Text pgvector Retrieval RPC
CREATE OR REPLACE FUNCTION match_hybrid_candidates(
  p_institution_id UUID,
  p_target_type item_type,
  p_query_image_embedding vector(512) DEFAULT NULL,
  p_query_text_embedding vector(384) DEFAULT NULL,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  item_id UUID,
  max_visual_similarity DOUBLE PRECISION,
  text_similarity DOUBLE PRECISION,
  hybrid_score DOUBLE PRECISION
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  WITH img_scores AS (
    SELECT
      ie.item_id,
      MAX(1 - (ie.embedding <=> p_query_image_embedding)) AS visual_sim
    FROM image_embeddings ie
    JOIN items i ON i.id = ie.item_id
    WHERE p_query_image_embedding IS NOT NULL
      AND ie.institution_id = p_institution_id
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
