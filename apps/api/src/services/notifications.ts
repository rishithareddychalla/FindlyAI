import { Resend } from 'resend';
import { env, getIntegrationStatus } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';

export type NotificationType =
  | 'potential_match'
  | 'verification_requested'
  | 'verification_approved'
  | 'verification_rejected'
  | 'handover_requested'
  | 'handover_confirmed'
  | 'handover_rescheduled'
  | 'recovery_completed'
  | 'report_status_changed';

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  const status = getIntegrationStatus();
  if (!status.resendConfigured) return null;
  if (!resendClient) {
    resendClient = new Resend(env.RESEND_API_KEY);
  }
  return resendClient;
}

export async function dispatchNotification(input: {
  institutionId: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  deepLink?: string;
  relatedItemId?: string;
  relatedMatchId?: string;
  dedupeKey?: string;
}): Promise<{ created: boolean; emailSent: boolean }> {
  const supabase = getSupabaseAdmin();

  const { data: prefs } = await supabase
    .from('user_preferences')
    .select('in_app_notifications, email_notifications')
    .eq('user_id', input.userId)
    .maybeSingle();

  const inAppEnabled = prefs?.in_app_notifications ?? true;
  const emailEnabled = prefs?.email_notifications ?? true;

  let created = false;
  let notificationId: string | null = null;

  if (inAppEnabled) {
    const { data, error } = await supabase
      .from('notifications')
      .upsert(
        {
          institution_id: input.institutionId,
          user_id: input.userId,
          type: input.type,
          title: input.title,
          message: input.message,
          deep_link: input.deepLink ?? null,
          related_item_id: input.relatedItemId ?? null,
          related_match_id: input.relatedMatchId ?? null,
          dedupe_key: input.dedupeKey ?? null,
        },
        { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true }
      )
      .select('id')
      .maybeSingle();

    if (!error && data?.id) {
      created = true;
      notificationId = data.id;
    }
  }

  let emailSent = false;
  const resend = getResend();
  if (resend && emailEnabled && (created || !inAppEnabled)) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('email, full_name')
      .eq('id', input.userId)
      .maybeSingle();

    if (profile?.email) {
      try {
        const targetUrl = input.deepLink ? `${env.FRONTEND_URL}${input.deepLink}` : env.FRONTEND_URL;
        await resend.emails.send({
          from: env.RESEND_FROM_EMAIL,
          to: profile.email,
          subject: `[Findly AI] ${input.title}`,
          html: `
            <div style="font-family:Inter,Arial,sans-serif;padding:24px;background:#0B1020;color:#F8FAFC;">
              <h2 style="color:#8B5CF6;margin:0 0 12px;">Findly AI</h2>
              <p>Hi ${profile.full_name},</p>
              <p><strong>${input.title}</strong></p>
              <p style="color:#94A3B8;">${input.message}</p>
              <p style="margin-top:20px;">
                <a href="${targetUrl}" style="background:#8B5CF6;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;">
                  Open in Findly AI
                </a>
              </p>
            </div>
          `,
        });
        emailSent = true;
        if (notificationId) {
          await supabase.from('notifications').update({ email_sent: true }).eq('id', notificationId);
        }
      } catch (err) {
        console.error('[Resend] Email delivery failed:', err);
      }
    }
  }

  return { created, emailSent };
}
