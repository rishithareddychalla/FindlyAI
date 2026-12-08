import { Bot, CheckCircle2, Clock, RotateCw, SkipForward, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatRelativeTime } from '@/lib/utils';
import type { AgentRun } from '@/types';
import { AgentStatus } from './AgentStatus';

interface ActivityTimelineProps {
  runs: AgentRun[];
}

export function ActivityTimeline({ runs }: ActivityTimelineProps) {
  if (!runs.length) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-primary" />
            AI Agent Investigation Timeline
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No multi-agent execution logs recorded yet for this case.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {runs.map((run) => {
        const events = [...(run.agent_events ?? [])].sort(
          (a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime()
        );
        return (
          <Card key={run.id} className="border-border/80">
            <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Bot className="h-4 w-4 text-primary" />
                  LangGraph Run · {run.workflow_type.replace(/_/g, ' ')}
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  Started {formatRelativeTime(run.started_at)} · Node: <code className="text-foreground">{run.current_node}</code>
                </p>
              </div>
              <AgentStatus status={run.status} isSimulated={run.is_simulated} />
            </CardHeader>
            <CardContent className="space-y-4">
              {run.error_message && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  {run.error_message}
                </div>
              )}

              <ol className="relative border-l border-border ml-3 space-y-5">
                {events.map((ev) => {
                  const Icon =
                    ev.status === 'completed'
                      ? CheckCircle2
                      : ev.status === 'failed'
                        ? XCircle
                        : ev.status === 'retrying'
                          ? RotateCw
                          : ev.status === 'skipped'
                            ? SkipForward
                            : Clock;

                  const iconColor =
                    ev.status === 'completed'
                      ? 'text-emerald-400 bg-emerald-500/15'
                      : ev.status === 'failed'
                        ? 'text-rose-400 bg-rose-500/15'
                        : 'text-primary bg-primary/15';

                  return (
                    <li key={ev.id} className="ml-6">
                      <span
                        className={`absolute -left-3 flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-card ${iconColor}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold">{ev.agent_name}</span>
                          <Badge variant="outline" className="text-[11px]">
                            {ev.task_name}
                          </Badge>
                        </div>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {typeof ev.duration_ms === 'number' ? `${ev.duration_ms}ms` : ev.status}
                        </span>
                      </div>

                      {ev.output_summary && Object.keys(ev.output_summary).length > 0 && (
                        <div className="mt-1.5 rounded-lg bg-surface/60 border border-border/60 p-2.5 text-xs text-muted-foreground">
                          {Object.entries(ev.output_summary).map(([k, v]) => (
                            <div key={k} className="flex gap-2">
                              <span className="font-medium text-foreground/80">{k}:</span>
                              <span className="truncate">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {ev.error_message && (
                        <p className="mt-1 text-xs text-rose-400">{ev.error_message}</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
