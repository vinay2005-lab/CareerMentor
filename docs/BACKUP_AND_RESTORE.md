# Backup and Restore Procedures

CareerMentor stores state in a single SQLite database operating in WAL mode (`journal_mode = WAL`). Never copy an active database file with `cp` while writes are occurring unless you use SQLite's online backup API or freeze WAL checkpoints.

## Online Hot Backup
Using SQLite CLI (`sqlite3`):
```bash
sqlite3 "$DB_PATH" ".backup '/backups/careermentor-$(date +%Y%m%d-%H%M%S).sqlite'"
```

Or via Node.js checkpoint + consistent snapshot:
```bash
sqlite3 "$DB_PATH" "PRAGMA wal_checkpoint(TRUNCATE);"
```
Copy the `.sqlite` file cleanly while container writes are paused or after `.backup`.

## Retention & Verification
1. Verify every backup archive immediately with integrity check:
   ```bash
   sqlite3 /backups/latest.sqlite "PRAGMA integrity_check;"
   ```
2. Check current applied migration version:
   ```bash
   sqlite3 /backups/latest.sqlite "SELECT version, name, applied_at FROM schema_migrations ORDER BY version;"
   ```

## Restore Procedure
1. Stop the CareerMentor server or scale replicas to `0`.
2. Preserve current corrupted/stale DB files (`*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm`) in a quarantine folder.
3. Place the verified backup at `$DB_PATH` (and remove stale `-wal` and `-shm` sidecar files so SQLite does not replay mismatched frames).
4. Start the server; `initSchema()` automatically applies any newer schema migrations if restoring into a newer release.
5. Verify `/api/health` and `/api/ready` return HTTP `200`.
