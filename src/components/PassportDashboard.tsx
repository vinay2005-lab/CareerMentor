import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Award,
  Ban,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  Globe,
  Image as ImageIcon,
  Layers,
  Lock,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../api';
import { PassportIdentityCard } from './PassportIdentityCard';

type PassportSection = 'identity' | 'skills' | 'projects' | 'assessments' | 'experience';
type PassportTab =
  | 'identity'
  | 'skills'
  | 'projects'
  | 'evidence'
  | 'progress'
  | 'downloads'
  | 'sharing';

const SECTION_LABELS: Array<{ id: PassportSection; label: string }> = [
  { id: 'identity', label: 'Identity & Bio' },
  { id: 'skills', label: 'Skills & Role Competencies' },
  { id: 'projects', label: 'Project Evidence' },
  { id: 'assessments', label: 'Assessment Records' },
  { id: 'experience', label: 'Experience & Education' },
];

interface RoleProfileItem {
  id: string;
  role_id: string;
  credential_id: string;
  role_title: string;
  specialization: string;
  is_primary: number;
  readiness_score: number | null;
  evidence_coverage_pct: number;
  confidence_band: 'high' | 'moderate' | 'low' | 'insufficient';
  status: 'active' | 'updated' | 'expired' | 'revoked';
  issued_at: string;
  last_assessed_at: string | null;
}

interface RoleFrameworkData {
  roleId: string;
  roleName: string;
  roleCategory: string;
  roleDescription: string;
  credentialId: string;
  credentialStatus: 'active' | 'updated' | 'expired' | 'revoked';
  readinessScore: number | null;
  evidenceCoveragePct: number;
  confidenceBand: 'high' | 'moderate' | 'low' | 'insufficient';
  lastAssessedAt: string | null;
  verifiedCount: number;
  assessedCount: number;
  evidenceSupportedCount: number;
  claimedOnlyCount: number;
  missingCount: number;
  expiredCount: number;
  totalRequiredCount: number;
  methodology: string;
  factors: Array<{ kind: 'positive' | 'limiting'; text: string }>;
  competencies: Array<{
    skillId: string;
    skillName: string;
    category: string;
    importance: number;
    expectedDepth: string;
    requiredScore: number;
    weightPct: number;
    demonstratedScore: number | null;
    claimedScore: number | null;
    status: 'missing' | 'claimed' | 'assessed' | 'evidence_supported' | 'independently_verified' | 'expired';
    evidenceSources: string[];
    assessmentCriteria: string;
    lastAssessedAt: string | null;
    isExpired: boolean;
  }>;
}

interface PassportData {
  passport: {
    id: string;
    handle: string;
    headline: string;
    target_role: string;
    specialization: string;
    photo_data_url: string;
    primary_role_id: string | null;
    credential_id: string;
    credential_status: 'active' | 'updated' | 'expired' | 'revoked';
    issued_at: string;
    expires_at: string | null;
    revoked_at: string | null;
    revocation_reason: string;
    version_no: number;
    bio: string;
    visibility: 'public' | 'private' | 'unlisted';
    profile_customized: number;
    sections_visible: PassportSection[];
    updated_at: string;
  };
  user: {
    name: string;
    email: string;
  };
  profileSummary: {
    degree: string;
    branch: string;
    gradYear: number | null;
    college: string;
    experienceLevel: string;
    targetCompanyName: string;
    targetJobTitle: string;
    targetRoleName: string;
    githubUsername: string;
    githubRepoUrl: string;
  } | null;
  roleProfiles: RoleProfileItem[];
  activeRoleId: string | null;
  activeRoleFramework: RoleFrameworkData | null;
  availableRoles: Array<{
    id: string;
    name: string;
    category: string;
    description: string;
    is_custom?: number;
  }>;
  skills: Array<{
    id: string;
    source_key: string | null;
    skill_name: string;
    category: string;
    status: 'claimed' | 'assessed' | 'evidence_supported' | 'independently_verified' | 'expired';
    confidence_score: number;
    evidence_method: string;
    verifier_source: string;
    evidence_summary: string;
    last_assessed_at: string | null;
  }>;
  evidence: Array<{
    id: string;
    source_key: string | null;
    assessment_type: string;
    title: string;
    score: number;
    max_score: number;
    status: string;
    rubric_json: string;
    evidence_artifacts_json: string;
    verifier_type: string;
    assessment_method: string;
    confidence_level: string;
    assessed_at: string | null;
    created_at: string;
  }>;
  projects: Array<{
    id: string;
    source_key: string | null;
    source_type: string;
    repo_url: string;
    title: string;
    description: string;
    commit_count: number;
    date_range: string;
    tech_stack_json: string;
    defence_status: string;
    verified_github: number;
  }>;
  resumeExperience: Array<{
    id: string;
    type: string;
    title: string;
    org_or_context: string;
    date_range: string;
    text: string;
    skills_json: string;
  }>;
  timeline: Array<{
    id: string;
    title: string;
    category: string;
    score: number;
    detail: string;
    occurred_at: string;
  }>;
  readiness: {
    overallReadiness: number | null;
    targetRoleName: string | null;
    resumeRoleFitScore: number | null;
    resumeVersionNo: number | null;
    resumeTruthfulnessConfirmed: boolean;
    latestInterviewScore: number | null;
    demonstratedTechnicalAvg: number | null;
    skillGapsTotal: number;
    skillGapsClosed: number;
  };
  attemptCounts: {
    completedInterviews: number;
    incompleteInterviews: number;
    codingExecutedRuns: number;
    codingErroredRuns: number;
    quizAttempts: number;
  };
  completionJourney: {
    completedCount: number;
    totalCount: number;
    pct: number;
    steps: Array<{
      id: string;
      title: string;
      description: string;
      completed: boolean;
      actionStage?: string;
    }>;
  };
  achievements: Array<{
    id: string;
    title: string;
    detail: string;
    earned: boolean;
    earnedAt: string | null;
    evidenceNote: string;
  }>;
  nextSteps: Array<{
    id: string;
    title: string;
    reason: string;
    impactLabel: string;
    targetArea: string;
  }>;
  milestones: Array<{
    id: string;
    title: string;
    detail: string;
    deltaLabel: string;
    occurredAt: string;
  }>;
  credentialVersions: Array<{
    id: string;
    credential_id: string;
    version_no: number;
    status: string;
    readiness_score: number | null;
    verified_skills_count: number;
    evidence_count: number;
    summary_note: string;
    snapshot_hash: string;
    issued_at: string;
  }>;
  accessLogs: Array<{
    id: string;
    credential_id: string;
    access_channel: string;
    viewer_org: string;
    outcome: string;
    accessed_at: string;
  }>;
  employerInvitations: Array<{
    id: string;
    employer_org: string;
    role_title: string;
    message: string;
    status: 'pending' | 'accepted' | 'declined';
    created_at: string;
  }>;
  shares: Array<{
    id: string;
    recipient_email: string;
    label?: string;
    token: string;
    expires_at: string | null;
    sections_visible_json: string;
    access_count: number;
    revoked_at: string | null;
    created_at: string;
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

function formatStatusLabel(status: string): string {
  switch (status) {
    case 'independently_verified':
      return 'Independently Verified';
    case 'evidence_supported':
      return 'Evidence Supported';
    case 'assessed':
      return 'Assessed';
    case 'expired':
      return 'Needs Re-verification';
    case 'missing':
      return 'Missing Evidence';
    default:
      return 'Resume Claim Only';
  }
}

async function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const size = 240;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function PassportDashboard() {
  const [data, setData] = useState<PassportData | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<PassportTab>('identity');

  // Interactive card presentation settings
  const [cardTheme, setCardTheme] = useState<'dark' | 'light'>('dark');
  const [cardSide, setCardSide] = useState<'front' | 'back' | 'both'>('front');
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Identity Form states
  const [headline, setHeadline] = useState('');
  const [targetRole, setTargetRole] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [bio, setBio] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private' | 'unlisted'>('public');
  const [publicSections, setPublicSections] = useState<PassportSection[]>([
    'identity',
    'skills',
    'projects',
    'assessments',
    'experience',
  ]);

  // Add secondary role credential
  const [showAddRole, setShowAddRole] = useState(false);
  const [newRoleId, setNewRoleId] = useState('');
  const [newRoleSpec, setNewRoleSpec] = useState('');
  const [newRolePrimary, setNewRolePrimary] = useState(false);

  // Revoke modal/inline state
  const [showRevokeBox, setShowRevokeBox] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');

  // Skill filter & manual claim form
  const [skillFilter, setSkillFilter] = useState<'all' | 'verified' | 'claimed'>('all');
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillCat, setNewSkillCat] = useState('technical');

  // Manual Project form
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjRepo, setNewProjRepo] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjStack, setNewProjStack] = useState('');

  // Share link form + newly issued one-time link
  const [recipientEmail, setRecipientEmail] = useState('');
  const [shareLabel, setShareLabel] = useState('');
  const [shareDays, setShareDays] = useState(7);
  const [shareSections, setShareSections] = useState<PassportSection[]>([
    'identity',
    'skills',
    'projects',
    'assessments',
    'experience',
  ]);
  const [freshShareUrl, setFreshShareUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const applyLoadedBundle = (json: PassportData) => {
    setData(json);
    setHeadline(json.passport.headline || '');
    setTargetRole(json.passport.target_role || '');
    setSpecialization(json.passport.specialization || '');
    setBio(json.passport.bio || '');
    setVisibility(json.passport.visibility || 'public');
    setPublicSections(
      json.passport.sections_visible?.length
        ? json.passport.sections_visible
        : ['identity', 'skills', 'projects', 'assessments', 'experience']
    );
    if (json.activeRoleId) {
      setSelectedRoleId(json.activeRoleId);
    }
  };

  const fetchPassport = async (roleIdOverride?: string) => {
    try {
      setLoading(true);
      setError('');
      const targetRid = roleIdOverride ?? selectedRoleId;
      const qs = targetRid ? `?roleId=${encodeURIComponent(targetRid)}` : '';
      const json = await apiFetch<PassportData>(`/passport${qs}`);
      applyLoadedBundle(json);
    } catch (err: any) {
      setError(err.message || 'Failed to load Passport');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPassport();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const activeRoleProfile = useMemo(() => {
    if (!data) return null;
    return (
      data.roleProfiles.find((rp) => rp.role_id === (selectedRoleId || data.activeRoleId)) ||
      data.roleProfiles.find((rp) => rp.is_primary === 1) ||
      data.roleProfiles[0] ||
      null
    );
  }, [data, selectedRoleId]);

  const activeCredentialId =
    activeRoleProfile?.credential_id || data?.passport.credential_id || '';

  const publicUrl = data ? `${window.location.origin}/passport/public/${data.passport.handle}` : '';
  const verifyUrl = activeCredentialId
    ? `${window.location.origin}/verify/${encodeURIComponent(activeCredentialId)}`
    : publicUrl;

  useEffect(() => {
    if (!verifyUrl) return;
    QRCode.toDataURL(verifyUrl, { width: 220, margin: 1, errorCorrectionLevel: 'M' })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [verifyUrl]);

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const handleSync = async (refreshProfile = false) => {
    try {
      setSyncing(true);
      setNotice(null);
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport/sync', {
        method: 'POST',
        body: JSON.stringify({ refreshProfile, roleId: selectedRoleId || undefined }),
      });
      applyLoadedBundle(json);
      setNotice({
        kind: 'success',
        text: refreshProfile
          ? 'Identity reset to Stage S2 profile and evidence synchronized.'
          : 'Skills, projects, and role assessments synchronized.',
      });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Sync failed.' });
    } finally {
      setSyncing(false);
    }
  };

  const handleSelectRoleView = (roleId: string) => {
    setSelectedRoleId(roleId);
    void fetchPassport(roleId);
  };

  const handleAddRoleCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleId) return;
    try {
      setNotice(null);
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport/roles', {
        method: 'POST',
        body: JSON.stringify({
          roleId: newRoleId,
          specialization: newRoleSpec.trim() || undefined,
          setPrimary: newRolePrimary,
        }),
      });
      applyLoadedBundle(json);
      setShowAddRole(false);
      setNewRoleId('');
      setNewRoleSpec('');
      setNewRolePrimary(false);
      setNotice({ kind: 'success', text: 'Role credential created without erasing your primary role.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Unable to add role credential.' });
    }
  };

  const handleSetPrimaryRole = async (roleProfileId: string) => {
    try {
      const json = await apiFetch<{ success: boolean } & PassportData>(
        `/passport/roles/${encodeURIComponent(roleProfileId)}/primary`,
        { method: 'PUT' }
      );
      applyLoadedBundle(json);
      setNotice({ kind: 'success', text: 'Primary Passport role credential updated.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to switch primary role.' });
    }
  };

  const handleRemoveSecondaryRole = async (roleProfileId: string) => {
    try {
      const json = await apiFetch<{ success: boolean } & PassportData>(
        `/passport/roles/${encodeURIComponent(roleProfileId)}`,
        { method: 'DELETE' }
      );
      applyLoadedBundle(json);
      setNotice({ kind: 'success', text: 'Secondary role credential removed.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Unable to remove role credential.' });
    }
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setNotice(null);
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport', {
        method: 'PUT',
        body: JSON.stringify({
          headline,
          target_role: targetRole,
          specialization,
          bio,
          visibility,
          sections_visible: publicSections,
        }),
      });
      applyLoadedBundle(json);
      setNotice({ kind: 'success', text: 'Passport identity and privacy settings saved.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to update Passport.' });
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const resized = await resizeImageToDataUrl(file);
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport', {
        method: 'PUT',
        body: JSON.stringify({ photo_data_url: resized }),
      });
      applyLoadedBundle(json);
      setNotice({ kind: 'success', text: 'Credential portrait updated.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to upload portrait.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleClearPhoto = async () => {
    try {
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport', {
        method: 'PUT',
        body: JSON.stringify({ photo_data_url: '' }),
      });
      applyLoadedBundle(json);
      setNotice({ kind: 'success', text: 'Portrait removed from credential.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to remove portrait.' });
    }
  };

  const handleRevokeCredential = async () => {
    try {
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport/revoke', {
        method: 'POST',
        body: JSON.stringify({ reason: revokeReason.trim() || 'Revoked by candidate' }),
      });
      applyLoadedBundle(json);
      setShowRevokeBox(false);
      setRevokeReason('');
      setNotice({
        kind: 'success',
        text: 'Credential revoked. Public verification links now show Revoked immediately.',
      });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Revocation failed.' });
    }
  };

  const handleReissueCredential = async () => {
    try {
      const json = await apiFetch<{ success: boolean } & PassportData>('/passport/reissue', {
        method: 'POST',
      });
      applyLoadedBundle(json);
      setNotice({ kind: 'success', text: 'Fresh Credential ID issued and activated.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Re-issuance failed.' });
    }
  };

  const handleDownloadBinary = async (
    endpoint: string,
    filename: string,
    label: string
  ) => {
    try {
      setDownloading(label);
      setNotice(null);
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api${endpoint}`, { credentials: 'include', headers });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice({ kind: 'success', text: `${label} downloaded.` });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Download failed.' });
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `careermentor-qr-${(activeCredentialId || 'credential').toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleAddSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim()) return;
    try {
      setNotice(null);
      await apiFetch('/passport/skills', {
        method: 'POST',
        body: JSON.stringify({
          skill_name: newSkillName.trim(),
          category: newSkillCat,
          confidence_score: 35,
        }),
      });
      setNewSkillName('');
      await fetchPassport();
      setNotice({
        kind: 'success',
        text: 'Manual skill added as Claimed Only. Complete a quiz or coding lab to verify it.',
      });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to add skill.' });
    }
  };

  const handleDeleteSkill = async (id: string) => {
    try {
      await apiFetch(`/passport/skills/${id}`, { method: 'DELETE' });
      await fetchPassport();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Unable to delete skill.' });
    }
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjTitle.trim()) return;
    try {
      await apiFetch('/passport/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: newProjTitle.trim(),
          repo_url: newProjRepo.trim(),
          description: newProjDesc.trim(),
          tech_stack: newProjStack
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setNewProjTitle('');
      setNewProjRepo('');
      setNewProjDesc('');
      setNewProjStack('');
      await fetchPassport();
      setNotice({ kind: 'success', text: 'Project evidence saved.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to add project.' });
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await apiFetch(`/passport/projects/${id}`, { method: 'DELETE' });
      await fetchPassport();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Unable to delete project.' });
    }
  };

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ success: boolean; token: string }>('/passport/share', {
        method: 'POST',
        body: JSON.stringify({
          recipient_email: recipientEmail.trim(),
          label: shareLabel.trim(),
          expires_in_days: Number(shareDays) || 7,
          sections_visible: shareSections,
        }),
      });
      const link = `${publicUrl}?token=${res.token}`;
      setFreshShareUrl(link);
      setRecipientEmail('');
      setShareLabel('');
      await fetchPassport();
      setNotice({
        kind: 'success',
        text: 'Scoped recruiter share link created. Copy it now—raw tokens are not displayed again.',
      });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to generate share link.' });
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    try {
      await apiFetch(`/passport/share/${shareId}/revoke`, { method: 'POST' });
      await fetchPassport();
      setNotice({ kind: 'success', text: 'Share link revoked.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Failed to revoke share link.' });
    }
  };

  const handleRespondInvite = async (invId: string, status: 'accepted' | 'declined') => {
    try {
      await apiFetch(`/passport/employer-invitations/${invId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      await fetchPassport();
      setNotice({ kind: 'success', text: `Interview invitation marked ${status}.` });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message || 'Unable to respond to invitation.' });
    }
  };

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center">
        <RefreshCw className="h-8 w-8 animate-spin text-blue-700" />
        <p className="mt-3 text-sm text-slate-600">Loading Verified Employability Passport 3.0...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
        <AlertCircle className="mx-auto h-7 w-7 text-red-700" />
        <h3 className="mt-2 font-display text-base font-bold text-slate-900">Unable to load Passport</h3>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => void fetchPassport()}
          className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  const {
    passport,
    user,
    roleProfiles,
    activeRoleFramework,
    availableRoles,
    skills,
    evidence,
    projects,
    resumeExperience,
    readiness,
    attemptCounts,
    completionJourney,
    achievements,
    nextSteps,
    milestones,
    credentialVersions,
    accessLogs,
    employerInvitations,
    shares,
  } = data;

  const verifiedSkillCount = skills.filter(
    (s) => s.status === 'independently_verified' || s.status === 'evidence_supported' || s.status === 'assessed'
  ).length;
  const claimedSkillCount = skills.filter((s) => s.status === 'claimed').length;

  const filteredSkills = skills.filter((s) => {
    if (skillFilter === 'verified') return s.status !== 'claimed';
    if (skillFilter === 'claimed') return s.status === 'claimed';
    return true;
  });

  const roleQs = activeRoleFramework?.roleId
    ? `roleId=${encodeURIComponent(activeRoleFramework.roleId)}`
    : '';

  return (
    <div className="mx-auto max-w-[1160px] space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-blue-700">
            CareerMentor Verified Employability Passport 3.0
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {user.name} · {activeRoleProfile?.role_title || passport.target_role}
          </h1>
          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
            Credential {activeCredentialId} · {passport.credential_status.toUpperCase()} · v{passport.version_no} · Handle: {passport.handle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSync(false)}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Synchronizing...' : 'Sync Evidence'}
          </button>
          <button
            type="button"
            onClick={() =>
              void handleDownloadBinary(
                `/passport/download/pdf${roleQs ? `?${roleQs}` : ''}`,
                `careermentor-passport-${activeCredentialId.toLowerCase()}.pdf`,
                'Passport PDF'
              )
            }
            disabled={downloading !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading === 'Passport PDF' ? 'Rendering PDF...' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={() => window.open(`/verify/${encodeURIComponent(activeCredentialId)}`, '_blank', 'noopener')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Public Verify Page
          </button>
        </div>
      </div>

      {/* Role Credential Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 pr-1">
            <Layers className="h-3.5 w-3.5 text-blue-700" /> Role Credentials:
          </span>
          {roleProfiles.map((rp) => {
            const active = (selectedRoleId || data.activeRoleId) === rp.role_id;
            return (
              <button
                key={rp.id}
                type="button"
                onClick={() => handleSelectRoleView(rp.role_id)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-blue-700 bg-blue-50 text-blue-900 font-semibold'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{rp.role_title}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">
                  {rp.readiness_score !== null ? `${Math.round(rp.readiness_score)}%` : '--'}
                </span>
                {rp.is_primary === 1 && (
                  <span className="font-mono text-[10px] uppercase text-emerald-700">Primary</span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowAddRole((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <Plus className="h-3.5 w-3.5" /> Add Role Credential
        </button>
      </div>

      {showAddRole && (
        <form
          onSubmit={handleAddRoleCredential}
          className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 grid grid-cols-1 gap-3 sm:grid-cols-4 items-end"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Target Career Role
            </label>
            <select
              required
              value={newRoleId}
              onChange={(e) => setNewRoleId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Select role framework...</option>
              {availableRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.category})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Specialization Track (No Employer Names)
            </label>
            <input
              value={newRoleSpec}
              onChange={(e) => setNewRoleSpec(e.target.value)}
              placeholder="e.g. Distributed Backend Systems"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 py-1.5">
            <input
              type="checkbox"
              checked={newRolePrimary}
              onChange={(e) => setNewRolePrimary(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Set as Primary Credential
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              Activate Role
            </button>
            <button
              type="button"
              onClick={() => setShowAddRole(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
            notice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-mono font-bold">
            ×
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            { id: 'identity', label: 'Identity & Readiness' },
            { id: 'skills', label: `Skills Intelligence (${skills.length})` },
            { id: 'projects', label: `Project Evidence (${projects.length})` },
            { id: 'evidence', label: `Assessment Evidence (${evidence.length})` },
            { id: 'progress', label: `Career Progress (${completionJourney.pct}%)` },
            { id: 'downloads', label: 'Download Passport' },
            { id: 'sharing', label: 'Privacy & Sharing' },
          ] as Array<{ id: PassportTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition ${
              activeTab === tab.id
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: IDENTITY & READINESS                                       */}
      {/* ================================================================= */}
      {activeTab === 'identity' && (
        <div className="space-y-6">
          {/* Interactive Front & Back Credential Card */}
          <PassportIdentityCard
            candidateName={user.name}
            roleTitle={activeRoleProfile?.role_title || passport.target_role}
            specialization={activeRoleProfile?.specialization || passport.specialization}
            headline={passport.headline}
            credentialId={activeCredentialId}
            credentialStatus={passport.credential_status}
            issuedAt={passport.issued_at || passport.updated_at}
            updatedAt={passport.updated_at}
            verifyUrl={verifyUrl}
            readinessScore={activeRoleFramework?.readinessScore ?? readiness.overallReadiness}
            evidenceCoveragePct={activeRoleFramework?.evidenceCoveragePct ?? 0}
            verifiedCount={verifiedSkillCount}
            projectsCount={projects.length}
            assessmentsCount={evidence.length}
            photoDataUrl={passport.photo_data_url}
            topCompetencies={(() => {
              const fwVerified = (activeRoleFramework?.competencies || [])
                .filter(
                  (c) =>
                    (c.status === 'independently_verified' ||
                      c.status === 'evidence_supported' ||
                      c.status === 'assessed') &&
                    c.demonstratedScore !== null
                )
                .map((c) => ({
                  skillName: c.skillName,
                  status: c.status,
                  demonstratedScore: c.demonstratedScore,
                }));
              const seen = new Set(fwVerified.map((x) => x.skillName.toLowerCase()));
              const extra = skills
                .filter(
                  (s) =>
                    (s.status === 'independently_verified' ||
                      s.status === 'evidence_supported' ||
                      s.status === 'assessed') &&
                    !seen.has(s.skill_name.toLowerCase())
                )
                .map((s) => ({
                  skillName: s.skill_name,
                  status: s.status,
                  demonstratedScore: Math.round(s.confidence_score),
                }));
              return [...fwVerified, ...extra].slice(0, 6);
            })()}
            projectsSummary={projects.slice(0, 3).map((p) =>
              `${p.title} · ${p.verified_github ? 'GitHub Checked' : 'Resume Build'}`
            )}
            assessmentSummary={evidence.slice(0, 3).map((e) =>
              `${e.title || e.assessment_type} · ${e.score}/${e.max_score || 100}`
            )}
            cardTheme={cardTheme}
            onChangeCardTheme={setCardTheme}
            side={cardSide}
            onChangeSide={setCardSide}
          />

          {/* Role Readiness Breakdown & Factors */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {activeRoleFramework?.roleName || passport.target_role} Readiness Intelligence
                  </h2>
                  <p className="text-xs text-slate-500">
                    Evidence-weighted attainment across verified assessments — claimed resume items excluded.
                  </p>
                </div>
                {activeRoleProfile && activeRoleProfile.is_primary === 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSetPrimaryRole(activeRoleProfile.id)}
                      className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      Make Primary
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveSecondaryRole(activeRoleProfile.id)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:text-red-700"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Role Readiness</div>
                  <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {activeRoleFramework?.readinessScore !== null && activeRoleFramework
                      ? `${activeRoleFramework.readinessScore}%`
                      : '--'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Coverage</div>
                  <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {activeRoleFramework ? `${activeRoleFramework.evidenceCoveragePct}%` : '--'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Confidence</div>
                  <div className="font-mono text-base font-bold uppercase text-blue-700">
                    {activeRoleFramework?.confidenceBand || 'insufficient'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Mock Interview</div>
                  <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {readiness.latestInterviewScore !== null ? `${readiness.latestInterviewScore}%` : '--'}
                  </div>
                </div>
              </div>

              {activeRoleFramework && (
                <div className="space-y-2.5 text-xs">
                  <p className="text-slate-600">{activeRoleFramework.methodology}</p>
                  <div className="space-y-1.5 pt-1">
                    {activeRoleFramework.factors.map((f, idx) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${
                          f.kind === 'positive'
                            ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                            : 'border-amber-200 bg-amber-50/50 text-amber-950'
                        }`}
                      >
                        {f.kind === 'positive' ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        )}
                        <span>{f.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Identity Editor + Portrait + Lifecycle */}
            <div className="lg:col-span-5 space-y-5">
              <form
                onSubmit={handleSaveIdentity}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5 text-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Candidate Identity Controls
                  </h3>
                  <button
                    type="button"
                    onClick={() => void handleSync(true)}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-700"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset to S2
                  </button>
                </div>

                {/* Portrait Upload */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div>
                    <div className="font-semibold text-slate-800">Credential Portrait (Optional)</div>
                    <div className="text-[11px] text-slate-500">
                      Displayed on your front card when Identity is visible.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-50">
                      <Upload className="h-3 w-3" /> Photo
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handlePhotoUpload} />
                    </label>
                    {passport.photo_data_url && (
                      <button
                        type="button"
                        onClick={() => void handleClearPhoto()}
                        className="text-[11px] text-red-700 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Role Title (No Employer Lock-In)</label>
                  <input
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value)}
                    placeholder="e.g. Software Engineer"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Specialization Track</label>
                  <input
                    value={specialization}
                    onChange={(e) => setSpecialization(e.target.value)}
                    placeholder="e.g. Distributed Backend Systems"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Professional Headline</label>
                  <input
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Professional Summary</label>
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800"
                >
                  Save Identity Updates
                </button>
              </form>

              {/* Credential Lifecycle & Versions */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Credential Lifecycle &amp; Versioning
                  </h3>
                  <span className="font-mono text-[11px] uppercase text-slate-500">
                    v{passport.version_no} · {passport.credential_status}
                  </span>
                </div>

                {passport.credential_status === 'revoked' ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                    <div className="font-semibold text-red-900">
                      Credential Revoked ({passport.revocation_reason})
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleReissueCredential()}
                      className="w-full rounded-lg bg-slate-900 py-1.5 font-semibold text-white hover:bg-slate-800"
                    >
                      Re-issue Fresh Credential ID
                    </button>
                  </div>
                ) : !showRevokeBox ? (
                  <button
                    type="button"
                    onClick={() => setShowRevokeBox(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/60 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" /> Revoke Active Credential
                  </button>
                ) : (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                    <input
                      value={revokeReason}
                      onChange={(e) => setRevokeReason(e.target.value)}
                      placeholder="Reason (e.g. Issuing updated role identity)"
                      className="w-full rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleRevokeCredential()}
                        className="flex-1 rounded-lg bg-red-700 py-1.5 font-semibold text-white"
                      >
                        Confirm Revoke
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowRevokeBox(false)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {credentialVersions.length > 0 && (
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border-t border-slate-100 pt-2">
                    {credentialVersions.slice(0, 5).map((cv) => (
                      <div key={cv.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 truncate">
                            v{cv.version_no} · {cv.summary_note}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {cv.credential_id} · {cv.status.toUpperCase()}
                          </div>
                        </div>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {new Date(cv.issued_at).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: SKILLS INTELLIGENCE                                        */}
      {/* ================================================================= */}
      {activeTab === 'skills' && (
        <div className="space-y-6">
          {/* Role Competency Framework Table */}
          {activeRoleFramework && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {activeRoleFramework.roleName} Competency Framework
                  </h2>
                  <p className="text-xs text-slate-500">
                    Weighted competencies required for this role · {activeRoleFramework.verifiedCount + activeRoleFramework.evidenceSupportedCount} evidence-backed of {activeRoleFramework.totalRequiredCount}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                  Coverage {activeRoleFramework.evidenceCoveragePct}%
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-6 py-3">Competency</th>
                      <th className="px-4 py-3">Weight / Depth</th>
                      <th className="px-4 py-3">Verification Tier</th>
                      <th className="px-4 py-3">Demonstrated</th>
                      <th className="px-4 py-3">Criteria</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeRoleFramework.competencies.map((comp) => (
                      <tr key={comp.skillId}>
                        <td className="px-6 py-3 font-semibold text-slate-900">{comp.skillName}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-600">
                          {comp.weightPct}% · {comp.expectedDepth}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {formatStatusLabel(comp.status)}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold tabular-nums text-slate-900">
                          {comp.demonstratedScore !== null ? `${comp.demonstratedScore}%` : '--'}
                          <span className="ml-1 font-normal text-slate-400">/ {comp.requiredScore}%</span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{comp.assessmentCriteria}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Synchronized Skills Ledger + Manual Claim Entry */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Synchronized Skills Ledger ({skills.length})
                </h2>
                <p className="text-xs text-slate-500">
                  {verifiedSkillCount} assessed/verified · {claimedSkillCount} self-claimed only
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                {(
                  [
                    { id: 'all', label: `All (${skills.length})` },
                    { id: 'verified', label: `Verified (${verifiedSkillCount})` },
                    { id: 'claimed', label: `Claimed (${claimedSkillCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSkillFilter(f.id)}
                    className={`rounded-md px-3 py-1 font-medium ${
                      skillFilter === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-6 py-3">Skill</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Score</th>
                    <th className="px-4 py-3">Provenance</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredSkills.map((sk) => (
                    <tr key={sk.id}>
                      <td className="px-6 py-3">
                        <span className="font-semibold text-slate-900">{sk.skill_name}</span>
                        <span className="ml-2 text-slate-500 capitalize">{sk.category}</span>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {formatStatusLabel(sk.status)}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold tabular-nums text-slate-900">
                        {Math.round(sk.confidence_score)}%
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div className="font-medium text-slate-800">{sk.verifier_source}</div>
                        <div className="text-[11px] text-slate-500">{sk.evidence_summary}</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {!sk.source_key && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteSkill(sk.id)}
                            aria-label={`Remove ${sk.skill_name}`}
                            className="text-slate-400 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5 inline" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form
              onSubmit={handleAddSkill}
              className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4 text-xs"
            >
              <input
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                placeholder="Add self-claimed skill (e.g. Kubernetes)..."
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-1.5"
              />
              <select
                value={newSkillCat}
                onChange={(e) => setNewSkillCat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="technical">Technical</option>
                <option value="framework">Framework</option>
                <option value="domain">Domain</option>
                <option value="tool">Tool</option>
                <option value="communication">Communication</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" /> Add Claimed Skill
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: PROJECT EVIDENCE                                           */}
      {/* ================================================================= */}
      {activeTab === 'projects' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {projects.map((p) => {
              const stack = safeJsonArray(p.tech_stack_json);
              const link = safeHref(p.repo_url);
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-bold text-slate-900">{p.title}</h3>
                        <p className="font-mono text-[11px] text-slate-500">
                          {p.date_range || 'Date unlisted'} · Defence:{' '}
                          <span className="font-semibold text-slate-800 uppercase">{p.defence_status}</span>
                        </p>
                      </div>
                      {!p.source_key && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteProject(p.id)}
                          aria-label={`Remove ${p.title}`}
                          className="text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">{p.description || 'No description provided.'}</p>
                    {stack.length > 0 && (
                      <div className="font-mono text-[11px] text-slate-500">
                        Stack: {stack.join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                    <span>
                      {p.verified_github
                        ? `GitHub Verified · ${p.commit_count} commits sampled`
                        : 'Resume Project Evidence (Commit count unverified)'}
                    </span>
                    {link && (
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-blue-700 hover:underline"
                      >
                        <GitBranch className="h-3.5 w-3.5" /> Repo <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleAddProject}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs"
          >
            <h3 className="font-display text-sm font-bold text-slate-900">
              Add Manual Project Evidence
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                required
                value={newProjTitle}
                onChange={(e) => setNewProjTitle(e.target.value)}
                placeholder="Project title"
                className="rounded-lg border border-slate-300 px-3 py-1.5"
              />
              <input
                value={newProjRepo}
                onChange={(e) => setNewProjRepo(e.target.value)}
                placeholder="https://github.com/username/repo (optional)"
                className="rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
            <input
              value={newProjStack}
              onChange={(e) => setNewProjStack(e.target.value)}
              placeholder="Tech stack (comma-separated, e.g. TypeScript, PostgreSQL)"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
            <textarea
              rows={2}
              value={newProjDesc}
              onChange={(e) => setNewProjDesc(e.target.value)}
              placeholder="Architecture, your individual contribution, and measurable outcome..."
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> Add Project Record
            </button>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: ASSESSMENT EVIDENCE & EMPLOYER INVITATIONS                 */}
      {/* ================================================================= */}
      {activeTab === 'evidence' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Completed Interviews</div>
              <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
                {attemptCounts.completedInterviews}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Executed Coding Labs</div>
              <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
                {attemptCounts.codingExecutedRuns}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Quiz Attempts</div>
              <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
                {attemptCounts.quizAttempts}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Errored Runs Excluded</div>
              <div className="font-mono text-xl font-bold tabular-nums text-slate-500">
                {attemptCounts.codingErroredRuns}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4">
              <h2 className="font-display text-base font-bold text-slate-900">
                Verified Assessment Audit Record ({evidence.length})
              </h2>
            </div>
            {evidence.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">
                No completed assessments recorded yet. Complete Resume Scoring, Stage S7 Quizzes, Coding Labs, or Mock Interviews.
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {evidence.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {ev.title || ev.assessment_type.replace(/_/g, ' ')}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Method: {ev.assessment_method || ev.verifier_type} · Confidence:{' '}
                        <span className="font-semibold text-slate-700 uppercase">{ev.confidence_level}</span> ·{' '}
                        {new Date(ev.assessed_at || ev.created_at).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="font-mono text-lg font-bold text-blue-700 tabular-nums">
                      {ev.score}/{ev.max_score || 100}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Employer Invitations Inbox */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-slate-900">
              Employer Interview Invitations ({employerInvitations.length})
            </h3>
            {employerInvitations.length === 0 ? (
              <p className="text-slate-500">
                When recruiters inspect your Verified Passport and send an interview invite, it appears here for your approval.
              </p>
            ) : (
              <div className="space-y-2.5">
                {employerInvitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3.5"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900">
                        {inv.employer_org} · {inv.role_title}
                      </div>
                      <p className="text-slate-600">{inv.message}</p>
                      <div className="font-mono text-[10px] text-slate-500">
                        Status: {inv.status.toUpperCase()} · {new Date(inv.created_at).toLocaleDateString()}
                      </div>
                    </div>
                    {inv.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRespondInvite(inv.id, 'accepted')}
                          className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRespondInvite(inv.id, 'declined')}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: CAREER PROGRESS (JOURNEY, ACHIEVEMENTS, NEXT STEPS)        */}
      {/* ================================================================= */}
      {activeTab === 'progress' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Completion Journey */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Passport Completion Journey
                </h2>
                <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                  {completionJourney.completedCount}/{completionJourney.totalCount} ({completionJourney.pct}%)
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-blue-700 transition-all"
                  style={{ width: `${completionJourney.pct}%` }}
                />
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {completionJourney.steps.map((step) => (
                  <div key={step.id} className="flex items-start gap-3 py-2.5">
                    {step.completed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    ) : (
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div>
                      <div className={`font-semibold ${step.completed ? 'text-slate-900' : 'text-slate-600'}`}>
                        {step.title}
                      </div>
                      <div className="text-slate-500">{step.description}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Personalized Next Steps */}
            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-blue-700" />
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Personalized Next Steps
                  </h2>
                </div>
                {nextSteps.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    Your selected role framework has strong verified evidence coverage. Keep competencies fresh every 180 days.
                  </p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {nextSteps.map((ns) => (
                      <div key={ns.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{ns.title}</span>
                          <span className="font-mono text-[11px] font-semibold text-emerald-700">
                            {ns.impactLabel}
                          </span>
                        </div>
                        <p className="text-slate-600">{ns.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Milestones */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Verified Growth Milestones
                </h2>
                {milestones.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Milestones appear automatically as you pass quizzes, coding labs, and mock interviews.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {milestones.slice(0, 6).map((m) => (
                      <div key={m.id} className="py-2 flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900">{m.title}</div>
                          <div className="text-slate-500">{m.detail}</div>
                        </div>
                        <span className="font-mono text-[11px] font-bold text-emerald-700 shrink-0">
                          {m.deltaLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Evidence-Backed Achievements Grid */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Evidence-Backed Achievements
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              {achievements.map((ach) => (
                <div
                  key={ach.id}
                  className={`rounded-xl border p-4 space-y-1.5 ${
                    ach.earned
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : 'border-slate-200 bg-slate-50 opacity-80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Award className={`h-4 w-4 ${ach.earned ? 'text-emerald-700' : 'text-slate-400'}`} />
                    <span className="font-mono text-[10px] font-bold uppercase text-slate-600">
                      {ach.earned ? 'Earned' : 'Locked'}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-900">{ach.title}</div>
                  <div className="text-slate-600">{ach.detail}</div>
                  <div className="font-mono text-[10px] text-slate-500 pt-1">{ach.evidenceNote}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: CREDENTIAL DOWNLOAD CENTRE                                 */}
      {/* ================================================================= */}
      {activeTab === 'downloads' && (
        <div className="space-y-6">
          {/* Centre Intro & Live ID-1 Interactive Preview */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  ISO/IEC 7810 ID-1 Proportions (85.60 × 53.98 mm · 1.586:1)
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                  Credential Download Centre
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Preview your Front and Back Professional Identity Card, then export print-grade PNGs, the Front &amp; Back ID-1 Card PDF, or your Detailed Employability Passport PDF.
                </p>
              </div>
              {downloading && (
                <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Generating {downloading}...
                </div>
              )}
            </div>

            <PassportIdentityCard
              candidateName={user.name}
              roleTitle={activeRoleProfile?.role_title || passport.target_role}
              specialization={activeRoleProfile?.specialization || passport.specialization}
              headline={passport.headline}
              credentialId={activeCredentialId}
              credentialStatus={passport.credential_status}
              issuedAt={passport.issued_at || passport.updated_at}
              updatedAt={passport.updated_at}
              verifyUrl={verifyUrl}
              readinessScore={activeRoleFramework?.readinessScore ?? readiness.overallReadiness}
              evidenceCoveragePct={activeRoleFramework?.evidenceCoveragePct ?? 0}
              verifiedCount={verifiedSkillCount}
              projectsCount={projects.length}
              assessmentsCount={evidence.length}
              photoDataUrl={passport.photo_data_url}
              topCompetencies={(() => {
                const fwVerified = (activeRoleFramework?.competencies || [])
                  .filter(
                    (c) =>
                      (c.status === 'independently_verified' ||
                        c.status === 'evidence_supported' ||
                        c.status === 'assessed') &&
                      c.demonstratedScore !== null
                  )
                  .map((c) => ({
                    skillName: c.skillName,
                    status: c.status,
                    demonstratedScore: c.demonstratedScore,
                  }));
                const seen = new Set(fwVerified.map((x) => x.skillName.toLowerCase()));
                const extra = skills
                  .filter(
                    (s) =>
                      (s.status === 'independently_verified' ||
                        s.status === 'evidence_supported' ||
                        s.status === 'assessed') &&
                      !seen.has(s.skill_name.toLowerCase())
                  )
                  .map((s) => ({
                    skillName: s.skill_name,
                    status: s.status,
                    demonstratedScore: Math.round(s.confidence_score),
                  }));
                return [...fwVerified, ...extra].slice(0, 6);
              })()}
              projectsSummary={projects.slice(0, 3).map((p) =>
                `${p.title} · ${p.verified_github ? 'GitHub Checked' : 'Resume Build'}`
              )}
              assessmentSummary={evidence.slice(0, 3).map((e) =>
                `${e.title || e.assessment_type} · ${e.score}/${e.max_score || 100}`
              )}
              cardTheme={cardTheme}
              onChangeCardTheme={setCardTheme}
              side={cardSide}
              onChangeSide={setCardSide}
            />
          </div>

          {/* Primary 4 Required Credential Download Options */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
            {/* Option A: Identity Card Front PNG */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                    <ImageIcon className="h-4 w-4 text-emerald-700" />
                    Download Identity Card — Front PNG
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                    1586 × 1000 px
                  </span>
                </div>
                <p className="text-slate-600">
                  High-resolution print-ready Front card image in ID-1 proportions ({cardTheme === 'light' ? 'Editorial Light' : 'Navy Reserve'}) featuring photo, readiness score, status, Credential ID, and live verification QR.
                </p>
              </div>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() =>
                  void handleDownloadBinary(
                    `/passport/download/card.png?side=front&theme=${cardTheme}${roleQs ? `&${roleQs}` : ''}`,
                    `careermentor-identity-card-${activeCredentialId.toLowerCase()}-front.png`,
                    'Identity Card — Front PNG'
                  )
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading === 'Identity Card — Front PNG'
                  ? 'Rendering Front PNG...'
                  : 'Download Identity Card — Front PNG'}
              </button>
            </div>

            {/* Option B: Identity Card Back PNG */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                    <ImageIcon className="h-4 w-4 text-teal-700" />
                    Download Identity Card — Back PNG
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                    1586 × 1000 px
                  </span>
                </div>
                <p className="text-slate-600">
                  High-resolution Back card image in ID-1 proportions displaying verified competencies only, project &amp; assessment counts, QR verification instructions, full public verification URL, and legal disclaimer.
                </p>
              </div>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() =>
                  void handleDownloadBinary(
                    `/passport/download/card.png?side=back&theme=${cardTheme}${roleQs ? `&${roleQs}` : ''}`,
                    `careermentor-identity-card-${activeCredentialId.toLowerCase()}-back.png`,
                    'Identity Card — Back PNG'
                  )
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading === 'Identity Card — Back PNG'
                  ? 'Rendering Back PNG...'
                  : 'Download Identity Card — Back PNG'}
              </button>
            </div>

            {/* Option C: Complete Identity Card Front and Back PDF */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-blue-700" />
                    Download Complete Identity Card — Front and Back PDF
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                    2-Page ID-1 Vector PDF
                  </span>
                </div>
                <p className="text-slate-600">
                  Combined 2-page print-grade vector PDF (Page 1: Card Front, Page 2: Card Back) formatted at standard 85.60 × 53.98 mm (1.586:1) wallet-card proportions with scannable QR code.
                </p>
              </div>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() =>
                  void handleDownloadBinary(
                    `/passport/download/card.pdf?theme=${cardTheme}${roleQs ? `&${roleQs}` : ''}`,
                    `careermentor-identity-card-${activeCredentialId.toLowerCase()}.pdf`,
                    'Complete Identity Card — Front and Back PDF'
                  )
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading === 'Complete Identity Card — Front and Back PDF'
                  ? 'Generating Card PDF...'
                  : 'Download Complete Identity Card — Front and Back PDF'}
              </button>
            </div>

            {/* Option D: Detailed Employability Passport Multi-Page PDF */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                    <FileText className="h-4 w-4 text-slate-800" />
                    Download Detailed Employability Passport
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase text-slate-500">
                    Multi-Page A4 PDF
                  </span>
                </div>
                <p className="text-slate-600">
                  Full multi-page A4 assessment report featuring methodology, complete role competency framework, skill provenance breakdown, project proof, and audit-ready assessment transcript.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() =>
                    void handleDownloadBinary(
                      `/passport/download/pdf${roleQs ? `?${roleQs}&mode=detailed` : '?mode=detailed'}`,
                      `careermentor-detailed-passport-${activeCredentialId.toLowerCase()}.pdf`,
                      'Detailed Employability Passport PDF'
                    )
                  }
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 px-3 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {downloading === 'Detailed Employability Passport PDF'
                    ? 'Generating Detailed PDF...'
                    : 'Download Detailed Employability Passport'}
                </button>
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() =>
                    void handleDownloadBinary(
                      `/passport/download/pdf${roleQs ? `?${roleQs}&mode=official` : '?mode=official'}`,
                      `careermentor-passport-${activeCredentialId.toLowerCase()}.pdf`,
                      'Official Summary PDF'
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  Official PDF
                </button>
              </div>
            </div>
          </div>

          {/* Secondary Utility Actions */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <ImageIcon className="h-4 w-4 text-emerald-700" /> Combined Front &amp; Back PNG
              </div>
              <p className="text-slate-500">Single stacked PNG sheet containing both card faces at 1586px width.</p>
              <button
                type="button"
                disabled={downloading !== null}
                onClick={() =>
                  void handleDownloadBinary(
                    `/passport/download/card.png?side=both&theme=${cardTheme}${roleQs ? `&${roleQs}` : ''}`,
                    `careermentor-identity-card-${activeCredentialId.toLowerCase()}-both.png`,
                    'Combined Card PNG'
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                Download Combined PNG
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <QrCode className="h-4 w-4 text-slate-800" /> Standalone Verification QR PNG
              </div>
              <p className="text-slate-500">Scannable QR linking directly to {verifyUrl}</p>
              <button
                type="button"
                onClick={handleDownloadQrPng}
                disabled={!qrDataUrl}
                className="w-full rounded-lg border border-slate-300 bg-white py-2 font-semibold text-slate-800 hover:bg-slate-50"
              >
                Download QR PNG
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <Printer className="h-4 w-4 text-slate-800" /> Print Credential Sheet
              </div>
              <p className="text-slate-500">Clean browser print sheet omitting private navigation controls.</p>
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full rounded-lg border border-slate-300 bg-white py-2 font-semibold text-slate-800 hover:bg-slate-50"
              >
                Print Passport Sheet
              </button>
            </div>
          </div>

          {/* Printable / Preview Sheet */}
          <div
            id="passport-print-sheet"
            className="rounded-xl border border-slate-200 bg-white p-8 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="font-mono text-[10px] font-bold tracking-widest text-blue-700 uppercase">
                  CareerMentor Verified Employability Passport
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900 mt-1">{user.name}</h2>
                <div className="text-sm font-semibold text-slate-800">
                  {activeRoleProfile?.role_title || passport.target_role} · Specialization:{' '}
                  {activeRoleProfile?.specialization || passport.specialization}
                </div>
                <div className="font-mono text-[11px] text-slate-500 mt-1">
                  Credential ID: {activeCredentialId} · Status: {passport.credential_status.toUpperCase()} · Issued:{' '}
                  {new Date(passport.issued_at || passport.updated_at).toLocaleDateString()}
                </div>
              </div>
              {qrDataUrl && <img src={qrDataUrl} alt="Verify QR" className="h-24 w-24 border border-slate-200 p-1" />}
            </div>
            <p className="text-slate-700">{passport.bio}</p>
            <div className="grid grid-cols-3 gap-3 border-y border-slate-200 py-3 font-mono tabular-nums">
              <div>
                Role Readiness:{' '}
                <strong>
                  {activeRoleFramework?.readinessScore !== null && activeRoleFramework
                    ? `${activeRoleFramework.readinessScore}%`
                    : '--'}
                </strong>
              </div>
              <div>
                Evidence Coverage: <strong>{activeRoleFramework?.evidenceCoveragePct ?? 0}%</strong>
              </div>
              <div>
                Assessments Completed: <strong>{evidence.length}</strong>
              </div>
            </div>
            {resumeExperience.length > 0 && (
              <div className="space-y-1">
                <div className="font-bold uppercase text-slate-600">Experience &amp; Education</div>
                {resumeExperience.slice(0, 4).map((ex) => (
                  <div key={ex.id}>
                    <strong>{ex.title}</strong> {ex.org_or_context ? `— ${ex.org_or_context}` : ''} ({ex.date_range})
                  </div>
                ))}
              </div>
            )}
            <div className="text-[10px] text-slate-500 pt-2 border-t border-slate-100">
              Issued by CareerMentor based on candidate assessments &amp; proof-of-work. Not a government ID, academic degree, or accredited license. Verify live at {verifyUrl}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 7: PRIVACY, SHARING & ACCESS LOGS                             */}
      {/* ================================================================= */}
      {activeTab === 'sharing' && (
        <div className="space-y-6 text-xs">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Visibility & Section Controls */}
            <form
              onSubmit={handleSaveIdentity}
              className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Visibility &amp; Section Privacy
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'public', label: 'Public', desc: 'Open via QR / handle' },
                    { id: 'unlisted', label: 'Unlisted', desc: 'Token required' },
                    { id: 'private', label: 'Private', desc: 'Blocked unless tokenized' },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVisibility(v.id)}
                    className={`rounded-lg border p-3 text-left transition ${
                      visibility === v.id
                        ? 'border-blue-700 bg-blue-50 text-blue-950'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="font-bold">{v.label}</div>
                    <div className="text-[11px] opacity-80">{v.desc}</div>
                  </button>
                ))}
              </div>

              <div className="space-y-2 pt-2">
                <div className="font-semibold text-slate-800">Sections Visible on Public / QR Views</div>
                {SECTION_LABELS.map((sec) => {
                  const checked = publicSections.includes(sec.id);
                  return (
                    <label
                      key={sec.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 cursor-pointer"
                    >
                      <span className="font-medium text-slate-800">{sec.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setPublicSections((prev) =>
                            prev.includes(sec.id) ? prev.filter((x) => x !== sec.id) : [...prev, sec.id]
                          )
                        }
                        className="h-4 w-4 rounded border-slate-300"
                      />
                    </label>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800"
                >
                  Apply Privacy Settings
                </button>
                <button
                  type="button"
                  onClick={() => copyText(verifyUrl, 'verify')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-700"
                >
                  {copiedKey === 'verify' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy Verify URL
                </button>
              </div>
            </form>

            {/* Scoped Share Token Generator */}
            <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Issue Time-Limited Scoped Share Link
                </h2>
              </div>
              <form onSubmit={handleCreateShare} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={shareLabel}
                    onChange={(e) => setShareLabel(e.target.value)}
                    placeholder="Label (e.g. Q4 Engineering Hiring)"
                    className="rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="Recruiter email (optional)"
                    className="rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-600">Expires in:</span>
                  <select
                    value={shareDays}
                    onChange={(e) => setShareDays(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value={1}>24 hours</option>
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-3">
                  {SECTION_LABELS.map((sec) => (
                    <label key={sec.id} className="inline-flex items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={shareSections.includes(sec.id)}
                        onChange={() =>
                          setShareSections((prev) =>
                            prev.includes(sec.id) ? prev.filter((x) => x !== sec.id) : [...prev, sec.id]
                          )
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                      <span>{sec.label}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-blue-700 py-2 font-semibold text-white hover:bg-blue-800"
                >
                  Generate Scoped Token Link
                </button>
              </form>

              {freshShareUrl && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 space-y-1.5">
                  <div className="font-semibold text-emerald-900">
                    One-Time Share Link Created
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] truncate text-emerald-800">{freshShareUrl}</span>
                    <button
                      type="button"
                      onClick={() => copyText(freshShareUrl, 'fresh')}
                      className="rounded bg-emerald-700 px-2.5 py-1 font-semibold text-white shrink-0"
                    >
                      {copiedKey === 'fresh' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2 border-t border-slate-100 pt-3 max-h-48 overflow-y-auto">
                {shares.map((sh) => (
                  <div
                    key={sh.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {sh.label || sh.recipient_email || 'Scoped Recruiter Link'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {sh.token} · Views: {sh.access_count} ·{' '}
                        {sh.revoked_at ? 'REVOKED' : sh.expires_at ? `Exp ${new Date(sh.expires_at).toLocaleDateString()}` : 'Active'}
                      </div>
                    </div>
                    {!sh.revoked_at && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeShare(sh.id)}
                        className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Ban className="h-3 w-3" /> Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Live Access Log */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-slate-700" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  Recruiter &amp; QR Verification Audit Log ({accessLogs.length})
                </h3>
              </div>
              <span className="text-slate-500">Private PII &amp; viewer IPs masked</span>
            </div>
            {accessLogs.length === 0 ? (
              <p className="p-6 text-slate-500">No verification accesses recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-6 py-2.5">Channel</th>
                      <th className="px-4 py-2.5">Credential ID</th>
                      <th className="px-4 py-2.5">Organization</th>
                      <th className="px-4 py-2.5">Outcome</th>
                      <th className="px-4 py-2.5">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {accessLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-6 py-2.5 font-mono">{log.access_channel}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{log.credential_id || '--'}</td>
                        <td className="px-4 py-2.5 text-slate-700">{log.viewer_org || 'Anonymous Verifier'}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{log.outcome}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums">
                          {new Date(log.accessed_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
