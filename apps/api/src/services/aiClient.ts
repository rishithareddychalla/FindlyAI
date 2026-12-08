import { env } from '../config/env.js';

export interface AiServiceResult<T> {
  ok: boolean;
  data?: T;
  unavailable?: boolean;
  error?: string;
}

async function postToAiEngine<T>(path: string, body: unknown, timeoutMs = 35_000): Promise<AiServiceResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (env.AI_SERVICE_SECRET) {
      headers['x-ai-secret'] = env.AI_SERVICE_SECRET;
    }

    const res = await fetch(`${env.AI_SERVICE_URL}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        error: `AI engine returned HTTP ${res.status}: ${text}`,
      };
    }

    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch (err) {
    clearTimeout(timer);
    const message = err instanceof Error ? err.message : 'AI service unreachable';
    return {
      ok: false,
      unavailable: true,
      error: message,
    };
  }
}

export const aiClient = {
  processReport(payload: {
    item_id: string;
    institution_id: string;
    campus_id: string;
    type: 'lost' | 'found';
    title: string;
    category: string;
    description: string;
    color?: string | null;
    brand?: string | null;
    model?: string | null;
    distinguishing_features?: string | null;
    building?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    event_timestamp?: string | null;
    image_urls: Array<{ image_id: string; url: string }>;
    idempotency_key: string;
  }) {
    return postToAiEngine<{
      run_id: string;
      status: string;
      is_simulated: boolean;
      matches_created: number;
      vision_status: string;
    }>('/api/v1/pipeline/process-report', payload, process.env.VERCEL ? 26_000 : 45_000);
  },

  generateVerificationQuestions(payload: {
    session_id: string;
    match_id: string;
    institution_id: string;
    item_title: string;
    category: string;
    private_clues: string;
  }) {
    return postToAiEngine<{
      questions: Array<{
        question_order: number;
        question_text: string;
        clue_category: string;
        expected_answer: string;
        keywords: string[];
      }>;
      is_simulated: boolean;
    }>('/api/v1/verification/generate-questions', payload, 25_000);
  },

  evaluateVerificationAnswers(payload: {
    session_id: string;
    questions_and_answers: Array<{
      question_id: string;
      question_text: string;
      expected_answer: string;
      keywords: string[];
      submitted_answer: string;
    }>;
  }) {
    return postToAiEngine<{
      decision: 'approved' | 'rejected' | 'manual_review';
      overall_score: number;
      suspicious: boolean;
      escalation_reason?: string | null;
      evaluations: Array<{
        question_id: string;
        similarity_score: number;
        is_match: boolean;
        notes: string;
      }>;
      is_simulated: boolean;
    }>('/api/v1/verification/evaluate-answers', payload, 25_000);
  },

  searchByImage(payload: {
    institution_id: string;
    target_type: 'lost' | 'found';
    image_base64: string;
    query_hint?: string;
    limit?: number;
  }) {
    return postToAiEngine<{
      vision_analysis: Record<string, unknown>;
      embedding_generated: boolean;
      text_embedding_status: string;
      results: Array<{
        item_id: string;
        title?: string;
        category?: string;
        building?: string;
        overall_score: number;
        visual_score?: number | null;
        description_score?: number | null;
        explanation: string;
      }>;
    }>('/api/v1/vision/search-by-image', payload, 35_000);
  },

  conversationalExtract(payload: {
    report_type: 'lost' | 'found';
    messages: Array<{ role: string; content: string }>;
    current_fields: Record<string, unknown>;
  }) {
    return postToAiEngine<{
      extracted_fields: Record<string, unknown>;
      assistant_reply: string;
      ready_to_submit: boolean;
      is_simulated: boolean;
    }>('/api/v1/conversational/extract', payload, 25_000);
  },
};
