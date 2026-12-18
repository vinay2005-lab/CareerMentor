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

export interface JourneyStage {
  stage: StageId;
  name: string;
  group: string;
  entryCondition: string;
  exitCondition: string;
  status: StageStatus;
  gatePassed: boolean;
  updatedAt: string | null;
}

export interface GitHubVerificationResult {
  verified: boolean;
  checkedAt: string;
  username: string;
  repoName: string;
  repoUrl: string;
  isFork: boolean;
  recentCommitsSampled: number;
  publicReposCount: number;
  sizeKb: number;
  languagesBreakdown: Array<{ language: string; pct: number }>;
  languages: string[];
  matchedSkills: string[];
  badgeLabel: string;
}

export interface UserProfile {
  user_id: string;
  degree: string;
  branch: string;
  grad_year: number;
  college: string;
  experience_level: string;
  target_role_id: string;
  target_role_name?: string;
  target_role_category?: string;
  target_company_type: CompanyType;
  target_company_name?: string;
  target_job_title?: string;
  target_job_description?: string;
  github_username?: string;
  github_repo_url?: string;
  github_verified_json?: string;
}

export interface RoleSkillSummary {
  id: string;
  name: string;
  category: string;
  status: string;
  importance: number;
  expected_depth: string;
}

export interface RoleOption {
  id: string;
  name: string;
  level: string;
  category: string;
  description: string;
  skill_count: number;
  skills?: RoleSkillSummary[];
}

export interface ResumeItem {
  type: 'project' | 'experience' | 'education' | 'certification' | 'achievement';
  title: string;
  org_or_context: string;
  date_range: string;
  text: string;
  skills: string[];
  field_confidence: number;
}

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
  items: ResumeItem[];
  unreadable_sections: string[];
}

export interface ResumeIssue {
  id: string;
  severity: 'blocker' | 'major' | 'minor';
  category: string;
  line_excerpt: string;
  why_it_matters: string;
  message: string;
  suggestion: string;
  status: string;
}

export interface KeywordXRay {
  verifiedSkills: string[];
  weakListedSkills: string[];
  missingSkills: string[];
  jdMatchedKeywords: string[];
  jdMissingKeywords: string[];
  aiDiagnosticMode: 'hybrid_gemini' | 'deterministic_resilient';
}

export interface RoleFitReport {
  id: string;
  role_id: string;
  score: number;
  passed: boolean;
  created_at: string;
  keyword_xray?: KeywordXRay | null;
  breakdown: {
    role_keyword_evidence: { score: number; max: 30; note: string };
    project_relevance: { score: number; max: 25; note: string };
    measured_impact: { score: number; max: 15; note: string };
    structure_ats: { score: number; max: 15; note: string };
    skill_currency: { score: number; max: 10; note: string };
    consistency: { score: number; max: 5; note: string };
  };
  issues: ResumeIssue[];
}

export interface ResumeVersion {
  id: string;
  version_no: number;
  file_url: string | null;
  raw_text: string;
  parsed: ParsedResumeData;
  parse_confidence: number;
  source: string;
  is_baseline: boolean;
  truthfulness_confirmed: boolean;
  created_at: string;
  report: RoleFitReport | null;
}

export interface ResumeBundle {
  resumeId: string;
  currentVersionId: string | null;
  failedAttempts: number;
  versions: ResumeVersion[];
}

export interface SkillGapItem {
  id: string;
  skill_id: string;
  skill_name: string;
  category: string;
  skill_status: 'core' | 'rising' | 'declining';
  freshness_date: string;
  importance: number;
  expected_depth: string;
  current_level: number;
  expected_level: number;
  gap_score: number;
  signal_source: string | null;
  signal_summary: string | null;
  evidence: {
    resumeEvidence: boolean;
    quizMastery: number;
    interviewTurns: number;
    interviewAvg: number | null;
  };
}

export interface LessonQuiz {
  id: string;
  question: string;
  options: string[];
  answer_index: number;
  explanation: string;
  lastAttempt: {
    selectedIndex: number;
    correct: boolean;
    takenAt: string;
  } | null;
}

export interface LessonItem {
  id: string;
  skill_id: string;
  skill_name: string;
  skill_status: string;
  title: string;
  summary: string;
  body: string;
  level: string;
  duration_min: number;
  mastery_score: number;
  gap_score: number;
  quizzes: LessonQuiz[];
}

export interface SandboxResultPayload {
  mode: 'javascript' | 'sql';
  challengeTitle: string;
  passed: number;
  total: number;
  code: string;
}

export type InterviewerPersonality =
  | 'friendly'
  | 'senior_engineer'
  | 'strict_evaluator'
  | 'hr_behavioral';

export type GazeCategory =
  | 'camera_directed'
  | 'screen_directed'
  | 'leftward'
  | 'rightward'
  | 'upward'
  | 'downward'
  | 'off_screen'
  | 'unavailable';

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

export interface VisualTurnSummary {
  calibrationQuality: 'high' | 'moderate' | 'poor' | 'uncalibrated';
  cameraVsScreenSeparable: boolean;
  eligibleFrames: number;
  totalFrames: number;
  validCoveragePct: number;
  unavailableDurationMs: number;
  cameraDirectedPct: number | null;
  screenDirectedPct: number | null;
  downwardPct: number | null;
  lateralPct: number | null;
  offScreenPct: number | null;
  unavailablePct: number;
  avgHeadYawDeg: number | null;
  avgHeadPitchDeg: number | null;
  avgHeadRollDeg: number | null;
  multipleFacesFrames: number;
  poorLightingFrames: number;
  meanConfidence: number;
  unreliableReason: string | null;
  patterns: Array<{
    patternLabel: string;
    category: GazeCategory;
    timestampMs: number;
    durationMs: number;
    confidence: number;
    note: string;
  }>;
}

export interface InterviewTurn {
  id: string;
  seq: number;
  question: string;
  interviewer_ack?: string;
  transcript: string | null;
  delivery_metrics?: SpeechDeliveryMetrics | null;
  visual_summary?: VisualTurnSummary | null;
  rubric: {
    criteria?: string[];
    questionType?: 'coding' | 'sql' | 'resume' | 'design' | 'behavioral';
    mcqOptions?: string[];
    mcqAnswerIndex?: number;
    acknowledgment?: string;
    adaptiveDifficulty?: string;
    interviewerPersonality?: InterviewerPersonality;
  };
  score: {
    correctness: number;
    depth: number;
    structure: number;
    specificity: number;
    communication: number;
    composure: number;
    feedback: string;
    rubric_hits: Array<{ criterion: string; met: boolean; note: string }>;
    sandbox_mode?: string;
    sandbox_passed?: number;
    sandbox_total?: number;
    sandbox_code?: string;
  } | null;
}

export interface InterviewRound {
  id: string;
  round_type: RoundType;
  status: string;
  score: number | null;
  plan: { weight: number; targetTurns: number };
  turns: InterviewTurn[];
  pressureEvents: Array<{
    id: string;
    type: string;
    prompt_text: string;
    triggered_at: string;
  }>;
}

export type WorkspaceView = 'stage' | 'dashboard' | 'portfolio' | 'mentor' | 'cohort' | 'passport';

export interface DashboardOverview {
  readiness: {
    overallCareerReadiness: number;
    resumeQualityScore: number;
    resumeVerified: boolean;
    demonstratedTechnicalScore: number;
    formula: string;
  };
  resumeStatus: {
    versionNo: number;
    score: number;
    passedGate: boolean;
    isBaseline: boolean;
    updatedAt: string;
  } | null;
  nextRecommendedActivity: {
    source: string;
    title: string;
    description: string;
    stage: string;
  };
  topGaps: CareerIntelligenceSkill[];
  recentImprovements: Array<{
    id: string;
    skill_name: string;
    evidence_source: string;
    previous_proficiency: number;
    new_proficiency: number;
    delta: number;
    reason: string;
    recorded_at: string;
  }>;
  inconsistenciesCount: number;
  learningActivity: {
    quizAttempts: number;
    quizCorrect: number;
    accuracyPct: number;
  };
  interviewHistory: Array<{
    id: string;
    status: string;
    started_at: string;
    difficulty: string;
    overall_score: number | null;
  }>;
  upcomingMentorSessions: Array<{
    id: string;
    topic: string;
    scheduled_for: string;
    duration_mins: number;
    status: string;
    mentor_name: string;
  }>;
  roadmapSummary: {
    total: number;
    completed: number;
    completionPct: number;
  } | null;
  skillBreakdown: CareerIntelligenceSkill[];
}

export interface CareerIntelligenceSkill {
  skill_id: string;
  skill_name: string;
  category: string;
  importance: number;
  expected_depth: string;
  claimed_in_resume: boolean;
  github_verified: boolean;
  quiz_score: number | null;
  coding_score: number | null;
  interview_score: number | null;
  mentor_score: number | null;
  verified_proficiency: number;
  overall_confidence: 'low' | 'medium' | 'high';
  evidence_status: 'verified_strong' | 'partially_verified' | 'claimed_unverified' | 'missing';
  inconsistency_flag: string | null;
}

export interface AssessmentExplanationItem {
  id: string;
  assessment_type: string;
  reference_id: string;
  score: number;
  max_score: number;
  criteria: Array<{ name: string; score: number; max: number; note?: string }>;
  supporting_evidence: string[];
  missing_evidence: string[];
  explanation: string;
  confidence_level: 'low' | 'medium' | 'high';
  model_version: string;
  rubric_version: string;
  evaluated_at: string;
}

export interface AssessmentDisputeItem {
  id: string;
  user_id: string;
  explanation_id: string;
  reason: string;
  requested_correction: string;
  status: 'open' | 'reviewed' | 'corrected' | 'rejected';
  reviewer_notes: string;
  assessment_type: string;
  score: number;
  max_score: number;
  created_at: string;
}

export interface CareerIntelligenceProfile {
  assessmentVersion: string;
  roleId: string | null;
  skills: CareerIntelligenceSkill[];
  inconsistencies: Array<{ skill: string; issue: string; evidence: string }>;
  missingEvidence: Array<{ skill: string; importance: number; recommendedAction: string }>;
  recommendations: Array<{
    id: string;
    skillId: string;
    skillName: string;
    priority: 'high' | 'medium' | 'low';
    title: string;
    explanation: string;
    supportingEvidence: string;
    targetStage: string;
  }>;
  history: Array<{
    id: string;
    skill_name: string;
    evidence_source: string;
    previous_proficiency: number;
    new_proficiency: number;
    delta: number;
    reason: string;
    recorded_at: string;
  }>;
  explanations: AssessmentExplanationItem[];
  disputes: AssessmentDisputeItem[];
}

export interface RoadmapActivity {
  id: string;
  week_no: number;
  day_no: number;
  skill_id: string | null;
  skill_name?: string | null;
  activity_type: 'lesson' | 'coding' | 'interview' | 'revision' | 'assignment';
  title: string;
  description: string;
  priority_reason: string;
  estimated_mins: number;
  status: 'pending' | 'in_progress' | 'completed' | 'skipped';
  submission_notes: string;
  score: number | null;
  completed_at: string | null;
}

export interface AdaptiveRoadmapResponse {
  roadmap: {
    id: string;
    role_id: string;
    target_company_name: string;
    target_job_title: string;
    hours_per_week: number;
    target_weeks: number;
    adaptive_version: number;
    last_adapted_reason: string;
    updated_at: string;
  } | null;
  activities: RoadmapActivity[];
  stats: {
    total: number;
    completed: number;
    completionPct: number;
  } | null;
}

export interface CompanyIntelligenceMatrix {
  companyName: string;
  companyType: CompanyType;
  jobTitle: string;
  experienceLevel: string;
  interviewType: string;
  transparencyNotice: string;
  jdExtractedKeywords: string[];
  roleSkillMatrix: Array<{
    skillName: string;
    category: string;
    importance: number;
    expectedDepth: string;
    inSuppliedJd: boolean;
  }>;
  technicalTopics: string[];
  behavioralCompetencies: string[];
  questionCategories: Array<{ category: string; weightPct: number; focus: string }>;
  difficultyDistribution: { foundationalPct: number; intermediatePct: number; deepDivePct: number };
  codingRecommendations: string[];
  resumeAlignmentSuggestions: string[];
  interviewCalibration: {
    recommendedDifficulty: string;
    recommendedPressure: string;
    keyFocusRounds: string[];
  };
}

export type CodingLanguage = 'python' | 'javascript' | 'typescript' | 'c' | 'cpp' | 'sql' | 'java';

export interface CodingChallengeMeta {
  id: string;
  title: string;
  skillId: string;
  difficulty: 'foundational' | 'intermediate' | 'hard';
  prompt: string;
  supportedLanguages: CodingLanguage[];
  fnName?: string;
  schemaSummary?: string;
  starterByLang: Partial<Record<CodingLanguage, string>>;
  visibleTests: Array<{ name: string }>;
  hiddenCount: number;
  totalTests: number;
}

export interface CodingSubmissionResult {
  challengeId: string;
  challengeTitle: string;
  skillId: string;
  language: CodingLanguage;
  runtimeStatus: 'executed' | 'runtime_unavailable' | 'compile_error' | 'timeout' | 'runtime_error';
  adapterMessage?: string;
  passedCount: number;
  totalCount: number;
  visiblePassed: number;
  visibleTotal: number;
  hiddenPassed: number;
  hiddenTotal: number;
  executionMs: number;
  timeComplexity: string;
  spaceComplexity: string;
  qualityNotes: string[];
  cases: Array<{
    name: string;
    hidden: boolean;
    ok: boolean;
    detail: string;
  }>;
  sqlPreview?: { columns: string[]; rows: Array<Array<string | number | null>> } | null;
}

export interface ResumeCompareResponse {
  fromVersion: { id: string; version_no: number; score: number | null; created_at: string };
  toVersion: { id: string; version_no: number; score: number | null; created_at: string };
  diff: {
    scoreDelta: number | null;
    summaryChanged: boolean;
    beforeSummary: string;
    afterSummary: string;
    skillsAdded: string[];
    skillsRemoved: string[];
    itemsAdded: Array<{ title: string; type: string; text: string }>;
    itemsRemoved: Array<{ title: string; type: string; text: string }>;
    itemsModified: Array<{ title: string; type: string; beforeText: string; afterText: string }>;
  };
}

export interface PortfolioResponse {
  candidate: {
    name: string;
    email: string;
    targetRole: string | null;
    targetCompanyName: string;
    degree: string;
    college: string;
  };
  githubAttributionDisclaimer: string;
  githubProofOfWork: {
    verified?: boolean;
    username?: string;
    repoName?: string;
    repoUrl?: string;
    languages?: string[];
    matchedSkills?: string[];
  } | null;
  verifiedSkills: CareerIntelligenceSkill[];
  codingAchievements: Array<{
    id: string;
    challenge_id: string;
    challengeTitle: string;
    language: string;
    passed_count: number;
    total_count: number;
    hidden_passed: number;
    hidden_total: number;
    time_complexity: string;
    space_complexity: string;
    created_at: string;
  }>;
  completedMilestones: Array<{
    id: string;
    activity_type: string;
    title: string;
    description: string;
    submission_notes: string;
    completed_at: string | null;
  }>;
  resumeProjects: Array<{
    id: string;
    type: string;
    title: string;
    org_or_context: string;
    date_range: string;
    text: string;
    skills_json: string;
  }>;
}

export interface InstitutionSummary {
  id: string;
  name: string;
  domain: string;
  city: string;
  code: string;
}

export interface InstitutionCurrentResponse {
  institution: InstitutionSummary | null;
  departments: Array<{ id: string; name: string; code: string }>;
  academicYears: Array<{ id: string; label: string; is_active: number }>;
  batches: Array<{ id: string; name: string; department_id: string | null; department_name?: string; academic_year_label?: string }>;
  mentors: Array<{ id: string; name: string; email: string; headline?: string }>;
  customRoles?: Array<{ id: string; name: string; category: string; description: string }>;
}

export interface InstitutionInvitationRow {
  id: string;
  email: string;
  role: string;
  invite_code: string;
  status: 'pending' | 'accepted' | 'revoked';
  department_name?: string | null;
  batch_name?: string | null;
  created_at: string;
}

export interface InstitutionStudentRow {
  id: string;
  name: string;
  email: string;
  department_name: string | null;
  batch_name: string | null;
  roll_number: string;
  enrollment_status: string;
  target_role_name: string | null;
  passport_handle?: string | null;
  passport_credential_id?: string | null;
  passport_status?: string | null;
  latest_resume_score: number | null;
  best_interview_score: number | null;
  assigned_mentor_name: string | null;
  assigned_mentor_id: string | null;
}

export interface MentorRosterStudent {
  id: string;
  name: string;
  email: string;
  assignment_status: string;
  target_role_name: string | null;
  target_company_name: string | null;
  latest_resume_score: number | null;
  best_interview_score: number | null;
}

export interface MentorBriefResponse {
  student: {
    id: string;
    name: string;
    email: string;
    created_at: string;
  };
  profile: {
    college?: string;
    degree?: string;
    branch?: string;
    target_role_name?: string;
    target_company_name?: string;
  } | null;
  intelligence: CareerIntelligenceProfile;
  latestResume: {
    id: string;
    version_no: number;
    is_baseline: number;
    score: number | null;
    passed: number | null;
  } | null;
  sessions: Array<{
    id: string;
    scheduled_for: string;
    duration_mins: number;
    topic: string;
    status: string;
    meeting_notes: string;
    mentor_name?: string;
  }>;
  feedbackHistory: Array<{
    id: string;
    target_type: string;
    rating: number | null;
    decision: string;
    comment: string;
    is_private: number;
    mentor_name: string;
    created_at: string;
  }>;
  preparationBrief: {
    topWeakestSkills: string[];
    inconsistenciesCount: number;
    suggestedAgenda: string[];
  };
}

export interface MyMentorshipResponse {
  assignedMentors: Array<{ id: string; name: string; email: string; headline: string; bio: string }>;
  sessions: Array<{
    id: string;
    mentor_name: string;
    scheduled_for: string;
    duration_mins: number;
    topic: string;
    status: string;
    meeting_notes: string;
  }>;
  feedback: Array<{
    id: string;
    mentor_name: string;
    target_type: string;
    rating: number | null;
    decision: string;
    comment: string;
    created_at: string;
  }>;
}

export interface NotificationItem {
  id: string;
  category: 'learning' | 'assessment' | 'mentor' | 'interview' | 'roadmap' | 'placement';
  title: string;
  body: string;
  action_url: string;
  channel: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationPreferences {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  mutedCategories: Array<'learning' | 'assessment' | 'mentor' | 'interview' | 'roadmap' | 'placement'>;
}

