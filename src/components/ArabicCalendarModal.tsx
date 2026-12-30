import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  formatCalendarDate,
  getBaghdadNow,
  getCalendarWeekday,
  parseIsoCalendarDate,
  toIsoDate,
  type BaghdadNow,
} from '../lib/baghdadTime';

export const ARABIC_GREGORIAN_MONTHS = [
  'كانون الثاني',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين الأول',
  'تشرين الثاني',
  'كانون الأول',
] as const;

// Strictly Saturday -> Friday per user specification
export const SATURDAY_FIRST_WEEKDAYS = [
  'السبت',
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
] as const;

const MIN_CALENDAR_YEAR = 1950;
const MAX_CALENDAR_YEAR = 2060;
const YEAR_OPTIONS = Array.from(
  { length: MAX_CALENDAR_YEAR - MIN_CALENDAR_YEAR + 1 },
  (_, idx) => MIN_CALENDAR_YEAR + idx,
);

export interface CalendarCell {
  isoDate: string;
  year: number;
  month: number;
  day: number;
  isCurrentMonth: boolean;
}

export function getDaysInMonthUtc(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Generates a Saturday-first calendar grid (35 or 42 cells) using pure UTC date math
 * so there are zero timezone drift bugs or leap-year errors.
 */
export function buildSaturdayFirstMonthGrid(year: number, month: number): CalendarCell[] {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  // Column index where Sat=0, Sun=1, Mon=2, Tue=3, Wed=4, Thu=5, Fri=6
  const leadingCount = (firstDow + 1) % 7;
  const daysInCurr = getDaysInMonthUtc(year, month);

  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const daysInPrev = getDaysInMonthUtc(prevYear, prevMonth);

  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;

  const cells: CalendarCell[] = [];

  // Leading days from previous month
  for (let i = leadingCount - 1; i >= 0; i--) {
    const d = daysInPrev - i;
    cells.push({
      isoDate: toIsoDate(prevYear, prevMonth, d),
      year: prevYear,
      month: prevMonth,
      day: d,
      isCurrentMonth: false,
    });
  }

  // Current month days
  for (let d = 1; d <= daysInCurr; d++) {
    cells.push({
      isoDate: toIsoDate(year, month, d),
      year,
      month,
      day: d,
      isCurrentMonth: true,
    });
  }

  // Trailing days to complete whole rows (35 or 42)
  const remainder = cells.length % 7;
  const trailingCount = remainder === 0 ? 0 : 7 - remainder;
  for (let d = 1; d <= trailingCount; d++) {
    cells.push({
      isoDate: toIsoDate(nextYear, nextMonth, d),
      year: nextYear,
      month: nextMonth,
      day: d,
      isCurrentMonth: false,
    });
  }

  return cells;
}

interface ArabicCalendarModalProps {
  open: boolean;
  title?: string;
  initialValue: string; // YYYY-MM-DD or '' (never auto-mutated on open)
  baghdadToday?: BaghdadNow;
  onConfirm: (isoDate: string) => void;
  onCancel: () => void;
}

export function ArabicCalendarModal({
  open,
  title = 'اختيار التاريخ',
  initialValue,
  baghdadToday,
  onConfirm,
  onCancel,
}: ArabicCalendarModalProps) {
  const today = useMemo(
    () => baghdadToday ?? getBaghdadNow(new Date()),
    [baghdadToday],
  );

  const [draftIso, setDraftIso] = useState<string>('');
  const [viewYear, setViewYear] = useState<number>(today.year);
  const [viewMonth, setViewMonth] = useState<number>(today.month);

  // Sync draft state ONLY when modal opens — never auto-changes empty or existing date
  useEffect(() => {
    if (!open) return;
    const parsed = initialValue ? parseIsoCalendarDate(initialValue) : null;
    if (parsed) {
      setDraftIso(initialValue);
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    } else {
      setDraftIso('');
      setViewYear(today.year);
      setViewMonth(today.month);
    }
  }, [open, initialValue, today.year, today.month]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  const gridCells = useMemo(
    () => buildSaturdayFirstMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const draftDisplay = useMemo(() => {
    if (!draftIso) return null;
    const p = parseIsoCalendarDate(draftIso);
    if (!p) return null;
    const { weekdayName } = getCalendarWeekday(p.year, p.month, p.day);
    return {
      weekdayName,
      formatted: formatCalendarDate(p.year, p.month, p.day),
    };
  }, [draftIso]);

  if (!open || typeof document === 'undefined') return null;

  function goToPrevMonth() {
    if (viewMonth === 1) {
      if (viewYear > MIN_CALENDAR_YEAR) {
        setViewYear((y) => y - 1);
        setViewMonth(12);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goToNextMonth() {
    if (viewMonth === 12) {
      if (viewYear < MAX_CALENDAR_YEAR) {
        setViewYear((y) => y + 1);
        setViewMonth(1);
      }
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToToday() {
    setViewYear(today.year);
    setViewMonth(today.month);
    setDraftIso(today.isoDate);
  }

  function handleDayClick(cell: CalendarCell) {
    setDraftIso(cell.isoDate);
    if (!cell.isCurrentMonth) {
      setViewYear(cell.year);
      setViewMonth(cell.month);
    }
  }

  return createPortal(
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="arabic-calendar-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2.5 backdrop-blur-[2px] sm:p-6"
    >
      <div className="max-h-[92dvh] w-full max-w-[440px] overflow-y-auto rounded-2xl border border-line bg-surface text-ink shadow-2xl sm:max-w-[465px]">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-2.5 border-b border-line bg-accent-soft/75 px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="flex items-center gap-2.5">
            <span className="icon-badge flex h-9 w-9 items-center justify-center rounded-xl">
              <CalendarDays className="h-4.5 w-4.5" strokeWidth={2.1} />
            </span>
            <div>
              <h2 className="text-[16.5px] font-extrabold text-rock sm:text-[18px]">
                {title}
              </h2>
              <p className="text-[12px] font-semibold text-ink-muted">
                التاريخ الميلادي بصيغة (يوم / شهر / سنة)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق التقويم"
            className="btn-secondary flex h-9 w-9 items-center justify-center rounded-xl"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-2.5 p-3 sm:space-y-3.5 sm:p-4.5">
          {/* Month / Year Prominent Banner + Prev/Next Buttons */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-2.5 py-2 sm:px-3.5">
            <button
              type="button"
              onClick={goToPrevMonth}
              aria-label="الشهر السابق"
              title="الشهر السابق"
              className="btn-secondary flex h-9.5 items-center gap-1 rounded-xl px-2.5 text-[13px] font-bold sm:h-10 sm:px-3.5"
            >
              <ChevronRight className="h-4.5 w-4.5" strokeWidth={2.2} />
              <span className="hidden sm:inline">السابق</span>
            </button>

            <div
              data-testid="calendar-header-label"
              className="text-center text-[17px] font-extrabold tracking-tight text-rock sm:text-[20px]"
            >
              {ARABIC_GREGORIAN_MONTHS[viewMonth - 1]}{' '}
              <span dir="ltr" className="font-mono text-accent">
                {viewYear}
              </span>
            </div>

            <button
              type="button"
              onClick={goToNextMonth}
              aria-label="الشهر التالي"
              title="الشهر التالي"
              className="btn-secondary flex h-9.5 items-center gap-1 rounded-xl px-2.5 text-[13px] font-bold sm:h-10 sm:px-3.5"
            >
              <span className="hidden sm:inline">التالي</span>
              <ChevronLeft className="h-4.5 w-4.5" strokeWidth={2.2} />
            </button>
          </div>

          {/* Quick Jump to Specific Month & Year + Jump Today */}
          <div className="grid grid-cols-12 items-center gap-2">
            <div className="col-span-5">
              <label htmlFor="cal-quick-month" className="sr-only">
                الانتقال السريع إلى الشهر
              </label>
              <select
                id="cal-quick-month"
                aria-label="الانتقال السريع إلى الشهر"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="h-10 w-full rounded-xl border border-line bg-canvas px-2 text-[13px] font-bold text-ink focus:border-accent focus:outline-none sm:px-2.5 sm:text-[13.5px]"
              >
                {ARABIC_GREGORIAN_MONTHS.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {idx + 1} — {mName}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-4">
              <label htmlFor="cal-quick-year" className="sr-only">
                الانتقال السريع إلى السنة
              </label>
              <select
                id="cal-quick-year"
                aria-label="الانتقال السريع إلى السنة"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="h-10 w-full rounded-xl border border-line bg-canvas px-2 font-mono text-[13.5px] font-bold text-ink focus:border-accent focus:outline-none sm:px-2.5 sm:text-[14px]"
              >
                {YEAR_OPTIONS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-3">
              <button
                type="button"
                onClick={handleJumpToToday}
                className="btn-secondary flex h-10 w-full items-center justify-center gap-1 rounded-xl px-2 text-[12.5px] font-bold text-accent sm:text-[13px]"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>اليوم</span>
              </button>
            </div>
          </div>

          {/* Weekday Headers: Strictly Saturday to Friday */}
          <div className="grid grid-cols-7 gap-1 text-center sm:gap-1.5">
            {SATURDAY_FIRST_WEEKDAYS.map((dayName) => (
              <div
                key={dayName}
                className="rounded-lg bg-surface-muted/75 py-1.5 text-[11.5px] font-extrabold text-ink-muted sm:text-[12.5px]"
              >
                {dayName}
              </div>
            ))}
          </div>

          {/* Calendar Day Grid */}
          <div
            data-testid="calendar-days-grid"
            className="grid grid-cols-7 gap-1 sm:gap-1.5"
          >
            {gridCells.map((cell) => {
              const isToday = cell.isoDate === today.isoDate;
              const isSelected = cell.isoDate === draftIso;

              return (
                <button
                  key={cell.isoDate}
                  type="button"
                  data-iso={cell.isoDate}
                  aria-label={`${cell.day}/${cell.month}/${cell.year}${isToday ? ' (اليوم)' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => handleDayClick(cell)}
                  className={`relative flex h-9.5 flex-col items-center justify-center rounded-xl font-mono text-[14.5px] font-bold transition-all sm:h-11 sm:text-[16px] ${
                    isSelected
                      ? 'primary-action scale-[1.03] shadow-md ring-2 ring-accent/40'
                      : isToday
                        ? 'border-2 border-accent bg-accent-soft text-accent shadow-sm hover:brightness-95'
                        : cell.isCurrentMonth
                          ? 'border border-line/70 bg-canvas text-ink hover:border-accent/60 hover:bg-accent-soft/60'
                          : 'border border-transparent bg-transparent text-ink-muted/45 hover:bg-surface-muted/60 hover:text-ink-muted'
                  }`}
                >
                  <span className="tabular-nums leading-none">{cell.day}</span>
                  {isToday && (
                    <span
                      className={`mt-0.5 text-[9px] font-sans font-extrabold leading-none ${
                        isSelected ? 'text-on-primary/90' : 'text-accent'
                      }`}
                    >
                      اليوم
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Date Live Summary Box */}
          <div
            data-testid="calendar-selected-summary"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/35 bg-accent-soft/60 px-3.5 py-2 text-[13.5px] sm:text-[14.5px]"
          >
            {draftDisplay ? (
              <>
                <span className="font-bold text-rock">
                  التاريخ المختار: {draftDisplay.weekdayName}
                </span>
                <span dir="ltr" className="font-mono text-[15.5px] font-extrabold text-accent">
                  {draftDisplay.formatted}
                </span>
              </>
            ) : (
              <span className="font-semibold text-ink-muted">
                اضغط على أي يوم في التقويم لاختيار التاريخ
              </span>
            )}
          </div>

          {/* Modal Action Buttons: Confirm & Cancel */}
          <div className="grid grid-cols-2 gap-2 pt-0.5 sm:flex sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={onCancel}
              className="btn-secondary h-10 rounded-xl px-4 text-[14px] font-bold sm:min-w-[105px] sm:px-5 sm:text-[14.5px]"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={!draftIso}
              onClick={() => {
                if (draftIso) onConfirm(draftIso);
              }}
              className="primary-action flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-[14.5px] font-extrabold disabled:cursor-not-allowed disabled:opacity-45 sm:min-w-[130px] sm:px-6 sm:text-[15px]"
            >
              <Check className="h-4.5 w-4.5" strokeWidth={2.5} />
              <span>تأكيد</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
