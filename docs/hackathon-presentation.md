# Findly AI — Hackathon Presentation Outline

1. **The Problem**: Campuses process thousands of lost items annually through fragmented spreadsheets, WhatsApp groups, and unverified claim emails—leading to low recovery rates and high fraud/false-claim risk.
2. **The Solution — Findly AI**: An autonomous, multi-tenant lost-and-found intelligence network that connects finders and owners using multimodal AI while keeping private ownership clues strictly encrypted.
3. **Innovation**:
   - Multimodal matching combining **OpenCLIP** visual embeddings, **Sentence Transformers**, **pgvector**, and spatio-temporal compatibility.
   - True **LangGraph** multi-agent orchestration (Supervisor + 5 specialist agents) with full execution timeline observability.
   - Zero-leakage **Verification Agent**: generates dynamic challenges from encrypted clues without exposing answers or allowing AI to unilaterally award ownership.
4. **Live Demo Flow**:
   - Report lost **Navy Blue Herschel Backpack** (Central Library) with private clue: *"Red rocket sticker inside front pocket"*.
   - Report found **Dark Blue Backpack** near Library Entrance.
   - Inspect **Agent Activity Timeline** & **Match Investigation** (explainable 89% score + rejection of Crimson JanSport decoy).
   - Fail verification once with wrong answer -> succeed with correct clue -> coordinate safe campus handover at **Central Library Security Desk** -> close case.
5. **Impact**: Faster campus recoveries, zero exposure of personal details, institution-wide analytics, and ready-to-deploy multi-campus isolation.
