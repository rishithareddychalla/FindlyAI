import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { aiClient } from '../../services/aiClient.js';
import { writeAuditLog } from '../../services/audit.js';
import { dispatchNotification } from '../../services/notifications.js';
import { decryptSensitiveText, encryptSensitiveText } from '../../utils/crypto.js';

export const verificationRouter = Router();

function toSafeQuestion(q: Record<string, unknown>) {
  return {
    id: q.id,
    question_order: q.question_order,
    question_text: q.question_text,
    clue_category: q.clue_category,
  };
}

verificationRouter.post('/:matchId/start', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();

    const { data: match, error: matchErr } = await supabase
      .from('matches')
      .select(
        `id, institution_id, status, lost_item_id, found_item_id,
         lost_item:items!matches_lost_item_id_fkey(id, title, category, reporter_id, private_clues_encrypted, distinguishing_features),
         found_item:items!matches_found_item_id_fkey(id, title, category, reporter_id, private_clues_encrypted, distinguishing_features)`
      )
      .eq('id', req.params.matchId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (matchErr) throw new AppError(matchErr.message, 500, 'MATCH_FETCH_FAILED');
    if (!match) throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');

    const lostItem = match.lost_item as unknown as {
      id: string;
      title: string;
      category: string;
      reporter_id: string;
      private_clues_encrypted: string | null;
      distinguishing_features: string | null;
    };
    const foundItem = match.found_item as unknown as {
      id: string;
      title: string;
      category: string;
      reporter_id: string;
      private_clues_encrypted: string | null;
      distinguishing_features: string | null;
    };

    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (lostItem.reporter_id !== req.user!.id && !isStaff) {
      throw new AppError('Only the claimant or institution staff can initiate ownership verification.', 403, 'FORBIDDEN');
    }

    const { data: existingSession } = await supabase
      .from('verification_sessions')
      .select('id, status, attempt_count, max_attempts, created_at')
      .eq('match_id', match.id)
      .in('status', ['pending', 'in_progress', 'manual_review', 'approved'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingSession) {
      const { data: existingQuestions } = await supabase
        .from('verification_questions')
        .select('id, question_order, question_text, clue_category')
        .eq('session_id', existingSession.id)
        .order('question_order', { ascending: true });

      res.json({ session: existingSession, questions: existingQuestions ?? [] });
      return;
    }

    const { data: session, error: sessionErr } = await supabase
      .from('verification_sessions')
      .insert({
        institution_id: req.user!.institutionId,
        match_id: match.id,
        claimant_id: lostItem.reporter_id,
        status: 'in_progress',
        attempt_count: 0,
        max_attempts: 3,
      })
      .select('id, status, attempt_count, max_attempts, created_at')
      .single();

    if (sessionErr) throw new AppError(sessionErr.message, 500, 'VERIFICATION_START_FAILED');

    const decryptedClues = [
      lostItem.private_clues_encrypted ? decryptSensitiveText(lostItem.private_clues_encrypted) : '',
      foundItem.private_clues_encrypted ? decryptSensitiveText(foundItem.private_clues_encrypted) : '',
    ]
      .filter(Boolean)
      .join('\n');

    const aiRes = await aiClient.generateVerificationQuestions({
      session_id: session.id,
      match_id: match.id,
      institution_id: req.user!.institutionId,
      item_title: lostItem.title,
      category: lostItem.category,
      private_clues: decryptedClues || foundItem.distinguishing_features || lostItem.distinguishing_features || '',
    });

    const generated = aiRes.ok && aiRes.data?.questions?.length
      ? aiRes.data.questions
      : [
          {
            question_order: 1,
            question_text: `Describe any specific internal mark, sticker, serial detail, or contents inside the ${lostItem.category}.`,
            clue_category: 'distinguishing_mark',
            expected_answer: decryptedClues || 'requires manual review',
            keywords: [],
          },
        ];

    const questionRows = generated.map((q) => ({
      session_id: session.id,
      institution_id: req.user!.institutionId,
      question_order: q.question_order,
      question_text: q.question_text,
      clue_category: q.clue_category,
      expected_answer_encrypted: encryptSensitiveText(q.expected_answer),
      keywords: q.keywords ?? [],
    }));

    const { data: insertedQuestions, error: qErr } = await supabase
      .from('verification_questions')
      .insert(questionRows)
      .select('id, question_order, question_text, clue_category');

    if (qErr) throw new AppError(qErr.message, 500, 'VERIFICATION_QUESTIONS_FAILED');

    await supabase.from('matches').update({ status: 'verification_pending' }).eq('id', match.id);
    await supabase.from('items').update({ status: 'verification_pending' }).eq('id', lostItem.id);

    await dispatchNotification({
      institutionId: req.user!.institutionId,
      userId: lostItem.reporter_id,
      type: 'verification_requested',
      title: 'Ownership verification ready',
      message: `Answer security questions for "${lostItem.title}" to verify ownership.`,
      deepLink: `/verification/${session.id}`,
      relatedMatchId: match.id,
      relatedItemId: lostItem.id,
      dedupeKey: `verif_req:${session.id}`,
    });

    res.status(201).json({
      session,
      questions: (insertedQuestions ?? []).map((q) => toSafeQuestion(q as unknown as Record<string, unknown>)),
    });
  } catch (err) {
    next(err);
  }
});

verificationRouter.get('/:sessionId/questions', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: session } = await supabase
      .from('verification_sessions')
      .select('id, institution_id, match_id, claimant_id, status, attempt_count, max_attempts, escalation_reason, expires_at')
      .eq('id', req.params.sessionId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!session) throw new AppError('Verification session not found.', 404, 'SESSION_NOT_FOUND');

    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (session.claimant_id !== req.user!.id && !isStaff) {
      throw new AppError('Forbidden.', 403, 'FORBIDDEN');
    }

    const { data: questions, error } = await supabase
      .from('verification_questions')
      .select('id, question_order, question_text, clue_category')
      .eq('session_id', session.id)
      .order('question_order', { ascending: true });

    if (error) throw new AppError(error.message, 500, 'QUESTIONS_FETCH_FAILED');

    // Also fetch safe public summary of the matched item (never private clues!)
    const { data: match } = await supabase
      .from('matches')
      .select(
        'id, overall_score, lost_item:items!matches_lost_item_id_fkey(id, title, category, color, brand, building), found_item:items!matches_found_item_id_fkey(id, title, category, color, brand, building, item_images(public_url, is_primary))'
      )
      .eq('id', session.match_id)
      .single();

    res.json({
      session,
      questions: (questions ?? []).map((q) => toSafeQuestion(q as unknown as Record<string, unknown>)),
      match,
    });
  } catch (err) {
    next(err);
  }
});

const submitAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        answer: z.string().min(1).max(1000),
      })
    )
    .min(1),
});

const verificationAnswerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'VERIFICATION_RATE_LIMITED',
      message: 'Too many verification attempts. Please wait before trying again.',
    },
  },
});

verificationRouter.post('/:sessionId/answers', requireAuth, verificationAnswerLimiter, async (req, res, next) => {
  try {
    const body = submitAnswersSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data: session } = await supabase
      .from('verification_sessions')
      .select('*, matches(id, lost_item_id, found_item_id)')
      .eq('id', req.params.sessionId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!session) throw new AppError('Verification session not found.', 404, 'SESSION_NOT_FOUND');
    if (session.claimant_id !== req.user!.id) {
      throw new AppError('Only the claimant can submit verification answers.', 403, 'FORBIDDEN');
    }
    if (session.status === 'approved') {
      throw new AppError('This verification session is already approved.', 400, 'ALREADY_APPROVED');
    }
    if (session.status === 'rejected' || session.attempt_count >= session.max_attempts) {
      throw new AppError('Maximum verification attempts exceeded.', 400, 'MAX_ATTEMPTS_EXCEEDED');
    }

    const { data: questions } = await supabase
      .from('verification_questions')
      .select('id, question_text, expected_answer_encrypted, keywords')
      .eq('session_id', session.id);

    const qMap = new Map((questions ?? []).map((q) => [q.id, q]));
    const nextAttempt = session.attempt_count + 1;

    const evalPayload = body.answers
      .map((a) => {
        const q = qMap.get(a.questionId);
        if (!q) return null;
        return {
          question_id: q.id,
          question_text: q.question_text,
          expected_answer: decryptSensitiveText(q.expected_answer_encrypted),
          keywords: q.keywords ?? [],
          submitted_answer: a.answer.trim(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (evalPayload.length === 0) {
      throw new AppError('No valid question IDs provided.', 400, 'INVALID_QUESTIONS');
    }

    const aiEval = await aiClient.evaluateVerificationAnswers({
      session_id: session.id,
      questions_and_answers: evalPayload,
    });

    let decision: 'approved' | 'rejected' | 'manual_review' = 'manual_review';
    let overallScore = 0;
    let escalationReason: string | null = null;
    let evaluations = evalPayload.map((item) => ({
      question_id: item.question_id,
      similarity_score: 0,
      is_match: false,
      notes: 'Escalated for human review because AI evaluation was unavailable.',
    }));

    if (aiEval.ok && aiEval.data) {
      decision = aiEval.data.decision;
      overallScore = aiEval.data.overall_score;
      escalationReason = aiEval.data.escalation_reason ?? null;
      evaluations = aiEval.data.evaluations;
    } else {
      escalationReason = 'AI verification evaluator unavailable; escalated for campus moderator review.';
    }

    // Store submitted answers (never storing or returning expected answers)
    const answerInserts = evalPayload.map((item) => {
      const ev = evaluations.find((e) => e.question_id === item.question_id);
      return {
        session_id: session.id,
        question_id: item.question_id,
        institution_id: req.user!.institutionId,
        attempt_number: nextAttempt,
        submitted_answer: item.submitted_answer,
        similarity_score: ev?.similarity_score ?? null,
        is_match: ev?.is_match ?? false,
        evaluation_notes: ev?.notes ?? null,
      };
    });

    await supabase.from('verification_answers').insert(answerInserts);

    let nextStatus: 'in_progress' | 'approved' | 'rejected' | 'manual_review' = 'in_progress';
    if (decision === 'approved') {
      nextStatus = 'approved';
    } else if (decision === 'manual_review') {
      nextStatus = 'manual_review';
    } else if (nextAttempt >= session.max_attempts) {
      nextStatus = 'rejected';
    } else {
      nextStatus = 'in_progress';
    }

    const { data: updatedSession } = await supabase
      .from('verification_sessions')
      .update({
        attempt_count: nextAttempt,
        status: nextStatus,
        overall_evaluation_score: overallScore,
        escalation_reason: escalationReason,
        ...(nextStatus === 'approved' || nextStatus === 'rejected'
          ? { completed_at: new Date().toISOString() }
          : {}),
      })
      .eq('id', session.id)
      .select('id, status, attempt_count, max_attempts, overall_evaluation_score, escalation_reason, completed_at')
      .single();

    const matchRecord = session.matches as unknown as { id: string; lost_item_id: string; found_item_id: string } | null;

    if (nextStatus === 'approved' && matchRecord) {
      await supabase.from('matches').update({ status: 'verified' }).eq('id', matchRecord.id);
      await supabase
        .from('items')
        .update({ status: 'verified' })
        .in('id', [matchRecord.lost_item_id, matchRecord.found_item_id]);

      await dispatchNotification({
        institutionId: req.user!.institutionId,
        userId: session.claimant_id,
        type: 'verification_approved',
        title: 'Ownership verified',
        message: 'Your ownership verification succeeded. You can now coordinate a safe campus handover.',
        deepLink: `/matches/${matchRecord.id}`,
        relatedMatchId: matchRecord.id,
        dedupeKey: `verif_ok:${session.id}`,
      });
    } else if (nextStatus === 'rejected' && matchRecord) {
      await supabase.from('matches').update({ status: 'rejected' }).eq('id', matchRecord.id);
      await dispatchNotification({
        institutionId: req.user!.institutionId,
        userId: session.claimant_id,
        type: 'verification_rejected',
        title: 'Verification unsuccessful',
        message: 'Your answers did not match the private ownership clues. A moderator can still review if needed.',
        deepLink: `/verification/${session.id}`,
        relatedMatchId: matchRecord.id,
        dedupeKey: `verif_rej:${session.id}:${nextAttempt}`,
      });
    }

    await writeAuditLog({
      institutionId: req.user!.institutionId,
      actorId: req.user!.id,
      action: `verification.attempt.${nextStatus}`,
      resourceType: 'verification_session',
      resourceId: session.id,
      metadata: { attempt: nextAttempt, decision, overallScore },
      ipAddress: req.ip ?? null,
    });

    // Safe feedback: NEVER disclose expected answers or raw clues
    res.json({
      session: updatedSession,
      feedback: {
        status: nextStatus,
        attemptsRemaining: Math.max(0, session.max_attempts - nextAttempt),
        message:
          nextStatus === 'approved'
            ? 'Ownership verified! You may proceed to recovery coordination.'
            : nextStatus === 'manual_review'
              ? 'Your responses have been escalated for campus moderator review.'
              : nextStatus === 'rejected'
                ? 'Verification unsuccessful after maximum attempts.'
                : 'Some details did not match our verification criteria. Please try again with more specific details.',
      },
    });
  } catch (err) {
    next(err);
  }
});

verificationRouter.get('/:sessionId/status', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: session } = await supabase
      .from('verification_sessions')
      .select('id, institution_id, match_id, claimant_id, status, attempt_count, max_attempts, overall_evaluation_score, escalation_reason, completed_at, created_at')
      .eq('id', req.params.sessionId)
      .eq('institution_id', req.user!.institutionId)
      .maybeSingle();

    if (!session) throw new AppError('Session not found.', 404, 'SESSION_NOT_FOUND');
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (session.claimant_id !== req.user!.id && !isStaff) {
      throw new AppError('Forbidden.', 403, 'FORBIDDEN');
    }

    res.json({ session });
  } catch (err) {
    next(err);
  }
});

const manualReviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  notes: z.string().min(5).max(1000),
});

verificationRouter.post(
  '/:sessionId/review',
  requireAuth,
  requireRole('moderator', 'admin'),
  async (req, res, next) => {
    try {
      const body = manualReviewSchema.parse(req.body);
      const supabase = getSupabaseAdmin();

      const { data: session } = await supabase
        .from('verification_sessions')
        .select('*, matches(id, lost_item_id, found_item_id)')
        .eq('id', req.params.sessionId)
        .eq('institution_id', req.user!.institutionId)
        .maybeSingle();

      if (!session) throw new AppError('Session not found.', 404, 'SESSION_NOT_FOUND');

      // Security rule: Never allow a user to approve their own verification as an administrator
      if (session.claimant_id === req.user!.id) {
        throw new AppError('Administrators cannot review or approve their own verification session.', 403, 'SELF_REVIEW_FORBIDDEN');
      }

      const { data: updated } = await supabase
        .from('verification_sessions')
        .update({
          status: body.decision,
          reviewer_id: req.user!.id,
          reviewer_notes: body.notes,
          completed_at: new Date().toISOString(),
        })
        .eq('id', session.id)
        .select('*')
        .single();

      const matchRecord = session.matches as unknown as { id: string; lost_item_id: string; found_item_id: string } | null;
      if (matchRecord) {
        await supabase
          .from('matches')
          .update({ status: body.decision === 'approved' ? 'verified' : 'rejected', reviewed_by: req.user!.id, reviewed_at: new Date().toISOString() })
          .eq('id', matchRecord.id);

        if (body.decision === 'approved') {
          await supabase.from('items').update({ status: 'verified' }).in('id', [matchRecord.lost_item_id, matchRecord.found_item_id]);
        }

        await dispatchNotification({
          institutionId: req.user!.institutionId,
          userId: session.claimant_id,
          type: body.decision === 'approved' ? 'verification_approved' : 'verification_rejected',
          title: body.decision === 'approved' ? 'Manual verification approved' : 'Manual verification declined',
          message: body.decision === 'approved'
            ? 'A campus moderator approved your ownership verification. Proceed to handover coordination.'
            : 'A campus moderator declined your ownership claim.',
          deepLink: `/matches/${matchRecord.id}`,
          relatedMatchId: matchRecord.id,
          dedupeKey: `manual_rev:${session.id}:${body.decision}`,
        });
      }

      await writeAuditLog({
        institutionId: req.user!.institutionId,
        actorId: req.user!.id,
        action: `verification.manual_review.${body.decision}`,
        resourceType: 'verification_session',
        resourceId: session.id,
        metadata: { notes: body.notes },
        ipAddress: req.ip ?? null,
      });

      res.json({ session: updated });
    } catch (err) {
      next(err);
    }
  }
);
