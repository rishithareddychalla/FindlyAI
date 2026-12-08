-- =============================================================================
-- FINDLY AI — INITIAL DATABASE SCHEMA (22 TABLES + PGVECTOR + ENUMS + INDEXES)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- -----------------------------------------------------------------------------
-- ENUMS
-- -----------------------------------------------------------------------------
CREATE TYPE user_role AS ENUM ('student', 'finder', 'moderator', 'admin');
CREATE TYPE item_type AS ENUM ('lost', 'found');
CREATE TYPE item_status AS ENUM (
  'lost',
  'found',
  'matched',
  'verification_pending',
  'verified',
  'handover_pending',
  'recovered',
  'closed',
  'disputed',
  'archived'
);
CREATE TYPE match_status AS ENUM (
  'candidate',
  'investigating',
  'verification_pending',
  'verified',
  'rejected',
  'expired',
  'completed'
);
CREATE TYPE verification_status AS ENUM (
  'pending',
  'in_progress',
  'approved',
  'rejected',
  'manual_review',
  'expired'
);
CREATE TYPE recovery_status AS ENUM (
  'requested',
  'claimant_confirmed',
  'finder_confirmed',
  'both_confirmed',
  'rescheduled',
  'completed',
  'cancelled'
);
CREATE TYPE notification_type AS ENUM (
  'potential_match',
  'verification_requested',
  'verification_approved',
  'verification_rejected',
  'handover_requested',
  'handover_confirmed',
  'handover_rescheduled',
  'recovery_completed',
  'report_status_changed'
);
CREATE TYPE agent_run_status AS ENUM (
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
  'waiting_for_input'
);
CREATE TYPE moderation_report_status AS ENUM (
  'open',
  'under_review',
  'resolved',
  'dismissed'
);

-- -----------------------------------------------------------------------------
-- HELPER FUNCTION FOR UPDATED_AT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. INSTITUTIONS
-- -----------------------------------------------------------------------------
CREATE TABLE institutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL UNIQUE,
  invite_code TEXT UNIQUE,
  logo_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_institutions_updated_at
  BEFORE UPDATE ON institutions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. CAMPUSES
-- -----------------------------------------------------------------------------
CREATE TABLE campuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT,
  city TEXT,
  country TEXT DEFAULT 'India',
  center_lat DOUBLE PRECISION,
  center_lng DOUBLE PRECISION,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (institution_id, code)
);

CREATE INDEX idx_campuses_institution ON campuses(institution_id);
CREATE TRIGGER trg_campuses_updated_at
  BEFORE UPDATE ON campuses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. CAMPUS LOCATIONS (Hierarchy: Campus -> Building -> Floor -> Room/Area)
-- -----------------------------------------------------------------------------
CREATE TABLE campus_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  campus_id UUID NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  building_name TEXT NOT NULL,
  building_code TEXT,
  floor TEXT,
  room_or_area TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  is_handover_approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_campus_locations_campus ON campus_locations(campus_id);
CREATE INDEX idx_campus_locations_institution ON campus_locations(institution_id);
CREATE TRIGGER trg_campus_locations_updated_at
  BEFORE UPDATE ON campus_locations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. PROFILES
-- -----------------------------------------------------------------------------
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  campus_id UUID REFERENCES campuses(id) ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  avatar_url TEXT,
  student_or_staff_id TEXT,
  department TEXT,
  phone TEXT,
  role user_role NOT NULL DEFAULT 'student',
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  suspended_reason TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_profiles_institution ON profiles(institution_id);
CREATE INDEX idx_profiles_campus ON profiles(campus_id);
CREATE INDEX idx_profiles_role ON profiles(role);
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. USER PREFERENCES
-- -----------------------------------------------------------------------------
CREATE TABLE user_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  in_app_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  match_digest_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  preferred_handover_location_id UUID REFERENCES campus_locations(id) ON DELETE SET NULL,
  share_approximate_location BOOLEAN NOT NULL DEFAULT TRUE,
  theme TEXT NOT NULL DEFAULT 'dark',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON user_preferences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. ITEMS (Lost & Found Reports)
-- -----------------------------------------------------------------------------
CREATE TABLE items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  campus_id UUID NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  location_id UUID REFERENCES campus_locations(id) ON DELETE SET NULL,
  reporter_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type item_type NOT NULL,
  status item_status NOT NULL,
  is_draft BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  building TEXT,
  specific_location TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  hide_exact_location BOOLEAN NOT NULL DEFAULT FALSE,
  event_date DATE,
  event_time TIME,
  event_timestamp TIMESTAMPTZ,
  color TEXT,
  brand TEXT,
  model TEXT,
  distinguishing_features TEXT,
  visible_condition TEXT,
  reward_info TEXT,
  finder_contact_preference TEXT,
  handover_preference TEXT,
  -- Sensitive private ownership clues / private finder observations:
  -- Column-level SELECT is revoked from anon/authenticated; only owner via API or service_role reads it.
  private_clues_encrypted TEXT,
  has_private_clues BOOLEAN NOT NULL DEFAULT FALSE,
  ai_analysis_status TEXT NOT NULL DEFAULT 'pending',
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  is_removed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_items_institution_type_status ON items(institution_id, type, status) WHERE is_removed = FALSE;
CREATE INDEX idx_items_campus ON items(campus_id);
CREATE INDEX idx_items_reporter ON items(reporter_id);
CREATE INDEX idx_items_category ON items(category);
CREATE INDEX idx_items_event_timestamp ON items(event_timestamp DESC);
CREATE INDEX idx_items_search_fts ON items USING GIN (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(category, '') || ' ' || coalesce(brand, '') || ' ' || coalesce(color, ''))
);
CREATE TRIGGER trg_items_updated_at
  BEFORE UPDATE ON items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. ITEM IMAGES
-- -----------------------------------------------------------------------------
CREATE TABLE item_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  public_url TEXT,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  width INTEGER,
  height INTEGER,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_item_images_item ON item_images(item_id);

-- -----------------------------------------------------------------------------
-- 8. ITEM ATTRIBUTES (Structured Vision / Semantic Extractions)
-- -----------------------------------------------------------------------------
CREATE TABLE item_attributes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  image_id UUID REFERENCES item_images(id) ON DELETE SET NULL,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  category TEXT,
  object_name TEXT,
  colors TEXT[] NOT NULL DEFAULT '{}',
  brand TEXT,
  model TEXT,
  visible_features TEXT[] NOT NULL DEFAULT '{}',
  shape TEXT,
  material TEXT,
  confidence DOUBLE PRECISION CHECK (confidence >= 0 AND confidence <= 1),
  provider TEXT NOT NULL DEFAULT 'gemini',
  analysis_status TEXT NOT NULL DEFAULT 'completed',
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_item_attributes_item ON item_attributes(item_id);
CREATE TRIGGER trg_item_attributes_updated_at
  BEFORE UPDATE ON item_attributes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 9. IMAGE EMBEDDINGS (OpenCLIP 512-dim normalized vectors)
-- -----------------------------------------------------------------------------
CREATE TABLE image_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  image_id UUID NOT NULL REFERENCES item_images(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  embedding vector(512) NOT NULL,
  model_name TEXT NOT NULL DEFAULT 'ViT-B-32',
  model_version TEXT NOT NULL DEFAULT 'laion2b_s34b_b79k',
  is_normalized BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (image_id, model_name)
);

CREATE INDEX idx_image_embeddings_item ON image_embeddings(item_id);
CREATE INDEX idx_image_embeddings_institution ON image_embeddings(institution_id);
CREATE INDEX idx_image_embeddings_hnsw ON image_embeddings USING hnsw (embedding vector_cosine_ops);

-- -----------------------------------------------------------------------------
-- 10. TEXT EMBEDDINGS (Sentence Transformers 384-dim normalized vectors)
-- -----------------------------------------------------------------------------
CREATE TABLE text_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL UNIQUE REFERENCES items(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  embedding vector(384) NOT NULL,
  model_name TEXT NOT NULL DEFAULT 'all-MiniLM-L6-v2',
  source_text_hash TEXT,
  is_normalized BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_text_embeddings_institution ON text_embeddings(institution_id);
CREATE INDEX idx_text_embeddings_hnsw ON text_embeddings USING hnsw (embedding vector_cosine_ops);
CREATE TRIGGER trg_text_embeddings_updated_at
  BEFORE UPDATE ON text_embeddings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 11. MATCHES
-- -----------------------------------------------------------------------------
CREATE TABLE matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  lost_item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  status match_status NOT NULL DEFAULT 'candidate',
  overall_score DOUBLE PRECISION NOT NULL CHECK (overall_score >= 0 AND overall_score <= 1),
  visual_score DOUBLE PRECISION CHECK (visual_score >= 0 AND visual_score <= 1),
  description_score DOUBLE PRECISION CHECK (description_score >= 0 AND description_score <= 1),
  location_score DOUBLE PRECISION CHECK (location_score >= 0 AND location_score <= 1),
  time_score DOUBLE PRECISION CHECK (time_score >= 0 AND time_score <= 1),
  attribute_score DOUBLE PRECISION CHECK (attribute_score >= 0 AND attribute_score <= 1),
  recommendation TEXT NOT NULL DEFAULT 'investigate',
  ai_explanation TEXT,
  missing_signals TEXT[] NOT NULL DEFAULT '{}',
  weights_used JSONB NOT NULL DEFAULT '{"visual":0.40,"description":0.25,"location":0.20,"time":0.15}'::jsonb,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lost_item_id, found_item_id),
  CHECK (lost_item_id <> found_item_id)
);

CREATE INDEX idx_matches_institution_status ON matches(institution_id, status);
CREATE INDEX idx_matches_lost_item ON matches(lost_item_id);
CREATE INDEX idx_matches_found_item ON matches(found_item_id);
CREATE INDEX idx_matches_score ON matches(overall_score DESC);
CREATE TRIGGER trg_matches_updated_at
  BEFORE UPDATE ON matches
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 12. MATCH EVIDENCE
-- -----------------------------------------------------------------------------
CREATE TABLE match_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('positive', 'contradictory', 'unavailable')),
  signal_name TEXT NOT NULL,
  detail TEXT NOT NULL,
  weight_contribution DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_match_evidence_match ON match_evidence(match_id);

-- -----------------------------------------------------------------------------
-- 13. VERIFICATION SESSIONS
-- -----------------------------------------------------------------------------
CREATE TABLE verification_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status verification_status NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  overall_evaluation_score DOUBLE PRECISION,
  reviewer_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reviewer_notes TEXT,
  escalation_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '72 hours'),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_verification_sessions_match ON verification_sessions(match_id);
CREATE INDEX idx_verification_sessions_claimant ON verification_sessions(claimant_id);
CREATE INDEX idx_verification_sessions_status ON verification_sessions(institution_id, status);
CREATE TRIGGER trg_verification_sessions_updated_at
  BEFORE UPDATE ON verification_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 14. VERIFICATION QUESTIONS (Never expose expected_answer_encrypted to client)
-- -----------------------------------------------------------------------------
CREATE TABLE verification_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES verification_sessions(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  question_order INTEGER NOT NULL,
  question_text TEXT NOT NULL,
  clue_category TEXT,
  expected_answer_encrypted TEXT NOT NULL,
  keywords TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_verification_questions_session ON verification_questions(session_id);

-- -----------------------------------------------------------------------------
-- 15. VERIFICATION ANSWERS
-- -----------------------------------------------------------------------------
CREATE TABLE verification_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES verification_sessions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES verification_questions(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  submitted_answer TEXT NOT NULL,
  similarity_score DOUBLE PRECISION,
  is_match BOOLEAN NOT NULL DEFAULT FALSE,
  evaluation_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_verification_answers_session ON verification_answers(session_id);

-- -----------------------------------------------------------------------------
-- 16. HANDOVER LOCATIONS (Approved Safe Campus Spots)
-- -----------------------------------------------------------------------------
CREATE TABLE handover_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  campus_id UUID NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  location_id UUID REFERENCES campus_locations(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  operating_hours TEXT,
  is_staffed BOOLEAN NOT NULL DEFAULT TRUE,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_handover_locations_campus ON handover_locations(campus_id);
CREATE TRIGGER trg_handover_locations_updated_at
  BEFORE UPDATE ON handover_locations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 17. RECOVERY REQUESTS
-- -----------------------------------------------------------------------------
CREATE TABLE recovery_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  match_id UUID NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  verification_session_id UUID REFERENCES verification_sessions(id) ON DELETE SET NULL,
  claimant_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  finder_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  handover_location_id UUID REFERENCES handover_locations(id) ON DELETE SET NULL,
  custom_location_note TEXT,
  proposed_time TIMESTAMPTZ,
  status recovery_status NOT NULL DEFAULT 'requested',
  claimant_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  finder_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  claimant_completed BOOLEAN NOT NULL DEFAULT FALSE,
  finder_completed BOOLEAN NOT NULL DEFAULT FALSE,
  share_contact_with_other BOOLEAN NOT NULL DEFAULT FALSE,
  cancellation_reason TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_recovery_requests_institution ON recovery_requests(institution_id);
CREATE INDEX idx_recovery_requests_claimant ON recovery_requests(claimant_id);
CREATE INDEX idx_recovery_requests_finder ON recovery_requests(finder_id);
CREATE TRIGGER trg_recovery_requests_updated_at
  BEFORE UPDATE ON recovery_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 18. NOTIFICATIONS
-- -----------------------------------------------------------------------------
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type notification_type NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  deep_link TEXT,
  related_item_id UUID REFERENCES items(id) ON DELETE SET NULL,
  related_match_id UUID REFERENCES matches(id) ON DELETE SET NULL,
  dedupe_key TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  email_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, dedupe_key)
);

CREATE INDEX idx_notifications_user_unread ON notifications(user_id, is_read, created_at DESC);

-- -----------------------------------------------------------------------------
-- 19. AGENT RUNS (LangGraph Orchestration Checkpoints & Runs)
-- -----------------------------------------------------------------------------
CREATE TABLE agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  trigger_item_id UUID REFERENCES items(id) ON DELETE SET NULL,
  match_id UUID REFERENCES matches(id) ON DELETE SET NULL,
  idempotency_key TEXT UNIQUE,
  workflow_type TEXT NOT NULL,
  current_node TEXT NOT NULL DEFAULT 'supervisor',
  status agent_run_status NOT NULL DEFAULT 'queued',
  retry_count INTEGER NOT NULL DEFAULT 0,
  state_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_agent_runs_institution ON agent_runs(institution_id, status);
CREATE INDEX idx_agent_runs_item ON agent_runs(trigger_item_id);
CREATE INDEX idx_agent_runs_match ON agent_runs(match_id);
CREATE TRIGGER trg_agent_runs_updated_at
  BEFORE UPDATE ON agent_runs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 20. AGENT EVENTS (Step-by-step Observability Timeline)
-- -----------------------------------------------------------------------------
CREATE TABLE agent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_run_id UUID NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  agent_name TEXT NOT NULL,
  task_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed', 'skipped', 'retrying')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  input_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_agent_events_run ON agent_events(agent_run_id, created_at ASC);
CREATE INDEX idx_agent_events_institution ON agent_events(institution_id);

-- -----------------------------------------------------------------------------
-- 21. AUDIT LOGS
-- -----------------------------------------------------------------------------
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_institution_created ON audit_logs(institution_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id);

-- -----------------------------------------------------------------------------
-- 22. REPORTS (Moderation, Abuse, & Disputed Match Reports)
-- -----------------------------------------------------------------------------
CREATE TABLE reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  target_item_id UUID REFERENCES items(id) ON DELETE CASCADE,
  target_match_id UUID REFERENCES matches(id) ON DELETE CASCADE,
  target_user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  status moderation_report_status NOT NULL DEFAULT 'open',
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  resolution_notes TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reports_institution_status ON reports(institution_id, status);
CREATE TRIGGER trg_reports_updated_at
  BEFORE UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- PGVECTOR SIMILARITY RPC FUNCTIONS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION match_image_embeddings(
  query_embedding vector(512),
  p_institution_id UUID,
  p_target_type item_type,
  p_limit INTEGER DEFAULT 20
)
RETURNS TABLE (
  item_id UUID,
  image_id UUID,
  similarity DOUBLE PRECISION
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT DISTINCT ON (ie.item_id)
    ie.item_id,
    ie.image_id,
    1 - (ie.embedding <=> query_embedding) AS similarity
  FROM image_embeddings ie
  JOIN items i ON i.id = ie.item_id
  WHERE ie.institution_id = p_institution_id
    AND i.type = p_target_type
    AND i.is_draft = FALSE
    AND i.is_removed = FALSE
    AND i.status NOT IN ('recovered', 'closed', 'archived')
  ORDER BY ie.item_id, (ie.embedding <=> query_embedding) ASC
  LIMIT p_limit;
$$;

CREATE OR REPLACE FUNCTION match_text_embeddings(
  query_embedding vector(384),
  p_institution_id UUID,
  p_target_type item_type,
  p_limit INTEGER DEFAULT 20
)
RETURNS TABLE (
  item_id UUID,
  similarity DOUBLE PRECISION
)
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT
    te.item_id,
    1 - (te.embedding <=> query_embedding) AS similarity
  FROM text_embeddings te
  JOIN items i ON i.id = te.item_id
  WHERE te.institution_id = p_institution_id
    AND i.type = p_target_type
    AND i.is_draft = FALSE
    AND i.is_removed = FALSE
    AND i.status NOT IN ('recovered', 'closed', 'archived')
  ORDER BY (te.embedding <=> query_embedding) ASC
  LIMIT p_limit;
$$;
