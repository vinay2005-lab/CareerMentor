# CareerMentor 2.0 — Developer Guide

CareerMentor is a full-stack, multi-tenant, 12-stage gated career readiness platform built with React 19, TypeScript, Tailwind CSS v4, Express 4, Node.js SQLite (`node:sqlite`), WebSockets, Recharts, CodeMirror 6, and the `@google/genai` SDK.

---

## 1. Architecture Overview

CareerMentor preserves the strict **S1 → S12 gated progression** (truthful resume verification before skill-gap diagnostics, learning drills, and 5-round spoken mock interviews) while layering an evidence-driven **Career Intelligence Core**, **Adaptive Career Roadmap Engine**, **Company Preparation Matrix**, **Multi-Language Coding Sandbox**, **Mentor Coaching Hub**, **Multi-Tenant Campus Administration**, and **Production Hardening & Observability**.

### Tech Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Recharts | Multi-view public site, Candidate Dashboard, 12-stage workspace, Portfolio, Mentor Hub, Institution Console, WCAG 2.2 AA accessibility controls |
| Code Sandboxes | `@uiw/react-codemirror`, isolated Web Workers, `sql.js` Wasm, Server Multi-Language Engine | Browser JS/TS + SQLite Wasm worker AND server-side Python, JS, TS, C, C++, SQL, and honest-adapter Java judge |
| Document Parsing & Export | `pdf-parse` v2.4.5, `mammoth`, OOXML builder (`portfolioNotificationRoutes.ts`) | Server-side PDF/DOCX extraction, parser-safe `.docx` Word generation & print-to-PDF ATS export |
| Backend & Realtime | Express 4, TypeScript (`tsx`), `ws` | REST API (`/api/*`), Vite SPA middleware on port `3000`, authenticated `/ws/interview` live cues, OpenAPI `3.0.3` spec |
| Database | SQLite (`node:sqlite` `DatabaseSync` WAL mode) | Versioned schema migrations (`001`–`008` in `server/migrations.ts`) |
| AI Gateway | `@google/genai` (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-3.8-flash-lite-tts`) | Prompt-injection firewall, hybrid scoring, non-repeating turn synthesis, natural WAV speech, per-user 24h quota guard |

### Directory Structure

```text
├── server.ts                                 # HTTP + Express + Vite + /ws/interview + observability middleware
├── server/
│   ├── db.ts                                 # SQLite connection, core schema, runs ordered migrations
│   ├── migrations.ts                         # Forward schema migrations (001 through 008)
│   ├── seed.ts                               # 12 roles, 21 skills + aliases, lessons/quizzes, scenarios, prompts
│   ├── aiGateway.ts                          # Gemini SDK, AsyncLocalStorage AI quota guard, sanitizer, TTS
│   ├── gating.ts                             # 12-stage journey state progression & audit logging
│   ├── openapi.ts                            # OpenAPI 3.0.3 schema specification served at /api/openapi.json
│   ├── middleware/
│   │   ├── rateLimit.ts                      # Auth & AI endpoint rate limiters
│   │   └── observability.ts                  # X-Request-Id, latency p50/p95 histograms, JSON logs, WS counts
│   ├── services/
│   │   ├── careerIntelligence.ts             # Claims vs demonstrated proficiency, inconsistencies, explainability
│   │   ├── roadmapEngine.ts                  # Adaptive weekly study planner & post-assessment rebalancing
│   │   ├── companyIntelligence.ts            # Transparent role + JD preparation matrix & interview weights
│   │   ├── codingEngine.ts                   # Multi-language runner (Py, JS, TS, C, C++, SQL) + hidden tests
│   │   └── notificationService.ts            # Deduplicated in-app/email digest queue & category muting
│   └── routes/
│       ├── authRoutes.ts                     # Auth, HTTP-only cookie + Bearer, lockout, password reset, DPDP
│       ├── intelligenceRoutes.ts             # Career intelligence, explainability, dispute queue & resolution
│       ├── roadmapRoutes.ts                  # Dashboard overview, adaptive roadmap CRUD & company matrix
│       ├── codingRoutes.ts                   # Challenge catalog & multi-language graded submissions
│       ├── institutionRoutes.ts              # Multi-tenant institutions, depts, years, batches, invites, CSV export
│       ├── mentorRoutes.ts                   # Mentor profiles, roster briefs, 1:1 sessions, public/private notes
│       ├── portfolioNotificationRoutes.ts    # Resume version diff/restore, .docx export, portfolio & notifications
│       └── cohortTelemetryRoutes.ts          # Placement analytics (dept/readiness breakdown), question bank & AI runs
└── src/
    ├── App.tsx                               # Workspace routing (/dashboard, /portfolio, /mentor, /cohort, S1–S12)
    ├── theme.ts & index.css                  # 4 themes + high contrast, scaled text, reduced motion, skip link
    ├── components/
    │   ├── CandidateDashboardView.tsx        # Readiness overview, Intelligence matrix, Roadmap planner, Company alignment
    │   ├── PortfolioView.tsx                 # Verified skills, coding runs, GitHub disclaimer & printable portfolio
    │   ├── MentorWorkspaceView.tsx           # Mentee roster, prep briefs, 1:1 scheduling, coaching notes & disputes
    │   ├── NotificationCenterPopover.tsx     # Unread bell feed, mark-read & channel/category mute preferences
    │   ├── AccessibilityControlsModal.tsx    # Font scaling, high contrast & reduced motion settings
    │   ├── StageResumePipeline.tsx           # S3–S5 upload/editor, Keyword X-Ray, diff/restore, DOCX export & disputes
    │   ├── LiveCodingSandbox.tsx             # Dual-mode: instant browser JS/SQL worker + server multi-language judge
    │   ├── StageInterviewStudio.tsx          # S8–S9 spoken studio, speech pace (0.85x–1.25x), live CC & local vision
    │   └── CohortAnalyticsView.tsx           # Department comparison, readiness bands, CSV export & Institution Setup
```

---

## 2. Database Schema & Migrations (`001`–`008`)

`server/migrations.ts` tracks applied revisions in `schema_migrations` using transactional execution:

1. **`001_initial_baseline`**: Core identity, 12-stage journey, resumes, role-fit rubric, skill taxonomy, scenarios, interview turns, and reports.
2. **`002_auth_lockouts_and_resets`**: Failed login counters, `locked_until`, and hashed single-use password reset tokens (`password_resets`).
3. **`003_multi_tenancy_institutions`**: `institutions`, `departments`, `academic_years`, `batches`, `enrollments`, `institution_invitations`, and `institution_id` scoping on users/scenarios.
4. **`004_intelligence_explainability_and_disputes`**: `career_intelligence_skills`, `assessment_explanations`, `assessment_disputes`.
5. **`005_adaptive_roadmaps`**: `career_roadmaps`, `roadmap_activities`, `resume_versions.change_summary`.
6. **`006_coding_sandbox_submissions`**: `coding_submissions` tracking language, visible/hidden counts, execution timing, complexity hints, and quality notes.
7. **`007_mentors_and_notifications`**: `mentor_profiles`, `mentor_assignments`, `mentor_sessions`, `mentor_feedback`, `notifications`, `notification_preferences`.
8. **`008_ai_runs_user_quota`**: Adds `ai_runs.user_id` and index `idx_ai_runs_user_created` for per-user 24-hour AI rate & budget tracking.

---

## 3. Environment Setup & Scripts

```bash
npm install          # Install dependencies
npm run dev          # Express + Vite SPA server on http://localhost:3000
npm run lint         # Strict TypeScript check (tsc --noEmit)
npm test             # Run Vitest unit & integration test suites (tests/sprint1.test.ts, tests/platform2.test.ts)
npm run build        # Compile client assets into dist/
npm run start        # Run production server (NODE_ENV=production node --import tsx server.ts)
```

Key environment variables (see `docs/ENVIRONMENT_VARIABLES.md` and `.env.example`):
- `GEMINI_API_KEY` — Required for AI synthesis & neural human TTS (`server/aiGateway.ts` falls back deterministically when offline/unavailable).
- `LOG_FORMAT=json` — Enables structured single-line JSON request telemetry.
- `AI_DAILY_USER_LIMIT` (default `150`) & `AI_DAILY_COST_LIMIT_USD` (default `25`) — Daily AI usage safeguards.

---

## 4. Key CareerMentor 2.0 Subsystems

### Career Intelligence (`server/services/careerIntelligence.ts`)
- Strictly separates **Resume Claims Confidence (`0–100`)** from **Demonstrated Technical Mastery (`0–100`)** verified across coding judge passes, quiz scores, mock interview turn rubrics, mentor competency overrides, and public GitHub evidence.
- Automatically flags **Inconsistencies** (e.g., high resume claim with `0` verified assessments) and persists structured `assessment_explanations` with candidate dispute/mentor review workflows.

### Multi-Language Coding Engine (`server/services/codingEngine.ts`)
- **Active adapters**:
  - `javascript` & `typescript`: Isolated Node VM sandbox (`node:vm` context with timeout guard + TypeScript annotation stripping).
  - `python`: Subprocess `python3` runner when available in `$PATH` (`2500ms` guard).
  - `c` & `cpp`: `gcc` / `g++` temporary binary compile + execution when installed.
  - `sql`: Ephemeral in-memory `node:sqlite` (`:memory:`) with read-only statement validation.
  - `java`: Probes `javac`/`java` dynamically and returns an explicit `runtime_unavailable` payload without crashing when a JDK is absent.
- Computes visible vs hidden test passes, heuristic time/space complexity notes, and triggers Career Intelligence + Roadmap rebalancing.

### Multi-Tenant Institutions & Mentor Privacy (`institutionRoutes.ts`, `mentorRoutes.ts`)
- Institutional admins & placement officers can provision an institution tenant, create departments/academic years/batches, issue role-specific invite codes (`candidate`, `mentor`, `placement_officer`), filter enrolled students, assign mentors within their institution, and export CSVs safely (prefixing leading `=`, `+`, `-`, `@` characters with `'` to block spreadsheet formula injection).
- `POST /api/mentor/feedback` isolates private mentor notes (`is_private = 1`) from `GET /api/mentor/my-feedback`, while public competency overrides automatically resync Career Intelligence.

### Production Hardening, OpenAPI & Observability
- `GET /api/live` (process liveness), `GET /api/health`, `GET /api/ready` (SQLite check).
- `GET /api/openapi.json` serves full OpenAPI `3.0.3` specification.
- `GET /api/observability` (staff/admin RBAC) exposes rolling HTTP latency percentiles (`p50Ms`, `p95Ms`, `avgMs`), 5xx rate, active `/ws/interview` count, database counts, and AI quota usage.
- `GET /api/ai/quota` lets authenticated users inspect remaining 24-hour AI calls.









http://127.0.0.1:3000/progress