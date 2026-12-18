import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import { db, initSchema } from './server/db.ts';
import {
  authenticateToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  type AuthUser,
} from './server/lib/security.ts';
import { decWs, incWs, observabilityMiddleware } from './server/middleware/observability.ts';
import { generalApiLimiter } from './server/middleware/rateLimit.ts';
import { createApiRouter } from './server/routes.ts';
import { seedDatabase } from './server/seed.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

function getAllowedOrigins(hostHeader?: string): Set<string> {
  const allowed = new Set<string>();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin.toLowerCase());
    } catch {
      // ignore placeholder APP_URL
    }
  }
  const extra = process.env.CORS_ORIGIN?.trim();
  if (extra) {
    for (const item of extra.split(',')) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      try {
        allowed.add(new URL(trimmed).origin.toLowerCase());
      } catch {
        // ignore invalid origin
      }
    }
  }
  if (hostHeader) {
    const cleanHost = hostHeader.split(',')[0].trim().toLowerCase();
    allowed.add(`https://${cleanHost}`);
    allowed.add(`http://${cleanHost}`);
  }
  return allowed;
}

export function createApp(): express.Express {
  initSchema();
  seedDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Frameguard disabled to allow preview rendering inside secure AI Studio iframe;
  // other hardening headers (nosniff, referrer-policy, dns-prefetch-control, etc.) stay active.
  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '8mb' }));
  app.use('/api', observabilityMiddleware);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      const allowed = getAllowedOrigins(host);
      if (allowed.has(origin.toLowerCase())) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      } else if (req.method === 'OPTIONS') {
        res.status(403).json({ error: 'Origin not allowed.' });
        return;
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', generalApiLimiter);
  app.use('/api', createApiRouter());

  return app;
}

export function attachInterviewWebSocket(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws/interview' });

  wss.on('connection', (ws, req) => {
    incWs();
    let wsDecremented = false;
    const markClosed = () => {
      if (!wsDecremented) {
        wsDecremented = true;
        decWs();
      }
    };

    const origin = req.headers.origin;
    if (origin) {
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      const allowed = getAllowedOrigins(host);
      if (!allowed.has(origin.toLowerCase())) {
        markClosed();
        ws.close(4403, 'Origin rejected');
        return;
      }
    }

    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    let wsUser: AuthUser | null = cookieToken ? authenticateToken(cookieToken) : null;
    let boundSessionId: string | null = null;

    const authTimeout = !wsUser
      ? setTimeout(() => {
          if (!wsUser && ws.readyState === ws.OPEN) {
            ws.close(4401, 'Authentication required');
          }
        }, 4000)
      : null;

    ws.on('close', () => {
      if (authTimeout) clearTimeout(authTimeout);
      markClosed();
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          sessionId?: string;
          turnId?: string;
          atMs?: number;
          wpm?: number;
          fillers?: number;
          silenceMs?: number;
          gazeCategory?: string;
          gazeConfidence?: number;
          calibrationQuality?: string;
          unreliableReason?: string | null;
          faceCount?: number;
          postureUpright?: boolean;
          lightingOk?: boolean;
          eventType?: string;
          label?: string;
        };

        if (msg.type === 'auth') {
          const resolved = msg.token ? authenticateToken(msg.token) : wsUser;
          if (!resolved) {
            ws.close(4401, 'Invalid session token');
            return;
          }
          if (msg.sessionId) {
            const owned = db
              .prepare('SELECT id FROM interview_sessions WHERE id = ? AND user_id = ?')
              .get(msg.sessionId, resolved.id) as { id: string } | undefined;
            if (!owned) {
              ws.close(4403, 'Interview session not owned by caller');
              return;
            }
            boundSessionId = owned.id;
          }
          wsUser = resolved;
          if (authTimeout) clearTimeout(authTimeout);
          ws.send(JSON.stringify({ type: 'authenticated', sessionId: boundSessionId }));
          return;
        }

        if (!wsUser) {
          ws.close(4401, 'Authenticate WebSocket before sending telemetry');
          return;
        }

        if (msg.type === 'cue_batch') {
          const cues: Array<{ kind: string; text: string; severity: 'nominal' | 'advisory' }> = [];
          if (typeof msg.wpm === 'number' && msg.wpm > 0) {
            if (msg.wpm > 175) {
              cues.push({
                kind: 'pace',
                text: `Speaking pace elevated (${msg.wpm} WPM) — pause briefly between points.`,
                severity: 'advisory',
              });
            } else if (msg.wpm < 95) {
              cues.push({
                kind: 'pace',
                text: `Pace measured (${msg.wpm} WPM) — maintain steady conversational flow.`,
                severity: 'advisory',
              });
            } else {
              cues.push({
                kind: 'pace',
                text: `Conversational speaking pace (${msg.wpm} WPM).`,
                severity: 'nominal',
              });
            }
          }
          if (typeof msg.fillers === 'number' && msg.fillers >= 3) {
            cues.push({
              kind: 'filler',
              text: `${msg.fillers} filler phrases noticed — replace "um/like" with a short breath.`,
              severity: 'advisory',
            });
          }
          if (msg.unreliableReason) {
            cues.push({
              kind: 'eye gaze',
              text: msg.unreliableReason,
              severity: 'advisory',
            });
          } else if (msg.gazeCategory && msg.gazeCategory !== 'unavailable') {
            const confPct = typeof msg.gazeConfidence === 'number' ? Math.round(msg.gazeConfidence * 100) : null;
            if (msg.gazeCategory === 'camera_directed' || msg.gazeCategory === 'screen_directed') {
              cues.push({
                kind: 'eye gaze',
                text: `${msg.gazeCategory === 'camera_directed' ? 'Camera-directed' : 'Screen-directed'} attention${confPct ? ` (${confPct}% conf)` : ''}.`,
                severity: 'nominal',
              });
            } else {
              cues.push({
                kind: 'eye gaze',
                text: `Observed ${msg.gazeCategory.replace('_', ' ')} gaze shift — descriptive cue only.`,
                severity: 'advisory',
              });
            }
          }
          if (typeof msg.faceCount === 'number' && msg.faceCount > 1) {
            cues.push({
              kind: 'framing',
              text: 'Multiple faces detected in camera view.',
              severity: 'advisory',
            });
          }
          if (msg.lightingOk === false) {
            cues.push({
              kind: 'lighting',
              text: 'Low scene lighting — face a light source for clearer iris tracking.',
              severity: 'advisory',
            });
          }

          ws.send(JSON.stringify({ type: 'cue', cues, timestamp: Date.now() }));
        } else if (msg.type === 'interviewer_interrupt') {
          ws.send(
            JSON.stringify({
              type: 'interrupt_ack',
              turnId: msg.turnId ?? null,
              atMs: msg.atMs ?? Date.now(),
            })
          );
        } else if (msg.type === 'pause') {
          ws.send(JSON.stringify({ type: 'paused', timestamp: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames
      }
    });
  });

  return wss;
}

async function startServer(): Promise<void> {
  const app = createApp();
  const server = http.createServer(app);
  attachInterviewWebSocket(server);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CareerMentor server listening on http://0.0.0.0:${PORT}`);
  });
}

if (process.env.CAREERMENTOR_TEST_NO_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
  });
}
