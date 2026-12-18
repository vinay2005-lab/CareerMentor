import crypto from 'node:crypto';
import { db } from '../db.ts';
import { textMentionsToken } from '../lib/skills.ts';
import { CODING_CHALLENGES } from './codingEngine.ts';

export const ASSESSMENT_VERSION = 'ci-v1.0';

export type EvidenceSource =
  | 'self_reported'
  | 'resume_extracted'
  | 'github_verified'
  | 'quiz_demonstrated'
  | 'coding_assessment'
  | 'interview_demonstrated'
  | 'mentor_assessment';

export interface CompetencyRecordView {
  id: string;
  skill_id: string;
  skill_name: string;
  skill_category: string;
  evidence_source: EvidenceSource;
  evidence_reference: string;
  assessed_at: string;
  demonstrated_proficiency: number;
  confidence_level: 'low' | 'medium' | 'high';
  assessment_version: string;
  explanation: string;
  updated_at: string;
}

export interface UnifiedSkillSummary {
  skill_id: string;
  skill_name: string;
  category: string;
  importance: number;
  expected_depth: string;
  claimed_in_resume: boolean;
  github_verified: boolean;
  quiz_score: number | null;
  coding_score: number | null;
  interview_score: number | null;
  mentor_score: number | null;
  verified_proficiency: number; // strictly non-resume demonstrated evidence (0-100)
  overall_confidence: 'low' | 'medium' | 'high';
  evidence_status: 'verified_strong' | 'partially_verified' | 'claimed_unverified' | 'missing';
  inconsistency_flag: string | null;
  sources: CompetencyRecordView[];
}

export interface ExplainableAssessmentInput {
  userId: string;
  assessmentType: 'resume' | 'interview_turn' | 'interview_report' | 'coding' | 'quiz';
  referenceId: string;
  score: number;
  maxScore: number;
  criteria: Array<{ name: string; score: number; max: number; note?: string }>;
  supportingEvidence: string[];
  missingEvidence: string[];
  explanation: string;
  confidenceLevel: 'low' | 'medium' | 'high';
  modelVersion: string;
  rubricVersion: string;
}

function upsertCompetencyRecord(params: {
  userId: string;
  skillId: string;
  skillCategory: string;
  source: EvidenceSource;
  reference: string;
  proficiency: number;
  confidence: 'low' | 'medium' | 'high';
  explanation: string;
  historyReason: string;
}): void {
  const clamped = Math.max(0, Math.min(100, Math.round(params.proficiency)));
  const existing = db
    .prepare(
      'SELECT id, demonstrated_proficiency FROM competency_records WHERE user_id = ? AND skill_id = ? AND evidence_source = ?'
    )
    .get(params.userId, params.skillId, params.source) as
    | { id: string; demonstrated_proficiency: number }
    | undefined;

  if (existing) {
    const delta = clamped - existing.demonstrated_proficiency;
    db.prepare(
      `UPDATE competency_records
       SET evidence_reference = ?, demonstrated_proficiency = ?, confidence_level = ?,
           assessment_version = ?, explanation = ?, assessed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      params.reference,
      clamped,
      params.confidence,
      ASSESSMENT_VERSION,
      params.explanation,
      existing.id
    );

    if (Math.abs(delta) >= 1) {
      db.prepare(
        `INSERT INTO competency_history (id, user_id, skill_id, evidence_source, previous_proficiency, new_proficiency, delta, reason, assessment_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        params.userId,
        params.skillId,
        params.source,
        existing.demonstrated_proficiency,
        clamped,
        delta,
        params.historyReason,
        ASSESSMENT_VERSION
      );
    }
  } else {
    db.prepare(
      `INSERT INTO competency_records (id, user_id, skill_id, skill_category, evidence_source, evidence_reference, demonstrated_proficiency, confidence_level, assessment_version, explanation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      params.userId,
      params.skillId,
      params.skillCategory,
      params.source,
      params.reference,
      clamped,
      params.confidence,
      ASSESSMENT_VERSION,
      params.explanation
    );

    db.prepare(
      `INSERT INTO competency_history (id, user_id, skill_id, evidence_source, previous_proficiency, new_proficiency, delta, reason, assessment_version)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      params.userId,
      params.skillId,
      params.source,
      clamped,
      clamped,
      params.historyReason,
      ASSESSMENT_VERSION
    );
  }
}

export function recordAssessmentExplanation(input: ExplainableAssessmentInput): string {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO assessment_explanations
     (id, user_id, assessment_type, reference_id, score, max_score, criteria_json, supporting_evidence_json, missing_evidence_json, explanation, confidence_level, model_version, rubric_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.userId,
    input.assessmentType,
    input.referenceId,
    input.score,
    input.maxScore,
    JSON.stringify(input.criteria),
    JSON.stringify(input.supportingEvidence),
    JSON.stringify(input.missingEvidence),
    input.explanation,
    input.confidenceLevel,
    input.modelVersion,
    input.rubricVersion
  );
  return id;
}

/**
 * Reconciles all real assessment evidence for a candidate under ci-v1.0 rules.
 * Strictly avoids treating resume/self claims as demonstrated technical proficiency.
 */
export function syncCareerIntelligence(userId: string, extraRoleIds: string[] = []): void {
  const profile = db
    .prepare('SELECT target_role_id, github_verified_json, github_repo_url FROM profiles WHERE user_id = ?')
    .get(userId) as
    | { target_role_id: string | null; github_verified_json?: string; github_repo_url?: string }
    | undefined;

  const passportRoles = db
    .prepare('SELECT role_id FROM passport_role_profiles WHERE user_id = ?')
    .all(userId) as Array<{ role_id: string }>;

  const roleIds = Array.from(
    new Set(
      [
        profile?.target_role_id || null,
        ...passportRoles.map((r) => r.role_id),
        ...extraRoleIds,
      ].filter((id): id is string => Boolean(id))
    )
  );

  if (roleIds.length === 0) return;

  const placeholders = roleIds.map(() => '?').join(',');
  const rawRoleSkills = db
    .prepare(
      `SELECT rs.skill_id, s.name, s.category, rs.importance, rs.expected_depth
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id IN (${placeholders})`
    )
    .all(...roleIds) as Array<{
    skill_id: string;
    name: string;
    category: string;
    importance: number;
    expected_depth: string;
  }>;

  const seenSkillIds = new Set<string>();
  const roleSkills: typeof rawRoleSkills = [];
  for (const rs of rawRoleSkills) {
    if (seenSkillIds.has(rs.skill_id)) continue;
    seenSkillIds.add(rs.skill_id);
    roleSkills.push(rs);
  }

  const resume = db
    .prepare('SELECT current_version_id FROM resumes WHERE user_id = ?')
    .get(userId) as { current_version_id: string | null } | undefined;

  let listedSkillsText = '';
  let bulletEvidenceText = '';
  if (resume?.current_version_id) {
    const rv = db
      .prepare('SELECT parsed_json FROM resume_versions WHERE id = ?')
      .get(resume.current_version_id) as { parsed_json: string } | undefined;
    if (rv?.parsed_json) {
      try {
        const parsed = JSON.parse(rv.parsed_json) as { skills_listed?: string[] };
        listedSkillsText = (parsed.skills_listed || []).join(' ').toLowerCase();
      } catch {
        // ignore
      }
    }
    const items = db
      .prepare(
        "SELECT title, text, skills_json FROM resume_items WHERE version_id = ? AND type IN ('project','experience')"
      )
      .all(resume.current_version_id) as Array<{ title: string; text: string; skills_json: string }>;
    bulletEvidenceText = items.map((i) => `${i.title} ${i.text} ${i.skills_json}`).join('\n').toLowerCase();
  }

  let githubVerified = false;
  let githubLangs: string[] = [];
  if (profile?.github_verified_json) {
    try {
      const parsedGh = JSON.parse(profile.github_verified_json) as {
        verified?: boolean;
        languages?: string[];
      };
      githubVerified = Boolean(parsedGh.verified);
      githubLangs = Array.isArray(parsedGh.languages)
        ? parsedGh.languages.map((l) => l.toLowerCase())
        : [];
    } catch {
      githubVerified = false;
    }
  }

  const aliasStmt = db.prepare('SELECT alias FROM skill_aliases WHERE skill_id = ?');
  const masteryStmt = db.prepare('SELECT score, updated_at FROM user_mastery WHERE user_id = ? AND skill_id = ?');
  const interviewStmt = db.prepare(
    `SELECT AVG((ts.correctness + ts.depth + ts.specificity) / 3.0) as avg_score,
            COUNT(*) as cnt
     FROM turns t
     JOIN turn_scores ts ON ts.turn_id = t.id
     JOIN interview_rounds ir ON ir.id = t.round_id
     JOIN interview_sessions iss ON iss.id = ir.session_id
     WHERE iss.user_id = ? AND t.skill_id = ?`
  );
  const codingStats = db
    .prepare(
      `SELECT id, challenge_id, language, passed_count, total_count, created_at
       FROM coding_submissions
       WHERE user_id = ? AND status = 'executed'
       ORDER BY (CAST(passed_count AS REAL) / CASE WHEN total_count > 0 THEN total_count ELSE 1 END) DESC, created_at DESC
       LIMIT 20`
    )
    .all(userId) as Array<{
    id: string;
    challenge_id: string;
    language: string;
    passed_count: number;
    total_count: number;
    created_at: string;
  }>;

  const mentorRows = db
    .prepare(
      `SELECT mf.rating, mf.decision, mf.comment, mf.target_ref_id
       FROM mentor_feedback mf
       WHERE mf.student_id = ? AND mf.target_type = 'competency'
       ORDER BY mf.created_at DESC`
    )
    .all(userId) as Array<{
    rating: number | null;
    decision: string;
    comment: string;
    target_ref_id: string;
  }>;

  for (const rs of roleSkills) {
    const aliases = (aliasStmt.all(rs.skill_id) as Array<{ alias: string }>).map((a) =>
      a.alias.toLowerCase()
    );
    const tokens = [rs.name.toLowerCase(), ...aliases];

    const inSelfList = tokens.some((t) => textMentionsToken(listedSkillsText, t));
    const inResumeBullets = tokens.some((t) => textMentionsToken(bulletEvidenceText, t));
    if (inSelfList && !inResumeBullets) {
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'self_reported',
        reference: resume?.current_version_id || 'skills_listed',
        proficiency: 25,
        confidence: 'low',
        explanation: `Listed in resume skills section for ${rs.name}, but lacks project/work evidence.`,
        historyReason: 'Resume skill list sync',
      });
    }
    if (inResumeBullets) {
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'resume_extracted',
        reference: resume?.current_version_id || 'resume_items',
        proficiency: 55,
        confidence: 'medium',
        explanation: `Mentioned inside project/work context for ${rs.name} (requires assessment proof to confirm mastery).`,
        historyReason: 'Resume project/experience context extracted',
      });
    }

    if (
      githubVerified &&
      tokens.some((t) => githubLangs.some((lang) => textMentionsToken(lang, t) || lang === t))
    ) {
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'github_verified',
        reference: profile?.github_repo_url || 'github_repo',
        proficiency: 70,
        confidence: 'medium',
        explanation: `Verified public repository language match on GitHub for ${rs.name} (repository presence only; does not assert sole authorship).`,
        historyReason: 'GitHub repository language evidence detected',
      });
    }

    const mastery = masteryStmt.get(userId, rs.skill_id) as
      | { score: number; updated_at: string }
      | undefined;
    if (mastery && mastery.score > 0) {
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'quiz_demonstrated',
        reference: `mastery:${rs.skill_id}`,
        proficiency: mastery.score,
        confidence: mastery.score >= 70 ? 'high' : 'medium',
        explanation: `Demonstrated ${mastery.score}% accuracy on Stage S7 concept mastery quizzes.`,
        historyReason: `Quiz mastery updated to ${mastery.score}%`,
      });
    }

    const intRow = interviewStmt.get(userId, rs.skill_id) as {
      avg_score: number | null;
      cnt: number;
    };
    if (intRow.cnt > 0 && intRow.avg_score !== null) {
      const pct = Math.round(intRow.avg_score * 10);
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'interview_demonstrated',
        reference: `${intRow.cnt} interview turn(s)`,
        proficiency: pct,
        confidence: intRow.cnt >= 2 ? 'high' : 'medium',
        explanation: `Averaged ${intRow.avg_score.toFixed(1)}/10 across ${intRow.cnt} spoken interview turn(s).`,
        historyReason: 'Interview turn evaluation aggregated',
      });
    }

    const matchingCoding = codingStats.filter((c) => {
      if (c.total_count <= 0) return false;
      const challengeMeta = CODING_CHALLENGES.find((ch) => ch.id === c.challenge_id);
      if (challengeMeta?.skillId === rs.skill_id) return true;
      return tokens.some((t) => textMentionsToken(c.language, t) || (t === 'sql' && c.language === 'sql'));
    });
    if (matchingCoding.length > 0) {
      const latest = matchingCoding[0];
      const pct = Math.round((latest.passed_count / Math.max(1, latest.total_count)) * 100);
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'coding_assessment',
        reference: latest.id,
        proficiency: pct,
        confidence: latest.total_count >= 3 ? 'high' : 'medium',
        explanation: `Passed ${latest.passed_count}/${latest.total_count} deterministic test cases in ${latest.language.toUpperCase()} sandbox.`,
        historyReason: `Coding assessment (${latest.language}) graded`,
      });
    }

    const mentorForSkill = mentorRows.find((m) => m.target_ref_id === rs.skill_id);
    if (mentorForSkill && typeof mentorForSkill.rating === 'number') {
      upsertCompetencyRecord({
        userId,
        skillId: rs.skill_id,
        skillCategory: rs.category,
        source: 'mentor_assessment',
        reference: `mentor:${mentorForSkill.decision}`,
        proficiency: mentorForSkill.rating,
        confidence: 'high',
        explanation: mentorForSkill.comment || 'Human mentor calibration rating recorded.',
        historyReason: 'Human mentor competency calibration',
      });
    }
  }
}

export function getCareerIntelligenceProfile(userId: string): {
  assessmentVersion: string;
  roleId: string | null;
  skills: UnifiedSkillSummary[];
  inconsistencies: Array<{ skill: string; issue: string; evidence: string }>;
  missingEvidence: Array<{ skill: string; importance: number; recommendedAction: string }>;
  recommendations: Array<{
    id: string;
    skillId: string;
    skillName: string;
    priority: 'high' | 'medium' | 'low';
    title: string;
    explanation: string;
    supportingEvidence: string;
    targetStage: string;
  }>;
  history: Array<{
    id: string;
    skill_name: string;
    evidence_source: string;
    previous_proficiency: number;
    new_proficiency: number;
    delta: number;
    reason: string;
    recorded_at: string;
  }>;
  explanations: Array<{
    id: string;
    assessment_type: string;
    reference_id: string;
    score: number;
    max_score: number;
    criteria: unknown[];
    supporting_evidence: string[];
    missing_evidence: string[];
    explanation: string;
    confidence_level: string;
    model_version: string;
    rubric_version: string;
    evaluated_at: string;
  }>;
  disputes: Array<Record<string, unknown>>;
} {
  syncCareerIntelligence(userId);

  const profile = db
    .prepare('SELECT target_role_id FROM profiles WHERE user_id = ?')
    .get(userId) as { target_role_id: string | null } | undefined;

  const roleId = profile?.target_role_id ?? null;
  if (!roleId) {
    return {
      assessmentVersion: ASSESSMENT_VERSION,
      roleId: null,
      skills: [],
      inconsistencies: [],
      missingEvidence: [],
      recommendations: [],
      history: [],
      explanations: [],
      disputes: [],
    };
  }

  const roleSkills = db
    .prepare(
      `SELECT rs.skill_id, s.name, s.category, rs.importance, rs.expected_depth
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ?
       ORDER BY rs.importance DESC, s.name ASC`
    )
    .all(roleId) as Array<{
    skill_id: string;
    name: string;
    category: string;
    importance: number;
    expected_depth: string;
  }>;

  const records = db
    .prepare(
      `SELECT cr.*, s.name as skill_name
       FROM competency_records cr
       JOIN skills s ON s.id = cr.skill_id
       WHERE cr.user_id = ?`
    )
    .all(userId) as unknown as CompetencyRecordView[];

  const bySkill = new Map<string, CompetencyRecordView[]>();
  for (const r of records) {
    const arr = bySkill.get(r.skill_id) ?? [];
    arr.push(r);
    bySkill.set(r.skill_id, arr);
  }

  const inconsistencies: Array<{ skill: string; issue: string; evidence: string }> = [];
  const missingEvidence: Array<{ skill: string; importance: number; recommendedAction: string }> = [];
  const recommendations: Array<{
    id: string;
    skillId: string;
    skillName: string;
    priority: 'high' | 'medium' | 'low';
    title: string;
    explanation: string;
    supportingEvidence: string;
    targetStage: string;
  }> = [];

  const skills: UnifiedSkillSummary[] = roleSkills.map((rs) => {
    const sources = bySkill.get(rs.skill_id) ?? [];
    const findSrc = (s: EvidenceSource) => sources.find((r) => r.evidence_source === s);

    const selfRec = findSrc('self_reported');
    const resumeRec = findSrc('resume_extracted');
    const ghRec = findSrc('github_verified');
    const quizRec = findSrc('quiz_demonstrated');
    const codingRec = findSrc('coding_assessment');
    const interviewRec = findSrc('interview_demonstrated');
    const mentorRec = findSrc('mentor_assessment');

    // Verified proficiency excludes self_reported and resume_extracted!
    const demonstratedParts: Array<{ score: number; weight: number }> = [];
    if (quizRec) demonstratedParts.push({ score: quizRec.demonstrated_proficiency, weight: 0.25 });
    if (codingRec) demonstratedParts.push({ score: codingRec.demonstrated_proficiency, weight: 0.35 });
    if (interviewRec) demonstratedParts.push({ score: interviewRec.demonstrated_proficiency, weight: 0.4 });
    if (ghRec) demonstratedParts.push({ score: ghRec.demonstrated_proficiency, weight: 0.15 });
    if (mentorRec) demonstratedParts.push({ score: mentorRec.demonstrated_proficiency, weight: 0.45 });

    const totalWeight = demonstratedParts.reduce((a, b) => a + b.weight, 0);
    const verifiedProficiency =
      totalWeight > 0
        ? Math.round(
            demonstratedParts.reduce((a, b) => a + b.score * b.weight, 0) / totalWeight
          )
        : 0;

    const claimedInResume = Boolean(resumeRec || selfRec);
    let inconsistencyFlag: string | null = null;

    if (claimedInResume && demonstratedParts.length === 0) {
      inconsistencyFlag =
        'Claimed on resume without demonstrated quiz, coding, or interview proof yet.';
      inconsistencies.push({
        skill: rs.name,
        issue: inconsistencyFlag,
        evidence: resumeRec?.explanation || selfRec?.explanation || 'Resume claim only',
      });
    } else if (claimedInResume && verifiedProficiency > 0 && verifiedProficiency < 55) {
      inconsistencyFlag = `Resume claims ${rs.name}, but demonstrated assessment proficiency is ${verifiedProficiency}%.`;
      inconsistencies.push({
        skill: rs.name,
        issue: inconsistencyFlag,
        evidence: demonstratedParts.map((p) => `${Math.round(p.score)}%`).join(', '),
      });
    }

    if (demonstratedParts.length === 0) {
      missingEvidence.push({
        skill: rs.name,
        importance: rs.importance,
        recommendedAction:
          rs.category.toLowerCase().includes('program') || rs.name.toLowerCase() === 'sql'
            ? `Complete the ${rs.name} Stage S7 quiz or run coding sandbox verification.`
            : `Complete the ${rs.name} concept check in Stage S7 and defend it in Mock Interview R2.`,
      });
    }

    const evidenceStatus: UnifiedSkillSummary['evidence_status'] =
      verifiedProficiency >= 70
        ? 'verified_strong'
        : verifiedProficiency > 0
        ? 'partially_verified'
        : claimedInResume
        ? 'claimed_unverified'
        : 'missing';

    const overallConfidence: 'low' | 'medium' | 'high' =
      demonstratedParts.length >= 2
        ? 'high'
        : demonstratedParts.length === 1
        ? 'medium'
        : 'low';

    if (verifiedProficiency < 70) {
      recommendations.push({
        id: `rec_${rs.skill_id}`,
        skillId: rs.skill_id,
        skillName: rs.name,
        priority: rs.importance >= 4 ? 'high' : rs.importance >= 3 ? 'medium' : 'low',
        title:
          evidenceStatus === 'claimed_unverified'
            ? `Verify your claimed ${rs.name} skill`
            : `Build demonstrated proof in ${rs.name}`,
        explanation:
          evidenceStatus === 'claimed_unverified'
            ? `${rs.name} appears in your resume, which alone does not confirm mastery under rule ${ASSESSMENT_VERSION}. Complete an assessment to validate it.`
            : `Role importance is ${rs.importance}/5 (${rs.expected_depth} depth) with current verified score ${verifiedProficiency}%.`,
        supportingEvidence:
          sources.map((s) => `${s.evidence_source}: ${s.demonstrated_proficiency}%`).join(' · ') ||
          'No recorded assessment evidence yet',
        targetStage: quizRec && quizRec.demonstrated_proficiency >= 70 ? 'S9' : 'S7',
      });
    }

    return {
      skill_id: rs.skill_id,
      skill_name: rs.name,
      category: rs.category,
      importance: rs.importance,
      expected_depth: rs.expected_depth,
      claimed_in_resume: claimedInResume,
      github_verified: Boolean(ghRec),
      quiz_score: quizRec ? quizRec.demonstrated_proficiency : null,
      coding_score: codingRec ? codingRec.demonstrated_proficiency : null,
      interview_score: interviewRec ? interviewRec.demonstrated_proficiency : null,
      mentor_score: mentorRec ? mentorRec.demonstrated_proficiency : null,
      verified_proficiency: verifiedProficiency,
      overall_confidence: overallConfidence,
      evidence_status: evidenceStatus,
      inconsistency_flag: inconsistencyFlag,
      sources,
    };
  });

  const history = db
    .prepare(
      `SELECT ch.id, s.name as skill_name, ch.evidence_source, ch.previous_proficiency,
              ch.new_proficiency, ch.delta, ch.reason, ch.recorded_at
       FROM competency_history ch
       JOIN skills s ON s.id = ch.skill_id
       WHERE ch.user_id = ?
       ORDER BY ch.recorded_at DESC
       LIMIT 25`
    )
    .all(userId) as Array<{
    id: string;
    skill_name: string;
    evidence_source: string;
    previous_proficiency: number;
    new_proficiency: number;
    delta: number;
    reason: string;
    recorded_at: string;
  }>;

  const rawExpl = db
    .prepare(
      `SELECT * FROM assessment_explanations WHERE user_id = ? ORDER BY evaluated_at DESC LIMIT 20`
    )
    .all(userId) as Array<{
    id: string;
    assessment_type: string;
    reference_id: string;
    score: number;
    max_score: number;
    criteria_json: string;
    supporting_evidence_json: string;
    missing_evidence_json: string;
    explanation: string;
    confidence_level: string;
    model_version: string;
    rubric_version: string;
    evaluated_at: string;
  }>;

  const explanations = rawExpl.map((e) => ({
    id: e.id,
    assessment_type: e.assessment_type,
    reference_id: e.reference_id,
    score: e.score,
    max_score: e.max_score,
    criteria: JSON.parse(e.criteria_json || '[]') as unknown[],
    supporting_evidence: JSON.parse(e.supporting_evidence_json || '[]') as string[],
    missing_evidence: JSON.parse(e.missing_evidence_json || '[]') as string[],
    explanation: e.explanation,
    confidence_level: e.confidence_level,
    model_version: e.model_version,
    rubric_version: e.rubric_version,
    evaluated_at: e.evaluated_at,
  }));

  const disputes = db
    .prepare(
      `SELECT d.*, ae.assessment_type, ae.score, ae.max_score
       FROM assessment_disputes d
       JOIN assessment_explanations ae ON ae.id = d.explanation_id
       WHERE d.user_id = ?
       ORDER BY d.created_at DESC`
    )
    .all(userId) as Array<Record<string, unknown>>;

  return {
    assessmentVersion: ASSESSMENT_VERSION,
    roleId,
    skills,
    inconsistencies,
    missingEvidence,
    recommendations: recommendations.slice(0, 6),
    history,
    explanations,
    disputes,
  };
}
