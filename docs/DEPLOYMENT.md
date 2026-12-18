# Deployment Guide — CareerMentor 2.0

## Architecture Overview
CareerMentor runs as a single Node.js 22 service (`server.ts`) serving both the Express REST/WebSocket backend (`/api/*`, `/ws/interview`) and the static Vite SPA (`dist/` in production).

- **Database**: Embedded SQLite (`node:sqlite`, WAL mode) with versioned schema migrations (`server/migrations.ts`, versions `001`–`008`).
- **Port**: HTTP & WebSocket share port `3000` (override via `PORT`).
- **Sandboxed Execution**: Python 3 (`python3`), JavaScript/TypeScript (`node`), C (`gcc`), C++ (`g++`), and SQLite SQL (`node:sqlite :memory:`). Java returns an explicit `runtime_unavailable` notice unless a JDK is provisioned in the host image.

## Container Build & Run
```bash
docker build -t careermentor:2.0 .
docker run -d \
  -p 3000:3000 \
  -e GEMINI_API_KEY="your-key" \
  -e SESSION_SECRET="long-random-secret" \
  -e DB_PATH="/app/data/careermentor.sqlite" \
  -e APP_URL="https://career.example.edu" \
  -v careermentor_data:/app/data \
  careermentor:2.0
```

## Health & Readiness Probes
- **Liveness**: `GET /api/live` → `200 { live: true, uptimeSeconds }`
- **Health (with DB check)**: `GET /api/health` → `200 { ok: true, db: "connected" }`
- **Readiness**: `GET /api/ready` → `200 { ready: true, db: "connected" }`
- **OpenAPI Spec**: `GET /api/openapi.json` → OpenAPI `3.0.3` specification
- **Observability Snapshot**: `GET /api/observability` (requires `placement_officer`, `institution_admin`, or `super_admin`)

## Production Checklist
1. Mount persistent volume at `DB_PATH` directory so SQLite `.sqlite`, `-wal`, and `-shm` files survive restarts.
2. Configure `APP_URL`, `GEMINI_API_KEY`, and `ADMIN_CLAIM_CODE` via your orchestrator secrets manager.
3. Set `LOG_FORMAT=json` for container log aggregators (Datadog, Cloud Logging, ELK).
4. Ensure reverse proxy forwards `X-Forwarded-Proto: https` and `X-Forwarded-Host`, and supports WebSocket upgrades on `/ws/interview`.
