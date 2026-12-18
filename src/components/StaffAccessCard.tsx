import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';

interface StaffStatus {
  staffConfigured: boolean;
  firstRunClaimAvailable: boolean;
  passcodeRequired: boolean;
}

interface StaffAccessCardProps {
  title: string;
  isUnauthenticated: boolean;
  defaultRole?: 'mentor' | 'placement_officer' | 'institution_admin';
  onUnlocked: () => void;
  onRequestSignIn?: () => void;
}

export const StaffAccessCard: React.FC<StaffAccessCardProps> = ({
  title,
  isUnauthenticated,
  defaultRole = 'placement_officer',
  onUnlocked,
  onRequestSignIn,
}) => {
  const [status, setStatus] = useState<StaffStatus | null>(null);
  const [role, setRole] = useState<'mentor' | 'placement_officer' | 'institution_admin'>(defaultRole);
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<StaffStatus>('/auth/staff-status')
      .then((res) => setStatus(res))
      .catch(() => {});
  }, []);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/claim-staff', {
        method: 'POST',
        body: JSON.stringify({
          role,
          ...(status?.passcodeRequired ? { passcode } : {}),
        }),
      });
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify institutional role.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
      <div className="flex items-start gap-3">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-800 shrink-0">
          <Lock className="h-4 w-4" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            {isUnauthenticated
              ? 'This workspace is restricted to authorized Mentors, Placement Officers, and Institution Administrators. Sign in first to continue.'
              : 'Your current account holds a Candidate role. Staff capabilities require verifying a Mentor, Placement Officer, or Institution Admin role.'}
          </p>
        </div>
      </div>

      {isUnauthenticated ? (
        onRequestSignIn && (
          <button
            type="button"
            onClick={onRequestSignIn}
            className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Go to Sign In
          </button>
        )
      ) : status && (status.firstRunClaimAvailable || status.passcodeRequired) ? (
        <form onSubmit={handleClaim} className="space-y-3 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <ShieldCheck className="h-4 w-4 text-blue-700" />
            <span>
              {status.firstRunClaimAvailable
                ? 'First-Run Institutional Setup: Claim Initial Staff Access'
                : 'Enter Institutional Access Passcode'}
            </span>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Institutional Role
              </label>
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as 'mentor' | 'placement_officer' | 'institution_admin')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
              >
                <option value="mentor">Mentor / Coach</option>
                <option value="placement_officer">Placement Officer</option>
                <option value="institution_admin">Institution Administrator</option>
              </select>
            </div>

            {status.passcodeRequired && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Admin Claim Code
                </label>
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter institutional code"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Verifying Role...' : 'Verify & Unlock Staff Dashboard'}
          </button>
        </form>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          An institutional administrator is already active on this deployment. Ask your campus placement administrator for staff permissions.
        </div>
      )}
    </div>
  );
};
