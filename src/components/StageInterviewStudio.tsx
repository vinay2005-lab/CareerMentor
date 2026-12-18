import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  Database,
  Eye,
  Lock,
  Mic,
  MicOff,
  Pause,
  Play,
  Shield,
  ShieldAlert,
  Trash2,
  Upload,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../api';
import type { ThemeId } from '../theme';
import type {
  GazeCategory,
  InterviewRound,
  InterviewerPersonality,
  RoundType,
  SandboxResultPayload,
  SpeechDeliveryMetrics,
  StageId,
  TelemetryConsentOptions,
  UserProfile,
  VisualTurnSummary,
} from '../types';
import {
  attachBrowserIntegrityListeners,
  type IntegrityEventRecord,
  IntegrityTracker,
} from '../utils/integrityMonitor';
import {
  type AudioFrameFeatures,
  type BrowserAudioPipeline,
  SpeechTurnAnalyzer,
  startBrowserAudioAnalysis,
} from '../utils/speechIntelligenceEngine';
import {
  buildCalibrationProfile,
  CALIBRATION_POINTS,
  type CalibrationPointId,
  classifyGazeFrame,
  computeFrameMeanLuminance,
  createBrowserFaceLandmarker,
  extractEyeFeatures,
  type EyeFeatureVector,
  type FaceLandmarkerInstance,
  type FrameGazeMeasurement,
  type GazeCalibrationProfile,
  VisualBehaviorTracker,
} from '../utils/visualGazeEngine';
import { LiveCodingSandbox } from './LiveCodingSandbox';

interface StageInterviewStudioProps {
  mode: 'S8' | 'S9';
  profile: UserProfile | null;
  activeSessionId: string | null;
  initialSession?: { sessionId: string; rounds: InterviewRound[] } | null;
  theme: ThemeId;
  onSessionCreated: (sessionId: string, initialRounds?: InterviewRound[]) => Promise<void> | void;
  onNavigateStage: (stage: StageId) => void;
  onJourneyRefresh: () => Promise<void>;
}

const ROUND_INFO: Record<
  RoundType,
  { title: string; format: string; duration: string; pressure: string }
> = {
  R1: {
    title: 'R1 · Recruiter & Engineering Screen',
    format: 'Spoken background & resume check',
    duration: '15–20 min',
    pressure: 'Live pace & foundational clarity',
  },
  R2: {
    title: 'R2 · Technical Round 1',
    format: 'Resume & core skill deep-dive',
    duration: '20–25 min',
    pressure: 'Probing claims & failure modes',
  },
  R3: {
    title: 'R3 · Technical / Design Round 2',
    format: 'Real-world production scenario',
    duration: '20 min',
    pressure: 'Curveballs & changing constraints',
  },
  R4: {
    title: 'R4 · HR & Behavioral',
    format: 'Motivation, STAR conflict & ownership',
    duration: '10–15 min',
    pressure: 'Tough behavioral & soft-skill probes',
  },
  R5: {
    title: 'R5 · Candidate Questions & Wrap-Up',
    format: 'You question the hiring panel',
    duration: '5 min',
    pressure: 'Scored on question specificity',
  },
};

const PERSONALITY_OPTIONS: Array<{
  id: InterviewerPersonality;
  label: string;
  desc: string;
}> = [
  {
    id: 'friendly',
    label: 'Friendly Coach',
    desc: 'Warm conversational tone, supportive follow-ups & calm pacing',
  },
  {
    id: 'senior_engineer',
    label: 'Senior Engineer',
    desc: 'Pragmatic, systems-focused probing on trade-offs & edge cases',
  },
  {
    id: 'strict_evaluator',
    label: 'Strict Evaluator',
    desc: 'Concise bar-raiser style demanding quantitative proof & complexity',
  },
  {
    id: 'hr_behavioral',
    label: 'HR Behavioral Panel',
    desc: 'Structured STAR probing on ownership, teamwork & conflict resolution',
  },
];

const GAZE_LABELS: Record<GazeCategory, string> = {
  camera_directed: 'Camera-Directed',
  screen_directed: 'Screen-Directed',
  leftward: 'Leftward',
  rightward: 'Rightward',
  upward: 'Upward',
  downward: 'Downward',
  off_screen: 'Off-Screen',
  unavailable: 'Unavailable',
};

function splitIntoSpeechSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const raw = clean.match(/[^.!?]+[.!?]*(?=\s|$)/g) ?? [clean];
  const merged: string[] = [];
  for (const part of raw) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (merged.length > 0 && merged[merged.length - 1].length < 40) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${trimmed}`;
    } else {
      merged.push(trimmed);
    }
  }
  return merged.length > 0 ? merged : [clean];
}

export const StageInterviewStudio: React.FC<StageInterviewStudioProps> = ({
  mode,
  profile,
  activeSessionId,
  initialSession,
  theme,
  onSessionCreated,
  onNavigateStage,
  onJourneyRefresh,
}) => {
  // S8 Setup State
  const [selectedRounds, setSelectedRounds] = useState<RoundType[]>([
    'R1',
    'R2',
    'R3',
    'R4',
    'R5',
  ]);
  const [difficulty, setDifficulty] = useState('Standard');
  const [pressureLevel, setPressureLevel] = useState('Moderate');
  const [interviewerPersonality, setInterviewerPersonality] = useState<InterviewerPersonality>('friendly');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [telemetryConsent, setTelemetryConsent] = useState<TelemetryConsentOptions>({
    visualTrackingConsent: true,
    speechAnalysisConsent: true,
    integrityMonitoringConsent: true,
    datasetOptInConsent: false,
    rawVideoRetention: false,
    accessibleNonCameraMode: false,
  });
  const [mediaMode, setMediaMode] = useState<'voice_video' | 'audio_only' | 'text_fallback'>(
    'voice_video'
  );
  const [deviceCheckStatus, setDeviceCheckStatus] = useState<string>(
    'Camera + Microphone recommended for local MediaPipe iris calibration & acoustic pace analysis (never affects scores).'
  );
  const [creatingSession, setCreatingSession] = useState(false);

  // S8 Question Bank & Dataset Importer State
  const [bankQuestions, setBankQuestions] = useState<
    Array<{ id: string; title: string; round_type: string; text: string; type: string }>
  >([]);
  const [showDatasetImporter, setShowDatasetImporter] = useState(false);
  const [datasetFormat, setDatasetFormat] = useState<'csv' | 'json'>('csv');
  const [datasetRaw, setDatasetRaw] = useState('');
  const [importingDataset, setImportingDataset] = useState(false);
  const [datasetNotice, setDatasetNotice] = useState<string | null>(null);

  // S9 Active Interview State
  const [rounds, setRounds] = useState<InterviewRound[]>([]);
  const hydratedSessionRef = useRef<string | null>(null);
  const [activeRoundType, setActiveRoundType] = useState<RoundType>('R1');
  const [answerText, setAnswerText] = useState('');
  const [selectedMcqIdx, setSelectedMcqIdx] = useState<number | null>(null);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [startingRound, setStartingRound] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sandboxResult, setSandboxResult] = useState<SandboxResultPayload | null>(null);
  const [showSandboxOverride, setShowSandboxOverride] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(null);
  const [deletingTelemetry, setDeletingTelemetry] = useState(false);

  // Natural Human Conversational Voice Interviewer (Sentence-Pipelined Neural TTS + Barge-in)
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [interviewerVoice, setInterviewerVoice] = useState<'Zephyr' | 'Kore' | 'Puck' | 'Charon'>(
    () => {
      try {
        const saved = window.localStorage.getItem('careermentor_voice');
        if (saved === 'Zephyr' || saved === 'Kore' || saved === 'Puck' || saved === 'Charon') {
          return saved;
        }
      } catch {
        // ignore storage restriction
      }
      return 'Zephyr';
    }
  );
  const [interviewerSpeaking, setInterviewerSpeaking] = useState(false);
  const [synthesizingVoice, setSynthesizingVoice] = useState(false);
  const [bargeInNotice, setBargeInNotice] = useState<string | null>(null);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [showCaptions, setShowCaptions] = useState<boolean>(true);
  const lastSpokenTurnIdRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsRunSeqRef = useRef(0);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const turnStartEpochRef = useRef<number>(Date.now());
  const sessionStartEpochRef = useRef<number>(Date.now());

  const handleSelectVoice = (voice: 'Zephyr' | 'Kore' | 'Puck' | 'Charon') => {
    setInterviewerVoice(voice);
    try {
      window.localStorage.setItem('careermentor_voice', voice);
    } catch {
      // ignore
    }
  };

  // Real MediaPipe Visual Gaze Engine, 6-Point Calibration, Integrity Monitor, and Web Audio Engine
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const landmarkerRef = useRef<FaceLandmarkerInstance | null>(null);
  const visualTrackerRef = useRef<VisualBehaviorTracker>(new VisualBehaviorTracker());
  const calibrationRef = useRef<GazeCalibrationProfile | null>(null);
  const speechAnalyzerRef = useRef<SpeechTurnAnalyzer>(new SpeechTurnAnalyzer());
  const audioPipelineRef = useRef<BrowserAudioPipeline | null>(null);
  const integrityTrackerRef = useRef<IntegrityTracker>(new IntegrityTracker());
  const flushedIntegrityCountRef = useRef<number>(0);

  const [micActive, setMicActive] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [visionReady, setVisionReady] = useState(false);
  const [visionLoadError, setVisionLoadError] = useState<string | null>(null);
  const [calibrationProfile, setCalibrationProfile] = useState<GazeCalibrationProfile | null>(null);
  const [calibratingIdx, setCalibratingIdx] = useState<number | null>(null);
  const [showCalibratorModal, setShowCalibratorModal] = useState(false);
  const calibrationSamplesRef = useRef<Partial<Record<CalibrationPointId, EyeFeatureVector[]>>>({});
  const calibrationTimerRef = useRef<number | null>(null);

  const [liveGaze, setLiveGaze] = useState<FrameGazeMeasurement | null>(null);
  const [liveAudioFeat, setLiveAudioFeat] = useState<AudioFrameFeatures | null>(null);
  const [liveVisualSummary, setLiveVisualSummary] = useState<VisualTurnSummary | null>(null);
  const [liveDeliveryPreview, setLiveDeliveryPreview] = useState<SpeechDeliveryMetrics | null>(null);
  const [integrityNoticeCount, setIntegrityNoticeCount] = useState(0);
  const [liveCues, setLiveCues] = useState<
    Array<{ kind: string; text: string; severity: 'nominal' | 'advisory' }>
  >([]);

  const stopSpeech = useCallback(() => {
    ttsRunSeqRef.current += 1;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSynthesizingVoice(false);
    setInterviewerSpeaking(false);
  }, []);

  const speakBrowserFallback = useCallback(
    (text: string, onComplete?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
        onComplete?.();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find(
          (v) =>
            v.lang.startsWith('en') &&
            /natural|online|aria|jenny|samantha|google/i.test(v.name)
        ) ?? voices.find((v) => v.lang.startsWith('en'));
      if (preferred) utterance.voice = preferred;
      utterance.rate = speechRate;
      utterance.pitch = 0.98;
      utterance.onstart = () => setInterviewerSpeaking(true);
      utterance.onend = () => {
        setInterviewerSpeaking(false);
        onComplete?.();
      };
      utterance.onerror = () => {
        setInterviewerSpeaking(false);
        onComplete?.();
      };
      window.speechSynthesis.speak(utterance);
    },
    [speechRate]
  );

  const fetchSentenceAudioUrl = useCallback(
    async (
      sentence: string,
      roundType: RoundType,
      personality: InterviewerPersonality,
      signal: AbortSignal
    ): Promise<string> => {
      const cacheKey = `${interviewerVoice}::${personality}::${roundType}::${sentence}`;
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) return cached;

      const controller = new AbortController();
      const onParentAbort = () => controller.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });
      const timeoutId = window.setTimeout(() => controller.abort(), 10000);

      try {
        const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/interview/speak', {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            text: sentence,
            voiceName: interviewerVoice,
            roundType,
            personality,
          }),
        });
        window.clearTimeout(timeoutId);
        signal.removeEventListener('abort', onParentAbort);
        const dataUrl = `data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`;
        audioCacheRef.current.set(cacheKey, dataUrl);
        return dataUrl;
      } catch (err) {
        window.clearTimeout(timeoutId);
        signal.removeEventListener('abort', onParentAbort);
        throw err;
      }
    },
    [interviewerVoice]
  );

  const speakText = useCallback(
    async (text: string, roundType?: RoundType, personalityOverride?: InterviewerPersonality) => {
      if (!text.trim()) return;
      stopSpeech();
      setBargeInNotice(null);

      const seqId = ttsRunSeqRef.current;
      const controller = new AbortController();
      ttsAbortRef.current = controller;

      const effRound = roundType ?? activeRoundType;
      const effPersonality = personalityOverride ?? interviewerPersonality;
      const sentences = splitIntoSpeechSentences(text);

      setSynthesizingVoice(true);

      // Start parallel sentence prefetch promises (sentence #1 resolves fastest; sentence #2+ ready immediately)
      const audioPromises = sentences.map((s) =>
        fetchSentenceAudioUrl(s, effRound, effPersonality, controller.signal)
      );

      try {
        for (let i = 0; i < audioPromises.length; i += 1) {
          if (controller.signal.aborted || ttsRunSeqRef.current !== seqId) return;
          const dataUrl = await audioPromises[i];
          if (controller.signal.aborted || ttsRunSeqRef.current !== seqId) return;

          setSynthesizingVoice(false);
          await new Promise<void>((resolve, reject) => {
            const audio = new Audio(dataUrl);
            audio.playbackRate = speechRate;
            audioRef.current = audio;
            audio.onplay = () => setInterviewerSpeaking(true);
            audio.onended = () => resolve();
            audio.onerror = () => reject(new Error('Audio playback failed'));
            audio.play().catch(reject);
          });
        }
        if (ttsRunSeqRef.current === seqId) {
          setInterviewerSpeaking(false);
          speechAnalyzerRef.current.markPromptFinished(Date.now() - turnStartEpochRef.current);
        }
      } catch (err) {
        setSynthesizingVoice(false);
        setInterviewerSpeaking(false);
        if (controller.signal.aborted || ttsRunSeqRef.current !== seqId) return;
        if (!(err instanceof DOMException && err.name === 'NotAllowedError')) {
          speakBrowserFallback(text, () => {
            speechAnalyzerRef.current.markPromptFinished(Date.now() - turnStartEpochRef.current);
          });
        }
      }
    },
    [
      activeRoundType,
      interviewerPersonality,
      speechRate,
      stopSpeech,
      fetchSentenceAudioUrl,
      speakBrowserFallback,
    ]
  );

  // Initialize real MediaPipe FaceLandmarker when camera is enabled
  const ensureFaceLandmarker = useCallback(async (): Promise<FaceLandmarkerInstance | null> => {
    if (landmarkerRef.current) return landmarkerRef.current;
    setVisionLoadError(null);
    const { landmarker, error: loadErr } = await createBrowserFaceLandmarker();
    if (!landmarker) {
      setVisionReady(false);
      setVisionLoadError(
        loadErr || 'Eye-gaze measurement unavailable or unreliable. Please adjust camera and lighting.'
      );
      return null;
    }
    landmarkerRef.current = landmarker;
    setVisionReady(true);
    return landmarker;
  }, []);

  const loadQuestionBank = useCallback(async () => {
    if (!profile?.target_role_id) return;
    try {
      const res = await apiFetch<{
        questions: Array<{ id: string; title: string; round_type: string; text: string; type: string }>;
      }>(`/question-bank?roleId=${encodeURIComponent(profile.target_role_id)}`);
      setBankQuestions(res.questions);
    } catch {
      // ignore
    }
  }, [profile?.target_role_id]);

  const loadSession = async (id: string) => {
    try {
      const res = await apiFetch<{
        session?: {
          interviewer_personality?: InterviewerPersonality;
          calibration_summary_json?: string;
        };
        rounds: InterviewRound[];
      }>(`/sessions/${id}`);
      if (res.session?.interviewer_personality) {
        setInterviewerPersonality(res.session.interviewer_personality);
      }
      if (res.session?.calibration_summary_json) {
        try {
          const parsedCal = JSON.parse(res.session.calibration_summary_json) as GazeCalibrationProfile;
          if (parsedCal && parsedCal.quality && !calibrationRef.current) {
            calibrationRef.current = parsedCal;
            visualTrackerRef.current.setCalibration(parsedCal);
            setCalibrationProfile(parsedCal);
          }
        } catch {
          // ignore
        }
      }
      setRounds(res.rounds);
      const inProgress = res.rounds.find((r) => r.status === 'in_progress');
      const firstPending = res.rounds.find((r) => r.status === 'pending');
      if (inProgress) setActiveRoundType(inProgress.round_type);
      else if (firstPending) setActiveRoundType(firstPending.round_type);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load interview session.');
    }
  };

  useEffect(() => {
    if (mode === 'S8') {
      loadQuestionBank();
    } else if (mode === 'S9' && activeSessionId) {
      if (
        initialSession?.sessionId === activeSessionId &&
        initialSession.rounds.length > 0 &&
        hydratedSessionRef.current !== activeSessionId
      ) {
        hydratedSessionRef.current = activeSessionId;
        setRounds(initialSession.rounds);
        const inProgress = initialSession.rounds.find((r) => r.status === 'in_progress');
        const firstPending = initialSession.rounds.find((r) => r.status === 'pending');
        if (inProgress) setActiveRoundType(inProgress.round_type);
        else if (firstPending) setActiveRoundType(firstPending.round_type);
      } else {
        hydratedSessionRef.current = activeSessionId;
        loadSession(activeSessionId);
      }
    }
  }, [mode, activeSessionId, initialSession, loadQuestionBank]);

  // Attach media stream cleanly whenever video element mounts
  useEffect(() => {
    if (camActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [camActive, mode, showCalibratorModal]);

  // Timer for active turn
  useEffect(() => {
    if (mode !== 'S9' || paused) return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, paused]);

  // WebSocket live cue bridge
  useEffect(() => {
    if (mode !== 'S9' || !activeSessionId) return;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${protocol}://${window.location.host}/ws/interview`);
    wsRef.current = ws;

    ws.onopen = () => {
      try {
        ws.send(
          JSON.stringify({
            type: 'auth',
            token: getAuthToken(),
            sessionId: activeSessionId,
          })
        );
      } catch {
        // ignore closed socket
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          cues?: Array<{ kind: string; text: string; severity: 'nominal' | 'advisory' }>;
        };
        if (msg.type === 'cue' && Array.isArray(msg.cues)) {
          setLiveCues(msg.cues);
        }
      } catch {
        // ignore
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [mode, activeSessionId]);

  const activeRound = rounds.find((r) => r.round_type === activeRoundType) ?? rounds[0];
  const currentTurn =
    activeRound?.turns.find((t) => !t.transcript) ??
    activeRound?.turns[activeRound.turns.length - 1] ??
    null;

  // Browser integrity monitor in S9
  useEffect(() => {
    if (mode !== 'S9' || !activeSessionId || !telemetryConsent.integrityMonitoringConsent) {
      return;
    }
    const detach = attachBrowserIntegrityListeners({
      tracker: integrityTrackerRef.current,
      getElapsedMs: () => Date.now() - sessionStartEpochRef.current,
      getTurnId: () => currentTurn?.id ?? null,
      getStream: () => streamRef.current,
      onEvent: (ev) => {
        if (ev.severity === 'notice') {
          setIntegrityNoticeCount((n) => n + 1);
        }
      },
    });
    return () => detach();
  }, [mode, activeSessionId, telemetryConsent.integrityMonitoringConsent, currentTurn?.id]);

  // Start Web Audio SpeechTurnAnalyzer pipeline when audio stream is active in S9
  useEffect(() => {
    audioPipelineRef.current?.stop();
    audioPipelineRef.current = null;

    if (
      mode !== 'S9' ||
      paused ||
      !streamRef.current ||
      !telemetryConsent.speechAnalysisConsent ||
      streamRef.current.getAudioTracks().length === 0
    ) {
      return;
    }

    const pipeline = startBrowserAudioAnalysis({
      stream: streamRef.current,
      analyzer: speechAnalyzerRef.current,
      getTimestampMs: () => Date.now() - turnStartEpochRef.current,
      onVoiceOnset: () => {
        // Real barge-in interruption: stop TTS immediately when candidate begins speaking
        setInterviewerSpeaking((speakingNow) => {
          setSynthesizingVoice((synthNow) => {
            if (speakingNow || synthNow) {
              stopSpeech();
              setBargeInNotice('Paused interviewer — listening to you');
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(
                  JSON.stringify({
                    type: 'interviewer_interrupt',
                    turnId: currentTurn?.id,
                    atMs: Date.now() - turnStartEpochRef.current,
                  })
                );
              }
            }
            return false;
          });
          return false;
        });
      },
      onSample: (feat) => {
        setLiveAudioFeat(feat);
      },
    });

    audioPipelineRef.current = pipeline;
    return () => {
      pipeline?.stop();
      audioPipelineRef.current = null;
    };
  }, [mode, paused, camActive, micActive, telemetryConsent.speechAnalysisConsent, stopSpeech, currentTurn?.id]);

  // Real-time MediaPipe 478-landmark visual gaze + head pose loop + WebSocket cue_batch (250ms cadence)
  useEffect(() => {
    if (mode !== 'S9' || paused) return;

    let tickCount = 0;
    const id = window.setInterval(() => {
      tickCount += 1;
      const nowOffsetMs = Date.now() - turnStartEpochRef.current;

      let latestFrame: FrameGazeMeasurement | null = null;
      if (
        camActive &&
        telemetryConsent.visualTrackingConsent &&
        !telemetryConsent.accessibleNonCameraMode &&
        videoRef.current &&
        canvasRef.current &&
        videoRef.current.videoWidth > 0 &&
        landmarkerRef.current
      ) {
        try {
          const lum = computeFrameMeanLuminance(videoRef.current, canvasRef.current);
          const detection = landmarkerRef.current.detectForVideo(videoRef.current, performance.now());
          const faces = detection.faceLandmarks ?? [];
          const primary = faces[0];
          const matrix = detection.facialTransformationMatrixes?.[0]?.data ?? null;
          const features = primary ? extractEyeFeatures(primary, matrix) : null;

          const rawMeasurement = classifyGazeFrame({
            features,
            faceCount: faces.length,
            meanLuminance: lum,
            calibration: calibrationRef.current,
            timestampMs: nowOffsetMs,
          });
          latestFrame = visualTrackerRef.current.recordFrame(rawMeasurement);
          setLiveGaze(latestFrame);
        } catch {
          // transient MediaPipe frame decode glitch
        }
      } else if (!camActive && !telemetryConsent.accessibleNonCameraMode) {
        setLiveGaze(null);
      }

      // Send live cues + summary preview every ~1.25s (5 ticks)
      if (tickCount % 5 === 0) {
        const deliverySnapshot = speechAnalyzerRef.current.summarize(
          Math.max(1000, elapsedSec * 1000),
          answerText
        );
        setLiveDeliveryPreview(deliverySnapshot);

        const visualSnapshot =
          camActive && telemetryConsent.visualTrackingConsent
            ? visualTrackerRef.current.summarizeTurn(250)
            : null;
        setLiveVisualSummary(visualSnapshot);

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'cue_batch',
              wpm: deliverySnapshot.speakingWpm || deliverySnapshot.overallWpm,
              fillers: deliverySnapshot.fillerCount,
              longPausesCount: deliverySnapshot.longPausesCount,
              micDropout: deliverySnapshot.micDropoutCount > 0,
              lightingOk: latestFrame ? latestFrame.lightingQuality !== 'poor' : undefined,
              gazeCategory: latestFrame?.category,
              gazeConfidence: latestFrame?.confidence,
              calibrationQuality: calibrationRef.current?.quality ?? 'uncalibrated',
              unreliableReason: latestFrame?.unavailableReason ?? visualSnapshot?.unreliableReason ?? undefined,
              faceCount: latestFrame?.faceCount,
              headPose: latestFrame?.headPose ?? undefined,
              postureUpright: latestFrame?.headPose
                ? Math.abs(latestFrame.headPose.yawDeg) < 24 && Math.abs(latestFrame.headPose.pitchDeg) < 22
                : undefined,
            })
          );
        }
      }
    }, 250);

    return () => window.clearInterval(id);
  }, [
    mode,
    paused,
    camActive,
    telemetryConsent.visualTrackingConsent,
    telemetryConsent.accessibleNonCameraMode,
    answerText,
    elapsedSec,
  ]);

  // Cleanup media & TTS on unmount
  useEffect(() => {
    return () => {
      if (calibrationTimerRef.current !== null) {
        window.clearInterval(calibrationTimerRef.current);
      }
      stopSpeech();
      audioPipelineRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      recognitionRef.current?.stop();
      landmarkerRef.current?.close?.();
    };
  }, [stopSpeech]);

  const stopAllMedia = () => {
    stopSpeech();
    audioPipelineRef.current?.stop();
    audioPipelineRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setMicActive(false);
    setCamActive(false);
  };

  const handleRunDeviceCheck = useCallback(
    async (targetMode: 'voice_video' | 'audio_only' | 'text_fallback') => {
      setMediaMode(targetMode);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCamActive(false);
      setLiveGaze(null);

      setTelemetryConsent((prev) => ({
        ...prev,
        visualTrackingConsent: targetMode === 'voice_video' ? prev.visualTrackingConsent : false,
        speechAnalysisConsent: targetMode !== 'text_fallback' ? prev.speechAnalysisConsent : false,
        accessibleNonCameraMode: targetMode !== 'voice_video',
      }));

      if (targetMode === 'text_fallback') {
        recognitionRef.current?.stop();
        recognitionRef.current = null;
        setMicActive(false);
        setDeviceCheckStatus(
          'Accessible Text-Only Mode active: zero camera/mic required, zero scoring penalty.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: targetMode === 'voice_video',
        });
        streamRef.current = stream;
        if (targetMode === 'voice_video') {
          setCamActive(true);
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
          const lm = await ensureFaceLandmarker();
          setDeviceCheckStatus(
            lm
              ? 'Camera, Microphone & MediaPipe 478-landmark FaceLandmarker active locally in browser. Run 6-point calibration below to separate camera lens vs screen gaze.'
              : 'Camera & Microphone active, but MediaPipe vision model could not load. Eye-gaze measurement will honestly report unavailable.'
          );
        } else {
          setDeviceCheckStatus(
            'Accessible Audio-Only Mode active: Microphone acoustic analysis ready with zero scoring penalty.'
          );
        }
      } catch {
        setDeviceCheckStatus(
          'Browser blocked camera/mic access — allow permissions in browser address bar or continue in Audio/Text mode (zero penalty).'
        );
        if (targetMode === 'voice_video') {
          setMediaMode('text_fallback');
          setTelemetryConsent((prev) => ({ ...prev, accessibleNonCameraMode: true, visualTrackingConsent: false }));
        }
      }
    },
    [ensureFaceLandmarker]
  );

  // Auto-request camera when entering S9 in voice_video mode if not already active
  useEffect(() => {
    if (mode === 'S9' && mediaMode === 'voice_video' && !camActive && telemetryConsent.visualTrackingConsent) {
      void handleRunDeviceCheck('voice_video');
    }
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // 6-Point Camera Calibration Routine
  const runSixPointCalibration = useCallback(async () => {
    if (!camActive || !videoRef.current || !canvasRef.current) {
      setError('Enable camera before running 6-point gaze calibration.');
      return;
    }
    const lm = await ensureFaceLandmarker();
    if (!lm) {
      const poorFallback = buildCalibrationProfile({}, false);
      calibrationRef.current = poorFallback;
      visualTrackerRef.current.setCalibration(poorFallback);
      setCalibrationProfile(poorFallback);
      return;
    }

    if (calibrationTimerRef.current !== null) {
      window.clearInterval(calibrationTimerRef.current);
      calibrationTimerRef.current = null;
    }

    calibrationSamplesRef.current = {};
    let idx = 0;
    let ticksAtPoint = 0;
    let lightingSamples = 0;
    let totalLighting = 0;
    setCalibratingIdx(0);

    calibrationTimerRef.current = window.setInterval(() => {
      if (!videoRef.current || !canvasRef.current || !landmarkerRef.current) return;
      const point = CALIBRATION_POINTS[idx];
      if (!point) {
        if (calibrationTimerRef.current !== null) {
          window.clearInterval(calibrationTimerRef.current);
          calibrationTimerRef.current = null;
        }
        setCalibratingIdx(null);
        const avgLum = lightingSamples > 0 ? totalLighting / lightingSamples : 60;
        const resultProfile = buildCalibrationProfile(calibrationSamplesRef.current, avgLum >= 36);
        calibrationRef.current = resultProfile;
        visualTrackerRef.current.setCalibration(resultProfile);
        setCalibrationProfile(resultProfile);

        if (activeSessionId) {
          void apiFetch(`/sessions/${activeSessionId}/telemetry`, {
            method: 'POST',
            body: JSON.stringify({ calibrationSummary: resultProfile }),
          }).catch(() => {});
        }
        return;
      }

      try {
        const lum = computeFrameMeanLuminance(videoRef.current, canvasRef.current);
        totalLighting += lum;
        lightingSamples += 1;
        const detection = landmarkerRef.current.detectForVideo(videoRef.current, performance.now());
        const primary = detection.faceLandmarks?.[0];
        const matrix = detection.facialTransformationMatrixes?.[0]?.data ?? null;
        if (primary) {
          const vec = extractEyeFeatures(primary, matrix);
          if (vec) {
            const arr = calibrationSamplesRef.current[point.id] ?? [];
            arr.push(vec);
            calibrationSamplesRef.current[point.id] = arr;
          }
        }
      } catch {
        // skip transient frame
      }

      ticksAtPoint += 1;
      if (ticksAtPoint >= 7) {
        ticksAtPoint = 0;
        idx += 1;
        if (idx < CALIBRATION_POINTS.length) {
          setCalibratingIdx(idx);
        } else {
          // Finalize on next or immediately
          if (calibrationTimerRef.current !== null) {
            window.clearInterval(calibrationTimerRef.current);
            calibrationTimerRef.current = null;
          }
          setCalibratingIdx(null);
          const avgLum = lightingSamples > 0 ? totalLighting / lightingSamples : 60;
          const resultProfile = buildCalibrationProfile(calibrationSamplesRef.current, avgLum >= 36);
          calibrationRef.current = resultProfile;
          visualTrackerRef.current.setCalibration(resultProfile);
          setCalibrationProfile(resultProfile);
          if (activeSessionId) {
            void apiFetch(`/sessions/${activeSessionId}/telemetry`, {
              method: 'POST',
              body: JSON.stringify({ calibrationSummary: resultProfile }),
            }).catch(() => {});
          }
        }
      }
    }, 200);
  }, [camActive, ensureFaceLandmarker, activeSessionId]);

  const handleToggleSpeechDictation = () => {
    if (micActive && recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setMicActive(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (e: {
          results: ArrayLike<{ 0: { transcript: string; confidence?: number }; isFinal: boolean }>;
        }) => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: (e: {
          results: ArrayLike<{ 0: { transcript: string; confidence?: number }; isFinal: boolean }>;
        }) => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Live speech recognition is unavailable in this browser; type or paste your spoken answer below.');
      return;
    }

    // Also acquire audio stream for real Web Audio acoustic telemetry if user came from text_fallback
    if (!streamRef.current && telemetryConsent.speechAnalysisConsent && navigator.mediaDevices?.getUserMedia) {
      void navigator.mediaDevices
        .getUserMedia({ audio: true, video: false })
        .then((s) => {
          streamRef.current = s;
        })
        .catch(() => {});
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (event) => {
      let combined = '';
      let lastConf: number | undefined;
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        combined += `${res[0].transcript} `;
        if (typeof res[0].confidence === 'number' && res[0].confidence > 0) {
          lastConf = res[0].confidence;
        }
      }
      const trimmed = combined.trim();
      setAnswerText(trimmed);
      speechAnalyzerRef.current.onTranscriptUpdate(trimmed, lastConf);
    };
    rec.onerror = () => {
      setMicActive(false);
    };
    rec.start();
    recognitionRef.current = rec;
    setMicActive(true);
  };

  const handleDatasetFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDatasetFormat(file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv');
    setDatasetRaw(text);
  };

  const handleImportDataset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!datasetRaw.trim()) return;
    setDatasetNotice(null);
    setError(null);
    setImportingDataset(true);
    try {
      const res = await apiFetch<{ imported: number }>('/question-bank/import', {
        method: 'POST',
        body: JSON.stringify({
          format: datasetFormat,
          rawContent: datasetRaw,
          defaultRoleId: profile?.target_role_id,
        }),
      });
      setDatasetNotice(`Imported ${res.imported} real-world question(s) into the scenario bank.`);
      setDatasetRaw('');
      await loadQuestionBank();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import question dataset.');
    } finally {
      setImportingDataset(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatingSession(true);
    sessionStartEpochRef.current = Date.now();
    turnStartEpochRef.current = Date.now();
    integrityTrackerRef.current.reset();
    flushedIntegrityCountRef.current = 0;
    visualTrackerRef.current.resetTurn();
    speechAnalyzerRef.current.reset();

    try {
      const res = await apiFetch<{ sessionId: string; rounds?: InterviewRound[] }>('/sessions', {
        method: 'POST',
        body: JSON.stringify({
          rounds: selectedRounds,
          difficulty,
          pressureLevel,
          interviewerPersonality,
          consentAccepted,
          telemetryConsent,
          privacyMode: telemetryConsent.accessibleNonCameraMode
            ? mediaMode === 'audio_only'
              ? 'audio_only'
              : 'accessible_text'
            : 'standard',
          calibrationSummary: calibrationRef.current ?? {},
          deviceCheck: {
            micReady: mediaMode !== 'text_fallback',
            cameraEnabled: mediaMode === 'voice_video' && telemetryConsent.visualTrackingConsent,
            mode: mediaMode,
          },
        }),
      });
      await onSessionCreated(res.sessionId, res.rounds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create session.');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleStartRound = async (roundType: RoundType) => {
    if (!activeSessionId) return;
    setError(null);
    setStartingRound(true);
    visualTrackerRef.current.resetTurn();
    speechAnalyzerRef.current.reset();
    turnStartEpochRef.current = Date.now();
    try {
      const res = await apiFetch<{ roundId: string; rounds?: InterviewRound[] }>(
        `/sessions/${activeSessionId}/rounds/${roundType}/start`,
        { method: 'POST' }
      );
      setActiveRoundType(roundType);
      setElapsedSec(0);
      setAnswerText('');
      setSelectedMcqIdx(null);
      if (res.rounds && res.rounds.length > 0) {
        setRounds(res.rounds);
      } else {
        await loadSession(activeSessionId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start round.');
    } finally {
      setStartingRound(false);
    }
  };

  const handleSubmitAnswer = async (turnId: string, mcqOptions?: string[]) => {
    if (!activeSessionId) return;
    const finalTranscript =
      mcqOptions && selectedMcqIdx !== null
        ? `Selected option ${selectedMcqIdx + 1}: ${mcqOptions[selectedMcqIdx]}. ${answerText}`.trim()
        : answerText.trim();

    if (!finalTranscript) {
      setError('Speak via microphone or type your response before submitting.');
      return;
    }

    stopSpeech();
    if (micActive && recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setMicActive(false);
    }

    const durationMs = Math.max(4000, elapsedSec * 1000);
    const deliveryMetrics = telemetryConsent.speechAnalysisConsent
      ? speechAnalyzerRef.current.summarize(durationMs, finalTranscript)
      : null;

    const visualSummary =
      camActive && telemetryConsent.visualTrackingConsent && !telemetryConsent.accessibleNonCameraMode
        ? visualTrackerRef.current.summarizeTurn(250)
        : null;

    const allIntegrity = telemetryConsent.integrityMonitoringConsent
      ? integrityTrackerRef.current.getSummary(Date.now() - sessionStartEpochRef.current).events
      : [];
    const newIntegrityEvents = allIntegrity.slice(flushedIntegrityCountRef.current);
    flushedIntegrityCountRef.current = allIntegrity.length;

    // Build honest non-fabricated signals array (null metrics omitted, never fake 82%)
    const honestSignals: Array<{
      kind: 'pace' | 'filler' | 'silence' | 'gaze' | 'facial_engagement' | 'posture' | 'lighting';
      value: number;
      label: string;
      atMs: number;
    }> = [];

    if (deliveryMetrics) {
      honestSignals.push({
        kind: 'silence',
        value: deliveryMetrics.silenceMs,
        label: `${deliveryMetrics.longPausesCount} long pause(s), ${(deliveryMetrics.silenceMs / 1000).toFixed(1)}s silence`,
        atMs: durationMs,
      });
    }

    if (visualSummary && visualSummary.validCoveragePct >= 20 && visualSummary.cameraDirectedPct !== null) {
      honestSignals.push({
        kind: 'gaze',
        value: visualSummary.cameraDirectedPct,
        label: `Camera ${visualSummary.cameraDirectedPct}% / Screen ${visualSummary.screenDirectedPct ?? 0}% (${visualSummary.calibrationQuality} cal)`,
        atMs: durationMs,
      });
      honestSignals.push({
        kind: 'lighting',
        value: visualSummary.poorLightingFrames > visualSummary.totalFrames * 0.4 ? 0 : 1,
        label:
          visualSummary.poorLightingFrames > visualSummary.totalFrames * 0.4
            ? 'Poor lighting detected'
            : 'Adequate scene lighting',
        atMs: durationMs,
      });
    }

    setError(null);
    setSubmittingAnswer(true);
    try {
      await apiFetch(`/sessions/${activeSessionId}/turns/${turnId}/answer`, {
        method: 'POST',
        body: JSON.stringify({
          transcript: finalTranscript,
          durationMs,
          sandboxResult: sandboxResult ?? undefined,
          deliveryMetrics,
          visualSummary,
          integrityEvents: newIntegrityEvents,
          signals: honestSignals,
        }),
      });
      setAnswerText('');
      setSelectedMcqIdx(null);
      setSandboxResult(null);
      setShowSandboxOverride(false);
      setElapsedSec(0);
      setBargeInNotice(null);
      turnStartEpochRef.current = Date.now();
      visualTrackerRef.current.resetTurn();
      speechAnalyzerRef.current.reset();
      await loadSession(activeSessionId);
      await onJourneyRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate answer.');
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleGenerateReport = async () => {
    if (!activeSessionId) return;
    setError(null);
    setGeneratingReport(true);
    try {
      if (telemetryConsent.integrityMonitoringConsent) {
        const remaining = integrityTrackerRef.current
          .getSummary(Date.now() - sessionStartEpochRef.current)
          .events.slice(flushedIntegrityCountRef.current);
        if (remaining.length > 0) {
          await apiFetch(`/sessions/${activeSessionId}/telemetry`, {
            method: 'POST',
            body: JSON.stringify({ integrityEvents: remaining }),
          }).catch(() => {});
        }
      }
      stopAllMedia();
      await apiFetch(`/sessions/${activeSessionId}/report`, {
        method: 'POST',
        body: JSON.stringify({ planDays: 7 }),
      });
      await onJourneyRefresh();
      onNavigateStage('S10');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate post-interview report.');
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleDeleteSessionTelemetry = async () => {
    if (!activeSessionId) return;
    setDeletingTelemetry(true);
    setError(null);
    try {
      await apiFetch(`/sessions/${activeSessionId}/telemetry`, { method: 'DELETE' });
      visualTrackerRef.current.resetTurn();
      integrityTrackerRef.current.reset();
      calibrationRef.current = null;
      setCalibrationProfile(null);
      setLiveVisualSummary(null);
      setLiveGaze(null);
      setIntegrityNoticeCount(0);
      setPrivacyNotice('All behavioral visual, speech acoustic & integrity telemetry for this session has been deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session telemetry.');
    } finally {
      setDeletingTelemetry(false);
    }
  };

  // Auto-speak active interviewer turn (acknowledgment + question)
  useEffect(() => {
    if (
      mode === 'S9' &&
      currentTurn &&
      !currentTurn.transcript &&
      lastSpokenTurnIdRef.current !== currentTurn.id
    ) {
      lastSpokenTurnIdRef.current = currentTurn.id;
      turnStartEpochRef.current = Date.now();
      speechAnalyzerRef.current.reset();
      visualTrackerRef.current.resetTurn();
      const ack = currentTurn.interviewer_ack || currentTurn.rubric?.acknowledgment || '';
      const spokenScript = ack ? `${ack} ${currentTurn.question}` : currentTurn.question;
      if (autoSpeak) {
        void speakText(
          spokenScript,
          activeRound?.round_type,
          currentTurn.rubric?.interviewerPersonality
        );
      } else {
        speechAnalyzerRef.current.markPromptFinished(0);
      }
    }
  }, [mode, autoSpeak, currentTurn, activeRound?.round_type, speakText]);

  const activeCalibrationPoint =
    calibratingIdx !== null ? CALIBRATION_POINTS[calibratingIdx] : null;

  // S8 View
  if (mode === 'S8' || !activeSessionId) {
    return (
      <div className="space-y-8">
        <canvas ref={canvasRef} width={48} height={36} className="hidden" />
        <div className="border-b border-slate-200 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500">
              Stage S8 · Interview Intelligence 2.0 Studio Setup · Target:{' '}
              {profile?.target_job_title || profile?.target_role_name || 'Role'}
              {profile?.target_company_name ? ` at ${profile.target_company_name}` : ''} (
              {profile?.target_company_type ?? 'core'} firm)
            </div>
            <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 mt-1">
              Configure AI Interviewer, Gaze Calibration &amp; Privacy
            </h1>
            <p className="text-sm text-slate-600 mt-1 max-w-3xl">
              Realistic 1-on-1 spoken mock interview with local MediaPipe 478-landmark 6-point gaze calibration, real Web Audio speech intelligence, and strict non-penalizing privacy controls.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900 shrink-0">
            <Shield className="h-3.5 w-3.5 text-blue-700" />
            AI Interviewer · Zero Gaze/Voice Scoring Bias
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleCreateSession} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-6">
            {/* Rounds + Personality */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Select Rounds (R1 to R5)
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedRounds(['R1', 'R2', 'R3', 'R4', 'R5'])}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                >
                  Select Full Loop
                </button>
              </div>

              <div className="space-y-2.5">
                {(['R1', 'R2', 'R3', 'R4', 'R5'] as RoundType[]).map((r) => {
                  const checked = selectedRounds.includes(r);
                  const info = ROUND_INFO[r];
                  return (
                    <label
                      key={r}
                      className={`flex items-start gap-3 rounded-lg border p-3.5 cursor-pointer transition-colors ${
                        checked ? 'border-blue-700 bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedRounds((prev) => [...prev, r].sort());
                          } else if (selectedRounds.length > 1) {
                            setSelectedRounds((prev) => prev.filter((x) => x !== r));
                          }
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <div className="flex-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{info.title}</span>
                          <span className="font-mono text-[11px] text-slate-500">{info.duration}</span>
                        </div>
                        <div className="text-slate-600 mt-0.5">
                          {info.format} · {info.pressure}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {/* Interviewer Personality Selection */}
              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-900">
                    AI Interviewer Personality
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Adjusts conversational tone &amp; adaptive follow-ups
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PERSONALITY_OPTIONS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setInterviewerPersonality(p.id)}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        interviewerPersonality === p.id
                          ? 'border-blue-700 bg-blue-50/70'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">{p.label}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">{p.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Difficulty Calibration
                  </label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="Standard">Standard</option>
                    <option value="Challenging">Challenging</option>
                    <option value="Bar-Raiser">Bar-Raiser</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Pressure Level
                  </label>
                  <select
                    value={pressureLevel}
                    onChange={(e) => setPressureLevel(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="Low">Low (Conversational)</option>
                    <option value="Moderate">Moderate (Follow-up probes)</option>
                    <option value="High">High (60s curveballs &amp; constraints)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Interviewer Human Voice
                  </label>
                  <select
                    value={interviewerVoice}
                    onChange={(e) =>
                      handleSelectVoice(e.target.value as 'Zephyr' | 'Kore' | 'Puck' | 'Charon')
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="Zephyr">Zephyr (Warm &amp; Casual)</option>
                    <option value="Kore">Kore (Calm &amp; Clear)</option>
                    <option value="Puck">Puck (Upbeat &amp; Friendly)</option>
                    <option value="Charon">Charon (Steady &amp; Grounded)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Role Scenario Bank & Custom Dataset Import */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-blue-700" />
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Role Real-World Scenario Bank ({bankQuestions.length} loaded)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDatasetImporter((v) => !v)}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                >
                  {showDatasetImporter ? 'Hide Dataset Importer' : 'Import Custom CSV / JSON Dataset'}
                </button>
              </div>

              {datasetNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  {datasetNotice}
                </div>
              )}

              {bankQuestions.length > 0 && (
                <div className="space-y-1.5 text-xs text-slate-600">
                  {bankQuestions.slice(0, 3).map((q) => (
                    <div key={q.id} className="rounded-md bg-slate-50 px-3 py-2 border border-slate-200/70">
                      <span className="font-mono font-semibold text-blue-700 mr-1.5">{q.round_type}</span>
                      <span className="font-medium text-slate-800">{q.title}</span>
                    </div>
                  ))}
                </div>
              )}

              {showDatasetImporter && (
                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <p className="text-xs text-slate-600">
                    Upload or paste a downloaded question dataset (CSV columns:{' '}
                    <code className="font-mono">role,round,title,question,rubric</code> or JSON array).
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={datasetFormat}
                      onChange={(e) => setDatasetFormat(e.target.value as 'csv' | 'json')}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="csv">CSV Format</option>
                      <option value="json">JSON Format</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                      <Upload className="h-3.5 w-3.5" /> Choose CSV / JSON File
                      <input
                        type="file"
                        accept=".csv,.json,.txt"
                        onChange={handleDatasetFileUpload}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={4}
                    value={datasetRaw}
                    onChange={(e) => setDatasetRaw(e.target.value)}
                    placeholder={`role,round,title,question,rubric\nSoftware Engineer,R3,Cache Stampede,Your Redis cache expires at midnight and traffic hits the DB 50x. How do you mitigate?,Request coalescing|Jittered TTL`}
                    className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={handleImportDataset}
                    disabled={importingDataset || !datasetRaw.trim()}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {importingDataset ? 'Importing Dataset...' : 'Import Questions Into Bank'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right: 6-Point Camera Calibration, Accessible Non-Camera Mode & Consent Controls */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Camera Calibration &amp; Privacy
                </h2>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800">
                  <Lock className="h-3 w-3" /> Browser-Only Video
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['voice_video', 'Cam + Voice'],
                    ['audio_only', 'Voice Only'],
                    ['text_fallback', 'Text Only'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => void handleRunDeviceCheck(m)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                      mediaMode === m
                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {mediaMode !== 'voice_video' && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                  Accessible Non-Camera Mode enabled — <strong>zero scoring penalty</strong>. Technical, depth, and communication rubric evaluations remain identical.
                </div>
              )}

              {mediaMode === 'voice_video' && !camActive && (
                <button
                  type="button"
                  onClick={() => void handleRunDeviceCheck('voice_video')}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-blue-700 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                >
                  <Camera className="h-4 w-4" /> Enable Camera &amp; MediaPipe Landmark Engine
                </button>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                {deviceCheckStatus}
              </div>

              {visionLoadError && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>{visionLoadError}</span>
                </div>
              )}

              {mediaMode === 'voice_video' && (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-900 aspect-video flex items-center justify-center">
                    {camActive ? (
                      <video
                        ref={videoRef}
                        autoPlay
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="text-xs text-slate-400 px-4 text-center">
                        Enable camera above to preview framing &amp; run 6-point gaze calibration.
                      </div>
                    )}

                    {/* Interactive 6-Point Calibration Overlay (SVG coordinate system, zero inline styles) */}
                    {activeCalibrationPoint && (
                      <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="absolute inset-0 h-full w-full pointer-events-none bg-slate-950/35"
                      >
                        <circle
                          cx={activeCalibrationPoint.anchorX}
                          cy={activeCalibrationPoint.anchorY}
                          r={4.2}
                          fill="#2563eb"
                          stroke="#ffffff"
                          strokeWidth={1.2}
                        />
                        <circle
                          cx={activeCalibrationPoint.anchorX}
                          cy={activeCalibrationPoint.anchorY}
                          r={1.4}
                          fill="#ffffff"
                        />
                      </svg>
                    )}
                  </div>

                  {activeCalibrationPoint ? (
                    <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between font-semibold text-blue-950">
                        <span>{activeCalibrationPoint.title}</span>
                        <span className="font-mono">Point {(calibratingIdx ?? 0) + 1} / 6</span>
                      </div>
                      <p className="text-blue-900">{activeCalibrationPoint.instruction}</p>
                    </div>
                  ) : (
                    camActive && (
                      <button
                        type="button"
                        onClick={() => void runSixPointCalibration()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                      >
                        <Crosshair className="h-3.5 w-3.5 text-blue-700" />
                        {calibrationProfile ? 'Re-Run 6-Point Camera Calibration' : 'Run 6-Point Camera Calibration (~9s)'}
                      </button>
                    )
                  )}

                  {calibrationProfile && (
                    <div
                      className={`rounded-lg border p-3 text-xs space-y-1 ${
                        calibrationProfile.quality === 'poor' || calibrationProfile.quality === 'uncalibrated'
                          ? 'border-amber-200 bg-amber-50 text-amber-950'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>Calibration Quality: {calibrationProfile.quality.toUpperCase()}</span>
                        <span className="font-mono text-[11px]">
                          {calibrationProfile.cameraVsScreenSeparable
                            ? 'Camera vs Screen Separated'
                            : 'Reduced Cam/Screen Separation'}
                        </span>
                      </div>
                      {calibrationProfile.warningMessage && (
                        <p className="text-[11px]">{calibrationProfile.warningMessage}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Granular Telemetry Consent Toggles */}
              <div className="border-t border-slate-100 pt-3 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  Granular Telemetry Preferences
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={telemetryConsent.visualTrackingConsent && mediaMode === 'voice_video'}
                    disabled={mediaMode !== 'voice_video'}
                    onChange={(e) =>
                      setTelemetryConsent((prev) => ({ ...prev, visualTrackingConsent: e.target.checked }))
                    }
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>Visual Gaze &amp; Head-Pose Tracking (frames stay strictly in browser; never uploaded or saved)</span>
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={telemetryConsent.speechAnalysisConsent && mediaMode !== 'text_fallback'}
                    disabled={mediaMode === 'text_fallback'}
                    onChange={(e) =>
                      setTelemetryConsent((prev) => ({ ...prev, speechAnalysisConsent: e.target.checked }))
                    }
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>Acoustic Delivery Intelligence (WPM, pauses, pitch F0 &amp; volume stability; accent never penalized)</span>
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={telemetryConsent.integrityMonitoringConsent}
                    onChange={(e) =>
                      setTelemetryConsent((prev) => ({ ...prev, integrityMonitoringConsent: e.target.checked }))
                    }
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>Browser Visibility &amp; Focus Telemetry (neutral evaluator log only; never auto-fails)</span>
                </label>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1 border-t border-slate-100">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>
                  I confirm I am interacting with an AI interviewer and understand that gaze, pitch, and visibility telemetry <strong className="font-semibold text-slate-900">never penalize</strong> technical, composure, or hiring readiness scores. Raw video is never retained.
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={creatingSession}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {creatingSession ? 'Initializing Live Studio...' : 'Enter Live Interview Studio (S9)'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // S9 Active Live Spoken + MediaPipe Vision Interview Studio
  const allRoundsDone = rounds.length > 0 && rounds.every((r) => r.status === 'completed');

  return (
    <div className="space-y-6">
      <canvas ref={canvasRef} width={48} height={36} className="hidden" />

      {/* Top Studio Header with Real MediaPipe Gaze & Calibration Controls */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-8 p-6 flex flex-col justify-between space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Stage S9 · Live Interview ({PERSONALITY_OPTIONS.find((p) => p.id === interviewerPersonality)?.label ?? 'Friendly Coach'}) · {profile?.target_company_name || profile?.target_role_name || 'Role'} · {difficulty}
                </div>
                <h1 className="font-display text-2xl font-bold text-slate-900 mt-0.5">
                  {activeRound ? ROUND_INFO[activeRound.round_type].title : 'Interview Studio'}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Interviewer human voice"
                  value={interviewerVoice}
                  onChange={(e) =>
                    handleSelectVoice(e.target.value as 'Zephyr' | 'Kore' | 'Puck' | 'Charon')
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="Zephyr">Voice: Zephyr</option>
                  <option value="Kore">Voice: Kore</option>
                  <option value="Puck">Voice: Puck</option>
                  <option value="Charon">Voice: Charon</option>
                </select>
                <select
                  aria-label="Interviewer speech speed"
                  value={speechRate}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setSpeechRate(next);
                    if (audioRef.current) audioRef.current.playbackRate = next;
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-700"
                >
                  <option value={0.85}>0.85x</option>
                  <option value={1}>1.0x</option>
                  <option value={1.15}>1.15x</option>
                  <option value={1.25}>1.25x</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowCaptions((c) => !c)}
                  aria-pressed={showCaptions}
                  className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-medium ${
                    showCaptions
                      ? 'border-blue-200 bg-blue-50 text-blue-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  CC
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) stopSpeech();
                    setAutoSpeak((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    autoSpeak
                      ? 'border-blue-200 bg-blue-50 text-blue-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  {autoSpeak ? 'Voice On' : 'Muted'}
                </button>
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-800">
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
                  {String(elapsedSec % 60).padStart(2, '0')}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextPaused = !paused;
                    setPaused(nextPaused);
                    if (telemetryConsent.integrityMonitoringConsent) {
                      integrityTrackerRef.current.recordEvent(
                        nextPaused ? 'session_paused' : 'session_resumed',
                        Date.now() - sessionStartEpochRef.current,
                        currentTurn?.id ?? null
                      );
                    }
                    if (wsRef.current?.readyState === WebSocket.OPEN) {
                      wsRef.current.send(JSON.stringify({ type: 'pause' }));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
              </div>
            </div>

            {/* Round Switcher & Calibration Trigger */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              {rounds.map((r) => {
                const isSelected = r.round_type === activeRound?.round_type;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setActiveRoundType(r.round_type)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                        : r.status === 'completed'
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {r.round_type}
                    {r.status === 'completed' && r.score !== null ? (
                      <span className="font-mono text-[11px] tabular-nums">({r.score})</span>
                    ) : null}
                  </button>
                );
              })}

              {camActive && (
                <button
                  type="button"
                  onClick={() => setShowCalibratorModal((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Crosshair className="h-3.5 w-3.5 text-blue-700" />
                  {calibrationProfile ? `Cal: ${calibrationProfile.quality}` : 'Calibrate Gaze'}
                </button>
              )}

              {allRoundsDone && (
                <button
                  type="button"
                  onClick={handleGenerateReport}
                  disabled={generatingReport}
                  className="ml-auto rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  {generatingReport ? 'Compiling S10 Report...' : 'Finish & Generate Report (S10)'}
                </button>
              )}
            </div>
          </div>

          {/* Right Video / Honest Live MediaPipe Gaze Box */}
          <div className="lg:col-span-4 relative min-h-[200px] border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-900">
            {camActive ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src="/src/assets/images/interview_studio_backdrop_1796475173555.jpg"
                alt="Acoustic interview studio environment"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover opacity-80"
              />
            )}

            {activeCalibrationPoint && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full pointer-events-none bg-slate-950/35"
              >
                <circle
                  cx={activeCalibrationPoint.anchorX}
                  cy={activeCalibrationPoint.anchorY}
                  r={4.5}
                  fill="#2563eb"
                  stroke="#ffffff"
                  strokeWidth={1.3}
                />
              </svg>
            )}

            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
              {!camActive ? (
                <div className="rounded-md bg-slate-900/85 px-2.5 py-1 text-[11px] text-slate-100 backdrop-blur-xs">
                  {telemetryConsent.accessibleNonCameraMode
                    ? 'Accessible non-camera mode (zero penalty)'
                    : 'Camera off — eye-gaze tracking unavailable'}
                </div>
              ) : !visionReady ? (
                <div className="rounded-md bg-amber-900/90 px-2.5 py-1 text-[11px] text-amber-100 backdrop-blur-xs">
                  {visionLoadError || 'Loading local MediaPipe landmark model...'}
                </div>
              ) : liveGaze ? (
                <div
                  className={`rounded-md px-2.5 py-1 text-[11px] font-mono backdrop-blur-xs flex items-center gap-2 ${
                    liveGaze.isAvailable
                      ? 'bg-slate-900/85 text-white'
                      : 'bg-amber-900/90 text-amber-100'
                  }`}
                >
                  <Eye className="h-3 w-3 text-emerald-400 shrink-0" />
                  <span>
                    {liveGaze.isAvailable
                      ? `${GAZE_LABELS[liveGaze.category]} (${Math.round(liveGaze.confidence * 100)}%)`
                      : liveGaze.unavailableReason || 'Gaze unavailable'}
                  </span>
                </div>
              ) : (
                <div className="rounded-md bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-200 backdrop-blur-xs">
                  Sampling facial &amp; iris landmarks...
                </div>
              )}
            </div>

            <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between rounded-md bg-slate-900/85 px-2.5 py-1.5 text-[11px] text-white backdrop-blur-xs">
              <span>{camActive ? 'Raw frames stay in browser' : 'Camera Disabled'}</span>
              <button
                type="button"
                onClick={() => void handleRunDeviceCheck(camActive ? 'audio_only' : 'voice_video')}
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                {camActive ? <VideoOff className="h-3 w-3" /> : <Camera className="h-3 w-3" />}
                {camActive ? 'Turn Off Cam' : 'Enable Cam'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Inline S9 Calibration Drawer */}
      {showCalibratorModal && camActive && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-semibold text-blue-950">
              {activeCalibrationPoint
                ? `${activeCalibrationPoint.title}: ${activeCalibrationPoint.instruction}`
                : '6-Point Personal Gaze Calibration'}
            </div>
            <p className="text-blue-900">
              Look at each blue target inside your camera preview frame so CareerMentor separates webcam gaze from screen gaze.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void runSixPointCalibration()}
              disabled={calibratingIdx !== null}
              className="rounded-lg bg-blue-700 px-3.5 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {calibratingIdx !== null ? `Calibrating (${calibratingIdx + 1}/6)...` : 'Start 6-Point Calibration'}
            </button>
            <button
              type="button"
              onClick={() => setShowCalibratorModal(false)}
              className="rounded-lg border border-blue-200 bg-white px-3 py-2 font-medium text-blue-900"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {privacyNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {privacyNotice}
        </div>
      )}

      {/* Active Round Workspace */}
      {activeRound && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-6">
            {activeRound.status === 'pending' ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4">
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  Ready for {ROUND_INFO[activeRound.round_type].title}
                </h2>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  {ROUND_INFO[activeRound.round_type].format}. Your AI interviewer adapts follow-ups dynamically to your answers.
                </p>
                <button
                  type="button"
                  onClick={() => handleStartRound(activeRound.round_type)}
                  disabled={startingRound}
                  className="rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {startingRound ? 'Interviewer Preparing Scenario...' : `Join ${activeRound.round_type} Interview`}
                </button>
              </div>
            ) : (
              <>
                {activeRound.pressureEvents.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-2.5 text-xs text-amber-950">
                    <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Live Interview Curveball: </span>
                      {activeRound.pressureEvents[activeRound.pressureEvents.length - 1].prompt_text}
                    </div>
                  </div>
                )}

                {currentTurn && !currentTurn.transcript && (
                  <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                    {(() => {
                      const qType = currentTurn.rubric.questionType;
                      const inferredCoding =
                        qType === 'coding' ||
                        /\b(write a function|implement|algorithm|big[- ]o|time complexity|hash map|array|deduplicate|rate limiter|two[- ]?sum)\b/i.test(
                          currentTurn.question
                        );
                      const inferredSql =
                        qType === 'sql' ||
                        /\b(write a .*query|sql|group by|having|window function|join)\b/i.test(
                          currentTurn.question
                        );
                      const typeLabel = inferredSql
                        ? 'SQL Problem'
                        : inferredCoding
                        ? 'Coding Challenge'
                        : qType === 'design'
                        ? 'System Scenario'
                        : qType === 'behavioral'
                        ? 'Behavioral · STAR'
                        : 'Resume Deep-Dive';
                      const ackText =
                        currentTurn.interviewer_ack || currentTurn.rubric?.acknowledgment || '';
                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                            <div className="flex flex-wrap items-center gap-2 font-mono">
                              <span className="font-semibold text-blue-700">{typeLabel}</span>
                              <span>·</span>
                              <span>
                                Turn {currentTurn.seq} / {activeRound.plan.targetTurns}
                              </span>
                              {currentTurn.rubric.adaptiveDifficulty && (
                                <>
                                  <span>·</span>
                                  <span className="text-slate-600">{currentTurn.rubric.adaptiveDifficulty}</span>
                                </>
                              )}
                              <span>·</span>
                              <span>
                                {synthesizingVoice
                                  ? `Synthesizing (${interviewerVoice})...`
                                  : interviewerSpeaking
                                  ? `Speaking (${interviewerVoice})`
                                  : bargeInNotice || 'Ready for Answer'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const script = ackText ? `${ackText} ${currentTurn.question}` : currentTurn.question;
                                void speakText(
                                  script,
                                  activeRound.round_type,
                                  currentTurn.rubric.interviewerPersonality
                                );
                              }}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
                            >
                              <Volume2 className="h-3.5 w-3.5" /> Replay Voice
                            </button>
                          </div>

                          {ackText && (
                            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 italic">
                              “{ackText}”
                            </div>
                          )}
                        </>
                      );
                    })()}

                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 text-sm sm:text-base font-medium text-slate-900 leading-relaxed">
                      {currentTurn.question}
                    </div>

                    {showCaptions && (
                      <div
                        aria-live="polite"
                        className="rounded-lg border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-100 flex items-center justify-between gap-3"
                      >
                        <span className="truncate">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-blue-300 mr-2">
                            Live CC · {interviewerVoice} ({speechRate}x)
                          </span>
                          {currentTurn.question}
                        </span>
                      </div>
                    )}

                    {currentTurn.rubric.mcqOptions && currentTurn.rubric.mcqOptions.length > 0 && (
                      <div className="space-y-2">
                        {currentTurn.rubric.mcqOptions.map((opt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedMcqIdx(idx)}
                            className={`w-full rounded-lg border px-4 py-2.5 text-left text-xs transition-colors ${
                              selectedMcqIdx === idx
                                ? 'border-blue-700 bg-blue-50 font-semibold text-blue-950'
                                : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            {idx + 1}. {opt}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="turn-answer" className="text-xs font-medium text-slate-700">
                          Your Spoken / Transcribed Explanation
                        </label>
                        <button
                          type="button"
                          onClick={handleToggleSpeechDictation}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold border transition-colors ${
                            micActive
                              ? 'border-red-300 bg-red-50 text-red-700'
                              : 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800'
                          }`}
                        >
                          {micActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                          {micActive ? 'Stop Microphone' : 'Answer by Speaking (Mic)'}
                        </button>
                      </div>
                      <textarea
                        id="turn-answer"
                        rows={5}
                        disabled={paused}
                        value={answerText}
                        onChange={(e) => {
                          setAnswerText(e.target.value);
                          speechAnalyzerRef.current.onTranscriptUpdate(e.target.value);
                        }}
                        placeholder={
                          activeRound.round_type === 'R5'
                            ? 'Speak or type 2–3 thoughtful questions for the panel about team engineering metrics, deployment practices, or roadmap...'
                            : 'Click "Answer by Speaking (Mic)" above to respond verbally (auto-pauses interviewer if speaking) or type directly...'
                        }
                        className="w-full rounded-lg border border-slate-300 p-3.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {(() => {
                      const qType = currentTurn.rubric.questionType;
                      const isCodingOrSqlTurn =
                        qType === 'coding' ||
                        qType === 'sql' ||
                        /\b(write a (?:function|query)|implement|algorithm|big[- ]o|time complexity|sql|select\s+.*\bfrom\b|rate limiter|two[- ]?sum|deduplicate)\b/i.test(
                          currentTurn.question
                        );
                      const isTechRound =
                        activeRound.round_type === 'R2' || activeRound.round_type === 'R3';
                      const shouldShowSandbox = isCodingOrSqlTurn || isTechRound || showSandboxOverride;
                      return (
                        <div className="space-y-3">
                          {!isCodingOrSqlTurn && !isTechRound && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setShowSandboxOverride((v) => !v)}
                                className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                              >
                                {showSandboxOverride
                                  ? 'Hide Coding / SQL Sandbox'
                                  : 'Open Coding / SQL Sandbox'}
                              </button>
                            </div>
                          )}
                          {shouldShowSandbox && (
                            <LiveCodingSandbox
                              roleCategory={profile?.target_role_category}
                              roundType={activeRound.round_type}
                              currentTurnId={currentTurn.id}
                              sessionId={activeSessionId ?? undefined}
                              questionText={currentTurn.question}
                              questionType={currentTurn.rubric.questionType}
                              theme={theme}
                              onResultChange={setSandboxResult}
                            />
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          handleSubmitAnswer(currentTurn.id, currentTurn.rubric.mcqOptions)
                        }
                        disabled={submittingAnswer || paused}
                        className="rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                      >
                        {submittingAnswer ? 'Evaluating Answer...' : 'Finish Turn & Respond'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Completed turns in this round */}
                {activeRound.turns
                  .filter((t) => Boolean(t.transcript))
                  .map((t) => (
                    <div
                      key={t.id}
                      className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-mono">
                          Completed Turn {t.seq}
                          {t.rubric?.questionType ? ` · ${t.rubric.questionType.toUpperCase()}` : ''}
                        </span>
                        <div className="flex items-center gap-3">
                          {t.score && t.score.sandbox_total && t.score.sandbox_total > 0 ? (
                            <span className="font-mono text-[11px] font-semibold text-blue-700">
                              {t.score.sandbox_mode === 'sql' ? 'SQL' : 'Code'} Sandbox:{' '}
                              {t.score.sandbox_passed}/{t.score.sandbox_total} Passed
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Evaluated
                          </span>
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-slate-900">{t.question}</div>
                      <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                        {t.transcript}
                      </div>

                      {t.score && (
                        <div className="space-y-3 border-t border-slate-100 pt-3">
                          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                            {(
                              [
                                ['Correct', t.score.correctness],
                                ['Depth', t.score.depth],
                                ['Structure', t.score.structure],
                                ['Specific', t.score.specificity],
                                ['Comm', t.score.communication],
                                ['Composure', t.score.composure],
                              ] as const
                            ).map(([lbl, val]) => (
                              <div key={lbl} className="rounded-md border border-slate-200 p-2">
                                <div className="text-[10px] text-slate-500">{lbl}</div>
                                <div className="font-mono text-sm font-bold tabular-nums text-slate-900">
                                  {val}/10
                                </div>
                              </div>
                            ))}
                          </div>
                          <p className="text-xs text-slate-700">{t.score.feedback}</p>
                        </div>
                      )}
                    </div>
                  ))}
              </>
            )}
          </div>

          {/* Right: Real Telemetry HUD + Privacy Controls */}
          <div className="lg:col-span-4 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Measured Delivery &amp; Visual HUD
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Real browser-measured signals only — never guessed or used to penalize scores.
                </p>
              </div>

              {/* Honest Gaze Telemetry Card */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-blue-700" />
                    Visual Gaze Engine
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {calibrationProfile?.quality ?? 'uncalibrated'}
                  </span>
                </div>

                {!camActive || !telemetryConsent.visualTrackingConsent ? (
                  <p className="text-[11px] text-slate-600">
                    {telemetryConsent.accessibleNonCameraMode
                      ? 'Accessible non-camera mode active (zero score impact).'
                      : 'Camera tracking disabled or paused.'}
                  </p>
                ) : liveVisualSummary?.unreliableReason ? (
                  <p className="text-[11px] text-amber-800 font-medium">
                    {liveVisualSummary.unreliableReason}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">State: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {liveGaze ? GAZE_LABELS[liveGaze.category] : 'Sampling...'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Head Y/P: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {liveGaze?.headPose
                          ? `${liveGaze.headPose.yawDeg}° / ${liveGaze.headPose.pitchDeg}°`
                          : '--'}
                      </span>
                    </div>
                    {liveVisualSummary && liveVisualSummary.cameraDirectedPct !== null && (
                      <>
                        <div>
                          <span className="text-slate-500">Cam vs Screen: </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {liveVisualSummary.cameraDirectedPct}% / {liveVisualSummary.screenDirectedPct ?? 0}%
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Coverage: </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {liveVisualSummary.validCoveragePct}%
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Acoustic Speech Telemetry Card */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Activity className="h-3.5 w-3.5 text-blue-700" />
                    Web Audio Speech Telemetry
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {liveAudioFeat?.isSpeech ? 'Speaking' : liveAudioFeat ? 'Quiet' : 'Standby'}
                  </span>
                </div>
                {liveDeliveryPreview ? (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">Speak WPM: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {liveDeliveryPreview.speakingWpm || '--'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Fillers / Restarts: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {liveDeliveryPreview.fillerCount} / {liveDeliveryPreview.restartCount}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Pitch F0: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {liveDeliveryPreview.pitchMeanHz ? `${liveDeliveryPreview.pitchMeanHz} Hz` : '--'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Long Pauses: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {liveDeliveryPreview.longPausesCount}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-600">
                    Start speaking or typing to compute WPM, pauses, and vocal features.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                {liveCues.length === 0 ? (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-500">
                    Enable Camera &amp; Mic and start answering to see real-time coaching cues.
                  </div>
                ) : (
                  liveCues.map((c, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg border p-3 text-xs ${
                        c.severity === 'advisory'
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      }`}
                    >
                      <span className="font-semibold capitalize">{c.kind.replace(/_/g, ' ')}: </span>
                      {c.text}
                    </div>
                  ))
                )}
              </div>

              {/* Session Privacy & Data Deletion Control */}
              <div className="border-t border-slate-100 pt-3 space-y-2 text-[11px] text-slate-600">
                <div className="flex items-center justify-between">
                  <span>Integrity notices logged: {integrityNoticeCount}</span>
                  <button
                    type="button"
                    onClick={handleDeleteSessionTelemetry}
                    disabled={deletingTelemetry}
                    className="inline-flex items-center gap-1 font-semibold text-red-700 hover:text-red-900 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    {deletingTelemetry ? 'Deleting...' : 'Delete Telemetry'}
                  </button>
                </div>
              </div>

              {activeRound.status === 'completed' && !allRoundsDone && (
                <div className="border-t border-slate-100 pt-4 space-y-2">
                  <div className="text-xs font-semibold text-emerald-800">
                    {activeRound.round_type} Complete ({activeRound.score}/100)
                  </div>
                  <p className="text-xs text-slate-600">
                    Select the next pending round button above to continue your loop.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
