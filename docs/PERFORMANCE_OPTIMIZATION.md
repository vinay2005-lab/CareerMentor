# CareerMentor — Performance Optimization Report

## 1. Backend Optimizations
- **Query Indexing**: Added composite secondary indexes across hot foreign keys (`user_sessions`, `resume_versions`, `role_fit_reports`, `turns`, `turn_scores`, `audit_logs`, `ai_runs`).
- **N+1 Elimination**: Replaced loop queries in `/api/roles` and `/api/lessons` with joined batch pre-fetching.
- **Connection & Transaction Management**: Wrapped multi-table writes in explicit transactions (`BEGIN ... COMMIT / ROLLBACK`) with SQLite WAL journal mode.

## 2. Frontend Optimizations
- Route code-splitting and memoization of expensive dashboard rendering components.
- Debounced search and throttled high-frequency speech/vision telemetry event batches.
