# Incident Response Runbook

## 1. Elevated 5xx Error Rate or Latency Spike
- Inspect `GET /api/observability` (requires staff/admin token) to inspect `slo.p50Ms`, `slo.p95Ms`, `slo.errors5xx`, and `activeWsConnections`.
- Filter structured logs (`LOG_FORMAT=json`) by `requestId` (`X-Request-Id` response header) to isolate failing endpoints.
- Verify `/api/ready` and `/api/health`. If `db: "unavailable"`, verify disk space on the `DB_PATH` volume and WAL lock health.

## 2. Gemini API Upstream Spikes / Quota Exhaustion
- Symptoms: `HTTP 503` (transient AI demand spike) or `HTTP 429` (`AI_DAILY_USER_LIMIT` / `AI_DAILY_COST_LIMIT_USD` reached).
- Impact: CareerMentor automatically falls back to deterministic local parsers, STAR bullet rewriters, question banks, and coding graders wherever safe, without inventing unverified metrics.
- Action: Inspect `GET /api/observability` `aiQuota`, adjust `AI_DAILY_USER_LIMIT` / `AI_DAILY_COST_LIMIT_USD` if legitimate cohort traffic increased, or verify `GEMINI_API_KEY` quota in Cloud settings.

## 3. Coding Sandbox Failures
- Verify container binaries (`python3 --version`, `gcc --version`, `g++ --version`, `node -v`).
- If Java evaluations return `runtime_unavailable`, provision JDK (`openjdk17`) or direct candidates to supported runtimes (`python`, `javascript`, `typescript`, `c`, `cpp`, `sql`).

## 4. Unauthorized Staff Role Claim Attempt
- Check `audit_logs` (`action = 'claim_staff_role'`, `action = 'staff_claim_failed'`).
- Ensure `ADMIN_CLAIM_CODE` is configured in production environment secrets so the atomic first-run claim path is locked.
- Rotate `ADMIN_CLAIM_CODE` immediately and demote compromised staff accounts in `users.role` if leakage is suspected.
