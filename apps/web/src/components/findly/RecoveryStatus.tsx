import { CheckCircle2, Clock, MapPin } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { formatRelativeTime } from '@/lib/utils';
import type { RecoveryRequest } from '@/types';

export function RecoveryStatus({ recovery }: { recovery: RecoveryRequest }) {
  return (
    <Card className="border-border/80">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="font-semibold text-sm">Recovery & Handover Status</h4>
          <Badge variant={recovery.status === 'completed' ? 'success' : recovery.status === 'cancelled' ? 'destructive' : 'secondary'}>
            {recovery.status.replace(/_/g, ' ')}
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg bg-surface/60 p-3 space-y-1">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-secondary" />
              Approved Campus Spot
            </span>
            <p className="font-medium text-foreground">
              {recovery.handover_locations?.name || recovery.custom_location_note || 'Campus Security Desk'}
            </p>
          </div>
          <div className="rounded-lg bg-surface/60 p-3 space-y-1">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-primary" />
              Proposed Handover Time
            </span>
            <p className="font-medium text-foreground">{formatRelativeTime(recovery.proposed_time)}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-xs">
          <span className={`inline-flex items-center gap-1 ${recovery.claimant_confirmed ? 'text-emerald-400' : 'text-muted-foreground'}`}>
            <CheckCircle2 className="h-3.5 w-3.5" />
            Claimant confirmed: {recovery.claimant_confirmed ? 'Yes' : 'Pending'}
          </span>
          <span className={`inline-flex items-center gap-1 ${recovery.finder_confirmed ? 'text-emerald-400' : 'text-muted-foreground'}`}>
            <CheckCircle2 className="h-3.5 w-3.5" />
            Finder confirmed: {recovery.finder_confirmed ? 'Yes' : 'Pending'}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
