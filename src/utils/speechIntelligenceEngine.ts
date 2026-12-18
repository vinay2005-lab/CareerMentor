import type { SpeechDeliveryMetrics } from '../types';

export const DEFAULT_FILLER_LIST = [
  'um',
  'uh',
  'er',
  'ah',
  'basically',
  'actually',
  'you know',
  'like',
  'i mean',
  'sort of',
  'kind of',
];

export interface AudioFrameFeatures {
  rms: number;
  rmsDb: number;
  isSpeech: boolean;
  isSilentZero: boolean;
  pitchHz: number | null;
  periodicity: number;
}

export interface TranscriptDisfluencyReport {
  wordCount: number;
  fillerCount: number;
  fillerBreakdown: Record<string, number>;
  restartCount: number;
}

export function computeRmsAndDb(samples: Float32Array): { rms: number; rmsDb: number; isSilentZero: boolean } {
  if (samples.length === 0) {
    return { rms: 0, rmsDb: -100, isSilentZero: true };
  }
  let sumSq = 0;
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
    const av = Math.abs(v);
    if (av > maxAbs) maxAbs = av;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const isSilentZero = maxAbs < 1e-6;
  const rmsDb = rms > 1e-7 ? 20 * Math.log10(rms) : -100;
  return { rms, rmsDb: Number(rmsDb.toFixed(2)), isSilentZero };
}

/**
 * Estimates fundamental frequency F0 (Hz) for human voice (75 Hz - 350 Hz)
 * using normalized autocorrelation over a time-domain PCM frame.
 */
export function estimatePitchAutocorrelation(
  samples: Float32Array,
  sampleRate: number
): { pitchHz: number | null; periodicity: number } {
  const n = samples.length;
  if (n < 256 || sampleRate < 8000) {
    return { pitchHz: null, periodicity: 0 };
  }

  // Remove DC offset & verify minimum energy
  let mean = 0;
  for (let i = 0; i < n; i++) mean += samples[i];
  mean /= n;

  const centered = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const c = samples[i] - mean;
    centered[i] = c;
    energy += c * c;
  }
  const rms = Math.sqrt(energy / n);
  if (rms < 0.008) {
    return { pitchHz: null, periodicity: 0 };
  }

  const minLag = Math.max(8, Math.floor(sampleRate / 350));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / 75));
  if (maxLag <= minLag) {
    return { pitchHz: null, periodicity: 0 };
  }

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let cross = 0;
    let normA = 0;
    let normB = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      const a = centered[i];
      const b = centered[i + lag];
      cross += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const corr = denom > 1e-9 ? cross / denom : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.52) {
    return { pitchHz: null, periodicity: Number(bestCorr.toFixed(3)) };
  }

  const pitchHz = Number((sampleRate / bestLag).toFixed(1));
  if (pitchHz < 70 || pitchHz > 360) {
    return { pitchHz: null, periodicity: Number(bestCorr.toFixed(3)) };
  }
  return { pitchHz, periodicity: Number(bestCorr.toFixed(3)) };
}

export function analyzeAudioFrame(
  samples: Float32Array,
  sampleRate: number,
  noiseFloorDb = -52
): AudioFrameFeatures {
  const { rms, rmsDb, isSilentZero } = computeRmsAndDb(samples);
  const speechThresholdDb = Math.max(-48, Math.min(-24, noiseFloorDb + 10));
  const isSpeech = !isSilentZero && rmsDb >= speechThresholdDb;
  const pitch = isSpeech ? estimatePitchAutocorrelation(samples, sampleRate) : { pitchHz: null, periodicity: 0 };

  return {
    rms: Number(rms.toFixed(5)),
    rmsDb,
    isSpeech,
    isSilentZero,
    pitchHz: pitch.pitchHz,
    periodicity: pitch.periodicity,
  };
}

export function analyzeTranscriptDisfluencies(
  transcript: string,
  fillerVocabulary: string[] = DEFAULT_FILLER_LIST
): TranscriptDisfluencyReport {
  const clean = transcript.trim();
  if (!clean) {
    return { wordCount: 0, fillerCount: 0, fillerBreakdown: {}, restartCount: 0 };
  }
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  const fillerBreakdown: Record<string, number> = {};
  let fillerCount = 0;

  for (const term of fillerVocabulary) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    const matches = clean.match(regex);
    if (matches && matches.length > 0) {
      fillerBreakdown[term.toLowerCase()] = matches.length;
      fillerCount += matches.length;
    }
  }

  // Detect repeated consecutive words ("the the", "we we") and self-correction restarts ("— I mean", "-- wait")
  const immediateRepeats = clean.match(/\b([a-z]{2,})\s+\1\b/gi) ?? [];
  const clauseRestarts = clean.match(/(?:--|—|\.\.\.)\s*(?:i mean|actually|sorry|wait|no)\b|\b(?:i mean|actually wait|let me rephrase)\b/gi) ?? [];
  const restartCount = immediateRepeats.length + clauseRestarts.length;

  return {
    wordCount,
    fillerCount,
    fillerBreakdown,
    restartCount,
  };
}

export class SpeechTurnAnalyzer {
  private promptEndMs: number | null = null;
  private firstSpeechMs: number | null = null;
  private lastSampleMs: number | null = null;
  private activeSpeechMs = 0;
  private silenceMs = 0;
  private micDropoutMs = 0;
  private micDropoutCount = 0;
  private inDropout = false;
  private currentPauseStartMs: number | null = null;
  private longPauses: Array<{ startMs: number; durationMs: number }> = [];
  private speechVolumeDbs: number[] = [];
  private pitchValuesHz: number[] = [];
  private noiseFloorDb = -54;
  private transcript = '';
  private confidences: number[] = [];
  private fillerVocabulary: string[] = DEFAULT_FILLER_LIST;
  private longPauseThresholdMs: number;

  constructor(options?: { fillerVocabulary?: string[]; longPauseThresholdMs?: number }) {
    if (options?.fillerVocabulary?.length) this.fillerVocabulary = options.fillerVocabulary;
    this.longPauseThresholdMs = options?.longPauseThresholdMs ?? 1500;
  }

  reset() {
    this.promptEndMs = null;
    this.firstSpeechMs = null;
    this.lastSampleMs = null;
    this.activeSpeechMs = 0;
    this.silenceMs = 0;
    this.micDropoutMs = 0;
    this.micDropoutCount = 0;
    this.inDropout = false;
    this.currentPauseStartMs = null;
    this.longPauses = [];
    this.speechVolumeDbs = [];
    this.pitchValuesHz = [];
    this.noiseFloorDb = -54;
    this.transcript = '';
    this.confidences = [];
  }

  markPromptFinished(timestampMs: number) {
    this.promptEndMs = timestampMs;
  }

  onTranscriptUpdate(text: string, confidence?: number | null) {
    this.transcript = text;
    if (typeof confidence === 'number' && Number.isFinite(confidence) && confidence > 0) {
      this.confidences.push(Math.max(0, Math.min(1, confidence)));
    }
  }

  onAudioFrame(
    samples: Float32Array,
    sampleRate: number,
    timestampMs: number,
    trackMutedOrEnded = false
  ): AudioFrameFeatures {
    const deltaMs =
      this.lastSampleMs !== null ? Math.max(10, Math.min(250, timestampMs - this.lastSampleMs)) : 40;
    this.lastSampleMs = timestampMs;

    const features = analyzeAudioFrame(samples, sampleRate, this.noiseFloorDb);

    // Hardware dropout vs genuine human silence
    if (trackMutedOrEnded || features.isSilentZero) {
      if (!this.inDropout) {
        this.inDropout = true;
        this.micDropoutCount += 1;
      }
      this.micDropoutMs += deltaMs;
      return features;
    }
    this.inDropout = false;

    if (!features.isSpeech) {
      // Gently adapt ambient noise floor upward/downward during non-speech
      this.noiseFloorDb = Number((this.noiseFloorDb * 0.92 + Math.min(-34, features.rmsDb) * 0.08).toFixed(2));
      if (this.firstSpeechMs !== null) {
        this.silenceMs += deltaMs;
        if (this.currentPauseStartMs === null) {
          this.currentPauseStartMs = timestampMs;
        }
      }
    } else {
      if (this.firstSpeechMs === null) {
        this.firstSpeechMs = timestampMs;
      }
      if (this.currentPauseStartMs !== null) {
        const pauseDur = timestampMs - this.currentPauseStartMs;
        if (pauseDur >= this.longPauseThresholdMs) {
          this.longPauses.push({ startMs: this.currentPauseStartMs, durationMs: pauseDur });
        }
        this.currentPauseStartMs = null;
      }
      this.activeSpeechMs += deltaMs;
      this.speechVolumeDbs.push(features.rmsDb);
      if (features.pitchHz !== null) {
        this.pitchValuesHz.push(features.pitchHz);
      }
    }

    return features;
  }

  summarize(totalTurnDurationMs: number, fallbackTranscript?: string): SpeechDeliveryMetrics {
    const text = (fallbackTranscript ?? this.transcript).trim();
    const disfluencies = analyzeTranscriptDisfluencies(text, this.fillerVocabulary);

    // Close trailing open pause if user stayed quiet before clicking submit
    const pauses = [...this.longPauses];
    if (this.currentPauseStartMs !== null && this.lastSampleMs !== null) {
      const trailingDur = this.lastSampleMs - this.currentPauseStartMs;
      if (trailingDur >= this.longPauseThresholdMs) {
        pauses.push({ startMs: this.currentPauseStartMs, durationMs: trailingDur });
      }
    }

    const totalMs = Math.max(1000, totalTurnDurationMs);
    const activeMs = this.activeSpeechMs;
    const overallWpm = Math.round((disfluencies.wordCount / (totalMs / 60000)) || 0);
    const speakingWpm =
      activeMs >= 1200
        ? Math.round(disfluencies.wordCount / (activeMs / 60000))
        : overallWpm;

    const responseLatencyMs =
      this.promptEndMs !== null && this.firstSpeechMs !== null
        ? Math.max(0, this.firstSpeechMs - this.promptEndMs)
        : null;

    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const std = (arr: number[], m: number) =>
      Math.sqrt(arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / arr.length);

    let volumeMeanDb: number | null = null;
    let volumeStdDb: number | null = null;
    let volumeStability: SpeechDeliveryMetrics['volumeStability'] = 'unavailable';
    if (this.speechVolumeDbs.length >= 4) {
      const vm = mean(this.speechVolumeDbs);
      const vs = std(this.speechVolumeDbs, vm);
      volumeMeanDb = Number(vm.toFixed(1));
      volumeStdDb = Number(vs.toFixed(1));
      volumeStability = vs <= 4.5 ? 'steady' : vs <= 8.5 ? 'moderate_variation' : 'wide_variation';
    }

    let pitchMeanHz: number | null = null;
    let pitchMinHz: number | null = null;
    let pitchMaxHz: number | null = null;
    let pitchRangeHz: number | null = null;
    let pitchStdHz: number | null = null;
    let intonationLabel: SpeechDeliveryMetrics['intonationLabel'] = 'unavailable';

    if (this.pitchValuesHz.length >= 4) {
      const sorted = [...this.pitchValuesHz].sort((a, b) => a - b);
      // Trim extreme 5% octave glitches on both ends before reporting range
      const lowIdx = Math.floor(sorted.length * 0.05);
      const highIdx = Math.max(lowIdx, Math.ceil(sorted.length * 0.95) - 1);
      const trimmed = sorted.slice(lowIdx, highIdx + 1);
      const pm = mean(trimmed);
      const ps = std(trimmed, pm);
      pitchMeanHz = Number(pm.toFixed(1));
      pitchMinHz = Number(trimmed[0].toFixed(1));
      pitchMaxHz = Number(trimmed[trimmed.length - 1].toFixed(1));
      pitchRangeHz = Number((pitchMaxHz - pitchMinHz).toFixed(1));
      pitchStdHz = Number(ps.toFixed(1));
      intonationLabel =
        pitchRangeHz >= 45 || ps >= 14
          ? 'varied'
          : pitchRangeHz >= 22 || ps >= 7
          ? 'moderate'
          : 'narrow_monotone';
    }

    const transcriptConfidence =
      this.confidences.length > 0
        ? Number((mean(this.confidences) * 100).toFixed(1))
        : null;

    const spokenSpan = activeMs + this.silenceMs;
    const speechContinuityPct =
      spokenSpan >= 1000
        ? Math.round((activeMs / spokenSpan) * 100)
        : null;

    return {
      speakingWpm,
      overallWpm,
      responseLatencyMs,
      activeSpeechMs: activeMs,
      silenceMs: this.silenceMs,
      longPausesCount: pauses.length,
      longPauses: pauses.slice(0, 12),
      fillerCount: disfluencies.fillerCount,
      fillerBreakdown: disfluencies.fillerBreakdown,
      restartCount: disfluencies.restartCount,
      pitchMeanHz,
      pitchMinHz,
      pitchMaxHz,
      pitchRangeHz,
      pitchStdHz,
      pitchSamplesCount: this.pitchValuesHz.length,
      intonationLabel,
      volumeMeanDb,
      volumeStdDb,
      volumeStability,
      micDropoutCount: this.micDropoutCount,
      micDropoutMs: this.micDropoutMs,
      transcriptConfidence,
      speechContinuityPct,
    };
  }
}

export interface BrowserAudioPipeline {
  stop: () => void;
}

export function startBrowserAudioAnalysis(params: {
  stream: MediaStream;
  analyzer: SpeechTurnAnalyzer;
  getTimestampMs: () => number;
  onVoiceOnset?: () => void;
  onSample?: (features: AudioFrameFeatures) => void;
}): BrowserAudioPipeline | null {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || params.stream.getAudioTracks().length === 0) {
    return null;
  }

  let ctx: AudioContext | null = null;
  let intervalId: number | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let consecutiveSpeech = 0;
  let notifiedOnset = false;

  try {
    ctx = new AudioCtx();
    source = ctx.createMediaStreamSource(params.stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);

    const buffer = new Float32Array(analyser.fftSize);
    intervalId = window.setInterval(() => {
      const track = params.stream.getAudioTracks()[0];
      const trackUnavailable = !track || track.readyState !== 'live' || track.muted || !track.enabled;
      analyser.getFloatTimeDomainData(buffer);
      const feat = params.analyzer.onAudioFrame(
        buffer,
        ctx?.sampleRate ?? 48000,
        params.getTimestampMs(),
        trackUnavailable
      );
      if (feat.isSpeech) {
        consecutiveSpeech += 1;
        if (!notifiedOnset && consecutiveSpeech >= 3) {
          notifiedOnset = true;
          params.onVoiceOnset?.();
        }
      } else {
        consecutiveSpeech = 0;
        notifiedOnset = false;
      }
      params.onSample?.(feat);
    }, 50);
  } catch {
    if (intervalId !== null) window.clearInterval(intervalId);
    void ctx?.close().catch(() => {});
    return null;
  }

  return {
    stop: () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      try {
        source?.disconnect();
      } catch {
        // ignore
      }
      void ctx?.close().catch(() => {});
    },
  };
}
