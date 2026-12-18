# Environment Variables Reference

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for live Gemini) | — | Server-side Gemini API key (`generateContent` & TTS). Never exposed to client JS. |
| `APP_URL` | Recommended | Same-origin | Canonical public HTTPS origin used for CORS validation. |
| `CORS_ORIGIN` | Optional | `""` | Comma-separated additional allowed origins for CORS & `/ws/interview`. |
| `PORT` | Optional | `3000` | HTTP and WebSocket listen port. |
| `DB_PATH` | Optional | `./careermentor.sqlite` | Path to SQLite database file (`:memory:` supported in test suites). |
| `GITHUB_TOKEN` | Optional | `""` | GitHub PAT for higher REST API rate limits during Stage S3 Proof-of-Work checks. |
| `RATE_LIMIT_RPM` | Optional | `120` | General API requests per minute per client. |
| `SANDBOX_TIMEOUT_MS` | Optional | `2000` | Max timeout (ms) for server coding engine compiler/execution runs. |
| `ADMIN_CLAIM_CODE` | Optional | `""` | Shared institutional passcode for claiming staff roles (`mentor`, `placement_officer`, `institution_admin`). If unset, atomic first-run passcode claim applies. |
| `AI_DAILY_USER_LIMIT` | Optional | `150` | Maximum Gemini calls allowed per authenticated user in a rolling 24h window (`HTTP 429` beyond limit). |
| `AI_DAILY_COST_LIMIT_USD` | Optional | `25` | Global 24h AI spend threshold before deterministic local graders handle requests cleanly. |
| `LOG_FORMAT` | Optional | `pretty` | Set to `json` for single-line structured JSON request logs with `requestId`, `status`, `durationMs`, and `userRole`. |
| `LOG_LEVEL` | Optional | `info` | Application logging threshold (`info`, `warn`, `error`, `debug`). |
| `DATA_RETENTION_DAYS` | Optional | `365` | Audit & session log retention policy target in days. |
| `SMTP_URL` / `RESEND_API_KEY` | Optional | `""` | External email delivery credentials. When unset, notifications stay in-app with honest queue status. |
