import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, RotateCw, ShieldAlert, ShieldCheck } from 'lucide-react';

export interface IdentityCardProps {
  candidateName: string;
  roleTitle: string;
  specialization: string;
  headline: string;
  credentialId: string;
  credentialStatus: 'active' | 'updated' | 'expired' | 'revoked';
  issuedAt: string;
  updatedAt: string;
  verifyUrl: string;
  readinessScore: number | null;
  evidenceCoveragePct: number;
  verifiedCount: number;
  projectsCount: number;
  assessmentsCount: number;
  photoDataUrl?: string;
  topCompetencies: Array<{
    skillName: string;
    status: string;
    demonstratedScore: number | null;
  }>;
  projectsSummary: string[];
  assessmentSummary: string[];
  cardTheme?: 'dark' | 'light';
  onChangeCardTheme?: (theme: 'dark' | 'light') => void;
  side?: 'front' | 'back' | 'both';
  onChangeSide?: (side: 'front' | 'back' | 'both') => void;
}

function isSafeImage(raw: string | undefined): boolean {
  if (!raw) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{16,700000}$/i.test(raw.trim());
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Current';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

const VERIFIED_CARD_STATUSES = new Set([
  'independently_verified',
  'evidence_supported',
  'assessed',
]);

export function PassportIdentityCard({
  candidateName,
  roleTitle,
  specialization,
  headline,
  credentialId,
  credentialStatus,
  issuedAt,
  updatedAt,
  verifyUrl,
  readinessScore,
  evidenceCoveragePct,
  verifiedCount,
  projectsCount,
  assessmentsCount,
  photoDataUrl,
  topCompetencies,
  projectsSummary,
  assessmentSummary,
  cardTheme = 'dark',
  onChangeCardTheme,
  side: controlledSide,
  onChangeSide,
}: IdentityCardProps) {
  const [internalSide, setInternalSide] = useState<'front' | 'back' | 'both'>('front');
  const side = controlledSide ?? internalSide;
  const setSide = (next: 'front' | 'back' | 'both') => {
    setInternalSide(next);
    onChangeSide?.(next);
  };

  const [qrSrc, setQrSrc] = useState('');

  useEffect(() => {
    if (!verifyUrl) return;
    QRCode.toDataURL(verifyUrl, { width: 260, margin: 1, errorCorrectionLevel: 'M' })
      .then(setQrSrc)
      .catch(() => {});
  }, [verifyUrl]);

  const isLight = cardTheme === 'light';
  const shellBg = isLight
    ? 'bg-slate-50 text-slate-900 border-slate-300'
    : 'bg-[#091529] text-slate-50 border-[#1E3A5F]';
  const panelBg = isLight
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0F223D] border-[#1E3A5F] text-slate-100';
  const mutedText = isLight ? 'text-slate-500' : 'text-slate-400';
  const subText = isLight ? 'text-slate-700' : 'text-slate-300';
  const goldText = isLight ? 'text-[#9A7422]' : 'text-[#D4AF37]';
  const tealText = isLight ? 'text-teal-700' : 'text-teal-300';
  const emeraldText = isLight ? 'text-emerald-700' : 'text-emerald-400';

  const statusMeta: Record<string, { label: string; style: string; icon: typeof ShieldCheck }> = {
    active: {
      label: 'ACTIVE CREDENTIAL',
      style: isLight
        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
        : 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40',
      icon: ShieldCheck,
    },
    updated: {
      label: 'UPDATED CREDENTIAL',
      style: isLight
        ? 'bg-teal-50 text-teal-800 border-teal-300'
        : 'bg-teal-950/70 text-teal-300 border-teal-500/40',
      icon: CheckCircle2,
    },
    expired: {
      label: 'EXPIRED - NEEDS REVIEW',
      style: isLight
        ? 'bg-amber-50 text-amber-800 border-amber-300'
        : 'bg-amber-950/70 text-amber-300 border-amber-500/40',
      icon: ShieldAlert,
    },
    revoked: {
      label: 'REVOKED',
      style: isLight
        ? 'bg-red-50 text-red-800 border-red-300'
        : 'bg-red-950/80 text-red-300 border-red-500/50',
      icon: ShieldAlert,
    },
  };
  const st = statusMeta[credentialStatus] || statusMeta.active;
  const StatusIcon = st.icon;

  const initials = candidateName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const verifiedOnlyCompetencies = topCompetencies
    .filter((c) => VERIFIED_CARD_STATUSES.has(c.status) && c.demonstratedScore !== null)
    .slice(0, 6);

  const showFront = side === 'front' || side === 'both';
  const showBack = side === 'back' || side === 'both';

  // Subtle geometric security background pattern matching SVG/PDF exports
  const securityGridStyle = {
    backgroundImage: isLight
      ? 'radial-gradient(rgba(154,116,34,0.12) 1px, transparent 1px), linear-gradient(135deg, rgba(15,118,110,0.03) 25%, transparent 25%)'
      : 'radial-gradient(rgba(212,175,55,0.12) 1px, transparent 1px), linear-gradient(135deg, rgba(20,184,166,0.04) 25%, transparent 25%)',
    backgroundSize: '28px 28px',
  };

  const singleCardWidthClass = side === 'both' ? 'w-full' : 'w-full max-w-[780px] mx-auto';

  return (
    <div className="space-y-3">
      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
          {(['front', 'back', 'both'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setSide(opt)}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                side === opt
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt === 'front' ? 'Front Card' : opt === 'back' ? 'Back Summary' : 'Front & Back'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {onChangeCardTheme && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onChangeCardTheme('dark')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  cardTheme === 'dark' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Navy Reserve
              </button>
              <button
                type="button"
                onClick={() => onChangeCardTheme('light')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  cardTheme === 'light' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Editorial Light
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSide(side === 'front' ? 'back' : 'front')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RotateCw className="h-3.5 w-3.5" /> Flip Card
          </button>
        </div>
      </div>

      <div className={`grid gap-5 ${side === 'both' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
        {/* =============================================================== */}
        {/* FRONT IDENTITY CARD — Standard ISO ID-1 (85.60 x 53.98 mm)     */}
        {/* =============================================================== */}
        {showFront && (
          <div
            style={securityGridStyle}
            className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 sm:aspect-[85.6/53.98] sm:p-5 lg:p-6 shadow-md ${singleCardWidthClass} ${shellBg}`}
          >
            {/* Outer Security Border Frame */}
            <div
              className={`pointer-events-none absolute inset-2.5 rounded-xl border ${
                isLight ? 'border-[#9A7422]/30' : 'border-[#D4AF37]/35'
              }`}
            />

            {/* Top Authority Strip */}
            <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-current/15 pb-2.5">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-md border font-mono text-xs font-bold ${panelBg} ${goldText}`}
                >
                  CM
                </div>
                <div>
                  <div className={`font-mono text-[11px] font-bold tracking-[0.2em] ${goldText}`}>
                    CAREERMENTOR
                  </div>
                  <div className={`text-[10px] font-semibold tracking-[0.12em] uppercase ${subText}`}>
                    Verified Employability Passport
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider ${st.style}`}
              >
                <StatusIcon className="h-3 w-3" />
                {st.label}
              </span>
            </div>

            {/* Candidate Identity & QR */}
            <div className="relative my-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3.5 min-w-0">
                {isSafeImage(photoDataUrl) ? (
                  <img
                    src={photoDataUrl}
                    alt={candidateName}
                    className="h-16 w-14 sm:h-20 sm:w-16 shrink-0 rounded-xl border border-[#D4AF37]/55 object-cover"
                  />
                ) : (
                  <div
                    className={`flex h-16 w-14 sm:h-20 sm:w-16 shrink-0 items-center justify-center rounded-xl border text-lg font-bold ${panelBg} ${goldText}`}
                  >
                    {initials || 'CM'}
                  </div>
                )}
                <div className="min-w-0 space-y-0.5">
                  <h3 className="truncate font-display text-lg sm:text-xl font-bold tracking-tight">
                    {candidateName}
                  </h3>
                  <div className={`truncate text-sm sm:text-base font-semibold ${tealText}`}>
                    {roleTitle}
                  </div>
                  <div className={`truncate text-[11px] ${subText}`}>
                    Specialization:{' '}
                    <span className="font-medium">
                      {specialization || 'Core Professional Track'}
                    </span>
                  </div>
                  <p className={`text-[11px] ${mutedText} line-clamp-1`}>{headline}</p>
                </div>
              </div>

              {qrSrc && (
                <div className="shrink-0 self-start sm:self-center rounded-xl border border-[#D4AF37]/60 bg-white p-1.5 text-center shadow-sm">
                  <img src={qrSrc} alt="Credential Verification QR" className="h-16 w-16 sm:h-20 sm:w-20" />
                  <div className="mt-0.5 font-mono text-[8px] font-bold tracking-wider text-slate-900">
                    SCAN TO VERIFY
                  </div>
                </div>
              )}
            </div>

            {/* Metrics Strip */}
            <div className="relative grid grid-cols-3 gap-2.5">
              <div className={`rounded-xl border px-3 py-2 ${panelBg}`}>
                <div className={`text-[9px] font-semibold uppercase tracking-wider ${mutedText}`}>
                  Role Readiness
                </div>
                <div className="mt-0.5 font-mono text-lg sm:text-xl font-bold tabular-nums">
                  {readinessScore !== null ? `${readinessScore}%` : '--'}
                </div>
                <div className={`text-[10px] font-mono tabular-nums ${tealText}`}>
                  Coverage {evidenceCoveragePct}%
                </div>
              </div>

              <div className={`rounded-xl border px-3 py-2 ${panelBg}`}>
                <div className={`text-[9px] font-semibold uppercase tracking-wider ${mutedText}`}>
                  Verified Competencies
                </div>
                <div className="mt-0.5 font-mono text-lg sm:text-xl font-bold tabular-nums">
                  {verifiedCount}
                </div>
                <div className={`text-[10px] ${subText}`}>{assessmentsCount} assessments</div>
              </div>

              <div className={`rounded-xl border px-3 py-2 ${panelBg}`}>
                <div className={`text-[9px] font-semibold uppercase tracking-wider ${mutedText}`}>
                  Project Evidence
                </div>
                <div className="mt-0.5 font-mono text-lg sm:text-xl font-bold tabular-nums">
                  {projectsCount}
                </div>
                <div className={`text-[10px] ${subText}`}>Proof-of-work</div>
              </div>
            </div>

            {/* Credential Footer Metadata & Disclaimer */}
            <div className="relative space-y-1.5 border-t border-current/15 pt-2.5">
              <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                <div>
                  <div className={`text-[9px] uppercase tracking-wider ${mutedText}`}>Credential ID</div>
                  <div className={`font-mono text-[11px] font-bold tabular-nums ${goldText}`}>
                    {credentialId}
                  </div>
                </div>
                <div>
                  <div className={`text-[9px] uppercase tracking-wider ${mutedText}`}>Issue Date</div>
                  <div className="font-mono text-[11px] tabular-nums">{formatShortDate(issuedAt)}</div>
                </div>
                <div>
                  <div className={`text-[9px] uppercase tracking-wider ${mutedText}`}>Last Updated</div>
                  <div className="font-mono text-[11px] tabular-nums">{formatShortDate(updatedAt)}</div>
                </div>
                <div>
                  <div className={`text-[9px] uppercase tracking-wider ${mutedText}`}>Issuer</div>
                  <div className="text-[11px] font-semibold">CareerMentor</div>
                </div>
              </div>

              <div className={`text-[9.5px] leading-snug ${mutedText}`}>
                Issued by CareerMentor based on candidate assessments &amp; proof-of-work. Not a
                government-issued ID, academic degree, or accredited professional licence.
              </div>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* BACK IDENTITY CARD — Standard ISO ID-1 (85.60 x 53.98 mm)      */}
        {/* =============================================================== */}
        {showBack && (
          <div
            style={securityGridStyle}
            className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 sm:aspect-[85.6/53.98] sm:p-5 lg:p-6 shadow-md ${singleCardWidthClass} ${shellBg}`}
          >
            <div
              className={`pointer-events-none absolute inset-2.5 rounded-xl border ${
                isLight ? 'border-[#9A7422]/30' : 'border-[#D4AF37]/35'
              }`}
            />

            {/* Top Role / Status Header */}
            <div className="relative flex flex-wrap items-start justify-between gap-2 border-b border-current/15 pb-2">
              <div className="min-w-0">
                <div className={`truncate font-mono text-[11px] font-bold tracking-wider uppercase ${goldText}`}>
                  {roleTitle}
                </div>
                <div className={`truncate text-[10.5px] ${subText}`}>
                  Specialization: {specialization || 'Core Professional Track'} · Verified Ledger Summary
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-mono text-[11px] font-bold tabular-nums ${subText}`}>
                  {credentialId}
                </div>
                <div
                  className={`font-mono text-[9.5px] font-bold uppercase ${
                    credentialStatus === 'revoked'
                      ? 'text-red-400'
                      : credentialStatus === 'expired'
                      ? 'text-amber-400'
                      : emeraldText
                  }`}
                >
                  STATUS: {credentialStatus.toUpperCase()}
                </div>
              </div>
            </div>

            {/* Competencies + Project & Assessment Counts */}
            <div className="relative my-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2 flex-1 min-h-0">
              <div className={`flex flex-col justify-between rounded-xl border p-3 ${panelBg}`}>
                <div className={`text-[9.5px] font-bold uppercase tracking-wider ${mutedText}`}>
                  Key Verified &amp; Assessed Competencies
                </div>
                {verifiedOnlyCompetencies.length === 0 ? (
                  <p className={`my-auto text-[11px] ${mutedText}`}>
                    No verified or assessed competencies recorded for this role yet.
                  </p>
                ) : (
                  <div className="divide-y divide-current/10 text-[11px]">
                    {verifiedOnlyCompetencies.map((c) => (
                      <div key={c.skillName} className="flex items-center justify-between gap-2 py-1">
                        <span className="truncate font-medium">{c.skillName}</span>
                        <span className={`font-mono text-[11px] font-bold tabular-nums ${goldText}`}>
                          {c.demonstratedScore !== null ? `${c.demonstratedScore}%` : '--'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className={`text-[9px] ${mutedText}`}>
                  Claimed resume skills are excluded.
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <div className={`flex-1 rounded-xl border p-3 ${panelBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[9.5px] font-bold uppercase tracking-wider ${mutedText}`}>
                      Evidence-Backed Projects
                    </span>
                    <span className={`font-mono text-[11px] font-bold tabular-nums ${emeraldText}`}>
                      {projectsCount} Total
                    </span>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {projectsSummary.length === 0 ? (
                      <p className={`text-[11px] ${mutedText}`}>No linked project builds yet.</p>
                    ) : (
                      projectsSummary.slice(0, 2).map((line, i) => (
                        <div key={i} className={`truncate text-[11px] ${subText}`}>
                          · {line}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className={`flex-1 rounded-xl border p-3 ${panelBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[9.5px] font-bold uppercase tracking-wider ${mutedText}`}>
                      Completed Assessments
                    </span>
                    <span className={`font-mono text-[11px] font-bold tabular-nums ${tealText}`}>
                      {assessmentsCount} Total
                    </span>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {assessmentSummary.length === 0 ? (
                      <p className={`text-[11px] ${mutedText}`}>No completed assessments published.</p>
                    ) : (
                      assessmentSummary.slice(0, 2).map((line, i) => (
                        <div key={i} className={`truncate text-[11px] ${subText}`}>
                          · {line}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* QR Verification Instructions, Dates, Full Public URL & Disclaimer */}
            <div className={`relative flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border p-3 ${panelBg}`}>
              {qrSrc && (
                <div className="shrink-0 self-start rounded-lg border border-[#D4AF37]/50 bg-white p-1">
                  <img src={qrSrc} alt="Verify URL QR" className="h-14 w-14 sm:h-16 sm:w-16" />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className={`font-mono text-[9.5px] font-bold uppercase tracking-wider ${goldText}`}>
                  QR Verification Instructions &amp; Public Verification URL
                </div>
                <div className={`text-[10px] ${subText}`}>
                  Scan the QR code or open this public link to confirm live credential validity:
                </div>
                <div className="break-all font-mono text-[10.5px] font-semibold leading-tight">
                  {verifyUrl}
                </div>
                <div className={`font-mono text-[9.5px] font-semibold tabular-nums ${tealText}`}>
                  Issuer: CareerMentor Competency Registry · Issued: {formatShortDate(issuedAt)} · Updated:{' '}
                  {formatShortDate(updatedAt)}
                </div>
                <div className={`text-[9px] leading-tight ${mutedText}`}>
                  Issued by CareerMentor based on candidate assessments &amp; proof-of-work. Not a
                  government-issued ID, academic degree, or accredited professional licence.
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
