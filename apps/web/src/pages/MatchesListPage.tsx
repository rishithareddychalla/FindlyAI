import { useQuery } from '@tanstack/react-query';
import { GitCompare } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/findly/EmptyState';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { MatchCard } from '@/components/findly/MatchCard';
import { api } from '@/services/api';
import type { MatchRecord } from '@/types';

export function MatchesListPage() {
  const [status, setStatus] = useState('all');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['matches', status],
    queryFn: () => api.get<{ matches: MatchRecord[] }>(`/matches?status=${status}`),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Candidate Matches</h1>
          <p className="text-sm text-muted-foreground">
            Ranked multimodal matches with full explainability. Potential matches require ownership verification.
          </p>
        </div>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="flex h-10 w-52 rounded-lg border border-input bg-surface/60 px-3 text-sm"
        >
          <option value="all">All Match Statuses</option>
          <option value="candidate">Candidate</option>
          <option value="investigating">Investigating</option>
          <option value="verification_pending">Verification Pending</option>
          <option value="verified">Verified</option>
          <option value="completed">Completed</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState message={error.message} onRetry={() => refetch()} />
      ) : !(data?.matches?.length) ? (
        <EmptyState
          icon={GitCompare}
          title="No matches found for this filter"
          description="As new lost and found reports arrive, the Semantic Matching Agent evaluates visual, textual, spatial, and temporal compatibility."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.matches.map((m) => (
            <MatchCard key={m.id} match={m} />
          ))}
        </div>
      )}
    </div>
  );
}
