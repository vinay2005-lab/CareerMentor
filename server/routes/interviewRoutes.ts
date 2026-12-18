import crypto from 'node:crypto';
import express from 'express';
import {
  generateInterviewQuestion,
  generatePostInterviewReport,
  sanitizeUntrustedText,
  scoreInterviewAnswer,
  synthesizeHumanSpeech,
  synthesizeHumanSpeechStream,
} from '../aiGateway.ts';
import { db } from '../db.ts';
import {
  getJourneyMap,
  logAudit,
  setStageState,
  unlockStageIfLocked,
} from '../gating.ts';
import { gateGuard, requireAuth, sendRouteError } from '../lib/security.ts';
import {
  computeHistoricalGapSummary,
  recomputeUserSkillGaps,
  recordSkillGapSnapshot,
} from '../lib/skills.ts';
import { aiEndpointLimiter } from '../middleware/rateLimit.ts';
import {
  ASSESSMENT_VERSION,
  recordAssessmentExplanation,
  syncCareerIntelligence,
} from '../services/careerIntelligence.ts';
import { enqueueNotification } from '../services/notificationService.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';
import type {
  CompanyType,
  InterviewerPersonality,
  ParsedResumeData,
  RoundType,
  SpeechDeliveryMetrics,
  TelemetryConsentOptions,
} from '../types.ts';

const ALLOWED_PERSONALITIES = new Set<InterviewerPersonality>([
  'friendly',
  'senior_engineer',
  'strict_evaluator',
  'hr_behavioral',
]);

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getEnrichedSessionRounds(sessionId: string) {
  const rounds = db
    .prepare('SELECT * FROM interview_rounds WHERE session_id = ? ORDER BY round_type ASC')
    .all(sessionId) as Array<Record<string, unknown>>;

  const turnsStmt = db.prepare('SELECT * FROM turns WHERE round_id = ? ORDER BY seq ASC');
  const scoreStmt = db.prepare('SELECT * FROM turn_scores WHERE turn_id = ?');
  const pressureStmt = db.prepare('SELECT * FROM pressure_events WHERE round_id = ?');

  return rounds.map((rnd) => {
    const turns = (turnsStmt.all(String(rnd.id)) as Array<Record<string, unknown>>).map((t) => {
      const sc = scoreStmt.get(String(t.id)) as Record<string, unknown> | undefined;
      return {
        ...t,
        rubric: safeJsonParse(t.rubric_json, {}),
        delivery_metrics: safeJsonParse<SpeechDeliveryMetrics | null>(t.delivery_metrics_json, null),
        visual_summary: safeJsonParse<Record<string, unknown> | null>(t.visual_summary_json, null),
        score: sc
          ? {
              ...sc,
              rubric_hits: safeJsonParse(sc.rubric_hits_json, []),
            }
          : null,
      };
    });
    const pressureEvents = pressureStmt.all(String(rnd.id));
    return {
      ...rnd,
      plan: safeJsonParse(rnd.plan_json, {}),
      turns,
      pressureEvents,
    };
  });
}

async function initializeRoundFirstTurn(params: {
  userId: string;
  roundId: string;
  roundType: RoundType;
  resumeVersionId: string;
  roleId: string;
  roleName: string;
  roleCategory: string;
  companyType: CompanyType;
  targetCompanyName?: string;
  targetJobTitle?: string;
  targetJobDescription?: string;
  difficulty: string;
  pressureLevel: string;
  interviewerPersonality?: InterviewerPersonality;
  fastBudgetMs?: number;
}) {
  const {
    userId,
    roundId,
    roundType,
    resumeVersionId,
    roleId,
    roleName,
    roleCategory,
    companyType,
    targetCompanyName,
    targetJobTitle,
    targetJobDescription,
    difficulty,
    pressureLevel,
    interviewerPersonality,
    fastBudgetMs,
  } = params;

  const existingTurns = db
    .prepare('SELECT * FROM turns WHERE round_id = ? ORDER BY seq ASC')
    .all(roundId) as Array<Record<string, unknown>>;

  if (existingTurns.length > 0) {
    return { existingTurns, turn: null };
  }

  const resumeItems = db
    .prepare('SELECT id, type, title, text FROM resume_items WHERE version_id = ?')
    .all(resumeVersionId) as Array<{
    id: string;
    type: string;
    title: string;
    text: string;
  }>;

  const topGaps = db
    .prepare(
      `SELECT g.skill_id as skillId, s.name as skillName, g.gap_score as gapScore
       FROM user_skill_gaps g
       JOIN skills s ON s.id = g.skill_id
       WHERE g.user_id = ? AND g.role_id = ?
       ORDER BY g.gap_score DESC`
    )
    .all(userId, roleId) as Array<{
    skillId: string;
    skillName: string;
    gapScore: number;
  }>;

  const pastQuestionRows = db
    .prepare(
      `SELECT t.question
       FROM turns t
       JOIN interview_rounds ir ON ir.id = t.round_id
       JOIN interview_sessions iss ON iss.id = ir.session_id
       WHERE iss.user_id = ?
       ORDER BY t.rowid DESC
       LIMIT 30`
    )
    .all(userId) as Array<{ question: string }>;
  const previousAskedQuestions = pastQuestionRows.map((r) => r.question).filter(Boolean);

  const attemptRow = db
    .prepare('SELECT COUNT(*) as cnt FROM interview_sessions WHERE user_id = ?')
    .get(userId) as { cnt: number };
  const sessionAttemptNo = Math.max(1, Number(attemptRow?.cnt ?? 1));

  const usedScenarioRows = db
    .prepare(
      `SELECT DISTINCT pe.scenario_id
       FROM pressure_events pe
       JOIN interview_rounds ir ON ir.id = pe.round_id
       JOIN interview_sessions iss ON iss.id = ir.session_id
       WHERE iss.user_id = ? AND pe.scenario_id IS NOT NULL`
    )
    .all(userId) as Array<{ scenario_id: string }>;
  const usedScenarioIds = new Set(usedScenarioRows.map((r) => r.scenario_id));

  const roleRoundScenarios = db
    .prepare(
      'SELECT * FROM scenarios WHERE role_id = ? AND round_type = ? AND (user_id IS NULL OR user_id = ?) ORDER BY RANDOM()'
    )
    .all(roleId, roundType, userId) as Array<{ id: string; text: string; pressure_type: string }>;
  const roleAllScenarios = db
    .prepare(
      'SELECT * FROM scenarios WHERE role_id = ? AND (user_id IS NULL OR user_id = ?) ORDER BY RANDOM()'
    )
    .all(roleId, userId) as Array<{ id: string; text: string; pressure_type: string }>;
  const candidateScenarios = [...roleRoundScenarios, ...roleAllScenarios];
  const scenario =
    candidateScenarios.find((s) => !usedScenarioIds.has(s.id)) ?? candidateScenarios[0];

  const effPersonality: InterviewerPersonality =
    interviewerPersonality && ALLOWED_PERSONALITIES.has(interviewerPersonality)
      ? interviewerPersonality
      : roundType === 'R4'
      ? 'hr_behavioral'
      : 'friendly';

  const q = await generateInterviewQuestion({
    roleName,
    roleCategory,
    companyType,
    targetCompanyName,
    targetJobTitle,
    targetJobDescription,
    roundType,
    difficulty,
    pressureLevel,
    interviewerPersonality: effPersonality,
    seq: 1,
    sessionAttemptNo,
    resumeItems,
    topGaps,
    priorTurns: [],
    previousAskedQuestions,
    scenarioText: scenario?.text,
    fastBudgetMs,
  });

  const turnId = crypto.randomUUID();
  db.prepare(
    "UPDATE interview_rounds SET status = 'in_progress', started_at = datetime('now') WHERE id = ?"
  ).run(roundId);

  db.prepare(
    `INSERT INTO turns (id, round_id, seq, question, interviewer_ack, skill_id, source_item_id, rubric_json)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?)`
  ).run(
    turnId,
    roundId,
    q.question,
    q.acknowledgment,
    q.targetSkillId,
    q.sourceItemId,
    JSON.stringify({
      criteria: q.rubric,
      questionType: q.questionType,
      mcqOptions: q.mcqOptions,
      mcqAnswerIndex: q.mcqAnswerIndex,
      acknowledgment: q.acknowledgment,
      adaptiveDifficulty: q.adaptiveDifficultyNote,
      interviewerPersonality: effPersonality,
    })
  );

  if (q.pressureCue && (roundType === 'R3' || pressureLevel === 'High')) {
    db.prepare(
      `INSERT INTO pressure_events (id, round_id, scenario_id, type, prompt_text)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      roundId,
      scenario?.id ?? null,
      scenario?.pressure_type ?? 'follow_up_constraint',
      q.pressureCue
    );
  }

  return {
    existingTurns: null,
    turn: {
      id: turnId,
      seq: 1,
      acknowledgment: q.acknowledgment,
      question: q.question,
      questionType: q.questionType,
      mcqOptions: q.mcqOptions ?? null,
      pressureCue: q.pressureCue ?? null,
    },
  };
}

export function createInterviewRouter(
  getLatestResumeBundle: (userId: string) => unknown
): express.Router {
  const router = express.Router();

  // --- Interview Setup, Rounds, Turns & Reports (S8, S9, S10) ---
  router.get('/sessions', requireAuth, gateGuard('S7'), (req, res) => {
    const userId = req.user!.id;
    const sessions = db
      .prepare(
        `SELECT iss.*, r.name as role_name, rep.id as report_id, rep.overall_score
         FROM interview_sessions iss
         JOIN roles r ON r.id = iss.role_id
         LEFT JOIN reports rep ON rep.session_id = iss.id
         WHERE iss.user_id = ?
         ORDER BY iss.started_at DESC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    res.json({
      sessions: sessions.map((s) => ({
        ...s,
        selected_rounds: JSON.parse(String(s.selected_rounds_json || '[]')),
        device_check: JSON.parse(String(s.device_check_json || '{}')),
      })),
    });
  });

  router.post('/sessions', requireAuth, gateGuard('S7'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const {
        rounds,
        difficulty,
        pressureLevel,
        interviewerPersonality,
        deviceCheck,
        consentAccepted,
        telemetryConsent,
        privacyMode,
        calibrationSummary,
      } = req.body as {
        rounds?: RoundType[];
        difficulty?: string;
        pressureLevel?: string;
        interviewerPersonality?: InterviewerPersonality;
        deviceCheck?: { micReady: boolean; cameraEnabled: boolean; mode: 'voice_video' | 'audio_only' | 'text_fallback' };
        consentAccepted?: boolean;
        telemetryConsent?: Partial<TelemetryConsentOptions>;
        privacyMode?: string;
        calibrationSummary?: Record<string, unknown>;
      };

      if (!consentAccepted) {
        res.status(400).json({ error: 'Interview consent and cue-only notice must be confirmed.' });
        return;
      }

      const validRounds: RoundType[] = ['R1', 'R2', 'R3', 'R4', 'R5'];
      const selectedRounds = (Array.isArray(rounds) && rounds.length > 0 ? rounds : validRounds).filter(
        (r): r is RoundType => validRounds.includes(r)
      );
      if (selectedRounds.length === 0) {
        res.status(400).json({ error: 'Select at least one interview round (R1-R5).' });
        return;
      }

      const profile = db
        .prepare(
          `SELECT p.target_role_id, p.target_company_type, p.target_company_name, p.target_job_title, p.target_job_description,
                  r.name as role_name, r.category as role_category
           FROM profiles p
           JOIN roles r ON r.id = p.target_role_id
           WHERE p.user_id = ?`
        )
        .get(userId) as
        | {
            target_role_id: string;
            target_company_type: CompanyType;
            target_company_name?: string;
            target_job_title?: string;
            target_job_description?: string;
            role_name: string;
            role_category: string;
          }
        | undefined;
      const baseline = db
        .prepare(
          `SELECT rv.id as version_id
           FROM resume_versions rv
           JOIN resumes r ON r.id = rv.resume_id
           WHERE r.user_id = ? AND rv.is_baseline = 1
           ORDER BY rv.version_no DESC LIMIT 1`
        )
        .get(userId) as { version_id: string } | undefined;

      if (!profile || !baseline) {
        res.status(403).json({
          error: 'Passing baseline resume (S5) is required before starting an interview session.',
          code: 'GATE_LOCKED',
          missingStep: 'S5: Resume Correction Gate',
        });
        return;
      }

      const sessionId = crypto.randomUUID();
      const companyType = profile.target_company_type;
      const effDifficulty = difficulty || 'Standard';
      const effPressure = pressureLevel || 'Moderate';
      const effPersonality: InterviewerPersonality =
        interviewerPersonality && ALLOWED_PERSONALITIES.has(interviewerPersonality)
          ? interviewerPersonality
          : 'friendly';
      const effPrivacyMode =
        privacyMode || (deviceCheck?.mode === 'text_fallback' ? 'accessible_text' : deviceCheck?.mode === 'audio_only' ? 'audio_only' : 'standard');
      const normalizedConsent: TelemetryConsentOptions = {
        visualTrackingConsent: Boolean(telemetryConsent?.visualTrackingConsent ?? deviceCheck?.cameraEnabled),
        speechAnalysisConsent: Boolean(telemetryConsent?.speechAnalysisConsent ?? deviceCheck?.micReady),
        integrityMonitoringConsent: Boolean(telemetryConsent?.integrityMonitoringConsent ?? true),
        datasetOptInConsent: Boolean(telemetryConsent?.datasetOptInConsent ?? false),
        rawVideoRetention: false,
        accessibleNonCameraMode: Boolean(telemetryConsent?.accessibleNonCameraMode ?? (deviceCheck?.mode !== 'voice_video')),
      };

      const roundWeights: Record<RoundType, number> =
        companyType === 'service'
          ? { R1: 0.3, R2: 0.2, R3: 0.15, R4: 0.25, R5: 0.1 }
          : companyType === 'product'
          ? { R1: 0.1, R2: 0.35, R3: 0.35, R4: 0.12, R5: 0.08 }
          : { R1: 0.15, R2: 0.35, R3: 0.3, R4: 0.12, R5: 0.08 };

      const targetTurnsByRound: Record<RoundType, number> = {
        R1: 2,
        R2: 2,
        R3: 2,
        R4: 2,
        R5: 1,
      };

      const roundIds: Record<string, string> = {};
      db.exec('BEGIN');
      try {
        db.prepare(
          `INSERT INTO interview_sessions (
             id, user_id, resume_version_id, role_id, company_type, difficulty, pressure_level,
             interviewer_personality, telemetry_consent_json, privacy_mode, calibration_summary_json,
             selected_rounds_json, device_check_json, status
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_progress')`
        ).run(
          sessionId,
          userId,
          baseline.version_id,
          profile.target_role_id,
          companyType,
          effDifficulty,
          effPressure,
          effPersonality,
          JSON.stringify(normalizedConsent),
          effPrivacyMode,
          JSON.stringify(calibrationSummary ?? {}),
          JSON.stringify(selectedRounds),
          JSON.stringify(deviceCheck || { micReady: false, cameraEnabled: false, mode: 'text_fallback' })
        );

        db.prepare(
          `INSERT INTO interview_telemetry_summary (session_id, calibration_json, privacy_json)
           VALUES (?, ?, ?)`
        ).run(sessionId, JSON.stringify(calibrationSummary ?? {}), JSON.stringify(normalizedConsent));

        const roundInsert = db.prepare(
          `INSERT INTO interview_rounds (id, session_id, round_type, plan_json, status)
           VALUES (?, ?, ?, ?, 'pending')`
        );
        for (const r of selectedRounds) {
          const rid = crypto.randomUUID();
          roundIds[r] = rid;
          roundInsert.run(
            rid,
            sessionId,
            r,
            JSON.stringify({ weight: roundWeights[r], targetTurns: targetTurnsByRound[r] })
          );
        }

        setStageState(userId, 'S8', 'done', true);
        unlockStageIfLocked(userId, 'S9');
        logAudit(userId, 'create_interview_session', 'interview_sessions', sessionId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const firstRoundType = selectedRounds[0];
      await initializeRoundFirstTurn({
        userId,
        roundId: roundIds[firstRoundType],
        roundType: firstRoundType,
        resumeVersionId: baseline.version_id,
        roleId: profile.target_role_id,
        roleName: profile.role_name,
        roleCategory: profile.role_category,
        companyType,
        targetCompanyName: profile.target_company_name,
        targetJobTitle: profile.target_job_title,
        targetJobDescription: profile.target_job_description,
        difficulty: effDifficulty,
        pressureLevel: effPressure,
        interviewerPersonality: effPersonality,
        fastBudgetMs: 1650,
      });

      res.status(201).json({
        sessionId,
        interviewerPersonality: effPersonality,
        journey: getJourneyMap(userId),
        rounds: getEnrichedSessionRounds(sessionId),
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to create session.');
    }
  });

  router.get('/sessions/:id', requireAuth, gateGuard('S8'), (req, res) => {
    const userId = req.user!.id;
    const session = db
      .prepare(
        `SELECT iss.*, r.name as role_name
         FROM interview_sessions iss
         JOIN roles r ON r.id = iss.role_id
         WHERE iss.id = ? AND iss.user_id = ?`
      )
      .get(req.params.id, userId) as Record<string, unknown> | undefined;

    if (!session) {
      res.status(404).json({ error: 'Interview session not found.' });
      return;
    }

    res.json({
      session: {
        ...session,
        selected_rounds: JSON.parse(String(session.selected_rounds_json || '[]')),
        device_check: JSON.parse(String(session.device_check_json || '{}')),
      },
      rounds: getEnrichedSessionRounds(req.params.id),
    });
  });

  router.post('/sessions/:id/rounds/:r/start', requireAuth, gateGuard('S8'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const sessionId = req.params.id;
      const roundType = req.params.r as RoundType;

      const session = db
        .prepare(
          `SELECT iss.*, r.name as role_name, r.category as role_category
           FROM interview_sessions iss
           JOIN roles r ON r.id = iss.role_id
           WHERE iss.id = ? AND iss.user_id = ?`
        )
        .get(sessionId, userId) as
        | {
            id: string;
            resume_version_id: string;
            role_id: string;
            role_name: string;
            role_category: string;
            company_type: CompanyType;
            difficulty: string;
            pressure_level: string;
          }
        | undefined;

      if (!session) {
        res.status(404).json({ error: 'Interview session not found.' });
        return;
      }

      const round = db
        .prepare('SELECT * FROM interview_rounds WHERE session_id = ? AND round_type = ?')
        .get(sessionId, roundType) as
        | { id: string; status: string; plan_json: string }
        | undefined;

      if (!round) {
        res.status(404).json({ error: `Round ${roundType} is not part of this session.` });
        return;
      }

      const userProfile = db
        .prepare('SELECT target_company_name, target_job_title, target_job_description FROM profiles WHERE user_id = ?')
        .get(userId) as
        | { target_company_name?: string; target_job_title?: string; target_job_description?: string }
        | undefined;

      const result = await initializeRoundFirstTurn({
        userId,
        roundId: round.id,
        roundType,
        resumeVersionId: session.resume_version_id,
        roleId: session.role_id,
        roleName: session.role_name,
        roleCategory: session.role_category,
        companyType: session.company_type,
        targetCompanyName: userProfile?.target_company_name,
        targetJobTitle: userProfile?.target_job_title,
        targetJobDescription: userProfile?.target_job_description,
        difficulty: session.difficulty,
        pressureLevel: session.pressure_level,
        interviewerPersonality: (session as Record<string, unknown>).interviewer_personality as InterviewerPersonality | undefined,
        fastBudgetMs: 1650,
      });

      if (result.existingTurns) {
        res.json({
          roundId: round.id,
          turns: result.existingTurns,
          rounds: getEnrichedSessionRounds(sessionId),
        });
        return;
      }

      res.json({
        roundId: round.id,
        turn: result.turn,
        rounds: getEnrichedSessionRounds(sessionId),
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to start round.');
    }
  });

  // Incremental telemetry & privacy endpoints
  router.post('/sessions/:id/telemetry', requireAuth, gateGuard('S8'), (req, res) => {
    try {
      const userId = req.user!.id;
      const sessionId = req.params.id;
      const owned = db
        .prepare('SELECT id, telemetry_consent_json FROM interview_sessions WHERE id = ? AND user_id = ?')
        .get(sessionId, userId) as { id: string; telemetry_consent_json?: string } | undefined;
      if (!owned) {
        res.status(404).json({ error: 'Interview session not found.' });
        return;
      }

      const { calibrationSummary, visualObservations, integrityEvents, privacyUpdate } = req.body as {
        calibrationSummary?: Record<string, unknown>;
        visualObservations?: Array<{
          turnId?: string | null;
          timestampMs: number;
          durationMs?: number;
          category: string;
          patternLabel?: string;
          confidence?: number;
          headYaw?: number | null;
          headPitch?: number | null;
          headRoll?: number | null;
          note?: string;
        }>;
        integrityEvents?: Array<{
          turnId?: string | null;
          eventType: string;
          severity?: string;
          label: string;
          durationMs?: number;
          occurredAtMs: number;
          details?: Record<string, unknown>;
        }>;
        privacyUpdate?: Partial<TelemetryConsentOptions>;
      };

      db.exec('BEGIN');
      try {
        if (calibrationSummary) {
          db.prepare('UPDATE interview_sessions SET calibration_summary_json = ? WHERE id = ?').run(
            JSON.stringify(calibrationSummary),
            sessionId
          );
          db.prepare(
            `INSERT INTO interview_telemetry_summary (session_id, calibration_json, updated_at)
             VALUES (?, ?, datetime('now'))
             ON CONFLICT(session_id) DO UPDATE SET calibration_json = excluded.calibration_json, updated_at = datetime('now')`
          ).run(sessionId, JSON.stringify(calibrationSummary));
        }

        if (privacyUpdate) {
          const curConsent = safeJsonParse<Record<string, unknown>>(owned.telemetry_consent_json, {});
          const merged = { ...curConsent, ...privacyUpdate, rawVideoRetention: false };
          db.prepare('UPDATE interview_sessions SET telemetry_consent_json = ? WHERE id = ?').run(
            JSON.stringify(merged),
            sessionId
          );
          db.prepare(
            `INSERT INTO interview_telemetry_summary (session_id, privacy_json, updated_at)
             VALUES (?, ?, datetime('now'))
             ON CONFLICT(session_id) DO UPDATE SET privacy_json = excluded.privacy_json, updated_at = datetime('now')`
          ).run(sessionId, JSON.stringify(merged));
        }

        if (Array.isArray(visualObservations) && visualObservations.length > 0) {
          const visStmt = db.prepare(
            `INSERT INTO interview_visual_observations
             (id, session_id, turn_id, timestamp_ms, duration_ms, category, pattern_label, confidence, head_yaw, head_pitch, head_roll, note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          for (const v of visualObservations.slice(0, 60)) {
            visStmt.run(
              crypto.randomUUID(),
              sessionId,
              v.turnId ?? null,
              Number(v.timestampMs ?? 0),
              Number(v.durationMs ?? 0),
              String(v.category || 'unavailable'),
              String(v.patternLabel || ''),
              Number(v.confidence ?? 0),
              v.headYaw ?? null,
              v.headPitch ?? null,
              v.headRoll ?? null,
              String(v.note || '')
            );
          }
        }

        if (Array.isArray(integrityEvents) && integrityEvents.length > 0) {
          const intStmt = db.prepare(
            `INSERT INTO interview_integrity_events
             (id, session_id, turn_id, event_type, severity, label, duration_ms, occurred_at_ms, details_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          for (const ev of integrityEvents.slice(0, 80)) {
            intStmt.run(
              crypto.randomUUID(),
              sessionId,
              ev.turnId ?? null,
              String(ev.eventType || 'session_interrupted'),
              String(ev.severity || 'info'),
              String(ev.label || 'Integrity event'),
              Number(ev.durationMs ?? 0),
              Number(ev.occurredAtMs ?? 0),
              JSON.stringify(ev.details ?? {})
            );
          }
        }

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ ok: true });
    } catch (err) {
      sendRouteError(res, err, 'Failed to store interview telemetry.');
    }
  });

  router.delete('/sessions/:id/telemetry', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const sessionId = req.params.id;
      const owned = db
        .prepare('SELECT id FROM interview_sessions WHERE id = ? AND user_id = ?')
        .get(sessionId, userId) as { id: string } | undefined;
      if (!owned) {
        res.status(404).json({ error: 'Interview session not found.' });
        return;
      }

      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM interview_visual_observations WHERE session_id = ?').run(sessionId);
        db.prepare('DELETE FROM interview_integrity_events WHERE session_id = ?').run(sessionId);
        db.prepare('DELETE FROM interview_telemetry_summary WHERE session_id = ?').run(sessionId);
        db.prepare("UPDATE interview_sessions SET calibration_summary_json = '{}' WHERE id = ?").run(sessionId);
        db.prepare(
          `UPDATE turns SET delivery_metrics_json = '{}', visual_summary_json = '{}'
           WHERE round_id IN (SELECT id FROM interview_rounds WHERE session_id = ?)`
        ).run(sessionId);
        db.prepare(
          `DELETE FROM signal_events WHERE turn_id IN (
             SELECT t.id FROM turns t
             JOIN interview_rounds ir ON ir.id = t.round_id
             WHERE ir.session_id = ?
           )`
        ).run(sessionId);
        logAudit(userId, 'delete_session_telemetry', 'interview_sessions', sessionId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ ok: true, telemetryDeleted: true });
    } catch (err) {
      sendRouteError(res, err, 'Failed to delete session telemetry.');
    }
  });

  router.post(
    '/sessions/:id/turns/:turnId/answer',
    requireAuth,
    aiEndpointLimiter,
    gateGuard('S8'),
    async (req, res) => {
      try {
        const userId = req.user!.id;
        const { id: sessionId, turnId } = req.params;
        const {
          transcript,
          durationMs,
          signals,
          sandboxResult,
          deliveryMetrics,
          visualSummary,
          integrityEvents,
        } = req.body as {
          transcript?: string;
          durationMs?: number;
          signals?: Array<{ kind: 'pace' | 'filler' | 'silence' | 'gaze' | 'facial_engagement' | 'posture' | 'lighting'; value: number; label: string; atMs: number }>;
          sandboxResult?: {
            mode: 'js' | 'sql';
            challengeTitle: string;
            passed: number;
            total: number;
            code: string;
          };
          deliveryMetrics?: SpeechDeliveryMetrics | null;
          visualSummary?: {
            calibrationQuality?: string;
            cameraVsScreenSeparable?: boolean;
            validCoveragePct?: number;
            unavailableDurationMs?: number;
            cameraDirectedPct?: number | null;
            screenDirectedPct?: number | null;
            downwardPct?: number | null;
            lateralPct?: number | null;
            offScreenPct?: number | null;
            unavailablePct?: number;
            avgHeadYawDeg?: number | null;
            avgHeadPitchDeg?: number | null;
            avgHeadRollDeg?: number | null;
            multipleFacesFrames?: number;
            poorLightingFrames?: number;
            meanConfidence?: number;
            unreliableReason?: string | null;
            patterns?: Array<{
              patternLabel: string;
              category: string;
              timestampMs: number;
              durationMs: number;
              confidence: number;
              note: string;
            }>;
          } | null;
          integrityEvents?: Array<{
            eventType: string;
            severity?: string;
            label: string;
            durationMs?: number;
            occurredAtMs: number;
            details?: Record<string, unknown>;
          }>;
        };

        if (!transcript || !transcript.trim()) {
          res.status(400).json({ error: 'Answer transcript cannot be empty.' });
          return;
        }

        const turn = db
          .prepare(
            `SELECT t.*, ir.id as round_id, ir.round_type, ir.plan_json, iss.id as session_id,
                    iss.user_id, iss.resume_version_id, iss.role_id, iss.company_type,
                    iss.difficulty, iss.pressure_level, iss.interviewer_personality,
                    r.name as role_name, r.category as role_category
             FROM turns t
             JOIN interview_rounds ir ON ir.id = t.round_id
             JOIN interview_sessions iss ON iss.id = ir.session_id
             JOIN roles r ON r.id = iss.role_id
             WHERE t.id = ? AND iss.id = ? AND iss.user_id = ?`
          )
          .get(turnId, sessionId, userId) as
          | {
              id: string;
              round_id: string;
              round_type: RoundType;
              plan_json: string;
              seq: number;
              question: string;
              rubric_json: string;
              resume_version_id: string;
              role_id: string;
              company_type: CompanyType;
              difficulty: string;
              pressure_level: string;
              interviewer_personality?: InterviewerPersonality;
              role_name: string;
              role_category: string;
            }
          | undefined;

        if (!turn) {
          res.status(404).json({ error: 'Interview turn not found.' });
          return;
        }

        const safeTranscript = sanitizeUntrustedText(transcript).cleanedText;
        const wordCount = safeTranscript.split(/\s+/).filter(Boolean).length;
        const effectiveDurationMs = Math.max(2000, Number(durationMs ?? wordCount * 420));
        const wpm =
          deliveryMetrics && deliveryMetrics.speakingWpm > 0
            ? deliveryMetrics.speakingWpm
            : Math.round((wordCount / (effectiveDurationMs / 60000)) || 120);
        const fillerMatches = safeTranscript.match(/\b(um|uh|er|ah|like|basically|actually|you know|i mean)\b/gi);
        const fillerCount =
          deliveryMetrics && typeof deliveryMetrics.fillerCount === 'number'
            ? deliveryMetrics.fillerCount
            : fillerMatches
            ? fillerMatches.length
            : 0;

        const sigArray = Array.isArray(signals) ? signals : [];
        const silenceSignal = sigArray.find((s) => s.kind === 'silence');
        const effectiveSilenceMs =
          deliveryMetrics && typeof deliveryMetrics.silenceMs === 'number'
            ? deliveryMetrics.silenceMs
            : silenceSignal?.value ?? 0;

        const rubricObj = safeJsonParse<{
          criteria?: string[];
          mcqOptions?: string[];
          mcqAnswerIndex?: number;
        }>(turn.rubric_json, {});

        // Ethical Fairness Boundary: Never forward camera eye-contact, gaze direction,
        // facial expressions, voice pitch, accent, or integrity events into competency or composure scoring.
        const scored = await scoreInterviewAnswer({
          roleName: turn.role_name,
          roundType: turn.round_type,
          question: turn.question,
          rubric: rubricObj.criteria ?? [],
          transcript: safeTranscript,
          pressureLevel: turn.pressure_level,
          sandboxResult: sandboxResult ?? null,
          signalsSummary: {
            wpm,
            fillerCount,
            silenceMs: effectiveSilenceMs,
          },
        });

        const validSignalKinds = new Set([
          'pace',
          'filler',
          'silence',
          'gaze',
          'facial_engagement',
          'posture',
          'lighting',
        ]);

        db.exec('BEGIN');
        try {
          db.prepare(
            `UPDATE turns
             SET transcript = ?, duration_ms = ?, delivery_metrics_json = ?, visual_summary_json = ?, ended_at = datetime('now')
             WHERE id = ?`
          ).run(
            safeTranscript,
            effectiveDurationMs,
            JSON.stringify(deliveryMetrics ?? {}),
            JSON.stringify(visualSummary ?? {}),
            turnId
          );

          db.prepare(
            `INSERT INTO turn_scores (id, turn_id, correctness, depth, structure, specificity, communication, composure, rubric_hits_json, feedback, sandbox_mode, sandbox_passed, sandbox_total, sandbox_code)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            crypto.randomUUID(),
            turnId,
            scored.correctness,
            scored.depth,
            scored.structure,
            scored.specificity,
            scored.communication,
            scored.composure,
            JSON.stringify(scored.rubric_hits),
            scored.feedback,
            sandboxResult?.mode ?? '',
            Number(sandboxResult?.passed ?? 0),
            Number(sandboxResult?.total ?? 0),
            sandboxResult?.code ? sanitizeUntrustedText(sandboxResult.code.slice(0, 4000)).cleanedText : ''
          );

          const sigInsert = db.prepare(
            'INSERT INTO signal_events (id, turn_id, kind, value, label, at_ms) VALUES (?, ?, ?, ?, ?, ?)'
          );
          sigInsert.run(crypto.randomUUID(), turnId, 'pace', wpm, `${wpm} WPM`, effectiveDurationMs);
          sigInsert.run(crypto.randomUUID(), turnId, 'filler', fillerCount, `${fillerCount} filler words`, effectiveDurationMs);
          for (const s of sigArray) {
            if (validSignalKinds.has(s.kind)) {
              sigInsert.run(crypto.randomUUID(), turnId, s.kind, s.value, s.label || '', s.atMs || 0);
            }
          }

          if (visualSummary?.patterns && visualSummary.patterns.length > 0) {
            const obsInsert = db.prepare(
              `INSERT INTO interview_visual_observations
               (id, session_id, turn_id, timestamp_ms, duration_ms, category, pattern_label, confidence, head_yaw, head_pitch, head_roll, note)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            );
            for (const pat of visualSummary.patterns.slice(0, 12)) {
              obsInsert.run(
                crypto.randomUUID(),
                sessionId,
                turnId,
                Number(pat.timestampMs ?? 0),
                Number(pat.durationMs ?? 0),
                String(pat.category || 'unavailable'),
                String(pat.patternLabel || ''),
                Number(pat.confidence ?? 0),
                visualSummary.avgHeadYawDeg ?? null,
                visualSummary.avgHeadPitchDeg ?? null,
                visualSummary.avgHeadRollDeg ?? null,
                String(pat.note || '')
              );
            }
          }

          if (Array.isArray(integrityEvents) && integrityEvents.length > 0) {
            const intInsert = db.prepare(
              `INSERT INTO interview_integrity_events
               (id, session_id, turn_id, event_type, severity, label, duration_ms, occurred_at_ms, details_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            );
            for (const ev of integrityEvents.slice(0, 40)) {
              intInsert.run(
                crypto.randomUUID(),
                sessionId,
                turnId,
                String(ev.eventType || 'session_interrupted'),
                String(ev.severity || 'info'),
                String(ev.label || 'Integrity event'),
                Number(ev.durationMs ?? 0),
                Number(ev.occurredAtMs ?? 0),
                JSON.stringify(ev.details ?? {})
              );
            }
          }

          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        recomputeUserSkillGaps(userId);

        const turnAvgPct = Math.round(
          ((scored.correctness +
            scored.depth +
            scored.structure +
            scored.specificity +
            scored.communication +
            scored.composure) /
            6) *
            10
        );
        recordAssessmentExplanation({
          userId,
          assessmentType: 'interview_turn',
          referenceId: turnId,
          score: turnAvgPct,
          maxScore: 100,
          criteria: [
            { name: 'Correctness', score: scored.correctness, max: 10 },
            { name: 'Depth', score: scored.depth, max: 10 },
            { name: 'Structure', score: scored.structure, max: 10 },
            { name: 'Specificity', score: scored.specificity, max: 10 },
            { name: 'Communication', score: scored.communication, max: 10 },
            { name: 'Composure', score: scored.composure, max: 10 },
          ],
          supportingEvidence: scored.rubric_hits
            .slice(0, 5)
            .map((r) => `${r.criterion} (${r.met ? 'met' : 'partial'}): ${r.note}`),
          missingEvidence: turnAvgPct < 65 ? ['Increase technical specificity and quantified examples.'] : [],
          explanation: scored.feedback || `Round ${turn.round_type} turn #${turn.seq} scored ${turnAvgPct}%.`,
          confidenceLevel: 'high',
          modelVersion: 'gemini-interview-evaluator',
          rubricVersion: ASSESSMENT_VERSION,
        });
        syncCareerIntelligence(userId);
        safeSyncUserPassport(userId);

        const plan = JSON.parse(turn.plan_json || '{"targetTurns":2}') as { targetTurns: number };
        const targetTurns = plan.targetTurns || 2;

        if (turn.seq < targetTurns) {
          const priorTurns = db
            .prepare('SELECT question, transcript FROM turns WHERE round_id = ? ORDER BY seq ASC')
            .all(turn.round_id) as Array<{ question: string; transcript: string }>;
          const resumeItems = db
            .prepare('SELECT id, type, title, text FROM resume_items WHERE version_id = ?')
            .all(turn.resume_version_id) as Array<{
            id: string;
            type: string;
            title: string;
            text: string;
          }>;
          const topGaps = db
            .prepare(
              `SELECT g.skill_id as skillId, s.name as skillName, g.gap_score as gapScore
               FROM user_skill_gaps g
               JOIN skills s ON s.id = g.skill_id
               WHERE g.user_id = ? AND g.role_id = ?
               ORDER BY g.gap_score DESC`
            )
            .all(userId, turn.role_id) as Array<{
            skillId: string;
            skillName: string;
            gapScore: number;
          }>;

          const profileTarget = db
            .prepare(
              'SELECT target_company_name, target_job_title, target_job_description FROM profiles WHERE user_id = ?'
            )
            .get(userId) as
            | {
                target_company_name?: string;
                target_job_title?: string;
                target_job_description?: string;
              }
            | undefined;

          const followScenarios = db
            .prepare(
              'SELECT id, text FROM scenarios WHERE role_id = ? AND (user_id IS NULL OR user_id = ?) ORDER BY RANDOM()'
            )
            .all(turn.role_id, userId) as Array<{ id: string; text: string }>;

          const pastQuestionRows = db
            .prepare(
              `SELECT t.question
               FROM turns t
               JOIN interview_rounds ir ON ir.id = t.round_id
               JOIN interview_sessions iss ON iss.id = ir.session_id
               WHERE iss.user_id = ?
               ORDER BY t.rowid DESC
               LIMIT 30`
            )
            .all(userId) as Array<{ question: string }>;
          const previousAskedQuestions = pastQuestionRows.map((r) => r.question).filter(Boolean);

          const attemptRow = db
            .prepare('SELECT COUNT(*) as cnt FROM interview_sessions WHERE user_id = ?')
            .get(userId) as { cnt: number };
          const sessionAttemptNo = Math.max(1, Number(attemptRow?.cnt ?? 1));

          const usedScenarioRows = db
            .prepare(
              `SELECT DISTINCT pe.scenario_id
               FROM pressure_events pe
               JOIN interview_rounds ir ON ir.id = pe.round_id
               JOIN interview_sessions iss ON iss.id = ir.session_id
               WHERE iss.user_id = ? AND pe.scenario_id IS NOT NULL`
            )
            .all(userId) as Array<{ scenario_id: string }>;
          const usedScenarioIds = new Set(usedScenarioRows.map((r) => r.scenario_id));
          const followScenario =
            followScenarios.find((s) => !usedScenarioIds.has(s.id)) ?? followScenarios[0];

          const nextSeq = turn.seq + 1;
          const lastScoreAvg =
            (scored.correctness + scored.depth + scored.structure + scored.specificity) / 4;
          const effPersonality: InterviewerPersonality =
            turn.interviewer_personality && ALLOWED_PERSONALITIES.has(turn.interviewer_personality)
              ? turn.interviewer_personality
              : turn.round_type === 'R4'
              ? 'hr_behavioral'
              : 'friendly';

          const nextQ = await generateInterviewQuestion({
            roleName: turn.role_name,
            roleCategory: turn.role_category,
            companyType: turn.company_type,
            targetCompanyName: profileTarget?.target_company_name,
            targetJobTitle: profileTarget?.target_job_title,
            targetJobDescription: profileTarget?.target_job_description,
            roundType: turn.round_type,
            difficulty: turn.difficulty,
            pressureLevel: turn.pressure_level,
            interviewerPersonality: effPersonality,
            lastTurnScoreAvg: lastScoreAvg,
            seq: nextSeq,
            sessionAttemptNo,
            resumeItems,
            topGaps,
            priorTurns,
            previousAskedQuestions,
            scenarioText: followScenario?.text,
          });

          const nextTurnId = crypto.randomUUID();
          db.prepare(
            `INSERT INTO turns (id, round_id, seq, question, interviewer_ack, skill_id, source_item_id, rubric_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            nextTurnId,
            turn.round_id,
            nextSeq,
            nextQ.question,
            nextQ.acknowledgment,
            nextQ.targetSkillId,
            nextQ.sourceItemId,
            JSON.stringify({
              criteria: nextQ.rubric,
              questionType: nextQ.questionType,
              mcqOptions: nextQ.mcqOptions,
              mcqAnswerIndex: nextQ.mcqAnswerIndex,
              acknowledgment: nextQ.acknowledgment,
              adaptiveDifficulty: nextQ.adaptiveDifficultyNote,
              interviewerPersonality: effPersonality,
            })
          );

          if (nextQ.pressureCue || turn.pressure_level === 'High') {
            db.prepare(
              `INSERT INTO pressure_events (id, round_id, scenario_id, type, prompt_text)
               VALUES (?, ?, ?, 'follow_up_challenge', ?)`
            ).run(
              crypto.randomUUID(),
              turn.round_id,
              followScenario?.id ?? null,
              nextQ.pressureCue || 'Constraint tightened: defend your trade-off concisely under 60 seconds.'
            );
          }

          res.json({
            turnScore: scored,
            roundComplete: false,
            nextTurn: {
              id: nextTurnId,
              seq: nextSeq,
              acknowledgment: nextQ.acknowledgment,
              question: nextQ.question,
              questionType: nextQ.questionType,
              mcqOptions: nextQ.mcqOptions ?? null,
              pressureCue: nextQ.pressureCue ?? null,
            },
          });
          return;
        }

        const roundScores = db
          .prepare(
            `SELECT ts.* FROM turn_scores ts
             JOIN turns t ON t.id = ts.turn_id
             WHERE t.round_id = ?`
          )
          .all(turn.round_id) as Array<{
          correctness: number;
          depth: number;
          structure: number;
          specificity: number;
          communication: number;
          composure: number;
        }>;

        const roundAvg =
          roundScores.length > 0
            ? Number(
                (
                  (roundScores.reduce(
                    (acc, r) =>
                      acc +
                      (r.correctness + r.depth + r.structure + r.specificity + r.communication + r.composure) / 6,
                    0
                  ) /
                    roundScores.length) *
                  10
                ).toFixed(1)
              )
            : 65;

        db.prepare(
          "UPDATE interview_rounds SET status = 'completed', score = ?, ended_at = datetime('now') WHERE id = ?"
        ).run(roundAvg, turn.round_id);

        const remainingPending = db
          .prepare("SELECT COUNT(*) as cnt FROM interview_rounds WHERE session_id = ? AND status != 'completed'")
          .get(sessionId) as { cnt: number };

        if (remainingPending.cnt === 0) {
          db.prepare("UPDATE interview_sessions SET status = 'completed', ended_at = datetime('now') WHERE id = ?").run(
            sessionId
          );
          setStageState(userId, 'S9', 'done', true);
          unlockStageIfLocked(userId, 'S10');
        }

        res.json({
          turnScore: scored,
          roundComplete: true,
          roundScore: roundAvg,
          allRoundsComplete: remainingPending.cnt === 0,
          journey: getJourneyMap(userId),
        });
      } catch (err) {
        sendRouteError(res, err, 'Answer evaluation failed.');
      }
    }
  );

  router.post('/interview/speak', requireAuth, aiEndpointLimiter, async (req, res) => {
    try {
      const { text, voiceName, roundType, personality } = req.body as {
        text?: string;
        voiceName?: string;
        roundType?: string;
        personality?: InterviewerPersonality;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }
      const audio = await synthesizeHumanSpeech({
        text: text.trim(),
        voiceName,
        roundType,
        personality,
      });
      res.json(audio);
    } catch (err) {
      sendRouteError(res, err, 'Speech synthesis failed.');
    }
  });

  router.post('/interview/speak-stream', requireAuth, aiEndpointLimiter, async (req, res) => {
    try {
      const { text, voiceName, roundType, personality } = req.body as {
        text?: string;
        voiceName?: string;
        roundType?: string;
        personality?: InterviewerPersonality;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required for streaming speech synthesis.' });
        return;
      }
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const result = await synthesizeHumanSpeechStream({
        text: text.trim(),
        voiceName,
        roundType,
        personality,
        onPcmChunk: (base64Pcm) => {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ pcmBase64: base64Pcm })}\n\n`);
          }
        },
      });
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ done: true, voiceName: result.voiceName, totalBytes: result.totalBytes })}\n\n`);
        res.end();
      }
    } catch (err) {
      if (!res.headersSent) {
        sendRouteError(res, err, 'Streaming speech synthesis failed.');
      } else if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: 'Stream interrupted' })}\n\n`);
        res.end();
      }
    }
  });

  router.post('/sessions/:id/report', requireAuth, gateGuard('S9'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const sessionId = req.params.id;
      const { planDays } = req.body as { planDays?: 7 | 14 };
      const chosenDays: 7 | 14 = planDays === 14 ? 14 : 7;

      const session = db
        .prepare(
          `SELECT iss.*, r.name as role_name
           FROM interview_sessions iss
           JOIN roles r ON r.id = iss.role_id
           WHERE iss.id = ? AND iss.user_id = ?`
        )
        .get(sessionId, userId) as
        | {
            id: string;
            resume_version_id: string;
            role_name: string;
            company_type: CompanyType;
          }
        | undefined;

      if (!session) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }

      const existingReport = db
        .prepare('SELECT id FROM reports WHERE session_id = ?')
        .get(sessionId) as { id: string } | undefined;
      if (existingReport) {
        res.json({ reportId: existingReport.id, journey: getJourneyMap(userId) });
        return;
      }

      const turnsData = db
        .prepare(
          `SELECT t.id as turnId, ir.round_type as roundType, t.question, t.transcript,
                  ts.correctness, ts.depth, ts.structure, ts.specificity, ts.communication, ts.composure, ts.feedback
           FROM turns t
           JOIN interview_rounds ir ON ir.id = t.round_id
           JOIN turn_scores ts ON ts.turn_id = t.id
           WHERE ir.session_id = ?
           ORDER BY ir.round_type ASC, t.seq ASC`
        )
        .all(sessionId) as Array<{
        turnId: string;
        roundType: string;
        question: string;
        transcript: string;
        correctness: number;
        depth: number;
        structure: number;
        specificity: number;
        communication: number;
        composure: number;
        feedback: string;
      }>;

      if (turnsData.length === 0) {
        res.status(400).json({ error: 'Complete at least one interview turn before generating a report.' });
        return;
      }

      const avgDim = (key: keyof typeof turnsData[number]) =>
        Number(
          (
            turnsData.reduce((acc, t) => acc + Number(t[key]), 0) / turnsData.length
          ).toFixed(1)
        );

      const dimensions = {
        correctness: avgDim('correctness'),
        depth: avgDim('depth'),
        structure: avgDim('structure'),
        specificity: avgDim('specificity'),
        communication: avgDim('communication'),
        composure: avgDim('composure'),
      };

      const overallScore = Number(
        (
          ((dimensions.correctness +
            dimensions.depth +
            dimensions.structure +
            dimensions.specificity +
            dimensions.communication +
            dimensions.composure) /
            6) *
          10
        ).toFixed(1)
      );

      const baselineItems = db
        .prepare('SELECT id, title, text FROM resume_items WHERE version_id = ?')
        .all(session.resume_version_id) as Array<{ id: string; title: string; text: string }>;

      const generated = await generatePostInterviewReport({
        roleName: session.role_name,
        companyType: session.company_type,
        planDays: chosenDays,
        turns: turnsData.map((t) => ({
          turnId: t.turnId,
          roundType: t.roundType,
          question: t.question,
          transcript: t.transcript,
          scores: {
            correctness: t.correctness,
            depth: t.depth,
            structure: t.structure,
            specificity: t.specificity,
            communication: t.communication,
            composure: t.composure,
            feedback: t.feedback,
          },
        })),
        baselineResumeItems: baselineItems,
      });

      const reportId = crypto.randomUUID();
      const planId = crypto.randomUUID();

      db.exec('BEGIN');
      try {
        db.prepare(
          'INSERT INTO reports (id, session_id, overall_score, dimensions_json, summary) VALUES (?, ?, ?, ?, ?)'
        ).run(reportId, sessionId, overallScore, JSON.stringify(dimensions), generated.summary);

        const mistakeInsert = db.prepare(
          'INSERT INTO mistakes (id, report_id, turn_id, category, timestamp_ms, description, better_answer) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        for (const m of generated.mistakes) {
          mistakeInsert.run(
            crypto.randomUUID(),
            reportId,
            m.turnId,
            m.category,
            0,
            m.description,
            m.betterAnswer
          );
        }

        const changeInsert = db.prepare(
          `INSERT INTO resume_change_lists (id, report_id, version_id, change_type, before_text, after_text, reason, evidence_turn_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const c of generated.resumeChanges) {
          changeInsert.run(
            crypto.randomUUID(),
            reportId,
            session.resume_version_id,
            c.changeType,
            c.beforeText,
            c.afterText,
            c.reason,
            c.evidenceTurnId
          );
        }

        db.prepare(
          "INSERT INTO improvement_plans (id, user_id, report_id, days, status) VALUES (?, ?, ?, ?, 'recommended')"
        ).run(planId, userId, reportId, chosenDays);

        const taskInsert = db.prepare(
          `INSERT INTO plan_tasks (id, plan_id, day_no, task_type, title, description, ref_id, due_on, success_check)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const now = Date.now();
        for (const pt of generated.planTasks) {
          const dueDate = new Date(now + pt.dayNo * 86400000).toISOString().slice(0, 10);
          taskInsert.run(
            crypto.randomUUID(),
            planId,
            pt.dayNo,
            pt.taskType,
            pt.title,
            pt.description,
            null,
            dueDate,
            pt.successCheck
          );
        }

        setStageState(userId, 'S10', 'done', true);
        unlockStageIfLocked(userId, 'S11');
        logAudit(userId, 'generate_report', 'reports', reportId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      recomputeUserSkillGaps(userId);
      const completedCountRow = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM interview_sessions iss
           JOIN reports r ON r.session_id = iss.id
           WHERE iss.user_id = ?`
        )
        .get(userId) as { cnt: number };
      recordSkillGapSnapshot(userId, `Cycle #${completedCountRow.cnt}`, sessionId, overallScore);

      recordAssessmentExplanation({
        userId,
        assessmentType: 'interview_report',
        referenceId: reportId,
        score: overallScore,
        maxScore: 100,
        criteria: [
          { name: 'Correctness', score: dimensions.correctness, max: 10 },
          { name: 'Depth', score: dimensions.depth, max: 10 },
          { name: 'Structure', score: dimensions.structure, max: 10 },
          { name: 'Specificity', score: dimensions.specificity, max: 10 },
          { name: 'Communication', score: dimensions.communication, max: 10 },
          { name: 'Composure', score: dimensions.composure, max: 10 },
        ],
        supportingEvidence: [`${turnsData.length} interview turns evaluated`],
        missingEvidence: generated.mistakes.map((m) => m.description).slice(0, 4),
        explanation: generated.summary,
        confidenceLevel: 'high',
        modelVersion: 'gemini-report-synthesizer',
        rubricVersion: ASSESSMENT_VERSION,
      });
      syncCareerIntelligence(userId);
      safeSyncUserPassport(userId);
      enqueueNotification({
        userId,
        category: 'interview',
        title: `Interview Debrief Ready (${overallScore}%)`,
        body: `Your ${session.role_name} post-interview report and ${chosenDays}-day improvement plan are ready.`,
        actionUrl: '/dashboard',
        dedupeKey: `report:${reportId}`,
      });

      res.status(201).json({ reportId, planId, journey: getJourneyMap(userId) });
    } catch (err) {
      sendRouteError(res, err, 'Report generation failed.');
    }
  });

  router.get('/sessions/:id/report', requireAuth, gateGuard('S9'), (req, res) => {
    const userId = req.user!.id;
    const session = db
      .prepare(
        `SELECT id, role_id, company_type, pressure_level, difficulty,
                interviewer_personality, privacy_mode, telemetry_consent_json, calibration_summary_json
         FROM interview_sessions
         WHERE id = ? AND user_id = ?`
      )
      .get(req.params.id, userId) as Record<string, unknown> | undefined;

    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const report = db
      .prepare('SELECT * FROM reports WHERE session_id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!report) {
      res.status(404).json({ error: 'Report not yet generated for this session.' });
      return;
    }

    const mistakes = db
      .prepare(
        `SELECT m.*, t.question, t.transcript, ir.round_type
         FROM mistakes m
         JOIN turns t ON t.id = m.turn_id
         JOIN interview_rounds ir ON ir.id = t.round_id
         WHERE m.report_id = ?`
      )
      .all(String(report.id));

    const resumeChanges = db
      .prepare('SELECT * FROM resume_change_lists WHERE report_id = ?')
      .all(String(report.id));

    const rounds = db
      .prepare('SELECT round_type, score, status FROM interview_rounds WHERE session_id = ? ORDER BY round_type ASC')
      .all(req.params.id);

    const signalSummary = db
      .prepare(
        `SELECT se.kind, AVG(se.value) as avg_value, COUNT(*) as samples
         FROM signal_events se
         JOIN turns t ON t.id = se.turn_id
         JOIN interview_rounds ir ON ir.id = t.round_id
         WHERE ir.session_id = ?
         GROUP BY se.kind`
      )
      .all(req.params.id);

    // Rich Interview Intelligence 2.0 separated sections
    const sessionTurns = db
      .prepare(
        `SELECT t.id, t.seq, ir.round_type, t.question, t.transcript, t.duration_ms,
                t.delivery_metrics_json, t.visual_summary_json,
                ts.correctness, ts.depth, ts.structure, ts.specificity, ts.communication, ts.composure, ts.feedback
         FROM turns t
         JOIN interview_rounds ir ON ir.id = t.round_id
         LEFT JOIN turn_scores ts ON ts.turn_id = t.id
         WHERE ir.session_id = ? AND t.transcript IS NOT NULL
         ORDER BY ir.round_type ASC, t.seq ASC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    const visualObservations = db
      .prepare(
        `SELECT id, turn_id, timestamp_ms, duration_ms, category, pattern_label, confidence, head_yaw, head_pitch, head_roll, note
         FROM interview_visual_observations
         WHERE session_id = ?
         ORDER BY timestamp_ms ASC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    const integrityEvents = db
      .prepare(
        `SELECT id, turn_id, event_type, severity, label, duration_ms, occurred_at_ms, details_json, created_at
         FROM interview_integrity_events
         WHERE session_id = ?
         ORDER BY occurred_at_ms ASC, created_at ASC`
      )
      .all(req.params.id) as Array<Record<string, unknown>>;

    // Aggregate Communication & Delivery cleanly
    const deliveryList = sessionTurns
      .map((t) => safeJsonParse<SpeechDeliveryMetrics | null>(t.delivery_metrics_json, null))
      .filter((d): d is SpeechDeliveryMetrics => Boolean(d && Object.keys(d).length > 0));

    const numAvg = (vals: Array<number | null | undefined>): number | null => {
      const valid = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (valid.length === 0) return null;
      return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(1));
    };

    const fillerMerged: Record<string, number> = {};
    for (const d of deliveryList) {
      for (const [k, v] of Object.entries(d.fillerBreakdown || {})) {
        fillerMerged[k] = (fillerMerged[k] ?? 0) + Number(v || 0);
      }
    }
    const avgSpeakingWpm = numAvg(deliveryList.map((d) => d.speakingWpm));
    const avgOverallWpm = numAvg(deliveryList.map((d) => d.overallWpm));
    const avgResponseLatencyMs = numAvg(deliveryList.map((d) => d.responseLatencyMs));
    const avgPitchRangeHz = numAvg(deliveryList.map((d) => d.pitchRangeHz));
    const avgPitchMeanHz = numAvg(deliveryList.map((d) => d.pitchMeanHz));
    const avgVolumeMeanDb = numAvg(deliveryList.map((d) => d.volumeMeanDb));
    const avgVolumeStdDb = numAvg(deliveryList.map((d) => d.volumeStdDb));
    const avgTranscriptConfidence = numAvg(deliveryList.map((d) => d.transcriptConfidence));
    const totalFillers = deliveryList.reduce((acc, d) => acc + (d.fillerCount || 0), 0);
    const totalLongPauses = deliveryList.reduce((acc, d) => acc + (d.longPausesCount || 0), 0);
    const totalRestarts = deliveryList.reduce((acc, d) => acc + (d.restartCount || 0), 0);
    const totalSilenceMs = deliveryList.reduce((acc, d) => acc + (d.silenceMs || 0), 0);
    const totalActiveSpeechMs = deliveryList.reduce((acc, d) => acc + (d.activeSpeechMs || 0), 0);
    const totalMicDropouts = deliveryList.reduce((acc, d) => acc + (d.micDropoutCount || 0), 0);

    const communicationTips: string[] = [];
    if (avgSpeakingWpm !== null && avgSpeakingWpm > 170) {
      communicationTips.push(`Speaking pace averaged ${avgSpeakingWpm} WPM; try pausing briefly after technical claims so key steps land clearly.`);
    } else if (avgSpeakingWpm !== null && avgSpeakingWpm > 0 && avgSpeakingWpm < 100) {
      communicationTips.push(`Speaking pace averaged ${avgSpeakingWpm} WPM; rehearsing concise bullet outlines before answering can lift conversational flow.`);
    }
    if (totalFillers >= 5) {
      const topFillers = Object.entries(fillerMerged).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, c]) => `"${w}" (${c})`).join(', ');
      communicationTips.push(`Detected ${totalFillers} filler phrases (${topFillers || 'mixed'}); try a clean 0.5s silent breath between clauses.`);
    }
    if (avgPitchRangeHz !== null && avgPitchRangeHz < 22) {
      communicationTips.push(`Measured fundamental pitch variation was narrow (${avgPitchRangeHz} Hz range); emphasizing key trade-offs with vocal inflection improves engagement.`);
    }
    if (totalLongPauses >= 3) {
      communicationTips.push(`${totalLongPauses} silent pauses exceeded 1.5 seconds; stating "Let me think through the constraint for a second" keeps listeners oriented.`);
    }

    // Aggregate Visual Behaviour cleanly (NEVER blended into overall_score)
    const visualList = sessionTurns
      .map((t) => safeJsonParse<Record<string, unknown> | null>(t.visual_summary_json, null))
      .filter((v): v is Record<string, unknown> => Boolean(v && typeof v.totalFrames === 'number'));

    const calibrationObj = safeJsonParse<Record<string, unknown>>(session.calibration_summary_json, {});
    const calQuality = String(
      calibrationObj.quality || visualList[visualList.length - 1]?.calibrationQuality || 'uncalibrated'
    );
    const totalVisualFrames = visualList.reduce((a, v) => a + Number(v.totalFrames || 0), 0);
    const eligibleVisualFrames = visualList.reduce((a, v) => a + Number(v.eligibleFrames || 0), 0);
    const validCoveragePct =
      totalVisualFrames > 0 ? Math.round((eligibleVisualFrames / totalVisualFrames) * 100) : 0;
    const unavailableDurationMs = visualList.reduce(
      (a, v) => a + Number(v.unavailableDurationMs || 0),
      0
    );

    const visualTips: string[] = [];
    const hasDownward = visualObservations.some((o) => o.pattern_label === 'Repeated downward gaze');
    const hasOffCam = visualObservations.some((o) => o.pattern_label === 'Sustained off-camera gaze');
    const hasLowLight = visualObservations.some((o) => o.pattern_label === 'Poor lighting');
    if (hasDownward) {
      visualTips.push('Repeated downward gaze intervals were logged; positioning notes or the code editor closer to camera height reduces eye travel.');
    }
    if (hasOffCam) {
      visualTips.push('Sustained off-camera gaze was logged; keeping your primary interview tab centered below your webcam helps visual alignment.');
    }
    if (hasLowLight || validCoveragePct < 35) {
      visualTips.push('Visual coverage or lighting was intermittent; facing a front light source and running the 6-point calibration improves measurement reliability.');
    }

    // Aggregate Integrity Events cleanly (neutral & non-punitive)
    const pageHiddenCount = integrityEvents.filter((e) => e.event_type === 'page_hidden').length;
    const totalHiddenMs = integrityEvents.reduce((a, e) => a + Number(e.duration_ms || 0), 0);
    const windowBlurCount = integrityEvents.filter((e) => e.event_type === 'window_blur').length;
    const fullscreenExitCount = integrityEvents.filter((e) => e.event_type === 'fullscreen_exited').length;
    const hardwareDropoutCount = integrityEvents.filter(
      (e) => e.event_type === 'camera_unavailable' || e.event_type === 'mic_unavailable'
    ).length;

    // Historical Session Progress
    const pastSessions = db
      .prepare(
        `SELECT iss.id, iss.started_at, iss.interviewer_personality, rep.overall_score
         FROM interview_sessions iss
         JOIN reports rep ON rep.session_id = iss.id
         WHERE iss.user_id = ?
         ORDER BY iss.started_at ASC`
      )
      .all(userId) as Array<{
      id: string;
      started_at: string;
      interviewer_personality: string;
      overall_score: number;
    }>;

    const dimensions = safeJsonParse<Record<string, number>>(report.dimensions_json, {});

    const intelligenceReport = {
      ethicalScoringGuarantee:
        'Technical and rubric scores are computed exclusively from answer correctness, depth, structure, specificity, coding/SQL tests, and verbal clarity. Eye gaze, visual observations, browser visibility events, accent, and vocal pitch never penalize your technical or hiring score.',
      datasetGovernanceNotice:
        'Benchmark standards distinguish academic corpora (ETH-XGaze NC-SA research-only, MPIIGaze, GazeCapture, Common Voice, IEMOCAP, MSP-Podcast). CareerMentor processes video locally in your browser without retaining raw camera frames.',
      technicalEvaluation: {
        overallScore: Number(report.overall_score || 0),
        summary: String(report.summary || ''),
        dimensions,
        rounds,
        turns: sessionTurns.map((t) => ({
          id: t.id,
          roundType: t.round_type,
          seq: t.seq,
          question: t.question,
          transcript: t.transcript,
          scores: {
            correctness: t.correctness,
            depth: t.depth,
            structure: t.structure,
            specificity: t.specificity,
            communication: t.communication,
            composure: t.composure,
            feedback: t.feedback,
          },
        })),
        mistakes,
      },
      communicationAndDelivery: {
        measured: deliveryList.length > 0,
        turnsWithAudioMetrics: deliveryList.length,
        avgSpeakingWpm,
        avgOverallWpm,
        avgResponseLatencyMs,
        totalActiveSpeechMs,
        totalSilenceMs,
        totalLongPauses,
        totalFillers,
        fillerBreakdown: fillerMerged,
        totalRestarts,
        avgPitchMeanHz,
        avgPitchRangeHz,
        avgVolumeMeanDb,
        avgVolumeStdDb,
        avgTranscriptConfidence,
        totalMicDropouts,
        tips: communicationTips,
      },
      visualBehaviourObservations: {
        privacyMode: String(session.privacy_mode || 'standard'),
        calibrationQuality: calQuality,
        cameraVsScreenSeparable: Boolean(calibrationObj.cameraVsScreenSeparable),
        validCoveragePct,
        unavailableDurationMs,
        cameraDirectedPct: numAvg(visualList.map((v) => v.cameraDirectedPct as number | null)),
        screenDirectedPct: numAvg(visualList.map((v) => v.screenDirectedPct as number | null)),
        downwardPct: numAvg(visualList.map((v) => v.downwardPct as number | null)),
        lateralPct: numAvg(visualList.map((v) => v.lateralPct as number | null)),
        offScreenPct: numAvg(visualList.map((v) => v.offScreenPct as number | null)),
        avgHeadYawDeg: numAvg(visualList.map((v) => v.avgHeadYawDeg as number | null)),
        avgHeadPitchDeg: numAvg(visualList.map((v) => v.avgHeadPitchDeg as number | null)),
        avgHeadRollDeg: numAvg(visualList.map((v) => v.avgHeadRollDeg as number | null)),
        timelineObservations: visualObservations,
        tips: visualTips,
      },
      interviewIntegrityEvents: {
        totalEvents: integrityEvents.length,
        pageHiddenCount,
        totalHiddenMs,
        windowBlurCount,
        fullscreenExitCount,
        hardwareDropoutCount,
        reviewerNote:
          integrityEvents.length === 0
            ? 'No page-visibility shifts, focus changes, or device dropouts were recorded.'
            : 'Browser visibility, focus, and device events are logged neutrally for evaluator context without automatic rejection.',
        events: integrityEvents.map((ev) => ({
          ...ev,
          details: safeJsonParse(ev.details_json, {}),
        })),
      },
      interviewProgress: {
        completedSessionsCount: pastSessions.length,
        trajectory: pastSessions.map((ps, idx) => ({
          attemptNo: idx + 1,
          sessionId: ps.id,
          startedAt: ps.started_at,
          personality: ps.interviewer_personality || 'friendly',
          overallScore: ps.overall_score,
        })),
      },
      areasForImprovement: {
        technical: (mistakes as Array<{ description: string; better_answer: string }>)
          .slice(0, 4)
          .map((m) => `${m.description} → ${m.better_answer}`),
        communication:
          communicationTips.length > 0
            ? communicationTips
            : ['Keep structuring explanations with concrete problem -> approach -> trade-off signposting.'],
        visualPresence:
          visualTips.length > 0
            ? visualTips
            : ['Visual framing and alignment looked steady when camera tracking was active.'],
        environmentAndSetup:
          totalMicDropouts > 0 || hardwareDropoutCount > 0
            ? ['Check microphone/camera cable or browser permissions before starting to prevent mid-turn dropouts.']
            : ['Audio/video device stability remained healthy throughout the interview.'],
      },
    };

    res.json({
      session,
      report: {
        ...report,
        dimensions,
      },
      mistakes,
      resumeChanges,
      rounds,
      signalSummary,
      intelligenceReport,
    });
  });

  // --- Improvement Plans & Re-Interview Loop (S11, S12) ---
  router.get('/plans/current', requireAuth, gateGuard('S10'), (req, res) => {
    const userId = req.user!.id;
    const plan = db
      .prepare(
        'SELECT * FROM improvement_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(userId) as Record<string, unknown> | undefined;

    if (!plan) {
      res.status(404).json({ error: 'No improvement plan found yet.' });
      return;
    }

    const tasks = db
      .prepare('SELECT * FROM plan_tasks WHERE plan_id = ? ORDER BY day_no ASC')
      .all(String(plan.id));

    const changes = db
      .prepare('SELECT * FROM resume_change_lists WHERE report_id = ?')
      .all(String(plan.report_id));

    res.json({ plan, tasks, resumeChanges: changes });
  });

  router.post('/plans/:id/accept', requireAuth, gateGuard('S10'), (req, res) => {
    const userId = req.user!.id;
    const { days } = req.body as { days?: 7 | 14 };
    const plan = db
      .prepare('SELECT * FROM improvement_plans WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string; days: number } | undefined;

    if (!plan) {
      res.status(404).json({ error: 'Improvement plan not found.' });
      return;
    }

    const chosenDays: 7 | 14 = days === 14 ? 14 : days === 7 ? 7 : (plan.days as 7 | 14);
    db.prepare("UPDATE improvement_plans SET status = 'accepted', days = ? WHERE id = ?").run(
      chosenDays,
      plan.id
    );

    setStageState(userId, 'S11', 'done', true);
    unlockStageIfLocked(userId, 'S12');
    logAudit(userId, 'accept_improvement_plan', 'improvement_plans', plan.id);

    res.json({ ok: true, days: chosenDays, journey: getJourneyMap(userId) });
  });

  router.post('/plans/:id/tasks/:t/complete', requireAuth, gateGuard('S10'), (req, res) => {
    const userId = req.user!.id;
    const { id: planId, t: taskId } = req.params;
    const plan = db
      .prepare('SELECT id FROM improvement_plans WHERE id = ? AND user_id = ?')
      .get(planId, userId);

    if (!plan) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }

    const task = db
      .prepare('SELECT id, completed_at FROM plan_tasks WHERE id = ? AND plan_id = ?')
      .get(taskId, planId) as { id: string; completed_at: string | null } | undefined;

    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const nextCompleted = task.completed_at ? null : new Date().toISOString();
    db.prepare('UPDATE plan_tasks SET completed_at = ? WHERE id = ?').run(nextCompleted, taskId);
    res.json({ ok: true, completedAt: nextCompleted });
  });

  router.post('/plans/apply-resume-change/:changeId', requireAuth, gateGuard('S10'), (req, res) => {
    const userId = req.user!.id;
    const change = db
      .prepare(
        `SELECT rcl.*, rv.resume_id, rv.parsed_json, rv.raw_text
         FROM resume_change_lists rcl
         JOIN resume_versions rv ON rv.id = rcl.version_id
         JOIN resumes r ON r.id = rv.resume_id
         WHERE rcl.id = ? AND r.user_id = ?`
      )
      .get(req.params.changeId, userId) as
      | {
          id: string;
          resume_id: string;
          parsed_json: string;
          raw_text: string;
          change_type: string;
          before_text: string;
          after_text: string;
          applied: number;
        }
      | undefined;

    if (!change) {
      res.status(404).json({ error: 'Resume change suggestion not found.' });
      return;
    }

    const parsed = JSON.parse(change.parsed_json) as ParsedResumeData;
    if (change.change_type === 'rewrite' && change.before_text && change.after_text) {
      let replaced = false;
      parsed.items = parsed.items.map((it) => {
        if (!replaced && it.text.toLowerCase().includes(change.before_text.toLowerCase().slice(0, 24))) {
          replaced = true;
          return { ...it, text: change.after_text };
        }
        return it;
      });
      if (!replaced && parsed.items.length > 0) {
        parsed.items[0] = { ...parsed.items[0], text: `${parsed.items[0].text} ${change.after_text}`.trim() };
      }
    } else if (change.change_type === 'add' && change.after_text) {
      parsed.items.push({
        type: 'project',
        title: 'Defended Interview Addition',
        org_or_context: '',
        date_range: '2026',
        text: change.after_text,
        skills: [],
        field_confidence: 1.0,
      });
    } else if (change.change_type === 'remove' && change.before_text) {
      parsed.skills_listed = parsed.skills_listed.filter(
        (s) => !change.before_text.toLowerCase().includes(s.toLowerCase())
      );
    }

    const lastVer = db
      .prepare('SELECT COALESCE(MAX(version_no), 0) as max_ver FROM resume_versions WHERE resume_id = ?')
      .get(change.resume_id) as { max_ver: number };
    const newVersionId = crypto.randomUUID();

    db.prepare(
      `INSERT INTO resume_versions (id, resume_id, version_no, raw_text, parsed_json, parse_confidence, source, is_baseline, truthfulness_confirmed)
       VALUES (?, ?, ?, ?, ?, 1.0, 'editor', 1, 1)`
    ).run(
      newVersionId,
      change.resume_id,
      lastVer.max_ver + 1,
      change.raw_text,
      JSON.stringify(parsed)
    );
    db.prepare("UPDATE resumes SET current_version_id = ?, updated_at = datetime('now') WHERE id = ?").run(
      newVersionId,
      change.resume_id
    );
    db.prepare('UPDATE resume_change_lists SET applied = 1 WHERE id = ?').run(change.id);
    safeSyncUserPassport(userId);

    res.json({ ok: true, resumeBundle: getLatestResumeBundle(userId) });
  });

  // --- Before & After Re-Interview Comparison (S12) ---
  router.get('/progress/compare', requireAuth, gateGuard('S11'), (req, res) => {
    const userId = req.user!.id;
    setStageState(userId, 'S12', 'done', true);

    const sessions = db
      .prepare(
        `SELECT iss.id, iss.started_at, iss.pressure_level, iss.company_type,
                rep.overall_score, rep.dimensions_json
         FROM interview_sessions iss
         JOIN reports rep ON rep.session_id = iss.id
         WHERE iss.user_id = ?
         ORDER BY iss.started_at ASC`
      )
      .all(userId) as Array<{
      id: string;
      started_at: string;
      pressure_level: string;
      company_type: string;
      overall_score: number;
      dimensions_json: string;
    }>;

    const reports = db
      .prepare(
        `SELECT rfr.score, rfr.created_at, rv.version_no
         FROM role_fit_reports rfr
         JOIN resume_versions rv ON rv.id = rfr.version_id
         JOIN resumes r ON r.id = rv.resume_id
         WHERE r.user_id = ?
         ORDER BY rfr.created_at ASC`
      )
      .all(userId) as Array<{ score: number; created_at: string; version_no: number }>;

    const gaps = db
      .prepare(
        `SELECT g.gap_score, g.current_level, g.expected_level, s.name as skill_name
         FROM user_skill_gaps g
         JOIN skills s ON s.id = g.skill_id
         WHERE g.user_id = ?`
      )
      .all(userId) as Array<{
      gap_score: number;
      current_level: number;
      expected_level: number;
      skill_name: string;
    }>;

    const totalGapScore = gaps.reduce((acc, g) => acc + g.gap_score, 0);
    const closedSkillsCurrent = gaps.filter((g) => g.gap_score <= 0).length;

    const profile = db
      .prepare('SELECT target_role_id FROM profiles WHERE user_id = ?')
      .get(userId) as { target_role_id: string | null } | undefined;

    const snapshots = profile?.target_role_id
      ? (db
          .prepare(
            `SELECT cycle_label, session_id, total_gap_score, closed_skills_count, total_skills_count, interview_score, created_at
             FROM skill_gap_snapshots
             WHERE user_id = ? AND role_id = ?
             ORDER BY created_at ASC`
          )
          .all(userId, profile.target_role_id) as Array<{
          cycle_label: string;
          session_id: string | null;
          total_gap_score: number;
          closed_skills_count: number;
          total_skills_count: number;
          interview_score: number | null;
          created_at: string;
        }>)
      : [];

    const learningProgressRaw: Array<{
      label: string;
      totalGapScore: number;
      interviewScore: number | null;
      closedSkills: number;
      totalSkills: number;
      timestamp: string;
    }> = [];

    if (profile?.target_role_id) {
      const baselineSnap = snapshots.find((s) => s.cycle_label === 'Baseline');
      const baselineGap = baselineSnap
        ? {
            totalGapScore: baselineSnap.total_gap_score,
            closedSkills: baselineSnap.closed_skills_count,
            totalSkills: baselineSnap.total_skills_count,
            timestamp: baselineSnap.created_at,
          }
        : {
            ...computeHistoricalGapSummary(userId, profile.target_role_id, null),
            timestamp: sessions[0]?.started_at ?? new Date().toISOString(),
          };

      learningProgressRaw.push({
        label: 'Baseline',
        totalGapScore: baselineGap.totalGapScore,
        interviewScore: null,
        closedSkills: baselineGap.closedSkills,
        totalSkills: baselineGap.totalSkills,
        timestamp: baselineGap.timestamp,
      });

      sessions.forEach((s, idx) => {
        const snap = snapshots.find((sn) => sn.session_id === s.id);
        if (snap) {
          learningProgressRaw.push({
            label: `Cycle #${idx + 1}`,
            totalGapScore: snap.total_gap_score,
            interviewScore: snap.interview_score ?? s.overall_score,
            closedSkills: snap.closed_skills_count,
            totalSkills: snap.total_skills_count,
            timestamp: s.started_at,
          });
        } else {
          const hist = computeHistoricalGapSummary(userId, profile.target_role_id!, s.started_at);
          learningProgressRaw.push({
            label: `Cycle #${idx + 1}`,
            totalGapScore: hist.totalGapScore,
            interviewScore: s.overall_score,
            closedSkills: hist.closedSkills,
            totalSkills: hist.totalSkills,
            timestamp: s.started_at,
          });
        }
      });

      const lastPoint = learningProgressRaw[learningProgressRaw.length - 1];
      if (!lastPoint || lastPoint.totalGapScore !== totalGapScore) {
        learningProgressRaw.push({
          label: 'Current',
          totalGapScore,
          interviewScore: sessions[sessions.length - 1]?.overall_score ?? null,
          closedSkills: closedSkillsCurrent,
          totalSkills: gaps.length,
          timestamp: new Date().toISOString(),
        });
      }
    }

    const baseGapValue = learningProgressRaw[0]?.totalGapScore ?? totalGapScore;
    const learningProgress = learningProgressRaw.map((pt) => ({
      ...pt,
      gapReductionPct:
        baseGapValue > 0
          ? Math.max(0, Math.round(((baseGapValue - pt.totalGapScore) / baseGapValue) * 100))
          : 0,
    }));

    res.json({
      resumeTrajectory: reports,
      interviewTrajectory: sessions.map((s) => ({
        ...s,
        dimensions: JSON.parse(s.dimensions_json),
      })),
      currentTotalGapScore: totalGapScore,
      skillGaps: gaps,
      learningProgress,
      journey: getJourneyMap(userId),
    });
  });

  return router;
}
