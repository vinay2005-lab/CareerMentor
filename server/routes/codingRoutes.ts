import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { requireAuth, sendRouteError } from '../lib/security.ts';
import {
  recordAssessmentExplanation,
  syncCareerIntelligence,
} from '../services/careerIntelligence.ts';
import {
  CODING_CHALLENGES,
  evaluateCodingSubmission,
  type SupportedCodingLanguage,
} from '../services/codingEngine.ts';
import { enqueueNotification } from '../services/notificationService.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';
import { rebalanceRoadmapOnAssessment } from '../services/roadmapEngine.ts';

const SubmitCodeSchema = z.object({
  challengeId: z.string().trim().min(1),
  language: z.enum(['javascript', 'typescript', 'python', 'c', 'cpp', 'sql', 'java']),
  code: z.string().min(1, 'Code submission cannot be empty.').max(20000),
  sessionId: z.string().optional(),
});

export function createCodingRouter(): express.Router {
  const router = express.Router();

  router.get('/coding/challenges', requireAuth, (_req, res) => {
    res.json({
      challenges: CODING_CHALLENGES.map((c) => ({
        id: c.id,
        title: c.title,
        skillId: c.skillId,
        difficulty: c.difficulty,
        prompt: c.prompt,
        supportedLanguages: c.supportedLanguages,
        fnName: c.fnName,
        schemaSummary: c.schemaSummary,
        starterByLang: c.starterByLang,
        visibleTests: c.tests
          .filter((t) => !t.hidden)
          .map((t) => ({ name: t.name })),
        hiddenCount: c.tests.filter((t) => t.hidden).length,
        totalTests: c.tests.length,
      })),
    });
  });

  router.post('/coding/submit', requireAuth, async (req, res) => {
    try {
      const parsed = SubmitCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coding submission.' });
        return;
      }

      const userId = req.user!.id;
      const result = await evaluateCodingSubmission({
        challengeId: parsed.data.challengeId,
        language: parsed.data.language as SupportedCodingLanguage,
        code: parsed.data.code,
      });

      const submissionId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO coding_submissions
         (id, user_id, session_id, challenge_id, language, code, passed_count, total_count, hidden_passed, hidden_total, execution_ms, time_complexity, space_complexity, quality_notes_json, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        submissionId,
        userId,
        parsed.data.sessionId ?? null,
        result.challengeId,
        result.language,
        parsed.data.code,
        result.passedCount,
        result.totalCount,
        result.hiddenPassed,
        result.hiddenTotal,
        result.executionMs,
        result.timeComplexity,
        result.spaceComplexity,
        JSON.stringify(result.qualityNotes),
        result.runtimeStatus
      );

      if (result.runtimeStatus === 'executed') {
        const pct = Math.round((result.passedCount / Math.max(1, result.totalCount)) * 100);
        recordAssessmentExplanation({
          userId,
          assessmentType: 'coding',
          referenceId: submissionId,
          score: result.passedCount,
          maxScore: result.totalCount,
          criteria: [
            {
              name: 'Visible Test Cases',
              score: result.visiblePassed,
              max: result.visibleTotal,
              note: `${result.visiblePassed}/${result.visibleTotal} visible test assertions passed.`,
            },
            {
              name: 'Hidden Edge Cases',
              score: result.hiddenPassed,
              max: result.hiddenTotal,
              note: `${result.hiddenPassed}/${result.hiddenTotal} hidden edge cases passed.`,
            },
          ],
          supportingEvidence: [
            `Language: ${result.language.toUpperCase()} · Complexity: ${result.timeComplexity}`,
            ...result.qualityNotes,
          ],
          missingEvidence:
            result.passedCount < result.totalCount
              ? [`${result.totalCount - result.passedCount} test case(s) failed`]
              : [],
          explanation: `Executed ${result.language.toUpperCase()} submission for "${result.challengeTitle}" (${result.executionMs}ms): ${result.passedCount}/${result.totalCount} total tests passed.`,
          confidenceLevel: result.totalCount >= 3 ? 'high' : 'medium',
          modelVersion: `sandbox-${result.language}`,
          rubricVersion: 'coding-v1.0',
        });

        syncCareerIntelligence(userId);
        rebalanceRoadmapOnAssessment(
          userId,
          result.skillId,
          pct,
          `${result.language.toUpperCase()} Coding Lab`
        );

        if (pct < 60) {
          enqueueNotification({
            userId,
            category: 'learning',
            title: 'Roadmap Updated from Coding Lab',
            body: `Scored ${pct}% on ${result.challengeTitle}. A remedial practice task was scheduled.`,
            dedupeKey: `coding_low:${submissionId}`,
          });
        }
        safeSyncUserPassport(userId);
      }

      logAudit(userId, 'submit_coding_assessment', 'coding_submissions', submissionId);
      res.status(201).json({ submissionId, result });
    } catch (err) {
      sendRouteError(res, err, 'Coding evaluation failed.');
    }
  });

  router.get('/coding/submissions', requireAuth, (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT id, challenge_id, language, passed_count, total_count, hidden_passed, hidden_total,
                  execution_ms, time_complexity, space_complexity, quality_notes_json, status, created_at
           FROM coding_submissions
           WHERE user_id = ?
           ORDER BY created_at DESC LIMIT 25`
        )
        .all(req.user!.id) as Array<Record<string, unknown>>;

      res.json({
        submissions: rows.map((r) => ({
          ...r,
          qualityNotes: JSON.parse(String(r.quality_notes_json || '[]')),
        })),
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to fetch coding submissions.');
    }
  });

  return router;
}
