import { getSupabaseAdmin } from '../config/supabase.js';

export interface AuditLogInput {
  institutionId: string;
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function writeAuditLog(input: AuditLogInput): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('audit_logs').insert({
      institution_id: input.institutionId,
      actor_id: input.actorId ?? null,
      action: input.action,
      resource_type: input.resourceType,
      resource_id: input.resourceId ?? null,
      metadata: input.metadata ?? {},
      ip_address: input.ipAddress ?? null,
    });
  } catch (err) {
    console.error('[AuditLog] Failed to persist audit log:', err);
  }
}
