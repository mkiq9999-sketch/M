import { Sun, Moon, RotateCcw, Palette, Type, Maximize2, Check } from 'lucide-react';
import type { CustomThemeConfig } from '../types';
import {
  ACCENT_PRESETS,
  BG_PRESETS,
  CARD_RADIUS_OPTIONS,
  FONT_OPTIONS,
  FONT_SIZE_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  TEXT_PRESETS,
} from '../lib/theme';

interface ThemeCustomizerViewProps {
  themeConfig: CustomThemeConfig;
  onChangeTheme: (next: CustomThemeConfig) => void;
  onResetDefaults: () => void;
}

export function ThemeCustomizerView({
  themeConfig,
  onChangeTheme,
  onResetDefaults,
}: ThemeCustomizerViewProps) {
  function patch(partial: Partial<CustomThemeConfig>) {
    onChangeTheme({ ...themeConfig, ...partial });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-ink">تخصيص المظهر</h1>
          <p className="mt-1 text-[14.5px] text-ink-muted">
            كل تغيير يُطبَّق فوراً على كامل الواجهة والأزرار وحلقات التركيز ويُحفظ تلقائياً.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="btn-secondary flex h-11 items-center gap-2 px-5 text-[15px] font-bold"
        >
          <RotateCcw className="h-5 w-5" />
          <span>استعادة الافتراضي</span>
        </button>
      </div>

      {/* 1. Display Mode */}
      <section className="card-surface p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
            {themeConfig.isDark ? <Moon className="h-6 w-6" /> : <Sun className="h-6 w-6" />}
          </span>
          <div>
            <h2 className="text-[18px] font-bold text-ink">وضع العرض</h2>
            <span className="text-[13px] text-ink-muted">نهاري أو ليلي</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => patch({ isDark: false })}
            className={`flex h-12 items-center gap-2.5 px-6 text-[15.5px] font-bold ${
              !themeConfig.isDark ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <Sun className="h-5 w-5" />
            <span>نهاري</span>
          </button>
          <button
            type="button"
            onClick={() => patch({ isDark: true })}
            className={`flex h-12 items-center gap-2.5 px-6 text-[15.5px] font-bold ${
              themeConfig.isDark ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <Moon className="h-5 w-5" />
            <span>ليلي</span>
          </button>
        </div>
      </section>

      {/* 2. Accent Color (--pr) */}
      <section className="card-surface p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
            <Palette className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-[18px] font-bold text-ink">لون الهوية</h2>
            <span className="text-[13px] text-ink-muted">
              يغيّر الأزرار والعناوين والشارات وحلقات التركيز فوراً
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {ACCENT_PRESETS.map((preset) => {
            const active =
              themeConfig.accentColor.toLowerCase() === preset.hex.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => patch({ accentColor: preset.hex })}
                className={`icon-btn-tactile flex h-11 items-center gap-2.5 rounded-xl border px-3.5 text-[14.5px] font-semibold ${
                  active
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-lg border border-black/10 text-white"
                  style={{ backgroundColor: preset.hex }}
                >
                  {active && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
                <span>{preset.label}</span>
              </button>
            );
          })}

          <label className="btn-secondary flex h-11 cursor-pointer items-center gap-2.5 px-3.5 text-[14.5px] font-semibold">
            <input
              type="color"
              value={themeConfig.accentColor}
              onChange={(e) => patch({ accentColor: e.target.value })}
              className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              aria-label="منتقي لون الهوية الحر"
            />
            <span>لون مخصص</span>
          </label>
        </div>
      </section>

      {/* 3 & 4. Background & Text Colors */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="card-surface p-5 sm:p-6">
          <h2 className="mb-3 text-[18px] font-bold text-ink">خلفية التطبيق</h2>
          <div className="flex flex-wrap items-center gap-2.5">
            {BG_PRESETS.map((preset) => {
              const active = themeConfig.bgColor === preset.value;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patch({ bgColor: preset.value })}
                  className={`flex h-10 items-center gap-2 px-3.5 text-[14px] font-semibold ${
                    active ? 'primary-action' : 'btn-secondary'
                  }`}
                >
                  {preset.value && (
                    <span
                      className="h-4 w-4 rounded-full border border-black/20"
                      style={{ backgroundColor: preset.value }}
                    />
                  )}
                  <span>{preset.label}</span>
                </button>
              );
            })}
            <label className="btn-secondary flex h-10 cursor-pointer items-center gap-2 px-3 text-[14px] font-semibold">
              <input
                type="color"
                value={themeConfig.bgColor || '#f8fafc'}
                onChange={(e) => patch({ bgColor: e.target.value })}
                className="h-5 w-7 cursor-pointer bg-transparent p-0"
                aria-label="منتقي لون الخلفية الحر"
              />
              <span>حر</span>
            </label>
          </div>
        </section>

        <section className="card-surface p-5 sm:p-6">
          <h2 className="mb-3 text-[18px] font-bold text-ink">لون النصوص</h2>
          <div className="flex flex-wrap items-center gap-2.5">
            {TEXT_PRESETS.map((preset) => {
              const active = themeConfig.textColor === preset.value;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patch({ textColor: preset.value })}
                  className={`flex h-10 items-center gap-2 px-3.5 text-[14px] font-semibold ${
                    active ? 'primary-action' : 'btn-secondary'
                  }`}
                >
                  {preset.value && (
                    <span
                      className="h-4 w-4 rounded-full border border-black/20"
                      style={{ backgroundColor: preset.value }}
                    />
                  )}
                  <span>{preset.label}</span>
                </button>
              );
            })}
            <label className="btn-secondary flex h-10 cursor-pointer items-center gap-2 px-3 text-[14px] font-semibold">
              <input
                type="color"
                value={themeConfig.textColor || '#0f172a'}
                onChange={(e) => patch({ textColor: e.target.value })}
                className="h-5 w-7 cursor-pointer bg-transparent p-0"
                aria-label="منتقي لون النصوص الحر"
              />
              <span>حر</span>
            </label>
          </div>
        </section>
      </div>

      {/* 5, 6, 7, 8. Typography & Radius */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="card-surface space-y-5 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
              <Type className="h-6 w-6" />
            </span>
            <h2 className="text-[18px] font-bold text-ink">الخط والحجم</h2>
          </div>

          <div>
            <label htmlFor="theme-font-select" className="mb-1.5 block text-[14px] font-semibold text-ink-muted">
              نوع الخط
            </label>
            <select
              id="theme-font-select"
              value={themeConfig.fontFamily}
              onChange={(e) => patch({ fontFamily: e.target.value })}
              className="h-11 w-full rounded-xl border border-line bg-surface px-4 text-ink"
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-2 text-[14px] font-semibold text-ink-muted">حجم الخط الأساسي</div>
            <div className="flex flex-wrap gap-2.5">
              {FONT_SIZE_OPTIONS.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => patch({ fontSize: sz })}
                  className={`h-10 min-w-[68px] font-mono text-[14px] font-bold ${
                    themeConfig.fontSize === sz ? 'primary-action' : 'btn-secondary'
                  }`}
                >
                  {sz}px
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card-surface space-y-5 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
              <Maximize2 className="h-6 w-6" />
            </span>
            <h2 className="text-[18px] font-bold text-ink">التباعد والحواف</h2>
          </div>

          <div>
            <div className="mb-2 text-[14px] font-semibold text-ink-muted">ارتفاع السطر</div>
            <div className="flex flex-wrap gap-2.5">
              {LINE_HEIGHT_OPTIONS.map((lh) => (
                <button
                  key={lh}
                  type="button"
                  onClick={() => patch({ lineHeight: lh })}
                  className={`h-10 min-w-[68px] font-mono text-[14px] font-bold ${
                    themeConfig.lineHeight === lh ? 'primary-action' : 'btn-secondary'
                  }`}
                >
                  {lh}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[14px] font-semibold text-ink-muted">انحناء البطاقات</div>
            <div className="flex flex-wrap gap-2.5">
              {CARD_RADIUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => patch({ cardRadius: opt.value })}
                  className={`h-10 px-3.5 text-[14px] font-semibold ${
                    themeConfig.cardRadius === opt.value ? 'primary-action' : 'btn-secondary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
