import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth, requireAuthAllowNoProfile } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { writeAuditLog } from '../../services/audit.js';

export const authRouter = Router();

const upsertProfileSchema = z.object({
  fullName: z.string().min(2).max(120),
  institutionId: z.string().uuid().optional(),
  inviteCode: z.string().min(2).max(40).optional(),
  campusId: z.string().uuid().optional().nullable(),
  studentOrStaffId: z.string().max(60).optional().nullable(),
  department: z.string().max(120).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  preferredRole: z.enum(['student', 'finder']).optional().default('student'),
});

const preferencesSchema = z.object({
  inAppNotifications: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
  matchDigestEnabled: z.boolean().optional(),
  preferredHandoverLocationId: z.string().uuid().nullable().optional(),
  shareApproximateLocation: z.boolean().optional(),
  theme: z.enum(['dark', 'light']).optional(),
});

authRouter.post('/profile', requireAuthAllowNoProfile, async (req, res, next) => {
  try {
    const body = upsertProfileSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    let institutionId = body.institutionId;
    if (!institutionId && body.inviteCode) {
      const { data: inst } = await supabase
        .from('institutions')
        .select('id')
        .eq('invite_code', body.inviteCode.trim())
        .eq('is_active', true)
        .maybeSingle();
      if (!inst) {
        throw new AppError('Invalid institution invite code.', 400, 'INVALID_INVITE_CODE');
      }
      institutionId = inst.id;
    }

    if (!institutionId) {
      const emailDomain = req.user!.email.split('@')[1]?.toLowerCase();
      if (emailDomain) {
        const { data: instByDomain } = await supabase
          .from('institutions')
          .select('id')
          .eq('domain', emailDomain)
          .eq('is_active', true)
          .maybeSingle();
        institutionId = instByDomain?.id;
      }
    }

    if (!institutionId) {
      const { data: defaultInst } = await supabase
        .from('institutions')
        .select('id')
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      institutionId = defaultInst?.id;
    }

    if (!institutionId) {
      throw new AppError(
        'No active institution found. Seed institutions first or provide an invite code.',
        400,
        'INSTITUTION_REQUIRED'
      );
    }

    const { data: existing } = await supabase
      .from('profiles')
      .select('id, role, institution_id')
      .eq('id', req.user!.id)
      .maybeSingle();

    const { data: profile, error } = await supabase
      .from('profiles')
      .upsert(
        {
          id: req.user!.id,
          email: req.user!.email,
          full_name: body.fullName,
          institution_id: existing ? existing.institution_id : institutionId,
          campus_id: body.campusId ?? null,
          student_or_staff_id: body.studentOrStaffId ?? null,
          department: body.department ?? null,
          phone: body.phone ?? null,
          role: existing ? existing.role : body.preferredRole,
          email_verified: true,
        },
        { onConflict: 'id' }
      )
      .select('id, email, full_name, role, institution_id, campus_id, student_or_staff_id, department, avatar_url, created_at')
      .single();

    if (error) {
      throw new AppError(`Failed to save profile: ${error.message}`, 500, 'PROFILE_SAVE_FAILED');
    }

    await supabase
      .from('user_preferences')
      .upsert(
        { user_id: profile.id, institution_id: profile.institution_id },
        { onConflict: 'user_id', ignoreDuplicates: true }
      );

    await writeAuditLog({
      institutionId: profile.institution_id,
      actorId: profile.id,
      action: existing ? 'profile.updated' : 'profile.created',
      resourceType: 'profile',
      resourceId: profile.id,
      ipAddress: req.ip ?? null,
    });

    res.status(existing ? 200 : 201).json({ profile });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: profile, error } = await supabase
      .from('profiles')
      .select(
        'id, email, full_name, role, institution_id, campus_id, student_or_staff_id, department, phone, avatar_url, email_verified, created_at, institutions(id, name, slug, domain), campuses(id, name, code)'
      )
      .eq('id', req.user!.id)
      .single();

    if (error) {
      throw new AppError('Unable to load user profile.', 500, 'PROFILE_LOAD_FAILED');
    }

    const { data: preferences } = await supabase
      .from('user_preferences')
      .select('*')
      .eq('user_id', req.user!.id)
      .maybeSingle();

    res.json({ profile, preferences });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/preferences', requireAuth, async (req, res, next) => {
  try {
    const body = preferencesSchema.parse(req.body);
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from('user_preferences')
      .upsert(
        {
          user_id: req.user!.id,
          institution_id: req.user!.institutionId,
          ...(body.inAppNotifications !== undefined ? { in_app_notifications: body.inAppNotifications } : {}),
          ...(body.emailNotifications !== undefined ? { email_notifications: body.emailNotifications } : {}),
          ...(body.matchDigestEnabled !== undefined ? { match_digest_enabled: body.matchDigestEnabled } : {}),
          ...(body.preferredHandoverLocationId !== undefined
            ? { preferred_handover_location_id: body.preferredHandoverLocationId }
            : {}),
          ...(body.shareApproximateLocation !== undefined
            ? { share_approximate_location: body.shareApproximateLocation }
            : {}),
          ...(body.theme !== undefined ? { theme: body.theme } : {}),
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (error) {
      throw new AppError('Failed to update preferences.', 500, 'PREFERENCES_UPDATE_FAILED');
    }

    res.json({ preferences: data });
  } catch (err) {
    next(err);
  }
});
