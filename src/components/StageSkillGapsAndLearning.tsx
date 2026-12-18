import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';
import { apiFetch } from '../api';
import type { LessonItem, SkillGapItem, StageId } from '../types';

interface StageSkillGapsAndLearningProps {
  mode: 'S6' | 'S7';
  onJourneyRefresh: () => Promise<void>;
  onNavigateStage: (stage: StageId) => void;
}

const LEVEL_LABEL: Record<number, string> = {
  0: '0 · None',
  1: '1 · Aware',
  2: '2 · Working',
  3: '3 · Strong',
};

export const StageSkillGapsAndLearning: React.FC<StageSkillGapsAndLearningProps> = ({
  mode,
  onJourneyRefresh,
  onNavigateStage,
}) => {
  const [gaps, setGaps] = useState<SkillGapItem[]>([]);
  const [lessons, setLessons] = useState<LessonItem[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quizFeedback, setQuizFeedback] = useState<
    Record<string, { correct: boolean; explanation: string; masteryScore: number }>
  >({});

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const gapRes = await apiFetch<{ gaps: SkillGapItem[] }>('/gaps');
      setGaps(gapRes.gaps);
      const lessonRes = await apiFetch<{ lessons: LessonItem[] }>('/lessons');
      setLessons(lessonRes.lessons);
      if (!selectedLessonId && lessonRes.lessons.length > 0) {
        setSelectedLessonId(lessonRes.lessons[0].id);
      }
      await onJourneyRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load skill gaps.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleAnswerQuiz = async (quizId: string, selectedIndex: number) => {
    setError(null);
    try {
      const res = await apiFetch<{
        correct: boolean;
        correctIndex: number;
        explanation: string;
        masteryScore: number;
      }>(`/quizzes/${quizId}/attempt`, {
        method: 'POST',
        body: JSON.stringify({ selectedIndex }),
      });

      setQuizFeedback((prev) => ({
        ...prev,
        [quizId]: {
          correct: res.correct,
          explanation: res.explanation,
          masteryScore: res.masteryScore,
        },
      }));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    }
  };

  const totalGapScore = gaps.reduce((acc, g) => acc + g.gap_score, 0);
  const criticalCount = gaps.filter((g) => g.gap_score >= 4).length;
  const activeLesson = lessons.find((l) => l.id === selectedLessonId) ?? lessons[0] ?? null;

  if (loading && gaps.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 space-y-4">
        <div className="h-5 w-48 bg-slate-100 rounded" />
        <div className="h-32 w-full bg-slate-100 rounded" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="text-xs font-medium text-slate-500">
            {mode === 'S6'
              ? 'Stage S6 · Skill-Gap Analysis · Formula: gap = importance × (expected − current)'
              : 'Stage S7 · Learning Sprint · Recommended Micro-Lessons & Mastery Quizzes'}
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 mt-1">
            {mode === 'S6'
              ? 'Industry Skill-Gap Map'
              : 'Targeted Learning Sprint'}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Current skill levels combine baseline resume evidence, quiz mastery, and mock interview performance.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onNavigateStage('S6')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'S6' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              S6 · Gap Map
            </button>
            <button
              type="button"
              onClick={() => onNavigateStage('S7')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'S7' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              S7 · Learning Sprint
            </button>
          </div>
          <button
            type="button"
            onClick={() => onNavigateStage('S8')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
          >
            Proceed to Stage S8 Interview Setup
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Total Weighted Gap Score</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
            {totalGapScore} pts
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Lower is stronger; 0 means all role targets met</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Critical Priority Gaps</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-red-700 mt-1">
            {criticalCount} skills
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Gap score &ge; 4 flagged for immediate sprint</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Lessons Available</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-blue-700 mt-1">
            {lessons.length} modules
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Ordered by highest gap impact first</div>
        </div>
      </div>

      {mode === 'S6' ? (
        /* S6 Gap Map Table */
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Skill & Freshness</th>
                  <th className="px-4 py-3 font-semibold">Importance</th>
                  <th className="px-4 py-3 font-semibold">Current vs Expected</th>
                  <th className="px-4 py-3 font-semibold">Evidence Sources</th>
                  <th className="px-4 py-3 font-semibold text-right">Gap Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gaps.map((g) => {
                  const isCritical = g.gap_score >= 4;
                  const isClosed = g.gap_score === 0;
                  return (
                    <tr key={g.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-semibold text-slate-900">{g.skill_name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {g.category} · Trend: <span className="capitalize">{g.skill_status}</span> · Updated {g.freshness_date}
                        </div>
                        {g.signal_summary && (
                          <div className="text-[11px] text-slate-600 mt-1">
                            {g.signal_source}: {g.signal_summary}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono tabular-nums text-slate-800 align-top">
                        {g.importance} / 5
                      </td>
                      <td className="px-4 py-3.5 align-top space-y-1">
                        <div className="font-mono tabular-nums text-slate-800">
                          {LEVEL_LABEL[g.current_level]} &rarr; {LEVEL_LABEL[g.expected_level]}
                        </div>
                        <div className="h-1.5 w-32 rounded-xs bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full ${isClosed ? 'bg-emerald-600' : isCritical ? 'bg-red-600' : 'bg-amber-500'}`}
                            style={{ width: `${Math.min(100, Math.round((g.current_level / g.expected_level) * 100))}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-[11px] text-slate-600 space-y-0.5">
                        <div>Resume: {g.evidence.resumeEvidence ? 'Evidenced' : 'Missing'}</div>
                        <div>Quiz Mastery: {g.evidence.quizMastery}%</div>
                        <div>
                          Interview Turns: {g.evidence.interviewTurns}
                          {g.evidence.interviewAvg !== null ? ` (${g.evidence.interviewAvg}/10)` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top">
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                            isClosed ? 'text-emerald-700' : isCritical ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {isClosed ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : isCritical ? (
                            <AlertCircle className="h-3.5 w-3.5" />
                          ) : null}
                          {g.gap_score}
                        </span>
                        <div className="text-[10px] text-slate-500">
                          {isClosed ? 'Target Met' : isCritical ? 'Critical Gap' : 'Moderate'}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* S7 Learning Sprint Split */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            <div className="p-4 text-xs font-semibold text-slate-900">
              Recommended Skill Modules
            </div>
            {lessons.map((l) => {
              const active = activeLesson?.id === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setSelectedLessonId(l.id)}
                  className={`w-full p-4 text-left transition-colors ${
                    active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>{l.skill_name}</span>
                    <span className="font-mono tabular-nums">{l.mastery_score}% Mastery</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-1">{l.title}</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Gap Score: {l.gap_score} · {l.duration_min} min · {l.quizzes.length} quiz check(s)
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 space-y-6">
            {activeLesson ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div className="border-b border-slate-100 pb-4">
                  <div className="text-xs text-slate-500">
                    {activeLesson.skill_name} · Level: {activeLesson.level} · {activeLesson.duration_min} min
                  </div>
                  <h2 className="font-display text-xl font-bold text-slate-900 mt-1">
                    {activeLesson.title}
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">{activeLesson.summary}</p>
                </div>

                <div className="space-y-3 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {activeLesson.body}
                </div>

                <div className="border-t border-slate-200 pt-5 space-y-5">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-blue-700" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Diagnostic Mastery Check
                    </h3>
                  </div>

                  {activeLesson.quizzes.map((q, qIdx) => {
                    const fb = quizFeedback[q.id];
                    const last = q.lastAttempt;
                    return (
                      <div key={q.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-3">
                        <div className="text-xs font-semibold text-slate-900">
                          Q{qIdx + 1}. {q.question}
                        </div>
                        <div className="space-y-2">
                          {q.options.map((opt, optIdx) => {
                            const isSelected = last?.selectedIndex === optIdx;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() => handleAnswerQuiz(q.id, optIdx)}
                                className={`w-full rounded-lg border px-3.5 py-2.5 text-left text-xs transition-colors ${
                                  isSelected
                                    ? last?.correct
                                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-medium'
                                      : 'border-red-500 bg-red-50 text-red-950 font-medium'
                                    : 'border-slate-200 bg-white text-slate-800 hover:border-blue-600'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {(fb || last) && (
                          <div
                            className={`rounded-md p-3 text-xs ${
                              (fb?.correct ?? last?.correct)
                                ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                                : 'bg-amber-50 text-amber-900 border border-amber-200'
                            }`}
                          >
                            <div className="font-semibold">
                              {(fb?.correct ?? last?.correct) ? 'Correct' : 'Needs Review'}
                            </div>
                            <p className="mt-1">{fb?.explanation ?? q.explanation}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-xs text-slate-500">
                Select a module to begin your learning sprint.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
