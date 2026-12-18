import crypto from 'node:crypto';
import { db } from './db.ts';
import type { StageId, StageStatus } from './types.ts';

export const ORDERED_STAGES: StageId[] = [
  'S1',
  'S2',
  'S3',
  'S4',
  'S5',
  'S6',
  'S7',
  'S8',
  'S9',
  'S10',
  'S11',
  'S12',
];

export const STAGE_META: Record<
  StageId,
  { name: string; entryCondition: string; exitCondition: string; group: string }
> = {
  S1: {
    name: 'Signup & Consent',
    entryCondition: 'None',
    exitCondition: 'Account created, consents saved',
    group: 'Foundation & Resume Gate',
  },
  S2: {
    name: 'Profile & Target',
    entryCondition: 'S1 done',
    exitCondition: 'Target role and company type chosen',
    group: 'Foundation & Resume Gate',
  },
  S3: {
    name: 'Resume Upload & Parse',
    entryCondition: 'S2 done',
    exitCondition: 'Parse confidence >= 80% or fields verified',
    group: 'Foundation & Resume Gate',
  },
  S4: {
    name: 'Role-Fit Scoring',
    entryCondition: 'S3 done',
    exitCondition: 'Role-fit report generated',
    group: 'Foundation & Resume Gate',
  },
  S5: {
    name: 'Resume Correction Gate',
    entryCondition: 'S4 done',
    exitCondition: 'Score >= 70, zero blockers, truthfulness confirmed',
    group: 'Foundation & Resume Gate',
  },
  S6: {
    name: 'Skill-Gap Analysis',
    entryCondition: 'S5 passed',
    exitCondition: 'Gap map viewed vs industry expectations',
    group: 'Skill Gaps & Preparation',
  },
  S7: {
    name: 'Learning Sprint',
    entryCondition: 'S6 done',
    exitCondition: 'Recommended lessons & mastery checks',
    group: 'Skill Gaps & Preparation',
  },
  S8: {
    name: 'Interview Setup',
    entryCondition: 'S6 done',
    exitCondition: 'Rounds, pressure level, consent & device OK',
    group: 'Interview & Improvement Loop',
  },
  S9: {
    name: 'Mock Interview',
    entryCondition: 'S8 done',
    exitCondition: 'All chosen rounds finished',
    group: 'Interview & Improvement Loop',
  },
  S10: {
    name: 'Post-Interview Report',
    entryCondition: 'S9 done',
    exitCondition: 'Scored report and mistake log ready',
    group: 'Interview & Improvement Loop',
  },
  S11: {
    name: 'Improvement Plan',
    entryCondition: 'S10 done',
    exitCondition: '7- or 14-day plan accepted',
    group: 'Interview & Improvement Loop',
  },
  S12: {
    name: 'Re-Interview & Progress',
    entryCondition: 'S11 done',
    exitCondition: 'Before-and-after delta compared; loop repeats',
    group: 'Interview & Improvement Loop',
  },
};

export function initJourneyForUser(userId: string): void {
  const upsert = db.prepare(`
    INSERT OR IGNORE INTO journey_progress (id, user_id, stage, status, gate_passed)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const stage of ORDERED_STAGES) {
    const isS1 = stage === 'S1';
    upsert.run(
      crypto.randomUUID(),
      userId,
      stage,
      isS1 ? 'done' : stage === 'S2' ? 'available' : 'locked',
      isS1 ? 1 : 0
    );
  }
}

export function setStageState(
  userId: string,
  stage: StageId,
  status: StageStatus,
  gatePassed: boolean
): void {
  db.prepare(`
    INSERT INTO journey_progress (id, user_id, stage, status, gate_passed, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, stage) DO UPDATE SET
      status = excluded.status,
      gate_passed = excluded.gate_passed,
      updated_at = datetime('now')
  `).run(crypto.randomUUID(), userId, stage, status, gatePassed ? 1 : 0);
}

export function unlockStageIfLocked(userId: string, stage: StageId): void {
  db.prepare(`
    UPDATE journey_progress
    SET status = 'available', updated_at = datetime('now')
    WHERE user_id = ? AND stage = ? AND status = 'locked'
  `).run(userId, stage);
}

export function getJourneyMap(userId: string) {
  const rows = db
    .prepare(
      'SELECT stage, status, gate_passed, updated_at FROM journey_progress WHERE user_id = ?'
    )
    .all(userId) as Array<{
    stage: StageId;
    status: StageStatus;
    gate_passed: number;
    updated_at: string;
  }>;

  const byStage = new Map(rows.map((r) => [r.stage, r]));
  return ORDERED_STAGES.map((stage) => {
    const row = byStage.get(stage);
    const meta = STAGE_META[stage];
    return {
      stage,
      name: meta.name,
      group: meta.group,
      entryCondition: meta.entryCondition,
      exitCondition: meta.exitCondition,
      status: row?.status ?? 'locked',
      gatePassed: Boolean(row?.gate_passed),
      updatedAt: row?.updated_at ?? null,
    };
  });
}

export function requireStageUnlocked(
  userId: string,
  requiredDoneStage: StageId
): { ok: true } | { ok: false; missingStep: string; message: string } {
  const row = db
    .prepare(
      'SELECT status, gate_passed FROM journey_progress WHERE user_id = ? AND stage = ?'
    )
    .get(userId, requiredDoneStage) as
    | { status: StageStatus; gate_passed: number }
    | undefined;

  if (!row || (row.status !== 'done' && row.gate_passed !== 1)) {
    const meta = STAGE_META[requiredDoneStage];
    return {
      ok: false,
      missingStep: `${requiredDoneStage}: ${meta.name}`,
      message: `Stage locked. Complete ${requiredDoneStage} (${meta.name}) first: ${meta.exitCondition}.`,
    };
  }
  return { ok: true };
}

export function logAudit(
  userId: string | null,
  action: string,
  entity: string,
  entityId: string | null
): void {
  db.prepare(
    'INSERT INTO audit_logs (id, user_id, action, entity, entity_id) VALUES (?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), userId, action, entity, entityId);
}
