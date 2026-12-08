import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { CampusMap, type MapMarkerItem } from '@/components/findly/CampusMap';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import type { HandoverLocation, ItemReport } from '@/types';

export function CampusMapPage() {
  const { profile } = useAuth();

  const { data: itemsData, isLoading, error, refetch } = useQuery({
    queryKey: ['map-items'],
    queryFn: () => api.get<{ items: ItemReport[] }>('/items?limit=50'),
  });

  const { data: handoverData } = useQuery({
    queryKey: ['map-handover', profile?.campus_id],
    queryFn: () =>
      api.get<{ handoverLocations: HandoverLocation[] }>(`/campuses/${profile!.campus_id}/handover-locations`),
    enabled: Boolean(profile?.campus_id),
  });

  if (isLoading) return <LoadingSkeleton rows={3} />;
  if (error) return <ErrorState message={error.message} onRetry={() => refetch()} />;

  const itemMarkers: MapMarkerItem[] = (itemsData?.items ?? [])
    .filter((i) => typeof i.latitude === 'number' && typeof i.longitude === 'number')
    .map((i) => ({
      id: i.id,
      title: i.title,
      subtitle: `${i.type.toUpperCase()} · ${i.building || i.category}`,
      kind: i.type,
      lat: i.latitude!,
      lng: i.longitude!,
    }));

  const handoverMarkers: MapMarkerItem[] = (handoverData?.handoverLocations ?? [])
    .filter((h) => typeof h.latitude === 'number' && typeof h.longitude === 'number')
    .map((h) => ({
      id: `handover-${h.id}`,
      title: h.name,
      subtitle: `Safe Handover Spot · ${h.operating_hours || 'Staffed'}`,
      kind: 'handover',
      lat: h.latitude!,
      lng: h.longitude!,
    }));

  const allMarkers = [...itemMarkers, ...handoverMarkers];
  const center: [number, number] = allMarkers[0] ? [allMarkers[0].lat, allMarkers[0].lng] : [12.9716, 77.5946];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Campus Intelligence Map</h1>
          <p className="text-sm text-muted-foreground">
            Explore approximate lost/found clusters and staffed campus handover desks.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="default">Purple: Lost ({itemMarkers.filter((m) => m.kind === 'lost').length})</Badge>
          <Badge variant="secondary">Blue: Found ({itemMarkers.filter((m) => m.kind === 'found').length})</Badge>
          <Badge variant="success">Green: Handover ({handoverMarkers.length})</Badge>
        </div>
      </div>

      <CampusMap heightClass="h-[560px]" center={center} markers={allMarkers} />

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <MapPin className="h-4 w-4 text-primary" />
        Location access is optional. Sensitive reports automatically coarsen coordinates for privacy.
      </div>
    </div>
  );
}
