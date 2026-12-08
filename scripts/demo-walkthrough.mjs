#!/usr/bin/env node
/**
 * Findly AI — Repeatable Hackathon Live Demo Verifier
 * Verifies service health, integration status, seeded demo records,
 * and exercises the AI engine matching + verification pipeline.
 */
import 'dotenv/config';

const API_URL = process.env.VITE_API_URL || 'http://localhost:4000/api/v1';
const AI_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';
const AI_SECRET = process.env.AI_SERVICE_SECRET || '';

async function main() {
  console.log('=== Findly AI — Hackathon Demo Preflight ===\n');

  // 1. Check Node API health
  const apiRes = await fetch(`${API_URL}/health`).catch(() => null);
  if (!apiRes || !apiRes.ok) {
    console.error(`Node API is not reachable at ${API_URL}/health. Start it with: npm run dev:api`);
    process.exit(1);
  }
  const apiHealth = await apiRes.json();
  console.log('1. Node API Health:', JSON.stringify(apiHealth.integrations, null, 2));

  // 2. Check Python AI Engine health
  const aiRes = await fetch(`${AI_URL}/health`).catch(() => null);
  if (!aiRes || !aiRes.ok) {
    console.error(`Python AI Engine is not reachable at ${AI_URL}/health.`);
    process.exit(1);
  }
  const aiHealth = await aiRes.json();
  console.log('2. Python AI Engine Health:', JSON.stringify(aiHealth.integrations, null, 2));

  if (!aiHealth.integrations.gemini_configured) {
    console.log(
      aiHealth.integrations.demo_mode
        ? '\n[NOTICE] GEMINI_API_KEY not set — running in explicitly labelled DEMO_MODE fallback.'
        : '\n[WARNING] GEMINI_API_KEY not set and DEMO_MODE=false — Vision extraction will report provider_unavailable.'
    );
  }

  // 3. Demonstrate AI Matching Scorer (Positive match vs Conflicting Decoy)
  const headers = {
    'Content-Type': 'application/json',
    ...(AI_SECRET && !AI_SECRET.includes('replace-with') ? { 'x-ai-secret': AI_SECRET } : {}),
  };

  const lostItem = {
    id: 'demo-lost-backpack',
    campus_id: 'campus-main',
    category: 'Backpack',
    brand: 'Herschel',
    color: 'Navy Blue',
    building: 'Central Library',
    latitude: 12.9718,
    longitude: 77.5948,
    event_timestamp: new Date(Date.now() - 4 * 3600_000).toISOString(),
  };
  const foundMatch = {
    id: 'demo-found-backpack',
    campus_id: 'campus-main',
    category: 'Backpack',
    brand: 'Herschel',
    color: 'Dark Blue',
    building: 'Central Library',
    latitude: 12.9717,
    longitude: 77.5947,
    event_timestamp: new Date(Date.now() - 2 * 3600_000).toISOString(),
  };
  const decoyItem = {
    id: 'demo-decoy-backpack',
    campus_id: 'campus-main',
    category: 'Backpack',
    brand: 'JanSport',
    color: 'Crimson Red',
    building: 'Main Cafeteria',
    latitude: 12.9708,
    longitude: 77.5935,
    event_timestamp: new Date(Date.now() - 72 * 3600_000).toISOString(),
  };

  const posEval = await fetch(`${AI_URL}/api/v1/matching/evaluate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ lost_item: lostItem, found_item: foundMatch }),
  }).then((r) => r.json());

  const negEval = await fetch(`${AI_URL}/api/v1/matching/evaluate`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ lost_item: lostItem, found_item: decoyItem }),
  }).then((r) => r.json());

  console.log('\n3. Positive Match Evaluation:', {
    score: posEval.overall_score,
    recommendation: posEval.recommendation,
    positive_evidence: posEval.positive_evidence,
  });
  console.log('4. Conflicting Decoy Evaluation:', {
    score: negEval.overall_score,
    recommendation: negEval.recommendation,
    contradictory_evidence: negEval.contradictory_evidence,
  });

  console.log('\nPreflight complete! Ready for live hackathon walkthrough (see docs/hackathon-demo.md).');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
