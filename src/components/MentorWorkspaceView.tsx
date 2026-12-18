import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ClipboardCheck, Lock, MessageSquare, UserCheck } from 'lucide-react';
import { apiFetch } from '../api';
import type {
  MentorBriefResponse,
  MentorRosterStudent,
  MyMentorshipResponse,
} from '../types';
import { StaffAccessCard } from './StaffAccessCard';

interface MentorWorkspaceViewProps {
  userRole: string;
  onRequestSignIn: () => void;
  onRoleUpdated: () => void;
}

export const MentorWorkspaceView: React.FC<MentorWorkspaceViewProps> = ({
  userRole,
  onRequestSignIn,
  onRoleUpdated,
}) => {
  const isMentorOrStaff = ['mentor', 'placement_officer', 'institution_admin', 'super_admin'].includes(
    userRole
  );

  // Candidate view state
  const [candidateView, setCandidateView] = useState<MyMentorshipResponse | null>(null);

  // Mentor/staff view state
  const [students, setStudents] = useState<MentorRosterStudent[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [brief, setBrief] = useState<MentorBriefResponse | null>(null);
  const [disputeQueue, setDisputeQueue] = useState<Array<Record<string, unknown>>>([]);

  // Mentor profile form
  const [headline, setHeadline] = useState('');
  const [specialtiesText, setSpecialtiesText] = useState('');
  const [yearsExp, setYearsExp] = useState(5);
  const [bio, setBio] = useState('');
  const [profileSaved, setProfileSaved] = useState(false);

  // Schedule 1:1 session form
  const [sessionTopic, setSessionTopic] = useState('');
  const [sessionWhen, setSessionWhen] = useState('');
  const [sessionMins, setSessionMins] = useState(30);

  // Feedback form
  const [fbTargetType, setFbTargetType] = useState<'resume' | 'interview' | 'competency' | 'general'>('general');
  const [fbDecision, setFbDecision] = useState<'approved' | 'changes_requested' | 'noted' | 'overridden'>('noted');
  const [fbRating, setFbRating] = useState('');
  const [fbComment, setFbComment] = useState('');
  const [fbPrivate, setFbPrivate] = useState(false);
  const [fbTaskTitle, setFbTaskTitle] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMentorData = useCallback(async () => {
    setError(null);
    if (!isMentorOrStaff) {
      try {
        const res = await apiFetch<MyMentorshipResponse>('/mentor/my-feedback');
        setCandidateView(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load mentorship details.');
      }
      return;
    }

    try {
      const [rosterRes, profRes, dispRes] = await Promise.all([
        apiFetch<{ students: MentorRosterStudent[] }>('/mentor/students'),
        apiFetch<{
          profile: {
            headline: string;
            specialties: string[];
            yearsExperience: number;
            bio: string;
          };
        }>('/mentor/profile'),
        apiFetch<{ disputes: Array<Record<string, unknown>> }>('/intelligence/disputes/queue'),
      ]);
      setStudents(rosterRes.students);
      if (rosterRes.students.length > 0 && !selectedStudentId) {
        setSelectedStudentId(rosterRes.students[0].id);
      }
      setHeadline(profRes.profile.headline || '');
      setSpecialtiesText((profRes.profile.specialties || []).join(', '));
      setYearsExp(profRes.profile.yearsExperience || 0);
      setBio(profRes.profile.bio || '');
      setDisputeQueue(dispRes.disputes || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Mentor Workspace.');
    }
  }, [isMentorOrStaff, selectedStudentId]);

  useEffect(() => {
    void loadMentorData();
  }, [loadMentorData]);

  useEffect(() => {
    if (!isMentorOrStaff || !selectedStudentId) {
      setBrief(null);
      return;
    }
    apiFetch<MentorBriefResponse>(`/mentor/students/${encodeURIComponent(selectedStudentId)}/brief`)
      .then((res) => setBrief(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load student brief.'));
  }, [isMentorOrStaff, selectedStudentId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProfileSaved(false);
    try {
      await apiFetch('/mentor/profile', {
        method: 'PUT',
        body: JSON.stringify({
          headline,
          specialties: specialtiesText.split(',').map((s) => s.trim()).filter(Boolean),
          yearsExperience: yearsExp,
          availability: ['Weekdays 17:00-19:00'],
          bio,
        }),
      });
      setProfileSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update mentor profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiFetch('/mentor/sessions', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedStudentId,
          scheduledFor: sessionWhen,
          durationMins: sessionMins,
          topic: sessionTopic,
        }),
      });
      setSessionTopic('');
      setSessionWhen('');
      setNotice('1-on-1 coaching session scheduled and candidate notified.');
      const res = await apiFetch<MentorBriefResponse>(
        `/mentor/students/${encodeURIComponent(selectedStudentId)}/brief`
      );
      setBrief(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to schedule session.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    setBusy(true);
    setNotice(null);
    try {
      const numericRating = fbRating.trim() ? Number(fbRating) : undefined;
      await apiFetch('/mentor/feedback', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedStudentId,
          targetType: fbTargetType,
          rating: numericRating,
          decision: fbDecision,
          comment: fbComment,
          isPrivate: fbPrivate,
          assignedTaskTitle: fbTaskTitle.trim() || undefined,
        }),
      });
      setFbComment('');
      setFbRating('');
      setFbTaskTitle('');
      setNotice(
        fbPrivate
          ? 'Private mentor evaluation note recorded (hidden from candidate view).'
          : 'Mentor feedback saved and delivered to candidate.'
      );
      const res = await apiFetch<MentorBriefResponse>(
        `/mentor/students/${encodeURIComponent(selectedStudentId)}/brief`
      );
      setBrief(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit feedback.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveDispute = async (disputeId: string, status: 'reviewed' | 'corrected' | 'rejected') => {
    setBusy(true);
    try {
      await apiFetch(`/intelligence/disputes/${encodeURIComponent(disputeId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          reviewerNotes: `Mentor review marked "${status}" during cohort check.`,
        }),
      });
      const dispRes = await apiFetch<{ disputes: Array<Record<string, unknown>> }>(
        '/intelligence/disputes/queue'
      );
      setDisputeQueue(dispRes.disputes || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update dispute.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1220px] px-4 sm:px-6 py-8 space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <div className="text-[11px] font-mono uppercase tracking-wider text-blue-700">
          {isMentorOrStaff ? 'Mentor Coaching Workbench' : 'Candidate Mentorship'}
        </div>
        <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
          {isMentorOrStaff ? 'Student Coaching & Calibration' : 'My Mentor & Feedback'}
        </h1>
        <p className="mt-1 text-xs text-slate-600">
          {isMentorOrStaff
            ? 'Review student preparation briefs, calibrate competencies, assign roadmap tasks, and manage 1-on-1 coaching sessions.'
            : 'View your assigned mentor, upcoming coaching sessions, and public mentor feedback.'}
        </p>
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

      {!isMentorOrStaff ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <UserCheck className="h-4 w-4 text-blue-700" />
                <span>Assigned Mentor &amp; Upcoming Sessions</span>
              </div>
              {candidateView?.assignedMentors.length ? (
                <div className="space-y-2 text-xs">
                  {candidateView.assignedMentors.map((m) => (
                    <div key={m.id} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {m.headline || 'CareerMentor Advisor'} · {m.email}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  No mentor assigned yet. Accept an institutional invitation or ask your coordinator to assign a mentor.
                </div>
              )}

              {candidateView?.sessions.length ? (
                <div className="divide-y divide-slate-100 border-t border-slate-100 pt-3 text-xs">
                  {candidateView.sessions.map((s) => (
                    <div key={s.id} className="py-2">
                      <div className="font-semibold text-slate-900">{s.topic}</div>
                      <div className="text-[11px] text-slate-500">
                        With {s.mentor_name} · {s.scheduled_for} · {s.duration_mins} min · {s.status}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <MessageSquare className="h-4 w-4 text-emerald-700" />
                <span>Mentor Feedback History</span>
              </div>
              {candidateView?.feedback.length ? (
                <div className="divide-y divide-slate-100 text-xs">
                  {candidateView.feedback.map((fb) => (
                    <div key={fb.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-900">{fb.mentor_name}</span>
                        <span className="font-mono uppercase">
                          {fb.target_type} · {fb.decision.replace('_', ' ')}
                          {fb.rating !== null ? ` · ${fb.rating}%` : ''}
                        </span>
                      </div>
                      <p className="text-slate-700">{fb.comment}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">No mentor feedback recorded yet.</div>
              )}
            </div>
          </div>

          <StaffAccessCard
            title="Unlock Mentor / Faculty Coaching Workbench"
            isUnauthenticated={false}
            defaultRole="mentor"
            onUnlocked={onRoleUpdated}
            onRequestSignIn={onRequestSignIn}
          />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Sidebar: Roster + Profile */}
            <div className="lg:col-span-4 space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Cohort &amp; Assigned Students ({students.length})
                </h2>
                {students.length === 0 ? (
                  <div className="text-xs text-slate-500">No students visible in scope yet.</div>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {students.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSelectedStudentId(st.id)}
                        className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors text-xs ${
                          selectedStudentId === st.id ? 'bg-blue-50 text-blue-950' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-semibold">{st.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {st.target_role_name || 'No role'} · Resume {st.latest_resume_score ?? 0} · Interview{' '}
                          {st.best_interview_score ?? 0}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSaveProfile}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    My Mentor Profile
                  </h2>
                  {profileSaved && (
                    <span className="text-[11px] font-semibold text-emerald-700">Saved</span>
                  )}
                </div>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Headline (e.g., Staff Systems Engineer)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                />
                <input
                  type="text"
                  value={specialtiesText}
                  onChange={(e) => setSpecialtiesText(e.target.value)}
                  placeholder="Specialties (comma-separated)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                />
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={yearsExp}
                  onChange={(e) => setYearsExp(Number(e.target.value))}
                  placeholder="Years experience"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                />
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Short mentoring focus bio"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Save Mentor Profile
                </button>
              </form>
            </div>

            {/* Right Workspace: Selected Student Brief, Schedule, Feedback */}
            <div className="lg:col-span-8 space-y-6">
              {brief ? (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="font-display text-lg font-bold text-slate-900">
                          {brief.student.name}
                        </h2>
                        <div className="text-xs text-slate-500">
                          {brief.student.email} · {brief.profile?.target_role_name || 'Role unset'}{' '}
                          {brief.profile?.target_company_name
                            ? `at ${brief.profile.target_company_name}`
                            : ''}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-slate-700 tabular-nums">
                        Resume: {brief.latestResume?.score ?? '—'}/100 · Inconsistencies:{' '}
                        {brief.preparationBrief.inconsistenciesCount}
                      </span>
                    </div>

                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3.5 text-xs space-y-1.5">
                      <div className="font-semibold text-blue-950">Preparation Brief</div>
                      <div className="text-slate-700">
                        Priority Weakest Areas:{' '}
                        {brief.preparationBrief.topWeakestSkills.join(' · ') || 'None flagged'}
                      </div>
                      <ul className="list-disc pl-4 text-slate-600">
                        {brief.preparationBrief.suggestedAgenda.map((ag, i) => (
                          <li key={i}>{ag}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <form
                      onSubmit={handleScheduleSession}
                      className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs"
                    >
                      <div className="flex items-center gap-2 font-bold text-slate-900">
                        <Calendar className="h-4 w-4 text-blue-700" />
                        <span>Schedule 1-on-1 Session</span>
                      </div>
                      <input
                        type="text"
                        required
                        minLength={3}
                        value={sessionTopic}
                        onChange={(e) => setSessionTopic(e.target.value)}
                        placeholder="Topic (e.g., System Design Mock & Resume Audit)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          minLength={4}
                          value={sessionWhen}
                          onChange={(e) => setSessionWhen(e.target.value)}
                          placeholder="e.g., 2026-12-18 17:00"
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                        />
                        <input
                          type="number"
                          min={15}
                          max={120}
                          value={sessionMins}
                          onChange={(e) => setSessionMins(Number(e.target.value))}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full rounded-lg bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800"
                      >
                        Schedule Session
                      </button>
                    </form>

                    <form
                      onSubmit={handleSubmitFeedback}
                      className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs"
                    >
                      <div className="flex items-center gap-2 font-bold text-slate-900">
                        <ClipboardCheck className="h-4 w-4 text-emerald-700" />
                        <span>Submit Feedback / Calibration</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={fbTargetType}
                          onChange={(e) =>
                            setFbTargetType(
                              e.target.value as 'resume' | 'interview' | 'competency' | 'general'
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                        >
                          <option value="general">General</option>
                          <option value="resume">Resume</option>
                          <option value="interview">Interview</option>
                          <option value="competency">Competency</option>
                        </select>
                        <select
                          value={fbDecision}
                          onChange={(e) =>
                            setFbDecision(
                              e.target.value as 'approved' | 'changes_requested' | 'noted' | 'overridden'
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                        >
                          <option value="noted">Noted</option>
                          <option value="approved">Approved</option>
                          <option value="changes_requested">Changes Needed</option>
                          <option value="overridden">Calibrate Score</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={fbRating}
                          onChange={(e) => setFbRating(e.target.value)}
                          placeholder="Score %"
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                        />
                      </div>
                      <textarea
                        required
                        minLength={3}
                        rows={2}
                        value={fbComment}
                        onChange={(e) => setFbComment(e.target.value)}
                        placeholder="Actionable mentor guidance or rubric calibration notes..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                      />
                      <input
                        type="text"
                        value={fbTaskTitle}
                        onChange={(e) => setFbTaskTitle(e.target.value)}
                        placeholder="Optional: Assign task to candidate roadmap"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                      />
                      <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-600">
                        <input
                          type="checkbox"
                          checked={fbPrivate}
                          onChange={(e) => setFbPrivate(e.target.checked)}
                          className="h-3.5 w-3.5 accent-blue-700"
                        />
                        <Lock className="h-3 w-3 text-slate-400" />
                        <span>Private faculty note (strictly hidden from student)</span>
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white hover:bg-blue-800"
                      >
                        Record Mentor Feedback
                      </button>
                    </form>
                  </div>

                  {brief.feedbackHistory.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        Recent Feedback Log
                      </h3>
                      <div className="divide-y divide-slate-100 text-xs">
                        {brief.feedbackHistory.map((f) => (
                          <div key={f.id} className="py-2 flex items-start justify-between gap-3">
                            <div>
                              <span className="font-semibold text-slate-900">{f.mentor_name}</span>{' '}
                              <span className="text-slate-500 font-mono text-[11px]">
                                ({f.target_type} · {f.decision}
                                {f.is_private ? ' · PRIVATE' : ''})
                              </span>
                              <p className="text-slate-700 mt-0.5">{f.comment}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                  Select a student from the roster to inspect their preparation brief.
                </div>
              )}

              {/* Open Assessment Disputes Queue */}
              {disputeQueue.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Assessment Dispute Review Queue
                  </h2>
                  <div className="divide-y divide-slate-100 text-xs">
                    {disputeQueue.map((d) => {
                      const id = String(d.id);
                      const status = String(d.status);
                      return (
                        <div key={id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-900">
                              {String(d.candidate_name)} · {String(d.assessment_type)} ({String(d.score)}/{String(d.max_score)})
                            </div>
                            <div className="text-slate-600">{String(d.reason)}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              Status: {status}
                            </div>
                          </div>
                          {status === 'open' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleResolveDispute(id, 'corrected')}
                                className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve / Correct
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleResolveDispute(id, 'reviewed')}
                                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700"
                              >
                                Mark Reviewed
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
