import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { AlertTriangle, CheckCircle2, Search, UserCheck, X } from 'lucide-react';
import type { StaffEntry, StaffSelectionValue } from '../types';
import { normAr } from '../lib/retrieval';
import { resolveStaffSelection } from '../lib/templateEngine';

interface IndexedStaffItem {
  entry: StaffEntry;
  normName: string;
  normId: string;
}

interface StaffSearchInputProps {
  staffEntries: StaffEntry[];
  mode: 'single' | 'multiple';
  value:
    | string
    | StaffSelectionValue
    | Array<string | StaffSelectionValue>
    | undefined;
  onChangeSingle?: (val: StaffSelectionValue | '') => void;
  onChangeMultiple?: (val: StaffSelectionValue[]) => void;
  placeholder?: string;
  inputId?: string;
  ariaLabel?: string;
  /** Compact single-line horizontal selected card matching empty search row height */
  compactSelectedCard?: boolean;
  /** Hide the inner clear-selection button (used when outer row provides delete) */
  hideClearSelectionButton?: boolean;
}

function normalizeDigits(str: string): string {
  return str.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function StaffSearchInput({
  staffEntries,
  mode,
  value,
  onChangeSingle,
  onChangeMultiple,
  placeholder,
  inputId,
  ariaLabel,
  compactSelectedCard = false,
  hideClearSelectionButton = false,
}: StaffSearchInputProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Deduplicate and pre-index staff entries once for instant search without UI lag
  const indexedStaff = useMemo<IndexedStaffItem[]>(() => {
    const seen = new Set<string>();
    const list: IndexedStaffItem[] = [];
    for (const entry of staffEntries) {
      const cleanName = entry.name.trim();
      if (!cleanName) continue;
      const normName = normAr(cleanName);
      const normId = normalizeDigits(entry.employeeId.trim());
      const dedupeKey = `${normName}::${normId}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      list.push({ entry, normName, normId });
    }
    return list;
  }, [staffEntries]);

  // Resolve confirmed DB record(s) from current field value
  const selectedSingle = useMemo<StaffEntry | null>(() => {
    if (mode !== 'single' || !value || Array.isArray(value)) return null;
    return resolveStaffSelection(value as string | StaffSelectionValue, staffEntries);
  }, [mode, value, staffEntries]);

  const selectedMultiple = useMemo<StaffEntry[]>(() => {
    if (mode !== 'multiple' || !Array.isArray(value)) return [];
    const seen = new Set<string>();
    const out: StaffEntry[] = [];
    for (const item of value) {
      const matched = resolveStaffSelection(
        item as string | StaffSelectionValue,
        staffEntries,
      );
      if (!matched) continue;
      const key = `${normAr(matched.name)}::${matched.employeeId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(matched);
    }
    return out;
  }, [mode, value, staffEntries]);

  const selectedMultiKeySet = useMemo(
    () =>
      new Set(
        selectedMultiple.map((e) => `${normAr(e.name)}::${e.employeeId}`),
      ),
    [selectedMultiple],
  );

  // Close suggestions dropdown on outside click
  useEffect(() => {
    function handleDocMouseDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleDocMouseDown);
    return () => document.removeEventListener('mousedown', handleDocMouseDown);
  }, []);

  // Instant search results when user types (never shows unrequested giant dump)
  const searchResults = useMemo<StaffEntry[]>(() => {
    const rawQ = query.trim();
    if (!rawQ) return [];
    const normQ = normAr(normalizeDigits(rawQ));
    const tokens = normQ.split(' ').filter(Boolean);
    if (tokens.length === 0) return [];

    const scored: Array<{ entry: StaffEntry; score: number }> = [];

    for (const item of indexedStaff) {
      const { entry, normName, normId } = item;

      if (mode === 'multiple') {
        const key = `${normName}::${entry.employeeId}`;
        if (selectedMultiKeySet.has(key)) continue;
      }

      let score = 0;
      if (normId && normId === normQ) {
        score = 100;
      } else if (normId && normId.startsWith(normQ)) {
        score = 85;
      } else if (normId && normId.includes(normQ)) {
        score = 70;
      } else if (normName === normQ) {
        score = 95;
      } else if (normName.startsWith(normQ)) {
        score = 80;
      } else if (normName.includes(normQ)) {
        score = 65;
      } else if (
        tokens.length > 1 &&
        tokens.every((t) => normName.includes(t) || normId.includes(t))
      ) {
        score = 50;
      }

      if (score > 0) {
        scored.push({ entry, score });
      }
    }

    scored.sort(
      (a, b) =>
        b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'ar'),
    );
    return scored.slice(0, 25).map((s) => s.entry);
  }, [query, indexedStaff, mode, selectedMultiKeySet]);

  useEffect(() => {
    setActiveIndex(0);
  }, [searchResults.length, query]);

  function handleSelectEntry(entry: StaffEntry) {
    const selection: StaffSelectionValue = {
      lineIndex: entry.lineIndex,
      name: entry.name,
      employeeId: entry.employeeId,
    };

    if (mode === 'single') {
      onChangeSingle?.(selection);
      setQuery('');
      setOpen(false);
    } else {
      const next = [
        ...selectedMultiple.map((e) => ({
          lineIndex: e.lineIndex,
          name: e.name,
          employeeId: e.employeeId,
        })),
        selection,
      ];
      onChangeMultiple?.(next);
      setQuery('');
      setOpen(false);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  function handleClearSingle() {
    onChangeSingle?.('');
    setQuery('');
    setOpen(false);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  function handleRemoveMultiple(target: StaffEntry) {
    const targetKey = `${normAr(target.name)}::${target.employeeId}`;
    const next = selectedMultiple
      .filter((e) => `${normAr(e.name)}::${e.employeeId}` !== targetKey)
      .map((e) => ({
        lineIndex: e.lineIndex,
        name: e.name,
        employeeId: e.employeeId,
      }));
    onChangeMultiple?.(next);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!open || searchResults.length === 0) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = searchResults[activeIndex];
      if (picked) handleSelectEntry(picked);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  }

  const showDropdown = open && query.trim().length > 0;

  return (
    <div ref={containerRef} className="relative space-y-2.5">
      {/* Selected Confirmed Single Staff Card */}
      {mode === 'single' && selectedSingle ? (
        compactSelectedCard ? (
          <div
            data-testid="selected-staff-card"
            dir="rtl"
            className="flex h-11 min-w-0 items-center justify-between gap-3 rounded-xl border border-accent bg-accent-soft px-3.5"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="truncate text-[15px] font-bold text-rock">
                {selectedSingle.name}
              </span>
              <span className="shrink-0 rounded-md border border-accent/40 bg-surface px-2 py-0.5 font-mono text-[12.5px] font-bold text-accent">
                الرقم الوظيفي: {selectedSingle.employeeId || 'غير محدد'}
              </span>
              {selectedSingle.needsReview && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-warn-line bg-warn-surface px-1.5 py-0.5 text-[11px] font-bold text-warn-ink">
                  <AlertTriangle className="h-3 w-3" />
                  مراجعة
                </span>
              )}
            </div>

            {!hideClearSelectionButton && (
              <button
                type="button"
                onClick={handleClearSingle}
                aria-label="مسح اختيار المنتسب"
                className="btn-secondary flex h-8 shrink-0 items-center gap-1 px-2.5 text-[12.5px] font-bold"
              >
                <X className="h-3.5 w-3.5" />
                <span>مسح الاختيار</span>
              </button>
            )}
          </div>
        ) : (
          <div
            data-testid="selected-staff-card"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent bg-accent-soft px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="icon-badge flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <UserCheck className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15.5px] font-bold text-rock">
                    {selectedSingle.name}
                  </span>
                  <span className="rounded-md border border-accent/40 bg-surface px-2 py-0.5 font-mono text-[13px] font-bold text-accent">
                    الرقم الوظيفي: {selectedSingle.employeeId || 'غير محدد'}
                  </span>
                  {selectedSingle.needsReview && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-warn-line bg-warn-surface px-2 py-0.5 text-[12px] font-bold text-warn-ink">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      مراجعة الرقم المكرر
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[12.5px] font-semibold text-accent">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>سجل موثق من قاعدة البيانات</span>
                </div>
              </div>
            </div>

            {!hideClearSelectionButton && (
              <button
                type="button"
                onClick={handleClearSingle}
                aria-label="مسح اختيار المنتسب"
                className="btn-secondary flex h-9 shrink-0 items-center gap-1.5 px-3 text-[13.5px] font-bold"
              >
                <X className="h-4 w-4" />
                <span>مسح الاختيار</span>
              </button>
            )}
          </div>
        )
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 right-3.5 h-5 w-5 -translate-y-1/2 text-ink-muted" />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label={ariaLabel || 'البحث عن منتسب بالاسم أو الرقم الوظيفي'}
            aria-expanded={showDropdown}
            aria-autocomplete="list"
            value={query}
            onFocus={() => {
              if (query.trim().length > 0) setOpen(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              placeholder || 'اكتب اسم المنتسب أو جزءاً منه أو الرقم الوظيفي...'
            }
            className="h-11 w-full rounded-xl border border-line bg-surface pr-10 pl-10 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
          />

          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setOpen(false);
                inputRef.current?.focus();
              }}
              aria-label="مسح نص البحث"
              className="icon-btn-tactile absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          {/* Instant Autocomplete Suggestions Directly Below Input */}
          {showDropdown && (
            <div
              role="listbox"
              aria-label="اقتراحات المنتسبين"
              className="absolute right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl"
            >
              {searchResults.length === 0 ? (
                <div className="px-4 py-3 text-center text-[14.5px] font-bold text-ink-muted">
                  لا توجد نتائج مطابقة
                </div>
              ) : (
                searchResults.map((entry, idx) => {
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={`${entry.lineIndex}_${entry.employeeId}_${entry.name}`}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectEntry(entry);
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-right transition-colors ${
                        isHighlighted
                          ? 'bg-accent-soft text-rock'
                          : 'text-ink hover:bg-accent-soft/60'
                      }`}
                    >
                      <span className="min-w-0 truncate text-[15px] font-bold">
                        {entry.name}
                      </span>

                      <div className="flex shrink-0 items-center gap-2">
                        {entry.needsReview && (
                          <span className="rounded bg-warn-surface px-1.5 py-0.5 text-[11.5px] font-bold text-warn-ink">
                            مراجعة
                          </span>
                        )}
                        <span className="rounded-md border border-line bg-surface px-2.5 py-0.5 font-mono text-[13px] font-bold text-accent">
                          {entry.employeeId ? `الرقم: ${entry.employeeId}` : 'بدون رقم'}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {mode === 'single' && !selectedSingle && query.trim().length > 0 && searchResults.length > 0 && (
            <p className="mt-1 text-[12.5px] font-medium text-ink-muted">
              اضغط على اسم المنتسب من القائمة لاعتماده في الكتاب.
            </p>
          )}
        </div>
      )}

      {/* Selected Multiple Staff Chips */}
      {mode === 'multiple' && selectedMultiple.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {selectedMultiple.map((entry) => (
              <span
                key={`${entry.lineIndex}_${entry.employeeId}`}
                className="inline-flex items-center gap-2 rounded-xl border border-accent bg-accent-soft px-3 py-1.5 text-[14px] font-bold text-rock"
              >
                <span>{entry.name}</span>
                <span className="font-mono text-[12.5px] text-accent">
                  ({entry.employeeId || 'بدون رقم'})
                </span>
                <button
                  type="button"
                  aria-label={`إزالة ${entry.name}`}
                  onClick={() => handleRemoveMultiple(entry)}
                  className="rounded p-0.5 hover:bg-surface"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onChangeMultiple?.([])}
            className="text-[12.5px] font-bold text-ink-muted hover:text-danger-ink"
          >
            مسح جميع المنتسبين المختارين
          </button>
        </div>
      )}
    </div>
  );
}
