import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Compass,
  Layers,
  Lock,
  Mic,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '../api';
import type { RoleOption } from '../types';

export type PublicRoute = '/' | '/how-it-works' | '/roles' | '/auth';

interface PublicPageNavProps {
  onNavigate: (path: PublicRoute) => void;
  onSelectRoleToStart?: (roleId: string) => void;
}

const STAGE_GROUPS = [
  {
    phase: 'Phase I · Target & Resume Gate (S1 – S5)',
    summary:
      'Set your degree, target company, job title, and role rubric. Parse your resume and fix diagnostic issues until your role-fit score reaches at least 70/100 with zero open blockers.',
    steps: [
      'S1 · Privacy Consents & Account',
      'S2 · Academic Profile, Target Company & Job Role',
      'S3 · Resume Parsing (PDF / DOCX / Plain Text)',
      'S4 · 100-Point Role-Fit Audit & Diagnostics',
      'S5 · Hard Resume Gate & Baseline Lock',
    ],
  },
  {
    phase: 'Phase II · Skill-Gap Map & Learning (S6 – S7)',
    summary:
      'Compare your verified resume evidence against live industry expectations for your target role. Complete focused 15-minute concept sprints and quizzes on your highest-gap topics.',
    steps: [
      'S6 · College-to-Industry Skill-Gap Matrix',
      'S7 · Targeted Learning Modules & Mastery Quizzes',
    ],
  },
  {
    phase: 'Phase III · 5-Round Mock Interview Studio (S8 – S9)',
    summary:
      'Configure difficulty and interviewer pressure, then enter a 5-round hiring loop tailored to your company type, target company, and locked resume baseline.',
    steps: [
      'S8 · Session Calibration & Optional Media Cues',
      'S9 · R1 Screening, R2 Technical, R3 Design, R4 HR, R5 Candidate Q&A',
    ],
  },
  {
    phase: 'Phase IV · Post-Interview Review & Re-Interview (S10 – S12)',
    summary:
      'Inspect round-by-round mistake logs, follow a structured 7-day or 14-day recovery schedule, and measure before-vs-after skill deltas in a follow-up interview.',
    steps: [
      'S10 · Hiring Readiness Verdict & Mistake Log',
      'S11 · 7-Day / 14-Day Improvement Action Plan',
      'S12 · Before / After Re-Interview Delta',
    ],
  },
];

export const PublicHomePage: React.FC<PublicPageNavProps> = ({ onNavigate }) => {
  return (
    <div className="mx-auto max-w-[1200px] px-6 py-10 space-y-16">
      {/* Hero Banner */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-6">
          <div className="text-xs font-medium uppercase tracking-wider text-blue-700">
            12-Stage Gated Career & Interview Platform
          </div>
          <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1]">
            Verify your resume first. Practice real hiring loops built around your target role.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed">
            CareerMentor bridges college engineering curricula and real hiring bars across 12 technical and product tracks. Enter the exact company and role you are applying for, audit your resume with a transparent 100-point rubric, close measurable skill gaps, and rehearse a complete 5-round interview loop.
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/auth')}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              Start Your Coaching Journey <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/roles')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              Explore 12 Job Roles
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/how-it-works')}
              className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900"
            >
              How the 12 Stages Work <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="relative aspect-[16/9] w-full bg-slate-100">
              <img
                src="/src/assets/images/hero_career_architecture_1796475172899.jpg"
                alt="Architectural ascending stepped bridge representing the 12-stage gated CareerMentor progression"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 bg-white px-4 py-3.5 text-xs">
              <div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">12 Roles</div>
                <div className="text-slate-500">Software, AI, Data, Core</div>
              </div>
              <div className="pl-4">
                <div className="font-mono font-semibold text-slate-900 tabular-nums">70 / 100</div>
                <div className="text-slate-500">Fair Evidence Gate</div>
              </div>
              <div className="pl-4">
                <div className="font-mono font-semibold text-slate-900 tabular-nums">R1 – R5</div>
                <div className="text-slate-500">Company-Tuned Rounds</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* What Makes CareerMentor Different */}
      <section className="border-t border-slate-200 pt-12 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              What Makes CareerMentor Special
            </h2>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Generic AI mock interviews praise weak resumes and ask disconnected trivia. CareerMentor enforces sequence, truthfulness, and measurable readiness.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/how-it-works')}
            className="text-xs font-semibold text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 self-start md:self-auto"
          >
            Inspect Full Scoring Rubric <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
            <Lock className="h-5 w-5 text-blue-700" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Gated Progression
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Every stage has explicit entry and exit conditions. You lock a clean, verified resume baseline at Stage S5 before spending effort on mock loops.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
            <Building2 className="h-5 w-5 text-blue-700" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Target Company Context
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Specify the exact company, job title, and company tier (Service, Product, or Core) so resume audits and interview follow-ups reflect real bar expectations.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
            <ShieldCheck className="h-5 w-5 text-blue-700" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Zero Fabricated Claims
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              The Guided Evidence Wizard only structures tools, problems, and numbers you actually experienced—so you can defend every bullet in R2 technical probing.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
            <Mic className="h-5 w-5 text-blue-700" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              On-Device Media Privacy
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Camera framing and speaking-pace (WPM / filler count) coaching run locally in your browser without shipping video streams to any server.
            </p>
          </div>
        </div>
      </section>

      {/* 4-Phase Platform Flow */}
      <section className="border-t border-slate-200 pt-12 space-y-6">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            How the Platform Works End to End
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Four connected phases move you from raw student draft to interview-ready execution.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {STAGE_GROUPS.map((group) => (
            <div key={group.phase} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="space-y-1.5">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  {group.phase}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">{group.summary}</p>
              </div>
              <ul className="space-y-1.5 border-t border-slate-100 pt-3">
                {group.steps.map((st) => (
                  <li key={st} className="flex items-center gap-2 text-xs text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                    <span>{st}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Bottom CTA Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 lg:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5 max-w-xl">
          <h2 className="font-display text-xl font-bold text-slate-900">
            Ready to test your resume against your target company?
          </h2>
          <p className="text-sm text-slate-600">
            Create an account in under 30 seconds or inspect all 12 job role skill graphs first.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('/roles')}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Browse 12 Job Roles
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/auth')}
            className="rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Create Account & Start S1
          </button>
        </div>
      </section>
    </div>
  );
};

export const PublicHowItWorksPage: React.FC<PublicPageNavProps> = ({ onNavigate }) => {
  const stageTable = [
    ['S1', 'Signup & Privacy Consent', 'New visitor', 'Data processing consent recorded'],
    ['S2', 'Profile & Target Role', 'Consents recorded', 'Degree, target company, job title & role selected'],
    ['S3', 'Resume Upload & Parse', 'Profile saved', 'Structured extraction verified (>= 80% confidence)'],
    ['S4', 'Role-Fit Scoring (0–100)', 'Parsed resume ready', 'Full 6-component diagnostic & issue list generated'],
    ['S5', 'Hard Resume Gate', 'Score generated', 'Score >= 70, zero open blockers & truthfulness signed'],
    ['S6', 'Skill-Gap Map', 'Stage S5 gate passed', 'Weighted gap priority ranked by industry demand'],
    ['S7', 'Learning Sprint', 'Skill gaps computed', 'Optional mastery modules & concept checks'],
    ['S8', 'Interview Studio Setup', 'Baseline resume locked', 'Company tier, difficulty & pressure level chosen'],
    ['S9', '5-Round Mock Loop', 'Session created', 'All 5 rounds (R1–R5) completed and rubric-scored'],
    ['S10', 'Post-Interview Report', 'Rounds completed', 'Readiness verdict, rubric scores & mistake log shown'],
    ['S11', '7 / 14-Day Recovery Plan', 'Mistake log built', 'Daily prioritized drills generated & tracked'],
    ['S12', 'Re-Interview Progress', 'Second session done', 'Before-vs-after skill & round delta verified'],
  ];

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-10 space-y-14">
      <div className="border-b border-slate-200 pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-medium uppercase tracking-wider text-blue-700">
            Platform Architecture & Scoring Mechanics
          </div>
          <h1 className="font-display text-3xl lg:text-4xl font-bold text-slate-900">
            How CareerMentor Evaluates Readiness
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Every score on CareerMentor follows deterministic heuristics plus grounded AI rubric checks—never opaque black-box ratings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/auth')}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 shrink-0 self-start md:self-auto"
        >
          Launch Your Workspace <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Rubric + Rounds Split */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Target className="h-5 w-5 text-blue-700" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              100-Point Role-Fit Scoring Rubric (S4)
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            Students with strong real-world projects, internships, deployments, or certifications score cleanly into the 75–92 band. Unproven fluff triggers clear fixes.
          </p>
          <div className="divide-y divide-slate-100 text-sm">
            {[
              ['Role keyword evidence (inside projects, internships & skills)', '30 pts'],
              ['Project relevance & engineering depth', '25 pts'],
              ['Measured impact, scale, or production delivery scope', '15 pts'],
              ['Structure, clarity & ATS readability', '15 pts'],
              ['Skill currency (core & rising industry tools)', '10 pts'],
              ['Timeline, degree & formatting consistency', '5 pts'],
            ].map(([label, pts]) => (
              <div key={label} className="flex items-center justify-between py-2.5 gap-4">
                <span className="text-slate-700 text-xs sm:text-sm">{label}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">{pts}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-blue-700" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              5-Round Hiring Loop & Company Weighting (S9)
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            Choosing Service, Product, or Core shifts round weights automatically, and your specific company name & job title tailor the questions.
          </p>
          <div className="divide-y divide-slate-100 text-sm">
            {[
              ['R1 · Online Screening', 'Timed domain & aptitude checks with forward-only navigation'],
              ['R2 · Technical Deep-Dive', 'Direct probing on projects & internships in your locked resume'],
              ['R3 · Design & Case Trade-offs', 'System architecture, constraints, and 60s pressure follow-ups'],
              ['R4 · HR & Behavioral', 'STAR ownership stories, collaboration conflict & role motivation'],
              ['R5 · Candidate Questions', 'Evaluates the depth and specificity of questions you ask the panel'],
            ].map(([round, desc]) => (
              <div key={round} className="py-2.5 flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-blue-700 mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-slate-900 text-xs sm:text-sm">{round}</div>
                  <div className="text-xs text-slate-500">{desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* College-to-Industry Formula + Studio Image */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-blue-700" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              College-to-Industry Skill Gap Formula
            </h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            In Stage S6, each required skill for your role combines three verified evidence signals rather than self-ratings:
          </p>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800 space-y-1.5">
            <div>Expected Level = Role Skill Importance / 2  (1.0 – 5.0)</div>
            <div>Current Level  = Resume Evidence + Quiz Mastery + Interview Avg</div>
            <div>Gap Priority   = max(0, Expected - Current) × Role Weight</div>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            If your resume fails Stage S5 three times, the <strong>Guided Evidence Wizard</strong> unlocks to help convert raw academic tasks into verifiable engineering bullets without inventing numbers.
          </p>
        </div>

        <div className="lg:col-span-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="aspect-[16/9] w-full bg-slate-100">
            <img
              src="/src/assets/images/interview_studio_backdrop_1796475173555.jpg"
              alt="Clean technical interview coaching environment backdrop"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="border-t border-slate-200 px-5 py-3 text-xs text-slate-600 flex items-center justify-between">
            <span>Stage S9 Studio · Local Audio Pace & Camera Cues</span>
            <span className="font-mono text-slate-900">Zero Video Upload</span>
          </div>
        </div>
      </section>

      {/* Complete 12-Stage Table */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-slate-900">
          Complete 12-Stage Gate Map
        </h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Stage</th>
                <th className="px-4 py-3 font-semibold">Milestone</th>
                <th className="px-4 py-3 font-semibold">Entry Gate</th>
                <th className="px-4 py-3 font-semibold">Exit Condition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stageTable.map(([id, title, entry, exit]) => (
                <tr key={id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-mono font-semibold text-blue-700">{id}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{title}</td>
                  <td className="px-4 py-2.5 text-slate-600">{entry}</td>
                  <td className="px-4 py-2.5 text-slate-700">{exit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export const PublicRolesPage: React.FC<PublicPageNavProps> = ({
  onNavigate,
  onSelectRoleToStart,
}) => {
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [activeRoleId, setActiveRoleId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ roles: RoleOption[] }>('/roles')
      .then((res) => {
        setRoles(res.roles);
        if (res.roles.length > 0) {
          setActiveRoleId(res.roles[0].id);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const categories = ['All', ...Array.from(new Set(roles.map((r) => r.category)))];
  const filteredRoles =
    selectedCategory === 'All'
      ? roles
      : roles.filter((r) => r.category === selectedCategory);

  const selectedRole =
    filteredRoles.find((r) => r.id === activeRoleId) ?? filteredRoles[0] ?? null;

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-10 space-y-8">
      <div className="border-b border-slate-200 pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-medium uppercase tracking-wider text-blue-700">
            Industry Role Directory · {roles.length || 12} Supported Tracks
          </div>
          <h1 className="font-display text-3xl lg:text-4xl font-bold text-slate-900">
            Supported Job Roles & Skill Graphs
          </h1>
          <p className="text-sm text-slate-600">
            Inspect the required skills, importance weights, and expected technical depth for every role before creating your account. In Stage S2, you can pair any track with your exact target company and job title.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/auth')}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 shrink-0 self-start md:self-auto"
        >
          Sign Up & Choose Role <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              selectedCategory === cat
                ? 'border-blue-700 bg-blue-700 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
              >
                <div className="h-3 w-24 rounded bg-slate-100" />
                <div className="h-5 w-40 rounded bg-slate-100" />
                <div className="h-10 w-full rounded bg-slate-100" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="h-4 w-32 rounded bg-slate-100" />
            <div className="h-6 w-52 rounded bg-slate-100" />
            <div className="h-32 w-full rounded bg-slate-100" />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Role List */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {filteredRoles.map((role) => {
              const isSelected = selectedRole?.id === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setActiveRoleId(role.id)}
                  className={`rounded-xl border p-5 text-left transition-colors flex flex-col justify-between space-y-3 ${
                    isSelected
                      ? 'border-blue-700 bg-blue-50/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <span>{role.category}</span>
                      <span className="tabular-nums">{role.skill_count} skills</span>
                    </div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      {role.name}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {role.description}
                    </p>
                  </div>
                  <div className="text-[11px] font-semibold text-blue-700 flex items-center gap-1">
                    <Compass className="h-3.5 w-3.5" /> Inspect Skill Rubric
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Selected Role Detail */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5 lg:sticky lg:top-20">
            {selectedRole ? (
              <>
                <div className="border-b border-slate-100 pb-4 space-y-1.5">
                  <div className="font-mono text-[11px] text-slate-500">
                    {selectedRole.category} · {selectedRole.level}
                  </div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    {selectedRole.name}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {selectedRole.description}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-blue-700" /> Required Skill Rubric
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      Weight / Depth
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {(selectedRole.skills ?? []).map((sk) => (
                      <div key={sk.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-medium text-slate-900">{sk.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {sk.category} · {sk.status === 'rising' ? 'Rising demand' : 'Core requirement'}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] tabular-nums shrink-0">
                          <div className="font-semibold text-slate-900">{sk.importance} / 10</div>
                          <div className="text-slate-500 capitalize">{sk.expected_depth}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onSelectRoleToStart?.(selectedRole.id);
                    onNavigate('/auth');
                  }}
                  className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  Target {selectedRole.name} & Sign Up
                </button>
              </>
            ) : (
              <div className="text-xs text-slate-500">Select a role to view its skill graph.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
