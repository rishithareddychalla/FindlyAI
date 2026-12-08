# Findly AI — Matching Evaluation Report (Phase 3)

Evaluated: 2026-12-08  
Script: [eval-matching.py](file:///d:/Flutter Projects/FindlyAI/scripts/eval-matching.py)  
Raw Metrics: [matching-evaluation-results.json](file:///d:/Flutter Projects/FindlyAI/docs/matching-evaluation-results.json)

## Dataset Design (Disjoint Dev / Val / Test Splits)
To prevent optimizing against a single small set, evaluation is split into three disjoint benchmarks:
- **Development**: 12 queries × 30 candidates (360 pairs, 18 hard negatives)
- **Validation**: 12 queries × 30 candidates (360 pairs, 18 hard negatives)
- **Held-Out Test**: 16 queries × 40 candidates (640 pairs, 24 hard negatives)

Each split exercises: multi-angle images, camera-angle vector perturbation, missing brands/buildings, color synonyms (`Navy Blue` vs `Dark Blue`), different-brand visual lookalikes, same-color different-object decoys, impossible timestamps (found before lost), and cross-campus candidates.

## Observed Held-Out Test Split Results (640 Pairs)

| Strategy | Precision@3 | Recall@3 | Precision@5 | Recall@5 | MRR | NDCG@5 | Class. Precision | Class. Recall | FPR |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `image_only` | 0.2292 | 0.6875 | 0.1375 | 0.6875 | 0.3867 | 0.4472 | 0.2857 | 0.1250 | 0.0080 |
| `text_only` | 0.2292 | 0.6875 | 0.1375 | 0.6875 | 0.4827 | 0.5178 | 0.3333 | 0.1250 | 0.0064 |
| `hybrid` (Image + Text) | 0.2292 | 0.6875 | 0.1625 | 0.8125 | 0.4687 | 0.5431 | 0.2857 | 0.1250 | 0.0080 |
| **`full_reranker` (Findly AI)** | **0.3333** | **1.0000** | **0.2000** | **1.0000** | **0.9375** | **0.9539** | **0.4211** | **1.0000** | **0.0353** |

*(With 1 relevant found item per lost query, the theoretical ceiling for Precision@3 is `0.3333` and Precision@5 is `0.2000`.)*

## Analysis & Limitations
- **Why Full Reranking Wins**: Combining cross-angle visual similarity, semantic text alignment, campus geo-distance, temporal decay, and category/brand/color contradiction penalties raises `MRR` from `0.4687` (vector hybrid alone) to `0.9375` (`Recall@3 = 1.0000`) while keeping False-Positive Rate at `3.53%` (`22 FP / 624 negatives`).
- **Why Classification Precision is 0.4211 (`16 TP, 22 FP`)**: Lookalikes sharing the same category and color with unknown brands intentionally fall into the `request_info` (`0.50–0.68`) tier rather than being silently dropped—preserving `100%` recall while delegating ownership confirmation to the **Verification Agent**.
- **Limitations of the Evaluation Dataset**:
  1. The benchmark uses synthetic normalized 32-dim embeddings with controlled Gaussian perturbation rather than a large corpus of real campus photographs across varying lighting/occlusion.
  2. Real-world OpenCLIP (512-d) and SentenceTransformer (384-d) precision/recall should be re-measured once real institutional photo datasets are collected in staging.
