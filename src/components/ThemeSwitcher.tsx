import React, { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { PLATFORM_THEMES, type ThemeId } from '../theme';

interface ThemeSwitcherProps {
  currentTheme: ThemeId;
  onChangeTheme: (theme: ThemeId) => void;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  currentTheme,
  onChangeTheme,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const active = PLATFORM_THEMES.find((t) => t.id === currentTheme) ?? PLATFORM_THEMES[0];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Switch platform theme (current: ${active.name})`}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
      >
        <Palette className="h-3.5 w-3.5 text-blue-700 shrink-0" />
        <span className="hidden sm:inline">{active.name}</span>
        <span
          className="h-2.5 w-2.5 rounded-xs border border-slate-300 shrink-0"
          style={{ backgroundColor: active.accentSwatch }}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Platform Themes"
          className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg z-50 space-y-1"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Platform Theme
          </div>
          {PLATFORM_THEMES.map((t) => {
            const isSelected = t.id === currentTheme;
            return (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => {
                  onChangeTheme(t.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  isSelected ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex items-center overflow-hidden rounded-md border border-slate-300 shrink-0">
                    <span className="h-5 w-2.5" style={{ backgroundColor: t.bgSwatch }} />
                    <span className="h-5 w-2.5" style={{ backgroundColor: t.accentSwatch }} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{t.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{t.tagline}</div>
                  </div>
                </div>
                {isSelected && <Check className="h-3.5 w-3.5 text-blue-700 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
