import type {
  ColorStyleMode,
  ContentWidthMode,
  CustomThemeConfig,
  SidebarWidthMode,
  UiDensityMode,
} from '../types.ts';

export const CUSTOM_THEME_STORAGE_KEY = 'sadeed_custom_theme_v2';
export const THEME_MODE_STORAGE_KEY = 'sadeed_theme_mode_v2';
export const PROCESSING_MODE_STORAGE_KEY = 'sadeed_processing_mode_v2';
export const PWA_DISMISSED_STORAGE_KEY = 'sadeed_pwa_dismissed_v2';

export interface ReadyThemePreset {
  id: string;
  label: string;
  isDark: boolean;
  accentColor: string;
  bgColor: string;
  textColor: string;
  colorStyle: ColorStyleMode;
  previewSurface: string;
  previewCanvas: string;
}

export const DEFAULT_THEME_CONFIG: CustomThemeConfig = {
  isDark: false,
  accentColor: '#1b4f82',
  bgColor: '',
  textColor: '',
  fieldBgColor: '',
  fieldBorderColor: '',
  buttonColor: '',
  buttonTextColor: '',
  colorStyle: 'calm',
  fontFamily: 'IBM Plex Sans Arabic',
  fontSize: 16,
  inputFontSize: 16,
  density: 'comfortable',
  sidebarWidth: 'normal',
  contentWidth: 'balanced',
  cardRadius: '0.75rem',
  lineHeight: 1.7,
  showSecondaryInfo: true,
  showSidebarClock: false,
  showNavCounts: true,
  presetId: 'official-slate',
};

export const THEME_PRESETS: ReadyThemePreset[] = [
  {
    id: 'official-slate',
    label: 'أزرق رسمي',
    isDark: false,
    accentColor: '#1b4f82',
    bgColor: '#edf2f7',
    textColor: '',
    colorStyle: 'calm',
    previewSurface: '#ffffff',
    previewCanvas: '#edf2f7',
  },
  {
    id: 'classic-light',
    label: 'كلاسيكي هادئ',
    isDark: false,
    accentColor: '#2563eb',
    bgColor: '#f3f6fb',
    textColor: '',
    colorStyle: 'calm',
    previewSurface: '#ffffff',
    previewCanvas: '#f3f6fb',
  },
  {
    id: 'emerald-calm',
    label: 'زمردي وقور',
    isDark: false,
    accentColor: '#146c53',
    bgColor: '#eff5f2',
    textColor: '',
    colorStyle: 'calm',
    previewSurface: '#ffffff',
    previewCanvas: '#eff5f2',
  },
  {
    id: 'warm-sand',
    label: 'رملي دافئ',
    isDark: false,
    accentColor: '#8c5a2b',
    bgColor: '#f5f1e8',
    textColor: '#261f17',
    colorStyle: 'calm',
    previewSurface: '#fcfbf8',
    previewCanvas: '#f5f1e8',
  },
  {
    id: 'burgundy-formal',
    label: 'عنابي معتمد',
    isDark: false,
    accentColor: '#7f2433',
    bgColor: '#f5f1f2',
    textColor: '',
    colorStyle: 'calm',
    previewSurface: '#ffffff',
    previewCanvas: '#f5f1f2',
  },
  {
    id: 'deep-night',
    label: 'ليلي عميق',
    isDark: true,
    accentColor: '#5b9be0',
    bgColor: '#0b1119',
    textColor: '',
    colorStyle: 'calm',
    previewSurface: '#151e2b',
    previewCanvas: '#0b1119',
  },
];

export const ACCENT_PRESETS = [
  { id: 'official', label: 'أزرق رسمي', hex: '#1b4f82' },
  { id: 'royal', label: 'أزرق واضح', hex: '#2563eb' },
  { id: 'emerald', label: 'زمردي', hex: '#146c53' },
  { id: 'slate', label: 'رمادي فولاذي', hex: '#334155' },
  { id: 'bronze', label: 'برونزي دافئ', hex: '#8c5a2b' },
  { id: 'burgundy', label: 'عنابي', hex: '#7f2433' },
  { id: 'indigo', label: 'نيلي هادئ', hex: '#4338ca' },
] as const;

export const LIGHT_BG_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'crisp', label: 'أبيض صريح', value: '#f8fafc' },
  { id: 'slate', label: 'رمادي مزرق', value: '#edf2f7' },
  { id: 'sage', label: 'أخضر خافت', value: '#eef5f1' },
  { id: 'sand', label: 'دافئ خفيف', value: '#f5f1e8' },
] as const;

export const DARK_BG_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'obsidian', label: 'كحلي عميق', value: '#0b1119' },
  { id: 'charcoal', label: 'فحمي متوازن', value: '#13161b' },
  { id: 'forest', label: 'داكن زمردي', value: '#0f1714' },
  { id: 'midnight', label: 'أسود مزرق', value: '#090e14' },
] as const;

export const BG_PRESETS = LIGHT_BG_PRESETS;

export const TEXT_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'charcoal', label: 'أسود فحمي', value: '#0f172a' },
  { id: 'dark-blue', label: 'أزرق داكن', value: '#172c46' },
  { id: 'warm-brown', label: 'بني داكن', value: '#261f17' },
  { id: 'soft-white', label: 'أبيض واضح', value: '#edf2f9' },
] as const;

export const FONT_OPTIONS = [
  { id: 'IBM Plex Sans Arabic', label: 'IBM Plex Sans Arabic (موصى به)' },
  { id: 'Cairo', label: 'Cairo' },
  { id: 'Tajawal', label: 'Tajawal' },
  { id: 'Almarai', label: 'Almarai' },
  { id: 'Amiri', label: 'Amiri' },
  { id: 'Noto Kufi Arabic', label: 'Noto Kufi Arabic' },
  { id: 'Noto Sans Arabic', label: 'Noto Sans Arabic' },
  { id: 'Tahoma', label: 'Tahoma' },
] as const;

export const FONT_SIZE_OPTIONS = [14, 15, 16, 17, 18, 20] as const;
export const INPUT_FONT_SIZE_OPTIONS = [14, 15, 16, 17, 18, 20] as const;
export const LINE_HEIGHT_OPTIONS = [1.5, 1.7, 1.85, 2.0] as const;

export const CARD_RADIUS_OPTIONS = [
  { label: 'حاد', value: '0px' },
  { label: 'خفيف', value: '8px' },
  { label: 'متوازن', value: '0.75rem' },
  { label: 'ناعم', value: '16px' },
  { label: 'واسع', value: '22px' },
] as const;

export const SIDEBAR_WIDTH_MAP: Record<SidebarWidthMode, string> = {
  compact: '228px',
  normal: '264px',
  wide: '300px',
};

export const SIDEBAR_WIDTH_OPTIONS: Array<{ id: SidebarWidthMode; label: string }> = [
  { id: 'compact', label: 'ضيقة' },
  { id: 'normal', label: 'متوسطة' },
  { id: 'wide', label: 'واسعة' },
];

export const CONTENT_WIDTH_OPTIONS: Array<{ id: ContentWidthMode; label: string }> = [
  { id: 'narrow', label: 'مركّزة' },
  { id: 'balanced', label: 'متوازنة' },
  { id: 'wide', label: 'كاملة' },
];

export const DENSITY_OPTIONS: Array<{ id: UiDensityMode; label: string }> = [
  { id: 'comfortable', label: 'مريحة' },
  { id: 'compact', label: 'مدمجة' },
];

export const COLOR_STYLE_OPTIONS: Array<{ id: ColorStyleMode; label: string }> = [
  { id: 'calm', label: 'هادئ' },
  { id: 'vivid', label: 'واضح' },
];

export const MIN_FONT_SIZE = 12;
export const MAX_FONT_SIZE = 24;
export const MIN_LINE_HEIGHT = 1.2;
export const MAX_LINE_HEIGHT = 2.5;
export const MIN_RADIUS_PX = 0;
export const MAX_RADIUS_PX = 32;

const SAFE_FONT_NAME_RE = /^[a-zA-Z0-9\u0600-\u06FF\s_-]{1,60}$/;

function normalizeHexColor(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const short = trimmed.match(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  }
  return '';
}

function sanitizeFontFamily(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_THEME_CONFIG.fontFamily;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned || !SAFE_FONT_NAME_RE.test(cleaned)) {
    return DEFAULT_THEME_CONFIG.fontFamily;
  }
  return cleaned;
}

function sanitizeCardRadius(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_THEME_CONFIG.cardRadius;
  const trimmed = raw.trim().toLowerCase();
  const pxMatch = trimmed.match(/^(\d{1,2}(?:\.\d{1,2})?)px$/);
  if (pxMatch) {
    const val = Number(pxMatch[1]);
    if (Number.isFinite(val) && val >= MIN_RADIUS_PX && val <= MAX_RADIUS_PX) {
      return `${Math.round(val)}px`;
    }
    return DEFAULT_THEME_CONFIG.cardRadius;
  }
  const remMatch = trimmed.match(/^(\d(?:\.\d{1,2})?)rem$/);
  if (remMatch) {
    const val = Number(remMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 2) {
      return trimmed;
    }
    return DEFAULT_THEME_CONFIG.cardRadius;
  }
  return DEFAULT_THEME_CONFIG.cardRadius;
}

export function cardRadiusToPx(cardRadius: string): number {
  const trimmed = String(cardRadius || '').trim().toLowerCase();
  if (trimmed.endsWith('px')) {
    const n = Number.parseFloat(trimmed);
    return Number.isFinite(n) ? Math.max(0, Math.min(MAX_RADIUS_PX, Math.round(n))) : 12;
  }
  if (trimmed.endsWith('rem')) {
    const n = Number.parseFloat(trimmed);
    return Number.isFinite(n)
      ? Math.max(0, Math.min(MAX_RADIUS_PX, Math.round(n * 16)))
      : 12;
  }
  return 12;
}

function parseHexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return {
    r: Number.parseInt(cleaned.slice(0, 2), 16),
    g: Number.parseInt(cleaned.slice(2, 4), 16),
    b: Number.parseInt(cleaned.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

function adjustHexBrightness(hex: string, factor: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return hex;
  return rgbToHex(rgb.r * factor, rgb.g * factor, rgb.b * factor);
}

function shiftHexLightness(hex: string, delta: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return hex;
  return rgbToHex(rgb.r + delta, rgb.g + delta, rgb.b + delta);
}

function hexLuminance(hex: string): number {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return 0.5;
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function hexToRgba(hex: string, alpha: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return `rgba(27, 79, 130, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

/**
 * Gently tone down vivid hex accents in calm mode without washing them out.
 */
function softenHex(hex: string, amount: number, isDark: boolean): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return hex;
  const neutral = isDark ? { r: 155, g: 168, b: 185 } : { r: 78, g: 92, b: 108 };
  return rgbToHex(
    rgb.r * (1 - amount) + neutral.r * amount,
    rgb.g * (1 - amount) + neutral.g * amount,
    rgb.b * (1 - amount) + neutral.b * amount,
  );
}

function userThemeStorageKey(userKey?: string): string {
  if (!userKey || userKey === 'local') return CUSTOM_THEME_STORAGE_KEY;
  return `${CUSTOM_THEME_STORAGE_KEY}:${userKey}`;
}

export function sanitizeThemeConfig(raw: unknown): CustomThemeConfig {
  const parsed = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const isDark = Boolean(parsed.isDark);
  const colorStyle: ColorStyleMode = parsed.colorStyle === 'vivid' ? 'vivid' : 'calm';
  const density: UiDensityMode = parsed.density === 'compact' ? 'compact' : 'comfortable';
  const sidebarWidth: SidebarWidthMode =
    parsed.sidebarWidth === 'compact' || parsed.sidebarWidth === 'wide'
      ? parsed.sidebarWidth
      : 'normal';
  const contentWidth: ContentWidthMode =
    parsed.contentWidth === 'narrow' || parsed.contentWidth === 'wide'
      ? parsed.contentWidth
      : 'balanced';

  const rawFontSize = typeof parsed.fontSize === 'number' ? parsed.fontSize : Number.NaN;
  const fontSize =
    Number.isFinite(rawFontSize) && rawFontSize >= MIN_FONT_SIZE && rawFontSize <= MAX_FONT_SIZE
      ? Math.round(rawFontSize * 2) / 2
      : DEFAULT_THEME_CONFIG.fontSize;

  const rawInputSize =
    typeof parsed.inputFontSize === 'number' ? parsed.inputFontSize : Number.NaN;
  const inputFontSize =
    Number.isFinite(rawInputSize) &&
    rawInputSize >= MIN_FONT_SIZE &&
    rawInputSize <= MAX_FONT_SIZE
      ? Math.round(rawInputSize * 2) / 2
      : Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, fontSize));

  const rawLineHeight = typeof parsed.lineHeight === 'number' ? parsed.lineHeight : Number.NaN;
  const lineHeight =
    Number.isFinite(rawLineHeight) &&
    rawLineHeight >= MIN_LINE_HEIGHT &&
    rawLineHeight <= MAX_LINE_HEIGHT
      ? Math.round(rawLineHeight * 100) / 100
      : DEFAULT_THEME_CONFIG.lineHeight;

  return {
    isDark,
    accentColor: normalizeHexColor(parsed.accentColor) || DEFAULT_THEME_CONFIG.accentColor,
    bgColor: normalizeHexColor(parsed.bgColor),
    textColor: normalizeHexColor(parsed.textColor),
    fieldBgColor: normalizeHexColor(parsed.fieldBgColor),
    fieldBorderColor: normalizeHexColor(parsed.fieldBorderColor),
    buttonColor: normalizeHexColor(parsed.buttonColor),
    buttonTextColor: normalizeHexColor(parsed.buttonTextColor),
    colorStyle,
    fontFamily: sanitizeFontFamily(parsed.fontFamily),
    fontSize,
    inputFontSize,
    density,
    sidebarWidth,
    contentWidth,
    cardRadius: sanitizeCardRadius(parsed.cardRadius),
    lineHeight,
    showSecondaryInfo:
      typeof parsed.showSecondaryInfo === 'boolean'
        ? parsed.showSecondaryInfo
        : DEFAULT_THEME_CONFIG.showSecondaryInfo,
    showSidebarClock:
      typeof parsed.showSidebarClock === 'boolean'
        ? parsed.showSidebarClock
        : DEFAULT_THEME_CONFIG.showSidebarClock,
    showNavCounts:
      typeof parsed.showNavCounts === 'boolean'
        ? parsed.showNavCounts
        : DEFAULT_THEME_CONFIG.showNavCounts,
    presetId: typeof parsed.presetId === 'string' ? parsed.presetId.slice(0, 40) : undefined,
  };
}

export function loadCustomTheme(userKey?: string): CustomThemeConfig {
  try {
    const key = userThemeStorageKey(userKey);
    const raw =
      window.localStorage.getItem(key) ??
      (userKey && userKey !== 'local'
        ? window.localStorage.getItem(CUSTOM_THEME_STORAGE_KEY)
        : null);
    if (raw) {
      return sanitizeThemeConfig(JSON.parse(raw));
    }

    const mode = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (mode === 'dark' || mode === 'light') {
      return {
        ...DEFAULT_THEME_CONFIG,
        isDark: mode === 'dark',
        presetId: mode === 'dark' ? 'deep-night' : 'official-slate',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_THEME_CONFIG };
}

export function saveCustomTheme(config: CustomThemeConfig, userKey?: string): boolean {
  try {
    const serialized = JSON.stringify(sanitizeThemeConfig(config));
    window.localStorage.setItem(userThemeStorageKey(userKey), serialized);
    window.localStorage.setItem(
      THEME_MODE_STORAGE_KEY,
      config.isDark ? 'dark' : 'light',
    );
    return true;
  } catch {
    return false;
  }
}

export function resetCustomThemeStorage(userKey?: string): void {
  try {
    window.localStorage.removeItem(userThemeStorageKey(userKey));
    if (!userKey || userKey === 'local') {
      window.localStorage.removeItem(THEME_MODE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Applies the active theme configuration directly as CSS custom properties
 * and data attributes on <html>. Every color, font, size, field, and button
 * customization takes effect immediately across the entire application.
 */
export function applyCustomThemeToDocument(config: CustomThemeConfig): void {
  const root = document.documentElement;
  if (config.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  root.dataset.density = config.density;
  root.dataset.colorStyle = config.colorStyle;
  root.dataset.showSecondary = config.showSecondaryInfo ? 'true' : 'false';
  root.dataset.contentWidth = config.contentWidth;

  const baseAccent =
    config.accentColor && parseHexToRgb(config.accentColor)
      ? config.accentColor
      : config.isDark
        ? '#5b9be0'
        : '#1b4f82';

  const effectiveAccent =
    config.colorStyle === 'calm'
      ? softenHex(baseAccent, config.isDark ? 0.08 : 0.09, config.isDark)
      : baseAccent;

  const hoverFactor = config.isDark ? 1.08 : 0.85;
  const softAlpha =
    config.colorStyle === 'vivid'
      ? config.isDark ? 0.22 : 0.14
      : config.isDark ? 0.16 : 0.11;
  const ringAlpha = config.colorStyle === 'vivid' ? 0.34 : 0.26;

  root.style.setProperty('--pr', effectiveAccent);
  root.style.setProperty(
    '--pr-hover',
    config.isDark
      ? shiftHexLightness(effectiveAccent, 16)
      : adjustHexBrightness(effectiveAccent, hoverFactor),
  );
  root.style.setProperty('--pr-soft', hexToRgba(effectiveAccent, softAlpha));
  root.style.setProperty('--focus-ring', hexToRgba(effectiveAccent, ringAlpha));
  root.style.setProperty(
    '--on-pr',
    hexLuminance(effectiveAccent) > 0.48 ? '#0f172a' : '#ffffff',
  );

  // Background + harmonious elevated surface pairs
  const bgValid = Boolean(config.bgColor && parseHexToRgb(config.bgColor));
  if (bgValid) {
    const bgLum = hexLuminance(config.bgColor);
    const darkBg = bgLum < 0.34;
    root.style.setProperty('--bg', config.bgColor);
    if (darkBg) {
      root.style.setProperty('--surface', shiftHexLightness(config.bgColor, 12));
      root.style.setProperty('--surface-card-bottom', shiftHexLightness(config.bgColor, 7));
      root.style.setProperty('--surface-subtle', shiftHexLightness(config.bgColor, 20));
      root.style.setProperty('--surface-hover', shiftHexLightness(config.bgColor, 30));
    } else {
      root.style.setProperty('--surface', '#ffffff');
      root.style.setProperty('--surface-card-bottom', shiftHexLightness(config.bgColor, 6));
      root.style.setProperty('--surface-subtle', shiftHexLightness(config.bgColor, -10));
      root.style.setProperty('--surface-hover', shiftHexLightness(config.bgColor, -18));
    }
  } else {
    root.style.removeProperty('--bg');
    root.style.removeProperty('--surface');
    root.style.removeProperty('--surface-card-bottom');
    root.style.removeProperty('--surface-subtle');
    root.style.removeProperty('--surface-hover');
  }

  // Text color (either explicit custom hex or smart contrast fallback when bg luminance flips)
  const txValid = Boolean(config.textColor && parseHexToRgb(config.textColor));
  if (txValid) {
    root.style.setProperty('--tx', config.textColor);
    root.style.setProperty('--tx-strong', config.textColor);
    root.style.setProperty('--mu', hexToRgba(config.textColor, 0.74));
  } else if (bgValid) {
    const darkBg = hexLuminance(config.bgColor) < 0.34;
    if (darkBg && !config.isDark) {
      root.style.setProperty('--tx', '#e6edf6');
      root.style.setProperty('--tx-strong', '#f8fafc');
      root.style.setProperty('--mu', '#a6b5c8');
    } else if (!darkBg && config.isDark) {
      root.style.setProperty('--tx', '#0f172a');
      root.style.setProperty('--tx-strong', '#09101d');
      root.style.setProperty('--mu', '#3e4d60');
    } else {
      root.style.removeProperty('--tx');
      root.style.removeProperty('--tx-strong');
      root.style.removeProperty('--mu');
    }
  } else {
    root.style.removeProperty('--tx');
    root.style.removeProperty('--tx-strong');
    root.style.removeProperty('--mu');
  }

  // Field background & border customization
  if (config.fieldBgColor && parseHexToRgb(config.fieldBgColor)) {
    root.style.setProperty('--input-bg', config.fieldBgColor);
    root.dataset.customFieldBg = 'true';
  } else {
    root.style.removeProperty('--input-bg');
    delete root.dataset.customFieldBg;
  }

  if (config.fieldBorderColor && parseHexToRgb(config.fieldBorderColor)) {
    root.style.setProperty('--input-bd', config.fieldBorderColor);
    root.dataset.customFieldBorder = 'true';
  } else {
    root.style.removeProperty('--input-bd');
    delete root.dataset.customFieldBorder;
  }

  // Button background & text customization
  const hasBtnBg = Boolean(config.buttonColor && parseHexToRgb(config.buttonColor));
  const hasBtnTx = Boolean(config.buttonTextColor && parseHexToRgb(config.buttonTextColor));

  if (hasBtnBg) {
    const btnBg = config.buttonColor;
    const btnHover =
      hexLuminance(btnBg) > 0.45
        ? adjustHexBrightness(btnBg, 0.88)
        : shiftHexLightness(btnBg, 16);
    root.style.setProperty('--btn-bg', btnBg);
    root.style.setProperty('--btn-bg-hover', btnHover);
    if (!hasBtnTx) {
      root.style.setProperty(
        '--btn-tx',
        hexLuminance(btnBg) > 0.48 ? '#0f172a' : '#ffffff',
      );
    }
  } else {
    root.style.removeProperty('--btn-bg');
    root.style.removeProperty('--btn-bg-hover');
    if (!hasBtnTx) {
      root.style.removeProperty('--btn-tx');
    }
  }

  if (hasBtnTx) {
    root.style.setProperty('--btn-tx', config.buttonTextColor);
  }

  const safeFont = sanitizeFontFamily(config.fontFamily);
  root.style.setProperty(
    '--app-font',
    `"${safeFont}", "IBM Plex Sans Arabic", "Cairo", Tahoma, Arial, sans-serif`,
  );
  root.style.setProperty('--app-font-size', `${config.fontSize}px`);
  root.style.setProperty('--input-font-size', `${config.inputFontSize}px`);
  root.style.setProperty('--app-line-height', String(config.lineHeight));
  root.style.setProperty('--card-radius', config.cardRadius);
  root.style.setProperty('--sidebar-width', SIDEBAR_WIDTH_MAP[config.sidebarWidth] || '264px');
}
