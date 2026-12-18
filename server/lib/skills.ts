import crypto from 'node:crypto';
import { db } from '../db.ts';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Word-boundary matcher so short tokens like "c", "r", or "go"
 * never falsely match inside unrelated words like "score" or "architecture".
 */
export function textMentionsToken(text: string, token: string): boolean {
  const t = token.trim().toLowerCase();
  if (!t) return false;
  if (t.length <= 2) {
    const rx = new RegExp(`(^|[^a-z0-9])${escapeRegExp(t)}([^a-z0-9]|$)`, 'i');
    return rx.test(text);
  }
  return text.toLowerCase().includes(t);
}

export function recomputeUserSkillGaps(userId: string): void {
  const profile = db
    .prepare('SELECT target_role_id, github_verified_json FROM profiles WHERE user_id = ?')
    .get(userId) as { target_role_id: string | null; github_verified_json?: string } | undefined;

  if (!profile?.target_role_id) return;
  const roleId = profile.target_role_id;

  let githubVerifiedLangs: string[] = [];
  if (profile.github_verified_json) {
    try {
      const parsedGh = JSON.parse(profile.github_verified_json) as {
        verified?: boolean;
        languages?: string[];
      };
      if (parsedGh.verified && Array.isArray(parsedGh.languages)) {
        githubVerifiedLangs = parsedGh.languages.map((l) => l.toLowerCase());
      }
    } catch {
      // ignore invalid json
    }
  }

  const resume = db
    .prepare('SELECT current_version_id FROM resumes WHERE user_id = ?')
    .get(userId) as { current_version_id: string | null } | undefined;

  const evidenceText = resume?.current_version_id
    ? (
        db
          .prepare(
            "SELECT title, text, skills_json FROM resume_items WHERE version_id = ? AND type IN ('project','experience')"
          )
          .all(resume.current_version_id) as Array<{
          title: string;
          text: string;
          skills_json: string;
        }>
      )
        .map((r) => `${r.title} ${r.text} ${r.skills_json}`)
        .join('\n')
        .toLowerCase()
    : '';

  const roleSkills = db
    .prepare(
      `SELECT rs.skill_id, rs.importance, rs.expected_depth, s.name
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ?`
    )
    .all(roleId) as Array<{
    skill_id: string;
    importance: number;
    expected_depth: 'aware' | 'working' | 'strong';
    name: string;
  }>;

  const depthMap: Record<string, number> = { aware: 1, working: 2, strong: 3 };
  const aliasStmt = db.prepare('SELECT alias FROM skill_aliases WHERE skill_id = ?');
  const masteryStmt = db.prepare(
    'SELECT score FROM user_mastery WHERE user_id = ? AND skill_id = ?'
  );
  const interviewStmt = db.prepare(
    `SELECT AVG((ts.correctness + ts.depth + ts.specificity) / 3.0) as avg_score,
            SUM(ts.sandbox_passed) as sandbox_passed,
            SUM(ts.sandbox_total) as sandbox_total,
            COUNT(*) as cnt
     FROM turns t
     JOIN turn_scores ts ON ts.turn_id = t.id
     JOIN interview_rounds ir ON ir.id = t.round_id
     JOIN interview_sessions iss ON iss.id = ir.session_id
     WHERE iss.user_id = ? AND t.skill_id = ?`
  );

  const upsertGap = db.prepare(`
    INSERT INTO user_skill_gaps (id, user_id, skill_id, role_id, current_level, expected_level, gap_score, evidence_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, skill_id, role_id) DO UPDATE SET
      current_level = excluded.current_level,
      expected_level = excluded.expected_level,
      gap_score = excluded.gap_score,
      evidence_json = excluded.evidence_json,
      updated_at = datetime('now')
  `);

  for (const rs of roleSkills) {
    const aliases = (aliasStmt.all(rs.skill_id) as Array<{ alias: string }>).map((a) =>
      a.alias.toLowerCase()
    );
    const skillTokens = [rs.name.toLowerCase(), ...aliases];
    const hasResumeEvidence = skillTokens.some((al) => textMentionsToken(evidenceText, al));
    const hasGithubEvidence =
      githubVerifiedLangs.length > 0 &&
      skillTokens.some((al) =>
        githubVerifiedLangs.some((lang) => textMentionsToken(lang, al) || (al.length > 2 && al === lang))
      );

    const masteryRow = masteryStmt.get(userId, rs.skill_id) as { score: number } | undefined;
    const quizMastery = masteryRow?.score ?? 0;

    const interviewRow = interviewStmt.get(userId, rs.skill_id) as {
      avg_score: number | null;
      sandbox_passed: number | null;
      sandbox_total: number | null;
      cnt: number;
    };

    const resumePts =
      hasResumeEvidence && hasGithubEvidence ? 1.35 : hasResumeEvidence || hasGithubEvidence ? 1.0 : 0;
    const quizPts = quizMastery >= 80 ? 1.0 : quizMastery >= 50 ? 0.5 : 0;

    let effectiveInterviewScore = interviewRow.avg_score ?? 0;
    if ((interviewRow.sandbox_total ?? 0) > 0 && interviewRow.avg_score !== null) {
      const sandboxRatio10 =
        ((interviewRow.sandbox_passed ?? 0) / (interviewRow.sandbox_total ?? 1)) * 10;
      effectiveInterviewScore = interviewRow.avg_score * 0.65 + sandboxRatio10 * 0.35;
    }

    const interviewPts =
      interviewRow.cnt > 0 && interviewRow.avg_score !== null
        ? effectiveInterviewScore >= 7.5
          ? 1.5
          : effectiveInterviewScore >= 5.5
          ? 0.8
          : 0.2
        : 0;

    let currentLevel = 0;
    if (interviewRow.cnt > 0) {
      const combined = resumePts * 0.6 + quizPts * 0.8 + interviewPts * 1.1;
      currentLevel = combined >= 2.5 ? 3 : combined >= 1.5 ? 2 : combined >= 0.7 ? 1 : 0;
    } else {
      const combined = resumePts + quizPts;
      currentLevel = combined >= 2.0 ? 2 : combined >= 0.5 ? 1 : 0;
    }

    const expectedLevel = depthMap[rs.expected_depth] ?? 2;
    const gapScore = Math.max(0, rs.importance * (expectedLevel - currentLevel));

    upsertGap.run(
      crypto.randomUUID(),
      userId,
      rs.skill_id,
      roleId,
      currentLevel,
      expectedLevel,
      gapScore,
      JSON.stringify({
        resumeEvidence: hasResumeEvidence,
        githubEvidence: hasGithubEvidence,
        sandboxPassed: interviewRow.sandbox_passed ?? 0,
        sandboxTotal: interviewRow.sandbox_total ?? 0,
        quizMastery,
        interviewTurns: interviewRow.cnt,
        interviewAvg: interviewRow.avg_score ? Number(interviewRow.avg_score.toFixed(1)) : null,
      })
    );
  }
}

export function recordSkillGapSnapshot(
  userId: string,
  cycleLabel: string,
  sessionId?: string | null,
  interviewScore?: number | null
): void {
  const profile = db
    .prepare('SELECT target_role_id FROM profiles WHERE user_id = ?')
    .get(userId) as { target_role_id: string | null } | undefined;
  if (!profile?.target_role_id) return;

  const gaps = db
    .prepare('SELECT gap_score FROM user_skill_gaps WHERE user_id = ? AND role_id = ?')
    .all(userId, profile.target_role_id) as Array<{ gap_score: number }>;
  if (gaps.length === 0) return;

  const totalGapScore = gaps.reduce((acc, g) => acc + g.gap_score, 0);
  const closedSkillsCount = gaps.filter((g) => g.gap_score <= 0).length;

  if (cycleLabel === 'Baseline') {
    const existingBaseline = db
      .prepare(
        "SELECT id FROM skill_gap_snapshots WHERE user_id = ? AND role_id = ? AND cycle_label = 'Baseline'"
      )
      .get(userId, profile.target_role_id) as { id: string } | undefined;
    if (existingBaseline) return;
  }

  if (sessionId) {
    const existingForSession = db
      .prepare('SELECT id FROM skill_gap_snapshots WHERE session_id = ?')
      .get(sessionId) as { id: string } | undefined;
    if (existingForSession) {
      db.prepare(
        'UPDATE skill_gap_snapshots SET total_gap_score = ?, closed_skills_count = ?, total_skills_count = ?, interview_score = ? WHERE id = ?'
      ).run(totalGapScore, closedSkillsCount, gaps.length, interviewScore ?? null, existingForSession.id);
      return;
    }
  }

  db.prepare(
    `INSERT INTO skill_gap_snapshots (id, user_id, role_id, session_id, cycle_label, total_gap_score, closed_skills_count, total_skills_count, interview_score)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    userId,
    profile.target_role_id,
    sessionId ?? null,
    cycleLabel,
    totalGapScore,
    closedSkillsCount,
    gaps.length,
    interviewScore ?? null
  );
}

export function computeHistoricalGapSummary(
  userId: string,
  roleId: string,
  upToSessionAt: string | null
): { totalGapScore: number; closedSkills: number; totalSkills: number } {
  const resume = db
    .prepare('SELECT current_version_id FROM resumes WHERE user_id = ?')
    .get(userId) as { current_version_id: string | null } | undefined;

  const evidenceText = resume?.current_version_id
    ? (
        db
          .prepare(
            "SELECT title, text, skills_json FROM resume_items WHERE version_id = ? AND type IN ('project','experience')"
          )
          .all(resume.current_version_id) as Array<{
          title: string;
          text: string;
          skills_json: string;
        }>
      )
        .map((r) => `${r.title} ${r.text} ${r.skills_json}`)
        .join('\n')
        .toLowerCase()
    : '';

  const roleSkills = db
    .prepare(
      `SELECT rs.skill_id, rs.importance, rs.expected_depth, s.name
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ?`
    )
    .all(roleId) as Array<{
    skill_id: string;
    importance: number;
    expected_depth: 'aware' | 'working' | 'strong';
    name: string;
  }>;

  const depthMap: Record<string, number> = { aware: 1, working: 2, strong: 3 };
  const aliasStmt = db.prepare('SELECT alias FROM skill_aliases WHERE skill_id = ?');

  let totalGapScore = 0;
  let closedSkills = 0;

  for (const rs of roleSkills) {
    const aliases = (aliasStmt.all(rs.skill_id) as Array<{ alias: string }>).map((a) =>
      a.alias.toLowerCase()
    );
    const hasResumeEvidence = [rs.name.toLowerCase(), ...aliases].some((al) =>
      textMentionsToken(evidenceText, al)
    );
    const resumePts = hasResumeEvidence ? 1.0 : 0;

    let quizPts = 0;
    let interviewAvg: number | null = null;
    let interviewCnt = 0;

    if (upToSessionAt !== null) {
      const skillQuizzes = db
        .prepare(
          `SELECT q.id FROM quizzes q
           JOIN lessons l ON l.id = q.lesson_id
           WHERE l.skill_id = ?`
        )
        .all(rs.skill_id) as Array<{ id: string }>;

      let passedCount = 0;
      for (const sq of skillQuizzes) {
        const latest = db
          .prepare(
            'SELECT correct FROM quiz_attempts WHERE user_id = ? AND quiz_id = ? AND taken_at <= ? ORDER BY taken_at DESC LIMIT 1'
          )
          .get(userId, sq.id, upToSessionAt) as { correct: number } | undefined;
        if (latest?.correct === 1) passedCount += 1;
      }
      const quizMastery =
        skillQuizzes.length > 0 ? Math.round((passedCount / skillQuizzes.length) * 100) : 0;
      quizPts = quizMastery >= 80 ? 1.0 : quizMastery >= 50 ? 0.5 : 0;

      const interviewRow = db
        .prepare(
          `SELECT AVG((ts.correctness + ts.depth + ts.specificity) / 3.0) as avg_score, COUNT(*) as cnt
           FROM turns t
           JOIN turn_scores ts ON ts.turn_id = t.id
           JOIN interview_rounds ir ON ir.id = t.round_id
           JOIN interview_sessions iss ON iss.id = ir.session_id
           WHERE iss.user_id = ? AND t.skill_id = ? AND iss.started_at <= ?`
        )
        .get(userId, rs.skill_id, upToSessionAt) as { avg_score: number | null; cnt: number };

      interviewAvg = interviewRow.avg_score;
      interviewCnt = interviewRow.cnt;
    }

    const interviewPts =
      interviewCnt > 0 && interviewAvg !== null
        ? interviewAvg >= 7.5
          ? 1.5
          : interviewAvg >= 5.5
          ? 0.8
          : 0.2
        : 0;

    let currentLevel = 0;
    if (interviewCnt > 0) {
      const combined = resumePts * 0.6 + quizPts * 0.8 + interviewPts * 1.1;
      currentLevel = combined >= 2.5 ? 3 : combined >= 1.5 ? 2 : combined >= 0.7 ? 1 : 0;
    } else {
      const combined = resumePts + quizPts;
      currentLevel = combined >= 2.0 ? 2 : combined >= 0.5 ? 1 : 0;
    }

    const expectedLevel = depthMap[rs.expected_depth] ?? 2;
    const gapScore = Math.max(0, rs.importance * (expectedLevel - currentLevel));
    totalGapScore += gapScore;
    if (gapScore <= 0) closedSkills += 1;
  }

  return { totalGapScore, closedSkills, totalSkills: roleSkills.length };
}
