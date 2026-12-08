import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Handshake, ShieldAlert, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/findly/ErrorState';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { VerificationQuestion } from '@/components/findly/VerificationQuestion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/services/api';
import type { VerificationQuestion as QuestionType, VerificationSession } from '@/types';

interface VerificationQuestionsPayload {
  session: VerificationSession;
  questions: QuestionType[];
  match?: {
    id: string;
    lost_item?: { title: string; category: string; color?: string; brand?: string; building?: string };
    found_item?: { title: string; category: string; color?: string; brand?: string; building?: string };
  };
}

export function VerificationPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const queryClient = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ status: string; message: string; attemptsRemaining: number } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['verification-session', sessionId],
    queryFn: () => api.get<VerificationQuestionsPayload>(`/verification/${sessionId}/questions`),
    enabled: Boolean(sessionId),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      api.post<{ session: VerificationSession; feedback: { status: string; message: string; attemptsRemaining: number } }>(
        `/verification/${sessionId}/answers`,
        {
          answers: (data?.questions ?? []).map((q) => ({
            questionId: q.id,
            answer: answers[q.id] || '',
          })),
        }
      ),
    onSuccess: (res) => {
      setFeedback(res.feedback);
      queryClient.invalidateQueries({ queryKey: ['verification-session', sessionId] });
    },
  });

  if (isLoading) return <LoadingSkeleton rows={3} />;
  if (error) return <ErrorState message={error.message} onRetry={() => refetch()} />;
  if (!data?.session) return null;

  const { session, questions, match } = data;
  const isFinal = ['approved', 'rejected', 'manual_review'].includes(session.status);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMutation.mutate();
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant={session.status === 'approved' ? 'success' : session.status === 'rejected' ? 'destructive' : 'default'}>
            {session.status.replace(/_/g, ' ')}
          </Badge>
          <span className="text-xs text-muted-foreground">
            Attempt {session.attempt_count} of {session.max_attempts}
          </span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Private Ownership Verification</h1>
        <p className="text-sm text-muted-foreground">
          Answer the verification challenge below to confirm you are the rightful owner.
          Incorrect answers never reveal the stored private clues.
        </p>
      </div>

      {match?.found_item && (
        <Card className="bg-surface/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Matched Item Summary (Public Fields Only)</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground flex flex-wrap gap-4">
            <span>Item: <strong className="text-foreground">{match.found_item.title}</strong></span>
            <span>Category: <strong className="text-foreground">{match.found_item.category}</strong></span>
            {match.found_item.building && (
              <span>Found near: <strong className="text-foreground">{match.found_item.building}</strong></span>
            )}
          </CardContent>
        </Card>
      )}

      {feedback && (
        <Card className={feedback.status === 'approved' ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10'}>
          <CardContent className="p-4 flex items-start gap-3 text-xs">
            {feedback.status === 'approved' ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
            )}
            <div className="space-y-1">
              <p className="font-semibold text-sm">{feedback.message}</p>
              <p className="text-muted-foreground">Attempts remaining: {feedback.attemptsRemaining}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {session.status === 'approved' ? (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardContent className="p-6 text-center space-y-4">
            <ShieldCheck className="h-10 w-10 text-emerald-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-lg font-semibold">Ownership Verified</h3>
              <p className="text-xs text-muted-foreground">
                You may now propose a safe campus handover location and time.
              </p>
            </div>
            <Button asChild>
              <Link to={`/recovery?matchId=${session.match_id}`}>
                <Handshake className="h-4 w-4" />
                Proceed to Handover Coordination
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : session.status === 'manual_review' ? (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="p-6 text-center space-y-2">
            <ShieldAlert className="h-9 w-9 text-amber-400 mx-auto" />
            <h3 className="text-base font-semibold">Escalated for Campus Moderator Review</h3>
            <p className="text-xs text-muted-foreground">
              {session.escalation_reason || 'Your responses require human verification by a campus moderator.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {questions.map((q) => (
            <VerificationQuestion
              key={q.id}
              question={q}
              value={answers[q.id] ?? ''}
              onChange={(val) => setAnswers((prev) => ({ ...prev, [q.id]: val }))}
              disabled={isFinal || submitMutation.isPending}
            />
          ))}

          {submitMutation.error && (
            <ErrorState message={submitMutation.error.message} />
          )}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={
                isFinal ||
                submitMutation.isPending ||
                questions.some((q) => !(answers[q.id] || '').trim())
              }
            >
              {submitMutation.isPending ? 'Evaluating Answers...' : 'Submit Verification Answers'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
