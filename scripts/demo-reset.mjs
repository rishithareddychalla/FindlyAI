#!/usr/bin/env node
/**
 * Findly AI — Demo Reset Script
 * Resets demo match, verification, and recovery records back to the initial
 * Central Library Navy Blue Backpack hackathon demonstration state.
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key || url.includes('your-project')) {
  console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in .env');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

const DEMO_MATCH_ID = '55555555-5555-5555-5555-555555555501';
const DEMO_LOST_ID = '44444444-4444-4444-4444-444444444401';
const DEMO_FOUND_ID = '44444444-4444-4444-4444-444444444402';

async function resetDemo() {
  console.log('Resetting Findly AI hackathon demo scenario...');

  await supabase.from('recovery_requests').delete().eq('match_id', DEMO_MATCH_ID);
  await supabase.from('verification_sessions').delete().eq('match_id', DEMO_MATCH_ID);
  await supabase
    .from('matches')
    .update({ status: 'candidate', reviewed_by: null, reviewed_at: null })
    .eq('id', DEMO_MATCH_ID);

  await supabase.from('items').update({ status: 'matched' }).in('id', [DEMO_LOST_ID, DEMO_FOUND_ID]);

  console.log('Demo scenario reset complete.');
}

resetDemo().catch((err) => {
  console.error('Demo reset failed:', err);
  process.exit(1);
});
