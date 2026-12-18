import crypto from 'node:crypto';
import express from 'express';
import { db } from '../db.ts';
import {
  getJourneyMap,
  setStageState,
  unlockStageIfLocked,
} from '../gating.ts';
import { gateGuard, requireAuth } from '../lib/security.ts';
import {
  recomputeUserSkillGaps,
  recordSkillGapSnapshot,
} from '../lib/skills.ts';
import {
  ASSESSMENT_VERSION,
  recordAssessmentExplanation,
  syncCareerIntelligence,
} from '../services/careerIntelligence.ts';
import { rebalanceRoadmapOnAssessment } from '../services/roadmapEngine.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';

export function createLearningRouter(): express.Router {
  const router = express.Router();

  // --- Skill Gaps & Learning (S6, S7) ---
  router.get('/gaps', requireAuth, gateGuard('S5'), (req, res) => {
    const userId = req.user!.id;
    recomputeUserSkillGaps(userId);
    recordSkillGapSnapshot(userId, 'Baseline', null, null);

    const gaps = db
      .prepare(
        `SELECT g.*, s.name as skill_name, s.category, s.status as skill_status, s.freshness_date,
                rs.importance, rs.expected_depth,
                sig.source as signal_source, sig.summary as signal_summary
         FROM user_skill_gaps g
         JOIN skills s ON s.id = g.skill_id
         JOIN role_skills rs ON rs.role_id = g.role_id AND rs.skill_id = g.skill_id
         LEFT JOIN industry_signals sig ON sig.skill_id = s.id
         WHERE g.user_id = ?
         ORDER BY g.gap_score DESC, rs.importance DESC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    // Viewing gap map satisfies S6 exit condition -> unlocks S7 and S8
    setStageState(userId, 'S6', 'done', true);
    unlockStageIfLocked(userId, 'S7');
    unlockStageIfLocked(userId, 'S8');

    res.json({
      gaps: gaps.map((g) => ({
        ...g,
        evidence: JSON.parse(String(g.evidence_json || '{}')),
      })),
      journey: getJourneyMap(userId),
    });
  });

  router.get('/lessons', requireAuth, gateGuard('S6'), (req, res) => {
    const userId = req.user!.id;
    const profile = db
      .prepare('SELECT target_role_id FROM profiles WHERE user_id = ?')
      .get(userId) as { target_role_id: string } | undefined;

    const lessons = db
      .prepare(
        `SELECT l.*, s.name as skill_name, s.status as skill_status,
                COALESCE(um.score, 0) as mastery_score,
                COALESCE(g.gap_score, 0) as gap_score
         FROM lessons l
         JOIN skills s ON s.id = l.skill_id
         JOIN role_skills rs ON rs.skill_id = l.skill_id AND rs.role_id = ?
         LEFT JOIN user_mastery um ON um.user_id = ? AND um.skill_id = l.skill_id
         LEFT JOIN user_skill_gaps g ON g.user_id = ? AND g.skill_id = l.skill_id AND g.role_id = rs.role_id
         ORDER BY gap_score DESC, l.title ASC`
      )
      .all(profile?.target_role_id ?? '', userId, userId) as Array<Record<string, unknown>>;

    const quizStmt = db.prepare(
      'SELECT id, lesson_id, question, options_json, answer_index, explanation FROM quizzes WHERE lesson_id = ?'
    );
    const attemptStmt = db.prepare(
      'SELECT selected_index, correct, taken_at FROM quiz_attempts WHERE user_id = ? AND quiz_id = ? ORDER BY taken_at DESC LIMIT 1'
    );

    const enriched = lessons.map((l) => {
      const quizzes = (quizStmt.all(String(l.id)) as Array<Record<string, unknown>>).map((q) => {
        const lastAttempt = attemptStmt.get(userId, String(q.id)) as
          | { selected_index: number; correct: number; taken_at: string }
          | undefined;
        return {
          id: q.id,
          question: q.question,
          options: JSON.parse(String(q.options_json)),
          answer_index: q.answer_index,
          explanation: q.explanation,
          lastAttempt: lastAttempt
            ? {
                selectedIndex: lastAttempt.selected_index,
                correct: Boolean(lastAttempt.correct),
                takenAt: lastAttempt.taken_at,
              }
            : null,
        };
      });
      return { ...l, quizzes };
    });

    res.json({ lessons: enriched });
  });

  router.post('/quizzes/:id/attempt', requireAuth, gateGuard('S6'), (req, res) => {
    const userId = req.user!.id;
    const quizId = req.params.id;
    const { selectedIndex } = req.body as { selectedIndex?: number };

    if (typeof selectedIndex !== 'number') {
      res.status(400).json({ error: 'selectedIndex is required.' });
      return;
    }

    const quiz = db
      .prepare(
        `SELECT q.id, q.lesson_id, q.answer_index, q.explanation, l.skill_id
         FROM quizzes q
         JOIN lessons l ON l.id = q.lesson_id
         WHERE q.id = ?`
      )
      .get(quizId) as
      | { id: string; lesson_id: string; answer_index: number; explanation: string; skill_id: string }
      | undefined;

    if (!quiz) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }

    const correct = selectedIndex === quiz.answer_index;
    db.prepare(
      'INSERT INTO quiz_attempts (id, user_id, quiz_id, selected_index, correct) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), userId, quizId, selectedIndex, correct ? 1 : 0);

    const skillQuizzes = db
      .prepare(
        `SELECT q.id
         FROM quizzes q
         JOIN lessons l ON l.id = q.lesson_id
         WHERE l.skill_id = ?`
      )
      .all(quiz.skill_id) as Array<{ id: string }>;

    let passedCount = 0;
    for (const sq of skillQuizzes) {
      const latest = db
        .prepare(
          'SELECT correct FROM quiz_attempts WHERE user_id = ? AND quiz_id = ? ORDER BY taken_at DESC LIMIT 1'
        )
        .get(userId, sq.id) as { correct: number } | undefined;
      if (latest?.correct === 1) passedCount += 1;
    }
    const masteryScore =
      skillQuizzes.length > 0 ? Math.round((passedCount / skillQuizzes.length) * 100) : 0;

    db.prepare(`
      INSERT INTO user_mastery (user_id, skill_id, score, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, skill_id) DO UPDATE SET
        score = excluded.score,
        updated_at = datetime('now')
    `).run(userId, quiz.skill_id, masteryScore);

    recomputeUserSkillGaps(userId);
    setStageState(userId, 'S7', 'done', true);

    recordAssessmentExplanation({
      userId,
      assessmentType: 'quiz',
      referenceId: quizId,
      score: masteryScore,
      maxScore: 100,
      criteria: [{ name: 'Quiz Mastery', score: masteryScore, max: 100, note: `${passedCount}/${skillQuizzes.length} questions passed.` }],
      supportingEvidence: correct ? ['Latest answer matched expected solution.'] : [],
      missingEvidence: correct ? [] : ['Latest attempt missed target concept; review explanation.'],
      explanation: `Stage S7 mastery check updated ${quiz.skill_id} score to ${masteryScore}%.`,
      confidenceLevel: skillQuizzes.length >= 2 ? 'high' : 'medium',
      modelVersion: 'deterministic-quiz',
      rubricVersion: ASSESSMENT_VERSION,
    });
    syncCareerIntelligence(userId);
    rebalanceRoadmapOnAssessment(userId, quiz.skill_id, masteryScore, 'Mastery Quiz');
    safeSyncUserPassport(userId);

    res.json({
      correct,
      correctIndex: quiz.answer_index,
      explanation: quiz.explanation,
      masteryScore,
      journey: getJourneyMap(userId),
    });
  });

  return router;
}
