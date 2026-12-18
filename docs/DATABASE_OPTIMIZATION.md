# CareerMentor — Database Optimization

## 1. Schema & Indexes (`server/db.ts`)
CareerMentor uses SQLite with `WAL` mode and `PRAGMA foreign_keys = ON`.
Key indexes include:
- `idx_user_sessions_user_exp`
- `idx_resumes_user_id`
- `idx_resume_versions_resume`
- `idx_role_fit_reports_version`
- `idx_turns_round`
- `idx_turn_scores_turn`
- `idx_audit_logs_at`
- `idx_ai_runs_created`

## 2. Data Integrity & DPDP Erasure
All foreign keys cascade correctly (`ON DELETE CASCADE`), ensuring full cascade deletes and anonymization on `DELETE /api/account`.
