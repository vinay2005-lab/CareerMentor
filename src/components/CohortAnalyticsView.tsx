import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Building2,
  Download,
  ExternalLink,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { ApiError, apiFetch, getAuthToken } from '../api';
import type {
  InstitutionCurrentResponse,
  InstitutionInvitationRow,
  InstitutionStudentRow,
  RoleOption,
  StageId,
} from '../types';
import { StaffAccessCard } from './StaffAccessCard';

interface CohortAnalyticsResponse {
  summary: {
    total_students: number;
    s5_passed_students: number;
    interviewed_students: number;
    completed_cycles: number;
    github_verified_students: number;
  };
  resumeBeforeAfter: {
    avgBeforeS5: number;
    avgAfterS5: number;
    candidateCount: number;
  };
  topMissingSkills: Array<{
    skill_name: string;
    avg_gap_score: number;
    total_gap_score: number;
    student_count: number;
  }>;
  cycleGapReduction: Array<{
    cycle_label: string;
    avg_gap_score: number;
    avg_interview_score: number | null;
    samples: number;
  }>;
  stageFunnel: Array<{ stage: StageId; completed_count: number }>;
  aiStats: {
    total_runs: number;
    avg_latency_ms: number | null;
    total_cost: number;
  };
  departmentComparison?: Array<{
    department_name: string;
    student_count: number;
    avg_resume_score: number | null;
    avg_interview_score: number | null;
  }>;
  readinessDistribution?: Array<{
    band: string;
    count: number;
  }>;
}

const STAGE_ORDER: StageId[] = [
  'S1',
  'S2',
  'S3',
  'S4',
  'S5',
  'S6',
  'S7',
  'S8',
  'S9',
  'S10',
  'S11',
  'S12',
];

interface CohortAnalyticsViewProps {
  onRequestSignIn?: () => void;
  onRoleUpdated?: () => void;
}

export const CohortAnalyticsView: React.FC<CohortAnalyticsViewProps> = ({
  onRequestSignIn,
  onRoleUpdated,
}) => {
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'analytics' | 'institution'>('analytics');
  const [data, setData] = useState<CohortAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [authStatusError, setAuthStatusError] = useState<401 | 403 | null>(null);

  // Institution Command Center state
  const [instData, setInstData] = useState<InstitutionCurrentResponse | null>(null);
  const [invitations, setInvitations] = useState<InstitutionInvitationRow[]>([]);
  const [students, setStudents] = useState<InstitutionStudentRow[]>([]);
  const [instName, setInstName] = useState('');
  const [instCity, setInstCity] = useState('');
  const [instDomain, setInstDomain] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [yearLabel, setYearLabel] = useState('2026-27');
  const [batchName, setBatchName] = useState('');
  const [batchDeptId, setBatchDeptId] = useState('');
  const [batchYearId, setBatchYearId] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'candidate' | 'mentor' | 'placement_officer'>('candidate');
  const [invDeptId, setInvDeptId] = useState('');
  const [invBatchId, setInvBatchId] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [filterBatchId, setFilterBatchId] = useState('');
  const [availableSkills, setAvailableSkills] = useState<Array<{ id: string; name: string; category: string }>>([]);
  const [customRoleName, setCustomRoleName] = useState('');
  const [customRoleCategory, setCustomRoleCategory] = useState('Institutional Track');
  const [customRoleDesc, setCustomRoleDesc] = useState('');
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    apiFetch<{ roles: RoleOption[] }>('/roles')
      .then((res) => setRoles(res.roles))
      .catch(() => {});
  }, []);

  const loadAnalytics = useCallback(async (roleId: string) => {
    setLoading(true);
    setError(null);
    setAuthStatusError(null);
    try {
      const qs = roleId && roleId !== 'all' ? `?roleId=${encodeURIComponent(roleId)}` : '';
      const res = await apiFetch<CohortAnalyticsResponse>(`/cohort/analytics${qs}`);
      setData(res);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthStatusError(err.status);
        setData(null);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load cohort analytics.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadInstitution = useCallback(async () => {
    try {
      const [cur, invRes, studRes, rolesRes] = await Promise.all([
        apiFetch<InstitutionCurrentResponse>('/institutions/current'),
        apiFetch<{ invitations: InstitutionInvitationRow[] }>('/institutions/invitations'),
        apiFetch<{ students: InstitutionStudentRow[] }>(
          `/institutions/students?q=${encodeURIComponent(searchQ)}&departmentId=${encodeURIComponent(filterDeptId)}&batchId=${encodeURIComponent(filterBatchId)}`
        ),
        apiFetch<{
          customRoles: Array<{ id: string; name: string; category: string; description: string }>;
          availableSkills: Array<{ id: string; name: string; category: string }>;
        }>('/institutions/roles'),
      ]);
      setInstData(cur);
      setInvitations(invRes.invitations);
      setStudents(studRes.students);
      setAvailableSkills(rolesRes.availableSkills || []);
    } catch {
      // ignore if user lacks permission yet
    }
  }, [searchQ, filterDeptId, filterBatchId]);

  useEffect(() => {
    void loadAnalytics(selectedRoleId);
  }, [selectedRoleId, loadAnalytics]);

  useEffect(() => {
    if (activeTab === 'institution' && !authStatusError) {
      void loadInstitution();
    }
  }, [activeTab, authStatusError, loadInstitution]);

  const handleExportCsv = async () => {
    setError(null);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/institutions/analytics/export', {
        credentials: 'include',
        headers,
      });
      if (!res.ok) throw new Error('Unable to export CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'careermentor-cohort-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  const handleCreateInstitution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instName.trim()) return;
    setBusyAction(true);
    setError(null);
    try {
      await apiFetch('/institutions', {
        method: 'POST',
        body: JSON.stringify({ name: instName.trim(), city: instCity.trim(), domain: instDomain.trim() }),
      });
      setNotice('Institution workspace provisioned and linked to your admin account.');
      setInstName('');
      await loadInstitution();
      onRoleUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create institution.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim() || !deptCode.trim()) return;
    setBusyAction(true);
    setError(null);
    try {
      await apiFetch('/institutions/departments', {
        method: 'POST',
        body: JSON.stringify({ name: deptName.trim(), code: deptCode.trim() }),
      });
      setDeptName('');
      setDeptCode('');
      await loadInstitution();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add department.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!yearLabel.trim()) return;
    setBusyAction(true);
    try {
      await apiFetch('/institutions/academic-years', {
        method: 'POST',
        body: JSON.stringify({ label: yearLabel.trim(), isActive: true }),
      });
      await loadInstitution();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add academic year.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchName.trim()) return;
    setBusyAction(true);
    try {
      await apiFetch('/institutions/batches', {
        method: 'POST',
        body: JSON.stringify({
          name: batchName.trim(),
          departmentId: batchDeptId || undefined,
          academicYearId: batchYearId || undefined,
        }),
      });
      setBatchName('');
      await loadInstitution();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create cohort batch.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invEmail.trim()) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await apiFetch<{ invitation: InstitutionInvitationRow }>('/institutions/invitations', {
        method: 'POST',
        body: JSON.stringify({
          email: invEmail.trim(),
          role: invRole,
          departmentId: invDeptId || undefined,
          batchId: invBatchId || undefined,
        }),
      });
      setNotice(`Issued invitation code ${res.invitation.invite_code} for ${res.invitation.email}.`);
      setInvEmail('');
      await loadInstitution();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invitation.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      await apiFetch(`/institutions/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadInstitution();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation.');
    }
  };

  const handleAssignMentor = async (studentId: string, mentorId: string) => {
    if (!mentorId) return;
    try {
      await apiFetch(`/institutions/enrollments/${encodeURIComponent(studentId)}/assign-mentor`, {
        method: 'POST',
        body: JSON.stringify({ mentorId }),
      });
      setNotice('Mentor assigned and notified.');
      await loadInstitution();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign mentor.');
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customRoleName.trim() || selectedSkillIds.length === 0) {
      setError('Enter a role title and select at least one required skill.');
      return;
    }
    setBusyAction(true);
    setError(null);
    try {
      await apiFetch('/institutions/roles', {
        method: 'POST',
        body: JSON.stringify({
          name: customRoleName.trim(),
          category: customRoleCategory.trim() || 'Institutional Track',
          description:
            customRoleDesc.trim() ||
            `Custom institutional readiness standard for ${customRoleName.trim()}.`,
          skills: selectedSkillIds.map((skillId, idx) => ({
            skillId,
            importance: Math.max(1, 5 - Math.floor(idx / 2)),
            expectedDepth: idx < 2 ? 'strong' : 'working',
          })),
        }),
      });
      setNotice(`Created custom institutional role "${customRoleName.trim()}".`);
      setCustomRoleName('');
      setCustomRoleDesc('');
      setSelectedSkillIds([]);
      await loadInstitution();
      onRoleUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create custom role.');
    } finally {
      setBusyAction(false);
    }
  };

  const resumeChartData = data
    ? [
        { stage: 'Initial Draft (Before S5)', avgScore: data.resumeBeforeAfter.avgBeforeS5 },
        { stage: 'Verified Resume (After S5)', avgScore: data.resumeBeforeAfter.avgAfterS5 },
      ]
    : [];

  const funnelMap = new Map((data?.stageFunnel ?? []).map((f) => [f.stage, f.completed_count]));

  const s5PassPct =
    data && data.summary.total_students > 0
      ? Math.round((data.summary.s5_passed_students / data.summary.total_students) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="text-xs font-medium text-slate-500">
            Placement Officer &amp; Institution Administration · Multi-Tenant Campus Readiness
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 mt-1">
            Cohort Readiness &amp; Institution Command Center
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Tenant-scoped placement analytics tracking S5 gate readiness, department comparisons, mock velocity, batch invitations, and mentor assignments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!authStatusError && (
            <>
              <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className={`rounded-md px-3 py-1.5 ${
                    activeTab === 'analytics'
                      ? 'bg-blue-700 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cohort Overview
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('institution')}
                  className={`rounded-md px-3 py-1.5 ${
                    activeTab === 'institution'
                      ? 'bg-blue-700 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Institution Setup
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleExportCsv()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5 text-blue-700" />
                Export CSV
              </button>
            </>
          )}

          {activeTab === 'analytics' && (
            <>
              <select
                aria-label="Filter cohort metrics by target role"
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
              >
                <option value="all">All Target Roles ({roles.length})</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.category})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void loadAnalytics(selectedRoleId)}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </>
          )}
        </div>
      </div>

      {authStatusError ? (
        <StaffAccessCard
          title="Placement Officer Access Required"
          isUnauthenticated={authStatusError === 401}
          onRequestSignIn={onRequestSignIn}
          onUnlocked={() => {
            onRoleUpdated?.();
            void loadAnalytics(selectedRoleId);
          }}
        />
      ) : (
        <>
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
        </>
      )}

      {activeTab === 'analytics' && data && (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Cohort Candidates</span>
                <Users className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.summary.total_students}
              </div>
              <div className="text-[11px] text-slate-500">
                {data.summary.interviewed_students} completed mock loops
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Stage S5 Pass Rate</span>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {s5PassPct}%
              </div>
              <div className="text-[11px] text-slate-500">
                {data.summary.s5_passed_students} verified resume baselines
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Mock Cycles Evaluated</span>
                <BarChart3 className="h-3.5 w-3.5 text-blue-700" />
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.summary.completed_cycles}
              </div>
              <div className="text-[11px] text-slate-500">
                Across {data.aiStats.total_runs} logged AI rubric runs
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>GitHub PoW Verified</span>
                <ShieldCheck className="h-3.5 w-3.5 text-blue-700" />
              </div>
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.summary.github_verified_students}
              </div>
              <div className="text-[11px] text-slate-500">
                Non-fork repos matching claimed stack
              </div>
            </div>
          </div>

          {/* Primary Recharts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Average Resume Score: Before vs. After Stage S5
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {data.resumeBeforeAfter.candidateCount} evaluated candidate resume tracks
                </p>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={resumeChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip
                      contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#cbd5e1' }}
                    />
                    <Bar dataKey="avgScore" name="Avg Role-Fit Score" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Top 5 Missing Skills Across Cohort
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Highest unresolved Skill Gap Index priorities weighted by industry importance.
                </p>
              </div>
              {data.topMissingSkills.length === 0 ? (
                <div className="h-60 flex items-center justify-center rounded-lg border border-slate-100 bg-slate-50 text-xs text-slate-500">
                  No unresolved skill gaps recorded yet for this role filter.
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.topMissingSkills}
                      layout="vertical"
                      margin={{ top: 6, right: 20, left: 20, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis
                        type="category"
                        dataKey="skill_name"
                        width={135}
                        tick={{ fontSize: 11, fill: '#334155' }}
                      />
                      <Tooltip
                        contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#cbd5e1' }}
                      />
                      <Bar dataKey="avg_gap_score" name="Avg Gap Severity" fill="#d97706" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Department Comparison & Readiness Band Distribution */}
          {(data.departmentComparison || data.readinessDistribution) && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Department Comparison (Resume &amp; Interview Averages)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Compares average role-fit and spoken interview scores across academic departments.
                  </p>
                </div>
                {(data.departmentComparison?.length ?? 0) === 0 ? (
                  <div className="h-56 flex items-center justify-center rounded-lg border border-slate-100 bg-slate-50 text-xs text-slate-500">
                    No department cohorts enrolled yet.
                  </div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.departmentComparison}
                        margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="department_name" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Bar dataKey="avg_resume_score" name="Avg Resume Score" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="avg_interview_score" name="Avg Interview Score" fill="#059669" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Candidate Readiness Distribution
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Live candidate distribution across placement-ready bands.
                  </p>
                </div>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.readinessDistribution ?? []}
                      margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="band" tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Candidates" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* Gap Reduction Per Mock Cycle & S1-S12 Funnel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Average Gap Reduction Per Interview Cycle
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tracks cohort unresolved skill-gap downward trajectory from Baseline through repeated S9 cycles.
                </p>
              </div>
              {data.cycleGapReduction.length === 0 ? (
                <div className="h-60 flex items-center justify-center rounded-lg border border-slate-100 bg-slate-50 text-xs text-slate-500">
                  Complete Stage S6 and S10 cycles to populate snapshot trend curves.
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={data.cycleGapReduction}
                      margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="cycle_label" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip
                        contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#cbd5e1' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="avg_gap_score"
                        name="Avg Unresolved Gap"
                        stroke="#059669"
                        fill="#d1fae5"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  12-Stage Progression Funnel
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Completed gate counts from Onboarding (S1) through Progress Loop (S12).
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {STAGE_ORDER.map((stage) => {
                  const cnt = funnelMap.get(stage) ?? 0;
                  return (
                    <div
                      key={stage}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-between"
                    >
                      <span className="font-mono text-xs font-semibold text-slate-700">{stage}</span>
                      <span className="font-mono text-xs font-bold tabular-nums text-blue-700">
                        {cnt}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Institution Command Center Tab */}
      {activeTab === 'institution' && !authStatusError && (
        <div className="space-y-6">
          {!instData?.institution ? (
            <form
              onSubmit={handleCreateInstitution}
              className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-w-xl"
            >
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Create Campus / Institution Tenant
                </h2>
              </div>
              <p className="text-xs text-slate-600">
                Set up your college or placement organization to organize departments, cohorts, mentor rosters, and invite codes.
              </p>
              <div className="space-y-3 text-xs">
                <input
                  required
                  value={instName}
                  onChange={(e) => setInstName(e.target.value)}
                  placeholder="Institution Name (e.g., Gopalan College of Engineering)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    value={instCity}
                    onChange={(e) => setInstCity(e.target.value)}
                    placeholder="City (e.g., Bengaluru)"
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <input
                    value={instDomain}
                    onChange={(e) => setInstDomain(e.target.value)}
                    placeholder="Email Domain (optional)"
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {busyAction ? 'Creating...' : 'Create Institution'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-mono text-[11px] uppercase text-blue-700 font-semibold">
                    Tenant Code: {instData.institution.code}
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    {instData.institution.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {instData.departments.length} departments · {instData.batches.length} batches ·{' '}
                    {instData.mentors.length} staff/mentors
                  </p>
                </div>
              </div>

              {/* Setup Grid: Departments, Academic Years, Batches */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
                <form onSubmit={handleAddDepartment} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="font-display text-sm font-bold text-slate-900">Departments</h3>
                  <div className="flex gap-2">
                    <input
                      required
                      value={deptName}
                      onChange={(e) => setDeptName(e.target.value)}
                      placeholder="Computer Science"
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      required
                      value={deptCode}
                      onChange={(e) => setDeptCode(e.target.value)}
                      placeholder="CSE"
                      className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="w-full rounded-lg border border-slate-300 bg-slate-900 py-1.5 font-semibold text-white hover:bg-slate-800"
                  >
                    Add Department
                  </button>
                  <div className="space-y-1 max-h-28 overflow-y-auto pt-1">
                    {instData.departments.map((d) => (
                      <div key={d.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1">
                        <span>{d.name}</span>
                        <span className="font-mono text-slate-500">{d.code}</span>
                      </div>
                    ))}
                  </div>
                </form>

                <form onSubmit={handleAddYear} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="font-display text-sm font-bold text-slate-900">Academic Years</h3>
                  <input
                    required
                    value={yearLabel}
                    onChange={(e) => setYearLabel(e.target.value)}
                    placeholder="2026-27"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="w-full rounded-lg border border-slate-300 bg-slate-900 py-1.5 font-semibold text-white hover:bg-slate-800"
                  >
                    Add Academic Year
                  </button>
                  <div className="space-y-1 max-h-28 overflow-y-auto pt-1">
                    {instData.academicYears.map((y) => (
                      <div key={y.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1 font-mono">
                        <span>{y.label}</span>
                        <span className="text-emerald-700">{y.is_active ? 'Active' : 'Archived'}</span>
                      </div>
                    ))}
                  </div>
                </form>

                <form onSubmit={handleAddBatch} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="font-display text-sm font-bold text-slate-900">Cohort Batches</h3>
                  <input
                    required
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    placeholder="Batch name (e.g., CSE Section A)"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={batchDeptId}
                      onChange={(e) => setBatchDeptId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2 py-1.5"
                    >
                      <option value="">Dept (optional)</option>
                      {instData.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code}
                        </option>
                      ))}
                    </select>
                    <select
                      value={batchYearId}
                      onChange={(e) => setBatchYearId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2 py-1.5"
                    >
                      <option value="">Year (optional)</option>
                      {instData.academicYears.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="w-full rounded-lg border border-slate-300 bg-slate-900 py-1.5 font-semibold text-white hover:bg-slate-800"
                  >
                    Create Batch
                  </button>
                  <div className="space-y-1 max-h-24 overflow-y-auto pt-1">
                    {instData.batches.map((b) => (
                      <div key={b.id} className="rounded bg-slate-50 px-2.5 py-1">
                        {b.name} {b.department_name ? `· ${b.department_name}` : ''}
                      </div>
                    ))}
                  </div>
                </form>
              </div>

              {/* Custom Institutional Role Frameworks */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Custom Institutional Passport Role Frameworks
                    </h3>
                    <p className="text-slate-500">
                      Define campus-specific hiring tracks and required competencies scoped strictly to{' '}
                      {instData.institution.name}.
                    </p>
                  </div>
                  <span className="font-mono text-slate-500">
                    {(instData.customRoles || []).length} custom track(s)
                  </span>
                </div>

                <form onSubmit={handleCreateCustomRole} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5 space-y-2.5">
                    <input
                      required
                      minLength={2}
                      value={customRoleName}
                      onChange={(e) => setCustomRoleName(e.target.value)}
                      placeholder="Role name (e.g., Embedded Systems Engineer)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                    />
                    <input
                      required
                      minLength={2}
                      value={customRoleCategory}
                      onChange={(e) => setCustomRoleCategory(e.target.value)}
                      placeholder="Category (e.g., Institutional Track)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                    />
                    <input
                      value={customRoleDesc}
                      onChange={(e) => setCustomRoleDesc(e.target.value)}
                      placeholder="Brief benchmark summary (min 10 chars, optional)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                    />
                    <button
                      type="submit"
                      disabled={busyAction || selectedSkillIds.length === 0}
                      className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Publish Institutional Role ({selectedSkillIds.length} skills)
                    </button>
                  </div>

                  <div className="lg:col-span-7 space-y-2">
                    <div className="font-medium text-slate-700">
                      Select Required Competencies (1–15):
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-2.5 bg-slate-50">
                      {availableSkills.map((sk) => {
                        const checked = selectedSkillIds.includes(sk.id);
                        return (
                          <label
                            key={sk.id}
                            className={`flex items-center gap-1.5 rounded px-2 py-1 cursor-pointer border ${
                              checked
                                ? 'border-blue-600 bg-blue-50 text-blue-900 font-semibold'
                                : 'border-transparent hover:bg-white text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedSkillIds((prev) =>
                                  prev.includes(sk.id)
                                    ? prev.filter((id) => id !== sk.id)
                                    : prev.length < 15
                                    ? [...prev, sk.id]
                                    : prev
                                )
                              }
                            />
                            <span className="truncate">{sk.name}</span>
                          </label>
                        );
                      })}
                    </div>

                    {(instData.customRoles || []).length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {(instData.customRoles || []).map((cr) => (
                          <span
                            key={cr.id}
                            className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800"
                          >
                            {cr.name} · {cr.category}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </form>
              </div>

              {/* Invitations & Student Directory */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
                <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <MailPlus className="h-4 w-4 text-blue-700" />
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Issue Cohort / Mentor Invite
                    </h3>
                  </div>
                  <form onSubmit={handleSendInvite} className="space-y-2.5">
                    <input
                      required
                      type="email"
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                      placeholder="student-or-mentor@college.edu"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={invRole}
                        onChange={(e) =>
                          setInvRole(e.target.value as 'candidate' | 'mentor' | 'placement_officer')
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1.5"
                      >
                        <option value="candidate">Candidate</option>
                        <option value="mentor">Mentor</option>
                        <option value="placement_officer">Placement Officer</option>
                      </select>
                      <select
                        value={invDeptId}
                        onChange={(e) => setInvDeptId(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1.5"
                      >
                        <option value="">Dept</option>
                        {instData.departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code}
                          </option>
                        ))}
                      </select>
                      <select
                        value={invBatchId}
                        onChange={(e) => setInvBatchId(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1.5"
                      >
                        <option value="">Batch</option>
                        {instData.batches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="w-full rounded-lg bg-blue-700 py-2 font-semibold text-white hover:bg-blue-800"
                    >
                      Generate Invite Code
                    </button>
                  </form>

                  <div className="space-y-2 max-h-56 overflow-y-auto pt-2 border-t border-slate-100">
                    {invitations.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{inv.email}</div>
                          <div className="font-mono text-[11px] text-slate-600">
                            {inv.invite_code} · {inv.role} · {inv.status}
                          </div>
                        </div>
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeInvite(inv.id)}
                            aria-label="Revoke invitation"
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Enrolled Student Directory ({students.length})
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <input
                        value={searchQ}
                        onChange={(e) => setSearchQ(e.target.value)}
                        placeholder="Search name/roll..."
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                      />
                      <select
                        value={filterDeptId}
                        onChange={(e) => setFilterDeptId(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">All Depts</option>
                        {instData.departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code}
                          </option>
                        ))}
                      </select>
                      <select
                        value={filterBatchId}
                        onChange={(e) => setFilterBatchId(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">All Batches</option>
                        {instData.batches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void loadInstitution()}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50"
                      >
                        Filter
                      </button>
                    </div>
                  </div>

                  {students.length === 0 ? (
                    <div className="py-8 text-center text-slate-500">
                      No candidates match the current institution filter.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Candidate</th>
                            <th className="py-2 pr-3 font-medium">Dept / Batch</th>
                            <th className="py-2 pr-3 font-medium">Scores</th>
                            <th className="py-2 pr-3 font-medium">Passport</th>
                            <th className="py-2 font-medium">Assign Mentor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {students.map((st) => (
                            <tr key={st.id}>
                              <td className="py-2.5 pr-3">
                                <div className="font-semibold text-slate-900">{st.name}</div>
                                <div className="text-[11px] text-slate-500">
                                  {st.roll_number || st.email}
                                </div>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-700">
                                {st.department_name || '—'} · {st.batch_name || '—'}
                              </td>
                              <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-800">
                                Res: {st.latest_resume_score ?? '--'} · Int: {st.best_interview_score ?? '--'}
                              </td>
                              <td className="py-2.5 pr-3">
                                {st.passport_credential_id || st.passport_handle ? (
                                  <a
                                    href={`/verify/${encodeURIComponent(
                                      st.passport_credential_id || st.passport_handle || ''
                                    )}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-blue-700 hover:underline"
                                  >
                                    Verify <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="text-[11px] text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-2.5">
                                <select
                                  aria-label={`Assign mentor for ${st.name}`}
                                  value={st.assigned_mentor_id ?? ''}
                                  onChange={(e) => void handleAssignMentor(st.id, e.target.value)}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                >
                                  <option value="">Select mentor...</option>
                                  {instData.mentors.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
