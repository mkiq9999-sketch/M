import type { CustomThemeConfig } from '../types';

/**
 * New localStorage keys (intentionally distinct from legacy keys).
 */
export const CUSTOM_THEME_STORAGE_KEY = 'sadeed_custom_theme_v2';
export const THEME_MODE_STORAGE_KEY = 'sadeed_theme_mode_v2';
export const PROCESSING_MODE_STORAGE_KEY = 'sadeed_processing_mode_v2';
export const PWA_DISMISSED_STORAGE_KEY = 'sadeed_pwa_dismissed_v2';

export const DEFAULT_THEME_CONFIG: CustomThemeConfig = {
  isDark: false,
  accentColor: '#2563eb',
  bgColor: '',
  textColor: '',
  fontFamily: 'Cairo',
  fontSize: 16,
  cardRadius: '1rem',
  lineHeight: 1.8,
};

export const ACCENT_PRESETS = [
  { id: 'royal', label: 'أزرق ملكي', hex: '#2563eb' },
  { id: 'rock', label: 'أزرق صخري', hex: '#2c4f7c' },
  { id: 'emerald', label: 'أخضر زمردي', hex: '#16a34a' },
  { id: 'purple', label: 'بنفسجي', hex: '#7c3aed' },
  { id: 'bronze', label: 'برونزي', hex: '#b45309' },
  { id: 'crimson', label: 'عنابي', hex: '#b91c1c' },
  { id: 'charcoal', label: 'رمادي فحمي', hex: '#334155' },
] as const;

export const BG_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'pure-white', label: 'أبيض ناصع', value: '#ffffff' },
  { id: 'soft-gray', label: 'رمادي خفيف', value: '#f1f5f9' },
  { id: 'warm-beige', label: 'بيج دافئ', value: '#f5f0e6' },
  { id: 'light-slate', label: 'رمادي فاتح', value: '#e8edf2' },
  { id: 'night-navy', label: 'كحلي ليلي', value: '#0f172a' },
] as const;

export const TEXT_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'charcoal', label: 'أسود فحمي', value: '#0f172a' },
  { id: 'dark-blue', label: 'أزرق داكن', value: '#1e3a5f' },
  { id: 'dark-green', label: 'أخضر داكن', value: '#143d2b' },
  { id: 'warm-brown', label: 'بني دافئ', value: '#422c1b' },
  { id: 'white', label: 'أبيض', value: '#f1f5f9' },
] as const;

export const FONT_OPTIONS = [
  { id: 'Cairo', label: 'Cairo (افتراضي)' },
  { id: 'Tajawal', label: 'Tajawal' },
  { id: 'Almarai', label: 'Almarai' },
  { id: 'Amiri', label: 'Amiri' },
  { id: 'IBM Plex Sans Arabic', label: 'IBM Plex Sans Arabic' },
  { id: 'Dubai', label: 'Dubai' },
  { id: 'Tahoma', label: 'Tahoma' },
  { id: 'Arial', label: 'Arial' },
] as const;

export const FONT_SIZE_OPTIONS = [14, 16, 18, 20] as const;
export const LINE_HEIGHT_OPTIONS = [1.5, 1.8, 2.1] as const;
export const CARD_RADIUS_OPTIONS = [
  { label: 'حاد (0px)', value: '0px' },
  { label: 'خفيف (0.75rem)', value: '0.75rem' },
  { label: 'متوسط (1rem)', value: '1rem' },
  { label: 'واسع (1.5rem)', value: '1.5rem' },
] as const;

function parseHexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return {
    r: Number.parseInt(cleaned.slice(0, 2), 16),
    g: Number.parseInt(cleaned.slice(2, 4), 16),
    b: Number.parseInt(cleaned.slice(4, 6), 16),
  };
}

function adjustHexBrightness(hex: string, factor: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return hex;
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(rgb.r * factor);
  const g = clamp(rgb.g * factor);
  const b = clamp(rgb.b * factor);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return `rgba(37, 99, 235, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function loadCustomTheme(): CustomThemeConfig {
  try {
    const raw = window.localStorage.getItem(CUSTOM_THEME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CustomThemeConfig>;
      return {
        isDark: Boolean(parsed.isDark),
        accentColor:
          typeof parsed.accentColor === 'string' && parseHexToRgb(parsed.accentColor)
            ? parsed.accentColor
            : DEFAULT_THEME_CONFIG.accentColor,
        bgColor: typeof parsed.bgColor === 'string' ? parsed.bgColor : '',
        textColor: typeof parsed.textColor === 'string' ? parsed.textColor : '',
        fontFamily:
          typeof parsed.fontFamily === 'string' && parsed.fontFamily.trim()
            ? parsed.fontFamily
            : DEFAULT_THEME_CONFIG.fontFamily,
        fontSize:
          typeof parsed.fontSize === 'number' &&
          [14, 16, 18, 20].includes(parsed.fontSize)
            ? parsed.fontSize
            : DEFAULT_THEME_CONFIG.fontSize,
        cardRadius:
          typeof parsed.cardRadius === 'string' &&
          ['0px', '0.75rem', '1rem', '1.5rem'].includes(parsed.cardRadius)
            ? parsed.cardRadius
            : DEFAULT_THEME_CONFIG.cardRadius,
        lineHeight:
          typeof parsed.lineHeight === 'number' &&
          [1.5, 1.8, 2.1].includes(parsed.lineHeight)
            ? parsed.lineHeight
            : DEFAULT_THEME_CONFIG.lineHeight,
      };
    }

    const mode = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (mode === 'dark' || mode === 'light') {
      return { ...DEFAULT_THEME_CONFIG, isDark: mode === 'dark' };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_THEME_CONFIG };
}

export function saveCustomTheme(config: CustomThemeConfig): boolean {
  try {
    window.localStorage.setItem(CUSTOM_THEME_STORAGE_KEY, JSON.stringify(config));
    window.localStorage.setItem(
      THEME_MODE_STORAGE_KEY,
      config.isDark ? 'dark' : 'light',
    );
    return true;
  } catch {
    return false;
  }
}

export function resetCustomThemeStorage(): void {
  try {
    window.localStorage.removeItem(CUSTOM_THEME_STORAGE_KEY);
    window.localStorage.removeItem(THEME_MODE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Applies the active theme configuration directly as CSS custom properties on :root / .dark.
 * Ensures changing --pr updates primary buttons, headings, badges, and focus rings globally.
 */
export function applyCustomThemeToDocument(config: CustomThemeConfig): void {
  const root = document.documentElement;
  if (config.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const effectiveAccent =
    config.accentColor && parseHexToRgb(config.accentColor)
      ? config.accentColor
      : config.isDark
        ? '#7da6d9'
        : '#2563eb';

  const hoverFactor = config.isDark ? 0.88 : 0.84;
  const softAlpha = config.isDark ? 0.14 : 0.09;
  const ringAlpha = config.isDark ? 0.28 : 0.25;

  root.style.setProperty('--pr', effectiveAccent);
  root.style.setProperty('--pr-hover', adjustHexBrightness(effectiveAccent, hoverFactor));
  root.style.setProperty('--pr-soft', hexToRgba(effectiveAccent, softAlpha));
  root.style.setProperty('--focus-ring', hexToRgba(effectiveAccent, ringAlpha));

  if (config.bgColor && parseHexToRgb(config.bgColor)) {
    root.style.setProperty('--bg', config.bgColor);
  } else {
    root.style.removeProperty('--bg');
  }

  if (config.textColor && parseHexToRgb(config.textColor)) {
    root.style.setProperty('--tx', config.textColor);
  } else {
    root.style.removeProperty('--tx');
  }

  const safeFont = config.fontFamily || 'Cairo';
  root.style.setProperty('--app-font', `"${safeFont}", Tahoma, Arial, sans-serif`);
  root.style.setProperty('--app-font-size', `${config.fontSize}px`);
  root.style.setProperty('--app-line-height', String(config.lineHeight));
  root.style.setProperty('--card-radius', config.cardRadius);
}
