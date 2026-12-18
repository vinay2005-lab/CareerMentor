import crypto from 'node:crypto';
import express from 'express';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import {
  AiServiceError,
  cleanExtractedResumeText,
  computeResumeKeywordXRay,
  draftWizardBullets,
  parseResumeWithGemini,
  polishResumeBullet,
  sanitizeUntrustedText,
  scoreResumeForRole,
} from '../aiGateway.ts';
import { db } from '../db.ts';
import {
  getJourneyMap,
  logAudit,
  setStageState,
  unlockStageIfLocked,
} from '../gating.ts';
import {
  gateGuard,
  requireAuth,
  sendRouteError,
  validateResumeFileSignature,
} from '../lib/security.ts';
import {
  recomputeUserSkillGaps,
  recordSkillGapSnapshot,
} from '../lib/skills.ts';
import { aiEndpointLimiter } from '../middleware/rateLimit.ts';
import {
  ASSESSMENT_VERSION,
  recordAssessmentExplanation,
  syncCareerIntelligence,
} from '../services/careerIntelligence.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';
import type { CompanyType, ParsedResumeData } from '../types.ts';

export function getLatestResumeBundle(userId: string) {
  const resume = db
    .prepare('SELECT id, current_version_id FROM resumes WHERE user_id = ?')
    .get(userId) as { id: string; current_version_id: string | null } | undefined;

  if (!resume) return null;

  const versions = db
    .prepare(
      `SELECT id, version_no, file_url, raw_text, parsed_json, parse_confidence, source, is_baseline, truthfulness_confirmed, created_at
       FROM resume_versions
       WHERE resume_id = ?
       ORDER BY version_no DESC`
    )
    .all(resume.id) as Array<{
    id: string;
    version_no: number;
    file_url: string | null;
    raw_text: string;
    parsed_json: string;
    parse_confidence: number;
    source: string;
    is_baseline: number;
    truthfulness_confirmed: number;
    created_at: string;
  }>;

  const reportStmt = db.prepare(
    `SELECT id, role_id, score, breakdown_json, passed, created_at
     FROM role_fit_reports
     WHERE version_id = ?
     ORDER BY created_at DESC
     LIMIT 1`
  );
  const issuesStmt = db.prepare(
    `SELECT id, severity, category, item_id, line_excerpt, why_it_matters, message, suggestion, status
     FROM resume_issues
     WHERE report_id = ?`
  );

  const profileCtx = db
    .prepare('SELECT target_role_id, target_job_description, github_verified_json FROM profiles WHERE user_id = ?')
    .get(userId) as
    | { target_role_id: string; target_job_description?: string; github_verified_json?: string }
    | undefined;
  let githubVerifiedCtx: {
    verified: boolean;
    languages: string[];
    matchedSkills: string[];
    repoName: string;
  } | null = null;
  if (profileCtx?.github_verified_json) {
    try {
      githubVerifiedCtx = JSON.parse(profileCtx.github_verified_json);
    } catch {
      githubVerifiedCtx = null;
    }
  }

  const enrichedVersions = versions.map((v) => {
    const report = reportStmt.get(v.id) as
      | {
          id: string;
          role_id: string;
          score: number;
          breakdown_json: string;
          passed: number;
          created_at: string;
        }
      | undefined;

    const issues = report
      ? (issuesStmt.all(report.id) as Array<Record<string, unknown>>)
      : [];

    const parsedData = JSON.parse(v.parsed_json) as ParsedResumeData;
    const parsedBreakdown = report ? JSON.parse(report.breakdown_json) : null;
    const keywordXRay =
      parsedBreakdown?.keyword_xray ??
      (report
        ? computeResumeKeywordXRay({
            parsed: parsedData,
            roleId: report.role_id || profileCtx?.target_role_id || '',
            targetJobDescription: profileCtx?.target_job_description,
            githubVerified: githubVerifiedCtx,
            aiDiagnosticMode: 'hybrid_gemini',
          })
        : null);

    return {
      ...v,
      parsed: parsedData,
      is_baseline: Boolean(v.is_baseline),
      truthfulness_confirmed: Boolean(v.truthfulness_confirmed),
      report: report
        ? {
            id: report.id,
            role_id: report.role_id,
            score: report.score,
            breakdown: parsedBreakdown,
            keyword_xray: keywordXRay,
            passed: Boolean(report.passed),
            created_at: report.created_at,
            issues,
          }
        : null,
    };
  });

  const failedAttempts = (
    db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM role_fit_reports rfr
         JOIN resume_versions rv ON rv.id = rfr.version_id
         WHERE rv.resume_id = ? AND rfr.passed = 0`
      )
      .get(resume.id) as { cnt: number }
  ).cnt;

  return {
    resumeId: resume.id,
    currentVersionId: resume.current_version_id,
    failedAttempts,
    versions: enrichedVersions,
  };
}

async function runAndPersistResumeScore(params: {
  userId: string;
  versionId: string;
  parsed: ParsedResumeData;
  parseConfidence: number;
  itemIds: string[];
}): Promise<void> {
  const profile = db
    .prepare(
      `SELECT p.target_role_id, p.target_company_type, p.target_company_name, p.target_job_title, p.target_job_description, p.github_verified_json, r.name as role_name
       FROM profiles p
       JOIN roles r ON r.id = p.target_role_id
       WHERE p.user_id = ?`
    )
    .get(params.userId) as
    | {
        target_role_id: string;
        target_company_type: CompanyType;
        target_company_name: string;
        target_job_title: string;
        target_job_description: string;
        github_verified_json: string;
        role_name: string;
      }
    | undefined;

  if (!profile) {
    throw new AiServiceError(400, 'Target role not configured in profile.');
  }

  let githubVerified: {
    verified: boolean;
    languages: string[];
    matchedSkills: string[];
    repoName: string;
  } | null = null;
  if (profile.github_verified_json) {
    try {
      githubVerified = JSON.parse(profile.github_verified_json);
    } catch {
      githubVerified = null;
    }
  }

  const scoring = await scoreResumeForRole({
    parsed: params.parsed,
    parseConfidence: params.parseConfidence,
    roleId: profile.target_role_id,
    roleName: profile.role_name,
    companyType: profile.target_company_type,
    targetCompanyName: profile.target_company_name,
    targetJobTitle: profile.target_job_title,
    targetJobDescription: profile.target_job_description,
    githubVerified,
  });

  const reportId = crypto.randomUUID();
  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO role_fit_reports (id, version_id, role_id, score, breakdown_json, passed)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      reportId,
      params.versionId,
      profile.target_role_id,
      scoring.score,
      JSON.stringify(scoring.breakdown),
      scoring.passed ? 1 : 0
    );

    const issueInsert = db.prepare(
      `INSERT INTO resume_issues (id, report_id, severity, category, item_id, line_excerpt, why_it_matters, message, suggestion, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
    );
    for (const iss of scoring.issues) {
      const itemId =
        typeof iss.item_index === 'number' && params.itemIds[iss.item_index]
          ? params.itemIds[iss.item_index]
          : null;
      issueInsert.run(
        crypto.randomUUID(),
        reportId,
        iss.severity,
        iss.category,
        itemId,
        iss.line_excerpt,
        iss.why_it_matters,
        iss.message,
        iss.suggestion
      );
    }

    setStageState(params.userId, 'S4', 'done', true);
    unlockStageIfLocked(params.userId, 'S5');
    logAudit(params.userId, 'score_resume', 'role_fit_reports', reportId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  recordAssessmentExplanation({
    userId: params.userId,
    assessmentType: 'resume',
    referenceId: reportId,
    score: scoring.score,
    maxScore: 100,
    criteria: [
      { name: 'Role Keyword Evidence', score: scoring.breakdown.role_keyword_evidence.score, max: scoring.breakdown.role_keyword_evidence.max, note: scoring.breakdown.role_keyword_evidence.note },
      { name: 'Project Relevance', score: scoring.breakdown.project_relevance.score, max: scoring.breakdown.project_relevance.max, note: scoring.breakdown.project_relevance.note },
      { name: 'Measured Impact', score: scoring.breakdown.measured_impact.score, max: scoring.breakdown.measured_impact.max, note: scoring.breakdown.measured_impact.note },
      { name: 'Structure & ATS', score: scoring.breakdown.structure_ats.score, max: scoring.breakdown.structure_ats.max, note: scoring.breakdown.structure_ats.note },
      { name: 'Skill Currency', score: scoring.breakdown.skill_currency.score, max: scoring.breakdown.skill_currency.max, note: scoring.breakdown.skill_currency.note },
      { name: 'Consistency', score: scoring.breakdown.consistency.score, max: scoring.breakdown.consistency.max, note: scoring.breakdown.consistency.note },
    ],
    supportingEvidence: scoring.keyword_xray.verifiedSkills.slice(0, 6),
    missingEvidence: scoring.keyword_xray.missingSkills.slice(0, 6),
    explanation: `Role-fit score ${scoring.score}/100 for ${profile.role_name}. ${scoring.breakdown.role_keyword_evidence.note}`,
    confidenceLevel: params.parseConfidence >= 0.85 ? 'high' : 'medium',
    modelVersion: scoring.keyword_xray.aiDiagnosticMode ?? 'hybrid_gemini',
    rubricVersion: ASSESSMENT_VERSION,
  });
  syncCareerIntelligence(params.userId);
  safeSyncUserPassport(params.userId);
}

export function createProfileResumeRouter(): express.Router {
  const router = express.Router();

  // --- Consents & Profile (S1/S2) ---
  router.post('/consents', requireAuth, (req, res) => {
    const userId = req.user!.id;
    const { type, granted } = req.body as { type?: string; granted?: boolean };
    if (!type || !['camera', 'audio_storage', 'data_use'].includes(type)) {
      res.status(400).json({ error: 'Invalid consent type.' });
      return;
    }
    const existing = db
      .prepare('SELECT id FROM consents WHERE user_id = ? AND type = ?')
      .get(userId, type) as { id: string } | undefined;

    const now = new Date().toISOString();
    if (existing) {
      db.prepare(
        'UPDATE consents SET granted = ?, granted_at = ?, revoked_at = ? WHERE id = ?'
      ).run(granted ? 1 : 0, granted ? now : null, granted ? null : now, existing.id);
    } else {
      db.prepare(
        'INSERT INTO consents (id, user_id, type, granted, granted_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(crypto.randomUUID(), userId, type, granted ? 1 : 0, granted ? now : null, granted ? null : now);
    }
    logAudit(userId, 'update_consent', 'consents', type);
    const consents = db
      .prepare('SELECT type, granted, granted_at, revoked_at FROM consents WHERE user_id = ?')
      .all(userId);
    res.json({ consents });
  });

  router.put('/profile', requireAuth, gateGuard('S1'), (req, res) => {
    try {
      const userId = req.user!.id;
      const {
        degree,
        branch,
        grad_year,
        college,
        experience_level,
        target_role_id,
        target_company_type,
        target_company_name,
        target_job_title,
        target_job_description,
        github_username,
        github_repo_url,
      } = req.body as {
        degree?: string;
        branch?: string;
        grad_year?: number;
        college?: string;
        experience_level?: string;
        target_role_id?: string;
        target_company_type?: CompanyType;
        target_company_name?: string;
        target_job_title?: string;
        target_job_description?: string;
        github_username?: string;
        github_repo_url?: string;
      };

      if (!degree || !branch || !grad_year || !college || !experience_level || !target_role_id || !target_company_type || !target_company_name?.trim()) {
        res.status(400).json({ error: 'All profile fields, target company name, and target role are required.' });
        return;
      }

      const role = db.prepare('SELECT id, name FROM roles WHERE id = ?').get(target_role_id) as
        | { id: string; name: string }
        | undefined;
      if (!role) {
        res.status(400).json({ error: 'Selected target role does not exist.' });
        return;
      }

      db.prepare(`
        INSERT INTO profiles (user_id, degree, branch, grad_year, college, experience_level, target_role_id, target_company_type, target_company_name, target_job_title, target_job_description, github_username, github_repo_url, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(user_id) DO UPDATE SET
          degree = excluded.degree,
          branch = excluded.branch,
          grad_year = excluded.grad_year,
          college = excluded.college,
          experience_level = excluded.experience_level,
          target_role_id = excluded.target_role_id,
          target_company_type = excluded.target_company_type,
          target_company_name = excluded.target_company_name,
          target_job_title = excluded.target_job_title,
          target_job_description = excluded.target_job_description,
          github_username = excluded.github_username,
          github_repo_url = excluded.github_repo_url,
          updated_at = datetime('now')
      `).run(
        userId,
        degree.trim(),
        branch.trim(),
        Number(grad_year),
        college.trim(),
        experience_level.trim(),
        target_role_id,
        target_company_type,
        target_company_name.trim(),
        (target_job_title || role.name).trim(),
        (target_job_description || '').trim(),
        (github_username || '').trim().replace(/^@/, ''),
        (github_repo_url || '').trim()
      );

      setStageState(userId, 'S2', 'done', true);
      unlockStageIfLocked(userId, 'S3');
      safeSyncUserPassport(userId);
      logAudit(userId, 'save_profile', 'profiles', userId);

      const profile = db
        .prepare(
          `SELECT p.*, r.name as target_role_name, r.category as target_role_category
           FROM profiles p
           JOIN roles r ON r.id = p.target_role_id
           WHERE p.user_id = ?`
        )
        .get(userId);
      res.json({ profile, journey: getJourneyMap(userId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save profile.' });
    }
  });

  // --- GitHub Proof-of-Work Cross-Verification (Stage S3–S5) ---
  router.post('/github/verify', requireAuth, gateGuard('S2'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const { githubUsername, githubRepoUrl } = req.body as {
        githubUsername?: string;
        githubRepoUrl?: string;
      };

      const cleanUser = (githubUsername || '').trim().replace(/^@/, '');
      const cleanUrl = (githubRepoUrl || '').trim();

      let targetOwner = cleanUser;
      let targetRepo = '';

      if (cleanUrl) {
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(cleanUrl);
        } catch {
          res.status(400).json({ error: 'Invalid GitHub repository URL format.' });
          return;
        }
        if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname.toLowerCase() !== 'github.com') {
          res.status(400).json({ error: 'Repository URL must use https://github.com/...' });
          return;
        }
        const parts = parsedUrl.pathname.split('/').filter(Boolean);
        if (parts.length < 2) {
          res.status(400).json({ error: 'GitHub repository URL must include owner and repository name.' });
          return;
        }
        targetOwner = parts[0];
        targetRepo = parts[1].replace(/\.git$/i, '');
      }

      const safeUserRx = /^[a-zA-Z0-9-]{1,39}$/;
      const safeRepoRx = /^[a-zA-Z0-9._-]{1,100}$/;
      if (!targetOwner || !safeUserRx.test(targetOwner)) {
        res.status(400).json({ error: 'Provide a valid GitHub username or https://github.com/owner/repo URL.' });
        return;
      }
      if (targetRepo && !safeRepoRx.test(targetRepo)) {
        res.status(400).json({ error: 'Invalid repository name in GitHub URL.' });
        return;
      }

      const ghHeaders: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'CareerMentor-ProofOfWork/1.0',
      };
      if (process.env.GITHUB_TOKEN?.trim()) {
        ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
      }

      const fetchWithTimeout = async (url: string) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          return await fetch(url, { headers: ghHeaders, signal: controller.signal });
        } finally {
          clearTimeout(timer);
        }
      };

      const reposRes = await fetchWithTimeout(
        `https://api.github.com/users/${encodeURIComponent(targetOwner)}/repos?sort=updated&per_page=10`
      );
      if (!reposRes.ok) {
        const statusMsg =
          reposRes.status === 404
            ? `GitHub user "${targetOwner}" was not found.`
            : `GitHub API returned HTTP ${reposRes.status}. Try again shortly.`;
        res.status(400).json({ error: statusMsg });
        return;
      }

      const userRepos = (await reposRes.json()) as Array<{
        name: string;
        full_name: string;
        fork: boolean;
        size: number;
        stargazers_count: number;
        language: string | null;
        description: string | null;
        updated_at: string;
        html_url: string;
      }>;

      const selectedRepo = targetRepo
        ? userRepos.find((r) => r.name.toLowerCase() === targetRepo.toLowerCase())
        : userRepos.find((r) => !r.fork && r.size > 0) ?? userRepos[0];

      let repoDetails = selectedRepo;
      if (targetRepo && !repoDetails) {
        const directRes = await fetchWithTimeout(
          `https://api.github.com/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}`
        );
        if (!directRes.ok) {
          res.status(400).json({ error: `Repository "${targetOwner}/${targetRepo}" was not found or is private.` });
          return;
        }
        repoDetails = (await directRes.json()) as NonNullable<typeof selectedRepo>;
      }

      if (!repoDetails) {
        res.status(400).json({ error: `No public repositories found for GitHub user "${targetOwner}".` });
        return;
      }

      const [langRes, commitsRes] = await Promise.all([
        fetchWithTimeout(`https://api.github.com/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(repoDetails.name)}/languages`),
        fetchWithTimeout(`https://api.github.com/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(repoDetails.name)}/commits?per_page=10`),
      ]);

      const langBytes = langRes.ok ? ((await langRes.json()) as Record<string, number>) : {};
      const commits = commitsRes.ok ? ((await commitsRes.json()) as Array<{ sha: string }>) : [];

      const totalBytes = Object.values(langBytes).reduce((a, b) => a + b, 0) || 1;
      const detectedLanguages = Object.entries(langBytes)
        .sort((a, b) => b[1] - a[1])
        .map(([lang, bytes]) => ({
          language: lang,
          pct: Math.round((bytes / totalBytes) * 100),
        }));
      if (detectedLanguages.length === 0 && repoDetails.language) {
        detectedLanguages.push({ language: repoDetails.language, pct: 100 });
      }

      const allLanguageNames = Array.from(
        new Set([
          ...detectedLanguages.map((d) => d.language),
          ...userRepos.filter((r) => !r.fork && r.language).map((r) => String(r.language)),
        ])
      );

      const resumeRow = db
        .prepare('SELECT current_version_id FROM resumes WHERE user_id = ?')
        .get(userId) as { current_version_id: string | null } | undefined;
      let resumeSkillTokens: string[] = [];
      if (resumeRow?.current_version_id) {
        const ver = db
          .prepare('SELECT parsed_json FROM resume_versions WHERE id = ?')
          .get(resumeRow.current_version_id) as { parsed_json: string } | undefined;
        if (ver) {
          const parsed = JSON.parse(ver.parsed_json) as ParsedResumeData;
          resumeSkillTokens = [
            ...parsed.skills_listed,
            ...parsed.items.flatMap((it) => it.skills),
          ].map((s) => s.toLowerCase());
        }
      }

      const matchedSkills = allLanguageNames.filter((lang) => {
        const low = lang.toLowerCase();
        return (
          resumeSkillTokens.some((r) => r === low || r.includes(low) || low.includes(r)) ||
          (low === 'typescript' && resumeSkillTokens.includes('javascript')) ||
          (low === 'jupyter notebook' && resumeSkillTokens.includes('python'))
        );
      });

      const isOriginalCode = !repoDetails.fork && repoDetails.size > 0 && commits.length >= 1;
      const verificationPayload = {
        verified: isOriginalCode && (detectedLanguages.length > 0 || commits.length >= 1),
        checkedAt: new Date().toISOString(),
        username: targetOwner,
        repoName: repoDetails.full_name,
        repoUrl: repoDetails.html_url,
        isFork: Boolean(repoDetails.fork),
        recentCommitsSampled: commits.length,
        publicReposCount: userRepos.length,
        sizeKb: repoDetails.size,
        languagesBreakdown: detectedLanguages,
        languages: allLanguageNames,
        matchedSkills,
        badgeLabel: isOriginalCode ? 'Verified Proof-of-Work' : 'Fork / Minimal History Warning',
      };

      db.prepare(
        `UPDATE profiles
         SET github_username = ?, github_repo_url = ?, github_verified_json = ?, updated_at = datetime('now')
         WHERE user_id = ?`
      ).run(targetOwner, repoDetails.html_url, JSON.stringify(verificationPayload), userId);

      recomputeUserSkillGaps(userId);
      syncCareerIntelligence(userId);
      safeSyncUserPassport(userId);
      logAudit(userId, 'verify_github_pow', 'profiles', targetOwner);

      res.json({
        verification: verificationPayload,
        profile: db
          .prepare(
            `SELECT p.*, r.name as target_role_name, r.category as target_role_category
             FROM profiles p JOIN roles r ON r.id = p.target_role_id WHERE p.user_id = ?`
          )
          .get(userId),
      });
    } catch (err) {
      sendRouteError(res, err, 'GitHub proof-of-work check failed.');
    }
  });

  // --- Journey ---
  router.get('/journey', requireAuth, (req, res) => {
    const userId = req.user!.id;
    const journey = getJourneyMap(userId);
    const resumeBundle = getLatestResumeBundle(userId);
    res.json({ journey, resumeBundle });
  });

  // --- Resume Upload, Parse, Edit & Scoring (S3, S4, S5) ---
  router.post('/resumes', requireAuth, aiEndpointLimiter, gateGuard('S2'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const { rawText, fileName, fileBase64, mimeType, autoScore } = req.body as {
        rawText?: string;
        fileName?: string;
        fileBase64?: string;
        mimeType?: string;
        autoScore?: boolean;
      };

      let textToParse = rawText ?? '';
      let pdfBase64ForModel: string | undefined;
      let pdfMimeForModel: string | undefined;

      if (fileBase64 && mimeType) {
        const buf = Buffer.from(fileBase64, 'base64');
        if (buf.byteLength > 5 * 1024 * 1024) {
          res.status(400).json({ error: 'Resume file exceeds the 5 MB limit.' });
          return;
        }
        const sigCheck = validateResumeFileSignature(buf, mimeType, fileName);
        if (sigCheck.error) {
          res.status(400).json({ error: sigCheck.error });
          return;
        }
        if (sigCheck.kind === 'docx') {
          const result = await mammoth.extractRawText({ buffer: buf });
          textToParse = result.value;
        } else if (sigCheck.kind === 'pdf') {
          let extractedPdfText = '';
          try {
            const parser = new PDFParse({ data: buf });
            const pdfResult = await parser.getText();
            extractedPdfText = cleanExtractedResumeText(pdfResult.text || '');
            await parser.destroy().catch(() => {});
          } catch {
            extractedPdfText = '';
          }
          if (extractedPdfText.length >= 80) {
            textToParse = extractedPdfText;
          } else {
            pdfBase64ForModel = fileBase64;
            pdfMimeForModel = 'application/pdf';
          }
        } else {
          textToParse = buf.toString('utf8');
        }
      }

      if (!textToParse.trim() && !pdfBase64ForModel) {
        res.status(400).json({ error: 'Provide resume text or upload a PDF, DOCX, or TXT file.' });
        return;
      }

      const { parsed, extractedText, parseConfidence, injectionDetected } =
        await parseResumeWithGemini({
          rawText: textToParse || undefined,
          fileBase64: pdfBase64ForModel,
          mimeType: pdfMimeForModel,
        });

      const resumeRow = db
        .prepare('SELECT id FROM resumes WHERE user_id = ?')
        .get(userId) as { id: string } | undefined;

      const resumeId = resumeRow?.id ?? crypto.randomUUID();
      if (!resumeRow) {
        db.prepare('INSERT INTO resumes (id, user_id) VALUES (?, ?)').run(resumeId, userId);
      }

      const lastVer = db
        .prepare('SELECT COALESCE(MAX(version_no), 0) as max_ver FROM resume_versions WHERE resume_id = ?')
        .get(resumeId) as { max_ver: number };
      const nextVer = lastVer.max_ver + 1;
      const versionId = crypto.randomUUID();
      const insertedItemIds: string[] = [];

      db.exec('BEGIN');
      try {
        db.prepare(
          `INSERT INTO resume_versions (id, resume_id, version_no, file_url, raw_text, parsed_json, parse_confidence, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'upload')`
        ).run(
          versionId,
          resumeId,
          nextVer,
          fileName ? `uploaded://${fileName}` : null,
          extractedText,
          JSON.stringify(parsed),
          parseConfidence
        );

        const itemInsert = db.prepare(
          `INSERT INTO resume_items (id, version_id, type, title, org_or_context, date_range, text, skills_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const item of parsed.items) {
          const itemId = crypto.randomUUID();
          insertedItemIds.push(itemId);
          itemInsert.run(
            itemId,
            versionId,
            item.type,
            item.title,
            item.org_or_context,
            item.date_range,
            item.text,
            JSON.stringify(item.skills)
          );
        }

        db.prepare("UPDATE resumes SET current_version_id = ?, updated_at = datetime('now') WHERE id = ?").run(
          versionId,
          resumeId
        );

        if (parseConfidence >= 0.8) {
          setStageState(userId, 'S3', 'done', true);
          unlockStageIfLocked(userId, 'S4');
        } else {
          setStageState(userId, 'S3', 'in_progress', false);
        }

        logAudit(userId, 'upload_parse_resume', 'resume_versions', versionId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      let autoScoreWarning: string | null = null;
      if (parseConfidence >= 0.8 && autoScore !== false) {
        try {
          await runAndPersistResumeScore({
            userId,
            versionId,
            parsed,
            parseConfidence,
            itemIds: insertedItemIds,
          });
        } catch (scoreErr) {
          autoScoreWarning =
            scoreErr instanceof Error ? scoreErr.message : 'Automatic scoring paused; click Run Role-Fit Score.';
        }
      } else {
        safeSyncUserPassport(userId);
      }

      res.status(201).json({
        resumeBundle: getLatestResumeBundle(userId),
        journey: getJourneyMap(userId),
        injectionDetected,
        autoScoreWarning,
      });
    } catch (err) {
      sendRouteError(res, err, 'Resume parsing failed.');
    }
  });

  router.post('/resumes/:id/verify-parse', requireAuth, gateGuard('S2'), (req, res) => {
    const userId = req.user!.id;
    const resumeId = req.params.id;
    const resume = db
      .prepare('SELECT id, current_version_id FROM resumes WHERE id = ? AND user_id = ?')
      .get(resumeId, userId) as { id: string; current_version_id: string | null } | undefined;

    if (!resume || !resume.current_version_id) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }

    const { parsed } = req.body as { parsed?: ParsedResumeData };
    if (parsed) {
      const safeParsed: ParsedResumeData = {
        ...parsed,
        contact: {
          name: sanitizeUntrustedText(parsed.contact?.name ?? '').cleanedText,
          email: sanitizeUntrustedText(parsed.contact?.email ?? '').cleanedText,
          phone: sanitizeUntrustedText(parsed.contact?.phone ?? '').cleanedText,
          location: sanitizeUntrustedText(parsed.contact?.location ?? '').cleanedText,
          links: parsed.contact?.links ?? [],
        },
        items: (parsed.items ?? []).map((it) => ({
          ...it,
          title: sanitizeUntrustedText(it.title).cleanedText,
          text: sanitizeUntrustedText(it.text).cleanedText,
        })),
        unreadable_sections: [],
      };
      db.prepare(
        'UPDATE resume_versions SET parsed_json = ?, parse_confidence = 1.0 WHERE id = ?'
      ).run(JSON.stringify(safeParsed), resume.current_version_id);

      db.prepare('DELETE FROM resume_items WHERE version_id = ?').run(resume.current_version_id);
      const itemInsert = db.prepare(
        `INSERT INTO resume_items (id, version_id, type, title, org_or_context, date_range, text, skills_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const it of safeParsed.items) {
        itemInsert.run(
          crypto.randomUUID(),
          resume.current_version_id,
          it.type,
          it.title,
          it.org_or_context ?? '',
          it.date_range ?? '',
          it.text,
          JSON.stringify(it.skills ?? [])
        );
      }
    }

    setStageState(userId, 'S3', 'done', true);
    unlockStageIfLocked(userId, 'S4');
    safeSyncUserPassport(userId);
    res.json({ resumeBundle: getLatestResumeBundle(userId), journey: getJourneyMap(userId) });
  });

  router.get('/resumes/:id/versions', requireAuth, (req, res) => {
    const userId = req.user!.id;
    const resume = db
      .prepare('SELECT id FROM resumes WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId);
    if (!resume) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    res.json({ resumeBundle: getLatestResumeBundle(userId) });
  });

  router.put('/resumes/:id/edit', requireAuth, gateGuard('S3'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const resumeId = req.params.id;
      const { parsed, source, truthfulnessConfirmed, autoScore, changeSummary } = req.body as {
        parsed?: ParsedResumeData;
        source?: 'editor' | 'wizard';
        truthfulnessConfirmed?: boolean;
        autoScore?: boolean;
        changeSummary?: string;
      };

      const resume = db
        .prepare('SELECT id, current_version_id FROM resumes WHERE id = ? AND user_id = ?')
        .get(resumeId, userId) as { id: string; current_version_id: string | null } | undefined;

      if (!resume) {
        res.status(404).json({ error: 'Resume not found.' });
        return;
      }
      if (!parsed) {
        res.status(400).json({ error: 'Structured resume payload is required.' });
        return;
      }

      const safeParsed: ParsedResumeData = {
        contact: {
          name: sanitizeUntrustedText(parsed.contact?.name ?? '').cleanedText,
          email: sanitizeUntrustedText(parsed.contact?.email ?? '').cleanedText,
          phone: sanitizeUntrustedText(parsed.contact?.phone ?? '').cleanedText,
          location: sanitizeUntrustedText(parsed.contact?.location ?? '').cleanedText,
          links: Array.isArray(parsed.contact?.links) ? parsed.contact.links : [],
        },
        summary: sanitizeUntrustedText(parsed.summary ?? '').cleanedText,
        skills_listed: Array.isArray(parsed.skills_listed) ? parsed.skills_listed : [],
        items: (Array.isArray(parsed.items) ? parsed.items : []).map((it) => ({
          type: it.type,
          title: sanitizeUntrustedText(it.title ?? '').cleanedText,
          org_or_context: sanitizeUntrustedText(it.org_or_context ?? '').cleanedText,
          date_range: sanitizeUntrustedText(it.date_range ?? '').cleanedText,
          text: sanitizeUntrustedText(it.text ?? '').cleanedText,
          skills: Array.isArray(it.skills) ? it.skills : [],
          field_confidence: 1.0,
        })),
        unreadable_sections: [],
      };

      const rawText = [
        `${safeParsed.contact.name} | ${safeParsed.contact.email} | ${safeParsed.contact.phone}`,
        `Skills: ${safeParsed.skills_listed.join(', ')}`,
        ...safeParsed.items.map((it) => `[${it.type}] ${it.title} (${it.date_range}): ${it.text}`),
      ].join('\n');

      const lastVer = db
        .prepare('SELECT COALESCE(MAX(version_no), 0) as max_ver FROM resume_versions WHERE resume_id = ?')
        .get(resumeId) as { max_ver: number };
      const nextVer = lastVer.max_ver + 1;
      const newVersionId = crypto.randomUUID();
      const insertedItemIds: string[] = [];

      db.exec('BEGIN');
      try {
        db.prepare(
          `INSERT INTO resume_versions (id, resume_id, version_no, raw_text, parsed_json, parse_confidence, source, truthfulness_confirmed, change_summary)
           VALUES (?, ?, ?, ?, ?, 1.0, ?, ?, ?)`
        ).run(
          newVersionId,
          resumeId,
          nextVer,
          rawText,
          JSON.stringify(safeParsed),
          source === 'wizard' ? 'wizard' : 'editor',
          truthfulnessConfirmed ? 1 : 0,
          sanitizeUntrustedText((changeSummary || '').slice(0, 240)).cleanedText
        );

        const itemInsert = db.prepare(
          `INSERT INTO resume_items (id, version_id, type, title, org_or_context, date_range, text, skills_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const it of safeParsed.items) {
          const itemId = crypto.randomUUID();
          insertedItemIds.push(itemId);
          itemInsert.run(
            itemId,
            newVersionId,
            it.type,
            it.title,
            it.org_or_context,
            it.date_range,
            it.text,
            JSON.stringify(it.skills)
          );
        }

        db.prepare("UPDATE resumes SET current_version_id = ?, updated_at = datetime('now') WHERE id = ?").run(
          newVersionId,
          resumeId
        );
        logAudit(userId, 'create_resume_version', 'resume_versions', newVersionId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      if (autoScore) {
        await runAndPersistResumeScore({
          userId,
          versionId: newVersionId,
          parsed: safeParsed,
          parseConfidence: 1.0,
          itemIds: insertedItemIds,
        });
      } else {
        syncCareerIntelligence(userId);
        safeSyncUserPassport(userId);
      }

      res.json({ resumeBundle: getLatestResumeBundle(userId), journey: getJourneyMap(userId) });
    } catch (err) {
      sendRouteError(res, err, 'Failed to save resume version.');
    }
  });

  router.post('/resumes/:id/score', requireAuth, aiEndpointLimiter, gateGuard('S3'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const resumeId = req.params.id;
      const resume = db
        .prepare('SELECT id, current_version_id FROM resumes WHERE id = ? AND user_id = ?')
        .get(resumeId, userId) as { id: string; current_version_id: string | null } | undefined;

      if (!resume || !resume.current_version_id) {
        res.status(404).json({ error: 'Resume version not found.' });
        return;
      }

      const version = db
        .prepare('SELECT id, parsed_json, parse_confidence FROM resume_versions WHERE id = ?')
        .get(resume.current_version_id) as {
        id: string;
        parsed_json: string;
        parse_confidence: number;
      };

      const parsed = JSON.parse(version.parsed_json) as ParsedResumeData;
      const itemRows = db
        .prepare('SELECT id FROM resume_items WHERE version_id = ?')
        .all(version.id) as Array<{ id: string }>;

      await runAndPersistResumeScore({
        userId,
        versionId: version.id,
        parsed,
        parseConfidence: version.parse_confidence,
        itemIds: itemRows.map((r) => r.id),
      });

      res.json({ resumeBundle: getLatestResumeBundle(userId), journey: getJourneyMap(userId) });
    } catch (err) {
      sendRouteError(res, err, 'Role-fit scoring failed.');
    }
  });

  router.post('/resumes/:id/polish-item', requireAuth, aiEndpointLimiter, gateGuard('S3'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const resume = db
        .prepare('SELECT id FROM resumes WHERE id = ? AND user_id = ?')
        .get(req.params.id, userId);
      if (!resume) {
        res.status(404).json({ error: 'Resume not found.' });
        return;
      }

      const { itemType, title, text, skills } = req.body as {
        itemType?: string;
        title?: string;
        text?: string;
        skills?: string[];
      };

      if (!title?.trim() || !text?.trim()) {
        res.status(400).json({ error: 'Item title and description are required to polish a bullet.' });
        return;
      }

      const profile = db
        .prepare(
          `SELECT p.target_company_name, p.target_job_title, p.target_job_description, r.name as role_name
           FROM profiles p
           JOIN roles r ON r.id = p.target_role_id
           WHERE p.user_id = ?`
        )
        .get(userId) as
        | {
            target_company_name?: string;
            target_job_title?: string;
            target_job_description?: string;
            role_name: string;
          }
        | undefined;

      const polished = await polishResumeBullet({
        roleName: profile?.role_name ?? 'Target Role',
        targetCompanyName: profile?.target_company_name,
        targetJobTitle: profile?.target_job_title,
        targetJobDescription: profile?.target_job_description,
        itemType: itemType || 'project',
        title,
        text,
        skills: Array.isArray(skills) ? skills : [],
      });

      res.json({ polished });
    } catch (err) {
      sendRouteError(res, err, 'Bullet polish failed.');
    }
  });

  router.post('/resumes/:id/wizard-draft', requireAuth, aiEndpointLimiter, gateGuard('S4'), async (req, res) => {
    try {
      const userId = req.user!.id;
      const resume = db
        .prepare('SELECT id FROM resumes WHERE id = ? AND user_id = ?')
        .get(req.params.id, userId);
      if (!resume) {
        res.status(404).json({ error: 'Resume not found.' });
        return;
      }

      const { projectTitle, problemSolved, whatBuilt, toolsUsed, measuredResult } = req.body as {
        projectTitle?: string;
        problemSolved?: string;
        whatBuilt?: string;
        toolsUsed?: string;
        measuredResult?: string;
      };

      if (!projectTitle || !problemSolved || !whatBuilt || !measuredResult) {
        res.status(400).json({ error: 'Answer all guided wizard prompts to draft a grounded bullet.' });
        return;
      }

      const profile = db
        .prepare(
          'SELECT r.name as role_name FROM profiles p JOIN roles r ON r.id = p.target_role_id WHERE p.user_id = ?'
        )
        .get(userId) as { role_name: string } | undefined;

      const draft = await draftWizardBullets({
        roleName: profile?.role_name ?? 'Target Role',
        projectTitle,
        problemSolved,
        whatBuilt,
        toolsUsed: toolsUsed ?? '',
        measuredResult,
      });

      res.json({ draft });
    } catch (err) {
      sendRouteError(res, err, 'Guided wizard draft failed.');
    }
  });

  router.post('/gate/resume/check', requireAuth, gateGuard('S4'), (req, res) => {
    const userId = req.user!.id;
    const { truthfulnessConfirmed } = req.body as { truthfulnessConfirmed?: boolean };

    const resume = db
      .prepare('SELECT id, current_version_id FROM resumes WHERE user_id = ?')
      .get(userId) as { id: string; current_version_id: string | null } | undefined;

    if (!resume || !resume.current_version_id) {
      res.status(400).json({ error: 'No resume version found.' });
      return;
    }

    const report = db
      .prepare(
        'SELECT id, score, passed FROM role_fit_reports WHERE version_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(resume.current_version_id) as
      | { id: string; score: number; passed: number }
      | undefined;

    if (!report) {
      res.status(400).json({ error: 'Please score your current resume version first.' });
      return;
    }

    const openBlockers = db
      .prepare(
        "SELECT id, category, message, suggestion FROM resume_issues WHERE report_id = ? AND severity = 'blocker' AND status = 'open'"
      )
      .all(report.id) as Array<{ id: string; category: string; message: string; suggestion: string }>;

    const passed = report.score >= 70 && openBlockers.length === 0 && Boolean(truthfulnessConfirmed);

    if (!truthfulnessConfirmed) {
      res.status(400).json({
        passed: false,
        score: report.score,
        openBlockers,
        error: 'Confirm the truthfulness attestation checkbox before unlocking Stage S6.',
      });
      return;
    }

    if (!passed) {
      res.json({
        passed: false,
        score: report.score,
        openBlockers,
        message: `Gate remains locked. Need score >= 70 (current: ${report.score}) and 0 open blockers (current: ${openBlockers.length}).`,
      });
      return;
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE resume_versions SET is_baseline = 0 WHERE resume_id = ?').run(resume.id);
      db.prepare(
        'UPDATE resume_versions SET is_baseline = 1, truthfulness_confirmed = 1 WHERE id = ?'
      ).run(resume.current_version_id);

      setStageState(userId, 'S5', 'done', true);
      unlockStageIfLocked(userId, 'S6');
      recomputeUserSkillGaps(userId);
      recordSkillGapSnapshot(userId, 'Baseline', null, null);
      logAudit(userId, 'pass_resume_gate', 'resume_versions', resume.current_version_id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    safeSyncUserPassport(userId);
    res.json({
      passed: true,
      score: report.score,
      openBlockers: [],
      journey: getJourneyMap(userId),
      resumeBundle: getLatestResumeBundle(userId),
    });
  });

  return router;
}
