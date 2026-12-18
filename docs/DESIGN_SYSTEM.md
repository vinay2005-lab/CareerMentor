# CareerMentor 3.0 — Design System Specification

## 1. Overview & Philosophy
CareerMentor 3.0 establishes a modern, premium AI SaaS aesthetic inspired by industry benchmarks such as Linear, Vercel, Stripe, and Raycast. It replaces traditional corporate boxed cards and heavy rectangular borders with a sophisticated, minimalist interface featuring deep forest green tones, dark charcoal slate neutrals, subtle emerald accents, glassmorphic surfaces, and refined typography.

## 2. Typography Hierarchy
- **Display Typography**: `Plus Jakarta Sans` or `Inter`, font-weight 700/800, tight tracking (`tracking-tight`).
- **Page Headings**: `text-2xl` to `text-3xl`, font-weight 600, high contrast.
- **Section Headings**: `text-lg` to `text-xl`, font-weight 600.
- **Body Text**: `text-sm` to `text-base`, leading relaxed, neutral secondary text colors (`text-slate-300` / `text-slate-600`).
- **Monospace Technical & Metrics**: `font-mono`, tracking-wider, for WPM, tokens, code snippets, timestamps, and commit hashes.

## 3. Color Palette & Themes
Supported professional themes:
1. **Forest Ledger** (Default): Deep forest green (`#0e1f18`), emerald highlights (`#10b981`), charcoal surfaces (`#13221b`).
2. **Midnight Ink**: Deep obsidian (`#0b0f19`), electric indigo accents (`#6366f1`), slate panels (`#111827`).
3. **Slate Studio**: Modern professional slate (`#0f172a`), teal highlights (`#14b8a6`), subtle borders (`#334155`).
4. **Editorial Ivory**: Clean warm neutral (`#fafaf9`), rich dark charcoal text (`#1c1917`), emerald badges (`#059669`).

## 4. UI Component Library
- **Surfaces**: `backdrop-blur-xl bg-slate-900/60 border border-slate-800/80 rounded-2xl shadow-2xl`
- **Buttons**: Micro-pill and rounded-xl variants with subtle hover glows, scale transitions, and disabled states.
- **Badges & Tags**: Soft translucent background fills with matching accent text and indicator dots.
- **Modals & Drawers**: Backdrop blur, smooth slide-in/scale-in animations, accessible focus traps, and ESC key dismissal.
