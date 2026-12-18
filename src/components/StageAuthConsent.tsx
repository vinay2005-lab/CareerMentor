import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import type { PublicRoute } from './PublicPlatformPages';

interface StageAuthConsentProps {
  preselectedRoleName?: string | null;
  onNavigatePublic: (path: PublicRoute) => void;
  onAuthenticated: () => Promise<void>;
}

export const StageAuthConsent: React.FC<StageAuthConsentProps> = ({
  preselectedRoleName,
  onNavigatePublic,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'signup' | 'login' | 'forgot' | 'reset'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [consentDataUse, setConsentDataUse] = useState(true);
  const [consentCamera, setConsentCamera] = useState(false);
  const [consentAudioStorage, setConsentAudioStorage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
        setMode('reset');
        return;
      }

      if (mode === 'reset') {
        const res = await apiFetch<{ ok: boolean; message: string }>('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword }),
        });
        setNotice(res.message);
        setPassword('');
        setResetToken('');
        setNewPassword('');
        setMode('login');
        return;
      }

      if (mode === 'signup') {
        const res = await apiFetch<{ token: string }>('/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            name,
            email,
            password,
            consents: {
              data_use: consentDataUse,
              camera: consentCamera,
              audio_storage: consentAudioStorage,
            },
          }),
        });
        setAuthToken(res.token);
      } else {
        const res = await apiFetch<{ token: string }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
      }
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1080px] px-6 py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigatePublic('/')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Platform Overview
        </button>
        <div className="flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => onNavigatePublic('/how-it-works')}
            className="text-slate-600 hover:text-slate-900 font-medium"
          >
            How the 12 Stages Work
          </button>
          <button
            type="button"
            onClick={() => onNavigatePublic('/roles')}
            className="text-blue-700 hover:text-blue-900 font-semibold"
          >
            Inspect 12 Job Roles
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Context Summary */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-blue-700">
              Stage S1 · Entry & Consent Gate
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Enter Your Gated Coaching Workspace
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your account stores your target company, target role, immutable resume drafts, skill gaps, and 5-round interview history across sessions.
            </p>
          </div>

          {preselectedRoleName && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-950">
              Selected track ready for Stage S2: <strong>{preselectedRoleName}</strong>
            </div>
          )}

          <div className="space-y-2.5 border-t border-slate-100 pt-4 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
              <span>Set specific target company & job title in Stage S2</span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
              <span>Audit PDF/DOCX or text resumes with instant 100-pt feedback</span>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
              <span>Browser-only camera framing & WPM speech cues (never uploaded or scored)</span>
            </div>
          </div>
        </div>

        {/* Right Auth & Consent Form */}
        <div
          id="auth-panel"
          className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 lg:p-8 space-y-6"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900">
                {mode === 'signup'
                  ? 'Create Coaching Account'
                  : mode === 'login'
                  ? 'Sign In to CareerMentor'
                  : mode === 'forgot'
                  ? 'Reset Account Password'
                  : 'Enter Reset Token'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {mode === 'signup'
                  ? 'Save privacy consents and unlock Stage S2 Profile & Target.'
                  : mode === 'login'
                  ? 'Resume your saved gated journey.'
                  : 'Recover access to your CareerMentor workspace.'}
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Sign up
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'login' || mode === 'forgot' || mode === 'reset'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Sign in
              </button>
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

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label htmlFor="cm-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Full Name
                </label>
                <input
                  id="cm-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Vinay M"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                />
              </div>
            )}

            {(mode === 'signup' || mode === 'login' || mode === 'forgot') && (
              <div>
                <label htmlFor="cm-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="cm-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="candidate@college.edu"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                />
              </div>
            )}

            {(mode === 'signup' || mode === 'login') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="cm-password" className="block text-xs font-medium text-slate-700">
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-[11px] font-medium text-blue-700 hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  id="cm-password"
                  type="password"
                  required
                  minLength={mode === 'signup' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'signup'
                      ? 'At least 8 chars including a letter & number'
                      : 'Enter your password'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                />
                {mode === 'signup' && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Use at least 8 characters with both a letter and a number.
                  </p>
                )}
              </div>
            )}

            {mode === 'reset' && (
              <>
                <div>
                  <label htmlFor="cm-reset-token" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Reset Token
                  </label>
                  <input
                    id="cm-reset-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste your reset token"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cm-new-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                    New Password
                  </label>
                  <input
                    id="cm-new-password"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 chars including a letter & number"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </>
            )}

            {mode === 'signup' && (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="text-xs font-semibold text-slate-800">
                  Privacy & Coaching Consents
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentDataUse}
                    onChange={(e) => setConsentDataUse(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>
                    <strong className="font-semibold text-slate-900">Required:</strong> Process my profile, resume versions, and interview transcripts for role-fit scoring and feedback. You can export or delete data anytime.
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentCamera}
                    onChange={(e) => setConsentCamera(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>
                    <strong className="font-medium text-slate-800">Optional:</strong> Enable browser-only self-practice camera framing cues. Video frames never leave your device and never affect scores.
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentAudioStorage}
                    onChange={(e) => setConsentAudioStorage(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                  />
                  <span>
                    <strong className="font-medium text-slate-800">Optional:</strong> Allow browser microphone speech capture for pace (WPM) and filler-word coaching cues.
                  </span>
                </label>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'signup'
                ? 'Save Consents & Begin Stage S2'
                : mode === 'login'
                ? 'Sign In to Workspace'
                : mode === 'forgot'
                ? 'Generate Reset Instructions'
                : 'Update Password'}
            </button>

            {(mode === 'forgot' || mode === 'reset') && (
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className="text-slate-600 hover:text-slate-900"
                >
                  Back to Sign In
                </button>
                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError(null);
                    }}
                    className="text-blue-700 hover:underline font-medium"
                  >
                    Already have a reset token?
                  </button>
                )}
              </div>
            )}
          </form>

          <div className="border-t border-slate-100 pt-4 text-[11px] text-slate-500">
            Truthfulness Guarantee: CareerMentor never fabricates resume metrics or experience. Every rewrite traces strictly to what you provide.
          </div>
        </div>
      </div>
    </div>
  );
};
