import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { CompanyType, RoleOption, UserProfile } from '../types';

interface StageProfileTargetProps {
  profile: UserProfile | null;
  preselectedRoleId?: string | null;
  onSaved: () => Promise<void>;
}

export const StageProfileTarget: React.FC<StageProfileTargetProps> = ({
  profile,
  preselectedRoleId,
  onSaved,
}) => {
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [degree, setDegree] = useState(profile?.degree ?? 'B.E.');
  const [branch, setBranch] = useState(profile?.branch ?? 'Computer Science Engineering');
  const [gradYear, setGradYear] = useState(profile?.grad_year ?? 2028);
  const [college, setCollege] = useState(profile?.college ?? '');
  const [experienceLevel, setExperienceLevel] = useState(
    profile?.experience_level ?? 'Final-Year Student'
  );
  const [targetRoleId, setTargetRoleId] = useState(
    profile?.target_role_id ?? preselectedRoleId ?? 'role_swe'
  );
  const [companyType, setCompanyType] = useState<CompanyType>(
    profile?.target_company_type ?? 'product'
  );
  const [targetCompanyName, setTargetCompanyName] = useState(
    profile?.target_company_name ?? ''
  );
  const [targetJobTitle, setTargetJobTitle] = useState(
    profile?.target_job_title ?? ''
  );
  const [targetJobDescription, setTargetJobDescription] = useState(
    profile?.target_job_description ?? ''
  );
  const [githubUsername, setGithubUsername] = useState(profile?.github_username ?? '');
  const [githubRepoUrl, setGithubRepoUrl] = useState(profile?.github_repo_url ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ roles: RoleOption[] }>('/roles')
      .then((res) => setRoles(res.roles))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (profile) {
      setDegree(profile.degree);
      setBranch(profile.branch);
      setGradYear(profile.grad_year);
      setCollege(profile.college);
      setExperienceLevel(profile.experience_level);
      setTargetRoleId(profile.target_role_id);
      setCompanyType(profile.target_company_type);
      setTargetCompanyName(profile.target_company_name ?? '');
      setTargetJobTitle(profile.target_job_title ?? '');
      setTargetJobDescription(profile.target_job_description ?? '');
      setGithubUsername(profile.github_username ?? '');
      setGithubRepoUrl(profile.github_repo_url ?? '');
    } else if (preselectedRoleId) {
      setTargetRoleId(preselectedRoleId);
    }
  }, [profile, preselectedRoleId]);

  const categories = ['All', ...Array.from(new Set(roles.map((r) => r.category)))];
  const filteredRoles =
    selectedCategory === 'All'
      ? roles
      : roles.filter((r) => r.category === selectedCategory);

  const selectedRoleObj = roles.find((r) => r.id === targetRoleId) ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!targetCompanyName.trim()) {
      setError('Please enter the company name you are targeting or applying to.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/profile', {
        method: 'PUT',
        body: JSON.stringify({
          degree,
          branch,
          grad_year: Number(gradYear),
          college,
          experience_level: experienceLevel,
          target_role_id: targetRoleId,
          target_company_type: companyType,
          target_company_name: targetCompanyName.trim(),
          target_job_title: (targetJobTitle.trim() || selectedRoleObj?.name || 'Software Engineer'),
          target_job_description: targetJobDescription.trim(),
          github_username: githubUsername.trim(),
          github_repo_url: githubRepoUrl.trim(),
        }),
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const companyNotes: Record<CompanyType, string> = {
    service: 'Service Firms: Weights R1 Screening (30%) and R4 Communication/HR (25%).',
    product: 'Product Firms: Weights R2 Resume Deep-Dive (35%) and R3 Design/Trade-offs (35%).',
    core: 'Core Engineering: Weights R2 Technical Domain Depth (35%) and R3 Hardware/System Case (30%).',
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setError(null);
    setInviteNotice(null);
    setInviteBusy(true);
    try {
      const res = await apiFetch<{ institution?: { name: string }; assignedRole: string }>(
        '/institutions/accept-invite',
        {
          method: 'POST',
          body: JSON.stringify({
            inviteCode: inviteCode.trim(),
            rollNumber: rollNumber.trim() || undefined,
          }),
        }
      );
      setInviteNotice(
        `Joined ${res.institution?.name || 'institution'} (${res.assignedRole}). Placement & mentor workflows are now linked.`
      );
      setInviteCode('');
      setRollNumber('');
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to redeem institution invite code.');
    } finally {
      setInviteBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <div className="text-xs font-medium text-slate-500">
          Stage S2 · Profile and Target · Exit Condition: Company, Job Title & Role Track Chosen
        </div>
        <h1 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 mt-1">
          Configure Academic Profile & Target Application
        </h1>
        <p className="text-sm text-slate-600 mt-1 max-w-3xl">
          Tell CareerMentor which company and exact role you are applying for, then pick the matching skill rubric from our {roles.length || 12} industry role tracks.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {inviteNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {inviteNotice}
        </div>
      )}

      {/* Optional Campus / Institution Cohort Invite Card */}
      <form
        onSubmit={handleAcceptInvite}
        className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3"
      >
        <div className="flex-1 min-w-[200px]">
          <div className="text-xs font-semibold text-slate-900">
            Have a Campus Placement Invite Code? (Optional)
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Redeem your university batch code to link with your mentor and cohort readiness analytics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="Invite Code (e.g., CM-9A1B2C3D)"
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
          />
          <input
            type="text"
            value={rollNumber}
            onChange={(e) => setRollNumber(e.target.value)}
            placeholder="Roll No. (optional)"
            className="w-32 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
          />
          <button
            type="submit"
            disabled={inviteBusy || !inviteCode.trim()}
            className="rounded-lg border border-slate-300 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {inviteBusy ? 'Joining...' : 'Join Cohort'}
          </button>
        </div>
      </form>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Academic Background + Company & Job Application Target */}
        <div className="lg:col-span-6 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              1. Target Company & Job Application
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prof-company" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Target Company Name
                </label>
                <input
                  id="prof-company"
                  type="text"
                  required
                  value={targetCompanyName}
                  onChange={(e) => setTargetCompanyName(e.target.value)}
                  placeholder="e.g., Google, Flipkart, Bosch, TCS"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prof-job-title" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Exact Job Title / Posting Name
                </label>
                <input
                  id="prof-job-title"
                  type="text"
                  required
                  value={targetJobTitle}
                  onChange={(e) => setTargetJobTitle(e.target.value)}
                  placeholder="e.g., Software Engineering Intern"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-jd" className="block text-xs font-medium text-slate-700 mb-1.5">
                Job Description / Key Requirements (Optional)
              </label>
              <textarea
                id="prof-jd"
                rows={3}
                value={targetJobDescription}
                onChange={(e) => setTargetJobDescription(e.target.value)}
                placeholder="Paste key responsibilities or tech stack requested by the company to tailor resume scoring & interview follow-ups..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="pt-1">
              <div className="text-xs font-medium text-slate-700 mb-2">
                Company Tier (Sets S9 Round Weights)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['service', 'product', 'core'] as CompanyType[]).map((ct) => (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => setCompanyType(ct)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                      companyType === ct
                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {ct} Firm
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-600">{companyNotes[companyType]}</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              2. Academic & Experience Details
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prof-degree" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Degree
                </label>
                <input
                  id="prof-degree"
                  type="text"
                  required
                  value={degree}
                  onChange={(e) => setDegree(e.target.value)}
                  placeholder="B.Tech / B.E. / MCA"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prof-branch" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Branch / Major
                </label>
                <input
                  id="prof-branch"
                  type="text"
                  required
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Computer Science / ECE"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prof-year" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Graduation Year
                </label>
                <input
                  id="prof-year"
                  type="number"
                  required
                  min={2018}
                  max={2032}
                  value={gradYear}
                  onChange={(e) => setGradYear(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prof-exp" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Experience Level
                </label>
                <select
                  id="prof-exp"
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  <option value="Pre-Final Year Student">Pre-Final Year Student</option>
                  <option value="Final-Year Student">Final-Year Student</option>
                  <option value="Fresh Graduate (0-1 yr)">Fresh Graduate (0–1 yr)</option>
                  <option value="Early Career (1-2 yrs)">Early Career (1–2 yrs)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="prof-college" className="block text-xs font-medium text-slate-700 mb-1.5">
                College / University
              </label>
              <input
                id="prof-college"
                type="text"
                required
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="Gopalan College of Engineering and Management"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100 pt-4">
              <div>
                <label htmlFor="prof-gh-user" className="block text-xs font-medium text-slate-700 mb-1.5">
                  GitHub Username (Optional PoW)
                </label>
                <input
                  id="prof-gh-user"
                  type="text"
                  value={githubUsername}
                  onChange={(e) => setGithubUsername(e.target.value)}
                  placeholder="e.g., vinaym-dev"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prof-gh-repo" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Featured Project Repo URL (Optional)
                </label>
                <input
                  id="prof-gh-repo"
                  type="url"
                  value={githubRepoUrl}
                  onChange={(e) => setGithubRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/project"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: 12 Job Roles Rubric Selector */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                3. Select Benchmark Role Track ({roles.length})
              </h2>
              {selectedRoleObj && (
                <span className="font-mono text-[11px] text-blue-700 font-semibold">
                  Selected: {selectedRoleObj.name}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selectedCategory === cat
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {filteredRoles.map((r) => {
                const selected = targetRoleId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setTargetRoleId(r.id);
                      if (!targetJobTitle.trim()) {
                        setTargetJobTitle(r.name);
                      }
                    }}
                    className={`w-full rounded-lg border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-700 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{r.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 shrink-0">
                        {r.category} · {r.skill_count} skills
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{r.description}</p>
                    {r.skills && r.skills.length > 0 && (
                      <div className="mt-2 font-mono text-[11px] text-slate-500">
                        Core skills: {r.skills.slice(0, 4).map((s) => s.name).join(' · ')}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
          >
            {saving ? 'Saving Profile...' : 'Save Target Application & Unlock Stage S3'}
          </button>
        </div>
      </form>
    </div>
  );
};
