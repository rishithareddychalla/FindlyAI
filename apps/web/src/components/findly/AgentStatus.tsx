import { Bot, CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface AgentStatusProps {
  status: string;
  isSimulated?: boolean;
}

export function AgentStatus({ status, isSimulated = false }: AgentStatusProps) {
  const config: Record<string, { label: string; variant: 'success' | 'warning' | 'destructive' | 'default' | 'secondary'; icon: typeof Bot }> = {
    completed: { label: 'AI Analysis Complete', variant: 'success', icon: CheckCircle2 },
    running: { label: 'Agents Investigating', variant: 'secondary', icon: Loader2 },
    queued: { label: 'Queued for Agents', variant: 'default', icon: Clock },
    failed: { label: 'Agent Error', variant: 'destructive', icon: XCircle },
    ai_service_unavailable: { label: 'AI Service Unavailable', variant: 'warning', icon: XCircle },
    provider_unavailable: { label: 'Vision Provider Unconfigured', variant: 'warning', icon: XCircle },
    draft: { label: 'Draft Saved', variant: 'outline' as 'default', icon: Clock },
  };

  const entry = config[status] ?? { label: status, variant: 'default' as const, icon: Bot };
  const Icon = entry.icon;

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      <Badge variant={entry.variant}>
        <Icon className={`h-3 w-3 ${status === 'running' ? 'animate-spin' : ''}`} />
        {entry.label}
      </Badge>
      {isSimulated && (
        <Badge variant="warning" title="Executed using Demo Mode fallback">
          Demo Mode
        </Badge>
      )}
    </div>
  );
}
