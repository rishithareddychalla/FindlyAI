import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { writeAuditLog } from '../../services/audit.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('moderator', 'admin'));

adminRouter.get('/reports', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('reports')
      .select('*, items(id, title, type, status), profiles!reports_reporter_id_fkey(id, full_name, email)')
      .eq('institution_id', req.user!.institutionId)
      .order('created_at', { ascending: false });

    if (error) throw new AppError(error.message, 500, 'ADMIN_REPORTS_FETCH_FAILED');
    res.json({ reports: data ?? [] });
  } catch (err) {
    next(err);
  }
});

const patchReportSchema = z.object({
  status: z.enum(['under_review', 'resolved', 'dismissed']),
  resolutionNotes: z.string().max(1000).optional(),
  removeTargetItem: z.boolean().optional(),
});

adminRouter.patch('/reports/:id', async (req, res, next) => {
  try {
    const body = patchReportSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: report, error } = await supabase
      .from('reports')
      .update({
        status: body.status,
        reviewed_by: req.user!.id,
        resolution_notes: body.resolutionNotes ?? null,
        resolved_at: body.status === 'resolved' || body.status === 'dismissed' ? new Date().toISOString() : null,
      })
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .select('*')
      .maybeSingle();

    if (error) throw new AppError(error.message, 500, 'ADMIN_REPORT_UPDATE_FAILED');
    if (!report) throw new AppError('Moderation report not found.', 404, 'REPORT_NOT_FOUND');

    if (body.removeTargetItem && report.target_item_id) {
      await supabase
        .from('items')
        .update({ is_removed: true, status: 'archived' })
        .eq('id', report.target_item_id)
        .eq('institution_id', req.user!.institutionId);
    }

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: `admin.report.${body.status}`,
      resourceType: 'report',
      resourceId: report.id,
      metadata: { removeTargetItem: Boolean(body.removeTargetItem) },
      ipAddress: req.ip ?? null,
    });

    res.json({ report });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/agent-runs', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('agent_runs')
      .select('*, agent_events(*)')
      .eq('institution_id', req.user!.institutionId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw new AppError(error.message, 500, 'AGENT_RUNS_FETCH_FAILED');
    res.json({ agentRuns: data ?? [] });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/audit-logs', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*, profiles(id, full_name, email)')
      .eq('institution_id', req.user!.institutionId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) throw new AppError(error.message, 500, 'AUDIT_LOGS_FETCH_FAILED');
    res.json({ auditLogs: data ?? [] });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, campus_id, department, is_suspended, suspended_reason, created_at')
      .eq('institution_id', req.user!.institutionId)
      .order('created_at', { ascending: false });

    if (error) throw new AppError(error.message, 500, 'USERS_FETCH_FAILED');
    res.json({ users: data ?? [] });
  } catch (err) {
    next(err);
  }
});

const patchRoleSchema = z.object({
  role: z.enum(['student', 'finder', 'moderator', 'admin']),
});

adminRouter.patch('/users/:id/role', requireRole('admin'), async (req, res, next) => {
  try {
    const body = patchRoleSchema.parse(req.body);
    if (req.params.id === req.user!.id && body.role !== 'admin') {
      throw new AppError('Admins cannot demote themselves.', 400, 'SELF_DEMOTION_FORBIDDEN');
    }
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .update({ role: body.role })
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .select('id, email, full_name, role')
      .maybeSingle();

    if (error) throw new AppError(error.message, 500, 'ROLE_UPDATE_FAILED');
    if (!data) throw new AppError('User not found.', 404, 'USER_NOT_FOUND');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'admin.user.role_changed',
      resourceType: 'profile',
      resourceId: data.id,
      metadata: { newRole: body.role },
      ipAddress: req.ip ?? null,
    });

    res.json({ user: data });
  } catch (err) {
    next(err);
  }
});

const suspendSchema = z.object({
  isSuspended: z.boolean(),
  reason: z.string().max(300).optional(),
});

adminRouter.patch('/users/:id/suspend', async (req, res, next) => {
  try {
    const body = suspendSchema.parse(req.body);
    if (req.params.id === req.user!.id) {
      throw new AppError('You cannot suspend your own account.', 400, 'SELF_SUSPEND_FORBIDDEN');
    }

    const supabase = getSupabaseAdmin();
    const { data: targetUser } = await supabase
      .from('profiles')
      .select('id, role')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!targetUser) throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    if (targetUser.role === 'admin' && req.user!.role !== 'admin') {
      throw new AppError('Moderators cannot suspend institution administrators.', 403, 'TARGET_IS_ADMIN_FORBIDDEN');
    }

    const { data, error } = await supabase
      .from('profiles')
      .update({
        is_suspended: body.isSuspended,
        suspended_reason: body.isSuspended ? (body.reason ?? 'Suspended by administrator') : null,
      })
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .select('id, email, full_name, is_suspended, suspended_reason')
      .maybeSingle();

    if (error) throw new AppError(error.message, 500, 'SUSPEND_UPDATE_FAILED');
    if (!data) throw new AppError('User not found.', 404, 'USER_NOT_FOUND');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: body.isSuspended ? 'admin.user.suspended' : 'admin.user.unsuspended',
      resourceType: 'profile',
      resourceId: data.id,
      metadata: { reason: body.reason ?? null },
      ipAddress: req.ip ?? null,
    });

    res.json({ user: data });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/verification-queue', async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('verification_sessions')
      .select(
        `id, match_id, claimant_id, status, attempt_count, max_attempts, overall_evaluation_score, escalation_reason, created_at,
         claimant:profiles!verification_sessions_claimant_id_fkey(id, full_name, email),
         matches(id, overall_score, lost_item:items!matches_lost_item_id_fkey(id, title, category), found_item:items!matches_found_item_id_fkey(id, title, category))`
      )
      .eq('institution_id', req.user!.institutionId)
      .in('status', ['manual_review', 'in_progress'])
      .order('created_at', { ascending: false });

    if (error) throw new AppError(error.message, 500, 'VERIFICATION_QUEUE_FAILED');
    res.json({ sessions: data ?? [] });
  } catch (err) {
    next(err);
  }
});
