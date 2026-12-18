import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  TrendingDown,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../api';
import type { StageId } from '../types';

interface StageReportsAndLoopProps {
  mode: 'S10' | 'S11' | 'S12';
  sessionId: string | null;
  onNavigateStage: (stage: StageId) => void;
  onJourneyRefresh: () => Promise<void>;
  onRestartInterviewLoop: () => void;
}

interface ReportPayload {
  report: {
    id: string;
    overall_score: number;
    summary: string;
    dimensions: Record<string, number>;
  };
  mistakes: Array<{
    id: string;
    round_type: string;
    category: string;
    description: string;
    better_answer: string;
    question: string;
  }>;
  resumeChanges: Array<{
    id: string;
    change_type: string;
    before_text: string;
    after_text: string;
    reason: string;
    applied: number;
  }>;
  rounds: Array<{ round_type: string; score: number; status: string }>;
  signalSummary: Array<{ kind: string; avg_value: number; samples: number }>;
  intelligenceReport?: {
    ethicalScoringGuarantee: string;
    datasetGovernanceNotice: string;
    technicalEvaluation: {
      overallScore: number;
      summary: string;
      dimensions: Record<string, number>;
      rounds: Array<{ round_type: string; score: number; status: string }>;
    };
    communicationAndDelivery: {
      measured: boolean;
      turnsWithAudioMetrics: number;
      avgSpeakingWpm: number | null;
      avgOverallWpm: number | null;
      avgResponseLatencyMs: number | null;
      totalActiveSpeechMs: number;
      totalSilenceMs: number;
      totalLongPauses: number;
      totalFillers: number;
      fillerBreakdown: Record<string, number>;
      totalRestarts: number;
      avgPitchMeanHz: number | null;
      avgPitchRangeHz: number | null;
      avgVolumeMeanDb: number | null;
      avgVolumeStdDb: number | null;
      avgTranscriptConfidence: number | null;
      totalMicDropouts: number;
      tips: string[];
    };
    visualBehaviourObservations: {
      privacyMode: string;
      calibrationQuality: string;
      cameraVsScreenSeparable: boolean;
      validCoveragePct: number;
      unavailableDurationMs: number;
      cameraDirectedPct: number | null;
      screenDirectedPct: number | null;
      downwardPct: number | null;
      lateralPct: number | null;
      offScreenPct: number | null;
      avgHeadYawDeg: number | null;
      avgHeadPitchDeg: number | null;
      avgHeadRollDeg: number | null;
      timelineObservations: Array<{
        id: string;
        timestamp_ms: number;
        duration_ms: number;
        category: string;
        pattern_label: string;
        confidence: number;
        note: string;
      }>;
      tips: string[];
    };
    interviewIntegrityEvents: {
      totalEvents: number;
      pageHiddenCount: number;
      totalHiddenMs: number;
      windowBlurCount: number;
      fullscreenExitCount: number;
      hardwareDropoutCount: number;
      reviewerNote: string;
      events: Array<{
        id: string;
        event_type: string;
        severity: string;
        label: string;
        duration_ms: number;
        occurred_at_ms: number;
      }>;
    };
    interviewProgress: {
      completedSessionsCount: number;
      trajectory: Array<{
        attemptNo: number;
        sessionId: string;
        startedAt: string;
        personality: string;
        overallScore: number;
      }>;
    };
    areasForImprovement: {
      technical: string[];
      communication: string[];
      visualPresence: string[];
      environmentAndSetup: string[];
    };
  };
}

interface PlanPayload {
  plan: { id: string; days: 7 | 14; status: string };
  tasks: Array<{
    id: string;
    day_no: number;
    task_type: string;
    title: string;
    description: string;
    due_on: string;
    completed_at: string | null;
    success_check: string;
  }>;
  resumeChanges: ReportPayload['resumeChanges'];
}

interface ComparePayload {
  resumeTrajectory: Array<{ score: number; created_at: string; version_no: number }>;
  interviewTrajectory: Array<{
    id: string;
    started_at: string;
    pressure_level: string;
    overall_score: number;
    dimensions: Record<string, number>;
  }>;
  currentTotalGapScore: number;
  skillGaps: Array<{
    skill_name: string;
    gap_score: number;
    current_level: number;
    expected_level: number;
  }>;
  learningProgress: Array<{
    label: string;
    totalGapScore: number;
    gapReductionPct: number;
    interviewScore: number | null;
    closedSkills: number;
    totalSkills: number;
    timestamp: string;
  }>;
}

export const StageReportsAndLoop: React.FC<StageReportsAndLoopProps> = ({
  mode,
  sessionId,
  onNavigateStage,
  onJourneyRefresh,
  onRestartInterviewLoop,
}) => {
  const [reportData, setReportData] = useState<ReportPayload | null>(null);
  const [planData, setPlanData] = useState<PlanPayload | null>(null);
  const [compareData, setCompareData] = useState<ComparePayload | null>(null);
  const [planDays, setPlanDays] = useState<7 | 14>(7);
  const [chartTab, setChartTab] = useState<'trajectory' | 'skills'>('trajectory');
  const [showReadinessLine, setShowReadinessLine] = useState(true);
  const [loading, setLoading] = useState(true);
  const [deletingTelemetry, setDeletingTelemetry] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadView = async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'S10' && sessionId) {
        const r = await apiFetch<ReportPayload>(`/sessions/${sessionId}/report`);
        setReportData(r);
      } else if (mode === 'S11') {
        const p = await apiFetch<PlanPayload>('/plans/current');
        setPlanData(p);
        setPlanDays(p.plan.days);
      } else if (mode === 'S12') {
        const c = await apiFetch<ComparePayload>('/progress/compare');
        setCompareData(c);
        await onJourneyRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load stage data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadView();
  }, [mode, sessionId]);

  const handleApplyChange = async (changeId: string) => {
    setError(null);
    try {
      await apiFetch(`/plans/apply-resume-change/${changeId}`, { method: 'POST' });
      setNotice('Applied change to a new baseline resume version.');
      await loadView();
      await onJourneyRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply resume change.');
    }
  };

  const handleDeleteReportTelemetry = async () => {
    if (!sessionId) return;
    setError(null);
    setDeletingTelemetry(true);
    try {
      await apiFetch(`/sessions/${sessionId}/telemetry`, { method: 'DELETE' });
      setNotice('Behavioral visual, speech acoustic, and integrity telemetry deleted for this session.');
      await loadView();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session telemetry.');
    } finally {
      setDeletingTelemetry(false);
    }
  };

  const handleAcceptPlan = async () => {
    if (!planData) return;
    setError(null);
    try {
      await apiFetch(`/plans/${planData.plan.id}/accept`, {
        method: 'POST',
        body: JSON.stringify({ days: planDays }),
      });
      await onJourneyRefresh();
      onNavigateStage('S12');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept plan.');
    }
  };

  const handleToggleTask = async (taskId: string) => {
    if (!planData) return;
    try {
      await apiFetch(`/plans/${planData.plan.id}/tasks/${taskId}/complete`, {
        method: 'POST',
      });
      await loadView();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task.');
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 space-y-4">
        <div className="h-5 w-52 bg-slate-100 rounded" />
        <div className="h-36 w-full bg-slate-100 rounded" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="text-xs font-medium text-slate-500">
            {mode === 'S10'
              ? 'Stage S10 · Post-Interview Report & Mistake Log'
              : mode === 'S11'
              ? 'Stage S11 · 7- or 14-Day Improvement Plan'
              : 'Stage S12 · Re-Interview & Before/After Progress'}
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 mt-1">
            {mode === 'S10'
              ? 'Scored Report & Resume Change List'
              : mode === 'S11'
              ? 'Structured Action Plan'
              : 'Before & After Progression'}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'S10' && (
            <button
              type="button"
              onClick={() => onNavigateStage('S11')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              Open Stage S11 Plan <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {mode === 'S12' && (
            <button
              type="button"
              onClick={onRestartInterviewLoop}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Start Re-Interview Loop (S8)
            </button>
          )}
        </div>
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

      {/* S10 View */}
      {mode === 'S10' && reportData && (() => {
        const ir = reportData.intelligenceReport;
        return (
          <div className="space-y-8">
            {/* Ethical Boundary & Dataset Governance Banner */}
            {ir && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-blue-950">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 font-semibold">
                    <Shield className="h-3.5 w-3.5 text-blue-700" />
                    Section 0 · Ethical Scoring Guarantee &amp; Privacy Governance
                  </div>
                  <p className="text-blue-900 leading-relaxed">{ir.ethicalScoringGuarantee}</p>
                  <p className="text-[11px] text-blue-800">{ir.datasetGovernanceNotice}</p>
                </div>
                <button
                  type="button"
                  onClick={handleDeleteReportTelemetry}
                  disabled={deletingTelemetry}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deletingTelemetry ? 'Deleting...' : 'Delete Behavioral Telemetry'}
                </button>
              </div>
            )}

            {/* Section 1: Technical Answer Evaluation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div className="text-xs font-medium text-slate-500">
                  Section 1 · Technical Answer Evaluation
                </div>
                <div className="font-mono text-4xl font-bold tabular-nums text-slate-900">
                  {reportData.report.overall_score} <span className="text-base text-slate-500">/ 100</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{reportData.report.summary}</p>
                <div className="border-t border-slate-100 pt-3 grid grid-cols-2 gap-2 text-xs">
                  {reportData.rounds.map((r) => (
                    <div key={r.round_type} className="flex justify-between">
                      <span className="text-slate-600">{r.round_type}</span>
                      <span className="font-mono font-semibold tabular-nums">{r.score ?? '--'}/100</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  6-Dimension Competency Rubric (Isolated from Camera/Voice Telemetry)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {Object.entries(reportData.report.dimensions).map(([dim, val]) => (
                    <div key={dim} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="capitalize font-medium text-slate-800">{dim}</span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">{val} / 10</span>
                      </div>
                      <progress
                        max={10}
                        value={Math.max(0, Math.min(10, Number(val) || 0))}
                        className="w-full h-2 rounded-xs overflow-hidden accent-blue-700"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 2: Communication & Delivery + Section 3: Visual Behaviour Observations */}
            {ir && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Section 2 */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 inline-flex items-center gap-2">
                      <Activity className="h-4 w-4 text-blue-700" />
                      Section 2 · Communication &amp; Delivery
                    </h2>
                    <span className="font-mono text-[11px] text-slate-500">
                      {ir.communicationAndDelivery.turnsWithAudioMetrics} turn(s) measured
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Speaking / Overall WPM</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.communicationAndDelivery.avgSpeakingWpm ?? '--'} /{' '}
                        {ir.communicationAndDelivery.avgOverallWpm ?? '--'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Response Latency</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.communicationAndDelivery.avgResponseLatencyMs !== null
                          ? `${(ir.communicationAndDelivery.avgResponseLatencyMs / 1000).toFixed(2)}s`
                          : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Long Pauses (&ge;1.5s)</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.communicationAndDelivery.totalLongPauses}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Fillers / Restarts</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.communicationAndDelivery.totalFillers} /{' '}
                        {ir.communicationAndDelivery.totalRestarts}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Pitch F0 (Mean / Range)</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.communicationAndDelivery.avgPitchMeanHz !== null
                          ? `${ir.communicationAndDelivery.avgPitchMeanHz}Hz (${ir.communicationAndDelivery.avgPitchRangeHz ?? 0}Hz)`
                          : 'N/A'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Volume / Mic Dropouts</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.communicationAndDelivery.avgVolumeMeanDb !== null
                          ? `${ir.communicationAndDelivery.avgVolumeMeanDb} dB`
                          : 'N/A'}{' '}
                        · {ir.communicationAndDelivery.totalMicDropouts} drop
                      </div>
                    </div>
                  </div>
                  {Object.keys(ir.communicationAndDelivery.fillerBreakdown).length > 0 && (
                    <div className="text-[11px] text-slate-600">
                      <span className="font-semibold text-slate-800">Filler Breakdown: </span>
                      {Object.entries(ir.communicationAndDelivery.fillerBreakdown)
                        .map(([word, cnt]) => `"${word}" (${cnt})`)
                        .join(', ')}
                    </div>
                  )}
                  {ir.communicationAndDelivery.tips.length > 0 && (
                    <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                      {ir.communicationAndDelivery.tips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Section 3 */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 inline-flex items-center gap-2">
                      <Eye className="h-4 w-4 text-blue-700" />
                      Section 3 · Visual Behaviour Observations
                    </h2>
                    <span className="font-mono text-[11px] text-slate-500 capitalize">
                      Cal: {ir.visualBehaviourObservations.calibrationQuality} · Coverage{' '}
                      {ir.visualBehaviourObservations.validCoveragePct}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Camera vs Screen</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.visualBehaviourObservations.cameraDirectedPct !== null
                          ? `${ir.visualBehaviourObservations.cameraDirectedPct}% / ${ir.visualBehaviourObservations.screenDirectedPct ?? 0}%`
                          : 'Unavailable'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Downward / Off-Screen</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.visualBehaviourObservations.downwardPct !== null
                          ? `${ir.visualBehaviourObservations.downwardPct}% / ${ir.visualBehaviourObservations.offScreenPct ?? 0}%`
                          : 'Unavailable'}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="text-[10px] text-slate-500">Avg Head Pose (Y/P/R)</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5">
                        {ir.visualBehaviourObservations.avgHeadYawDeg !== null
                          ? `${ir.visualBehaviourObservations.avgHeadYawDeg}° / ${ir.visualBehaviourObservations.avgHeadPitchDeg ?? 0}° / ${ir.visualBehaviourObservations.avgHeadRollDeg ?? 0}°`
                          : 'Unavailable'}
                      </div>
                    </div>
                  </div>

                  {ir.visualBehaviourObservations.timelineObservations.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No visual pattern anomalies logged (or camera was disabled / deleted).
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                      {ir.visualBehaviourObservations.timelineObservations.map((obs) => (
                        <div
                          key={obs.id}
                          className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between font-semibold text-slate-800">
                            <span>{obs.pattern_label || obs.category}</span>
                            <span className="font-mono text-[10px] text-slate-500">
                              @{(obs.timestamp_ms / 1000).toFixed(1)}s · conf{' '}
                              {Math.round((obs.confidence || 0) * 100)}%
                            </span>
                          </div>
                          {obs.note && <p className="text-[11px] text-slate-600">{obs.note}</p>}
                        </div>
                      ))}
                    </div>
                  )}

                  {ir.visualBehaviourObservations.tips.length > 0 && (
                    <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                      {ir.visualBehaviourObservations.tips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* Section 4: Interview Integrity Events + Section 5 & 6: Progress & Separated Areas for Improvement */}
            {ir && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Section 4 */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 inline-flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-amber-600" />
                      Section 4 · Interview Integrity Events
                    </h2>
                    <span className="font-mono text-[11px] text-slate-500">
                      {ir.interviewIntegrityEvents.totalEvents} event(s)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{ir.interviewIntegrityEvents.reviewerNote}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                      <div className="text-[10px] text-slate-500">Tab Hidden</div>
                      <div className="font-mono font-bold text-slate-900">
                        {ir.interviewIntegrityEvents.pageHiddenCount} ({(ir.interviewIntegrityEvents.totalHiddenMs / 1000).toFixed(1)}s)
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                      <div className="text-[10px] text-slate-500">Window Blurs</div>
                      <div className="font-mono font-bold text-slate-900">
                        {ir.interviewIntegrityEvents.windowBlurCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                      <div className="text-[10px] text-slate-500">Fullscreen Exits</div>
                      <div className="font-mono font-bold text-slate-900">
                        {ir.interviewIntegrityEvents.fullscreenExitCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                      <div className="text-[10px] text-slate-500">HW Dropouts</div>
                      <div className="font-mono font-bold text-slate-900">
                        {ir.interviewIntegrityEvents.hardwareDropoutCount}
                      </div>
                    </div>
                  </div>
                  {ir.interviewIntegrityEvents.events.length > 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 text-[11px]">
                      {ir.interviewIntegrityEvents.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50 px-3 py-1.5"
                        >
                          <span className="text-slate-800">{ev.label}</span>
                          <span className="font-mono text-slate-500 shrink-0 ml-2">
                            @{(ev.occurred_at_ms / 1000).toFixed(1)}s
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 5 & 6 */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Section 5 &amp; 6 · Progress &amp; Separated Improvement Tracks
                  </h2>
                  {ir.interviewProgress.trajectory.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {ir.interviewProgress.trajectory.map((pt) => (
                        <div
                          key={pt.sessionId}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="text-[10px] text-slate-500">
                            Attempt #{pt.attemptNo} ({pt.personality})
                          </div>
                          <div className="font-mono font-bold text-slate-900">
                            {pt.overallScore} / 100
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">Technical Improvement</div>
                      <ul className="list-disc pl-4 text-slate-600">
                        {(ir.areasForImprovement.technical.length > 0
                          ? ir.areasForImprovement.technical
                          : ['Strong technical accuracy maintained across turns.']
                        ).map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900">Communication &amp; Visual Coaching</div>
                      <ul className="list-disc pl-4 text-slate-600">
                        {ir.areasForImprovement.communication.slice(0, 2).map((item, i) => (
                          <li key={`c_${i}`}>{item}</li>
                        ))}
                        {ir.areasForImprovement.visualPresence.slice(0, 1).map((item, i) => (
                          <li key={`v_${i}`}>{item}</li>
                        ))}
                        {ir.areasForImprovement.environmentAndSetup.slice(0, 1).map((item, i) => (
                          <li key={`e_${i}`}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Mistake Log */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Mistake Log (Tied to Exact Interview Turns)
              </h2>
              {reportData.mistakes.length === 0 ? (
                <p className="text-xs text-slate-500">No major mistakes logged in this session.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {reportData.mistakes.map((m) => (
                    <div key={m.id} className="py-4 space-y-2 text-xs">
                      <div className="text-[11px] font-semibold text-red-700 uppercase">
                        {m.round_type} · {m.category.replace(/_/g, ' ')}
                      </div>
                      <div className="text-slate-500">Prompt: {m.question}</div>
                      <div className="font-medium text-slate-900">{m.description}</div>
                      <div className="rounded-lg bg-emerald-50/60 border border-emerald-200 p-3 text-emerald-950">
                        <strong className="font-semibold">Stronger Grounded Answer: </strong>
                        {m.better_answer}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Post-Interview Resume Change List */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Truthful Resume Change List (From Interview Defense)
              </h2>
              <div className="space-y-3">
                {reportData.resumeChanges.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200 p-4 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase text-slate-700">{c.change_type}</span>
                      {c.applied ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Applied to Resume
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleApplyChange(c.id)}
                          className="rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Apply Change
                        </button>
                      )}
                    </div>
                    {c.before_text && (
                      <div className="text-slate-500 line-through">{c.before_text}</div>
                    )}
                    {c.after_text && <div className="font-medium text-slate-900">{c.after_text}</div>}
                    <div className="text-[11px] text-slate-600">{c.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* S11 View */}
      {mode === 'S11' && planData && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-900">
                Choose Sprint Horizon (7-Day or 14-Day Plan)
              </div>
              <p className="text-xs text-slate-600">
                Check off tasks as you rehearse drills and apply resume updates, then accept the plan to unlock Stage S12.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setPlanDays(7)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    planDays === 7 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  7-Day Sprint
                </button>
                <button
                  type="button"
                  onClick={() => setPlanDays(14)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    planDays === 14 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  14-Day Sprint
                </button>
              </div>
              <button
                type="button"
                onClick={handleAcceptPlan}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                {planData.plan.status === 'accepted' ? 'Plan Accepted · View S12' : 'Accept Plan & Unlock S12'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {planData.tasks.map((t) => {
              const done = Boolean(t.completed_at);
              return (
                <div key={t.id} className="p-5 flex items-start gap-3.5">
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() => handleToggleTask(t.id)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer"
                  />
                  <div className="flex-1 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-semibold ${done ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                        Day {t.day_no} · {t.title}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        Due {t.due_on}
                      </span>
                    </div>
                    <p className="text-slate-600">{t.description}</p>
                    <div className="text-[11px] text-emerald-800">
                      Success Check: {t.success_check}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* S12 View */}
      {mode === 'S12' && compareData && (() => {
        const lp = compareData.learningProgress ?? [];
        const baselinePts = lp[0]?.totalGapScore ?? compareData.currentTotalGapScore;
        const latestPts = lp[lp.length - 1]?.totalGapScore ?? compareData.currentTotalGapScore;
        const totalReductionPct =
          baselinePts > 0
            ? Math.max(0, Math.round(((baselinePts - latestPts) / baselinePts) * 100))
            : 0;
        const skillBarData = (compareData.skillGaps ?? []).map((sg) => ({
          skill: sg.skill_name.length > 18 ? `${sg.skill_name.slice(0, 16)}…` : sg.skill_name,
          fullSkill: sg.skill_name,
          Current: sg.current_level,
          Expected: sg.expected_level,
          Gap: sg.gap_score,
        }));

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="text-xs text-slate-500">Resume Role-Fit Trajectory</div>
                <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
                  {compareData.resumeTrajectory[0]?.score ?? '--'} &rarr;{' '}
                  {compareData.resumeTrajectory[compareData.resumeTrajectory.length - 1]?.score ?? '--'}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Across {compareData.resumeTrajectory.length} scored resume version(s)
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="text-xs text-slate-500">Latest Interview Score</div>
                <div className="font-mono text-2xl font-bold tabular-nums text-blue-700 mt-1">
                  {compareData.interviewTrajectory[compareData.interviewTrajectory.length - 1]
                    ?.overall_score ?? '--'}{' '}
                  / 100
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {compareData.interviewTrajectory.length} completed mock loop(s)
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="text-xs text-slate-500">Current Total Skill Gap</div>
                <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
                  {compareData.currentTotalGapScore} pts
                </div>
                <div className="text-[11px] text-emerald-700 font-medium mt-1 font-mono tabular-nums">
                  {totalReductionPct > 0
                    ? `-${baselinePts - latestPts} pts reduced (${totalReductionPct}% closed since baseline)`
                    : 'Updates dynamically as you complete quizzes & re-interviews'}
                </div>
              </div>
            </div>

            {/* Recharts Learning Progress Visualization */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <TrendingDown className="h-3.5 w-3.5 text-blue-700" />
                    <span>Stage S12 · Skill-Gap Convergence</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{lp.length} checkpoints</span>
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 mt-1">
                    Learning Progress
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Tracks total weighted skill-gap reduction across mock interview cycles and learning sprints (lower gap points = stronger role readiness).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {chartTab === 'trajectory' && (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showReadinessLine}
                        onChange={(e) => setShowReadinessLine(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                      />
                      Overlay Interview Score
                    </label>
                  )}
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setChartTab('trajectory')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        chartTab === 'trajectory'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Gap Reduction Curve
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartTab('skills')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        chartTab === 'skills'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Per-Skill Mastery
                    </button>
                  </div>
                </div>
              </div>

              {chartTab === 'trajectory' ? (
                lp.length === 0 ? (
                  <div className="h-64 flex flex-col items-center justify-center text-center space-y-3 bg-slate-50/50 rounded-lg border border-dashed border-slate-200 p-6">
                    <div className="text-sm font-medium text-slate-800">
                      No mock interview checkpoints recorded yet
                    </div>
                    <p className="text-xs text-slate-500 max-w-md">
                      Complete a mock interview cycle and generate your report to plot your skill-gap reduction trajectory.
                    </p>
                    <button
                      type="button"
                      onClick={onRestartInterviewLoop}
                      className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      Start Mock Interview Cycle
                    </button>
                  </div>
                ) : (
                  <div className="w-full h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={lp} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                        <defs>
                          <linearGradient id="skillGapGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#d97706" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="#d97706" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 12, fill: '#64748b' }}
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                        />
                        <YAxis
                          yAxisId="gap"
                          tick={{ fontSize: 12, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          width={42}
                          label={{
                            value: 'Gap Pts',
                            angle: -90,
                            position: 'insideLeft',
                            style: { fontSize: 11, fill: '#64748b' },
                          }}
                        />
                        {showReadinessLine && (
                          <YAxis
                            yAxisId="score"
                            orientation="right"
                            domain={[0, 100]}
                            tick={{ fontSize: 12, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                            width={42}
                            label={{
                              value: 'Score /100',
                              angle: 90,
                              position: 'insideRight',
                              style: { fontSize: 11, fill: '#64748b' },
                            }}
                          />
                        )}
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0].payload as ComparePayload['learningProgress'][number];
                            return (
                              <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 shadow-md text-xs space-y-1">
                                <div className="font-semibold text-slate-900">{pt.label}</div>
                                <div className="flex justify-between gap-4 font-mono tabular-nums text-amber-700">
                                  <span>Total Skill Gap:</span>
                                  <span className="font-semibold">{pt.totalGapScore} pts</span>
                                </div>
                                <div className="flex justify-between gap-4 font-mono tabular-nums text-emerald-700">
                                  <span>Gap Reduced:</span>
                                  <span className="font-semibold">{pt.gapReductionPct}%</span>
                                </div>
                                <div className="flex justify-between gap-4 font-mono tabular-nums text-slate-600">
                                  <span>Skills Closed:</span>
                                  <span>{pt.closedSkills} / {pt.totalSkills}</span>
                                </div>
                                {pt.interviewScore !== null && (
                                  <div className="flex justify-between gap-4 font-mono tabular-nums text-blue-700 border-t border-slate-100 pt-1">
                                    <span>Interview Score:</span>
                                    <span className="font-semibold">{pt.interviewScore} / 100</span>
                                  </div>
                                )}
                              </div>
                            );
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                        <Area
                          yAxisId="gap"
                          type="monotone"
                          dataKey="totalGapScore"
                          name="Total Skill Gap (pts)"
                          stroke="#d97706"
                          strokeWidth={2.5}
                          fill="url(#skillGapGradient)"
                          dot={{ r: 4, fill: '#d97706', strokeWidth: 2, stroke: '#fff' }}
                          activeDot={{ r: 6 }}
                        />
                        {showReadinessLine && (
                          <Line
                            yAxisId="score"
                            type="monotone"
                            dataKey="interviewScore"
                            name="Mock Interview Score (/100)"
                            stroke="#1d4ed8"
                            strokeWidth={2.5}
                            connectNulls
                            dot={{ r: 4, fill: '#1d4ed8', strokeWidth: 2, stroke: '#fff' }}
                            activeDot={{ r: 6 }}
                          />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )
              ) : skillBarData.length === 0 ? (
                <div className="h-64 flex items-center justify-center text-xs text-slate-500">
                  No role skills evaluated yet.
                </div>
              ) : (
                <div className="w-full h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={skillBarData} margin={{ top: 10, right: 16, left: 0, bottom: 18 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="skill"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 3]}
                        ticks={[0, 1, 2, 3]}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        width={36}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0].payload as (typeof skillBarData)[number];
                          const labels = ['Unverified (0)', 'Aware (1)', 'Working (2)', 'Strong (3)'];
                          return (
                            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 shadow-md text-xs space-y-1">
                              <div className="font-semibold text-slate-900">{row.fullSkill}</div>
                              <div className="font-mono tabular-nums text-blue-700">
                                Current Level: {labels[row.Current] ?? row.Current}
                              </div>
                              <div className="font-mono tabular-nums text-slate-600">
                                Expected Level: {labels[row.Expected] ?? row.Expected}
                              </div>
                              <div className="font-mono tabular-nums text-amber-700 border-t border-slate-100 pt-1">
                                Remaining Gap: {row.Gap} pts
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                      <Bar dataKey="Current" name="Current Mastery (0–3)" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Expected" name="Target Role Bar (1–3)" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Session-by-Session Comparison
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4 font-semibold">Session</th>
                      <th className="py-2 pr-4 font-semibold">Pressure</th>
                      <th className="py-2 pr-4 font-semibold">Correctness</th>
                      <th className="py-2 pr-4 font-semibold">Depth</th>
                      <th className="py-2 pr-4 font-semibold">Composure</th>
                      <th className="py-2 font-semibold text-right">Overall</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {compareData.interviewTrajectory.map((s, idx) => (
                      <tr key={s.id}>
                        <td className="py-3 pr-4 font-sans font-medium text-slate-900">
                          Attempt #{idx + 1}
                        </td>
                        <td className="py-3 pr-4 font-sans text-slate-600">{s.pressure_level}</td>
                        <td className="py-3 pr-4">{s.dimensions.correctness}/10</td>
                        <td className="py-3 pr-4">{s.dimensions.depth}/10</td>
                        <td className="py-3 pr-4">{s.dimensions.composure}/10</td>
                        <td className="py-3 text-right font-bold text-slate-900">
                          {s.overall_score}/100
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
