export type ThemeId = 'slate-studio' | 'midnight-ink' | 'editorial-ivory' | 'forest-sage';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  tagline: string;
  bgSwatch: string;
  surfaceSwatch: string;
  accentSwatch: string;
}

export const PLATFORM_THEMES: ThemeOption[] = [
  {
    id: 'slate-studio',
    name: 'Slate Studio',
    tagline: 'Crisp light architectural slate',
    bgSwatch: '#f8fafc',
    surfaceSwatch: '#ffffff',
    accentSwatch: '#1d4ed8',
  },
  {
    id: 'midnight-ink',
    name: 'Midnight Ink',
    tagline: 'Focused dark obsidian workspace',
    bgSwatch: '#0b1120',
    surfaceSwatch: '#111a2b',
    accentSwatch: '#3b82f6',
  },
  {
    id: 'editorial-ivory',
    name: 'Editorial Ivory',
    tagline: 'Warm paper with amber accent',
    bgSwatch: '#f7f3eb',
    surfaceSwatch: '#fffdf8',
    accentSwatch: '#b45309',
  },
  {
    id: 'forest-sage',
    name: 'Forest Ledger',
    tagline: 'Calm botanical sage & teal',
    bgSwatch: '#f1f5f3',
    surfaceSwatch: '#fbfdfc',
    accentSwatch: '#0f766e',
  },
];

const THEME_STORAGE_KEY = 'careermentor_theme';

export function getInitialTheme(): ThemeId {
  if (typeof window === 'undefined') return 'slate-studio';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
    if (saved && PLATFORM_THEMES.some((t) => t.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage restriction
  }
  return 'slate-studio';
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage restriction
    }
  }
}

export interface AccessibilitySettings {
  highContrast: boolean;
  fontScale: 'normal' | 'large' | 'xlarge';
  reducedMotion: boolean;
}

const A11Y_STORAGE_KEY = 'careermentor_a11y';

export function getInitialAccessibility(): AccessibilitySettings {
  const defaults: AccessibilitySettings = {
    highContrast: false,
    fontScale: 'normal',
    reducedMotion: false,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AccessibilitySettings>;
    return {
      highContrast: Boolean(parsed.highContrast),
      fontScale:
        parsed.fontScale === 'large' || parsed.fontScale === 'xlarge'
          ? parsed.fontScale
          : 'normal',
      reducedMotion: Boolean(parsed.reducedMotion),
    };
  } catch {
    return defaults;
  }
}

export function applyAccessibility(settings: AccessibilitySettings): void {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (settings.highContrast) {
      root.setAttribute('data-contrast', 'high');
    } else {
      root.removeAttribute('data-contrast');
    }
    if (settings.fontScale !== 'normal') {
      root.setAttribute('data-text-scale', settings.fontScale);
    } else {
      root.removeAttribute('data-text-scale');
    }
    if (settings.reducedMotion) {
      root.setAttribute('data-motion', 'reduced');
    } else {
      root.removeAttribute('data-motion');
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage restriction
    }
  }
}

