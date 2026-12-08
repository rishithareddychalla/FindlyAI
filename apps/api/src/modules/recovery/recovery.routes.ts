import crypto from 'crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { writeAuditLog } from '../../services/audit.js';
import { dispatchNotification } from '../../services/notifications.js';

export const recoveryRouter = Router();

const requestRecoverySchema = z.object({
  handoverLocationId: z.string().uuid().optional().nullable(),
  customLocationNote: z.string().max(300).optional().nullable(),
  proposedTime: z.string(),
  shareContactWithOther: z.boolean().optional().default(false),
});

recoveryRouter.post('/:matchId/request', requireAuth, async (req, res, next) => {
  try {
    const body = requestRecoverySchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: match } = await supabase
      .from('matches')
      .select(
        `id, institution_id, status, lost_item_id, found_item_id,
         lost_item:items!matches_lost_item_id_fkey(id, title, reporter_id),
         found_item:items!matches_found_item_id_fkey(id, title, reporter_id)`
      )
      .eq('id', req.params.matchId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
    if (match.status !== 'verified') {
      throw new AppError('Ownership verification must be approved before requesting handover.', 400, 'VERIFICATION_REQUIRED');
    }

    const lost = match.lost_item as unknown as { id: string; title: string; reporter_id: string };
    const found = match.found_item as unknown as { id: string; title: string; reporter_id: string };

    if (req.user!.id !== lost.reporter_id && req.user!.id !== found.reporter_id && req.user!.role !== 'admin') {
      throw new AppError('Forbidden.', 403, 'FORBIDDEN');
    }

    const { data: verif } = await supabase
      .from('verification_sessions')
      .select('id')
      .eq('match_id', match.id)
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const isClaimant = req.user!.id === lost.reporter_id;
    const isFinder = req.user!.id === found.reporter_id;

    const { data: recovery, error } = await supabase
      .from('recovery_requests')
      .upsert(
        {
          institution_id: req.user!.institutionId,
          match_id: match.id,
          verification_session_id: verif?.id ?? null,
          claimant_id: lost.reporter_id,
          finder_id: found.reporter_id,
          handover_location_id: body.handoverLocationId ?? null,
          custom_location_note: body.customLocationNote ?? null,
          proposed_time: new Date(body.proposedTime).toISOString(),
          status: isClaimant ? 'claimant_confirmed' : isFinder ? 'finder_confirmed' : 'requested',
          claimant_confirmed: isClaimant,
          finder_confirmed: isFinder,
          share_contact_with_other: body.shareContactWithOther,
        },
        { onConflict: 'match_id' }
      )
      .select('*, handover_locations(*)')
      .single();

    if (error) throw new AppError(error.message, 500, 'RECOVERY_CREATE_FAILED');

    await supabase
      .from('items')
      .update({ status: 'handover_pending' })
      .in('id', [lost.id, found.id]);

    const recipientId = isClaimant ? found.reporter_id : lost.reporter_id;
    await dispatchNotification({
      institutionId: req.user!.institutionId,
      userId: recipientId,
      type: 'handover_requested',
      title: 'Handover request proposed',
      message: `A safe campus handover was proposed for "${lost.title}". Please confirm or suggest another time.`,
      deepLink: `/recovery`,
      relatedMatchId: match.id,
      dedupeKey: `handover_req:${recovery.id}:${recipientId}`,
    });

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'recovery.requested',
      resourceType: 'recovery_request',
      resourceId: recovery.id,
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({ recovery });
  } catch (err) {
    next(err);
  }
});

recoveryRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';

    let query = supabase
      .from('recovery_requests')
      .select(
        `*,
         handover_locations(*),
         matches(id, overall_score, lost_item:items!matches_lost_item_id_fkey(id, title, category, building), found_item:items!matches_found_item_id_fkey(id, title, category, building)),
         claimant:profiles!recovery_requests_claimant_id_fkey(id, full_name, email, phone),
         finder:profiles!recovery_requests_finder_id_fkey(id, full_name, email, phone)`
      )
      .eq('institution_id', req.user!.institutionId)
      .order('updated_at', { ascending: false });

    if (!isStaff) {
      query = query.or(`claimant_id.eq.${req.user!.id},finder_id.eq.${req.user!.id}`);
    }

    const { data, error } = await query;
    if (error) throw new AppError(error.message, 500, 'RECOVERY_FETCH_FAILED');

    // Privacy check: hide private contact details unless share_contact_with_other AND both confirmed
    const sanitized = (data ?? []).map((row) => {
      const bothReady = row.claimant_confirmed && row.finder_confirmed && row.share_contact_with_other;
      const claimant = row.claimant as unknown as { id: string; full_name: string; email?: string; phone?: string } | null;
      const finder = row.finder as unknown as { id: string; full_name: string; email?: string; phone?: string } | null;
      return {
        ...row,
        claimant: claimant
          ? {
              id: claimant.id,
              full_name: claimant.full_name,
              ...(bothReady || claimant.id === req.user!.id ? { email: claimant.email, phone: claimant.phone } : {}),
            }
          : null,
        finder: finder
          ? {
              id: finder.id,
              full_name: finder.full_name,
              ...(bothReady || finder.id === req.user!.id ? { email: finder.email, phone: finder.phone } : {}),
            }
          : null,
      };
    });

    res.json({ recoveries: sanitized });
  } catch (err) {
    next(err);
  }
});

recoveryRouter.patch('/:id/confirm', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: rec } = await supabase
      .from('recovery_requests')
      .select('*')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!rec) throw new AppError('Recovery request not found.', 404, 'RECOVERY_NOT_FOUND');

    const isClaimant = req.user!.id === rec.claimant_id;
    const isFinder = req.user!.id === rec.finder_id;
    if (!isClaimant && !isFinder) throw new AppError('Forbidden.', 403, 'FORBIDDEN');

    const claimantConfirmed = rec.claimant_confirmed || isClaimant;
    const finderConfirmed = rec.finder_confirmed || isFinder;
    const status =
      claimantConfirmed && finderConfirmed
        ? 'both_confirmed'
        : claimantConfirmed
          ? 'claimant_confirmed'
          : 'finder_confirmed';

    const { data: updated, error } = await supabase
      .from('recovery_requests')
      .update({
        claimant_confirmed: claimantConfirmed,
        finder_confirmed: finderConfirmed,
        status,
      })
      .eq('id', rec.id)
      .select('*, handover_locations(*)')
      .single();

    if (error) throw new AppError(error.message, 500, 'RECOVERY_CONFIRM_FAILED');

    const otherId = isClaimant ? rec.finder_id : rec.claimant_id;
    await dispatchNotification({
      institutionId: req.user!.institutionId,
      userId: otherId,
      type: 'handover_confirmed',
      title: status === 'both_confirmed' ? 'Handover confirmed by both parties' : 'Handover confirmation received',
      message:
        status === 'both_confirmed'
          ? 'Both parties confirmed the campus handover schedule. Mark complete once the item is returned.'
          : 'The other party confirmed the proposed handover.',
      deepLink: '/recovery',
      relatedMatchId: rec.match_id,
      dedupeKey: `handover_conf:${rec.id}:${status}:${otherId}`,
    });

    res.json({ recovery: updated });
  } catch (err) {
    next(err);
  }
});

const rescheduleSchema = z.object({
  proposedTime: z.string(),
  handoverLocationId: z.string().uuid().optional().nullable(),
  customLocationNote: z.string().max(300).optional().nullable(),
});

recoveryRouter.patch('/:id/reschedule', requireAuth, async (req, res, next) => {
  try {
    const body = rescheduleSchema.parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data: rec } = await supabase
      .from('recovery_requests')
      .select('*')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!rec) throw new AppError('Recovery request not found.', 404, 'RECOVERY_NOT_FOUND');
    const isClaimant = req.user!.id === rec.claimant_id;
    const isFinder = req.user!.id === rec.finder_id;
    if (!isClaimant && !isFinder) throw new AppError('Forbidden.', 403, 'FORBIDDEN');

    const { data: updated, error } = await supabase
      .from('recovery_requests')
      .update({
        proposed_time: new Date(body.proposedTime).toISOString(),
        ...(body.handoverLocationId !== undefined ? { handover_location_id: body.handoverLocationId } : {}),
        ...(body.customLocationNote !== undefined ? { custom_location_note: body.customLocationNote } : {}),
        claimant_confirmed: isClaimant,
        finder_confirmed: isFinder,
        status: 'rescheduled',
      })
      .eq('id', rec.id)
      .select('*, handover_locations(*)')
      .single();

    if (error) throw new AppError(error.message, 500, 'RECOVERY_RESCHEDULE_FAILED');

    const otherId = isClaimant ? rec.finder_id : rec.claimant_id;
    await dispatchNotification({
      institutionId: req.user!.institutionId,
      userId: otherId,
      type: 'handover_rescheduled',
      title: 'Handover rescheduled',
      message: 'A new handover time or location has been proposed. Please review and confirm.',
      deepLink: '/recovery',
      relatedMatchId: rec.match_id,
    });

    res.json({ recovery: updated });
  } catch (err) {
    next(err);
  }
});

const cancelSchema = z.object({ reason: z.string().min(3).max(500) });

recoveryRouter.patch('/:id/cancel', requireAuth, async (req, res, next) => {
  try {
    const body = cancelSchema.parse(req.body);
    const supabase = getSupabaseAdmin();
    const { data: rec } = await supabase
      .from('recovery_requests')
      .select('*')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!rec) throw new AppError('Recovery request not found.', 404, 'RECOVERY_NOT_FOUND');
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (req.user!.id !== rec.claimant_id && req.user!.id !== rec.finder_id && !isStaff) {
      throw new AppError('Forbidden.', 403, 'FORBIDDEN');
    }

    const { data: updated, error } = await supabase
      .from('recovery_requests')
      .update({ status: 'cancelled', cancellation_reason: body.reason })
      .eq('id', rec.id)
      .select('*')
      .single();

    if (error) throw new AppError(error.message, 500, 'RECOVERY_CANCEL_FAILED');
    res.json({ recovery: updated });
  } catch (err) {
    next(err);
  }
});

recoveryRouter.patch('/:id/complete', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: rec } = await supabase
      .from('recovery_requests')
      .select('*, matches(id, lost_item_id, found_item_id)')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!rec) throw new AppError('Recovery request not found.', 404, 'RECOVERY_NOT_FOUND');

    const isClaimant = req.user!.id === rec.claimant_id;
    const isFinder = req.user!.id === rec.finder_id;
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (!isClaimant && !isFinder && !isStaff) throw new AppError('Forbidden.', 403, 'FORBIDDEN');

    const claimantCompleted = rec.claimant_completed || isClaimant || isStaff;
    const finderCompleted = rec.finder_completed || isFinder || isStaff;
    const fullyCompleted = (claimantCompleted && finderCompleted) || isStaff;

    const { data: updated, error } = await supabase
      .from('recovery_requests')
      .update({
        claimant_completed: claimantCompleted,
        finder_completed: finderCompleted,
        status: fullyCompleted ? 'completed' : rec.status,
        ...(fullyCompleted ? { completed_at: new Date().toISOString() } : {}),
      })
      .eq('id', rec.id)
      .select('*, handover_locations(*)')
      .single();

    if (error) throw new AppError(error.message, 500, 'RECOVERY_COMPLETE_FAILED');

    const matchRecord = rec.matches as unknown as { id: string; lost_item_id: string; found_item_id: string } | null;
    if (fullyCompleted && matchRecord) {
      await supabase.from('matches').update({ status: 'completed' }).eq('id', matchRecord.id);
      await supabase
        .from('items')
        .update({ status: 'recovered' })
        .in('id', [matchRecord.lost_item_id, matchRecord.found_item_id]);

      for (const uid of [rec.claimant_id, rec.finder_id]) {
        await dispatchNotification({
          institutionId: req.user!.institutionId,
          userId: uid,
          type: 'recovery_completed',
          title: 'Item recovery completed!',
          message: 'Both parties confirmed the handover. The case is now marked recovered and closed.',
          deepLink: '/recovery',
          relatedMatchId: matchRecord.id,
          dedupeKey: `rec_done:${rec.id}:${uid}`,
        });
      }

      await writeAuditLog({
        institutionId: req.user!.institutionId,
        actorId: req.user!.id,
        action: 'recovery.completed',
        resourceType: 'recovery_request',
        resourceId: rec.id,
        ipAddress: req.ip ?? null,
      });
    }

    res.json({ recovery: updated, fullyCompleted });
  } catch (err) {
    next(err);
  }
});

// Feature 5: Secure One-Time QR Handover (generate by claimant, verify by finder/staff)
recoveryRouter.post('/:id/qr/generate', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: rec } = await supabase
      .from('recovery_requests')
      .select('id, institution_id, claimant_id, status')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!rec) throw new AppError('Recovery request not found.', 404, 'RECOVERY_NOT_FOUND');
    if (rec.claimant_id !== req.user!.id) {
      throw new AppError('Only the verified claimant can generate the one-time handover QR token.', 403, 'FORBIDDEN');
    }
    if (rec.status === 'completed' || rec.status === 'cancelled') {
      throw new AppError('Recovery request is already closed.', 400, 'RECOVERY_CLOSED');
    }

    const rawToken = `FINDLY-QR-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

    const { error } = await supabase
      .from('recovery_requests')
      .update({
        qr_token_hash: tokenHash,
        qr_expires_at: expiresAt,
        qr_used_at: null,
        qr_failed_attempts: 0,
      })
      .eq('id', rec.id);

    if (error) throw new AppError(error.message, 500, 'QR_GENERATE_FAILED');

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'recovery.qr.generated',
      resourceType: 'recovery_request',
      resourceId: rec.id,
      ipAddress: req.ip ?? null,
    });

    res.json({
      recoveryId: rec.id,
      qrToken: rawToken,
      qrPayload: JSON.stringify({ recoveryId: rec.id, token: rawToken }),
      expiresAt,
    });
  } catch (err) {
    next(err);
  }
});

const verifyQrSchema = z.object({
  token: z.string().min(10),
});

const qrVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'QR_RATE_LIMITED',
      message: 'Too many QR verification attempts. Please wait before trying again.',
    },
  },
});

recoveryRouter.post('/:id/qr/verify', requireAuth, qrVerifyLimiter, async (req, res, next) => {
  try {
    const body = verifyQrSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: rec } = await supabase
      .from('recovery_requests')
      .select('*, matches(id, lost_item_id, found_item_id)')
      .eq('id', req.params.id)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!rec) throw new AppError('Recovery request not found.', 404, 'RECOVERY_NOT_FOUND');

    const isFinder = req.user!.id === rec.finder_id;
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (!isFinder && !isStaff) {
      throw new AppError('Only the finder or campus staff can scan/verify the handover QR token.', 403, 'FORBIDDEN');
    }

    if (!rec.qr_token_hash) {
      throw new AppError('No handover QR token has been generated for this recovery.', 400, 'QR_NOT_GENERATED');
    }
    if (rec.qr_used_at) {
      throw new AppError('This one-time QR token has already been used.', 400, 'QR_ALREADY_USED');
    }
    if (rec.qr_expires_at && new Date(rec.qr_expires_at).getTime() < Date.now()) {
      throw new AppError('This handover QR token has expired.', 400, 'QR_EXPIRED');
    }
    if ((rec.qr_failed_attempts ?? 0) >= 5) {
      throw new AppError('QR token locked due to too many failed attempts. Claimant must generate a new token.', 423, 'QR_LOCKED');
    }

    const incomingHash = crypto.createHash('sha256').update(body.token.trim()).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(incomingHash, 'hex'), Buffer.from(rec.qr_token_hash, 'hex'))) {
      await supabase
        .from('recovery_requests')
        .update({ qr_failed_attempts: (rec.qr_failed_attempts ?? 0) + 1 })
        .eq('id', rec.id);
      throw new AppError('Invalid handover QR token.', 400, 'QR_INVALID');
    }

    const now = new Date().toISOString();
    const { data: updated, error } = await supabase
      .from('recovery_requests')
      .update({
        qr_used_at: now,
        qr_verified_by: req.user!.id,
        claimant_confirmed: true,
        finder_confirmed: true,
        claimant_completed: true,
        finder_completed: true,
        status: 'completed',
        completed_at: now,
      })
      .eq('id', rec.id)
      .select('*, handover_locations(*)')
      .single();

    if (error) throw new AppError(error.message, 500, 'QR_VERIFY_FAILED');

    const matchRecord = rec.matches as unknown as { id: string; lost_item_id: string; found_item_id: string } | null;
    if (matchRecord) {
      await supabase.from('matches').update({ status: 'completed' }).eq('id', matchRecord.id);
      await supabase
        .from('items')
        .update({ status: 'recovered' })
        .in('id', [matchRecord.lost_item_id, matchRecord.found_item_id]);

      for (const uid of [rec.claimant_id, rec.finder_id]) {
        await dispatchNotification({
          institutionId: req.user!.institutionId,
          userId: uid,
          type: 'recovery_completed',
          title: 'QR Handover Verified & Completed',
          message: 'One-time QR handover verification succeeded. The case is now closed.',
          deepLink: '/recovery',
          relatedMatchId: matchRecord.id,
          dedupeKey: `qr_done:${rec.id}:${uid}`,
        });
      }
    }

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: 'recovery.qr.verified',
      resourceType: 'recovery_request',
      resourceId: rec.id,
      ipAddress: req.ip ?? null,
    });

    res.json({ verified: true, recovery: updated });
  } catch (err) {
    next(err);
  }
});
