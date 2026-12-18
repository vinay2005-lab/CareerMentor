import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { ApiError, apiFetch } from '../api';
import { StaffAccessCard } from './StaffAccessCard';

interface TelemetryResponse {
  activePrimaryModel: string;
  fallbackModel: string;
  sanitizerRulesActive: number;
  injectionDirectivesNeutralized: number;
  aggregate: {
    totalRuns: number;
    avgLatencyMs: number;
    fallbackRuns: number;
    totalCostUsd: number;
  };
  recentRuns: Array<{
    id: string;
    purpose: string;
    prompt_version: string;
    model: string;
    input_hash: string;
    latency_ms: number;
    cost: number;
    created_at: string;
  }>;
  recentAudit: Array<{
    id: string;
    action: string;
    entity: string;
    entity_ref: string;
    at: string;
  }>;
}

interface SystemTelemetryDrawerProps {
  open: boolean;
  onClose: () => void;
  onRequestSignIn?: () => void;
  onRoleUpdated?: () => void;
}

export const SystemTelemetryDrawer: React.FC<SystemTelemetryDrawerProps> = ({
  open,
  onClose,
  onRequestSignIn,
  onRoleUpdated,
}) => {
  const [data, setData] = useState<TelemetryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authStatusError, setAuthStatusError] = useState<401 | 403 | null>(null);

  const loadTelemetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAuthStatusError(null);
    try {
      const res = await apiFetch<TelemetryResponse>('/telemetry');
      setData(res);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthStatusError(err.status);
        setData(null);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load system telemetry.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadTelemetry();
    }
  }, [open, loadTelemetry]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="telemetry-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-blue-700" />
            <div>
              <h2 id="telemetry-drawer-title" className="font-display text-base font-bold text-slate-900">
                System Telemetry & Security Inspector
              </h2>
              <p className="text-[11px] text-slate-500">
                Live model latency, fallback routing, SHA-256 input hashes, and sanitized prompt events.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadTelemetry}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close System Telemetry Drawer"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {authStatusError ? (
            <StaffAccessCard
              title="Staff Telemetry Access Required"
              isUnauthenticated={authStatusError === 401}
              onRequestSignIn={() => {
                onClose();
                onRequestSignIn?.();
              }}
              onUnlocked={() => {
                onRoleUpdated?.();
                void loadTelemetry();
              }}
            />
          ) : (
            error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                {error}
              </div>
            )
          )}

          {data && (
            <>
              {/* Active Model & Sanitizer KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">Total AI Runs</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
                    {data.aggregate.totalRuns}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500 truncate">
                    {data.aggregate.fallbackRuns} fallback hits
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">Avg Latency</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
                    {data.aggregate.avgLatencyMs} ms
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">Gateway timed</div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">Estimated Cost</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
                    ${data.aggregate.totalCostUsd.toFixed(4)}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">USD total</div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-[11px] text-slate-500">Prompt Sanitizer</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-amber-700">
                    {data.injectionDirectivesNeutralized}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    [FILTERED_DIRECTIVE]
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">Primary Model: </span>
                  <span className="font-mono">{data.activePrimaryModel}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Auto-Fallback: </span>
                  <span className="font-mono">{data.fallbackModel}</span>
                </div>
              </div>

              {/* Recent AI Runs Table */}
              <div className="space-y-2.5">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Recent AI Gateway Runs (ai_runs)
                </h3>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Purpose</th>
                        <th className="px-3 py-2 font-medium">Model</th>
                        <th className="px-3 py-2 font-medium">Latency</th>
                        <th className="px-3 py-2 font-medium">Cost</th>
                        <th className="px-3 py-2 font-medium">SHA-256 Hash</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.recentRuns.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                            No AI runs logged yet.
                          </td>
                        </tr>
                      ) : (
                        data.recentRuns.map((run) => {
                          const isFallback = run.model !== 'gemini-4-hydrogen';
                          return (
                            <tr key={run.id} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-900">
                                {run.purpose}
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                    isFallback
                                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  }`}
                                >
                                  {run.model}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-700">
                                {run.latency_ms} ms
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-700">
                                ${Number(run.cost ?? 0).toFixed(4)}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                                {run.input_hash ? `${run.input_hash.slice(0, 14)}…` : '--'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Recent Audit Logs */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-slate-500" />
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Security & Pipeline Audit Trail (audit_logs)
                  </h3>
                </div>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                  {data.recentAudit.length === 0 ? (
                    <div className="px-4 py-4 text-center text-slate-500">No audit events recorded yet.</div>
                  ) : (
                    data.recentAudit.map((evt) => (
                      <div key={evt.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-800">{evt.action}</span>
                          <span className="text-slate-500 ml-2">
                            {evt.entity} · <span className="font-mono">{evt.entity_ref || '--'}</span>
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {evt.at}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
