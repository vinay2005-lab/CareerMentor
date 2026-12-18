import fs from 'node:fs';
import QRCode from 'qrcode';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { Resvg } from '@resvg/resvg-js';
import { db } from '../db.ts';

export interface RoleSkillFrameworkItem {
  skillId: string;
  skillName: string;
  category: string;
  importance: number;
  expectedDepth: 'aware' | 'working' | 'strong';
  requiredScore: number;
  weightPct: number;
  demonstratedScore: number | null;
  claimedScore: number | null;
  status: 'missing' | 'claimed' | 'assessed' | 'evidence_supported' | 'independently_verified' | 'expired';
  evidenceSources: string[];
  assessmentCriteria: string;
  lastAssessedAt: string | null;
  isExpired: boolean;
}

export interface RoleFrameworkReadiness {
  roleId: string;
  roleName: string;
  roleCategory: string;
  roleDescription: string;
  credentialId: string;
  credentialStatus: 'active' | 'updated' | 'expired' | 'revoked';
  readinessScore: number | null;
  evidenceCoveragePct: number;
  confidenceBand: 'high' | 'moderate' | 'low' | 'insufficient';
  lastAssessedAt: string | null;
  verifiedCount: number;
  assessedCount: number;
  evidenceSupportedCount: number;
  claimedOnlyCount: number;
  missingCount: number;
  expiredCount: number;
  totalRequiredCount: number;
  methodology: string;
  factors: Array<{ kind: 'positive' | 'limiting'; text: string }>;
  competencies: RoleSkillFrameworkItem[];
}

export interface PassportJourneyStep {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  actionStage?: string;
}

export interface PassportAchievement {
  id: string;
  title: string;
  detail: string;
  earned: boolean;
  earnedAt: string | null;
  evidenceNote: string;
}

export interface PassportNextStep {
  id: string;
  title: string;
  reason: string;
  impactLabel: string;
  targetArea: 'skills' | 'projects' | 'interview' | 'coding' | 'learning' | 'profile';
}

export interface PassportMilestone {
  id: string;
  title: string;
  detail: string;
  deltaLabel: string;
  occurredAt: string;
}

const STALE_EVIDENCE_DAYS = 180;
const DEPTH_REQUIRED_SCORE: Record<'aware' | 'working' | 'strong', number> = {
  aware: 55,
  working: 70,
  strong: 82,
};

function isOlderThanDays(isoDate: string | null | undefined, days: number): boolean {
  if (!isoDate) return false;
  const parsed = Date.parse(isoDate.includes('T') ? isoDate : `${isoDate.replace(' ', 'T')}Z`);
  if (!Number.isFinite(parsed)) return false;
  return Date.now() - parsed > days * 86400000;
}

export function isSafeRasterDataUrl(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim()) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{16,700000}$/i.test(raw.trim());
}

export function computeRoleCompetencyFramework(
  userId: string,
  roleId: string,
  credentialMeta?: {
    credentialId?: string;
    credentialStatus?: 'active' | 'updated' | 'expired' | 'revoked';
  }
): RoleFrameworkReadiness | null {
  const role = db
    .prepare('SELECT id, name, category, description FROM roles WHERE id = ?')
    .get(roleId) as
    | { id: string; name: string; category: string; description: string }
    | undefined;
  if (!role) return null;

  const roleSkills = db
    .prepare(
      `SELECT rs.skill_id, s.name as skill_name, s.category, rs.importance, rs.expected_depth
       FROM role_skills rs
       JOIN skills s ON s.id = rs.skill_id
       WHERE rs.role_id = ?
       ORDER BY rs.importance DESC, s.name ASC`
    )
    .all(roleId) as Array<{
    skill_id: string;
    skill_name: string;
    category: string;
    importance: number;
    expected_depth: 'aware' | 'working' | 'strong';
  }>;

  const records = db
    .prepare(
      `SELECT skill_id, evidence_source, demonstrated_proficiency, assessed_at
       FROM competency_records
       WHERE user_id = ?`
    )
    .all(userId) as Array<{
    skill_id: string;
    evidence_source: string;
    demonstrated_proficiency: number;
    assessed_at: string;
  }>;

  const mentorApprovedSet = new Set(
    (
      db
        .prepare(
          `SELECT target_ref_id
           FROM mentor_feedback
           WHERE student_id = ? AND target_type = 'competency' AND decision IN ('approved','overridden')`
        )
        .all(userId) as Array<{ target_ref_id: string }>
    ).map((r) => r.target_ref_id)
  );

  const recordsBySkill = new Map<string, typeof records>();
  for (const r of records) {
    const arr = recordsBySkill.get(r.skill_id) ?? [];
    arr.push(r);
    recordsBySkill.set(r.skill_id, arr);
  }

  const totalImportance = roleSkills.reduce((sum, s) => sum + Math.max(1, s.importance), 0) || 1;
  let weightedScoreSum = 0;
  let weightedDemonstratedCoverage = 0;
  let latestAssessedAt: string | null = null;

  const competencies: RoleSkillFrameworkItem[] = roleSkills.map((rs) => {
    const skillRecs = recordsBySkill.get(rs.skill_id) ?? [];
    const demonstrated = skillRecs.filter(
      (r) => r.evidence_source !== 'self_reported' && r.evidence_source !== 'resume_extracted'
    );
    const claimed = skillRecs.filter(
      (r) => r.evidence_source === 'self_reported' || r.evidence_source === 'resume_extracted'
    );

    const requiredScore = DEPTH_REQUIRED_SCORE[rs.expected_depth] ?? 70;
    const weightPct = Math.round((Math.max(1, rs.importance) / totalImportance) * 100);

    const bestDemo =
      demonstrated.length > 0
        ? Math.round(
            demonstrated.reduce((max, r) => Math.max(max, r.demonstrated_proficiency), 0)
          )
        : null;
    const bestClaim =
      claimed.length > 0
        ? Math.round(claimed.reduce((max, r) => Math.max(max, r.demonstrated_proficiency), 0))
        : null;

    const latestSkillDate =
      demonstrated
        .map((d) => d.assessed_at)
        .filter(Boolean)
        .sort()
        .pop() ?? null;
    if (latestSkillDate && (!latestAssessedAt || latestSkillDate > latestAssessedAt)) {
      latestAssessedAt = latestSkillDate;
    }

    const isExpired = Boolean(latestSkillDate && isOlderThanDays(latestSkillDate, STALE_EVIDENCE_DAYS));
    const hasCoding = demonstrated.some(
      (d) => d.evidence_source === 'coding_assessment' && d.demonstrated_proficiency >= 50
    );
    const hasGithub = demonstrated.some((d) => d.evidence_source === 'github_verified');
    const mentorApproved = mentorApprovedSet.has(rs.skill_id);

    let status: RoleSkillFrameworkItem['status'] = 'missing';
    if (demonstrated.length > 0) {
      if (isExpired) {
        status = 'expired';
      } else if (mentorApproved) {
        status = 'independently_verified';
      } else if (hasCoding || hasGithub || demonstrated.length >= 2 || (bestDemo ?? 0) >= 70) {
        status = 'evidence_supported';
      } else {
        status = 'assessed';
      }
    } else if (claimed.length > 0) {
      status = 'claimed';
    }

    const weightRatio = Math.max(1, rs.importance) / totalImportance;
    if (bestDemo !== null && !isExpired) {
      // Score relative to required depth threshold, capped at 100%
      const attainment = Math.min(100, Math.round((bestDemo / requiredScore) * 100));
      weightedScoreSum += attainment * weightRatio;
      weightedDemonstratedCoverage += weightRatio;
    } else if (bestDemo !== null && isExpired) {
      // Expired evidence retains 60% weight until re-assessed
      const attainment = Math.min(100, Math.round((bestDemo / requiredScore) * 60));
      weightedScoreSum += attainment * weightRatio;
      weightedDemonstratedCoverage += weightRatio * 0.5;
    }

    const depthHint =
      rs.expected_depth === 'strong'
        ? 'Requires Coding/Interview/Mentor proof >= 82%'
        : rs.expected_depth === 'working'
        ? 'Requires Quiz, Coding, or Interview proof >= 70%'
        : 'Requires foundational assessment or repo evidence >= 55%';

    return {
      skillId: rs.skill_id,
      skillName: rs.skill_name,
      category: rs.category,
      importance: rs.importance,
      expectedDepth: rs.expected_depth,
      requiredScore,
      weightPct,
      demonstratedScore: bestDemo,
      claimedScore: bestClaim,
      status,
      evidenceSources: Array.from(new Set(skillRecs.map((r) => r.evidence_source))),
      assessmentCriteria: depthHint,
      lastAssessedAt: latestSkillDate,
      isExpired,
    };
  });

  const evidenceCoveragePct = Math.round(weightedDemonstratedCoverage * 100);
  const verifiedCount = competencies.filter((c) => c.status === 'independently_verified').length;
  const evidenceSupportedCount = competencies.filter((c) => c.status === 'evidence_supported').length;
  const assessedCount = competencies.filter((c) => c.status === 'assessed').length;
  const claimedOnlyCount = competencies.filter((c) => c.status === 'claimed').length;
  const missingCount = competencies.filter((c) => c.status === 'missing').length;
  const expiredCount = competencies.filter((c) => c.status === 'expired').length;

  const hasAnyDemonstrated = competencies.some((c) => c.demonstratedScore !== null);
  const readinessScore = hasAnyDemonstrated ? Math.round(weightedScoreSum) : null;

  let confidenceBand: RoleFrameworkReadiness['confidenceBand'] = 'insufficient';
  if (evidenceCoveragePct >= 75) confidenceBand = 'high';
  else if (evidenceCoveragePct >= 45) confidenceBand = 'moderate';
  else if (evidenceCoveragePct > 0) confidenceBand = 'low';

  const factors: Array<{ kind: 'positive' | 'limiting'; text: string }> = [];
  if (verifiedCount + evidenceSupportedCount > 0) {
    factors.push({
      kind: 'positive',
      text: `${verifiedCount + evidenceSupportedCount} of ${competencies.length} ${role.name} competencies are backed by deterministic assessments or mentor review.`,
    });
  }
  if (claimedOnlyCount > 0) {
    factors.push({
      kind: 'limiting',
      text: `${claimedOnlyCount} skill(s) appear on your resume as unverified claims and carry 0% demonstrated weight until tested.`,
    });
  }
  if (missingCount > 0) {
    factors.push({
      kind: 'limiting',
      text: `${missingCount} required ${role.name} competency area(s) currently have no verified or claimed evidence.`,
    });
  }
  if (expiredCount > 0) {
    factors.push({
      kind: 'limiting',
      text: `${expiredCount} competency assessment(s) are over ${STALE_EVIDENCE_DAYS} days old and discounted until re-assessed.`,
    });
  }
  if (evidenceCoveragePct < 50) {
    factors.push({
      kind: 'limiting',
      text: `Evidence coverage is ${evidenceCoveragePct}% — complete coding, quiz, or interview evaluations for a high-confidence readiness indicator.`,
    });
  }

  return {
    roleId: role.id,
    roleName: role.name,
    roleCategory: role.category,
    roleDescription: role.description,
    credentialId: credentialMeta?.credentialId || '',
    credentialStatus: credentialMeta?.credentialStatus || 'active',
    readinessScore,
    evidenceCoveragePct,
    confidenceBand,
    lastAssessedAt: latestAssessedAt,
    verifiedCount,
    assessedCount,
    evidenceSupportedCount,
    claimedOnlyCount,
    missingCount,
    expiredCount,
    totalRequiredCount: competencies.length,
    methodology:
      'Role-weighted attainment across demonstrated quizzes, deterministic coding sandboxes, evaluated mock interviews, GitHub checks, and mentor sign-offs. Unverified resume claims are excluded from demonstrated readiness.',
    factors,
    competencies,
  };
}

export function computeCompletionJourney(params: {
  userName: string;
  headline: string;
  targetRole: string;
  skills: Array<{ status: string }>;
  projects: Array<{ id: string }>;
  evidence: Array<{ assessment_type: string }>;
  visibility: string;
}): { completedCount: number; totalCount: number; pct: number; steps: PassportJourneyStep[] } {
  const hasIdentity =
    Boolean(params.userName.trim()) &&
    Boolean(params.headline.trim()) &&
    !params.headline.includes('Pending Setup');
  const hasRole =
    Boolean(params.targetRole.trim()) && !params.targetRole.includes('Not Configured');
  const hasAssessedSkills = params.skills.some((s) => s.status !== 'claimed');
  const hasProjects = params.projects.length > 0;
  const hasTechnicalAssessment = params.evidence.some(
    (e) => e.assessment_type === 'coding_assessment' || e.assessment_type === 'skill_quiz'
  );
  const hasInterviewEvidence = params.evidence.some((e) => e.assessment_type === 'mock_interview');
  const readyToShare =
    hasIdentity && hasRole && (hasAssessedSkills || hasProjects || params.evidence.length > 0);

  const steps: PassportJourneyStep[] = [
    {
      id: 'identity',
      title: 'Professional identity completed',
      description: 'Name, headline, and specialization populated without employer lock-in.',
      completed: hasIdentity,
      actionStage: 'S2',
    },
    {
      id: 'role',
      title: 'Target role selected',
      description: 'Career competency framework bound to your primary professional role.',
      completed: hasRole,
      actionStage: 'S2',
    },
    {
      id: 'skills',
      title: 'Core skills assessed',
      description: 'At least one competency verified beyond self-claimed resume text.',
      completed: hasAssessedSkills,
      actionStage: 'S7',
    },
    {
      id: 'projects',
      title: 'Project evidence linked',
      description: 'Resume or GitHub proof-of-work project imported cleanly.',
      completed: hasProjects,
      actionStage: 'S3',
    },
    {
      id: 'technical',
      title: 'Technical assessment completed',
      description: 'Passing deterministic coding challenge or mastery quiz recorded.',
      completed: hasTechnicalAssessment,
      actionStage: 'S7',
    },
    {
      id: 'interview',
      title: 'Interview evidence added',
      description: 'Full mock interview debrief report completed and scored.',
      completed: hasInterviewEvidence,
      actionStage: 'S9',
    },
    {
      id: 'share_ready',
      title: 'Passport ready to verify',
      description: 'Credential ID, QR endpoint, and downloadable PDF/PNG card available.',
      completed: readyToShare,
    },
  ];

  const completedCount = steps.filter((s) => s.completed).length;
  return {
    completedCount,
    totalCount: steps.length,
    pct: Math.round((completedCount / steps.length) * 100),
    steps,
  };
}

export function computeAchievements(params: {
  skills: Array<{ status: string; last_assessed_at: string | null }>;
  projects: Array<{ id: string; defence_status: string }>;
  evidence: Array<{ assessment_type: string; assessed_at: string | null; created_at: string }>;
  roleProfilesCount: number;
  roleFramework: RoleFrameworkReadiness | null;
  historyCount: number;
}): PassportAchievement[] {
  const verifiedOrSupported = params.skills.filter(
    (s) => s.status === 'independently_verified' || s.status === 'evidence_supported'
  );
  const firstVerifiedDate =
    verifiedOrSupported
      .map((s) => s.last_assessed_at)
      .filter((d): d is string => Boolean(d))
      .sort()[0] || null;

  const techEv = params.evidence.find(
    (e) => e.assessment_type === 'coding_assessment' || e.assessment_type === 'skill_quiz'
  );
  const intEv = params.evidence.find((e) => e.assessment_type === 'mock_interview');
  const coverage = params.roleFramework?.evidenceCoveragePct ?? 0;

  return [
    {
      id: 'ach_first_verified',
      title: 'First Evidence-Supported Skill',
      detail: 'Earned verified proof for at least one professional competency.',
      earned: verifiedOrSupported.length >= 1,
      earnedAt: firstVerifiedDate,
      evidenceNote:
        verifiedOrSupported.length >= 1
          ? `${verifiedOrSupported.length} skill(s) backed by evidence`
          : 'Complete a quiz, coding lab, or interview',
    },
    {
      id: 'ach_project_evidence',
      title: 'Project Evidence Added',
      detail: 'Documented a real engineering or domain project on your Passport.',
      earned: params.projects.length >= 1,
      earnedAt: null,
      evidenceNote:
        params.projects.length >= 1
          ? `${params.projects.length} project record(s) linked`
          : 'Import resume projects or add a repository',
    },
    {
      id: 'ach_technical_assessment',
      title: 'Technical Assessment Completed',
      detail: 'Completed a deterministic coding challenge or Stage S7 concept quiz.',
      earned: Boolean(techEv),
      earnedAt: techEv?.assessed_at || techEv?.created_at || null,
      evidenceNote: techEv ? 'Recorded from real test execution' : 'Pending coding/quiz execution',
    },
    {
      id: 'ach_interview_assessment',
      title: 'Interview Assessment Completed',
      detail: 'Completed an evaluated multi-turn mock interview debrief.',
      earned: Boolean(intEv),
      earnedAt: intEv?.assessed_at || intEv?.created_at || null,
      evidenceNote: intEv ? 'Backed by completed interview report' : 'Complete a full interview session',
    },
    {
      id: 'ach_five_skills',
      title: 'Five Skills Evidence-Backed',
      detail: 'Demonstrated verified proficiency across five distinct competencies.',
      earned: verifiedOrSupported.length >= 5,
      earnedAt: verifiedOrSupported.length >= 5 ? firstVerifiedDate : null,
      evidenceNote: `${verifiedOrSupported.length}/5 evidence-backed skills`,
    },
    {
      id: 'ach_role_passport',
      title: 'Role Credential Issued',
      detail: 'Created a role-specific professional identity credential.',
      earned: params.roleProfilesCount >= 1,
      earnedAt: null,
      evidenceNote: `${params.roleProfilesCount} active role credential(s)`,
    },
    {
      id: 'ach_coverage_milestone',
      title: '50%+ Role Evidence Coverage',
      detail: 'More than half of required role competencies have verified assessment proof.',
      earned: coverage >= 50,
      earnedAt: params.roleFramework?.lastAssessedAt || null,
      evidenceNote: `Current role coverage: ${coverage}%`,
    },
    {
      id: 'ach_learning_growth',
      title: 'Verified Learning Progression',
      detail: 'Recorded measurable competency score improvements over time.',
      earned: params.historyCount >= 2,
      earnedAt: null,
      evidenceNote: `${params.historyCount} competency ledger updates recorded`,
    },
  ];
}

export function computeNextSteps(params: {
  roleFramework: RoleFrameworkReadiness | null;
  projectsCount: number;
  completedInterviews: number;
}): PassportNextStep[] {
  const steps: PassportNextStep[] = [];
  const fw = params.roleFramework;

  if (!fw) {
    steps.push({
      id: 'ns_select_role',
      title: 'Select your primary professional role',
      reason: 'Choose a target career role to load its weighted competency framework.',
      impactLabel: 'Unlocks role readiness',
      targetArea: 'profile',
    });
    return steps;
  }

  const expiredSkills = fw.competencies.filter((c) => c.status === 'expired');
  if (expiredSkills.length > 0) {
    steps.push({
      id: 'ns_reassess_expired',
      title: `Re-verify ${expiredSkills[0].skillName}`,
      reason: `Previous assessment for ${fw.roleName} is older than ${STALE_EVIDENCE_DAYS} days.`,
      impactLabel: 'Restores 100% freshness weight',
      targetArea: 'learning',
    });
  }

  const missingOrClaimed = fw.competencies.filter(
    (c) => c.status === 'missing' || c.status === 'claimed'
  );
  for (const gap of missingOrClaimed.slice(0, 2)) {
    const isCoding = /data structures|sql|backend|python|frontend/i.test(gap.skillName);
    steps.push({
      id: `ns_gap_${gap.skillId}`,
      title: isCoding
        ? `Complete coding/quiz proof for ${gap.skillName}`
        : `Complete concept mastery assessment for ${gap.skillName}`,
      reason:
        gap.status === 'claimed'
          ? `Currently self-claimed only (${gap.weightPct}% of ${fw.roleName} weight).`
          : `Missing competency for ${fw.roleName} (${gap.weightPct}% weight).`,
      impactLabel: `+${gap.weightPct}% evidence coverage`,
      targetArea: isCoding ? 'coding' : 'learning',
    });
  }

  if (params.projectsCount === 0) {
    steps.push({
      id: 'ns_project',
      title: `Add a ${fw.roleName} project with repository proof`,
      reason: 'Projects connect claimed frameworks to real architecture and GitHub commit history.',
      impactLabel: 'Strengthens portfolio credibility',
      targetArea: 'projects',
    });
  }

  if (params.completedInterviews === 0) {
    steps.push({
      id: 'ns_interview',
      title: `Complete a ${fw.roleName} mock interview`,
      reason: 'Evaluated interview turns validate structured reasoning and project defence.',
      impactLabel: 'Adds verified interview evidence',
      targetArea: 'interview',
    });
  }

  return steps.slice(0, 4);
}

export function computeMilestones(userId: string): PassportMilestone[] {
  const milestones: PassportMilestone[] = [];

  const historyRows = db
    .prepare(
      `SELECT ch.id, s.name as skill_name, ch.evidence_source, ch.previous_proficiency, ch.new_proficiency, ch.delta, ch.reason, ch.recorded_at
       FROM competency_history ch
       JOIN skills s ON s.id = ch.skill_id
       WHERE ch.user_id = ? AND ch.evidence_source NOT IN ('self_reported','resume_extracted') AND ch.delta > 0
       ORDER BY ch.recorded_at DESC LIMIT 8`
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

  for (const h of historyRows) {
    milestones.push({
      id: `ms_ch_${h.id}`,
      title:
        h.previous_proficiency > 0
          ? `${h.skill_name} improved from ${Math.round(h.previous_proficiency)}% to ${Math.round(h.new_proficiency)}%`
          : `${h.skill_name} verified at ${Math.round(h.new_proficiency)}%`,
      detail: h.reason || `Recorded via ${h.evidence_source.replace(/_/g, ' ')}`,
      deltaLabel: `+${Math.round(h.delta)}%`,
      occurredAt: h.recorded_at,
    });
  }

  const gapSnaps = db
    .prepare(
      `SELECT id, cycle_label, total_gap_score, closed_skills_count, total_skills_count, interview_score, created_at
       FROM skill_gap_snapshots
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 4`
    )
    .all(userId) as Array<{
    id: string;
    cycle_label: string;
    total_gap_score: number;
    closed_skills_count: number;
    total_skills_count: number;
    interview_score: number | null;
    created_at: string;
  }>;

  for (const snap of gapSnaps) {
    milestones.push({
      id: `ms_snap_${snap.id}`,
      title: `${snap.cycle_label}: ${snap.closed_skills_count}/${snap.total_skills_count} role gaps closed`,
      detail:
        snap.interview_score !== null
          ? `Interview average ${snap.interview_score.toFixed(1)}% recorded.`
          : `Remaining weighted gap index: ${Math.round(snap.total_gap_score)}.`,
      deltaLabel: `${snap.closed_skills_count} closed`,
      occurredAt: snap.created_at,
    });
  }

  return milestones.sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1)).slice(0, 10);
}

// =========================================================================
// SVG -> HIGH-RESOLUTION PNG CARD RENDERER (@resvg/resvg-js)
// =========================================================================

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(raw: string, maxLen: number): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}...`;
}

function wrapLines(raw: string, maxChars: number, maxLines: number): string[] {
  const words = String(raw || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w.length > maxChars ? `${w.slice(0, maxChars - 3)}...` : w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = truncateText(lines[maxLines - 1], maxChars);
  }
  return lines;
}

export interface CredentialCardRenderInput {
  candidateName: string;
  roleTitle: string;
  specialization: string;
  headline: string;
  credentialId: string;
  credentialStatus: 'active' | 'updated' | 'expired' | 'revoked';
  issuedAt: string;
  updatedAt: string;
  verifyUrl: string;
  readinessScore: number | null;
  evidenceCoveragePct: number;
  verifiedCount: number;
  projectsCount: number;
  assessmentsCount: number;
  photoDataUrl?: string;
  topCompetencies: Array<{ name: string; status: string; score: number | null }>;
  projectsSummary: string[];
  assessmentSummary: string[];
  theme?: 'dark' | 'light';
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Current';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export const ID1_CARD_SVG_W = 1269;
export const ID1_CARD_SVG_H = 800; // 1269 / 800 = 1.58625 (ISO ID-1 ~1.586:1)
export const ID1_CARD_PNG_W = 1586; // High-res print export: 1586 x 1000 = 1.586:1
export const ID1_CARD_PDF_W = 485.29; // 2x ISO ID-1 (85.60 mm scaled 2x in points -> 1.5858:1)
export const ID1_CARD_PDF_H = 306.03; // 2x ISO ID-1 (53.98 mm scaled 2x in points)

const CREDENTIAL_DISCLAIMER_SHORT =
  'Issued by CareerMentor based on candidate assessments & proof-of-work. Not a government-issued ID, academic degree, or accredited professional licence.';

function buildSecurityPatternDefs(prefix: string, gold: string, teal: string, borderCol: string): string {
  return `
    <defs>
      <pattern id="${prefix}_mesh" width="44" height="44" patternUnits="userSpaceOnUse">
        <path d="M 0 22 L 22 0 L 44 22 L 22 44 Z" fill="none" stroke="${teal}" stroke-opacity="0.065" stroke-width="0.9" />
        <circle cx="22" cy="22" r="1.4" fill="${gold}" fill-opacity="0.14" />
      </pattern>
      <linearGradient id="${prefix}_accentLine" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${gold}" stop-opacity="0.85" />
        <stop offset="55%" stop-color="${teal}" stop-opacity="0.8" />
        <stop offset="100%" stop-color="${gold}" stop-opacity="0.3" />
      </linearGradient>
    </defs>
    <rect x="20" y="20" width="1229" height="760" rx="24" fill="url(#${prefix}_mesh)" />
    <path d="M 38 72 L 38 38 L 72 38" fill="none" stroke="${gold}" stroke-opacity="0.55" stroke-width="1.6" />
    <path d="M 1231 72 L 1231 38 L 1197 38" fill="none" stroke="${gold}" stroke-opacity="0.55" stroke-width="1.6" />
    <path d="M 38 728 L 38 762 L 72 762" fill="none" stroke="${gold}" stroke-opacity="0.55" stroke-width="1.6" />
    <path d="M 1231 728 L 1231 762 L 1197 762" fill="none" stroke="${gold}" stroke-opacity="0.55" stroke-width="1.6" />
    <line x1="60" y1="116" x2="1209" y2="116" stroke="url(#${prefix}_accentLine)" stroke-width="1.2" />
    <line x1="60" y1="652" x2="1209" y2="652" stroke="${borderCol}" stroke-width="1" />
  `;
}

function buildCardFrontSvg(
  input: CredentialCardRenderInput,
  qrDataUrl: string,
  yOffset = 0
): string {
  const isLight = input.theme === 'light';
  const bg = isLight ? '#F8FAFC' : '#091529';
  const panelBg = isLight ? '#FFFFFF' : '#0F223D';
  const borderCol = isLight ? '#CBD5E1' : '#1E3A5F';
  const gold = isLight ? '#9A7422' : '#D4AF37';
  const emerald = isLight ? '#047857' : '#10B981';
  const teal = isLight ? '#0F766E' : '#14B8A6';
  const textMain = isLight ? '#0F172A' : '#F8FAFC';
  const textSub = isLight ? '#334155' : '#CBD5E1';
  const textMuted = isLight ? '#64748B' : '#94A3B8';

  const statusColors: Record<string, { fill: string; text: string; label: string }> = {
    active: { fill: isLight ? '#ECFDF5' : '#064E3B', text: emerald, label: 'ACTIVE CREDENTIAL' },
    updated: { fill: isLight ? '#F0FDFA' : '#134E4A', text: teal, label: 'UPDATED CREDENTIAL' },
    expired: { fill: isLight ? '#FFFBEB' : '#78350F', text: '#D97706', label: 'EXPIRED - NEEDS REVIEW' },
    revoked: { fill: isLight ? '#FEF2F2' : '#7F1D1D', text: '#EF4444', label: 'REVOKED' },
  };
  const st = statusColors[input.credentialStatus] || statusColors.active;

  const hasPhoto = isSafeRasterDataUrl(input.photoDataUrl);
  const nameX = 196;
  const maxNameChars = 25;
  const initials = input.candidateName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return `
  <g transform="translate(0, ${yOffset})">
    <rect x="20" y="20" width="1229" height="760" rx="24" fill="${bg}" stroke="${borderCol}" stroke-width="2" />
    ${buildSecurityPatternDefs(`front_${yOffset}`, gold, teal, borderCol)}
    <rect x="34" y="34" width="1201" height="732" rx="18" fill="none" stroke="${gold}" stroke-opacity="0.4" stroke-width="1" />

    <!-- Header Authority Strip -->
    <rect x="60" y="54" width="38" height="38" rx="8" fill="${panelBg}" stroke="${gold}" stroke-width="1.4" />
    <text x="79" y="79" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="14" font-weight="700" fill="${gold}">CM</text>
    <text x="112" y="71" font-family="Noto Sans, sans-serif" font-size="17" font-weight="700" letter-spacing="2.4" fill="${gold}">CAREERMENTOR</text>
    <text x="112" y="92" font-family="Noto Sans, sans-serif" font-size="13" font-weight="600" letter-spacing="1.8" fill="${textSub}">VERIFIED EMPLOYABILITY PASSPORT</text>

    <!-- Status Indicator -->
    <rect x="910" y="54" width="298" height="38" rx="6" fill="${st.fill}" stroke="${st.text}" stroke-width="1.4" />
    <text x="1059" y="78" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="12.5" font-weight="700" letter-spacing="1.2" fill="${st.text}">${escapeXml(st.label)}</text>

    <!-- Candidate Photograph or Monogram Frame -->
    ${
      hasPhoto
        ? `<defs><clipPath id="photoClip_${yOffset}"><rect x="60" y="152" width="112" height="134" rx="12" /></clipPath></defs>
           <rect x="60" y="152" width="112" height="134" rx="12" fill="${panelBg}" stroke="${gold}" stroke-width="1.6" />
           <image href="${escapeXml(input.photoDataUrl!)}" x="60" y="152" width="112" height="134" clip-path="url(#photoClip_${yOffset})" preserveAspectRatio="xMidYMid slice" />`
        : `<rect x="60" y="152" width="112" height="134" rx="12" fill="${panelBg}" stroke="${gold}" stroke-opacity="0.7" stroke-width="1.5" />
           <text x="116" y="229" text-anchor="middle" font-family="Noto Serif, Georgia, serif" font-size="36" font-weight="700" fill="${gold}">${escapeXml(initials || 'CM')}</text>`
    }

    <!-- Candidate Identity Block -->
    <text x="${nameX}" y="190" font-family="Noto Serif, Georgia, serif" font-size="40" font-weight="700" fill="${textMain}">${escapeXml(truncateText(input.candidateName, maxNameChars))}</text>
    <text x="${nameX}" y="232" font-family="Noto Sans, sans-serif" font-size="24" font-weight="700" fill="${teal}">${escapeXml(truncateText(input.roleTitle, 38))}</text>
    <text x="${nameX}" y="264" font-family="Noto Sans, sans-serif" font-size="16" fill="${textSub}">Specialization: ${escapeXml(truncateText(input.specialization || 'Core Professional Track', 46))}</text>
    <text x="${nameX}" y="294" font-family="Noto Sans, sans-serif" font-size="14" fill="${textMuted}">${escapeXml(truncateText(input.headline, 66))}</text>

    <!-- Metrics Strip (left of QR) -->
    <rect x="60" y="384" width="276" height="142" rx="12" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <text x="80" y="416" font-family="Noto Sans, sans-serif" font-size="12" font-weight="700" letter-spacing="0.8" fill="${textMuted}">ROLE READINESS SCORE</text>
    <text x="80" y="472" font-family="Noto Sans, sans-serif" font-size="40" font-weight="700" fill="${textMain}">${input.readinessScore !== null ? `${input.readinessScore}%` : '--'}</text>
    <text x="80" y="502" font-family="Noto Sans, sans-serif" font-size="13" font-weight="600" fill="${teal}">Evidence Coverage: ${input.evidenceCoveragePct}%</text>

    <rect x="356" y="384" width="276" height="142" rx="12" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <text x="376" y="416" font-family="Noto Sans, sans-serif" font-size="12" font-weight="700" letter-spacing="0.8" fill="${textMuted}">VERIFIED COMPETENCIES</text>
    <text x="376" y="472" font-family="Noto Sans, sans-serif" font-size="40" font-weight="700" fill="${textMain}">${input.verifiedCount}</text>
    <text x="376" y="502" font-family="Noto Sans, sans-serif" font-size="13" fill="${textSub}">${input.assessmentsCount} verified assessment(s)</text>

    <rect x="652" y="384" width="276" height="142" rx="12" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <text x="672" y="416" font-family="Noto Sans, sans-serif" font-size="12" font-weight="700" letter-spacing="0.8" fill="${textMuted}">PROJECT EVIDENCE</text>
    <text x="672" y="472" font-family="Noto Sans, sans-serif" font-size="40" font-weight="700" fill="${textMain}">${input.projectsCount}</text>
    <text x="672" y="502" font-family="Noto Sans, sans-serif" font-size="13" fill="${textSub}">Proof-of-work records</text>

    <!-- Live Scannable QR Verification Block -->
    <rect x="964" y="354" width="244" height="252" rx="14" fill="#FFFFFF" stroke="${gold}" stroke-width="1.6" />
    <image href="${qrDataUrl}" x="984" y="368" width="204" height="204" />
    <text x="1086" y="592" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.8" fill="#0F172A">SCAN TO VERIFY LIVE</text>

    <!-- Footer Metadata -->
    <text x="60" y="688" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="700" fill="${textMuted}">CREDENTIAL ID</text>
    <text x="60" y="714" font-family="Noto Sans, sans-serif" font-size="16" font-weight="700" fill="${gold}">${escapeXml(input.credentialId)}</text>

    <text x="360" y="688" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="700" fill="${textMuted}">ISSUE DATE</text>
    <text x="360" y="714" font-family="Noto Sans, sans-serif" font-size="15.5" font-weight="600" fill="${textMain}">${escapeXml(formatDateShort(input.issuedAt))}</text>

    <text x="560" y="688" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="700" fill="${textMuted}">LAST UPDATED</text>
    <text x="560" y="714" font-family="Noto Sans, sans-serif" font-size="15.5" font-weight="600" fill="${textMain}">${escapeXml(formatDateShort(input.updatedAt))}</text>

    <text x="770" y="688" font-family="Noto Sans, sans-serif" font-size="11.5" font-weight="700" fill="${textMuted}">ISSUER</text>
    <text x="770" y="714" font-family="Noto Sans, sans-serif" font-size="15.5" font-weight="600" fill="${textMain}">CareerMentor</text>

    <text x="60" y="750" font-family="Noto Sans, sans-serif" font-size="11" fill="${textMuted}">${escapeXml(CREDENTIAL_DISCLAIMER_SHORT)}</text>
  </g>`;
}

function wrapUrlLines(url: string, maxChars: number): string[] {
  const clean = String(url || '').trim();
  if (!clean) return [''];
  const lines: string[] = [];
  for (let i = 0; i < clean.length && lines.length < 2; i += maxChars) {
    lines.push(clean.slice(i, i + maxChars));
  }
  if (clean.length > maxChars * 2) {
    lines[1] = clean.slice(maxChars);
  }
  return lines;
}

function buildCardBackSvg(
  input: CredentialCardRenderInput,
  qrDataUrl: string,
  yOffset = 0
): string {
  const isLight = input.theme === 'light';
  const bg = isLight ? '#F8FAFC' : '#091529';
  const panelBg = isLight ? '#FFFFFF' : '#0F223D';
  const borderCol = isLight ? '#CBD5E1' : '#1E3A5F';
  const gold = isLight ? '#9A7422' : '#D4AF37';
  const emerald = isLight ? '#047857' : '#10B981';
  const teal = isLight ? '#0F766E' : '#14B8A6';
  const textMain = isLight ? '#0F172A' : '#F8FAFC';
  const textSub = isLight ? '#334155' : '#CBD5E1';
  const textMuted = isLight ? '#64748B' : '#94A3B8';

  const statusTag =
    input.credentialStatus === 'revoked'
      ? { label: 'REVOKED', color: '#EF4444' }
      : input.credentialStatus === 'expired'
      ? { label: 'EXPIRED', color: '#D97706' }
      : { label: input.credentialStatus.toUpperCase(), color: emerald };

  const topSkills = input.topCompetencies
    .filter((s) => s.status !== 'claimed' && s.status !== 'missing')
    .slice(0, 6);
  const skillRowsSvg =
    topSkills.length === 0
      ? `<text x="82" y="230" font-family="Noto Sans, sans-serif" font-size="14" fill="${textMuted}">No verified or assessed competencies recorded for this role yet.</text>`
      : topSkills
          .map((sk, idx) => {
            const y = 218 + idx * 42;
            const stLabel =
              sk.status === 'independently_verified'
                ? 'Mentor Verified'
                : sk.status === 'evidence_supported'
                ? 'Evidence Backed'
                : 'Assessed';
            const scoreStr = sk.score !== null ? `${sk.score}%` : '--';
            return `
              <text x="82" y="${y}" font-family="Noto Sans, sans-serif" font-size="14.5" font-weight="600" fill="${textMain}">${escapeXml(truncateText(sk.name, 30))}</text>
              <text x="410" y="${y}" font-family="Noto Sans, sans-serif" font-size="12.5" fill="${teal}">${escapeXml(stLabel)}</text>
              <text x="588" y="${y}" text-anchor="end" font-family="Noto Sans, sans-serif" font-size="14.5" font-weight="700" fill="${gold}">${escapeXml(scoreStr)}</text>
              <line x1="82" y1="${y + 13}" x2="588" y2="${y + 13}" stroke="${borderCol}" stroke-width="0.7" />`;
          })
          .join('');

  const projLines =
    input.projectsSummary.length > 0
      ? input.projectsSummary.slice(0, 3)
      : ['No evidence-backed projects published yet.'];
  const assessLines =
    input.assessmentSummary.length > 0
      ? input.assessmentSummary.slice(0, 3)
      : ['No completed assessments published yet.'];

  const verifyLines = wrapUrlLines(input.verifyUrl, 74);

  return `
  <g transform="translate(0, ${yOffset})">
    <rect x="20" y="20" width="1229" height="760" rx="24" fill="${bg}" stroke="${borderCol}" stroke-width="2" />
    ${buildSecurityPatternDefs(`back_${yOffset}`, gold, teal, borderCol)}
    <rect x="34" y="34" width="1201" height="732" rx="18" fill="none" stroke="${gold}" stroke-opacity="0.4" stroke-width="1" />

    <!-- Top Strip: Role, Specialization & Credential Status -->
    <text x="60" y="72" font-family="Noto Sans, sans-serif" font-size="16" font-weight="700" letter-spacing="1.4" fill="${gold}">${escapeXml(truncateText(input.roleTitle.toUpperCase(), 38))}</text>
    <text x="60" y="96" font-family="Noto Sans, sans-serif" font-size="13.5" fill="${textSub}">Specialization: ${escapeXml(truncateText(input.specialization || 'Core Professional Track', 46))} · Verified Ledger Summary</text>
    <text x="1208" y="72" text-anchor="end" font-family="Noto Sans, sans-serif" font-size="14" font-weight="700" fill="${textMain}">${escapeXml(input.credentialId)}</text>
    <text x="1208" y="96" text-anchor="end" font-family="Noto Sans, sans-serif" font-size="12" font-weight="700" fill="${statusTag.color}">STATUS: ${escapeXml(statusTag.label)}</text>

    <!-- Left Panel: Key Verified Competencies ONLY -->
    <rect x="60" y="138" width="552" height="366" rx="14" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <text x="82" y="174" font-family="Noto Sans, sans-serif" font-size="13" font-weight="700" letter-spacing="1.1" fill="${textMuted}">KEY VERIFIED &amp; ASSESSED COMPETENCIES</text>
    ${skillRowsSvg}
    <text x="82" y="488" font-family="Noto Sans, sans-serif" font-size="11" fill="${textMuted}">Only independently verified, evidence-backed, or assessed skills are shown.</text>

    <!-- Right Column: Evidence-Backed Projects & Completed Assessments + Counts -->
    <rect x="636" y="138" width="572" height="174" rx="14" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <text x="658" y="170" font-family="Noto Sans, sans-serif" font-size="12.5" font-weight="700" letter-spacing="1" fill="${textMuted}">EVIDENCE-BACKED PROJECTS</text>
    <text x="1186" y="172" text-anchor="end" font-family="Noto Sans, sans-serif" font-size="15" font-weight="700" fill="${emerald}">${input.projectsCount} Total</text>
    ${projLines
      .map(
        (line, i) =>
          `<text x="658" y="${204 + i * 32}" font-family="Noto Sans, sans-serif" font-size="13.5" fill="${textSub}">- ${escapeXml(truncateText(line, 58))}</text>`
      )
      .join('')}

    <rect x="636" y="330" width="572" height="174" rx="14" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <text x="658" y="362" font-family="Noto Sans, sans-serif" font-size="12.5" font-weight="700" letter-spacing="1" fill="${textMuted}">COMPLETED ASSESSMENTS</text>
    <text x="1186" y="364" text-anchor="end" font-family="Noto Sans, sans-serif" font-size="15" font-weight="700" fill="${teal}">${input.assessmentsCount} Total</text>
    ${assessLines
      .map(
        (line, i) =>
          `<text x="658" y="${396 + i * 32}" font-family="Noto Sans, sans-serif" font-size="13.5" fill="${textSub}">- ${escapeXml(truncateText(line, 58))}</text>`
      )
      .join('')}

    <!-- Verification & Issuer Box -->
    <rect x="60" y="524" width="1148" height="202" rx="14" fill="${panelBg}" stroke="${borderCol}" stroke-width="1.2" />
    <rect x="80" y="544" width="162" height="162" rx="10" fill="#FFFFFF" stroke="${gold}" stroke-width="1.4" />
    <image href="${qrDataUrl}" x="91" y="554" width="140" height="140" />

    <text x="266" y="558" font-family="Noto Sans, sans-serif" font-size="12" font-weight="700" letter-spacing="1" fill="${gold}">QR VERIFICATION INSTRUCTIONS &amp; PUBLIC VERIFICATION URL</text>
    <text x="266" y="582" font-family="Noto Sans, sans-serif" font-size="13" fill="${textSub}">Scan QR code or open the public verification URL below to inspect live Credential status and evidence:</text>
    ${verifyLines
      .map(
        (ln, i) =>
          `<text x="266" y="${608 + i * 20}" font-family="Noto Sans, sans-serif" font-size="13" font-weight="700" fill="${textMain}">${escapeXml(ln)}</text>`
      )
      .join('')}

    <text x="266" y="662" font-family="Noto Sans, sans-serif" font-size="12.5" font-weight="600" fill="${teal}">Issuer: CareerMentor Competency Registry · Issued: ${escapeXml(formatDateShort(input.issuedAt))} · Last Updated: ${escapeXml(formatDateShort(input.updatedAt))}</text>
    <text x="266" y="692" font-family="Noto Sans, sans-serif" font-size="11.5" fill="${textMuted}">Issued by CareerMentor based on candidate assessments and proof-of-work.</text>
    <text x="266" y="710" font-family="Noto Sans, sans-serif" font-size="11.5" fill="${textMuted}">Not a government-issued ID, academic degree, or accredited professional licence.</text>
  </g>`;
}

export async function generatePassportCardPng(
  input: CredentialCardRenderInput,
  side: 'front' | 'back' | 'both' = 'both'
): Promise<Buffer> {
  const qrDataUrl = await QRCode.toDataURL(input.verifyUrl, {
    width: 360,
    margin: 1,
    errorCorrectionLevel: 'M',
  });

  const viewW = ID1_CARD_SVG_W;
  const gap = 28;
  const viewH = side === 'both' ? ID1_CARD_SVG_H * 2 + gap : ID1_CARD_SVG_H;
  const inner =
    side === 'front'
      ? buildCardFrontSvg(input, qrDataUrl, 0)
      : side === 'back'
      ? buildCardBackSvg(input, qrDataUrl, 0)
      : `${buildCardFrontSvg(input, qrDataUrl, 0)}${buildCardBackSvg(input, qrDataUrl, ID1_CARD_SVG_H + gap)}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${viewW}" height="${viewH}" viewBox="0 0 ${viewW} ${viewH}">
    <rect width="${viewW}" height="${viewH}" fill="${input.theme === 'light' ? '#E2E8F0' : '#030816'}" />
    ${inner}
  </svg>`;

  const fontFiles = [
    '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
    '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf',
    '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf',
  ].filter((p) => fs.existsSync(p));

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: ID1_CARD_PNG_W },
    font: {
      fontFiles,
      loadSystemFonts: false,
      defaultFontFamily: 'Noto Sans',
    },
  });
  return Buffer.from(resvg.render().asPng());
}

async function embedSafePhotoForPdf(doc: PDFDocument, photoDataUrl?: string) {
  if (!isSafeRasterDataUrl(photoDataUrl) || !photoDataUrl) return null;
  const match = photoDataUrl.trim().match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const fmt = match[1].toLowerCase();
  const rawBuf = Buffer.from(match[2], 'base64');
  try {
    if (fmt === 'png') {
      return await doc.embedPng(rawBuf);
    }
    if (fmt === 'jpeg' || fmt === 'jpg') {
      return await doc.embedJpg(rawBuf);
    }
    // WebP -> normalize via Resvg to PNG buffer
    const svgWrap = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><image href="${escapeXml(
      photoDataUrl.trim()
    )}" width="240" height="240" preserveAspectRatio="xMidYMid slice"/></svg>`;
    const pngBuf = Buffer.from(new Resvg(svgWrap, { fitTo: { mode: 'width', value: 240 } }).render().asPng());
    return await doc.embedPng(pngBuf);
  } catch {
    return null;
  }
}

export async function generatePassportCardPdf(input: CredentialCardRenderInput): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fontBody = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontSerif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const fontMono = await doc.embedFont(StandardFonts.CourierBold);

  const qrBuf = await QRCode.toBuffer(input.verifyUrl, {
    width: 360,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
  const qrImage = await doc.embedPng(qrBuf);
  const photoImage = await embedSafePhotoForPdf(doc, input.photoDataUrl);

  const isLight = input.theme === 'light';
  const bg = isLight ? rgb(248 / 255, 250 / 255, 252 / 255) : rgb(9 / 255, 21 / 255, 41 / 255);
  const panelBg = isLight ? rgb(1, 1, 1) : rgb(15 / 255, 34 / 255, 61 / 255);
  const borderCol = isLight ? rgb(203 / 255, 213 / 255, 225 / 255) : rgb(30 / 255, 58 / 255, 95 / 255);
  const gold = isLight ? rgb(154 / 255, 116 / 255, 34 / 255) : rgb(212 / 255, 175 / 255, 55 / 255);
  const emerald = isLight ? rgb(4 / 255, 120 / 255, 87 / 255) : rgb(16 / 255, 185 / 255, 129 / 255);
  const teal = isLight ? rgb(15 / 255, 118 / 255, 110 / 255) : rgb(20 / 255, 184 / 255, 166 / 255);
  const textMain = isLight ? rgb(15 / 255, 23 / 255, 42 / 255) : rgb(248 / 255, 250 / 255, 252 / 255);
  const textSub = isLight ? rgb(51 / 255, 65 / 255, 85 / 255) : rgb(203 / 255, 213 / 255, 225 / 255);
  const textMuted = isLight ? rgb(100 / 255, 116 / 255, 139 / 255) : rgb(148 / 255, 163 / 255, 184 / 255);
  const crimson = rgb(220 / 255, 38 / 255, 38 / 255);
  const amber = rgb(217 / 255, 119 / 255, 6 / 255);
  const white = rgb(1, 1, 1);

  const W = ID1_CARD_PDF_W;
  const H = ID1_CARD_PDF_H;

  const drawCardChrome = (page: PDFPage) => {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: bg });
    // Subtle geometric security diagonal weave
    for (let x = 24; x < W - 20; x += 28) {
      page.drawLine({
        start: { x, y: 12 },
        end: { x: x + 18, y: H - 12 },
        thickness: 0.35,
        color: teal,
        opacity: 0.08,
      });
    }
    page.drawRectangle({
      x: 8,
      y: 8,
      width: W - 16,
      height: H - 16,
      borderWidth: 1,
      borderColor: borderCol,
    });
    page.drawRectangle({
      x: 13,
      y: 13,
      width: W - 26,
      height: H - 26,
      borderWidth: 0.6,
      borderColor: gold,
      opacity: 0.45,
    });
    // Corner security brackets
    const brackets: Array<[number, number, number, number]> = [
      [15, H - 27, 15, H - 15],
      [15, H - 15, 27, H - 15],
      [W - 27, H - 15, W - 15, H - 15],
      [W - 15, H - 15, W - 15, H - 27],
      [15, 27, 15, 15],
      [15, 15, 27, 15],
      [W - 27, 15, W - 15, 15],
      [W - 15, 15, W - 15, 27],
    ];
    for (const [x1, y1, x2, y2] of brackets) {
      page.drawLine({
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thickness: 1.1,
        color: gold,
        opacity: 0.7,
      });
    }
  };

  // -----------------------------------------------------------------------
  // PAGE 1 — IDENTITY CARD FRONT
  // -----------------------------------------------------------------------
  const front = doc.addPage([W, H]);
  drawCardChrome(front);

  // Header brand + authority bar
  front.drawRectangle({
    x: 24,
    y: H - 39,
    width: 16,
    height: 16,
    color: panelBg,
    borderWidth: 0.8,
    borderColor: gold,
  });
  front.drawText('CM', { x: 26.5, y: H - 34, size: 6.5, font: fontBold, color: gold });
  front.drawText('CAREERMENTOR', { x: 46, y: H - 30, size: 7.5, font: fontBold, color: gold });
  front.drawText('VERIFIED EMPLOYABILITY PASSPORT', {
    x: 46,
    y: H - 39,
    size: 5.5,
    font: fontBold,
    color: textSub,
  });

  const statusConf = {
    active: { label: 'ACTIVE CREDENTIAL', col: emerald, bg: isLight ? rgb(236 / 255, 253 / 255, 245 / 255) : rgb(6 / 255, 78 / 255, 59 / 255) },
    updated: { label: 'UPDATED CREDENTIAL', col: teal, bg: isLight ? rgb(240 / 255, 253 / 255, 250 / 255) : rgb(19 / 255, 78 / 255, 74 / 255) },
    expired: { label: 'EXPIRED - NEEDS REVIEW', col: amber, bg: isLight ? rgb(255 / 255, 251 / 255, 235 / 255) : rgb(120 / 255, 53 / 255, 15 / 255) },
    revoked: { label: 'REVOKED', col: crimson, bg: isLight ? rgb(254 / 255, 242 / 255, 242 / 255) : rgb(127 / 255, 29 / 255, 29 / 255) },
  }[input.credentialStatus] || { label: 'ACTIVE CREDENTIAL', col: emerald, bg: panelBg };

  front.drawRectangle({
    x: W - 142,
    y: H - 39,
    width: 118,
    height: 17,
    color: statusConf.bg,
    borderWidth: 0.8,
    borderColor: statusConf.col,
  });
  front.drawText(winAnsiSafe(statusConf.label), {
    x: W - 135,
    y: H - 33,
    size: 5.8,
    font: fontBold,
    color: statusConf.col,
  });
  front.drawLine({
    start: { x: 24, y: H - 46 },
    end: { x: W - 24, y: H - 46 },
    thickness: 0.7,
    color: gold,
    opacity: 0.55,
  });

  // Candidate photo or monogram
  const photoX = 24;
  const photoY = H - 114;
  const photoW = 46;
  const photoH = 54;
  front.drawRectangle({
    x: photoX,
    y: photoY,
    width: photoW,
    height: photoH,
    color: panelBg,
    borderWidth: 0.9,
    borderColor: gold,
  });
  if (photoImage) {
    front.drawImage(photoImage, {
      x: photoX + 1,
      y: photoY + 1,
      width: photoW - 2,
      height: photoH - 2,
    });
  } else {
    const initials =
      input.candidateName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'CM';
    front.drawText(winAnsiSafe(initials), {
      x: photoX + 12,
      y: photoY + 21,
      size: 14,
      font: fontSerif,
      color: gold,
    });
  }

  // Name, primary role, specialization
  const idX = 80;
  front.drawText(winAnsiSafe(truncateText(input.candidateName, 26)), {
    x: idX,
    y: H - 76,
    size: 15.5,
    font: fontSerif,
    color: textMain,
  });
  front.drawText(winAnsiSafe(truncateText(input.roleTitle, 40)), {
    x: idX,
    y: H - 93,
    size: 9.5,
    font: fontBold,
    color: teal,
  });
  front.drawText(
    winAnsiSafe(`Specialization: ${truncateText(input.specialization || 'Core Professional Track', 46)}`),
    {
      x: idX,
      y: H - 106,
      size: 6.8,
      font: fontBody,
      color: textSub,
    }
  );
  front.drawText(winAnsiSafe(truncateText(input.headline, 66)), {
    x: idX,
    y: H - 117,
    size: 5.8,
    font: fontBody,
    color: textMuted,
  });

  // KPI cards on left (width fits cleanly before QR box)
  const kpiY = 92;
  const kpiW = 104;
  const kpiH = 58;
  const kpis = [
    {
      label: 'ROLE READINESS',
      val: input.readinessScore !== null ? `${input.readinessScore}%` : '--',
      sub: `Coverage ${input.evidenceCoveragePct}%`,
      subCol: teal,
    },
    {
      label: 'VERIFIED SKILLS',
      val: `${input.verifiedCount}`,
      sub: `${input.assessmentsCount} assessment(s)`,
      subCol: textSub,
    },
    {
      label: 'PROJECT PROOF',
      val: `${input.projectsCount}`,
      sub: 'Evidence-linked',
      subCol: textSub,
    },
  ];
  kpis.forEach((k, idx) => {
    const kx = 24 + idx * (kpiW + 8);
    front.drawRectangle({
      x: kx,
      y: kpiY,
      width: kpiW,
      height: kpiH,
      color: panelBg,
      borderWidth: 0.7,
      borderColor: borderCol,
    });
    front.drawText(k.label, { x: kx + 8, y: kpiY + 45, size: 5, font: fontBold, color: textMuted });
    front.drawText(winAnsiSafe(k.val), { x: kx + 8, y: kpiY + 23, size: 15, font: fontBold, color: textMain });
    front.drawText(winAnsiSafe(k.sub), { x: kx + 8, y: kpiY + 10, size: 5.5, font: fontBody, color: k.subCol });
  });

  // QR Verification Box on Front right
  const frontQrBoxW = 94;
  const frontQrBoxH = 98;
  const frontQrX = W - 24 - frontQrBoxW;
  const frontQrY = 72;
  front.drawRectangle({
    x: frontQrX,
    y: frontQrY,
    width: frontQrBoxW,
    height: frontQrBoxH,
    color: white,
    borderWidth: 0.9,
    borderColor: gold,
  });
  front.drawImage(qrImage, {
    x: frontQrX + 8,
    y: frontQrY + 16,
    width: 78,
    height: 78,
  });
  front.drawText('SCAN TO VERIFY', {
    x: frontQrX + 20,
    y: frontQrY + 6,
    size: 5,
    font: fontBold,
    color: rgb(15 / 255, 23 / 255, 42 / 255),
  });

  // Footer metadata & disclaimer
  front.drawLine({
    start: { x: 24, y: 58 },
    end: { x: W - 24, y: 58 },
    thickness: 0.6,
    color: borderCol,
  });
  front.drawText('CREDENTIAL ID', { x: 24, y: 47, size: 4.8, font: fontBold, color: textMuted });
  front.drawText(winAnsiSafe(input.credentialId), { x: 24, y: 36, size: 6.8, font: fontMono, color: gold });

  front.drawText('ISSUE DATE', { x: 146, y: 47, size: 4.8, font: fontBold, color: textMuted });
  front.drawText(winAnsiSafe(formatDateShort(input.issuedAt)), { x: 146, y: 36, size: 6.5, font: fontBold, color: textMain });

  front.drawText('LAST UPDATED', { x: 226, y: 47, size: 4.8, font: fontBold, color: textMuted });
  front.drawText(winAnsiSafe(formatDateShort(input.updatedAt)), { x: 226, y: 36, size: 6.5, font: fontBold, color: textMain });

  front.drawText('ISSUER', { x: 312, y: 47, size: 4.8, font: fontBold, color: textMuted });
  front.drawText('CareerMentor Competency Registry', { x: 312, y: 36, size: 6.3, font: fontBold, color: textMain });

  front.drawText(winAnsiSafe(CREDENTIAL_DISCLAIMER_SHORT), {
    x: 24,
    y: 20,
    size: 4.4,
    font: fontBody,
    color: textMuted,
  });

  // -----------------------------------------------------------------------
  // PAGE 2 — IDENTITY CARD BACK
  // -----------------------------------------------------------------------
  const back = doc.addPage([W, H]);
  drawCardChrome(back);

  back.drawText(winAnsiSafe(truncateText(input.roleTitle.toUpperCase(), 38)), {
    x: 24,
    y: H - 29,
    size: 7.2,
    font: fontBold,
    color: gold,
  });
  back.drawText(
    winAnsiSafe(`Specialization: ${truncateText(input.specialization || 'Core Professional Track', 46)}`),
    { x: 24, y: H - 40, size: 5.5, font: fontBody, color: textSub }
  );
  back.drawText(winAnsiSafe(input.credentialId), {
    x: W - 120,
    y: H - 29,
    size: 6.5,
    font: fontMono,
    color: textMain,
  });
  back.drawText(winAnsiSafe(`STATUS: ${input.credentialStatus.toUpperCase()}`), {
    x: W - 120,
    y: H - 40,
    size: 5.3,
    font: fontBold,
    color: input.credentialStatus === 'revoked' ? crimson : input.credentialStatus === 'expired' ? amber : emerald,
  });
  back.drawLine({
    start: { x: 24, y: H - 46 },
    end: { x: W - 24, y: H - 46 },
    thickness: 0.7,
    color: gold,
    opacity: 0.5,
  });

  // Left Box: Verified Competencies ONLY (never claimed)
  const backCompY = 114;
  const backCompH = 138;
  back.drawRectangle({
    x: 24,
    y: backCompY,
    width: 214,
    height: backCompH,
    color: panelBg,
    borderWidth: 0.7,
    borderColor: borderCol,
  });
  back.drawText('KEY VERIFIED & ASSESSED COMPETENCIES', {
    x: 32,
    y: backCompY + backCompH - 14,
    size: 5.4,
    font: fontBold,
    color: textMuted,
  });

  const backSkills = input.topCompetencies
    .filter((s) => s.status !== 'claimed' && s.status !== 'missing')
    .slice(0, 6);
  if (backSkills.length === 0) {
    back.drawText('No verified competencies recorded yet.', {
      x: 32,
      y: backCompY + backCompH - 36,
      size: 6,
      font: fontBody,
      color: textMuted,
    });
  } else {
    backSkills.forEach((sk, idx) => {
      const rowY = backCompY + backCompH - 32 - idx * 16;
      const stTxt =
        sk.status === 'independently_verified'
          ? 'Verified'
          : sk.status === 'evidence_supported'
          ? 'Evidence'
          : 'Assessed';
      back.drawText(winAnsiSafe(truncateText(sk.name, 26)), {
        x: 32,
        y: rowY,
        size: 6.2,
        font: fontBold,
        color: textMain,
      });
      back.drawText(stTxt, { x: 162, y: rowY, size: 5.2, font: fontBody, color: teal });
      back.drawText(winAnsiSafe(sk.score !== null ? `${sk.score}%` : '--'), {
        x: 212,
        y: rowY,
        size: 6.2,
        font: fontMono,
        color: gold,
      });
      if (idx < backSkills.length - 1) {
        back.drawLine({
          start: { x: 32, y: rowY - 5 },
          end: { x: 228, y: rowY - 5 },
          thickness: 0.35,
          color: borderCol,
        });
      }
    });
  }
  back.drawText('Claimed resume skills are excluded.', {
    x: 32,
    y: backCompY + 6,
    size: 4.5,
    font: fontBody,
    color: textMuted,
  });

  // Right Boxes: Project Evidence Count + Assessment Count
  const rightX = 248;
  const rightW = W - 24 - rightX;
  back.drawRectangle({
    x: rightX,
    y: 186,
    width: rightW,
    height: 66,
    color: panelBg,
    borderWidth: 0.7,
    borderColor: borderCol,
  });
  back.drawText('EVIDENCE-BACKED PROJECTS', { x: rightX + 8, y: 239, size: 5.2, font: fontBold, color: textMuted });
  back.drawText(winAnsiSafe(`${input.projectsCount} Total`), {
    x: rightX + rightW - 44,
    y: 239,
    size: 6.2,
    font: fontBold,
    color: emerald,
  });
  (input.projectsSummary.length > 0
    ? input.projectsSummary.slice(0, 3)
    : ['No evidence-backed projects published.']
  ).forEach((ln, idx) => {
    back.drawText(winAnsiSafe(`- ${truncateText(ln, 48)}`), {
      x: rightX + 8,
      y: 224 - idx * 12,
      size: 5.5,
      font: fontBody,
      color: textSub,
    });
  });

  back.drawRectangle({
    x: rightX,
    y: 114,
    width: rightW,
    height: 64,
    color: panelBg,
    borderWidth: 0.7,
    borderColor: borderCol,
  });
  back.drawText('COMPLETED ASSESSMENTS', { x: rightX + 8, y: 165, size: 5.2, font: fontBold, color: textMuted });
  back.drawText(winAnsiSafe(`${input.assessmentsCount} Total`), {
    x: rightX + rightW - 44,
    y: 165,
    size: 6.2,
    font: fontBold,
    color: teal,
  });
  (input.assessmentSummary.length > 0
    ? input.assessmentSummary.slice(0, 3)
    : ['No completed assessments published.']
  ).forEach((ln, idx) => {
    back.drawText(winAnsiSafe(`- ${truncateText(ln, 48)}`), {
      x: rightX + 8,
      y: 150 - idx * 12,
      size: 5.5,
      font: fontBody,
      color: textSub,
    });
  });

  // Bottom Verification & Disclaimer Box on Back
  back.drawRectangle({
    x: 24,
    y: 20,
    width: W - 48,
    height: 84,
    color: panelBg,
    borderWidth: 0.7,
    borderColor: borderCol,
  });
  back.drawRectangle({
    x: 32,
    y: 28,
    width: 68,
    height: 68,
    color: white,
    borderWidth: 0.8,
    borderColor: gold,
  });
  back.drawImage(qrImage, { x: 36, y: 32, width: 60, height: 60 });

  const infoX = 110;
  back.drawText('QR VERIFICATION INSTRUCTIONS & PUBLIC VERIFICATION URL', {
    x: infoX,
    y: 90,
    size: 5.2,
    font: fontBold,
    color: gold,
  });
  back.drawText('Scan QR or visit the verification URL below to confirm live Credential status & proof ledger:', {
    x: infoX,
    y: 79,
    size: 5.2,
    font: fontBody,
    color: textSub,
  });
  const pdfVerifyLines = wrapUrlLines(input.verifyUrl, 74);
  pdfVerifyLines.forEach((ln, idx) => {
    back.drawText(winAnsiSafe(ln), {
      x: infoX,
      y: 68 - idx * 9,
      size: 5.6,
      font: fontMono,
      color: textMain,
    });
  });

  back.drawText(
    winAnsiSafe(
      `Issuer: CareerMentor Competency Registry | Issued: ${formatDateShort(input.issuedAt)} | Updated: ${formatDateShort(input.updatedAt)}`
    ),
    { x: infoX, y: 47, size: 5.2, font: fontBold, color: teal }
  );
  for (const [idx, line] of wrapLines(CREDENTIAL_DISCLAIMER_SHORT, 96, 2).entries()) {
    back.drawText(winAnsiSafe(line), {
      x: infoX,
      y: 35 - idx * 8,
      size: 4.7,
      font: fontBody,
      color: textMuted,
    });
  }

  return Buffer.from(await doc.save());
}

// =========================================================================
// MULTI-PAGE TYPESET PDF CREDENTIAL GENERATOR (pdf-lib)
// =========================================================================

function winAnsiSafe(raw: string): string {
  return String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022|\u00B7/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/\u20B9/g, 'INR ')
    .replace(/[^\x20-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface PassportPdfInput {
  candidateName: string;
  headline: string;
  bio: string;
  roleTitle: string;
  specialization: string;
  credentialId: string;
  credentialStatus: 'active' | 'updated' | 'expired' | 'revoked';
  versionNo: number;
  issuedAt: string;
  updatedAt: string;
  verifyUrl: string;
  reportMode: 'official' | 'detailed';
  framework: RoleFrameworkReadiness | null;
  skills: Array<{
    skill_name: string;
    category: string;
    status: string;
    confidence_score: number;
    verifier_source: string;
    evidence_summary: string;
  }>;
  projects: Array<{
    title: string;
    description: string;
    repo_url: string;
    commit_count: number;
    date_range: string;
    tech_stack_json: string;
    defence_status: string;
    verified_github: number;
  }>;
  evidence: Array<{
    assessment_type: string;
    title: string;
    score: number;
    max_score: number;
    assessment_method: string;
    verifier_type: string;
    confidence_level: string;
    assessed_at: string | null;
    created_at: string;
  }>;
}

export async function generatePassportPdf(input: PassportPdfInput): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fontBody = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontSerif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  const qrBuf = await QRCode.toBuffer(input.verifyUrl, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
  const qrImage = await doc.embedPng(qrBuf);

  const navy = rgb(11 / 255, 23 / 255, 42 / 255);
  const teal = rgb(15 / 255, 118 / 255, 110 / 255);
  const emerald = rgb(4 / 255, 120 / 255, 87 / 255);
  const gold = rgb(166 / 255, 124 / 255, 30 / 255);
  const slate900 = rgb(15 / 255, 23 / 255, 42 / 255);
  const slate600 = rgb(71 / 255, 85 / 255, 105 / 255);
  const slate200 = rgb(226 / 255, 232 / 255, 240 / 255);
  const white = rgb(1, 1, 1);

  const PAGE_W = 595.28; // A4
  const PAGE_H = 841.89;
  const MARGIN = 44;

  const drawFooter = (page: PDFPage, pageNum: number) => {
    page.drawLine({
      start: { x: MARGIN, y: 54 },
      end: { x: PAGE_W - MARGIN, y: 54 },
      thickness: 0.7,
      color: slate200,
    });
    page.drawText(
      winAnsiSafe(
        'Issued by CareerMentor based on candidate assessments and proof-of-work. Not a government ID, academic degree, or accredited license.'
      ),
      { x: MARGIN, y: 38, size: 7.5, font: fontBody, color: slate600 }
    );
    page.drawText(
      winAnsiSafe(`Credential ${input.credentialId} | Page ${pageNum}`),
      { x: PAGE_W - MARGIN - 155, y: 26, size: 7.5, font: fontMono, color: slate600 }
    );
  };

  const drawPageHeader = (page: PDFPage, title: string, subtitle: string) => {
    page.drawRectangle({ x: 0, y: PAGE_H - 64, width: PAGE_W, height: 64, color: navy });
    page.drawLine({
      start: { x: 0, y: PAGE_H - 64 },
      end: { x: PAGE_W, y: PAGE_H - 64 },
      thickness: 2,
      color: gold,
    });
    page.drawText(winAnsiSafe('CAREERMENTOR VERIFIED EMPLOYABILITY PASSPORT'), {
      x: MARGIN,
      y: PAGE_H - 24,
      size: 8.5,
      font: fontBold,
      color: gold,
    });
    page.drawText(winAnsiSafe(title), {
      x: MARGIN,
      y: PAGE_H - 46,
      size: 16,
      font: fontBold,
      color: white,
    });
    page.drawText(winAnsiSafe(subtitle), {
      x: PAGE_W - MARGIN - 170,
      y: PAGE_H - 44,
      size: 9,
      font: fontMono,
      color: rgb(203 / 255, 213 / 255, 225 / 255),
    });
  };

  let pageNumber = 1;

  // -----------------------------------------------------------------------
  // PAGE 1 — PROFESSIONAL IDENTITY & READINESS
  // -----------------------------------------------------------------------
  const p1 = doc.addPage([PAGE_W, PAGE_H]);
  p1.drawRectangle({ x: 0, y: PAGE_H - 120, width: PAGE_W, height: 120, color: navy });
  p1.drawLine({
    start: { x: 0, y: PAGE_H - 120 },
    end: { x: PAGE_W, y: PAGE_H - 120 },
    thickness: 2.5,
    color: gold,
  });
  p1.drawText('CAREERMENTOR VERIFIED EMPLOYABILITY PASSPORT', {
    x: MARGIN,
    y: PAGE_H - 36,
    size: 10,
    font: fontBold,
    color: gold,
  });
  p1.drawText(winAnsiSafe(input.candidateName), {
    x: MARGIN,
    y: PAGE_H - 72,
    size: 25,
    font: fontSerif,
    color: white,
  });
  p1.drawText(
    winAnsiSafe(
      `${input.roleTitle} | Specialization: ${input.specialization || 'Professional Track'}`
    ),
    {
      x: MARGIN,
      y: PAGE_H - 98,
      size: 11.5,
      font: fontBold,
      color: rgb(153 / 255, 246 / 255, 228 / 255),
    }
  );

  // Credential Metadata & QR Box
  let y = PAGE_H - 148;
  p1.drawRectangle({
    x: MARGIN,
    y: y - 118,
    width: PAGE_W - MARGIN * 2,
    height: 118,
    borderWidth: 1,
    borderColor: slate200,
    color: rgb(248 / 255, 250 / 255, 252 / 255),
  });
  p1.drawImage(qrImage, { x: PAGE_W - MARGIN - 108, y: y - 108, width: 96, height: 96 });
  p1.drawText(winAnsiSafe(`Credential ID: ${input.credentialId}`), {
    x: MARGIN + 14,
    y: y - 24,
    size: 11,
    font: fontMono,
    color: slate900,
  });
  p1.drawText(
    winAnsiSafe(
      `Status: ${input.credentialStatus.toUpperCase()} (v${input.versionNo}) | Issuer: CareerMentor`
    ),
    {
      x: MARGIN + 14,
      y: y - 44,
      size: 10,
      font: fontBold,
      color: input.credentialStatus === 'revoked' ? rgb(185 / 255, 28 / 255, 28 / 255) : emerald,
    }
  );
  p1.drawText(
    winAnsiSafe(
      `Issued: ${formatDateShort(input.issuedAt)} | Last Updated: ${formatDateShort(input.updatedAt)}`
    ),
    {
      x: MARGIN + 14,
      y: y - 64,
      size: 9.5,
      font: fontBody,
      color: slate600,
    }
  );
  p1.drawText(winAnsiSafe(`Verify Online: ${input.verifyUrl}`), {
    x: MARGIN + 14,
    y: y - 84,
    size: 8.5,
    font: fontMono,
    color: teal,
  });

  y -= 144;
  p1.drawText('PROFESSIONAL PROFILE', {
    x: MARGIN,
    y,
    size: 10.5,
    font: fontBold,
    color: navy,
  });
  y -= 18;
  for (const line of wrapLines(input.headline, 86, 2)) {
    p1.drawText(winAnsiSafe(line), { x: MARGIN, y, size: 10.5, font: fontBold, color: slate900 });
    y -= 15;
  }
  y -= 4;
  for (const line of wrapLines(input.bio || 'Candidate professional overview.', 94, 5)) {
    p1.drawText(winAnsiSafe(line), { x: MARGIN, y, size: 9.5, font: fontBody, color: slate600 });
    y -= 14;
  }

  y -= 18;
  p1.drawText('ROLE READINESS & EVIDENCE COVERAGE SUMMARY', {
    x: MARGIN,
    y,
    size: 10.5,
    font: fontBold,
    color: navy,
  });
  y -= 14;
  const fw = input.framework;
  const kpiCards = [
    {
      label: 'Role Readiness',
      value: fw && fw.readinessScore !== null ? `${fw.readinessScore}%` : '--',
    },
    {
      label: 'Evidence Coverage',
      value: fw ? `${fw.evidenceCoveragePct}%` : '--',
    },
    {
      label: 'Verified / Supported',
      value: fw ? `${fw.verifiedCount + fw.evidenceSupportedCount}/${fw.totalRequiredCount}` : '--',
    },
    {
      label: 'Completed Assessments',
      value: `${input.evidence.length}`,
    },
  ];
  const cardW = (PAGE_W - MARGIN * 2 - 24) / 4;
  kpiCards.forEach((kc, idx) => {
    const cx = MARGIN + idx * (cardW + 8);
    p1.drawRectangle({
      x: cx,
      y: y - 54,
      width: cardW,
      height: 54,
      borderWidth: 1,
      borderColor: slate200,
      color: white,
    });
    p1.drawText(winAnsiSafe(kc.label), { x: cx + 10, y: y - 18, size: 8, font: fontBold, color: slate600 });
    p1.drawText(winAnsiSafe(kc.value), { x: cx + 10, y: y - 42, size: 16, font: fontMono, color: navy });
  });

  y -= 78;
  if (fw) {
    p1.drawText('Calculation Methodology & Interpretation:', {
      x: MARGIN,
      y,
      size: 9.5,
      font: fontBold,
      color: slate900,
    });
    y -= 14;
    for (const line of wrapLines(
      `${fw.methodology} Confidence band: ${fw.confidenceBand.toUpperCase()}. Readiness indicates evidence against the selected role's competencies, not a guarantee of employment.`,
      95,
      4
    )) {
      p1.drawText(winAnsiSafe(line), { x: MARGIN, y, size: 8.5, font: fontBody, color: slate600 });
      y -= 12.5;
    }
    y -= 8;
    for (const f of fw.factors.slice(0, 4)) {
      for (const line of wrapLines(`- ${f.text}`, 94, 2)) {
        p1.drawText(winAnsiSafe(line), {
          x: MARGIN + 4,
          y,
          size: 8.5,
          font: fontBody,
          color: f.kind === 'positive' ? emerald : slate600,
        });
        y -= 12.5;
      }
    }
  }
  drawFooter(p1, pageNumber);

  // -----------------------------------------------------------------------
  // PAGE 2 — ROLE-SPECIFIC COMPETENCY PROFILE (when skills/framework present)
  // -----------------------------------------------------------------------
  const hasCompetencies = Boolean(fw && fw.competencies.length > 0) || input.skills.length > 0;
  if (hasCompetencies) {
    let curPage = doc.addPage([PAGE_W, PAGE_H]);
    pageNumber += 1;
    drawPageHeader(curPage, 'Role Competency & Verification Profile', input.roleTitle);
    let cy = PAGE_H - 96;

    const ensureSpace = (needed: number, headerTitle: string): void => {
      if (cy - needed < 72) {
        drawFooter(curPage, pageNumber);
        curPage = doc.addPage([PAGE_W, PAGE_H]);
        pageNumber += 1;
        drawPageHeader(curPage, headerTitle, input.roleTitle);
        cy = PAGE_H - 96;
      }
    };

    if (fw && fw.competencies.length > 0) {
      curPage.drawText(
        winAnsiSafe(`${fw.roleName} Competency Framework (${fw.competencies.length} competencies)`),
        { x: MARGIN, y: cy, size: 11, font: fontBold, color: navy }
      );
      cy -= 18;

      for (const comp of fw.competencies) {
        ensureSpace(44, 'Role Competency Profile (Continued)');
        curPage.drawRectangle({
          x: MARGIN,
          y: cy - 34,
          width: PAGE_W - MARGIN * 2,
          height: 34,
          borderWidth: 0.7,
          borderColor: slate200,
          color: rgb(252 / 255, 253 / 255, 254 / 255),
        });
        curPage.drawText(winAnsiSafe(`${comp.skillName} (${comp.weightPct}% weight)`), {
          x: MARGIN + 10,
          y: cy - 14,
          size: 9.5,
          font: fontBold,
          color: slate900,
        });
        curPage.drawText(
          winAnsiSafe(
            `Status: ${comp.status.replace(/_/g, ' ').toUpperCase()} | Demonstrated: ${
              comp.demonstratedScore !== null ? `${comp.demonstratedScore}%` : 'None'
            } (Target ${comp.requiredScore}%)`
          ),
          {
            x: MARGIN + 10,
            y: cy - 27,
            size: 8,
            font: fontMono,
            color:
              comp.status === 'independently_verified' || comp.status === 'evidence_supported'
                ? emerald
                : slate600,
          }
        );
        cy -= 40;
      }
    }

    if (input.skills.length > 0 && (input.reportMode === 'detailed' || !fw)) {
      ensureSpace(40, 'Synchronized Skills Intelligence');
      cy -= 8;
      curPage.drawText(
        winAnsiSafe(`All Synchronized Skills & Provenance (${input.skills.length})`),
        { x: MARGIN, y: cy, size: 11, font: fontBold, color: navy }
      );
      cy -= 18;
      for (const sk of input.skills.slice(0, 35)) {
        ensureSpace(38, 'Synchronized Skills (Continued)');
        curPage.drawText(
          winAnsiSafe(
            `${sk.skill_name} [${sk.status.replace(/_/g, ' ')} - ${Math.round(sk.confidence_score)}%]`
          ),
          { x: MARGIN, y: cy, size: 9, font: fontBold, color: slate900 }
        );
        cy -= 12;
        curPage.drawText(
          winAnsiSafe(
            `${sk.verifier_source || 'CareerMentor'}${sk.evidence_summary ? ': ' + sk.evidence_summary : ''}`
          ).slice(0, 102),
          { x: MARGIN + 8, y: cy, size: 8, font: fontBody, color: slate600 }
        );
        cy -= 16;
      }
    }

    drawFooter(curPage, pageNumber);
  }

  // -----------------------------------------------------------------------
  // PAGE 3 — PROJECT & PRACTICAL EVIDENCE (only if projects or coding exist)
  // -----------------------------------------------------------------------
  const codingEvidence = input.evidence.filter((e) => e.assessment_type === 'coding_assessment');
  if (input.projects.length > 0 || codingEvidence.length > 0) {
    let curPage = doc.addPage([PAGE_W, PAGE_H]);
    pageNumber += 1;
    drawPageHeader(curPage, 'Project & Practical Engineering Evidence', input.roleTitle);
    let cy = PAGE_H - 96;

    const ensureSpace = (needed: number): void => {
      if (cy - needed < 72) {
        drawFooter(curPage, pageNumber);
        curPage = doc.addPage([PAGE_W, PAGE_H]);
        pageNumber += 1;
        drawPageHeader(curPage, 'Project & Practical Evidence (Continued)', input.roleTitle);
        cy = PAGE_H - 96;
      }
    };

    for (const proj of input.projects) {
      const descLines = wrapLines(proj.description || 'Project build recorded on CareerMentor.', 92, 3);
      const boxH = 44 + descLines.length * 12;
      ensureSpace(boxH + 10);

      curPage.drawRectangle({
        x: MARGIN,
        y: cy - boxH,
        width: PAGE_W - MARGIN * 2,
        height: boxH,
        borderWidth: 0.8,
        borderColor: slate200,
        color: white,
      });
      curPage.drawText(winAnsiSafe(proj.title).slice(0, 74), {
        x: MARGIN + 10,
        y: cy - 16,
        size: 10,
        font: fontBold,
        color: navy,
      });
      curPage.drawText(
        winAnsiSafe(
          `Defence: ${proj.defence_status.toUpperCase()} | GitHub: ${
            proj.verified_github ? `Verified (${proj.commit_count} commits sampled)` : 'Not GitHub-verified'
          }`
        ),
        {
          x: MARGIN + 10,
          y: cy - 30,
          size: 8.5,
          font: fontMono,
          color: proj.verified_github ? emerald : slate600,
        }
      );
      let lineY = cy - 44;
      for (const dl of descLines) {
        curPage.drawText(winAnsiSafe(dl), { x: MARGIN + 10, y: lineY, size: 8.5, font: fontBody, color: slate600 });
        lineY -= 12;
      }
      cy -= boxH + 10;
    }

    if (codingEvidence.length > 0) {
      ensureSpace(44);
      cy -= 6;
      curPage.drawText('Deterministic Coding Sandbox Runs', {
        x: MARGIN,
        y: cy,
        size: 10.5,
        font: fontBold,
        color: navy,
      });
      cy -= 16;
      for (const ce of codingEvidence) {
        ensureSpace(26);
        curPage.drawText(
          winAnsiSafe(
            `${ce.title || 'Coding Assessment'} - ${ce.score}/${ce.max_score || 100} (${formatDateShort(ce.assessed_at || ce.created_at)})`
          ),
          { x: MARGIN + 8, y: cy, size: 9, font: fontMono, color: slate900 }
        );
        cy -= 15;
      }
    }

    drawFooter(curPage, pageNumber);
  }

  // -----------------------------------------------------------------------
  // PAGE 4 — ASSESSMENT & VERIFICATION RECORD (only if assessments exist)
  // -----------------------------------------------------------------------
  if (input.evidence.length > 0) {
    let curPage = doc.addPage([PAGE_W, PAGE_H]);
    pageNumber += 1;
    drawPageHeader(curPage, 'Assessment & Verification Audit Record', input.roleTitle);
    let cy = PAGE_H - 96;

    const ensureSpace = (needed: number): void => {
      if (cy - needed < 72) {
        drawFooter(curPage, pageNumber);
        curPage = doc.addPage([PAGE_W, PAGE_H]);
        pageNumber += 1;
        drawPageHeader(curPage, 'Assessment Record (Continued)', input.roleTitle);
        cy = PAGE_H - 96;
      }
    };

    for (const ev of input.evidence) {
      ensureSpace(48);
      curPage.drawRectangle({
        x: MARGIN,
        y: cy - 40,
        width: PAGE_W - MARGIN * 2,
        height: 40,
        borderWidth: 0.8,
        borderColor: slate200,
        color: rgb(250 / 255, 251 / 255, 253 / 255),
      });
      curPage.drawText(winAnsiSafe(ev.title || ev.assessment_type.replace(/_/g, ' ')).slice(0, 70), {
        x: MARGIN + 10,
        y: cy - 15,
        size: 9.5,
        font: fontBold,
        color: slate900,
      });
      curPage.drawText(
        winAnsiSafe(`${ev.score}/${ev.max_score || 100}`),
        {
          x: PAGE_W - MARGIN - 58,
          y: cy - 16,
          size: 10.5,
          font: fontMono,
          color: teal,
        }
      );
      curPage.drawText(
        winAnsiSafe(
          `Method: ${ev.assessment_method || ev.verifier_type} | Confidence: ${ev.confidence_level.toUpperCase()} | Date: ${formatDateShort(ev.assessed_at || ev.created_at)}`
        ),
        {
          x: MARGIN + 10,
          y: cy - 30,
          size: 8,
          font: fontBody,
          color: slate600,
        }
      );
      cy -= 48;
    }

    drawFooter(curPage, pageNumber);
  }

  return Buffer.from(await doc.save());
}
