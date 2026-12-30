import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { StaffEntry, StaffSelectionValue } from '../types';
import { resolveStaffSelection } from '../lib/templateEngine';
import {
  getStaffDedupeKey,
  searchStaffEntries,
} from '../lib/unifiedSearch';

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
  /** Compact horizontal selected strip without hiding manual input/search */
  compactSelectedCard?: boolean;
  /** Hide the inner clear-selection button (used when outer row provides delete) */
  hideClearSelectionButton?: boolean;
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
      const key = getStaffDedupeKey(matched);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(matched);
    }
    return out;
  }, [mode, value, staffEntries]);

  const selectedMultiKeySet = useMemo(
    () => new Set(selectedMultiple.map((e) => getStaffDedupeKey(e))),
    [selectedMultiple],
  );

  const [query, setQuery] = useState(() =>
    mode === 'single' && selectedSingle ? selectedSingle.name : '',
  );
  const [open, setOpen] = useState(false);
  const [browseAllMode, setBrowseAllMode] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const suppressFocusReopenRef = useRef(false);
  const prevValueRef = useRef(value);

  // Sync input text whenever parent changes or clears selected value externally
  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      if (mode === 'single') {
        if (selectedSingle) {
          setQuery(selectedSingle.name);
        } else if (!value) {
          setQuery('');
        }
      }
    }
  }, [mode, value, selectedSingle]);

  // Close suggestions dropdown on outside click or touch tap
  useEffect(() => {
    function handleOutsidePointer(e: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setBrowseAllMode(false);
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => document.removeEventListener('pointerdown', handleOutsidePointer);
  }, []);

  // Scrollable ranked search results via canonical search engine (supports empty browse & typed filtering)
  const searchResults = useMemo<StaffEntry[]>(() => {
    const rawQ = browseAllMode ? '' : query.trim();
    if (!rawQ) {
      return searchStaffEntries(staffEntries, '', {
        limit: 150,
        excludeKeys: mode === 'multiple' ? selectedMultiKeySet : undefined,
        includeAllWhenEmpty: true,
      });
    }
    return searchStaffEntries(staffEntries, rawQ, {
      limit: 60,
      excludeKeys: mode === 'multiple' ? selectedMultiKeySet : undefined,
      includeAllWhenEmpty: true,
    });
  }, [query, browseAllMode, staffEntries, mode, selectedMultiKeySet]);

  useEffect(() => {
    setActiveIndex(0);
  }, [searchResults.length, query, browseAllMode]);

  // Keep keyboard-highlighted option scrolled into view
  useEffect(() => {
    if (!open || searchResults.length === 0) return;
    const node = optionRefs.current[activeIndex];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open, searchResults.length]);

  function handleSelectEntry(entry: StaffEntry) {
    const selection: StaffSelectionValue = {
      lineIndex: entry.lineIndex,
      name: entry.name,
      employeeId: entry.employeeId,
    };

    if (mode === 'single') {
      onChangeSingle?.(selection);
      setQuery(entry.name);
      setOpen(false);
      setBrowseAllMode(false);
      setActiveIndex(0);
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
      suppressFocusReopenRef.current = true;
      setQuery('');
      setOpen(false);
      setBrowseAllMode(false);
      setActiveIndex(0);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        suppressFocusReopenRef.current = false;
      });
    }
  }

  function handleClearSingle() {
    onChangeSingle?.('');
    setQuery('');
    setBrowseAllMode(false);
    setOpen(true);
    setActiveIndex(0);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  function handleRemoveMultiple(target: StaffEntry) {
    const targetKey = getStaffDedupeKey(target);
    const next = selectedMultiple
      .filter((e) => getStaffDedupeKey(e) !== targetKey)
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
        setBrowseAllMode(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (selectedSingle && query.trim() === selectedSingle.name) {
          setBrowseAllMode(true);
        }
        setOpen(true);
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
      setBrowseAllMode(false);
    }
  }

  const listboxId = inputId ? `${inputId}-listbox` : undefined;

  return (
    <div ref={containerRef} className="relative space-y-2">
      {/* Always-available Editable Search + Dropdown Trigger */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 right-3.5 h-4.5 w-4.5 -translate-y-1/2 text-ink-muted" />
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
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={query}
          onFocus={() => {
            if (suppressFocusReopenRef.current) return;
            if (selectedSingle && query.trim() === selectedSingle.name) {
              setBrowseAllMode(true);
            } else {
              setBrowseAllMode(false);
            }
            setOpen(true);
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            setQuery(nextText);
            setBrowseAllMode(false);
            setOpen(true);
            if (mode === 'single' && selectedSingle && nextText !== selectedSingle.name) {
              onChangeSingle?.('');
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder || 'اكتب اسم المنتسب أو جزءاً منه أو الرقم الوظيفي، أو اختر من القائمة...'
          }
          className="h-11 w-full rounded-xl border border-line bg-surface pr-10 pl-16 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
        />

        <div className="absolute top-1/2 left-1.5 flex -translate-y-1/2 items-center gap-0.5">
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setBrowseAllMode(false);
                setOpen(true);
                setActiveIndex(0);
                if (mode === 'single' && selectedSingle) {
                  onChangeSingle?.('');
                }
                inputRef.current?.focus();
              }}
              aria-label="مسح النص"
              className="icon-btn-tactile flex h-8 w-8 items-center justify-center rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (open) {
                setOpen(false);
                setBrowseAllMode(false);
              } else {
                setBrowseAllMode(
                  Boolean(selectedSingle && query.trim() === selectedSingle.name) ||
                    query.trim().length === 0,
                );
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            aria-label="فتح قائمة المنتسبين"
            className="icon-btn-tactile flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-150 ${
                open ? 'rotate-180 text-accent' : ''
              }`}
            />
          </button>
        </div>

        {/* Scrollable Dropdown List (Desktop + Mobile Touch Friendly) */}
        {open && (
          <div
            id={listboxId}
            role="listbox"
            aria-label="قائمة المنتسبين الرسمية"
            className="absolute right-0 left-0 z-40 mt-1.5 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1.5 shadow-2xl"
          >
            {staffEntries.length === 0 ? (
              <div className="px-4 py-3 text-center text-[14px] font-bold text-ink-muted">
                الدليل الرسمي فارغ حالياً
              </div>
            ) : searchResults.length === 0 ? (
              <div className="space-y-1 px-4 py-3 text-center">
                <div className="text-[14px] font-bold text-ink-muted">
                  لا توجد نتائج مطابقة لعبارة «{query.trim()}»
                </div>
                <div className="text-[12.5px] text-ink-muted/85">
                  يمكنك الاستمرار بالكتابة اليدوية أو تعديل عبارة البحث للاختيار من الدليل.
                </div>
              </div>
            ) : (
              <>
                <div className="sticky top-0 z-10 mb-1 flex items-center justify-between rounded-lg border border-line/70 bg-surface/95 px-3 py-1.5 text-[12px] font-semibold text-ink-muted backdrop-blur-xs">
                  <span>
                    {browseAllMode || !query.trim()
                      ? `قائمة الدليل الرسمي (${staffEntries.length})`
                      : `نتائج البحث (${searchResults.length})`}
                  </span>
                  <span>الاسم الرباعي · الرقم الوظيفي</span>
                </div>

                {searchResults.map((entry, idx) => {
                  const isHighlighted = idx === activeIndex;
                  const isSelected =
                    selectedSingle &&
                    getStaffDedupeKey(selectedSingle) === getStaffDedupeKey(entry);
                  return (
                    <button
                      key={`${entry.lineIndex}_${entry.employeeId}_${entry.name}`}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={Boolean(isSelected || isHighlighted)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                      }}
                      onClick={() => handleSelectEntry(entry)}
                      className={`flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-1.5 rounded-lg px-3.5 py-2.5 text-right transition-colors sm:flex-nowrap sm:items-center ${
                        isSelected
                          ? 'border border-accent/40 bg-accent-soft text-rock'
                          : isHighlighted
                            ? 'bg-accent-soft/75 text-rock'
                            : 'text-ink hover:bg-accent-soft/50'
                      }`}
                    >
                      <span className="min-w-0 flex-1 whitespace-normal break-words text-[15px] font-bold leading-snug">
                        {entry.name}
                      </span>

                      <div className="flex shrink-0 items-center gap-2">
                        {entry.needsReview && (
                          <span className="rounded bg-warn-surface px-1.5 py-0.5 text-[11.5px] font-bold text-warn-ink">
                            مراجعة
                          </span>
                        )}
                        <span className="rounded-md border border-line bg-surface px-2.5 py-0.5 font-mono text-[13px] font-bold text-accent tabular-nums">
                          {entry.employeeId ? `الرقم: ${entry.employeeId}` : 'بدون رقم'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>

      {/* Confirmed Selected Single Staff Official Summary (full 4-part name + ID) */}
      {mode === 'single' && selectedSingle && (
        compactSelectedCard ? (
          <div
            data-testid="selected-staff-card"
            dir="rtl"
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/60 bg-accent-soft/80 px-3 py-1.5"
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
              <span className="whitespace-normal break-words text-[14px] font-bold leading-snug text-rock">
                {selectedSingle.name}
              </span>
              <span className="shrink-0 rounded-md border border-accent/40 bg-surface px-2 py-0.5 font-mono text-[12px] font-bold text-accent tabular-nums">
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
                className="btn-secondary flex h-7 shrink-0 items-center gap-1 px-2 text-[12px] font-bold"
              >
                <X className="h-3.5 w-3.5" />
                <span>تغيير</span>
              </button>
            )}
          </div>
        ) : (
          <div
            data-testid="selected-staff-card"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/70 bg-accent-soft/85 px-4 py-2.5"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
              <span className="icon-badge flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                <UserCheck className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="whitespace-normal break-words text-[15px] font-bold leading-snug text-rock">
                    {selectedSingle.name}
                  </span>
                  <span className="shrink-0 rounded-md border border-accent/40 bg-surface px-2 py-0.5 font-mono text-[12.5px] font-bold text-accent tabular-nums">
                    الرقم الوظيفي: {selectedSingle.employeeId || 'غير محدد'}
                  </span>
                  {selectedSingle.needsReview && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-warn-line bg-warn-surface px-2 py-0.5 text-[12px] font-bold text-warn-ink">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      مراجعة الرقم المكرر
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[12px] font-semibold text-accent">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>معتمد من الدليل الرسمي للمنتسبين</span>
                </div>
              </div>
            </div>

            {!hideClearSelectionButton && (
              <button
                type="button"
                onClick={handleClearSingle}
                aria-label="مسح اختيار المنتسب"
                className="btn-secondary flex h-8.5 shrink-0 items-center gap-1.5 px-3 text-[13px] font-bold"
              >
                <X className="h-3.5 w-3.5" />
                <span>مسح الاختيار</span>
              </button>
            )}
          </div>
        )
      )}

      {/* Selected Multiple Staff Chips */}
      {mode === 'multiple' && selectedMultiple.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {selectedMultiple.map((entry) => (
              <span
                key={`${entry.lineIndex}_${entry.employeeId}_${entry.name}`}
                className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-accent bg-accent-soft px-3 py-1.5 text-[14px] font-bold leading-snug text-rock"
              >
                <span className="whitespace-normal break-words">{entry.name}</span>
                <span className="shrink-0 font-mono text-[12.5px] text-accent tabular-nums">
                  ({entry.employeeId || 'بدون رقم'})
                </span>
                <button
                  type="button"
                  aria-label={`إزالة ${entry.name}`}
                  onClick={() => handleRemoveMultiple(entry)}
                  className="shrink-0 rounded p-0.5 hover:bg-surface"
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
