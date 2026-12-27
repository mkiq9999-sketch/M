import { useMemo } from 'react';
import type { KeyboardEvent } from 'react';
import { Send, Loader2, AlertCircle, CalendarClock, AlertTriangle } from 'lucide-react';
import type { RequestMode } from '../types';
import type { BaghdadNow } from '../lib/baghdadTime';
import { resolveBaghdadDates } from '../lib/baghdadTime';

interface ComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: (mode: RequestMode) => void;
  loading: boolean;
  loadingMode: RequestMode | null;
  error: string;
  hasMessages: boolean;
  baghdadNow: BaghdadNow;
  clockOffsetMs: number;
}

const QUICK_PROMPTS = [
  {
    label: 'إيفاد باجر',
    text: 'إيفاد السيد احمد رزاق كريم إلى محافظة النجف الأشرف باجر لمدة يوم واحد',
  },
  {
    label: 'إيفاد 3 أيام',
    text: 'إيفاد السيد احمد رزاق كريم إلى محافظة البصرة يوم 27/12/2026 لمدة ثلاثة أيام',
  },
  {
    label: 'باشر اليوم',
    text: 'باشر المنتسب احمد رزاق كريم اليوم بعد إجازته الاعتيادية البالغة 5 أيام',
  },
  {
    label: 'تصحيح إملائي نصي',
    text: 'يرجي التفضل بلموافقه علي ارسال الوفد الي محافضة البصرة غداً',
  },
  {
    label: 'المباشرة الأحد القادم',
    text: 'المباشرة يوم الأحد القادم للمنتسب احمد رزاق كريم بعد انتهاء إيفاده',
  },
];

export function Composer({
  value,
  onChange,
  onSubmit,
  loading,
  loadingMode,
  error,
  hasMessages,
  baghdadNow,
  clockOffsetMs,
}: ComposerProps) {
  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !loading) {
      e.preventDefault();
      onSubmit('write');
    }
  };

  const liveDates = useMemo(() => {
    if (!value.trim()) return null;
    const report = resolveBaghdadDates(value, new Date(Date.now() + clockOffsetMs));
    if (report.expressions.length === 0 && !report.dispatch) return null;
    return report;
  }, [value, clockOffsetMs]);

  return (
    <section className="no-print rounded-2xl border border-line bg-surface p-4 sm:p-6 shadow-xs dark:border-[#222b38] dark:bg-[#171d26]">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <label
          htmlFor="request-input"
          className="text-[14.5px] font-bold text-ink dark:text-white"
        >
          اكتب طلبك الإداري أو الصق النص للتصحيح التلقائي
        </label>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-ink-muted dark:text-[#94a3b8]">
          <span className="inline-flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-royal dark:text-[#60a5fa]" />
            <span>
              توقيت بغداد: {baghdadNow.weekdayName}{' '}
              <span className="font-mono tabular-nums">
                {baghdadNow.dateFormatted}
              </span>
              {' · '}
              <span className="font-mono tabular-nums">
                {baghdadNow.timeFormatted}
              </span>
            </span>
          </span>
          <span className="hidden sm:inline" aria-hidden="true">
            |
          </span>
          <span className="hidden sm:inline">Enter للإرسال · Shift + Enter لسطر جديد</span>
        </div>
      </div>

      <textarea
        id="request-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        rows={hasMessages ? 3 : 4}
        placeholder="اكتب طلبك الإداري بكلماتك البسيطة، أو الصق نصاً للتصحيح الإملائي التلقائي...&#10;مثال: إيفاد باجر، باشر اليوم، الحضور بعد يومين، أو نص يحتاج تصحيح لغوي"
        className="w-full resize-y rounded-xl border border-line bg-canvas px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted/70 focus:border-royal focus:outline-none dark:border-[#222b38] dark:bg-[#0f1319] dark:text-white dark:placeholder:text-[#64748b] dark:focus:border-[#2563eb]"
      />

      {liveDates && (
        <div
          className={`mt-2.5 flex items-start gap-2 text-[13px] leading-relaxed ${
            liveDates.hasConflict ||
            liveDates.hasInvalidDate ||
            liveDates.hasAmbiguity ||
            liveDates.dispatch?.missingDeparture
              ? 'text-warn-ink dark:text-[#f59e0b]'
              : 'text-royal dark:text-[#60a5fa]'
          }`}
        >
          {liveDates.hasConflict ||
          liveDates.hasInvalidDate ||
          liveDates.hasAmbiguity ||
          liveDates.dispatch?.missingDeparture ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="tabular-nums">
            {liveDates.summaryLine}
            {liveDates.hasAmbiguity && !liveDates.hasConflict && !liveDates.hasInvalidDate
              ? ' (سيطلب المساعد توضيحاً قبل الاعتماد)'
              : ''}
          </span>
        </div>
      )}

      {!hasMessages && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px]">
          <span className="text-ink-muted dark:text-[#94a3b8]">أمثلة سريعة:</span>
          {QUICK_PROMPTS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onChange(item.text)}
              className="border-b border-dotted border-royal/60 text-royal transition-colors hover:border-royal hover:text-royal/80 dark:border-[#60a5fa]/50 dark:text-[#60a5fa] dark:hover:text-[#93c5fd]"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSubmit('write')}
          disabled={loading}
          className="flex h-11 items-center gap-2 rounded-xl bg-royal px-6 text-[14.5px] font-semibold text-white shadow-xs transition-colors hover:bg-royal/90 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-[#2563eb] dark:hover:bg-[#1d4ed8]"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4 rotate-180" strokeWidth={2} />
          )}
          <span>{loading ? 'جارٍ المعالجة وتنفيذ الطلب...' : 'إرسال وتنفيذ'}</span>
        </button>

        <span className="text-[12px] text-ink-muted dark:text-[#94a3b8]">
          التصحيح الإملائي والتنفيذ المباشر هما الوضع الافتراضي
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3.5 flex items-start gap-2 rounded-xl border border-danger-ink/20 bg-danger-surface px-4 py-3 text-[13.5px] text-danger-ink dark:border-[#7f1d1d] dark:bg-[#2a1212] dark:text-[#f87171]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </section>
  );
}
