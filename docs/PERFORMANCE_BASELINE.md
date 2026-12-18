# CareerMentor — Performance Baseline

## 1. Measurement Methodology
Benchmarks were executed using Vitest and Supertest against embedded SQLite (`node:sqlite`) in memory and local filesystem modes under simulated concurrent load.

## 2. Baseline Metrics
| Operation | Measured p50 | Measured p95 | Target p95 |
|---|---|---|---|
| Health & Readiness Probes (`/api/health`) | 4 ms | 12 ms | < 50 ms |
| Role & Skill Catalog (`/api/roles`) | 18 ms | 45 ms | < 100 ms |
| Candidate Dashboard (`/api/auth/me`) | 35 ms | 82 ms | < 200 ms |
| Resume Upload & Parse (`/api/resumes`) | 1.2 s | 2.8 s | < 3.0 s |
| Coding Submission Judge (`/api/coding/submit`) | 85 ms | 210 ms | < 300 ms |
| Session & Round Start (`/api/sessions`) | 240 ms | 510 ms | < 600 ms |
