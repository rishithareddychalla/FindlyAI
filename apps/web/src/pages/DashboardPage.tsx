import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  GitCompare,
  Handshake,
  PackageSearch,
  PlusCircle,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/findly/EmptyState';
import { ErrorState } from '@/components/findly/ErrorState';
import { ItemCard } from '@/components/findly/ItemCard';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { MatchCard } from '@/components/findly/MatchCard';
import { RecoveryStatus } from '@/components/findly/RecoveryStatus';
import { StatCard } from '@/components/findly/StatCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatRelativeTime } from '@/lib/utils';
import { api } from '@/services/api';
import type { ItemReport, MatchRecord, NotificationItem, RecoveryRequest, VerificationSession } from '@/types';

interface StudentDashboardData {
  stats: {
    lostCount: number;
    foundCount: number;
    matchCount: number;
    pendingVerificationCount: number;
    recoveredCount: number;
  };
  lostReports: ItemReport[];
  foundReports: ItemReport[];
  potentialMatches: MatchRecord[];
  pendingVerifications: VerificationSession[];
  recoveryRequests: RecoveryRequest[];
  recoveryHistory: RecoveryRequest[];
  recentNotifications: NotificationItem[];
}

export function DashboardPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['student-dashboard'],
    queryFn: () => api.get<StudentDashboardData>('/dashboard/student'),
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error.message} onRetry={() => refetch()} />;

  const stats = data?.stats;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Campus Dashboard</h1>
          <p className="text-sm text-muted-foreground">Track reports, autonomous AI matches, verifications, and handovers.</p>
        </div>
        <div className="flex gap-2.5">
          <Button asChild>
            <Link to="/report/lost">
              <PlusCircle className="h-4 w-4" />
              Report Lost
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/report/found">
              <SearchCheck className="h-4 w-4 text-secondary" />
              Report Found
            </Link>
          </Button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="My Lost Reports" value={stats?.lostCount ?? 0} icon={PackageSearch} tone="warning" />
        <StatCard title="My Found Reports" value={stats?.foundCount ?? 0} icon={SearchCheck} tone="secondary" />
        <StatCard title="Potential Matches" value={stats?.matchCount ?? 0} icon={GitCompare} tone="primary" />
        <StatCard
          title="Completed Recoveries"
          value={stats?.recoveredCount ?? 0}
          subtitle={`${stats?.pendingVerificationCount ?? 0} pending verifications`}
          icon={CheckCircle2}
          tone="success"
        />
      </div>

      {/* Pending Verifications & Active Recoveries */}
      {(data?.pendingVerifications?.length || data?.recoveryRequests?.length) ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {data?.pendingVerifications?.length ? (
            <Card className="border-primary/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Pending Ownership Verification
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.pendingVerifications.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface/60 p-3 text-xs">
                    <div>
                      <p className="font-semibold">Session · Attempt {v.attempt_count}/{v.max_attempts}</p>
                      <p className="text-muted-foreground">Status: {v.status.replace(/_/g, ' ')}</p>
                    </div>
                    <Button asChild size="sm">
                      <Link to={`/verification/${v.id}`}>Answer Questions</Link>
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {data?.recoveryRequests?.length ? (
            <div className="space-y-3">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <Handshake className="h-4 w-4 text-emerald-400" />
                Active Handover Requests
              </h2>
              {data.recoveryRequests.map((rec) => (
                <RecoveryStatus key={rec.id} recovery={rec} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Potential Matches */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">AI Candidate Matches</h2>
          <Link to="/matches" className="text-xs text-primary hover:underline">
            View all matches
          </Link>
        </div>
        {data?.potentialMatches?.length ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.potentialMatches.slice(0, 4).map((m) => (
              <MatchCard key={m.id} match={m} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={GitCompare}
            title="No candidate matches yet"
            description="When our Semantic Matching Agent discovers a high-probability match for your reports, it will appear here with full visual and textual evidence."
          />
        )}
      </section>

      {/* My Lost & Found Reports */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">My Reported Items</h2>
        {(data?.lostReports?.length || data?.foundReports?.length) ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...(data?.lostReports ?? []), ...(data?.foundReports ?? [])].slice(0, 6).map((item) => (
              <ItemCard key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={PackageSearch}
            title="You haven't submitted any reports yet"
            description="Report a lost item or help a fellow student by reporting something you found on campus."
            action={
              <Button asChild>
                <Link to="/report/lost">Create your first report</Link>
              </Button>
            }
          />
        )}
      </section>

      {/* Recent Notifications & Recovery History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Recent Notifications</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data?.recentNotifications?.length ? (
              data.recentNotifications.slice(0, 5).map((n) => (
                <div key={n.id} className="rounded-lg bg-surface/50 p-3 text-xs flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{n.title}</p>
                    <p className="text-muted-foreground mt-0.5">{n.message}</p>
                  </div>
                  <span className="text-[11px] text-muted-foreground shrink-0">{formatRelativeTime(n.created_at)}</span>
                </div>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">No notifications yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recovery History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data?.recoveryHistory?.length ? (
              data.recoveryHistory.map((h) => (
                <div key={h.id} className="rounded-lg bg-surface/50 p-3 text-xs flex items-center justify-between">
                  <span>{h.handover_locations?.name || 'Campus Handover'}</span>
                  <span className="text-emerald-400 font-medium">Completed · {formatRelativeTime(h.completed_at)}</span>
                </div>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">No completed recoveries yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
