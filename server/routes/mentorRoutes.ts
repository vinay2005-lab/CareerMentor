import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { requireAuth, requireRole, sendRouteError } from '../lib/security.ts';
import {
  getCareerIntelligenceProfile,
  syncCareerIntelligence,
} from '../services/careerIntelligence.ts';
import { enqueueNotification } from '../services/notificationService.ts';
import { safeSyncUserPassport } from '../services/passportSync.ts';

const UpdateMentorProfileSchema = z.object({
  headline: z.string().trim().max(160),
  specialties: z.array(z.string().trim().min(1).max(60)).max(15),
  yearsExperience: z.number().int().min(0).max(60),
  availability: z.array(z.string().trim().max(80)).max(14),
  bio: z.string().trim().max(2000),
});

const ScheduleSessionSchema = z.object({
  studentId: z.string().trim().min(1),
  scheduledFor: z.string().trim().min(4).max(80),
  durationMins: z.number().int().min(15).max(120).optional(),
  topic: z.string().trim().min(3).max(200),
});

const UpdateSessionSchema = z.object({
  status: z.enum(['scheduled', 'completed', 'cancelled']),
  meetingNotes: z.string().trim().max(3000).optional(),
});

const MentorFeedbackSchema = z.object({
  studentId: z.string().trim().min(1),
  targetType: z.enum(['resume', 'interview', 'competency', 'general']),
  targetRefId: z.string().trim().max(120).optional(),
  rating: z.number().min(0).max(100).optional(),
  decision: z.enum(['approved', 'changes_requested', 'noted', 'overridden']),
  comment: z.string().trim().min(3, 'Feedback comment is required.').max(2500),
  isPrivate: z.boolean().optional(),
  assignedTaskTitle: z.string().trim().max(160).optional(),
  assignedTaskDescription: z.string().trim().max(1000).optional(),
});

function canMentorAccessStudent(caller: { id: string; role: string; institution_id: string | null }, studentId: string): {
  allowed: boolean;
  reason?: string;
} {
  const student = db
    .prepare('SELECT id, institution_id FROM users WHERE id = ? AND deleted_at IS NULL')
    .get(studentId) as { id: string; institution_id: string | null } | undefined;
  if (!student) return { allowed: false, reason: 'Student not found.' };

  if (caller.role === 'super_admin') return { allowed: true };

  if (caller.role === 'institution_admin' || caller.role === 'placement_officer') {
    if (!caller.institution_id || student.institution_id === caller.institution_id) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Cross-institution access denied.' };
  }

  // Strictly assigned or explicitly same-institution mentee for mentors
  const assignment = db
    .prepare("SELECT id FROM mentor_assignments WHERE mentor_id = ? AND student_id = ? AND status = 'active'")
    .get(caller.id, studentId);
  if (assignment) return { allowed: true };

  if (caller.institution_id && student.institution_id === caller.institution_id) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'You are not assigned to this student.' };
}

export function createMentorRouter(): express.Router {
  const router = express.Router();

  router.get(
    '/mentor/profile',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const row = db
          .prepare('SELECT * FROM mentor_profiles WHERE user_id = ?')
          .get(req.user!.id) as
          | {
              user_id: string;
              headline: string;
              specialties_json: string;
              years_experience: number;
              availability_json: string;
              bio: string;
              updated_at: string;
            }
          | undefined;

        res.json({
          profile: row
            ? {
                headline: row.headline,
                specialties: JSON.parse(row.specialties_json || '[]'),
                yearsExperience: row.years_experience,
                availability: JSON.parse(row.availability_json || '[]'),
                bio: row.bio,
                updatedAt: row.updated_at,
              }
            : {
                headline: '',
                specialties: [],
                yearsExperience: 0,
                availability: [],
                bio: '',
                updatedAt: null,
              },
        });
      } catch (err) {
        sendRouteError(res, err, 'Failed to fetch mentor profile.');
      }
    }
  );

  router.put(
    '/mentor/profile',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const parsed = UpdateMentorProfileSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid mentor profile.' });
          return;
        }
        db.prepare(
          `INSERT INTO mentor_profiles (user_id, headline, specialties_json, years_experience, availability_json, bio, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(user_id) DO UPDATE SET
             headline = excluded.headline,
             specialties_json = excluded.specialties_json,
             years_experience = excluded.years_experience,
             availability_json = excluded.availability_json,
             bio = excluded.bio,
             updated_at = datetime('now')`
        ).run(
          req.user!.id,
          parsed.data.headline,
          JSON.stringify(parsed.data.specialties),
          parsed.data.yearsExperience,
          JSON.stringify(parsed.data.availability),
          parsed.data.bio
        );
        res.json({ ok: true });
      } catch (err) {
        sendRouteError(res, err, 'Failed to update mentor profile.');
      }
    }
  );

  router.get(
    '/mentor/students',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const caller = req.user!;
        const students = db
          .prepare(
            `SELECT DISTINCT u.id, u.name, u.email,
                    p.target_role_id, r.name as target_role_name, p.target_company_name,
                    COALESCE((SELECT ma.status FROM mentor_assignments ma WHERE ma.mentor_id = ? AND ma.student_id = u.id LIMIT 1), 'institution_cohort') as assignment_status,
                    COALESCE((SELECT MAX(rfr.score) FROM resumes rs JOIN resume_versions rv ON rv.resume_id = rs.id JOIN role_fit_reports rfr ON rfr.version_id = rv.id WHERE rs.user_id = u.id), 0) as latest_resume_score,
                    COALESCE((SELECT ROUND(MAX(rp.overall_score), 1) FROM interview_sessions iss JOIN reports rp ON rp.session_id = iss.id WHERE iss.user_id = u.id), 0) as best_interview_score
             FROM users u
             LEFT JOIN mentor_assignments ma ON ma.student_id = u.id AND ma.mentor_id = ?
             LEFT JOIN profiles p ON p.user_id = u.id
             LEFT JOIN roles r ON r.id = p.target_role_id
             WHERE u.role = 'candidate' AND u.deleted_at IS NULL
               AND (
                 ma.id IS NOT NULL
                 OR (? = 'super_admin')
                 OR (? IS NOT NULL AND u.institution_id = ?)
               )
             ORDER BY u.name ASC LIMIT 80`
          )
          .all(caller.id, caller.id, caller.role, caller.institution_id, caller.institution_id);

        const sessions = db
          .prepare(
            `SELECT ms.*, u.name as student_name, u.email as student_email
             FROM mentor_sessions ms
             JOIN users u ON u.id = ms.student_id
             WHERE ms.mentor_id = ?
             ORDER BY ms.scheduled_for ASC`
          )
          .all(caller.id);

        res.json({ students, sessions });
      } catch (err) {
        sendRouteError(res, err, 'Failed to load mentee roster.');
      }
    }
  );

  router.get(
    '/mentor/students/:studentId/brief',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const caller = req.user!;
        const studentId = req.params.studentId;
        const access = canMentorAccessStudent(caller, studentId);
        if (!access.allowed) {
          res.status(403).json({ error: access.reason || 'Access denied.' });
          return;
        }

        const student = db
          .prepare('SELECT id, name, email, institution_id, created_at FROM users WHERE id = ?')
          .get(studentId);
        const profile = db
          .prepare(
            `SELECT p.*, r.name as target_role_name
             FROM profiles p LEFT JOIN roles r ON r.id = p.target_role_id
             WHERE p.user_id = ?`
          )
          .get(studentId);

        const intelligence = getCareerIntelligenceProfile(studentId);
        const latestResume = db
          .prepare(
            `SELECT rv.id, rv.version_no, rv.parsed_json, rv.is_baseline, rfr.score, rfr.passed
             FROM resumes rs
             JOIN resume_versions rv ON rv.id = rs.current_version_id
             LEFT JOIN role_fit_reports rfr ON rfr.version_id = rv.id
             WHERE rs.user_id = ?
             ORDER BY rfr.created_at DESC LIMIT 1`
          )
          .get(studentId) as
          | {
              id: string;
              version_no: number;
              parsed_json: string;
              is_baseline: number;
              score: number | null;
              passed: number | null;
            }
          | undefined;

        const feedbackHistory = db
          .prepare(
            `SELECT mf.*, u.name as mentor_name
             FROM mentor_feedback mf
             JOIN users u ON u.id = mf.mentor_id
             WHERE mf.student_id = ?
               AND (mf.is_private = 0 OR mf.mentor_id = ?)
             ORDER BY mf.created_at DESC LIMIT 30`
          )
          .all(studentId, caller.id);

        const sessions = db
          .prepare(
            `SELECT ms.*, u.name as mentor_name
             FROM mentor_sessions ms
             JOIN users u ON u.id = ms.mentor_id
             WHERE ms.student_id = ?
             ORDER BY ms.scheduled_for DESC LIMIT 20`
          )
          .all(studentId);

        const preparationBrief = {
          topWeakestSkills: [...intelligence.skills]
            .sort((a, b) => a.verified_proficiency - b.verified_proficiency)
            .slice(0, 3)
            .map((s) => `${s.skill_name} (${s.verified_proficiency}% verified)`),
          inconsistenciesCount: intelligence.inconsistencies.length,
          suggestedAgenda: [
            intelligence.inconsistencies[0]
              ? `Verify resume claim for ${intelligence.inconsistencies[0].skill} via whiteboard probe.`
              : 'Review core target role proficiency calibration.',
            'Audit latest coding/mock interview evidence and agree on next milestone.',
          ],
        };

        res.json({
          student,
          profile,
          intelligence,
          latestResume: latestResume
            ? {
                ...latestResume,
                parsed: JSON.parse(latestResume.parsed_json),
              }
            : null,
          feedbackHistory,
          sessions,
          preparationBrief,
        });
      } catch (err) {
        sendRouteError(res, err, 'Failed to load student mentor brief.');
      }
    }
  );

  router.post(
    '/mentor/sessions',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const parsed = ScheduleSessionSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid session details.' });
          return;
        }
        const caller = req.user!;
        const access = canMentorAccessStudent(caller, parsed.data.studentId);
        if (!access.allowed) {
          res.status(403).json({ error: access.reason || 'Access denied.' });
          return;
        }

        const id = crypto.randomUUID();
        db.prepare(
          `INSERT INTO mentor_sessions (id, mentor_id, student_id, scheduled_for, duration_mins, topic, status)
           VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`
        ).run(
          id,
          caller.id,
          parsed.data.studentId,
          parsed.data.scheduledFor,
          parsed.data.durationMins || 30,
          parsed.data.topic
        );

        enqueueNotification({
          userId: parsed.data.studentId,
          category: 'mentor',
          title: '1-on-1 Mentoring Session Scheduled',
          body: `${caller.name} scheduled "${parsed.data.topic}" for ${parsed.data.scheduledFor}.`,
          dedupeKey: `mentor_session:${id}`,
        });

        logAudit(caller.id, 'schedule_mentor_session', 'mentor_sessions', id);
        res.status(201).json({ session: db.prepare('SELECT * FROM mentor_sessions WHERE id = ?').get(id) });
      } catch (err) {
        sendRouteError(res, err, 'Failed to schedule mentor session.');
      }
    }
  );

  router.put(
    '/mentor/sessions/:id',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const parsed = UpdateSessionSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid session update.' });
          return;
        }
        const row = db
          .prepare('SELECT id, mentor_id FROM mentor_sessions WHERE id = ?')
          .get(req.params.id) as { id: string; mentor_id: string } | undefined;
        if (!row) {
          res.status(404).json({ error: 'Mentor session not found.' });
          return;
        }
        if (row.mentor_id !== req.user!.id && req.user!.role !== 'super_admin') {
          res.status(403).json({ error: 'Only the owning mentor can update this session.' });
          return;
        }

        db.prepare(
          'UPDATE mentor_sessions SET status = ?, meeting_notes = COALESCE(?, meeting_notes) WHERE id = ?'
        ).run(parsed.data.status, parsed.data.meetingNotes ?? null, row.id);

        res.json({ session: db.prepare('SELECT * FROM mentor_sessions WHERE id = ?').get(row.id) });
      } catch (err) {
        sendRouteError(res, err, 'Failed to update mentor session.');
      }
    }
  );

  router.post(
    '/mentor/feedback',
    requireAuth,
    requireRole('mentor', 'institution_admin', 'placement_officer', 'super_admin'),
    (req, res) => {
      try {
        const parsed = MentorFeedbackSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid feedback payload.' });
          return;
        }
        const caller = req.user!;
        const access = canMentorAccessStudent(caller, parsed.data.studentId);
        if (!access.allowed) {
          res.status(403).json({ error: access.reason || 'Access denied.' });
          return;
        }

        const id = crypto.randomUUID();
        db.exec('BEGIN');
        try {
          db.prepare(
            `INSERT INTO mentor_feedback (id, mentor_id, student_id, target_type, target_ref_id, rating, decision, comment, is_private)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            id,
            caller.id,
            parsed.data.studentId,
            parsed.data.targetType,
            parsed.data.targetRefId || '',
            typeof parsed.data.rating === 'number' ? Math.round(parsed.data.rating) : null,
            parsed.data.decision,
            parsed.data.comment,
            parsed.data.isPrivate ? 1 : 0
          );

          if (parsed.data.assignedTaskTitle?.trim()) {
            let roadmap = db
              .prepare('SELECT id FROM career_roadmaps WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
              .get(parsed.data.studentId) as { id: string } | undefined;
            if (!roadmap) {
              const rid = crypto.randomUUID();
              db.prepare(
                `INSERT INTO career_roadmaps (id, user_id, last_adapted_reason)
                 VALUES (?, ?, 'Created from mentor coaching task assignment.')`
              ).run(rid, parsed.data.studentId);
              roadmap = { id: rid };
            }
            db.prepare(
              `INSERT INTO roadmap_activities
               (id, roadmap_id, user_id, week_no, day_no, skill_id, activity_type, title, description, priority_reason, estimated_mins)
               VALUES (?, ?, ?, 1, 1, ?, 'assignment', ?, ?, ?, 30)`
            ).run(
              crypto.randomUUID(),
              roadmap.id,
              parsed.data.studentId,
              parsed.data.targetType === 'competency' && parsed.data.targetRefId
                ? parsed.data.targetRefId
                : null,
              parsed.data.assignedTaskTitle.trim(),
              parsed.data.assignedTaskDescription?.trim() || parsed.data.comment,
              `Assigned by Mentor ${caller.name}`
            );
          }

          logAudit(caller.id, 'submit_mentor_feedback', 'mentor_feedback', id);
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        if (parsed.data.targetType === 'competency') {
          syncCareerIntelligence(parsed.data.studentId);
        }
        safeSyncUserPassport(parsed.data.studentId);

        if (!parsed.data.isPrivate) {
          enqueueNotification({
            userId: parsed.data.studentId,
            category: 'mentor',
            title: `Mentor Feedback (${parsed.data.decision.replace('_', ' ')})`,
            body: `${caller.name}: ${parsed.data.comment.slice(0, 140)}`,
            dedupeKey: `mentor_fb:${id}`,
          });
        }

        res.status(201).json({
          feedback: db.prepare('SELECT * FROM mentor_feedback WHERE id = ?').get(id),
        });
      } catch (err) {
        sendRouteError(res, err, 'Failed to save mentor feedback.');
      }
    }
  );

  // Candidate-facing endpoint: strictly excludes mentor private notes!
  router.get('/mentor/my-feedback', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const feedback = db
        .prepare(
          `SELECT mf.id, mf.target_type, mf.target_ref_id, mf.rating, mf.decision, mf.comment, mf.created_at,
                  u.name as mentor_name
           FROM mentor_feedback mf
           JOIN users u ON u.id = mf.mentor_id
           WHERE mf.student_id = ? AND mf.is_private = 0
           ORDER BY mf.created_at DESC LIMIT 30`
        )
        .all(userId);

      const sessions = db
        .prepare(
          `SELECT ms.id, ms.scheduled_for, ms.duration_mins, ms.topic, ms.status, ms.meeting_notes,
                  u.name as mentor_name
           FROM mentor_sessions ms
           JOIN users u ON u.id = ms.mentor_id
           WHERE ms.student_id = ?
           ORDER BY ms.scheduled_for ASC`
        )
        .all(userId);

      const assignedMentors = db
        .prepare(
          `SELECT u.id, u.name, u.email, COALESCE(mp.headline, '') as headline, COALESCE(mp.bio, '') as bio
           FROM mentor_assignments ma
           JOIN users u ON u.id = ma.mentor_id
           LEFT JOIN mentor_profiles mp ON mp.user_id = u.id
           WHERE ma.student_id = ? AND ma.status = 'active'`
        )
        .all(userId);

      res.json({ feedback, sessions, assignedMentors });
    } catch (err) {
      sendRouteError(res, err, 'Failed to load mentor feedback.');
    }
  });

  return router;
}
