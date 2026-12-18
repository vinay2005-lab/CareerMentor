export type StageId =
  | 'S1'
  | 'S2'
  | 'S3'
  | 'S4'
  | 'S5'
  | 'S6'
  | 'S7'
  | 'S8'
  | 'S9'
  | 'S10'
  | 'S11'
  | 'S12';

export type StageStatus = 'locked' | 'available' | 'in_progress' | 'done';

export type CompanyType = 'service' | 'product' | 'core';

export type RoundType = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';

export type SkillDepth = 'aware' | 'working' | 'strong';

export type SkillStatus = 'core' | 'rising' | 'declining';

export type ResumeItemType =
  | 'project'
  | 'experience'
  | 'education'
  | 'certification'
  | 'achievement';

export interface ParsedResumeData {
  contact: {
    name: string;
    email: string;
    phone: string;
    location: string;
    links: string[];
  };
  summary: string;
  skills_listed: string[];
  items: Array<{
    type: ResumeItemType;
    title: string;
    org_or_context: string;
    date_range: string;
    text: string;
    skills: string[];
    field_confidence: number;
  }>;
  unreadable_sections: string[];
}

export interface KeywordXRay {
  verifiedSkills: string[];
  weakListedSkills: string[];
  missingSkills: string[];
  jdMatchedKeywords: string[];
  jdMissingKeywords: string[];
  aiDiagnosticMode: 'hybrid_gemini' | 'deterministic_resilient';
}

export interface RoleFitBreakdown {
  role_keyword_evidence: { score: number; max: 30; note: string };
  project_relevance: { score: number; max: 25; note: string };
  measured_impact: { score: number; max: 15; note: string };
  structure_ats: { score: number; max: 15; note: string };
  skill_currency: { score: number; max: 10; note: string };
  consistency: { score: number; max: 5; note: string };
  keyword_xray?: KeywordXRay;
}

export interface ResumeIssueItem {
  id?: string;
  severity: 'blocker' | 'major' | 'minor';
  category: string;
  item_index?: number | null;
  line_excerpt: string;
  why_it_matters: string;
  message: string;
  suggestion: string;
  status?: 'open' | 'fixed' | 'dismissed_invalid';
}

export interface TurnScoreBreakdown {
  correctness: number;
  depth: number;
  structure: number;
  specificity: number;
  communication: number;
  composure: number;
  rubric_hits: Array<{ criterion: string; met: boolean; note: string }>;
  feedback: string;
}

export type InterviewerPersonality =
  | 'friendly'
  | 'senior_engineer'
  | 'strict_evaluator'
  | 'hr_behavioral';

export interface TelemetryConsentOptions {
  visualTrackingConsent: boolean;
  speechAnalysisConsent: boolean;
  integrityMonitoringConsent: boolean;
  datasetOptInConsent?: boolean;
  rawVideoRetention: false;
  accessibleNonCameraMode: boolean;
}

export interface SpeechDeliveryMetrics {
  speakingWpm: number;
  overallWpm: number;
  responseLatencyMs: number | null;
  activeSpeechMs: number;
  silenceMs: number;
  longPausesCount: number;
  longPauses: Array<{ startMs: number; durationMs: number }>;
  fillerCount: number;
  fillerBreakdown: Record<string, number>;
  restartCount: number;
  pitchMeanHz: number | null;
  pitchMinHz: number | null;
  pitchMaxHz: number | null;
  pitchRangeHz: number | null;
  pitchStdHz: number | null;
  pitchSamplesCount: number;
  intonationLabel: 'varied' | 'moderate' | 'narrow_monotone' | 'unavailable';
  volumeMeanDb: number | null;
  volumeStdDb: number | null;
  volumeStability: 'steady' | 'moderate_variation' | 'wide_variation' | 'unavailable';
  micDropoutCount: number;
  micDropoutMs: number;
  transcriptConfidence: number | null;
  speechContinuityPct: number | null;
}

