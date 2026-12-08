import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { formatRelativeTime } from '@/lib/utils';
import { api } from '@/services/api';
import type { NotificationItem } from '@/types';

export function NotificationPanel({ onClose }: { onClose?: () => void }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications'),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!supabase || !user) return;
    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['notifications'] });
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [user, queryClient]);

  const markRead = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllRead = useMutation({
    mutationFn: () => api.patch('/notifications/read-all'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const notifications = data?.notifications ?? [];

  return (
    <div className="w-80 sm:w-96 rounded-xl border border-border bg-card shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface/60">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Notifications</span>
        </div>
        <Button variant="ghost" size="sm" onClick={() => markAllRead.mutate()}>
          <CheckCheck className="h-3.5 w-3.5" />
          Mark all read
        </Button>
      </div>

      <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
        {notifications.length === 0 ? (
          <p className="p-6 text-center text-xs text-muted-foreground">No notifications yet.</p>
        ) : (
          notifications.slice(0, 10).map((n) => (
            <div
              key={n.id}
              onClick={() => {
                if (!n.is_read) markRead.mutate(n.id);
                onClose?.();
              }}
              className={`p-3.5 text-xs transition-colors hover:bg-surface/60 cursor-pointer ${
                !n.is_read ? 'bg-primary/5' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-foreground">{n.title}</p>
                {!n.is_read && <span className="h-2 w-2 rounded-full bg-primary shrink-0 mt-1" />}
              </div>
              <p className="text-muted-foreground mt-1">{n.message}</p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">{formatRelativeTime(n.created_at)}</span>
                {n.deep_link && (
                  <Link to={n.deep_link} className="text-primary font-medium hover:underline">
                    View
                  </Link>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
