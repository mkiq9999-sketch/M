import { useState } from 'react';
import {
  Check,
  LayoutTemplate,
  Moon,
  Palette,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sun,
  Type,
} from 'lucide-react';
import type { CustomThemeConfig } from '../types';
import {
  ACCENT_PRESETS,
  CARD_RADIUS_OPTIONS,
  cardRadiusToPx,
  COLOR_STYLE_OPTIONS,
  CONTENT_WIDTH_OPTIONS,
  DARK_BG_PRESETS,
  DENSITY_OPTIONS,
  FONT_OPTIONS,
  FONT_SIZE_OPTIONS,
  INPUT_FONT_SIZE_OPTIONS,
  LIGHT_BG_PRESETS,
  LINE_HEIGHT_OPTIONS,
  MAX_FONT_SIZE,
  MAX_LINE_HEIGHT,
  MAX_RADIUS_PX,
  MIN_FONT_SIZE,
  MIN_LINE_HEIGHT,
  MIN_RADIUS_PX,
  SIDEBAR_WIDTH_OPTIONS,
  THEME_PRESETS,
  type ReadyThemePreset,
} from '../lib/theme';

export type ThemeSyncStatus = 'local' | 'saving' | 'saved' | 'error';

interface ThemeCustomizerViewProps {
  themeConfig: CustomThemeConfig;
  onChangeTheme: (next: CustomThemeConfig) => void;
  onSaveThemeNow?: (next: CustomThemeConfig) => Promise<void> | void;
  onResetDefaults: () => void;
  syncStatus?: ThemeSyncStatus;
  currentUsername?: string | null;
}

const LIGHT_TEXT_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'charcoal', label: 'أسود فحمي', value: '#0f172a' },
  { id: 'dark-blue', label: 'أزرق داكن', value: '#172c46' },
  { id: 'warm-brown', label: 'بني داكن', value: '#261f17' },
] as const;

const DARK_TEXT_PRESETS = [
  { id: 'default', label: 'افتراضي', value: '' },
  { id: 'soft-white', label: 'أبيض واضح', value: '#edf2f9' },
  { id: 'warm-mist', label: 'عاجي هادئ', value: '#e7e2d8' },
  { id: 'cool-slate', label: 'رمادي فاتح', value: '#cbd5e1' },
] as const;

function ColorPickerField({
  label,
  value,
  fallbackHex,
  onChange,
  onReset,
  testId,
}: {
  label: string;
  value: string;
  fallbackHex: string;
  onChange: (nextHex: string) => void;
  onReset: () => void;
  testId?: string;
}) {
  const effectivePickerValue = /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallbackHex;
  const isCustomSet = Boolean(value);

  return (
    <div className="rounded-xl border border-line bg-canvas/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[13.5px] font-bold text-rock">{label}</span>
        {isCustomSet ? (
          <button
            type="button"
            onClick={onReset}
            className="text-[12px] font-bold text-accent hover:underline"
          >
            استعادة الافتراضي
          </button>
        ) : (
          <span className="text-[11.5px] font-semibold text-ink-muted">افتراضي</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <label className="btn-secondary flex h-10 shrink-0 cursor-pointer items-center gap-2 px-2.5">
          <input
            type="color"
            data-testid={testId}
            value={effectivePickerValue}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
            className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </label>

        <input
          type="text"
          dir="ltr"
          value={value}
          placeholder={fallbackHex}
          aria-label={`${label} (Hex)`}
          onChange={(e) => {
            const raw = e.target.value.trim();
            if (!raw) {
              onReset();
              return;
            }
            const normalized = raw.startsWith('#') ? raw : `#${raw}`;
            if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
              onChange(normalized.toLowerCase());
            } else {
              onChange(raw);
            }
          }}
          className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-[13px] text-ink focus:border-accent focus:outline-none"
        />
      </div>
    </div>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-[14.5px] font-semibold text-rock">
          {label}
        </label>
        <p className="secondary-hint mt-0.5 text-[13px] text-ink-muted">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
          checked ? 'border-accent bg-accent' : 'border-line bg-surface-muted'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5.5 w-5.5 rounded-full bg-white shadow-xs transition-all ${
            checked ? 'right-0.5' : 'right-[calc(100%-1.5rem)]'
          }`}
        />
      </button>
    </div>
  );
}

export function ThemeCustomizerView({
  themeConfig,
  onChangeTheme,
  onSaveThemeNow,
  onResetDefaults,
  syncStatus = 'local',
  currentUsername,
}: ThemeCustomizerViewProps) {
  const [fontInputDraft, setFontInputDraft] = useState<string>(themeConfig.fontFamily);
  const [justSavedToast, setJustSavedToast] = useState(false);

  function patch(partial: Partial<CustomThemeConfig>) {
    const next = { ...themeConfig, ...partial };
    if (partial.fontFamily !== undefined) {
      setFontInputDraft(partial.fontFamily);
    }
    onChangeTheme(next);
  }

  function applyPreset(preset: ReadyThemePreset) {
    onChangeTheme({
      ...themeConfig,
      isDark: preset.isDark,
      accentColor: preset.accentColor,
      bgColor: preset.bgColor,
      textColor: preset.textColor,
      fieldBgColor: '',
      fieldBorderColor: '',
      buttonColor: '',
      buttonTextColor: '',
      colorStyle: preset.colorStyle,
      presetId: preset.id,
    });
  }

  async function handleSaveNow() {
    if (onSaveThemeNow) {
      await onSaveThemeNow(themeConfig);
    } else {
      onChangeTheme(themeConfig);
    }
    setJustSavedToast(true);
    window.setTimeout(() => setJustSavedToast(false), 2200);
  }

  const bgPresets = themeConfig.isDark ? DARK_BG_PRESETS : LIGHT_BG_PRESETS;
  const textPresets = themeConfig.isDark ? DARK_TEXT_PRESETS : LIGHT_TEXT_PRESETS;
  const radiusPx = cardRadiusToPx(themeConfig.cardRadius);
  const isCustomFontSelected = !FONT_OPTIONS.some((f) => f.id === themeConfig.fontFamily);

  const syncText =
    justSavedToast
      ? 'تم حفظ المظهر واعتماده بنجاح'
      : syncStatus === 'saving'
        ? 'جارٍ حفظ التخصيص...'
        : syncStatus === 'saved'
          ? currentUsername
            ? `محفوظ ومرتبط بحساب ${currentUsername}`
            : 'محفوظ تلقائياً'
          : syncStatus === 'error'
            ? 'محفوظ محلياً على هذا الجهاز'
            : 'تُعاين التغييرات فوراً وتُحفظ تلقائياً';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold text-rock">تخصيص المظهر</h1>
          <p className="mt-1 text-[13.5px] font-medium text-ink-muted" aria-live="polite">
            {syncText}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="save-theme-btn"
            onClick={handleSaveNow}
            className="primary-action flex h-10 shrink-0 items-center gap-2 px-4 text-[14px] font-bold"
          >
            {justSavedToast ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            <span>{justSavedToast ? 'تم الحفظ' : 'حفظ المظهر'}</span>
          </button>

          <button
            type="button"
            data-testid="reset-theme-btn"
            onClick={() => {
              onResetDefaults();
              setFontInputDraft('IBM Plex Sans Arabic');
            }}
            className="btn-secondary flex h-10 shrink-0 items-center gap-2 px-4 text-[14px] font-semibold"
          >
            <RotateCcw className="h-4 w-4" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main Controls Column */}
        <div className="min-w-0 space-y-6">
          {/* 1. Ready-Made Coordinated Presets */}
          <section className="card-surface p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <Palette className="h-5 w-5 text-accent" />
              <h2 className="text-[16.5px] font-bold text-rock">ثيمات جاهزة</h2>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {THEME_PRESETS.map((preset) => {
                const active = themeConfig.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`flex flex-col gap-2.5 rounded-xl border p-3 text-right transition-all ${
                      active
                        ? 'border-accent bg-accent-soft shadow-sm'
                        : 'border-line bg-surface hover:border-accent/50 hover:bg-surface-muted'
                    }`}
                  >
                    <div
                      className="flex h-12 w-full items-center gap-2 rounded-lg border border-black/10 p-2"
                      style={{ backgroundColor: preset.previewCanvas }}
                    >
                      <span
                        className="h-full w-6 rounded"
                        style={{ backgroundColor: preset.previewSurface }}
                      />
                      <span
                        className="h-full flex-1 rounded"
                        style={{ backgroundColor: preset.previewSurface }}
                      />
                      <span
                        className="h-5 w-5 shrink-0 rounded-full"
                        style={{ backgroundColor: preset.accentColor }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-rock">
                        {preset.label}
                      </span>
                      {active && <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.5} />}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Mode, Color Style & Colors */}
          <section className="card-surface space-y-5 p-5 sm:p-6">
            <div className="flex items-center gap-2.5">
              {themeConfig.isDark ? (
                <Moon className="h-5 w-5 text-accent" />
              ) : (
                <Sun className="h-5 w-5 text-accent" />
              )}
              <h2 className="text-[16.5px] font-bold text-rock">الألوان ونمط العرض</h2>
            </div>

            {/* Display Mode & Color Style */}
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">وضع العرض</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        isDark: false,
                        bgColor: '',
                        textColor: '',
                        fieldBgColor: '',
                        fieldBorderColor: '',
                        presetId: undefined,
                      })
                    }
                    className={`flex h-10 items-center justify-center gap-2 text-[14px] font-semibold ${
                      !themeConfig.isDark ? 'primary-action' : 'btn-secondary'
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                    <span>نهاري</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        isDark: true,
                        bgColor: '',
                        textColor: '',
                        fieldBgColor: '',
                        fieldBorderColor: '',
                        presetId: undefined,
                      })
                    }
                    className={`flex h-10 items-center justify-center gap-2 text-[14px] font-semibold ${
                      themeConfig.isDark ? 'primary-action' : 'btn-secondary'
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>ليلي</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">أسلوب الألوان</div>
                <div className="grid grid-cols-2 gap-2">
                  {COLOR_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patch({ colorStyle: opt.id })}
                      className={`h-10 text-[14px] font-semibold ${
                        themeConfig.colorStyle === opt.id ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Accent Color */}
            <div className="border-t border-line pt-4">
              <div className="mb-2.5 text-[13.5px] font-semibold text-ink-muted">اللون الرئيسي</div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const active =
                    themeConfig.accentColor.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => patch({ accentColor: preset.hex, presetId: undefined })}
                      className={`flex h-10 items-center gap-2 rounded-lg border px-3 text-[13.5px] font-medium transition-colors ${
                        active
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-line bg-surface text-ink hover:bg-surface-muted'
                      }`}
                    >
                      <span
                        className="flex h-4.5 w-4.5 items-center justify-center rounded-full border border-black/15 text-white"
                        style={{ backgroundColor: preset.hex }}
                      >
                        {active && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                      <span>{preset.label}</span>
                    </button>
                  );
                })}

                <label className="btn-secondary flex h-10 cursor-pointer items-center gap-2 px-3 text-[13.5px] font-medium">
                  <input
                    type="color"
                    value={themeConfig.accentColor}
                    onChange={(e) => patch({ accentColor: e.target.value, presetId: undefined })}
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    aria-label="اختيار لون رئيسي مخصص"
                  />
                  <span>مخصص</span>
                </label>
              </div>
            </div>

            {/* Background & Text Colors */}
            <div className="grid gap-5 border-t border-line pt-4 sm:grid-cols-2">
              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">
                  لون الخلفية ({themeConfig.isDark ? 'الليلي' : 'النهاري'})
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {bgPresets.map((preset) => {
                    const active = themeConfig.bgColor === preset.value;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => patch({ bgColor: preset.value, presetId: undefined })}
                        className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line bg-surface text-ink hover:bg-surface-muted'
                        }`}
                      >
                        {preset.value && (
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-black/20"
                            style={{ backgroundColor: preset.value }}
                          />
                        )}
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                  <label className="btn-secondary flex h-9 cursor-pointer items-center gap-1.5 px-2.5 text-[13px] font-medium">
                    <input
                      type="color"
                      value={themeConfig.bgColor || (themeConfig.isDark ? '#0b1119' : '#edf2f7')}
                      onChange={(e) => patch({ bgColor: e.target.value, presetId: undefined })}
                      className="h-4.5 w-5 cursor-pointer bg-transparent p-0"
                      aria-label="اختيار لون خلفية مخصص"
                    />
                    <span>حر</span>
                  </label>
                </div>
              </div>

              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">لون النص</div>
                <div className="flex flex-wrap items-center gap-2">
                  {textPresets.map((preset) => {
                    const active = themeConfig.textColor === preset.value;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => patch({ textColor: preset.value, presetId: undefined })}
                        className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line bg-surface text-ink hover:bg-surface-muted'
                        }`}
                      >
                        {preset.value && (
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-black/20"
                            style={{ backgroundColor: preset.value }}
                          />
                        )}
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                  <label className="btn-secondary flex h-9 cursor-pointer items-center gap-1.5 px-2.5 text-[13px] font-medium">
                    <input
                      type="color"
                      value={themeConfig.textColor || (themeConfig.isDark ? '#e6edf6' : '#0f172a')}
                      onChange={(e) => patch({ textColor: e.target.value, presetId: undefined })}
                      className="h-4.5 w-5 cursor-pointer bg-transparent p-0"
                      aria-label="اختيار لون نص مخصص"
                    />
                    <span>حر</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Custom Field & Button Colors */}
            <div className="border-t border-line pt-4">
              <div className="mb-3 text-[13.5px] font-semibold text-ink-muted">
                ألوان الحقول والأزرار المخصصة
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <ColorPickerField
                  label="خلفية الحقول"
                  testId="custom-field-bg-picker"
                  value={themeConfig.fieldBgColor}
                  fallbackHex={themeConfig.isDark ? '#151e2b' : '#ffffff'}
                  onChange={(fieldBgColor) => patch({ fieldBgColor, presetId: undefined })}
                  onReset={() => patch({ fieldBgColor: '', presetId: undefined })}
                />
                <ColorPickerField
                  label="حدود الحقول"
                  testId="custom-field-border-picker"
                  value={themeConfig.fieldBorderColor}
                  fallbackHex={themeConfig.isDark ? '#3c506b' : '#a7b8ce'}
                  onChange={(fieldBorderColor) => patch({ fieldBorderColor, presetId: undefined })}
                  onReset={() => patch({ fieldBorderColor: '', presetId: undefined })}
                />
                <ColorPickerField
                  label="لون الأزرار الأساسية"
                  testId="custom-button-bg-picker"
                  value={themeConfig.buttonColor}
                  fallbackHex={themeConfig.accentColor || '#1b4f82'}
                  onChange={(buttonColor) => patch({ buttonColor, presetId: undefined })}
                  onReset={() => patch({ buttonColor: '', presetId: undefined })}
                />
                <ColorPickerField
                  label="لون نص الأزرار"
                  testId="custom-button-text-picker"
                  value={themeConfig.buttonTextColor}
                  fallbackHex="#ffffff"
                  onChange={(buttonTextColor) => patch({ buttonTextColor, presetId: undefined })}
                  onReset={() => patch({ buttonTextColor: '', presetId: undefined })}
                />
              </div>
            </div>
          </section>

          {/* 3. Typography & Flexible Numeric Measurements */}
          <section className="card-surface space-y-5 p-5 sm:p-6">
            <div className="flex items-center gap-2.5">
              <Type className="h-5 w-5 text-accent" />
              <h2 className="text-[16.5px] font-bold text-rock">الخطوط والقياسات المرنة</h2>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2.5">
                <label
                  htmlFor="theme-font-select"
                  className="block text-[13.5px] font-semibold text-ink-muted"
                >
                  اختيار الخط من القائمة
                </label>
                <select
                  id="theme-font-select"
                  value={isCustomFontSelected ? '__custom__' : themeConfig.fontFamily}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      patch({ fontFamily: e.target.value });
                    }
                  }}
                  className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-ink"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                  {isCustomFontSelected && (
                    <option value="__custom__">خط مخصص: {themeConfig.fontFamily}</option>
                  )}
                </select>

                <div>
                  <label
                    htmlFor="theme-custom-font-input"
                    className="mb-1 block text-[12.5px] font-semibold text-ink-muted"
                  >
                    أو اكتب اسم خط مخصص (مثل Tahoma أو Noto Kufi Arabic)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="theme-custom-font-input"
                      data-testid="custom-font-input"
                      type="text"
                      value={fontInputDraft}
                      onChange={(e) => setFontInputDraft(e.target.value)}
                      onBlur={() => {
                        if (fontInputDraft.trim()) {
                          patch({ fontFamily: fontInputDraft.trim() });
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && fontInputDraft.trim()) {
                          e.preventDefault();
                          patch({ fontFamily: fontInputDraft.trim() });
                        }
                      }}
                      placeholder="اكتب اسم الخط..."
                      className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-[14px] text-ink focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (fontInputDraft.trim()) {
                          patch({ fontFamily: fontInputDraft.trim() });
                        }
                      }}
                      className="btn-secondary h-10 shrink-0 px-3 text-[13px] font-bold"
                    >
                      تطبيق
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="theme-line-height-number"
                    className="text-[13.5px] font-semibold text-ink-muted"
                  >
                    تباعد الأسطر
                  </label>
                  <span className="font-mono text-[13px] font-bold text-accent tabular-nums">
                    {themeConfig.lineHeight}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {LINE_HEIGHT_OPTIONS.map((lh) => (
                    <button
                      key={lh}
                      type="button"
                      onClick={() => patch({ lineHeight: lh })}
                      className={`h-9 min-w-[56px] font-mono text-[13.5px] font-semibold tabular-nums ${
                        themeConfig.lineHeight === lh ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {lh}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex items-center gap-2.5">
                  <input
                    type="range"
                    min={MIN_LINE_HEIGHT}
                    max={MAX_LINE_HEIGHT}
                    step={0.05}
                    value={themeConfig.lineHeight}
                    onChange={(e) => patch({ lineHeight: Number(e.target.value) })}
                    aria-label="شريط تباعد الأسطر"
                    className="flex-1 accent-[var(--pr)]"
                  />
                  <input
                    id="theme-line-height-number"
                    type="number"
                    min={MIN_LINE_HEIGHT}
                    max={MAX_LINE_HEIGHT}
                    step={0.05}
                    value={themeConfig.lineHeight}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (
                        Number.isFinite(val) &&
                        val >= MIN_LINE_HEIGHT &&
                        val <= MAX_LINE_HEIGHT
                      ) {
                        patch({ lineHeight: val });
                      }
                    }}
                    className="h-9 w-20 rounded-lg border border-line bg-surface px-2 text-center font-mono text-[13.5px] font-bold text-ink tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-5 border-t border-line pt-4 sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="theme-font-size-number"
                    className="text-[13.5px] font-semibold text-ink-muted"
                  >
                    حجم الخط العام (px)
                  </label>
                  <span className="font-mono text-[13px] font-bold text-accent tabular-nums">
                    {themeConfig.fontSize}px
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {FONT_SIZE_OPTIONS.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => patch({ fontSize: sz })}
                      className={`h-9 min-w-[48px] font-mono text-[13px] font-semibold tabular-nums ${
                        themeConfig.fontSize === sz ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex items-center gap-2.5">
                  <input
                    type="range"
                    min={MIN_FONT_SIZE}
                    max={MAX_FONT_SIZE}
                    step={1}
                    value={themeConfig.fontSize}
                    onChange={(e) => patch({ fontSize: Number(e.target.value) })}
                    aria-label="شريط حجم الخط العام"
                    className="flex-1 accent-[var(--pr)]"
                  />
                  <input
                    id="theme-font-size-number"
                    data-testid="custom-font-size-input"
                    type="number"
                    min={MIN_FONT_SIZE}
                    max={MAX_FONT_SIZE}
                    step={1}
                    value={themeConfig.fontSize}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (
                        Number.isFinite(val) &&
                        val >= MIN_FONT_SIZE &&
                        val <= MAX_FONT_SIZE
                      ) {
                        patch({ fontSize: val });
                      }
                    }}
                    className="h-9 w-20 rounded-lg border border-line bg-surface px-2 text-center font-mono text-[13.5px] font-bold text-ink tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label
                    htmlFor="theme-input-font-size-number"
                    className="text-[13.5px] font-semibold text-ink-muted"
                  >
                    حجم نص الحقول والكتابة (px)
                  </label>
                  <span className="font-mono text-[13px] font-bold text-accent tabular-nums">
                    {themeConfig.inputFontSize}px
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {INPUT_FONT_SIZE_OPTIONS.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => patch({ inputFontSize: sz })}
                      className={`h-9 min-w-[48px] font-mono text-[13px] font-semibold tabular-nums ${
                        themeConfig.inputFontSize === sz ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex items-center gap-2.5">
                  <input
                    type="range"
                    min={MIN_FONT_SIZE}
                    max={MAX_FONT_SIZE}
                    step={1}
                    value={themeConfig.inputFontSize}
                    onChange={(e) => patch({ inputFontSize: Number(e.target.value) })}
                    aria-label="شريط حجم نص الحقول"
                    className="flex-1 accent-[var(--pr)]"
                  />
                  <input
                    id="theme-input-font-size-number"
                    data-testid="custom-input-font-size-input"
                    type="number"
                    min={MIN_FONT_SIZE}
                    max={MAX_FONT_SIZE}
                    step={1}
                    value={themeConfig.inputFontSize}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (
                        Number.isFinite(val) &&
                        val >= MIN_FONT_SIZE &&
                        val <= MAX_FONT_SIZE
                      ) {
                        patch({ inputFontSize: val });
                      }
                    }}
                    className="h-9 w-20 rounded-lg border border-line bg-surface px-2 text-center font-mono text-[13.5px] font-bold text-ink tabular-nums"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 4. Layout & Density */}
          <section className="card-surface space-y-5 p-5 sm:p-6">
            <div className="flex items-center gap-2.5">
              <LayoutTemplate className="h-5 w-5 text-accent" />
              <h2 className="text-[16.5px] font-bold text-rock">التخطيط والمسافات</h2>
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">كثافة الواجهة</div>
                <div className="grid grid-cols-2 gap-2">
                  {DENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patch({ density: opt.id })}
                      className={`h-10 text-[13.5px] font-semibold ${
                        themeConfig.density === opt.id ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">
                  عرض القائمة الجانبية
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {SIDEBAR_WIDTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patch({ sidebarWidth: opt.id })}
                      className={`h-10 text-[13px] font-semibold ${
                        themeConfig.sidebarWidth === opt.id ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-[13.5px] font-semibold text-ink-muted">عرض المحتوى</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CONTENT_WIDTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patch({ contentWidth: opt.id })}
                      className={`h-10 text-[13px] font-semibold ${
                        themeConfig.contentWidth === opt.id ? 'primary-action' : 'btn-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-line pt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="theme-radius-number"
                  className="text-[13.5px] font-semibold text-ink-muted"
                >
                  انحناء الزوايا (px)
                </label>
                <span className="font-mono text-[13px] font-bold text-accent tabular-nums">
                  {radiusPx}px
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {CARD_RADIUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => patch({ cardRadius: opt.value })}
                    className={`h-9 px-3.5 text-[13.5px] font-medium ${
                      cardRadiusToPx(opt.value) === radiusPx ? 'primary-action' : 'btn-secondary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <div className="flex items-center gap-2 sm:mr-auto">
                  <input
                    id="theme-radius-number"
                    type="number"
                    min={MIN_RADIUS_PX}
                    max={MAX_RADIUS_PX}
                    step={1}
                    value={radiusPx}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (
                        Number.isFinite(val) &&
                        val >= MIN_RADIUS_PX &&
                        val <= MAX_RADIUS_PX
                      ) {
                        patch({ cardRadius: `${Math.round(val)}px` });
                      }
                    }}
                    className="h-9 w-20 rounded-lg border border-line bg-surface px-2 text-center font-mono text-[13.5px] font-bold text-ink tabular-nums"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 5. Secondary Interface Preferences */}
          <section className="card-surface p-5 sm:p-6">
            <div className="mb-3 flex items-center gap-2.5">
              <SlidersHorizontal className="h-5 w-5 text-accent" />
              <h2 className="text-[16.5px] font-bold text-rock">تفضيلات العرض</h2>
            </div>

            <div className="divide-y divide-line">
              <ToggleRow
                id="pref-secondary-info"
                label="إظهار الشروحات الثانوية"
                description="عرض أو إخفاء العبارات الإرشادية المساعدة في الواجهة."
                checked={themeConfig.showSecondaryInfo}
                onChange={(showSecondaryInfo) => patch({ showSecondaryInfo })}
              />
              <ToggleRow
                id="pref-sidebar-clock"
                label="إظهار الساعة في القائمة الجانبية"
                description="تُبقي الساعة مخفية افتراضياً لإعطاء مساحة أكبر للروابط."
                checked={themeConfig.showSidebarClock}
                onChange={(showSidebarClock) => patch({ showSidebarClock })}
              />
              <ToggleRow
                id="pref-nav-counts"
                label="إظهار عدّادات القائمة"
                description="عرض أعداد المنتسبين والسجل بجانب عناصر القائمة."
                checked={themeConfig.showNavCounts}
                onChange={(showNavCounts) => patch({ showNavCounts })}
              />
            </div>
          </section>
        </div>

        {/* Sticky Live Preview Panel */}
        <aside className="xl:sticky xl:top-24 xl:self-start">
          <div className="card-surface space-y-4 p-5">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h2 className="text-[15.5px] font-bold text-rock">معاينة مباشرة</h2>
              <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                {themeConfig.fontSize}px / {themeConfig.inputFontSize}px
              </span>
            </div>

            <div className="space-y-3 rounded-lg border border-line bg-canvas p-4">
              <div>
                <h3 className="text-[16px] font-bold text-rock">عنوان نموذج إداري</h3>
                <p className="mt-1 text-[13.5px] text-ink">
                  هذا النص يعرض شكل القراءة اليومية داخل البطاقات والمراسلات الإدارية بالخط واللون والقياسات المختارة.
                </p>
                <p className="secondary-hint mt-1 text-[12.5px] text-ink-muted">
                  سطر إرشادي ثانوي يظهر أو يختفي حسب تفضيلك.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-[12.5px] font-semibold text-ink-muted">
                  مثال حقل إدخال
                </label>
                <input
                  type="text"
                  readOnly
                  value="أحمد محمد علي حسن"
                  style={{
                    backgroundColor: themeConfig.fieldBgColor || undefined,
                    borderColor: themeConfig.fieldBorderColor || undefined,
                  }}
                  className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-ink"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button type="button" className="primary-action h-9 flex-1 text-[13.5px] font-semibold">
                  اعتماد وحفظ
                </button>
                <button type="button" className="btn-secondary h-9 flex-1 text-[13.5px] font-semibold">
                  إلغاء
                </button>
              </div>

              <div className="flex items-center justify-between border-t border-line pt-2.5 text-[12.5px] text-ink-muted">
                <span>السجل المعتمد</span>
                <span className="font-mono font-semibold text-accent tabular-nums">605</span>
              </div>
            </div>

            <div className="space-y-1.5 text-[12.5px] text-ink-muted">
              <div className="flex items-center justify-between gap-2">
                <span>الخط</span>
                <span className="truncate font-semibold text-rock">{themeConfig.fontFamily}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>الوضع</span>
                <span className="font-semibold text-rock">
                  {themeConfig.isDark ? 'ليلي' : 'نهاري'} ·{' '}
                  {themeConfig.colorStyle === 'vivid' ? 'واضح' : 'هادئ'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>انحناء الزوايا</span>
                <span className="font-mono font-semibold text-rock tabular-nums">{radiusPx}px</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
