-- =============================================================================
-- FINDLY AI — PHASE 3 MIGRATION: STORAGE TENANT ISOLATION, CHECKPOINT METADATA
-- TYPE, AND QR BRUTE-FORCE PROTECTION
-- =============================================================================

-- 1. Fix Storage Bucket RLS to enforce institution-level folder isolation
DROP POLICY IF EXISTS "item_images_bucket_read" ON storage.objects;
DROP POLICY IF EXISTS "item_images_bucket_upload" ON storage.objects;

CREATE POLICY "item_images_bucket_read" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'item-images'
    AND auth.role() = 'authenticated'
    AND (storage.foldername(name))[1] = current_user_institution_id()::text
  );

CREATE POLICY "item_images_bucket_upload" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'item-images'
    AND auth.role() = 'authenticated'
    AND (storage.foldername(name))[1] = current_user_institution_id()::text
  );

-- 2. Store checkpoint metadata serialization type separately from checkpoint payload type
ALTER TABLE langgraph_checkpoints
  ADD COLUMN IF NOT EXISTS meta_type TEXT NOT NULL DEFAULT 'msgpack';

-- 3. Track failed QR verification attempts to prevent brute-force guessing
ALTER TABLE recovery_requests
  ADD COLUMN IF NOT EXISTS qr_failed_attempts INTEGER NOT NULL DEFAULT 0;
