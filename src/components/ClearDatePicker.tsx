import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import {
  addCalendarDays,
  formatCalendarDate,
  getBaghdadNow,
  getCalendarWeekday,
  parseIsoCalendarDate,
} from '../lib/baghdadTime';
import type { BaghdadNow } from '../lib/baghdadTime';
import { ArabicCalendarModal } from './ArabicCalendarModal';

interface ClearDatePickerProps {
  label: string;
  value: string; // YYYY-MM-DD
  onChange: (isoDate: string) => void;
  baghdadToday?: BaghdadNow;
  selectId?: string;
  dateInputId?: string;
  required?: boolean;
  showQuickSelect?: boolean;
}

export function ClearDatePicker({
  label,
  value,
  onChange,
  baghdadToday,
  selectId,
  dateInputId,
  required = false,
  showQuickSelect = true,
}: ClearDatePickerProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);

  const today = useMemo(
    () => baghdadToday ?? getBaghdadNow(new Date()),
    [baghdadToday],
  );

  const yesterdayIso = useMemo(() => {
    return addCalendarDays(
      { year: today.year, month: today.month, day: today.day },
      -1,
    ).isoDate;
  }, [today]);

  const dateOptions = useMemo(() => {
    if (!showQuickSelect) return [];
    const base = {
      year: today.year,
      month: today.month,
      day: today.day,
    };
    const list: Array<{ iso: string; label: string }> = [];
    for (let offset = 7; offset >= -30; offset--) {
      const d = addCalendarDays(base, offset);
      const tag =
        offset === 0
          ? 'اليوم — '
          : offset === -1
            ? 'أمس — '
            : offset === 1
              ? 'غداً — '
              : '';
      list.push({
        iso: d.isoDate,
        label: `${tag}${d.weekdayName} (${d.dateFormatted})`,
      });
    }
    return list;
  }, [today, showQuickSelect]);

  const resolvedDisplay = useMemo(() => {
    if (!value) return null;
    const parsed = parseIsoCalendarDate(value);
    if (!parsed) return null;
    const { weekdayName } = getCalendarWeekday(
      parsed.year,
      parsed.month,
      parsed.day,
    );
    const formatted = formatCalendarDate(parsed.year, parsed.month, parsed.day);
    return { weekdayName, formatted };
  }, [value]);

  const isInDropdown = dateOptions.some((o) => o.iso === value);

  return (
    <>
      {!showQuickSelect ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={dateInputId}
              className="text-[15px] font-bold text-rock"
            >
              {label} {required && <span className="text-danger-ink">*</span>}
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChange(today.isoDate)}
                className={`rounded-lg px-2 py-0.5 text-[12px] font-bold transition-colors ${
                  value === today.isoDate
                    ? 'bg-accent text-on-primary'
                    : 'text-ink-muted hover:bg-accent-soft hover:text-accent'
                }`}
              >
                اليوم
              </button>
              <button
                type="button"
                onClick={() => onChange(yesterdayIso)}
                className={`rounded-lg px-2 py-0.5 text-[12px] font-bold transition-colors ${
                  value === yesterdayIso
                    ? 'bg-accent text-on-primary'
                    : 'text-ink-muted hover:bg-accent-soft hover:text-accent'
                }`}
              >
                أمس
              </button>
            </div>
          </div>

          <button
            id={dateInputId}
            type="button"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={calendarOpen}
            onClick={() => setCalendarOpen(true)}
            className="flex h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 text-right shadow-sm transition-colors hover:border-accent focus:border-accent focus:outline-none"
          >
            <span className="flex items-center gap-2.5 truncate">
              <CalendarDays className="h-5 w-5 shrink-0 text-accent" />
              {resolvedDisplay ? (
                <span className="flex items-center gap-2 text-[15.5px] font-bold text-ink">
                  <span dir="ltr" className="font-mono text-[16px]">
                    {resolvedDisplay.formatted}
                  </span>
                  <span className="text-[13.5px] font-semibold text-ink-muted">
                    ({resolvedDisplay.weekdayName})
                  </span>
                </span>
              ) : (
                <span className="text-[15px] font-semibold text-ink-muted">
                  اضغط لاختيار التاريخ...
                </span>
              )}
            </span>

            <span className="shrink-0 rounded-lg bg-accent-soft px-2.5 py-1 text-[12px] font-bold text-accent">
              التقويم
            </span>
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={selectId || dateInputId}
              className="text-[15px] font-bold text-rock"
            >
              {label} {required && <span className="text-danger-ink">*</span>}
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChange(today.isoDate)}
                className={`rounded-lg px-2.5 py-1 text-[12.5px] font-bold transition-colors ${
                  value === today.isoDate ? 'primary-action' : 'btn-secondary'
                }`}
              >
                اليوم
              </button>
              <button
                type="button"
                onClick={() => onChange(yesterdayIso)}
                className={`rounded-lg px-2.5 py-1 text-[12.5px] font-bold transition-colors ${
                  value === yesterdayIso ? 'primary-action' : 'btn-secondary'
                }`}
              >
                أمس
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <select
                id={selectId}
                aria-label={`${label} - اختيار سريع`}
                value={isInDropdown ? value : '__custom__'}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') {
                    onChange(e.target.value);
                  }
                }}
                className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px] font-bold text-ink focus:border-accent focus:outline-none"
              >
                {!isInDropdown && (
                  <option value="__custom__">
                    {resolvedDisplay
                      ? `${resolvedDisplay.weekdayName} (${resolvedDisplay.formatted})`
                      : '-- اختر من التقويم --'}
                  </option>
                )}
                {dateOptions.map((opt) => (
                  <option key={opt.iso} value={opt.iso}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-5">
              <button
                id={dateInputId}
                type="button"
                aria-label={`${label} - فتح التقويم`}
                aria-haspopup="dialog"
                aria-expanded={calendarOpen}
                onClick={() => setCalendarOpen(true)}
                className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 shadow-sm transition-colors hover:border-accent focus:border-accent focus:outline-none"
              >
                <span className="flex items-center gap-2 truncate">
                  <CalendarDays className="h-4.5 w-4.5 shrink-0 text-accent" />
                  <span
                    dir="ltr"
                    className="font-mono text-[15px] font-bold text-ink"
                  >
                    {resolvedDisplay ? resolvedDisplay.formatted : 'DD/MM/YYYY'}
                  </span>
                </span>
                <span className="shrink-0 rounded-lg bg-accent-soft px-2 py-0.5 text-[11.5px] font-bold text-accent">
                  التقويم
                </span>
              </button>
            </div>
          </div>

          {resolvedDisplay && (
            <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-1.5 text-[14px] font-bold text-rock">
              <CalendarDays className="h-4 w-4 shrink-0 text-accent" />
              <span>
                التاريخ المختار: {resolvedDisplay.weekdayName} —{' '}
                <span dir="ltr" className="font-mono text-accent">
                  {resolvedDisplay.formatted}
                </span>
              </span>
            </div>
          )}
        </div>
      )}

      <ArabicCalendarModal
        open={calendarOpen}
        title={label}
        initialValue={value}
        baghdadToday={today}
        onConfirm={(iso) => {
          onChange(iso);
          setCalendarOpen(false);
        }}
        onCancel={() => setCalendarOpen(false)}
      />
    </>
  );
}
