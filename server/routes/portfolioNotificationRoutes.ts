import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { getJourneyMap, logAudit } from '../gating.ts';
import { requireAuth, requireRole, sendRouteError } from '../lib/security.ts';
import {
  getCareerIntelligenceProfile,
  syncCareerIntelligence,
} from '../services/careerIntelligence.ts';
import { CODING_CHALLENGES } from '../services/codingEngine.ts';
import {
  getNotificationPreferences,
  processNotificationQueue,
  type NotificationCategory,
} from '../services/notificationService.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';
import type { ParsedResumeData } from '../types.ts';

const UpdateNotifPrefsSchema = z.object({
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  mutedCategories: z
    .array(z.enum(['learning', 'assessment', 'mentor', 'interview', 'roadmap', 'placement']))
    .max(6),
});

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(0, 8); // compression = store
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const localChunk = Buffer.concat([localHeader, nameBuf, dataBuf]);
    localParts.push(localChunk);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(Buffer.concat([centralHeader, nameBuf]));
    offset += localChunk.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildResumeDocxBuffer(parsed: ParsedResumeData): Buffer {
  const paragraphs: string[] = [];
  const addPara = (text: string, bold = false) => {
    const clean = text.trim();
    if (!clean) return;
    paragraphs.push(
      `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXml(
        clean
      )}</w:t></w:r></w:p>`
    );
  };

  addPara(parsed.contact.name || 'Candidate Resume', true);
  addPara(
    [parsed.contact.email, parsed.contact.phone, parsed.contact.location, ...(parsed.contact.links || [])]
      .filter(Boolean)
      .join(' · ')
  );

  if (parsed.summary) {
    addPara('SUMMARY', true);
    addPara(parsed.summary);
  }

  if (parsed.skills_listed.length > 0) {
    addPara('TECHNICAL SKILLS', true);
    addPara(parsed.skills_listed.join(', '));
  }

  const groups: Array<{ label: string; types: string[] }> = [
    { label: 'EXPERIENCE & INTERNSHIPS', types: ['experience'] },
    { label: 'PROJECTS', types: ['project'] },
    { label: 'EDUCATION', types: ['education'] },
    { label: 'CERTIFICATIONS & ACHIEVEMENTS', types: ['certification', 'achievement'] },
  ];

  for (const g of groups) {
    const items = parsed.items.filter((i) => g.types.includes(i.type));
    if (items.length === 0) continue;
    addPara(g.label, true);
    for (const it of items) {
      addPara(
        `${it.title}${it.org_or_context ? ` — ${it.org_or_context}` : ''}${
          it.date_range ? ` (${it.date_range})` : ''
        }`,
        true
      );
      if (it.text) addPara(it.text);
      if (it.skills.length > 0) addPara(`Skills: ${it.skills.join(', ')}`);
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join('\n    ')}
    <w:sectPr/>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildStoreZip([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'word/document.xml', content: documentXml },
  ]);
}

export function createPortfolioNotificationRouter(
  getLatestResumeBundle: (userId: string) => unknown
): express.Router {
  const router = express.Router();

  // --- Resume Version Comparison & Restore ---
  router.get('/resumes/:id/compare', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const resume = db
        .prepare('SELECT id FROM resumes WHERE id = ? AND user_id = ?')
        .get(req.params.id, userId) as { id: string } | undefined;

      if (!resume) {
        res.status(404).json({ error: 'Resume not found.' });
        return;
      }

      const versions = db
        .prepare(
          `SELECT rv.id, rv.version_no, rv.parsed_json, rv.source, rv.change_summary, rv.created_at,
                  (SELECT score FROM role_fit_reports WHERE version_id = rv.id ORDER BY created_at DESC LIMIT 1) as score
           FROM resume_versions rv
           WHERE rv.resume_id = ?
           ORDER BY rv.version_no DESC`
        )
        .all(resume.id) as Array<{
        id: string;
        version_no: number;
        parsed_json: string;
        source: string;
        change_summary: string;
        created_at: string;
        score: number | null;
      }>;

      if (versions.length === 0) {
        res.status(404).json({ error: 'No resume versions available.' });
        return;
      }

      const v2Id = typeof req.query.v2 === 'string' && req.query.v2 ? req.query.v2 : versions[0].id;
      const v1Id =
        typeof req.query.v1 === 'string' && req.query.v1
          ? req.query.v1
          : versions[1]?.id ?? versions[0].id;

      const v1 = versions.find((v) => v.id === v1Id);
      const v2 = versions.find((v) => v.id === v2Id);
      if (!v1 || !v2) {
        res.status(404).json({ error: 'Requested version IDs were not found for this resume.' });
        return;
      }

      const p1 = JSON.parse(v1.parsed_json) as ParsedResumeData;
      const p2 = JSON.parse(v2.parsed_json) as ParsedResumeData;

      const s1Set = new Set(p1.skills_listed.map((s) => s.toLowerCase()));
      const s2Set = new Set(p2.skills_listed.map((s) => s.toLowerCase()));
      const skillsAdded = p2.skills_listed.filter((s) => !s1Set.has(s.toLowerCase()));
      const skillsRemoved = p1.skills_listed.filter((s) => !s2Set.has(s.toLowerCase()));

      const p1ByTitle = new Map(p1.items.map((it) => [it.title.toLowerCase(), it]));
      const p2ByTitle = new Map(p2.items.map((it) => [it.title.toLowerCase(), it]));

      const itemsAdded = p2.items.filter((it) => !p1ByTitle.has(it.title.toLowerCase()));
      const itemsRemoved = p1.items.filter((it) => !p2ByTitle.has(it.title.toLowerCase()));
      const itemsModified = p2.items
        .filter((it) => {
          const prev = p1ByTitle.get(it.title.toLowerCase());
          return prev && prev.text.trim() !== it.text.trim();
        })
        .map((it) => ({
          title: it.title,
          type: it.type,
          beforeText: p1ByTitle.get(it.title.toLowerCase())!.text,
          afterText: it.text,
        }));

      res.json({
        fromVersion: {
          id: v1.id,
          version_no: v1.version_no,
          score: v1.score,
          created_at: v1.created_at,
        },
        toVersion: {
          id: v2.id,
          version_no: v2.version_no,
          score: v2.score,
          created_at: v2.created_at,
        },
        diff: {
          scoreDelta:
            typeof v1.score === 'number' && typeof v2.score === 'number' ? v2.score - v1.score : null,
          summaryChanged: p1.summary.trim() !== p2.summary.trim(),
          beforeSummary: p1.summary,
          afterSummary: p2.summary,
          skillsAdded,
          skillsRemoved,
          itemsAdded,
          itemsRemoved,
          itemsModified,
        },
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to compare resume versions.');
    }
  });

  router.post('/resumes/:id/versions/:versionId/restore', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const resume = db
        .prepare('SELECT id FROM resumes WHERE id = ? AND user_id = ?')
        .get(req.params.id, userId) as { id: string } | undefined;

      if (!resume) {
        res.status(404).json({ error: 'Resume not found.' });
        return;
      }

      const sourceVer = db
        .prepare('SELECT * FROM resume_versions WHERE id = ? AND resume_id = ?')
        .get(req.params.versionId, resume.id) as
        | {
            id: string;
            version_no: number;
            raw_text: string;
            parsed_json: string;
            parse_confidence: number;
          }
        | undefined;

      if (!sourceVer) {
        res.status(404).json({ error: 'Target version not found.' });
        return;
      }

      const parsed = JSON.parse(sourceVer.parsed_json) as ParsedResumeData;
      const lastVer = db
        .prepare('SELECT COALESCE(MAX(version_no), 0) as max_ver FROM resume_versions WHERE resume_id = ?')
        .get(resume.id) as { max_ver: number };
      const newVersionId = crypto.randomUUID();

      db.exec('BEGIN');
      try {
        db.prepare(
          `INSERT INTO resume_versions
           (id, resume_id, version_no, raw_text, parsed_json, parse_confidence, source, change_summary)
           VALUES (?, ?, ?, ?, ?, ?, 'editor', ?)`
        ).run(
          newVersionId,
          resume.id,
          lastVer.max_ver + 1,
          sourceVer.raw_text,
          sourceVer.parsed_json,
          sourceVer.parse_confidence,
          `Restored snapshot from Version v${sourceVer.version_no}`
        );

        const itemInsert = db.prepare(
          `INSERT INTO resume_items (id, version_id, type, title, org_or_context, date_range, text, skills_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const it of parsed.items) {
          itemInsert.run(
            crypto.randomUUID(),
            newVersionId,
            it.type,
            it.title,
            it.org_or_context || '',
            it.date_range || '',
            it.text,
            JSON.stringify(it.skills || [])
          );
        }

        db.prepare("UPDATE resumes SET current_version_id = ?, updated_at = datetime('now') WHERE id = ?").run(
          newVersionId,
          resume.id
        );
        logAudit(userId, 'restore_resume_version', 'resume_versions', newVersionId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      syncCareerIntelligence(userId);
      safeSyncUserPassport(userId);
      res.status(201).json({
        restoredFromVersion: sourceVer.version_no,
        newVersionId,
        resumeBundle: getLatestResumeBundle(userId),
        journey: getJourneyMap(userId),
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to restore resume version.');
    }
  });

  router.get('/resumes/:id/export-docx', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const resume = db
        .prepare('SELECT id, current_version_id FROM resumes WHERE id = ? AND user_id = ?')
        .get(req.params.id, userId) as { id: string; current_version_id: string | null } | undefined;

      if (!resume || !resume.current_version_id) {
        res.status(404).json({ error: 'Resume version not found.' });
        return;
      }

      const rv = db
        .prepare('SELECT parsed_json FROM resume_versions WHERE id = ?')
        .get(resume.current_version_id) as { parsed_json: string };
      const parsed = JSON.parse(rv.parsed_json) as ParsedResumeData;
      const docxBuffer = buildResumeDocxBuffer(parsed);

      logAudit(userId, 'export_resume_docx', 'resume_versions', resume.current_version_id);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="careermentor-ats-resume.docx"');
      res.send(docxBuffer);
    } catch (err) {
      sendRouteError(res, err, 'Failed to generate DOCX resume.');
    }
  });

  // --- Career Portfolio (Verified Evidence Aggregation) ---
  router.get('/portfolio', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const user = db
        .prepare('SELECT id, name, email FROM users WHERE id = ?')
        .get(userId) as { id: string; name: string; email: string };
      const profile = db
        .prepare(
          `SELECT p.*, r.name as target_role_name
           FROM profiles p LEFT JOIN roles r ON r.id = p.target_role_id
           WHERE p.user_id = ?`
        )
        .get(userId) as Record<string, unknown> | undefined;

      let githubProofOfWork: Record<string, unknown> | null = null;
      if (profile?.github_verified_json && String(profile.github_verified_json).trim()) {
        try {
          githubProofOfWork = JSON.parse(String(profile.github_verified_json));
        } catch {
          githubProofOfWork = null;
        }
      }

      const intelligence = getCareerIntelligenceProfile(userId);
      const verifiedSkills = intelligence.skills.filter((s) => s.verified_proficiency > 0);

      const codingRows = db
        .prepare(
          `SELECT id, challenge_id, language, passed_count, total_count, hidden_passed, hidden_total,
                  time_complexity, space_complexity, status, created_at
           FROM coding_submissions
           WHERE user_id = ? AND status = 'executed'
           ORDER BY created_at DESC LIMIT 20`
        )
        .all(userId) as Array<Record<string, unknown>>;

      const codingAchievements = codingRows.map((c) => ({
        ...c,
        challengeTitle:
          CODING_CHALLENGES.find((ch) => ch.id === c.challenge_id)?.title || String(c.challenge_id),
      }));

      const completedRoadmap = db
        .prepare(
          `SELECT id, activity_type, title, description, submission_notes, completed_at
           FROM roadmap_activities
           WHERE user_id = ? AND status = 'completed'
           ORDER BY completed_at DESC LIMIT 20`
        )
        .all(userId);

      const resume = db
        .prepare('SELECT current_version_id FROM resumes WHERE user_id = ?')
        .get(userId) as { current_version_id: string | null } | undefined;

      let resumeProjects: unknown[] = [];
      if (resume?.current_version_id) {
        resumeProjects = db
          .prepare(
            "SELECT id, type, title, org_or_context, date_range, text, skills_json FROM resume_items WHERE version_id = ? AND type IN ('project','experience','certification')"
          )
          .all(resume.current_version_id);
      }

      res.json({
        candidate: {
          name: user.name,
          email: user.email,
          targetRole: profile?.target_role_name || null,
          targetCompanyName: profile?.target_company_name || '',
          degree: profile?.degree || '',
          college: profile?.college || '',
        },
        githubAttributionDisclaimer:
          'Public repository checks verify repository accessibility, language composition, and recent commit activity; they do not independently certify sole authorship.',
        githubProofOfWork,
        verifiedSkills,
        codingAchievements,
        completedMilestones: completedRoadmap,
        resumeProjects,
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to load verified portfolio.');
    }
  });

  // --- Notification Center & Preferences ---
  router.get('/notifications', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const notifications = db
        .prepare(
          `SELECT id, category, title, body, action_url, channel, is_read, created_at, read_at
           FROM notifications
           WHERE user_id = ?
           ORDER BY created_at DESC LIMIT 50`
        )
        .all(userId) as Array<Record<string, unknown>>;

      const unreadCount = notifications.filter((n) => !n.is_read).length;
      const preferences = getNotificationPreferences(userId);

      res.json({
        notifications: notifications.map((n) => ({
          ...n,
          is_read: Boolean(n.is_read),
        })),
        unreadCount,
        preferences,
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to fetch notifications.');
    }
  });

  router.post('/notifications/:id/read', requireAuth, (req, res) => {
    try {
      const result = db
        .prepare(
          "UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE id = ? AND user_id = ?"
        )
        .run(req.params.id, req.user!.id);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      sendRouteError(res, err, 'Failed to mark notification read.');
    }
  });

  router.post('/notifications/read-all', requireAuth, (req, res) => {
    try {
      db.prepare(
        "UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE user_id = ? AND is_read = 0"
      ).run(req.user!.id);
      res.json({ ok: true });
    } catch (err) {
      sendRouteError(res, err, 'Failed to mark all notifications read.');
    }
  });

  router.get('/notifications/preferences', requireAuth, (req, res) => {
    res.json({ preferences: getNotificationPreferences(req.user!.id) });
  });

  router.put('/notifications/preferences', requireAuth, (req, res) => {
    try {
      const parsed = UpdateNotifPrefsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notification preferences.' });
        return;
      }

      db.prepare(
        `INSERT INTO notification_preferences (user_id, in_app_enabled, email_enabled, muted_categories_json, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET
           in_app_enabled = excluded.in_app_enabled,
           email_enabled = excluded.email_enabled,
           muted_categories_json = excluded.muted_categories_json,
           updated_at = datetime('now')`
      ).run(
        req.user!.id,
        parsed.data.inAppEnabled ? 1 : 0,
        parsed.data.emailEnabled ? 1 : 0,
        JSON.stringify(parsed.data.mutedCategories as NotificationCategory[])
      );

      res.json({ preferences: getNotificationPreferences(req.user!.id) });
    } catch (err) {
      sendRouteError(res, err, 'Failed to update notification preferences.');
    }
  });

  router.post(
    '/notifications/process-queue',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (_req, res) => {
      try {
        const result = processNotificationQueue();
        res.json(result);
      } catch (err) {
        sendRouteError(res, err, 'Failed to process notification delivery queue.');
      }
    }
  );

  return router;
}
