import express from 'express';
import { getAiQuotaSummary, runWithAiUser } from './aiGateway.ts';
import { checkDbReady, db } from './db.ts';
import {
  authenticateToken,
  parseCookies,
  requireAuth,
  requireRole,
  SESSION_COOKIE_NAME,
} from './lib/security.ts';
import { getOperationalSnapshot } from './middleware/observability.ts';
import { buildOpenApiSpec } from './openapi.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createCodingRouter } from './routes/codingRoutes.ts';
import { createCohortTelemetryRouter } from './routes/cohortTelemetryRoutes.ts';
import { createInstitutionRouter } from './routes/institutionRoutes.ts';
import { createIntelligenceRouter } from './routes/intelligenceRoutes.ts';
import { createInterviewRouter } from './routes/interviewRoutes.ts';
import { createLearningRouter } from './routes/learningRoutes.ts';
import { createMentorRouter } from './routes/mentorRoutes.ts';
import { createPortfolioNotificationRouter } from './routes/portfolioNotificationRoutes.ts';
import {
  createProfileResumeRouter,
  getLatestResumeBundle,
} from './routes/profileResumeRoutes.ts';
import { createPassportRouter } from './routes/passportRoutes.ts';
import { createRoadmapRouter } from './routes/roadmapRoutes.ts';

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Attach user context for per-user AI quota accounting before mounting any route handlers
  router.use((req, _res, next) => {
    const authHeader = req.headers.authorization;
    const cookies = parseCookies(req.headers.cookie);
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : cookies[SESSION_COOKIE_NAME];
    const uid = token ? authenticateToken(token)?.id : undefined;
    runWithAiUser(uid, () => next());
  });

  router.get('/live', (_req, res) => {
    const snap = getOperationalSnapshot();
    res.json({ live: true, service: 'CareerMentor API', uptimeSeconds: snap.uptimeSeconds });
  });

  router.get('/health', (_req, res) => {
    const dbReady = checkDbReady();
    if (!dbReady) {
      res.status(503).json({ ok: false, service: 'CareerMentor API', db: 'unavailable' });
      return;
    }
    res.json({ ok: true, service: 'CareerMentor API', db: 'connected' });
  });

  router.get('/ready', (_req, res) => {
    const dbReady = checkDbReady();
    if (!dbReady) {
      res.status(503).json({ ready: false, db: 'unavailable' });
      return;
    }
    res.json({ ready: true, db: 'connected' });
  });

  router.get('/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  router.get(
    '/observability',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (_req, res) => {
      res.json({
        ...getOperationalSnapshot(),
        aiQuota: getAiQuotaSummary(),
      });
    }
  );

  router.get('/ai/quota', requireAuth, (req, res) => {
    res.json({ quota: getAiQuotaSummary(req.user!.id) });
  });

  router.get('/roles', (req, res) => {
    const authHeader = req.headers.authorization;
    const cookies = parseCookies(req.headers.cookie);
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : cookies[SESSION_COOKIE_NAME];
    const caller = token ? authenticateToken(token) : null;
    const instId = caller?.institution_id ?? null;

    const roles = db
      .prepare(
        `SELECT r.*, COUNT(rs.skill_id) as skill_count
         FROM roles r
         LEFT JOIN role_skills rs ON rs.role_id = r.id
         WHERE r.institution_id IS NULL OR r.institution_id = ?
         GROUP BY r.id
         ORDER BY r.is_custom DESC, r.category ASC, r.name ASC`
      )
      .all(instId) as Array<Record<string, unknown>>;

    const skillStmt = db.prepare(
      `SELECT s.id, s.name, s.status, rs.importance, rs.expected_depth
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ?
       ORDER BY rs.importance DESC, s.name ASC`
    );

    res.json({
      roles: roles.map((r) => ({
        ...r,
        skills: skillStmt.all(String(r.id)),
      })),
    });
  });

  router.use(createAuthRouter(getLatestResumeBundle));
  router.use(createProfileResumeRouter());
  router.use(createLearningRouter());
  router.use(createInterviewRouter(getLatestResumeBundle));
  router.use(createCohortTelemetryRouter());
  router.use(createIntelligenceRouter());
  router.use(createRoadmapRouter());
  router.use(createCodingRouter());
  router.use(createInstitutionRouter());
  router.use(createMentorRouter());
  router.use(createPortfolioNotificationRouter(getLatestResumeBundle));
  router.use('/passport', createPassportRouter());

  return router;
}
