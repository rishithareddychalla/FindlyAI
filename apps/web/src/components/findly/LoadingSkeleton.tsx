import { cn } from '@/lib/utils';

export function LoadingSkeleton({ className, rows = 3 }: { className?: string; rows?: number }) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-5 animate-pulse space-y-3">
          <div className="h-4 w-1/3 rounded bg-muted" />
          <div className="h-3 w-2/3 rounded bg-muted/70" />
          <div className="h-3 w-1/2 rounded bg-muted/50" />
        </div>
      ))}
    </div>
  );
}
