import { useQuery } from '@tanstack/react-query';
import { Calendar, Lock, MapPin, Package, Sparkles } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { ActivityTimeline } from '@/components/findly/ActivityTimeline';
import { AgentStatus } from '@/components/findly/AgentStatus';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/services/api';
import type { AgentRun, ItemReport } from '@/types';

export function ItemDetailPage() {
  const { id } = useParams<{ id: string }>();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['item', id],
    queryFn: () => api.get<{ item: ItemReport; agentRuns: AgentRun[] }>(`/items/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!data?.item) return null;

  const { item, agentRuns } = data;
  const attrs = item.item_attributes?.[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant={item.type === 'lost' ? 'warning' : 'secondary'}>{item.type.toUpperCase()}</Badge>
            <Badge variant="outline">{item.category}</Badge>
            <Badge variant="default">{item.status.replace(/_/g, ' ')}</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{item.title}</h1>
        </div>
        <AgentStatus status={item.ai_analysis_status} isSimulated={attrs?.is_simulated} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          <Card>
            <CardContent className="p-5 space-y-4">
              {item.item_images?.length ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {item.item_images.map((img) => (
                    <img
                      key={img.id}
                      src={img.public_url || ''}
                      alt={item.title}
                      className="rounded-lg border border-border object-cover aspect-[4/3] w-full bg-surface"
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-surface/40 p-10 flex flex-col items-center text-muted-foreground text-xs">
                  <Package className="h-8 w-8 mb-2 opacity-50" />
                  No photographs attached to this report.
                </div>
              )}

              <div>
                <h3 className="text-sm font-semibold mb-1">Description</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{item.description}</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-border">
                <div>
                  <span className="text-muted-foreground block">Color</span>
                  <span className="font-medium">{item.color || 'Unspecified'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Brand / Model</span>
                  <span className="font-medium">{[item.brand, item.model].filter(Boolean).join(' ') || 'Unspecified'}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Campus / Building</span>
                  <span className="font-medium inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-secondary" />
                    {item.building || item.campuses?.name || 'Campus'}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Date</span>
                  <span className="font-medium inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {item.event_date || 'Unspecified'}
                  </span>
                </div>
                {item.specific_location && (
                  <div className="col-span-2">
                    <span className="text-muted-foreground block">Specific Spot</span>
                    <span className="font-medium">{item.specific_location}</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {item.private_clues && (
            <Card className="border-primary/40 bg-primary/5">
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Lock className="h-4 w-4 text-primary" />
                  Your Private Ownership Clues (Visible Only to You)
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">{item.private_clues}</CardContent>
            </Card>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          {attrs && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Vision Intelligence Extraction
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Detected Object</span>
                  <span className="font-medium">{attrs.object_name || attrs.category || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Colors</span>
                  <span className="font-medium">{attrs.colors?.join(', ') || 'None'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Material / Shape</span>
                  <span className="font-medium">{[attrs.material, attrs.shape].filter(Boolean).join(' · ') || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Provider / Status</span>
                  <span className="font-medium">{attrs.provider} ({attrs.analysis_status})</span>
                </div>
                {attrs.visible_features?.length ? (
                  <div>
                    <span className="text-muted-foreground block mb-1">Visible Features</span>
                    <div className="flex flex-wrap gap-1.5">
                      {attrs.visible_features.map((f) => (
                        <Badge key={f} variant="outline">{f}</Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          )}

          <ActivityTimeline runs={agentRuns} />
        </div>
      </div>
    </div>
  );
}
