export type UserRole = 'student' | 'finder' | 'moderator' | 'admin';

export interface Institution {
  id: string;
  name: string;
  slug: string;
  domain: string;
  campuses?: Campus[];
}

export interface Campus {
  id: string;
  institution_id: string;
  name: string;
  code: string;
  address?: string | null;
  city?: string | null;
  center_lat?: number | null;
  center_lng?: number | null;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  institution_id: string;
  campus_id?: string | null;
  student_or_staff_id?: string | null;
  department?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  email_verified: boolean;
  institutions?: Institution | null;
  campuses?: Campus | null;
}

export interface ItemImage {
  id: string;
  storage_path: string;
  public_url?: string | null;
  mime_type: string;
  file_size_bytes: number;
  is_primary: boolean;
}

export interface ItemAttribute {
  id: string;
  category?: string | null;
  object_name?: string | null;
  colors: string[];
  brand?: string | null;
  model?: string | null;
  visible_features: string[];
  shape?: string | null;
  material?: string | null;
  confidence?: number | null;
  provider?: string;
  analysis_status?: string;
  is_simulated?: boolean;
}

export interface ItemReport {
  id: string;
  institution_id: string;
  campus_id: string;
  reporter_id: string;
  type: 'lost' | 'found';
  status: string;
  is_draft: boolean;
  title: string;
  category: string;
  description: string;
  building?: string | null;
  specific_location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  hide_exact_location?: boolean;
  event_date?: string | null;
  event_time?: string | null;
  event_timestamp?: string | null;
  color?: string | null;
  brand?: string | null;
  model?: string | null;
  distinguishing_features?: string | null;
  visible_condition?: string | null;
  reward_info?: string | null;
  has_private_clues?: boolean;
  private_clues?: string | null;
  ai_analysis_status: string;
  created_at: string;
  updated_at: string;
  campuses?: { id: string; name: string; code: string } | null;
  item_images?: ItemImage[];
  item_attributes?: ItemAttribute[];
}

export interface MatchEvidence {
  id: string;
  evidence_type: 'positive' | 'contradictory' | 'unavailable';
  signal_name: string;
  detail: string;
  weight_contribution?: number | null;
}

export interface MatchRecord {
  id: string;
  institution_id: string;
  lost_item_id: string;
  found_item_id: string;
  status: string;
  overall_score: number;
  visual_score?: number | null;
  description_score?: number | null;
  location_score?: number | null;
  time_score?: number | null;
  attribute_score?: number | null;
  recommendation: string;
  ai_explanation?: string | null;
  missing_signals: string[];
  is_simulated?: boolean;
  created_at: string;
  lost_item?: Partial<ItemReport>;
  found_item?: Partial<ItemReport>;
}

export interface AgentEvent {
  id: string;
  agent_run_id: string;
  agent_name: string;
  task_name: string;
  status: 'started' | 'completed' | 'failed' | 'skipped' | 'retrying';
  started_at: string;
  completed_at?: string | null;
  duration_ms?: number | null;
  output_summary: Record<string, unknown>;
  error_message?: string | null;
}

export interface AgentRun {
  id: string;
  trigger_item_id?: string | null;
  match_id?: string | null;
  workflow_type: string;
  current_node: string;
  status: string;
  retry_count: number;
  is_simulated: boolean;
  error_message?: string | null;
  started_at: string;
  completed_at?: string | null;
  agent_events?: AgentEvent[];
}

export interface VerificationSession {
  id: string;
  match_id: string;
  claimant_id: string;
  status: string;
  attempt_count: number;
  max_attempts: number;
  overall_evaluation_score?: number | null;
  escalation_reason?: string | null;
  expires_at?: string;
  completed_at?: string | null;
}

export interface VerificationQuestion {
  id: string;
  question_order: number;
  question_text: string;
  clue_category?: string | null;
}

export interface HandoverLocation {
  id: string;
  campus_id: string;
  name: string;
  description?: string | null;
  operating_hours?: string | null;
  is_staffed: boolean;
  latitude?: number | null;
  longitude?: number | null;
}

export interface RecoveryRequest {
  id: string;
  match_id: string;
  claimant_id: string;
  finder_id: string;
  handover_location_id?: string | null;
  custom_location_note?: string | null;
  proposed_time?: string | null;
  status: string;
  claimant_confirmed: boolean;
  finder_confirmed: boolean;
  claimant_completed: boolean;
  finder_completed: boolean;
  share_contact_with_other: boolean;
  handover_locations?: HandoverLocation | null;
  matches?: Partial<MatchRecord>;
  claimant?: { id: string; full_name: string; email?: string; phone?: string } | null;
  finder?: { id: string; full_name: string; email?: string; phone?: string } | null;
  completed_at?: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  deep_link?: string | null;
  is_read: boolean;
  created_at: string;
}
