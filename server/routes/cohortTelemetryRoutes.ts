import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { sanitizeUntrustedText } from '../aiGateway.ts';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { requireAuth, requireRole, sendRouteError } from '../lib/security.ts';
import type { RoundType, StageId } from '../types.ts';

const ImportQuestionBankSchema = z.object({
  format: z.enum(['json', 'csv']).optional(),
  rawContent: z.string().trim().min(1, 'Provide JSON or CSV dataset content to import.').max(250_000),
  defaultRoleId: z.string().optional(),
});

export function createCohortTelemetryRouter(): express.Router {
  const router = express.Router();

  // --- User-Scoped Question & Scenario Bank (Built-in + User's Own Imported Dataset) ---
  router.get('/question-bank', requireAuth, (req, res) => {
    const userId = req.user!.id;
    const roleId = typeof req.query.roleId === 'string' ? req.query.roleId : '';
    const rows = roleId
      ? db
          .prepare(
            `SELECT s.*, r.name as role_name
             FROM scenarios s
             JOIN roles r ON r.id = s.role_id
             WHERE s.role_id = ? AND (s.user_id IS NULL OR s.user_id = ?)
             ORDER BY s.round_type ASC, s.id DESC`
          )
          .all(roleId, userId)
      : db
          .prepare(
            `SELECT s.*, r.name as role_name
             FROM scenarios s
             JOIN roles r ON r.id = s.role_id
             WHERE (s.user_id IS NULL OR s.user_id = ?)
             ORDER BY r.name ASC, s.round_type ASC`
          )
          .all(userId);
    res.json({ questions: rows });
  });

  router.post('/question-bank/import', requireAuth, (req, res) => {
    try {
      const parsedBody = ImportQuestionBankSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid dataset payload.' });
        return;
      }

      const { format, rawContent, defaultRoleId } = parsedBody.data;
      const userId = req.user!.id;
      const institutionId = req.user!.institution_id ?? null;

      const validRoles = db.prepare('SELECT id, name FROM roles').all() as Array<{
        id: string;
        name: string;
      }>;
      const findRoleId = (rawRole?: string): string => {
        if (rawRole) {
          const clean = rawRole.trim().toLowerCase();
          const byId = validRoles.find((r) => r.id.toLowerCase() === clean);
          if (byId) return byId.id;
          const byName = validRoles.find(
            (r) => r.name.toLowerCase().includes(clean) || clean.includes(r.name.toLowerCase())
          );
          if (byName) return byName.id;
        }
        return validRoles.some((r) => r.id === defaultRoleId)
          ? String(defaultRoleId)
          : 'role_swe';
      };

      const validRounds = new Set(['R1', 'R2', 'R3', 'R4', 'R5']);
      const entries: Array<{
        role_id: string;
        round_type: RoundType;
        title: string;
        text: string;
        rubric: string[];
        pressure_type: string;
      }> = [];

      const safeText = sanitizeUntrustedText(rawContent).cleanedText;
      if (format === 'json' || safeText.trim().startsWith('[') || safeText.trim().startsWith('{')) {
        const parsed = JSON.parse(safeText) as unknown;
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const qText = String(obj.text || obj.question || obj.scenario || '').trim();
          if (!qText) continue;
          const rawRound = String(obj.round_type || obj.round || 'R3').toUpperCase();
          const roundType = (validRounds.has(rawRound) ? rawRound : 'R3') as RoundType;
          const rawRubric = Array.isArray(obj.rubric)
            ? obj.rubric.map((x) => String(x))
            : String(obj.rubric || 'Explains root cause clearly|Evaluates trade-offs')
                .split(/[|;]/)
                .map((s) => s.trim())
                .filter(Boolean);
          entries.push({
            role_id: findRoleId(
              typeof obj.role_id === 'string'
                ? obj.role_id
                : typeof obj.role === 'string'
                ? obj.role
                : undefined
            ),
            round_type: roundType,
            title: String(obj.title || qText.slice(0, 64)),
            text: qText,
            rubric: rawRubric,
            pressure_type: String(obj.pressure_type || 'custom_dataset'),
          });
        }
      } else {
        const lines = safeText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const splitCsv = (line: string): string[] => {
          const out: string[] = [];
          let cur = '';
          let inQ = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') inQ = !inQ;
            else if (ch === ',' && !inQ) {
              out.push(cur.trim());
              cur = '';
            } else cur += ch;
          }
          out.push(cur.trim());
          return out;
        };

        const header = lines.length > 0 ? splitCsv(lines[0]).map((h) => h.toLowerCase()) : [];
        const hasHeader = header.some((h) =>
          ['question', 'text', 'scenario', 'title', 'role', 'round'].includes(h)
        );
        const startIdx = hasHeader ? 1 : 0;
        const idxRole = hasHeader ? header.findIndex((h) => h.includes('role')) : -1;
        const idxRound = hasHeader ? header.findIndex((h) => h.includes('round')) : -1;
        const idxTitle = hasHeader ? header.findIndex((h) => h === 'title' || h === 'topic') : -1;
        const idxQuestion = hasHeader
          ? header.findIndex((h) => ['question', 'text', 'scenario', 'prompt'].includes(h))
          : 0;
        const idxRubric = hasHeader
          ? header.findIndex((h) => h.includes('rubric') || h.includes('answer'))
          : 1;

        for (let i = startIdx; i < lines.length; i++) {
          const cols = splitCsv(lines[i]);
          const qText = (cols[idxQuestion >= 0 ? idxQuestion : 0] || '').trim();
          if (!qText) continue;
          const rawRound = (idxRound >= 0 ? cols[idxRound] : 'R3').toUpperCase();
          const roundType = (validRounds.has(rawRound) ? rawRound : 'R3') as RoundType;
          const rubricRaw =
            idxRubric >= 0 && cols[idxRubric]
              ? cols[idxRubric]
              : 'Explains mechanism accurately|Discusses trade-offs';
          entries.push({
            role_id: findRoleId(idxRole >= 0 ? cols[idxRole] : undefined),
            round_type: roundType,
            title: (idxTitle >= 0 && cols[idxTitle] ? cols[idxTitle] : qText.slice(0, 64)).trim(),
            text: qText,
            rubric: rubricRaw.split(/[|;]/).map((s) => s.trim()).filter(Boolean),
            pressure_type: 'custom_dataset',
          });
        }
      }

      if (entries.length === 0) {
        res.status(400).json({ error: 'No valid questions found in the uploaded dataset.' });
        return;
      }

      const stmt = db.prepare(
        `INSERT INTO scenarios (id, role_id, round_type, type, title, text, rubric_json, pressure_type, user_id, institution_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      db.exec('BEGIN');
      try {
        for (const e of entries.slice(0, 200)) {
          stmt.run(
            `sc_custom_${crypto.randomUUID().slice(0, 12)}`,
            e.role_id,
            e.round_type,
            'custom_dataset',
            e.title,
            e.text,
            JSON.stringify(e.rubric),
            e.pressure_type,
            userId,
            institutionId
          );
        }
        logAudit(userId, 'import_question_bank', 'scenarios', String(Math.min(entries.length, 200)));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.status(201).json({ imported: Math.min(entries.length, 200) });
    } catch (err) {
      sendRouteError(res, err, 'Dataset import failed. Verify CSV or JSON formatting.');
    }
  });

  // --- Placement Officer / Faculty Cohort Analytics (RBAC-Protected & Tenant-Aware) ---
  router.get(
    '/cohort/analytics',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      const roleId =
        typeof req.query.roleId === 'string' && req.query.roleId !== 'all' ? req.query.roleId : '';
      const scopedInstitutionId =
        req.user!.role === 'super_admin' ? null : req.user!.institution_id;

      const summaryRow = scopedInstitutionId
        ? (db
            .prepare(
              `SELECT
                 (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND institution_id = ?) as total_students,
                 (SELECT COUNT(DISTINCT jp.user_id) FROM journey_progress jp JOIN users u ON u.id = jp.user_id WHERE jp.stage = 'S5' AND jp.status = 'done' AND u.institution_id = ?) as s5_passed_students,
                 (SELECT COUNT(DISTINCT s.user_id) FROM interview_sessions s JOIN users u ON u.id = s.user_id WHERE s.status = 'completed' AND u.institution_id = ?) as interviewed_students,
                 (SELECT COUNT(*) FROM reports rp JOIN interview_sessions s ON s.id = rp.session_id JOIN users u ON u.id = s.user_id WHERE u.institution_id = ?) as completed_cycles,
                 (SELECT COUNT(*) FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.github_verified_json LIKE '%"verified":true%' AND u.institution_id = ?) as github_verified_students`
            )
            .get(
              scopedInstitutionId,
              scopedInstitutionId,
              scopedInstitutionId,
              scopedInstitutionId,
              scopedInstitutionId
            ) as {
            total_students: number;
            s5_passed_students: number;
            interviewed_students: number;
            completed_cycles: number;
            github_verified_students: number;
          })
        : (db
            .prepare(
              `SELECT
                 (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) as total_students,
                 (SELECT COUNT(DISTINCT user_id) FROM journey_progress WHERE stage = 'S5' AND status = 'done') as s5_passed_students,
                 (SELECT COUNT(DISTINCT user_id) FROM interview_sessions WHERE status = 'completed') as interviewed_students,
                 (SELECT COUNT(*) FROM reports) as completed_cycles,
                 (SELECT COUNT(*) FROM profiles WHERE github_verified_json LIKE '%"verified":true%') as github_verified_students`
            )
            .get() as {
            total_students: number;
            s5_passed_students: number;
            interviewed_students: number;
            completed_cycles: number;
            github_verified_students: number;
          });

      const resumeBeforeAfter = roleId
        ? (db
            .prepare(
              `SELECT
                 AVG(first_score) as avg_before_s5,
                 AVG(latest_score) as avg_after_s5,
                 COUNT(*) as candidate_count
               FROM (
                 SELECT r.user_id,
                   (SELECT rfr1.score FROM role_fit_reports rfr1
                    JOIN resume_versions rv1 ON rv1.id = rfr1.version_id
                    WHERE rv1.resume_id = r.id AND rfr1.role_id = ?
                    ORDER BY rfr1.created_at ASC LIMIT 1) as first_score,
                   (SELECT rfr2.score FROM role_fit_reports rfr2
                    JOIN resume_versions rv2 ON rv2.id = rfr2.version_id
                    WHERE rv2.resume_id = r.id AND rfr2.role_id = ?
                    ORDER BY rfr2.created_at DESC LIMIT 1) as latest_score
                 FROM resumes r
                 JOIN profiles p ON p.user_id = r.user_id
                 JOIN users u ON u.id = r.user_id
                 WHERE p.target_role_id = ?
                   AND (? IS NULL OR u.institution_id = ?)
               )
               WHERE first_score IS NOT NULL`
            )
            .get(roleId, roleId, roleId, scopedInstitutionId, scopedInstitutionId) as {
            avg_before_s5: number | null;
            avg_after_s5: number | null;
            candidate_count: number;
          })
        : (db
            .prepare(
              `SELECT
                 AVG(first_score) as avg_before_s5,
                 AVG(latest_score) as avg_after_s5,
                 COUNT(*) as candidate_count
               FROM (
                 SELECT r.user_id,
                   (SELECT rfr1.score FROM role_fit_reports rfr1
                    JOIN resume_versions rv1 ON rv1.id = rfr1.version_id
                    WHERE rv1.resume_id = r.id
                    ORDER BY rfr1.created_at ASC LIMIT 1) as first_score,
                   (SELECT rfr2.score FROM role_fit_reports rfr2
                    JOIN resume_versions rv2 ON rv2.id = rfr2.version_id
                    WHERE rv2.resume_id = r.id
                    ORDER BY rfr2.created_at DESC LIMIT 1) as latest_score
                 FROM resumes r
                 JOIN users u ON u.id = r.user_id
                 WHERE (? IS NULL OR u.institution_id = ?)
               )
               WHERE first_score IS NOT NULL`
            )
            .get(scopedInstitutionId, scopedInstitutionId) as {
            avg_before_s5: number | null;
            avg_after_s5: number | null;
            candidate_count: number;
          });

      const topMissingSkills = roleId
        ? (db
            .prepare(
              `SELECT s.name as skill_name,
                      ROUND(AVG(g.gap_score), 1) as avg_gap_score,
                      ROUND(SUM(g.gap_score), 1) as total_gap_score,
                      COUNT(DISTINCT g.user_id) as student_count
               FROM user_skill_gaps g
               JOIN skills s ON s.id = g.skill_id
               JOIN users u ON u.id = g.user_id
               WHERE g.role_id = ? AND g.gap_score > 0 AND (? IS NULL OR u.institution_id = ?)
               GROUP BY g.skill_id
               ORDER BY avg_gap_score DESC, student_count DESC
               LIMIT 5`
            )
            .all(roleId, scopedInstitutionId, scopedInstitutionId) as Array<{
            skill_name: string;
            avg_gap_score: number;
            total_gap_score: number;
            student_count: number;
          }>)
        : (db
            .prepare(
              `SELECT s.name as skill_name,
                      ROUND(AVG(g.gap_score), 1) as avg_gap_score,
                      ROUND(SUM(g.gap_score), 1) as total_gap_score,
                      COUNT(DISTINCT g.user_id) as student_count
               FROM user_skill_gaps g
               JOIN skills s ON s.id = g.skill_id
               JOIN users u ON u.id = g.user_id
               WHERE g.gap_score > 0 AND (? IS NULL OR u.institution_id = ?)
               GROUP BY g.skill_id
               ORDER BY total_gap_score DESC, avg_gap_score DESC
               LIMIT 5`
            )
            .all(scopedInstitutionId, scopedInstitutionId) as Array<{
            skill_name: string;
            avg_gap_score: number;
            total_gap_score: number;
            student_count: number;
          }>);

      const cycleGapReduction = roleId
        ? (db
            .prepare(
              `SELECT sg.cycle_label,
                      ROUND(AVG(sg.total_gap_score), 1) as avg_gap_score,
                      ROUND(AVG(sg.interview_score), 1) as avg_interview_score,
                      COUNT(*) as samples
               FROM skill_gap_snapshots sg
               JOIN users u ON u.id = sg.user_id
               WHERE sg.role_id = ? AND (? IS NULL OR u.institution_id = ?)
               GROUP BY sg.cycle_label
               ORDER BY CASE WHEN sg.cycle_label = 'Baseline' THEN 0 ELSE 1 END, sg.cycle_label ASC`
            )
            .all(roleId, scopedInstitutionId, scopedInstitutionId) as Array<{
            cycle_label: string;
            avg_gap_score: number;
            avg_interview_score: number | null;
            samples: number;
          }>)
        : (db
            .prepare(
              `SELECT sg.cycle_label,
                      ROUND(AVG(sg.total_gap_score), 1) as avg_gap_score,
                      ROUND(AVG(sg.interview_score), 1) as avg_interview_score,
                      COUNT(*) as samples
               FROM skill_gap_snapshots sg
               JOIN users u ON u.id = sg.user_id
               WHERE (? IS NULL OR u.institution_id = ?)
               GROUP BY sg.cycle_label
               ORDER BY CASE WHEN sg.cycle_label = 'Baseline' THEN 0 ELSE 1 END, sg.cycle_label ASC`
            )
            .all(scopedInstitutionId, scopedInstitutionId) as Array<{
            cycle_label: string;
            avg_gap_score: number;
            avg_interview_score: number | null;
            samples: number;
          }>);

      const stageFunnel = db
        .prepare(
          `SELECT jp.stage, COUNT(*) as completed_count
           FROM journey_progress jp
           JOIN users u ON u.id = jp.user_id
           WHERE jp.status = 'done' AND (? IS NULL OR u.institution_id = ?)
           GROUP BY jp.stage`
        )
        .all(scopedInstitutionId, scopedInstitutionId) as Array<{
        stage: StageId;
        completed_count: number;
      }>;

      const aiStats = db
        .prepare(
          `SELECT COUNT(*) as total_runs,
                  ROUND(AVG(latency_ms)) as avg_latency_ms,
                  ROUND(COALESCE(SUM(cost), 0), 4) as total_cost
           FROM ai_runs`
        )
        .get() as { total_runs: number; avg_latency_ms: number | null; total_cost: number };

      const departmentComparison = db
        .prepare(
          `SELECT COALESCE(d.name, 'General Cohort') as department_name,
                  COUNT(DISTINCT u.id) as student_count,
                  ROUND(AVG((SELECT MAX(rfr.score)
                             FROM resumes rs
                             JOIN resume_versions rv ON rv.resume_id = rs.id
                             JOIN role_fit_reports rfr ON rfr.version_id = rv.id
                             WHERE rs.user_id = u.id)), 1) as avg_resume_score,
                  ROUND(AVG((SELECT MAX(rp.overall_score)
                             FROM interview_sessions iss
                             JOIN reports rp ON rp.session_id = iss.id
                             WHERE iss.user_id = u.id)), 1) as avg_interview_score
           FROM users u
           LEFT JOIN enrollments e ON e.user_id = u.id
           LEFT JOIN departments d ON d.id = e.department_id
           WHERE u.role = 'candidate' AND u.deleted_at IS NULL
             AND (? IS NULL OR u.institution_id = ?)
           GROUP BY COALESCE(d.name, 'General Cohort')
           ORDER BY student_count DESC`
        )
        .all(scopedInstitutionId, scopedInstitutionId) as Array<{
        department_name: string;
        student_count: number;
        avg_resume_score: number | null;
        avg_interview_score: number | null;
      }>;

      const readinessRows = db
        .prepare(
          `SELECT COALESCE((SELECT MAX(rp.overall_score)
                            FROM interview_sessions iss
                            JOIN reports rp ON rp.session_id = iss.id
                            WHERE iss.user_id = u.id), 0) as interview_score,
                  COALESCE((SELECT MAX(rfr.score)
                            FROM resumes rs
                            JOIN resume_versions rv ON rv.resume_id = rs.id
                            JOIN role_fit_reports rfr ON rfr.version_id = rv.id
                            WHERE rs.user_id = u.id), 0) as resume_score
           FROM users u
           WHERE u.role = 'candidate' AND u.deleted_at IS NULL
             AND (? IS NULL OR u.institution_id = ?)`
        )
        .all(scopedInstitutionId, scopedInstitutionId) as Array<{
        interview_score: number;
        resume_score: number;
      }>;

      const readinessDistribution = [
        { band: 'Interview Ready (>=75)', count: readinessRows.filter((r) => r.interview_score >= 75 || (r.interview_score === 0 && r.resume_score >= 80)).length },
        { band: 'Progressing (50-74)', count: readinessRows.filter((r) => !(r.interview_score >= 75 || (r.interview_score === 0 && r.resume_score >= 80)) && Math.max(r.interview_score, r.resume_score) >= 50).length },
        { band: 'Needs Foundation (<50)', count: readinessRows.filter((r) => Math.max(r.interview_score, r.resume_score) < 50).length },
      ];

      res.json({
        summary: summaryRow,
        resumeBeforeAfter: {
          avgBeforeS5: resumeBeforeAfter.avg_before_s5
            ? Number(resumeBeforeAfter.avg_before_s5.toFixed(1))
            : 0,
          avgAfterS5: resumeBeforeAfter.avg_after_s5
            ? Number(resumeBeforeAfter.avg_after_s5.toFixed(1))
            : 0,
          candidateCount: resumeBeforeAfter.candidate_count,
        },
        topMissingSkills,
        cycleGapReduction,
        stageFunnel,
        aiStats,
        departmentComparison,
        readinessDistribution,
      });
    }
  );

  // --- Built-In Engineering & Benchmark Inspector (RBAC-Protected) ---
  router.get(
    '/telemetry',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (_req, res) => {
      const recentRuns = db
        .prepare(
          `SELECT id, purpose, prompt_version, model, input_hash, latency_ms, cost, prompt_tokens, completion_tokens, created_at
           FROM ai_runs
           ORDER BY created_at DESC
           LIMIT 25`
        )
        .all() as Array<{
        id: string;
        purpose: string;
        prompt_version: string;
        model: string;
        input_hash: string;
        latency_ms: number;
        cost: number;
        prompt_tokens: number;
        completion_tokens: number;
        created_at: string;
      }>;

      const aggregate = db
        .prepare(
          `SELECT COUNT(*) as total_runs,
                  ROUND(AVG(latency_ms)) as avg_latency_ms,
                  SUM(CASE WHEN model != 'gemini-4-hydrogen' THEN 1 ELSE 0 END) as fallback_runs,
                  ROUND(COALESCE(SUM(cost), 0), 5) as total_cost
           FROM ai_runs`
        )
        .get() as {
        total_runs: number;
        avg_latency_ms: number | null;
        fallback_runs: number | null;
        total_cost: number;
      };

      const recentAudit = db
        .prepare(
          `SELECT id, action, entity, substr(COALESCE(entity_id, ''), 1, 12) as entity_ref, at
           FROM audit_logs
           ORDER BY at DESC
           LIMIT 20`
        )
        .all() as Array<{
        id: string;
        action: string;
        entity: string;
        entity_ref: string;
        at: string;
      }>;

      const injectionEvents = db
        .prepare(
          `SELECT COUNT(*) as cnt
           FROM resume_versions
           WHERE raw_text LIKE '%[FILTERED_DIRECTIVE]%' OR parsed_json LIKE '%[FILTERED_DIRECTIVE]%'`
        )
        .get() as { cnt: number };

      res.json({
        activePrimaryModel: 'gemini-4-hydrogen (ThinkingLevel.LOW)',
        fallbackModel: 'gemini-3.1-flash-lite',
        sanitizerRulesActive: 4,
        injectionDirectivesNeutralized: injectionEvents.cnt,
        aggregate: {
          totalRuns: aggregate.total_runs,
          avgLatencyMs: aggregate.avg_latency_ms ?? 0,
          fallbackRuns: aggregate.fallback_runs ?? 0,
          totalCostUsd: aggregate.total_cost ?? 0,
        },
        recentRuns,
        recentAudit,
      });
    }
  );

  return router;
}
