-- =============================================================================
-- FINDLY AI — REALISTIC SEED DATA & HACKATHON DEMO SCENARIO
-- Includes: 2 Institutions, Campuses, Buildings, Handover Desks,
-- 50+ Lost Reports, 50+ Found Reports, Demo Match Scenario, and Recovery Records.
-- =============================================================================

-- Fixed UUIDs for deterministic demo references
DO $$
DECLARE
  inst_id UUID := '11111111-1111-1111-1111-111111111111';
  inst2_id UUID := '11111111-1111-1111-1111-111111111112';
  campus_main UUID := '22222222-2222-2222-2222-222222222221';
  campus_north UUID := '22222222-2222-2222-2222-222222222222';
  campus2_main UUID := '22222222-2222-2222-2222-222222222223';

  user_claimant UUID := '33333333-3333-3333-3333-333333333331';
  user_finder UUID := '33333333-3333-3333-3333-333333333332';
  user_mod UUID := '33333333-3333-3333-3333-333333333333';
  user_admin UUID := '33333333-3333-3333-3333-333333333334';

  demo_lost_id UUID := '44444444-4444-4444-4444-444444444401';
  demo_found_id UUID := '44444444-4444-4444-4444-444444444402';
  demo_decoy_id UUID := '44444444-4444-4444-4444-444444444403';
  demo_match_id UUID := '55555555-5555-5555-5555-555555555501';

  loc_library UUID := '66666666-6666-6666-6666-666666666601';
  loc_union UUID := '66666666-6666-6666-6666-666666666602';
  handover_lib UUID := '77777777-7777-7777-7777-777777777701';
  handover_sec UUID := '77777777-7777-7777-7777-777777777702';

  i INTEGER;
  cats TEXT[] := ARRAY['Backpack', 'Electronics', 'Wallet / ID', 'Keys', 'Water Bottle', 'Clothing', 'Books / Notes', 'Accessories'];
  colors TEXT[] := ARRAY['Black', 'Navy Blue', 'Silver', 'Crimson Red', 'Forest Green', 'Gray', 'Teal', 'Brown'];
  brands TEXT[] := ARRAY['Herschel', 'Apple', 'Hydro Flask', 'Sony', 'Nike', 'Jansport', 'Logitech', 'Coach'];
  buildings TEXT[] := ARRAY['Central Library', 'Engineering Block A', 'Student Union', 'Science Hall', 'Sports Complex', 'Main Cafeteria'];
BEGIN
  -- 1. Institutions
  INSERT INTO institutions (id, name, slug, domain, invite_code)
  VALUES
    (inst_id, 'Horizon Tech University', 'horizon-tech', 'horizontech.edu', 'HORIZON2026'),
    (inst2_id, 'Metro State College', 'metro-state', 'metrostate.edu', 'METRO2026')
  ON CONFLICT (id) DO NOTHING;

  -- 2. Campuses
  INSERT INTO campuses (id, institution_id, name, code, city, center_lat, center_lng)
  VALUES
    (campus_main, inst_id, 'Main Innovation Campus', 'MAIN', 'Bengaluru', 12.9716, 77.5946),
    (campus_north, inst_id, 'North Research Campus', 'NORTH', 'Bengaluru', 12.9850, 77.6050),
    (campus2_main, inst2_id, 'Metro Downtown Campus', 'DTWN', 'Mumbai', 19.0760, 72.8777)
  ON CONFLICT (id) DO NOTHING;

  -- 3. Campus Locations
  INSERT INTO campus_locations (id, institution_id, campus_id, building_name, building_code, floor, room_or_area, latitude, longitude, is_handover_approved)
  VALUES
    (loc_library, inst_id, campus_main, 'Central Library', 'LIB', '2nd Floor', 'Quiet Study Wing', 12.9718, 77.5948, TRUE),
    (loc_union, inst_id, campus_main, 'Student Union', 'SU', '1st Floor', 'Main Atrium', 12.9712, 77.5941, TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- 4. Approved Safe Handover Locations
  INSERT INTO handover_locations (id, institution_id, campus_id, location_id, name, description, operating_hours, is_staffed, latitude, longitude)
  VALUES
    (handover_lib, inst_id, campus_main, loc_library, 'Central Library Security Desk', 'Main entrance reception desk with CCTV and staff verification.', '08:00 - 22:00 Daily', TRUE, 12.9718, 77.5948),
    (handover_sec, inst_id, campus_main, loc_union, 'Campus Safety & Student Union Desk', '24/7 campus safety booth inside Student Union Ground Floor.', '24/7 Staffed', TRUE, 12.9712, 77.5941)
  ON CONFLICT (id) DO NOTHING;

  -- 5. Demo Auth Users (passwordless placeholder entries for local/demo SQL seeding)
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (user_claimant, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alex.claimant@horizontech.edu', '$2a$10$demoplaceholderhash0000000000000000000000000000000', NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Alex Rivera"}', NOW(), NOW()),
    (user_finder, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'maya.finder@horizontech.edu', '$2a$10$demoplaceholderhash0000000000000000000000000000000', NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Maya Lin"}', NOW(), NOW()),
    (user_mod, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'moderator@horizontech.edu', '$2a$10$demoplaceholderhash0000000000000000000000000000000', NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Jordan Patel"}', NOW(), NOW()),
    (user_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@horizontech.edu', '$2a$10$demoplaceholderhash0000000000000000000000000000000', NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Dr. Priya Nair"}', NOW(), NOW())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO profiles (id, institution_id, campus_id, email, full_name, role, department, email_verified)
  VALUES
    (user_claimant, inst_id, campus_main, 'alex.claimant@horizontech.edu', 'Alex Rivera', 'student', 'Computer Science', TRUE),
    (user_finder, inst_id, campus_main, 'maya.finder@horizontech.edu', 'Maya Lin', 'finder', 'Electrical Engineering', TRUE),
    (user_mod, inst_id, campus_main, 'moderator@horizontech.edu', 'Jordan Patel', 'moderator', 'Campus Safety', TRUE),
    (user_admin, inst_id, campus_main, 'admin@horizontech.edu', 'Dr. Priya Nair', 'admin', 'Student Affairs', TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- 6. Dedicated Hackathon Demo Scenario (Navy Blue Backpack in Central Library)
  INSERT INTO items (
    id, institution_id, campus_id, location_id, reporter_id, type, status,
    title, category, description, building, specific_location, latitude, longitude,
    event_date, event_time, event_timestamp, color, brand, model, distinguishing_features,
    private_clues_encrypted, has_private_clues, ai_analysis_status
  )
  VALUES
    (
      demo_lost_id, inst_id, campus_main, loc_library, user_claimant, 'lost', 'matched',
      'Navy Blue Herschel Classic Backpack', 'Backpack',
      'Lost my navy blue fabric backpack with tan zipper pulls after studying near the 2nd floor quiet wing of Central Library.',
      'Central Library', '2nd Floor Quiet Study Table 14', 12.9718, 77.5948,
      CURRENT_DATE - 1, '15:30:00', NOW() - INTERVAL '20 hours', 'Navy Blue', 'Herschel', 'Classic XL',
      'Silver carabiner on left shoulder strap',
      'Small red rocket sticker inside the front pocket and a spiral notebook labeled CS-402', TRUE, 'completed'
    ),
    (
      demo_found_id, inst_id, campus_main, loc_library, user_finder, 'found', 'matched',
      'Dark Blue Backpack Found Near Library Entrance', 'Backpack',
      'Found a dark blue canvas backpack left on a bench outside Central Library main turnstiles. Appears in good condition.',
      'Central Library', 'Main Entrance Turnstiles', 12.9717, 77.5947,
      CURRENT_DATE - 1, '17:45:00', NOW() - INTERVAL '18 hours', 'Dark Blue', 'Herschel', NULL,
      'Metal clip on strap',
      'Red rocket sticker inside front zippered pouch, CS-402 spiral notebook inside', TRUE, 'completed'
    ),
    (
      demo_decoy_id, inst_id, campus_main, loc_union, user_finder, 'found', 'found',
      'Crimson Red JanSport Backpack Found in Cafeteria', 'Backpack',
      'Red student backpack left near Main Cafeteria seating area with textbook inside.',
      'Main Cafeteria', 'East Dining Tables', 12.9708, 77.5935,
      CURRENT_DATE - 3, '12:15:00', NOW() - INTERVAL '72 hours', 'Crimson Red', 'JanSport', 'SuperBreak',
      'Black patch on front', NULL, FALSE, 'completed'
    )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO matches (
    id, institution_id, lost_item_id, found_item_id, status,
    overall_score, visual_score, description_score, location_score, time_score, attribute_score,
    recommendation, ai_explanation, missing_signals, is_simulated
  )
  VALUES (
    demo_match_id, inst_id, demo_lost_id, demo_found_id, 'candidate',
    0.89, 0.91, 0.88, 0.96, 0.92, 0.95,
    'investigate',
    'Supporting evidence: Both reports reference Central Library within 15m; compatible Navy/Dark Blue color profile and Herschel brand; found 2.0 hours after last seen.',
    ARRAY[]::text[], FALSE
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO match_evidence (match_id, institution_id, evidence_type, signal_name, detail)
  VALUES
    (demo_match_id, inst_id, 'positive', 'location', 'Reported within 15m of Central Library.'),
    (demo_match_id, inst_id, 'positive', 'brand_color', 'Exact brand match (Herschel) and compatible Dark/Navy Blue color.'),
    (demo_match_id, inst_id, 'positive', 'time', 'Found 2.2 hours after item was last seen.')
  ON CONFLICT DO NOTHING;

  -- 7. Bulk Realistic Seed Items (50 Lost + 50 Found Reports across campuses, buildings, categories)
  FOR i IN 1..50 LOOP
    INSERT INTO items (
      institution_id, campus_id, reporter_id, type, status,
      title, category, description, building, specific_location,
      latitude, longitude, event_date, event_timestamp,
      color, brand, distinguishing_features, has_private_clues, ai_analysis_status
    )
    VALUES (
      inst_id,
      CASE WHEN i % 5 = 0 THEN campus_north ELSE campus_main END,
      user_claimant,
      'lost',
      CASE WHEN i <= 4 THEN 'recovered'::item_status ELSE 'lost'::item_status END,
      colors[1 + (i % 8)] || ' ' || brands[1 + (i % 8)] || ' ' || cats[1 + (i % 8)] || ' #' || i,
      cats[1 + (i % 8)],
      'Lost item report #' || i || ' near ' || buildings[1 + (i % 6)] || '. Distinctive personal item belonging to student.',
      buildings[1 + (i % 6)],
      'Floor ' || (1 + (i % 3)) || ' Corridor',
      12.9710 + (i * 0.0001),
      77.5940 + (i * 0.0001),
      CURRENT_DATE - (i % 14),
      NOW() - ((i % 14) || ' days')::interval,
      colors[1 + (i % 8)],
      brands[1 + (i % 8)],
      'Minor wear near corner #' || i,
      FALSE,
      'completed'
    );

    INSERT INTO items (
      institution_id, campus_id, reporter_id, type, status,
      title, category, description, building, specific_location,
      latitude, longitude, event_date, event_timestamp,
      color, brand, visible_condition, has_private_clues, ai_analysis_status
    )
    VALUES (
      inst_id,
      CASE WHEN i % 5 = 0 THEN campus_north ELSE campus_main END,
      user_finder,
      'found',
      CASE WHEN i <= 4 THEN 'recovered'::item_status ELSE 'found'::item_status END,
      'Found ' || colors[1 + (i % 8)] || ' ' || cats[1 + (i % 8)] || ' #' || i,
      cats[1 + (i % 8)],
      'Found item report #' || i || ' turned in near ' || buildings[1 + (i % 6)] || '.',
      buildings[1 + (i % 6)],
      'Reception / Lobby Area',
      12.9711 + (i * 0.0001),
      77.5941 + (i * 0.0001),
      CURRENT_DATE - (i % 14),
      NOW() - ((i % 14) || ' days')::interval + INTERVAL '2 hours',
      colors[1 + (i % 8)],
      brands[1 + (i % 8)],
      'Good condition',
      FALSE,
      'completed'
    );
  END LOOP;
END $$;
