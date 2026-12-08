import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { writeAuditLog } from '../../services/audit.js';
import { triggerAiPipelineForItem } from '../items/items.routes.js';

export const matchesRouter = Router();

const MATCH_SELECT = `
  id, institution_id, lost_item_id, found_item_id, status,
  overall_score, visual_score, description_score, location_score, time_score, attribute_score,
  recommendation, ai_explanation, missing_signals, weights_used, is_simulated,
  reviewed_by, reviewed_at, created_at, updated_at,
  lost_item:items!matches_lost_item_id_fkey(
    id, title, category, description, building, specific_location, event_date, event_timestamp,
    color, brand, model, distinguishing_features, status, reporter_id, has_private_clues,
    item_images(id, public_url, storage_path, is_primary),
    item_attributes(category, object_name, colors, brand, model, visible_features, shape, material, confidence)
  ),
  found_item:items!matches_found_item_id_fkey(
    id, title, category, description, building, specific_location, event_date, event_timestamp,
    color, brand, model, distinguishing_features, visible_condition, status, reporter_id,
    item_images(id, public_url, storage_path, is_primary),
    item_attributes(category, object_name, colors, brand, model, visible_features, shape, material, confidence)
  )
`;

matchesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';

    let query = supabase
      .from('matches')
      .select(MATCH_SELECT)
      .eq('institution_id', req.user!.institutionId)
      .order('overall_score', { ascending: false });

    if (status && status !== 'all') {
      query = query.eq('status', status);
    }

    const { data, error } = await query.limit(100);
    if (error) throw new AppError(error.message, 500, 'MATCHES_FETCH_FAILED');

    const visible = (data ?? []).filter((m) => {
      if (isStaff) return true;
      const lost = m.lost_item as unknown as { reporter_id?: string } | null;
      const found = m.found_item as unknown as { reporter_id?: string } | null;
      return lost?.reporter_id === req.user!.id || found?.reporter_id === req.user!.id;
    });

    res.json({ matches: visible });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: match, error } = await supabase
      .from('matches')
      .select(MATCH_SELECT)
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (error) throw new AppError(error.message, 500, 'MATCH_FETCH_FAILED');
    if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');

    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    const lost = match.lost_item as unknown as { reporter_id?: string } | null;
    const found = match.found_item as unknown as { reporter_id?: string } | null;
    if (!isStaff && lost?.reporter_id !== req.user!.id && found?.reporter_id !== req.user!.id) {
      throw new AppError('You do not have access to this match.', 403, 'FORBIDDEN');
    }

    const [{ data: evidence }, { data: agentRuns }, { data: verificationSessions }, { data: recovery }] =
      await Promise.all([
        supabase.from('match_evidence').select('*').eq('match_id', match.id).order('created_at', { ascending: true }),
        supabase
          .from('agent_runs')
          .select('*, agent_events(*)')
          .or(`match_id.eq.${match.id},trigger_item_id.eq.${match.lost_item_id},trigger_item_id.eq.${match.found_item_id}`)
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('verification_sessions')
          .select('id, status, attempt_count, max_attempts, overall_evaluation_score, escalation_reason, created_at, completed_at')
          .eq('match_id', match.id)
          .order('created_at', { ascending: false }),
        supabase.from('recovery_requests').select('*, handover_locations(*)').eq('match_id', match.id).maybeSingle(),
      ]);

    res.json({
      match,
      evidence: evidence ?? [],
      agentRuns: agentRuns ?? [],
      verificationSessions: verificationSessions ?? [],
      recovery: recovery ?? null,
    });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id/evidence', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: match } = await supabase
      .from('matches')
      .select(
        'id, lost_item:items!matches_lost_item_id_fkey(reporter_id), found_item:items!matches_found_item_id_fkey(reporter_id)'
      )
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    const lost = match.lost_item as unknown as { reporter_id?: string } | null;
    const found = match.found_item as unknown as { reporter_id?: string } | null;
    if (!isStaff && lost?.reporter_id !== req.user!.id && found?.reporter_id !== req.user!.id) {
      throw new AppError('You do not have access to this match evidence.', 403, 'FORBIDDEN');
    }

    const { data, error } = await supabase
      .from('match_evidence')
      .select('*')
      .eq('match_id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .order('created_at', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'EVIDENCE_FETCH_FAILED');
    res.json({ evidence: data ?? [] });
  } catch (err) {
    next(err);
  }
});

matchesRouter.post('/:id/investigate', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: match } = await supabase
      .from('matches')
      .select(
        'id, lost_item_id, found_item_id, institution_id, lost_item:items!matches_lost_item_id_fkey(reporter_id), found_item:items!matches_found_item_id_fkey(reporter_id)'
      )
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    const lost = match.lost_item as unknown as { reporter_id?: string } | null;
    const found = match.found_item as unknown as { reporter_id?: string } | null;
    if (!isStaff && lost?.reporter_id !== req.user!.id && found?.reporter_id !== req.user!.id) {
      throw new AppError('Forbidden.', 403, 'FORBIDDEN');
    }

    await supabase.from('matches').update({ status: 'investigating' }).eq('id', match.id);
    const result = await triggerAiPipelineForItem(match.lost_item_id, req.user!.institutionId);

    res.json({ status: 'investigating', aiPipeline: result });
  } catch (err) {
    next(err);
  }
});

const patchMatchStatusSchema = z.object({
  status: z.enum(['investigating', 'rejected', 'expired']),
  reason: z.string().max(500).optional(),
});

matchesRouter.patch('/:id/status', requireAuth, async (req, res, next) => {
  try {
    const body = patchMatchStatusSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: match } = await supabase
      .from('matches')
      .select(
        'id, institution_id, lost_item:items!matches_lost_item_id_fkey(reporter_id), found_item:items!matches_found_item_id_fkey(reporter_id)'
      )
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');

    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    const lost = match.lost_item as unknown as { reporter_id?: string } | null;
    const found = match.found_item as unknown as { reporter_id?: string } | null;
    if (!isStaff && lost?.reporter_id !== req.user!.id && found?.reporter_id !== req.user!.id) {
      throw new AppError('Forbidden.', 403, 'FORBIDDEN');
    }

    const { data: updated, error } = await supabase
      .from('matches')
      .update({
        status: body.status,
        reviewed_by: req.user!.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', match.id)
      .select('*')
      .single();

    if (error) throw new AppError(error.message, 500, 'MATCH_UPDATE_FAILED');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: `match.status.${body.status}`,
      resourceType: 'match',
      resourceId: match.id,
      metadata: { reason: body.reason ?? null },
      ipAddress: req.ip ?? null,
    });

    res.json({ match: updated });
  } catch (err) {
    next(err);
  }
});
