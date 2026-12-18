import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  FileText,
  GitBranch,
  History,
  Lock,
  MessageSquareWarning,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../api';
import type {
  AssessmentExplanationItem,
  GitHubVerificationResult,
  ParsedResumeData,
  ResumeBundle,
  ResumeCompareResponse,
  ResumeItem,
  UserProfile,
} from '../types';

interface StageResumePipelineProps {
  profile: UserProfile | null;
  resumeBundle: ResumeBundle | null;
  onUpdated: () => Promise<void>;
  onUnlockNext: () => void;
}

const SAMPLE_WEAK_ECE_RESUME = `Priya Nair
priya.nair@ece-student.edu | +91 98765 43210 | Bengaluru

EDUCATION
B.Tech in Electronics and Communication Engineering, VTU (2023 - 2027)

PROJECTS
Smart Home Temperature Monitor
Built a temperature monitor using Arduino and DHT11 sensor for college mini project.

Traffic Light Controller
Implemented basic traffic light sequence using C on microcontroller.

SKILLS
C, C++, Arduino, RTOS, FreeRTOS, SPI, I2C, UART, Python, Embedded Linux, MATLAB, PCB Design`;

export const StageResumePipeline: React.FC<StageResumePipelineProps> = ({
  profile,
  resumeBundle,
  onUpdated,
  onUnlockNext,
}) => {
  const latestVersion = resumeBundle?.versions[0] ?? null;
  const currentReport = latestVersion?.report ?? null;

  const [rawText, setRawText] = useState('');
  const [showTextInput, setShowTextInput] = useState(!latestVersion);
  const [uploading, setUploading] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [checkingGate, setCheckingGate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [injectionWarning, setInjectionWarning] = useState(false);

  // Editable structured resume state (S3 verify / S5 in-app editor)
  const [editParsed, setEditParsed] = useState<ParsedResumeData | null>(
    latestVersion?.parsed ?? null
  );
  const [skillsInput, setSkillsInput] = useState(
    latestVersion?.parsed.skills_listed.join(', ') ?? ''
  );
  const [truthfulnessConfirmed, setTruthfulnessConfirmed] = useState(
    latestVersion?.truthfulness_confirmed ?? false
  );

  // Guided Wizard state (Section 2.2: unlocked/highlighted after 3 failed attempts, always accessible when blocked)
  const [showWizard, setShowWizard] = useState(false);
  const [wizTitle, setWizTitle] = useState('');
  const [wizProblem, setWizProblem] = useState('');
  const [wizBuilt, setWizBuilt] = useState('');
  const [wizTools, setWizTools] = useState('');
  const [wizResult, setWizResult] = useState('');
  const [wizLoading, setWizLoading] = useState(false);

  // GitHub Proof-of-Work state (S3-S5)
  const [ghUsername, setGhUsername] = useState(profile?.github_username ?? '');
  const [ghRepoUrl, setGhRepoUrl] = useState(profile?.github_repo_url ?? '');
  const [verifyingGithub, setVerifyingGithub] = useState(false);
  const [ghVerification, setGhVerification] = useState<GitHubVerificationResult | null>(() => {
    if (!profile?.github_verified_json) return null;
    try {
      return JSON.parse(profile.github_verified_json) as GitHubVerificationResult;
    } catch {
      return null;
    }
  });

  // Magic Bullet Polisher state per editor item index
  const [polishingIdx, setPolishingIdx] = useState<number | null>(null);
  const [polishPreview, setPolishPreview] = useState<{
    idx: number;
    polishedText: string;
    extractedSkills: string[];
    improvementsSummary: string;
    mode: 'hybrid_gemini' | 'deterministic_resilient';
  } | null>(null);

  // ATS Printable Resume Export modal & CareerMentor 2.0 versioning/explainability state
  const [showAtsPreview, setShowAtsPreview] = useState(false);
  const [copiedAtsText, setCopiedAtsText] = useState(false);
  const [changeSummary, setChangeSummary] = useState('');
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [compareV1, setCompareV1] = useState('');
  const [compareV2, setCompareV2] = useState('');
  const [compareData, setCompareData] = useState<ResumeCompareResponse | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [resumeExplanation, setResumeExplanation] = useState<AssessmentExplanationItem | null>(null);
  const [disputeModalOpen, setDisputeModalOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeCorrection, setDisputeCorrection] = useState('');
  const [disputeBusy, setDisputeBusy] = useState(false);

  useEffect(() => {
    setGhUsername(profile?.github_username ?? '');
    setGhRepoUrl(profile?.github_repo_url ?? '');
    if (profile?.github_verified_json) {
      try {
        setGhVerification(JSON.parse(profile.github_verified_json) as GitHubVerificationResult);
      } catch {
        // ignore invalid JSON
      }
    }
  }, [profile?.github_username, profile?.github_repo_url, profile?.github_verified_json]);

  useEffect(() => {
    if (latestVersion) {
      setEditParsed(latestVersion.parsed);
      setSkillsInput(latestVersion.parsed.skills_listed.join(', '));
      setTruthfulnessConfirmed(latestVersion.truthfulness_confirmed);
      setShowTextInput(false);
      setPolishPreview(null);
      apiFetch<{ explanations: AssessmentExplanationItem[] }>('/intelligence/explanations?type=resume')
        .then((res) => {
          setResumeExplanation(res.explanations[0] ?? null);
        })
        .catch(() => {});
    } else {
      setShowTextInput(true);
      setResumeExplanation(null);
    }
  }, [latestVersion?.id]);

  useEffect(() => {
    if ((resumeBundle?.failedAttempts ?? 0) >= 3 && !currentReport?.passed) {
      setShowWizard(true);
    }
  }, [resumeBundle?.failedAttempts, currentReport?.passed]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const reader = new FileReader();
      const base64: string = await new Promise((resolve, reject) => {
        reader.onload = () => {
          const result = String(reader.result || '');
          const idx = result.indexOf(',');
          resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch<{ injectionDetected?: boolean; autoScoreWarning?: string | null }>(
        '/resumes',
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileBase64: base64,
            autoScore: true,
          }),
        }
      );
      setInjectionWarning(Boolean(res.injectionDetected));
      setNotice(
        res.autoScoreWarning
          ? `Parsed ${file.name}. (${res.autoScoreWarning})`
          : `Parsed ${file.name} and generated your Role-Fit Scorecard & Keyword X-Ray.`
      );
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleParseTextContent = async (textToParse: string, successMessage: string) => {
    if (!textToParse.trim()) return;
    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const res = await apiFetch<{ injectionDetected?: boolean; autoScoreWarning?: string | null }>(
        '/resumes',
        {
          method: 'POST',
          body: JSON.stringify({ rawText: textToParse, autoScore: true }),
        }
      );
      setInjectionWarning(Boolean(res.injectionDetected));
      setNotice(res.autoScoreWarning ? `${successMessage} (${res.autoScoreWarning})` : successMessage);
      setShowTextInput(false);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parsing failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleParseText = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleParseTextContent(
      rawText,
      'Resume parsed and scored against your target role rubric.'
    );
  };

  const handleLoadSampleWeakEce = async () => {
    setRawText(SAMPLE_WEAK_ECE_RESUME);
    setShowTextInput(true);
    await handleParseTextContent(
      SAMPLE_WEAK_ECE_RESUME,
      'Loaded Sample Weak ECE Draft and generated full S4 diagnostic scorecard.'
    );
  };

  const handleRunScore = async () => {
    if (!resumeBundle) return;
    setError(null);
    setNotice(null);
    setScoring(true);
    try {
      await apiFetch(`/resumes/${resumeBundle.resumeId}/score`, { method: 'POST' });
      setNotice('Role-fit rubric evaluation complete.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scoring failed.');
    } finally {
      setScoring(false);
    }
  };

  const handlePolishItem = async (idx: number) => {
    if (!resumeBundle || !editParsed) return;
    const targetItem = editParsed.items[idx];
    if (!targetItem || !targetItem.title.trim() || !targetItem.text.trim()) {
      setError('Add a title and brief description first before polishing this item.');
      return;
    }
    setError(null);
    setPolishingIdx(idx);
    try {
      const res = await apiFetch<{
        polished: {
          polishedText: string;
          extractedSkills: string[];
          improvementsSummary: string;
          mode: 'hybrid_gemini' | 'deterministic_resilient';
        };
      }>(`/resumes/${resumeBundle.resumeId}/polish-item`, {
        method: 'POST',
        body: JSON.stringify({
          itemType: targetItem.type,
          title: targetItem.title,
          text: targetItem.text,
          skills: targetItem.skills,
        }),
      });
      setPolishPreview({
        idx,
        ...res.polished,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to polish bullet.');
    } finally {
      setPolishingIdx(null);
    }
  };

  const handleApplyPolish = () => {
    if (!polishPreview || !editParsed) return;
    const next = [...editParsed.items];
    const current = next[polishPreview.idx];
    if (!current) return;
    next[polishPreview.idx] = {
      ...current,
      text: polishPreview.polishedText,
      skills: polishPreview.extractedSkills,
    };
    setEditParsed({ ...editParsed, items: next });
    setNotice(
      `Applied STAR polish to "${current.title}". Review placeholders (if any) and click "Save Version & Re-Score".`
    );
    setPolishPreview(null);
  };

  const handleSaveAndRescore = async (source: 'editor' | 'wizard' = 'editor') => {
    if (!resumeBundle || !editParsed) return;
    setError(null);
    setNotice(null);
    setScoring(true);
    try {
      const updatedParsed: ParsedResumeData = {
        ...editParsed,
        skills_listed: skillsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await apiFetch(`/resumes/${resumeBundle.resumeId}/edit`, {
        method: 'PUT',
        body: JSON.stringify({
          parsed: updatedParsed,
          source,
          truthfulnessConfirmed,
          changeSummary: changeSummary.trim() || undefined,
          autoScore: true,
        }),
      });
      setChangeSummary('');
      setNotice('Saved new immutable version and re-scored against role rubric.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save and re-score failed.');
    } finally {
      setScoring(false);
    }
  };

  const handleDownloadDocx = async () => {
    if (!resumeBundle) return;
    setError(null);
    setDownloadingDocx(true);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/resumes/${encodeURIComponent(resumeBundle.resumeId)}/export-docx`, {
        credentials: 'include',
        headers,
      });
      if (!res.ok) throw new Error('Unable to generate ATS DOCX file.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `careermentor-ats-v${latestVersion?.version_no ?? 1}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export DOCX resume.');
    } finally {
      setDownloadingDocx(false);
    }
  };

  const loadComparison = async (v1Id?: string, v2Id?: string) => {
    if (!resumeBundle || resumeBundle.versions.length === 0) return;
    const targetV2 = v2Id || resumeBundle.versions[0].id;
    const targetV1 = v1Id || (resumeBundle.versions[1]?.id ?? resumeBundle.versions[0].id);
    setCompareV1(targetV1);
    setCompareV2(targetV2);
    setCompareLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ResumeCompareResponse>(
        `/resumes/${encodeURIComponent(resumeBundle.resumeId)}/compare?v1=${encodeURIComponent(targetV1)}&v2=${encodeURIComponent(targetV2)}`
      );
      setCompareData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compare resume versions.');
    } finally {
      setCompareLoading(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!resumeBundle) return;
    setRestoringVersionId(versionId);
    setError(null);
    try {
      await apiFetch(
        `/resumes/${encodeURIComponent(resumeBundle.resumeId)}/versions/${encodeURIComponent(versionId)}/restore`,
        { method: 'POST' }
      );
      setShowCompareModal(false);
      setNotice('Restored selected snapshot as a new immutable version.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Version restore failed.');
    } finally {
      setRestoringVersionId(null);
    }
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resumeExplanation || disputeReason.trim().length < 8) return;
    setDisputeBusy(true);
    setError(null);
    try {
      await apiFetch('/intelligence/disputes', {
        method: 'POST',
        body: JSON.stringify({
          explanationId: resumeExplanation.id,
          reason: disputeReason.trim(),
          requestedCorrection: disputeCorrection.trim() || undefined,
        }),
      });
      setDisputeModalOpen(false);
      setDisputeReason('');
      setDisputeCorrection('');
      setNotice('Submitted rubric review request to your assigned mentor.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit review request.');
    } finally {
      setDisputeBusy(false);
    }
  };

  const handleVerifyLowConfidenceParse = async () => {
    if (!resumeBundle || !editParsed) return;
    setError(null);
    setUploading(true);
    try {
      await apiFetch(`/resumes/${resumeBundle.resumeId}/verify-parse`, {
        method: 'POST',
        body: JSON.stringify({
          parsed: {
            ...editParsed,
            skills_listed: skillsInput
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          },
        }),
      });
      setNotice('Parsed fields confirmed. Stage S4 Role-Fit Scoring is unlocked.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleWizardDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resumeBundle || !editParsed) return;
    setError(null);
    setWizLoading(true);
    try {
      const res = await apiFetch<{
        draft: { title: string; skills: string[]; draftedBullet: string; verificationNote: string };
      }>(`/resumes/${resumeBundle.resumeId}/wizard-draft`, {
        method: 'POST',
        body: JSON.stringify({
          projectTitle: wizTitle,
          problemSolved: wizProblem,
          whatBuilt: wizBuilt,
          toolsUsed: wizTools,
          measuredResult: wizResult,
        }),
      });

      const newItem: ResumeItem = {
        type: 'project',
        title: res.draft.title,
        org_or_context: 'Guided Wizard Evidence',
        date_range: '2026',
        text: res.draft.draftedBullet,
        skills: res.draft.skills,
        field_confidence: 1.0,
      };
      const nextParsed: ParsedResumeData = {
        ...editParsed,
        items: [newItem, ...editParsed.items],
      };
      setEditParsed(nextParsed);
      setNotice('Wizard bullet added to your draft below. Review it and click "Save Version & Re-Score".');
      setShowWizard(false);
      setWizTitle('');
      setWizProblem('');
      setWizBuilt('');
      setWizTools('');
      setWizResult('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wizard draft failed.');
    } finally {
      setWizLoading(false);
    }
  };

  const handleVerifyGithubPow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ghUsername.trim() && !ghRepoUrl.trim()) {
      setError('Enter a GitHub username or public github.com repository URL to verify Proof-of-Work.');
      return;
    }
    setError(null);
    setNotice(null);
    setVerifyingGithub(true);
    try {
      const res = await apiFetch<{ verification: GitHubVerificationResult }>('/github/verify', {
        method: 'POST',
        body: JSON.stringify({
          githubUsername: ghUsername.trim(),
          githubRepoUrl: ghRepoUrl.trim(),
        }),
      });
      setGhVerification(res.verification);
      setNotice(
        res.verification.verified
          ? `GitHub Verified Proof-of-Work earned on ${res.verification.repoName}. Language evidence synced to Skill Gap Matrix.`
          : `Checked ${res.verification.repoName}, but detected fork/empty commit history.`
      );
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub verification failed.');
    } finally {
      setVerifyingGithub(false);
    }
  };

  const handlePassGate = async () => {
    setError(null);
    setNotice(null);
    setCheckingGate(true);
    try {
      const res = await apiFetch<{ passed: boolean; message?: string }>('/gate/resume/check', {
        method: 'POST',
        body: JSON.stringify({ truthfulnessConfirmed }),
      });
      if (!res.passed) {
        setError(res.message || 'Gate requirements not met yet.');
        return;
      }
      await onUpdated();
      onUnlockNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gate check failed.');
    } finally {
      setCheckingGate(false);
    }
  };

  const openBlockers =
    currentReport?.issues.filter((i) => i.severity === 'blocker' && i.status === 'open') ?? [];
  const canAttemptPass =
    Boolean(currentReport) &&
    (currentReport?.score ?? 0) >= 70 &&
    openBlockers.length === 0 &&
    truthfulnessConfirmed;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="text-xs font-medium text-slate-500">
            Stages S3 – S5 · Resume Upload, Scoring & Hard Gate · Target: {profile?.target_role_name ?? 'Role'}
            {profile?.target_company_name
              ? ` · Applying for ${profile.target_job_title || profile.target_role_name} at ${profile.target_company_name}`
              : ''}
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 mt-1">
            Resume Audit & Correction Gate
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Exit condition: Role-fit score at least 70/100, zero open blocker issues, and signed truthfulness confirmation.
          </p>
        </div>

        {latestVersion && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {resumeBundle && resumeBundle.versions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowCompareModal(true);
                  void loadComparison();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <History className="h-3.5 w-3.5 text-slate-700" />
                History &amp; Diff ({resumeBundle.versions.length})
              </button>
            )}
            <button
              type="button"
              disabled={downloadingDocx}
              onClick={() => void handleDownloadDocx()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <FileDown className="h-3.5 w-3.5 text-emerald-700" />
              {downloadingDocx ? 'Preparing DOCX...' : 'Export .docx'}
            </button>
            {editParsed && (
              <button
                type="button"
                onClick={() => setShowAtsPreview(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5 text-blue-700" />
                Export ATS PDF
              </button>
            )}
            <div className="text-right">
              <div className="font-mono text-xs text-slate-500 tabular-nums">
                Version v{latestVersion.version_no} · {latestVersion.is_baseline ? 'Baseline Locked' : 'Draft'}
              </div>
              <div className="font-mono text-xs text-slate-500 tabular-nums">
                Parse Confidence: {Math.round(latestVersion.parse_confidence * 100)}%
              </div>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {notice}
        </div>
      )}

      {injectionWarning && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Safety Notice: Prompt-injection directives detected inside uploaded text were sanitized before scoring.
        </div>
      )}

      {/* S3: Upload PDF/DOCX, Paste Text anytime, or instantly Load & Parse Sample Weak ECE Draft */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {latestVersion ? 'Upload or Paste New Resume Version (Optional)' : 'Step S3: Upload or Paste Your Resume'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports PDF, DOCX, TXT, or pasted plain text. Every upload creates an immutable version.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {latestVersion && (
              <button
                type="button"
                onClick={() => setShowTextInput((v) => !v)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {showTextInput ? 'Hide Paste Box' : 'Paste Text'}
              </button>
            )}
            <button
              type="button"
              disabled={uploading}
              onClick={handleLoadSampleWeakEce}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              {uploading ? 'Loading Draft...' : 'Load Sample Weak ECE Draft'}
            </button>
            <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" />
              {uploading ? 'Parsing...' : 'Upload PDF / DOCX / TXT'}
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md"
                onChange={handleFileUpload}
                disabled={uploading}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {showTextInput && (
          <form onSubmit={handleParseText} className="space-y-3">
            <textarea
              rows={8}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste your resume text here, or click 'Load Sample Weak ECE Draft' or upload a file above..."
              className="w-full rounded-lg border border-slate-300 bg-slate-50/50 p-3.5 font-mono text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={uploading || !rawText.trim()}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {uploading ? 'Extracting Structured Fields...' : 'Parse Resume & Continue'}
            </button>
          </form>
        )}
      </section>

      {/* Low parse confidence verification banner */}
      {latestVersion && latestVersion.parse_confidence < 0.8 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-amber-900 space-y-1">
            <div className="font-semibold">
              Parse confidence is {Math.round(latestVersion.parse_confidence * 100)}% (below 80% exit threshold)
            </div>
            <p>Review and correct your parsed fields in the editor below, then confirm accuracy to unlock Role-Fit Scoring.</p>
          </div>
          <button
            type="button"
            onClick={handleVerifyLowConfidenceParse}
            className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 shrink-0"
          >
            Confirm Parsed Fields
          </button>
        </div>
      )}

      {/* S4 & S5 Split Workspace: Editor on Left, Rubric Score & Issues on Right */}
      {latestVersion && editParsed && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Structured In-App Resume Editor & Guided Wizard */}
          <div className="lg:col-span-7 space-y-6">
            {/* Guided Wizard Alert/Modal when >= 3 failed attempts or toggled */}
            {(resumeBundle?.failedAttempts ?? 0) >= 3 && !currentReport?.passed && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-blue-950 space-y-1">
                  <div className="font-semibold">
                    Guided Resume Wizard Unlocked ({resumeBundle?.failedAttempts} failed attempts)
                  </div>
                  <p>Answer plain questions about what you actually built and measured—we draft evidence-based bullets without inventing facts.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWizard((v) => !v)}
                  className="rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 shrink-0"
                >
                  {showWizard ? 'Hide Wizard' : 'Open Guided Wizard'}
                </button>
              </div>
            )}

            {showWizard && (
              <form
                onSubmit={handleWizardDraft}
                className="rounded-xl border border-blue-200 bg-white p-6 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-blue-700" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Guided Evidence Wizard
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWizard(false)}
                    className="text-xs text-slate-500 hover:text-slate-900"
                  >
                    Close
                  </button>
                </div>
                <p className="text-xs text-slate-600">
                  Only facts you type here will appear in the drafted bullet. Never guess numbers.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Project or Task Title
                    </label>
                    <input
                      required
                      value={wizTitle}
                      onChange={(e) => setWizTitle(e.target.value)}
                      placeholder="I2C Sensor Telemetry Node"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tools / Protocols Actually Used
                    </label>
                    <input
                      required
                      value={wizTools}
                      onChange={(e) => setWizTools(e.target.value)}
                      placeholder="Embedded C, FreeRTOS, I2C, UART"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    1. What problem did you solve?
                  </label>
                  <input
                    required
                    value={wizProblem}
                    onChange={(e) => setWizProblem(e.target.value)}
                    placeholder="Polling sensor in a single loop dropped UART packets during reads"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    2. What did you personally build or change?
                  </label>
                  <input
                    required
                    value={wizBuilt}
                    onChange={(e) => setWizBuilt(e.target.value)}
                    placeholder="Separated I2C acquisition and UART logging into FreeRTOS tasks with an ISR-safe queue"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    3. What measured result did you observe?
                  </label>
                  <input
                    required
                    value={wizResult}
                    onChange={(e) => setWizResult(e.target.value)}
                    placeholder="Sustained 100 Hz sampling with zero packet loss across 10,000 frames"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={wizLoading}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {wizLoading ? 'Drafting Grounded Bullet...' : 'Draft & Insert Into Editor'}
                </button>
              </form>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-slate-700" />
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Structured Resume Editor
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWizard((v) => !v)}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900"
                >
                  {showWizard ? 'Hide Guided Wizard' : 'Use Guided Wizard'}
                </button>
              </div>

              {/* Contact */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Name</label>
                  <input
                    value={editParsed.contact.name}
                    onChange={(e) =>
                      setEditParsed({
                        ...editParsed,
                        contact: { ...editParsed.contact, name: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Email</label>
                  <input
                    value={editParsed.contact.email}
                    onChange={(e) =>
                      setEditParsed({
                        ...editParsed,
                        contact: { ...editParsed.contact, email: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Phone</label>
                  <input
                    value={editParsed.contact.phone}
                    onChange={(e) =>
                      setEditParsed({
                        ...editParsed,
                        contact: { ...editParsed.contact, phone: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              {/* Listed Skills */}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Skills Listed (Only keep skills backed by your project or experience bullets below)
                </label>
                <input
                  value={skillsInput}
                  onChange={(e) => setSkillsInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>

              {/* Items */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Projects, Experience & Education ({editParsed.items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditParsed({
                        ...editParsed,
                        items: [
                          ...editParsed.items,
                          {
                            type: 'project',
                            title: 'New Project',
                            org_or_context: '',
                            date_range: '2026',
                            text: '',
                            skills: [],
                            field_confidence: 1.0,
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Item
                  </button>
                </div>

                {editParsed.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <select
                          value={item.type}
                          onChange={(e) => {
                            const next = [...editParsed.items];
                            next[idx] = {
                              ...next[idx],
                              type: e.target.value as ResumeItem['type'],
                            };
                            setEditParsed({ ...editParsed, items: next });
                          }}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
                        >
                          <option value="project">Project</option>
                          <option value="experience">Experience</option>
                          <option value="education">Education</option>
                          <option value="certification">Certification</option>
                          <option value="achievement">Achievement</option>
                        </select>
                        <input
                          value={item.title}
                          onChange={(e) => {
                            const next = [...editParsed.items];
                            next[idx] = { ...next[idx], title: e.target.value };
                            setEditParsed({ ...editParsed, items: next });
                          }}
                          placeholder="Title"
                          className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        {(item.type === 'project' || item.type === 'experience') && (
                          <button
                            type="button"
                            onClick={() => handlePolishItem(idx)}
                            disabled={polishingIdx !== null}
                            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                          >
                            <Wand2 className="h-3 w-3" />
                            {polishingIdx === idx ? 'Polishing...' : 'Magic Polish'}
                          </button>
                        )}
                        <input
                          value={item.date_range}
                          onChange={(e) => {
                            const next = [...editParsed.items];
                            next[idx] = { ...next[idx], date_range: e.target.value };
                            setEditParsed({ ...editParsed, items: next });
                          }}
                          placeholder="2025 - 2026"
                          className="w-28 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = editParsed.items.filter((_, i) => i !== idx);
                            setEditParsed({ ...editParsed, items: next });
                            if (polishPreview?.idx === idx) setPolishPreview(null);
                          }}
                          aria-label="Remove item"
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      value={item.text}
                      onChange={(e) => {
                        const next = [...editParsed.items];
                        next[idx] = { ...next[idx], text: e.target.value };
                        setEditParsed({ ...editParsed, items: next });
                      }}
                      placeholder="Describe problem, tools used, your own implementation, and observed numbers..."
                      className="w-full rounded-md border border-slate-300 bg-white p-2.5 text-xs text-slate-800 focus:border-blue-700 focus:outline-none"
                    />

                    {polishPreview?.idx === idx && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-blue-950">
                            <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                            Grounded STAR Polish Preview
                          </span>
                          <button
                            type="button"
                            onClick={() => setPolishPreview(null)}
                            className="text-[11px] text-slate-500 hover:text-slate-900"
                          >
                            Discard
                          </button>
                        </div>
                        <p className="text-[11px] text-blue-900">{polishPreview.improvementsSummary}</p>
                        <div className="rounded-md border border-blue-200 bg-white p-2.5 text-xs text-slate-900 leading-relaxed">
                          {polishPreview.polishedText}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="text-[11px] font-mono text-slate-600">
                            Detected Stack: {polishPreview.extractedSkills.join(', ') || 'None'}
                          </div>
                          <button
                            type="button"
                            onClick={handleApplyPolish}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                          >
                            <Check className="h-3 w-3" />
                            Apply Rewrite to Bullet
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div>
                  <label htmlFor="res-change-summary" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Version Note (Optional — tracked in version diff history)
                  </label>
                  <input
                    id="res-change-summary"
                    type="text"
                    value={changeSummary}
                    onChange={(e) => setChangeSummary(e.target.value)}
                    placeholder="e.g., Added FreeRTOS telemetry metrics & quantified latency gain"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    Saving creates version v{latestVersion.version_no + 1} and runs role-fit scoring.
                  </span>
                  <div className="flex items-center gap-3">
                    {!currentReport && (
                      <button
                        type="button"
                        onClick={handleRunScore}
                        disabled={scoring}
                        className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        {scoring ? 'Scoring...' : 'Score Current Version'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSaveAndRescore('editor')}
                      disabled={scoring}
                      className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                    >
                      {scoring ? 'Re-Scoring...' : 'Save Version & Re-Score'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: GitHub Proof-of-Work Cross-Verification, Role-Fit Score Breakdown & Gate Lock */}
          <div className="lg:col-span-5 space-y-6">
            {/* GitHub Proof-of-Work Cross-Verification (Stages S3-S5) */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-slate-700" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900">
                      GitHub Proof-of-Work Verification
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Cross-checks real repository commits & languages against your resume claims.
                    </p>
                  </div>
                </div>
                {ghVerification?.verified && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 shrink-0">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verified Proof-of-Work
                  </span>
                )}
              </div>

              <form onSubmit={handleVerifyGithubPow} className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={ghUsername}
                    onChange={(e) => setGhUsername(e.target.value)}
                    placeholder="GitHub username (e.g., octocat)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="url"
                    value={ghRepoUrl}
                    onChange={(e) => setGhRepoUrl(e.target.value)}
                    placeholder="https://github.com/owner/repo"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={verifyingGithub}
                  className="w-full rounded-lg border border-slate-300 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {verifyingGithub ? 'Querying GitHub API...' : 'Verify GitHub Proof-of-Work'}
                </button>
              </form>

              {ghVerification && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href={
                        ghVerification.repoUrl.startsWith('https://github.com/')
                          ? ghVerification.repoUrl
                          : 'https://github.com'
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline truncate"
                    >
                      {ghVerification.repoName}
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        ghVerification.verified ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {ghVerification.badgeLabel}
                    </span>
                  </div>

                  <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                    {ghVerification.isFork ? 'Forked repo' : 'Original repo'} ·{' '}
                    {ghVerification.recentCommitsSampled} recent commit(s) sampled ·{' '}
                    {ghVerification.sizeKb} KB · {ghVerification.publicReposCount} public repos
                  </div>

                  {ghVerification.languagesBreakdown.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-700">
                        Detected Repository Languages
                      </div>
                      <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                        {ghVerification.languagesBreakdown.slice(0, 5).map((l) => (
                          <span
                            key={l.language}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-slate-700 tabular-nums"
                          >
                            {l.language} {l.pct}%
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {ghVerification.matchedSkills.length > 0 && (
                    <div className="text-[11px] text-emerald-800">
                      <span className="font-semibold">Resume Stack Matches: </span>
                      {ghVerification.matchedSkills.join(', ')}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex items-baseline justify-between border-b border-slate-100 pb-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">Role-Fit Score</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-bold tabular-nums text-slate-900">
                      {currentReport ? currentReport.score : '--'}
                    </span>
                    <span className="font-mono text-sm text-slate-500">/ 100</span>
                  </div>
                </div>

                {currentReport && (
                  <div
                    className={`flex items-center gap-1.5 text-xs font-semibold ${
                      currentReport.score >= 70 && openBlockers.length === 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {currentReport.score >= 70 && openBlockers.length === 0 ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Eligible to Unlock
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" /> Gate Blocked
                      </>
                    )}
                  </div>
                )}
              </div>

              {!currentReport ? (
                <div className="py-6 text-center space-y-3">
                  <p className="text-xs text-slate-600">
                    Version v{latestVersion.version_no} has not been scored against {profile?.target_role_name ?? 'your role'} yet.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunScore}
                    disabled={scoring}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    {scoring ? 'Running Role-Fit Scorer...' : 'Run Stage S4 Role-Fit Score'}
                  </button>
                </div>
              ) : (
                <>
                  {currentReport.keyword_xray && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          Skill & JD Keyword X-Ray
                        </span>
                        {currentReport.keyword_xray.aiDiagnosticMode === 'deterministic_resilient' && (
                          <span className="font-mono text-[10px] text-amber-700">
                            Hybrid Resilient Mode
                          </span>
                        )}
                      </div>

                      {currentReport.keyword_xray.verifiedSkills.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-emerald-800">
                            Verified in Project Bullets ({currentReport.keyword_xray.verifiedSkills.length})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {currentReport.keyword_xray.verifiedSkills.map((sk) => (
                              <span
                                key={sk}
                                className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-800"
                              >
                                {sk}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {currentReport.keyword_xray.weakListedSkills.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-amber-800">
                            Listed Only — Add Project Evidence ({currentReport.keyword_xray.weakListedSkills.length})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {currentReport.keyword_xray.weakListedSkills.map((sk) => (
                              <span
                                key={sk}
                                className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800"
                              >
                                {sk}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {(currentReport.keyword_xray.missingSkills.length > 0 ||
                        currentReport.keyword_xray.jdMissingKeywords.length > 0) && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-red-800">
                            Missing Role / JD Targets
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              ...currentReport.keyword_xray.missingSkills,
                              ...currentReport.keyword_xray.jdMissingKeywords,
                            ]
                              .slice(0, 10)
                              .map((sk) => (
                                <span
                                  key={sk}
                                  className="rounded border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-[11px] text-red-700"
                                >
                                  {sk}
                                </span>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 6-Component Breakdown */}
                  <div className="space-y-3">
                    {Object.entries({
                      'Role Keyword Evidence': currentReport.breakdown.role_keyword_evidence,
                      'Project Relevance': currentReport.breakdown.project_relevance,
                      'Measured Impact': currentReport.breakdown.measured_impact,
                      'Structure & ATS': currentReport.breakdown.structure_ats,
                      'Skill Currency': currentReport.breakdown.skill_currency,
                      Consistency: currentReport.breakdown.consistency,
                    }).map(([label, item]) => {
                      const pct = Math.round((item.score / item.max) * 100);
                      return (
                        <div key={label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-800">{label}</span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {item.score} / {item.max}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full ${
                                pct >= 70 ? 'bg-emerald-600' : pct >= 45 ? 'bg-amber-500' : 'bg-red-600'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-slate-500">{item.note}</p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Issues List */}
                  <div className="border-t border-slate-100 pt-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Diagnostic Issues ({currentReport.issues.length})
                      </h3>
                      <span className="font-mono text-[11px] tabular-nums text-red-700">
                        {openBlockers.length} Open Blocker(s)
                      </span>
                    </div>

                    {currentReport.issues.length === 0 ? (
                      <div className="text-xs text-emerald-700">
                        Zero issues detected.
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                        {currentReport.issues.map((iss) => (
                          <div
                            key={iss.id}
                            className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
                              iss.severity === 'blocker'
                                ? 'border-red-200 bg-red-50/50'
                                : iss.severity === 'major'
                                ? 'border-amber-200 bg-amber-50/40'
                                : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-[10px] ${
                                  iss.severity === 'blocker'
                                    ? 'text-red-700'
                                    : iss.severity === 'major'
                                    ? 'text-amber-700'
                                    : 'text-slate-600'
                                }`}
                              >
                                <AlertTriangle className="h-3 w-3" />
                                {iss.severity} · {iss.category.replace(/_/g, ' ')}
                              </span>
                            </div>
                            <div className="font-medium text-slate-900">{iss.message}</div>
                            {iss.line_excerpt && (
                              <div className="font-mono text-[11px] text-slate-600 bg-white/80 rounded px-2 py-1 border border-slate-200/70">
                                {iss.line_excerpt}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-600">
                              <strong className="font-semibold text-slate-700">Why it matters:</strong> {iss.why_it_matters}
                            </div>
                            <div className="text-[11px] text-blue-900">
                              <strong className="font-semibold">Fix:</strong> {iss.suggestion}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Explainability & Mentor Dispute Trigger */}
                  {resumeExplanation && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          Why This Score ({resumeExplanation.confidence_level} confidence)
                        </span>
                        <button
                          type="button"
                          onClick={() => setDisputeModalOpen(true)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          <MessageSquareWarning className="h-3 w-3" />
                          Request Score Review
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {resumeExplanation.explanation}
                      </p>
                    </div>
                  )}

                  {/* Truthfulness Attestation & Gate Button */}
                  <div className="border-t border-slate-200 pt-4 space-y-3">
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={truthfulnessConfirmed}
                        onChange={(e) => setTruthfulnessConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span>
                        <strong className="font-semibold text-slate-900">Truthfulness Attestation:</strong> I confirm every project claim, tool, and number in this resume version is true and explainable in an interview.
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={handlePassGate}
                      disabled={checkingGate || !canAttemptPass}
                      className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      {checkingGate
                        ? 'Checking Gate...'
                        : canAttemptPass
                        ? 'Lock Interview Baseline & Unlock Stage S6'
                        : `Gate Locked (Need Score >= 70, 0 Blockers & Attestation)`}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Clean ATS Printable Resume Export Modal */}
      {showAtsPreview && editParsed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ats-preview-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
        >
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden my-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <h3 id="ats-preview-modal-title" className="font-display text-sm font-semibold text-slate-900">
                  Clean ATS Resume Export Preview
                </h3>
                <p className="text-[11px] text-slate-500">
                  Single-column parser-safe layout built from your edited v{latestVersion?.version_no ?? 1} items.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const plain = [
                      editParsed.contact.name,
                      [editParsed.contact.email, editParsed.contact.phone, ...editParsed.contact.links]
                        .filter(Boolean)
                        .join(' | '),
                      '',
                      editParsed.summary ? `SUMMARY\n${editParsed.summary}\n` : '',
                      skillsInput ? `SKILLS\n${skillsInput}\n` : '',
                      ...editParsed.items.map(
                        (it) =>
                          `${it.type.toUpperCase()}: ${it.title} (${it.date_range})\n${it.text}\n`
                      ),
                    ]
                      .filter(Boolean)
                      .join('\n');
                    try {
                      await navigator.clipboard.writeText(plain);
                      setCopiedAtsText(true);
                      setTimeout(() => setCopiedAtsText(false), 2000);
                    } catch {
                      setError('Clipboard access unavailable in this browser context.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedAtsText ? 'Copied!' : 'Copy Plain Text'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / Save as PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowAtsPreview(false)}
                  aria-label="Close ATS preview"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="max-h-[75vh] overflow-y-auto p-6 bg-slate-100">
              <div
                id="ats-printable-sheet"
                className="mx-auto max-w-2xl bg-white p-8 border border-slate-200 text-slate-900 space-y-5 font-sans"
              >
                <div className="border-b border-slate-300 pb-3 text-center space-y-1">
                  <div className="text-xl font-bold tracking-tight text-slate-900">
                    {editParsed.contact.name || 'Candidate Name'}
                  </div>
                  <div className="text-xs text-slate-600 font-mono">
                    {[
                      editParsed.contact.email,
                      editParsed.contact.phone,
                      ...editParsed.contact.links,
                      ghVerification?.verified ? `GitHub: ${ghVerification.repoUrl}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>

                {editParsed.summary && (
                  <div className="space-y-1">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-0.5">
                      Summary
                    </h4>
                    <p className="text-xs text-slate-800 leading-relaxed">{editParsed.summary}</p>
                  </div>
                )}

                {skillsInput.trim() && (
                  <div className="space-y-1">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-0.5">
                      Technical Skills
                    </h4>
                    <p className="text-xs text-slate-800">{skillsInput}</p>
                  </div>
                )}

                {(['experience', 'project', 'education', 'certification', 'achievement'] as const).map(
                  (secType) => {
                    const secItems = editParsed.items.filter((i) => i.type === secType);
                    if (secItems.length === 0) return null;
                    const secTitle =
                      secType === 'experience'
                        ? 'Experience'
                        : secType === 'project'
                        ? 'Projects'
                        : secType === 'education'
                        ? 'Education'
                        : secType === 'certification'
                        ? 'Certifications'
                        : 'Achievements';
                    return (
                      <div key={secType} className="space-y-2.5">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-0.5">
                          {secTitle}
                        </h4>
                        {secItems.map((it, idx) => (
                          <div key={idx} className="space-y-0.5">
                            <div className="flex items-baseline justify-between gap-3">
                              <span className="text-xs font-bold text-slate-900">{it.title}</span>
                              <span className="text-[11px] font-mono text-slate-600 shrink-0">
                                {it.date_range}
                              </span>
                            </div>
                            <p className="text-xs text-slate-800 leading-relaxed">{it.text}</p>
                          </div>
                        ))}
                      </div>
                    );
                  }
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Version History Comparison & Restore Modal */}
      {showCompareModal && resumeBundle && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="compare-versions-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
        >
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden my-6">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 id="compare-versions-title" className="font-display text-sm font-bold text-slate-900">
                  Resume Version History, Diff &amp; Snapshot Restore
                </h3>
                <p className="text-[11px] text-slate-500">
                  Compare any two immutable versions or restore a prior snapshot safely.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                aria-label="Close version compare modal"
                className="rounded p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Baseline Version</label>
                  <select
                    value={compareV1}
                    onChange={(e) => {
                      setCompareV1(e.target.value);
                      void loadComparison(e.target.value, compareV2);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    {resumeBundle.versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version_no} ({v.source}) {v.report ? `— ${v.report.score}/100` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Compared Version</label>
                  <select
                    value={compareV2}
                    onChange={(e) => {
                      setCompareV2(e.target.value);
                      void loadComparison(compareV1, e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    {resumeBundle.versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version_no} ({v.source}) {v.report ? `— ${v.report.score}/100` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {compareLoading ? (
                <div className="py-6 text-center text-slate-500">Computing structural diff...</div>
              ) : compareData ? (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <span className="font-mono font-semibold text-slate-900">
                      v{compareData.fromVersion.version_no} → v{compareData.toVersion.version_no}
                    </span>
                    {compareData.diff.scoreDelta !== null && (
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          compareData.diff.scoreDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        Score Delta: {compareData.diff.scoreDelta >= 0 ? '+' : ''}
                        {compareData.diff.scoreDelta}
                      </span>
                    )}
                  </div>

                  {compareData.diff.skillsAdded.length > 0 && (
                    <div>
                      <span className="font-semibold text-emerald-800">Skills Added: </span>
                      <span className="font-mono">{compareData.diff.skillsAdded.join(', ')}</span>
                    </div>
                  )}
                  {compareData.diff.skillsRemoved.length > 0 && (
                    <div>
                      <span className="font-semibold text-red-700">Skills Removed: </span>
                      <span className="font-mono">{compareData.diff.skillsRemoved.join(', ')}</span>
                    </div>
                  )}
                  {compareData.diff.itemsAdded.length > 0 && (
                    <div>
                      <span className="font-semibold text-emerald-800">
                        Items Added ({compareData.diff.itemsAdded.length}):{' '}
                      </span>
                      {compareData.diff.itemsAdded.map((i) => i.title).join(', ')}
                    </div>
                  )}
                  {compareData.diff.itemsModified.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-blue-900">
                        Modified Bullets ({compareData.diff.itemsModified.length})
                      </div>
                      {compareData.diff.itemsModified.map((m, i) => (
                        <div key={i} className="rounded border border-slate-200 bg-white p-2.5 space-y-1">
                          <div className="font-semibold text-slate-900">{m.title}</div>
                          <div className="text-[11px] text-red-700 line-through">{m.beforeText}</div>
                          <div className="text-[11px] text-emerald-800">{m.afterText}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="font-semibold text-slate-800">Restore Previous Snapshot</div>
                <div className="space-y-1.5">
                  {resumeBundle.versions.slice(1, 6).map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                    >
                      <div>
                        <span className="font-mono font-semibold text-slate-900">v{v.version_no}</span> ·{' '}
                        <span className="text-slate-600">{new Date(v.created_at).toLocaleString()}</span>
                        {v.report ? ` · Score ${v.report.score}/100` : ''}
                      </div>
                      <button
                        type="button"
                        disabled={restoringVersionId === v.id}
                        onClick={() => void handleRestoreVersion(v.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {restoringVersionId === v.id ? 'Restoring...' : 'Restore'}
                      </button>
                    </div>
                  ))}
                  {resumeBundle.versions.length <= 1 && (
                    <div className="text-[11px] text-slate-500">
                      Edit and save a new version to enable snapshot restoration.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rubric Review / Dispute Modal */}
      {disputeModalOpen && resumeExplanation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="resume-dispute-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <form
            onSubmit={handleSubmitDispute}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="resume-dispute-title" className="font-display text-sm font-bold text-slate-900">
                Request Rubric Score Review
              </h3>
              <button
                type="button"
                onClick={() => setDisputeModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reason for Review (min 8 chars)
              </label>
              <textarea
                required
                minLength={8}
                rows={3}
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Explain which resume evidence or project metric should be re-evaluated..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Requested Correction (Optional)
              </label>
              <input
                type="text"
                value={disputeCorrection}
                onChange={(e) => setDisputeCorrection(e.target.value)}
                placeholder="e.g., Recognize PostgreSQL indexing bullet as verified skill"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisputeModalOpen(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={disputeBusy}
                className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {disputeBusy ? 'Submitting...' : 'Submit Review Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
