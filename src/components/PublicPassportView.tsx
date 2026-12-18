import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Briefcase,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  GraduationCap,
  Lock,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { PassportIdentityCard } from './PassportIdentityCard';

interface RoleCompetencyEntry {
  skillId: string;
  skillName: string;
  category: string;
  importance: number;
  expectedDepth: string;
  status: string;
  demonstratedScore: number | null;
  sources: string[];
  evidenceSummary: string;
}

interface RoleFrameworkReadiness {
  roleId: string;
  roleName: string;
  roleCategory: string;
  credentialId: string;
  credentialStatus: string;
  readinessScore: number | null;
  evidenceCoveragePct: number;
  confidenceBand: 'high' | 'moderate' | 'building';
  totalRequired: number;
  assessedCount: number;
  evidenceSupportedCount: number;
  verifiedCount: number;
  claimedOnlyCount: number;
  missingCount: number;
  competencies: RoleCompetencyEntry[];
}

interface RoleProfileSummary {
  id: string;
  role_id: string;
  credential_id: string;
  role_title: string;
  specialization: string;
  is_primary: number;
  readiness_score: number | null;
  evidence_coverage_pct: number;
  confidence_band: string;
  status: string;
  issued_at: string;
}

interface PublicPassportPayload {
  passport: {
    handle: string;
    headline: string;
    target_role: string;
    specialization?: string;
    bio: string;
    photo_data_url?: string;
    credential_id?: string;
    master_credential_id?: string;
    credential_status?: 'active' | 'updated' | 'expired' | 'revoked';
    version_no?: number;
    issued_at?: string;
    expires_at?: string | null;
    updated_at: string;
  };
  issuer?: {
    name: string;
    disclaimer: string;
  };
  user: {
    name: string;
  };
  profileSummary: {
    degree: string;
    branch: string;
    gradYear: number | null;
    college: string;
    experienceLevel: string;
    targetRoleName: string;
    githubRepoUrl: string;
  } | null;
  roleProfiles?: RoleProfileSummary[];
  activeRoleFramework?: RoleFrameworkReadiness | null;
  readiness: {
    overallReadiness: number | null;
    resumeRoleFitScore: number | null;
    latestInterviewScore: number | null;
    demonstratedTechnicalAvg: number | null;
    skillGapsTotal: number;
    skillGapsClosed: number;
  };
  visibleSections: string[];
  verifiedAt?: string;
  verificationStandardsNotice: string;
  skills?: Array<{
    skill_name: string;
    category: string;
    status: 'claimed' | 'assessed' | 'evidence_supported' | 'independently_verified' | 'expired';
    confidence_score: number;
    evidence_method: string;
    verifier_source: string;
    evidence_summary: string;
    last_assessed_at: string | null;
  }>;
  projects?: Array<{
    repo_url: string;
    title: string;
    description: string;
    commit_count: number;
    date_range: string;
    tech_stack_json: string;
    defence_status: string;
    verified_github: number;
  }>;
  evidence?: Array<{
    assessment_type: string;
    title: string;
    score: number;
    max_score: number;
    status: string;
    rubric_json: string;
    verifier_type: string;
    assessment_method: string;
    confidence_level: string;
    assessed_at: string;
  }>;
  resumeExperience?: Array<{
    type: string;
    title: string;
    org_or_context: string;
    date_range: string;
    text: string;
    skills_json: string;
  }>;
}

function safeJsonArray(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function safeHref(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function StatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'independently_verified':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
          <ShieldCheck className="h-3 w-3" /> Independently Verified
        </span>
      );
    case 'evidence_supported':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-900">
          <CheckCircle2 className="h-3 w-3" /> Evidence Supported
        </span>
      );
    case 'assessed':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
          Assessed
        </span>
      );
    case 'expired':
      return (
        <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
          Needs Re-verification
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          Resume Claim Only
        </span>
      );
  }
}

export function PublicPassportView({
  mode = 'public',
  identifier,
  handle,
  token,
  onNavigateHome,
}: {
  mode?: 'public' | 'verify';
  identifier?: string;
  handle?: string;
  token?: string;
  onNavigateHome: () => void;
}) {
  const targetId = identifier || handle || '';
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [cardTheme, setCardTheme] = useState<'dark' | 'light'>('dark');
  const [data, setData] = useState<PublicPassportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status: number; code?: string; message: string; reason?: string } | null>(null);

  // Recruiter interview invitation state
  const [employerOrg, setEmployerOrg] = useState('');
  const [inviteRoleTitle, setInviteRoleTitle] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<string | null>(null);
  const [inviteErr, setInviteErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (selectedRoleId && mode === 'public') params.set('roleId', selectedRoleId);
    const qs = params.toString() ? `?${params.toString()}` : '';

    const endpoint =
      mode === 'verify'
        ? `/api/passport/verify/${encodeURIComponent(targetId)}${qs}`
        : `/api/passport/public/${encodeURIComponent(targetId)}${qs}`;

    fetch(endpoint)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw {
            status: res.status,
            code: json.code,
            reason: json.revocationReason,
            message: json.error || 'Unable to verify Passport credential.',
          };
        }
        return json as PublicPassportPayload;
      })
      .then((payload) => {
        if (active) {
          setData(payload);
          if (!inviteRoleTitle && payload.passport?.target_role) {
            setInviteRoleTitle(payload.passport.target_role);
          }
        }
      })
      .catch((err) => {
        if (active) {
          setError({
            status: typeof err?.status === 'number' ? err.status : 500,
            code: err?.code,
            reason: err?.reason,
            message: err?.message || 'Unable to verify Passport credential.',
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, targetId, token, selectedRoleId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col items-center justify-center gap-3 py-24">
        <RefreshCw className="h-8 w-8 animate-spin text-blue-700" />
        <p className="text-sm text-slate-600">
          {mode === 'verify'
            ? 'Verifying CareerMentor credential registry record...'
            : 'Loading Verified Employability Passport...'}
        </p>
      </div>
    );
  }

  if (error || !data) {
    const isRevoked = error?.code === 'revoked';
    const isExpired = error?.code === 'expired';
    return (
      <div className="mx-auto max-w-xl px-6 py-20">
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
          <div
            className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl ${
              isRevoked
                ? 'bg-red-50 text-red-700'
                : error?.status === 403
                ? 'bg-amber-50 text-amber-700'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {isRevoked ? (
              <ShieldAlert className="h-6 w-6" />
            ) : error?.status === 403 ? (
              <Lock className="h-6 w-6" />
            ) : (
              <AlertCircle className="h-6 w-6" />
            )}
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {isRevoked
              ? 'Credential Revoked'
              : isExpired
              ? 'Credential Expired'
              : error?.status === 403
              ? 'Credential Access Restricted'
              : 'Credential Not Found'}
          </h1>
          <p className="text-sm text-slate-600">
            {error?.message || 'This Passport credential could not be verified.'}
          </p>
          {isRevoked && error?.reason && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
              Holder note: {error.reason}
            </p>
          )}
          <div className="pt-2">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 transition"
            >
              <ArrowLeft className="h-4 w-4" /> Return to CareerMentor
            </button>
          </div>
        </div>
      </div>
    );
  }

  const {
    passport,
    issuer,
    user,
    profileSummary,
    roleProfiles = [],
    activeRoleFramework,
    readiness,
    skills,
    projects,
    evidence,
    resumeExperience,
  } = data;

  const credentialId = passport.credential_id || passport.handle;
  const credentialStatus = passport.credential_status || 'active';
  const verifyUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/verify/${encodeURIComponent(credentialId)}`
      : `/verify/${encodeURIComponent(credentialId)}`;

  const queryParams = new URLSearchParams();
  if (token) queryParams.set('token', token);
  if (selectedRoleId && mode === 'public') queryParams.set('roleId', selectedRoleId);
  const baseDownloadQs = queryParams.toString();

  const pdfHref =
    mode === 'verify'
      ? `/api/passport/verify/${encodeURIComponent(targetId)}/pdf${baseDownloadQs ? `?${baseDownloadQs}` : ''}`
      : `/api/passport/public/${encodeURIComponent(passport.handle)}/pdf${baseDownloadQs ? `?${baseDownloadQs}` : ''}`;

  const cardPdfParams = new URLSearchParams(queryParams);
  cardPdfParams.set('theme', cardTheme);
  const cardPdfHref =
    mode === 'verify'
      ? `/api/passport/verify/${encodeURIComponent(targetId)}/card.pdf?${cardPdfParams.toString()}`
      : `/api/passport/public/${encodeURIComponent(passport.handle)}/card.pdf?${cardPdfParams.toString()}`;

  const pngParams = new URLSearchParams(queryParams);
  pngParams.set('theme', cardTheme);
  pngParams.set('side', 'both');
  const pngHref =
    mode === 'verify'
      ? `/api/passport/verify/${encodeURIComponent(targetId)}/card.png?${pngParams.toString()}`
      : `/api/passport/public/${encodeURIComponent(passport.handle)}/card.png?${pngParams.toString()}`;

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteErr(null);
    setInviteResult(null);
    setInviting(true);
    try {
      const res = await fetch(`/api/passport/verify/${encodeURIComponent(credentialId)}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employerOrg: employerOrg.trim(),
          roleTitle: inviteRoleTitle.trim(),
          roleId: activeRoleFramework?.roleId,
          message: inviteMessage.trim(),
          token: token || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Failed to deliver interview invitation.');
      }
      setInviteResult(
        `Invitation sent to ${user.name}. The candidate can review and accept or decline inside their Passport inbox.`
      );
      setEmployerOrg('');
      setInviteMessage('');
    } catch (err) {
      setInviteErr(err instanceof Error ? err.message : 'Unable to send invitation.');
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      {/* Top Registry Navigation & Downloads */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> CareerMentor Registry
          </button>
          <span className="text-slate-300">|</span>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            ID: <strong className="text-slate-900">{credentialId}</strong>
            {typeof passport.version_no === 'number' ? ` · v${passport.version_no}` : ''}
            {` · Updated ${new Date(passport.updated_at).toLocaleDateString()}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={pdfHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition"
          >
            <FileText className="h-3.5 w-3.5 text-blue-700" />
            Verified PDF
          </a>
          <a
            href={cardPdfHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            Identity Card PDF
          </a>
          <a
            href={pngHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition"
          >
            <Download className="h-3.5 w-3.5 text-blue-700" />
            Card PNG
          </a>
        </div>
      </div>

      {/* Verification Status Strip */}
      <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-bold text-slate-900">
                CareerMentor Registry Verification: <span className="uppercase">{credentialStatus}</span>
              </div>
              <p className="text-xs text-slate-700">
                {issuer?.disclaimer ||
                  'Issued by CareerMentor based on candidate assessments and proof-of-work. Not a government ID, academic degree, or accredited license.'}
              </p>
            </div>
          </div>
          {data.verifiedAt && (
            <div className="font-mono text-[11px] text-slate-600 tabular-nums">
              Checked {new Date(data.verifiedAt).toLocaleString()}
            </div>
          )}
        </div>
      </section>

      {/* Optional Multi-Role Credential Switcher (when multiple role tracks are public) */}
      {roleProfiles.length > 1 && mode === 'public' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3">
          <div className="text-xs font-medium text-slate-700">
            Role-Scoped Views ({roleProfiles.length} active role tracks on this Passport)
          </div>
          <div className="flex flex-wrap gap-2">
            {roleProfiles.map((rp) => {
              const active =
                (selectedRoleId && rp.role_id === selectedRoleId) ||
                (!selectedRoleId && rp.is_primary === 1);
              return (
                <button
                  key={rp.id}
                  type="button"
                  onClick={() => setSelectedRoleId(rp.role_id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-blue-700 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {rp.role_title}
                  {rp.readiness_score !== null ? ` · ${rp.readiness_score}%` : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Credential Identity Card */}
      <PassportIdentityCard
        candidateName={user.name}
        roleTitle={passport.target_role}
        specialization={passport.specialization || profileSummary?.targetRoleName || 'Role Track'}
        headline={passport.headline}
        credentialId={credentialId}
        credentialStatus={credentialStatus}
        issuedAt={passport.issued_at || passport.updated_at}
        updatedAt={passport.updated_at}
        verifyUrl={verifyUrl}
        readinessScore={activeRoleFramework?.readinessScore ?? readiness.overallReadiness ?? null}
        evidenceCoveragePct={activeRoleFramework?.evidenceCoveragePct ?? 0}
        verifiedCount={(skills || []).filter((s) => s.status !== 'claimed' && s.status !== 'expired').length}
        projectsCount={(projects || []).length}
        assessmentsCount={(evidence || []).length}
        photoDataUrl={passport.photo_data_url}
        topCompetencies={(activeRoleFramework?.competencies || [])
          .filter(
            (c) =>
              (c.status === 'independently_verified' ||
                c.status === 'evidence_supported' ||
                c.status === 'assessed') &&
              c.demonstratedScore !== null
          )
          .slice(0, 6)
          .map((c) => ({
            skillName: c.skillName,
            status: c.status,
            demonstratedScore: c.demonstratedScore,
          }))}
        projectsSummary={(projects || []).slice(0, 3).map((p) => p.title)}
        assessmentSummary={(evidence || [])
          .slice(0, 3)
          .map((e) => `${e.title} · ${e.score}/${e.max_score || 100}`)}
        cardTheme={cardTheme}
        onChangeCardTheme={setCardTheme}
      />

      {/* Bio & Key Readiness Numbers */}
      {(passport.bio || profileSummary?.college) && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">Candidate Summary</h2>
            <div className="text-xs text-slate-500">
              {profileSummary?.college || ''}
              {profileSummary?.degree ? ` · ${profileSummary.degree}` : ''}
              {profileSummary?.branch ? ` (${profileSummary.branch})` : ''}
              {profileSummary?.gradYear ? ` · Class of ${profileSummary.gradYear}` : ''}
            </div>
          </div>
          {passport.bio && <p className="text-sm text-slate-700 leading-relaxed">{passport.bio}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
            <div>
              <div className="text-slate-500">Overall Readiness</div>
              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {readiness.overallReadiness !== null ? `${readiness.overallReadiness}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Role-Fit Score</div>
              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {readiness.resumeRoleFitScore !== null ? `${readiness.resumeRoleFitScore}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Interview Evaluation</div>
              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {readiness.latestInterviewScore !== null ? `${readiness.latestInterviewScore}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Demonstrated Tech Avg</div>
              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {readiness.demonstratedTechnicalAvg !== null
                  ? `${readiness.demonstratedTechnicalAvg}%`
                  : '—'}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Standards Notice */}
      <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
        {data.verificationStandardsNotice}
      </div>

      {/* Role Competency Matrix (when skills section visible) */}
      {activeRoleFramework && activeRoleFramework.competencies.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Role Competency Matrix · {activeRoleFramework.roleName}
              </h2>
              <p className="text-xs text-slate-500">
                Coverage {activeRoleFramework.evidenceCoveragePct}% · {activeRoleFramework.verifiedCount}{' '}
                verified · {activeRoleFramework.evidenceSupportedCount} evidence-supported ·{' '}
                {activeRoleFramework.assessedCount} assessed
              </p>
            </div>
            <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
              Readiness: {activeRoleFramework.readinessScore !== null ? `${activeRoleFramework.readinessScore}%` : '—'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-6 py-2.5">Competency</th>
                  <th className="px-4 py-2.5">Expected</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Score</th>
                  <th className="px-4 py-2.5">Evidence Sources</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeRoleFramework.competencies.map((c) => (
                  <tr key={c.skillId}>
                    <td className="px-6 py-2.5 font-semibold text-slate-900">{c.skillName}</td>
                    <td className="px-4 py-2.5 capitalize text-slate-600">{c.expectedDepth}</td>
                    <td className="px-4 py-2.5">
                      <StatusLabel status={c.status} />
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 tabular-nums">
                      {c.demonstratedScore !== null ? `${c.demonstratedScore}%` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {c.sources.length > 0 ? c.sources.join(', ') : c.evidenceSummary || 'Not yet evidenced'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Skills Section */}
      {skills && (
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-blue-700" />
              <h2 className="font-display text-lg font-bold text-slate-900">
                Skills Intelligence ({skills.length})
              </h2>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {skills.filter((s) => s.status !== 'claimed').length} assessed or verified
            </span>
          </div>
          {skills.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No skills published in this Passport.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Skill</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Confidence</th>
                    <th className="px-4 py-3">Provenance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {skills.map((s, idx) => (
                    <tr key={`${s.skill_name}-${idx}`}>
                      <td className="px-6 py-3 font-semibold text-slate-900">
                        {s.skill_name}
                        <span className="ml-2 text-xs font-normal capitalize text-slate-500">
                          {s.category}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel status={s.status} />
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-800 tabular-nums">
                        {s.confidence_score}%
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="font-medium text-slate-800">{s.verifier_source}</div>
                        {s.evidence_summary && (
                          <div className="mt-0.5 text-slate-500">{s.evidence_summary}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Projects Section */}
      {projects && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-blue-700" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              Project Evidence ({projects.length})
            </h2>
          </div>
          {projects.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              No projects published in this Passport.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {projects.map((p, idx) => {
                const tech = safeJsonArray(p.tech_stack_json);
                const link = safeHref(p.repo_url);
                return (
                  <div
                    key={`${p.title}-${idx}`}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-bold text-slate-900">{p.title}</h3>
                          {p.date_range && (
                            <p className="font-mono text-xs text-slate-500">{p.date_range}</p>
                          )}
                        </div>
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            p.defence_status === 'defended'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : p.defence_status === 'flagged'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {p.defence_status === 'untested' ? 'Not Yet Defended' : p.defence_status}
                        </span>
                      </div>
                      <p className="text-sm text-slate-600">{p.description || 'No description provided.'}</p>
                      {tech.length > 0 && (
                        <div className="text-xs font-mono text-slate-600">
                          Stack: {tech.join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                      <span>
                        {p.verified_github
                          ? `GitHub Verified · ${p.commit_count} commits sampled`
                          : 'Resume Project Evidence'}
                      </span>
                      {link && (
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-blue-700 hover:underline"
                        >
                          <GitBranch className="h-3.5 w-3.5" /> Repository <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Assessment Evidence Section */}
      {evidence && (
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-6 py-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-blue-700" />
              <h2 className="font-display text-lg font-bold text-slate-900">
                Completed Assessment Evidence ({evidence.length})
              </h2>
            </div>
          </div>
          {evidence.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No completed assessments published.</p>
          ) : (
            <div className="divide-y divide-slate-200">
              {evidence.map((ev, idx) => (
                <div
                  key={`${ev.title}-${idx}`}
                  className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {ev.title || ev.assessment_type.replace(/_/g, ' ')}
                    </div>
                    <div className="text-xs text-slate-500">
                      Method: {ev.assessment_method || ev.verifier_type.replace(/_/g, ' ')} · Confidence:{' '}
                      <span className="capitalize font-medium text-slate-700">{ev.confidence_level}</span> ·{' '}
                      {new Date(ev.assessed_at).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="font-mono text-lg font-bold text-blue-700 tabular-nums">
                    {ev.score}/{ev.max_score || 100}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Experience & Credentials Section */}
      {resumeExperience && resumeExperience.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-blue-700" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              Experience, Education &amp; Credentials
            </h2>
          </div>
          <div className="space-y-3">
            {resumeExperience.map((item, idx) => (
              <div key={`${item.title}-${idx}`} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="mr-2 font-mono text-[11px] uppercase text-slate-500">
                      {item.type} ·
                    </span>
                    <strong className="text-sm text-slate-900">{item.title}</strong>
                    {item.org_or_context && (
                      <span className="text-sm text-slate-600"> — {item.org_or_context}</span>
                    )}
                  </div>
                  {item.date_range && (
                    <span className="font-mono text-xs text-slate-500">{item.date_range}</span>
                  )}
                </div>
                {item.text && <p className="mt-2 text-xs text-slate-600">{item.text}</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recruiter / Employer Interview Invitation Box */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-blue-700" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Invite Candidate for Interview
            </h2>
            <p className="text-xs text-slate-500">
              Your invitation goes directly to the candidate&apos;s CareerMentor inbox. Candidate personal
              contact email and phone remain private until they accept.
            </p>
          </div>
        </div>

        {inviteResult && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
            {inviteResult}
          </div>
        )}
        {inviteErr && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
            {inviteErr}
          </div>
        )}

        <form onSubmit={handleSendInvite} className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Organization / Company</label>
            <input
              required
              minLength={2}
              value={employerOrg}
              onChange={(e) => setEmployerOrg(e.target.value)}
              placeholder="e.g., Acme Cloud Systems"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Role / Opening Title</label>
            <input
              required
              minLength={2}
              value={inviteRoleTitle}
              onChange={(e) => setInviteRoleTitle(e.target.value)}
              placeholder="e.g., Backend Software Engineer"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">Interview Invitation Message</label>
            <textarea
              required
              minLength={10}
              rows={3}
              value={inviteMessage}
              onChange={(e) => setInviteMessage(e.target.value)}
              placeholder="Share role scope, interview rounds, and proposed next steps..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={inviting}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition"
            >
              <Send className="h-3.5 w-3.5" />
              {inviting ? 'Sending Invitation...' : 'Send Verified Interview Invitation'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
