# CareerMentor — Phase Zero Production Audit & Engineering Gap Report

**Audit Date:** 2026-12-10  
**Scope:** Complete full-stack inspection of the existing CareerMentor repository (`server.ts`, `server/*`, `src/*`, configuration, schema, security posture, AI pipeline, coding sandbox, accessibility, and operational readiness) prior to CareerMentor 2.0 Sprint execution.  
**Rule Followed:** Pure inspection and architecture verification; zero application source code modifications were made during Phase Zero.

---

## 1. Current Architecture

CareerMentor is currently structured as a **single-process full-stack Node.js + Vite React application** serving both the REST/WebSocket backend and the SPA frontend from port `3000`:

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Browser SPA (React 19 + TypeScript + Tailwind CSS v4 + CodeMirror + Wasm)│
│  ├─ Public Pages: /, /how-it-works, /roles, /auth                        │
│  ├─ Gated 12-Stage Workspace (S1..S12) via custom history state          │
│  ├─ On-Device Canvas Gaze/Lighting Monitor + Web Speech API Dictation    │
│  ├─ Browser Sandbox: JS Blob Web Worker + sql.js (Main-Thread Wasm)      │
│  └─ Global Views: /cohort Analytics Drawer, System Telemetry Drawer      │
└───────────────────────────────┬──────────────────────┬───────────────────┘
                                │ HTTP JSON / Bearer   │ WS (/ws/interview)
                                ▼                      ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Express + Node HTTP + ws Server (server.ts -> port 3000)                 │
│  ├─ Vite Middleware (dev) / Static dist/ serving (prod)                  │
│  ├─ Monolithic Router (server/routes.ts — 3,797 lines)                   │
│  ├─ Monolithic AI Gateway (server/aiGateway.ts — 2,242 lines)            │
│  ├─ Gate Enforcement (server/gating.ts)                                  │
│  ├─ Seed Loader (server/seed.ts — 12 roles, 30+ skills, lessons, cases)  │
│  └─ Synchronous SQLite DB (node:sqlite DatabaseSync -> data/careermentor)│
└───────────────────────────────┬──────────────────────┬───────────────────┘
                                │ HTTPS                │ HTTPS
                                ▼                      ▼
                    Gemini API (@google/genai)    Public GitHub REST API
```

### Runtime Characteristics
- **Framework Stack:** React 19, Vite 6, Express 4, `ws`, TypeScript (`tsx` in dev, `vite build` for frontend).
- **Database:** Embedded synchronous SQLite (`node:sqlite` `DatabaseSync`) stored locally at `data/careermentor.db` with `WAL` journal mode and `FOREIGN KEYS = ON`.
- **State & Auth Transport:** In-memory client Bearer token (`let authToken` in `src/api.ts`) mapped to `user_sessions` rows in SQLite; cleared completely on page reload.
- **Routing:** Client-side `window.history.pushState` mapping `StageId` (`S1`–`S12`) and `/cohort` inside `src/App.tsx` (no formal router library or API versioning).

---

## 2. Existing Modules & Responsibilities

| Module Path | Size | Primary Responsibilities |
| :--- | :--- | :--- |
| `server.ts` | 65 lines | Boots Express app, registers `/api` routes, mounts `WebSocketServer` at `/ws/interview`, embeds Vite middleware in dev or serves `dist/` in prod, calls `initSchema()` and `seedDatabase()` at startup. |
| `server/db.ts` | 485 lines | Opens SQLite DB (`data/careermentor.db`), creates 30+ tables, runs inline schema-alteration patches, drops obsolete tables at boot. |
| `server/seed.ts` | 1,375 lines | Seeds 12 roles, domain skills, aliases, industry demand signals, micro-lessons, quizzes, interview scenario bank, and `prompt_versions`. |
| `server/gating.ts` | 210 lines | Computes and persists the 12-stage journey lock/unlock state (`journey_progress`) enforcing S1 consent → S2 profile → S3–S5 resume gate (`>=70`, 0 open blockers, attestation) → S6–S12 progression. |
| `server/aiGateway.ts` | 2,242 lines | Gemini client wrapper (`gemini-2.5-flash` + `gemini-2.5-pro` fallback + `gemini-2.5-flash-preview-tts` audio), prompt-injection filter (`[FILTERED_DIRECTIVE]`), deterministic heuristic fallbacks for resume parsing, scoring, STAR bullet rewriting, dynamic question generation, answer rubric evaluation, and report synthesis, plus `ai_runs` logging. |
| `server/routes.ts` | 3,797 lines | Houses **all** API routes: auth, account delete, profile, GitHub verification, file/text resume upload & parsing (`pdf-parse`, `mammoth`), rubric scoring, STAR bullet polisher, guided wizard, gate check, skill gaps, lessons/quizzes, scenario bank CSV/JSON import, 5-round interview engine, neural TTS, post-interview reports/plans, S12 progress, cohort analytics, and live telemetry. |
| `src/App.tsx` | 395 lines | Top-level SPA router, theme persistence, journey state refresh, stage/cohort/telemetry drawer orchestration. |
| `src/theme.ts` & `src/index.css` | 60 + 206 lines | Multi-theme switcher (`forest` "Forest Ledger" default, `civic`, `indigo`, `copper`, `slate`) implemented via `data-theme` CSS variable/utility overrides. |
| `src/components/StageAuthConsent.tsx` | 260 lines | Account registration/login + S1 privacy consent toggles + guest/quick demo entry. |
| `src/components/StageProfileTarget.tsx` | 328 lines | S2 academic profile, 12 target roles, company tier (`service`/`product`/`core`), target company/JD input. |
| `src/components/StageResumePipeline.tsx` | 1,493 lines | S3–S5 upload/paste, sample weak ECE loader, editable structured parser, Magic Bullet Polish, Guided Wizard, GitHub Proof-of-Work card, 100-pt Role-Fit Score breakdown, Keyword X-Ray, S5 gate check, and Printable ATS Export modal. |
| `src/components/StageSkillGapsAndLearning.tsx` | 370 lines | S6 skill-gap table (`gap = importance × (expected − current)`) and S7 micro-lessons + diagnostic MCQ quizzes. |
| `src/components/StageInterviewStudio.tsx` | 1,612 lines | S8 setup + dataset importer, S9 live 5-round studio with Gemini Neural TTS (`Zephyr`, `Kore`, `Puck`, `Charon`), Web Speech API mic dictation, local canvas gaze/posture telemetry, WebSocket delivery cues, inline Coding/SQL sandbox, and completed turn scores. |
| `src/components/LiveCodingSandbox.tsx` | 817 lines | CodeMirror 6 editor with client-side JS Blob Worker (2s timeout) and browser `sql.js` Wasm SQLite query runner; dynamically generates role-relevant coding/SQL unit tests. |
| `src/components/StageReportsAndLoop.tsx` | 489 lines | S10 hiring readiness verdict, mistake log, S11 7/14-day recovery drills, and S12 Recharts before-vs-after improvement chart. |
| `src/components/CohortAnalyticsView.tsx` | 275 lines | Global read-only cohort readiness dashboard (S5 pass rate, before/after bar chart, top 5 missing skills). |
| `src/components/SystemTelemetryDrawer.tsx` | 219 lines | Slide-over inspector showing `ai_runs` latency, cost, SHA-256 input hashes, fallback rate, and `audit_logs` sanitization events. |

---

## 3. Implemented vs. Partially Implemented Features

| Feature Area | Status | Reality Check in Codebase |
| :--- | :--- | :--- |
| **12-Stage Gated Coaching Flow (S1–S12)** | **Implemented** | Core state machine in `server/gating.ts` enforces deterministic progression across all 12 stages. |
| **Resume Parsing, Rubric Scoring & STAR Polish (S3–S5)** | **Implemented (needs hardening)** | PDF/DOCX/TXT upload, Gemini + deterministic hybrid parser/scorer, Keyword X-Ray, Guided Wizard, and Magic Bullet Polish work reliably. |
| **GitHub Proof-of-Work Verification** | **Implemented (needs quota/SSRF polish)** | Queries `api.github.com` for repo existence, fork status, commit samples, and languages; syncs badge & skill evidence into `user_skill_gaps`. |
| **Skill-Gap Map & Learning Sprint (S6–S7)** | **Implemented** | Computes role gaps and updates levels from quiz mastery; lacks adaptive re-routing on repeated failure (Feature 2). |
| **5-Round Conversational Mock Interview & TTS (S8–S9)** | **Implemented (fairness & speed issues)** | Sub-2s session creation & round start; Neural TTS (`Zephyr`/`Kore`/`Puck`/`Charon`) + browser fallback; however, camera cues bias competency scores and lack accessibility controls. |
| **Live Coding Sandbox** | **Partially Implemented** | Supports JS + client-side SQLite (`sql.js`) for predefined challenges, **fails on TypeScript type syntax**, executes SQL on main thread without timeout, and **lacks Python, Java, C, C++, isolated server execution, and hidden tests** (Feature 3). |
| **Placement Officer / Cohort Analytics** | **Partially Implemented** | Displays global aggregate SQL queries (`CohortAnalyticsView.tsx`) with **no authentication, no RBAC, no multi-tenant institutions/departments/batches, and no student drilldowns or CSV export** (Feature 6). |
| **Centralized AI Gateway & Telemetry** | **Partially Implemented** | Prompt injection filtering and model retry exist, but token cost is fabricated (`latencyMs * 0.0002`), fallback model names are misreported in `ai_runs`, and prompt/rubric versions aren't bound to saved evaluations (Feature 11). |
| **Unified Candidate Competency Profile & Dashboard** | **Missing** | No persistent unified competency graph (`career_intelligence`), nor a Forest Ledger Candidate Home Dashboard unifying Readiness Index, Roadmaps, Interview History, and Resumes (Features 1 & 13). |
| **Adaptive Career Roadmap** | **Missing** | S11 is a static 7/14-day recovery checklist generated at report time—no milestone prerequisites, live difficulty adaptation, or timeline adjustment (Feature 2). |
| **Company & Job Intelligence** | **Missing** | Profile collects free-text `target_company_name`/`target_job_description` with no structured company library, custom rubric versioning, or curated question templates (Feature 4). |
| **Human Mentor Collaboration** | **Missing** | Zero `mentor` role, coach assignments, rubric overrides, review notes, or scheduling workflows (Feature 7). |
| **Resume Version Control & Career Portfolio** | **Partially Implemented** | Versions exist sequentially (`resume_versions`), but there is no side-by-side visual diff, version comparison, target-role tagging, or shareable portfolio links (Feature 8). |
| **Accessibility & Ethical Fairness (WCAG 2.2 AA)** | **Partially Implemented / Deficient** | Text fallback exists, but `aiGateway.ts:1826` factors camera eye-contact/facial cues into competency `composure` scores; no high-contrast toggle, font scaling, TTS speed slider, or ARIA-compliant focus-trapped modals (Feature 9). |
| **Notification Center & Async Queue** | **Missing** | Zero persisted notifications, email dispatch, async job workers, or user notification preferences (Feature 12). |

---

## 4. Broken Functionality & Verified Bugs

1. **TypeScript Syntax Crashes Live Coding Sandbox (`src/components/LiveCodingSandbox.tsx:419-420`):**  
   CodeMirror configures `javascript({ typescript: true })`, and a code comment states *"Strip common TypeScript parameter/return annotations"*, yet the Blob Web Worker passes raw `code` directly to `new Function(...)` with zero TypeScript stripping. Writing valid TypeScript (`function solve(nums: number[]): number`) throws a `SyntaxError` during evaluation.
2. **Main-Thread SQL Wasm Tab Freeze Risk (`src/components/LiveCodingSandbox.tsx:557-561`):**  
   `sql.js` runs directly on the browser UI thread with only a regex pre-check (`!/^(select|with)\b/i`). Any `WITH RECURSIVE` or heavy Cartesian join hangs the entire application tab indefinitely without a Web Worker timeout guard.
3. **False-Positive Skill Matching on Short Tokens (`server/routes.ts:210, 381`):**  
   `recomputeUserSkillGaps` uses raw `.includes(al)` substring matching instead of word-boundary regexes (`textMentionsToken` in `aiGateway.ts`). Short skill aliases like `'c'`, `'r'`, or `'go'` falsely match inside common words (`"architecture"`, `"score"`, `"good"`), inflating skill-gap scores.
4. **Inaccurate `ai_runs` Model & Cost Logging (`server/aiGateway.ts:213, 615, 1379, 1994`):**  
   `recordAiRun` calculates estimated cost heuristically from latency (`latencyMs * 0.0002`) rather than Gemini `usageMetadata` token counts, and hardcodes `MODEL_NAME` (`gemini-2.5-flash`) even when `generateContentWithRetry` fell back to `gemini-2.5-pro`.
5. **Health Check Does Not Verify Database (`server/routes.ts:583`):**  
   `GET /api/health` returns `{ ok: true }` unconditionally without executing a DB query (`SELECT 1`), masking SQLite lock or file-corruption failures behind a false healthy response.
6. **Ephemereal Auth State Breaks Page Reloads (`src/api.ts`):**  
   Storing the Bearer token exclusively in a module-level variable (`let authToken`) logs every user out whenever the browser refreshes or opens a link directly (`/reports`, `/interview`).

---

## 5. Security Vulnerabilities (Critical & High)

| ID | Severity | Vulnerability | Exact Location | Impact |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **P0 Critical** | **Unauthenticated Institutional Cohort Endpoint** | `server/routes.ts:3540` (`GET /api/cohort/analytics`) | Zero `requireAuth`, zero RBAC, zero tenant scoping. Any unauthenticated internet caller can query global candidate counts, S5 pass rates, and skill gaps. |
| **SEC-02** | **P0 Critical** | **Unauthenticated System Telemetry & Audit Logs** | `server/routes.ts:3722` (`GET /api/telemetry`) | Exposes internal `ai_runs`, latencies, costs, SHA-256 input hashes, and `audit_logs` events publicly without authentication or admin privileges. |
| **SEC-03** | **P0 Critical** | **Cross-Tenant Global Scenario Bank Poisoning** | `server/routes.ts:751, 774` (`GET/POST /api/question-bank*`) | `GET` is unauthenticated; `POST /import` lets *any* candidate inject up to 200 rows into the global `scenarios` table with no `user_id`/`institution_id` isolation, poisoning interview prompts for all users. |
| **SEC-04** | **P0 Critical** | **Unauthenticated WebSocket Endpoint** | `server.ts:27` (`/ws/interview`) | `WebSocketServer` accepts connections with zero Bearer/cookie verification, zero origin validation, and zero session ownership verification. |
| **SEC-05** | **P0 Critical** | **Incomplete Data Erasure & Missing Data Export (DPDP Compliance)** | `server/routes.ts:712` (`DELETE /api/account`) | Soft-deletes `users.deleted_at` and wipes `user_sessions`, leaving candidate PII (`email`, `name`), full resume text, transcripts, sandbox code, and GitHub profile intact on disk. No `GET /api/account/export` portability endpoint exists. |
| **SEC-06** | **P0 Critical** | **Camera/Facial Biometric Bias in Competency Scoring** | `server/aiGateway.ts:1826`, `server/routes.ts:2669-2675` | Camera gaze and facial engagement cues are forwarded to Gemini with explicit instructions to compute `composure`, directly impacting `overall_score` and hiring readiness—creating discriminatory bias and compliance exposure. |
| **SEC-07** | **P1 High** | **Weak Authentication & Session Lifecycle** | `server/routes.ts:588-720` | 6-character password minimum, `email_verified` defaults to `1` without verification, no password reset flow, no brute-force lockout, no HTTP-only `Secure; SameSite=Lax` cookie, no MFA for admin/placement/mentor accounts. |
| **SEC-08** | **P1 High** | **Zero Rate Limiting & Missing Security Headers** | `server.ts`, `server/routes.ts` | No `express-rate-limit` on `/api/auth/*` or expensive Gemini routes (`/resumes`, `/score`, `/polish-item`, `/interview/speak`); no `helmet` CSP/HSTS/nosniff headers; no structured CORS allowlist. |
| **SEC-09** | **P1 High** | **Unvalidated Upload Magic Bytes & Raw 500 Error Leaks** | `server/routes.ts:44-48, 1381-1402` | PDF/DOCX uploads rely solely on client-supplied filename/MIME without magic-byte verification (`%PDF-`, `PK\x03\x04`). `sendRouteError` leaks raw SQLite/internal exception messages on `500` responses. |

---

## 6. Database Design Issues (`server/db.ts`)

1. **No Formal Migration Engine:**  
   `initSchema()` performs ad-hoc `try { ALTER TABLE ... } catch {}` patches and destructive startup `PRAGMA foreign_keys = OFF; DROP TABLE IF EXISTS ...` statements instead of a transactional `schema_migrations` version table with repeatable up/down migrations.
2. **Missing Secondary Indexes Across Hot Paths:**  
   Only primary keys (and `user_sessions.token`) are indexed. Sequential full-table scans occur on:
   - `user_sessions(user_id, expires_at)`
   - `resumes(user_id)` and `resume_versions(resume_id, version_no)`
   - `role_fit_reports(version_id)` and `resume_issues(report_id, status)`
   - `user_skill_gaps(user_id, role_id)` and `skill_gap_snapshots(user_id, role_id, captured_at)`
   - `interview_sessions(user_id, created_at)`, `interview_rounds(session_id)`, `turns(round_id)`, `turn_scores(turn_id)`
   - `audit_logs(at, entity_id)` and `ai_runs(created_at, user_id)`
3. **Missing Multi-Tenancy & RBAC Entities:**  
   `users` lacks `role` (`candidate`, `placement_officer`, `mentor`, `institution_admin`, `super_admin`), `institution_id`, `mfa_enabled`, `failed_login_attempts`, and `locked_until`. There are no `institutions`, `departments`, `cohorts`, `mentor_assignments`, `notifications`, `disputes`, or `coding_submissions` tables.
4. **Missing Explainability & Audit Columns on Scores:**  
   `role_fit_reports`, `turn_scores`, and `reports` do not persist `prompt_version_id`, `rubric_version`, `model_used`, `confidence_score`, or `override_reason`.
5. **Single-Process SQLite Scalability Boundary:**  
   Synchronous `DatabaseSync` blocks the Node event loop under heavy concurrent writes and cannot scale across multiple stateless application containers without migrating to PostgreSQL (or isolating DB workers for single-node deployments).

---

## 7. Performance Bottlenecks

1. **Synchronous Event-Loop Blocking (`node:sqlite` + CPU Parsing):**  
   `pdf-parse` and large synchronous SQLite batch transactions (e.g., `recomputeUserSkillGaps`, multi-table analytical queries in `/cohort/analytics`) execute on the main Express event loop.
2. **Uncached Read-Heavy Endpoints & N+1 Queries:**  
   `GET /api/roles`, `GET /api/cohort/analytics`, and `GET /api/telemetry` execute repeated per-row/aggregate SQLite scans without TTL caching or pre-computed snapshots (`GET /api/roles` executes sub-queries per role inside a loop).
3. **Sequential TTS Synthesis Latency (`POST /api/interview/speak`):**  
   While initial session/round creation was tuned under 2s, each turn's neural TTS request hits Gemini synchronously with a 2.4s browser timeout; no server-side audio cache exists for repeated prompt templates or common system phrases.
4. **Large Unsplit Frontend Bundle:**  
   All 12 stages, Recharts, CodeMirror (`@codemirror/lang-*`), and `sql.js` Wasm initialization live under direct imports in `src/App.tsx` without `React.lazy()` route/stage code-splitting.

---

## 8. Technical Debt

- **God-Object Server Modules:** `server/routes.ts` (3,797 lines) and `server/aiGateway.ts` (2,242 lines) mix routing, auth crypto, DTO validation, scoring math, PDF parsing, GitHub integration, CSV parsing, and SQL queries in single files, making isolated unit testing nearly impossible.
- **Unstructured Request Validation:** Route handlers manually coerce `req.body` with ad-hoc `String(...)` and `|| ''` checks rather than declarative schema validation (`zod`) with strict types and OpenAPI generation.
- **CSS `!important` Theme Overrides (`src/index.css`):** Multi-theme rules use broad `.bg-white`, `.text-slate-900`, `.bg-blue-700` `!important` overrides that fight Tailwind specificity and interfere with OS high-contrast (`forced-colors`) accessibility preferences.
- **Missing API Versioning & Contracts:** Routes live under `/api/*` with no `/api/v1/*` namespace, no OpenAPI 3.1 schema, and duplicated type definitions between `server/types.ts` and `src/types.ts`.
- **Untrapped Modal Accessibility:** Drawers/modals (`SystemTelemetryDrawer.tsx`, ATS print modal in `StageResumePipeline.tsx`) lack `role="dialog"`, `aria-modal="true"`, Escape-key handling, and keyboard focus traps.

---

## 9. Missing Test Coverage

| Test Layer | Current Coverage | Gap Impact |
| :--- | :--- | :--- |
| **Unit Tests** | `0` files | Core math (`role_fit` 100-pt rubric, skill-gap formula, `textMentionsToken`, gating rules, injection sanitizer) has zero regression tests. |
| **Integration / API Tests** | `0` files | Zero automated verification of auth boundaries, RBAC, IDOR checks (`userId` ownership), resume upload validation, or SQLite transactions. |
| **E2E Browser Tests** | `0` files | No Playwright coverage of S1→S5→S6→S9→S12 flows, coding sandbox execution, or keyboard-only navigation. |
| **Security & Fuzz Tests** | `0` files | No automated checks for unauthenticated endpoints, WebSocket hijacking, prompt-injection bypasses, or oversized malformed files. |
| **Accessibility Audits** | `0` checks | No automated `axe-core` WCAG 2.2 AA verification across stages and themes. |
| **Load / Concurrency Tests** | `0` scripts | Unknown breaking point for simultaneous mock interviews, AI Gateway bursts, and SQLite write contention. |

---

## 10. Deployment & Operational Risks

1. **No Database Backup / Restore Automation:** Zero WAL checkpoint + snapshot script or restore verification runbook for `data/careermentor.db`.
2. **Incomplete Environment Configuration (`.env.example`):** Only declares `GEMINI_API_KEY` and `APP_URL`. Missing `PORT`, `SESSION_COOKIE_SECRET`, `CORS_ORIGIN`, `GITHUB_TOKEN`, `RATE_LIMIT_RPM`, `DATA_RETENTION_DAYS`, `LOG_LEVEL`, and `SANDBOX_TIMEOUT_MS`.
3. **Unstructured Console Logging:** `console.log` / `console.error` only—no correlation `requestId`, no structured JSON logs, no Prometheus metrics or OpenTelemetry traces.
4. **Single-Container / Ephemeral Disk Risk:** Storing `data/careermentor.db` inside the workspace directory risks total data loss on container redeploys unless mounted on persistent volume storage or migrated to managed PostgreSQL.
5. **No CI/CD Quality Gates:** No `.github/workflows` running `tsc --noEmit`, `lint`, unit/integration tests, `npm audit`, or container builds before deployment.

---

## 11. Recommended Improvements

1. **Immediate Security & Compliance Patching (Sprint 1):** Lock down `/api/cohort/analytics`, `/api/telemetry`, `/api/question-bank/import`, and `/ws/interview`; add HTTP-only `Secure; SameSite=Lax` sessions + CSRF/origin checks + RBAC roles (`candidate`, `mentor`, `placement_officer`, `institution_admin`, `super_admin`); implement true PII purge (`DELETE /api/account`) and `GET /api/account/export`; apply `helmet`, `express-rate-limit`, `zod` validation, magic-byte file verification, sanitized errors, and `/api/health` + `/api/ready` DB checks.
2. **Modularize Backend & Migration Engine:** Split `server/routes.ts` and `server/aiGateway.ts` into domain modules (`auth/`, `resumes/`, `skills/`, `interview/`, `sandbox/`, `cohort/`, `mentor/`, `notifications/`, `ai/`); introduce a transactional `schema_migrations` runner and secondary indexes.
3. **Ethical Fairness & WCAG 2.2 AA Compliance:** Remove camera gaze/facial engagement inputs from candidate competency scoring immediately; restrict camera telemetry strictly to an optional private self-practice cue toggle; add high-contrast theme, font-size scaler, TTS playback speed (`0.8x–1.4x`), live caption transcript drawer, and ARIA modal focus trapping.
4. **True Multi-Language Isolated Coding Sandbox:** Fix TypeScript transpilation, move `sql.js` into a Web Worker with a 2s hard abort, and build an isolated server execution sandbox supporting Python, Java, C, C++, JS/TS, and SQL with hidden evaluation suites and runtime/memory limits.
5. **CareerMentor 2.0 Intelligence & Institutional Suite:** Implement Unified Competency Graph + Explainable Assessment (`model_version`, `rubric_version`, `confidence`, `disputes`), Adaptive Career Roadmap, Forest Ledger Unified Candidate Dashboard, Multi-Tenant Placement Command Center, Human Mentor Workbench, Resume Diff/Portfolio, Notification Center, and Full Observability + CI/CD Docs.

---

## 12. Prioritized Implementation Plan (`P0` / `P1` / `P2` / `P3`)

### P0 — Critical / Production Blockers
- **Security & Auth Hardening:** Authenticate & authorize `/api/telemetry`, `/api/cohort/analytics`, `/api/question-bank*`, `/ws/interview`; implement RBAC (`candidate`, `mentor`, `placement_officer`, `institution_admin`, `super_admin`), HTTP-only `Secure` session cookies, brute-force lockouts, password reset, `helmet`, `express-rate-limit`, and `zod` input validation.
- **DPDP Compliance & Fairness Fix:** True PII erasure on `DELETE /api/account`, add `GET /api/account/export`, and **decouple camera/facial engagement from `composure` / hiring scores**.
- **Database Integrity & Modularization:** Transactional migration framework, missing indexes across all hot foreign keys, domain-split backend services, health/readiness DB probe, sanitized error responses, and Vitest unit + API security test suite.
- **Core CareerMentor 2.0 P0 Features:**
  - Feature 1: Unified AI Career Intelligence Engine (`career_intelligence` competency graph)
  - Feature 2: Adaptive Personalized Career Roadmap
  - Feature 3: Isolated Multi-Language Coding Engine (Python, Java, C, C++, JS/TS, SQL + hidden tests + fix TS/SQL Worker bugs)
  - Feature 5: Explainable AI Assessment Framework (versions, rubric evidence, confidence, candidate dispute workflow)
  - Feature 6: Multi-Tenant Placement Officer Command Center (`institutions`, `cohorts`, `departments`, CSV export)
  - Feature 9: WCAG 2.2 AA Accessibility & Text-Only Parity
  - Feature 11: Centralized AI Gateway (real token accounting from `usageMetadata`, accurate fallback tracking, per-user quotas, circuit breaker)
  - Feature 13: Unified Candidate Dashboard (preserving **Forest Ledger** visual identity)
  - Feature 15: Observability & Operations (structured JSON logs, `/metrics`, error tracking)

### P1 — High Value
- **Feature 4:** Company & Job Intelligence Library (company profiles, curated rubric overrides, JD parser)
- **Feature 7:** Human Mentor Collaboration Workbench (cohort assignments, transcript review, rubric overrides, feedback notes)
- **Feature 8:** Resume Version Control (side-by-side visual diff, role-tagged drafts, ATS score history, public portfolio link)
- **Feature 10:** Production Security Hardening (MFA enrollment for admins/mentors, magic-byte file checks, SSRF-hardened GitHub client)
- **Feature 12:** Persisted Notification Center & Async Job Queue
- **Feature 14:** Institutional Placement Funnel & Skill Telemetry Analytics

### P2 — Important Enhancements
- Route-based frontend code-splitting (`React.lazy` for Recharts, CodeMirror, `sql.js`), TTS audio template caching, automated Playwright E2E regression suite, GitHub Actions CI pipeline, and OpenAPI 3.1 API specification (`/api/v1/docs`).

### P3 — Nice to Have
- Scheduled email/webhook placement digests, multi-institution CSV batch onboarding wizard, and anonymized cross-cohort national benchmarking.

---

## Sprint Alignment Roadmap (Sprints 1–10)

| Sprint | Focus & Deliverables |
| :--- | :--- |
| **Sprint 1** | **Production Blockers & Foundation:** Split server modules, schema migrations + indexes, RBAC/cookies/rate-limits/helmet/zod, lock unauthenticated routes & WS, fix TS/SQL sandbox bugs & short-token matching, DPDP erase/export, remove camera bias from scoring, initial Vitest unit + security suite. |
| **Sprint 2** | **Feature 1 & Feature 5:** Unified AI Career Intelligence Graph (`competencies`, evidence weights, trend history) + Explainable AI Assessment records (`prompt_version`, `rubric_version`, `confidence`, dispute/review workflow). |
| **Sprint 3** | **Feature 2 & Feature 13:** Adaptive Career Roadmap engine + Unified Candidate Dashboard preserving **Forest Ledger** design language. |
| **Sprint 4** | **Feature 3:** Isolated Multi-Language Coding Sandbox (Python, Java, C, C++, JS/TS, SQL) with hidden test suites, execution time/memory metrics, and complexity feedback. |
| **Sprint 5** | **Feature 6 & Feature 4:** Multi-Tenant Placement Officer Command Center (`institutions`, `cohorts`, drilldowns, CSV exports) + Company & Job Intelligence Library. |
| **Sprint 6** | **Feature 7:** Human Mentor Collaboration Workbench (mentor assignments, turn review, rubric score overrides, comments). |
| **Sprint 7** | **Feature 8 & Feature 12:** Resume Version Diffing & Shareable Career Portfolio + Notification Center & async job queue. |
| **Sprint 8** | **Feature 11, 14 & 15:** Centralized AI Gateway upgrade (real `usageMetadata` billing, quotas, circuit breaker), Placement Funnel Analytics, Structured Logging & Metrics. |
| **Sprint 9** | **Feature 9, Performance & Hardening:** WCAG 2.2 AA accessibility controls (captions, TTS speed, high-contrast, focus traps), MFA for admin/mentor roles, code-splitting, Playwright E2E & load testing. |
| **Sprint 10** | **Production Release & Docs:** Staging validation, `docs/DEPLOYMENT.md`, `docs/ENVIRONMENT_VARIABLES.md`, `docs/BACKUP_AND_RESTORE.md`, `docs/INCIDENT_RESPONSE.md`, and `docs/PRODUCTION_READINESS_REPORT.md`. |
