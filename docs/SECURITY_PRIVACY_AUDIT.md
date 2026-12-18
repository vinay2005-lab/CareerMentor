# Security & Privacy Audit

## 1. Data Protection & Compliance
- **DPDP / GDPR Alignment:** Implements PII erasure endpoints, structured consent logs, and data export capabilities.
- **Authentication & Authorization:** Secure password hashing (scrypt/bcrypt equivalents in Node), account lockout after 5 failed attempts, and role-based access control.
- **Sandbox Isolation:** Coding judge executes code within strict timeout and memory constraints.
- **API Key Hygiene:** Server-side AI API key proxying prevents client-side exposure.
