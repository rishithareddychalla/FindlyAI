import { Router } from 'express';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const notificationsRouter = Router();

notificationsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw new AppError(error.message, 500, 'NOTIFICATIONS_FETCH_FAILED');
    const unreadCount = (data ?? []).filter((n) => !n.is_read).length;
    res.json({ notifications: data ?? [], unreadCount });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch('/read-all', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('user_id', req.user!.id)
      .eq('is_read', false);

    if (error) throw new AppError(error.message, 500, 'NOTIFICATIONS_UPDATE_FAILED');
    res.json({ updated: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch('/:id/read', requireAuth, async (req, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id)
      .select('*')
      .maybeSingle();

    if (error) throw new AppError(error.message, 500, 'NOTIFICATION_UPDATE_FAILED');
    if (!data) throw new AppError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
    res.json({ notification: data });
  } catch (err) {
    next(err);
  }
});
