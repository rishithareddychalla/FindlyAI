import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Handshake,
  HelpCircle,
  Package,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { ActivityTimeline } from '@/components/findly/ActivityTimeline';
import { ConfidenceIndicator } from '@/components/findly/ConfidenceIndicator';
import { ConfirmationDialog } from '@/components/findly/ConfirmationDialog';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { RecoveryStatus } from '@/components/findly/RecoveryStatus';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import type { AgentRun, MatchEvidence, MatchRecord, RecoveryRequest, VerificationSession } from '@/types';

interface MatchDetailResponse {
  match: MatchRecord;
  evidence: MatchEvidence[];
  agentRuns: AgentRun[];
  verificationSessions: VerificationSession[];
  recovery: RecoveryRequest | null;
}

export function MatchInvestigationPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [rejectOpen, setRejectOpen] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['match-detail', id],
    queryFn: () => api.get<MatchDetailResponse>(`/matches/${id}`),
    enabled: Boolean(id),
    refetchInterval: 8000,
  });

  // Feature 3: Live AI Investigation Room realtime stream
  useEffect(() => {
    if (!supabase || !id) return;
    const channel = supabase
      .channel(`investigation-room:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_events' }, () => {
        queryClient.invalidateQueries({ queryKey: ['match-detail', id] });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches', filter: `id=eq.${id}` }, () => {
        queryClient.invalidateQueries({ queryKey: ['match-detail', id] });
      })
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [id, queryClient]);

  const startVerification = useMutation({
    mutationFn: () => api.post<{ session: VerificationSession }>(`/verification/${id}/start`),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['match-detail', id] });
      navigate(`/verification/${res.session.id}`);
    },
  });

  const reinvestigate = useMutation({
    mutationFn: () => api.post(`/matches/${id}/investigate`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['match-detail', id] }),
  });

  const rejectMatch = useMutation({
    mutationFn: () => api.patch(`/matches/${id}/status`, { status: 'rejected', reason: 'Rejected by party after review' }),
    onSuccess: () => {
      setRejectOpen(false);
      queryClient.invalidateQueries({ queryKey: ['match-detail', id] });
    },
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!data?.match) return null;

  const { match, evidence, agentRuns, verificationSessions, recovery } = data;
  const lost = match.lost_item;
  const found = match.found_item;
  const isClaimant = user?.id === lost?.reporter_id;
  const activeSession = verificationSessions[0];

  const positive = evidence.filter((e) => e.evidence_type === 'positive');
  const contradictory = evidence.filter((e) => e.evidence_type === 'contradictory');
  const unavailable = evidence.filter((e) => e.evidence_type === 'unavailable');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant={match.status === 'verified' || match.status === 'completed' ? 'success' : 'default'}>
              {match.status.replace(/_/g, ' ')}
            </Badge>
            <Badge variant="secondary">Live Investigation Room</Badge>
            <Badge variant="outline">Recommendation: {match.recommendation}</Badge>
            {match.is_simulated && <Badge variant="warning">Demo Fallback</Badge>}
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Live AI Investigation Room</h1>
          <p className="text-xs text-muted-foreground">
            {match.status === 'verified' || match.status === 'completed'
              ? 'Ownership verified through private clue challenge.'
              : 'Potential match only — ownership is NOT confirmed until private verification succeeds.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => reinvestigate.mutate()} disabled={reinvestigate.isPending}>
            <RefreshCw className="h-3.5 w-3.5" />
            Re-run Agents
          </Button>
          {match.status !== 'verified' && match.status !== 'completed' && match.status !== 'rejected' && (
            <>
              {isClaimant && (
                <Button size="sm" onClick={() => startVerification.mutate()} disabled={startVerification.isPending}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {activeSession ? 'Continue Verification' : 'Start Ownership Verification'}
                </Button>
              )}
              <Button variant="destructive" size="sm" onClick={() => setRejectOpen(true)}>
                <XCircle className="h-3.5 w-3.5" />
                Not My Item
              </Button>
            </>
          )}
          {match.status === 'verified' && !recovery && (
            <Button asChild size="sm">
              <Link to={`/recovery?matchId=${match.id}`}>
                <Handshake className="h-3.5 w-3.5" />
                Coordinate Handover
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Candidate Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          { label: 'Lost Report', item: lost, badge: 'warning' as const },
          { label: 'Found Report', item: found, badge: 'secondary' as const },
        ].map(({ label, item, badge }) => {
          const img = item?.item_images?.[0]?.public_url;
          return (
            <Card key={label}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <Badge variant={badge}>{label}</Badge>
                  <span className="text-xs text-muted-foreground">{item?.event_date || 'Date N/A'}</span>
                </div>
                <CardTitle className="text-base pt-1">{item?.title || 'Item'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="aspect-[16/9] rounded-lg bg-surface overflow-hidden flex items-center justify-center border border-border">
                  {img ? (
                    <img src={img} alt={item?.title} className="h-full w-full object-cover" />
                  ) : (
                    <Package className="h-8 w-8 text-muted-foreground/40" />
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{item?.description}</p>
                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border/60">
                  <div>
                    <span className="text-muted-foreground">Building: </span>
                    <span className="font-medium">{item?.building || 'Unspecified'}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Color / Brand: </span>
                    <span className="font-medium">{[item?.color, item?.brand].filter(Boolean).join(' · ') || 'N/A'}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Score Breakdown & AI Explanation */}
      <Card>
        <CardHeader>
          <CardTitle>Multimodal Similarity Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <ConfidenceIndicator score={match.overall_score} label="Overall Weighted Score" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <ConfidenceIndicator score={match.visual_score} label="Visual (40%)" size="sm" />
            <ConfidenceIndicator score={match.description_score} label="Semantic (25%)" size="sm" />
            <ConfidenceIndicator score={match.location_score} label="Location (20%)" size="sm" />
            <ConfidenceIndicator score={match.time_score} label="Temporal (15%)" size="sm" />
          </div>

          {match.ai_explanation && (
            <div className="rounded-lg bg-surface/70 border border-border p-4 text-xs leading-relaxed text-foreground/90">
              <strong className="block mb-1 text-primary">AI Explanation</strong>
              {match.ai_explanation}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Positive Evidence ({positive.length})
              </p>
              <ul className="text-xs text-muted-foreground space-y-1.5">
                {positive.length ? positive.map((e) => <li key={e.id}>• {e.detail}</li>) : <li>None recorded</li>}
              </ul>
            </div>

            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-rose-400 flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" />
                Contradictory Signals ({contradictory.length})
              </p>
              <ul className="text-xs text-muted-foreground space-y-1.5">
                {contradictory.length ? contradictory.map((e) => <li key={e.id}>• {e.detail}</li>) : <li>No contradictions detected</li>}
              </ul>
            </div>

            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                <HelpCircle className="h-3.5 w-3.5" />
                Unavailable Signals ({unavailable.length || match.missing_signals.length})
              </p>
              <ul className="text-xs text-muted-foreground space-y-1.5">
                {unavailable.length
                  ? unavailable.map((e) => <li key={e.id}>• {e.detail}</li>)
                  : match.missing_signals.length
                    ? match.missing_signals.map((s) => <li key={s}>• {s}</li>)
                    : <li>All signals available</li>}
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      {recovery && <RecoveryStatus recovery={recovery} />}

      <ActivityTimeline runs={agentRuns} />

      <ConfirmationDialog
        open={rejectOpen}
        title="Reject candidate match?"
        description="This marks the candidate pair as rejected so it will no longer suggest verification."
        confirmLabel="Reject Match"
        destructive
        loading={rejectMatch.isPending}
        onConfirm={() => rejectMatch.mutate()}
        onCancel={() => setRejectOpen(false)}
      />
    </div>
  );
}
