import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { logAudit } from '../gating.ts';
import { requireAuth, requireRole, sendRouteError } from '../lib/security.ts';
import { getCareerIntelligenceProfile } from '../services/careerIntelligence.ts';
import { enqueueNotification } from '../services/notificationService.ts';

const CreateDisputeSchema = z.object({
  explanationId: z.string().trim().min(1, 'explanationId is required.'),
  reason: z.string().trim().min(8, 'Provide a clear reason (minimum 8 characters).').max(1500),
  requestedCorrection: z.string().trim().max(1000).optional(),
});

const ResolveDisputeSchema = z.object({
  status: z.enum(['reviewed', 'corrected', 'rejected']),
  reviewerNotes: z.string().trim().min(3, 'Reviewer notes are required.').max(1500),
});

export function createIntelligenceRouter(): express.Router {
  const router = express.Router();

  router.get('/intelligence/profile', requireAuth, (req, res) => {
    try {
      const profile = getCareerIntelligenceProfile(req.user!.id);
      res.json(profile);
    } catch (err) {
      sendRouteError(res, err, 'Failed to build Career Intelligence profile.');
    }
  });

  router.get('/intelligence/explanations', requireAuth, (req, res) => {
    try {
      const userId = req.user!.id;
      const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
      const rows = (
        typeFilter
          ? db
              .prepare(
                `SELECT * FROM assessment_explanations
                 WHERE user_id = ? AND assessment_type = ?
                 ORDER BY evaluated_at DESC LIMIT 40`
              )
              .all(userId, typeFilter)
          : db
              .prepare(
                `SELECT * FROM assessment_explanations
                 WHERE user_id = ?
                 ORDER BY evaluated_at DESC LIMIT 40`
              )
              .all(userId)
      ) as Array<{
        id: string;
        assessment_type: string;
        reference_id: string;
        score: number;
        max_score: number;
        criteria_json: string;
        supporting_evidence_json: string;
        missing_evidence_json: string;
        explanation: string;
        confidence_level: string;
        model_version: string;
        rubric_version: string;
        evaluated_at: string;
      }>;

      const disputes = db
        .prepare(
          `SELECT d.*, ae.assessment_type, ae.score, ae.max_score
           FROM assessment_disputes d
           JOIN assessment_explanations ae ON ae.id = d.explanation_id
           WHERE d.user_id = ?
           ORDER BY d.created_at DESC`
        )
        .all(userId);

      res.json({
        explanations: rows.map((r) => ({
          id: r.id,
          assessment_type: r.assessment_type,
          reference_id: r.reference_id,
          score: r.score,
          max_score: r.max_score,
          criteria: JSON.parse(r.criteria_json || '[]'),
          supporting_evidence: JSON.parse(r.supporting_evidence_json || '[]'),
          missing_evidence: JSON.parse(r.missing_evidence_json || '[]'),
          explanation: r.explanation,
          confidence_level: r.confidence_level,
          model_version: r.model_version,
          rubric_version: r.rubric_version,
          evaluated_at: r.evaluated_at,
        })),
        disputes,
      });
    } catch (err) {
      sendRouteError(res, err, 'Failed to fetch assessment explanations.');
    }
  });

  router.post('/intelligence/disputes', requireAuth, (req, res) => {
    try {
      const parsed = CreateDisputeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid dispute input.' });
        return;
      }

      const userId = req.user!.id;
      const expl = db
        .prepare('SELECT id, assessment_type FROM assessment_explanations WHERE id = ? AND user_id = ?')
        .get(parsed.data.explanationId, userId) as { id: string; assessment_type: string } | undefined;

      if (!expl) {
        res.status(404).json({ error: 'Assessment explanation record not found.' });
        return;
      }

      const disputeId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO assessment_disputes (id, user_id, explanation_id, reason, requested_correction, status)
         VALUES (?, ?, ?, ?, ?, 'open')`
      ).run(
        disputeId,
        userId,
        expl.id,
        parsed.data.reason,
        parsed.data.requestedCorrection || ''
      );

      // Notify assigned mentor(s) if any
      const assignedMentors = db
        .prepare("SELECT mentor_id FROM mentor_assignments WHERE student_id = ? AND status = 'active'")
        .all(userId) as Array<{ mentor_id: string }>;
      for (const m of assignedMentors) {
        enqueueNotification({
          userId: m.mentor_id,
          category: 'assessment',
          title: 'Assessment Review Requested',
          body: `${req.user!.name} requested a rubric review for a ${expl.assessment_type} assessment.`,
          dedupeKey: `dispute:${disputeId}:${m.mentor_id}`,
        });
      }

      logAudit(userId, 'create_assessment_dispute', 'assessment_disputes', disputeId);

      const created = db
        .prepare('SELECT * FROM assessment_disputes WHERE id = ?')
        .get(disputeId);
      res.status(201).json({ dispute: created });
    } catch (err) {
      sendRouteError(res, err, 'Failed to file assessment dispute.');
    }
  });

  router.get(
    '/intelligence/disputes/queue',
    requireAuth,
    requireRole('mentor', 'placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const caller = req.user!;
        const instScope = caller.role === 'super_admin' ? null : caller.institution_id;
        const rows = db
          .prepare(
            `SELECT d.*, u.name as candidate_name, u.email as candidate_email, u.institution_id,
                    ae.assessment_type, ae.score, ae.max_score, ae.explanation
             FROM assessment_disputes d
             JOIN users u ON u.id = d.user_id
             JOIN assessment_explanations ae ON ae.id = d.explanation_id
             WHERE (? IS NULL OR u.institution_id = ?)
             ORDER BY CASE WHEN d.status = 'open' THEN 0 ELSE 1 END, d.created_at DESC
             LIMIT 50`
          )
          .all(instScope, instScope);
        res.json({ disputes: rows });
      } catch (err) {
        sendRouteError(res, err, 'Failed to load assessment dispute queue.');
      }
    }
  );

  router.post(
    '/intelligence/disputes/:id/resolve',
    requireAuth,
    requireRole('mentor', 'placement_officer', 'institution_admin', 'super_admin'),
    (req, res) => {
      try {
        const parsed = ResolveDisputeSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid resolution input.' });
          return;
        }

        const caller = req.user!;
        const row = db
          .prepare(
            `SELECT d.id, d.user_id, u.institution_id, ae.assessment_type
             FROM assessment_disputes d
             JOIN users u ON u.id = d.user_id
             JOIN assessment_explanations ae ON ae.id = d.explanation_id
             WHERE d.id = ?`
          )
          .get(req.params.id) as
          | { id: string; user_id: string; institution_id: string | null; assessment_type: string }
          | undefined;

        if (!row) {
          res.status(404).json({ error: 'Assessment dispute not found.' });
          return;
        }

        if (
          caller.role !== 'super_admin' &&
          caller.institution_id &&
          row.institution_id !== caller.institution_id
        ) {
          res.status(403).json({ error: 'Cross-institution dispute resolution is prohibited.' });
          return;
        }

        db.prepare(
          `UPDATE assessment_disputes
           SET status = ?, reviewer_id = ?, reviewer_notes = ?, resolved_at = datetime('now')
           WHERE id = ?`
        ).run(parsed.data.status, caller.id, parsed.data.reviewerNotes, row.id);

        enqueueNotification({
          userId: row.user_id,
          category: 'assessment',
          title: `Assessment Dispute ${parsed.data.status.toUpperCase()}`,
          body: `${caller.name} marked your ${row.assessment_type} review as "${parsed.data.status}": ${parsed.data.reviewerNotes.slice(0, 140)}`,
          dedupeKey: `dispute_resolved:${row.id}:${parsed.data.status}`,
        });

        logAudit(caller.id, 'resolve_assessment_dispute', 'assessment_disputes', row.id);

        const updated = db
          .prepare('SELECT * FROM assessment_disputes WHERE id = ?')
          .get(row.id);
        res.json({ dispute: updated });
      } catch (err) {
        sendRouteError(res, err, 'Failed to resolve dispute.');
      }
    }
  );

  return router;
}
