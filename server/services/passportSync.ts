import crypto from 'node:crypto';
import { db } from '../db.ts';
import { textMentionsToken } from '../lib/skills.ts';
import { syncCareerIntelligence } from './careerIntelligence.ts';
import { CODING_CHALLENGES } from './codingEngine.ts';
import {
  computeAchievements,
  computeCompletionJourney,
  computeMilestones,
  computeNextSteps,
  computeRoleCompetencyFramework,
  isSafeRasterDataUrl,
  type CredentialCardRenderInput,
  type PassportPdfInput,
  type RoleFrameworkReadiness,
} from './passportCredentials.ts';
import type { ParsedResumeData } from '../types.ts';

export type PassportSection = 'identity' | 'skills' | 'projects' | 'assessments' | 'experience';
export const ALL_PASSPORT_SECTIONS: PassportSection[] = [
  'identity',
  'skills',
  'projects',
  'assessments',
  'experience',
];

const DEFAULT_PLACEHOLDER_HEADLINE = 'Aspiring Professional';
const DEFAULT_PLACEHOLDER_ROLE = 'Full Stack Engineer';
const DEFAULT_PLACEHOLDER_BIO = 'Verified employability profile on CareerMentor.';
const STALE_EVIDENCE_DAYS = 180;

export interface PassportRow {
  id: string;
  user_id: string;
  handle: string;
  headline: string;
  target_role: string;
  specialization: string;
  photo_data_url: string;
  primary_role_id: string | null;
  credential_id: string | null;
  credential_status: 'active' | 'updated' | 'expired' | 'revoked';
  issued_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  revocation_reason: string;
  version_no: number;
  bio: string;
  visibility: 'public' | 'private' | 'unlisted';
  profile_customized: number;
  sections_visibility_json: string;
  created_at: string;
  updated_at: string;
}

export interface PassportRoleProfileRow {
  id: string;
  passport_id: string;
  user_id: string;
  role_id: string;
  credential_id: string;
  role_title: string;
  specialization: string;
  is_primary: number;
  readiness_score: number | null;
  evidence_coverage_pct: number;
  confidence_band: 'high' | 'moderate' | 'low' | 'insufficient';
  status: 'active' | 'updated' | 'expired' | 'revoked';
  issued_at: string;
  last_assessed_at: string | null;
  updated_at: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isOlderThanDays(isoDate: string | null | undefined, days: number): boolean {
  if (!isoDate) return false;
  const parsed = Date.parse(isoDate.includes('T') ? isoDate : `${isoDate.replace(' ', 'T')}Z`);
  if (!Number.isFinite(parsed)) return false;
  return Date.now() - parsed > days * 86400000;
}

export function generateCredentialId(prefix = 'CM-VEP'): string {
  const year = new Date().getUTCFullYear();
  return `${prefix}-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function hashShareToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashIpAddress(ip: string | undefined): string {
  if (!ip) return '';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

function buildDerivedIdentity(userId: string): {
  headline: string;
  targetRole: string;
  specialization: string;
  targetRoleId: string | null;
  bio: string;
  profileSummary: {
    degree: string;
    branch: string;
    gradYear: number | null;
    college: string;
    experienceLevel: string;
    targetCompanyName: string;
    targetJobTitle: string;
    targetRoleName: string;
    targetRoleCategory: string;
    githubUsername: string;
    githubRepoUrl: string;
  } | null;
} {
  const profile = db
    .prepare(
      `SELECT p.*, r.name as role_name, r.category as role_category
       FROM profiles p
       LEFT JOIN roles r ON r.id = p.target_role_id
       WHERE p.user_id = ?`
    )
    .get(userId) as
    | {
        degree: string;
        branch: string;
        grad_year: number;
        college: string;
        experience_level: string;
        target_role_id: string | null;
        target_company_name: string;
        target_job_title: string;
        github_username: string;
        github_repo_url: string;
        role_name?: string;
        role_category?: string;
      }
    | undefined;

  const resume = db
    .prepare(
      `SELECT rv.parsed_json
       FROM resumes r
       JOIN resume_versions rv ON rv.id = r.current_version_id
       WHERE r.user_id = ?`
    )
    .get(userId) as { parsed_json?: string } | undefined;

  const parsedResume = resume?.parsed_json
    ? parseJsonSafe<Partial<ParsedResumeData> | null>(resume.parsed_json, null)
    : null;

  if (!profile) {
    return {
      headline: parsedResume?.items?.length
        ? 'CareerMentor Candidate'
        : 'Career Profile Pending Setup',
      targetRole: 'Target Role Not Configured',
      specialization: 'General Competency Track',
      targetRoleId: null,
      bio:
        parsedResume?.summary?.trim() ||
        'Complete Stage S2 (Profile & Target Role) to populate academic and target role credentials.',
      profileSummary: null,
    };
  }

  const academicParts = [profile.degree, profile.branch].filter(Boolean).join(' · ');
  const headlineParts = [profile.experience_level, academicParts, profile.college]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  const headline = headlineParts.join(' · ') || 'CareerMentor Candidate';

  // Candidate Ownership Rule (VEP 3.0): Core role identity NEVER appends an employer or company name.
  const roleBase = (profile.role_name || profile.target_job_title || '').trim();
  const targetRole = roleBase || 'Target Role Not Configured';
  const specialization =
    (profile.branch || profile.role_category || 'Core Engineering Track').trim();

  const resumeSummary = parsedResume?.summary?.trim();
  const bio =
    resumeSummary && resumeSummary.length > 0
      ? resumeSummary
      : `${profile.experience_level || 'Candidate'} pursuing ${profile.degree || 'degree'}${
          profile.branch ? ` in ${profile.branch}` : ''
        }${profile.college ? ` at ${profile.college}` : ''}${
          profile.grad_year ? ` (Class of ${profile.grad_year})` : ''
        }${roleBase ? `, focused on ${roleBase} competencies` : ''}.`;

  return {
    headline,
    targetRole,
    specialization,
    targetRoleId: profile.target_role_id || null,
    bio,
    profileSummary: {
      degree: profile.degree || '',
      branch: profile.branch || '',
      gradYear: profile.grad_year || null,
      college: profile.college || '',
      experienceLevel: profile.experience_level || '',
      targetCompanyName: profile.target_company_name || '',
      targetJobTitle: profile.target_job_title || '',
      targetRoleName: profile.role_name || '',
      targetRoleCategory: profile.role_category || '',
      githubUsername: profile.github_username || '',
      githubRepoUrl: profile.github_repo_url || '',
    },
  };
}

export function ensureUserPassport(
  userId: string,
  options?: { forceProfileRefresh?: boolean }
): PassportRow {
  const user = db
    .prepare('SELECT id, name, email FROM users WHERE id = ?')
    .get(userId) as { id: string; name: string; email: string } | undefined;

  const derived = buildDerivedIdentity(userId);
  let passport = db
    .prepare('SELECT * FROM passports WHERE user_id = ?')
    .get(userId) as unknown as PassportRow | undefined;

  if (!passport) {
    const id = 'pass_' + crypto.randomUUID();
    const baseHandle = slugify(user?.name || 'candidate') || 'candidate';
    const handle = `${baseHandle.slice(0, 20)}-${crypto.randomBytes(3).toString('hex')}`;
    const credId = generateCredentialId();
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO passports (
         id, user_id, handle, headline, target_role, specialization, primary_role_id,
         credential_id, credential_status, issued_at, version_no, bio, visibility,
         profile_customized, sections_visibility_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 1, ?, 'public', 0, ?)`
    ).run(
      id,
      userId,
      handle,
      derived.headline,
      derived.targetRole,
      derived.specialization,
      derived.targetRoleId,
      credId,
      nowIso,
      derived.bio,
      JSON.stringify(ALL_PASSPORT_SECTIONS)
    );

    passport = db.prepare('SELECT * FROM passports WHERE id = ?').get(id) as unknown as PassportRow;
    return passport;
  }

  // Backfill credential_id / issued_at / specialization on pre-VEP-3.0 Passports
  if (!passport.credential_id || !passport.issued_at) {
    const credId = passport.credential_id || generateCredentialId();
    const issuedAt = passport.issued_at || passport.created_at || new Date().toISOString();
    const primaryRoleId = passport.primary_role_id || derived.targetRoleId;
    const spec = passport.specialization || derived.specialization;
    db.prepare(
      `UPDATE passports
       SET credential_id = ?, issued_at = ?, primary_role_id = COALESCE(primary_role_id, ?),
           specialization = CASE WHEN specialization = '' THEN ? ELSE specialization END
       WHERE id = ?`
    ).run(credId, issuedAt, primaryRoleId, spec, passport.id);
    passport = db.prepare('SELECT * FROM passports WHERE id = ?').get(passport.id) as unknown as PassportRow;
  }

  // Strip any legacy employer suffix from auto-derived target_role (e.g. "Software engineer · Meta")
  const hasEmployerSuffix =
    derived.profileSummary?.targetCompanyName &&
    passport.profile_customized === 0 &&
    passport.target_role.includes(`· ${derived.profileSummary.targetCompanyName}`);

  const stillPlaceholderDefaults =
    passport.headline === DEFAULT_PLACEHOLDER_HEADLINE &&
    passport.target_role === DEFAULT_PLACEHOLDER_ROLE &&
    passport.bio === DEFAULT_PLACEHOLDER_BIO;

  if (
    options?.forceProfileRefresh ||
    passport.profile_customized === 0 ||
    stillPlaceholderDefaults ||
    hasEmployerSuffix
  ) {
    const needsUpdate =
      options?.forceProfileRefresh ||
      hasEmployerSuffix ||
      passport.headline !== derived.headline ||
      passport.target_role !== derived.targetRole ||
      (!passport.specialization && Boolean(derived.specialization)) ||
      (!passport.primary_role_id && Boolean(derived.targetRoleId)) ||
      passport.bio !== derived.bio;

    if (needsUpdate) {
      db.prepare(
        `UPDATE passports
         SET headline = ?,
             target_role = ?,
             specialization = CASE WHEN specialization = '' OR ? = 1 THEN ? ELSE specialization END,
             primary_role_id = COALESCE(primary_role_id, ?),
             bio = ?,
             profile_customized = 0,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        derived.headline,
        derived.targetRole,
        options?.forceProfileRefresh ? 1 : 0,
        derived.specialization,
        derived.targetRoleId,
        derived.bio,
        passport.id
      );
      passport = db.prepare('SELECT * FROM passports WHERE id = ?').get(passport.id) as unknown as PassportRow;
    }
  }

  return passport;
}

function runInSavepoint<T>(name: string, fn: () => T): T {
  db.exec(`SAVEPOINT ${name}`);
  try {
    const out = fn();
    db.exec(`RELEASE SAVEPOINT ${name}`);
    return out;
  } catch (err) {
    db.exec(`ROLLBACK TO SAVEPOINT ${name}`);
    db.exec(`RELEASE SAVEPOINT ${name}`);
    throw err;
  }
}

function classifySkillStatus(params: {
  demonstrated: Array<{
    source: string;
    proficiency: number;
    assessedAt: string;
    reference: string;
  }>;
  claimedRecords: Array<{
    source: string;
    proficiency: number;
    assessedAt: string;
    reference: string;
  }>;
  mentorApproved: boolean;
  latestCodingPct: number | null;
  hasGithubMatch: boolean;
}): {
  status: 'claimed' | 'assessed' | 'evidence_supported' | 'independently_verified' | 'expired';
  confidenceScore: number;
  evidenceMethod: string;
  verifierSource: string;
  evidenceSummary: string;
  lastAssessedAt: string | null;
} {
  const { demonstrated, claimedRecords, mentorApproved, latestCodingPct, hasGithubMatch } = params;

  const weights: Record<string, number> = {
    quiz_demonstrated: 0.25,
    coding_assessment: 0.35,
    interview_demonstrated: 0.4,
    github_verified: 0.15,
    mentor_assessment: 0.45,
  };

  let weightedNum = 0;
  let weightedDen = 0;
  for (const d of demonstrated) {
    const w = weights[d.source] ?? 0.25;
    weightedNum += d.proficiency * w;
    weightedDen += w;
  }

  const demonstratedScore = weightedDen > 0 ? Math.round(weightedNum / weightedDen) : 0;

  const latestDemonstratedAt = demonstrated
    .map((d) => d.assessedAt)
    .filter(Boolean)
    .sort()
    .reverse()[0];
  const latestClaimAt = claimedRecords
    .map((c) => c.assessedAt)
    .filter(Boolean)
    .sort()
    .reverse()[0];

  if (demonstrated.length === 0) {
    const hasProjectContext = claimedRecords.some((c) => c.source === 'resume_extracted');
    return {
      status: 'claimed',
      confidenceScore: hasProjectContext ? 45 : 25,
      evidenceMethod: hasProjectContext ? 'resume_project_context' : 'resume_skill_list',
      verifierSource: 'Candidate Resume (Unverified Claim)',
      evidenceSummary: hasProjectContext
        ? 'Mentioned in resume project/work context; complete a quiz, coding check, or mock interview to verify.'
        : 'Self-listed on resume without project or assessment proof yet.',
      lastAssessedAt: latestClaimAt || null,
    };
  }

  let status: 'assessed' | 'evidence_supported' | 'independently_verified' | 'expired' = 'assessed';
  if (mentorApproved) {
    status = 'independently_verified';
  } else if (
    (latestCodingPct !== null && latestCodingPct >= 50) ||
    hasGithubMatch ||
    demonstrated.length >= 2 ||
    demonstratedScore >= 70
  ) {
    status = 'evidence_supported';
  }

  if (isOlderThanDays(latestDemonstratedAt, STALE_EVIDENCE_DAYS)) {
    status = 'expired';
  }

  const sourceLabels: Record<string, string> = {
    mentor_assessment: 'Human Mentor Calibration',
    coding_assessment: 'Deterministic Coding Sandbox',
    interview_demonstrated: 'Mock Interview Rubric',
    quiz_demonstrated: 'Stage S7 Concept Quiz',
    github_verified: 'GitHub Public Repo Check',
  };

  const methods = Array.from(new Set(demonstrated.map((d) => d.source)));
  const verifierNames = Array.from(
    new Set(demonstrated.map((d) => sourceLabels[d.source] || d.source))
  );

  const summaryParts = demonstrated.map(
    (d) => `${sourceLabels[d.source] || d.source}: ${Math.round(d.proficiency)}%`
  );

  return {
    status,
    confidenceScore: demonstratedScore,
    evidenceMethod: methods.join(' + '),
    verifierSource: verifierNames.join(' · '),
    evidenceSummary: summaryParts.join(' | '),
    lastAssessedAt: latestDemonstratedAt || latestClaimAt || null,
  };
}

function syncRoleProfilesForPassport(userId: string, passport: PassportRow): PassportRoleProfileRow[] {
  const profile = db
    .prepare('SELECT target_role_id, branch FROM profiles WHERE user_id = ?')
    .get(userId) as { target_role_id: string | null; branch?: string } | undefined;

  const existingRows = db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, issued_at ASC')
    .all(passport.id) as unknown as PassportRoleProfileRow[];

  const desiredPrimaryRoleId = passport.primary_role_id || profile?.target_role_id || null;

  // Ensure desiredPrimaryRoleId has a row without deleting any existing secondary roles
  if (desiredPrimaryRoleId) {
    const roleInfo = db
      .prepare('SELECT id, name, category FROM roles WHERE id = ?')
      .get(desiredPrimaryRoleId) as { id: string; name: string; category: string } | undefined;

    if (roleInfo) {
      const existing = existingRows.find((r) => r.role_id === desiredPrimaryRoleId);
      const spec =
        passport.specialization || profile?.branch || roleInfo.category || 'Core Competency Track';

      if (!existing) {
        const hasAnyPrimary = existingRows.some((r) => r.is_primary === 1);
        const makePrimary = !hasAnyPrimary || passport.primary_role_id === desiredPrimaryRoleId ? 1 : 0;
        if (makePrimary === 1) {
          db.prepare('UPDATE passport_role_profiles SET is_primary = 0 WHERE passport_id = ?').run(passport.id);
        }
        db.prepare(
          `INSERT INTO passport_role_profiles (
             id, passport_id, user_id, role_id, credential_id, role_title, specialization,
             is_primary, status, issued_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          'prp_' + crypto.randomUUID(),
          passport.id,
          userId,
          roleInfo.id,
          generateCredentialId('CM-ROLE'),
          roleInfo.name,
          spec,
          makePrimary,
          passport.credential_status === 'revoked' ? 'revoked' : 'active',
          new Date().toISOString()
        );
      }
    }
  }

  const allRoleRows = db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, updated_at DESC')
    .all(passport.id) as unknown as PassportRoleProfileRow[];

  for (const rp of allRoleRows) {
    const fw = computeRoleCompetencyFramework(userId, rp.role_id, {
      credentialId: rp.credential_id,
      credentialStatus: passport.credential_status === 'revoked' ? 'revoked' : rp.status,
    });
    if (!fw) continue;
    const nextStatus =
      passport.credential_status === 'revoked'
        ? 'revoked'
        : fw.expiredCount > 0 && fw.verifiedCount + fw.evidenceSupportedCount === 0
        ? 'expired'
        : rp.status === 'revoked'
        ? 'active'
        : rp.status;

    db.prepare(
      `UPDATE passport_role_profiles
       SET readiness_score = ?,
           evidence_coverage_pct = ?,
           confidence_band = ?,
           status = ?,
           last_assessed_at = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      fw.readinessScore,
      fw.evidenceCoveragePct,
      fw.confidenceBand,
      nextStatus,
      fw.lastAssessedAt,
      rp.id
    );
  }

  return db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, role_title ASC')
    .all(passport.id) as unknown as PassportRoleProfileRow[];
}

function recordCredentialSnapshotIfChanged(
  passport: PassportRow,
  roleProfiles: PassportRoleProfileRow[],
  summaryNote = 'Synchronized employability evidence'
): PassportRow {
  const primaryRole = roleProfiles.find((r) => r.is_primary === 1) || roleProfiles[0] || null;
  const skillStats = db
    .prepare(
      `SELECT COUNT(*) as total,
              SUM(CASE WHEN status IN ('independently_verified','evidence_supported') THEN 1 ELSE 0 END) as verified
       FROM passport_skills WHERE passport_id = ?`
    )
    .get(passport.id) as { total: number; verified: number | null };
  const evStats = db
    .prepare('SELECT COUNT(*) as cnt FROM passport_evidence WHERE passport_id = ?')
    .get(passport.id) as { cnt: number };

  const verifiedCount = Number(skillStats.verified || 0);
  const evidenceCount = Number(evStats.cnt || 0);
  const readiness = primaryRole?.readiness_score ?? null;

  const effectiveStatus: PassportRow['credential_status'] =
    passport.credential_status === 'revoked'
      ? 'revoked'
      : passport.expires_at && new Date(passport.expires_at).getTime() < Date.now()
      ? 'expired'
      : passport.credential_status;

  const snapshotPayload = JSON.stringify({
    credentialId: passport.credential_id,
    status: effectiveStatus,
    targetRole: passport.target_role,
    specialization: passport.specialization,
    primaryRoleId: primaryRole?.role_id || null,
    readiness,
    verifiedCount,
    evidenceCount,
  });
  const snapshotHash = crypto.createHash('sha256').update(snapshotPayload).digest('hex').slice(0, 24);

  const latestSnap = db
    .prepare(
      `SELECT credential_id, snapshot_hash, version_no, status
       FROM passport_credential_versions
       WHERE passport_id = ?
       ORDER BY version_no DESC, issued_at DESC LIMIT 1`
    )
    .get(passport.id) as
    | { credential_id: string; snapshot_hash: string; version_no: number; status: string }
    | undefined;

  if (!latestSnap) {
    db.prepare(
      `INSERT INTO passport_credential_versions (
         id, passport_id, role_profile_id, credential_id, version_no, status,
         readiness_score, verified_skills_count, evidence_count, summary_note, snapshot_hash
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'pcv_' + crypto.randomUUID(),
      passport.id,
      primaryRole?.id || null,
      passport.credential_id || '',
      passport.version_no || 1,
      effectiveStatus,
      readiness,
      verifiedCount,
      evidenceCount,
      'Initial CareerMentor Verified Employability Credential issued',
      snapshotHash
    );
    return passport;
  }

  if (latestSnap.snapshot_hash !== snapshotHash) {
    const nextVersion = Math.max(passport.version_no || 1, latestSnap.version_no || 1) + 1;
    const isBrandNewCredId = Boolean(
      passport.credential_id && latestSnap.credential_id && latestSnap.credential_id !== passport.credential_id
    );
    const nextStatus: PassportRow['credential_status'] =
      effectiveStatus === 'revoked' || effectiveStatus === 'expired'
        ? effectiveStatus
        : isBrandNewCredId
        ? 'active'
        : 'updated';

    db.prepare(
      `UPDATE passports
       SET version_no = ?, credential_status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextVersion, nextStatus, passport.id);

    db.prepare(
      `INSERT INTO passport_credential_versions (
         id, passport_id, role_profile_id, credential_id, version_no, status,
         readiness_score, verified_skills_count, evidence_count, summary_note, snapshot_hash
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'pcv_' + crypto.randomUUID(),
      passport.id,
      primaryRole?.id || null,
      passport.credential_id || '',
      nextVersion,
      nextStatus,
      readiness,
      verifiedCount,
      evidenceCount,
      summaryNote,
      snapshotHash
    );

    return db.prepare('SELECT * FROM passports WHERE id = ?').get(passport.id) as unknown as PassportRow;
  }

  return passport;
}

export function syncUserPassport(
  userId: string,
  options?: { forceProfileRefresh?: boolean; versionNote?: string }
): PassportRow {
  // Include all secondary/primary Passport role profiles so careerIntelligence updates every tracked role
  const existingRoleIds = (
    db
      .prepare(
        `SELECT prp.role_id
         FROM passport_role_profiles prp
         JOIN passports p ON p.id = prp.passport_id
         WHERE p.user_id = ?`
      )
      .all(userId) as Array<{ role_id: string }>
  ).map((r) => r.role_id);

  syncCareerIntelligence(userId, existingRoleIds);

  return runInSavepoint('passport_sync', () => {
    let passport = ensureUserPassport(userId, options);

    const profile = db
      .prepare('SELECT target_role_id, github_repo_url, github_verified_json FROM profiles WHERE user_id = ?')
      .get(userId) as
      | { target_role_id: string | null; github_repo_url?: string; github_verified_json?: string }
      | undefined;

    const resumeRow = db
      .prepare('SELECT id, current_version_id FROM resumes WHERE user_id = ?')
      .get(userId) as { id: string; current_version_id: string | null } | undefined;

    let parsedResume: ParsedResumeData | null = null;
    if (resumeRow?.current_version_id) {
      const rv = db
        .prepare('SELECT parsed_json FROM resume_versions WHERE id = ?')
        .get(resumeRow.current_version_id) as { parsed_json?: string } | undefined;
      parsedResume = rv?.parsed_json
        ? parseJsonSafe<ParsedResumeData | null>(rv.parsed_json, null)
        : null;
    }

    const parsedGh = profile?.github_verified_json
      ? parseJsonSafe<{
          verified?: boolean;
          username?: string;
          repoName?: string;
          repoUrl?: string;
          isFork?: boolean;
          recentCommitsSampled?: number;
          publicReposCount?: number;
          languages?: string[];
          matchedSkills?: string[];
          checkedAt?: string;
        } | null>(profile.github_verified_json, null)
      : null;

    // --- 1. SYNC SKILLS ---
    const competencyRows = db
      .prepare(
        `SELECT cr.*, s.name as skill_name, s.category as canonical_category
         FROM competency_records cr
         JOIN skills s ON s.id = cr.skill_id
         WHERE cr.user_id = ?`
      )
      .all(userId) as Array<{
      skill_id: string;
      skill_name: string;
      canonical_category: string;
      evidence_source: string;
      evidence_reference: string;
      assessed_at: string;
      demonstrated_proficiency: number;
    }>;

    const mentorApprovedSkills = new Set(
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

    const bySkillId = new Map<string, typeof competencyRows>();
    for (const row of competencyRows) {
      const list = bySkillId.get(row.skill_id) ?? [];
      list.push(row);
      bySkillId.set(row.skill_id, list);
    }

    const upsertSkillStmt = db.prepare(`
      INSERT INTO passport_skills (
        id, passport_id, source_key, skill_id, skill_name, category, status,
        confidence_score, evidence_method, source_ref, verifier_source, evidence_summary, last_assessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(passport_id, source_key) WHERE source_key IS NOT NULL DO UPDATE SET
        skill_id = excluded.skill_id,
        skill_name = excluded.skill_name,
        category = excluded.category,
        status = excluded.status,
        confidence_score = excluded.confidence_score,
        evidence_method = excluded.evidence_method,
        source_ref = excluded.source_ref,
        verifier_source = excluded.verifier_source,
        evidence_summary = excluded.evidence_summary,
        last_assessed_at = excluded.last_assessed_at
    `);

    const syncedSkillKeys: string[] = [];
    const skillIdToPassportSkillId = new Map<string, string>();
    const coveredCanonicalSkillTokens = new Set<string>();

    const allAliasRows = db
      .prepare('SELECT skill_id, alias FROM skill_aliases')
      .all() as Array<{ skill_id: string; alias: string }>;
    const aliasesBySkillId = new Map<string, string[]>();
    for (const a of allAliasRows) {
      const list = aliasesBySkillId.get(a.skill_id) ?? [];
      list.push(a.alias.toLowerCase());
      aliasesBySkillId.set(a.skill_id, list);
    }

    for (const [skillId, records] of bySkillId.entries()) {
      const sample = records[0];
      coveredCanonicalSkillTokens.add(sample.skill_name.toLowerCase());
      for (const al of aliasesBySkillId.get(skillId) ?? []) {
        coveredCanonicalSkillTokens.add(al);
      }

      const demonstrated = records
        .filter((r) => r.evidence_source !== 'self_reported' && r.evidence_source !== 'resume_extracted')
        .map((r) => ({
          source: r.evidence_source,
          proficiency: r.demonstrated_proficiency,
          assessedAt: r.assessed_at,
          reference: r.evidence_reference,
        }));

      const claimedRecords = records
        .filter((r) => r.evidence_source === 'self_reported' || r.evidence_source === 'resume_extracted')
        .map((r) => ({
          source: r.evidence_source,
          proficiency: r.demonstrated_proficiency,
          assessedAt: r.assessed_at,
          reference: r.evidence_reference,
        }));

      const codingRec = records.find((r) => r.evidence_source === 'coding_assessment');
      const hasGithubMatch = records.some((r) => r.evidence_source === 'github_verified');

      const classified = classifySkillStatus({
        demonstrated,
        claimedRecords,
        mentorApproved: mentorApprovedSkills.has(skillId),
        latestCodingPct: codingRec ? codingRec.demonstrated_proficiency : null,
        hasGithubMatch,
      });

      const sourceKey = `skill:${skillId}`;
      syncedSkillKeys.push(sourceKey);

      upsertSkillStmt.run(
        'psk_' + crypto.randomUUID(),
        passport.id,
        sourceKey,
        skillId,
        sample.skill_name,
        sample.canonical_category || 'technical',
        classified.status,
        classified.confidenceScore,
        classified.evidenceMethod,
        records.map((r) => `${r.evidence_source}:${r.evidence_reference}`).join('; ').slice(0, 240),
        classified.verifierSource,
        classified.evidenceSummary,
        classified.lastAssessedAt
      );

      const savedRow = db
        .prepare('SELECT id FROM passport_skills WHERE passport_id = ? AND source_key = ?')
        .get(passport.id, sourceKey) as { id: string } | undefined;
      if (savedRow) {
        skillIdToPassportSkillId.set(skillId, savedRow.id);
      }
    }

    if (parsedResume) {
      const itemSkillsLower = new Set(
        parsedResume.items
          .filter((it) => it.type === 'project' || it.type === 'experience')
          .flatMap((it) => it.skills || [])
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );

      const extraSkillsMap = new Map<string, { label: string; inProject: boolean }>();
      for (const rawSkill of [...(parsedResume.skills_listed || []), ...Array.from(itemSkillsLower)]) {
        const clean = rawSkill.trim();
        if (!clean) continue;
        const low = clean.toLowerCase();
        if (coveredCanonicalSkillTokens.has(low)) continue;
        let coveredByAlias = false;
        for (const tok of coveredCanonicalSkillTokens) {
          if (textMentionsToken(low, tok) || textMentionsToken(tok, low)) {
            coveredByAlias = true;
            break;
          }
        }
        if (coveredByAlias) continue;

        const existing = extraSkillsMap.get(low);
        const inProject = itemSkillsLower.has(low) || (existing?.inProject ?? false);
        if (!existing) {
          extraSkillsMap.set(low, { label: clean, inProject });
        } else {
          existing.inProject = inProject;
        }
      }

      for (const [low, info] of extraSkillsMap.entries()) {
        const sourceKey = `resume_skill:${slugify(low) || low}`;
        syncedSkillKeys.push(sourceKey);
        upsertSkillStmt.run(
          'psk_' + crypto.randomUUID(),
          passport.id,
          sourceKey,
          null,
          info.label,
          'technical',
          'claimed',
          info.inProject ? 40 : 25,
          info.inProject ? 'resume_project_context' : 'resume_skill_list',
          resumeRow?.current_version_id || 'resume',
          'Candidate Resume (Unverified Claim)',
          info.inProject
            ? 'Referenced in resume project bullets; not yet assessed via CareerMentor coding/interview.'
            : 'Listed in resume skills section; unverified self-claim.',
          null
        );
      }
    }

    if (syncedSkillKeys.length > 0) {
      const placeholders = syncedSkillKeys.map(() => '?').join(',');
      db.prepare(
        `DELETE FROM passport_skills
         WHERE passport_id = ? AND source_key IS NOT NULL AND source_key NOT IN (${placeholders})`
      ).run(passport.id, ...syncedSkillKeys);
    } else {
      db.prepare('DELETE FROM passport_skills WHERE passport_id = ? AND source_key IS NOT NULL').run(
        passport.id
      );
    }

    // --- 2. SYNC PROJECTS ---
    const upsertProjStmt = db.prepare(`
      INSERT INTO passport_projects (
        id, passport_id, source_key, source_type, source_ref, repo_url, title,
        description, commit_count, date_range, tech_stack_json, defence_status,
        verified_github, github_metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(passport_id, source_key) WHERE source_key IS NOT NULL DO UPDATE SET
        source_type = excluded.source_type,
        source_ref = excluded.source_ref,
        repo_url = excluded.repo_url,
        title = excluded.title,
        description = excluded.description,
        commit_count = excluded.commit_count,
        date_range = excluded.date_range,
        tech_stack_json = excluded.tech_stack_json,
        defence_status = excluded.defence_status,
        verified_github = excluded.verified_github,
        github_metadata_json = excluded.github_metadata_json
    `);

    const syncedProjKeys: string[] = [];

    if (resumeRow?.current_version_id) {
      const projectItems = db
        .prepare(
          `SELECT id, title, org_or_context, date_range, text, skills_json
           FROM resume_items
           WHERE version_id = ? AND type = 'project'
           ORDER BY rowid ASC`
        )
        .all(resumeRow.current_version_id) as Array<{
        id: string;
        title: string;
        org_or_context: string;
        date_range: string;
        text: string;
        skills_json: string;
      }>;

      const defendedTurns = db
        .prepare(
          `SELECT t.source_item_id, t.question, t.transcript,
                  ((ts.correctness + ts.depth + ts.specificity) / 3.0) as avg_dim
           FROM turns t
           JOIN turn_scores ts ON ts.turn_id = t.id
           JOIN interview_rounds ir ON ir.id = t.round_id
           JOIN interview_sessions iss ON iss.id = ir.session_id
           WHERE iss.user_id = ?`
        )
        .all(userId) as Array<{
        source_item_id: string | null;
        question: string;
        transcript: string | null;
        avg_dim: number;
      }>;

      const seenProjSlugs = new Map<string, number>();

      for (const item of projectItems) {
        const baseSlug = slugify(item.title) || item.id;
        const count = (seenProjSlugs.get(baseSlug) ?? 0) + 1;
        seenProjSlugs.set(baseSlug, count);
        const sourceKey = count === 1 ? `resume_project:${baseSlug}` : `resume_project:${baseSlug}-${count}`;
        syncedProjKeys.push(sourceKey);

        const ghMatch = item.text.match(/https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/);
        const matchesVerifiedGh = Boolean(
          parsedGh?.verified &&
            parsedGh.repoUrl &&
            (item.text.toLowerCase().includes(parsedGh.repoUrl.toLowerCase()) ||
              (parsedGh.repoName &&
                item.title.toLowerCase().includes(parsedGh.repoName.split('/').pop()!.toLowerCase())))
        );

        const repoUrl = matchesVerifiedGh ? parsedGh!.repoUrl || '' : ghMatch?.[0] || '';
        const commitCount = matchesVerifiedGh ? Number(parsedGh?.recentCommitsSampled || 0) : 0;
        const verifiedGithub = matchesVerifiedGh ? 1 : 0;

        const titleToken = item.title.trim().toLowerCase();
        const relatedTurns = defendedTurns.filter(
          (t) =>
            t.source_item_id === item.id ||
            (titleToken.length >= 4 &&
              (t.question.toLowerCase().includes(titleToken) ||
                (t.transcript || '').toLowerCase().includes(titleToken)))
        );

        let defenceStatus: 'untested' | 'defended' | 'flagged' = 'untested';
        if (relatedTurns.length > 0) {
          const avg = relatedTurns.reduce((s, r) => s + r.avg_dim, 0) / relatedTurns.length;
          defenceStatus = avg < 4.5 ? 'flagged' : 'defended';
        }

        const techStack = parseJsonSafe<string[]>(item.skills_json, []);
        upsertProjStmt.run(
          'pproj_' + crypto.randomUUID(),
          passport.id,
          sourceKey,
          'resume_project',
          item.id,
          repoUrl,
          item.title,
          item.text,
          commitCount,
          item.date_range || '',
          JSON.stringify(techStack),
          defenceStatus,
          verifiedGithub,
          verifiedGithub && profile?.github_verified_json ? profile.github_verified_json : '{}'
        );
      }
    }

    if (parsedGh?.verified && parsedGh.repoUrl) {
      const repoAlreadyLinked = db
        .prepare(
          `SELECT id FROM passport_projects
           WHERE passport_id = ? AND verified_github = 1 AND repo_url = ? AND source_key LIKE 'resume_project:%'`
        )
        .get(passport.id, parsedGh.repoUrl);

      if (!repoAlreadyLinked) {
        const ghKey = `github_repo:${slugify(parsedGh.repoName || parsedGh.repoUrl)}`;
        syncedProjKeys.push(ghKey);
        upsertProjStmt.run(
          'pproj_' + crypto.randomUUID(),
          passport.id,
          ghKey,
          'github_verified',
          parsedGh.repoUrl,
          parsedGh.repoUrl,
          parsedGh.repoName || 'Verified GitHub Repository',
          `Public GitHub repository verified via GitHub API (${parsedGh.publicReposCount ?? 1} public repos inspected; ${parsedGh.recentCommitsSampled ?? 0} recent commits sampled). Repository presence does not independently certify sole authorship.`,
          Number(parsedGh.recentCommitsSampled || 0),
          parsedGh.checkedAt ? parsedGh.checkedAt.slice(0, 10) : '',
          JSON.stringify(parsedGh.languages || []),
          'untested',
          1,
          profile?.github_verified_json || '{}'
        );
      }
    }

    if (syncedProjKeys.length > 0) {
      const placeholders = syncedProjKeys.map(() => '?').join(',');
      db.prepare(
        `DELETE FROM passport_projects
         WHERE passport_id = ? AND source_key IS NOT NULL AND source_key NOT IN (${placeholders})`
      ).run(passport.id, ...syncedProjKeys);
    } else {
      db.prepare('DELETE FROM passport_projects WHERE passport_id = ? AND source_key IS NOT NULL').run(
        passport.id
      );
    }

    // --- 3. SYNC ASSESSMENT EVIDENCE ---
    const upsertEvStmt = db.prepare(`
      INSERT INTO passport_evidence (
        id, passport_id, source_key, skill_id, assessment_type, title,
        score, max_score, status, rubric_json, evidence_artifacts_json,
        verifier_type, source_table, source_ref, assessment_method, confidence_level, assessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(passport_id, source_key) WHERE source_key IS NOT NULL DO UPDATE SET
        skill_id = excluded.skill_id,
        assessment_type = excluded.assessment_type,
        title = excluded.title,
        score = excluded.score,
        max_score = excluded.max_score,
        status = excluded.status,
        rubric_json = excluded.rubric_json,
        evidence_artifacts_json = excluded.evidence_artifacts_json,
        verifier_type = excluded.verifier_type,
        source_table = excluded.source_table,
        source_ref = excluded.source_ref,
        assessment_method = excluded.assessment_method,
        confidence_level = excluded.confidence_level,
        assessed_at = excluded.assessed_at
    `);

    const syncedEvKeys: string[] = [];

    const roleFitRows = db
      .prepare(
        `SELECT rfr.id, rfr.version_id, rfr.score, rfr.breakdown_json, rfr.passed, rfr.created_at,
                rv.version_no, rv.parse_confidence, ro.name as role_name
         FROM role_fit_reports rfr
         JOIN resume_versions rv ON rv.id = rfr.version_id
         JOIN resumes res ON res.id = rv.resume_id
         JOIN roles ro ON ro.id = rfr.role_id
         WHERE res.user_id = ?
         ORDER BY rv.version_no DESC, rfr.created_at DESC`
      )
      .all(userId) as Array<{
      id: string;
      version_id: string;
      score: number;
      breakdown_json: string;
      passed: number;
      created_at: string;
      version_no: number;
      parse_confidence: number;
      role_name: string;
    }>;

    const seenVersions = new Set<string>();
    for (const rfr of roleFitRows) {
      if (seenVersions.has(rfr.version_id)) continue;
      seenVersions.add(rfr.version_id);
      const key = `role_fit:${rfr.version_id}`;
      syncedEvKeys.push(key);
      upsertEvStmt.run(
        'pev_' + crypto.randomUUID(),
        passport.id,
        key,
        null,
        'resume_role_fit',
        `Resume Role-Fit Evaluation (v${rfr.version_no} · ${rfr.role_name})`,
        rfr.score,
        100,
        'completed',
        rfr.breakdown_json || '{}',
        JSON.stringify([{ versionNo: rfr.version_no, passedGate: Boolean(rfr.passed) }]),
        'deterministic_and_ai_rubric',
        'role_fit_reports',
        rfr.id,
        'ATS & Role Keyword Rubric',
        rfr.parse_confidence >= 0.85 ? 'high' : 'medium',
        rfr.created_at
      );
    }

    const reportRows = db
      .prepare(
        `SELECT rep.id, rep.session_id, rep.overall_score, rep.dimensions_json, rep.summary, rep.created_at,
                iss.difficulty, iss.pressure_level, iss.company_type, ro.name as role_name
         FROM reports rep
         JOIN interview_sessions iss ON iss.id = rep.session_id
         JOIN roles ro ON ro.id = iss.role_id
         WHERE iss.user_id = ?
         ORDER BY rep.created_at DESC`
      )
      .all(userId) as Array<{
      id: string;
      session_id: string;
      overall_score: number;
      dimensions_json: string;
      summary: string;
      created_at: string;
      difficulty: string;
      pressure_level: string;
      company_type: string;
      role_name: string;
    }>;

    for (const rep of reportRows) {
      const key = `interview_report:${rep.id}`;
      syncedEvKeys.push(key);
      upsertEvStmt.run(
        'pev_' + crypto.randomUUID(),
        passport.id,
        key,
        null,
        'mock_interview',
        `Mock Interview Evaluation (${rep.role_name} · ${rep.difficulty})`,
        Number(rep.overall_score.toFixed(1)),
        100,
        'completed',
        rep.dimensions_json || '{}',
        JSON.stringify([
          {
            sessionId: rep.session_id,
            companyType: rep.company_type,
            pressureLevel: rep.pressure_level,
            summary: rep.summary,
          },
        ]),
        'ai_interview_rubric',
        'reports',
        rep.id,
        '6-Dimension Multi-Turn Interview Evaluation',
        'high',
        rep.created_at
      );
    }

    const executedCoding = db
      .prepare(
        `SELECT id, challenge_id, language, passed_count, total_count, hidden_passed, hidden_total,
                execution_ms, time_complexity, space_complexity, created_at
         FROM coding_submissions
         WHERE user_id = ? AND status = 'executed' AND total_count > 0 AND passed_count > 0
         ORDER BY (CAST(passed_count AS REAL) / total_count) DESC, created_at DESC`
      )
      .all(userId) as Array<{
      id: string;
      challenge_id: string;
      language: string;
      passed_count: number;
      total_count: number;
      hidden_passed: number;
      hidden_total: number;
      execution_ms: number;
      time_complexity: string;
      space_complexity: string;
      created_at: string;
    }>;

    const codingByChallengeLang = new Map<
      string,
      { best: (typeof executedCoding)[number]; runsCount: number }
    >();
    for (const sub of executedCoding) {
      const groupKey = `${sub.challenge_id}:${sub.language}`;
      const existing = codingByChallengeLang.get(groupKey);
      if (!existing) {
        codingByChallengeLang.set(groupKey, { best: sub, runsCount: 1 });
      } else {
        existing.runsCount += 1;
      }
    }

    for (const [groupKey, entry] of codingByChallengeLang.entries()) {
      const best = entry.best;
      const challengeMeta = CODING_CHALLENGES.find((c) => c.id === best.challenge_id);
      const pct = Math.round((best.passed_count / Math.max(1, best.total_count)) * 100);
      const key = `coding:${groupKey}`;
      syncedEvKeys.push(key);

      upsertEvStmt.run(
        'pev_' + crypto.randomUUID(),
        passport.id,
        key,
        challengeMeta?.skillId ? skillIdToPassportSkillId.get(challengeMeta.skillId) ?? null : null,
        'coding_assessment',
        `Coding Sandbox: ${challengeMeta?.title || best.challenge_id} (${best.language.toUpperCase()})`,
        pct,
        100,
        'completed',
        JSON.stringify({
          passedCount: best.passed_count,
          totalCount: best.total_count,
          hiddenPassed: best.hidden_passed,
          hiddenTotal: best.hidden_total,
          timeComplexity: best.time_complexity,
          spaceComplexity: best.space_complexity,
          executionMs: best.execution_ms,
        }),
        JSON.stringify([
          {
            challengeId: best.challenge_id,
            language: best.language,
            runsExecuted: entry.runsCount,
            latestSubmissionId: best.id,
          },
        ]),
        'deterministic_sandbox',
        'coding_submissions',
        best.id,
        'Automated Test Suite (Visible + Hidden Cases)',
        best.total_count >= 3 ? 'high' : 'medium',
        best.created_at
      );
    }

    const masteryRows = db
      .prepare(
        `SELECT um.skill_id, um.score, um.updated_at, s.name as skill_name
         FROM user_mastery um
         JOIN skills s ON s.id = um.skill_id
         WHERE um.user_id = ? AND um.score > 0`
      )
      .all(userId) as Array<{
      skill_id: string;
      score: number;
      updated_at: string;
      skill_name: string;
    }>;

    for (const m of masteryRows) {
      const key = `quiz_mastery:${m.skill_id}`;
      syncedEvKeys.push(key);
      upsertEvStmt.run(
        'pev_' + crypto.randomUUID(),
        passport.id,
        key,
        skillIdToPassportSkillId.get(m.skill_id) ?? null,
        'skill_quiz',
        `Concept Mastery Check: ${m.skill_name}`,
        m.score,
        100,
        'completed',
        JSON.stringify({ skillId: m.skill_id, masteryPct: m.score }),
        JSON.stringify([{ skillName: m.skill_name }]),
        'deterministic_quiz',
        'user_mastery',
        m.skill_id,
        'Stage S7 Concept Quiz Assessment',
        m.score >= 70 ? 'high' : 'medium',
        m.updated_at
      );
    }

    const mentorFeedbackRows = db
      .prepare(
        `SELECT mf.id, mf.target_type, mf.target_ref_id, mf.rating, mf.decision, mf.comment, mf.created_at,
                u.name as mentor_name, COALESCE(inst.name, '') as institution_name
         FROM mentor_feedback mf
         JOIN users u ON u.id = mf.mentor_id
         LEFT JOIN institutions inst ON inst.id = u.institution_id
         WHERE mf.student_id = ? AND mf.is_private = 0
         ORDER BY mf.created_at DESC`
      )
      .all(userId) as Array<{
      id: string;
      target_type: string;
      target_ref_id: string;
      rating: number | null;
      decision: string;
      comment: string;
      created_at: string;
      mentor_name: string;
      institution_name: string;
    }>;

    for (const mf of mentorFeedbackRows) {
      const key = `mentor_feedback:${mf.id}`;
      syncedEvKeys.push(key);
      const effectiveScore =
        typeof mf.rating === 'number'
          ? mf.rating
          : mf.decision === 'approved'
          ? 100
          : mf.decision === 'noted'
          ? 80
          : 60;
      const issuerNote = mf.institution_name
        ? `Institutional Assessment · ${mf.institution_name}`
        : 'Independent Mentor Review';

      upsertEvStmt.run(
        'pev_' + crypto.randomUUID(),
        passport.id,
        key,
        mf.target_type === 'competency' && mf.target_ref_id
          ? skillIdToPassportSkillId.get(mf.target_ref_id) ?? null
          : null,
        'mentor_verification',
        mf.institution_name
          ? `${mf.institution_name} Review: ${mf.target_type} (${mf.decision.replace('_', ' ')})`
          : `Human Mentor Review: ${mf.target_type} (${mf.decision.replace('_', ' ')})`,
        effectiveScore,
        100,
        'completed',
        JSON.stringify({
          mentorName: mf.mentor_name,
          institutionName: mf.institution_name || null,
          decision: mf.decision,
          targetType: mf.target_type,
        }),
        JSON.stringify([
          { comment: mf.comment, mentorName: mf.mentor_name, institutionName: mf.institution_name || null },
        ]),
        mf.institution_name ? 'institution_mentor' : 'human_mentor',
        'mentor_feedback',
        mf.id,
        issuerNote,
        'high',
        mf.created_at
      );
    }

    if (syncedEvKeys.length > 0) {
      const placeholders = syncedEvKeys.map(() => '?').join(',');
      db.prepare(
        `DELETE FROM passport_evidence
         WHERE passport_id = ? AND source_key IS NOT NULL AND source_key NOT IN (${placeholders})`
      ).run(passport.id, ...syncedEvKeys);
    } else {
      db.prepare('DELETE FROM passport_evidence WHERE passport_id = ? AND source_key IS NOT NULL').run(
        passport.id
      );
    }

    // --- 4. SYNC ROLE PROFILES & RECORD CREDENTIAL VERSION LEDGER ---
    const roleProfiles = syncRoleProfilesForPassport(userId, passport);
    passport = recordCredentialSnapshotIfChanged(
      passport,
      roleProfiles,
      options?.versionNote || 'Synchronized employability evidence'
    );

    db.prepare("UPDATE passports SET updated_at = datetime('now') WHERE id = ?").run(passport.id);
    return db.prepare('SELECT * FROM passports WHERE id = ?').get(passport.id) as unknown as PassportRow;
  });
}

export function addOrActivateRoleProfile(
  userId: string,
  roleId: string,
  opts?: { setPrimary?: boolean; specialization?: string }
): PassportRoleProfileRow[] {
  const passport = syncUserPassport(userId);
  const role = db
    .prepare('SELECT id, name, category FROM roles WHERE id = ?')
    .get(roleId) as { id: string; name: string; category: string } | undefined;
  if (!role) {
    throw new Error('Role framework not found.');
  }

  const existing = db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? AND role_id = ?')
    .get(passport.id, roleId) as unknown as PassportRoleProfileRow | undefined;

  const setPrimary = Boolean(opts?.setPrimary);
  if (setPrimary) {
    db.prepare('UPDATE passport_role_profiles SET is_primary = 0 WHERE passport_id = ?').run(passport.id);
    db.prepare(
      `UPDATE passports
       SET primary_role_id = ?,
           target_role = ?,
           specialization = CASE WHEN ? != '' THEN ? ELSE specialization END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      role.id,
      role.name,
      (opts?.specialization || '').trim(),
      (opts?.specialization || '').trim(),
      passport.id
    );
  }

  if (existing) {
    db.prepare(
      `UPDATE passport_role_profiles
       SET is_primary = CASE WHEN ? = 1 THEN 1 ELSE is_primary END,
           specialization = CASE WHEN ? != '' THEN ? ELSE specialization END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      setPrimary ? 1 : 0,
      (opts?.specialization || '').trim(),
      (opts?.specialization || '').trim(),
      existing.id
    );
  } else {
    db.prepare(
      `INSERT INTO passport_role_profiles (
         id, passport_id, user_id, role_id, credential_id, role_title, specialization,
         is_primary, status, issued_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'prp_' + crypto.randomUUID(),
      passport.id,
      userId,
      role.id,
      generateCredentialId('CM-ROLE'),
      role.name,
      (opts?.specialization || role.category || 'Core Track').trim(),
      setPrimary ? 1 : 0,
      passport.credential_status === 'revoked' ? 'revoked' : 'active',
      new Date().toISOString()
    );
  }

  syncUserPassport(userId, { versionNote: `Activated ${role.name} role credential` });
  return db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, role_title ASC')
    .all(passport.id) as unknown as PassportRoleProfileRow[];
}

export function switchPrimaryRoleProfile(userId: string, roleProfileId: string): PassportRoleProfileRow[] {
  const passport = ensureUserPassport(userId);
  const target = db
    .prepare('SELECT * FROM passport_role_profiles WHERE id = ? AND passport_id = ?')
    .get(roleProfileId, passport.id) as unknown as PassportRoleProfileRow | undefined;

  if (!target) {
    throw new Error('Role credential not found on this Passport.');
  }

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE passport_role_profiles SET is_primary = 0 WHERE passport_id = ?').run(passport.id);
    db.prepare(
      "UPDATE passport_role_profiles SET is_primary = 1, updated_at = datetime('now') WHERE id = ?"
    ).run(target.id);
    db.prepare(
      `UPDATE passports
       SET primary_role_id = ?,
           target_role = ?,
           specialization = CASE WHEN ? != '' THEN ? ELSE specialization END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(target.role_id, target.role_title, target.specialization, target.specialization, passport.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  syncUserPassport(userId, { versionNote: `Switched primary role credential to ${target.role_title}` });
  return db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, role_title ASC')
    .all(passport.id) as unknown as PassportRoleProfileRow[];
}

export function revokePassportCredential(userId: string, reason: string): PassportRow {
  const passport = ensureUserPassport(userId);
  const cleanReason = reason.trim() || 'Revoked by credential holder';

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE passports
       SET credential_status = 'revoked',
           revoked_at = datetime('now'),
           revocation_reason = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(cleanReason, passport.id);

    db.prepare(
      "UPDATE passport_role_profiles SET status = 'revoked', updated_at = datetime('now') WHERE passport_id = ?"
    ).run(passport.id);

    const updated = db.prepare('SELECT * FROM passports WHERE id = ?').get(passport.id) as unknown as PassportRow;
    const roleProfiles = db
      .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ?')
      .all(passport.id) as unknown as PassportRoleProfileRow[];
    recordCredentialSnapshotIfChanged(updated, roleProfiles, `Credential revoked: ${cleanReason}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return db.prepare('SELECT * FROM passports WHERE id = ?').get(passport.id) as unknown as PassportRow;
}

export function reissuePassportCredential(userId: string): PassportRow {
  const passport = ensureUserPassport(userId);
  const newCredId = generateCredentialId();
  const nowIso = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE passports
       SET credential_id = ?,
           credential_status = 'active',
           issued_at = ?,
           revoked_at = NULL,
           revocation_reason = '',
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(newCredId, nowIso, passport.id);

    db.prepare(
      `UPDATE passport_role_profiles
       SET status = 'active',
           issued_at = ?,
           updated_at = datetime('now')
       WHERE passport_id = ?`
    ).run(nowIso, passport.id);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return syncUserPassport(userId, { versionNote: `Re-issued fresh credential ID (${newCredId})` });
}

function getAttemptCounts(userId: string) {
  const completedInterviews = (
    db
      .prepare(
        `SELECT COUNT(DISTINCT iss.id) as cnt
         FROM interview_sessions iss
         JOIN reports r ON r.session_id = iss.id
         WHERE iss.user_id = ?`
      )
      .get(userId) as { cnt: number }
  ).cnt;

  const totalInterviews = (
    db.prepare('SELECT COUNT(*) as cnt FROM interview_sessions WHERE user_id = ?').get(userId) as {
      cnt: number;
    }
  ).cnt;

  const codingExecutedRuns = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM coding_submissions WHERE user_id = ? AND status = 'executed'")
      .get(userId) as { cnt: number }
  ).cnt;

  const codingErroredRuns = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM coding_submissions WHERE user_id = ? AND status != 'executed'")
      .get(userId) as { cnt: number }
  ).cnt;

  const quizAttempts = (
    db.prepare('SELECT COUNT(*) as cnt FROM quiz_attempts WHERE user_id = ?').get(userId) as {
      cnt: number;
    }
  ).cnt;

  return {
    completedInterviews,
    incompleteInterviews: Math.max(0, totalInterviews - completedInterviews),
    codingExecutedRuns,
    codingErroredRuns,
    quizAttempts,
  };
}

function getResumeExperienceItems(userId: string) {
  const resume = db
    .prepare('SELECT current_version_id FROM resumes WHERE user_id = ?')
    .get(userId) as { current_version_id: string | null } | undefined;
  if (!resume?.current_version_id) return [];

  return db
    .prepare(
      `SELECT id, type, title, org_or_context, date_range, text, skills_json
       FROM resume_items
       WHERE version_id = ? AND type != 'project'
       ORDER BY CASE type
         WHEN 'experience' THEN 1
         WHEN 'education' THEN 2
         WHEN 'certification' THEN 3
         WHEN 'achievement' THEN 4
         ELSE 5
       END, rowid ASC`
    )
    .all(resume.current_version_id) as Array<{
    id: string;
    type: string;
    title: string;
    org_or_context: string;
    date_range: string;
    text: string;
    skills_json: string;
  }>;
}

function getReadinessSummary(userId: string) {
  const latestResumeReport = db
    .prepare(
      `SELECT rfr.score, rfr.passed, ro.name as role_name, rv.version_no, rv.truthfulness_confirmed
       FROM role_fit_reports rfr
       JOIN resume_versions rv ON rv.id = rfr.version_id
       JOIN resumes r ON r.id = rv.resume_id
       JOIN roles ro ON ro.id = rfr.role_id
       WHERE r.user_id = ?
       ORDER BY rfr.created_at DESC LIMIT 1`
    )
    .get(userId) as
    | {
        score: number;
        passed: number;
        role_name: string;
        version_no: number;
        truthfulness_confirmed: number;
      }
    | undefined;

  const latestInterview = db
    .prepare(
      `SELECT rep.overall_score, rep.created_at
       FROM reports rep
       JOIN interview_sessions iss ON iss.id = rep.session_id
       WHERE iss.user_id = ?
       ORDER BY rep.created_at DESC LIMIT 1`
    )
    .get(userId) as { overall_score: number; created_at: string } | undefined;

  const gaps = db
    .prepare('SELECT gap_score FROM user_skill_gaps WHERE user_id = ?')
    .all(userId) as Array<{ gap_score: number }>;

  const closedGaps = gaps.filter((g) => g.gap_score <= 0).length;

  const demonstratedRecords = db
    .prepare(
      `SELECT demonstrated_proficiency
       FROM competency_records
       WHERE user_id = ? AND evidence_source NOT IN ('self_reported','resume_extracted')`
    )
    .all(userId) as Array<{ demonstrated_proficiency: number }>;

  const demonstratedAvg =
    demonstratedRecords.length > 0
      ? Math.round(
          demonstratedRecords.reduce((s, r) => s + r.demonstrated_proficiency, 0) /
            demonstratedRecords.length
        )
      : 0;

  const resumeScore = latestResumeReport?.score ?? null;
  const interviewScore = latestInterview ? Number(latestInterview.overall_score.toFixed(1)) : null;

  let overallReadiness: number | null = null;
  if (resumeScore !== null || interviewScore !== null || demonstratedRecords.length > 0) {
    const parts: Array<{ val: number; weight: number }> = [];
    if (resumeScore !== null) parts.push({ val: resumeScore, weight: 0.35 });
    if (interviewScore !== null) parts.push({ val: interviewScore, weight: 0.35 });
    if (demonstratedRecords.length > 0) parts.push({ val: demonstratedAvg, weight: 0.3 });
    const wSum = parts.reduce((s, p) => s + p.weight, 0) || 1;
    overallReadiness = Math.round(parts.reduce((s, p) => s + p.val * p.weight, 0) / wSum);
  }

  return {
    overallReadiness,
    targetRoleName: latestResumeReport?.role_name ?? null,
    resumeRoleFitScore: resumeScore,
    resumeVersionNo: latestResumeReport?.version_no ?? null,
    resumeTruthfulnessConfirmed: Boolean(latestResumeReport?.truthfulness_confirmed),
    latestInterviewScore: interviewScore,
    demonstratedTechnicalAvg: demonstratedRecords.length > 0 ? demonstratedAvg : null,
    skillGapsTotal: gaps.length,
    skillGapsClosed: closedGaps,
  };
}

function getTimelineEvents(userId: string) {
  return db
    .prepare(
      `SELECT ch.id, s.name as title, ch.evidence_source as category, ch.new_proficiency as score,
              ch.reason as detail, ch.recorded_at as occurred_at
       FROM competency_history ch
       JOIN skills s ON s.id = ch.skill_id
       WHERE ch.user_id = ?
       ORDER BY ch.recorded_at DESC
       LIMIT 20`
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    category: string;
    score: number;
    detail: string;
    occurred_at: string;
  }>;
}

export function getFullPassportBundle(
  userId: string,
  options?: { forceProfileRefresh?: boolean; roleId?: string }
) {
  const passport = syncUserPassport(userId, options);
  const user = db.prepare('SELECT name, email, institution_id FROM users WHERE id = ?').get(userId) as
    | { name: string; email: string; institution_id: string | null }
    | undefined;
  const derived = buildDerivedIdentity(userId);

  const skills = db
    .prepare(
      `SELECT * FROM passport_skills
       WHERE passport_id = ?
       ORDER BY CASE status
         WHEN 'independently_verified' THEN 1
         WHEN 'evidence_supported' THEN 2
         WHEN 'assessed' THEN 3
         WHEN 'claimed' THEN 4
         ELSE 5
       END, confidence_score DESC, skill_name ASC`
    )
    .all(passport.id) as Array<{
    id: string;
    skill_name: string;
    category: string;
    status: string;
    confidence_score: number;
    verifier_source: string;
    evidence_summary: string;
    last_assessed_at: string | null;
  }>;

  const evidence = db
    .prepare(
      'SELECT * FROM passport_evidence WHERE passport_id = ? ORDER BY COALESCE(assessed_at, created_at) DESC'
    )
    .all(passport.id) as Array<{
    id: string;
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

  const projects = db
    .prepare('SELECT * FROM passport_projects WHERE passport_id = ? ORDER BY verified_github DESC, created_at DESC')
    .all(passport.id) as Array<{
    id: string;
    title: string;
    description: string;
    repo_url: string;
    commit_count: number;
    date_range: string;
    tech_stack_json: string;
    defence_status: string;
    verified_github: number;
  }>;

  const shares = db
    .prepare('SELECT * FROM passport_shares WHERE passport_id = ? ORDER BY created_at DESC')
    .all(passport.id);

  const roleProfiles = db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, role_title ASC')
    .all(passport.id) as unknown as PassportRoleProfileRow[];

  const selectedRoleProfile =
    (options?.roleId ? roleProfiles.find((r) => r.role_id === options.roleId) : undefined) ||
    roleProfiles.find((r) => r.is_primary === 1) ||
    roleProfiles[0] ||
    null;

  const activeRoleId =
    options?.roleId || selectedRoleProfile?.role_id || passport.primary_role_id || derived.targetRoleId;

  const activeRoleFramework: RoleFrameworkReadiness | null = activeRoleId
    ? computeRoleCompetencyFramework(userId, activeRoleId, {
        credentialId: selectedRoleProfile?.credential_id || passport.credential_id || '',
        credentialStatus:
          passport.credential_status === 'revoked'
            ? 'revoked'
            : selectedRoleProfile?.status || passport.credential_status,
      })
    : null;

  const availableRoles = db
    .prepare(
      `SELECT id, name, category, description, is_custom
       FROM roles
       WHERE institution_id IS NULL OR institution_id = ?
       ORDER BY is_custom DESC, category ASC, name ASC`
    )
    .all(user?.institution_id ?? null);

  const attemptCounts = getAttemptCounts(userId);
  const timeline = getTimelineEvents(userId);
  const historyCount = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM competency_history
         WHERE user_id = ? AND evidence_source NOT IN ('self_reported','resume_extracted')`
      )
      .get(userId) as { cnt: number }
  ).cnt;

  const completionJourney = computeCompletionJourney({
    userName: user?.name || '',
    headline: passport.headline,
    targetRole: passport.target_role,
    skills,
    projects,
    evidence,
    visibility: passport.visibility,
  });

  const achievements = computeAchievements({
    skills,
    projects,
    evidence,
    roleProfilesCount: roleProfiles.length,
    roleFramework: activeRoleFramework,
    historyCount,
  });

  const nextSteps = computeNextSteps({
    roleFramework: activeRoleFramework,
    projectsCount: projects.length,
    completedInterviews: attemptCounts.completedInterviews,
  });

  const milestones = computeMilestones(userId);

  const credentialVersions = db
    .prepare(
      `SELECT id, role_profile_id, credential_id, version_no, status, readiness_score,
              verified_skills_count, evidence_count, summary_note, snapshot_hash, issued_at
       FROM passport_credential_versions
       WHERE passport_id = ?
       ORDER BY version_no DESC, issued_at DESC
       LIMIT 20`
    )
    .all(passport.id);

  const accessLogs = db
    .prepare(
      `SELECT id, credential_id, share_id, access_channel, viewer_org, outcome, accessed_at
       FROM passport_access_logs
       WHERE passport_id = ?
       ORDER BY accessed_at DESC
       LIMIT 25`
    )
    .all(passport.id);

  const employerInvitations = db
    .prepare(
      `SELECT id, employer_org, role_id, role_title, message, status, created_at
       FROM employer_invitations
       WHERE candidate_user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(userId);

  const disputes = db
    .prepare(
      `SELECT d.id, d.explanation_id, d.reason, d.requested_correction, d.status, d.reviewer_notes,
              d.created_at, ae.assessment_type, ae.score, ae.max_score
       FROM assessment_disputes d
       JOIN assessment_explanations ae ON ae.id = d.explanation_id
       WHERE d.user_id = ?
       ORDER BY d.created_at DESC`
    )
    .all(userId);

  return {
    passport: {
      ...passport,
      photo_data_url: isSafeRasterDataUrl(passport.photo_data_url) ? passport.photo_data_url : '',
      sections_visible: parseJsonSafe<PassportSection[]>(
        passport.sections_visibility_json,
        ALL_PASSPORT_SECTIONS
      ),
    },
    user: { name: user?.name || 'Candidate', email: user?.email || '' },
    profileSummary: derived.profileSummary,
    roleProfiles,
    activeRoleId,
    activeRoleFramework,
    availableRoles,
    skills,
    evidence,
    projects,
    resumeExperience: getResumeExperienceItems(userId),
    timeline,
    readiness: getReadinessSummary(userId),
    attemptCounts,
    completionJourney,
    achievements,
    nextSteps,
    milestones,
    credentialVersions,
    accessLogs,
    employerInvitations,
    disputes,
    shares,
  };
}

export class PublicPassportAccessError extends Error {
  status: number;
  code?: string;
  meta?: Record<string, unknown>;
  constructor(status: number, message: string, code?: string, meta?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.meta = meta;
  }
}

export function recordPassportAccessLog(params: {
  passportId: string;
  credentialId?: string;
  shareId?: string | null;
  channel: 'public_handle' | 'credential_verify' | 'share_token' | 'employer_portal';
  viewerOrg?: string;
  viewerIp?: string;
  outcome:
    | 'granted'
    | 'denied_private'
    | 'denied_unlisted'
    | 'denied_revoked'
    | 'denied_expired'
    | 'not_found';
}): void {
  try {
    db.prepare(
      `INSERT INTO passport_access_logs (
         id, passport_id, credential_id, share_id, access_channel, viewer_org, viewer_ip_hash, outcome
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'pal_' + crypto.randomUUID(),
      params.passportId,
      params.credentialId || '',
      params.shareId || null,
      params.channel,
      (params.viewerOrg || '').slice(0, 120),
      hashIpAddress(params.viewerIp),
      params.outcome
    );
  } catch (err) {
    console.error('[passportSync] Failed to write access log:', err);
  }
}

function findShareByToken(passportId: string, rawToken: string) {
  const tokenHash = hashShareToken(rawToken);
  return db
    .prepare(
      `SELECT id, revoked_at, expires_at, sections_visible_json
       FROM passport_shares
       WHERE passport_id = ? AND (token_hash = ? OR token = ?)`
    )
    .get(passportId, tokenHash, rawToken) as
    | {
        id: string;
        revoked_at: string | null;
        expires_at: string | null;
        sections_visible_json: string;
      }
    | undefined;
}

function assembleVerifiedPublicPayload(params: {
  synced: PassportRow;
  visibleSections: string[];
  requestedRoleId?: string | null;
}) {
  const { synced, visibleSections, requestedRoleId } = params;
  const user = db.prepare('SELECT name FROM users WHERE id = ?').get(synced.user_id) as
    | { name: string }
    | undefined;
  const derived = buildDerivedIdentity(synced.user_id);

  const roleProfiles = db
    .prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ? ORDER BY is_primary DESC, role_title ASC')
    .all(synced.id) as unknown as PassportRoleProfileRow[];

  const activeRp =
    (requestedRoleId ? roleProfiles.find((r) => r.role_id === requestedRoleId) : undefined) ||
    roleProfiles.find((r) => r.is_primary === 1) ||
    roleProfiles[0] ||
    null;

  const activeRoleId = requestedRoleId || activeRp?.role_id || synced.primary_role_id || derived.targetRoleId;
  const activeRoleFramework = activeRoleId
    ? computeRoleCompetencyFramework(synced.user_id, activeRoleId, {
        credentialId: activeRp?.credential_id || synced.credential_id || '',
        credentialStatus: synced.credential_status,
      })
    : null;

  const identityAllowed = visibleSections.includes('identity');

  const result: Record<string, unknown> = {
    passport: {
      handle: synced.handle,
      headline: identityAllowed ? synced.headline : 'Verified Candidate',
      target_role: activeRp?.role_title || synced.target_role,
      specialization: activeRp?.specialization || synced.specialization || derived.specialization,
      bio: identityAllowed ? synced.bio : '',
      photo_data_url:
        identityAllowed && isSafeRasterDataUrl(synced.photo_data_url) ? synced.photo_data_url : '',
      credential_id: activeRp?.credential_id || synced.credential_id,
      master_credential_id: synced.credential_id,
      credential_status: synced.credential_status,
      version_no: synced.version_no,
      issued_at: synced.issued_at,
      expires_at: synced.expires_at,
      updated_at: synced.updated_at,
    },
    issuer: {
      name: 'CareerMentor',
      disclaimer:
        'Issued by CareerMentor based on candidate assessments and proof-of-work. Not a government ID, academic degree, or accredited license.',
    },
    user: {
      name: identityAllowed ? user?.name || 'Candidate' : 'Confidential Candidate',
    },
    profileSummary:
      identityAllowed && derived.profileSummary
        ? {
            degree: derived.profileSummary.degree,
            branch: derived.profileSummary.branch,
            gradYear: derived.profileSummary.gradYear,
            college: derived.profileSummary.college,
            experienceLevel: derived.profileSummary.experienceLevel,
            targetRoleName: derived.profileSummary.targetRoleName,
            githubRepoUrl: derived.profileSummary.githubRepoUrl,
          }
        : null,
    roleProfiles: roleProfiles.map((rp) => ({
      id: rp.id,
      role_id: rp.role_id,
      credential_id: rp.credential_id,
      role_title: rp.role_title,
      specialization: rp.specialization,
      is_primary: rp.is_primary,
      readiness_score: rp.readiness_score,
      evidence_coverage_pct: rp.evidence_coverage_pct,
      confidence_band: rp.confidence_band,
      status: rp.status,
      issued_at: rp.issued_at,
      last_assessed_at: rp.last_assessed_at,
    })),
    activeRoleFramework: visibleSections.includes('skills') ? activeRoleFramework : null,
    readiness: getReadinessSummary(synced.user_id),
    visibleSections,
    verifiedAt: new Date().toISOString(),
    verificationStandardsNotice:
      'Claimed resume skills are explicitly separated from coding, quiz, interview, GitHub, and mentor-verified evidence.',
  };

  if (visibleSections.includes('skills')) {
    result.skills = db
      .prepare(
        `SELECT skill_name, category, status, confidence_score, evidence_method, verifier_source, evidence_summary, last_assessed_at
         FROM passport_skills
         WHERE passport_id = ?
         ORDER BY CASE status
           WHEN 'independently_verified' THEN 1
           WHEN 'evidence_supported' THEN 2
           WHEN 'assessed' THEN 3
           WHEN 'claimed' THEN 4
           ELSE 5
         END, confidence_score DESC, skill_name ASC`
      )
      .all(synced.id);
  }

  if (visibleSections.includes('projects')) {
    result.projects = db
      .prepare(
        `SELECT repo_url, title, description, commit_count, date_range, tech_stack_json, defence_status, verified_github, created_at
         FROM passport_projects
         WHERE passport_id = ?
         ORDER BY verified_github DESC, created_at DESC`
      )
      .all(synced.id);
  }

  if (visibleSections.includes('assessments')) {
    result.evidence = db
      .prepare(
        `SELECT assessment_type, title, score, max_score, status, rubric_json, verifier_type, assessment_method, confidence_level, COALESCE(assessed_at, created_at) as assessed_at
         FROM passport_evidence
         WHERE passport_id = ?
         ORDER BY COALESCE(assessed_at, created_at) DESC`
      )
      .all(synced.id);
  }

  if (visibleSections.includes('experience')) {
    result.resumeExperience = getResumeExperienceItems(synced.user_id).map((it) => ({
      type: it.type,
      title: it.title,
      org_or_context: it.org_or_context,
      date_range: it.date_range,
      text: it.text,
      skills_json: it.skills_json,
    }));
  }

  return result;
}

export function getPublicPassportBundle(
  handle: string,
  token?: string,
  meta?: { viewerOrg?: string; viewerIp?: string; roleId?: string }
) {
  const passport = db
    .prepare('SELECT * FROM passports WHERE handle = ?')
    .get(handle) as unknown as PassportRow | undefined;

  if (!passport) {
    throw new PublicPassportAccessError(404, 'Passport not found.');
  }

  if (passport.credential_status === 'revoked') {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: passport.credential_id || '',
      channel: token ? 'share_token' : 'public_handle',
      viewerOrg: meta?.viewerOrg,
      viewerIp: meta?.viewerIp,
      outcome: 'denied_revoked',
    });
    throw new PublicPassportAccessError(
      403,
      `This credential (${passport.credential_id}) was revoked on ${passport.revoked_at || 'record'}.`,
      'revoked',
      {
        credentialId: passport.credential_id,
        status: 'revoked',
        revokedAt: passport.revoked_at,
        revocationReason: passport.revocation_reason,
      }
    );
  }

  if (passport.expires_at && new Date(passport.expires_at).getTime() < Date.now()) {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: passport.credential_id || '',
      channel: token ? 'share_token' : 'public_handle',
      viewerOrg: meta?.viewerOrg,
      viewerIp: meta?.viewerIp,
      outcome: 'denied_expired',
    });
    throw new PublicPassportAccessError(403, 'This credential has expired.', 'expired', {
      credentialId: passport.credential_id,
      status: 'expired',
      expiresAt: passport.expires_at,
    });
  }

  let visibleSections = parseJsonSafe<string[]>(
    passport.sections_visibility_json,
    ALL_PASSPORT_SECTIONS
  );
  let shareId: string | null = null;

  if (token) {
    const share = findShareByToken(passport.id, token);
    if (!share) {
      recordPassportAccessLog({
        passportId: passport.id,
        credentialId: passport.credential_id || '',
        channel: 'share_token',
        viewerOrg: meta?.viewerOrg,
        viewerIp: meta?.viewerIp,
        outcome: 'denied_private',
      });
      throw new PublicPassportAccessError(403, 'Invalid or unrecognized share link token.');
    }
    if (share.revoked_at) {
      recordPassportAccessLog({
        passportId: passport.id,
        credentialId: passport.credential_id || '',
        shareId: share.id,
        channel: 'share_token',
        viewerOrg: meta?.viewerOrg,
        viewerIp: meta?.viewerIp,
        outcome: 'denied_revoked',
      });
      throw new PublicPassportAccessError(403, 'This share link has been revoked by the candidate.');
    }
    if (share.expires_at && new Date(share.expires_at) < new Date()) {
      recordPassportAccessLog({
        passportId: passport.id,
        credentialId: passport.credential_id || '',
        shareId: share.id,
        channel: 'share_token',
        viewerOrg: meta?.viewerOrg,
        viewerIp: meta?.viewerIp,
        outcome: 'denied_expired',
      });
      throw new PublicPassportAccessError(403, 'This share link has expired.');
    }

    shareId = share.id;
    db.prepare('UPDATE passport_shares SET access_count = access_count + 1 WHERE id = ?').run(share.id);
    visibleSections = parseJsonSafe<string[]>(share.sections_visible_json, visibleSections);
  } else if (passport.visibility === 'private') {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: passport.credential_id || '',
      channel: 'public_handle',
      viewerOrg: meta?.viewerOrg,
      viewerIp: meta?.viewerIp,
      outcome: 'denied_private',
    });
    throw new PublicPassportAccessError(403, 'This Passport is set to private.');
  } else if (passport.visibility === 'unlisted') {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: passport.credential_id || '',
      channel: 'public_handle',
      viewerOrg: meta?.viewerOrg,
      viewerIp: meta?.viewerIp,
      outcome: 'denied_unlisted',
    });
    throw new PublicPassportAccessError(
      403,
      'This Passport is unlisted and requires a valid share link token.'
    );
  }

  recordPassportAccessLog({
    passportId: passport.id,
    credentialId: passport.credential_id || '',
    shareId,
    channel: token ? 'share_token' : 'public_handle',
    viewerOrg: meta?.viewerOrg,
    viewerIp: meta?.viewerIp,
    outcome: 'granted',
  });

  const synced = syncUserPassport(passport.user_id);
  return assembleVerifiedPublicPayload({
    synced,
    visibleSections,
    requestedRoleId: meta?.roleId || null,
  });
}

export function getCredentialVerificationBundle(
  credentialIdOrHandle: string,
  options?: { token?: string; viewerOrg?: string; viewerIp?: string }
) {
  let passport = db
    .prepare('SELECT * FROM passports WHERE credential_id = ? OR handle = ?')
    .get(credentialIdOrHandle, credentialIdOrHandle) as unknown as PassportRow | undefined;

  let matchedRoleId: string | null = null;

  if (!passport) {
    const roleProfile = db
      .prepare('SELECT * FROM passport_role_profiles WHERE credential_id = ?')
      .get(credentialIdOrHandle) as unknown as PassportRoleProfileRow | undefined;
    if (roleProfile) {
      passport = db
        .prepare('SELECT * FROM passports WHERE id = ?')
        .get(roleProfile.passport_id) as unknown as PassportRow | undefined;
      matchedRoleId = roleProfile.role_id;
    }
  }

  if (!passport) {
    throw new PublicPassportAccessError(
      404,
      'Credential ID not found in CareerMentor Registry.',
      'not_found'
    );
  }

  if (passport.credential_status === 'revoked') {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: credentialIdOrHandle,
      channel: 'credential_verify',
      viewerOrg: options?.viewerOrg,
      viewerIp: options?.viewerIp,
      outcome: 'denied_revoked',
    });
    throw new PublicPassportAccessError(
      403,
      `Credential ${credentialIdOrHandle} has been revoked by the holder.`,
      'revoked',
      {
        credentialId: passport.credential_id,
        status: 'revoked',
        revokedAt: passport.revoked_at,
        revocationReason: passport.revocation_reason,
      }
    );
  }

  if (passport.expires_at && new Date(passport.expires_at).getTime() < Date.now()) {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: credentialIdOrHandle,
      channel: 'credential_verify',
      viewerOrg: options?.viewerOrg,
      viewerIp: options?.viewerIp,
      outcome: 'denied_expired',
    });
    throw new PublicPassportAccessError(
      403,
      `Credential ${credentialIdOrHandle} has expired.`,
      'expired',
      {
        credentialId: passport.credential_id,
        status: 'expired',
        expiresAt: passport.expires_at,
      }
    );
  }

  let visibleSections = parseJsonSafe<string[]>(
    passport.sections_visibility_json,
    ALL_PASSPORT_SECTIONS
  );
  let shareId: string | null = null;

  if (options?.token) {
    const share = findShareByToken(passport.id, options.token);
    if (!share || share.revoked_at || (share.expires_at && new Date(share.expires_at) < new Date())) {
      recordPassportAccessLog({
        passportId: passport.id,
        credentialId: credentialIdOrHandle,
        channel: 'credential_verify',
        viewerOrg: options?.viewerOrg,
        viewerIp: options?.viewerIp,
        outcome: share?.revoked_at ? 'denied_revoked' : 'denied_private',
      });
      throw new PublicPassportAccessError(403, 'Share token is invalid, expired, or revoked.');
    }
    shareId = share.id;
    db.prepare('UPDATE passport_shares SET access_count = access_count + 1 WHERE id = ?').run(share.id);
    visibleSections = parseJsonSafe<string[]>(share.sections_visible_json, visibleSections);
  } else if (passport.visibility === 'private') {
    recordPassportAccessLog({
      passportId: passport.id,
      credentialId: credentialIdOrHandle,
      channel: 'credential_verify',
      viewerOrg: options?.viewerOrg,
      viewerIp: options?.viewerIp,
      outcome: 'denied_private',
    });
    throw new PublicPassportAccessError(
      403,
      'This Passport is set to private and cannot be verified without an active share link.',
      'private',
      { credentialId: passport.credential_id, status: 'private' }
    );
  }

  recordPassportAccessLog({
    passportId: passport.id,
    credentialId: credentialIdOrHandle,
    shareId,
    channel: 'credential_verify',
    viewerOrg: options?.viewerOrg,
    viewerIp: options?.viewerIp,
    outcome: 'granted',
  });

  const synced = syncUserPassport(passport.user_id);
  return assembleVerifiedPublicPayload({
    synced,
    visibleSections,
    requestedRoleId: matchedRoleId,
  });
}

export function buildCardAndPdfInputs(params: {
  userId: string;
  baseUrl: string;
  roleId?: string;
  visibleSections?: string[];
  reportMode?: 'official' | 'detailed';
  theme?: 'dark' | 'light';
}): {
  cardInput: CredentialCardRenderInput;
  pdfInput: PassportPdfInput;
  credentialId: string;
  handle: string;
} {
  const bundle = getFullPassportBundle(params.userId, { roleId: params.roleId });
  const visible = params.visibleSections || ALL_PASSPORT_SECTIONS;
  const allowIdentity = visible.includes('identity');
  const allowSkills = visible.includes('skills');
  const allowProjects = visible.includes('projects');
  const allowAssessments = visible.includes('assessments');

  const selectedRp =
    bundle.roleProfiles.find((r) => r.role_id === (params.roleId || bundle.activeRoleId)) ||
    bundle.roleProfiles.find((r) => r.is_primary === 1) ||
    null;

  const credentialId =
    selectedRp?.credential_id || bundle.passport.credential_id || generateCredentialId();
  const verifyUrl = `${params.baseUrl.replace(/\/+$/, '')}/verify/${encodeURIComponent(credentialId)}`;

  const skillsFiltered = allowSkills ? bundle.skills : [];
  const projectsFiltered = allowProjects ? bundle.projects : [];
  const evidenceFiltered = allowAssessments ? bundle.evidence : [];

  const fw = allowSkills ? bundle.activeRoleFramework : null;
  const verifiedSkills = skillsFiltered.filter(
    (s) => s.status === 'independently_verified' || s.status === 'evidence_supported' || s.status === 'assessed'
  );

  const verifiedFrameworkCompetencies = (fw?.competencies || [])
    .filter(
      (c) =>
        (c.status === 'independently_verified' ||
          c.status === 'evidence_supported' ||
          c.status === 'assessed') &&
        c.demonstratedScore !== null
    )
    .map((c) => ({ name: c.skillName, status: c.status, score: c.demonstratedScore }));

  const seenCompNames = new Set(verifiedFrameworkCompetencies.map((c) => c.name.toLowerCase()));
  const extraVerifiedSkills = verifiedSkills
    .filter((s) => !seenCompNames.has(s.skill_name.toLowerCase()))
    .sort((a, b) => (b.confidence_score || 0) - (a.confidence_score || 0))
    .map((s) => ({
      name: s.skill_name,
      status: s.status,
      score: Math.round(s.confidence_score),
    }));

  const cardInput: CredentialCardRenderInput = {
    candidateName: allowIdentity ? bundle.user.name : 'Confidential Candidate',
    roleTitle: selectedRp?.role_title || bundle.passport.target_role,
    specialization: selectedRp?.specialization || bundle.passport.specialization || 'Professional Track',
    headline: allowIdentity ? bundle.passport.headline : 'CareerMentor Verified Candidate',
    credentialId,
    credentialStatus: bundle.passport.credential_status,
    issuedAt: bundle.passport.issued_at || bundle.passport.created_at,
    updatedAt: bundle.passport.updated_at,
    verifyUrl,
    readinessScore: fw?.readinessScore ?? bundle.readiness.overallReadiness ?? null,
    evidenceCoveragePct: fw?.evidenceCoveragePct ?? 0,
    verifiedCount: verifiedSkills.length,
    projectsCount: projectsFiltered.length,
    assessmentsCount: evidenceFiltered.length,
    photoDataUrl: allowIdentity ? bundle.passport.photo_data_url : '',
    topCompetencies: [...verifiedFrameworkCompetencies, ...extraVerifiedSkills].slice(0, 6),
    projectsSummary: projectsFiltered.slice(0, 3).map((p) =>
      `${p.title} (${p.verified_github ? 'GitHub Verified' : 'Project Record'})`
    ),
    assessmentSummary: evidenceFiltered.slice(0, 3).map((e) =>
      `${e.title || e.assessment_type} - ${e.score}/${e.max_score || 100}`
    ),
    theme: params.theme || 'dark',
  };

  const pdfInput: PassportPdfInput = {
    candidateName: cardInput.candidateName,
    headline: cardInput.headline,
    bio: allowIdentity ? bundle.passport.bio : 'Confidential candidate profile.',
    roleTitle: cardInput.roleTitle,
    specialization: cardInput.specialization,
    credentialId,
    credentialStatus: bundle.passport.credential_status,
    versionNo: bundle.passport.version_no || 1,
    issuedAt: cardInput.issuedAt,
    updatedAt: cardInput.updatedAt,
    verifyUrl,
    reportMode: params.reportMode || 'official',
    framework: fw,
    skills: skillsFiltered,
    projects: projectsFiltered,
    evidence: evidenceFiltered,
  };

  return {
    cardInput,
    pdfInput,
    credentialId,
    handle: bundle.passport.handle,
  };
}

export function safeSyncUserPassport(userId: string): void {
  try {
    syncUserPassport(userId);
  } catch (err) {
    console.error('[passportSync] Non-blocking sync failed for user', userId, err);
  }
}
