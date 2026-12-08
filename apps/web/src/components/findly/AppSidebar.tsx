import {
  Bell,
  Compass,
  GitCompare,
  Handshake,
  LayoutDashboard,
  Map as MapIcon,
  MessageSquarePlus,
  PlusCircle,
  SearchCheck,
  Shield,
  Sparkles,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Discover Items', to: '/discover', icon: Compass },
  { label: 'Report Lost', to: '/report/lost', icon: PlusCircle },
  { label: 'Report Found', to: '/report/found', icon: SearchCheck },
  { label: 'AI Chat Report', to: '/report/chat', icon: MessageSquarePlus },
  { label: 'Matches', to: '/matches', icon: GitCompare },
  { label: 'Recovery', to: '/recovery', icon: Handshake },
  { label: 'Campus Map', to: '/map', icon: MapIcon },
  { label: 'Notifications', to: '/notifications', icon: Bell },
];

export function AppSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const location = useLocation();
  const { profile } = useAuth();
  const isStaff = profile?.role === 'admin' || profile?.role === 'moderator';

  return (
    <aside className="flex flex-col h-full w-64 border-r border-border bg-surface/80 backdrop-blur-md">
      <div className="h-16 px-5 flex items-center gap-2.5 border-b border-border">
        <Link to="/" className="flex items-center gap-2.5" onClick={onNavigate}>
          <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white shadow-md">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <span className="font-bold text-base tracking-tight block leading-none">Findly AI</span>
            <span className="text-[11px] text-muted-foreground">Intelligence Network</span>
          </div>
        </Link>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                active
                  ? 'bg-primary/15 text-primary'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </Link>
          );
        })}

        {isStaff && (
          <div className="pt-4 mt-4 border-t border-border">
            <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Administration
            </p>
            <Link
              to="/admin"
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                location.pathname.startsWith('/admin')
                  ? 'bg-primary/15 text-primary'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              <Shield className="h-4 w-4 shrink-0" />
              Admin Console
            </Link>
          </div>
        )}
      </nav>

      {profile && (
        <div className="p-4 border-t border-border bg-card/50">
          <p className="text-xs font-semibold truncate">{profile.full_name}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            {profile.institutions?.name || 'Campus Member'} · {profile.role}
          </p>
        </div>
      )}
    </aside>
  );
}
