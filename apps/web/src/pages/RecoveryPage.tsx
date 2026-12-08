import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, Handshake, QrCode, Shield } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/findly/EmptyState';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { RecoveryStatus } from '@/components/findly/RecoveryStatus';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import type { HandoverLocation, RecoveryRequest } from '@/types';

export function RecoveryPage() {
  const [searchParams] = useSearchParams();
  const matchIdParam = searchParams.get('matchId');
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();

  const [handoverLocationId, setHandoverLocationId] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [proposedTime, setProposedTime] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [shareContact, setShareContact] = useState(false);

  const [qrMap, setQrMap] = useState<Record<string, { token: string; svgDataUrl: string; expiresAt: string }>>({});
  const [qrInputMap, setQrInputMap] = useState<Record<string, string>>({});

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['recoveries'],
    queryFn: () => api.get<{ recoveries: RecoveryRequest[] }>('/recovery'),
  });

  const { data: spotsData } = useQuery({
    queryKey: ['handover-locations', profile?.campus_id],
    queryFn: () =>
      api.get<{ handoverLocations: HandoverLocation[] }>(`/campuses/${profile!.campus_id}/handover-locations`),
    enabled: Boolean(profile?.campus_id),
  });

  const requestMutation = useMutation({
    mutationFn: () =>
      api.post(`/recovery/${matchIdParam}/request`, {
        handoverLocationId: handoverLocationId || null,
        customLocationNote: customNote || null,
        proposedTime,
        shareContactWithOther: shareContact,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recoveries'] }),
  });

  const confirmMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/recovery/${id}/confirm`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recoveries'] }),
  });

  const completeMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/recovery/${id}/complete`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recoveries'] }),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/recovery/${id}/cancel`, { reason: 'Cancelled by participant' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recoveries'] }),
  });

  const generateQrMutation = useMutation({
    mutationFn: async (recoveryId: string) => {
      const res = await api.post<{ recoveryId: string; qrToken: string; qrPayload: string; expiresAt: string }>(
        `/recovery/${recoveryId}/qr/generate`
      );
      const svgDataUrl = await QRCode.toDataURL(res.qrPayload, { width: 180, margin: 1 });
      return { recoveryId, token: res.qrToken, svgDataUrl, expiresAt: res.expiresAt };
    },
    onSuccess: (res) => {
      setQrMap((prev) => ({
        ...prev,
        [res.recoveryId]: { token: res.token, svgDataUrl: res.svgDataUrl, expiresAt: res.expiresAt },
      }));
    },
  });

  const verifyQrMutation = useMutation({
    mutationFn: ({ recoveryId, token }: { recoveryId: string; token: string }) =>
      api.post(`/recovery/${recoveryId}/qr/verify`, { token }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recoveries'] }),
  });

  const spots = spotsData?.handoverLocations ?? [];
  const recoveries = data?.recoveries ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Recovery & One-Time QR Handover</h1>
        <p className="text-sm text-muted-foreground">
          Coordinate approved campus handover spots and verify physical return with a cryptographic one-time QR code.
        </p>
      </div>

      {matchIdParam && (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4 text-primary" />
              Propose Campus Handover
            </CardTitle>
            <CardDescription>Select a staffed campus security or library desk and propose a meetup time.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e: React.FormEvent) => {
                e.preventDefault();
                requestMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium mb-1 block">Approved Handover Spot</label>
                  <select
                    value={handoverLocationId}
                    onChange={(e) => setHandoverLocationId(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
                  >
                    <option value="">Select approved campus desk (or enter note)</option>
                    {spots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} {s.operating_hours ? `(${s.operating_hours})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Proposed Date & Time</label>
                  <Input
                    type="datetime-local"
                    required
                    value={proposedTime}
                    onChange={(e) => setProposedTime(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium mb-1 block">Location Note (optional)</label>
                <Input
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="e.g., Central Library Security Reception Counter"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={shareContact}
                  onChange={(e) => setShareContact(e.target.checked)}
                />
                Consent to share my campus email/phone once both parties confirm
              </label>

              {requestMutation.error && <ErrorState message={requestMutation.error.message} />}

              <Button type="submit" disabled={requestMutation.isPending}>
                {requestMutation.isPending ? 'Sending Request...' : 'Send Handover Proposal'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error.message} onRetry={() => refetch()} />
      ) : recoveries.length === 0 ? (
        <EmptyState
          icon={Handshake}
          title="No recovery handovers yet"
          description="Once an ownership verification session is approved, you can propose and confirm a safe campus handover here."
        />
      ) : (
        <div className="space-y-6">
          {recoveries.map((rec) => {
            const isClaimant = user?.id === rec.claimant_id;
            const isFinder = user?.id === rec.finder_id;
            const qrInfo = qrMap[rec.id];

            return (
              <Card key={rec.id} className="border-border/80">
                <CardContent className="p-5 space-y-4">
                  <RecoveryStatus recovery={rec} />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-muted-foreground flex items-center gap-2">
                      <Shield className="h-3.5 w-3.5 text-primary" />
                      <span>
                        Claimant: {rec.claimant?.full_name || 'Claimant'}
                        {rec.claimant?.email ? ` (${rec.claimant.email})` : ''} · Finder: {rec.finder?.full_name || 'Finder'}
                        {rec.finder?.email ? ` (${rec.finder.email})` : ''}
                      </span>
                    </div>

                    {rec.status !== 'completed' && rec.status !== 'cancelled' && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => confirmMutation.mutate(rec.id)}>
                          Confirm Schedule
                        </Button>
                        {isClaimant && (
                          <Button size="sm" variant="secondary" onClick={() => generateQrMutation.mutate(rec.id)}>
                            <QrCode className="h-3.5 w-3.5" />
                            Generate One-Time QR
                          </Button>
                        )}
                        <Button size="sm" onClick={() => completeMutation.mutate(rec.id)}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark Completed
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => cancelMutation.mutate(rec.id)}>
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Claimant QR Code Display */}
                  {qrInfo && (
                    <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 flex flex-col sm:flex-row items-center gap-4">
                      <img src={qrInfo.svgDataUrl} alt="One-Time Handover QR" className="h-36 w-36 rounded-lg bg-white p-2" />
                      <div className="space-y-1.5 text-xs">
                        <p className="font-semibold text-sm">One-Time Handover Verification Code</p>
                        <p className="text-muted-foreground">
                          Show this QR code or token to the finder / campus desk at handover. Single-use only.
                        </p>
                        <code className="block rounded bg-surface px-2.5 py-1.5 font-mono text-primary">
                          {qrInfo.token}
                        </code>
                      </div>
                    </div>
                  )}

                  {/* Finder / Staff QR Token Verification */}
                  {rec.status !== 'completed' && rec.status !== 'cancelled' && (isFinder || profile?.role === 'admin' || profile?.role === 'moderator') && (
                    <div className="rounded-lg border border-border bg-surface/50 p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <Input
                        value={qrInputMap[rec.id] ?? ''}
                        onChange={(e) => setQrInputMap((prev) => ({ ...prev, [rec.id]: e.target.value }))}
                        placeholder="Enter or scan claimant one-time token (FINDLY-QR-...)"
                        className="text-xs"
                      />
                      <Button
                        size="sm"
                        disabled={!(qrInputMap[rec.id] || '').trim() || verifyQrMutation.isPending}
                        onClick={() => verifyQrMutation.mutate({ recoveryId: rec.id, token: qrInputMap[rec.id] })}
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        Verify & Complete Handover
                      </Button>
                    </div>
                  )}
                  {verifyQrMutation.error && <ErrorState message={verifyQrMutation.error.message} />}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
