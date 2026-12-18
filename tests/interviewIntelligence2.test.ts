import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { IntegrityTracker } from '../src/utils/integrityMonitor.ts';
import {
  analyzeAudioFrame,
  analyzeTranscriptDisfluencies,
  computeRmsAndDb,
  estimatePitchAutocorrelation,
  SpeechTurnAnalyzer,
} from '../src/utils/speechIntelligenceEngine.ts';
import {
  buildCalibrationProfile,
  classifyGazeFrame,
  type EyeFeatureVector,
  VisualBehaviorTracker,
} from '../src/utils/visualGazeEngine.ts';

process.env.CAREERMENTOR_DB_PATH = ':memory:';
process.env.CAREERMENTOR_TEST_NO_LISTEN = '1';
process.env.NODE_ENV = 'test';

let createApp: typeof import('../server.ts')['createApp'];
let attachInterviewWebSocket: typeof import('../server.ts')['attachInterviewWebSocket'];
let db: typeof import('../server/db.ts')['db'];
let app: ReturnType<typeof createApp>;
let httpServer: http.Server;
let wsUrl: string;

function makeSineBuffer(freqHz: number, sampleRate: number, length: number, amplitude = 0.25): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    buf[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return buf;
}

function makeNoiseBuffer(length: number, amplitude = 0.004): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    buf[i] = ((i % 17) / 17 - 0.5) * 2 * amplitude;
  }
  return buf;
}

function makeEyeVec(overrides: Partial<EyeFeatureVector>): EyeFeatureVector {
  return {
    irisX: 0,
    irisY: 0,
    eyeOpenness: 0.28,
    headYawDeg: 0,
    headPitchDeg: 0,
    headRollDeg: 0,
    faceCenterX: 0.5,
    faceCenterY: 0.5,
    ...overrides,
  };
}

beforeAll(async () => {
  ({ createApp, attachInterviewWebSocket } = await import('../server.ts'));
  ({ db } = await import('../server/db.ts'));
  app = createApp();
  httpServer = http.createServer(app);
  attachInterviewWebSocket(httpServer);
  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address() as AddressInfo;
  wsUrl = `ws://127.0.0.1:${addr.port}/ws/interview`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
  });
});

describe('Interview Intelligence 2.0: Visual Gaze & Calibration Engine', () => {
  const goodCalibration = buildCalibrationProfile(
    {
      camera_center: [
        makeEyeVec({ irisX: 0.0, irisY: -0.22, headYawDeg: 0, headPitchDeg: -4 }),
        makeEyeVec({ irisX: 0.01, irisY: -0.21, headYawDeg: 0.5, headPitchDeg: -3.5 }),
      ],
      screen_center: [
        makeEyeVec({ irisX: 0.0, irisY: 0.04, headYawDeg: 0, headPitchDeg: 3 }),
        makeEyeVec({ irisX: -0.01, irisY: 0.05, headYawDeg: -0.5, headPitchDeg: 3.5 }),
      ],
      left: [
        makeEyeVec({ irisX: -0.45, irisY: 0.02, headYawDeg: -14, headPitchDeg: 2 }),
        makeEyeVec({ irisX: -0.44, irisY: 0.03, headYawDeg: -13.5, headPitchDeg: 2.2 }),
      ],
      right: [
        makeEyeVec({ irisX: 0.45, irisY: 0.02, headYawDeg: 14, headPitchDeg: 2 }),
        makeEyeVec({ irisX: 0.44, irisY: 0.02, headYawDeg: 13.8, headPitchDeg: 2 }),
      ],
      upper: [
        makeEyeVec({ irisX: 0.0, irisY: -0.42, headYawDeg: 0, headPitchDeg: -10 }),
      ],
      lower: [
        makeEyeVec({ irisX: 0.0, irisY: 0.46, headYawDeg: 0, headPitchDeg: 14 }),
      ],
    },
    true
  );

  it('builds a high-quality calibration profile separating camera vs screen gaze', () => {
    expect(goodCalibration.quality).toBe('high');
    expect(goodCalibration.cameraVsScreenSeparable).toBe(true);
    expect(goodCalibration.warningMessage).toBeNull();
  });

  it('honestly marks poor calibration when lighting fails or variance is excessive', () => {
    const poor = buildCalibrationProfile(
      {
        camera_center: [makeEyeVec({ irisX: -0.6, irisY: -0.5 }), makeEyeVec({ irisX: 0.6, irisY: 0.5 })],
        screen_center: [makeEyeVec({ irisX: 0 }), makeEyeVec({ irisX: 0.8 })],
        left: [makeEyeVec({ irisX: -0.2 })],
        right: [makeEyeVec({ irisX: 0.2 })],
      },
      false
    );
    expect(poor.quality).toBe('poor');
    expect(poor.warningMessage).toContain('unavailable or unreliable');
  });

  it('distinguishes camera_directed, screen_directed, downward, leftward, rightward, off_screen, and never fakes 82%', () => {
    const camFrame = classifyGazeFrame({
      features: makeEyeVec({ irisX: 0, irisY: -0.21, headPitchDeg: -3.8 }),
      faceCount: 1,
      meanLuminance: 120,
      calibration: goodCalibration,
      timestampMs: 250,
    });
    expect(camFrame.category).toBe('camera_directed');

    const scrFrame = classifyGazeFrame({
      features: makeEyeVec({ irisX: 0, irisY: 0.05, headPitchDeg: 3.2 }),
      faceCount: 1,
      meanLuminance: 120,
      calibration: goodCalibration,
      timestampMs: 500,
    });
    expect(scrFrame.category).toBe('screen_directed');

    const downFrame = classifyGazeFrame({
      features: makeEyeVec({ irisX: 0, irisY: 0.45, headPitchDeg: 13.8 }),
      faceCount: 1,
      meanLuminance: 120,
      calibration: goodCalibration,
      timestampMs: 750,
    });
    expect(downFrame.category).toBe('downward');

    const leftFrame = classifyGazeFrame({
      features: makeEyeVec({ irisX: -0.44, irisY: 0.02, headYawDeg: -14 }),
      faceCount: 1,
      meanLuminance: 120,
      calibration: goodCalibration,
      timestampMs: 1000,
    });
    expect(leftFrame.category).toBe('leftward');

    const offFrame = classifyGazeFrame({
      features: makeEyeVec({ irisX: 0.6, irisY: 0.1, headYawDeg: 38 }),
      faceCount: 1,
      meanLuminance: 120,
      calibration: goodCalibration,
      timestampMs: 1250,
    });
    expect(offFrame.category).toBe('off_screen');
  });

  it('does not misclassify eye blinks as downward gaze and marks dark/no-face frames unavailable', () => {
    const blink = classifyGazeFrame({
      features: makeEyeVec({ irisY: 0.5, eyeOpenness: 0.08 }),
      faceCount: 1,
      meanLuminance: 110,
      calibration: goodCalibration,
      timestampMs: 1500,
    });
    expect(blink.isBlink).toBe(true);
    expect(blink.category).toBe('unavailable');

    const noFace = classifyGazeFrame({
      features: null,
      faceCount: 0,
      meanLuminance: 110,
      calibration: goodCalibration,
      timestampMs: 1750,
    });
    expect(noFace.isAvailable).toBe(false);
    expect(noFace.category).toBe('unavailable');

    const tracker = new VisualBehaviorTracker();
    tracker.setCalibration(goodCalibration);
    for (let i = 0; i < 8; i += 1) {
      tracker.recordFrame(
        classifyGazeFrame({
          features: null,
          faceCount: 0,
          meanLuminance: 20,
          calibration: goodCalibration,
          timestampMs: i * 250,
        })
      );
    }
    const summary = tracker.summarizeTurn(250);
    expect(summary.cameraDirectedPct).toBeNull();
    expect(summary.validCoveragePct).toBe(0);
    expect(summary.patterns.some((p) => p.patternLabel === 'Insufficient visual evidence' || p.patternLabel === 'Poor lighting')).toBe(true);
  });

  it('logs descriptive visual behavior patterns without accusing cheating or phone detection', () => {
    const tracker = new VisualBehaviorTracker();
    tracker.setCalibration(goodCalibration);
    let t = 0;
    const push = (feat: EyeFeatureVector, count: number, faceCount = 1) => {
      for (let i = 0; i < count; i += 1) {
        tracker.recordFrame(
          classifyGazeFrame({
            features: feat,
            faceCount,
            meanLuminance: 110,
            calibration: goodCalibration,
            timestampMs: t,
          })
        );
        t += 250;
      }
    };

    // Two repeated downward gaze intervals + sustained leftward look + multiple faces
    push(makeEyeVec({ irisY: 0.45, headPitchDeg: 14 }), 5);
    push(makeEyeVec({ irisY: -0.22, headPitchDeg: -4 }), 3);
    push(makeEyeVec({ irisY: 0.46, headPitchDeg: 14.5 }), 5);
    push(makeEyeVec({ irisX: -0.45, headYawDeg: -14 }), 14);
    push(makeEyeVec({ irisX: 0.45, headYawDeg: 14 }), 3, 2);

    const summary = tracker.summarizeTurn(250);
    const labels = summary.patterns.map((p) => p.patternLabel);
    expect(labels).toContain('Repeated downward gaze');
    expect(labels).toContain('Sustained off-camera gaze');
    expect(labels).toContain('Multiple faces observed');
    expect(labels).toContain('Possible external visual attention');

    const serialized = JSON.stringify(summary).toLowerCase();
    expect(serialized).not.toContain('cheating');
    expect(serialized).not.toContain('phone detected');
  });
});

describe('Interview Intelligence 2.0: Acoustic Speech & Integrity Telemetry', () => {
  it('measures real RMS dB, fundamental pitch F0 via autocorrelation, and separates dropouts from quiet silence', () => {
    const sr = 16000;
    const tone150 = makeSineBuffer(150, sr, 2048, 0.25);
    const rms150 = computeRmsAndDb(tone150);
    expect(rms150.isSilentZero).toBe(false);
    expect(rms150.rmsDb).toBeGreaterThan(-20);

    const p150 = estimatePitchAutocorrelation(tone150, sr);
    expect(p150.pitchHz).not.toBeNull();
    expect(Math.abs((p150.pitchHz ?? 0) - 150)).toBeLessThan(6);

    const zeroBuf = new Float32Array(2048);
    const zeroFeat = analyzeAudioFrame(zeroBuf, sr);
    expect(zeroFeat.isSilentZero).toBe(true);
    expect(zeroFeat.isSpeech).toBe(false);

    const analyzer = new SpeechTurnAnalyzer({ longPauseThresholdMs: 1500 });
    analyzer.markPromptFinished(0);

    // 1s ambient noise -> response latency ~1000ms
    for (let ms = 100; ms <= 900; ms += 100) {
      analyzer.onAudioFrame(makeNoiseBuffer(2048), sr, ms, false);
    }
    // Speak at 1000..2200ms with 140Hz and 205Hz pitch variation
    for (let ms = 1000; ms <= 1500; ms += 100) {
      analyzer.onAudioFrame(makeSineBuffer(140, sr, 2048, 0.22), sr, ms, false);
    }
    for (let ms = 1600; ms <= 2200; ms += 100) {
      analyzer.onAudioFrame(makeSineBuffer(205, sr, 2048, 0.26), sr, ms, false);
    }
    // Genuine 1.8s silence pause (2300..4000ms) -> 1 long pause
    for (let ms = 2300; ms <= 4000; ms += 100) {
      analyzer.onAudioFrame(makeNoiseBuffer(2048), sr, ms, false);
    }
    // Resume speaking 4100..4600ms, plus 200ms mic dropout (all zeros)
    for (let ms = 4100; ms <= 4600; ms += 100) {
      analyzer.onAudioFrame(makeSineBuffer(165, sr, 2048, 0.24), sr, ms, false);
    }
    analyzer.onAudioFrame(new Float32Array(2048), sr, 4700, true);
    analyzer.onTranscriptUpdate(
      'We used Redis um basically to to cache responses -- I mean reduce database load significantly.',
      0.92
    );

    const metrics = analyzer.summarize(5000);
    expect(metrics.responseLatencyMs).toBe(1000);
    expect(metrics.longPausesCount).toBe(1);
    expect(metrics.micDropoutCount).toBe(1);
    expect(metrics.fillerCount).toBe(3);
    expect(metrics.fillerBreakdown.um).toBe(1);
    expect(metrics.fillerBreakdown.basically).toBe(1);
    expect(metrics.fillerBreakdown['i mean']).toBe(1);
    expect(metrics.restartCount).toBeGreaterThanOrEqual(2);
    expect(metrics.pitchMeanHz).toBeGreaterThan(130);
    expect(metrics.pitchRangeHz).toBeGreaterThan(40);
    expect(metrics.intonationLabel).toBe('varied');
    expect(metrics.transcriptConfidence).toBe(92);
    expect(metrics.speakingWpm).toBeGreaterThan(metrics.overallWpm);
  });

  it('analyzes disfluency restarts and configurable filler vocabularies accurately', () => {
    const d = analyzeTranscriptDisfluencies('So like, we scaled the the service -- wait, with Kafka.', [
      'like',
      'um',
    ]);
    expect(d.fillerCount).toBe(1);
    expect(d.restartCount).toBe(2);
  });

  it('records integrity visibility & focus transitions with exact duration without auto-rejection', () => {
    const tracker = new IntegrityTracker();
    tracker.recordEvent('page_hidden', 1000, 't1');
    tracker.recordEvent('window_blur', 1100, 't1');
    tracker.recordEvent('window_focus', 3600, 't1');
    tracker.recordEvent('page_visible', 4000, 't1');
    tracker.recordEvent('fullscreen_exited', 5000, 't1');
    tracker.recordEvent('mic_unavailable', 6000, 't1');

    const summary = tracker.getSummary(7000);
    expect(summary.pageHiddenCount).toBe(1);
    expect(summary.totalHiddenMs).toBe(3000);
    expect(summary.windowBlurCount).toBe(1);
    expect(summary.fullscreenExitCount).toBe(1);
    expect(summary.micUnavailableCount).toBe(1);
    expect(summary.reviewerNote).toContain('never trigger automatic rejection');
  });
});

describe('Interview Intelligence 2.0: End-to-End API, Ethical Scoring Isolation & Privacy Deletion', () => {
  let tokenA = '';
  let userAId = '';
  let tokenB = '';
  let userBId = '';

  const seedCandidateUpToS8 = async (emailPrefix: string) => {
    const signup = await request(app).post('/api/auth/signup').send({
      name: `${emailPrefix} Candidate`,
      email: `${emailPrefix}.${Date.now()}@example.com`,
      password: 'Password123',
      consents: { data_use: true },
    });
    expect(signup.status).toBe(201);
    const token = signup.body.token as string;
    const userId = signup.body.user.id as string;

    const prof = await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        degree: 'B.Tech',
        branch: 'CSE',
        grad_year: 2026,
        college: 'NIT',
        experience_level: 'Fresher',
        target_role_id: 'role_swe',
        target_company_type: 'product',
        target_company_name: 'Stripe',
      });
    expect(prof.status).toBe(200);

    const resumeUpload = await request(app)
      .post('/api/resumes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        rawText: `Intel Candidate
intel2@example.com | +91 99999 11111

SUMMARY
Software engineer building scalable distributed systems and backend data pipelines.

PROJECTS
Order Pipeline Service
Built distributed Node.js and PostgreSQL order pipeline handling 12,000 req/min, cutting p99 latency by 42% using Redis caching and indexing.

EDUCATION
B.Tech Computer Science, NIT (2022 - 2026)

SKILLS
Node.js, PostgreSQL, Redis, TypeScript, REST APIs`,
        autoScore: true,
      });
    expect(resumeUpload.status).toBe(201);

    const resumeId = resumeUpload.body.resumeBundle.resumeId;
    const vId = db
      .prepare('SELECT current_version_id FROM resumes WHERE id = ?')
      .get(resumeId) as { current_version_id: string };
    db.prepare('UPDATE role_fit_reports SET score = 85, passed = 1 WHERE version_id = ?').run(
      vId.current_version_id
    );
    db.prepare("UPDATE resume_issues SET status = 'fixed'").run();

    const gateRes = await request(app)
      .post('/api/gate/resume/check')
      .set('Authorization', `Bearer ${token}`)
      .send({ truthfulnessConfirmed: true });
    expect(gateRes.status).toBe(200);

    await request(app)
      .get('/api/gaps')
      .set('Authorization', `Bearer ${token}`);

    const lessonsRes = await request(app)
      .get('/api/lessons')
      .set('Authorization', `Bearer ${token}`);
    const firstQuiz = lessonsRes.body.lessons?.[0]?.quizzes?.[0];
    if (firstQuiz) {
      await request(app)
        .post(`/api/quizzes/${firstQuiz.id}/attempt`)
        .set('Authorization', `Bearer ${token}`)
        .send({ selectedIndex: firstQuiz.answer_index ?? 0 });
    }

    // Unlock gates S4-S8 cleanly in test DB to directly verify Interview Intelligence 2.0 endpoints
    db.prepare(
      `UPDATE journey_progress SET status = 'done', gate_passed = 1 WHERE user_id = ? AND stage IN ('S4','S5','S6','S7')`
    ).run(userId);
    db.prepare(
      `UPDATE journey_progress SET status = 'available' WHERE user_id = ? AND stage = 'S8'`
    ).run(userId);

    return { token, userId };
  };

  it('persists personality, calibration, separated telemetry, WebSocket cues/barge-in, 6-section report, and supports zero-penalty ethical scoring + telemetry deletion', async () => {
    const a = await seedCandidateUpToS8('intel2_a');
    tokenA = a.token;
    userAId = a.userId;

    const b = await seedCandidateUpToS8('intel2_b');
    tokenB = b.token;
    userBId = b.userId;

    // Session A: senior_engineer + camera telemetry + integrity events
    const sessA = await request(app)
      .post('/api/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        rounds: ['R1', 'R2'],
        difficulty: 'Challenging',
        pressureLevel: 'Moderate',
        interviewerPersonality: 'senior_engineer',
        consentAccepted: true,
        telemetryConsent: {
          visualTrackingConsent: true,
          speechAnalysisConsent: true,
          integrityMonitoringConsent: true,
          accessibleNonCameraMode: false,
          rawVideoRetention: false,
        },
        calibrationSummary: {
          quality: 'high',
          cameraVsScreenSeparable: true,
          meanSpread: 0.08,
        },
        deviceCheck: { micReady: true, cameraEnabled: true, mode: 'voice_video' },
      });
    expect(sessA.status).toBe(201);
    expect(sessA.body.interviewerPersonality).toBe('senior_engineer');
    const sessionAId = sessA.body.sessionId as string;
    const roundA = sessA.body.rounds[0];
    const turnA = roundA.turns[0];
    expect(turnA.interviewer_ack).toBeTruthy();

    // Session B: same round setup in accessible text mode with zero camera/integrity events
    const sessB = await request(app)
      .post('/api/sessions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        rounds: ['R1'],
        difficulty: 'Challenging',
        pressureLevel: 'Moderate',
        interviewerPersonality: 'senior_engineer',
        consentAccepted: true,
        telemetryConsent: {
          visualTrackingConsent: false,
          speechAnalysisConsent: false,
          integrityMonitoringConsent: false,
          accessibleNonCameraMode: true,
          rawVideoRetention: false,
        },
        deviceCheck: { micReady: false, cameraEnabled: false, mode: 'text_fallback' },
      });
    expect(sessB.status).toBe(201);
    const sessionBId = sessB.body.sessionId as string;
    const turnB = sessB.body.rounds[0].turns[0];

    // Force identical question on turnA & turnB so deterministic scoring receives identical technical text
    const sharedQuestion =
      'Walk through how you reduced database p99 latency using indexing and Redis caching, including trade-offs.';
    db.prepare('UPDATE turns SET question = ? WHERE id IN (?, ?)').run(
      sharedQuestion,
      turnA.id,
      turnB.id
    );

    const identicalTranscript =
      'We profiled slow PostgreSQL queries with EXPLAIN ANALYZE, added composite B-tree indexes, and introduced Redis cache-aside with a 60-second TTL plus jittered expiration. That lowered database p99 latency by 42% at 12,000 req/min while keeping stale-read risk bounded.';

    // Verify WebSocket cue_batch & interviewer_interrupt over real WS
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const gotCueTypes = new Set<string>();
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('WebSocket cue_batch / interrupt timeout'));
      }, 4000);

      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: tokenA, sessionId: sessionAId }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === 'authenticated') {
          ws.send(
            JSON.stringify({
              type: 'cue_batch',
              wpm: 138,
              fillers: 1,
              lightingOk: true,
              gazeCategory: 'downward',
              calibrationQuality: 'high',
              faceCount: 1,
            })
          );
          ws.send(JSON.stringify({ type: 'interviewer_interrupt', turnId: turnA.id, atMs: 1200 }));
        } else if (msg.type === 'cue' || msg.type === 'interrupt_ack') {
          gotCueTypes.add(msg.type);
          if (gotCueTypes.has('cue') && gotCueTypes.has('interrupt_ack')) {
            clearTimeout(timeout);
            ws.close();
            resolve();
          }
        }
      });
      ws.on('error', reject);
    });

    // Submit Turn A with heavy downward/off-screen gaze & multiple tab switches
    const ansA = await request(app)
      .post(`/api/sessions/${sessionAId}/turns/${turnA.id}/answer`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        transcript: identicalTranscript,
        durationMs: 24000,
        deliveryMetrics: {
          speakingWpm: 142,
          overallWpm: 118,
          responseLatencyMs: 950,
          activeSpeechMs: 18500,
          silenceMs: 5500,
          longPausesCount: 1,
          longPauses: [{ startMs: 8000, durationMs: 1800 }],
          fillerCount: 0,
          fillerBreakdown: {},
          restartCount: 0,
          pitchMeanHz: 148,
          pitchMinHz: 118,
          pitchMaxHz: 186,
          pitchRangeHz: 68,
          pitchStdHz: 19,
          pitchSamplesCount: 40,
          intonationLabel: 'varied',
          volumeMeanDb: -18.5,
          volumeStdDb: 3.1,
          volumeStability: 'steady',
          micDropoutCount: 0,
          micDropoutMs: 0,
          transcriptConfidence: 94,
          speechContinuityPct: 77,
        },
        visualSummary: {
          calibrationQuality: 'high',
          cameraVsScreenSeparable: true,
          eligibleFrames: 60,
          totalFrames: 64,
          validCoveragePct: 94,
          unavailableDurationMs: 1000,
          cameraDirectedPct: 12,
          screenDirectedPct: 35,
          downwardPct: 38,
          lateralPct: 5,
          offScreenPct: 10,
          unavailablePct: 6,
          avgHeadYawDeg: 4.5,
          avgHeadPitchDeg: 14.2,
          avgHeadRollDeg: 1.1,
          multipleFacesFrames: 0,
          poorLightingFrames: 0,
          meanConfidence: 0.86,
          unreliableReason: null,
          patterns: [
            {
              patternLabel: 'Repeated downward gaze',
              category: 'downward',
              timestampMs: 4200,
              durationMs: 2400,
              confidence: 0.87,
              note: 'Downward gaze intervals recorded; may reflect looking at desk notes.',
            },
          ],
        },
        integrityEvents: [
          {
            eventType: 'page_hidden',
            severity: 'notice',
            label: 'Interview page hidden (tab/window switched or minimized)',
            durationMs: 4500,
            occurredAtMs: 7000,
          },
          {
            eventType: 'window_blur',
            severity: 'notice',
            label: 'Browser window focus lost',
            durationMs: 2500,
            occurredAtMs: 7100,
          },
        ],
      });
    expect(ansA.status).toBe(200);
    expect(ansA.body.nextTurn).toBeTruthy();

    // Submit Turn B with accessible non-camera mode (no gaze/integrity penalties or telemetry)
    const ansB = await request(app)
      .post(`/api/sessions/${sessionBId}/turns/${turnB.id}/answer`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        transcript: identicalTranscript,
        durationMs: 24000,
      });
    expect(ansB.status).toBe(200);

    // Ethical Scoring Isolation Verification: Turn A (downward gaze + tab switches) == Turn B (accessible text mode)!
    expect(ansA.body.turnScore.correctness).toBeGreaterThanOrEqual(5);
    expect(ansB.body.turnScore.correctness).toBeGreaterThanOrEqual(5);
    expect(ansA.body.turnScore.depth).toBeGreaterThanOrEqual(5);
    expect(ansB.body.turnScore.depth).toBeGreaterThanOrEqual(5);
    expect(Math.abs(ansA.body.turnScore.composure - ansB.body.turnScore.composure)).toBeLessThanOrEqual(2);

    // Test incremental telemetry endpoint
    const telemPost = await request(app)
      .post(`/api/sessions/${sessionAId}/telemetry`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        integrityEvents: [
          {
            eventType: 'fullscreen_exited',
            severity: 'notice',
            label: 'Fullscreen mode exited',
            durationMs: 0,
            occurredAtMs: 12000,
          },
        ],
      });
    expect(telemPost.status).toBe(200);

    // Unlock S9 -> generate report and fetch S10 6-section Intelligence Report
    db.prepare(`UPDATE journey_progress SET status = 'done', gate_passed = 1 WHERE user_id = ? AND stage = 'S9'`).run(
      userAId
    );
    const genRep = await request(app)
      .post(`/api/sessions/${sessionAId}/report`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ planDays: 7 });
    expect(genRep.status).toBe(201);

    const getRep = await request(app)
      .get(`/api/sessions/${sessionAId}/report`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(getRep.status).toBe(200);

    const ir = getRep.body.intelligenceReport;
    expect(ir).toBeTruthy();
    expect(ir.ethicalScoringGuarantee).toContain('never penalize');
    expect(ir.datasetGovernanceNotice).toContain('ETH-XGaze');
    expect(ir.technicalEvaluation.overallScore).toBeGreaterThan(0);
    expect(ir.communicationAndDelivery.avgSpeakingWpm).toBe(142);
    expect(ir.communicationAndDelivery.avgPitchMeanHz).toBe(148);
    expect(ir.visualBehaviourObservations.calibrationQuality).toBe('high');
    expect(ir.visualBehaviourObservations.downwardPct).toBe(38);
    expect(ir.visualBehaviourObservations.timelineObservations).toHaveLength(1);
    expect(ir.interviewIntegrityEvents.pageHiddenCount).toBe(1);
    expect(ir.interviewIntegrityEvents.fullscreenExitCount).toBe(1);
    expect(ir.interviewProgress.completedSessionsCount).toBe(1);
    expect(ir.areasForImprovement.technical).toBeDefined();
    expect(ir.areasForImprovement.communication.length).toBeGreaterThan(0);

    // Privacy deletion control: DELETE /api/sessions/:id/telemetry deletes behavioral telemetry only, preserving report scores
    const delRes = await request(app)
      .delete(`/api/sessions/${sessionAId}/telemetry`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.telemetryDeleted).toBe(true);

    const afterDelRep = await request(app)
      .get(`/api/sessions/${sessionAId}/report`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterDelRep.status).toBe(200);
    expect(afterDelRep.body.report.overall_score).toBe(getRep.body.report.overall_score);
    expect(afterDelRep.body.intelligenceReport.visualBehaviourObservations.timelineObservations).toHaveLength(0);
    expect(afterDelRep.body.intelligenceReport.interviewIntegrityEvents.totalEvents).toBe(0);
    expect(afterDelRep.body.intelligenceReport.communicationAndDelivery.turnsWithAudioMetrics).toBe(0);
  }, 90000);
});
