import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BookmarkPlus,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileText,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { proofreadFreeTextField } from '../lib/arabicProofreader';
import type {
  HistoryRecord,
  StaffEntry,
  StaffSelectionValue,
} from '../types';
import { copyToClipboard } from '../lib/letterParser';
import { normAr, parseStaffList } from '../lib/retrieval';
import { resolveStaffSelection } from '../lib/templateEngine';
import {
  buildNoFamilyAllowanceEndorsement,
  buildServiceContinuityEndorsement,
  deleteSavedDestination,
  filterDestinationSuggestions,
  loadSavedDestinations,
  normalizeEndorsementInput,
  persistSavedDestination,
  type EndorsementModelType,
} from '../lib/endorsementBuilder';
import { StaffSearchInput } from './StaffSearchInput';
import { ElectronicBookButton } from './ElectronicBookButton';

interface EndorsementsViewProps {
  rawNames: string;
  onRecordHistory?: (entry: Omit<HistoryRecord, 'id' | 'timestamp'>) => void;
}

const OUTPUT_TEXT_METRICS =
  'w-full px-6 pb-7 pt-4 sm:px-8 sm:pb-8 sm:pt-5 text-[20px] sm:text-[21.5px] leading-[1.9] font-normal tracking-normal break-words whitespace-pre-wrap';

interface DestinationComboboxProps {
  inputId: string;
  value: string;
  onChange: (val: string) => void;
  savedDestinations: string[];
  onSaveDestination: (val: string) => void;
  onDeleteDestination: (val: string) => void;
  placeholder?: string;
}

function DestinationCombobox({
  inputId,
  value,
  onChange,
  savedDestinations,
  onSaveDestination,
  onDeleteDestination,
  placeholder = 'اكتب الجهة الموجه إليها الكتاب أو اختر من المحفوظات...',
}: DestinationComboboxProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const suggestions = useMemo(
    () => filterDestinationSuggestions(savedDestinations, value),
    [savedDestinations, value],
  );

  const cleanVal = normalizeEndorsementInput(value);
  const alreadySaved = useMemo(() => {
    if (!cleanVal) return true;
    const key = normAr(cleanVal);
    return savedDestinations.some((item) => normAr(item) === key);
  }, [cleanVal, savedDestinations]);

  useEffect(() => {
    function handleOutsideMouseDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setHighlightIdx(-1);
      }
    }
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () =>
      document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, []);

  function handleSelect(item: string) {
    onChange(item);
    setOpen(false);
    setHighlightIdx(-1);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx(suggestions.length > 0 ? 0 : -1);
      return;
    }

    if (!open) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setHighlightIdx(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setHighlightIdx((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setHighlightIdx((prev) =>
          prev <= 0 ? suggestions.length - 1 : prev - 1,
        );
      }
    } else if (e.key === 'Enter' && highlightIdx >= 0) {
      const picked = suggestions[highlightIdx];
      if (picked) {
        e.preventDefault();
        handleSelect(picked);
      }
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <div
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
        className="flex h-12 cursor-text items-center overflow-hidden rounded-xl border border-line bg-surface transition-colors focus-within:border-accent"
      >
        <Building2
          className="mr-3.5 h-4.5 w-4.5 shrink-0 text-ink-muted"
          strokeWidth={2}
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`${inputId}-listbox`}
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setHighlightIdx(-1);
          }}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-lpignore="true"
          data-1p-ignore="true"
          placeholder={placeholder}
          className="h-full w-full flex-1 bg-transparent px-3 text-[16px] font-semibold text-ink placeholder:text-[14.5px] placeholder:font-normal placeholder:text-ink-muted/60 focus:outline-none"
        />

        {value.trim() && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setHighlightIdx(-1);
              inputRef.current?.focus();
            }}
            aria-label="مسح الجهة"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
            inputRef.current?.focus();
          }}
          aria-label="عرض الجهات المحفوظة"
          className="flex h-full w-10 shrink-0 items-center justify-center border-r border-line text-ink-muted transition-colors hover:bg-canvas hover:text-accent"
        >
          <ChevronDown
            className={`h-4.5 w-4.5 transition-transform ${open ? 'rotate-180 text-accent' : ''}`}
            strokeWidth={2.2}
          />
        </button>
      </div>

      {open && (
        <div
          id={`${inputId}-listbox`}
          role="listbox"
          className="absolute right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-lg"
        >
          {cleanVal && !alreadySaved && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSaveDestination(cleanVal);
              }}
              className="mb-1 flex w-full items-center gap-2 rounded-lg border border-accent/25 bg-accent-soft/60 px-3 py-2 text-right text-[13.5px] font-bold text-accent transition-colors hover:bg-accent-soft"
            >
              <BookmarkPlus className="h-4 w-4 shrink-0" strokeWidth={2.2} />
              <span className="truncate">
                حفظ «{cleanVal}» في الجهات المقترحة
              </span>
            </button>
          )}

          {suggestions.length === 0 ? (
            <p className="px-3 py-3 text-center text-[13px] font-medium text-ink-muted">
              {savedDestinations.length === 0
                ? 'لا توجد جهات محفوظة بعد — تُحفظ الجهة تلقائياً عند إنشاء الكتاب أو بالضغط على حفظ.'
                : 'لا توجد جهة مطابقة في المحفوظات؛ يمكنك اعتماد ما كتبته مباشرة.'}
            </p>
          ) : (
            <div className="space-y-0.5">
              {suggestions.map((item, idx) => {
                const isHighlighted = idx === highlightIdx;
                return (
                  <div
                    key={item}
                    role="option"
                    aria-selected={isHighlighted}
                    className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[14.5px] transition-colors ${
                      isHighlighted
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink hover:bg-canvas'
                    }`}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelect(item);
                      }}
                      className="flex-1 truncate text-right font-semibold"
                    >
                      {item}
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDeleteDestination(item);
                      }}
                      aria-label={`حذف ${item} من الجهات المحفوظة`}
                      title="إزالة من المقترحات"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-danger-surface hover:text-danger-ink"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2.2} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function EndorsementsView({
  rawNames,
  onRecordHistory,
}: EndorsementsViewProps) {
  const [activeModel, setActiveModel] =
    useState<EndorsementModelType>('service_continuity');

  // Saved destinations shared for future suggestions without coupling current form state
  const [savedDestinations, setSavedDestinations] = useState<string[]>(() =>
    loadSavedDestinations(),
  );

  // Reuse existing authoritative staff database
  const staffEntries = useMemo<StaffEntry[]>(
    () => parseStaffList(rawNames || ''),
    [rawNames],
  );

  // ─────────────────────────────────────────────────────────────────────────
  // Model 1: تأييد استمرارية بالخدمة — Completely isolated state
  // ─────────────────────────────────────────────────────────────────────────
  const [contStaffVal, setContStaffVal] = useState<StaffSelectionValue | ''>('');
  const [contDestination, setContDestination] = useState<string>('');
  const [contManualText, setContManualText] = useState<string>('');
  const [contIsManualEdit, setContIsManualEdit] = useState<boolean>(false);
  const [contError, setContError] = useState<string>('');
  const [contCopied, setContCopied] = useState<boolean>(false);
  const contCopyTimerRef = useRef<number | null>(null);

  const contSelectedStaff = useMemo<StaffEntry | null>(() => {
    if (!contStaffVal) return null;
    return resolveStaffSelection(contStaffVal, staffEntries);
  }, [contStaffVal, staffEntries]);

  const contBuildResult = useMemo(
    () =>
      buildServiceContinuityEndorsement({
        selectedStaff: contSelectedStaff,
        destination: contDestination,
      }),
    [contSelectedStaff, contDestination],
  );

  const contDisplayedText = contIsManualEdit
    ? contManualText
    : contBuildResult.valid
      ? contBuildResult.text
      : '';

  // ─────────────────────────────────────────────────────────────────────────
  // Model 2: تأييد عدم استلام مخصصات زوجية وأطفال — Completely isolated state
  // ─────────────────────────────────────────────────────────────────────────
  const [noAllowStaffVal, setNoAllowStaffVal] = useState<
    StaffSelectionValue | ''
  >('');
  const [wifeName, setWifeName] = useState<string>('');
  const [noAllowDestination, setNoAllowDestination] = useState<string>('');
  const [noAllowManualText, setNoAllowManualText] = useState<string>('');
  const [noAllowIsManualEdit, setNoAllowIsManualEdit] =
    useState<boolean>(false);
  const [noAllowError, setNoAllowError] = useState<string>('');
  const [noAllowCopied, setNoAllowCopied] = useState<boolean>(false);
  const noAllowCopyTimerRef = useRef<number | null>(null);

  const noAllowSelectedStaff = useMemo<StaffEntry | null>(() => {
    if (!noAllowStaffVal) return null;
    return resolveStaffSelection(noAllowStaffVal, staffEntries);
  }, [noAllowStaffVal, staffEntries]);

  const noAllowBuildResult = useMemo(
    () =>
      buildNoFamilyAllowanceEndorsement({
        selectedStaff: noAllowSelectedStaff,
        wifeName,
        destination: noAllowDestination,
      }),
    [noAllowSelectedStaff, wifeName, noAllowDestination],
  );

  const noAllowDisplayedText = noAllowIsManualEdit
    ? noAllowManualText
    : noAllowBuildResult.valid
      ? noAllowBuildResult.text
      : '';

  useEffect(() => {
    return () => {
      if (contCopyTimerRef.current) window.clearTimeout(contCopyTimerRef.current);
      if (noAllowCopyTimerRef.current)
        window.clearTimeout(noAllowCopyTimerRef.current);
    };
  }, []);

  function handleSaveDestinationItem(dest: string) {
    const cleaned = proofreadFreeTextField(dest, [], true) || dest;
    const next = persistSavedDestination(cleaned);
    setSavedDestinations(next);
  }

  function handleDeleteDestinationItem(dest: string) {
    const next = deleteSavedDestination(dest);
    setSavedDestinations(next);
  }

  // ── Model 1 Handlers ──────────────────────────────────────────────────────
  function handleGenerateContinuity() {
    if (!contBuildResult.valid) {
      setContError(contBuildResult.errorMessage);
      return;
    }
    setContError('');
    handleSaveDestinationItem(contDestination);
    setContIsManualEdit(false);
    setContManualText(contBuildResult.text);
  }

  async function handleCopyContinuity() {
    if (!contBuildResult.valid) {
      setContError(contBuildResult.errorMessage);
      return;
    }
    const textToCopy = normalizeEndorsementInput(contDisplayedText);
    if (!textToCopy) {
      setContError('النص النهائي فارغ؛ يرجى الضغط على «إنشاء النص» أولاً.');
      return;
    }
    setContError('');
    handleSaveDestinationItem(contDestination);
    const ok = await copyToClipboard(contDisplayedText.trim());
    if (!ok) {
      setContError('تعذر النسخ التلقائي؛ يرجى نسخ النص يدوياً من مربع المعاينة.');
      return;
    }
    setContCopied(true);
    if (contCopyTimerRef.current) window.clearTimeout(contCopyTimerRef.current);
    contCopyTimerRef.current = window.setTimeout(() => setContCopied(false), 2200);

    onRecordHistory?.({
      operationType: 'تأييد استمرارية بالخدمة',
      letterType: 'التأييدات الإدارية',
      sourceText: `المنتسب: ${contSelectedStaff?.name ?? ''} (${contSelectedStaff?.employeeId ?? ''}) | الجهة: ${normalizeEndorsementInput(contDestination)}`,
      resultText: contDisplayedText.trim(),
      detectedCategory: 'التأييدات الإدارية',
      mode: 'auto',
    });
  }

  function handleClearContinuity() {
    setContStaffVal('');
    setContDestination('');
    setContManualText('');
    setContIsManualEdit(false);
    setContError('');
    setContCopied(false);
  }

  // ── Model 2 Handlers ──────────────────────────────────────────────────────
  function handleGenerateNoAllowance() {
    if (!noAllowBuildResult.valid) {
      setNoAllowError(noAllowBuildResult.errorMessage);
      return;
    }
    setNoAllowError('');
    handleSaveDestinationItem(noAllowDestination);
    setNoAllowIsManualEdit(false);
    setNoAllowManualText(noAllowBuildResult.text);
  }

  async function handleCopyNoAllowance() {
    if (!noAllowBuildResult.valid) {
      setNoAllowError(noAllowBuildResult.errorMessage);
      return;
    }
    const textToCopy = normalizeEndorsementInput(noAllowDisplayedText);
    if (!textToCopy) {
      setNoAllowError('النص النهائي فارغ؛ يرجى الضغط على «إنشاء النص» أولاً.');
      return;
    }
    setNoAllowError('');
    handleSaveDestinationItem(noAllowDestination);
    const ok = await copyToClipboard(noAllowDisplayedText.trim());
    if (!ok) {
      setNoAllowError('تعذر النسخ التلقائي؛ يرجى نسخ النص يدوياً من مربع المعاينة.');
      return;
    }
    setNoAllowCopied(true);
    if (noAllowCopyTimerRef.current)
      window.clearTimeout(noAllowCopyTimerRef.current);
    noAllowCopyTimerRef.current = window.setTimeout(
      () => setNoAllowCopied(false),
      2200,
    );

    onRecordHistory?.({
      operationType: 'تأييد عدم استلام مخصصات زوجية وأطفال',
      letterType: 'التأييدات الإدارية',
      sourceText: `المنتسب: ${noAllowSelectedStaff?.name ?? ''} (${noAllowSelectedStaff?.employeeId ?? ''}) | الزوجة: ${normalizeEndorsementInput(wifeName)} | مكان العمل / الجهة: ${normalizeEndorsementInput(noAllowDestination)}`,
      resultText: noAllowDisplayedText.trim(),
      detectedCategory: 'التأييدات الإدارية',
      mode: 'auto',
    });
  }

  function handleClearNoAllowance() {
    setNoAllowStaffVal('');
    setWifeName('');
    setNoAllowDestination('');
    setNoAllowManualText('');
    setNoAllowIsManualEdit(false);
    setNoAllowError('');
    setNoAllowCopied(false);
  }

  return (
    <div className="flex w-full flex-col gap-6">
      {/* Sub-mode selector matching «المباشرة والانفكاك» */}
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="tablist"
          aria-label="خيارات التأييدات الإدارية"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-1 shadow-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeModel === 'service_continuity'}
            onClick={() => setActiveModel('service_continuity')}
            className={`flex h-10 items-center gap-2 rounded-lg px-5 text-[15px] font-bold transition-all ${
              activeModel === 'service_continuity'
                ? 'bg-accent text-on-primary shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <BadgeCheck className="h-4 w-4" />
            <span>تأييد استمرارية بالخدمة</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeModel === 'no_family_allowance'}
            onClick={() => setActiveModel('no_family_allowance')}
            className={`flex h-10 items-center gap-2 rounded-lg px-5 text-[15px] font-bold transition-all ${
              activeModel === 'no_family_allowance'
                ? 'bg-accent text-on-primary shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>تأييد عدم استلام مخصصات زوجية وأطفال</span>
          </button>
        </div>
      </div>

      {activeModel === 'service_continuity' ? (
        <div
          key="service_continuity"
          className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8"
        >
          {/* Model 1 Clean Input Card */}
          <section className="card-surface space-y-5 p-5 sm:p-7">
            <div className="flex items-center gap-3 border-b border-line pb-3.5">
              <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                <BadgeCheck className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <h2 className="text-[20px] font-bold text-rock">
                بيانات تأييد الاستمرارية بالخدمة
              </h2>
            </div>

            {contError && (
              <div
                role="alert"
                className="rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[14.5px] font-bold text-danger-ink"
              >
                {contError}
              </div>
            )}

            {contBuildResult.valid && contBuildResult.warnings.length > 0 && (
              <div
                role="status"
                className="space-y-1 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[13.5px] font-semibold text-warn-ink"
              >
                {contBuildResult.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* اسم المنتسب */}
            <div>
              <label
                htmlFor="cont-staff-search"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                اسم المنتسب <span className="text-danger-ink">*</span>
              </label>
              <StaffSearchInput
                staffEntries={staffEntries}
                mode="single"
                inputId="cont-staff-search"
                ariaLabel="البحث الفوري عن اسم المنتسب لتأييد الاستمرارية بالخدمة"
                placeholder="ابدأ بكتابة اسم المنتسب أو رقمه الوظيفي..."
                value={contStaffVal}
                onChangeSingle={(picked) => {
                  setContStaffVal(picked);
                  if (contError) setContError('');
                }}
              />
            </div>

            {/* الجهة الموجه إليها الكتاب */}
            <div>
              <label
                htmlFor="cont-destination-input"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                الجهة الموجه إليها الكتاب <span className="text-danger-ink">*</span>
              </label>
              <DestinationCombobox
                inputId="cont-destination-input"
                value={contDestination}
                onChange={(val) => {
                  setContDestination(val);
                  if (contError) setContError('');
                }}
                savedDestinations={savedDestinations}
                onSaveDestination={handleSaveDestinationItem}
                onDeleteDestination={handleDeleteDestinationItem}
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleGenerateContinuity}
                className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[17px] font-bold"
              >
                <CheckCircle2 className="h-6 w-6" strokeWidth={2.2} />
                <span>إنشاء النص</span>
              </button>

              <button
                type="button"
                onClick={handleClearContinuity}
                title="مسح حقول تأييد الاستمرارية"
                aria-label="مسح حقول تأييد الاستمرارية"
                className="clear-btn-3d flex h-12 items-center justify-center gap-2 px-5 text-[15.5px] font-bold"
              >
                <Trash2 className="h-5 w-5" />
                <span>مسح</span>
              </button>
            </div>
          </section>

          {/* Model 1 Directly-Editable Output Rectangle + Electronic Book button */}
          <div className="flex flex-col gap-3">
            <section
              aria-label="نص كتاب تأييد استمرارية بالخدمة"
              className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-1 flex-col overflow-hidden"
            >
              <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                    <FileText className="h-6 w-6" strokeWidth={2.05} />
                  </span>
                  <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                    نص كتاب تأييد الاستمرارية
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  {contIsManualEdit && contBuildResult.valid && (
                    <button
                      type="button"
                      onClick={() => {
                        setContIsManualEdit(false);
                        setContManualText(contBuildResult.text);
                      }}
                      title="إعادة المزامنة مع الحقول"
                      aria-label="إعادة المزامنة مع الحقول"
                      className="icon-btn-tactile flex h-10 items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold"
                    >
                      <RefreshCw className="h-4 w-4" strokeWidth={2.1} />
                      <span className="hidden sm:inline">مزامنة</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCopyContinuity}
                    disabled={!contDisplayedText.trim()}
                    title="نسخ النص"
                    aria-label="نسخ النص"
                    className="icon-btn-tactile flex h-12 items-center justify-center gap-2 rounded-xl px-3.5 text-[14.5px] font-bold disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {contCopied ? (
                      <>
                        <Check className="h-5.5 w-5.5 text-accent" strokeWidth={2.4} />
                        <span className="text-accent">تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-5.5 w-5.5" strokeWidth={1.95} />
                        <span>نسخ النص</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <textarea
                id="continuity-output-area"
                dir="rtl"
                value={contDisplayedText}
                onChange={(e) => {
                  setContManualText(e.target.value);
                  setContIsManualEdit(true);
                  if (contError) setContError('');
                }}
                placeholder="أكمل البيانات ثم اضغط «إنشاء النص» ليظهر النص النهائي هنا جاهزاً للتعديل والنسخ..."
                aria-label="نص كتاب تأييد استمرارية بالخدمة النهائي"
                className={`min-h-[300px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${OUTPUT_TEXT_METRICS}`}
              />
            </section>

            <div className="no-print">
              <ElectronicBookButton
                variant="sectionFooter"
                onGetCopyPayload={() => {
                  if (!contBuildResult.valid && !contIsManualEdit) {
                    setContError(contBuildResult.errorMessage);
                    return { ok: false, reason: contBuildResult.errorMessage };
                  }
                  if (!contDisplayedText.trim()) {
                    const msg = 'النص النهائي فارغ؛ يرجى الضغط على «إنشاء النص» أولاً.';
                    setContError(msg);
                    return { ok: false, reason: msg };
                  }
                  setContError('');
                  handleSaveDestinationItem(contDestination);
                  return { ok: true, text: contDisplayedText };
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div
          key="no_family_allowance"
          className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8"
        >
          {/* Model 2 Clean Input Card */}
          <section className="card-surface space-y-5 p-5 sm:p-7">
            <div className="flex items-center gap-3 border-b border-line pb-3.5">
              <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                <Users className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <h2 className="text-[20px] font-bold text-rock">
                بيانات تأييد عدم استلام المخصصات
              </h2>
            </div>

            {noAllowError && (
              <div
                role="alert"
                className="rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[14.5px] font-bold text-danger-ink"
              >
                {noAllowError}
              </div>
            )}

            {noAllowBuildResult.valid && noAllowBuildResult.warnings.length > 0 && (
              <div
                role="status"
                className="space-y-1 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[13.5px] font-semibold text-warn-ink"
              >
                {noAllowBuildResult.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* اسم المنتسب */}
            <div>
              <label
                htmlFor="noallow-staff-search"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                اسم المنتسب <span className="text-danger-ink">*</span>
              </label>
              <StaffSearchInput
                staffEntries={staffEntries}
                mode="single"
                inputId="noallow-staff-search"
                ariaLabel="البحث الفوري عن اسم المنتسب لتأييد عدم استلام المخصصات"
                placeholder="ابدأ بكتابة اسم المنتسب أو رقمه الوظيفي..."
                value={noAllowStaffVal}
                onChangeSingle={(picked) => {
                  setNoAllowStaffVal(picked);
                  if (noAllowError) setNoAllowError('');
                }}
              />
            </div>

            {/* اسم الزوجة (يدوي مستقل عن قاعدة البيانات) */}
            <div>
              <label
                htmlFor="noallow-wife-name"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                اسم الزوجة <span className="text-danger-ink">*</span>
              </label>
              <input
                id="noallow-wife-name"
                type="text"
                value={wifeName}
                onChange={(e) => {
                  setWifeName(e.target.value);
                  if (noAllowError) setNoAllowError('');
                }}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                placeholder="أدخل الاسم الكامل للزوجة يدوياً..."
                className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-semibold text-ink placeholder:text-[14.5px] placeholder:font-normal placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
              />
            </div>

            {/* مكان عمل الزوجة / الجهة الموجه إليها الكتاب (حقل واحد مدمج) */}
            <div>
              <label
                htmlFor="noallow-destination-input"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                مكان عمل الزوجة / الجهة الموجه إليها الكتاب{' '}
                <span className="text-danger-ink">*</span>
              </label>
              <DestinationCombobox
                inputId="noallow-destination-input"
                value={noAllowDestination}
                onChange={(val) => {
                  setNoAllowDestination(val);
                  if (noAllowError) setNoAllowError('');
                }}
                savedDestinations={savedDestinations}
                onSaveDestination={handleSaveDestinationItem}
                onDeleteDestination={handleDeleteDestinationItem}
                placeholder="أدخل الدائرة (مكان عمل الزوجة والجهة الموجه إليها الكتاب) أو اختر من المحفوظات..."
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleGenerateNoAllowance}
                className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[17px] font-bold"
              >
                <CheckCircle2 className="h-6 w-6" strokeWidth={2.2} />
                <span>إنشاء النص</span>
              </button>

              <button
                type="button"
                onClick={handleClearNoAllowance}
                title="مسح حقول تأييد المخصصات"
                aria-label="مسح حقول تأييد المخصصات"
                className="clear-btn-3d flex h-12 items-center justify-center gap-2 px-5 text-[15.5px] font-bold"
              >
                <Trash2 className="h-5 w-5" />
                <span>مسح</span>
              </button>
            </div>
          </section>

          {/* Model 2 Directly-Editable Output Rectangle + Electronic Book button */}
          <div className="flex flex-col gap-3">
            <section
              aria-label="نص كتاب تأييد عدم استلام مخصصات زوجية وأطفال"
              className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-1 flex-col overflow-hidden"
            >
              <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                    <FileText className="h-6 w-6" strokeWidth={2.05} />
                  </span>
                  <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                    نص كتاب تأييد المخصصات
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  {noAllowIsManualEdit && noAllowBuildResult.valid && (
                    <button
                      type="button"
                      onClick={() => {
                        setNoAllowIsManualEdit(false);
                        setNoAllowManualText(noAllowBuildResult.text);
                      }}
                      title="إعادة المزامنة مع الحقول"
                      aria-label="إعادة المزامنة مع الحقول"
                      className="icon-btn-tactile flex h-10 items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold"
                    >
                      <RefreshCw className="h-4 w-4" strokeWidth={2.1} />
                      <span className="hidden sm:inline">مزامنة</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCopyNoAllowance}
                    disabled={!noAllowDisplayedText.trim()}
                    title="نسخ النص"
                    aria-label="نسخ النص"
                    className="icon-btn-tactile flex h-12 items-center justify-center gap-2 rounded-xl px-3.5 text-[14.5px] font-bold disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {noAllowCopied ? (
                      <>
                        <Check className="h-5.5 w-5.5 text-accent" strokeWidth={2.4} />
                        <span className="text-accent">تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-5.5 w-5.5" strokeWidth={1.95} />
                        <span>نسخ النص</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <textarea
                id="no-allowance-output-area"
                dir="rtl"
                value={noAllowDisplayedText}
                onChange={(e) => {
                  setNoAllowManualText(e.target.value);
                  setNoAllowIsManualEdit(true);
                  if (noAllowError) setNoAllowError('');
                }}
                placeholder="أكمل البيانات ثم اضغط «إنشاء النص» ليظهر النص النهائي هنا جاهزاً للتعديل والنسخ..."
                aria-label="نص كتاب تأييد عدم استلام مخصصات زوجية وأطفال النهائي"
                className={`min-h-[300px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${OUTPUT_TEXT_METRICS}`}
              />
            </section>

            <div className="no-print">
              <ElectronicBookButton
                variant="sectionFooter"
                onGetCopyPayload={() => {
                  if (!noAllowBuildResult.valid && !noAllowIsManualEdit) {
                    setNoAllowError(noAllowBuildResult.errorMessage);
                    return { ok: false, reason: noAllowBuildResult.errorMessage };
                  }
                  if (!noAllowDisplayedText.trim()) {
                    const msg = 'النص النهائي فارغ؛ يرجى الضغط على «إنشاء النص» أولاً.';
                    setNoAllowError(msg);
                    return { ok: false, reason: msg };
                  }
                  setNoAllowError('');
                  handleSaveDestinationItem(noAllowDestination);
                  return { ok: true, text: noAllowDisplayedText };
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
