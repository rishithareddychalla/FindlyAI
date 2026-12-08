import { ShieldCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import type { VerificationQuestion as VerificationQuestionType } from '@/types';

interface VerificationQuestionProps {
  question: VerificationQuestionType;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function VerificationQuestion({ question, value, onChange, disabled }: VerificationQuestionProps) {
  return (
    <Card className="border-border/80">
      <CardContent className="p-5 space-y-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Security Question {question.question_order}
            </p>
            <p className="text-sm font-medium text-foreground">{question.question_text}</p>
          </div>
        </div>
        <Textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder="Provide specific identifying details known only to the owner..."
          rows={3}
        />
      </CardContent>
    </Card>
  );
}
