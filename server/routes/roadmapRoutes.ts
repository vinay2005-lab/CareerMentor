import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { requireAuth, sendRouteError } from '../lib/security.ts';
import { syncCareerIntelligence } from '../services/careerIntelligence.ts';
import { buildCompanyIntelligence } from '../services/companyIntelligence.ts';
import { enqueueNotification } from '../services/notificationService.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';
import {
  buildDashboardOverview,
  generateOrAdaptRoadmap,
  getRoadmapForUser,
  rebalanceRoadmapOnAssessment,
} from '../services/roadmapEngine.ts';

const GenerateRoadmapSchema = z.object({
  hoursPerWeek: z.number().int().min(3).max(40).optional(),
  targetWeeks: z.number().int().min(2).max(12).optional(),
  reason: z.string().trim().max(300).optional(),
});

const SubmitActivitySchema = z.object({
  submissionNotes: z.string().trim().min(5, 'Enter your work summary or solution notes.').max(3000),
  selfConfidenceScore: z.number().min(0).max(100).optional(),
});

export function createRoadmapRouter(): express.Router {
  const router = express.Router();

  router.get('/dashboard/overview', requireAuth, (req, res) => {
    try {
      const overview = buildDashboardOverview(req.user!.id);
      res.json(overview);
    } catch (err) {
      sendRouteError(res, err, 'Failed to assemble candidate overview dashboard.');
    }
  });

  router.get('/roadmap', requireAuth, (req, res) => {
    try {
      const data = getRoadmapForUser(req.user!.id);
      res.json(data ?? { roadmap: null, activities: [], stats: null });
    } catch (err) {
      sendRouteError(res, err, 'Failed to fetch career roadmap.');
    }
  });

  router.post('/roadmap/generate', requireAuth, (req, res) => {
    try {
      const parsed = GenerateRoadmapSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid roadmap options.' });
        return;
      }

      const data = generateOrAdaptRoadmap(req.user!.id, parsed.data);
      if (!data) {
        res.status(400).json({
          error: 'Complete Stage S2 (Profile & Target Role) before generating a career roadmap.',
        });
        return;
      }

      enqueueNotification({
        userId: req.user!.id,
        category: 'roadmap',
        title: 'Personalized Career Roadmap Updated',
        body: String(data.roadmap.last_adapted_reason || 'Your adaptive weekly plan is ready.'),
        dedupeKey: `roadmap_gen:${req.user!.id}:v${String(data.roadmap.adaptive_version)}`,
      });

      logAudit(req.user!.id, 'generate_roadmap', 'career_roadmaps', String(data.roadmap.id));
      res.status(201).json(data);
    } catch (err) {
      sendRouteError(res, err, 'Failed to generate career roadmap.');
    }
  });

  router.post('/roadmap/activities/:id/complete', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const activity = db
        .prepare('SELECT id, status, roadmap_id FROM roadmap_activities WHERE id = ? AND user_id = ?')
        .get(req.params.id, userId) as
        | { id: string; status: string; roadmap_id: string }
        | undefined;

      if (!activity) {
        res.status(404).json({ error: 'Roadmap activity not found.' });
        return;
      }

      const nextStatus = activity.status === 'completed' ? 'pending' : 'completed';
      db.prepare(
        `UPDATE roadmap_activities
         SET status = ?,
             completed_at = CASE WHEN ? = 'completed' THEN datetime('now') ELSE NULL END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextStatus, nextStatus, activity.id);

      db.prepare("UPDATE career_roadmaps SET updated_at = datetime('now') WHERE id = ?").run(
        activity.roadmap_id
      );

      safeSyncUserPassport(userId);
      logAudit(userId, 'toggle_roadmap_activity', 'roadmap_activities', activity.id);
      res.json(getRoadmapForUser(userId));
    } catch (err) {
      sendRouteError(res, err, 'Failed to update roadmap activity.');
    }
  });

  router.post('/roadmap/activities/:id/submit', requireAuth, (req, res) => {
    try {
      const parsed = SubmitActivitySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid submission.' });
        return;
      }

      const userId = req.user!.id;
      const activity = db
        .prepare(
          'SELECT id, skill_id, title, roadmap_id FROM roadmap_activities WHERE id = ? AND user_id = ?'
        )
        .get(req.params.id, userId) as
        | { id: string; skill_id: string | null; title: string; roadmap_id: string }
        | undefined;

      if (!activity) {
        res.status(404).json({ error: 'Roadmap activity not found.' });
        return;
      }

      db.prepare(
        `UPDATE roadmap_activities
         SET status = 'completed',
             submission_notes = ?,
             score = COALESCE(?, score),
             completed_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        parsed.data.submissionNotes,
        typeof parsed.data.selfConfidenceScore === 'number'
          ? parsed.data.selfConfidenceScore
          : null,
        activity.id
      );

      if (typeof parsed.data.selfConfidenceScore === 'number') {
        rebalanceRoadmapOnAssessment(
          userId,
          activity.skill_id,
          parsed.data.selfConfidenceScore,
          activity.title
        );
      }

      syncCareerIntelligence(userId);
      safeSyncUserPassport(userId);
      logAudit(userId, 'submit_roadmap_activity', 'roadmap_activities', activity.id);
      res.json(getRoadmapForUser(userId));
    } catch (err) {
      sendRouteError(res, err, 'Failed to save roadmap submission.');
    }
  });

  router.get('/company-intelligence', requireAuth, (req, res) => {
    try {
      const existing = db
        .prepare('SELECT matrix_json, updated_at FROM job_intelligence_profiles WHERE user_id = ?')
        .get(req.user!.id) as { matrix_json: string; updated_at: string } | undefined;

      if (existing) {
        res.json({ matrix: JSON.parse(existing.matrix_json), updatedAt: existing.updated_at });
        return;
      }

      const built = buildCompanyIntelligence(req.user!.id);
      if (!built) {
        res.status(400).json({
          error: 'Configure your Target Role and Employer in Stage S2 to inspect Company Intelligence.',
        });
        return;
      }
      res.json({ matrix: built, updatedAt: new Date().toISOString() });
    } catch (err) {
      sendRouteError(res, err, 'Failed to load company intelligence.');
    }
  });

  router.post('/company-intelligence/analyze', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const { targetCompanyName, targetCompanyType, targetJobTitle, targetJobDescription } =
        (req.body ?? {}) as {
          targetCompanyName?: string;
          targetCompanyType?: 'service' | 'product' | 'core';
          targetJobTitle?: string;
          targetJobDescription?: string;
        };

      if (
        targetCompanyName ||
        targetCompanyType ||
        targetJobTitle ||
        typeof targetJobDescription === 'string'
      ) {
        db.prepare(
          `UPDATE profiles
           SET target_company_name = COALESCE(NULLIF(?, ''), target_company_name),
               target_company_type = COALESCE(NULLIF(?, ''), target_company_type),
               target_job_title = COALESCE(NULLIF(?, ''), target_job_title),
               target_job_description = CASE WHEN ? IS NOT NULL THEN ? ELSE target_job_description END,
               updated_at = datetime('now')
           WHERE user_id = ?`
        ).run(
          targetCompanyName?.trim() || '',
          targetCompanyType || '',
          targetJobTitle?.trim() || '',
          typeof targetJobDescription === 'string' ? '1' : null,
          typeof targetJobDescription === 'string' ? targetJobDescription.trim() : '',
          userId
        );
      }

      const matrix = buildCompanyIntelligence(userId);
      if (!matrix) {
        res.status(400).json({
          error: 'Complete Stage S2 (Profile & Target Role) before running Company Intelligence.',
        });
        return;
      }
      logAudit(userId, 'analyze_company_intelligence', 'job_intelligence_profiles', userId);
      res.json({ matrix, updatedAt: new Date().toISOString() });
    } catch (err) {
      sendRouteError(res, err, 'Failed to analyze job intelligence.');
    }
  });

  return router;
}
