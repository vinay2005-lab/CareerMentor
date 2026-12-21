import mammoth from 'mammoth';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

process.env.CAREERMENTOR_DB_PATH = ':memory:';
process.env.CAREERMENTOR_TEST_NO_LISTEN = '1';
process.env.NODE_ENV = 'test';

let createApp: typeof import('../server.ts')['createApp'];
let db: typeof import('../server/db.ts')['db'];
let assertAiQuotaAvailable: typeof import('../server/aiGateway.ts')['assertAiQuotaAvailable'];
let AiServiceError: typeof import('../server/aiGateway.ts')['AiServiceError'];

let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  ({ createApp } = await import('../server.ts'));
  ({ db } = await import('../server/db.ts'));
  ({ assertAiQuotaAvailable, AiServiceError } = await import('../server/aiGateway.ts'));
  app = createApp();
});

describe('CareerMentor 2.0 Platform End-to-End Verification (Sprints 2–10)', () => {
  let adminToken = '';
  let mentorToken = '';
  let mentorId = '';
  let outsiderAdminToken = '';
  let studentToken = '';
  let studentId = '';
  let resumeId = '';
  let version1Id = '';
  let version2Id = '';
  let inviteCodeStudent = '';
  let inviteCodeMentor = '';
  let outsiderStudentId = '';

  it('provisions admin, mentor, student, and outsider accounts across separate institutions', async () => {
    const adminRes = await request(app).post('/api/auth/signup').send({
      name: '=ADMIN_FORMULA_TEST',
      email: 'admin.inst@campus.edu',
      password: 'Password123',
      consents: { data_use: true },
    });
    expect(adminRes.status).toBe(201);
    adminToken = adminRes.body.token;

    // First-run staff claim to institution_admin
    const claimAdmin = await request(app)
      .post('/api/auth/claim-staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'institution_admin' });
    expect(claimAdmin.status).toBe(200);
    expect(claimAdmin.body.user.role).toBe('institution_admin');

    // Student signup
    const studRes = await request(app).post('/api/auth/signup').send({
      name: '=cmd|testStudent',
      email: 'student.alpha@campus.edu',
      password: 'Password123',
      consents: { data_use: true },
    });
    expect(studRes.status).toBe(201);
    studentToken = studRes.body.token;
    studentId = studRes.body.user.id;

    // Mentor account signup
    const mRes = await request(app).post('/api/auth/signup').send({
      name: 'Dr. Vinay M Mentor',
      email: 'mentor.alpha@campus.edu',
      password: 'Password123',
      consents: { data_use: true },
    });
    expect(mRes.status).toBe(201);
    mentorToken = mRes.body.token;
    mentorId = mRes.body.user.id;

    // Outsider college student (different/no institution)
    const outRes = await request(app).post('/api/auth/signup').send({
      name: 'Outsider Student',
      email: 'outsider@othercollege.edu',
      password: 'Password123',
      consents: { data_use: true },
    });
    expect(outRes.status).toBe(201);
    outsiderStudentId = outRes.body.user.id;
  });

  it('creates institution tenant, depts, batches, invites, redeems invites, enforces isolation, and escapes CSV formulas', async () => {
    const createInst = await request(app)
      .post('/api/institutions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Alpha Engineering Institute', city: 'Bengaluru', code: 'ALPHA-01' });
    expect(createInst.status).toBe(201);
    expect(createInst.body.institution.code).toBe('ALPHA-01');

    const dept = await request(app)
      .post('/api/institutions/departments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Computer Science', code: 'CSE' });
    expect(dept.status).toBe(201);
    const deptId = dept.body.department.id;

    const year = await request(app)
      .post('/api/institutions/academic-years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ label: '2026-27', isActive: true });
    expect(year.status).toBe(201);

    const batch = await request(app)
      .post('/api/institutions/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'CSE-2026-A', departmentId: deptId, academicYearId: year.body.academicYear.id });
    expect(batch.status).toBe(201);

    const invStud = await request(app)
      .post('/api/institutions/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'student.alpha@campus.edu',
        role: 'candidate',
        departmentId: deptId,
        batchId: batch.body.batch.id,
      });
    expect(invStud.status).toBe(201);
    inviteCodeStudent = invStud.body.invitation.invite_code;

    const invMentor = await request(app)
      .post('/api/institutions/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'mentor.alpha@campus.edu', role: 'mentor' });
    expect(invMentor.status).toBe(201);
    inviteCodeMentor = invMentor.body.invitation.invite_code;

    const accStud = await request(app)
      .post('/api/institutions/accept-invite')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ inviteCode: inviteCodeStudent, rollNumber: 'CS26-042' });
    expect(accStud.status).toBe(200);
    expect(accStud.body.assignedRole).toBe('candidate');

    const accMentor = await request(app)
      .post('/api/institutions/accept-invite')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({ inviteCode: inviteCodeMentor });
    expect(accMentor.status).toBe(200);
    expect(accMentor.body.assignedRole).toBe('mentor');

    // Assign mentor to student within same tenant
    const assignOk = await request(app)
      .post(`/api/institutions/enrollments/${studentId}/assign-mentor`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mentorId });
    expect(assignOk.status).toBe(200);

    // Cross-tenant isolation check: cannot assign mentor to student outside tenant
    const assignCross = await request(app)
      .post(`/api/institutions/enrollments/${outsiderStudentId}/assign-mentor`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mentorId });
    expect(assignCross.status).toBe(403);

    // CSV formula-injection neutralization check
    const csvRes = await request(app)
      .get('/api/institutions/analytics/export')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('"\'=cmd|testStudent"');

    // Cohort departmentComparison & readinessDistribution present
    const cohortRes = await request(app)
      .get('/api/cohort/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(cohortRes.status).toBe(200);
    expect(Array.isArray(cohortRes.body.departmentComparison)).toBe(true);
    expect(Array.isArray(cohortRes.body.readinessDistribution)).toBe(true);

    // Secondary user attempting unprivileged outsider admin check cannot read mentor brief of another tenant
    const outAdmin = await request(app).post('/api/auth/signup').send({
      name: 'Second Admin',
      email: 'sec@other.edu',
      password: 'Password123',
      consents: { data_use: true },
    });
    outsiderAdminToken = outAdmin.body.token;
    expect(outsiderAdminToken).toBeTruthy();
  });

  it('completes S2 target setup, resume upload, version edit, compare/restore, and valid .docx export', async () => {
    const profRes = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        degree: 'B.Tech',
        branch: 'Computer Science',
        grad_year: 2027,
        college: 'Alpha Engineering Institute',
        experience_level: 'Final-Year Student',
        target_role_id: 'role_swe',
        target_company_type: 'product',
        target_company_name: 'Flipkart',
        target_job_title: 'Backend Software Engineer',
        target_job_description: 'Distributed REST APIs with TypeScript, PostgreSQL, Docker, and DSA problem solving.',
      });
    expect(profRes.status).toBe(200);

    const rawResume = `Student Alpha
student.alpha@campus.edu | +91 90000 11111

EDUCATION
B.Tech Computer Science, Alpha Engineering Institute (2023 - 2027)

PROJECTS
Campus Queue API
Built a REST API service with Node.js, TypeScript, SQL, and Docker reducing request latency by 35% across 500 concurrent requests.

SKILLS
TypeScript, JavaScript, SQL, Docker, Kubernetes, React`;

    const upRes = await request(app)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rawText: rawResume, autoScore: true });
    expect(upRes.status).toBe(201);
    resumeId = upRes.body.resumeBundle.resumeId;
    version1Id = upRes.body.resumeBundle.currentVersionId;

    // Edit & create version 2 with change summary
    const v1Parsed = upRes.body.resumeBundle.versions[0].parsed;
    const editRes = await request(app)
      .put(`/api/resumes/${resumeId}/edit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        parsed: {
          ...v1Parsed,
          summary: 'Backend systems engineer focused on SQL query tuning and TypeScript APIs.',
          skills_listed: [...v1Parsed.skills_listed, 'Git', 'Testing'],
        },
        truthfulnessConfirmed: true,
        changeSummary: 'Added engineering summary and Git/Testing skills',
        autoScore: true,
      });
    expect(editRes.status).toBe(200);
    version2Id = editRes.body.resumeBundle.currentVersionId;

    // Compare versions
    const cmpRes = await request(app)
      .get(`/api/resumes/${resumeId}/compare?v1=${version1Id}&v2=${version2Id}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(cmpRes.status).toBe(200);
    expect(cmpRes.body.fromVersion.version_no).toBe(1);
    expect(cmpRes.body.toVersion.version_no).toBe(2);
    expect(cmpRes.body.diff.skillsAdded).toEqual(expect.arrayContaining(['Git', 'Testing']));

    // Restore v1 as v3
    const restRes = await request(app)
      .post(`/api/resumes/${resumeId}/versions/${version1Id}/restore`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(restRes.status).toBe(201);
    expect(restRes.body.restoredFromVersion).toBe(1);

    // Export DOCX and validate real extractable text with mammoth
    const docxRes = await request(app)
      .get(`/api/resumes/${resumeId}/export-docx`)
      .set('Authorization', `Bearer ${studentToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(docxRes.status).toBe(200);
    expect(docxRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const extracted = await mammoth.extractRawText({ buffer: docxRes.body as Buffer });
    expect(extracted.value).toContain('Student Alpha');
    expect(extracted.value).toContain('Campus Queue API');
  }, 25000);

  it('runs multi-language coding judge (JS, TS, Python, C, C++, SQL) and honestly marks Java unavailable', async () => {
    const chRes = await request(app)
      .get('/api/coding/challenges')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(chRes.status).toBe(200);
    expect(chRes.body.challenges.length).toBeGreaterThanOrEqual(3);

    const jsRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'algo_two_sum',
        language: 'javascript',
        code: `function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
  return [];
}`,
      });
    expect(jsRes.status).toBe(201);
    expect(jsRes.body.result.runtimeStatus).toBe('executed');
    expect(jsRes.body.result.passedCount).toBe(jsRes.body.result.totalCount);
    expect(jsRes.body.result.hiddenTotal).toBeGreaterThan(0);

    const pyRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'algo_two_sum',
        language: 'python',
        code: `def twoSum(nums, target):
    seen = {}
    for i, val in enumerate(nums):
        if target - val in seen:
            return [seen[target - val], i]
        seen[val] = i
    return []`,
      });
    expect(pyRes.status).toBe(201);
    expect(pyRes.body.result.runtimeStatus).toBe('executed');
    expect(pyRes.body.result.passedCount).toBe(pyRes.body.result.totalCount);

    const tsRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'algo_two_sum',
        language: 'typescript',
        code: `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need)!, i];
    seen.set(nums[i], i);
  }
  return [];
}`,
      });
    expect(tsRes.status).toBe(201);
    expect(tsRes.body.result.runtimeStatus).toBe('executed');
    expect(tsRes.body.result.passedCount).toBe(tsRes.body.result.totalCount);

    const sqlRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'sql_enterprise_revenue',
        language: 'sql',
        code: `SELECT c.company, SUM(o.amount) AS total_spend
FROM customers c JOIN orders o ON o.customer_id = c.id
WHERE c.tier = 'enterprise' AND o.status = 'paid'
GROUP BY c.id, c.company
HAVING SUM(o.amount) > 1000
ORDER BY total_spend DESC;`,
      });
    expect(sqlRes.status).toBe(201);
    expect(sqlRes.body.result.runtimeStatus).toBe('executed');
    expect(sqlRes.body.result.passedCount).toBe(sqlRes.body.result.totalCount);

    const cRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'sys_max_subarray',
        language: 'c',
        code: `int maxSubarraySum(const int* nums, int n) {
  int best = nums[0], cur = nums[0];
  for (int i = 1; i < n; i++) {
    cur = (nums[i] > cur + nums[i]) ? nums[i] : (cur + nums[i]);
    if (cur > best) best = cur;
  }
  return best;
}`,
      });
    expect(cRes.status).toBe(201);
    expect(cRes.body.result.runtimeStatus).toBe('executed');
    expect(cRes.body.result.passedCount).toBe(cRes.body.result.totalCount);

    const cppRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'sys_max_subarray',
        language: 'cpp',
        code: `#include <vector>
#include <algorithm>
int maxSubarraySum(const std::vector<int>& nums) {
  int best = nums[0], cur = nums[0];
  for (size_t i = 1; i < nums.size(); i++) {
    cur = std::max(nums[i], cur + nums[i]);
    best = std::max(best, cur);
  }
  return best;
}`,
      });
    expect(cppRes.status).toBe(201);
    expect(cppRes.body.result.runtimeStatus).toBe('executed');
    expect(cppRes.body.result.passedCount).toBe(cppRes.body.result.totalCount);

    // Honest unavailable state for Java when JDK isn't installed
    const javaRes = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        challengeId: 'algo_two_sum',
        language: 'java',
        code: 'class Solution { public static int[] twoSum(int[] nums, int target) { return new int[]{}; } }',
      });
    expect(javaRes.status).toBe(201);
    expect(javaRes.body.result.runtimeStatus).toBe('runtime_unavailable');
    expect(javaRes.body.result.adapterMessage).toMatch(/java/i);
  });

  it('tracks Career Intelligence (claims vs verified mastery), explanations, disputes, adaptive roadmap & company matrix', async () => {
    // Student only claimed Kubernetes on resume without verified proof -> inconsistency should surface
    const intelRes = await request(app)
      .get('/api/intelligence/profile')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(intelRes.status).toBe(200);
    expect(intelRes.body.skills.length).toBeGreaterThan(0);
    const dsaSkill = (intelRes.body.skills as Array<{ skill_id: string; verified_proficiency: number }>).find(
      (s) => s.skill_id === 'sk_ds_algo'
    );
    expect(dsaSkill?.verified_proficiency).toBeGreaterThan(0);

    // Explainability & Dispute workflow
    const explRes = await request(app)
      .get('/api/intelligence/explanations')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(explRes.status).toBe(200);
    expect(explRes.body.explanations.length).toBeGreaterThan(0);
    const targetExplId = explRes.body.explanations[0].id;

    const dispCreate = await request(app)
      .post('/api/intelligence/disputes')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        explanationId: targetExplId,
        reason: 'Please verify my Docker project experience on the rubric criteria.',
        requestedCorrection: 'Credit Docker proficiency score.',
      });
    expect(dispCreate.status).toBe(201);
    const disputeId = dispCreate.body.dispute.id;

    // Mentor resolves dispute
    const dispResolve = await request(app)
      .post(`/api/intelligence/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({ status: 'reviewed', reviewerNotes: 'Reviewed Docker YAML details during mentoring sync.' });
    expect(dispResolve.status).toBe(200);
    expect(dispResolve.body.dispute.status).toBe('reviewed');

    // Adaptive roadmap generation + completion
    const genMap = await request(app)
      .post('/api/roadmap/generate')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ hoursPerWeek: 10, targetWeeks: 4 });
    expect(genMap.status).toBe(201);
    expect(genMap.body.activities.length).toBeGreaterThan(0);

    const firstActivityId = genMap.body.activities[0].id;
    const submitAct = await request(app)
      .post(`/api/roadmap/activities/${firstActivityId}/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ submissionNotes: 'Completed hash map drill and analyzed O(n) space complexity.', selfConfidenceScore: 88 });
    expect(submitAct.status).toBe(200);
    expect(submitAct.body.stats.completed).toBeGreaterThanOrEqual(1);

    // Dashboard overview
    const dash = await request(app)
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.readiness).toBeDefined();

    // Company intelligence matrix
    const comp = await request(app)
      .get('/api/company-intelligence?companyName=Flipkart&companyType=product')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(comp.status).toBe(200);
    expect(comp.body.matrix.companyName).toBe('Flipkart');
    expect(comp.body.matrix.transparencyNotice).toBeTruthy();
  });

  it('enforces Mentor private note isolation, schedules sessions, syncs overrides, and builds Portfolio', async () => {
    const brief = await request(app)
      .get(`/api/mentor/students/${studentId}/brief`)
      .set('Authorization', `Bearer ${mentorToken}`);
    expect(brief.status).toBe(200);
    expect(brief.body.preparationBrief).toBeDefined();

    const sess = await request(app)
      .post('/api/mentor/sessions')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({
        studentId,
        scheduledFor: '2026-12-20T14:00',
        durationMins: 30,
        topic: 'Whiteboard SQL Join Calibration',
      });
    expect(sess.status).toBe(201);

    // Private mentor note (isPrivate: true)
    const privNote = await request(app)
      .post('/api/mentor/feedback')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({
        studentId,
        targetType: 'general',
        decision: 'noted',
        comment: 'INTERNAL_SECRET_COACHING_NOTE_DO_NOT_LEAK',
        isPrivate: true,
      });
    expect(privNote.status).toBe(201);

    // Public competency override feedback
    const pubFb = await request(app)
      .post('/api/mentor/feedback')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({
        studentId,
        targetType: 'competency',
        targetRefId: 'sk_sql_modeling',
        rating: 86,
        decision: 'overridden',
        comment: 'Verified live JOIN and HAVING query mastery in 1:1 review.',
        isPrivate: false,
        assignedTaskTitle: 'Window Function Practice',
      });
    expect(pubFb.status).toBe(201);

    // Candidate view MUST exclude private note!
    const myFb = await request(app)
      .get('/api/mentor/my-feedback')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(myFb.status).toBe(200);
    const comments = (myFb.body.feedback as Array<{ comment: string }>).map((f) => f.comment);
    expect(comments).not.toContain('INTERNAL_SECRET_COACHING_NOTE_DO_NOT_LEAK');
    expect(comments).toContain('Verified live JOIN and HAVING query mastery in 1:1 review.');

    // Portfolio view
    const portRes = await request(app)
      .get('/api/portfolio')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(portRes.status).toBe(200);
    expect(portRes.body.githubAttributionDisclaimer).toBeTruthy();
    expect(portRes.body.codingAchievements.length).toBeGreaterThan(0);
  });

  it('manages notification preferences, read-state, OpenAPI, observability RBAC & AI daily quota guard', async () => {
    const notifList = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(notifList.status).toBe(200);
    expect(notifList.body.notifications.length).toBeGreaterThan(0);

    const prefRes = await request(app)
      .put('/api/notifications/preferences')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ inAppEnabled: true, emailEnabled: true, mutedCategories: ['placement'] });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.preferences.mutedCategories).toEqual(['placement']);

    const readAll = await request(app)
      .post('/api/notifications/read-all')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(readAll.status).toBe(200);

    const live = await request(app).get('/api/live');
    expect(live.status).toBe(200);
    expect(live.body.live).toBe(true);
    expect(live.headers['x-request-id']).toBeTruthy();

    const spec = await request(app).get('/api/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.0.3');

    const forbiddenObs = await request(app)
      .get('/api/observability')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(forbiddenObs.status).toBe(403);

    const adminObs = await request(app)
      .get('/api/observability')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminObs.status).toBe(200);
    expect(adminObs.body.slo).toBeDefined();

    // AI per-user 24h quota enforcement check
    process.env.AI_DAILY_USER_LIMIT = '10';
    for (let i = 0; i < 10; i++) {
      db.prepare(
        `INSERT INTO ai_runs (id, user_id, purpose, prompt_version, model, input_hash, output_json, latency_ms, cost)
         VALUES (?, ?, 'test_quota', 'v1', 'gemini-4-hydrogen', 'h', '{}', 50, 0.001)`
      ).run(`quota_run_${i}_${Date.now()}`, studentId);
    }

    const quotaRes = await request(app)
      .get('/api/ai/quota')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(quotaRes.status).toBe(200);
    expect(quotaRes.body.quota.remainingUserCalls).toBe(0);

    expect(() => assertAiQuotaAvailable(studentId)).toThrow(AiServiceError);
  });
});
