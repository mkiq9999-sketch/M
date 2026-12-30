import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarOff,
  Check,
  ChevronDown,
  Copy,
  Eye,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { StaffEntry, StaffSelectionValue } from '../types';
import { getBaghdadNow } from '../lib/baghdadTime';
import { parseStaffList } from '../lib/retrieval';
import { resolveStaffSelection } from '../lib/templateEngine';
import {
  AFFILIATION_TYPE_OPTIONS,
  buildOfficialLeaveLetterReport,
  copyLeaveLetterWithTable,
  isRegularLeaveBalanceFilled,
  JOB_TITLE_OPTIONS,
  LEAVE_BALANCE_NONE,
  LEAVE_BALANCE_OPTIONS,
  LEAVE_DURATION_OPTIONS,
  LEAVE_TABLE_HEADERS,
  LEAVE_TYPES,
  normalizeAffiliationType,
  parseLeaveDurationDays,
  type LeaveTableData,
  type LeaveType,
} from '../lib/leaveBuilder';
import { StaffSearchInput } from './StaffSearchInput';
import { ClearDatePicker } from './ClearDatePicker';
import { ElectronicBookButton } from './ElectronicBookButton';

interface LeavesViewProps {
  rawNames: string;
  clockOffsetMs?: number;
}

type BalanceFieldKey = 'regular' | 'unpaid' | 'sick';

const BALANCE_FIELD_ORDER: BalanceFieldKey[] = ['regular', 'unpaid', 'sick'];

const BALANCE_FIELD_META: Record<
  BalanceFieldKey,
  {
    label: string;
    inputName: string;
    listboxId: string;
    testId: string;
    toggleLabel: string;
  }
> = {
  regular: {
    label: 'مقدار رصيد الإجازات الاعتيادية',
    inputName: 'leave_regular_balance_field',
    listboxId: 'leave-regular-balance-listbox',
    testId: 'leave-table-regular-balance',
    toggleLabel: 'فتح قائمة رصيد الإجازات الاعتيادية',
  },
  unpaid: {
    label: 'مقدار رصيد الإجازات بدون راتب',
    inputName: 'leave_unpaid_balance_field',
    listboxId: 'leave-unpaid-balance-listbox',
    testId: 'leave-table-unpaid-balance',
    toggleLabel: 'فتح قائمة رصيد الإجازات بدون راتب',
  },
  sick: {
    label: 'مقدار رصيد الإجازات المرضية',
    inputName: 'leave_sick_balance_field',
    listboxId: 'leave-sick-balance-listbox',
    testId: 'leave-table-sick-balance',
    toggleLabel: 'فتح قائمة رصيد الإجازات المرضية',
  },
};

export function LeavesView({ rawNames, clockOffsetMs = 0 }: LeavesViewProps) {
  const baghdadToday = useMemo(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)),
    [clockOffsetMs],
  );

  // Reuse the app's authoritative staff database without duplication
  const staffEntries = useMemo<StaffEntry[]>(() => {
    return parseStaffList(rawNames || '');
  }, [rawNames]);

  // Form states
  const [staffSelection, setStaffSelection] = useState<StaffSelectionValue | ''>('');
  const [leaveType, setLeaveType] = useState<LeaveType>('براتب تام');
  const [durationRaw, setDurationRaw] = useState<string>('1');
  const [durationMenuOpen, setDurationMenuOpen] = useState(false);
  const [startDateIso, setStartDateIso] = useState<string>(baghdadToday.isoDate);
  const [reason, setReason] = useState<string>('');

  // Editable table states (below letter body)
  const [jobTitle, setJobTitle] = useState<string>(JOB_TITLE_OPTIONS[0]);
  const [jobTitleMenuOpen, setJobTitleMenuOpen] = useState(false);
  const [jobTitleMenuPos, setJobTitleMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const [affiliationType, setAffiliationType] = useState<string>(AFFILIATION_TYPE_OPTIONS[0]);
  const [regularBalance, setRegularBalance] = useState<string>('');
  const [unpaidBalance, setUnpaidBalance] = useState<string>('');
  const [sickBalance, setSickBalance] = useState<string>('');
  const [activeBalanceMenu, setActiveBalanceMenu] = useState<BalanceFieldKey | null>(null);
  const [balanceMenuPos, setBalanceMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  // Manual edit tracking for preview body
  const [customBodyText, setCustomBodyText] = useState<string>('');
  const [isBodyManuallyEdited, setIsBodyManuallyEdited] = useState<boolean>(false);

  // Feedback & validation notices
  const [validationError, setValidationError] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const durationComboRef = useRef<HTMLDivElement | null>(null);
  const jobTitleComboRef = useRef<HTMLDivElement | null>(null);
  const jobTitleMenuRef = useRef<HTMLDivElement | null>(null);
  const balanceComboRefs = useRef<Record<BalanceFieldKey, HTMLDivElement | null>>({
    regular: null,
    unpaid: null,
    sick: null,
  });
  const balanceMenuRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Resolve confirmed staff record from existing staff DB
  const selectedStaff = useMemo<StaffEntry | null>(() => {
    if (!staffSelection) return null;
    return resolveStaffSelection(staffSelection, staffEntries);
  }, [staffSelection, staffEntries]);

  // Validate duration strictly (integer 1..100)
  const durationValidation = useMemo(
    () => parseLeaveDurationDays(durationRaw),
    [durationRaw],
  );

  // All three leave balance fields MUST be filled (manually or picked from dropdown) before building the letter
  const regularBalanceFilled = isRegularLeaveBalanceFilled(regularBalance);
  const unpaidBalanceFilled = isRegularLeaveBalanceFilled(unpaidBalance);
  const sickBalanceFilled = isRegularLeaveBalanceFilled(sickBalance);
  const allBalancesFilled =
    regularBalanceFilled && unpaidBalanceFilled && sickBalanceFilled;

  const missingBalanceLabels: string[] = [];
  if (!regularBalanceFilled) missingBalanceLabels.push(`«${BALANCE_FIELD_META.regular.label}»`);
  if (!unpaidBalanceFilled) missingBalanceLabels.push(`«${BALANCE_FIELD_META.unpaid.label}»`);
  if (!sickBalanceFilled) missingBalanceLabels.push(`«${BALANCE_FIELD_META.sick.label}»`);
  const missingBalancesText =
    missingBalanceLabels.length === 1
      ? `حقل ${missingBalanceLabels[0]}`
      : `الحقول ${missingBalanceLabels.join(' و')}`;

  // Generated official letter body (NEVER includes employee ID) + proofreading warnings
  const leaveReport = useMemo(
    () =>
      buildOfficialLeaveLetterReport({
        selectedStaff,
        leaveType,
        durationRaw,
        startDateIso,
        reason,
      }),
    [selectedStaff, leaveType, durationRaw, startDateIso, reason],
  );
  const autoGeneratedBody = leaveReport.text;
  const leaveWarnings = leaveReport.warnings;

  const displayedBody = isBodyManuallyEdited ? customBodyText : autoGeneratedBody;

  const tableData = useMemo<LeaveTableData>(
    () => ({
      employeeId: selectedStaff?.employeeId ?? '',
      jobTitle,
      affiliationType: normalizeAffiliationType(affiliationType) || AFFILIATION_TYPE_OPTIONS[0],
      regularBalance,
      unpaidBalance,
      sickBalance,
    }),
    [
      selectedStaff,
      jobTitle,
      affiliationType,
      regularBalance,
      unpaidBalance,
      sickBalance,
    ],
  );

  function computeFixedMenuPos(el: HTMLElement | null, minWidth: number, menuHeight: number) {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, minWidth);
    const left = Math.min(
      Math.max(8, rect.right - width),
      Math.max(8, window.innerWidth - width - 8),
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= menuHeight || spaceBelow >= rect.top
        ? rect.bottom + 4
        : Math.max(8, rect.top - menuHeight - 4);
    return { top, left, width };
  }

  function updateJobTitleMenuPosition() {
    const pos = computeFixedMenuPos(jobTitleComboRef.current, 190, 224);
    if (pos) setJobTitleMenuPos(pos);
  }

  function getBalanceValue(key: BalanceFieldKey) {
    if (key === 'regular') return regularBalance;
    if (key === 'unpaid') return unpaidBalance;
    return sickBalance;
  }

  function setBalanceValue(key: BalanceFieldKey, val: string) {
    if (key === 'regular') setRegularBalance(val);
    else if (key === 'unpaid') setUnpaidBalance(val);
    else setSickBalance(val);
  }

  function isBalanceFieldFilled(key: BalanceFieldKey) {
    if (key === 'regular') return regularBalanceFilled;
    if (key === 'unpaid') return unpaidBalanceFilled;
    return sickBalanceFilled;
  }

  function updateBalanceMenuPosition(key: BalanceFieldKey) {
    const pos = computeFixedMenuPos(balanceComboRefs.current[key], 280, 272);
    if (pos) setBalanceMenuPos(pos);
  }

  // Close duration, job title & balance dropdowns on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (durationComboRef.current && !durationComboRef.current.contains(target)) {
        setDurationMenuOpen(false);
      }
      if (
        jobTitleComboRef.current &&
        !jobTitleComboRef.current.contains(target) &&
        (!jobTitleMenuRef.current || !jobTitleMenuRef.current.contains(target))
      ) {
        setJobTitleMenuOpen(false);
      }
      if (activeBalanceMenu) {
        const activeComboEl = balanceComboRefs.current[activeBalanceMenu];
        if (
          (!activeComboEl || !activeComboEl.contains(target)) &&
          (!balanceMenuRef.current || !balanceMenuRef.current.contains(target))
        ) {
          setActiveBalanceMenu(null);
        }
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [activeBalanceMenu]);

  // Keep fixed job title menu anchored when scrolling or resizing
  useEffect(() => {
    if (!jobTitleMenuOpen) return;
    updateJobTitleMenuPosition();
    const handleReposition = () => updateJobTitleMenuPosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [jobTitleMenuOpen]);

  // Keep fixed balance menu anchored when scrolling or resizing
  useEffect(() => {
    if (!activeBalanceMenu) return;
    updateBalanceMenuPosition(activeBalanceMenu);
    const handleReposition = () => updateBalanceMenuPosition(activeBalanceMenu);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [activeBalanceMenu]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Clear stale validation banner when user fixes input
  useEffect(() => {
    if (
      validationError &&
      selectedStaff &&
      durationValidation.valid &&
      reason.trim() &&
      allBalancesFilled
    ) {
      setValidationError('');
    }
  }, [validationError, selectedStaff, durationValidation.valid, reason, allBalancesFilled]);

  function handleSyncBodyFromFields() {
    setIsBodyManuallyEdited(false);
    setCustomBodyText('');
  }

  function handleResetAll() {
    setStaffSelection('');
    setLeaveType('براتب تام');
    setDurationRaw('1');
    setDurationMenuOpen(false);
    setStartDateIso(baghdadToday.isoDate);
    setReason('');
    setJobTitle(JOB_TITLE_OPTIONS[0]);
    setJobTitleMenuOpen(false);
    setAffiliationType(AFFILIATION_TYPE_OPTIONS[0]);
    setRegularBalance('');
    setUnpaidBalance('');
    setSickBalance('');
    setActiveBalanceMenu(null);
    setIsBodyManuallyEdited(false);
    setCustomBodyText('');
    setValidationError('');
    setCopied(false);
  }

  async function handleCopyComplete() {
    if (!selectedStaff) {
      setValidationError(
        'لا يمكن اعتماد كتاب الإجازة قبل البحث عن اسم المنتسب واختياره من قاعدة البيانات المعتمدة.',
      );
      return;
    }
    if (!durationValidation.valid) {
      setValidationError(
        durationValidation.error || 'مدة الإجازة يجب أن تكون عدداً صحيحاً بين 1 و100.',
      );
      return;
    }
    if (!startDateIso) {
      setValidationError('يرجى اختيار تاريخ بدء الإجازة من التقويم.');
      return;
    }
    if (!reason.trim()) {
      setValidationError('يرجى كتابة سبب الإجازة لإدراجه في متن الكتاب.');
      return;
    }
    if (!allBalancesFilled) {
      setValidationError(
        `لا يمكن إنشاء أو نسخ كتاب الإجازة قبل ملء ${missingBalancesText} يدوياً أو اختيار رقم من القائمة المنسدلة.`,
      );
      return;
    }

    setValidationError('');
    const ok = await copyLeaveLetterWithTable(displayedBody, tableData);
    if (!ok) {
      setValidationError('تعذّر النسخ تلقائياً. يمكنك تحديد النص والجدول ونسخهما يدوياً.');
      return;
    }

    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 2800);
  }

  function getElectronicBookPayload() {
    if (!selectedStaff) {
      const msg =
        'لا يمكن اعتماد كتاب الإجازة قبل البحث عن اسم المنتسب واختياره من قاعدة البيانات المعتمدة.';
      setValidationError(msg);
      return { ok: false as const, reason: msg };
    }
    if (!durationValidation.valid) {
      const msg =
        durationValidation.error || 'مدة الإجازة يجب أن تكون عدداً صحيحاً بين 1 و100.';
      setValidationError(msg);
      return { ok: false as const, reason: msg };
    }
    if (!startDateIso) {
      const msg = 'يرجى اختيار تاريخ بدء الإجازة من التقويم.';
      setValidationError(msg);
      return { ok: false as const, reason: msg };
    }
    if (!reason.trim()) {
      const msg = 'يرجى كتابة سبب الإجازة لإدراجه في متن الكتاب.';
      setValidationError(msg);
      return { ok: false as const, reason: msg };
    }
    if (!allBalancesFilled) {
      const msg = `لا يمكن إنشاء أو نسخ كتاب الإجازة قبل ملء ${missingBalancesText} يدوياً أو اختيار رقم من القائمة المنسدلة.`;
      setValidationError(msg);
      return { ok: false as const, reason: msg };
    }
    if (!displayedBody.trim()) {
      const msg = 'لا يوجد نص نهائي جاهز لكتاب الإجازة حالياً.';
      setValidationError(msg);
      return { ok: false as const, reason: msg };
    }

    setValidationError('');
    return {
      ok: true as const,
      customCopy: () => copyLeaveLetterWithTable(displayedBody, tableData),
    };
  }

  return (
    <div dir="rtl" className="space-y-6">
      {/* Validation Alert */}
      {validationError && (
        <div
          role="alert"
          data-testid="leave-validation-error"
          className="flex items-start gap-3 rounded-2xl border border-danger-ink/35 bg-danger-surface px-5 py-4 text-[16px] font-bold text-danger-ink"
        >
          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {/* Main Form Card */}
      <section className="card-surface space-y-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
          <div className="flex items-center gap-3">
            <span className="icon-badge flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
              <CalendarOff className="h-5 w-5" strokeWidth={2.1} />
            </span>
            <h2 className="text-[20px] font-bold text-rock">
              طلب إجازة
            </h2>
          </div>

          <button
            type="button"
            onClick={handleResetAll}
            className="clear-btn-3d inline-flex h-10 items-center gap-2 px-4 text-[14.5px] font-bold"
          >
            <RotateCcw className="h-4 w-4" />
            <span>تفريغ</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* 1. اسم المنتسب */}
          <div className="md:col-span-2">
            <label
              htmlFor="leave-staff-search"
              className="mb-1.5 block text-[15px] font-bold text-rock"
            >
              اسم المنتسب <span className="text-danger-ink">*</span>
            </label>
            <StaffSearchInput
              staffEntries={staffEntries}
              mode="single"
              value={staffSelection}
              onChangeSingle={(val) => {
                setStaffSelection(val);
                if (validationError && val) {
                  setValidationError('');
                }
              }}
              inputId="leave-staff-search"
              ariaLabel="البحث عن اسم المنتسب في قاعدة البيانات"
              placeholder="ابحث عن اسم المنتسب..."
            />
          </div>

          {/* 2. نوع الإجازة */}
          <div>
            <label
              htmlFor="leave-type-select"
              className="mb-1.5 block text-[15px] font-bold text-rock"
            >
              نوع الإجازة <span className="text-danger-ink">*</span>
            </label>
            <select
              id="leave-type-select"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-bold text-ink focus:border-accent focus:outline-none"
            >
              {LEAVE_TYPES.map((typeOption) => (
                <option key={typeOption} value={typeOption}>
                  {typeOption}
                </option>
              ))}
            </select>
          </div>

          {/* 3. مدة الإجازة */}
          <div ref={durationComboRef}>
            <label
              htmlFor="leave-duration-input"
              className="mb-1.5 block text-[15px] font-bold text-rock"
            >
              مدة الإجازة (1 – 100 يوم){' '}
              <span className="text-danger-ink">*</span>
            </label>

            <div className="relative">
              <input
                id="leave-duration-input"
                name="leave_duration_days_field"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                role="combobox"
                aria-autocomplete="none"
                aria-expanded={durationMenuOpen}
                aria-controls="leave-duration-listbox"
                aria-invalid={!durationValidation.valid}
                value={durationRaw}
                onClick={() => setDurationMenuOpen(true)}
                onChange={(e) => {
                  setDurationRaw(e.target.value);
                  if (durationMenuOpen) setDurationMenuOpen(false);
                }}
                placeholder="1 – 100"
                className={`h-12 w-full rounded-xl border bg-surface pr-4 pl-12 text-[16px] font-bold text-ink focus:outline-none ${
                  durationValidation.valid
                    ? 'border-line focus:border-accent'
                    : 'border-danger-ink focus:border-danger-ink'
                }`}
              />

              <button
                type="button"
                aria-label="فتح قائمة مدد الإجازة من 1 إلى 100"
                onClick={() => setDurationMenuOpen((prev) => !prev)}
                className="icon-btn-tactile absolute top-1/2 left-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg"
              >
                <ChevronDown
                  className={`h-5 w-5 transition-transform duration-150 ${
                    durationMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {durationMenuOpen && (
                <div
                  id="leave-duration-listbox"
                  role="listbox"
                  aria-label="قائمة أيام الإجازة من 1 إلى 100"
                  className="absolute right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-xl"
                >
                  <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                    {LEAVE_DURATION_OPTIONS.map((dayNum) => {
                      const active =
                        durationValidation.valid && durationValidation.days === dayNum;
                      return (
                        <button
                          key={dayNum}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDurationRaw(String(dayNum));
                            setDurationMenuOpen(false);
                          }}
                          className={`rounded-lg py-2.5 text-center font-mono text-[15px] font-bold transition-colors ${
                            active
                              ? 'bg-accent text-on-primary'
                              : 'text-ink hover:bg-accent-soft hover:text-accent'
                          }`}
                        >
                          {dayNum}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {!durationValidation.valid && (
              <p
                role="alert"
                data-testid="leave-duration-error"
                className="mt-1 text-[13.5px] font-bold text-danger-ink"
              >
                {durationValidation.error}
              </p>
            )}
          </div>

          {/* 4. تاريخ بدء الإجازة */}
          <div>
            <ClearDatePicker
              label="تاريخ بدء الإجازة"
              value={startDateIso}
              onChange={(iso) => setStartDateIso(iso)}
              baghdadToday={baghdadToday}
              dateInputId="leave-start-date-btn"
              required
              showQuickSelect={false}
            />
          </div>

          {/* 5. سبب الإجازة */}
          <div>
            <label
              htmlFor="leave-reason-input"
              className="mb-1.5 block text-[15px] font-bold text-rock"
            >
              سبب الإجازة <span className="text-danger-ink">*</span>
            </label>
            <input
              id="leave-reason-input"
              name="leave_reason_field"
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="مثال: لظروف عائلية خاصة"
              className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-semibold text-ink placeholder:font-normal placeholder:text-ink-muted/65 focus:border-accent focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Unified Output Rectangle: Preview & 6-Column Table */}
      <section className="rect-surface-3d rect-frame-corrected flex flex-col overflow-hidden">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
          <div className="flex items-center gap-3.5">
            <span className="icon-badge flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
              <Eye className="h-6 w-6" strokeWidth={2.05} />
            </span>
            <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
              المعاينة
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isBodyManuallyEdited && (
              <button
                type="button"
                onClick={handleSyncBodyFromFields}
                className="icon-btn-tactile inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-[13.5px] font-bold"
              >
                <RefreshCw className="h-4 w-4" />
                <span>تحديث تلقائي</span>
              </button>
            )}

            <button
              type="button"
              data-testid="copy-leave-full-btn"
              disabled={!allBalancesFilled}
              onClick={() => void handleCopyComplete()}
              className="icon-btn-tactile inline-flex h-12 items-center gap-2 rounded-xl px-4 text-[15px] font-bold disabled:cursor-not-allowed disabled:opacity-35"
            >
              {copied ? (
                <>
                  <Check className="h-5.5 w-5.5 text-accent" strokeWidth={2.4} />
                  <span className="text-accent">تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="h-5.5 w-5.5" strokeWidth={1.95} />
                  <span>نسخ الكتاب والجدول</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div
          dir="rtl"
          className="max-h-[600px] space-y-5 overflow-y-auto px-6 py-5 sm:px-8 sm:py-6"
        >
          {!allBalancesFilled && (
            <div
              role="status"
              data-testid="leave-regular-balance-required-notice"
              className="flex items-start gap-3 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[14.5px] font-bold text-warn-ink"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                لا يمكن إنشاء أو نسخ كتاب الإجازة قبل ملء {missingBalancesText} يدوياً أو
                اختيار رقم من القائمة المنسدلة.
              </span>
            </div>
          )}

          {leaveWarnings.length > 0 && (
            <div
              role="status"
              className="space-y-1 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[14px] font-semibold text-warn-ink"
            >
              {leaveWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Editable Letter Body */}
          <textarea
            id="leave-body-preview"
            data-testid="leave-body-preview"
            aria-label="متن كتاب الإجازة"
            dir="rtl"
            rows={4}
            disabled={!allBalancesFilled}
            value={allBalancesFilled ? displayedBody : ''}
            placeholder="أدخل أرصدة الإجازات (الاعتيادية، بدون راتب، المرضية) في الجدول أدناه لإظهار متن الكتاب..."
            onChange={(e) => {
              setCustomBodyText(e.target.value);
              setIsBodyManuallyEdited(true);
            }}
            className="w-full resize-y rounded-xl border border-line/70 bg-transparent px-4 py-3 text-[20px] leading-[1.9] font-normal text-ink placeholder:text-[16.5px] placeholder:text-ink-muted/65 focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-70 sm:text-[21.5px]"
          />

          {/* Official 6-Column Staff Details Table */}
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table
              dir="rtl"
              data-testid="leave-details-table"
              className="w-full min-w-[920px] border-collapse text-center text-[15px]"
            >
              <thead>
                <tr className="bg-accent-soft text-rock">
                  {LEAVE_TABLE_HEADERS.map((header, idx) => (
                    <th
                      key={header}
                      scope="col"
                      className="border-b border-l border-line px-3 py-3.5 text-[14.5px] font-bold last:border-l-0 sm:text-[15.5px]"
                    >
                      {header}
                      {idx >= 3 && <span className="mr-1 text-danger-ink">*</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="bg-surface">
                  {/* 1. الرقم الوظيفي (auto-filled read-only) */}
                  <td className="border-l border-line px-3 py-3.5 align-middle">
                    <input
                      type="text"
                      readOnly
                      aria-label="الرقم الوظيفي"
                      data-testid="leave-table-employee-id"
                      value={selectedStaff?.employeeId || '—'}
                      className="h-12 w-full cursor-not-allowed rounded-lg border border-line/70 bg-bg px-2 text-center font-mono text-[16.5px] font-bold text-accent focus:outline-none"
                    />
                  </td>

                  {/* 2. العنوان الوظيفي (كتابة واختيار — لا تفتح القائمة عند الكتابة) */}
                  <td className="border-l border-line px-2.5 py-3.5 align-middle">
                    <div ref={jobTitleComboRef} className="relative min-w-[175px]">
                      <input
                        type="text"
                        name="leave_job_title_field"
                        role="combobox"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        aria-autocomplete="none"
                        aria-label="العنوان الوظيفي"
                        aria-expanded={jobTitleMenuOpen}
                        aria-controls="leave-job-title-listbox"
                        data-testid="leave-table-job-title"
                        value={jobTitle}
                        onClick={() => {
                          updateJobTitleMenuPosition();
                          setJobTitleMenuOpen(true);
                        }}
                        onChange={(e) => {
                          setJobTitle(e.target.value);
                          if (jobTitleMenuOpen) setJobTitleMenuOpen(false);
                        }}
                        placeholder="اكتب أو اختر..."
                        className="h-12 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-center text-[15.5px] font-bold text-ink placeholder:font-normal placeholder:text-ink-muted/70 focus:border-accent focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="فتح قائمة العناوين الوظيفية"
                        onClick={() => {
                          if (!jobTitleMenuOpen) {
                            updateJobTitleMenuPosition();
                            setJobTitleMenuOpen(true);
                          } else {
                            setJobTitleMenuOpen(false);
                          }
                        }}
                        className="absolute top-1/2 left-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent"
                      >
                        <ChevronDown
                          className={`h-4 w-4 transition-transform duration-150 ${
                            jobTitleMenuOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </td>

                  {/* 3. نوع الانتساب */}
                  <td className="border-l border-line px-2.5 py-3.5 align-middle">
                    <select
                      aria-label="نوع الانتساب"
                      data-testid="leave-table-affiliation"
                      autoComplete="off"
                      value={normalizeAffiliationType(affiliationType) || AFFILIATION_TYPE_OPTIONS[0]}
                      onChange={(e) => setAffiliationType(normalizeAffiliationType(e.target.value))}
                      className="h-12 w-full min-w-[130px] rounded-lg border border-line bg-surface px-2.5 text-center text-[15.5px] font-bold text-ink focus:border-accent focus:outline-none"
                    >
                      {AFFILIATION_TYPE_OPTIONS.map((aff) => (
                        <option key={aff} value={aff}>
                          {aff}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* 4–6. مقادير أرصدة الإجازات: الاعتيادية، بدون راتب، المرضية (فارغة افتراضياً — مطلوبة، كتابة أو اختيار) */}
                  {BALANCE_FIELD_ORDER.map((fieldKey, fieldIdx) => {
                    const meta = BALANCE_FIELD_META[fieldKey];
                    const filled = isBalanceFieldFilled(fieldKey);
                    const isOpen = activeBalanceMenu === fieldKey;
                    const isLast = fieldIdx === BALANCE_FIELD_ORDER.length - 1;
                    return (
                      <td
                        key={fieldKey}
                        className={`${isLast ? '' : 'border-l border-line '}px-2.5 py-3.5 align-middle`}
                      >
                        <div
                          ref={(el) => {
                            balanceComboRefs.current[fieldKey] = el;
                          }}
                          className="relative min-w-[155px]"
                        >
                          <input
                            type="text"
                            name={meta.inputName}
                            role="combobox"
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            data-lpignore="true"
                            aria-autocomplete="none"
                            aria-label={meta.label}
                            aria-required="true"
                            aria-invalid={!filled}
                            aria-expanded={isOpen}
                            aria-controls={meta.listboxId}
                            data-testid={meta.testId}
                            value={getBalanceValue(fieldKey)}
                            onClick={() => {
                              updateBalanceMenuPosition(fieldKey);
                              setActiveBalanceMenu(fieldKey);
                            }}
                            onChange={(e) => {
                              setBalanceValue(fieldKey, e.target.value);
                              if (isOpen) setActiveBalanceMenu(null);
                            }}
                            placeholder="أدخل أو اختر..."
                            className={`h-12 w-full rounded-lg border bg-surface pr-3 pl-9 text-center text-[15.5px] font-bold text-ink placeholder:font-normal placeholder:text-ink-muted/70 focus:outline-none ${
                              filled
                                ? 'border-line focus:border-accent'
                                : 'border-warn-line focus:border-accent'
                            }`}
                          />
                          <button
                            type="button"
                            aria-label={meta.toggleLabel}
                            onClick={() => {
                              if (!isOpen) {
                                updateBalanceMenuPosition(fieldKey);
                                setActiveBalanceMenu(fieldKey);
                              } else {
                                setActiveBalanceMenu(null);
                              }
                            }}
                            className="absolute top-1/2 left-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent"
                          >
                            <ChevronDown
                              className={`h-4 w-4 transition-transform duration-150 ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div className="no-print">
        <ElectronicBookButton
          variant="sectionFooter"
          onGetCopyPayload={getElectronicBookPayload}
        />
      </div>

      {jobTitleMenuOpen && jobTitleMenuPos && (
        <div
          ref={jobTitleMenuRef}
          id="leave-job-title-listbox"
          role="listbox"
          aria-label="قائمة العناوين الوظيفية"
          dir="rtl"
          style={{
            position: 'fixed',
            top: jobTitleMenuPos.top,
            left: jobTitleMenuPos.left,
            width: jobTitleMenuPos.width,
          }}
          className="z-50 max-h-60 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl"
        >
          {JOB_TITLE_OPTIONS.map((title) => (
            <button
              key={title}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => {
                e.preventDefault();
                setJobTitle(title);
                setJobTitleMenuOpen(false);
              }}
              className="block w-full rounded-lg px-3.5 py-2.5 text-right text-[15px] font-bold text-ink transition-colors hover:bg-accent-soft hover:text-accent"
            >
              {title}
            </button>
          ))}
        </div>
      )}

      {activeBalanceMenu && balanceMenuPos && (
        <div
          ref={balanceMenuRef}
          id={BALANCE_FIELD_META[activeBalanceMenu].listboxId}
          role="listbox"
          aria-label={`قائمة ${BALANCE_FIELD_META[activeBalanceMenu].label}`}
          dir="rtl"
          style={{
            position: 'fixed',
            top: balanceMenuPos.top,
            left: balanceMenuPos.left,
            width: balanceMenuPos.width,
          }}
          className="z-50 max-h-68 overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-xl"
        >
          <button
            type="button"
            role="option"
            aria-selected={false}
            onMouseDown={(e) => {
              e.preventDefault();
              setBalanceValue(activeBalanceMenu, LEAVE_BALANCE_NONE);
              setActiveBalanceMenu(null);
            }}
            className="mb-2 block w-full rounded-lg border border-line bg-bg px-3 py-2 text-center text-[15px] font-bold text-rock transition-colors hover:bg-accent-soft hover:text-accent"
          >
            {LEAVE_BALANCE_NONE}
          </button>
          <div className="grid grid-cols-6 gap-1">
            {LEAVE_BALANCE_OPTIONS.filter((bal) => bal !== LEAVE_BALANCE_NONE).map((bal) => (
              <button
                key={bal}
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setBalanceValue(activeBalanceMenu, bal);
                  setActiveBalanceMenu(null);
                }}
                className="rounded-md py-1.5 text-center font-mono text-[14px] font-bold text-ink transition-colors hover:bg-accent-soft hover:text-accent"
              >
                {bal}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
