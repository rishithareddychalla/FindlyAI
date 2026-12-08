import { cn, formatPercent } from '@/lib/utils';

interface ConfidenceIndicatorProps {
  score: number | null | undefined;
  label?: string;
  size?: 'sm' | 'md';
}

export function ConfidenceIndicator({ score, label = 'Confidence', size = 'md' }: ConfidenceIndicatorProps) {
  const numeric = typeof score === 'number' && !Number.isNaN(score) ? Math.max(0, Math.min(1, score)) : null;
  const pct = numeric !== null ? Math.round(numeric * 100) : 0;

  const barColor =
    numeric === null
      ? 'bg-muted-foreground/30'
      : pct >= 75
        ? 'bg-emerald-500'
        : pct >= 50
          ? 'bg-amber-500'
          : 'bg-rose-500';

  const textColor =
    numeric === null
      ? 'text-muted-foreground'
      : pct >= 75
        ? 'text-emerald-400'
        : pct >= 50
          ? 'text-amber-400'
          : 'text-rose-400';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn('font-semibold tabular-nums', textColor)}>{formatPercent(numeric)}</span>
      </div>
      <div className={cn('w-full rounded-full bg-muted overflow-hidden', size === 'sm' ? 'h-1.5' : 'h-2')}>
        <div className={cn('h-full rounded-full transition-all duration-500', barColor)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
