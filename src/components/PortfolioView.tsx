import React, { useEffect, useState } from 'react';
import { Award, Code2, ExternalLink, GitBranch, Info, Printer } from 'lucide-react';
import { apiFetch } from '../api';
import type { PortfolioResponse } from '../types';

export const PortfolioView: React.FC = () => {
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<PortfolioResponse>('/portfolio')
      .then((res) => setData(res))
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Unable to load verified portfolio.')
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1080px] px-6 py-12 text-center text-xs text-slate-500">
        Assembling verified skill and coding evidence portfolio...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-[1080px] px-6 py-12">
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-xs text-red-800">
          {error || 'Portfolio unavailable.'}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1080px] px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-blue-700">
            Verified Evidence Portfolio
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
            {data.candidate.name}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            {data.candidate.degree ? `${data.candidate.degree} · ` : ''}
            {data.candidate.college ? `${data.candidate.college} · ` : ''}
            Target: {data.candidate.targetRole || 'Not configured'}{' '}
            {data.candidate.targetCompanyName ? `(${data.candidate.targetCompanyName})` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <Printer className="h-3.5 w-3.5 text-blue-700" />
          <span>Print / Save PDF</span>
        </button>
      </div>

      {/* GitHub Proof-of-Work & Mandatory Authorship Attribution Disclaimer */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <GitBranch className="h-4 w-4 text-blue-700" />
            <span>GitHub Repository Proof-of-Work</span>
          </div>
          {data.githubProofOfWork?.repoUrl && (
            <a
              href={data.githubProofOfWork.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
            >
              <span>{data.githubProofOfWork.repoName || data.githubProofOfWork.username}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {data.githubProofOfWork?.verified ? (
          <div className="text-xs text-slate-700 space-y-1">
            <div>
              Detected Languages:{' '}
              <span className="font-mono font-medium">
                {(data.githubProofOfWork.languages || []).join(', ') || 'Verified'}
              </span>
            </div>
            {(data.githubProofOfWork.matchedSkills || []).length > 0 && (
              <div>
                Matched Resume Competencies:{' '}
                <span className="font-semibold">
                  {(data.githubProofOfWork.matchedSkills || []).join(', ')}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            No public GitHub repository verified yet. Verify one inside Stage S2 or S3.
          </div>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          <Info className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
          <span>{data.githubAttributionDisclaimer}</span>
        </div>
      </div>

      {/* Demonstrated Technical Skills */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Award className="h-4 w-4 text-emerald-700" />
          <span>Verified Technical Competencies</span>
        </div>

        {data.verifiedSkills.length === 0 ? (
          <div className="text-xs text-slate-500">
            Complete Stage S7 mastery quizzes, coding sandbox exercises, or interview evaluations to verify technical skills.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.verifiedSkills.map((sk) => (
              <div
                key={sk.skill_id}
                className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{sk.skill_name}</span>
                  <span className="font-mono font-bold text-blue-700 tabular-nums">
                    {sk.verified_proficiency}%
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {sk.category} · Confidence: {sk.overall_confidence}
                </div>
                <div className="text-[11px] text-slate-600 font-mono">
                  {[
                    sk.quiz_score !== null ? `Quiz ${sk.quiz_score}%` : '',
                    sk.coding_score !== null ? `Coding ${sk.coding_score}%` : '',
                    sk.interview_score !== null ? `Interview ${sk.interview_score}%` : '',
                    sk.mentor_score !== null ? `Mentor ${sk.mentor_score}%` : '',
                    sk.github_verified ? 'GitHub repo' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Coding Sandbox Executions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <Code2 className="h-4 w-4 text-blue-700" />
          <span>Verified Coding Sandbox Evaluations</span>
        </div>
        {data.codingAchievements.length === 0 ? (
          <div className="text-xs text-slate-500">
            No server-executed coding evaluations recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {data.codingAchievements.map((ca) => (
              <div key={ca.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">{ca.challengeTitle}</span>
                  <span className="ml-2 font-mono text-[11px] uppercase text-slate-500">
                    {ca.language}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-700 tabular-nums">
                  {ca.passed_count}/{ca.total_count} passed (hidden {ca.hidden_passed}/{ca.hidden_total}) ·{' '}
                  {ca.time_complexity} / {ca.space_complexity}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Completed Milestones & Verified Resume Projects */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Completed Learning Milestones
          </h2>
          {data.completedMilestones.length === 0 ? (
            <div className="text-xs text-slate-500">No completed roadmap milestones yet.</div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.completedMilestones.map((m) => (
                <div key={m.id} className="py-2.5">
                  <div className="font-semibold text-slate-900">{m.title}</div>
                  <div className="text-[11px] text-slate-500 capitalize">
                    {m.activity_type} · {m.completed_at ? new Date(m.completed_at).toLocaleDateString() : 'Done'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Documented Projects &amp; Experience
          </h2>
          {data.resumeProjects.length === 0 ? (
            <div className="text-xs text-slate-500">Upload a resume in Stage S3 to populate projects.</div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.resumeProjects.map((p) => (
                <div key={p.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{p.title}</span>
                    <span className="font-mono text-[11px] text-slate-500">{p.date_range}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{p.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
