import React from 'react';
import { Accessibility, Check, X } from 'lucide-react';
import type { AccessibilitySettings } from '../theme';

interface AccessibilityControlsModalProps {
  open: boolean;
  settings: AccessibilitySettings;
  onChange: (next: AccessibilitySettings) => void;
  onClose: () => void;
}

export const AccessibilityControlsModal: React.FC<AccessibilityControlsModalProps> = ({
  open,
  settings,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="a11y-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Accessibility className="h-4 w-4 text-blue-700" />
            <div>
              <h2 id="a11y-modal-title" className="font-display text-base font-bold text-slate-900">
                Accessibility &amp; Display Settings
              </h2>
              <p className="text-[11px] text-slate-500">
                WCAG 2.2 AA preferences stored locally in your browser
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close accessibility settings"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-xs">
          <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 px-3.5 py-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-slate-900">High Contrast Mode</div>
              <div className="text-[11px] text-slate-500">
                Strengthens borders, secondary text legibility, and keyboard focus rings.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.highContrast}
              onChange={(e) => onChange({ ...settings, highContrast: e.target.checked })}
              className="h-4 w-4 accent-blue-700"
            />
          </label>

          <div className="rounded-lg border border-slate-200 px-3.5 py-3 space-y-2">
            <div className="font-semibold text-slate-900">Base Text Scale</div>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'normal', label: 'Standard (16px)' },
                { id: 'large', label: 'Large (17.5px)' },
                { id: 'xlarge', label: 'Extra Large (19px)' },
              ] as const).map((opt) => {
                const active = settings.fontScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ ...settings, fontScale: opt.id })}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-blue-700 bg-blue-50 text-blue-900 font-semibold'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {active && <Check className="h-3 w-3 text-blue-700 shrink-0" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 px-3.5 py-3 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-slate-900">Reduced Motion</div>
              <div className="text-[11px] text-slate-500">
                Minimizes transitions and scrolling animations across all screens.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => onChange({ ...settings, reducedMotion: e.target.checked })}
              className="h-4 w-4 accent-blue-700"
            />
          </label>
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => onChange({ highContrast: false, fontScale: 'normal', reducedMotion: false })}
            className="text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            Reset defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
