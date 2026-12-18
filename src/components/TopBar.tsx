import React from 'react';
import { Accessibility, Activity } from 'lucide-react';
import type { JourneyStage, StageId, WorkspaceView } from '../types';
import type { ThemeId } from '../theme';
import { NotificationCenterPopover } from './NotificationCenterPopover';
import type { PublicRoute } from './PublicPlatformPages';
import { ThemeSwitcher } from './ThemeSwitcher';

interface TopBarProps {
  authenticated: boolean;
  publicRoute: PublicRoute;
  activeStage: StageId;
  workspaceView: WorkspaceView;
  journey: JourneyStage[];
  currentTheme: ThemeId;
  onChangeTheme: (theme: ThemeId) => void;
  onNavigatePublic: (path: PublicRoute) => void;
  onNavigateStage: (stage: StageId) => void;
  onSelectWorkspaceView: (view: WorkspaceView) => void;
  onNavigateNotificationUrl: (url: string) => void;
  onOpenAccessibility: () => void;
  onOpenTelemetry: () => void;
  onContinueNext: () => void;
  onLogout: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  authenticated,
  publicRoute,
  activeStage,
  workspaceView,
  currentTheme,
  onChangeTheme,
  onNavigatePublic,
  onNavigateStage,
  onSelectWorkspaceView,
  onNavigateNotificationUrl,
  onOpenAccessibility,
  onOpenTelemetry,
  onContinueNext,
  onLogout,
}) => {
  const publicNavTargets: Array<{ label: string; path: PublicRoute }> = [
    { label: 'Platform', path: '/' },
    { label: 'How It Works', path: '/how-it-works' },
    { label: 'Job Roles', path: '/roles' },
    { label: 'Sign In', path: '/auth' },
  ];

  const workspaceTabs: Array<{ label: string; view: WorkspaceView }> = [
    { label: 'Dashboard', view: 'dashboard' },
    { label: `Stages (${activeStage})`, view: 'stage' },
    { label: 'Portfolio', view: 'portfolio' },
    { label: 'Verified Passport', view: 'passport' },
    { label: 'Mentor Hub', view: 'mentor' },
    { label: 'Placement View', view: 'cohort' },
  ];

  const showCohortView = workspaceView === 'cohort';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 py-3">
        <button
          type="button"
          onClick={() => {
            if (authenticated) {
              onSelectWorkspaceView('dashboard');
            } else {
              onSelectWorkspaceView('stage');
              onNavigatePublic('/');
            }
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          CareerMentor
        </button>

        {authenticated ? (
          <nav
            aria-label="Workspace sections"
            className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-600"
          >
            {workspaceTabs.map((item) => {
              const isCurrent = workspaceView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => onSelectWorkspaceView(item.view)}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                    isCurrent
                      ? 'border-blue-700 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        ) : (
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            {publicNavTargets.map((item) => {
              const isCurrent = !showCohortView && publicRoute === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => {
                    onSelectWorkspaceView('stage');
                    onNavigatePublic(item.path);
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                    isCurrent
                      ? 'border-blue-700 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onSelectWorkspaceView(showCohortView ? 'stage' : 'cohort')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                showCohortView
                  ? 'border-blue-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Placement View
            </button>
          </nav>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <NotificationCenterPopover
            authenticated={authenticated}
            onNavigateUrl={onNavigateNotificationUrl}
          />

          <button
            type="button"
            onClick={onOpenAccessibility}
            title="Accessibility & Readability Settings"
            aria-label="Accessibility Controls"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
          >
            <Accessibility className="h-4 w-4 text-slate-700" />
          </button>

          <button
            type="button"
            onClick={onOpenTelemetry}
            title="Inspect AI Runs & Prompt Sanitizer Telemetry"
            aria-label="Open System Telemetry"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Activity className="h-3.5 w-3.5 text-blue-700" />
            <span className="hidden xl:inline">Telemetry</span>
          </button>

          <ThemeSwitcher currentTheme={currentTheme} onChangeTheme={onChangeTheme} />

          {authenticated ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onSelectWorkspaceView('stage');
                  onContinueNext();
                }}
                className="rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                Active Stage
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectWorkspaceView('stage');
                  onLogout();
                }}
                className="px-2 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                onSelectWorkspaceView('stage');
                onNavigatePublic('/auth');
              }}
              className="rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              Start Coaching
            </button>
          )}
        </div>
      </div>

      {/* Compact mobile sub-nav so smaller viewports can navigate cleanly */}
      <div className="flex lg:hidden items-center gap-4 border-t border-slate-100 px-4 sm:px-6 py-2 overflow-x-auto text-xs font-medium text-slate-600">
        {authenticated ? (
          <>
            {workspaceTabs.map((item) => {
              const isCurrent = workspaceView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => onSelectWorkspaceView(item.view)}
                  className={`whitespace-nowrap shrink-0 ${
                    isCurrent ? 'text-blue-700 font-semibold' : 'text-slate-600'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                onSelectWorkspaceView('stage');
                onNavigateStage(activeStage);
              }}
              className="whitespace-nowrap shrink-0 text-slate-500"
            >
              Stage Rail
            </button>
          </>
        ) : (
          <div className="flex md:hidden items-center gap-4">
            {publicNavTargets.map((item) => {
              const isCurrent = !showCohortView && publicRoute === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => {
                    onSelectWorkspaceView('stage');
                    onNavigatePublic(item.path);
                  }}
                  className={`whitespace-nowrap shrink-0 ${
                    isCurrent ? 'text-blue-700 font-semibold' : 'text-slate-600'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onSelectWorkspaceView(showCohortView ? 'stage' : 'cohort')}
              className={`whitespace-nowrap shrink-0 ${
                showCohortView ? 'text-blue-700 font-semibold' : 'text-slate-600'
              }`}
            >
              Placement View
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
