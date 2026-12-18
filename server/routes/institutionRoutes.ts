import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { requireAuth, requireRole, sendRouteError } from '../lib/security.ts';
import { enqueueNotification } from '../services/notificationService.ts';

const CreateInstitutionSchema = z.object({
  name: z.string().trim().min(2).max(160),
  domain: z.string().trim().max(120).optional(),
  city: z.string().trim().max(100).optional(),
  code: z.string().trim().min(2).max(24).optional(),
});

const CreateDeptSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(20),
});

const CreateYearSchema = z.object({
  label: z.string().trim().min(4).max(24),
  isActive: z.boolean().optional(),
});

const CreateBatchSchema = z.object({
  name: z.string().trim().min(2).max(80),
  departmentId: z.string().optional(),
  academicYearId: z.string().optional(),
});

const CreateInviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(['candidate', 'mentor', 'placement_officer', 'institution_admin']).optional(),
  departmentId: z.string().optional(),
  batchId: z.string().optional(),
});

const AcceptInviteSchema = z.object({
  inviteCode: z.string().trim().min(4).max(64),
  rollNumber: z.string().trim().max(40).optional(),
});

const AssignMentorSchema = z.object({
  mentorId: z.string().trim().min(1),
});

const CreateCustomRoleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  level: z.string().trim().min(2).max(40).optional(),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().min(10).max(600),
  skills: z
    .array(
      z.object({
        skillId: z.string().trim().min(1),
        importance: z.number().int().min(1).max(5),
        expectedDepth: z.enum(['aware', 'working', 'strong']),
      })
    )
    .min(1)
    .max(15),
});

function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createInstitutionRouter(): express.Router {
  const router = express.Router();

  router.post(
    '/institutions',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const parsed = CreateInstitutionSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid institution input.' });
          return;
        }

        const caller = req.user!;
        const id = crypto.randomUUID();
        const rawCode =
          parsed.data.code?.toUpperCase().replace(/[^A-Z0-9-]/g, '') ||
          `INST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        db.exec('BEGIN');
        try {
          db.prepare(
            `INSERT INTO institutions (id, name, domain, city, code, created_by)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            id,
            parsed.data.name,
            parsed.data.domain || '',
            parsed.data.city || '',
            rawCode,
            caller.id
          );

          db.prepare("UPDATE users SET institution_id = ?, updated_at = datetime('now') WHERE id = ?").run(
            id,
            caller.id
          );
          logAudit(caller.id, 'create_institution', 'institutions', id);
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        const institution = db.prepare('SELECT * FROM institutions WHERE id = ?').get(id);
        res.status(201).json({ institution });
      } catch (err) {
        sendRouteError(res, err, 'Failed to create institution.');
      }
    }
  );

  router.get(
    '/institutions/current',
    requireAuth,
    requireRole('mentor', 'placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.json({
            institution: null,
            departments: [],
            academicYears: [],
            batches: [],
            mentors: [],
            customRoles: [],
          });
          return;
        }

        const institution = db.prepare('SELECT * FROM institutions WHERE id = ?').get(instId);
        const departments = db
          .prepare('SELECT * FROM departments WHERE institution_id = ? ORDER BY name ASC')
          .all(instId);
        const academicYears = db
          .prepare('SELECT * FROM academic_years WHERE institution_id = ? ORDER BY label DESC')
          .all(instId);
        const batches = db
          .prepare(
            `SELECT b.*, d.name as department_name, ay.label as academic_year_label
             FROM batches b
             LEFT JOIN departments d ON d.id = b.department_id
             LEFT JOIN academic_years ay ON ay.id = b.academic_year_id
             WHERE b.institution_id = ?
             ORDER BY b.created_at DESC`
          )
          .all(instId);
        const mentors = db
          .prepare(
            `SELECT u.id, u.name, u.email, COALESCE(mp.headline, '') as headline
             FROM users u
             LEFT JOIN mentor_profiles mp ON mp.user_id = u.id
             WHERE u.institution_id = ? AND u.role IN ('mentor','institution_admin','placement_officer') AND u.deleted_at IS NULL
             ORDER BY u.name ASC`
          )
          .all(instId);
        const customRoles = db
          .prepare('SELECT * FROM roles WHERE institution_id = ? AND is_custom = 1 ORDER BY name ASC')
          .all(instId);

        res.json({ institution, departments, academicYears, batches, mentors, customRoles });
      } catch (err) {
        sendRouteError(res, err, 'Failed to fetch institution configuration.');
      }
    }
  );

  router.get(
    '/institutions/roles',
    requireAuth,
    requireRole('mentor', 'placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        const customRoles = instId
          ? db.prepare('SELECT * FROM roles WHERE institution_id = ? AND is_custom = 1 ORDER BY name ASC').all(instId)
          : [];
        const allSkills = db.prepare('SELECT id, name, category FROM skills ORDER BY name ASC').all();
        res.json({ customRoles, availableSkills: allSkills });
      } catch (err) {
        sendRouteError(res, err, 'Failed to fetch custom institutional roles.');
      }
    }
  );

  router.post(
    '/institutions/roles',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.status(400).json({ error: 'Create or join an institution before adding custom roles.' });
          return;
        }
        const parsed = CreateCustomRoleSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid custom role.' });
          return;
        }

        const roleId = `role_inst_${crypto.randomBytes(5).toString('hex')}`;
        db.exec('BEGIN');
        try {
          db.prepare(
            `INSERT INTO roles (id, name, level, category, description, institution_id, is_custom)
             VALUES (?, ?, ?, ?, ?, ?, 1)`
          ).run(
            roleId,
            parsed.data.name,
            parsed.data.level || 'entry',
            parsed.data.category,
            parsed.data.description,
            instId
          );

          const rsInsert = db.prepare(
            `INSERT OR REPLACE INTO role_skills (role_id, skill_id, importance, expected_depth)
             VALUES (?, ?, ?, ?)`
          );
          for (const sk of parsed.data.skills) {
            rsInsert.run(roleId, sk.skillId, sk.importance, sk.expectedDepth);
          }

          logAudit(req.user!.id, 'create_institution_role', 'roles', roleId);
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(roleId);
        res.status(201).json({ role });
      } catch (err) {
        sendRouteError(res, err, 'Failed to create custom role.');
      }
    }
  );

  router.post(
    '/institutions/departments',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.status(400).json({ error: 'Create or join an institution first.' });
          return;
        }
        const parsed = CreateDeptSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid department.' });
          return;
        }
        const id = crypto.randomUUID();
        db.prepare(
          'INSERT INTO departments (id, institution_id, name, code) VALUES (?, ?, ?, ?)'
        ).run(id, instId, parsed.data.name, parsed.data.code.toUpperCase());
        res.status(201).json({ department: db.prepare('SELECT * FROM departments WHERE id = ?').get(id) });
      } catch (err) {
        sendRouteError(res, err, 'Failed to add department.');
      }
    }
  );

  router.post(
    '/institutions/academic-years',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.status(400).json({ error: 'Create or join an institution first.' });
          return;
        }
        const parsed = CreateYearSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid academic year.' });
          return;
        }
        const id = crypto.randomUUID();
        db.prepare(
          'INSERT INTO academic_years (id, institution_id, label, is_active) VALUES (?, ?, ?, ?)'
        ).run(id, instId, parsed.data.label, parsed.data.isActive === false ? 0 : 1);
        res.status(201).json({ academicYear: db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id) });
      } catch (err) {
        sendRouteError(res, err, 'Failed to add academic year.');
      }
    }
  );

  router.post(
    '/institutions/batches',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.status(400).json({ error: 'Create or join an institution first.' });
          return;
        }
        const parsed = CreateBatchSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch.' });
          return;
        }
        const id = crypto.randomUUID();
        db.prepare(
          'INSERT INTO batches (id, institution_id, department_id, academic_year_id, name) VALUES (?, ?, ?, ?, ?)'
        ).run(
          id,
          instId,
          parsed.data.departmentId || null,
          parsed.data.academicYearId || null,
          parsed.data.name
        );
        res.status(201).json({ batch: db.prepare('SELECT * FROM batches WHERE id = ?').get(id) });
      } catch (err) {
        sendRouteError(res, err, 'Failed to create cohort batch.');
      }
    }
  );

  router.post(
    '/institutions/invitations',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.status(400).json({ error: 'Create or join an institution before sending invitations.' });
          return;
        }
        const parsed = CreateInviteSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid invitation payload.' });
          return;
        }
        const id = crypto.randomUUID();
        const inviteCode = `CM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        db.prepare(
          `INSERT INTO institution_invitations (id, institution_id, email, role, department_id, batch_id, invite_code, invited_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          instId,
          parsed.data.email.toLowerCase(),
          parsed.data.role || 'candidate',
          parsed.data.departmentId || null,
          parsed.data.batchId || null,
          inviteCode,
          req.user!.id
        );

        logAudit(req.user!.id, 'create_institution_invitation', 'institution_invitations', id);
        res.status(201).json({
          invitation: db.prepare('SELECT * FROM institution_invitations WHERE id = ?').get(id),
        });
      } catch (err) {
        sendRouteError(res, err, 'Failed to issue institution invitation.');
      }
    }
  );

  router.get(
    '/institutions/invitations',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        if (!instId) {
          res.json({ invitations: [] });
          return;
        }
        const invitations = db
          .prepare(
            `SELECT inv.*, d.name as department_name, b.name as batch_name
             FROM institution_invitations inv
             LEFT JOIN departments d ON d.id = inv.department_id
             LEFT JOIN batches b ON b.id = inv.batch_id
             WHERE inv.institution_id = ?
             ORDER BY inv.created_at DESC LIMIT 50`
          )
          .all(instId);
        res.json({ invitations });
      } catch (err) {
        sendRouteError(res, err, 'Failed to load invitations.');
      }
    }
  );

  router.delete(
    '/institutions/invitations/:id',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const instId = req.user!.institution_id;
        const result = db
          .prepare("UPDATE institution_invitations SET status = 'revoked' WHERE id = ? AND institution_id = ?")
          .run(req.params.id, instId);
        if (result.changes === 0) {
          res.status(404).json({ error: 'Invitation not found inside your institution.' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        sendRouteError(res, err, 'Failed to revoke invitation.');
      }
    }
  );

  router.post('/institutions/accept-invite', requireAuth, (req, res) => {
    try {
      const parsed = AcceptInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid invite code.' });
        return;
      }

      const caller = req.user!;
      const inv = db
        .prepare("SELECT * FROM institution_invitations WHERE invite_code = ? AND status = 'pending'")
        .get(parsed.data.inviteCode.toUpperCase()) as
        | {
            id: string;
            institution_id: string;
            email: string;
            role: string;
            department_id: string | null;
            batch_id: string | null;
          }
        | undefined;

      if (!inv) {
        res.status(404).json({ error: 'Invitation code is invalid, revoked, or already claimed.' });
        return;
      }

      if (inv.email && inv.email !== caller.email.toLowerCase()) {
        res.status(403).json({
          error: `This invitation is issued to ${inv.email}. Sign in with that account to accept it.`,
        });
        return;
      }

      db.exec('BEGIN');
      try {
        db.prepare(
          `UPDATE users
           SET institution_id = ?,
               role = CASE WHEN role = 'candidate' THEN ? ELSE role END,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(inv.institution_id, inv.role, caller.id);

        if (inv.role === 'candidate') {
          db.prepare(
            `INSERT INTO enrollments (id, user_id, institution_id, department_id, batch_id, roll_number, status)
             VALUES (?, ?, ?, ?, ?, ?, 'active')
             ON CONFLICT(user_id, institution_id) DO UPDATE SET
               department_id = COALESCE(excluded.department_id, enrollments.department_id),
               batch_id = COALESCE(excluded.batch_id, enrollments.batch_id),
               roll_number = COALESCE(NULLIF(excluded.roll_number, ''), enrollments.roll_number)`
          ).run(
            crypto.randomUUID(),
            caller.id,
            inv.institution_id,
            inv.department_id,
            inv.batch_id,
            parsed.data.rollNumber || ''
          );
        }

        db.prepare(
          "UPDATE institution_invitations SET status = 'accepted', accepted_at = datetime('now') WHERE id = ?"
        ).run(inv.id);

        logAudit(caller.id, 'accept_institution_invitation', 'enrollments', inv.institution_id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const inst = db.prepare('SELECT id, name, code FROM institutions WHERE id = ?').get(inv.institution_id);
      res.json({ ok: true, institution: inst, assignedRole: inv.role });
    } catch (err) {
      sendRouteError(res, err, 'Failed to accept institution invitation.');
    }
  });

  router.get(
    '/institutions/students',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const caller = req.user!;
        const instScope = caller.role === 'super_admin' && !caller.institution_id ? null : caller.institution_id;
        if (!instScope && caller.role !== 'super_admin') {
          res.json({ students: [] });
          return;
        }

        const q = typeof req.query.q === 'string' ? `%${req.query.q.trim().toLowerCase()}%` : '%';
        const deptId = typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';
        const batchId = typeof req.query.batchId === 'string' ? req.query.batchId.trim() : '';

        const students = db
          .prepare(
            `SELECT u.id, u.name, u.email, u.institution_id,
                    e.roll_number, e.status as enrollment_status, e.department_id, e.batch_id,
                    d.name as department_name, b.name as batch_name,
                    p.target_role_id, r.name as target_role_name, p.grad_year,
                    pp.handle as passport_handle, pp.credential_id as passport_credential_id,
                    pp.credential_status as passport_status,
                    (SELECT MAX(rfr.score)
                     FROM resumes rs JOIN resume_versions rv ON rv.resume_id = rs.id
                     JOIN role_fit_reports rfr ON rfr.version_id = rv.id
                     WHERE rs.user_id = u.id) as latest_resume_score,
                    (SELECT MAX(rp.overall_score)
                     FROM interview_sessions iss JOIN reports rp ON rp.session_id = iss.id
                     WHERE iss.user_id = u.id) as best_interview_score,
                    (SELECT ma.mentor_id FROM mentor_assignments ma WHERE ma.student_id = u.id AND ma.status = 'active' LIMIT 1) as assigned_mentor_id,
                    (SELECT mu.name FROM mentor_assignments ma JOIN users mu ON mu.id = ma.mentor_id WHERE ma.student_id = u.id AND ma.status = 'active' LIMIT 1) as assigned_mentor_name
             FROM users u
             LEFT JOIN enrollments e ON e.user_id = u.id AND (? IS NULL OR e.institution_id = ?)
             LEFT JOIN departments d ON d.id = e.department_id
             LEFT JOIN batches b ON b.id = e.batch_id
             LEFT JOIN profiles p ON p.user_id = u.id
             LEFT JOIN roles r ON r.id = p.target_role_id
             LEFT JOIN passports pp ON pp.user_id = u.id
             WHERE u.role = 'candidate'
               AND u.deleted_at IS NULL
               AND (? IS NULL OR u.institution_id = ?)
               AND (LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(e.roll_number, '')) LIKE ?)
               AND (? = '' OR e.department_id = ?)
               AND (? = '' OR e.batch_id = ?)
             ORDER BY u.created_at DESC
             LIMIT 100`
          )
          .all(
            instScope,
            instScope,
            instScope,
            instScope,
            q,
            q,
            q,
            deptId,
            deptId,
            batchId,
            batchId
          );

        res.json({ students });
      } catch (err) {
        sendRouteError(res, err, 'Failed to fetch institution student directory.');
      }
    }
  );

  router.post(
    '/institutions/enrollments/:userId/assign-mentor',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const parsed = AssignMentorSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'mentorId is required.' });
          return;
        }

        const caller = req.user!;
        const studentId = req.params.userId;
        const student = db
          .prepare('SELECT id, name, institution_id FROM users WHERE id = ? AND deleted_at IS NULL')
          .get(studentId) as { id: string; name: string; institution_id: string | null } | undefined;
        const mentor = db
          .prepare('SELECT id, name, role, institution_id FROM users WHERE id = ? AND deleted_at IS NULL')
          .get(parsed.data.mentorId) as
          | { id: string; name: string; role: string; institution_id: string | null }
          | undefined;

        if (!student || !mentor) {
          res.status(404).json({ error: 'Student or mentor user not found.' });
          return;
        }

        if (
          caller.role !== 'super_admin' &&
          caller.institution_id &&
          (student.institution_id !== caller.institution_id ||
            mentor.institution_id !== caller.institution_id)
        ) {
          res.status(403).json({
            error: 'Tenant isolation violation: student and mentor must belong to your institution.',
          });
          return;
        }

        db.prepare(
          `INSERT INTO mentor_assignments (id, mentor_id, student_id, institution_id, status, assigned_by)
           VALUES (?, ?, ?, ?, 'active', ?)
           ON CONFLICT(mentor_id, student_id) DO UPDATE SET
             status = 'active',
             assigned_by = excluded.assigned_by,
             assigned_at = datetime('now')`
        ).run(
          crypto.randomUUID(),
          mentor.id,
          student.id,
          caller.institution_id ?? student.institution_id,
          caller.id
        );

        enqueueNotification({
          userId: student.id,
          category: 'mentor',
          title: 'Mentor Assigned',
          body: `${mentor.name} has been assigned as your career mentor.`,
          dedupeKey: `mentor_assign:${student.id}:${mentor.id}`,
        });
        enqueueNotification({
          userId: mentor.id,
          category: 'mentor',
          title: 'New Mentee Assigned',
          body: `${student.name} was assigned to your mentoring cohort.`,
          dedupeKey: `mentee_assign:${mentor.id}:${student.id}`,
        });

        logAudit(caller.id, 'assign_mentor', 'mentor_assignments', `${mentor.id}:${student.id}`);
        res.json({ ok: true, mentorId: mentor.id, studentId: student.id });
      } catch (err) {
        sendRouteError(res, err, 'Failed to assign mentor.');
      }
    }
  );

  router.get(
    '/institutions/analytics/export',
    requireAuth,
    requireRole('placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const caller = req.user!;
        const instScope = caller.role === 'super_admin' ? null : caller.institution_id;

        const rows = db
          .prepare(
            `SELECT u.name, u.email, COALESCE(e.roll_number, '') as roll_number,
                    COALESCE(d.name, 'Unassigned') as department,
                    COALESCE(r.name, 'Not Set') as target_role,
                    COALESCE((SELECT MAX(rfr.score) FROM resumes rs JOIN resume_versions rv ON rv.resume_id = rs.id JOIN role_fit_reports rfr ON rfr.version_id = rv.id WHERE rs.user_id = u.id), 0) as resume_score,
                    COALESCE((SELECT ROUND(MAX(rp.overall_score), 1) FROM interview_sessions iss JOIN reports rp ON rp.session_id = iss.id WHERE iss.user_id = u.id), 0) as interview_score,
                    (SELECT COUNT(*) FROM coding_submissions cs WHERE cs.user_id = u.id) as coding_attempts
             FROM users u
             LEFT JOIN enrollments e ON e.user_id = u.id
             LEFT JOIN departments d ON d.id = e.department_id
             LEFT JOIN profiles p ON p.user_id = u.id
             LEFT JOIN roles r ON r.id = p.target_role_id
             WHERE u.role = 'candidate' AND u.deleted_at IS NULL
               AND (? IS NULL OR u.institution_id = ?)
             ORDER BY u.name ASC`
          )
          .all(instScope, instScope) as Array<Record<string, unknown>>;

        const headers = [
          'Name',
          'Email',
          'Roll Number',
          'Department',
          'Target Role',
          'Resume Role-Fit Score',
          'Best Interview Score',
          'Coding Submissions',
        ];
        const lines = [
          headers.join(','),
          ...rows.map((row) =>
            [
              sanitizeCsvCell(row.name),
              sanitizeCsvCell(row.email),
              sanitizeCsvCell(row.roll_number),
              sanitizeCsvCell(row.department),
              sanitizeCsvCell(row.target_role),
              sanitizeCsvCell(row.resume_score),
              sanitizeCsvCell(row.interview_score),
              sanitizeCsvCell(row.coding_attempts),
            ].join(',')
          ),
        ];

        logAudit(caller.id, 'export_institution_csv', 'enrollments', instScope || 'global');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="careermentor-cohort-report.csv"');
        res.send(lines.join('\n'));
      } catch (err) {
        sendRouteError(res, err, 'Failed to export cohort CSV.');
      }
    }
  );

  return router;
}
