import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ActivityTimeline } from '../ActivityTimeline';
import { ConfidenceIndicator } from '../ConfidenceIndicator';
import { MatchCard } from '../MatchCard';
import { VerificationQuestion } from '../VerificationQuestion';

describe('Findly UI Components', () => {
  it('renders ConfidenceIndicator with formatted score', () => {
    render(<ConfidenceIndicator score={0.87} label="Visual Similarity" />);
    expect(screen.getByText('Visual Similarity')).toBeInTheDocument();
    expect(screen.getByText('87%')).toBeInTheDocument();
  });

  it('renders ConfidenceIndicator N/A when score is unavailable', () => {
    render(<ConfidenceIndicator score={null} label="Visual Similarity" />);
    expect(screen.getByText('N/A')).toBeInTheDocument();
  });

  it('renders MatchCard distinguishing candidate status from verified recovery', () => {
    render(
      <MemoryRouter>
        <MatchCard
          match={{
            id: 'm1',
            institution_id: 'i1',
            lost_item_id: 'l1',
            found_item_id: 'f1',
            status: 'candidate',
            overall_score: 0.84,
            visual_score: 0.91,
            description_score: 0.82,
            location_score: 0.8,
            time_score: 0.75,
            recommendation: 'investigate',
            missing_signals: [],
            created_at: new Date().toISOString(),
            lost_item: { title: 'Navy Backpack' },
            found_item: { title: 'Dark Blue Backpack' },
          }}
        />
      </MemoryRouter>
    );
    expect(screen.getByText(/Navy Backpack/)).toBeInTheDocument();
    expect(screen.getByText('84%')).toBeInTheDocument();
    expect(screen.getByText(/Investigate Match/)).toBeInTheDocument();
  });

  it('renders ActivityTimeline with agent execution logs', () => {
    render(
      <ActivityTimeline
        runs={[
          {
            id: 'r1',
            workflow_type: 'report_investigation',
            current_node: 'finalize',
            status: 'completed',
            retry_count: 0,
            is_simulated: false,
            started_at: new Date().toISOString(),
            agent_events: [
              {
                id: 'e1',
                agent_run_id: 'r1',
                agent_name: 'Vision Intelligence Agent',
                task_name: 'analyze_image',
                status: 'completed',
                started_at: new Date().toISOString(),
                duration_ms: 420,
                output_summary: { detected_object: 'navy backpack' },
              },
            ],
          },
        ]}
      />
    );
    expect(screen.getByText('Vision Intelligence Agent')).toBeInTheDocument();
    expect(screen.getByText('420ms')).toBeInTheDocument();
  });

  it('renders VerificationQuestion without leaking answers', () => {
    render(
      <VerificationQuestion
        question={{ id: 'q1', question_order: 1, question_text: 'What sticker is inside the front pocket?' }}
        value=""
        onChange={() => {}}
      />
    );
    expect(screen.getByText('Security Question 1')).toBeInTheDocument();
    expect(screen.getByText('What sticker is inside the front pocket?')).toBeInTheDocument();
  });
});
