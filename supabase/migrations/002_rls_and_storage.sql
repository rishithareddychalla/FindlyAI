-- =============================================================================
-- FINDLY AI — ROW-LEVEL SECURITY, COLUMN PROTECTION, STORAGE & REALTIME
-- =============================================================================

-- -----------------------------------------------------------------------------
-- SECURITY HELPER FUNCTIONS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_user_institution_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT institution_id FROM profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION current_user_role()
RETURNS user_role
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT role FROM profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION is_institution_staff()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
      AND role IN ('moderator', 'admin')
      AND is_suspended = FALSE
  );
$$;

-- -----------------------------------------------------------------------------
-- COLUMN-LEVEL PROTECTION FOR SENSITIVE DATA
-- Never expose private clues or verification expected answers via direct PostgREST
-- -----------------------------------------------------------------------------
REVOKE SELECT (private_clues_encrypted) ON items FROM anon, authenticated;
REVOKE SELECT (expected_answer_encrypted) ON verification_questions FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- ENABLE RLS ON ALL 22 TABLES
-- -----------------------------------------------------------------------------
ALTER TABLE institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE items ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE image_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE text_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE handover_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- RLS POLICIES
-- -----------------------------------------------------------------------------

-- Institutions: public active listing for signup/campus selector, or own institution
CREATE POLICY "institutions_read_active" ON institutions
  FOR SELECT USING (is_active = TRUE);

-- Campuses & Campus Locations & Handover Locations: tenant-isolated read, admin write
CREATE POLICY "campuses_tenant_read" ON campuses
  FOR SELECT USING (
    auth.uid() IS NULL OR institution_id = current_user_institution_id()
  );

CREATE POLICY "campus_locations_tenant_read" ON campus_locations
  FOR SELECT USING (institution_id = current_user_institution_id());

CREATE POLICY "campus_locations_admin_write" ON campus_locations
  FOR ALL USING (
    institution_id = current_user_institution_id() AND is_institution_staff()
  );

CREATE POLICY "handover_locations_tenant_read" ON handover_locations
  FOR SELECT USING (institution_id = current_user_institution_id());

CREATE POLICY "handover_locations_admin_write" ON handover_locations
  FOR ALL USING (
    institution_id = current_user_institution_id() AND is_institution_staff()
  );

-- Profiles: users read same-institution profiles (safe fields via API), update own
CREATE POLICY "profiles_read_own_or_tenant" ON profiles
  FOR SELECT USING (
    id = auth.uid() OR institution_id = current_user_institution_id()
  );

CREATE POLICY "profiles_update_own" ON profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- User preferences: strictly own
CREATE POLICY "user_preferences_own" ON user_preferences
  FOR ALL USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Items: tenant-isolated; drafts only visible to reporter
CREATE POLICY "items_tenant_read" ON items
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND is_removed = FALSE
    AND (is_draft = FALSE OR reporter_id = auth.uid() OR is_institution_staff())
  );

CREATE POLICY "items_insert_own" ON items
  FOR INSERT WITH CHECK (
    institution_id = current_user_institution_id()
    AND reporter_id = auth.uid()
  );

CREATE POLICY "items_update_own_or_staff" ON items
  FOR UPDATE USING (
    institution_id = current_user_institution_id()
    AND (reporter_id = auth.uid() OR is_institution_staff())
  );

-- Item images & attributes: follow item tenant visibility
CREATE POLICY "item_images_tenant_read" ON item_images
  FOR SELECT USING (institution_id = current_user_institution_id());

CREATE POLICY "item_attributes_tenant_read" ON item_attributes
  FOR SELECT USING (institution_id = current_user_institution_id());

-- Embeddings: server/AI service only (service_role bypasses RLS); staff can inspect metadata
CREATE POLICY "image_embeddings_staff_read" ON image_embeddings
  FOR SELECT USING (institution_id = current_user_institution_id() AND is_institution_staff());

CREATE POLICY "text_embeddings_staff_read" ON text_embeddings
  FOR SELECT USING (institution_id = current_user_institution_id() AND is_institution_staff());

-- Matches & Match Evidence: visible to involved reporters and institution staff
CREATE POLICY "matches_involved_read" ON matches
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (
      is_institution_staff()
      OR EXISTS (
        SELECT 1 FROM items i
        WHERE (i.id = matches.lost_item_id OR i.id = matches.found_item_id)
          AND i.reporter_id = auth.uid()
      )
    )
  );

CREATE POLICY "match_evidence_involved_read" ON match_evidence
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (
      is_institution_staff()
      OR EXISTS (
        SELECT 1 FROM matches m
        JOIN items i ON (i.id = m.lost_item_id OR i.id = m.found_item_id)
        WHERE m.id = match_evidence.match_id AND i.reporter_id = auth.uid()
      )
    )
  );

-- Verification: strictly claimant and staff (never finder or other users)
CREATE POLICY "verification_sessions_claimant_or_staff" ON verification_sessions
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (claimant_id = auth.uid() OR is_institution_staff())
  );

CREATE POLICY "verification_questions_claimant_or_staff" ON verification_questions
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND EXISTS (
      SELECT 1 FROM verification_sessions vs
      WHERE vs.id = verification_questions.session_id
        AND (vs.claimant_id = auth.uid() OR is_institution_staff())
    )
  );

CREATE POLICY "verification_answers_claimant_or_staff" ON verification_answers
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND EXISTS (
      SELECT 1 FROM verification_sessions vs
      WHERE vs.id = verification_answers.session_id
        AND (vs.claimant_id = auth.uid() OR is_institution_staff())
    )
  );

-- Recovery requests: strictly claimant, finder, and staff
CREATE POLICY "recovery_requests_parties_or_staff" ON recovery_requests
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (claimant_id = auth.uid() OR finder_id = auth.uid() OR is_institution_staff())
  );

-- Notifications: strictly owner
CREATE POLICY "notifications_own_read" ON notifications
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "notifications_own_update" ON notifications
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Agent runs & events: involved reporters or institution staff
CREATE POLICY "agent_runs_tenant_read" ON agent_runs
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (
      is_institution_staff()
      OR EXISTS (
        SELECT 1 FROM items i
        WHERE i.id = agent_runs.trigger_item_id AND i.reporter_id = auth.uid()
      )
    )
  );

CREATE POLICY "agent_events_tenant_read" ON agent_events
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (
      is_institution_staff()
      OR EXISTS (
        SELECT 1 FROM agent_runs ar
        JOIN items i ON i.id = ar.trigger_item_id
        WHERE ar.id = agent_events.agent_run_id AND i.reporter_id = auth.uid()
      )
    )
  );

-- Audit logs: institution staff only
CREATE POLICY "audit_logs_staff_read" ON audit_logs
  FOR SELECT USING (institution_id = current_user_institution_id() AND is_institution_staff());

-- Reports (moderation): reporter or institution staff
CREATE POLICY "reports_read_own_or_staff" ON reports
  FOR SELECT USING (
    institution_id = current_user_institution_id()
    AND (reporter_id = auth.uid() OR is_institution_staff())
  );

CREATE POLICY "reports_insert_own" ON reports
  FOR INSERT WITH CHECK (
    institution_id = current_user_institution_id()
    AND reporter_id = auth.uid()
  );

-- -----------------------------------------------------------------------------
-- SUPABASE STORAGE BUCKET & POLICIES
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'item-images',
  'item-images',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "item_images_bucket_read" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'item-images'
    AND auth.role() = 'authenticated'
  );

CREATE POLICY "item_images_bucket_upload" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'item-images'
    AND auth.role() = 'authenticated'
  );

CREATE POLICY "item_images_bucket_delete_own" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'item-images'
    AND auth.uid() = owner
  );

-- -----------------------------------------------------------------------------
-- SUPABASE REALTIME PUBLICATION
-- -----------------------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE agent_events;
ALTER PUBLICATION supabase_realtime ADD TABLE matches;
ALTER PUBLICATION supabase_realtime ADD TABLE recovery_requests;
