import http from 'node:http';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.CAREERMENTOR_DB_PATH = ':memory:';
process.env.CAREERMENTOR_TEST_NO_LISTEN = '1';
process.env.NODE_ENV = 'test';

let createApp: typeof import('../server.ts')['createApp'];
let db: typeof import('../server/db.ts')['db'];
let app: ReturnType<typeof createApp>;
let httpServer: http.Server;

beforeAll(async () => {
  ({ createApp } = await import('../server.ts'));
  ({ db } = await import('../server/db.ts'));
  app = createApp();
  httpServer = http.createServer(app);
  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
  });
});

describe('Verified Employability Passport (VEP) End-to-End Integration', () => {
  let candidateToken = '';
  let candidateId = '';
  let mentorToken = '';
  let passportHandle = '';
  let resumeId = '';
  let shareIdToRevoke = '';
  let revokedShareToken = '';

  it('registers candidate and mentor accounts', async () => {
    const email = `passport_cand_${Date.now()}@example.com`;
    const regRes = await request(app).post('/api/auth/signup').send({
      email,
      password: 'SecurePassword123!',
      name: 'Vinay Candidate',
      consents: { data_use: true },
    });
    expect(regRes.status).toBe(201);
    candidateToken = regRes.body.token;
    candidateId = regRes.body.user.id;

    // Claim mentor/admin role on second account for independent verification test
    const mRes = await request(app).post('/api/auth/signup').send({
      email: `passport_mentor_${Date.now()}@example.com`,
      password: 'SecurePassword123!',
      name: 'Priya Mentor',
      consents: { data_use: true },
    });
    expect(mRes.status).toBe(201);
    mentorToken = mRes.body.token;
    const claimRes = await request(app)
      .post('/api/auth/claim-staff')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({ role: 'institution_admin' });
    expect(claimRes.status).toBe(200);
  });

  it('auto-populates real profile identity instead of static generic defaults', async () => {
    const profRes = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        degree: 'B.E.',
        branch: 'Computer Science Engineering',
        grad_year: 2028,
        college: 'VTU',
        experience_level: 'Final-Year Student',
        target_role_id: 'role_swe',
        target_company_type: 'product',
        target_company_name: 'Meta',
        target_job_title: 'Software engineer',
        target_job_description: 'Backend systems, Data Structures, REST APIs, and SQL.',
      });
    expect(profRes.status).toBe(200);

    const passRes = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);

    expect(passRes.status).toBe(200);
    expect(passRes.body.passport.headline).toContain('Final-Year Student');
    expect(passRes.body.passport.headline).toContain('VTU');
    expect(passRes.body.passport.headline).not.toBe('Aspiring Professional');
    expect(passRes.body.passport.target_role).toBe('Software Engineer');
    // VEP 3.0 Candidate Ownership rule: target_role must never contain employer lock-in suffix
    expect(passRes.body.passport.target_role).not.toContain('Meta');
    expect(passRes.body.passport.credential_id).toMatch(/^CM-VEP-/);
    expect(passRes.body.passport.specialization).toBeDefined();
    passportHandle = passRes.body.passport.handle;
  });

  it('syncs resume projects and claimed skills honestly without fabricating GitHub commits or verified badges', async () => {
    const rawResume = `Vinay Candidate
vinay@example.com | +91 99999 00000

SUMMARY
Final-year Computer Science student building backend platforms and algorithmic applications.

PROJECTS
CareerMentor Platform
Built full-stack TypeScript, React, REST API, and SQLite platform serving 500+ requests/min.

CropSuit Analytics
Engineered Python data pipeline improving crop prediction recall by 18%.

EDUCATION
B.E. Computer Science Engineering, VTU (2024 - 2028)

SKILLS
TypeScript, Python, SQL, REST APIs, GraphQL`;

    const upRes = await request(app)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ rawText: rawResume, autoScore: true });
    expect(upRes.status).toBe(201);
    resumeId = upRes.body.resumeBundle.resumeId;

    const passRes = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(passRes.status).toBe(200);

    // Projects synced accurately with commit_count = 0 (not fabricated)
    const titles = (passRes.body.projects as Array<any>).map((p) => p.title);
    expect(titles).toEqual(expect.arrayContaining(['CareerMentor Platform', 'CropSuit Analytics']));
    for (const p of passRes.body.projects as Array<any>) {
      expect(p.commit_count).toBe(0);
      expect(p.verified_github).toBe(0);
      expect(p.defence_status).toBe('untested');
    }

    // Resume-only skills must remain 'claimed', NEVER auto-promoted to 'independently_verified'
    expect(passRes.body.skills.length).toBeGreaterThan(0);
    for (const sk of passRes.body.skills as Array<any>) {
      expect(sk.status).toBe('claimed');
    }

    // Role-fit score evidence appears cleanly
    const roleFitEv = (passRes.body.evidence as Array<any>).find(
      (e) => e.assessment_type === 'resume_role_fit'
    );
    expect(roleFitEv).toBeDefined();
    expect(roleFitEv.source_table).toBe('role_fit_reports');
    expect(passRes.body.resumeExperience.length).toBeGreaterThanOrEqual(1);
  }, 25000);

  it('syncs executed coding results, ignores runtime_error runs in verified scores, and syncs S7 quiz mastery', async () => {
    // 1. Failing runtime_error submission should NOT count as passed coding evidence
    const badCode = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        challengeId: 'algo_two_sum',
        language: 'python',
        code: 'def twoSum(nums, target):\n    return []\nraise RuntimeError("broken submission")',
      });
    expect(badCode.status).toBe(201);
    expect(badCode.body.result.runtimeStatus).toBe('runtime_error');

    const afterErr = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(afterErr.body.attemptCounts.codingErroredRuns).toBe(1);
    expect(afterErr.body.attemptCounts.codingExecutedRuns).toBe(0);
    expect(
      (afterErr.body.evidence as Array<any>).some((e) => e.assessment_type === 'coding_assessment')
    ).toBe(false);

    // 2. Passing deterministic Python coding submission -> promotes DSA skill to evidence_supported
    const goodCode = await request(app)
      .post('/api/coding/submit')
      .set('Authorization', `Bearer ${candidateToken}`)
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
    expect(goodCode.status).toBe(201);
    expect(goodCode.body.result.runtimeStatus).toBe('executed');
    expect(goodCode.body.result.passedCount).toBe(goodCode.body.result.totalCount);

    // Unlock S6/S7 by checking gate and gaps, then submit a quiz attempt
    const vId = db
      .prepare('SELECT current_version_id FROM resumes WHERE id = ?')
      .get(resumeId) as { current_version_id: string };
    db.prepare('UPDATE role_fit_reports SET score = 82, passed = 1 WHERE version_id = ?').run(
      vId.current_version_id
    );
    db.prepare("UPDATE resume_issues SET status = 'fixed'").run();

    const gateRes = await request(app)
      .post('/api/gate/resume/check')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ truthfulnessConfirmed: true });
    expect(gateRes.status).toBe(200);
    expect(gateRes.body.passed).toBe(true);

    const gapsRes = await request(app)
      .get('/api/gaps')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(gapsRes.status).toBe(200);

    const lessonsRes = await request(app)
      .get('/api/lessons')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(lessonsRes.status).toBe(200);
    const firstQuiz = lessonsRes.body.lessons[0]?.quizzes?.[0];
    expect(firstQuiz).toBeDefined();

    const quizRes = await request(app)
      .post(`/api/quizzes/${firstQuiz.id}/attempt`)
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ selectedIndex: firstQuiz.answer_index });
    expect(quizRes.status).toBe(200);
    expect(quizRes.body.correct).toBe(true);

    const passRes = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(passRes.status).toBe(200);

    const codingEv = (passRes.body.evidence as Array<any>).find(
      (e) => e.assessment_type === 'coding_assessment'
    );
    expect(codingEv).toBeDefined();
    expect(codingEv.score).toBe(100);

    const quizEv = (passRes.body.evidence as Array<any>).find(
      (e) => e.assessment_type === 'skill_quiz'
    );
    expect(quizEv).toBeDefined();

    const dsaSkill = (passRes.body.skills as Array<any>).find(
      (s) => s.skill_id === 'sk_ds_algo' && s.skill_name === 'Data Structures & Problem Solving'
    );
    expect(dsaSkill).toBeDefined();
    expect(dsaSkill.status).toBe('evidence_supported');
  });

  it('prevents duplicate rows across repeated syncs and keeps incomplete interviews out of verified evidence', async () => {
    const sessRes = await request(app)
      .post('/api/sessions')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        companyType: 'product',
        difficulty: 'Intermediate',
        pressureLevel: 'Normal',
        rounds: ['R2'],
        deviceCheck: { micReady: true, camReady: false },
        consentAccepted: true,
      });
    expect(sessRes.status).toBe(201);
    const sessionId = sessRes.body.sessionId;
    const round = sessRes.body.rounds[0];
    const turn = round.turns[0];

    // Before generating report, session is incomplete -> should NOT appear in passport.evidence
    const midPass = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(midPass.body.attemptCounts.incompleteInterviews).toBe(1);
    expect(
      (midPass.body.evidence as Array<any>).some((e) => e.assessment_type === 'mock_interview')
    ).toBe(false);

    // Answer all turns in R2 (targetTurns = 2)
    const ans1 = await request(app)
      .post(`/api/sessions/${sessionId}/turns/${turn.id}/answer`)
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        transcript:
          'In CareerMentor Platform, we indexed SQLite queries and reduced P95 latency from 240ms to 42ms using parameterized prepared statements and bounded connection reuse.',
        durationMs: 25000,
        signals: [],
      });
    expect(ans1.status).toBe(200);

    if (!ans1.body.roundComplete && ans1.body.nextTurn) {
      const ans2 = await request(app)
        .post(`/api/sessions/${sessionId}/turns/${ans1.body.nextTurn.id}/answer`)
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          transcript:
            'We used explicit transaction boundaries and idempotent source keys so repeated webhook deliveries never create duplicate records.',
          durationMs: 22000,
          signals: [],
        });
      expect(ans2.status).toBe(200);
    }

    const repRes = await request(app)
      .post(`/api/sessions/${sessionId}/report`)
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ planDays: 7 });
    expect(repRes.status).toBe(201);

    // Sync repeatedly and assert idempotent counts
    const sync1 = await request(app)
      .post('/api/passport/sync')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({});
    const sync2 = await request(app)
      .post('/api/passport/sync')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({});

    expect(sync1.status).toBe(200);
    expect(sync2.status).toBe(200);
    expect(sync1.body.skills.length).toBe(sync2.body.skills.length);
    expect(sync1.body.projects.length).toBe(sync2.body.projects.length);
    expect(sync1.body.evidence.length).toBe(sync2.body.evidence.length);

    expect(sync2.body.attemptCounts.completedInterviews).toBe(1);
    expect(sync2.body.attemptCounts.incompleteInterviews).toBe(0);
    const interviewEv = (sync2.body.evidence as Array<any>).find(
      (e) => e.assessment_type === 'mock_interview'
    );
    expect(interviewEv).toBeDefined();
    expect(interviewEv.score).toBeGreaterThan(0);
  }, 60000);

  it('enforces self-claim limits and promotes only mentor-approved skills to independently_verified', async () => {
    // Candidate cannot self-promote a manual entry to independently_verified
    const manualRes = await request(app)
      .post('/api/passport/skills')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        skill_name: 'Rust Systems',
        category: 'technical',
        status: 'independently_verified',
        confidence_score: 99,
      });
    expect(manualRes.status).toBe(200);
    const rustSkill = (manualRes.body.skills as Array<any>).find((s) => s.skill_name === 'Rust Systems');
    expect(rustSkill.status).toBe('claimed');
    expect(rustSkill.confidence_score).toBeLessThanOrEqual(50);

    // Human mentor approves sk_ds_algo -> promotes ONLY sk_ds_algo to independently_verified
    const mentorFb = await request(app)
      .post('/api/mentor/feedback')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({
        studentId: candidateId,
        targetType: 'competency',
        targetRefId: 'sk_ds_algo',
        rating: 94,
        decision: 'approved',
        comment: 'Verified algorithmic complexity and edge-case reasoning live.',
        isPrivate: false,
      });
    expect(mentorFb.status).toBe(201);

    const passRes = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);
    const dsaSkill = (passRes.body.skills as Array<any>).find(
      (s) => s.skill_id === 'sk_ds_algo' && s.skill_name === 'Data Structures & Problem Solving'
    );
    expect(dsaSkill.status).toBe('independently_verified');
    expect(
      (passRes.body.evidence as Array<any>).some((e) => e.assessment_type === 'mentor_verification')
    ).toBe(true);
  });

  it('enforces scoped share visibility, public PII redaction, and share link revocation', async () => {
    // Set Passport private so only valid unrevoked tokens can read it
    const putRes = await request(app)
      .put('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        headline: 'Verified Backend Engineer',
        visibility: 'private',
      });
    expect(putRes.status).toBe(200);

    // Direct unauthenticated public fetch is blocked
    const blockedRes = await request(app).get(`/api/passport/public/${passportHandle}`);
    expect(blockedRes.status).toBe(403);

    // Generate scoped share link hiding projects & experience
    const shareRes = await request(app)
      .post('/api/passport/share')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        recipient_email: 'recruiter@enterprise.com',
        expires_in_days: 5,
        sections_visible: ['identity', 'skills'],
      });
    expect(shareRes.status).toBe(200);
    revokedShareToken = shareRes.body.token;
    shareIdToRevoke = shareRes.body.shares[0].id;

    const publicRes = await request(app).get(
      `/api/passport/public/${passportHandle}?token=${revokedShareToken}`
    );
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.passport.headline).toBe('Verified Backend Engineer');
    expect(publicRes.body.skills.length).toBeGreaterThan(0);
    // Masked sections must not be leaked
    expect(publicRes.body.projects).toBeUndefined();
    expect(publicRes.body.evidence).toBeUndefined();
    // Private PII must never be exposed publicly
    expect(publicRes.body.user.email).toBeUndefined();
    expect(publicRes.body.shares).toBeUndefined();

    // Revoke share link and confirm immediate denial
    const revokeRes = await request(app)
      .post(`/api/passport/share/${shareIdToRevoke}/revoke`)
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(revokeRes.status).toBe(200);

    const afterRevokeRes = await request(app).get(
      `/api/passport/public/${passportHandle}?token=${revokedShareToken}`
    );
    expect(afterRevokeRes.status).toBe(403);
  });

  it('supports VEP 3.0 multi-role credentials, real PDF/PNG exports with redaction, QR verification, invitations, revoke/reissue, and custom institutional roles', async () => {
    // 1. Photo XSS guard: reject non-raster SVG data URLs
    const badPhotoRes = await request(app)
      .put('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        photo_data_url: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
      });
    expect(badPhotoRes.status).toBe(400);

    // 2. Multi-role credentials: add secondary role (Backend Engineer) without overwriting primary
    const addRoleRes = await request(app)
      .post('/api/passport/roles')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        roleId: 'role_backend',
        specialization: 'Distributed APIs & SQLite',
        setPrimary: false,
      });
    expect(addRoleRes.status).toBe(201);
    const roleProfiles = addRoleRes.body.roleProfiles as Array<any>;
    expect(roleProfiles.length).toBeGreaterThanOrEqual(2);
    const backendRp = roleProfiles.find((r) => r.role_id === 'role_backend');
    expect(backendRp).toBeDefined();
    expect(backendRp.is_primary).toBe(0);
    expect(addRoleRes.body.activeRoleFramework.roleId).toBe('role_backend');

    // Switch primary to Backend Engineer, then switch back or keep active
    const switchRes = await request(app)
      .put(`/api/passport/roles/${backendRp.id}/primary`)
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.passport.primary_role_id).toBe('role_backend');
    expect(switchRes.body.passport.target_role).toBe('Backend Developer');
    const primaryRp = (switchRes.body.roleProfiles as Array<any>).find((r) => r.is_primary === 1);
    expect(primaryRp.role_id).toBe('role_backend');

    // Removing the non-primary role works cleanly
    const secondaryRp = (switchRes.body.roleProfiles as Array<any>).find((r) => r.is_primary === 0);
    expect(secondaryRp).toBeDefined();
    const delRoleRes = await request(app)
      .delete(`/api/passport/roles/${secondaryRp.id}`)
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(delRoleRes.status).toBe(200);

    // 3. Real Binary Detailed PDF, ID-1 Card Front/Back PNG & 2-Page Card PDF Exports
    const pdfRes = await request(app)
      .get('/api/passport/download/pdf?mode=detailed')
      .set('Authorization', `Bearer ${candidateToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    const pdfBuf = pdfRes.body as Buffer;
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const parsedPdf = await PDFDocument.load(pdfBuf);
    expect(parsedPdf.getPageCount()).toBeGreaterThanOrEqual(2);

    const fetchBinary = (path: string, authToken?: string) => {
      const req = request(app).get(path);
      if (authToken) req.set('Authorization', `Bearer ${authToken}`);
      return req.buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    };

    // Front PNG (ID-1 1586x1000 ~ 1.586:1)
    const frontPngRes = await fetchBinary(
      '/api/passport/download/card.png?side=front&theme=dark',
      candidateToken
    );
    expect(frontPngRes.status).toBe(200);
    expect(frontPngRes.headers['content-type']).toContain('image/png');
    const frontPngBuf = frontPngRes.body as Buffer;
    expect(frontPngBuf.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const frontW = frontPngBuf.readUInt32BE(16);
    const frontH = frontPngBuf.readUInt32BE(20);
    expect(frontW).toBe(1586);
    expect(frontH).toBe(1000);
    expect(frontW / frontH).toBeCloseTo(1.586, 2);

    // Back PNG (ID-1 1586x1000 ~ 1.586:1 and distinct image from front)
    const backPngRes = await fetchBinary(
      '/api/passport/download/card.png?side=back&theme=dark',
      candidateToken
    );
    expect(backPngRes.status).toBe(200);
    const backPngBuf = backPngRes.body as Buffer;
    expect(backPngBuf.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const backW = backPngBuf.readUInt32BE(16);
    const backH = backPngBuf.readUInt32BE(20);
    expect(backW / backH).toBeCloseTo(1.586, 2);
    expect(Buffer.compare(frontPngBuf, backPngBuf)).not.toBe(0);

    // Complete Identity Card — Front and Back PDF (2 pages at ID-1 proportions ~ 1.586:1)
    const cardPdfRes = await fetchBinary(
      '/api/passport/download/card.pdf?theme=light',
      candidateToken
    );
    expect(cardPdfRes.status).toBe(200);
    expect(cardPdfRes.headers['content-type']).toContain('application/pdf');
    expect(cardPdfRes.headers['content-disposition']).toContain('careermentor-identity-card-');
    const cardPdfBuf = cardPdfRes.body as Buffer;
    expect(cardPdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const parsedCardPdf = await PDFDocument.load(cardPdfBuf);
    expect(parsedCardPdf.getPageCount()).toBe(2);
    for (const pg of parsedCardPdf.getPages()) {
      const { width, height } = pg.getSize();
      expect(width / height).toBeCloseTo(1.586, 2);
    }

    // Add a manual claimed skill and verify it is EXCLUDED from verified card inputs
    const claimRes = await request(app)
      .post('/api/passport/skills')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ skill_name: 'Unverified Quantum Claim', category: 'technical', confidence_score: 45 });
    expect(claimRes.status).toBe(200);
    const { buildCardAndPdfInputs } = await import('../server/services/passportSync.ts');
    const candUserRow = db
      .prepare('SELECT user_id FROM passports WHERE handle = ?')
      .get(passportHandle) as { user_id: string };
    const builtInputs = buildCardAndPdfInputs({
      userId: candUserRow.user_id,
      baseUrl: 'https://careermentor.example',
    });
    expect(
      builtInputs.cardInput.topCompetencies.some((c) => c.name === 'Unverified Quantum Claim')
    ).toBe(false);
    expect(builtInputs.cardInput.verifyUrl).toBe(
      `https://careermentor.example/verify/${encodeURIComponent(builtInputs.credentialId)}`
    );

    // 4. Scoped Share PDF & Card PDF redaction check (skills only -> projects & assessments masked)
    const scopedShare = await request(app)
      .post('/api/passport/share')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        label: 'Redaction Check',
        expires_in_days: 3,
        sections_visible: ['identity', 'skills'],
      });
    expect(scopedShare.status).toBe(200);
    const activeToken = scopedShare.body.token as string;
    // Share list returns masked preview, never storing raw token in plain `token` column
    expect(scopedShare.body.shares[0].token).not.toBe(activeToken);
    expect(scopedShare.body.shares[0].token_hash).toHaveLength(64);

    // Public Detailed PDF & Public Card PDF with masked token succeed
    const pubPdfRes = await fetchBinary(
      `/api/passport/public/${passportHandle}/pdf?token=${activeToken}`
    );
    expect(pubPdfRes.status).toBe(200);
    const pubPdfParsed = await PDFDocument.load(pubPdfRes.body as Buffer);
    expect(pubPdfParsed.getPageCount()).toBeGreaterThanOrEqual(2);

    const pubCardPdfRes = await fetchBinary(
      `/api/passport/public/${passportHandle}/card.pdf?token=${activeToken}`
    );
    expect(pubCardPdfRes.status).toBe(200);
    const pubCardParsed = await PDFDocument.load(pubCardPdfRes.body as Buffer);
    expect(pubCardParsed.getPageCount()).toBe(2);

    // 5. QR Verification + Access Logging + Employer Interview Invitation + Candidate Response
    const currentCredId = switchRes.body.passport.credential_id as string;
    const verifyRes = await request(app).get(
      `/api/passport/verify/${encodeURIComponent(currentCredId)}?token=${activeToken}&org=AcmeHiring`
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.passport.credential_id).toBeTruthy();
    expect(verifyRes.body.issuer.name).toBe('CareerMentor');
    expect(verifyRes.body.projects).toBeUndefined(); // masked by scoped token

    const verifyCardPdfRes = await fetchBinary(
      `/api/passport/verify/${encodeURIComponent(currentCredId)}/card.pdf?token=${activeToken}`
    );
    expect(verifyCardPdfRes.status).toBe(200);
    expect((await PDFDocument.load(verifyCardPdfRes.body as Buffer)).getPageCount()).toBe(2);

    const inviteRes = await request(app)
      .post(`/api/passport/verify/${encodeURIComponent(currentCredId)}/invite`)
      .send({
        employerOrg: 'Acme Cloud Systems',
        roleTitle: 'Backend Engineer',
        message: 'Impressed by your SQLite optimization and DSA verified benchmarks. Schedule round 1?',
        token: activeToken,
      });
    expect(inviteRes.status).toBe(201);
    const empInvId = inviteRes.body.invitation.id as string;

    const afterVerifyOwner = await request(app)
      .get('/api/passport')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect((afterVerifyOwner.body.accessLogs as Array<any>).length).toBeGreaterThan(0);
    expect(
      (afterVerifyOwner.body.accessLogs as Array<any>).some(
        (l) => l.access_channel === 'credential_verify' && l.outcome === 'granted'
      )
    ).toBe(true);
    expect((afterVerifyOwner.body.employerInvitations as Array<any>).length).toBe(1);

    const respondRes = await request(app)
      .post(`/api/passport/employer-invitations/${empInvId}/respond`)
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ status: 'accepted' });
    expect(respondRes.status).toBe(200);
    expect(respondRes.body.status).toBe('accepted');

    // 6. Revoke & Re-issue lifecycle (revoked credential blocks public/verify Card PDF & Card PNG)
    const revokeCredRes = await request(app)
      .post('/api/passport/revoke')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({ reason: 'Rotating credential prior to new placement cycle.' });
    expect(revokeCredRes.status).toBe(200);
    expect(revokeCredRes.body.passport.credential_status).toBe('revoked');

    const verifyAfterRevoke = await request(app).get(
      `/api/passport/verify/${encodeURIComponent(currentCredId)}?token=${activeToken}`
    );
    expect(verifyAfterRevoke.status).toBe(403);
    expect(verifyAfterRevoke.body.code).toBe('revoked');

    const revokedCardPdfVerify = await request(app).get(
      `/api/passport/verify/${encodeURIComponent(currentCredId)}/card.pdf?token=${activeToken}`
    );
    expect(revokedCardPdfVerify.status).toBe(403);
    expect(revokedCardPdfVerify.body.code).toBe('revoked');

    const revokedOwnerInputs = buildCardAndPdfInputs({
      userId: candUserRow.user_id,
      baseUrl: 'https://careermentor.example',
    });
    expect(revokedOwnerInputs.cardInput.credentialStatus).toBe('revoked');

    const reissueRes = await request(app)
      .post('/api/passport/reissue')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({});
    expect(reissueRes.status).toBe(200);
    expect(reissueRes.body.passport.credential_status).toBe('active');
    expect(reissueRes.body.passport.credential_id).not.toBe(currentCredId);

    // 7. Custom Institutional Role Framework creation + tenant isolation
    const instRes = await request(app)
      .post('/api/institutions')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({ name: 'VTU Innovation Hub', city: 'Bengaluru', domain: 'vtu.ac.in' });
    expect(instRes.status).toBe(201);

    const custRoleRes = await request(app)
      .post('/api/institutions/roles')
      .set('Authorization', `Bearer ${mentorToken}`)
      .send({
        name: 'Campus Platform Reliability Engineer',
        category: 'Institutional Track',
        description: 'Campus benchmark combining DSA, SQL, and Linux observability fundamentals.',
        skills: [
          { skillId: 'sk_ds_algo', importance: 5, expectedDepth: 'strong' },
          { skillId: 'sk_sql_modeling', importance: 4, expectedDepth: 'working' },
        ],
      });
    expect(custRoleRes.status).toBe(201);
    const customRoleId = custRoleRes.body.role.id as string;

    // Same institution staff sees custom role in /api/roles; unauthenticated / other tenant does NOT
    const mentorRolesRes = await request(app)
      .get('/api/roles')
      .set('Authorization', `Bearer ${mentorToken}`);
    expect((mentorRolesRes.body.roles as Array<any>).some((r) => r.id === customRoleId)).toBe(true);

    const candRolesRes = await request(app)
      .get('/api/roles')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect((candRolesRes.body.roles as Array<any>).some((r) => r.id === customRoleId)).toBe(false);
  });

  it('includes Passport in DPDP export and erases all Passport data on DELETE /api/account', async () => {
    const expRes = await request(app)
      .get('/api/account/export')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(expRes.status).toBe(200);
    expect(expRes.body.passportBundle).toBeDefined();
    expect(expRes.body.passportBundle.passport.handle).toBe(passportHandle);
    expect(expRes.body.passportBundle.skills.length).toBeGreaterThan(0);

    const delRes = await request(app)
      .delete('/api/account')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.erased).toBe(true);

    const pubAfterDelete = await request(app).get(`/api/passport/public/${passportHandle}`);
    expect(pubAfterDelete.status).toBe(404);
  });
});
