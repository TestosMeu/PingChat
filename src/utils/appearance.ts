import type { AccentColor, ChatFontSize, ThemeMode } from '../types';

interface AccentPalette {
  accent: string;
  hover: string;
  contrast: string;
  darkBubble: string;
  lightBubble: string;
  lightBubbleText: string;
  rgb: string;
}

export interface AccentOption {
  id: AccentColor;
  label: string;
  swatch: string;
  dark: AccentPalette;
  light: AccentPalette;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#07c160',
    dark: {
      accent: '#07c160',
      hover: '#06ad56',
      contrast: '#ffffff',
      darkBubble: '#2a9d5c',
      lightBubble: '#95ec69',
      lightBubbleText: '#111111',
      rgb: '7, 193, 96',
    },
    light: {
      accent: '#07c160',
      hover: '#06ad56',
      contrast: '#ffffff',
      darkBubble: '#2a9d5c',
      lightBubble: '#95ec69',
      lightBubbleText: '#111111',
      rgb: '7, 193, 96',
    },
  },
  {
    id: 'teal',
    label: 'Teal',
    swatch: '#14b8a6',
    dark: {
      accent: '#14b8a6',
      hover: '#0d9488',
      contrast: '#052220',
      darkBubble: '#178f83',
      lightBubble: '#9be9df',
      lightBubbleText: '#0b2b27',
      rgb: '20, 184, 166',
    },
    light: {
      accent: '#0f9e8f',
      hover: '#0d897c',
      contrast: '#ffffff',
      darkBubble: '#178f83',
      lightBubble: '#9be9df',
      lightBubbleText: '#0b2b27',
      rgb: '15, 158, 143',
    },
  },
  {
    id: 'blue',
    label: 'Ocean',
    swatch: '#3b82f6',
    dark: {
      accent: '#3b82f6',
      hover: '#2563eb',
      contrast: '#ffffff',
      darkBubble: '#2f6fce',
      lightBubble: '#b7d4ff',
      lightBubbleText: '#0b1b33',
      rgb: '59, 130, 246',
    },
    light: {
      accent: '#2563eb',
      hover: '#1d4ed8',
      contrast: '#ffffff',
      darkBubble: '#2f6fce',
      lightBubble: '#b7d4ff',
      lightBubbleText: '#0b1b33',
      rgb: '37, 99, 235',
    },
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: '#8b5cf6',
    dark: {
      accent: '#8b5cf6',
      hover: '#7c3aed',
      contrast: '#ffffff',
      darkBubble: '#6f48cc',
      lightBubble: '#d6c6ff',
      lightBubbleText: '#1b1233',
      rgb: '139, 92, 246',
    },
    light: {
      accent: '#7c3aed',
      hover: '#6d28d9',
      contrast: '#ffffff',
      darkBubble: '#6f48cc',
      lightBubble: '#d6c6ff',
      lightBubbleText: '#1b1233',
      rgb: '124, 58, 237',
    },
  },
  {
    id: 'rose',
    label: 'Rose',
    swatch: '#f43f5e',
    dark: {
      accent: '#f43f5e',
      hover: '#e11d48',
      contrast: '#ffffff',
      darkBubble: '#c93855',
      lightBubble: '#ffc2cf',
      lightBubbleText: '#330b14',
      rgb: '244, 63, 94',
    },
    light: {
      accent: '#e11d48',
      hover: '#be123c',
      contrast: '#ffffff',
      darkBubble: '#c93855',
      lightBubble: '#ffc2cf',
      lightBubbleText: '#330b14',
      rgb: '225, 29, 72',
    },
  },
  {
    id: 'amber',
    label: 'Amber',
    swatch: '#d97706',
    dark: {
      accent: '#d97706',
      hover: '#b45309',
      contrast: '#ffffff',
      darkBubble: '#9a4b0c',
      lightBubble: '#ffe0a3',
      lightBubbleText: '#2b1a00',
      rgb: '217, 119, 6',
    },
    light: {
      accent: '#b45309',
      hover: '#92400e',
      contrast: '#ffffff',
      darkBubble: '#9a4b0c',
      lightBubble: '#ffe0a3',
      lightBubbleText: '#2b1a00',
      rgb: '180, 83, 9',
    },
  },
];

export const FONT_SIZE_OPTIONS: {
  id: ChatFontSize;
  label: string;
  px: string;
}[] = [
  { id: 'compact', label: 'Compact', px: '13px' },
  { id: 'comfortable', label: 'Standard', px: '14.5px' },
  { id: 'large', label: 'Large', px: '16px' },
];

export function resolveThemeMode(
  theme: ThemeMode | undefined,
  prefersDark?: boolean,
): 'dark' | 'light' {
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  const dark =
    prefersDark ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  return dark ? 'dark' : 'light';
}

export function getAccentOption(id: AccentColor | undefined): AccentOption {
  return ACCENT_OPTIONS.find((option) => option.id === id) || ACCENT_OPTIONS[0];
}

export function clampUiScale(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 100;
  return Math.max(80, Math.min(140, Math.round(value)));
}

export function clampTextScale(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 100;
  return Math.max(80, Math.min(140, Math.round(value)));
}

/** Current global UI zoom factor (1 = 100%). */
export function getUiScale(): number {
  if (typeof document === 'undefined') return 1;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--ui-scale');
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * Display size scales the whole body with CSS zoom. Typography is divided by
 * that zoom so Display Size only changes layout/control dimensions while Text
 * Size only changes the rendered text size.
 */
export function getFontScale(uiScalePercent: number, textScalePercent: number): number {
  const ui = clampUiScale(uiScalePercent) / 100;
  const text = clampTextScale(textScalePercent) / 100;
  return text / ui;
}

export function applyAppearance(settings: {
  theme?: ThemeMode;
  accentColor?: AccentColor;
  chatFontSize?: ChatFontSize;
  uiScale?: number;
  textScale?: number;
  wallpaperDim?: number;
}): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const resolvedTheme = resolveThemeMode(settings.theme);
  const accent = getAccentOption(settings.accentColor);
  const palette = accent[resolvedTheme];
  const fontSize = FONT_SIZE_OPTIONS.find((f) => f.id === settings.chatFontSize) || FONT_SIZE_OPTIONS[1];
  const dimRaw = typeof settings.wallpaperDim === 'number' ? settings.wallpaperDim : 32;
  const dim = Math.max(0, Math.min(70, dimRaw)) / 100;
  const uiScale = clampUiScale(settings.uiScale);
  const textScale = clampTextScale(settings.textScale);
  const uiFactor = uiScale / 100;
  const textFactor = textScale / 100;
  const fontScale = getFontScale(uiScale, textScale);
  // Bubble size is an explicit chat-bubble override: keep it at the chosen
  // visual size, compensating only for the body zoom (never for Text Size).
  const chatFontSize = parseFloat(fontSize.px) / uiFactor;

  root.setAttribute('data-theme', resolvedTheme);
  root.setAttribute('data-accent', accent.id);
  root.setAttribute('data-chat-font', fontSize.id);
  root.style.setProperty('--wechat-green', palette.accent);
  root.style.setProperty('--wechat-green-hover', palette.hover);
  root.style.setProperty('--accent-contrast', palette.contrast);
  root.style.setProperty('--accent-rgb', palette.rgb);
  root.style.setProperty('--bubble-user-bg', resolvedTheme === 'dark' ? palette.darkBubble : palette.lightBubble);
  root.style.setProperty(
    '--bubble-user-text',
    resolvedTheme === 'dark' ? '#ffffff' : palette.lightBubbleText,
  );
  root.style.setProperty('--chat-font-size', `${chatFontSize}px`);
  root.style.setProperty('--ui-scale', String(uiFactor));
  root.style.setProperty('--text-scale', String(textFactor));
  root.style.setProperty('--font-scale', String(fontScale));
  root.style.setProperty('--wallpaper-dim', dim.toFixed(2));

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolvedTheme === 'dark' ? '#111111' : '#ededed');
  }
}
