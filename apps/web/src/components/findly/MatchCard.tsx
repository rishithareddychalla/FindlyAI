import { ArrowRight, GitCompare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { MatchRecord } from '@/types';
import { ConfidenceIndicator } from './ConfidenceIndicator';

export function MatchCard({ match }: { match: MatchRecord }) {
  const statusVariant =
    match.status === 'verified' || match.status === 'completed'
      ? 'success'
      : match.status === 'rejected'
        ? 'destructive'
        : 'default';

  return (
    <Card className="border-border/80 hover:border-primary/40 transition-colors">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <GitCompare className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold">
                {match.lost_item?.title || 'Lost Item'} ↔ {match.found_item?.title || 'Found Item'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Recommendation: <span className="text-foreground font-medium">{match.recommendation}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {match.is_simulated && <Badge variant="warning">Demo</Badge>}
            <Badge variant={statusVariant}>{match.status.replace(/_/g, ' ')}</Badge>
          </div>
        </div>

        <ConfidenceIndicator score={match.overall_score} label="Overall Match Confidence" />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg bg-surface/60 p-2">
            <span className="text-muted-foreground block">Visual</span>
            <span className="font-semibold">
              {typeof match.visual_score === 'number' ? `${Math.round(match.visual_score * 100)}%` : 'N/A'}
            </span>
          </div>
          <div className="rounded-lg bg-surface/60 p-2">
            <span className="text-muted-foreground block">Semantic</span>
            <span className="font-semibold">
              {typeof match.description_score === 'number' ? `${Math.round(match.description_score * 100)}%` : 'N/A'}
            </span>
          </div>
          <div className="rounded-lg bg-surface/60 p-2">
            <span className="text-muted-foreground block">Location</span>
            <span className="font-semibold">
              {typeof match.location_score === 'number' ? `${Math.round(match.location_score * 100)}%` : 'N/A'}
            </span>
          </div>
          <div className="rounded-lg bg-surface/60 p-2">
            <span className="text-muted-foreground block">Time</span>
            <span className="font-semibold">
              {typeof match.time_score === 'number' ? `${Math.round(match.time_score * 100)}%` : 'N/A'}
            </span>
          </div>
        </div>

        <div className="flex justify-end">
          <Button asChild size="sm" variant="outline">
            <Link to={`/matches/${match.id}`}>
              Investigate Match
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
