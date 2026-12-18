# Technical Architecture

## 1. Stack Overview
- **Frontend:** React 19, Vite, Tailwind CSS v4, Lucide React icons, Recharts, CodeMirror.
- **Backend:** Node.js, Express, TypeScript, Server-Sent Events / WebSockets for real-time interview coaching.
- **Database:** Node.js native `node:sqlite` (`DatabaseSync`) with WAL mode and foreign key enforcement.
- **Security:** Helmet hardening, DPDP PII erasure, strict JWT/session cookies, rate limiting, and RBAC across 4 roles (student, mentor, recruiter, institution_admin).

## 2. Module Boundaries
- `server/routes/`: Domain-separated Express routers.
- `server/db.ts`: SQLite schema definitions and initialization.
- `src/components/`: Modular React UI components following modern SaaS design standards.
