import crypto from 'node:crypto';
import { db } from '../db.ts';
import { getJourneyMap } from '../gating.ts';
import { getCareerIntelligenceProfile, syncCareerIntelligence } from './careerIntelligence.ts';

export function generateOrAdaptRoadmap(
  userId: string,
  opts: { hoursPerWeek?: number; targetWeeks?: number; reason?: string } = {}
) {
  syncCareerIntelligence(userId);

  const profile = db
    .prepare(
      `SELECT target_role_id, target_company_name, target_job_title
       FROM profiles WHERE user_id = ?`
    )
    .get(userId) as
    | { target_role_id: string | null; target_company_name: string; target_job_title: string }
    | undefined;

  if (!profile?.target_role_id) return null;

  const hoursPerWeek = Math.max(3, Math.min(40, opts.hoursPerWeek ?? 10));
  const targetWeeks = Math.max(2, Math.min(12, opts.targetWeeks ?? 4));

  const intel = getCareerIntelligenceProfile(userId);
  const prioritizedSkills = [...intel.skills].sort((a, b) => {
    const scoreA = a.importance * (100 - a.verified_proficiency);
    const scoreB = b.importance * (100 - b.verified_proficiency);
    return scoreB - scoreA;
  });

  const existingRoadmap = db
    .prepare('SELECT id, adaptive_version FROM career_roadmaps WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(userId) as { id: string; adaptive_version: number } | undefined;

  const roadmapId = existingRoadmap?.id ?? crypto.randomUUID();
  const nextVersion = (existingRoadmap?.adaptive_version ?? 0) + 1;
  const adaptedReason =
    opts.reason ||
    (prioritizedSkills[0]
      ? `Prioritizing ${prioritizedSkills[0].skill_name} (verified ${prioritizedSkills[0].verified_proficiency}%, importance ${prioritizedSkills[0].importance}/5).`
      : 'Generated personalized milestone schedule.');

  if (existingRoadmap) {
    db.prepare(
      `UPDATE career_roadmaps
       SET role_id = ?, target_company_name = ?, target_job_title = ?, hours_per_week = ?,
           target_weeks = ?, adaptive_version = ?, last_adapted_reason = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      profile.target_role_id,
      profile.target_company_name,
      profile.target_job_title,
      hoursPerWeek,
      targetWeeks,
      nextVersion,
      adaptedReason,
      roadmapId
    );
    // Preserve completed activities, rebuild pending activities adaptively
    db.prepare("DELETE FROM roadmap_activities WHERE roadmap_id = ? AND status != 'completed'").run(
      roadmapId
    );
  } else {
    db.prepare(
      `INSERT INTO career_roadmaps (id, user_id, role_id, target_company_name, target_job_title, hours_per_week, target_weeks, adaptive_version, last_adapted_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      roadmapId,
      userId,
      profile.target_role_id,
      profile.target_company_name,
      profile.target_job_title,
      hoursPerWeek,
      targetWeeks,
      adaptedReason
    );
  }

  const completedTitles = new Set(
    (
      db
        .prepare("SELECT title FROM roadmap_activities WHERE roadmap_id = ? AND status = 'completed'")
        .all(roadmapId) as Array<{ title: string }>
    ).map((r) => r.title)
  );

  const insertAct = db.prepare(
    `INSERT INTO roadmap_activities
     (id, roadmap_id, user_id, week_no, day_no, skill_id, activity_type, title, description, priority_reason, estimated_mins)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let dayCursor = 1;
  for (const sk of prioritizedSkills.slice(0, 6)) {
    const weekNo = Math.min(targetWeeks, Math.ceil(dayCursor / 5));
    const isCodeSkill =
      sk.category.toLowerCase().includes('program') ||
      sk.skill_name.toLowerCase().includes('sql') ||
      sk.skill_name.toLowerCase().includes('algorithm') ||
      sk.skill_name.toLowerCase().includes('system');

    if (sk.verified_proficiency < 50) {
      const lessonTitle = `Mastery Sprint: ${sk.skill_name} Foundations & Quiz`;
      if (!completedTitles.has(lessonTitle)) {
        insertAct.run(
          crypto.randomUUID(),
          roadmapId,
          userId,
          weekNo,
          dayCursor,
          sk.skill_id,
          'lesson',
          lessonTitle,
          `Complete Stage S7 concept lesson and score >= 80% on ${sk.skill_name} mastery quizzes.`,
          `Verified proficiency is ${sk.verified_proficiency}% for importance-${sk.importance} skill.`,
          35
        );
        dayCursor += 1;
      }
    }

    if (isCodeSkill && sk.verified_proficiency < 80) {
      const codingTitle = `Hands-On Coding Lab: ${sk.skill_name}`;
      if (!completedTitles.has(codingTitle)) {
        insertAct.run(
          crypto.randomUUID(),
          roadmapId,
          userId,
          Math.min(targetWeeks, Math.ceil(dayCursor / 5)),
          dayCursor,
          sk.skill_id,
          'coding',
          codingTitle,
          `Solve an isolated coding/SQL problem with visible & hidden edge-case tests in ${sk.skill_name}.`,
          sk.coding_score !== null && sk.coding_score < 60
            ? `Previous coding score (${sk.coding_score}%) needs edge-case reinforcement.`
            : 'Practical execution proof required before interview claims.',
          40
        );
        dayCursor += 1;
      }
    }

    if (sk.claimed_in_resume && sk.verified_proficiency < 70) {
      const defendTitle = `Resume Defense Assignment: ${sk.skill_name}`;
      if (!completedTitles.has(defendTitle)) {
        insertAct.run(
          crypto.randomUUID(),
          roadmapId,
          userId,
          Math.min(targetWeeks, Math.ceil(dayCursor / 5)),
          dayCursor,
          sk.skill_id,
          'assignment',
          defendTitle,
          `Write a concise trade-off and failure-mode note explaining how you applied ${sk.skill_name} in your project.`,
          'Resolves resume claim vs verified evidence inconsistency.',
          25
        );
        dayCursor += 1;
      }
    }
  }

  // Always schedule spoken mock & revision milestone near end
  const finalWeek = targetWeeks;
  const mockTitle = 'Full 5-Round Spoken Mock Interview & Calibration';
  if (!completedTitles.has(mockTitle)) {
    insertAct.run(
      crypto.randomUUID(),
      roadmapId,
      userId,
      finalWeek,
      Math.max(dayCursor, finalWeek * 4),
      null,
      'interview',
      mockTitle,
      'Run a complete R1–R5 spoken interview loop in Stage S9 and review your mistake log in S10.',
      'Integrates coding, design, and behavioral communication under timed pressure.',
      45
    );
  }

  return getRoadmapForUser(userId);
}

export function rebalanceRoadmapOnAssessment(
  userId: string,
  skillId: string | null,
  scorePct: number,
  sourceLabel: string
): void {
  const roadmap = db
    .prepare('SELECT id FROM career_roadmaps WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(userId) as { id: string } | undefined;
  if (!roadmap) return;

  if (scorePct < 60 && skillId) {
    const skillRow = db
      .prepare('SELECT name FROM skills WHERE id = ?')
      .get(skillId) as { name: string } | undefined;
    const skillName = skillRow?.name ?? 'Core Competency';
    const remedialTitle = `Adaptive Remedial Drill: ${skillName}`;
    const existsPending = db
      .prepare("SELECT id FROM roadmap_activities WHERE roadmap_id = ? AND title = ? AND status = 'pending'")
      .get(roadmap.id, remedialTitle);
    if (!existsPending) {
      db.prepare(
        `INSERT INTO roadmap_activities
         (id, roadmap_id, user_id, week_no, day_no, skill_id, activity_type, title, description, priority_reason, estimated_mins)
         VALUES (?, ?, ?, 1, 1, ?, 'revision', ?, ?, ?, 30)`
      ).run(
        crypto.randomUUID(),
        roadmap.id,
        userId,
        skillId,
        remedialTitle,
        `Revisit ${skillName} fundamentals and re-test after scoring ${Math.round(scorePct)}% in ${sourceLabel}.`,
        `Adaptive allocation triggered because ${sourceLabel} scored ${Math.round(scorePct)}% (< 60%).`
      );
    }
    db.prepare(
      `UPDATE career_roadmaps
       SET adaptive_version = adaptive_version + 1,
           last_adapted_reason = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      `Added remedial drill for ${skillName} following ${Math.round(scorePct)}% ${sourceLabel} result.`,
      roadmap.id
    );
  } else if (scorePct >= 85 && skillId) {
    // Prune beginner lessons already surpassed by high demonstrated proficiency
    db.prepare(
      "UPDATE roadmap_activities SET status = 'skipped', updated_at = datetime('now') WHERE roadmap_id = ? AND skill_id = ? AND activity_type = 'lesson' AND status = 'pending'"
    ).run(roadmap.id, skillId);
    db.prepare(
      `UPDATE career_roadmaps
       SET adaptive_version = adaptive_version + 1,
           last_adapted_reason = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      `Streamlined beginner exercises after >= 85% ${sourceLabel} mastery demonstration.`,
      roadmap.id
    );
  }
}

export function getRoadmapForUser(userId: string) {
  const roadmap = db
    .prepare('SELECT * FROM career_roadmaps WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(userId) as Record<string, unknown> | undefined;

  if (!roadmap) return null;

  const activities = db
    .prepare(
      `SELECT ra.*, s.name as skill_name
       FROM roadmap_activities ra
       LEFT JOIN skills s ON s.id = ra.skill_id
       WHERE ra.roadmap_id = ?
       ORDER BY ra.week_no ASC, ra.day_no ASC`
    )
    .all(String(roadmap.id)) as Array<Record<string, unknown>>;

  const total = activities.length;
  const completed = activities.filter((a) => a.status === 'completed').length;

  return {
    roadmap,
    activities,
    stats: {
      total,
      completed,
      completionPct: total > 0 ? Math.round((completed / total) * 100) : 0,
    },
  };
}

export function buildDashboardOverview(userId: string) {
  syncCareerIntelligence(userId);
  const intel = getCareerIntelligenceProfile(userId);
  const journey = getJourneyMap(userId);

  // Resume quality score (0-100) kept strictly distinct from technical ability
  const latestResume = db
    .prepare(
      `SELECT rfr.score, rfr.passed, rv.version_no, rv.is_baseline, rv.created_at
       FROM resumes r
       JOIN resume_versions rv ON rv.id = r.current_version_id
       LEFT JOIN role_fit_reports rfr ON rfr.version_id = rv.id
       WHERE r.user_id = ?
       ORDER BY rfr.created_at DESC LIMIT 1`
    )
    .get(userId) as
    | {
        score: number | null;
        passed: number | null;
        version_no: number;
        is_baseline: number;
        created_at: string;
      }
    | undefined;

  const resumeQualityScore = latestResume?.score ?? 0;

  // Demonstrated technical readiness weighted average across verified skills
  const weightSum = intel.skills.reduce((a, s) => a + s.importance, 0);
  const demonstratedTechnicalScore =
    weightSum > 0
      ? Math.round(
          intel.skills.reduce((a, s) => a + s.verified_proficiency * s.importance, 0) / weightSum
        )
      : 0;

  // Overall career readiness (35% verified resume clarity + 65% demonstrated technical readiness)
  const overallCareerReadiness = Math.round(
    resumeQualityScore * 0.35 + demonstratedTechnicalScore * 0.65
  );

  const sessions = db
    .prepare(
      `SELECT s.id, s.status, s.started_at, s.difficulty, rp.overall_score
       FROM interview_sessions s
       LEFT JOIN reports rp ON rp.session_id = s.id
       WHERE s.user_id = ?
       ORDER BY s.started_at DESC
       LIMIT 5`
    )
    .all(userId) as Array<{
    id: string;
    status: string;
    started_at: string;
    difficulty: string;
    overall_score: number | null;
  }>;

  const quizStats = db
    .prepare(
      `SELECT COUNT(*) as attempts, SUM(correct) as correct_count
       FROM quiz_attempts WHERE user_id = ?`
    )
    .get(userId) as { attempts: number; correct_count: number | null };

  const roadmapData = getRoadmapForUser(userId);
  const nextPendingActivity =
    roadmapData?.activities.find((a) => a.status === 'pending' || a.status === 'in_progress') ?? null;

  const currentStage =
    journey.find((j) => j.status === 'available' || j.status === 'in_progress') ??
    journey[journey.length - 1];

  const topGaps = [...intel.skills]
    .filter((s) => s.verified_proficiency < 70)
    .sort((a, b) => b.importance * (100 - b.verified_proficiency) - a.importance * (100 - a.verified_proficiency))
    .slice(0, 5);

  const upcomingMentorSessions = db
    .prepare(
      `SELECT ms.id, ms.topic, ms.scheduled_for, ms.duration_mins, ms.status, u.name as mentor_name
       FROM mentor_sessions ms
       JOIN users u ON u.id = ms.mentor_id
       WHERE ms.student_id = ? AND ms.status = 'scheduled'
       ORDER BY ms.scheduled_for ASC LIMIT 5`
    )
    .all(userId) as Array<Record<string, unknown>>;

  return {
    readiness: {
      overallCareerReadiness,
      resumeQualityScore,
      resumeVerified: Boolean(latestResume?.passed),
      demonstratedTechnicalScore,
      formula:
        'Overall Readiness = 35% Verified Role-Fit Resume Score + 65% Importance-Weighted Demonstrated Skill Proficiency (quizzes + coding + interviews + verified projects).',
    },
    resumeStatus: latestResume
      ? {
          versionNo: latestResume.version_no,
          score: latestResume.score ?? 0,
          passedGate: Boolean(latestResume.passed),
          isBaseline: Boolean(latestResume.is_baseline),
          updatedAt: latestResume.created_at,
        }
      : null,
    nextRecommendedActivity: nextPendingActivity
      ? {
          source: 'roadmap',
          title: String(nextPendingActivity.title),
          description: String(nextPendingActivity.description),
          stage:
            nextPendingActivity.activity_type === 'interview'
              ? 'S9'
              : nextPendingActivity.activity_type === 'coding'
              ? 'S9'
              : 'S7',
        }
      : {
          source: 'journey',
          title: currentStage ? `Continue ${currentStage.stage}: ${currentStage.name}` : 'Review Progress',
          description: currentStage?.exitCondition || 'Advance to the next stage.',
          stage: currentStage?.stage || 'S2',
        },
    topGaps,
    recentImprovements: intel.history.slice(0, 6),
    inconsistenciesCount: intel.inconsistencies.length,
    learningActivity: {
      quizAttempts: quizStats.attempts,
      quizCorrect: quizStats.correct_count ?? 0,
      accuracyPct:
        quizStats.attempts > 0
          ? Math.round(((quizStats.correct_count ?? 0) / quizStats.attempts) * 100)
          : 0,
    },
    interviewHistory: sessions,
    upcomingMentorSessions,
    roadmapSummary: roadmapData?.stats ?? null,
    skillBreakdown: intel.skills,
  };
}
