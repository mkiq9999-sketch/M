import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  Copy,
  Check,
  Trash2,
  Send,
  Loader2,
  FileText,
  CheckCircle2,
  AlignRight,
  CalendarDays,
  ClipboardCheck,
  Users,
  Sparkles,
  UserCheck,
  UserMinus,
  AlertTriangle,
  Truck,
  Plus,
  X,
  Eye,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  GripVertical,
  CalendarOff,
  FileSearch,
  FileCheck2,
} from 'lucide-react';
import { copyToClipboard } from '../lib/letterParser';
import {
  DISPATCH_DELEGATE_ROLES,
  type DispatchDelegateItem,
  type DispatchDelegateRole,
  type HistoryRecord,
  type ProcessingMode,
  type QuickActionId,
  type StaffSelectionValue,
  type VehicleRecord,
  type WorkspaceTask,
} from '../types';
import { buildManualPrompt, parseManualPastedResponse } from '../lib/manualPrompt';
import {
  formatCalendarDate,
  getBaghdadNow,
  getCalendarWeekday,
  parseIsoCalendarDate,
} from '../lib/baghdadTime';
import { parseStaffList } from '../lib/retrieval';
import {
  formatApprovedStaffInline,
  resolveStaffSelection,
} from '../lib/templateEngine';
import {
  buildOfficialDispatchLetter,
  computeDispatchDatesPreview,
  dedupeGovernorates,
  DISPATCH_DURATION_OPTIONS,
  findRegisteredVehicleByPlate,
  formatGovernoratesPhrase,
  normalizePlateToken,
  parseNaturalDispatchText,
  parsePositiveDurationDays,
  searchDispatchDestinations,
  searchRegisteredVehiclesByPlate,
} from '../lib/dispatchBuilder';
import { normAr } from '../lib/retrieval';
import { StaffSearchInput } from './StaffSearchInput';
import { ClearDatePicker } from './ClearDatePicker';
import { LeavesView } from './LeavesView';
import { OutgoingActionView } from './OutgoingActionView';
import { EndorsementsView } from './EndorsementsView';
import { ElectronicBookButton } from './ElectronicBookButton';
import { proofreadGeneratedLetter } from '../lib/arabicProofreader';
import { runCentralVerificationGate } from '../lib/verificationGate';

interface ThreeRectanglesWorkspaceProps {
  originalText: string;
  correctedText: string;
  summaryText: string;
  loading: boolean;
  error: string;
  assistantWarnings?: string[];
  processingMode: ProcessingMode;
  rawNames?: string;
  clockOffsetMs?: number;
  vehicles?: VehicleRecord[];
  authHeaders?: (withJson?: boolean) => Record<string, string>;
  onRecordHistory?: (entry: Omit<HistoryRecord, 'id' | 'timestamp'>) => void;
  onOpenVehiclesManager?: () => void;
  workspaceTask?: WorkspaceTask;
  onSelectWorkspaceTask?: (task: WorkspaceTask) => void;
  onOriginalChange: (val: string) => void;
  onCorrectedChange: (val: string) => void;
  onSummaryChange: (val: string) => void;
  onSubmit: (textToSend?: string, quickAction?: QuickActionId) => void;
  onManualApply: (body: string, summary: string) => void;
  onClear: () => void;
}

type CopyTarget =
  | 'original'
  | 'corrected'
  | 'summary'
  | 'prompt'
  | 'posManagers'
  | 'posStaff'
  | 'mobashara'
  | 'infikak'
  | 'dispatch';

const MAIN_TEXT_METRICS =
  'w-full px-6 pb-7 pt-4 sm:px-8 sm:pb-8 sm:pt-5 text-[20px] sm:text-[21.5px] leading-[1.9] font-normal tracking-normal break-words whitespace-pre-wrap';

const SUMMARY_TEXT_METRICS =
  'w-full px-6 pb-6 pt-4 sm:px-8 sm:pb-7 sm:pt-4 text-[18.5px] sm:text-[20px] leading-[1.85] font-normal tracking-normal break-words whitespace-pre-wrap';

function makeDelegateRow(role: DispatchDelegateRole = 'السيد'): DispatchDelegateItem {
  return {
    id: 'DEL_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    role,
    staff: '',
  };
}

export function ThreeRectanglesWorkspace({
  originalText,
  correctedText,
  summaryText,
  loading,
  error,
  assistantWarnings = [],
  processingMode,
  rawNames = '',
  clockOffsetMs = 0,
  vehicles = [],
  authHeaders,
  onRecordHistory,
  onOpenVehiclesManager,
  workspaceTask: controlledWorkspaceTask,
  onSelectWorkspaceTask,
  onOriginalChange,
  onCorrectedChange,
  onSummaryChange,
  onSubmit,
  onManualApply,
  onClear,
}: ThreeRectanglesWorkspaceProps) {
  const [internalWorkspaceTask, setInternalWorkspaceTask] =
    useState<WorkspaceTask>('assistant');
  const workspaceTask = controlledWorkspaceTask ?? internalWorkspaceTask;
  function setWorkspaceTask(task: WorkspaceTask) {
    setInternalWorkspaceTask(task);
    onSelectWorkspaceTask?.(task);
  }
  const [copiedTarget, setCopiedTarget] = useState<CopyTarget | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const [manualPromptText, setManualPromptText] = useState('');
  const [manualPasteText, setManualPasteText] = useState('');
  const [learningSaveState, setLearningSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSuggestedRef = useRef<string>('');
  const prevLoadingRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevLoadingRef.current && !loading && correctedText.trim()) {
      lastSuggestedRef.current = correctedText;
      setLearningSaveState('idle');
    }
    prevLoadingRef.current = loading;
  }, [loading, correctedText]);

  const handleApproveForLearning = async () => {
    const approved = correctedText.trim();
    if (!approved || !authHeaders) return;
    setLearningSaveState('saving');
    try {
      const res = await fetch('/api/learning/cases', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          taskType: workspaceTask === 'assistant' ? 'fix' : workspaceTask,
          originalText: originalText.trim() || lastSuggestedRef.current || approved,
          suggestedText: lastSuggestedRef.current || originalText.trim() || approved,
          approvedText: approved,
        }),
      });
      if (!res.ok) throw new Error('failed');
      setLearningSaveState('saved');
      window.setTimeout(() => setLearningSaveState('idle'), 2600);
    } catch {
      setLearningSaveState('error');
      window.setTimeout(() => setLearningSaveState('idle'), 2600);
    }
  };

  const staffEntries = useMemo(() => parseStaffList(rawNames), [rawNames]);

  // Daily Position Report («الموقف اليومي») independent state using Baghdad clock
  const baghdadToday = useMemo(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)),
    [clockOffsetMs],
  );
  const [selectedPositionIso, setSelectedPositionIso] = useState<string>(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)).isoDate,
  );
  const [managersPositionText, setManagersPositionText] = useState('');
  const [staffPositionText, setStaffPositionText] = useState('');

  // المباشرات («المباشرات») independent state inside workspace
  const [mobLetterNumber, setMobLetterNumber] = useState('');
  const [mobLetterDate, setMobLetterDate] = useState<string>(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)).isoDate,
  );
  const [mobStaff, setMobStaff] = useState<StaffSelectionValue | ''>('');
  const [mobResumptionDate, setMobResumptionDate] = useState<string>(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)).isoDate,
  );
  const [mobResumptionTime, setMobResumptionTime] = useState<'ق.ظ' | 'ب.ظ'>('ق.ظ');
  const [mobOutputText, setMobOutputText] = useState('');
  const [mobError, setMobError] = useState('');
  const [mobWarning, setMobWarning] = useState('');

  // Sub-mode switcher for unified «المباشرة والانفكاك»: 'mobashara' (right) vs 'infikak' (left)
  const [mobSubMode, setMobSubMode] = useState<'mobashara' | 'infikak'>('mobashara');

  // الانفكاك («الانفكاك») independent state inside workspace
  const [infLetterNumber, setInfLetterNumber] = useState('');
  const [infLetterDate, setInfLetterDate] = useState<string>(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)).isoDate,
  );
  const [infStaff, setInfStaff] = useState<StaffSelectionValue | ''>('');
  const [infDate, setInfDate] = useState<string>(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)).isoDate,
  );
  const [infTime, setInfTime] = useState<'ب.ظ' | 'ق.ظ'>('ب.ظ');
  const [infOutputText, setInfOutputText] = useState('');
  const [infError, setInfError] = useState('');
  const [infWarning, setInfWarning] = useState('');

  // الإيفادات («الإيفادات») independent state inside workspace
  const [dispGovernorate, setDispGovernorate] = useState('');
  const [dispGovernorates, setDispGovernorates] = useState<string[]>([]);
  const [govDropdownOpen, setGovDropdownOpen] = useState(false);
  const [govHighlightIdx, setGovHighlightIdx] = useState(0);
  const govBoxRef = useRef<HTMLDivElement | null>(null);
  const [dispDateIso, setDispDateIso] = useState<string>(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)).isoDate,
  );
  const [dispDurationInput, setDispDurationInput] = useState('1');
  const [dispDurationMenuOpen, setDispDurationMenuOpen] = useState(false);
  const dispDurationComboRef = useRef<HTMLDivElement | null>(null);
  const [dispPurpose, setDispPurpose] = useState('');
  const [dispDelegates, setDispDelegates] = useState<DispatchDelegateItem[]>(() => [
    makeDelegateRow('السيد'),
  ]);
  const [draggedDelegateIdx, setDraggedDelegateIdx] = useState<number | null>(null);
  const [dragOverDelegateIdx, setDragOverDelegateIdx] = useState<number | null>(null);
  const [dispVehiclePlate, setDispVehiclePlate] = useState('');
  const [dispVehicleType, setDispVehicleType] = useState('');
  const [plateFocused, setPlateFocused] = useState(false);
  const [dispVehicleDropdownOpen, setDispVehicleDropdownOpen] = useState(false);
  const [dispVehicleTypeDropdownOpen, setDispVehicleTypeDropdownOpen] = useState(false);
  const [vehiclePlateActiveIdx, setVehiclePlateActiveIdx] = useState(0);
  const [vehicleTypeActiveIdx, setVehicleTypeActiveIdx] = useState(0);
  const vehicleComboRef = useRef<HTMLDivElement | null>(null);
  const vehicleTypeComboRef = useRef<HTMLDivElement | null>(null);
  const vehiclePlateOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const vehicleTypeOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [dispOutputText, setDispOutputText] = useState('');
  const [dispErrors, setDispErrors] = useState<string[]>([]);
  const [dispWarnings, setDispWarnings] = useState<string[]>([]);
  const [dispInputMode, setDispInputMode] = useState<'fields' | 'natural'>('fields');
  const [dispNaturalText, setDispNaturalText] = useState('');
  const [dispNaturalNotice, setDispNaturalNotice] = useState('');

  function handleParseNaturalDispatch() {
    const clean = dispNaturalText.trim();
    if (!clean) {
      setDispErrors(['أدخل نص طلب الإيفاد أولاً.']);
      return;
    }
    const parsed = parseNaturalDispatchText(clean, staffEntries);
    if (parsed.governorate) {
      setDispGovernorates([parsed.governorate]);
      setDispGovernorate('');
    }
    if (parsed.durationInput) {
      setDispDurationInput(parsed.durationInput);
    }
    if (parsed.purpose) {
      setDispPurpose(parsed.purpose);
    }
    if (parsed.delegates.length > 0) {
      setDispDelegates(parsed.delegates);
    }

    const notices: string[] = [];
    if (parsed.missingFields.length > 0) {
      notices.push(`تنبيه: لم يتم العثور تلقائياً على (${parsed.missingFields.join('، ')}) في النص. يرجى مراجعتها أو إكمالها.`);
    } else {
      notices.push('تم استخراج البيانات بنجاح وتعبئتها في الحقول. يمكنك مراجعتها أو النقر على إنشاء الكتاب.');
    }
    if (parsed.extractedNames.length > 0) {
      notices.push(`المنتسبون المطابقون في الدليل: ${parsed.extractedNames.join('، ')}.`);
    }
    setDispNaturalNotice(notices.join(' '));
    setDispErrors([]);

    const nextGovs = parsed.governorate
      ? [parsed.governorate]
      : effectiveDispatchGovernorates;
    const res = buildOfficialDispatchLetter({
      governorate: nextGovs[0] || dispGovernorate,
      governorates: nextGovs,
      dispatchDateIso: dispDateIso,
      durationInput: parsed.durationInput || dispDurationInput,
      purpose: parsed.purpose || dispPurpose,
      delegates: parsed.delegates.length > 0 ? parsed.delegates : dispDelegates,
      vehiclePlate: dispVehiclePlate,
      vehicleType: dispVehicleType,
      staffEntries,
    });
    if (res.valid) {
      setDispOutputText(res.letterText);
    }
  }

  useEffect(() => {
    function handleDocPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (govBoxRef.current && !govBoxRef.current.contains(target)) {
        setGovDropdownOpen(false);
      }
      if (dispDurationComboRef.current && !dispDurationComboRef.current.contains(target)) {
        setDispDurationMenuOpen(false);
      }
      if (vehicleComboRef.current && !vehicleComboRef.current.contains(target)) {
        setDispVehicleDropdownOpen(false);
        setPlateFocused(false);
      }
      if (vehicleTypeComboRef.current && !vehicleTypeComboRef.current.contains(target)) {
        setDispVehicleTypeDropdownOpen(false);
      }
    }
    document.addEventListener('pointerdown', handleDocPointerDown);
    return () => {
      document.removeEventListener('pointerdown', handleDocPointerDown);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const hasDriverDelegate = useMemo(
    () => dispDelegates.some((d) => d.role === 'السائق'),
    [dispDelegates],
  );

  const filteredDestinations = useMemo(
    () => searchDispatchDestinations(dispGovernorate),
    [dispGovernorate],
  );

  const dispDurationValidation = useMemo(
    () => parsePositiveDurationDays(dispDurationInput),
    [dispDurationInput],
  );

  const dispDatePreview = useMemo(
    () => computeDispatchDatesPreview(dispDateIso, dispDurationInput),
    [dispDateIso, dispDurationInput],
  );

  // Use the authoritative SQLite-backed vehicles registry directly (edits/deletions reflect immediately everywhere)
  const availableVehicles = useMemo<VehicleRecord[]>(() => {
    const seen = new Set<string>();
    const out: VehicleRecord[] = [];
    for (const v of vehicles) {
      const key = normalizePlateToken(v.plateNumber);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(v);
    }
    return out;
  }, [vehicles]);

  const matchedRegisteredVehicle = useMemo(
    () => findRegisteredVehicleByPlate(dispVehiclePlate, availableVehicles),
    [dispVehiclePlate, availableVehicles],
  );

  const plateSuggestions = useMemo(
    () => searchRegisteredVehiclesByPlate(dispVehiclePlate, availableVehicles, 50),
    [dispVehiclePlate, availableVehicles],
  );

  const typeSuggestions = useMemo(
    () => searchRegisteredVehiclesByPlate(dispVehicleType, availableVehicles, 50),
    [dispVehicleType, availableVehicles],
  );

  const visiblePlateOptions = dispVehiclePlate.trim()
    ? plateSuggestions
    : availableVehicles;
  const visibleTypeOptions = dispVehicleType.trim()
    ? typeSuggestions
    : availableVehicles;

  useEffect(() => {
    setVehiclePlateActiveIdx(0);
  }, [dispVehiclePlate, visiblePlateOptions.length]);

  useEffect(() => {
    setVehicleTypeActiveIdx(0);
  }, [dispVehicleType, visibleTypeOptions.length]);

  useEffect(() => {
    if (!(dispVehicleDropdownOpen || plateFocused) || visiblePlateOptions.length === 0) return;
    const node = vehiclePlateOptionRefs.current[vehiclePlateActiveIdx];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [vehiclePlateActiveIdx, dispVehicleDropdownOpen, plateFocused, visiblePlateOptions.length]);

  useEffect(() => {
    if (!dispVehicleTypeDropdownOpen || visibleTypeOptions.length === 0) return;
    const node = vehicleTypeOptionRefs.current[vehicleTypeActiveIdx];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [vehicleTypeActiveIdx, dispVehicleTypeDropdownOpen, visibleTypeOptions.length]);

  const effectiveDispatchGovernorates = useMemo<string[]>(() => {
    if (dispGovernorates.length > 0) {
      return dedupeGovernorates(dispGovernorates);
    }
    return dispGovernorate.trim() ? [dispGovernorate.trim()] : [];
  }, [dispGovernorates, dispGovernorate]);

  const liveDispatchResult = useMemo(
    () =>
      buildOfficialDispatchLetter({
        governorate: effectiveDispatchGovernorates[0] || '',
        governorates: effectiveDispatchGovernorates,
        dispatchDateIso: dispDateIso,
        durationInput: dispDurationInput,
        purpose: dispPurpose,
        delegates: dispDelegates,
        vehiclePlate: dispVehiclePlate,
        vehicleType: dispVehicleType,
        staffEntries,
      }),
    [
      effectiveDispatchGovernorates,
      dispDateIso,
      dispDurationInput,
      dispPurpose,
      dispDelegates,
      dispVehiclePlate,
      dispVehicleType,
      staffEntries,
    ],
  );

  async function handleCopy(target: CopyTarget, value: string) {
    if (!value.trim()) return;
    const ok = await copyToClipboard(value);
    if (!ok) return;

    setCopiedTarget(target);
    setToastVisible(true);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setCopiedTarget(null);
      setToastVisible(false);
      toastTimerRef.current = null;
    }, 1600);
  }

  function handleOpenDailyPositionTask() {
    setWorkspaceTask('daily_position');
    setSelectedPositionIso(baghdadToday.isoDate);
  }

  function handleOpenMobasharaTask() {
    setWorkspaceTask('mobashara');
    if (!mobLetterDate) setMobLetterDate(baghdadToday.isoDate);
    if (!mobResumptionDate) setMobResumptionDate(baghdadToday.isoDate);
    if (!infLetterDate) setInfLetterDate(baghdadToday.isoDate);
    if (!infDate) setInfDate(baghdadToday.isoDate);
    setMobError('');
    setInfError('');
  }

  function handleOpenDispatchTask() {
    setWorkspaceTask('dispatch');
    if (!dispDateIso) setDispDateIso(baghdadToday.isoDate);
    setDispErrors([]);
  }

  useEffect(() => {
    if (workspaceTask === 'daily_position') {
      setSelectedPositionIso((prev) => prev || baghdadToday.isoDate);
    } else if (workspaceTask === 'mobashara') {
      setMobLetterDate((prev) => prev || baghdadToday.isoDate);
      setMobResumptionDate((prev) => prev || baghdadToday.isoDate);
      setInfLetterDate((prev) => prev || baghdadToday.isoDate);
      setInfDate((prev) => prev || baghdadToday.isoDate);
      setMobError('');
      setInfError('');
    } else if (workspaceTask === 'dispatch') {
      setDispDateIso((prev) => prev || baghdadToday.isoDate);
      setDispErrors([]);
    }
  }, [workspaceTask, baghdadToday.isoDate]);

  function handleGenerateDailyPosition() {
    const parsed = parseIsoCalendarDate(selectedPositionIso);
    if (!parsed) return;
    const { weekdayName } = getCalendarWeekday(parsed.year, parsed.month, parsed.day);
    const dateFormatted = formatCalendarDate(parsed.year, parsed.month, parsed.day);
    const protectedTokens = [weekdayName, dateFormatted];
    const posDate = { weekdayName, dateFormatted };

    const managersDraft = proofreadGeneratedLetter(
      `نرفق لكم الموقف اليومي الخاص بالسادة المسؤولين ليوم (${weekdayName}) الموافق (${dateFormatted})، للتفضل بالعلم مع التقدير.`,
      protectedTokens,
      true,
    ).text;
    const managersGate = runCentralVerificationGate({
      source: 'admin_position',
      intent: 'write',
      text: managersDraft,
      qtype: 'موقف يومي',
      positionScope: 'managers',
      positionDate: posDate,
      protectedTokens,
    });

    const staffDraft = proofreadGeneratedLetter(
      `نرفق لكم الموقف اليومي الخاص بالمنتسبين ليوم (${weekdayName}) الموافق (${dateFormatted})، للتفضل بالعلم مع التقدير.`,
      protectedTokens,
      true,
    ).text;
    const staffGate = runCentralVerificationGate({
      source: 'admin_position',
      intent: 'write',
      text: staffDraft,
      qtype: 'موقف يومي',
      positionScope: 'staff',
      positionDate: posDate,
      protectedTokens,
    });

    setManagersPositionText(managersGate.finalText);
    setStaffPositionText(staffGate.finalText);
  }

  function handleGenerateMobashara() {
    const cleanNum = mobLetterNumber.trim();
    if (!cleanNum) {
      setMobError('أدخل رقم الكتاب أولاً.');
      return;
    }

    const parsedLetterDate = parseIsoCalendarDate(mobLetterDate);
    if (!parsedLetterDate) {
      setMobError('اختر تاريخ الكتاب بشكل صحيح.');
      return;
    }

    if (!mobStaff) {
      setMobError('ابحث عن المنتسب واختره من قاعدة البيانات المعتمدة أولاً.');
      return;
    }

    const matchedStaff = resolveStaffSelection(mobStaff, staffEntries);
    if (!matchedStaff) {
      setMobError('المنتسب المحدد غير موجود في قاعدة البيانات المعتمدة.');
      return;
    }

    const parsedResDate = parseIsoCalendarDate(mobResumptionDate);
    if (!parsedResDate) {
      setMobError('اختر تاريخ المباشرة بشكل صحيح.');
      return;
    }

    const letterDateFmt = formatCalendarDate(
      parsedLetterDate.year,
      parsedLetterDate.month,
      parsedLetterDate.day,
    );
    const resumptionDateFmt = formatCalendarDate(
      parsedResDate.year,
      parsedResDate.month,
      parsedResDate.day,
    );
    const staffInline = formatApprovedStaffInline(matchedStaff);

    setMobError('');
    setMobWarning(
      matchedStaff.needsReview
        ? `تنبيه: الرقم الوظيفي للمنتسب «${matchedStaff.name}» موسوم للمراجعة (تحقق من عدم التكرار).`
        : '',
    );
    const mobProtectedTokens = [
      cleanNum,
      letterDateFmt,
      matchedStaff.name,
      matchedStaff.employeeId,
      resumptionDateFmt,
      mobResumptionTime,
      'ق.ظ',
      'ب.ظ',
    ].filter(Boolean);
    const rawMobasharaText = `إشارة إلى كتابكم ذي العدد (${cleanNum}) في (${letterDateFmt})، باشر السيد (${staffInline}) في مقر عمله بتاريخ (${resumptionDateFmt}) (${mobResumptionTime})، للتفضل بالعلم والاطلاع.`;
    const proofreadMobasharaReport = proofreadGeneratedLetter(
      rawMobasharaText,
      mobProtectedTokens,
      true,
    );
    const mobGate = runCentralVerificationGate({
      source: 'admin_mobashara',
      intent: 'write',
      text: proofreadMobasharaReport.text,
      qtype: 'مباشرة',
      selectedStaff: [
        {
          name: matchedStaff.name,
          employeeId: matchedStaff.employeeId,
          needsReview: matchedStaff.needsReview,
        },
      ],
      expectedFacts: {
        bookNumbers: [cleanNum],
        dates: [letterDateFmt, resumptionDateFmt],
      },
      protectedTokens: mobProtectedTokens,
    });

    if (!mobGate.passed) {
      setMobError(mobGate.issues[0] || 'تعذّر اعتماد نص المباشرة لوجود خطأ في البيانات.');
      return;
    }

    const combinedMobWarnings = Array.from(
      new Set([...proofreadMobasharaReport.warnings, ...mobGate.warnings]),
    );
    if (combinedMobWarnings.length > 0) {
      setMobWarning((prev) =>
        [prev, ...combinedMobWarnings].filter(Boolean).join(' • '),
      );
    }

    setMobOutputText(mobGate.finalText);
  }

  function handleClearMobashara() {
    setMobLetterNumber('');
    setMobLetterDate(baghdadToday.isoDate);
    setMobStaff('');
    setMobResumptionDate(baghdadToday.isoDate);
    setMobResumptionTime('ق.ظ');
    setMobOutputText('');
    setMobError('');
    setMobWarning('');
  }

  function handleGenerateInfikak() {
    const cleanNum = infLetterNumber.trim();
    if (!cleanNum) {
      setInfError('أدخل رقم الكتاب أولاً.');
      return;
    }

    const parsedLetterDate = parseIsoCalendarDate(infLetterDate);
    if (!parsedLetterDate) {
      setInfError('اختر تاريخ الكتاب بشكل صحيح.');
      return;
    }

    if (!infStaff) {
      setInfError('ابحث عن المنتسب واختره من قاعدة البيانات المعتمدة أولاً.');
      return;
    }

    const matchedStaff = resolveStaffSelection(infStaff, staffEntries);
    if (!matchedStaff) {
      setInfError('المنتسب المحدد غير موجود في قاعدة البيانات المعتمدة.');
      return;
    }

    const parsedInfDate = parseIsoCalendarDate(infDate);
    if (!parsedInfDate) {
      setInfError('اختر تاريخ الانفكاك بشكل صحيح.');
      return;
    }

    const letterDateFmt = formatCalendarDate(
      parsedLetterDate.year,
      parsedLetterDate.month,
      parsedLetterDate.day,
    );
    const infDateFmt = formatCalendarDate(
      parsedInfDate.year,
      parsedInfDate.month,
      parsedInfDate.day,
    );
    const staffInline = formatApprovedStaffInline(matchedStaff);

    setInfError('');
    setInfWarning(
      matchedStaff.needsReview
        ? `تنبيه: الرقم الوظيفي للمنتسب «${matchedStaff.name}» موسوم للمراجعة (تحقق من عدم التكرار).`
        : '',
    );

    const infProtectedTokens = [
      cleanNum,
      letterDateFmt,
      matchedStaff.name,
      matchedStaff.employeeId,
      infDateFmt,
      infTime,
      'ق.ظ',
      'ب.ظ',
    ].filter(Boolean);
    const rawInfikakText = `إشارة إلى كتابكم ذي العدد (${cleanNum}) في (${letterDateFmt})، انفك السيد (${staffInline}) من قسمنا بتاريخ (${infDateFmt}) (${infTime})، للتفضل بالعلم مع التقدير.`;
    const proofreadInfikakReport = proofreadGeneratedLetter(
      rawInfikakText,
      infProtectedTokens,
      true,
    );
    const infGate = runCentralVerificationGate({
      source: 'admin_infikak',
      intent: 'write',
      text: proofreadInfikakReport.text,
      qtype: 'انفكاك',
      selectedStaff: [
        {
          name: matchedStaff.name,
          employeeId: matchedStaff.employeeId,
          needsReview: matchedStaff.needsReview,
        },
      ],
      expectedFacts: {
        bookNumbers: [cleanNum],
        dates: [letterDateFmt, infDateFmt],
      },
      protectedTokens: infProtectedTokens,
    });

    if (!infGate.passed) {
      setInfError(infGate.issues[0] || 'تعذّر اعتماد نص الانفكاك لوجود خطأ في البيانات.');
      return;
    }

    const combinedInfWarnings = Array.from(
      new Set([...proofreadInfikakReport.warnings, ...infGate.warnings]),
    );
    if (combinedInfWarnings.length > 0) {
      setInfWarning((prev) =>
        [prev, ...combinedInfWarnings].filter(Boolean).join(' • '),
      );
    }

    setInfOutputText(infGate.finalText);
  }

  function handleClearInfikak() {
    setInfLetterNumber('');
    setInfLetterDate(baghdadToday.isoDate);
    setInfStaff('');
    setInfDate(baghdadToday.isoDate);
    setInfTime('ب.ظ');
    setInfOutputText('');
    setInfError('');
    setInfWarning('');
  }

  // Dispatch («الإيفادات») handlers
  function handleVehiclePlateChange(nextPlate: string) {
    setDispVehiclePlate(nextPlate);
    const matched = findRegisteredVehicleByPlate(nextPlate, availableVehicles);
    if (matched) {
      setDispVehicleType(matched.vehicleType);
    } else if (matchedRegisteredVehicle && !matched) {
      // Clear previously auto-filled type only if plate stopped matching
      setDispVehicleType('');
    }
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleSelectRegisteredVehicle(veh: VehicleRecord) {
    setDispVehiclePlate(veh.plateNumber);
    setDispVehicleType(veh.vehicleType);
    setPlateFocused(false);
    setDispVehicleDropdownOpen(false);
    setDispVehicleTypeDropdownOpen(false);
    setVehiclePlateActiveIdx(0);
    setVehicleTypeActiveIdx(0);
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function syncOutputIfPresent(nextDelegates: DispatchDelegateItem[]) {
    if (!dispOutputText.trim()) return;
    const res = buildOfficialDispatchLetter({
      governorate: effectiveDispatchGovernorates[0] || '',
      governorates: effectiveDispatchGovernorates,
      dispatchDateIso: dispDateIso,
      durationInput: dispDurationInput,
      purpose: dispPurpose,
      delegates: nextDelegates,
      vehiclePlate: dispVehiclePlate,
      vehicleType: dispVehicleType,
      staffEntries,
    });
    if (res.valid) {
      setDispOutputText(res.letterText);
    }
  }

  function handleMoveDelegate(idx: number, direction: -1 | 1) {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= dispDelegates.length) return;
    const next = dispDelegates.slice();
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setDispDelegates(next);
    syncOutputIfPresent(next);
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleReorderDelegates(fromIdx: number, toIdx: number) {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= dispDelegates.length ||
      toIdx >= dispDelegates.length
    ) {
      return;
    }
    const next = dispDelegates.slice();
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDispDelegates(next);
    syncOutputIfPresent(next);
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleAddDelegateRow() {
    setDispDelegates((prev) => [...prev, makeDelegateRow('السيد')]);
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleRemoveDelegateRow(id: string) {
    setDispDelegates((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((d) => d.id !== id);
      syncOutputIfPresent(next);
      return next;
    });
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleUpdateDelegateRole(id: string, role: DispatchDelegateRole) {
    setDispDelegates((prev) => prev.map((d) => (d.id === id ? { ...d, role } : d)));
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleUpdateDelegateStaff(id: string, staff: StaffSelectionValue | '') {
    setDispDelegates((prev) => prev.map((d) => (d.id === id ? { ...d, staff } : d)));
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleConfirmDispatchLetter() {
    if (!liveDispatchResult.valid) {
      setDispErrors(liveDispatchResult.errors);
      return;
    }
    setDispErrors([]);
    setDispWarnings(liveDispatchResult.warnings);
    setDispOutputText(liveDispatchResult.letterText);
  }

  function handleClearDispatch() {
    setDispGovernorate('');
    setDispGovernorates([]);
    setDispDateIso(baghdadToday.isoDate);
    setDispDurationInput('1');
    setDispDurationMenuOpen(false);
    setDispPurpose('');
    setDispDelegates([makeDelegateRow('السيد')]);
    setDraggedDelegateIdx(null);
    setDragOverDelegateIdx(null);
    setDispVehiclePlate('');
    setDispVehicleType('');
    setDispVehicleDropdownOpen(false);
    setDispVehicleTypeDropdownOpen(false);
    setPlateFocused(false);
    setDispOutputText('');
    setDispErrors([]);
    setDispWarnings([]);
  }

  function handleExecute() {
    if (!originalText.trim()) return;
    if (processingMode === 'manual') {
      const built = buildManualPrompt(originalText);
      setManualPromptText(built);
      return;
    }
    onSubmit();
  }

  function handleApplyManualPaste() {
    if (!manualPasteText.trim()) return;
    const parsed = parseManualPastedResponse(manualPasteText);
    onManualApply(parsed.body, parsed.summary);
    setManualPasteText('');
    setManualPromptText('');
  }

  function handleOriginalKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const isEnterSubmit =
      (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ||
      (e.key === 'Enter' && !e.shiftKey);

    if (isEnterSubmit && !loading && originalText.trim()) {
      e.preventDefault();
      handleExecute();
    }
  }

  function handleClear() {
    setCopiedTarget(null);
    setToastVisible(false);
    setManualPromptText('');
    setManualPasteText('');
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    onClear();
  }

  const hasAnyContent = Boolean(
    originalText.trim() || correctedText.trim() || summaryText.trim(),
  );

  const govPreview = formatGovernoratesPhrase(effectiveDispatchGovernorates);
  const plateTrimmed = dispVehiclePlate.trim();
  const isUnregisteredPlate = Boolean(
    plateTrimmed && !matchedRegisteredVehicle,
  );

  function normalizeGovKey(label: string): string {
    return normAr(label.trim().replace(/^محافظة\s+/u, '').trim());
  }

  function isGovernorateSelected(label: string): boolean {
    const key = normalizeGovKey(label);
    return dispGovernorates.some((item) => normalizeGovKey(item) === key);
  }

  function handleSelectGovernorate(label: string) {
    const clean = label.trim();
    if (!clean) return;
    const key = normalizeGovKey(clean);
    setDispGovernorates((prev) => {
      const exists = prev.some((item) => normalizeGovKey(item) === key);
      if (exists) {
        return prev.filter((item) => normalizeGovKey(item) !== key);
      }
      return dedupeGovernorates([...prev, clean]);
    });
    setDispGovernorate('');
    setGovHighlightIdx(0);
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleRemoveGovernorate(label: string) {
    const key = normalizeGovKey(label);
    setDispGovernorates((prev) => prev.filter((item) => normalizeGovKey(item) !== key));
    if (dispErrors.length > 0) setDispErrors([]);
  }

  function handleGovKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!govDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setGovDropdownOpen(true);
      setGovHighlightIdx(0);
      return;
    }
    if (e.key === 'Backspace' && !dispGovernorate && dispGovernorates.length > 0) {
      setDispGovernorates((prev) => prev.slice(0, -1));
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setGovDropdownOpen(false);
      return;
    }
    if (!govDropdownOpen || filteredDestinations.length === 0) {
      if (e.key === 'Enter' && dispGovernorate.trim()) {
        e.preventDefault();
        handleSelectGovernorate(dispGovernorate.trim());
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setGovHighlightIdx((prev) => (prev + 1) % filteredDestinations.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setGovHighlightIdx((prev) =>
        prev - 1 < 0 ? filteredDestinations.length - 1 : prev - 1,
      );
    } else if (e.key === 'Enter') {
      const target = filteredDestinations[govHighlightIdx];
      if (target) {
        e.preventDefault();
        handleSelectGovernorate(target.label);
      } else if (dispGovernorate.trim()) {
        e.preventDefault();
        handleSelectGovernorate(dispGovernorate.trim());
      }
    }
  }

  return (
    <div className="flex w-full flex-col gap-6 sm:gap-7">
      {/* Task Mode Switcher: clean segmented tab bar */}
      <div className="no-print flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="خيارات المهام"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl border border-line bg-surface-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'assistant'}
            onClick={() => setWorkspaceTask('assistant')}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'assistant'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <Sparkles className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>المساعد والكتابة</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'daily_position'}
            onClick={handleOpenDailyPositionTask}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'daily_position'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <CalendarDays className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>الموقف اليومي</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'leaves'}
            onClick={() => setWorkspaceTask('leaves')}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'leaves'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <CalendarOff className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>الإجازات</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'mobashara'}
            onClick={handleOpenMobasharaTask}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'mobashara'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <UserCheck className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>المباشرة والانفكاك</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'dispatch'}
            onClick={handleOpenDispatchTask}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'dispatch'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <Truck className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>الإيفادات</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'outgoing_action'}
            onClick={() => setWorkspaceTask('outgoing_action')}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'outgoing_action'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <FileSearch className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>عمل صادر</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceTask === 'endorsements'}
            onClick={() => setWorkspaceTask('endorsements')}
            className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-colors ${
              workspaceTask === 'endorsements'
                ? 'bg-surface text-accent shadow-xs'
                : 'text-ink-muted hover:text-rock'
            }`}
          >
            <FileCheck2 className="h-5 w-5 shrink-0" strokeWidth={2.35} />
            <span>التأييدات</span>
          </button>
        </div>

        <span className="secondary-hint shrink-0 text-[12.5px] font-medium text-ink-muted tabular-nums">
          {baghdadToday.weekdayName} · {baghdadToday.dateFormatted}
        </span>
      </div>

      {workspaceTask === 'outgoing_action' ? (
        <OutgoingActionView
          authHeaders={authHeaders ?? (() => ({}))}
          clockOffsetMs={clockOffsetMs}
          onRecordHistory={onRecordHistory}
        />
      ) : workspaceTask === 'endorsements' ? (
        <EndorsementsView rawNames={rawNames} onRecordHistory={onRecordHistory} />
      ) : workspaceTask === 'leaves' ? (
        <LeavesView rawNames={rawNames} clockOffsetMs={clockOffsetMs} />
      ) : workspaceTask === 'dispatch' ? (
        <div className="flex w-full flex-col gap-6">
          {/* Method Selector: 1. الإعداد بالحقول vs 2. الكتابة المباشرة */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="طريقت إعداد كتاب الإيفاد"
              className="flex items-center gap-2 rounded-xl border border-line bg-surface p-1 shadow-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={dispInputMode === 'fields'}
                onClick={() => setDispInputMode('fields')}
                className={`flex h-10 items-center gap-2 rounded-lg px-4 text-[14.5px] font-bold transition-all ${
                  dispInputMode === 'fields'
                    ? 'bg-accent text-on-primary shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <span>1. الإعداد بالحقول</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={dispInputMode === 'natural'}
                onClick={() => setDispInputMode('natural')}
                className={`flex h-10 items-center gap-2 rounded-lg px-4 text-[14.5px] font-bold transition-all ${
                  dispInputMode === 'natural'
                    ? 'bg-accent text-on-primary shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <span>2. الكتابة المباشرة</span>
              </button>
            </div>
          </div>

          {dispInputMode === 'natural' ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
              <section className="card-surface space-y-5 p-5 sm:p-7">
                <div className="flex items-center gap-3 border-b border-line pb-3.5">
                  <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                    <Sparkles className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <h2 className="text-[20px] font-bold text-rock">الكتابة المباشرة للإيفاد</h2>
                </div>

                {dispNaturalNotice && (
                  <div className="rounded-xl border border-accent/35 bg-accent-soft px-4 py-3 text-[14px] font-semibold text-accent">
                    {dispNaturalNotice}
                  </div>
                )}

                <div>
                  <label htmlFor="disp-natural-textarea" className="mb-1.5 block text-[15px] font-bold text-rock">
                    نص طلب الإيفاد <span className="text-danger-ink">*</span>
                  </label>
                  <textarea
                    id="disp-natural-textarea"
                    rows={6}
                    value={dispNaturalText}
                    onChange={(e) => setDispNaturalText(e.target.value)}
                    placeholder="مثال: إيفاد السيد فلان والسيد فلان إلى محافظة بابل لغرض المشاركة في محفل قرآني لمدة يومين..."
                    className="w-full rounded-xl border border-line bg-surface p-4 text-[15.5px] leading-relaxed text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleParseNaturalDispatch}
                    className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[16px] font-bold"
                  >
                    <Sparkles className="h-5 w-5" />
                    <span>فهم وتحويل الطلب إلى حقول ومعاينة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispInputMode('fields')}
                    className="clear-btn-3d flex h-12 items-center justify-center px-5 text-[15px] font-bold"
                  >
                    الانتقال للحقول
                  </button>
                </div>
              </section>

              {/* Directly-Editable Output Rectangle */}
              <div className="flex flex-col gap-3">
                <section
                  aria-label="نص كتاب الإيفاد"
                  className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-1 flex-col overflow-hidden"
                >
                  <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                    <div className="flex items-center gap-3.5">
                      <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                        <FileText className="h-6 w-6" strokeWidth={2.05} />
                      </span>
                      <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                        نص كتاب الإيفاد
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('dispatch', dispOutputText)}
                      disabled={!dispOutputText.trim()}
                      title="نسخ كتاب الإيفاد"
                      aria-label="نسخ كتاب الإيفاد"
                      className="icon-btn-tactile flex h-12 items-center justify-center gap-2 rounded-xl px-3.5 text-[14.5px] font-bold disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      {copiedTarget === 'dispatch' ? (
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
                  <textarea
                    id="dispatch-output-area-natural"
                    dir="rtl"
                    value={dispOutputText}
                    onChange={(e) => setDispOutputText(e.target.value)}
                    placeholder="سيظهر نص كتاب الإيفاد هنا بعد إدخال الطلب والتحويل..."
                    className={`min-h-[300px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${MAIN_TEXT_METRICS}`}
                  />
                </section>
                <div className="no-print">
                  <ElectronicBookButton
                    variant="sectionFooter"
                    onGetCopyPayload={() => {
                      if (!dispOutputText.trim()) {
                        const msg =
                          'لا يوجد نص نهائي جاهز لكتاب الإيفاد حالياً. يرجى إدخال الطلب وتحويله أولاً.';
                        setDispErrors([msg]);
                        return { ok: false, reason: msg };
                      }
                      setDispErrors([]);
                      return { ok: true, text: dispOutputText };
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
            {/* الإيفادات Ordered Input Card */}
            <section className="card-surface space-y-5 p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
                <div className="flex items-center gap-3">
                  <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                    <Truck className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <h2 className="text-[20px] font-bold text-rock">بيانات كتاب الإيفاد</h2>
                </div>

                {onOpenVehiclesManager && (
                  <button
                    type="button"
                    onClick={onOpenVehiclesManager}
                    className="btn-secondary flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-bold"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>سجل عجلات القسم ({availableVehicles.length})</span>
                  </button>
                )}
              </div>

              {dispErrors.length > 0 && (
                <div
                  role="alert"
                  className="space-y-1 rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[14px] font-bold text-danger-ink"
                >
                  {dispErrors.map((errMsg, idx) => (
                    <div key={idx}>• {errMsg}</div>
                  ))}
                </div>
              )}

              {(dispWarnings.length > 0 || liveDispatchResult.warnings.length > 0) && (
                <div className="space-y-1 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[13.5px] font-semibold text-warn-ink">
                  {(dispWarnings.length > 0 ? dispWarnings : liveDispatchResult.warnings).map(
                    (w, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ),
                  )}
                </div>
              )}

              {/* 1. المحافظة / وجهة الإيفاد (يدعم اختيار محافظة واحدة أو عدة محافظات دون تكرار) */}
              <div ref={govBoxRef} className="relative">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="dispatch-governorate"
                    className="block text-[15px] font-bold text-rock"
                  >
                    1. المحافظة / وجهة الإيفاد <span className="text-danger-ink">*</span>
                  </label>
                  {govPreview && (
                    <span className="text-[12.5px] font-semibold text-accent">
                      سيُكتب في النص: «إلى {govPreview}»
                    </span>
                  )}
                </div>

                {dispGovernorates.length > 0 && (
                  <div
                    data-testid="dispatch-selected-governorates"
                    className="mb-2 flex flex-wrap items-center gap-1.5"
                  >
                    {dispGovernorates.map((gov) => (
                      <span
                        key={gov}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-1 text-[13.5px] font-bold text-rock"
                      >
                        <span>{gov}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveGovernorate(gov)}
                          aria-label={`إزالة ${gov}`}
                          className="flex h-4 w-4 items-center justify-center rounded-full text-accent transition-colors hover:bg-surface hover:text-danger-ink"
                        >
                          <X className="h-3 w-3" strokeWidth={2.5} />
                        </button>
                      </span>
                    ))}
                    {dispGovernorates.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDispGovernorates([])}
                        className="px-1.5 text-[12px] font-bold text-ink-muted hover:text-danger-ink"
                      >
                        مسح الكل
                      </button>
                    )}
                  </div>
                )}

                <div className="relative flex items-center">
                  <input
                    id="dispatch-governorate"
                    type="text"
                    role="combobox"
                    aria-expanded={govDropdownOpen}
                    aria-controls="dispatch-governorate-listbox"
                    aria-autocomplete="list"
                    value={dispGovernorate}
                    onClick={() => {
                      setGovDropdownOpen(true);
                      setGovHighlightIdx(0);
                    }}
                    onFocus={() => {
                      setGovDropdownOpen(true);
                      setGovHighlightIdx(0);
                    }}
                    onChange={(e) => {
                      setDispGovernorate(e.target.value);
                      setGovDropdownOpen(true);
                      setGovHighlightIdx(0);
                      if (dispErrors.length > 0) setDispErrors([]);
                    }}
                    onKeyDown={handleGovKeyDown}
                    placeholder={
                      dispGovernorates.length > 0
                        ? 'أضف محافظة أخرى من القائمة أو اكتبها...'
                        : 'اختر محافظة أو أكثر (مثل: بابل، واسط، النجف)...'
                    }
                    autoComplete="off"
                    className="h-12 w-full rounded-xl border border-line bg-surface pr-4 pl-12 text-[15.5px] font-semibold text-ink focus:border-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="عرض قائمة المحافظات"
                    onClick={() => {
                      setGovDropdownOpen((o) => !o);
                      setGovHighlightIdx(0);
                    }}
                    className="absolute left-2 flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
                  >
                    <ChevronDown
                      className={`h-5 w-5 transition-transform duration-150 ${
                        govDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>

                {govDropdownOpen && (
                  <div
                    id="dispatch-governorate-listbox"
                    role="listbox"
                    aria-multiselectable="true"
                    aria-label="قائمة محافظات العراق الرسمية وقضاء عين التمر"
                    className="absolute right-0 left-0 z-30 mt-1.5 max-h-60 overflow-auto rounded-xl border border-line bg-surface py-1 shadow-xl"
                  >
                    {filteredDestinations.length === 0 ? (
                      <div className="px-4 py-3 text-[13.5px] text-ink-muted">
                        لا توجد محافظة مطابقة ضمن القائمة — اضغط Enter لإضافتها أو اعتمد النص المدخل مباشرةً.
                      </div>
                    ) : (
                      filteredDestinations.map((item, idx) => {
                        const isActive = idx === govHighlightIdx;
                        const isSelected = isGovernorateSelected(item.label);
                        return (
                          <button
                            key={item.label}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              handleSelectGovernorate(item.label);
                            }}
                            onMouseEnter={() => setGovHighlightIdx(idx)}
                            className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-right text-[14.5px] transition-colors ${
                              isActive
                                ? 'bg-accent-soft font-bold text-rock'
                                : isSelected
                                  ? 'bg-surface-muted font-bold text-accent'
                                  : 'text-ink hover:bg-accent-soft/60'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  isSelected
                                    ? 'border-accent bg-accent text-on-primary'
                                    : 'border-line bg-surface'
                                }`}
                              >
                                {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                              </span>
                              <span>{item.label}</span>
                            </span>
                            {item.label === 'قضاء عين التمر' && (
                              <span className="text-[12px] font-semibold text-accent">
                                قضاء
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* 2. تاريخ الإيفاد + 3. عدد أيام الإيفاد (قائمة منسدلة 1 إلى 100) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-start">
                <div className="sm:col-span-7">
                  <ClearDatePicker
                    label="2. تاريخ الإيفاد"
                    required
                    showQuickSelect={false}
                    value={dispDateIso}
                    onChange={(iso) => {
                      setDispDateIso(iso);
                      if (dispErrors.length > 0) setDispErrors([]);
                    }}
                    baghdadToday={baghdadToday}
                    dateInputId="dispatch-date-input"
                  />
                </div>

                <div className="sm:col-span-5" ref={dispDurationComboRef}>
                  <label
                    htmlFor="dispatch-duration"
                    className="mb-1.5 block text-[15px] font-bold text-rock"
                  >
                    3. عدد أيام الإيفاد (1 – 100){' '}
                    <span className="text-danger-ink">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="dispatch-duration"
                      name="dispatch_duration_days_field"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-lpignore="true"
                      role="combobox"
                      aria-autocomplete="none"
                      aria-expanded={dispDurationMenuOpen}
                      aria-controls="dispatch-duration-listbox"
                      aria-invalid={!dispDurationValidation.valid}
                      value={dispDurationInput}
                      onClick={() => setDispDurationMenuOpen(true)}
                      onChange={(e) => {
                        setDispDurationInput(e.target.value);
                        if (dispDurationMenuOpen) setDispDurationMenuOpen(false);
                        if (dispErrors.length > 0) setDispErrors([]);
                      }}
                      placeholder="1 – 100"
                      className={`h-12 w-full rounded-xl border bg-surface pr-4 pl-12 text-[16.5px] font-bold text-ink focus:outline-none ${
                        dispDurationValidation.valid
                          ? 'border-line focus:border-accent'
                          : 'border-danger-ink focus:border-danger-ink'
                      }`}
                    />
                    <button
                      type="button"
                      aria-label="فتح قائمة عدد أيام الإيفاد من 1 إلى 100"
                      onClick={() => setDispDurationMenuOpen((prev) => !prev)}
                      className="icon-btn-tactile absolute top-1/2 left-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg"
                    >
                      <ChevronDown
                        className={`h-5 w-5 transition-transform duration-150 ${
                          dispDurationMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {dispDurationMenuOpen && (
                      <div
                        id="dispatch-duration-listbox"
                        role="listbox"
                        aria-label="قائمة أيام الإيفاد من 1 إلى 100"
                        className="absolute right-0 left-0 z-30 mt-1.5 max-h-64 min-w-[260px] overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-xl sm:left-0 sm:right-auto sm:w-[360px]"
                      >
                        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                          {DISPATCH_DURATION_OPTIONS.map((dayNum) => {
                            const active =
                              dispDurationValidation.valid &&
                              dispDurationValidation.days === dayNum;
                            return (
                              <button
                                key={dayNum}
                                type="button"
                                role="option"
                                aria-selected={active}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setDispDurationInput(String(dayNum));
                                  setDispDurationMenuOpen(false);
                                  if (dispErrors.length > 0) setDispErrors([]);
                                }}
                                className={`rounded-lg py-2 text-center font-mono text-[14.5px] font-bold transition-colors ${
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
                  {!dispDurationValidation.valid && (
                    <p
                      role="alert"
                      data-testid="dispatch-duration-error"
                      className="mt-1 text-[12.5px] font-bold text-danger-ink"
                    >
                      {dispDurationValidation.error}
                    </p>
                  )}
                </div>
              </div>

              {/* Live Return Date Calculation Box for User Review */}
              {dispDatePreview && (
                <div
                  id="dispatch-return-review"
                  className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-[13.5px] leading-relaxed"
                >
                  <div className="font-bold text-rock">
                    {dispDatePreview.sameDayReturn ? (
                      <>
                        العودة في اليوم نفسه: يوم ({dispDatePreview.departure.weekdayName}) الموافق (
                        {dispDatePreview.departure.dateFormatted})
                      </>
                    ) : (
                      <>
                        تاريخ العودة المحسوب تلقائياً: يوم ({dispDatePreview.returnDate.weekdayName}
                        ) الموافق ({dispDatePreview.returnDate.dateFormatted})
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 text-ink-muted">
                    العبارة المعتمدة: «{dispDatePreview.requiredWording}»
                  </div>
                </div>
              )}

              {/* 4. الغرض من الإيفاد */}
              <div>
                <label
                  htmlFor="dispatch-purpose"
                  className="mb-1.5 block text-[15px] font-bold text-rock"
                >
                  4. الغرض من الإيفاد <span className="text-danger-ink">*</span>
                </label>
                <input
                  id="dispatch-purpose"
                  type="text"
                  value={dispPurpose}
                  onChange={(e) => {
                    setDispPurpose(e.target.value);
                    if (dispErrors.length > 0) setDispErrors([]);
                  }}
                  placeholder="مثال: إقامة محفل قرآني / متابعة شؤون الفرع..."
                  className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15.5px] font-semibold text-ink focus:border-accent focus:outline-none"
                />
              </div>

              {/* 5. المكلفون بالإيفاد */}
              <div className="space-y-3 rounded-xl border border-line bg-canvas/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[15px] font-bold text-rock">
                    5. المكلفون بالإيفاد <span className="text-danger-ink">*</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleAddDelegateRow}
                    className="btn-secondary flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[13.5px] font-bold"
                  >
                    <Plus className="h-4 w-4" />
                    <span>إضافة مكلف آخر</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {dispDelegates.map((del, idx) => {
                    const isDragged = draggedDelegateIdx === idx;
                    const isDragTarget =
                      dragOverDelegateIdx === idx && draggedDelegateIdx !== null && draggedDelegateIdx !== idx;
                    return (
                      <div
                        key={del.id}
                        data-testid={`dispatch-delegate-row-${idx}`}
                        draggable={dispDelegates.length > 1}
                        onDragStart={(e) => {
                          const targetEl = e.target as HTMLElement | null;
                          if (
                            targetEl &&
                            (targetEl.tagName === 'INPUT' ||
                              targetEl.tagName === 'SELECT' ||
                              targetEl.closest('button'))
                          ) {
                            e.preventDefault();
                            return;
                          }
                          setDraggedDelegateIdx(idx);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(idx));
                        }}
                        onDragOver={(e) => {
                          if (draggedDelegateIdx === null) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverDelegateIdx !== idx) {
                            setDragOverDelegateIdx(idx);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverDelegateIdx === idx) {
                            setDragOverDelegateIdx(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const rawFrom = e.dataTransfer.getData('text/plain');
                          const fromIdx =
                            draggedDelegateIdx !== null
                              ? draggedDelegateIdx
                              : Number.parseInt(rawFrom, 10);
                          if (Number.isInteger(fromIdx)) {
                            handleReorderDelegates(fromIdx, idx);
                          }
                          setDraggedDelegateIdx(null);
                          setDragOverDelegateIdx(null);
                        }}
                        onDragEnd={() => {
                          setDraggedDelegateIdx(null);
                          setDragOverDelegateIdx(null);
                        }}
                        className={`flex flex-col gap-2 rounded-xl border p-2.5 transition-all sm:flex-row sm:items-center ${
                          isDragTarget
                            ? 'border-accent bg-accent-soft/60 ring-2 ring-accent/35'
                            : 'border-line bg-surface'
                        } ${isDragged ? 'opacity-50' : ''}`}
                      >
                        {/* Sequence badge + Up/Down reorder arrows + drag grip + role */}
                        <div className="flex shrink-0 items-center gap-1.5 sm:w-[196px]">
                          {dispDelegates.length > 1 && (
                            <span
                              title="اسحب لإعادة الترتيب"
                              className="cursor-grab text-ink-muted/70 hover:text-accent active:cursor-grabbing"
                            >
                              <GripVertical className="h-4 w-4" />
                            </span>
                          )}

                          <span
                            data-testid={`dispatch-delegate-seq-${idx}`}
                            className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft font-mono text-[13.5px] font-bold text-accent"
                          >
                            {idx + 1}
                          </span>

                          <div className="flex flex-col gap-0.5">
                            <button
                              type="button"
                              data-testid={`dispatch-delegate-up-${idx}`}
                              disabled={idx === 0}
                              onClick={() => handleMoveDelegate(idx, -1)}
                              title="تقديم للأعلى"
                              aria-label={`تقديم المكلف رقم ${idx + 1} للأعلى`}
                              className="flex h-4 w-5 items-center justify-center rounded border border-line bg-canvas text-rock transition-colors hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <ChevronUp className="h-3 w-3" strokeWidth={2.6} />
                            </button>
                            <button
                              type="button"
                              data-testid={`dispatch-delegate-down-${idx}`}
                              disabled={idx === dispDelegates.length - 1}
                              onClick={() => handleMoveDelegate(idx, 1)}
                              title="تأخير للأسفل"
                              aria-label={`تأخير المكلف رقم ${idx + 1} للأسفل`}
                              className="flex h-4 w-5 items-center justify-center rounded border border-line bg-canvas text-rock transition-colors hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <ChevronDown className="h-3 w-3" strokeWidth={2.6} />
                            </button>
                          </div>

                          <select
                            aria-label={`صفة المكلف رقم ${idx + 1}`}
                            value={del.role}
                            onChange={(e) =>
                              handleUpdateDelegateRole(
                                del.id,
                                e.target.value as DispatchDelegateRole,
                              )
                            }
                            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-2.5 text-[14px] font-bold text-ink focus:border-accent focus:outline-none"
                          >
                            {DISPATCH_DELEGATE_ROLES.map((roleOpt) => (
                              <option key={roleOpt} value={roleOpt}>
                                {roleOpt}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Staff search / compact single-line horizontal selected card */}
                        <div className="min-w-0 flex-1">
                          <StaffSearchInput
                            staffEntries={staffEntries}
                            mode="single"
                            inputId={`dispatch-delegate-staff-${idx}`}
                            ariaLabel={`اختيار المنتسب رقم ${idx + 1}`}
                            placeholder="ابحث بالاسم أو الرقم الوظيفي..."
                            value={del.staff}
                            compactSelectedCard
                            hideClearSelectionButton
                            onChangeSingle={(picked) =>
                              handleUpdateDelegateStaff(del.id, picked)
                            }
                          />
                        </div>

                        {/* Circular delete row button (X) on the left */}
                        <div className="flex shrink-0 justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveDelegateRow(del.id)}
                            disabled={dispDelegates.length <= 1}
                            title="حذف هذا الصف"
                            aria-label={`حذف المكلف رقم ${idx + 1}`}
                            className="btn-secondary flex h-9 w-9 items-center justify-center rounded-full text-danger-ink disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 6. بيانات العجلة (حقل رقم العجلة وحقل نوعها متاحان دائماً) */}
              <div
                id="dispatch-vehicle-section"
                className="space-y-3 rounded-xl border border-accent/35 bg-accent-soft/45 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[15px] font-bold text-rock">
                    <Truck className="h-4 w-4 text-accent" />
                    <span>
                      6. بيانات العجلة{' '}
                      <span className="text-[12.5px] font-medium text-ink-muted">
                        {hasDriverDelegate ? '(مطلوبة للسائق)' : '(اختيارية — عند استخدام عجلة)'}
                      </span>
                    </span>
                  </span>
                  {onOpenVehiclesManager && (
                    <button
                      type="button"
                      onClick={onOpenVehiclesManager}
                      className="text-[12.5px] font-bold text-accent underline-offset-2 hover:underline"
                    >
                      إدارة عجلات القسم
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="relative" ref={vehicleComboRef}>
                    <label
                      htmlFor="dispatch-vehicle-plate"
                      className="mb-1.5 block text-[14px] font-bold text-rock"
                    >
                      رقم العجلة {hasDriverDelegate && <span className="text-danger-ink">*</span>}
                    </label>
                    <div className="relative">
                      <input
                        id="dispatch-vehicle-plate"
                        name="dispatch_vehicle_plate_field"
                        type="text"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        role="combobox"
                        aria-expanded={
                          dispVehicleDropdownOpen ||
                          (plateFocused && plateTrimmed.length > 0 && !matchedRegisteredVehicle)
                        }
                        aria-controls="dispatch-vehicle-listbox"
                        value={dispVehiclePlate}
                        onClick={() => {
                          setDispVehicleDropdownOpen(true);
                          setDispVehicleTypeDropdownOpen(false);
                          setPlateFocused(true);
                        }}
                        onFocus={() => setPlateFocused(true)}
                        onChange={(e) => {
                          handleVehiclePlateChange(e.target.value);
                          setPlateFocused(true);
                          setDispVehicleDropdownOpen(false);
                          setDispVehicleTypeDropdownOpen(false);
                        }}
                        onKeyDown={(e) => {
                          const isListVisible =
                            dispVehicleDropdownOpen ||
                            (plateFocused && plateTrimmed.length > 0 && !matchedRegisteredVehicle);
                          if (!isListVisible || visiblePlateOptions.length === 0) {
                            if (e.key === 'Escape') {
                              setDispVehicleDropdownOpen(false);
                              setPlateFocused(false);
                            } else if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setDispVehicleDropdownOpen(true);
                              setPlateFocused(true);
                            }
                            return;
                          }
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setVehiclePlateActiveIdx((prev) => (prev + 1) % visiblePlateOptions.length);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setVehiclePlateActiveIdx(
                              (prev) => (prev - 1 + visiblePlateOptions.length) % visiblePlateOptions.length,
                            );
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            const picked = visiblePlateOptions[vehiclePlateActiveIdx];
                            if (picked) handleSelectRegisteredVehicle(picked);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setDispVehicleDropdownOpen(false);
                            setPlateFocused(false);
                          }
                        }}
                        placeholder="اكتب الرقم أو اختر من القائمة..."
                        className="h-11 w-full rounded-xl border border-line bg-surface pr-3.5 pl-11 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="عرض قائمة عجلات القسم"
                        data-testid="dispatch-vehicle-dropdown-btn"
                        onClick={() => {
                          setDispVehicleDropdownOpen((prev) => !prev);
                          setDispVehicleTypeDropdownOpen(false);
                          setPlateFocused(false);
                        }}
                        className="icon-btn-tactile absolute top-1/2 left-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
                      >
                        <ChevronDown
                          className={`h-4 w-4 transition-transform duration-150 ${
                            dispVehicleDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {(dispVehicleDropdownOpen ||
                      (plateFocused &&
                        plateTrimmed.length > 0 &&
                        !matchedRegisteredVehicle)) && (
                      <div
                        id="dispatch-vehicle-listbox"
                        role="listbox"
                        aria-label="قائمة عجلات القسم"
                        className="absolute right-0 left-0 z-30 mt-1 max-h-60 overflow-auto rounded-xl border border-line bg-surface p-1 shadow-xl"
                      >
                        {visiblePlateOptions.length === 0 ? (
                          <div className="px-3.5 py-2.5 text-center text-[13.5px] font-semibold text-ink-muted">
                            {plateTrimmed
                              ? 'لا توجد عجلة مطابقة لعبارة البحث'
                              : 'لا توجد عجلات مسجلة'}
                          </div>
                        ) : (
                          visiblePlateOptions.map((veh, vIdx) => {
                            const isSelected =
                              matchedRegisteredVehicle?.id === veh.id;
                            const isHighlighted = vIdx === vehiclePlateActiveIdx;
                            return (
                              <button
                                key={veh.id}
                                ref={(el) => {
                                  vehiclePlateOptionRefs.current[vIdx] = el;
                                }}
                                type="button"
                                role="option"
                                aria-selected={isSelected || isHighlighted}
                                onMouseEnter={() => setVehiclePlateActiveIdx(vIdx)}
                                onMouseDown={(ev) => {
                                  ev.preventDefault();
                                  handleSelectRegisteredVehicle(veh);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-right text-[14px] transition-colors ${
                                  isSelected
                                    ? 'bg-accent text-on-primary font-bold'
                                    : isHighlighted
                                      ? 'bg-accent-soft text-rock font-semibold'
                                      : 'hover:bg-accent-soft'
                                }`}
                              >
                                <span
                                  className={`font-mono font-bold ${
                                    isSelected ? 'text-on-primary' : 'text-rock'
                                  }`}
                                >
                                  {veh.plateNumber}
                                </span>
                                <span
                                  className={`whitespace-normal break-words ${
                                    isSelected ? 'text-on-primary/90' : 'text-ink-muted'
                                  }`}
                                >
                                  {veh.vehicleType}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>

                  <div className="relative" ref={vehicleTypeComboRef}>
                    <label
                      htmlFor="dispatch-vehicle-type"
                      className="mb-1.5 block text-[14px] font-bold text-rock"
                    >
                      نوع العجلة {hasDriverDelegate && <span className="text-danger-ink">*</span>}
                    </label>
                    <div className="relative">
                      <input
                        id="dispatch-vehicle-type"
                        name="dispatch_vehicle_type_field"
                        type="text"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        role="combobox"
                        aria-expanded={dispVehicleTypeDropdownOpen}
                        aria-controls="dispatch-vehicle-type-listbox"
                        value={dispVehicleType}
                        onClick={() => {
                          setDispVehicleTypeDropdownOpen(true);
                          setDispVehicleDropdownOpen(false);
                          setPlateFocused(false);
                        }}
                        onChange={(e) => {
                          setDispVehicleType(e.target.value);
                          setDispVehicleTypeDropdownOpen(!isUnregisteredPlate);
                          setDispVehicleDropdownOpen(false);
                          setPlateFocused(false);
                          if (dispErrors.length > 0) setDispErrors([]);
                        }}
                        onKeyDown={(e) => {
                          if (!dispVehicleTypeDropdownOpen || visibleTypeOptions.length === 0) {
                            if (e.key === 'Escape') {
                              setDispVehicleTypeDropdownOpen(false);
                            } else if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setDispVehicleTypeDropdownOpen(true);
                            }
                            return;
                          }
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setVehicleTypeActiveIdx((prev) => (prev + 1) % visibleTypeOptions.length);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setVehicleTypeActiveIdx(
                              (prev) => (prev - 1 + visibleTypeOptions.length) % visibleTypeOptions.length,
                            );
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            const picked = visibleTypeOptions[vehicleTypeActiveIdx];
                            if (picked) handleSelectRegisteredVehicle(picked);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setDispVehicleTypeDropdownOpen(false);
                          }
                        }}
                        placeholder={
                          isUnregisteredPlate
                            ? 'أدخل نوع العجلة يدوياً لهذا الإيفاد...'
                            : 'اكتب النوع أو اختر عجلة من القائمة...'
                        }
                        className="h-11 w-full rounded-xl border border-line bg-surface pr-3.5 pl-11 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="عرض قائمة أنواع وأرقام العجلات"
                        data-testid="dispatch-vehicle-type-dropdown-btn"
                        onClick={() => {
                          setDispVehicleTypeDropdownOpen((prev) => !prev);
                          setDispVehicleDropdownOpen(false);
                          setPlateFocused(false);
                        }}
                        className="icon-btn-tactile absolute top-1/2 left-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg"
                      >
                        <ChevronDown
                          className={`h-4 w-4 transition-transform duration-150 ${
                            dispVehicleTypeDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {dispVehicleTypeDropdownOpen && (
                      <div
                        id="dispatch-vehicle-type-listbox"
                        role="listbox"
                        aria-label="قائمة العجلات بالنوع والرقم"
                        className="absolute right-0 left-0 z-30 mt-1 max-h-60 overflow-auto rounded-xl border border-line bg-surface p-1 shadow-xl"
                      >
                        {visibleTypeOptions.length === 0 ? (
                          <div className="px-3.5 py-2.5 text-center text-[13.5px] font-semibold text-ink-muted">
                            {dispVehicleType.trim()
                              ? 'لا توجد عجلة مطابقة لعبارة البحث'
                              : 'لا توجد عجلات مسجلة'}
                          </div>
                        ) : (
                          visibleTypeOptions.map((veh, vIdx) => {
                            const isSelected = matchedRegisteredVehicle?.id === veh.id;
                            const isHighlighted = vIdx === vehicleTypeActiveIdx;
                            return (
                              <button
                                key={veh.id}
                                ref={(el) => {
                                  vehicleTypeOptionRefs.current[vIdx] = el;
                                }}
                                type="button"
                                role="option"
                                aria-selected={isSelected || isHighlighted}
                                onMouseEnter={() => setVehicleTypeActiveIdx(vIdx)}
                                onMouseDown={(ev) => {
                                  ev.preventDefault();
                                  handleSelectRegisteredVehicle(veh);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-right text-[14px] transition-colors ${
                                  isSelected
                                    ? 'bg-accent text-on-primary font-bold'
                                    : isHighlighted
                                      ? 'bg-accent-soft text-rock font-semibold'
                                      : 'hover:bg-accent-soft'
                                }`}
                              >
                                <span
                                  className={`whitespace-normal break-words ${
                                    isSelected ? 'text-on-primary' : 'font-bold text-rock'
                                  }`}
                                >
                                  {veh.vehicleType}
                                </span>
                                <span
                                  className={`shrink-0 font-mono font-bold ${
                                    isSelected ? 'text-on-primary/90' : 'text-accent'
                                  }`}
                                >
                                  {veh.plateNumber}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {matchedRegisteredVehicle && (
                  <div
                    id="dispatch-vehicle-status"
                    className="flex items-center gap-2 rounded-lg border border-accent/35 bg-surface px-3 py-2 text-[13px] font-bold text-accent"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      تم التعرف على العجلة من سجل القسم: النوع ({matchedRegisteredVehicle.vehicleType})
                    </span>
                  </div>
                )}

                {isUnregisteredPlate && (
                  <div
                    id="dispatch-vehicle-status"
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-warn-line bg-warn-surface px-3 py-2 text-[13px] font-semibold text-warn-ink"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      رقم العجلة غير مسجل في قاعدة بيانات القسم — يمكنك إدخال نوع العجلة يدوياً لهذا الإيفاد فقط دون إضافتها إلى قاعدة البيانات.
                    </span>
                  </div>
                )}
              </div>

              {/* Live Full Preview BEFORE confirmation */}
              {liveDispatchResult.valid && (
                <div className="rounded-xl border border-line bg-canvas p-4">
                  <div className="mb-2 flex items-center gap-2 text-[14px] font-bold text-rock">
                    <Eye className="h-4 w-4 text-accent" />
                    <span>معاينة الكتاب قبل الإنشاء والاعتماد</span>
                  </div>
                  <div
                    id="dispatch-live-preview"
                    dir="rtl"
                    className="whitespace-pre-wrap text-[14.5px] leading-[1.85] text-ink"
                  >
                    {liveDispatchResult.letterText}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmDispatchLetter}
                  className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[17px] font-bold"
                >
                  <CheckCircle2 className="h-6 w-6" strokeWidth={2.2} />
                  <span>إنشاء كتاب الإيفاد</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearDispatch}
                  title="مسح حقول الإيفاد"
                  aria-label="مسح حقول الإيفاد"
                  className="clear-btn-3d flex h-12 items-center justify-center gap-2 px-5 text-[15.5px] font-bold"
                >
                  <Trash2 className="h-5 w-5" />
                  <span>مسح</span>
                </button>
              </div>
            </section>

            {/* الإيفادات Directly-Editable Output Rectangle */}
            <div className="flex flex-col gap-3">
              <section
                aria-label="نص كتاب الإيفاد"
                className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-1 flex-col overflow-hidden"
              >
                <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                  <div className="flex items-center gap-3.5">
                    <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                      <FileText className="h-6 w-6" strokeWidth={2.05} />
                    </span>
                    <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                      نص كتاب الإيفاد
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy('dispatch', dispOutputText)}
                    disabled={!dispOutputText.trim()}
                    title="نسخ كتاب الإيفاد"
                    aria-label="نسخ كتاب الإيفاد"
                    className="icon-btn-tactile flex h-12 items-center justify-center gap-2 rounded-xl px-3.5 text-[14.5px] font-bold disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {copiedTarget === 'dispatch' ? (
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

                <textarea
                  id="dispatch-output-area"
                  dir="rtl"
                  value={dispOutputText}
                  onChange={(e) => setDispOutputText(e.target.value)}
                  placeholder="أكمل بيانات الإيفاد، راجع تاريخ العودة والمعاينة ثم اضغط «إنشاء كتاب الإيفاد» ليظهر النص النهائي هنا جاهزاً للتعديل والنسخ..."
                  aria-label="نص كتاب الإيفاد النهائي"
                  className={`min-h-[300px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${MAIN_TEXT_METRICS}`}
                />
              </section>
              <div className="no-print">
                <ElectronicBookButton
                  variant="sectionFooter"
                  onGetCopyPayload={() => {
                    if (!dispOutputText.trim()) {
                      const msg =
                        'لا يوجد نص نهائي جاهز لكتاب الإيفاد حالياً. يرجى إكمال البيانات والضغط على «إنشاء كتاب الإيفاد» أولاً.';
                      setDispErrors([msg]);
                      return { ok: false, reason: msg };
                    }
                    setDispErrors([]);
                    return { ok: true, text: dispOutputText };
                  }}
                />
              </div>
            </div>
          </div>
          )}
        </div>
      ) : workspaceTask === 'mobashara' ? (
        <div className="flex w-full flex-col gap-6">
          {/* Sub-mode selector: 1. المباشرة (right) | 2. الانفكاك (left) */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="خيارات المباشرة والانفكاك"
              className="flex items-center gap-2 rounded-xl border border-line bg-surface p-1 shadow-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobSubMode === 'mobashara'}
                onClick={() => setMobSubMode('mobashara')}
                className={`flex h-10 items-center gap-2 rounded-lg px-5 text-[15px] font-bold transition-all ${
                  mobSubMode === 'mobashara'
                    ? 'bg-accent text-on-primary shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <UserCheck className="h-4 w-4" />
                <span>المباشرة</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mobSubMode === 'infikak'}
                onClick={() => setMobSubMode('infikak')}
                className={`flex h-10 items-center gap-2 rounded-lg px-5 text-[15px] font-bold transition-all ${
                  mobSubMode === 'infikak'
                    ? 'bg-accent text-on-primary shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <UserMinus className="h-4 w-4" />
                <span>الانفكاك</span>
              </button>
            </div>
          </div>

          {mobSubMode === 'mobashara' ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
              {/* المباشرات Clean Input Card */}
              <section className="card-surface space-y-5 p-5 sm:p-7">
                <div className="flex items-center gap-3 border-b border-line pb-3.5">
                  <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                    <UserCheck className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <h2 className="text-[20px] font-bold text-rock">بيانات المباشرة</h2>
                </div>

                {mobError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[14.5px] font-bold text-danger-ink"
                  >
                    {mobError}
                  </div>
                )}

                {mobWarning && (
                  <div className="flex items-center gap-2 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[14px] font-semibold text-warn-ink">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{mobWarning}</span>
                  </div>
                )}

                {/* Row 1: رقم الكتاب وجنبه تاريخ الكتاب */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="mobashara-letter-number"
                      className="mb-1.5 block text-[15px] font-bold text-rock"
                    >
                      رقم الكتاب <span className="text-danger-ink">*</span>
                    </label>
                    <input
                      id="mobashara-letter-number"
                      type="text"
                      value={mobLetterNumber}
                      onChange={(e) => {
                        setMobLetterNumber(e.target.value);
                        if (mobError) setMobError('');
                      }}
                      placeholder="مثال: 1234"
                      className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-semibold text-ink focus:border-accent focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-7">
                    <ClearDatePicker
                      label="تاريخ الكتاب"
                      required
                      showQuickSelect={false}
                      value={mobLetterDate}
                      onChange={(iso) => {
                        setMobLetterDate(iso);
                        if (mobError) setMobError('');
                      }}
                      baghdadToday={baghdadToday}
                      dateInputId="mobashara-letter-date"
                    />
                  </div>
                </div>

                {/* Row 2: تحته مستطيل اسم المنتسب */}
                <div>
                  <label
                    htmlFor="mobashara-staff-search"
                    className="mb-1.5 block text-[15px] font-bold text-rock"
                  >
                    اسم المنتسب <span className="text-danger-ink">*</span>
                  </label>
                  <StaffSearchInput
                    staffEntries={staffEntries}
                    mode="single"
                    inputId="mobashara-staff-search"
                    ariaLabel="البحث الفوري عن اسم المنتسب لكتاب المباشرة"
                    placeholder="ابدأ بكتابة اسم المنتسب أو رقمه الوظيفي..."
                    value={mobStaff}
                    onChangeSingle={(picked) => {
                      setMobStaff(picked);
                      if (mobError) setMobError('');
                    }}
                  />
                </div>

                {/* Row 3: تحته تاريخ المباشرة وجنبه وقت المباشرة */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-7">
                    <ClearDatePicker
                      label="تاريخ المباشرة"
                      required
                      showQuickSelect={false}
                      value={mobResumptionDate}
                      onChange={(iso) => {
                        setMobResumptionDate(iso);
                        if (mobError) setMobError('');
                      }}
                      baghdadToday={baghdadToday}
                      dateInputId="mobashara-resumption-date"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label
                      htmlFor="mobashara-time"
                      className="mb-1.5 block text-[15px] font-bold text-rock"
                    >
                      وقت المباشرة <span className="text-danger-ink">*</span>
                    </label>
                    <select
                      id="mobashara-time"
                      value={mobResumptionTime}
                      onChange={(e) =>
                        setMobResumptionTime(e.target.value === 'ب.ظ' ? 'ب.ظ' : 'ق.ظ')
                      }
                      className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-bold text-ink focus:border-accent focus:outline-none"
                    >
                      <option value="ق.ظ">ق.ظ</option>
                      <option value="ب.ظ">ب.ظ</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleGenerateMobashara}
                    className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[17px] font-bold"
                  >
                    <CheckCircle2 className="h-6 w-6" strokeWidth={2.2} />
                    <span>إنشاء كتاب المباشرة</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearMobashara}
                    title="مسح حقول المباشرة"
                    aria-label="مسح حقول المباشرة"
                    className="clear-btn-3d flex h-12 items-center justify-center gap-2 px-5 text-[15.5px] font-bold"
                  >
                    <Trash2 className="h-5 w-5" />
                    <span>مسح</span>
                  </button>
                </div>
              </section>

              {/* المباشرات Directly-Editable Output Rectangle */}
              <div className="flex flex-col gap-3">
                <section
                  aria-label="نص كتاب المباشرة"
                  className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-1 flex-col overflow-hidden"
                >
                  <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                    <div className="flex items-center gap-3.5">
                      <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                        <FileText className="h-6 w-6" strokeWidth={2.05} />
                      </span>
                      <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                        نص كتاب المباشرة
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopy('mobashara', mobOutputText)}
                      disabled={!mobOutputText.trim()}
                      title="نسخ كتاب المباشرة"
                      aria-label="نسخ كتاب المباشرة"
                      className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      {copiedTarget === 'mobashara' ? (
                        <Check className="h-6 w-6 text-accent" strokeWidth={2.4} />
                      ) : (
                        <Copy className="h-6 w-6" strokeWidth={1.95} />
                      )}
                    </button>
                  </div>

                  <textarea
                    id="mobashara-output-area"
                    dir="rtl"
                    value={mobOutputText}
                    onChange={(e) => setMobOutputText(e.target.value)}
                    placeholder="أكمل البيانات ثم اضغط «إنشاء كتاب المباشرة» ليظهر النص النهائي هنا جاهزاً للتعديل والنسخ..."
                    aria-label="نص كتاب المباشرة النهائي"
                    className={`min-h-[300px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${MAIN_TEXT_METRICS}`}
                  />
                </section>
                <div className="no-print">
                  <ElectronicBookButton
                    variant="sectionFooter"
                    onGetCopyPayload={() => {
                      if (!mobOutputText.trim()) {
                        const msg =
                          'لا يوجد نص نهائي جاهز لكتاب المباشرة حالياً. يرجى إكمال البيانات والضغط على «إنشاء كتاب المباشرة» أولاً.';
                        setMobError(msg);
                        return { ok: false, reason: msg };
                      }
                      setMobError('');
                      return { ok: true, text: mobOutputText };
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
              {/* الانفكاك Clean Input Card */}
              <section className="card-surface space-y-5 p-5 sm:p-7">
                <div className="flex items-center gap-3 border-b border-line pb-3.5">
                  <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                    <UserMinus className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <h2 className="text-[20px] font-bold text-rock">بيانات الانفكاك</h2>
                </div>

                {infError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[14.5px] font-bold text-danger-ink"
                  >
                    {infError}
                  </div>
                )}

                {infWarning && (
                  <div className="flex items-center gap-2 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[14px] font-semibold text-warn-ink">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{infWarning}</span>
                  </div>
                )}

                {/* Row 1: رقم الكتاب وجنبه تاريخ الكتاب */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="infikak-letter-number"
                      className="mb-1.5 block text-[15px] font-bold text-rock"
                    >
                      رقم الكتاب <span className="text-danger-ink">*</span>
                    </label>
                    <input
                      id="infikak-letter-number"
                      type="text"
                      value={infLetterNumber}
                      onChange={(e) => {
                        setInfLetterNumber(e.target.value);
                        if (infError) setInfError('');
                      }}
                      placeholder="مثال: 1234"
                      className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-semibold text-ink focus:border-accent focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-7">
                    <ClearDatePicker
                      label="تاريخ الكتاب"
                      required
                      showQuickSelect={false}
                      value={infLetterDate}
                      onChange={(iso) => {
                        setInfLetterDate(iso);
                        if (infError) setInfError('');
                      }}
                      baghdadToday={baghdadToday}
                      dateInputId="infikak-letter-date"
                    />
                  </div>
                </div>

                {/* Row 2: مستطيل اسم المنتسب */}
                <div>
                  <label
                    htmlFor="infikak-staff-search"
                    className="mb-1.5 block text-[15px] font-bold text-rock"
                  >
                    اسم المنتسب <span className="text-danger-ink">*</span>
                  </label>
                  <StaffSearchInput
                    staffEntries={staffEntries}
                    mode="single"
                    inputId="infikak-staff-search"
                    ariaLabel="البحث الفوري عن اسم المنتسب لكتاب الانفكاك"
                    placeholder="ابدأ بكتابة اسم المنتسب أو رقمه الوظيفي..."
                    value={infStaff}
                    onChangeSingle={(picked) => {
                      setInfStaff(picked);
                      if (infError) setInfError('');
                    }}
                  />
                </div>

                {/* Row 3: تاريخ الانفكاك وجنبه وقت الانفكاك */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-7">
                    <ClearDatePicker
                      label="تاريخ الانفكاك"
                      required
                      showQuickSelect={false}
                      value={infDate}
                      onChange={(iso) => {
                        setInfDate(iso);
                        if (infError) setInfError('');
                      }}
                      baghdadToday={baghdadToday}
                      dateInputId="infikak-date"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label
                      htmlFor="infikak-time"
                      className="mb-1.5 block text-[15px] font-bold text-rock"
                    >
                      وقت الانفكاك <span className="text-danger-ink">*</span>
                    </label>
                    <select
                      id="infikak-time"
                      value={infTime}
                      onChange={(e) =>
                        setInfTime(e.target.value === 'ق.ظ' ? 'ق.ظ' : 'ب.ظ')
                      }
                      className="h-12 w-full rounded-xl border border-line bg-surface px-4 text-[16px] font-bold text-ink focus:border-accent focus:outline-none"
                    >
                      <option value="ب.ظ">ب.ظ</option>
                      <option value="ق.ظ">ق.ظ</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleGenerateInfikak}
                    className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[17px] font-bold"
                  >
                    <CheckCircle2 className="h-6 w-6" strokeWidth={2.2} />
                    <span>إنشاء كتاب الانفكاك</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClearInfikak}
                    title="مسح حقول الانفكاك"
                    aria-label="مسح حقول الانفكاك"
                    className="clear-btn-3d flex h-12 items-center justify-center gap-2 px-5 text-[15.5px] font-bold"
                  >
                    <Trash2 className="h-5 w-5" />
                    <span>مسح</span>
                  </button>
                </div>
              </section>

              {/* الانفكاك Directly-Editable Output Rectangle */}
              <div className="flex flex-col gap-3">
                <section
                  aria-label="نص كتاب الانفكاك"
                  className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-1 flex-col overflow-hidden"
                >
                  <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                    <div className="flex items-center gap-3.5">
                      <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                        <FileText className="h-6 w-6" strokeWidth={2.05} />
                      </span>
                      <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                        نص كتاب الانفكاك
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCopy('infikak', infOutputText)}
                      disabled={!infOutputText.trim()}
                      title="نسخ كتاب الانفكاك"
                      aria-label="نسخ كتاب الانفكاك"
                      className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      {copiedTarget === 'infikak' ? (
                        <Check className="h-6 w-6 text-accent" strokeWidth={2.4} />
                      ) : (
                        <Copy className="h-6 w-6" strokeWidth={1.95} />
                      )}
                    </button>
                  </div>

                  <textarea
                    id="infikak-output-area"
                    dir="rtl"
                    value={infOutputText}
                    onChange={(e) => setInfOutputText(e.target.value)}
                    placeholder="أكمل البيانات ثم اضغط «إنشاء كتاب الانفكاك» ليظهر النص النهائي هنا جاهزاً للتعديل والنسخ..."
                    aria-label="نص كتاب الانفكاك النهائي"
                    className={`min-h-[300px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${MAIN_TEXT_METRICS}`}
                  />
                </section>
                <div className="no-print">
                  <ElectronicBookButton
                    variant="sectionFooter"
                    onGetCopyPayload={() => {
                      if (!infOutputText.trim()) {
                        const msg =
                          'لا يوجد نص نهائي جاهز لكتاب الانفكاك حالياً. يرجى إكمال البيانات والضغط على «إنشاء كتاب الانفكاك» أولاً.';
                        setInfError(msg);
                        return { ok: false, reason: msg };
                      }
                      setInfError('');
                      return { ok: true, text: infOutputText };
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      ) : workspaceTask === 'daily_position' ? (
        <div className="flex w-full flex-col gap-6">
          {/* Clear Date selector & Generate button */}
          <section className="card-surface p-5 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="flex-1">
                <ClearDatePicker
                  label="اختر التاريخ (توقيت بغداد)"
                  value={selectedPositionIso}
                  onChange={setSelectedPositionIso}
                  baghdadToday={baghdadToday}
                  selectId="daily-position-date-select"
                  dateInputId="daily-position-custom-date"
                />
              </div>

              <button
                type="button"
                onClick={handleGenerateDailyPosition}
                className="btn-execute-3d flex h-12 shrink-0 items-center justify-center gap-2.5 px-7 text-[17px] font-bold"
              >
                <ClipboardCheck className="h-6 w-6" strokeWidth={2.2} />
                <span>إنشاء الموقف</span>
              </button>
            </div>
          </section>

          {/* Two Independent Directly-Editable Rectangles (Never Merged) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-8">
            {/* 1. موقف السادة المسؤولين */}
            <section
              aria-label="موقف السادة المسؤولين"
              className="rect-surface-3d rect-frame-original flex min-h-[270px] flex-col overflow-hidden"
            >
              <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                    <ClipboardCheck className="h-6 w-6" strokeWidth={2} />
                  </span>
                  <h2 className="text-[20px] font-bold text-rock sm:text-[22px]">
                    1. موقف السادة المسؤولين
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy('posManagers', managersPositionText)}
                  disabled={!managersPositionText.trim()}
                  title="نسخ موقف السادة المسؤولين"
                  aria-label="نسخ موقف السادة المسؤولين"
                  className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {copiedTarget === 'posManagers' ? (
                    <Check className="h-6 w-6 text-accent" strokeWidth={2.4} />
                  ) : (
                    <Copy className="h-6 w-6" strokeWidth={1.95} />
                  )}
                </button>
              </div>

              <textarea
                id="managers-position-area"
                dir="rtl"
                value={managersPositionText}
                onChange={(e) => setManagersPositionText(e.target.value)}
                placeholder="اضغط «إنشاء الموقف» لتوليد نص موقف السادة المسؤولين..."
                aria-label="نص موقف السادة المسؤولين"
                className={`min-h-[190px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${MAIN_TEXT_METRICS}`}
              />
            </section>

            {/* 2. موقف المنتسبين */}
            <section
              aria-label="موقف المنتسبين"
              className="rect-surface-3d rect-frame-corrected flex min-h-[270px] flex-col overflow-hidden"
            >
              <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-warn-surface px-6 py-4 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <span className="icon-badge-ac2 flex h-11 w-11 items-center justify-center rounded-xl">
                    <Users className="h-6 w-6" strokeWidth={2} />
                  </span>
                  <h2 className="text-[20px] font-bold text-bronze sm:text-[22px]">
                    2. موقف المنتسبين
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy('posStaff', staffPositionText)}
                  disabled={!staffPositionText.trim()}
                  title="نسخ موقف المنتسبين"
                  aria-label="نسخ موقف المنتسبين"
                  className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {copiedTarget === 'posStaff' ? (
                    <Check className="h-6 w-6 text-bronze" strokeWidth={2.4} />
                  ) : (
                    <Copy className="h-6 w-6" strokeWidth={1.95} />
                  )}
                </button>
              </div>

              <textarea
                id="staff-position-area"
                dir="rtl"
                value={staffPositionText}
                onChange={(e) => setStaffPositionText(e.target.value)}
                placeholder="اضغط «إنشاء الموقف» لتوليد نص موقف المنتسبين..."
                aria-label="نص موقف المنتسبين"
                className={`min-h-[190px] flex-1 resize-y bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none ${MAIN_TEXT_METRICS}`}
              />
            </section>
          </div>

          <div className="no-print grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-8">
            <div className="lg:col-start-2">
              <ElectronicBookButton
                variant="sectionFooter"
                onGetCopyPayload={() => {
                  const combined = [managersPositionText.trim(), staffPositionText.trim()]
                    .filter(Boolean)
                    .join('\n\n');
                  if (!combined) {
                    return {
                      ok: false,
                      reason:
                        'لا يوجد نص موقف جاهز للنسخ حالياً. يرجى الضغط على «إنشاء الموقف» أولاً.',
                    };
                  }
                  return { ok: true, text: combined };
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="no-print rounded-2xl border-2 border-danger-ink/35 bg-danger-surface px-6 py-3.5 text-[16.5px] font-semibold leading-relaxed text-danger-ink"
            >
              {error}
            </div>
          )}

          {assistantWarnings.length > 0 && (
            <div
              role="status"
              className="no-print space-y-1.5 rounded-2xl border border-warn-line bg-warn-surface px-6 py-3.5 text-[15px] font-semibold text-warn-ink"
            >
              {assistantWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Main grid */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-x-8 lg:gap-y-5">
            {/* Right Rectangle: النص قبل التصحيح */}
            <section
              aria-label="النص قبل التصحيح"
              className="rect-surface-3d rect-frame-original flex min-h-[310px] flex-col overflow-hidden lg:col-start-1 lg:row-start-1 lg:min-h-[450px]"
            >
              <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-surface-muted/45 px-6 py-4 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                    <FileText className="h-6 w-6" strokeWidth={2} />
                  </span>
                  <h2 className="text-[22px] font-bold text-rock sm:text-[24px]">
                    النص قبل التصحيح
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy('original', originalText)}
                  disabled={!originalText.trim()}
                  title="نسخ"
                  aria-label="نسخ النص قبل التصحيح"
                  className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {copiedTarget === 'original' ? (
                    <Check className="h-6 w-6 text-accent" strokeWidth={2.4} />
                  ) : (
                    <Copy className="h-6 w-6" strokeWidth={1.95} />
                  )}
                </button>
              </div>

              <div className="relative grid flex-1">
                <div
                  aria-hidden="true"
                  className={`invisible min-h-[225px] lg:min-h-[355px] [grid-area:1/1] ${MAIN_TEXT_METRICS}`}
                >
                  {(originalText || ' ') + '\n'}
                </div>
                <textarea
                  id="original-text-area"
                  dir="rtl"
                  value={originalText}
                  onChange={(e) => onOriginalChange(e.target.value)}
                  onKeyDown={handleOriginalKeyDown}
                  placeholder="اكتب أو الصق النص هنا..."
                  aria-label="النص قبل التصحيح"
                  className={`absolute inset-0 h-full resize-none overflow-y-auto bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none [grid-area:1/1] ${MAIN_TEXT_METRICS}`}
                />
              </div>
            </section>

            {/* Action pair directly beneath النص قبل التصحيح */}
            <div className="no-print flex items-center gap-4 lg:col-start-1 lg:row-start-2">
              <button
                type="button"
                onClick={handleExecute}
                disabled={loading || !originalText.trim()}
                aria-label="تنفيذ"
                className="btn-execute-3d group flex h-[60px] flex-1 items-center justify-center gap-3 px-8 text-[19px] font-bold disabled:cursor-not-allowed disabled:opacity-45 sm:text-[20px]"
              >
                {loading ? (
                  <Loader2 className="h-6 w-6 animate-spin" strokeWidth={2.3} />
                ) : (
                  <Send
                    className="h-6 w-6 rotate-180 transition-transform duration-150 group-hover:-translate-x-1"
                    strokeWidth={2.2}
                  />
                )}
                <span>
                  {loading
                    ? 'جارٍ التنفيذ...'
                    : processingMode === 'manual'
                      ? 'تجهيز برومبت النسخ اليدوي'
                      : 'تنفيذ'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleClear}
                title="حذف ومسح المستطيلات"
                aria-label="مسح المستطيلات الثلاثة"
                className={`clear-btn-3d group flex h-[60px] w-[60px] shrink-0 items-center justify-center sm:w-auto sm:gap-2.5 sm:px-6 ${
                  hasAnyContent ? 'text-ink' : 'text-ink-muted'
                }`}
              >
                <Trash2
                  className="h-6 w-6 transition-transform duration-150 group-hover:scale-110 group-hover:-rotate-6"
                  strokeWidth={2}
                />
                <span className="hidden text-[18px] font-bold sm:inline">مسح</span>
              </button>
            </div>

            {/* Left Rectangle: النص المصحح */}
            <section
              aria-label="النص المصحح"
              className="rect-surface-3d rect-frame-corrected flex min-h-[310px] flex-col overflow-hidden lg:col-start-2 lg:row-start-1 lg:min-h-[450px]"
            >
              <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                    <CheckCircle2 className="h-6 w-6" strokeWidth={2.05} />
                  </span>
                  <h2 className="text-[22px] font-bold text-rock sm:text-[24px]">
                    النص المصحح
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  {authHeaders && (
                    <button
                      type="button"
                      onClick={() => void handleApproveForLearning()}
                      disabled={!correctedText.trim() || learningSaveState === 'saving'}
                      title={
                        learningSaveState === 'saved'
                          ? 'تم اعتماد التعديل للتعلم'
                          : 'اعتماد هذا النص وتعديلاتك للتعلم المستمر'
                      }
                      aria-label="اعتماد للتعلم"
                      className={`flex h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                        learningSaveState === 'saved'
                          ? 'border-accent/40 bg-accent text-on-primary'
                          : learningSaveState === 'error'
                            ? 'border-danger-ink/40 bg-danger-surface text-danger-ink'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                      }`}
                    >
                      {learningSaveState === 'saved' ? (
                        <>
                          <Check className="h-4 w-4" strokeWidth={2.4} />
                          <span className="hidden sm:inline">تم الاعتماد</span>
                        </>
                      ) : (
                        <span>
                          {learningSaveState === 'saving'
                            ? 'جارٍ الحفظ...'
                            : learningSaveState === 'error'
                              ? 'تعذّر الحفظ'
                              : 'اعتماد للتعلم'}
                        </span>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopy('corrected', correctedText)}
                    disabled={!correctedText.trim()}
                    title="نسخ"
                    aria-label="نسخ النص المصحح"
                    className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    {copiedTarget === 'corrected' ? (
                      <Check className="h-6 w-6 text-accent" strokeWidth={2.4} />
                    ) : (
                      <Copy className="h-6 w-6" strokeWidth={1.95} />
                    )}
                  </button>
                </div>
              </div>

              <div className="relative grid flex-1">
                <div
                  aria-hidden="true"
                  className={`invisible min-h-[225px] lg:min-h-[355px] [grid-area:1/1] ${MAIN_TEXT_METRICS}`}
                >
                  {(correctedText || ' ') + '\n'}
                </div>
                <textarea
                  id="corrected-text-area"
                  dir="rtl"
                  value={correctedText}
                  onChange={(e) => onCorrectedChange(e.target.value)}
                  placeholder="النص المصحح..."
                  aria-label="النص المصحح"
                  className={`absolute inset-0 h-full resize-none overflow-y-auto bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none [grid-area:1/1] ${MAIN_TEXT_METRICS}`}
                />
              </div>
            </section>

            {/* Electronic book action directly beneath النص المصحح */}
            <div className="no-print flex items-center lg:col-start-2 lg:row-start-2">
              <ElectronicBookButton
                variant="sectionFooter"
                className="h-[60px]"
                onGetCopyPayload={() => {
                  if (!correctedText.trim()) {
                    return {
                      ok: false,
                      reason:
                        'لا يوجد نص نهائي مصحح جاهز للنسخ حالياً. يرجى إدخال النص وتنفيذ التصحيح أو الصياغة أولاً.',
                    };
                  }
                  return { ok: true, text: correctedText };
                }}
              />
            </div>
          </div>

          {/* Optional manual mode helper panel */}
          {processingMode === 'manual' && manualPromptText && (
            <section className="card-surface space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[17px] font-bold text-rock">وضع النسخ اليدوي</h3>
                <button
                  type="button"
                  onClick={() => handleCopy('prompt', manualPromptText)}
                  className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14px] font-semibold"
                >
                  {copiedTarget === 'prompt' ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
                  <span>{copiedTarget === 'prompt' ? 'تم النسخ' : 'نسخ البرومبت'}</span>
                </button>
              </div>
              <textarea
                readOnly
                value={manualPromptText}
                rows={5}
                className="w-full rounded-xl border border-line bg-surface-muted/40 p-3.5 text-[14px] text-ink"
              />
              <textarea
                value={manualPasteText}
                onChange={(e) => setManualPasteText(e.target.value)}
                rows={4}
                placeholder="الصق الجواب هنا ثم اضغط تطبيق في المستطيلات..."
                className="w-full rounded-xl border border-line bg-surface p-3.5 text-[15px] text-ink"
              />
              <button
                type="button"
                onClick={handleApplyManualPaste}
                disabled={!manualPasteText.trim()}
                className="primary-action h-11 px-6 text-[15px] font-bold disabled:opacity-50"
              >
                تطبيق الجواب في المستطيلات
              </button>
            </section>
          )}

          {/* Row 2: Shorter full-width summary rectangle */}
          <section
            aria-label="المختصر"
            className="rect-surface-3d rect-frame-summary flex min-h-[145px] w-full flex-col overflow-hidden sm:min-h-[165px]"
          >
            <div className="no-print flex items-center justify-between gap-3 border-b border-line bg-warn-surface px-6 py-4 sm:px-8">
              <div className="flex items-center gap-3.5">
                <span className="icon-badge-ac2 flex h-11 w-11 items-center justify-center rounded-xl">
                  <AlignRight className="h-6 w-6" strokeWidth={2.2} />
                </span>
                <h2 className="text-[22px] font-bold text-bronze sm:text-[24px]">
                  المختصر
                </h2>
              </div>

              <button
                type="button"
                onClick={() => handleCopy('summary', summaryText)}
                disabled={!summaryText.trim()}
                title="نسخ"
                aria-label="نسخ المختصر"
                className="icon-btn-tactile flex h-12 w-12 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-30"
              >
                {copiedTarget === 'summary' ? (
                  <Check className="h-6 w-6 text-bronze" strokeWidth={2.4} />
                ) : (
                  <Copy className="h-6 w-6" strokeWidth={1.95} />
                )}
              </button>
            </div>

            <div className="relative grid flex-1">
              <div
                aria-hidden="true"
                className={`invisible min-h-[88px] sm:min-h-[100px] [grid-area:1/1] ${SUMMARY_TEXT_METRICS}`}
              >
                {(summaryText || ' ') + '\n'}
              </div>
              <textarea
                id="summary-text-area"
                dir="rtl"
                value={summaryText}
                onChange={(e) => onSummaryChange(e.target.value)}
                placeholder="المختصر..."
                aria-label="المختصر"
                className={`absolute inset-0 h-full resize-none overflow-y-auto bg-transparent text-ink placeholder:text-ink-muted/55 focus:outline-none [grid-area:1/1] ${SUMMARY_TEXT_METRICS}`}
              />
            </div>
          </section>
        </>
      )}

      {toastVisible && (
        <div
          role="status"
          aria-live="polite"
          className="no-print toast-fade-in primary-action pointer-events-none fixed bottom-7 left-1/2 z-50 flex items-center gap-2.5 px-5 py-3 text-[16px] font-bold"
        >
          <Check className="h-5 w-5" strokeWidth={2.5} />
          <span>تم النسخ</span>
        </div>
      )}
    </div>
  );
}
