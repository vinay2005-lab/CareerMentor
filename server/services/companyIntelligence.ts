import crypto from 'node:crypto';
import { db } from '../db.ts';
import type { CompanyType } from '../types.ts';

export interface CompanyIntelligenceMatrix {
  companyName: string;
  companyType: CompanyType;
  jobTitle: string;
  experienceLevel: string;
  interviewType: string;
  transparencyNotice: string;
  jdExtractedKeywords: string[];
  roleSkillMatrix: Array<{
    skillName: string;
    category: string;
    importance: number;
    expectedDepth: string;
    inSuppliedJd: boolean;
  }>;
  technicalTopics: string[];
  behavioralCompetencies: string[];
  questionCategories: Array<{ category: string; weightPct: number; focus: string }>;
  difficultyDistribution: { foundationalPct: number; intermediatePct: number; deepDivePct: number };
  codingRecommendations: string[];
  resumeAlignmentSuggestions: string[];
  interviewCalibration: {
    recommendedDifficulty: string;
    recommendedPressure: string;
    keyFocusRounds: string[];
  };
}

export function buildCompanyIntelligence(userId: string): CompanyIntelligenceMatrix | null {
  const profile = db
    .prepare(
      `SELECT p.*, r.name as role_name, r.category as role_category
       FROM profiles p
       LEFT JOIN roles r ON r.id = p.target_role_id
       WHERE p.user_id = ?`
    )
    .get(userId) as
    | {
        target_role_id: string | null;
        role_name?: string;
        role_category?: string;
        target_company_type: CompanyType;
        target_company_name: string;
        target_job_title: string;
        target_job_description: string;
        experience_level: string;
      }
    | undefined;

  if (!profile?.target_role_id) return null;

  const roleSkills = db
    .prepare(
      `SELECT s.id, s.name, s.category, rs.importance, rs.expected_depth
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ?
       ORDER BY rs.importance DESC, s.name ASC`
    )
    .all(profile.target_role_id) as Array<{
    id: string;
    name: string;
    category: string;
    importance: number;
    expected_depth: string;
  }>;

  const jdLower = (profile.target_job_description || '').toLowerCase();
  const jdTokens = Array.from(
    new Set(
      (profile.target_job_description || '')
        .match(/\b[A-Za-z][A-Za-z0-9+#.-]{2,24}\b/g)
        ?.filter(
          (w) =>
            !/^(and|the|for|with|that|this|from|have|will|are|you|your|our|work|team|role|years|experience)$/i.test(
              w
            )
        ) ?? []
    )
  ).slice(0, 14);

  const roleSkillMatrix = roleSkills.map((rs) => ({
    skillName: rs.name,
    category: rs.category,
    importance: rs.importance,
    expectedDepth: rs.expected_depth,
    inSuppliedJd: jdLower ? jdLower.includes(rs.name.toLowerCase()) : false,
  }));

  const isProduct = profile.target_company_type === 'product';
  const isCore = profile.target_company_type === 'core';

  const behavioralCompetencies = isProduct
    ? [
        'Ownership & ambiguity navigation under rapid iteration',
        'Disagreement resolution with data and customer empathy',
        'Debugging post-mortems & blameless learning mindset',
      ]
    : isCore
    ? [
        'Systematic root-cause analysis & reliability discipline',
        'Cross-team interface clarity & spec compliance',
        'Measured quality verification & edge-case rigor',
      ]
    : [
        'Structured communication with stakeholders & clients',
        'Delivery predictability under clear milestones',
        'Adaptability across rotating tech stacks',
      ];

  const codingRecommendations = [
    ...roleSkillMatrix
      .filter((s) => s.importance >= 4)
      .slice(0, 3)
      .map((s) => `Implement and analyze time/space complexity for ${s.skillName} core exercises.`),
    ...(jdLower.includes('sql')
      ? ['Complete multi-table SQL aggregation and SLA breach filtering drills.']
      : ['Practice deterministic unit testing and boundary condition checks in your primary language.']),
  ];

  const missingInJdMatches = roleSkillMatrix
    .filter((s) => jdLower && !s.inSuppliedJd && s.importance >= 4)
    .map((s) => s.skillName);

  const resumeAlignmentSuggestions = [
    ...(jdTokens.length > 0
      ? [
          `Highlight project outcomes directly referencing supplied JD terms (${jdTokens.slice(0, 5).join(', ')}) only where truthful.`,
        ]
      : ['Add a clear target job description in Stage S2 to unlock exact JD keyword alignment.']),
    ...(missingInJdMatches.length > 0
      ? [
          `Ensure authentic experience covering core role competencies (${missingInJdMatches.slice(0, 3).join(', ')}) appears inside concrete project bullets.`,
        ]
      : ['Quantify latency, accuracy, throughput, or test-coverage deltas on your top 2 engineering bullets.']),
  ];

  const matrix: CompanyIntelligenceMatrix = {
    companyName: profile.target_company_name || `Target ${profile.target_company_type.toUpperCase()} Employer`,
    companyType: profile.target_company_type,
    jobTitle: profile.target_job_title || profile.role_name || 'Target Engineering Role',
    experienceLevel: profile.experience_level || 'Fresher / Final Year',
    interviewType: isProduct
      ? 'DSA + Architecture + Product Ownership Loop'
      : isCore
      ? 'Systems / Core Engineering + Debugging + Failure Modes'
      : 'Foundations + Full-Stack Practical + Client Communication',
    transparencyNotice:
      'Generated deterministically from your target role rubric and the job description you supplied. Never asserts confidential company policies or proprietary interview questions.',
    jdExtractedKeywords: jdTokens,
    roleSkillMatrix,
    technicalTopics: roleSkillMatrix.slice(0, 6).map((s) => `${s.skillName} (${s.expectedDepth})`),
    behavioralCompetencies,
    questionCategories: [
      { category: 'Core Technical Foundations & Coding', weightPct: 35, focus: 'Algorithmic correctness, data structures, SQL & complexity' },
      { category: 'Project Architecture & Resume Proof', weightPct: 30, focus: 'Real implementation decisions, trade-offs & failure handling' },
      { category: 'Production Scenario & Constraints', weightPct: 20, focus: 'Debugging bottlenecks, scale limits & testing strategy' },
      { category: 'Behavioral Ownership & Panel Q&A', weightPct: 15, focus: 'STAR conflict resolution & role-specific engineering curiosity' },
    ],
    difficultyDistribution: isProduct
      ? { foundationalPct: 20, intermediatePct: 50, deepDivePct: 30 }
      : isCore
      ? { foundationalPct: 25, intermediatePct: 45, deepDivePct: 30 }
      : { foundationalPct: 40, intermediatePct: 45, deepDivePct: 15 },
    codingRecommendations,
    resumeAlignmentSuggestions,
    interviewCalibration: {
      recommendedDifficulty: isProduct ? 'Challenging' : 'Standard',
      recommendedPressure: isProduct || isCore ? 'Moderate' : 'Low',
      keyFocusRounds: ['R2 Technical Deep-Dive', 'R3 Real-World Production Scenario'],
    },
  };

  const jdHash = crypto
    .createHash('sha256')
    .update(profile.target_job_description || '')
    .digest('hex')
    .slice(0, 16);

  db.prepare(
    `INSERT INTO job_intelligence_profiles (id, user_id, role_id, company_name, company_type, job_title, experience_level, interview_type, jd_hash, matrix_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       role_id = excluded.role_id,
       company_name = excluded.company_name,
       company_type = excluded.company_type,
       job_title = excluded.job_title,
       experience_level = excluded.experience_level,
       interview_type = excluded.interview_type,
       jd_hash = excluded.jd_hash,
       matrix_json = excluded.matrix_json,
       updated_at = datetime('now')`
  ).run(
    crypto.randomUUID(),
    userId,
    profile.target_role_id,
    matrix.companyName,
    matrix.companyType,
    matrix.jobTitle,
    matrix.experienceLevel,
    matrix.interviewType,
    jdHash,
    JSON.stringify(matrix)
  );

  return matrix;
}
