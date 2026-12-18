import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { runMigrations } from './migrations.ts';

function resolveDbPath(): string {
  const override = process.env.CAREERMENTOR_DB_PATH?.trim();
  if (override === ':memory:') return ':memory:';
  if (override) {
    const dir = path.dirname(override);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return override;
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'careermentor.db');
}

const dbPath = resolveDbPath();
export const db = new DatabaseSync(dbPath);

if (dbPath !== ':memory:') {
  db.exec('PRAGMA journal_mode = WAL;');
}
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  runMigrations(db);
}

export function checkDbReady(): boolean {
  try {
    const row = db.prepare('SELECT 1 as ok').get() as { ok?: number } | undefined;
    return row?.ok === 1;
  } catch {
    return false;
  }
}
