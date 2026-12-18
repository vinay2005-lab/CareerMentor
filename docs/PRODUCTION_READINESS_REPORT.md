# CareerMentor 2.0 — Production Readiness Report

Generated from measured test, typecheck, build, and runtime endpoint probes.

## 1. Automated Verification Summary

| Check | Command / Tool | Result | Notes |
| :--- | :--- | :--- | :--- |
| Typecheck | `npm run lint` (`tsc --noEmit`) | **PASS (exit 0)** | Zero TypeScript errors across client and server |
| Production Bundle | `npm run build` (`vite build`) | **PASS** | Compiled client SPA assets cleanly |
| Test Suite | `npm test` (`vitest run v5.1.2`) | **20 / 20 PASS (2 files, 9.77s)** | See breakdown below |

### Test Breakdown
1. **`tests/sprint1.test.ts` (13 / 13 PASS)**:
   - Prompt-injection neutralization & zero-width character stripping
   - Boundary-safe skill token matching (`Go`, `C`, `R` vs substrings)
   - Magic-byte signature validation for PDF/DOCX uploads (rejects ELF/MZ binaries)
   - String-aware TypeScript type-stripping transpiler & read-only SQL query validator
   - `/api/health` and `/api/ready` database probes
   - Authentication gates, weak-password rejection, HTTP-only `cm_session` cookies, per-user custom scenario isolation, RBAC on `/api/cohort/analytics` & `/api/telemetry`, 5-attempt account lockout & password reset recovery, DPDP data export & account deletion, and WebSocket origin rejection.
2. **`tests/platform2.test.ts` (7 / 7 PASS)**:
   - Institution admin, mentor, student, and outsider tenant provisioning
   - Tenant creation (departments, academic years, batches), invite issuance/redemption, cross-tenant mentor assignment block (`403`), cohort analytics breakdown, and CSV formula-injection neutralization
   - End-to-end S2 target role setup, resume upload, structured edit + change summary, version compare diff (`/api/resumes/:id/compare`), version restore (`/api/resumes/:id/versions/:versionId/restore`), and valid `.docx` export verified with `mammoth` text extraction
   - Multi-language coding sandbox across JavaScript, TypeScript, Python (`python3`), C (`gcc`), C++ (`g++`), and SQL (`node:sqlite`), plus honest `runtime_unavailable` reporting for Java (`javac`/`java` absent)
   - Career Intelligence separation (resume claims vs demonstrated proficiency), assessment explanations & dispute workflow, adaptive roadmap generation & rebalancing, dashboard overview, and company intelligence matrix
   - Mentor preparation brief, session scheduling, strict private mentor note isolation (`is_private = 1` excluded from `/api/mentor/my-feedback`), competency override sync, and Portfolio aggregation
   - Notification preferences & read-state updates, `/api/live`, `/api/openapi.json` (`3.0.3`), `/api/observability` staff RBAC (`403` for students), and 24-hour AI per-user quota enforcement (`AiServiceError 429`)

---

## 2. Live Runtime & Endpoint Probes (`127.0.0.1:3000`)

| Endpoint | Method | Observed HTTP Status | Sample Observed Payload |
| :--- | :--- | :--- | :--- |
| `/api/live` | `GET` | `200` | `{"live":true,"service":"CareerMentor API","uptimeSeconds":3}` |
| `/api/health` | `GET` | `200` | `{"ok":true,"service":"CareerMentor API","db":"connected"}` |
| `/api/ready` | `GET` | `200` | `{"ready":true,"db":"connected"}` |
| `/api/roles` | `GET` | `200` | Seeded 12 engineering/data/product/hardware target roles + skill maps |
| `/api/openapi.json` | `GET` | `200` | OpenAPI `3.0.3` specification for CareerMentor 2.0 API |
| `/api/observability` | `GET` (unauth) | `401` | Protected behind auth + `mentor`/`placement_officer`/`institution_admin`/`super_admin` RBAC |

---

## 3. Database Schema & Migrations

All schema evolution is tracked in `schema_migrations` via `server/migrations.ts`:

| Version | Migration Name | Scope |
| :--- | :--- | :--- |
| `001` | `001_initial_schema` | Core users, sessions, roles, profiles, resumes, gaps, lessons, interviews, reports, audit logs, AI runs |
| `002` | `002_rbac_security_and_indexes` | User roles, institution IDs, lockout counters, password reset tokens, token accounting, composite indexes |
| `003` | `003_career_intelligence_and_explainability` | `competency_records`, `competency_history`, `assessment_explanations`, `assessment_disputes` |
| `004` | `004_roadmaps_and_job_intelligence` | `career_roadmaps`, `roadmap_activities`, `job_intelligence_profiles`, scenario source labels |
| `005` | `005_institutions_and_analytics` | `institutions`, `departments`, `academic_years`, `batches`, `enrollments`, `institution_invitations` |
| `006` | `006_mentor_workspace` | `mentor_profiles`, `mentor_assignments`, `mentor_sessions`, `mentor_feedback` |
| `007` | `007_coding_portfolio_and_notifications` | `resume_versions.change_summary`, `coding_submissions`, `notifications`, `notification_preferences` |
| `008` | `008_ai_runs_user_quota` | `ai_runs.user_id` column and `(user_id, created_at)` quota index |

---

## 4. Coding Sandbox Runtime Inventory

Checked on host environment via `which`:
- **Node.js (`node`)**: `/usr/local/bin/node` — Active (JavaScript & stripped TypeScript + in-memory `node:sqlite` SQL sandbox)
- **Python 3 (`python3`)**: `/usr/bin/python3` — Active
- **C Compiler (`gcc`)**: `/usr/bin/gcc` — Active (`-O2 -std=c11`, 2500ms timeout)
- **C++ Compiler (`g++`)**: `/usr/bin/g++` — Active (`-O2 -std=c++17`, 2500ms timeout)
- **Java JDK (`javac` / `java`)**: Not installed on host — Returns explicit `runtime_unavailable` status with static time/space complexity notes rather than simulated pass/fail output.

---

## 5. Security, Quotas & Operations Checklist

- **Session & Cookie Hardening**: HTTP-only `cm_session` cookies alongside Bearer header support, timing-safe token validation, account lockout after failed attempts, and IP rate-limiting on auth & AI routes.
- **Multi-Tenant Isolation**: Institution boundaries enforced across enrollments, mentor assignments, mentor briefs, cohort analytics, and CSV exports (with formula-injection neutralization prefixing leading `=`, `+`, `-`, `@`).
- **Privacy Separation**: Private mentor notes (`is_private = 1`) are filtered out of `/api/mentor/my-feedback`.
- **AI Cost & Latency Governance**: `AsyncLocalStorage` user binding (`runWithAiUser`), 24-hour user & workspace budget checks (`AI_DAILY_USER_LIMIT`, `AI_DAILY_COST_LIMIT_USD`), bounded upstream timeouts, and deterministic resilient fallback scoring.
- **Ops Artifacts**: `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml`, `.env.example`, `/DEVELOPER_GUIDE.md`, and `/docs/{DEPLOYMENT,ENVIRONMENT_VARIABLES,BACKUP_AND_RESTORE,INCIDENT_RESPONSE}.md`.
