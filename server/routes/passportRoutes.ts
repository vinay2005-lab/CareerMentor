import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { authenticateToken, extractRequestToken, requireAuth, requireRole, sendRouteError } from '../lib/security.ts';
import { aiEndpointLimiter } from '../middleware/rateLimit.ts';
import { enqueueNotification } from '../services/notificationService.ts';
import {
  generatePassportCardPdf,
  generatePassportCardPng,
  generatePassportPdf,
  isSafeRasterDataUrl,
} from '../services/passportCredentials.ts';
import {
  addOrActivateRoleProfile,
  ALL_PASSPORT_SECTIONS,
  buildCardAndPdfInputs,
  ensureUserPassport,
  getCredentialVerificationBundle,
  getFullPassportBundle,
  getPublicPassportBundle,
  hashShareToken,
  PublicPassportAccessError,
  reissuePassportCredential,
  revokePassportCredential,
  switchPrimaryRoleProfile,
  type PassportRow,
  type PassportSection,
} from '../services/passportSync.ts';

const UpdatePassportSchema = z.object({
  headline: z.string().trim().max(200).optional(),
  target_role: z.string().trim().max(160).optional(),
  specialization: z.string().trim().max(160).optional(),
  photo_data_url: z.string().max(750000).optional(),
  primary_role_id: z.string().trim().max(80).optional(),
  expires_at: z.string().trim().max(40).nullable().optional(),
  bio: z.string().trim().max(2000).optional(),
  visibility: z.enum(['public', 'private', 'unlisted']).optional(),
  sections_visible: z
    .array(z.enum(['identity', 'skills', 'projects', 'assessments', 'experience']))
    .optional(),
  resetToProfile: z.boolean().optional(),
});

const AddRoleProfileSchema = z.object({
  roleId: z.string().trim().min(1, 'roleId is required.').max(80),
  specialization: z.string().trim().max(160).optional(),
  setPrimary: z.boolean().optional(),
});

const RevokeCredentialSchema = z.object({
  reason: z.string().trim().min(3, 'Provide a brief revocation reason.').max(300),
});

const AddSkillSchema = z.object({
  skill_name: z.string().trim().min(1, 'skill_name is required.').max(120),
  category: z.enum(['technical', 'framework', 'domain', 'communication', 'tool']).optional(),
  confidence_score: z.number().min(0).max(100).optional(),
});

const AddProjectSchema = z.object({
  title: z.string().trim().min(1, 'Project title is required.').max(160),
  repo_url: z.string().trim().max(500).optional(),
  description: z.string().trim().max(2000).optional(),
  date_range: z.string().trim().max(80).optional(),
  tech_stack: z.array(z.string().trim().max(60)).max(25).optional(),
});

const CreateShareSchema = z.object({
  recipient_email: z
    .string()
    .trim()
    .email('Enter a valid recipient email.')
    .max(254)
    .or(z.literal(''))
    .optional(),
  label: z.string().trim().max(120).optional(),
  sections_visible: z
    .array(z.enum(['identity', 'skills', 'projects', 'assessments', 'experience']))
    .min(1, 'Select at least one section to share.')
    .optional(),
  expires_in_days: z.number().int().min(1).max(365).optional(),
});

const EmployerInviteSchema = z.object({
  employerOrg: z.string().trim().min(2, 'Organization name is required.').max(120),
  roleTitle: z.string().trim().min(2, 'Role title is required.').max(120),
  roleId: z.string().trim().max(80).optional(),
  message: z.string().trim().min(10, 'Provide an invitation message (min 10 chars).').max(1500),
  token: z.string().trim().optional(),
});

const RespondInvitationSchema = z.object({
  status: z.enum(['accepted', 'declined']),
});

const EmployerCompareSchema = z.object({
  items: z
    .array(
      z.object({
        credentialOrHandle: z.string().trim().min(1).max(120),
        token: z.string().trim().optional(),
      })
    )
    .min(1)
    .max(6),
});

function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolveRequestBaseUrl(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

export function createPassportRouter(): express.Router {
  const router = express.Router();

  // Get current user's complete synchronized passport bundle
  router.get('/', requireAuth, (req, res) => {
    try {
      const roleId =
        typeof req.query.roleId === 'string' && req.query.roleId.trim()
          ? req.query.roleId.trim()
          : undefined;
      const bundle = getFullPassportBundle(req.user!.id, { roleId });
      res.json(bundle);
    } catch (err) {
      sendRouteError(res, err, 'Failed to fetch passport bundle.');
    }
  });

  // Explicit resync (and optional profile refresh)
  router.post('/sync', requireAuth, (req, res) => {
    try {
      const refreshProfile = Boolean((req.body as { refreshProfile?: boolean } | undefined)?.refreshProfile);
      const roleId =
        typeof (req.body as { roleId?: string } | undefined)?.roleId === 'string'
          ? (req.body as { roleId?: string }).roleId!.trim()
          : undefined;
      const bundle = getFullPassportBundle(req.user!.id, {
        forceProfileRefresh: refreshProfile,
        roleId,
      });
      logAudit(req.user!.id, 'sync_passport', 'passports', bundle.passport.id);
      res.json({ success: true, ...bundle });
    } catch (err) {
      sendRouteError(res, err, 'Failed to synchronize passport.');
    }
  });

  // Update professional info / photo / specialization / visibility / section masking
  router.put('/', requireAuth, (req, res) => {
    try {
      const parsed = UpdatePassportSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid passport update.' });
        return;
      }

      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);
      const {
        headline,
        target_role,
        specialization,
        photo_data_url,
        primary_role_id,
        expires_at,
        bio,
        visibility,
        sections_visible,
        resetToProfile,
      } = parsed.data;

      if (typeof photo_data_url === 'string' && photo_data_url !== '' && !isSafeRasterDataUrl(photo_data_url)) {
        res.status(400).json({
          error: 'Invalid photo format. Upload a PNG, JPEG, or WebP image under 500KB.',
        });
        return;
      }

      if (resetToProfile) {
        const bundle = getFullPassportBundle(userId, { forceProfileRefresh: true });
        if (visibility || sections_visible) {
          db.prepare(
            `UPDATE passports
             SET visibility = COALESCE(?, visibility),
                 sections_visibility_json = COALESCE(?, sections_visibility_json),
                 updated_at = datetime('now')
             WHERE id = ?`
          ).run(
            visibility ?? null,
            sections_visible ? JSON.stringify(sections_visible) : null,
            bundle.passport.id
          );
        }
        logAudit(userId, 'reset_passport_identity', 'passports', bundle.passport.id);
        res.json({ success: true, ...getFullPassportBundle(userId) });
        return;
      }

      const hasIdentityEdit =
        typeof headline === 'string' ||
        typeof target_role === 'string' ||
        typeof specialization === 'string' ||
        typeof bio === 'string';

      const nextSectionsJson = sections_visible
        ? JSON.stringify(sections_visible as PassportSection[])
        : null;

      db.prepare(
        `UPDATE passports
         SET headline = COALESCE(?, headline),
             target_role = COALESCE(?, target_role),
             specialization = COALESCE(?, specialization),
             photo_data_url = COALESCE(?, photo_data_url),
             primary_role_id = COALESCE(?, primary_role_id),
             expires_at = CASE WHEN ? IS NOT NULL THEN ? ELSE expires_at END,
             bio = COALESCE(?, bio),
             visibility = COALESCE(?, visibility),
             sections_visibility_json = COALESCE(?, sections_visibility_json),
             profile_customized = CASE WHEN ? = 1 THEN 1 ELSE profile_customized END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        headline ?? null,
        target_role ?? null,
        specialization ?? null,
        photo_data_url ?? null,
        primary_role_id ?? null,
        expires_at === undefined ? null : 'set',
        expires_at ?? null,
        bio ?? null,
        visibility ?? null,
        nextSectionsJson,
        hasIdentityEdit ? 1 : 0,
        passport.id
      );

      if (typeof specialization === 'string' && passport.primary_role_id) {
        db.prepare(
          `UPDATE passport_role_profiles
           SET specialization = ?, updated_at = datetime('now')
           WHERE passport_id = ? AND is_primary = 1`
        ).run(specialization, passport.id);
      }

      logAudit(userId, 'update_passport', 'passports', passport.id);
      const bundle = getFullPassportBundle(userId);
      res.json({ success: true, ...bundle });
    } catch (err) {
      sendRouteError(res, err, 'Failed to update passport.');
    }
  });

  // Multi-role Passport Credentials: add or activate secondary/primary role without erasing primary
  router.post('/roles', requireAuth, (req, res) => {
    try {
      const parsed = AddRoleProfileSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'roleId is required.' });
        return;
      }

      addOrActivateRoleProfile(req.user!.id, parsed.data.roleId, {
        setPrimary: parsed.data.setPrimary,
        specialization: parsed.data.specialization,
      });

      const bundle = getFullPassportBundle(req.user!.id, { roleId: parsed.data.roleId });
      logAudit(req.user!.id, 'add_passport_role', 'passport_role_profiles', parsed.data.roleId);
      res.status(201).json({ success: true, ...bundle });
    } catch (err) {
      sendRouteError(res, err, 'Failed to activate role credential.');
    }
  });

  // Switch primary role credential
  router.put('/roles/:roleProfileId/primary', requireAuth, (req, res) => {
    try {
      switchPrimaryRoleProfile(req.user!.id, req.params.roleProfileId);
      const bundle = getFullPassportBundle(req.user!.id);
      logAudit(req.user!.id, 'switch_primary_passport_role', 'passport_role_profiles', req.params.roleProfileId);
      res.json({ success: true, ...bundle });
    } catch (err) {
      sendRouteError(res, err, 'Failed to switch primary role credential.');
    }
  });

  // Remove a secondary role credential (primary cannot be deleted)
  router.delete('/roles/:roleProfileId', requireAuth, (req, res) => {
    try {
      const passport = ensureUserPassport(req.user!.id);
      const rp = db
        .prepare('SELECT id, is_primary FROM passport_role_profiles WHERE id = ? AND passport_id = ?')
        .get(req.params.roleProfileId, passport.id) as { id: string; is_primary: number } | undefined;

      if (!rp) {
        res.status(404).json({ error: 'Role credential not found.' });
        return;
      }
      if (rp.is_primary === 1) {
        res.status(400).json({ error: 'Switch to another primary role before removing this credential.' });
        return;
      }

      db.prepare('DELETE FROM passport_role_profiles WHERE id = ? AND passport_id = ?').run(
        rp.id,
        passport.id
      );
      logAudit(req.user!.id, 'delete_passport_role', 'passport_role_profiles', rp.id);
      res.json({ success: true, ...getFullPassportBundle(req.user!.id) });
    } catch (err) {
      sendRouteError(res, err, 'Failed to remove secondary role credential.');
    }
  });

  // Credential Lifecycle: Revoke or Re-issue
  router.post('/revoke', requireAuth, (req, res) => {
    try {
      const parsed = RevokeCredentialSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Revocation reason required.' });
        return;
      }
      revokePassportCredential(req.user!.id, parsed.data.reason);
      const bundle = getFullPassportBundle(req.user!.id);
      logAudit(req.user!.id, 'revoke_passport_credential', 'passports', bundle.passport.id);
      res.json({ success: true, ...bundle });
    } catch (err) {
      sendRouteError(res, err, 'Failed to revoke credential.');
    }
  });

  router.post('/reissue', requireAuth, (req, res) => {
    try {
      reissuePassportCredential(req.user!.id);
      const bundle = getFullPassportBundle(req.user!.id);
      logAudit(req.user!.id, 'reissue_passport_credential', 'passports', bundle.passport.id);
      res.json({ success: true, ...bundle });
    } catch (err) {
      sendRouteError(res, err, 'Failed to re-issue credential.');
    }
  });

  // Add or update manual skill claim (candidates cannot self-promote to verified!)
  router.post('/skills', requireAuth, (req, res) => {
    try {
      const parsed = AddSkillSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'skill_name is required.' });
        return;
      }

      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);
      const { skill_name, category, confidence_score } = parsed.data;

      const existing = db
        .prepare('SELECT id, source_key, status FROM passport_skills WHERE passport_id = ? AND LOWER(skill_name) = LOWER(?)')
        .get(passport.id, skill_name) as
        | { id: string; source_key: string | null; status: string }
        | undefined;

      if (existing && existing.source_key) {
        res.status(409).json({
          error: `${skill_name} is already synchronized from CareerMentor evidence (${existing.status}). Complete assessments or mentor reviews to upgrade its verification status.`,
        });
        return;
      }

      const skillId = existing ? existing.id : 'psk_' + crypto.randomUUID();
      const clampedConfidence = Math.min(50, Math.max(0, Number(confidence_score ?? 35)));
      const cat = category || 'technical';

      if (existing) {
        db.prepare(
          `UPDATE passport_skills
           SET category = ?, status = 'claimed', confidence_score = ?,
               evidence_method = 'manual_claim',
               verifier_source = 'Candidate Self-Entry (Unverified Claim)',
               evidence_summary = 'Manually added by candidate; complete a quiz, coding lab, or interview to verify.'
           WHERE id = ?`
        ).run(cat, clampedConfidence, skillId);
      } else {
        db.prepare(
          `INSERT INTO passport_skills (
             id, passport_id, source_key, skill_id, skill_name, category, status,
             confidence_score, evidence_method, source_ref, verifier_source, evidence_summary, last_assessed_at
           ) VALUES (?, ?, NULL, NULL, ?, ?, 'claimed', ?, 'manual_claim', 'manual', 'Candidate Self-Entry (Unverified Claim)', 'Manually added by candidate; complete a quiz, coding lab, or interview to verify.', NULL)`
        ).run(skillId, passport.id, skill_name, cat, clampedConfidence);
      }

      logAudit(userId, 'upsert_passport_skill', 'passport_skills', skillId);
      const bundle = getFullPassportBundle(userId);
      res.json({ success: true, skills: bundle.skills });
    } catch (err) {
      sendRouteError(res, err, 'Failed to save passport skill.');
    }
  });

  // Delete manual skill
  router.delete('/skills/:id', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);
      const row = db
        .prepare('SELECT id, source_key FROM passport_skills WHERE id = ? AND passport_id = ?')
        .get(req.params.id, passport.id) as { id: string; source_key: string | null } | undefined;

      if (!row) {
        res.status(404).json({ error: 'Skill record not found.' });
        return;
      }
      if (row.source_key) {
        res.status(400).json({
          error: 'Synced resume/assessment skills are managed by your CareerMentor records and cannot be manually deleted here.',
        });
        return;
      }

      db.prepare('DELETE FROM passport_skills WHERE id = ? AND passport_id = ?').run(
        req.params.id,
        passport.id
      );
      logAudit(userId, 'delete_passport_skill', 'passport_skills', req.params.id);
      res.json({ success: true });
    } catch (err) {
      sendRouteError(res, err, 'Failed to delete skill.');
    }
  });

  // Add manual project evidence
  router.post('/projects', requireAuth, (req, res) => {
    try {
      const parsed = AddProjectSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Project title is required.' });
        return;
      }

      const repoUrl = (parsed.data.repo_url || '').trim();
      if (!isSafeHttpUrl(repoUrl)) {
        res.status(400).json({ error: 'Repository URL must start with https:// or http://' });
        return;
      }

      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);
      const projId = 'pproj_' + crypto.randomUUID();
      const techJson = JSON.stringify(parsed.data.tech_stack || []);

      db.prepare(
        `INSERT INTO passport_projects (
           id, passport_id, source_key, source_type, source_ref, repo_url, title,
           description, commit_count, date_range, tech_stack_json, defence_status, verified_github
         ) VALUES (?, ?, NULL, 'manual', 'manual', ?, ?, ?, 0, ?, ?, 'untested', 0)`
      ).run(
        projId,
        passport.id,
        repoUrl,
        parsed.data.title,
        parsed.data.description || '',
        parsed.data.date_range || '',
        techJson
      );

      logAudit(userId, 'add_passport_project', 'passport_projects', projId);
      const bundle = getFullPassportBundle(userId);
      res.json({ success: true, projects: bundle.projects });
    } catch (err) {
      sendRouteError(res, err, 'Failed to add project record.');
    }
  });

  // Delete manual project
  router.delete('/projects/:id', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);
      const row = db
        .prepare('SELECT id, source_key FROM passport_projects WHERE id = ? AND passport_id = ?')
        .get(req.params.id, passport.id) as { id: string; source_key: string | null } | undefined;

      if (!row) {
        res.status(404).json({ error: 'Project record not found.' });
        return;
      }
      if (row.source_key) {
        res.status(400).json({
          error: 'Synced resume/GitHub projects are tied to your Stage S2/S3 records; edit them in your resume or GitHub verification panel.',
        });
        return;
      }

      db.prepare('DELETE FROM passport_projects WHERE id = ? AND passport_id = ?').run(
        req.params.id,
        passport.id
      );
      logAudit(userId, 'delete_passport_project', 'passport_projects', req.params.id);
      res.json({ success: true });
    } catch (err) {
      sendRouteError(res, err, 'Failed to delete project.');
    }
  });

  // Generate share token with SHA-256 hash storage, explicit section masking & expiry
  router.post('/share', requireAuth, (req, res) => {
    try {
      const parsed = CreateShareSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid share settings.' });
        return;
      }

      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);

      const shareId = 'pshare_' + crypto.randomUUID();
      const rawToken = crypto.randomBytes(20).toString('hex');
      const tokenHash = hashShareToken(rawToken);
      const maskedPreview = `tok_...${rawToken.slice(-6)}_${crypto.randomBytes(2).toString('hex')}`;
      const days = parsed.data.expires_in_days ?? 7;
      const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
      const sectionsJson = JSON.stringify(parsed.data.sections_visible || ALL_PASSPORT_SECTIONS);

      db.prepare(
        `INSERT INTO passport_shares (id, passport_id, recipient_email, token, token_hash, label, expires_at, sections_visible_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        shareId,
        passport.id,
        parsed.data.recipient_email || '',
        maskedPreview,
        tokenHash,
        parsed.data.label || '',
        expiresAt,
        sectionsJson
      );

      logAudit(userId, 'create_passport_share', 'passport_shares', shareId);
      const shares = db
        .prepare('SELECT * FROM passport_shares WHERE passport_id = ? ORDER BY created_at DESC')
        .all(passport.id);
      res.json({ success: true, token: rawToken, shares });
    } catch (err) {
      sendRouteError(res, err, 'Failed to generate share link.');
    }
  });

  // Revoke a share token
  const handleRevokeShare: express.RequestHandler = (req, res) => {
    try {
      const userId = req.user!.id;
      const passport = ensureUserPassport(userId);
      const result = db
        .prepare(
          "UPDATE passport_shares SET revoked_at = datetime('now') WHERE id = ? AND passport_id = ? AND revoked_at IS NULL"
        )
        .run(req.params.id, passport.id);

      if (result.changes === 0) {
        res.status(404).json({ error: 'Active share link not found.' });
        return;
      }

      logAudit(userId, 'revoke_passport_share', 'passport_shares', req.params.id);
      const shares = db
        .prepare('SELECT * FROM passport_shares WHERE passport_id = ? ORDER BY created_at DESC')
        .all(passport.id);
      res.json({ success: true, shares });
    } catch (err) {
      sendRouteError(res, err, 'Failed to revoke share link.');
    }
  };

  router.post('/share/:id/revoke', requireAuth, handleRevokeShare);
  router.delete('/share/:id', requireAuth, handleRevokeShare);

  // Candidate Employer Invitations Inbox
  router.get('/employer-invitations', requireAuth, (req, res) => {
    try {
      const invitations = db
        .prepare(
          `SELECT id, employer_org, role_id, role_title, message, status, created_at
           FROM employer_invitations
           WHERE candidate_user_id = ?
           ORDER BY created_at DESC`
        )
        .all(req.user!.id);
      res.json({ invitations });
    } catch (err) {
      sendRouteError(res, err, 'Failed to load employer invitations.');
    }
  });

  router.post('/employer-invitations/:id/respond', requireAuth, (req, res) => {
    try {
      const parsed = RespondInvitationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Status must be accepted or declined.' });
        return;
      }
      const resUpd = db
        .prepare('UPDATE employer_invitations SET status = ? WHERE id = ? AND candidate_user_id = ?')
        .run(parsed.data.status, req.params.id, req.user!.id);
      if (resUpd.changes === 0) {
        res.status(404).json({ error: 'Invitation not found.' });
        return;
      }
      logAudit(req.user!.id, 'respond_employer_invitation', 'employer_invitations', req.params.id);
      res.json({ ok: true, status: parsed.data.status });
    } catch (err) {
      sendRouteError(res, err, 'Failed to respond to invitation.');
    }
  });

  // =========================================================================
  // REAL BINARY PDF & PNG CARD EXPORTS (OWNER)
  // =========================================================================

  router.get('/download/pdf', requireAuth, async (req, res) => {
    try {
      const roleId = typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const mode = req.query.mode === 'detailed' ? 'detailed' : 'official';
      const { pdfInput, credentialId } = buildCardAndPdfInputs({
        userId: req.user!.id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId,
        reportMode: mode,
      });
      const pdfBytes = await generatePassportPdf(pdfInput);
      logAudit(req.user!.id, 'download_passport_pdf', 'passports', credentialId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-passport-${credentialId.toLowerCase()}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      sendRouteError(res, err, 'Failed to generate Passport PDF.');
    }
  });

  router.get('/download/card.png', requireAuth, async (req, res) => {
    try {
      const roleId = typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const side = req.query.side === 'front' || req.query.side === 'back' ? req.query.side : 'both';
      const theme = req.query.theme === 'light' ? 'light' : 'dark';
      const { cardInput, credentialId } = buildCardAndPdfInputs({
        userId: req.user!.id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId,
        theme,
      });
      const pngBytes = await generatePassportCardPng(cardInput, side);
      logAudit(req.user!.id, 'download_passport_card_png', 'passports', credentialId);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-card-${credentialId.toLowerCase()}-${side}.png"`
      );
      res.send(pngBytes);
    } catch (err) {
      sendRouteError(res, err, 'Failed to render Passport Card PNG.');
    }
  });

  router.get('/download/card.pdf', requireAuth, async (req, res) => {
    try {
      const roleId = typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const theme = req.query.theme === 'light' ? 'light' : 'dark';
      const { cardInput, credentialId } = buildCardAndPdfInputs({
        userId: req.user!.id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId,
        theme,
      });
      const pdfBytes = await generatePassportCardPdf(cardInput);
      logAudit(req.user!.id, 'download_passport_card_pdf', 'passports', credentialId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-identity-card-${credentialId.toLowerCase()}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      sendRouteError(res, err, 'Failed to generate Identity Card PDF.');
    }
  });

  // =========================================================================
  // PUBLIC & CREDENTIAL-ID VERIFICATION + PUBLIC EXPORTS (REDACTION GUARDED)
  // =========================================================================

  router.get('/public/:handle', aiEndpointLimiter, (req, res) => {
    try {
      const handle = req.params.handle;
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const roleId =
        typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const viewerOrg = typeof req.query.org === 'string' ? req.query.org.trim() : '';
      const result = getPublicPassportBundle(handle, token, {
        viewerOrg,
        viewerIp: req.ip,
        roleId,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to fetch public passport.');
    }
  });

  router.get('/public/:handle/pdf', aiEndpointLimiter, async (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const roleId =
        typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const mode = req.query.mode === 'detailed' ? 'detailed' : 'official';
      const pub = getPublicPassportBundle(req.params.handle, token, { viewerIp: req.ip, roleId }) as {
        visibleSections: string[];
      };
      const row = db
        .prepare('SELECT user_id FROM passports WHERE handle = ?')
        .get(req.params.handle) as { user_id: string };
      const { pdfInput, credentialId } = buildCardAndPdfInputs({
        userId: row.user_id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId,
        visibleSections: pub.visibleSections,
        reportMode: mode,
      });
      const pdfBytes = await generatePassportPdf(pdfInput);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-verified-${credentialId.toLowerCase()}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to generate verified Passport PDF.');
    }
  });

  router.get('/public/:handle/card.png', aiEndpointLimiter, async (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const roleId =
        typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const side = req.query.side === 'front' || req.query.side === 'back' ? req.query.side : 'both';
      const theme = req.query.theme === 'light' ? 'light' : 'dark';
      const pub = getPublicPassportBundle(req.params.handle, token, { viewerIp: req.ip, roleId }) as {
        visibleSections: string[];
      };
      const row = db
        .prepare('SELECT user_id FROM passports WHERE handle = ?')
        .get(req.params.handle) as { user_id: string };
      const { cardInput, credentialId } = buildCardAndPdfInputs({
        userId: row.user_id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId,
        visibleSections: pub.visibleSections,
        theme,
      });
      const pngBytes = await generatePassportCardPng(cardInput, side);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-verified-${credentialId.toLowerCase()}-${side}.png"`
      );
      res.send(pngBytes);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to render verified Passport Card PNG.');
    }
  });

  router.get('/public/:handle/card.pdf', aiEndpointLimiter, async (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const roleId =
        typeof req.query.roleId === 'string' && req.query.roleId.trim() ? req.query.roleId.trim() : undefined;
      const theme = req.query.theme === 'light' ? 'light' : 'dark';
      const pub = getPublicPassportBundle(req.params.handle, token, { viewerIp: req.ip, roleId }) as {
        visibleSections: string[];
      };
      const row = db
        .prepare('SELECT user_id FROM passports WHERE handle = ?')
        .get(req.params.handle) as { user_id: string };
      const { cardInput, credentialId } = buildCardAndPdfInputs({
        userId: row.user_id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId,
        visibleSections: pub.visibleSections,
        theme,
      });
      const pdfBytes = await generatePassportCardPdf(cardInput);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-verified-card-${credentialId.toLowerCase()}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to generate verified Identity Card PDF.');
    }
  });

  // QR Verification Endpoint by Credential ID or Handle
  router.get('/verify/:credentialId', aiEndpointLimiter, (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const viewerOrg = typeof req.query.org === 'string' ? req.query.org.trim() : '';
      const result = getCredentialVerificationBundle(req.params.credentialId, {
        token,
        viewerOrg,
        viewerIp: req.ip,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to verify credential.');
    }
  });

  router.get('/verify/:credentialId/pdf', aiEndpointLimiter, async (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const mode = req.query.mode === 'detailed' ? 'detailed' : 'official';
      const verified = getCredentialVerificationBundle(req.params.credentialId, {
        token,
        viewerIp: req.ip,
      }) as {
        visibleSections: string[];
        passport: { handle: string };
        activeRoleFramework?: { roleId: string } | null;
      };
      const row = db
        .prepare('SELECT user_id FROM passports WHERE handle = ?')
        .get(verified.passport.handle) as { user_id: string };
      const { pdfInput, credentialId } = buildCardAndPdfInputs({
        userId: row.user_id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId: verified.activeRoleFramework?.roleId,
        visibleSections: verified.visibleSections,
        reportMode: mode,
      });
      const pdfBytes = await generatePassportPdf(pdfInput);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-verified-${credentialId.toLowerCase()}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to download verified PDF.');
    }
  });

  router.get('/verify/:credentialId/card.png', aiEndpointLimiter, async (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const side = req.query.side === 'front' || req.query.side === 'back' ? req.query.side : 'both';
      const theme = req.query.theme === 'light' ? 'light' : 'dark';
      const verified = getCredentialVerificationBundle(req.params.credentialId, {
        token,
        viewerIp: req.ip,
      }) as {
        visibleSections: string[];
        passport: { handle: string };
        activeRoleFramework?: { roleId: string } | null;
      };
      const row = db
        .prepare('SELECT user_id FROM passports WHERE handle = ?')
        .get(verified.passport.handle) as { user_id: string };
      const { cardInput, credentialId } = buildCardAndPdfInputs({
        userId: row.user_id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId: verified.activeRoleFramework?.roleId,
        visibleSections: verified.visibleSections,
        theme,
      });
      const pngBytes = await generatePassportCardPng(cardInput, side);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-verified-${credentialId.toLowerCase()}-${side}.png"`
      );
      res.send(pngBytes);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to render verified Card PNG.');
    }
  });

  router.get('/verify/:credentialId/card.pdf', aiEndpointLimiter, async (req, res) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() ? req.query.token.trim() : undefined;
      const theme = req.query.theme === 'light' ? 'light' : 'dark';
      const verified = getCredentialVerificationBundle(req.params.credentialId, {
        token,
        viewerIp: req.ip,
      }) as {
        visibleSections: string[];
        passport: { handle: string };
        activeRoleFramework?: { roleId: string } | null;
      };
      const row = db
        .prepare('SELECT user_id FROM passports WHERE handle = ?')
        .get(verified.passport.handle) as { user_id: string };
      const { cardInput, credentialId } = buildCardAndPdfInputs({
        userId: row.user_id,
        baseUrl: resolveRequestBaseUrl(req),
        roleId: verified.activeRoleFramework?.roleId,
        visibleSections: verified.visibleSections,
        theme,
      });
      const pdfBytes = await generatePassportCardPdf(cardInput);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="careermentor-verified-card-${credentialId.toLowerCase()}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code, ...(err.meta || {}) });
        return;
      }
      sendRouteError(res, err, 'Failed to generate verified Identity Card PDF.');
    }
  });

  // Employer / Recruiter Invite for Interview on verified Passport (candidate stays in control)
  router.post('/verify/:credentialId/invite', aiEndpointLimiter, (req, res) => {
    try {
      const parsed = EmployerInviteSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid invitation payload.' });
        return;
      }

      // First verify access is actually permitted for this credential
      const verified = getCredentialVerificationBundle(req.params.credentialId, {
        token: parsed.data.token,
        viewerOrg: parsed.data.employerOrg,
        viewerIp: req.ip,
      }) as { passport: { handle: string } };

      const passportRow = db
        .prepare('SELECT id, user_id FROM passports WHERE handle = ?')
        .get(verified.passport.handle) as Pick<PassportRow, 'id' | 'user_id'>;

      const { token: authToken } = extractRequestToken(req);
      const caller = authToken ? authenticateToken(authToken) : null;

      const invId = 'empinv_' + crypto.randomUUID();
      db.prepare(
        `INSERT INTO employer_invitations (
           id, employer_user_id, employer_org, candidate_user_id, passport_id, role_id, role_title, message
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        invId,
        caller?.id || null,
        parsed.data.employerOrg,
        passportRow.user_id,
        passportRow.id,
        parsed.data.roleId || null,
        parsed.data.roleTitle,
        parsed.data.message
      );

      enqueueNotification({
        userId: passportRow.user_id,
        category: 'placement',
        title: `Interview Invitation from ${parsed.data.employerOrg}`,
        body: `${parsed.data.employerOrg} invited you for ${parsed.data.roleTitle} based on your Verified Passport.`,
        actionUrl: '/passport',
        dedupeKey: `emp_inv:${invId}`,
      });

      res.status(201).json({
        ok: true,
        invitation: db.prepare('SELECT id, employer_org, role_title, status, created_at FROM employer_invitations WHERE id = ?').get(invId),
      });
    } catch (err) {
      if (err instanceof PublicPassportAccessError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      sendRouteError(res, err, 'Failed to send interview invitation.');
    }
  });

  // Side-by-side non-PII credential comparison for recruiters/staff on verified handles/credentials
  router.post(
    '/employer/compare',
    requireAuth,
    requireRole('mentor', 'placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const parsed = EmployerCompareSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide credentials to compare.' });
          return;
        }

        const comparisons = parsed.data.items.map((item) => {
          try {
            const bundle = getCredentialVerificationBundle(item.credentialOrHandle, {
              token: item.token,
              viewerOrg: 'Staff Comparison',
              viewerIp: req.ip,
            }) as {
              passport: {
                handle: string;
                credential_id: string;
                target_role: string;
                specialization: string;
                credential_status: string;
              };
              user: { name: string };
              readiness: { overallReadiness: number | null; latestInterviewScore: number | null };
              activeRoleFramework?: {
                readinessScore: number | null;
                evidenceCoveragePct: number;
                verifiedCount: number;
                evidenceSupportedCount: number;
              } | null;
              skills?: Array<{ status: string }>;
              projects?: Array<unknown>;
              evidence?: Array<unknown>;
            };

            return {
              credentialOrHandle: item.credentialOrHandle,
              accessible: true,
              candidateName: bundle.user.name,
              credentialId: bundle.passport.credential_id,
              targetRole: bundle.passport.target_role,
              specialization: bundle.passport.specialization,
              status: bundle.passport.credential_status,
              readinessScore:
                bundle.activeRoleFramework?.readinessScore ?? bundle.readiness.overallReadiness,
              evidenceCoveragePct: bundle.activeRoleFramework?.evidenceCoveragePct ?? null,
              verifiedSkillsCount: (bundle.skills || []).filter(
                (s) => s.status === 'independently_verified' || s.status === 'evidence_supported'
              ).length,
              projectsCount: (bundle.projects || []).length,
              assessmentsCount: (bundle.evidence || []).length,
            };
          } catch (err) {
            return {
              credentialOrHandle: item.credentialOrHandle,
              accessible: false,
              error: err instanceof Error ? err.message : 'Restricted',
            };
          }
        });

        res.json({ comparisons });
      } catch (err) {
        sendRouteError(res, err, 'Failed to compare credentials.');
      }
    }
  );

  return router;
}
