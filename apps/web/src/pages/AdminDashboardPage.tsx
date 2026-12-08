import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Bot, CheckCircle2, Flame, ShieldAlert, TrendingUp, Users } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { StatCard } from '@/components/findly/StatCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatRelativeTime } from '@/lib/utils';
import { api } from '@/services/api';
import type { AgentRun } from '@/types';

interface AdminMetrics {
  summary: {
    totalLostReports: number;
    totalFoundReports: number;
    potentialMatches: number;
    confirmedMatches: number;
    rejectedMatches: number;
    successfulRecoveries: number;
    unresolvedCases: number;
    recoveryRatePercent: number;
    averageRecoveryHours: number;
    falsePositiveRatePercent: number;
  };
  categoryDistribution: Array<{ category: string; count: number }>;
  locationDistribution: Array<{ location: string; count: number }>;
  agentObservability: {
    totalRuns: number;
    completedRuns: number;
    failedRuns: number;
    averagePipelineLatencyMs: number;
    byAgent: Array<{ agent: string; total: number; completed: number; failed: number; avgDurationMs: number }>;
  };
}

export function AdminDashboardPage() {
  const queryClient = useQueryClient();

  const { data: metrics, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-metrics'],
    queryFn: () => api.get<AdminMetrics>('/dashboard/admin'),
  });

  const { data: verifQueue } = useQuery({
    queryKey: ['admin-verif-queue'],
    queryFn: () =>
      api.get<{
        sessions: Array<{
          id: string;
          status: string;
          escalation_reason?: string;
          overall_evaluation_score?: number;
          claimant?: { full_name: string; email: string };
          matches?: { lost_item?: { title: string } };
        }>;
      }>('/admin/verification-queue'),
  });

  const { data: runsData } = useQuery({
    queryKey: ['admin-agent-runs'],
    queryFn: () => api.get<{ agentRuns: AgentRun[] }>('/admin/agent-runs'),
  });

  const { data: usersData } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () =>
      api.get<{
        users: Array<{ id: string; full_name: string; email: string; role: string; is_suspended: boolean }>;
      }>('/admin/users'),
  });

  const { data: hotspotData } = useQuery({
    queryKey: ['campus-hotspots'],
    queryFn: () =>
      api.get<{
        hotspots: Array<{
          building: string;
          lostCount: number;
          foundCount: number;
          totalCount: number;
          topCategory: string;
        }>;
        hourlyTrend: Array<{ hour: string; reports: number }>;
      }>('/analytics/hotspots'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ sessionId, decision }: { sessionId: string; decision: 'approved' | 'rejected' }) =>
      api.post(`/verification/${sessionId}/review`, {
        decision,
        notes: `Reviewed in Admin Console (${decision})`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-verif-queue'] });
      queryClient.invalidateQueries({ queryKey: ['admin-metrics'] });
    },
  });

  const suspendMutation = useMutation({
    mutationFn: ({ userId, isSuspended }: { userId: string; isSuspended: boolean }) =>
      api.patch(`/admin/users/${userId}/suspend`, { isSuspended }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
  });

  if (isLoading) return <LoadingSkeleton rows={5} />;
  if (error) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!metrics) return null;

  const s = metrics.summary;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Institution Admin & AI Observability Console</h1>
        <p className="text-sm text-muted-foreground">
          Monitor campus recovery metrics, LangGraph agent latency, disputed verifications, and tenant governance.
        </p>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Lost / Found Reports"
          value={`${s.totalLostReports} / ${s.totalFoundReports}`}
          subtitle={`${s.unresolvedCases} unresolved`}
          icon={Activity}
          tone="primary"
        />
        <StatCard
          title="Recovery Rate"
          value={`${s.recoveryRatePercent}%`}
          subtitle={`${s.successfulRecoveries} completed · avg ${s.averageRecoveryHours}h`}
          icon={TrendingUp}
          tone="success"
        />
        <StatCard
          title="Match Precision"
          value={`${s.confirmedMatches} confirmed`}
          subtitle={`${s.potentialMatches} pending · ${s.falsePositiveRatePercent}% rejected`}
          icon={CheckCircle2}
          tone="secondary"
        />
        <StatCard
          title="Agent Runs"
          value={metrics.agentObservability.totalRuns}
          subtitle={`${metrics.agentObservability.completedRuns} ok · ${metrics.agentObservability.averagePipelineLatencyMs}ms avg`}
          icon={Bot}
          tone="warning"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Category Distribution</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.categoryDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="category" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#111A2E', borderColor: '#334155', fontSize: 12 }} />
                <Bar dataKey="count" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Campus Building Distribution</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.locationDistribution.slice(0, 8)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="location" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#111A2E', borderColor: '#334155', fontSize: 12 }} />
                <Bar dataKey="count" fill="#38BDF8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Campus Lost-Item Hotspot Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-400" />
              Lost-Item Hotspot Buildings
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4">Building</th>
                  <th className="py-2 pr-4">Lost</th>
                  <th className="py-2 pr-4">Found</th>
                  <th className="py-2">Top Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {(hotspotData?.hotspots ?? []).slice(0, 6).map((h) => (
                  <tr key={h.building}>
                    <td className="py-2 pr-4 font-medium">{h.building}</td>
                    <td className="py-2 pr-4 text-amber-400 font-semibold">{h.lostCount}</td>
                    <td className="py-2 pr-4 text-secondary">{h.foundCount}</td>
                    <td className="py-2">{h.topCategory}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Hourly Incident Trend</CardTitle>
          </CardHeader>
          <CardContent className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hotspotData?.hourlyTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="hour" stroke="#94a3b8" fontSize={10} interval={3} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#111A2E', borderColor: '#334155', fontSize: 12 }} />
                <Area type="monotone" dataKey="reports" stroke="#8B5CF6" fill="#8B5CF6" fillOpacity={0.25} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Agent Performance Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-primary" />
            Specialist Agent Performance
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Agent</th>
                <th className="py-2 pr-4">Total Steps</th>
                <th className="py-2 pr-4">Completed</th>
                <th className="py-2 pr-4">Failed</th>
                <th className="py-2">Avg Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {metrics.agentObservability.byAgent.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-muted-foreground">No agent executions recorded yet.</td>
                </tr>
              ) : (
                metrics.agentObservability.byAgent.map((row) => (
                  <tr key={row.agent}>
                    <td className="py-2.5 pr-4 font-medium">{row.agent}</td>
                    <td className="py-2.5 pr-4">{row.total}</td>
                    <td className="py-2.5 pr-4 text-emerald-400">{row.completed}</td>
                    <td className="py-2.5 pr-4 text-rose-400">{row.failed}</td>
                    <td className="py-2.5">{row.avgDurationMs}ms</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Manual Verification Queue */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Escalated Verification Review Queue
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {!(verifQueue?.sessions?.length) ? (
            <p className="text-xs text-muted-foreground">No pending manual verification escalations.</p>
          ) : (
            verifQueue.sessions.map((vs) => (
              <div key={vs.id} className="rounded-lg border border-border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="warning">{vs.status.replace(/_/g, ' ')}</Badge>
                    <span className="font-semibold">{vs.matches?.lost_item?.title || 'Item Claim'}</span>
                  </div>
                  <p className="text-muted-foreground">
                    Claimant: {vs.claimant?.full_name} ({vs.claimant?.email}) · {vs.escalation_reason || 'Pending review'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => reviewMutation.mutate({ sessionId: vs.id, decision: 'approved' })}>
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => reviewMutation.mutate({ sessionId: vs.id, decision: 'rejected' })}
                  >
                    Decline
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Recent Agent Runs & Users */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Recent LangGraph Runs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {(runsData?.agentRuns ?? []).slice(0, 6).map((run) => (
              <div key={run.id} className="rounded-lg bg-surface/60 p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{run.workflow_type}</p>
                  <p className="text-muted-foreground">{formatRelativeTime(run.started_at)} · Node: {run.current_node}</p>
                </div>
                <Badge variant={run.status === 'completed' ? 'success' : run.status === 'failed' ? 'destructive' : 'default'}>
                  {run.status}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-secondary" />
              Institution Users
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {(usersData?.users ?? []).slice(0, 8).map((u) => (
              <div key={u.id} className="rounded-lg bg-surface/60 p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{u.full_name} <span className="text-muted-foreground font-normal">({u.role})</span></p>
                  <p className="text-muted-foreground">{u.email}</p>
                </div>
                <Button
                  size="sm"
                  variant={u.is_suspended ? 'outline' : 'destructive'}
                  onClick={() => suspendMutation.mutate({ userId: u.id, isSuspended: !u.is_suspended })}
                >
                  {u.is_suspended ? 'Unsuspend' : 'Suspend'}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
