import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Compass,
  Flag,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../api';
import type {
  AdaptiveRoadmapResponse,
  CareerIntelligenceProfile,
  CompanyIntelligenceMatrix,
  CompanyType,
  DashboardOverview,
  StageId,
  UserProfile,
} from '../types';

interface CandidateDashboardViewProps {
  profile: UserProfile | null;
  onNavigateStage: (stage: StageId) => void;
  onProfileUpdated: () => void;
}

type DashTab = 'overview' | 'intelligence' | 'roadmap' | 'company';

export const CandidateDashboardView: React.FC<CandidateDashboardViewProps> = ({
  profile,
  onNavigateStage,
  onProfileUpdated,
}) => {
  const [tab, setTab] = useState<DashTab>('overview');
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [intel, setIntel] = useState<CareerIntelligenceProfile | null>(null);
  const [roadmapData, setRoadmapData] = useState<AdaptiveRoadmapResponse | null>(null);
  const [companyMatrix, setCompanyMatrix] = useState<CompanyIntelligenceMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Roadmap configuration
  const [hoursPerWeek, setHoursPerWeek] = useState(10);
  const [targetWeeks, setTargetWeeks] = useState(4);
  const [roadmapBusy, setRoadmapBusy] = useState(false);
  const [activeSubmitId, setActiveSubmitId] = useState<string | null>(null);
  const [submissionNotes, setSubmissionNotes] = useState('');

  // Company analyzer inputs
  const [compName, setCompName] = useState(profile?.target_company_name || '');
  const [compType, setCompType] = useState<CompanyType>(profile?.target_company_type || 'core');
  const [jobTitle, setJobTitle] = useState(profile?.target_job_title || '');
  const [jobDesc, setJobDesc] = useState(profile?.target_job_description || '');
  const [companyBusy, setCompanyBusy] = useState(false);

  // Assessment Dispute modal
  const [disputeExplId, setDisputeExplId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeCorrection, setDisputeCorrection] = useState('');
  const [disputeBusy, setDisputeBusy] = useState(false);
  const [disputeMessage, setDisputeMessage] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, ci, rm] = await Promise.all([
        apiFetch<DashboardOverview>('/dashboard/overview'),
        apiFetch<CareerIntelligenceProfile>('/intelligence/profile'),
        apiFetch<AdaptiveRoadmapResponse>('/roadmap'),
      ]);
      setOverview(ov);
      setIntel(ci);
      setRoadmapData(rm);
      if (rm.roadmap) {
        setHoursPerWeek(rm.roadmap.hours_per_week);
        setTargetWeeks(rm.roadmap.target_weeks);
      }
      try {
        const comp = await apiFetch<{ matrix: CompanyIntelligenceMatrix }>('/company-intelligence');
        setCompanyMatrix(comp.matrix);
      } catch {
        setCompanyMatrix(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleGenerateRoadmap = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoadmapBusy(true);
    setError(null);
    try {
      const res = await apiFetch<AdaptiveRoadmapResponse>('/roadmap/generate', {
        method: 'POST',
        body: JSON.stringify({ hoursPerWeek, targetWeeks }),
      });
      setRoadmapData(res);
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate roadmap.');
    } finally {
      setRoadmapBusy(false);
    }
  };

  const handleToggleActivity = async (activityId: string) => {
    try {
      const res = await apiFetch<AdaptiveRoadmapResponse>(
        `/roadmap/activities/${encodeURIComponent(activityId)}/complete`,
        { method: 'POST' }
      );
      setRoadmapData(res);
      const ov = await apiFetch<DashboardOverview>('/dashboard/overview');
      setOverview(ov);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update activity.');
    }
  };

  const handleSubmitActivityNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubmitId || !submissionNotes.trim()) return;
    setRoadmapBusy(true);
    try {
      const res = await apiFetch<AdaptiveRoadmapResponse>(
        `/roadmap/activities/${encodeURIComponent(activeSubmitId)}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({ submissionNotes }),
        }
      );
      setRoadmapData(res);
      setActiveSubmitId(null);
      setSubmissionNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit activity notes.');
    } finally {
      setRoadmapBusy(false);
    }
  };

  const handleAnalyzeCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompanyBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ matrix: CompanyIntelligenceMatrix }>('/company-intelligence/analyze', {
        method: 'POST',
        body: JSON.stringify({
          targetCompanyName: compName,
          targetCompanyType: compType,
          targetJobTitle: jobTitle,
          targetJobDescription: jobDesc,
        }),
      });
      setCompanyMatrix(res.matrix);
      onProfileUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Company intelligence analysis failed.');
    } finally {
      setCompanyBusy(false);
    }
  };

  const handleFileDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeExplId) return;
    setDisputeBusy(true);
    setDisputeMessage(null);
    try {
      await apiFetch('/intelligence/disputes', {
        method: 'POST',
        body: JSON.stringify({
          explanationId: disputeExplId,
          reason: disputeReason,
          requestedCorrection: disputeCorrection,
        }),
      });
      setDisputeExplId(null);
      setDisputeReason('');
      setDisputeCorrection('');
      setDisputeMessage('Assessment review request submitted to your mentor / placement queue.');
      const ci = await apiFetch<CareerIntelligenceProfile>('/intelligence/profile');
      setIntel(ci);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit dispute.');
    } finally {
      setDisputeBusy(false);
    }
  };

  const weekChartData = React.useMemo(() => {
    if (!roadmapData?.activities.length) return [];
    const grouped = new Map<number, { week: string; Completed: number; Remaining: number }>();
    for (const act of roadmapData.activities) {
      const cur = grouped.get(act.week_no) ?? {
        week: `Week ${act.week_no}`,
        Completed: 0,
        Remaining: 0,
      };
      if (act.status === 'completed') cur.Completed += 1;
      else cur.Remaining += 1;
      grouped.set(act.week_no, cur);
    }
    return Array.from(grouped.values());
  }, [roadmapData]);

  return (
    <div className="mx-auto max-w-[1220px] px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-blue-700">
            Candidate Command Workspace
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            Career Intelligence &amp; Readiness Hub
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Evidence-backed technical mastery separated cleanly from resume formatting ·{' '}
            {profile?.target_role_name || 'Configure target role in S2'}{' '}
            {profile?.target_company_name ? `at ${profile.target_company_name}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'overview', label: 'Overview' },
            { id: 'intelligence', label: 'Career Intelligence' },
            { id: 'roadmap', label: 'Adaptive Roadmap' },
            { id: 'company', label: 'Company Alignment' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === t.id
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {disputeMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {disputeMessage}
        </div>
      )}

      {loading && !overview ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
          Computing Career Intelligence metrics...
        </div>
      ) : (
        <>
          {tab === 'overview' && overview && (
            <div className="space-y-6">
              {/* KPI Strip separating Resume Quality vs Verified Technical Ability */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-[11px] font-medium text-slate-500">Overall Readiness</div>
                  <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                    {overview.readiness.overallCareerReadiness}%
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    35% resume + 65% verified proof
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-[11px] font-medium text-slate-500">
                    Verified Technical Mastery
                  </div>
                  <div className="mt-2 font-mono text-3xl font-bold text-blue-700 tabular-nums">
                    {overview.readiness.demonstratedTechnicalScore}%
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Excludes unverified resume claims
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-[11px] font-medium text-slate-500">
                    Resume Clarity &amp; Role-Fit
                  </div>
                  <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                    {overview.readiness.resumeQualityScore}/100
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {overview.readiness.resumeVerified
                      ? 'S5 Baseline Passed'
                      : 'Complete S5 gate review'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-[11px] font-medium text-slate-500">Roadmap Progress</div>
                  <div className="mt-2 font-mono text-3xl font-bold text-emerald-700 tabular-nums">
                    {overview.roadmapSummary ? `${overview.roadmapSummary.completionPct}%` : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {overview.roadmapSummary
                      ? `${overview.roadmapSummary.completed}/${overview.roadmapSummary.total} activities`
                      : 'Generate adaptive plan'}
                  </div>
                </div>
              </div>

              {/* Recommended Next Action + Top Gaps */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-5 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-blue-900">
                      <Compass className="h-4 w-4 text-blue-700" />
                      <span>Next Recommended Action</span>
                    </div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      {overview.nextRecommendedActivity.title}
                    </h2>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {overview.nextRecommendedActivity.description}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateStage(
                            (overview.nextRecommendedActivity.stage as StageId) || 'S7'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                      >
                        <span>Go to {overview.nextRecommendedActivity.stage}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('roadmap')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Open Roadmap
                      </button>
                    </div>
                  </div>

                  {overview.upcomingMentorSessions.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <Calendar className="h-4 w-4 text-blue-700" />
                        <span>Upcoming Mentor Sessions</span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {overview.upcomingMentorSessions.map((ms) => (
                          <div key={ms.id} className="py-2 text-xs">
                            <div className="font-semibold text-slate-900">{ms.topic}</div>
                            <div className="text-[11px] text-slate-500">
                              {ms.mentor_name} · {ms.scheduled_for} · {ms.duration_mins} min
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Priority Verified Skill Gaps
                    </h2>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {overview.inconsistenciesCount} resume claim vs proof alerts
                    </span>
                  </div>

                  {overview.topGaps.length === 0 ? (
                    <div className="py-6 text-xs text-slate-500">
                      All tracked role competencies meet or exceed the 70% demonstrated benchmark.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {overview.topGaps.map((g) => (
                        <div key={g.skill_id} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">
                              {g.skill_name}{' '}
                              <span className="font-normal text-slate-500">
                                · Importance {g.importance}/5
                                {g.claimed_in_resume && g.verified_proficiency === 0
                                  ? ' · Claimed on resume (needs proof)'
                                  : ''}
                              </span>
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {g.verified_proficiency}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-blue-700"
                              style={{ width: `${Math.max(4, g.verified_proficiency)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {overview.recentImprovements.length > 0 && (
                    <div className="border-t border-slate-100 pt-4">
                      <div className="text-xs font-semibold text-slate-800 mb-2">
                        Recent Competency Deltas
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {overview.recentImprovements.slice(0, 4).map((imp) => (
                          <div
                            key={imp.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between font-semibold text-slate-900">
                              <span>{imp.skill_name}</span>
                              <span className="font-mono text-emerald-700 tabular-nums">
                                {imp.delta >= 0 ? `+${imp.delta}%` : `${imp.delta}%`}
                              </span>
                            </div>
                            <div className="text-slate-500 truncate">
                              {imp.evidence_source.replace(/_/g, ' ')} · {imp.reason}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'intelligence' && intel && (
            <div className="space-y-6">
              {intel.inconsistencies.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    <span>
                      Evidence Consistency Checks ({intel.inconsistencies.length} detected)
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs text-amber-900">
                    {intel.inconsistencies.map((inc) => (
                      <div key={inc.skill}>
                        <span className="font-semibold">{inc.skill}:</span> {inc.issue}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Multi-Source Skill Evidence Matrix
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Verified proficiency computes only quiz, coding, interview, GitHub, and mentor evidence · Version {intel.assessmentVersion}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Competency</th>
                        <th className="px-3 py-3 text-right">Quiz</th>
                        <th className="px-3 py-3 text-right">Coding</th>
                        <th className="px-3 py-3 text-right">Interview</th>
                        <th className="px-3 py-3 text-right">Mentor</th>
                        <th className="px-4 py-3 text-right">Verified</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {intel.skills.map((sk) => (
                        <tr key={sk.skill_id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{sk.skill_name}</div>
                            <div className="text-[11px] text-slate-500">
                              {sk.category} · {sk.expected_depth} ·{' '}
                              {sk.claimed_in_resume ? 'On resume' : 'Not listed'}
                              {sk.github_verified ? ' · GitHub language match' : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                            {sk.quiz_score !== null ? `${sk.quiz_score}%` : '—'}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                            {sk.coding_score !== null ? `${sk.coding_score}%` : '—'}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                            {sk.interview_score !== null ? `${sk.interview_score}%` : '—'}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                            {sk.mentor_score !== null ? `${sk.mentor_score}%` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900">
                            {sk.verified_proficiency}%
                          </td>
                          <td className="px-4 py-3 text-[11px] font-medium text-slate-700 capitalize">
                            {sk.evidence_status.replace(/_/g, ' ')} ({sk.overall_confidence})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Explainability & Dispute Queue */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Explainable Scorecards &amp; Assessment Review
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Inspect rubric weights, model/rubric versions, or challenge any score below
                    </p>
                  </div>
                </div>

                {intel.explanations.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    Score a resume, coding challenge, quiz, or interview turn to populate transparent explainability traces.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {intel.explanations.slice(0, 8).map((ex) => {
                      const existingDispute = intel.disputes.find((d) => d.explanation_id === ex.id);
                      return (
                        <div key={ex.id} className="py-3.5 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-semibold text-slate-900 uppercase font-mono text-[11px]">
                              {ex.assessment_type.replace('_', ' ')} ·{' '}
                              <span className="text-blue-700 tabular-nums">
                                {ex.score}/{ex.max_score}
                              </span>{' '}
                              · Confidence: {ex.confidence_level}
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-500">
                              <span className="font-mono">
                                {ex.model_version} / {ex.rubric_version}
                              </span>
                              {existingDispute ? (
                                <span className="font-mono font-semibold text-amber-800">
                                  Dispute: {existingDispute.status}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDisputeExplId(ex.id);
                                    setDisputeReason('');
                                    setDisputeCorrection('');
                                  }}
                                  className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                                >
                                  <Flag className="h-3 w-3" />
                                  Dispute / Request Review
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-slate-700">{ex.explanation}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'roadmap' && (
            <div className="space-y-6">
              <form
                onSubmit={handleGenerateRoadmap}
                className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-end justify-between gap-4"
              >
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Study Hours / Week
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={40}
                      value={hoursPerWeek}
                      onChange={(e) => setHoursPerWeek(Number(e.target.value))}
                      className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Target Weeks
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={12}
                      value={targetWeeks}
                      onChange={(e) => setTargetWeeks(Number(e.target.value))}
                      className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={roadmapBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${roadmapBusy ? 'animate-spin' : ''}`} />
                  <span>
                    {roadmapData?.roadmap ? 'Rebalance Adaptive Roadmap' : 'Generate Adaptive Roadmap'}
                  </span>
                </button>
              </form>

              {roadmapData?.roadmap && (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-mono text-blue-700">
                          Adaptive Version v{roadmapData.roadmap.adaptive_version} ·{' '}
                          {roadmapData.stats?.completed ?? 0}/{roadmapData.stats?.total ?? 0}{' '}
                          completed ({roadmapData.stats?.completionPct ?? 0}%)
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {roadmapData.roadmap.last_adapted_reason}
                        </p>
                      </div>
                    </div>

                    {weekChartData.length > 0 && (
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={weekChartData}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                            <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                            <Tooltip />
                            <Bar dataKey="Completed" stackId="a" fill="#0f766e" />
                            <Bar dataKey="Remaining" stackId="a" fill="#cbd5e1" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    {roadmapData.activities.map((act) => {
                      const done = act.status === 'completed';
                      return (
                        <div
                          key={act.id}
                          className={`rounded-xl border p-4 transition-colors ${
                            done
                              ? 'border-emerald-200 bg-emerald-50/40'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 flex-1 min-w-[240px]">
                              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
                                <span>
                                  Week {act.week_no} · Day {act.day_no} · {act.activity_type} ·{' '}
                                  {act.estimated_mins}m
                                </span>
                                {act.skill_name && <span>· {act.skill_name}</span>}
                              </div>
                              <div className="font-display text-sm font-bold text-slate-900">
                                {act.title}
                              </div>
                              <p className="text-xs text-slate-600">{act.description}</p>
                              {act.priority_reason && (
                                <p className="text-[11px] text-slate-500">
                                  Priority: {act.priority_reason}
                                </p>
                              )}
                              {act.submission_notes && (
                                <div className="mt-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                                  Submitted Notes: {act.submission_notes}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveSubmitId(act.id);
                                  setSubmissionNotes(act.submission_notes || '');
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Log Notes
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleActivity(act.id)}
                                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                                  done
                                    ? 'border border-emerald-300 bg-emerald-100 text-emerald-900'
                                    : 'bg-slate-900 text-white hover:bg-slate-800'
                                }`}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>{done ? 'Completed' : 'Mark Done'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'company' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAnalyzeCompany}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Building2 className="h-4 w-4 text-blue-700" />
                  <span>Target Company &amp; Job Description Alignment</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Target Company
                    </label>
                    <input
                      type="text"
                      value={compName}
                      onChange={(e) => setCompName(e.target.value)}
                      placeholder="e.g., Zoho, Qualcomm, TCS"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Employer Archetype
                    </label>
                    <select
                      value={compType}
                      onChange={(e) => setCompType(e.target.value as CompanyType)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      <option value="product">Product Tech</option>
                      <option value="core">Core Systems / Hardware</option>
                      <option value="service">IT Services / Consulting</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Target Job Title
                    </label>
                    <input
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="e.g., Software Engineer"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Job Description Text (optional — improves keyword extraction)
                  </label>
                  <textarea
                    rows={3}
                    value={jobDesc}
                    onChange={(e) => setJobDesc(e.target.value)}
                    placeholder="Paste key responsibilities and required technologies..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={companyBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{companyBusy ? 'Analyzing...' : 'Analyze Employer Matrix'}</span>
                </button>
              </form>

              {companyMatrix && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-base font-bold text-slate-900">
                          {companyMatrix.companyName} · {companyMatrix.jobTitle}
                        </h2>
                        <div className="text-xs text-slate-500">
                          {companyMatrix.interviewType} · {companyMatrix.experienceLevel}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-blue-700">
                        Difficulty: {companyMatrix.interviewCalibration.recommendedDifficulty} · Pressure:{' '}
                        {companyMatrix.interviewCalibration.recommendedPressure}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{companyMatrix.transparencyNotice}</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <Layers className="h-3.5 w-3.5 text-blue-700" />
                          <span>Evaluation Category Weights</span>
                        </div>
                        {companyMatrix.questionCategories.map((qc) => (
                          <div key={qc.category} className="text-xs space-y-1">
                            <div className="flex justify-between">
                              <span className="font-medium text-slate-800">{qc.category}</span>
                              <span className="font-mono text-slate-700 tabular-nums">
                                {qc.weightPct}%
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">{qc.focus}</div>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-2 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                          <span>Resume &amp; Practice Recommendations</span>
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-slate-700">
                          {companyMatrix.resumeAlignmentSuggestions.map((s, idx) => (
                            <li key={idx}>{s}</li>
                          ))}
                          {companyMatrix.codingRecommendations.map((s, idx) => (
                            <li key={`c-${idx}`}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Activity Submission Notes Modal */}
      {activeSubmitId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <form
            onSubmit={handleSubmitActivityNotes}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <h3 className="font-display text-base font-bold text-slate-900">
              Submit Roadmap Activity Summary
            </h3>
            <textarea
              required
              minLength={5}
              rows={4}
              value={submissionNotes}
              onChange={(e) => setSubmissionNotes(e.target.value)}
              placeholder="Summarize what you solved, key trade-offs, or benchmark results..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveSubmitId(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={roadmapBusy}
                className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                {roadmapBusy ? 'Saving...' : 'Mark Complete & Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assessment Dispute Modal */}
      {disputeExplId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <form
            onSubmit={handleFileDispute}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <h3 className="font-display text-base font-bold text-slate-900">
              Request Assessment Review
            </h3>
            <p className="text-xs text-slate-600">
              Explain why an automated score missed factual evidence in your response or resume. A mentor or coordinator will inspect your submission.
            </p>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                Reason for Dispute (min 8 chars)
              </label>
              <textarea
                required
                minLength={8}
                rows={3}
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="e.g., My answer explicitly covered indexing B-trees and query latency reduction."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                Requested Correction (optional)
              </label>
              <input
                type="text"
                value={disputeCorrection}
                onChange={(e) => setDisputeCorrection(e.target.value)}
                placeholder="e.g., Re-evaluate SQL optimization rubric criteria"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisputeExplId(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={disputeBusy}
                className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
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
