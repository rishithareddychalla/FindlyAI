import { Calendar, MapPin, Package, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import type { ItemReport } from '@/types';

export function ItemCard({ item }: { item: ItemReport }) {
  const thumb = item.item_images?.find((img) => img.is_primary)?.public_url || item.item_images?.[0]?.public_url;

  return (
    <Link to={`/items/${item.id}`} className="block group">
      <Card className="overflow-hidden border-border/80 group-hover:border-primary/50 transition-all h-full flex flex-col">
        <div className="aspect-[16/10] bg-surface relative overflow-hidden flex items-center justify-center">
          {thumb ? (
            <img
              src={thumb}
              alt={item.title}
              className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <Package className="h-10 w-10 text-muted-foreground/40" />
          )}
          <div className="absolute top-3 left-3 flex gap-1.5">
            <Badge variant={item.type === 'lost' ? 'warning' : 'secondary'}>
              {item.type === 'lost' ? 'Lost' : 'Found'}
            </Badge>
            <Badge variant="outline" className="bg-background/80 backdrop-blur-sm">
              {item.category}
            </Badge>
          </div>
          {item.is_draft && (
            <Badge variant="outline" className="absolute top-3 right-3 bg-background/80">
              Draft
            </Badge>
          )}
        </div>

        <CardContent className="p-4 flex-1 flex flex-col justify-between gap-3">
          <div>
            <h3 className="font-semibold text-base line-clamp-1 group-hover:text-primary transition-colors">
              {item.title}
            </h3>
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{item.description}</p>
          </div>

          <div className="space-y-1.5 text-xs text-muted-foreground pt-2 border-t border-border/60">
            <div className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-secondary" />
              <span className="truncate">
                {item.building || item.campuses?.name || 'Campus area'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                {item.event_date || 'Date unspecified'}
              </span>
              <span className="inline-flex items-center gap-1 text-primary font-medium">
                <Sparkles className="h-3 w-3" />
                {item.status.replace(/_/g, ' ')}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
