import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { getJourneyMap, initJourneyForUser, logAudit } from '../gating.ts';
import {
  clearSessionCookie,
  createSessionToken,
  extractRequestToken,
  hashPassword,
  requireAuth,
  sendRouteError,
  setSessionCookie,
  validatePasswordStrength,
  verifyPassword,
  type UserRole,
} from '../lib/security.ts';
import { authLimiter } from '../middleware/rateLimit.ts';

const SignupSchema = z.object({
  email: z.string().trim().email('Valid email address is required.').max(254),
  name: z.string().trim().min(2, 'Full name is required (min 2 chars).').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters long.').max(128),
  consents: z.object({
    data_use: z.literal(true, {
      message: 'Required data processing consent must be accepted to continue.',
    }),
    camera: z.boolean().optional(),
    audio_storage: z.boolean().optional(),
  }),
});

const LoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

const ForgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
});

const ResetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Valid reset token is required.'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters long.').max(128),
});

const ClaimStaffSchema = z.object({
  role: z.enum(['mentor', 'placement_officer', 'institution_admin']),
  passcode: z.string().optional(),
});

export function createAuthRouter(
  getLatestResumeBundle: (userId: string) => unknown
): express.Router {
  const router = express.Router();

  router.post('/auth/signup', authLimiter, (req, res) => {
    try {
      const parsed = SignupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup input.' });
        return;
      }

      const { email, name, password, consents } = parsed.data;
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        res.status(400).json({ error: strength.message });
        return;
      }

      const normalizedEmail = email.toLowerCase();
      const existing = db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(normalizedEmail) as { id: string } | undefined;

      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
        return;
      }

      const userId = crypto.randomUUID();
      const passwordHash = hashPassword(password);

      db.exec('BEGIN');
      try {
        db.prepare(
          "INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, 'candidate')"
        ).run(userId, normalizedEmail, name, passwordHash);

        const consentInsert = db.prepare(
          'INSERT INTO consents (id, user_id, type, granted, granted_at) VALUES (?, ?, ?, ?, ?)'
        );
        const now = new Date().toISOString();
        consentInsert.run(crypto.randomUUID(), userId, 'data_use', 1, now);
        consentInsert.run(
          crypto.randomUUID(),
          userId,
          'camera',
          consents.camera ? 1 : 0,
          consents.camera ? now : null
        );
        consentInsert.run(
          crypto.randomUUID(),
          userId,
          'audio_storage',
          consents.audio_storage ? 1 : 0,
          consents.audio_storage ? now : null
        );

        initJourneyForUser(userId);
        logAudit(userId, 'signup', 'users', userId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const token = createSessionToken(userId);
      setSessionCookie(req, res, token);
      res.status(201).json({
        token,
        user: {
          id: userId,
          email: normalizedEmail,
          name,
          role: 'candidate' as UserRole,
          institution_id: null,
        },
      });
    } catch (err) {
      sendRouteError(res, err, 'Signup failed.');
    }
  });

  router.post('/auth/login', authLimiter, (req, res) => {
    try {
      const parsed = LoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Email and password are required.' });
        return;
      }

      const normalizedEmail = parsed.data.email.toLowerCase();
      const user = db
        .prepare(
          `SELECT id, email, name, password_hash, role, institution_id, failed_login_attempts, locked_until
           FROM users WHERE email = ? AND deleted_at IS NULL`
        )
        .get(normalizedEmail) as
        | {
            id: string;
            email: string;
            name: string;
            password_hash: string;
            role: UserRole;
            institution_id: string | null;
            failed_login_attempts: number;
            locked_until: string | null;
          }
        | undefined;

      if (user?.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        res.status(423).json({
          error: 'Account temporarily locked due to repeated failed sign-in attempts. Try again in 15 minutes or reset your password.',
        });
        return;
      }

      if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
        if (user) {
          const nextFailures = (user.failed_login_attempts || 0) + 1;
          const lockUntil =
            nextFailures >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
          db.prepare(
            'UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?'
          ).run(nextFailures, lockUntil, user.id);
          if (lockUntil) {
            logAudit(user.id, 'account_locked', 'users', user.id);
          }
        }
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      db.prepare(
        'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?'
      ).run(user.id);

      const token = createSessionToken(user.id);
      setSessionCookie(req, res, token);
      logAudit(user.id, 'login', 'users', user.id);
      res.json({
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role || 'candidate',
          institution_id: user.institution_id ?? null,
        },
      });
    } catch (err) {
      sendRouteError(res, err, 'Login failed.');
    }
  });

  router.post('/auth/forgot-password', authLimiter, (req, res) => {
    try {
      const parsed = ForgotPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      const user = db
        .prepare('SELECT id FROM users WHERE email = ? AND deleted_at IS NULL')
        .get(parsed.data.email.toLowerCase()) as { id: string } | undefined;

      let issuedResetToken: string | undefined;
      if (user) {
        const rawToken = crypto.randomBytes(24).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        db.prepare(
          'INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)'
        ).run(tokenHash, user.id, expiresAt);
        logAudit(user.id, 'password_reset_requested', 'users', user.id);
        if (process.env.NODE_ENV === 'test') {
          issuedResetToken = rawToken;
        }
      }

      res.json({
        ok: true,
        message: 'If an active account matches that email, password reset instructions have been generated.',
        ...(issuedResetToken ? { testResetToken: issuedResetToken } : {}),
      });
    } catch (err) {
      sendRouteError(res, err, 'Unable to initiate password reset.');
    }
  });

  router.post('/auth/reset-password', authLimiter, (req, res) => {
    try {
      const parsed = ResetPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
        return;
      }

      const strength = validatePasswordStrength(parsed.data.newPassword);
      if (!strength.valid) {
        res.status(400).json({ error: strength.message });
        return;
      }

      const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
      const row = db
        .prepare(
          'SELECT user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?'
        )
        .get(tokenHash) as { user_id: string; expires_at: string; used_at: string | null } | undefined;

      if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
        res.status(400).json({ error: 'Reset token is invalid or expired.' });
        return;
      }

      const newHash = hashPassword(parsed.data.newPassword);
      db.exec('BEGIN');
      try {
        db.prepare(
          "UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?"
        ).run(newHash, row.user_id);
        db.prepare("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE token_hash = ?").run(
          tokenHash
        );
        db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(row.user_id);
        logAudit(row.user_id, 'password_reset_completed', 'users', row.user_id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
    } catch (err) {
      sendRouteError(res, err, 'Failed to reset password.');
    }
  });

  router.get('/auth/staff-status', (_req, res) => {
    const adminPasscodeConfigured = Boolean(process.env.ADMIN_CLAIM_CODE?.trim());
    const staffCountRow = db
      .prepare(
        "SELECT COUNT(*) as cnt FROM users WHERE role IN ('placement_officer','institution_admin','super_admin') AND deleted_at IS NULL"
      )
      .get() as { cnt: number };
    res.json({
      staffConfigured: staffCountRow.cnt > 0 || adminPasscodeConfigured,
      firstRunClaimAvailable: !adminPasscodeConfigured && staffCountRow.cnt === 0,
      passcodeRequired: adminPasscodeConfigured,
    });
  });

  router.post('/auth/claim-staff', requireAuth, (req, res) => {
    try {
      const parsed = ClaimStaffSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select a valid institutional role.' });
        return;
      }

      const envCode = process.env.ADMIN_CLAIM_CODE?.trim() || '';
      const staffCountRow = db
        .prepare(
          "SELECT COUNT(*) as cnt FROM users WHERE role IN ('placement_officer','institution_admin','super_admin') AND deleted_at IS NULL"
        )
        .get() as { cnt: number };

      if (envCode) {
        const provided = (parsed.data.passcode || '').trim();
        const a = Buffer.from(provided);
        const b = Buffer.from(envCode);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          res.status(403).json({ error: 'Invalid institutional access passcode.' });
          return;
        }
      } else if (staffCountRow.cnt > 0) {
        res.status(403).json({
          error: 'An institutional administrator already exists. Contact an existing admin or configure ADMIN_CLAIM_CODE.',
        });
        return;
      }

      db.prepare("UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?").run(
        parsed.data.role,
        req.user!.id
      );
      logAudit(req.user!.id, 'claim_staff_role', 'users', parsed.data.role);

      res.json({
        ok: true,
        user: {
          ...req.user!,
          role: parsed.data.role,
        },
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to verify institutional role.');
    }
  });

  router.post('/auth/logout', requireAuth, (req, res) => {
    const { token } = extractRequestToken(req);
    if (token) {
      db.prepare('DELETE FROM user_sessions WHERE token = ?').run(token);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    const userId = req.user!.id;
    const profile = db
      .prepare(
        `SELECT p.*, r.name as target_role_name, r.category as target_role_category
         FROM profiles p
         LEFT JOIN roles r ON r.id = p.target_role_id
         WHERE p.user_id = ?`
      )
      .get(userId);
    const consents = db
      .prepare('SELECT type, granted, granted_at, revoked_at FROM consents WHERE user_id = ?')
      .all(userId);
    const journey = getJourneyMap(userId);
    const resumeBundle = getLatestResumeBundle(userId);
    res.json({
      user: req.user,
      profile: profile ?? null,
      consents,
      journey,
      resumeBundle,
    });
  });

  // --- DPDP / GDPR Data Portability Export ---
  router.get('/account/export', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const userRow = db
        .prepare('SELECT id, email, name, role, institution_id, locale, created_at FROM users WHERE id = ?')
        .get(userId);
      const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId);
      const consents = db.prepare('SELECT * FROM consents WHERE user_id = ?').all(userId);
      const journey = getJourneyMap(userId);
      const resumeBundle = getLatestResumeBundle(userId);
      const skillGaps = db.prepare('SELECT * FROM user_skill_gaps WHERE user_id = ?').all(userId);
      const sessions = db.prepare('SELECT * FROM interview_sessions WHERE user_id = ?').all(userId);
      const turns = db
        .prepare(
          `SELECT t.id, t.seq, t.question, t.transcript, t.duration_ms, ts.correctness, ts.depth, ts.structure, ts.specificity, ts.communication, ts.composure, ts.feedback, ts.sandbox_mode, ts.sandbox_passed, ts.sandbox_total
           FROM turns t
           JOIN interview_rounds ir ON ir.id = t.round_id
           JOIN interview_sessions iss ON iss.id = ir.session_id
           LEFT JOIN turn_scores ts ON ts.turn_id = t.id
           WHERE iss.user_id = ?`
        )
        .all(userId);
      const plans = db.prepare('SELECT * FROM improvement_plans WHERE user_id = ?').all(userId);
      const competencyRecords = db
        .prepare('SELECT * FROM competency_records WHERE user_id = ?')
        .all(userId);
      const codingSubmissions = db
        .prepare('SELECT * FROM coding_submissions WHERE user_id = ?')
        .all(userId);
      const careerRoadmaps = db
        .prepare('SELECT * FROM career_roadmaps WHERE user_id = ?')
        .all(userId);
      const roadmapActivities = db
        .prepare('SELECT * FROM roadmap_activities WHERE user_id = ?')
        .all(userId);
      const jobIntelligenceProfile = db
        .prepare('SELECT * FROM job_intelligence_profiles WHERE user_id = ?')
        .get(userId);
      const assessmentExplanations = db
        .prepare('SELECT * FROM assessment_explanations WHERE user_id = ?')
        .all(userId);
      const disputes = db
        .prepare('SELECT * FROM assessment_disputes WHERE user_id = ?')
        .all(userId);
      const notifications = db
        .prepare('SELECT id, category, title, body, action_url, is_read, created_at FROM notifications WHERE user_id = ?')
        .all(userId);
      const passportRow = db.prepare('SELECT * FROM passports WHERE user_id = ?').get(userId) as
        | { id: string }
        | undefined;
      const passportBundle = passportRow
        ? {
            passport: passportRow,
            roleProfiles: db.prepare('SELECT * FROM passport_role_profiles WHERE passport_id = ?').all(passportRow.id),
            credentialVersions: db
              .prepare('SELECT * FROM passport_credential_versions WHERE passport_id = ?')
              .all(passportRow.id),
            skills: db.prepare('SELECT * FROM passport_skills WHERE passport_id = ?').all(passportRow.id),
            projects: db.prepare('SELECT * FROM passport_projects WHERE passport_id = ?').all(passportRow.id),
            evidence: db.prepare('SELECT * FROM passport_evidence WHERE passport_id = ?').all(passportRow.id),
            shares: db.prepare('SELECT * FROM passport_shares WHERE passport_id = ?').all(passportRow.id),
            employerInvitations: db
              .prepare('SELECT * FROM employer_invitations WHERE candidate_user_id = ?')
              .all(userId),
          }
        : null;

      const visualObservations = db
        .prepare(
          `SELECT vo.* FROM interview_visual_observations vo
           JOIN interview_sessions iss ON iss.id = vo.session_id
           WHERE iss.user_id = ?`
        )
        .all(userId);
      const integrityEvents = db
        .prepare(
          `SELECT ie.* FROM interview_integrity_events ie
           JOIN interview_sessions iss ON iss.id = ie.session_id
           WHERE iss.user_id = ?`
        )
        .all(userId);

      logAudit(userId, 'export_account_data', 'users', userId);
      res.setHeader('Content-Disposition', `attachment; filename="careermentor-export-${userId.slice(0, 8)}.json"`);
      res.json({
        exportedAt: new Date().toISOString(),
        user: userRow,
        profile,
        consents,
        journey,
        resumeBundle,
        skillGaps,
        sessions,
        interviewTurns: turns,
        interviewVisualObservations: visualObservations,
        interviewIntegrityEvents: integrityEvents,
        improvementPlans: plans,
        competencyRecords,
        codingSubmissions,
        careerRoadmaps,
        roadmapActivities,
        jobIntelligenceProfile: jobIntelligenceProfile ?? null,
        assessmentExplanations,
        disputes,
        notifications,
        passportBundle,
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to export account data.');
    }
  });

  // --- Full PII Erasure (DPDP Right to Erasure) ---
  router.delete('/account', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(userId);

        // Migration 009-011: Verified Employability Passport & VEP 3.0 tables
        db.prepare('DELETE FROM employer_invitations WHERE candidate_user_id = ?').run(userId);
        db.prepare('UPDATE employer_invitations SET employer_user_id = NULL WHERE employer_user_id = ?').run(userId);
        const userPassport = db.prepare('SELECT id FROM passports WHERE user_id = ?').get(userId) as
          | { id: string }
          | undefined;
        if (userPassport) {
          db.prepare('DELETE FROM passport_access_logs WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passport_credential_versions WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passport_role_profiles WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passport_shares WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passport_evidence WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passport_projects WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passport_skills WHERE passport_id = ?').run(userPassport.id);
          db.prepare('DELETE FROM passports WHERE id = ?').run(userPassport.id);
        }

        // Migration 007: notifications, preferences & coding sandbox submissions
        db.prepare('DELETE FROM notifications WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM notification_preferences WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM coding_submissions WHERE user_id = ?').run(userId);

        // Migration 006: mentor assignments, sessions & feedback
        db.prepare('DELETE FROM mentor_feedback WHERE student_id = ? OR mentor_id = ?').run(userId, userId);
        db.prepare('DELETE FROM mentor_sessions WHERE student_id = ? OR mentor_id = ?').run(userId, userId);
        db.prepare('DELETE FROM mentor_assignments WHERE student_id = ? OR mentor_id = ?').run(userId, userId);
        db.prepare('UPDATE mentor_assignments SET assigned_by = NULL WHERE assigned_by = ?').run(userId);
        db.prepare('DELETE FROM mentor_profiles WHERE user_id = ?').run(userId);

        // Migration 005: enrollments & creator/inviter attribution cleanup
        db.prepare('DELETE FROM enrollments WHERE user_id = ?').run(userId);
        db.prepare('UPDATE institutions SET created_by = NULL WHERE created_by = ?').run(userId);
        db.prepare('UPDATE institution_invitations SET invited_by = NULL WHERE invited_by = ?').run(userId);

        // Migration 004: roadmap activities (child) before career_roadmaps (parent) & job intelligence
        db.prepare('DELETE FROM roadmap_activities WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM career_roadmaps WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM job_intelligence_profiles WHERE user_id = ?').run(userId);

        // Migration 003: disputes (child) before assessment_explanations (parent) & competency ledger
        db.prepare('DELETE FROM assessment_disputes WHERE user_id = ?').run(userId);
        db.prepare('UPDATE assessment_disputes SET reviewer_id = NULL WHERE reviewer_id = ?').run(userId);
        db.prepare('DELETE FROM assessment_explanations WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM competency_history WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM competency_records WHERE user_id = ?').run(userId);

        // Migrations 001-002: core learning, interview & resume data
        db.prepare('DELETE FROM scenarios WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM improvement_plans WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM interview_sessions WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM quiz_attempts WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM user_mastery WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM skill_gap_snapshots WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM user_skill_gaps WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM resumes WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM journey_progress WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM consents WHERE user_id = ?').run(userId);
        db.prepare('DELETE FROM profiles WHERE user_id = ?').run(userId);

        // Migration 008 & audit logs: sever user linkage while preserving anonymous operational metrics
        db.prepare('UPDATE ai_runs SET user_id = NULL WHERE user_id = ?').run(userId);
        db.prepare('UPDATE audit_logs SET user_id = NULL WHERE user_id = ?').run(userId);

        db.prepare(
          `UPDATE users
           SET email = ?, name = 'Erased User', password_hash = '', status = 'erased', deleted_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ?`
        ).run(`erased-${userId}@deleted.local`, userId);

        logAudit(null, 'erasure_completed', 'users', userId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      clearSessionCookie(req, res);
      res.json({ ok: true, erased: true });
    } catch (err) {
      sendRouteError(res, err, 'Account erasure failed.');
    }
  });

  return router;
}
