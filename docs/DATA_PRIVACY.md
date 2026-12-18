# CareerMentor 3.0 — Data Privacy & Security Specification

## 1. Compliance & Security Standards
- **DPDP & GDPR Parity**: Full JSON data export (`GET /api/account/export`) and complete PII erasure (`DELETE /api/account`) across all database migrations (`001`–`008`).
- **Session Security**: HTTP-only `Secure; SameSite=None` (or `Lax`) cookies with CSRF origin checks and Bearer token fallback.
- **Data Minimization**: Video/audio recordings are ephemeral or processed locally. Audit logs strip sensitive PII upon account deletion.
