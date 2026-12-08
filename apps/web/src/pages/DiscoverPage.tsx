import { useQuery } from '@tanstack/react-query';
import { Compass, LayoutGrid, List, Map as MapIcon, Search } from 'lucide-react';
import { useState } from 'react';
import { CampusMap, type MapMarkerItem } from '@/components/findly/CampusMap';
import { EmptyState } from '@/components/findly/EmptyState';
import { ErrorState } from '@/components/findly/ErrorState';
import { ItemCard } from '@/components/findly/ItemCard';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Link } from 'react-router-dom';
import { api } from '@/services/api';
import type { Campus, ItemReport } from '@/types';

const CATEGORIES = ['all', 'Backpack', 'Electronics', 'Wallet / ID', 'Keys', 'Water Bottle', 'Clothing', 'Books / Notes', 'Accessories', 'Other'];

export function DiscoverPage() {
  const [q, setQ] = useState('');
  const [type, setType] = useState<'all' | 'lost' | 'found'>('all');
  const [category, setCategory] = useState('all');
  const [campusId, setCampusId] = useState('all');
  const [view, setView] = useState<'grid' | 'list' | 'map'>('grid');

  const { data: campusData } = useQuery({
    queryKey: ['campuses'],
    queryFn: () => api.get<{ campuses: Campus[] }>('/campuses'),
  });

  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (type !== 'all') params.set('type', type);
  if (category !== 'all') params.set('category', category);
  if (campusId !== 'all') params.set('campusId', campusId);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['items-discover', q, type, category, campusId],
    queryFn: () => api.get<{ items: ItemReport[]; pagination: { total: number } }>(`/items?${params.toString()}`),
  });

  const items = data?.items ?? [];
  const mapMarkers: MapMarkerItem[] = items
    .filter((i) => typeof i.latitude === 'number' && typeof i.longitude === 'number')
    .map((i) => ({
      id: i.id,
      title: i.title,
      subtitle: `${i.type.toUpperCase()} · ${i.building || i.category}`,
      kind: i.type,
      lat: i.latitude!,
      lng: i.longitude!,
    }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Discover Campus Reports</h1>
          <p className="text-sm text-muted-foreground">
            Search lost and found listings across your institution. Private clues are always hidden.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-surface p-1">
          <Button variant={view === 'grid' ? 'default' : 'ghost'} size="sm" onClick={() => setView('grid')}>
            <LayoutGrid className="h-3.5 w-3.5" />
            Grid
          </Button>
          <Button variant={view === 'list' ? 'default' : 'ghost'} size="sm" onClick={() => setView('list')}>
            <List className="h-3.5 w-3.5" />
            List
          </Button>
          <Button variant={view === 'map' ? 'default' : 'ghost'} size="sm" onClick={() => setView('map')}>
            <MapIcon className="h-3.5 w-3.5" />
            Map
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search brand, color, building..."
            className="pl-9"
          />
        </div>

        <select
          value={type}
          onChange={(e) => setType(e.target.value as 'all' | 'lost' | 'found')}
          className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
        >
          <option value="all">Lost & Found</option>
          <option value="lost">Lost only</option>
          <option value="found">Found only</option>
        </select>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c === 'all' ? 'All Categories' : c}</option>
          ))}
        </select>

        <select
          value={campusId}
          onChange={(e) => setCampusId(e.target.value)}
          className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
        >
          <option value="all">All Campuses</option>
          {(campusData?.campuses ?? []).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error.message} onRetry={() => refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="No matching items found"
          description="Try broadening your search filters or switching categories."
        />
      ) : view === 'map' ? (
        <CampusMap heightClass="h-[520px]" markers={mapMarkers} />
      ) : view === 'list' ? (
        <div className="space-y-3">
          {items.map((item) => (
            <Link
              key={item.id}
              to={`/items/${item.id}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 hover:border-primary/50 transition-colors"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant={item.type === 'lost' ? 'warning' : 'secondary'}>{item.type}</Badge>
                  <span className="font-semibold text-sm">{item.title}</span>
                </div>
                <p className="text-xs text-muted-foreground line-clamp-1">{item.description}</p>
              </div>
              <div className="text-xs text-muted-foreground shrink-0">
                {item.building || 'Campus'} · {item.event_date || 'Recent'}
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <ItemCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
