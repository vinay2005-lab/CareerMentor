import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Lock, Shield, Trash2, X } from 'lucide-react';
import { apiFetch, setAuthToken } from './api';
import { AccessibilityControlsModal } from './components/AccessibilityControlsModal';
import { CandidateDashboardView } from './components/CandidateDashboardView';
import { CohortAnalyticsView } from './components/CohortAnalyticsView';
import { JourneyRail } from './components/JourneyRail';
import { MentorWorkspaceView } from './components/MentorWorkspaceView';
import { PortfolioView } from './components/PortfolioView';
import { PassportDashboard } from './components/PassportDashboard';
import { PublicPassportView } from './components/PublicPassportView';
import {
  PublicHomePage,
  PublicHowItWorksPage,
  PublicRolesPage,
  type PublicRoute,
} from './components/PublicPlatformPages';
import { StageAuthConsent } from './components/StageAuthConsent';
import { StageInterviewStudio } from './components/StageInterviewStudio';
import { StageProfileTarget } from './components/StageProfileTarget';
import { StageReportsAndLoop } from './components/StageReportsAndLoop';
import { StageResumePipeline } from './components/StageResumePipeline';
import { StageSkillGapsAndLearning } from './components/StageSkillGapsAndLearning';
import { SystemTelemetryDrawer } from './components/SystemTelemetryDrawer';
import { TopBar } from './components/TopBar';
import {
  applyAccessibility,
  applyTheme,
  getInitialAccessibility,
  getInitialTheme,
  type AccessibilitySettings,
  type ThemeId,
} from './theme';
import type {
  InterviewRound,
  JourneyStage,
  ResumeBundle,
  RoleOption,
  StageId,
  UserProfile,
  WorkspaceView,
} from './types';

interface AuthUserSummary {
  id: string;
  email: string;
  name: string;
  role?: string;
  institution_id?: string | null;
}

interface MeResponse {
  user: AuthUserSummary;
  profile: UserProfile | null;
  journey: JourneyStage[];
  resumeBundle: ResumeBundle | null;
}

const STAGE_TO_PATH: Record<StageId, string> = {
  S1: '/auth',
  S2: '/profile',
  S3: '/resume-gate',
  S4: '/resume-gate',
  S5: '/resume-gate',
  S6: '/skill-map',
  S7: '/learning',
  S8: '/interview-setup',
  S9: '/interview',
  S10: '/reports',
  S11: '/plans',
  S12: '/progress',
};

const PATH_TO_STAGE: Record<string, StageId> = {
  '/profile': 'S2',
  '/resume-gate': 'S5',
  '/skill-map': 'S6',
  '/learning': 'S7',
  '/interview-setup': 'S8',
  '/interview': 'S9',
  '/reports': 'S10',
  '/plans': 'S11',
  '/progress': 'S12',
};

const VIEW_TO_PATH: Partial<Record<WorkspaceView, string>> = {
  dashboard: '/dashboard',
  portfolio: '/portfolio',
  mentor: '/mentor',
  cohort: '/cohort',
  passport: '/passport',
};

function initialWorkspaceView(pathname: string): WorkspaceView {
  if (pathname === '/cohort') return 'cohort';
  if (pathname === '/dashboard') return 'dashboard';
  if (pathname === '/portfolio') return 'portfolio';
  if (pathname === '/mentor') return 'mentor';
  if (pathname === '/passport') return 'passport';
  return 'stage';
}

function normalizePublicPath(pathname: string): PublicRoute {
  if (pathname === '/how-it-works') return '/how-it-works';
  if (pathname === '/roles') return '/roles';
  if (pathname === '/auth') return '/auth';
  return '/';
}

function parsePublicPassportRoute(
  pathname: string,
  search: string
): { mode: 'public' | 'verify'; identifier: string; token?: string } | null {
  const pubMatch = pathname.match(/^\/passport\/public\/([^/]+)\/?$/);
  if (pubMatch) {
    const params = new URLSearchParams(search);
    const token = params.get('token')?.trim() || undefined;
    return { mode: 'public', identifier: decodeURIComponent(pubMatch[1]), token };
  }
  const verifyMatch = pathname.match(/^\/verify\/([^/]+)\/?$/);
  if (verifyMatch) {
    const params = new URLSearchParams(search);
    const token = params.get('token')?.trim() || undefined;
    return { mode: 'verify', identifier: decodeURIComponent(verifyMatch[1]), token };
  }
  return null;
}

export default function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const authenticatedRef = useRef(false);
  useEffect(() => {
    authenticatedRef.current = authenticated;
  }, [authenticated]);

  const [publicPassportRoute, setPublicPassportRoute] = useState<{
    mode: 'public' | 'verify';
    identifier: string;
    token?: string;
  } | null>(() =>
    typeof window !== 'undefined'
      ? parsePublicPassportRoute(window.location.pathname, window.location.search)
      : null
  );
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() =>
    typeof window !== 'undefined' ? normalizePublicPath(window.location.pathname) : '/'
  );
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>(() =>
    typeof window !== 'undefined' ? initialWorkspaceView(window.location.pathname) : 'stage'
  );
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [journey, setJourney] = useState<JourneyStage[]>([]);
  const [resumeBundle, setResumeBundle] = useState<ResumeBundle | null>(null);
  const [activeStage, setActiveStage] = useState<StageId>('S1');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [preloadedSession, setPreloadedSession] = useState<{
    sessionId: string;
    rounds: InterviewRound[];
  } | null>(null);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [preselectedRoleId, setPreselectedRoleId] = useState<string | null>(null);
  const [publicRolesCache, setPublicRolesCache] = useState<RoleOption[]>([]);
  const [theme, setTheme] = useState<ThemeId>(() => getInitialTheme());
  const [accessibility, setAccessibility] = useState<AccessibilitySettings>(() =>
    getInitialAccessibility()
  );
  const [a11yOpen, setA11yOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUserSummary | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [telemetryOpen, setTelemetryOpen] = useState(false);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyAccessibility(accessibility);
  }, [accessibility]);

  const pushPath = useCallback((path: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
  }, []);

  const navigatePublic = useCallback(
    (path: PublicRoute) => {
      setPublicPassportRoute(null);
      setWorkspaceView('stage');
      setPublicRoute(path);
      pushPath(path);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushPath]
  );

  const navigateStage = useCallback(
    (stage: StageId) => {
      setWorkspaceView('stage');
      setActiveStage(stage);
      const targetPath = STAGE_TO_PATH[stage] || '/profile';
      pushPath(targetPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushPath]
  );

  const selectWorkspaceView = useCallback(
    (view: WorkspaceView) => {
      setWorkspaceView(view);
      if (view === 'stage') {
        if (authenticatedRef.current) {
          pushPath(STAGE_TO_PATH[activeStage] || '/profile');
        } else {
          pushPath(publicRoute);
        }
      } else {
        const viewPath = VIEW_TO_PATH[view];
        if (viewPath) pushPath(viewPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeStage, publicRoute, pushPath]
  );

  const handleNavigateNotificationUrl = useCallback(
    (rawUrl: string) => {
      const path = rawUrl.split('?')[0] || '/';
      if (path === '/dashboard' || path === '/portfolio' || path === '/mentor' || path === '/cohort') {
        selectWorkspaceView(path.slice(1) as WorkspaceView);
        return;
      }
      if (PATH_TO_STAGE[path]) {
        navigateStage(PATH_TO_STAGE[path]);
      } else {
        selectWorkspaceView('dashboard');
      }
    },
    [navigateStage, selectWorkspaceView]
  );

  const pickHighestAvailableStage = (list: JourneyStage[]): StageId => {
    const firstAvailable = list.find(
      (j) => j.status === 'available' || j.status === 'in_progress'
    );
    if (firstAvailable) return firstAvailable.stage;
    const doneStages = list.filter((j) => j.status === 'done');
    if (doneStages.length > 0) return doneStages[doneStages.length - 1].stage;
    return 'S2';
  };

  const refreshMe = useCallback(
    async (jumpToNext = false) => {
      const me = await apiFetch<MeResponse>('/auth/me');
      setAuthenticated(true);
      authenticatedRef.current = true;
      setCurrentUser(me.user);
      setProfile(me.profile);
      setJourney(me.journey);
      setResumeBundle(me.resumeBundle);

      const s6 = me.journey.find((j) => j.stage === 'S6');
      if (s6 && s6.status === 'done') {
        try {
          const sessRes = await apiFetch<{ sessions: Array<{ id: string }> }>('/sessions');
          if (sessRes.sessions.length > 0) {
            setActiveSessionId((prev) => prev ?? sessRes.sessions[0].id);
          }
        } catch {
          // ignore if locked
        }
      }

      if (jumpToNext) {
        const nextStage = pickHighestAvailableStage(me.journey);
        navigateStage(nextStage);
      }
    },
    [navigateStage]
  );

  useEffect(() => {
    apiFetch<{ roles: RoleOption[] }>('/roles')
      .then((res) => setPublicRolesCache(res.roles))
      .catch(() => {});

    // Silently restore HTTP-only cookie session if present
    refreshMe(false).catch(() => {});

    const onPopState = () => {
      const path = window.location.pathname;
      const pp = parsePublicPassportRoute(path, window.location.search);
      if (pp) {
        setPublicPassportRoute(pp);
        return;
      }
      setPublicPassportRoute(null);
      if (path === '/cohort') {
        setWorkspaceView('cohort');
        return;
      }
      if (!authenticatedRef.current) {
        setWorkspaceView('stage');
        setPublicRoute(normalizePublicPath(path));
        return;
      }
      if (path === '/dashboard' || path === '/portfolio' || path === '/mentor' || path === '/passport') {
        setWorkspaceView(path.slice(1) as WorkspaceView);
        return;
      }
      setWorkspaceView('stage');
      if (PATH_TO_STAGE[path]) {
        setActiveStage(PATH_TO_STAGE[path]);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectStage = (stage: StageId) => {
    setGateNotice(null);
    if (!authenticated) {
      navigatePublic('/auth');
      return;
    }
    const found = journey.find((j) => j.stage === stage);
    if (found && found.status === 'locked') {
      setGateNotice(
        `Stage ${stage} (${found.name}) is locked. Entry condition: ${found.entryCondition}.`
      );
      setWorkspaceView('stage');
      return;
    }
    if (stage === 'S1') {
      navigateStage('S2');
      return;
    }
    navigateStage(stage);
  };

  const handleContinueNext = () => {
    setGateNotice(null);
    if (!authenticated) {
      navigatePublic('/auth');
      return;
    }
    navigateStage(pickHighestAvailableStage(journey));
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setAuthenticated(false);
    authenticatedRef.current = false;
    setCurrentUser(null);
    setProfile(null);
    setJourney([]);
    setResumeBundle(null);
    setActiveSessionId(null);
    setActiveStage('S1');
    setGateNotice(null);
    navigatePublic('/');
  };

  const handleExportMyData = async () => {
    setPrivacyError(null);
    setPrivacyBusy(true);
    try {
      const payload = await apiFetch<Record<string, unknown>>('/account/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `careermentor-data-${(currentUser?.id || 'export').slice(0, 8)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPrivacyError(err instanceof Error ? err.message : 'Unable to export account data.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleDeleteMyAccount = async () => {
    setPrivacyError(null);
    setPrivacyBusy(true);
    try {
      await apiFetch('/account', { method: 'DELETE' });
      setPrivacyOpen(false);
      setConfirmErase(false);
      setAuthToken(null);
      setAuthenticated(false);
      authenticatedRef.current = false;
      setCurrentUser(null);
      setProfile(null);
      setJourney([]);
      setResumeBundle(null);
      setActiveSessionId(null);
      setActiveStage('S1');
      navigatePublic('/');
    } catch (err) {
      setPrivacyError(err instanceof Error ? err.message : 'Unable to erase account.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const preselectedRoleName =
    publicRolesCache.find((r) => r.id === preselectedRoleId)?.name ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <a href="#main-content" className="skip-to-content">
        Skip to main content
      </a>

      <TopBar
        authenticated={authenticated}
        publicRoute={publicRoute}
        activeStage={activeStage}
        workspaceView={workspaceView}
        journey={journey}
        currentTheme={theme}
        onChangeTheme={setTheme}
        onNavigatePublic={navigatePublic}
        onNavigateStage={handleSelectStage}
        onSelectWorkspaceView={selectWorkspaceView}
        onNavigateNotificationUrl={handleNavigateNotificationUrl}
        onOpenAccessibility={() => setA11yOpen(true)}
        onOpenTelemetry={() => setTelemetryOpen(true)}
        onContinueNext={handleContinueNext}
        onLogout={handleLogout}
      />

      {publicPassportRoute ? (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <PublicPassportView
            mode={publicPassportRoute.mode}
            identifier={publicPassportRoute.identifier}
            token={publicPassportRoute.token}
            onNavigateHome={() => navigatePublic('/')}
          />
        </main>
      ) : workspaceView === 'cohort' ? (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <CohortAnalyticsView
            onRequestSignIn={() => navigatePublic('/auth')}
            onRoleUpdated={() => void refreshMe(false).catch(() => {})}
          />
        </main>
      ) : !authenticated ? (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          {publicRoute === '/' && (
            <PublicHomePage
              onNavigate={navigatePublic}
              onSelectRoleToStart={(roleId) => setPreselectedRoleId(roleId)}
            />
          )}
          {publicRoute === '/how-it-works' && (
            <PublicHowItWorksPage
              onNavigate={navigatePublic}
              onSelectRoleToStart={(roleId) => setPreselectedRoleId(roleId)}
            />
          )}
          {publicRoute === '/roles' && (
            <PublicRolesPage
              onNavigate={navigatePublic}
              onSelectRoleToStart={(roleId) => setPreselectedRoleId(roleId)}
            />
          )}
          {publicRoute === '/auth' && (
            <StageAuthConsent
              preselectedRoleName={preselectedRoleName}
              onNavigatePublic={navigatePublic}
              onAuthenticated={() => refreshMe(true)}
            />
          )}
        </main>
      ) : workspaceView === 'dashboard' ? (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <CandidateDashboardView
            profile={profile}
            onNavigateStage={handleSelectStage}
            onProfileUpdated={() => void refreshMe(false).catch(() => {})}
          />
        </main>
      ) : workspaceView === 'portfolio' ? (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <PortfolioView />
        </main>
      ) : workspaceView === 'mentor' ? (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <MentorWorkspaceView
            userRole={currentUser?.role || 'candidate'}
            onRequestSignIn={() => navigatePublic('/auth')}
            onRoleUpdated={() => void refreshMe(false).catch(() => {})}
          />
        </main>
      ) : workspaceView === 'passport' ? (
        <main id="main-content" tabIndex={-1} className="flex-1 p-6 lg:p-8 focus:outline-none">
          <PassportDashboard />
        </main>
      ) : (
        <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:flex-row">
          <JourneyRail
            journey={journey}
            activeStage={activeStage}
            onSelectStage={handleSelectStage}
          />

          <main id="main-content" tabIndex={-1} className="flex-1 p-6 lg:p-8 focus:outline-none">
            <div className="mx-auto max-w-[1080px] space-y-6">
              {gateNotice && (
                <div className="flex items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                  <Lock className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>{gateNotice}</span>
                </div>
              )}

              {(activeStage === 'S1' || activeStage === 'S2') && (
                <StageProfileTarget
                  profile={profile}
                  preselectedRoleId={preselectedRoleId}
                  onSaved={() => refreshMe(true)}
                />
              )}

              {(activeStage === 'S3' || activeStage === 'S4' || activeStage === 'S5') && (
                <StageResumePipeline
                  profile={profile}
                  resumeBundle={resumeBundle}
                  onUpdated={() => refreshMe(false)}
                  onUnlockNext={() => navigateStage('S6')}
                />
              )}

              {(activeStage === 'S6' || activeStage === 'S7') && (
                <StageSkillGapsAndLearning
                  mode={activeStage}
                  onJourneyRefresh={() => refreshMe(false)}
                  onNavigateStage={handleSelectStage}
                />
              )}

              {(activeStage === 'S8' || activeStage === 'S9') && (
                <StageInterviewStudio
                  mode={activeStage}
                  profile={profile}
                  activeSessionId={activeSessionId}
                  initialSession={preloadedSession}
                  theme={theme}
                  onSessionCreated={(sid, initialRounds) => {
                    if (initialRounds && initialRounds.length > 0) {
                      setPreloadedSession({ sessionId: sid, rounds: initialRounds });
                    } else {
                      setPreloadedSession(null);
                    }
                    setActiveSessionId(sid);
                    navigateStage('S9');
                    void refreshMe(false);
                  }}
                  onNavigateStage={handleSelectStage}
                  onJourneyRefresh={() => refreshMe(false)}
                />
              )}

              {(activeStage === 'S10' || activeStage === 'S11' || activeStage === 'S12') && (
                <StageReportsAndLoop
                  mode={activeStage}
                  sessionId={activeSessionId}
                  onNavigateStage={handleSelectStage}
                  onJourneyRefresh={() => refreshMe(false)}
                  onRestartInterviewLoop={() => {
                    setPreloadedSession(null);
                    setActiveSessionId(null);
                    navigateStage('S8');
                  }}
                />
              )}
            </div>
          </main>
        </div>
      )}

      <AccessibilityControlsModal
        open={a11yOpen}
        settings={accessibility}
        onChange={setAccessibility}
        onClose={() => setA11yOpen(false)}
      />

      <SystemTelemetryDrawer
        open={telemetryOpen}
        onClose={() => setTelemetryOpen(false)}
        onRequestSignIn={() => navigatePublic('/auth')}
        onRoleUpdated={() => void refreshMe(false).catch(() => {})}
      />

      {privacyOpen && authenticated && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-blue-700" />
                <div>
                  <h2 id="privacy-modal-title" className="font-display text-base font-bold text-slate-900">
                    Your Data &amp; Privacy Controls
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {currentUser?.email} · Role: {currentUser?.role || 'candidate'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close privacy controls"
                onClick={() => {
                  setPrivacyOpen(false);
                  setConfirmErase(false);
                  setPrivacyError(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {privacyError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {privacyError}
              </div>
            )}

            <div className="space-y-3 text-xs text-slate-600">
              <p>
                Download a complete portable JSON archive of your profile, resumes, interview transcripts, scores, and action plans—or permanently erase your personal data.
              </p>

              <button
                type="button"
                disabled={privacyBusy}
                onClick={handleExportMyData}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5 text-blue-700" />
                Export My Data (JSON)
              </button>

              {!confirmErase ? (
                <button
                  type="button"
                  disabled={privacyBusy}
                  onClick={() => setConfirmErase(true)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50/70 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Account &amp; Erase Personal Data
                </button>
              ) : (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3.5 space-y-3">
                  <div className="font-semibold text-red-900">
                    Confirm permanent erasure?
                  </div>
                  <p className="text-[11px] text-red-800">
                    This permanently deletes your profile, resume drafts, interview transcripts, and skill plans. This action cannot be undone.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={privacyBusy}
                      onClick={() => setConfirmErase(false)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={privacyBusy}
                      onClick={handleDeleteMyAccount}
                      className="flex-1 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      {privacyBusy ? 'Erasing...' : 'Yes, Erase Forever'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <footer className="border-t border-slate-200 bg-white py-5 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6">
          <span>CareerMentor · Gated Interview Preparation Platform</span>
          <div className="flex items-center gap-4">
            <span>Browser-only video cues · Truthfulness-grounded resume coaching</span>
            {authenticated && (
              <button
                type="button"
                onClick={() => {
                  setPrivacyError(null);
                  setConfirmErase(false);
                  setPrivacyOpen(true);
                }}
                className="font-mono text-[11px] font-medium text-slate-700 hover:text-blue-700 hover:underline"
              >
                Privacy &amp; Data
              </button>
            )}
            <button
              type="button"
              onClick={() => setTelemetryOpen(true)}
              className="font-mono text-[11px] font-medium text-blue-700 hover:underline"
            >
              System Telemetry
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
