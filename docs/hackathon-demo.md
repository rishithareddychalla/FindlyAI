# Findly AI — Hackathon Live Demonstration Guide

## Seeded Demo Accounts (`supabase/seed.sql`)
1. **Claimant (Student)**: `alex.claimant@horizontech.edu` (Alex Rivera)
2. **Finder**: `maya.finder@horizontech.edu` (Maya Lin)
3. **Campus Moderator**: `moderator@horizontech.edu` (Jordan Patel)
4. **Institution Admin**: `admin@horizontech.edu` (Dr. Priya Nair)

*(Create matching passwords via Supabase Auth Dashboard or sign up with `@horizontech.edu` / invite code `HORIZON2026`.)*

## Pre-Demo Reset & Preflight
```bash
# Reset demo match, verification, and recovery state
npm run demo:reset

# Verify API + AI engine + matching preflight
node scripts/demo-walkthrough.mjs
```

## 10-Step Live Demonstration Sequence
1. **User A Reports Lost Item**: Sign in as Alex Rivera -> **Report Lost** (or **AI Chat Report** `/report/chat`). Submit *"Navy Blue Herschel Classic Backpack"* in **Central Library** with photo and private clue: `"Small red rocket sticker inside the front pocket"`.
2. **User B Reports Found Item**: Sign in as Maya Lin -> **Report Found**. Submit *"Dark Blue Backpack Found Near Library Entrance"* with photo.
3. **AI Analyzes Photographs**: Open Item Detail -> inspect **Vision Intelligence Extraction** (Gemini Vision attributes + OpenCLIP 512-d vector status; labelled `Demo Mode` if `DEMO_MODE=true` without `GEMINI_API_KEY`).
4. **System Finds Candidate Matches**: Navigate to **Matches** (`/matches`). Show the 89%+ match between Navy Blue and Dark Blue backpacks, and note the Crimson Red JanSport decoy is rejected.
5. **Live AI Investigation Room**: Open `/matches/:id` to view the LangGraph **Supervisor + 5 Specialist Agents** timeline streaming live events.
6. **Evidence & Contradiction Analysis**: Inspect individual Visual, Semantic, Location, and Temporal scores plus Positive, Contradictory, and Unavailable evidence panels.
7. **Private Ownership Verification**: Click **Start Ownership Verification** as Alex. Submit an incorrect answer first (rejected, 2 attempts left, no answer leaked), then submit `"Red rocket sticker inside front pocket"` (approved!).
8. **Coordinate Recovery**: Propose a handover at **Central Library Security Desk** (`/recovery`) and confirm as Maya.
9. **One-Time QR Code Handover**: Alex clicks **Generate One-Time QR** (`FINDLY-QR-...`). Maya enters/scans the token and clicks **Verify & Complete Handover** -> case closes (`recovered`), replay attempt fails cleanly.
10. **Analytics Update**: Sign in as Admin -> open **Admin Console** (`/admin`) to view updated recovery rate, **Lost-Item Hotspot Buildings**, hourly incident trend, and agent execution latency.

## Error Recovery & Fallback Behavior
- **If `GEMINI_API_KEY` is unavailable or rate-limited**: Set `DEMO_MODE=true` in `.env` and restart `ai-engine`. The UI displays an explicit `Demo Mode` badge on fallback attribute extractions while OpenCLIP + Sentence Transformers continue generating real vector embeddings.
- **If `ai-engine` is temporarily unreachable**: Reports are still persisted in PostgreSQL (`ai_analysis_status = 'ai_service_unavailable'`). Click **Re-run Agents** inside the Investigation Room once restored.
