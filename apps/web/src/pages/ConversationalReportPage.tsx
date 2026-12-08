import { useMutation, useQuery } from '@tanstack/react-query';
import { Bot, Send, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ErrorState } from '@/components/findly/ErrorState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import type { Campus, ItemReport } from '@/types';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export function ConversationalReportPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [reportType, setReportType] = useState<'lost' | 'found'>('lost');
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content: 'Hi! Tell me naturally what you lost or found (e.g., "I lost my navy blue Herschel backpack in Central Library with a red rocket sticker inside").',
    },
  ]);
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const [readyToSubmit, setReadyToSubmit] = useState(false);

  const { data: campusData } = useQuery({
    queryKey: ['campuses'],
    queryFn: () => api.get<{ campuses: Campus[] }>('/campuses'),
  });
  const [campusId, setCampusId] = useState(profile?.campus_id || '');

  useEffect(() => {
    if (!campusId && campusData?.campuses?.[0]?.id) {
      setCampusId(campusData.campuses[0].id);
    }
  }, [campusData, campusId]);

  const chatMutation = useMutation({
    mutationFn: (nextMessages: ChatMessage[]) =>
      api.post<{
        sessionId?: string;
        extractedFields: Record<string, unknown>;
        assistantReply: string;
        readyToSubmit: boolean;
      }>('/items/conversational', {
        sessionId,
        reportType,
        messages: nextMessages,
        currentFields: fields,
      }),
    onSuccess: (res, nextMessages) => {
      if (res.sessionId) setSessionId(res.sessionId);
      setFields(res.extractedFields);
      setReadyToSubmit(res.readyToSubmit);
      setMessages([...nextMessages, { role: 'assistant', content: res.assistantReply }]);
    },
  });

  const submitFinal = useMutation({
    mutationFn: () =>
      api.post<{ item: ItemReport }>(`/items/${reportType}`, {
        title: String(fields.title || `${reportType === 'lost' ? 'Lost' : 'Found'} ${fields.category || 'Item'}`),
        category: String(fields.category || 'Other'),
        description: String(fields.description || 'Reported via Findly AI conversational assistant.'),
        campusId,
        building: fields.building ? String(fields.building) : null,
        color: fields.color ? String(fields.color) : null,
        brand: fields.brand ? String(fields.brand) : null,
        eventDate: fields.eventDate ? String(fields.eventDate) : new Date().toISOString().slice(0, 10),
        ...(reportType === 'lost'
          ? { privateClues: fields.privateClues ? String(fields.privateClues) : null }
          : { privateObservations: fields.privateClues ? String(fields.privateClues) : null }),
      }),
    onSuccess: (res) => navigate(`/items/${res.item.id}`),
  });

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || chatMutation.isPending) return;
    const next = [...messages, { role: 'user' as const, content: input.trim() }];
    setMessages(next);
    setInput('');
    chatMutation.mutate(next);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Conversational Reporting Assistant
          </h1>
          <p className="text-sm text-muted-foreground">
            Describe your item in plain language — AI extracts structured fields and private clues automatically.
          </p>
        </div>

        <div className="flex gap-2">
          <Button variant={reportType === 'lost' ? 'default' : 'outline'} size="sm" onClick={() => setReportType('lost')}>
            Lost Item
          </Button>
          <Button variant={reportType === 'found' ? 'default' : 'outline'} size="sm" onClick={() => setReportType('found')}>
            Found Item
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 flex flex-col h-[520px]">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Bot className="h-4 w-4 text-primary" />
              Findly AI Intake Conversation
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`max-w-[85%] rounded-xl px-4 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-auto bg-primary text-primary-foreground'
                    : 'bg-surface border border-border text-foreground'
                }`}
              >
                {m.content}
              </div>
            ))}
          </CardContent>
          <form onSubmit={handleSend} className="p-3 border-t border-border flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Describe item, color, building, and private clue..."
              disabled={chatMutation.isPending}
            />
            <Button type="submit" disabled={chatMutation.isPending || !input.trim()}>
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-sm">Live Extracted Report Fields</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {chatMutation.error && <ErrorState message={chatMutation.error.message} />}
            {submitFinal.error && <ErrorState message={submitFinal.error.message} />}

            <div className="space-y-2 rounded-lg bg-surface/60 border border-border p-3">
              {Object.keys(fields).length === 0 ? (
                <p className="text-muted-foreground">Start chatting on the left to populate fields...</p>
              ) : (
                Object.entries(fields).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <span className="text-muted-foreground capitalize">{k}:</span>
                    <span className="font-medium text-right">{v ? String(v) : '—'}</span>
                  </div>
                ))
              )}
            </div>

            {campusData?.campuses?.length ? (
              <div>
                <label className="text-xs font-medium mb-1 block">Campus</label>
                <select
                  value={campusId}
                  onChange={(e) => setCampusId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-input bg-surface/60 px-3 text-xs"
                >
                  {campusData.campuses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="pt-2 flex items-center justify-between gap-2">
              <Badge variant={readyToSubmit ? 'success' : 'outline'}>
                {readyToSubmit ? 'Ready to Submit' : 'Gathering Details'}
              </Badge>
              <Button
                disabled={!campusId || !fields.description || submitFinal.isPending}
                onClick={() => submitFinal.mutate()}
              >
                {submitFinal.isPending ? 'Submitting...' : `Submit ${reportType === 'lost' ? 'Lost' : 'Found'} Report`}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
