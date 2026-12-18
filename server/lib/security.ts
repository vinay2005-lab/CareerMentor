import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AiServiceError } from '../aiGateway.ts';
import { db } from '../db.ts';
import { requireStageUnlocked } from '../gating.ts';
import type { StageId } from '../types.ts';

export type UserRole =
  | 'candidate'
  | 'mentor'
  | 'placement_officer'
  | 'institution_admin'
  | 'super_admin';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  institution_id: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      authSource?: 'bearer' | 'cookie';
    }
  }
}

export class AppError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const SESSION_COOKIE_NAME = 'cm_session';

export function sendRouteError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof AiServiceError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
    return;
  }
  console.error('[CareerMentor API Error]', err instanceof Error ? err.message : String(err));
  res.status(500).json({ error: fallbackMessage });
}

export function validatePasswordStrength(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'Password must not exceed 128 characters.' };
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      message: 'Password must include at least one letter and one number.',
    };
  }
  return { valid: true };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const hashBuf = Buffer.from(hash, 'hex');
  if (derived.length !== hashBuf.length) return false;
  return crypto.timingSafeEqual(derived, hashBuf);
}

export function createSessionToken(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?, ?, ?)'
  ).run(token, userId, expiresAt);
  return token;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
  });
}

export function authenticateToken(token: string): AuthUser | null {
  if (!token || token.length < 16) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.institution_id, s.expires_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND u.deleted_at IS NULL`
    )
    .get(token) as (AuthUser & { expires_at: string }) | undefined;

  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role || 'candidate',
    institution_id: row.institution_id ?? null,
  };
}

export function extractRequestToken(req: Request): {
  token: string | null;
  source: 'bearer' | 'cookie' | null;
} {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return { token: null, source: null };
}

function passesCookieCsrfCheck(req: Request): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    return true;
  }
  if (req.headers['x-requested-with']) {
    return true;
  }
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const origin = req.headers.origin;
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      const originHost = parsed.host.toLowerCase();
      const originHostname = parsed.hostname.toLowerCase();
      const cleanHost = host.split(':')[0].toLowerCase();
      const cleanOriginHostname = originHostname.split(':')[0].toLowerCase();
      return originHost === host || cleanOriginHostname === cleanHost || originHost === cleanHost || host.includes(cleanOriginHostname);
    } catch {
      return false;
    }
  }
  // Allow non-browser / direct supertest cookie calls that have no Origin header
  return !origin;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const { token, source } = extractRequestToken(req);
  if (!token || !source) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  if (source === 'cookie' && !passesCookieCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-origin state-changing request rejected.' });
    return;
  }

  const user = authenticateToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.user = user;
  req.authSource = source;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  const allowed = new Set<UserRole>(allowedRoles);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.has(req.user.role)) {
      res.status(403).json({
        error: 'Insufficient permissions for this workspace resource.',
        code: 'FORBIDDEN_ROLE',
        requiredRoles: allowedRoles,
      });
      return;
    }
    next();
  };
}

export function gateGuard(requiredDoneStage: StageId) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const check = requireStageUnlocked(req.user.id, requiredDoneStage);
    if (!check.ok) {
      res.status(403).json({
        error: check.message,
        code: 'GATE_LOCKED',
        missingStep: check.missingStep,
        requiredStage: requiredDoneStage,
      });
      return;
    }
    next();
  };
}

export function validateResumeFileSignature(
  buf: Buffer,
  declaredMime: string,
  fileName?: string
): { kind: 'pdf' | 'docx' | 'text'; error?: string } {
  const lowerName = (fileName || '').toLowerCase();
  const isPdf = declaredMime === 'application/pdf' || lowerName.endsWith('.pdf');
  const isDocx =
    declaredMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx');

  if (isPdf) {
    const header = buf.subarray(0, 8).toString('ascii');
    if (!header.startsWith('%PDF-')) {
      return { kind: 'pdf', error: 'Invalid PDF file signature. Upload an authentic PDF resume.' };
    }
    return { kind: 'pdf' };
  }

  if (isDocx) {
    // ZIP/OOXML magic header PK\x03\x04
    if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
      return { kind: 'docx', error: 'Invalid DOCX archive signature. Upload an authentic DOCX resume.' };
    }
    return { kind: 'docx' };
  }

  // Reject binary executables/images disguised as text
  if (
    (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) || // PE/EXE
    (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) || // ELF
    buf.subarray(0, 512).includes(0x00)
  ) {
    return { kind: 'text', error: 'Unsupported binary file. Upload a PDF, DOCX, TXT, or Markdown resume.' };
  }

  return { kind: 'text' };
}
