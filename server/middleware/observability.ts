import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { checkDbReady, db } from '../db.ts';

const STARTED_AT_MS = Date.now();
const ROLLING_WINDOW = 500;
const latenciesMs: number[] = [];

let requestsTotal = 0;
let errors5xx = 0;
let activeWsConnections = 0;

export function incWs(): void {
  activeWsConnections += 1;
}

export function decWs(): void {
  activeWsConnections = Math.max(0, activeWsConnections - 1);
}

function recordLatency(durationMs: number): void {
  latenciesMs.push(durationMs);
  if (latenciesMs.length > ROLLING_WINDOW) {
    latenciesMs.shift();
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export function observabilityMiddleware(req: Request, res: Response, next: NextFunction): void {
  const existingReqId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
  const requestId = existingReqId || crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);

  const startNs = process.hrtime.bigint();

  res.on('finish', () => {
    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    requestsTotal += 1;
    if (res.statusCode >= 500) {
      errors5xx += 1;
    }
    recordLatency(elapsedMs);

    if (process.env.LOG_FORMAT === 'json') {
      const logEntry = {
        timestamp: new Date().toISOString(),
        requestId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Math.round(elapsedMs),
        userRole: req.user?.role ?? 'anonymous',
      };
      console.log(JSON.stringify(logEntry));
    }
  });

  next();
}

function safeTableCount(tableName: string, whereClause = ''): number {
  try {
    const row = db
      .prepare(`SELECT COUNT(*) as cnt FROM ${tableName}${whereClause ? ` WHERE ${whereClause}` : ''}`)
      .get() as { cnt: number };
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export function getOperationalSnapshot() {
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const avgMs =
    sorted.length > 0 ? Math.round(sorted.reduce((sum, v) => sum + v, 0) / sorted.length) : 0;

  let aiDailyRuns = 0;
  let aiDailyCostUsd = 0;
  try {
    const row = db
      .prepare(
        `SELECT COUNT(*) as runs, COALESCE(SUM(cost), 0) as cost
         FROM ai_runs
         WHERE created_at >= datetime('now', '-24 hours')`
      )
      .get() as { runs: number; cost: number };
    aiDailyRuns = Number(row?.runs ?? 0);
    aiDailyCostUsd = Number(Number(row?.cost ?? 0).toFixed(5));
  } catch {
    aiDailyRuns = 0;
    aiDailyCostUsd = 0;
  }

  return {
    service: 'CareerMentor API',
    uptimeSeconds: Math.round((Date.now() - STARTED_AT_MS) / 1000),
    dbReady: checkDbReady(),
    slo: {
      requestsTotal,
      errors5xx,
      errorRatePct: requestsTotal > 0 ? Number(((errors5xx / requestsTotal) * 100).toFixed(2)) : 0,
      sampleCount: sorted.length,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      avgMs,
    },
    activeWsConnections,
    counts: {
      users: safeTableCount('users', 'deleted_at IS NULL'),
      resumes: safeTableCount('resumes'),
      interviewSessions: safeTableCount('interview_sessions'),
      codingSubmissions: safeTableCount('coding_submissions'),
      notifications: safeTableCount('notifications'),
      unreadNotifications: safeTableCount('notifications', 'is_read = 0'),
      institutions: safeTableCount('institutions'),
    },
    aiUsage24h: {
      runs: aiDailyRuns,
      estimatedCostUsd: aiDailyCostUsd,
    },
  };
}
