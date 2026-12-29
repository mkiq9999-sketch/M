import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSearch,
  FileText,
  History,
  Loader2,
  PenLine,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { HistoryRecord } from '../types';
import { copyToClipboard } from '../lib/letterParser';
import { formatCalendarDate, getBaghdadNow, parseIsoCalendarDate } from '../lib/baghdadTime';
import {
  APPROVED_MARGIN_OWNER_LIST,
  APPROVED_MARGIN_OWNER_PRESETS,
  autoCorrectMarginOwnerText,
  buildOutgoingActionLetter,
  formatSingleMarginOwnerWithHonorific,
  type MarginOwnerOption,
  type MarginOwnerValue,
  type OutgoingAnalysisResult,
  type OutgoingExtractionMethod,
  type OutgoingFieldEvidence,
  type SingleRoleOption,
} from '../lib/outgoingActionParser';
import { ArabicCalendarModal } from './ArabicCalendarModal';
import { ElectronicBookButton } from './ElectronicBookButton';

const APPROVED_OWNERS_STORAGE_KEY = 'sadeed_outgoing_approved_owners_v1';

type ApprovedOwnersMap = Partial<Record<SingleRoleOption, string>>;

function loadApprovedOwners(): ApprovedOwnersMap {
  try {
    const raw = window.localStorage.getItem(APPROVED_OWNERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const obj = parsed as Record<string, unknown>;
    return {
      النائب: typeof obj['النائب'] === 'string' ? obj['النائب'].trim() : undefined,
      'الأمين العام':
        typeof obj['الأمين العام'] === 'string' ? obj['الأمين العام'].trim() : undefined,
      'المتولي الشرعي':
        typeof obj['المتولي الشرعي'] === 'string' ? obj['المتولي الشرعي'].trim() : undefined,
    };
  } catch {
    return {};
  }
}

const MAX_CLIENT_FILE_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXTENSIONS = /\.(pdf|docx|png|jpg|jpeg|webp|bmp|tif|tiff)$/i;
const ACCEPT_ATTR = '.pdf,.docx,image/png,image/jpeg,image/webp,image/bmp,image/tiff,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff';

interface OutgoingActionViewProps {
  authHeaders: (withJson?: boolean) => Record<string, string>;
  clockOffsetMs?: number;
  onRecordHistory?: (entry: Omit<HistoryRecord, 'id' | 'timestamp'>) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}

function getMethodLabel(method: OutgoingExtractionMethod): string {
  switch (method) {
    case 'pdf_text':
      return 'PDF نصي (استخراج مباشر)';
    case 'pdf_ocr':
      return 'PDF ممسوح ضوئياً (OCR محلي)';
    case 'image_ocr':
      return 'صورة (OCR محلي)';
    case 'docx_text':
      return 'ملف Word (استخراج مباشر)';
    case 'mixed':
      return 'PDF مختلط (نص مباشر + OCR محلي)';
  }
}

function toArabicDigitsStripped(value: string): string {
  return value
    .replace(/[٠-٩]/g, (ch) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
    .replace(/[۰-۹]/g, (ch) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)));
}

function tryConvertDisplayDateToIso(raw: string): string {
  const norm = toArabicDigitsStripped(raw.trim());
  const ymd = norm.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (ymd) {
    const iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    if (parseIsoCalendarDate(iso)) return iso;
  }
  const dmy = norm.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    if (parseIsoCalendarDate(iso)) return iso;
  }
  return '';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذّرت قراءة الملف المرفق.'));
    reader.readAsDataURL(file);
  });
}

function getFileKindBadge(file: File): string {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.docx')) return 'Word';
  return 'صورة';
}

function EvidenceLine({
  evidence,
  hasValue,
}: {
  evidence: OutgoingFieldEvidence | null;
  hasValue: boolean;
}) {
  if (!evidence) return null;

  const badgeText =
    evidence.confidence === 'high'
      ? 'مستخرج بوضوح'
      : evidence.confidence === 'medium'
        ? 'بحاجة إلى مراجعة'
        : evidence.confidence === 'low'
          ? 'غير مؤكد'
          : 'غير موجود في النص';

  const toneClass =
    evidence.confidence === 'high' && hasValue
      ? 'border-accent/35 bg-accent-soft/70 text-accent'
      : evidence.confidence === 'missing'
        ? 'border-warn-line bg-warn-surface text-warn-ink'
        : 'border-warn-line bg-warn-surface/80 text-warn-ink';

  return (
    <div className={`mt-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px] leading-snug ${toneClass}`}>
      <div className="flex flex-wrap items-center gap-2 font-bold">
        <span>{badgeText}</span>
        {evidence.pageNumber !== null && (
          <span className="font-semibold opacity-85">• صفحة {evidence.pageNumber}</span>
        )}
      </div>
      {evidence.sourceSnippet && (
        <p className="mt-0.5 break-words font-normal text-ink-muted">
          المقتطف: «{evidence.sourceSnippet}»
        </p>
      )}
      {evidence.note && <p className="mt-0.5 font-semibold">{evidence.note}</p>}
    </div>
  );
}

export function OutgoingActionView({
  authHeaders,
  clockOffsetMs = 0,
  onRecordHistory,
}: OutgoingActionViewProps) {
  const baghdadToday = useMemo(
    () => getBaghdadNow(new Date(Date.now() + clockOffsetMs)),
    [clockOffsetMs],
  );

  // Input mode switcher: auto local analysis from file vs manual entry
  const [inputMode, setInputMode] = useState<'upload' | 'manual'>('upload');

  // File attachment state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisResult, setAnalysisResult] = useState<OutgoingAnalysisResult | null>(null);

  // Editable extracted / manual fields
  const [bookNumber, setBookNumber] = useState('');
  const [bookDate, setBookDate] = useState('');
  const [marginOwner, setMarginOwner] = useState<MarginOwnerValue>('');
  const [marginOwnerDisplay, setMarginOwnerDisplay] = useState('');
  const [marginSubject, setMarginSubject] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  // Approved owners previously saved by user (if any)
  const [approvedOwners] = useState<ApprovedOwnersMap>(() => loadApprovedOwners());
  const [ownerMenuOpen, setOwnerMenuOpen] = useState(false);

  // Calendar modal & raw text panel
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [rawTextExpanded, setRawTextExpanded] = useState(false);

  // Preview editing & feedback
  const [customPreviewText, setCustomPreviewText] = useState('');
  const [isManuallyEdited, setIsManuallyEdited] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [savedHistory, setSavedHistory] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ownerComboRef = useRef<HTMLDivElement | null>(null);
  const ownerInputRef = useRef<HTMLInputElement | null>(null);
  const lastSavedTextRef = useRef<string>('');
  const copyTimerRef = useRef<number | null>(null);
  const copyRawTimerRef = useRef<number | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (ownerComboRef.current && !ownerComboRef.current.contains(target)) {
        setOwnerMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (copyRawTimerRef.current) window.clearTimeout(copyRawTimerRef.current);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const builtLetter = useMemo(
    () =>
      buildOutgoingActionLetter({
        bookNumber,
        bookDate,
        marginOwner,
        marginOwnerDisplay,
        marginSubject,
        additionalNotes,
      }),
    [bookNumber, bookDate, marginOwner, marginOwnerDisplay, marginSubject, additionalNotes],
  );

  const finalText = isManuallyEdited ? customPreviewText : builtLetter.letterText;
  const hasFinalText = finalText.trim().length > 0;

  function validateAndAttachFile(file: File | null) {
    setAnalysisError('');
    setActionNotice('');
    if (!file) return;

    const lower = file.name.toLowerCase();
    const validByExt = ALLOWED_EXTENSIONS.test(lower);
    const validByMime =
      file.type === 'application/pdf' ||
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      file.type.startsWith('image/');

    if (!validByExt && !validByMime) {
      setAnalysisError(
        'صيغة الملف غير مدعومة. الصيغ المقبولة: PDF وWord (.docx) والصور (PNG، JPG، WEBP، BMP، TIFF).',
      );
      return;
    }

    if (file.size === 0) {
      setAnalysisError('الملف المختار فارغ ولا يمكن تحليله.');
      return;
    }

    if (file.size > MAX_CLIENT_FILE_BYTES) {
      setAnalysisError('حجم الملف يتجاوز الحد الأقصى المسموح به (15 ميجابايت).');
      return;
    }

    setSelectedFile(file);
    setAnalysisResult(null);
    setRawTextExpanded(false);
    // Clear previous extracted fields so stale data from another document is never mixed in
    setBookNumber('');
    setBookDate('');
    setMarginOwner('');
    setMarginOwnerDisplay('');
    setMarginSubject('');
    setIsManuallyEdited(false);
    setCustomPreviewText('');
    lastSavedTextRef.current = '';
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    validateAndAttachFile(file);
    e.target.value = '';
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    validateAndAttachFile(file);
  }

  function handleRemoveFile() {
    setSelectedFile(null);
    setAnalysisResult(null);
    setAnalysisError('');
    setRawTextExpanded(false);
  }

  async function handleAnalyzeFile() {
    if (!selectedFile) {
      setAnalysisError('يرجى إرفاق كتاب رسمي (PDF أو Word أو صورة) قبل بدء التحليل.');
      return;
    }

    setAnalyzing(true);
    setAnalysisError('');
    setActionNotice('');

    try {
      const dataBase64 = await fileToBase64(selectedFile);
      const res = await fetch('/api/outgoing/analyze', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          fileName: selectedFile.name,
          mimeType: selectedFile.type || undefined,
          dataBase64,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        analysis?: Partial<OutgoingAnalysisResult>;
        error?: string;
      } & Partial<OutgoingAnalysisResult>;

      if (!res.ok) {
        setAnalysisError(
          payload.error || 'تعذّر تحليل الكتاب محلياً. يرجى التحقق من الملف أو المحاولة مرة أخرى.',
        );
        return;
      }

      const rawResult = payload.analysis ?? payload;
      const missingEvidence = { pageNumber: null, sourceSnippet: '', confidence: 'missing' as const };
      const result: OutgoingAnalysisResult = {
        fileName: rawResult.fileName || selectedFile.name,
        extractionMethod: rawResult.extractionMethod || 'pdf_text',
        pageCount: typeof rawResult.pageCount === 'number' ? rawResult.pageCount : 0,
        bookNumber: typeof rawResult.bookNumber === 'string' ? rawResult.bookNumber : '',
        bookDate: typeof rawResult.bookDate === 'string' ? rawResult.bookDate : '',
        marginOwner: rawResult.marginOwner || '',
        marginOwnerCustom:
          typeof rawResult.marginOwnerCustom === 'string' ? rawResult.marginOwnerCustom : '',
        marginOwnerFullName:
          typeof rawResult.marginOwnerFullName === 'string' ? rawResult.marginOwnerFullName : '',
        marginOwnerHonorific:
          typeof rawResult.marginOwnerHonorific === 'string' ? rawResult.marginOwnerHonorific : '',
        marginOwnerDisplay:
          typeof rawResult.marginOwnerDisplay === 'string' ? rawResult.marginOwnerDisplay : '',
        marginOwnerMutawalliName:
          typeof rawResult.marginOwnerMutawalliName === 'string'
            ? rawResult.marginOwnerMutawalliName
            : '',
        marginOwnerDeputyName:
          typeof rawResult.marginOwnerDeputyName === 'string'
            ? rawResult.marginOwnerDeputyName
            : '',
        marginSubject:
          typeof rawResult.marginSubject === 'string' ? rawResult.marginSubject : '',
        evidence: {
          bookNumber: rawResult.evidence?.bookNumber ?? missingEvidence,
          bookDate: rawResult.evidence?.bookDate ?? missingEvidence,
          marginOwner: rawResult.evidence?.marginOwner ?? missingEvidence,
          marginOwnerDisplay: rawResult.evidence?.marginOwnerDisplay ?? missingEvidence,
          marginSubject: rawResult.evidence?.marginSubject ?? missingEvidence,
        },
        warnings: Array.isArray(rawResult.warnings) ? rawResult.warnings : [],
        needsReviewFields: Array.isArray(rawResult.needsReviewFields)
          ? rawResult.needsReviewFields
          : [],
        rawText: typeof rawResult.rawText === 'string' ? rawResult.rawText : '',
        pages: Array.isArray(rawResult.pages) ? rawResult.pages : [],
        analysisDurationMs:
          typeof rawResult.analysisDurationMs === 'number' ? rawResult.analysisDurationMs : 0,
        localOnly: true,
        usedAi: false,
      };
      setAnalysisResult(result);

      // Auto-apply the approved official full titles + honorifics for all 5 standard roles
      let resolvedDisplay = result.marginOwnerDisplay;
      if (
        result.marginOwner === 'المتولي الشرعي' ||
        result.marginOwner === 'الأمين العام' ||
        result.marginOwner === 'النائب' ||
        result.marginOwner === 'المتولي والأمين' ||
        result.marginOwner === 'المتولي والنائب'
      ) {
        resolvedDisplay = APPROVED_MARGIN_OWNER_PRESETS[result.marginOwner];
      } else if (resolvedDisplay) {
        resolvedDisplay = autoCorrectMarginOwnerText(resolvedDisplay).display;
      }

      setBookNumber(result.bookNumber);
      setBookDate(result.bookDate);
      setMarginOwner(result.marginOwner);
      setMarginOwnerDisplay(resolvedDisplay);
      setMarginSubject(result.marginSubject);
      setIsManuallyEdited(false);
      setCustomPreviewText('');
      lastSavedTextRef.current = '';

      if (result.needsReviewFields.length > 0) {
        setActionNotice(
          'تم التحليل المحلي بنجاح. يرجى مراجعة الحقول غير المكتملة أو المؤشرة للمراجعة قبل النسخ والاعتماد.',
        );
      } else {
        setActionNotice('تم استخراج جميع البيانات المطلوبة محلياً بنجاح.');
      }
    } catch {
      setAnalysisError('تعذّر الاتصال بخادم التحليل المحلي. تأكد من أن التطبيق يعمل بشكل صحيح.');
    } finally {
      setAnalyzing(false);
    }
  }

  function recordOutgoingHistory(textToSave: string): boolean {
    const trimmed = textToSave.trim();
    if (!trimmed || !onRecordHistory) return false;
    if (lastSavedTextRef.current === trimmed) return false;

    const trimmedOwner = marginOwnerDisplay.trim();
    const fullOwnerLabel = trimmedOwner
      ? /^(?:سماحة|سماحه|جناب|حضرة|السيد|الست|الشيخ|الدكتور|الأستاذ|المهندس)\s+/u.test(
          trimmedOwner,
        )
        ? trimmedOwner
        : `السيد ${trimmedOwner}`
      : marginOwner;
    const sourceParts = [
      inputMode === 'upload' && selectedFile ? `الملف: ${selectedFile.name}` : 'إدخال يدوي',
      bookNumber.trim() ? `العدد: ${bookNumber.trim()}` : '',
      bookDate.trim() ? `التاريخ: ${bookDate.trim()}` : '',
      fullOwnerLabel ? `صاحب الهامش: ${fullOwnerLabel}` : '',
      marginSubject.trim() ? `الموضوع: ${marginSubject.trim()}` : '',
    ].filter(Boolean);

    onRecordHistory({
      operationType: 'عمل صادر',
      letterType: 'عمل صادر',
      detectedCategory: 'عمل صادر',
      sourceText: sourceParts.join(' | ') || 'إعداد كتاب عمل صادر',
      resultText: trimmed,
      summaryText:
        inputMode === 'upload' && selectedFile
          ? `عمل صادر مستند إلى (${selectedFile.name})`
          : `عمل صادر ذي العدد (${bookNumber.trim()})`,
      mode: 'manual',
    });

    lastSavedTextRef.current = trimmed;
    return true;
  }

  async function handleCopyFinal() {
    if (!hasFinalText) {
      setAnalysisError(
        builtLetter.missingFields.length > 0
          ? `لا يمكن نسخ النص قبل استكمال الحقول المطلوبة: ${builtLetter.missingFields.join('، ')}.`
          : 'لا يوجد نص جاهز للنسخ حالياً.',
      );
      return;
    }

    setAnalysisError('');
    const ok = await copyToClipboard(finalText);
    if (!ok) {
      setAnalysisError('تعذّر النسخ تلقائياً. يمكنك تحديد النص ونسخه يدوياً.');
      return;
    }

    setCopied(true);
    recordOutgoingHistory(finalText);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2200);
  }

  function handleSaveToHistory() {
    if (!hasFinalText) {
      setAnalysisError(
        builtLetter.missingFields.length > 0
          ? `لا يمكن الحفظ في السجل قبل استكمال الحقول المطلوبة: ${builtLetter.missingFields.join('، ')}.`
          : 'لا يوجد نص جاهز للحفظ حالياً.',
      );
      return;
    }
    setAnalysisError('');
    const saved = recordOutgoingHistory(finalText);
    setSavedHistory(true);
    setActionNotice(
      saved ? 'تم حفظ العمل الصادر في السجل بنجاح.' : 'هذا النص محفوظ بالفعل في السجل.',
    );
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setSavedHistory(false), 2200);
  }

  async function handleCopyRawText() {
    if (!analysisResult?.rawText) return;
    const ok = await copyToClipboard(analysisResult.rawText);
    if (!ok) return;
    setCopiedRaw(true);
    if (copyRawTimerRef.current) window.clearTimeout(copyRawTimerRef.current);
    copyRawTimerRef.current = window.setTimeout(() => setCopiedRaw(false), 2000);
  }

  function handleResetAll() {
    setSelectedFile(null);
    setAnalysisResult(null);
    setAnalysisError('');
    setActionNotice('');
    setBookNumber('');
    setBookDate('');
    setMarginOwner('');
    setMarginOwnerDisplay('');
    setMarginSubject('');
    setAdditionalNotes('');
    setCustomPreviewText('');
    setIsManuallyEdited(false);
    setRawTextExpanded(false);
    setOwnerMenuOpen(false);
    lastSavedTextRef.current = '';
  }

  function handleOwnerDisplayBlur() {
    const trimmed = marginOwnerDisplay.trim();
    if (!trimmed) {
      setMarginOwner('');
      return;
    }
    const auto = autoCorrectMarginOwnerText(trimmed);
    if (auto.owner) {
      setMarginOwner(auto.owner);
      setMarginOwnerDisplay(auto.display);
      return;
    }
    setMarginOwner((prev) => prev || 'أخرى');
    if (auto.display !== marginOwnerDisplay) {
      setMarginOwnerDisplay(auto.display);
    }
  }

  const selectableOwnerDisplayOptions = useMemo<
    Array<{ owner: MarginOwnerOption; display: string }>
  >(() => {
    const items: Array<{ owner: MarginOwnerOption; display: string }> =
      APPROVED_MARGIN_OWNER_LIST.map((preset) => ({
        owner: preset.owner,
        display: preset.display,
      }));
    (['المتولي الشرعي', 'الأمين العام', 'النائب'] as SingleRoleOption[]).forEach((role) => {
      const saved = approvedOwners[role];
      if (!saved) return;
      const formatted = formatSingleMarginOwnerWithHonorific(saved, role);
      if (formatted && !items.some((i) => i.display === formatted)) {
        items.push({
          owner: role,
          display: formatted,
        });
      }
    });
    return items;
  }, [approvedOwners]);

  return (
    <div dir="rtl" className="flex w-full flex-col gap-6">
      {/* Input Mode Switcher + Reset (matching Endorsements & Mobashara) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="طريقة إدخال بيانات العمل الصادر"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-1 shadow-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'upload'}
            onClick={() => {
              setInputMode('upload');
              setAnalysisError('');
            }}
            className={`flex h-10 items-center gap-2 rounded-lg px-5 text-[15px] font-bold transition-all ${
              inputMode === 'upload'
                ? 'bg-accent text-on-primary shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Upload className="h-4 w-4" />
            <span>1. رفع كتاب وتحليله تلقائياً</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={inputMode === 'manual'}
            onClick={() => {
              setInputMode('manual');
              setAnalysisError('');
            }}
            className={`flex h-10 items-center gap-2 rounded-lg px-5 text-[15px] font-bold transition-all ${
              inputMode === 'manual'
                ? 'bg-accent text-on-primary shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <PenLine className="h-4 w-4" />
            <span>2. الإدخال اليدوي</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleResetAll}
          className="clear-btn-3d flex h-10 items-center gap-2 px-4 text-[14.5px] font-bold"
        >
          <RotateCcw className="h-4 w-4" />
          <span>عمل صادر جديد</span>
        </button>
      </div>

      {/* Main 2-Column Responsive Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
        {/* Right Column: Upload (upload mode only) + Data Fields */}
        <div className="flex flex-col gap-6">
          {/* 1. File Attachment Card */}
          {inputMode === 'upload' && (
          <section className="card-surface space-y-5 p-5 sm:p-7">
            <div className="flex items-center justify-between gap-3 border-b border-line pb-3.5">
              <div className="flex items-center gap-3">
                <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                  <Upload className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <h2 className="text-[20px] font-bold text-rock">1. إرفاق الكتاب الرسمي</h2>
              </div>
              <span className="text-[13px] font-semibold text-ink-muted">
                PDF / Word (.docx) / صور
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT_ATTR}
              onChange={handleFileInputChange}
              className="hidden"
              aria-label="اختيار ملف الكتاب الرسمي"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                isDragging
                  ? 'border-accent bg-accent-soft/80'
                  : 'border-line bg-canvas/70 hover:border-accent/60'
              }`}
            >
              {!selectedFile ? (
                <div className="flex flex-col items-center gap-3 py-2">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                    <Upload className="h-6 w-6" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-[15.5px] font-bold text-rock">
                      اسحب الكتاب الرسمي وأفلته هنا
                    </p>
                    <p className="text-[13px] font-medium text-ink-muted">
                      أو اضغط لاختيار ملف (حتى 15 ميجابايت)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-secondary flex h-11 items-center gap-2 px-5 text-[14.5px] font-bold"
                  >
                    <FileText className="h-4.5 w-4.5" />
                    <span>اختيار ملف</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 text-right">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-[12px] font-extrabold text-accent">
                        {getFileKindBadge(selectedFile)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[14.5px] font-bold text-rock" title={selectedFile.name}>
                          {selectedFile.name}
                        </p>
                        <p className="text-[12.5px] font-medium text-ink-muted">
                          الحجم: {formatBytes(selectedFile.size)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={analyzing}
                        className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13px] font-bold disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>استبدال</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveFile}
                        disabled={analyzing}
                        className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13px] font-bold text-danger-ink hover:bg-danger-surface disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleAnalyzeFile}
                disabled={!selectedFile || analyzing}
                className="btn-execute-3d flex h-12 flex-1 items-center justify-center gap-2.5 px-6 text-[16px] font-bold disabled:cursor-not-allowed disabled:opacity-45"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>جارٍ التحليل المحلي...</span>
                  </>
                ) : (
                  <>
                    <FileSearch className="h-5 w-5" />
                    <span>{analysisResult ? 'إعادة تحليل الكتاب' : 'تحليل الكتاب'}</span>
                  </>
                )}
              </button>
            </div>

            {analysisError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[14px] font-bold text-danger-ink"
              >
                <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                <span>{analysisError}</span>
              </div>
            )}

            {actionNotice && !analysisError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-accent/35 bg-accent-soft px-4 py-3 text-[13.5px] font-semibold text-accent">
                <Check className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                <span>{actionNotice}</span>
              </div>
            )}

            {analysisResult && (
              <div className="space-y-2.5 rounded-xl border border-line bg-canvas px-4 py-3 text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-rock">
                  <span>طريقة الاستخراج: {getMethodLabel(analysisResult.extractionMethod)}</span>
                  <span className="text-ink-muted">
                    {analysisResult.pageCount} صفحة • {(analysisResult.analysisDurationMs / 1000).toFixed(1)} ث
                  </span>
                </div>

                {analysisResult.marginOwner && (
                  <div className="rounded-lg border border-accent/25 bg-accent-soft/60 px-3 py-1.5 text-[12.5px] font-semibold text-accent">
                    الصفة المرصودة في الهامش: {analysisResult.marginOwner === 'أخرى' ? analysisResult.marginOwnerCustom || 'أخرى' : analysisResult.marginOwner}
                  </div>
                )}

                {(analysisResult.warnings ?? []).length > 0 && (
                  <div className="space-y-1 rounded-lg border border-warn-line bg-warn-surface px-3 py-2 text-[12.5px] font-semibold text-warn-ink">
                    {(analysisResult.warnings ?? []).map((w, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
          )}

          {/* 2. Extracted / Manual Fields Card */}
          <section className="card-surface space-y-5 p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3.5">
              <div className="flex items-center gap-3">
                <span className="icon-badge flex h-10 w-10 items-center justify-center rounded-xl">
                  <FileText className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <h2 className="text-[20px] font-bold text-rock">
                  {inputMode === 'upload' ? '2. البيانات المستخرجة' : 'بيانات العمل الصادر'}
                </h2>
              </div>
              <span className="text-[12.5px] font-medium text-ink-muted">
                {inputMode === 'upload'
                  ? 'جميع الحقول قابلة للتعديل اليدوي'
                  : 'أدخل البيانات مباشرة لصياغة الكليشة المعتمدة'}
              </span>
            </div>

            {/* Book Number & Book Date */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="outgoing-book-number"
                  className="mb-1.5 block text-[15px] font-bold text-rock"
                >
                  رقم الكتاب <span className="text-danger-ink">*</span>
                </label>
                <input
                  id="outgoing-book-number"
                  type="text"
                  autoComplete="off"
                  value={bookNumber}
                  onChange={(e) => {
                    setBookNumber(e.target.value);
                    if (analysisError) setAnalysisError('');
                  }}
                  placeholder="مثال: 1245"
                  className={`h-12 w-full rounded-xl border bg-surface px-4 text-[15.5px] font-semibold text-ink focus:border-accent focus:outline-none ${
                    analysisResult?.needsReviewFields?.includes('bookNumber') && !bookNumber.trim()
                      ? 'border-warn-line'
                      : 'border-line'
                  }`}
                />
                <EvidenceLine
                  evidence={analysisResult?.evidence?.bookNumber ?? null}
                  hasValue={bookNumber.trim().length > 0}
                />
              </div>

              <div>
                <label
                  htmlFor="outgoing-book-date"
                  className="mb-1.5 block text-[15px] font-bold text-rock"
                >
                  تاريخ الكتاب <span className="text-danger-ink">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="outgoing-book-date"
                    type="text"
                    autoComplete="off"
                    value={bookDate}
                    onChange={(e) => {
                      setBookDate(e.target.value);
                      if (analysisError) setAnalysisError('');
                    }}
                    placeholder="يوم/شهر/سنة"
                    className={`h-12 min-w-0 flex-1 rounded-xl border bg-surface px-4 text-[15.5px] font-semibold text-ink focus:border-accent focus:outline-none ${
                      analysisResult?.needsReviewFields?.includes('bookDate') && !bookDate.trim()
                        ? 'border-warn-line'
                        : 'border-line'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setCalendarOpen(true)}
                    title="اختيار التاريخ من التقويم"
                    aria-label="اختيار التاريخ من التقويم"
                    className="btn-secondary flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                  >
                    <CalendarDays className="h-5 w-5" />
                  </button>
                </div>
                <EvidenceLine
                  evidence={analysisResult?.evidence?.bookDate ?? null}
                  hasValue={bookDate.trim().length > 0}
                />
              </div>
            </div>

            {/* Single Unified Margin Owner Field (Full Name + Honorific — Select OR Type) */}
            <div ref={ownerComboRef}>
              <label
                htmlFor="outgoing-margin-owner-display"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                صاحب الهامش <span className="text-danger-ink">*</span>
              </label>

              <div className="relative">
                <input
                  ref={ownerInputRef}
                  id="outgoing-margin-owner-display"
                  name="outgoing_margin_owner_field"
                  type="text"
                  role="combobox"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  aria-autocomplete="none"
                  aria-expanded={ownerMenuOpen}
                  aria-controls="outgoing-margin-owner-listbox"
                  value={marginOwnerDisplay}
                  onClick={() => setOwnerMenuOpen(true)}
                  onBlur={handleOwnerDisplayBlur}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setMarginOwnerDisplay(nextVal);
                    if (!nextVal.trim()) {
                      setMarginOwner('');
                    } else if (!marginOwner) {
                      setMarginOwner('أخرى');
                    }
                    if (ownerMenuOpen) setOwnerMenuOpen(false);
                    if (analysisError) setAnalysisError('');
                  }}
                  placeholder="اختر صاحب الهامش من القائمة أو اكتب الاسم مع عبارة التعظيم..."
                  className={`h-12 w-full rounded-xl border bg-surface pr-4 pl-11 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none ${
                    inputMode === 'upload' &&
                    (analysisResult?.needsReviewFields?.includes('marginOwnerDisplay') ||
                      analysisResult?.needsReviewFields?.includes('marginOwner')) &&
                    !marginOwnerDisplay.trim()
                      ? 'border-warn-line'
                      : 'border-line'
                  }`}
                />

                <button
                  type="button"
                  aria-label="فتح قائمة أصحاب الهوامش"
                  onClick={() => setOwnerMenuOpen((open) => !open)}
                  className="absolute top-1/2 left-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent"
                >
                  <ChevronDown
                    className={`h-4.5 w-4.5 transition-transform duration-150 ${
                      ownerMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {ownerMenuOpen && (
                  <div
                    id="outgoing-margin-owner-listbox"
                    role="listbox"
                    aria-label="قائمة صاحب الهامش"
                    className="absolute right-0 left-0 z-30 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl"
                  >
                    {selectableOwnerDisplayOptions.map((item) => {
                      const selected = marginOwnerDisplay.trim() === item.display;
                      return (
                        <button
                          key={`${item.owner}-${item.display}`}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setMarginOwner(item.owner);
                            setMarginOwnerDisplay(item.display);
                            setOwnerMenuOpen(false);
                            if (analysisError) setAnalysisError('');
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-right text-[14.5px] font-bold leading-snug transition-colors ${
                            selected
                              ? 'bg-accent-soft text-accent'
                              : 'text-ink hover:bg-surface-muted'
                          }`}
                        >
                          <span>{item.display}</span>
                          {selected && <Check className="h-4.5 w-4.5 shrink-0 text-accent" />}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      role="option"
                      aria-selected={marginOwner === 'أخرى'}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setMarginOwner('أخرى');
                        setMarginOwnerDisplay('');
                        setOwnerMenuOpen(false);
                        if (analysisError) setAnalysisError('');
                        window.requestAnimationFrame(() => ownerInputRef.current?.focus());
                      }}
                      className="mt-1 flex w-full items-center justify-between rounded-lg border-t border-line px-3.5 py-2.5 text-right text-[14px] font-bold text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
                    >
                      <span>أخرى (كتابة الاسم وعبارة التعظيم يدوياً)</span>
                    </button>
                  </div>
                )}
              </div>

              {inputMode === 'upload' && (
                <EvidenceLine
                  evidence={
                    analysisResult?.evidence?.marginOwnerDisplay ??
                    analysisResult?.evidence?.marginOwner ??
                    null
                  }
                  hasValue={marginOwnerDisplay.trim().length > 0}
                />
              )}
            </div>

            {/* Book Subject (Concise, Complete Summary) */}
            <div>
              <label
                htmlFor="outgoing-margin-subject"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                موضوع الكتاب <span className="text-[12.5px] font-medium text-ink-muted">(نبذة مختصرة وافية عن مضمونه)</span>{' '}
                <span className="text-danger-ink">*</span>
              </label>
              <textarea
                id="outgoing-margin-subject"
                rows={3}
                value={marginSubject}
                onChange={(e) => {
                  setMarginSubject(e.target.value);
                  if (analysisError) setAnalysisError('');
                }}
                placeholder="نبذة إدارية مختصرة وافية عن مضمون الكتاب توضع بعد كلمة «بخصوص»..."
                className={`w-full resize-y rounded-xl border bg-surface px-4 py-3 text-[15.5px] font-medium leading-relaxed text-ink focus:border-accent focus:outline-none ${
                  inputMode === 'upload' &&
                  analysisResult?.needsReviewFields?.includes('marginSubject') &&
                  !marginSubject.trim()
                    ? 'border-warn-line'
                    : 'border-line'
                }`}
              />
              {inputMode === 'upload' && (
                <EvidenceLine
                  evidence={analysisResult?.evidence?.marginSubject ?? null}
                  hasValue={marginSubject.trim().length > 0}
                />
              )}
            </div>

            {/* Additional Notes (Optional) */}
            <div>
              <label
                htmlFor="outgoing-additional-notes"
                className="mb-1.5 block text-[15px] font-bold text-rock"
              >
                ملاحظات إضافية <span className="text-[12.5px] font-medium text-ink-muted">(اختياري)</span>
              </label>
              <textarea
                id="outgoing-additional-notes"
                rows={2}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="تُضاف أسفل النص الأساسي فقط عند إدخالها..."
                className="w-full resize-y rounded-xl border border-line bg-surface px-4 py-2.5 text-[14.5px] font-medium leading-relaxed text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </section>
        </div>

        {/* Left Column: Final Letter Preview & Raw Text */}
        <div className="flex flex-col gap-6">
          {/* 3. Final Outgoing Action Preview (Unified Output Rectangle) */}
          <section
            aria-label="نص العمل الصادر"
            className="rect-surface-3d rect-frame-corrected flex min-h-[380px] flex-col overflow-hidden"
          >
            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-line bg-accent-soft px-6 py-4 sm:px-8">
              <div className="flex items-center gap-3.5">
                <span className="icon-badge flex h-11 w-11 items-center justify-center rounded-xl">
                  <FileText className="h-6 w-6" strokeWidth={2.05} />
                </span>
                <h2 className="text-[21px] font-bold text-rock sm:text-[23px]">
                  نص العمل الصادر
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {isManuallyEdited && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsManuallyEdited(false);
                      setCustomPreviewText('');
                    }}
                    title="تحديث تلقائي"
                    aria-label="تحديث تلقائي"
                    className="icon-btn-tactile flex h-10 items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold"
                  >
                    <RefreshCw className="h-4 w-4" strokeWidth={2.1} />
                    <span className="hidden sm:inline">مزامنة</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSaveToHistory}
                  disabled={!hasFinalText || !onRecordHistory}
                  title="حفظ في السجل"
                  aria-label="حفظ في السجل"
                  className="icon-btn-tactile flex h-11 items-center gap-1.5 rounded-xl px-3 text-[13.5px] font-bold disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {savedHistory ? (
                    <>
                      <Check className="h-4.5 w-4.5 text-accent" strokeWidth={2.4} />
                      <span className="text-accent">تم الحفظ</span>
                    </>
                  ) : (
                    <>
                      <History className="h-4.5 w-4.5" strokeWidth={2} />
                      <span className="hidden sm:inline">حفظ</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleCopyFinal}
                  disabled={!hasFinalText}
                  title="نسخ النص"
                  aria-label="نسخ النص"
                  className="icon-btn-tactile flex h-12 items-center justify-center gap-2 rounded-xl px-3.5 text-[14.5px] font-bold disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {copied ? (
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

            {!builtLetter.valid && !isManuallyEdited && (
              <div className="no-print mx-6 mt-4 flex items-start gap-2.5 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[13.5px] font-bold text-warn-ink sm:mx-8">
                <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                <span>
                  لا يُولَّد النص إلا بعد استكمال الحقول المطلوبة:{' '}
                  {builtLetter.missingFields.join('، ')}.
                </span>
              </div>
            )}

            {builtLetter.valid && builtLetter.warnings.length > 0 && !isManuallyEdited && (
              <div
                role="status"
                className="no-print mx-6 mt-4 space-y-1 rounded-xl border border-warn-line bg-warn-surface px-4 py-3 text-[13.5px] font-semibold text-warn-ink sm:mx-8"
              >
                {builtLetter.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <label htmlFor="outgoing-preview-textarea" className="sr-only">
              معاينة وتعديل نص العمل الصادر
            </label>
            <textarea
              id="outgoing-preview-textarea"
              dir="rtl"
              value={finalText}
              onChange={(e) => {
                setCustomPreviewText(e.target.value);
                setIsManuallyEdited(true);
              }}
              placeholder="سيظهر نص العمل الصادر هنا تلقائياً فور اكتمال رقم الكتاب وتاريخه وصاحب الهامش وموضوعه..."
              className="min-h-[300px] w-full flex-1 resize-y bg-transparent px-6 pb-7 pt-4 text-[20px] leading-[1.9] font-normal tracking-normal break-words whitespace-pre-wrap text-ink placeholder:text-ink-muted/55 focus:outline-none sm:px-8 sm:pb-8 sm:pt-5 sm:text-[21.5px]"
            />
          </section>

          <div className="no-print">
            <ElectronicBookButton
              variant="sectionFooter"
              onGetCopyPayload={() => {
                if (!hasFinalText) {
                  const msg =
                    builtLetter.missingFields.length > 0
                      ? `لا يمكن إنشاء الكتاب الإلكتروني قبل استكمال الحقول المطلوبة: ${builtLetter.missingFields.join('، ')}.`
                      : 'لا يوجد نص نهائي جاهز للنسخ حالياً.';
                  setAnalysisError(msg);
                  return { ok: false, reason: msg };
                }
                setAnalysisError('');
                return { ok: true, text: finalText };
              }}
            />
          </div>

          {/* Collapsible Raw Extracted Text Viewer */}
          {inputMode === 'upload' && analysisResult && (
            <section className="card-surface overflow-hidden">
              <button
                type="button"
                onClick={() => setRawTextExpanded((prev) => !prev)}
                aria-expanded={rawTextExpanded}
                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-right transition-colors hover:bg-surface-muted/50 sm:px-6"
              >
                <div className="flex items-center gap-2.5">
                  <FileSearch className="h-5 w-5 text-accent" />
                  <span className="text-[16px] font-bold text-rock">
                    النص المستخرج الأصلي من الوثيقة ({analysisResult.pageCount} صفحة)
                  </span>
                </div>
                {rawTextExpanded ? (
                  <ChevronUp className="h-5 w-5 text-ink-muted" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-ink-muted" />
                )}
              </button>

              {rawTextExpanded && (
                <div className="space-y-3 border-t border-line p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-bold text-ink-muted">
                      {(analysisResult.pages ?? []).map((p) => (
                        <span
                          key={p.pageNumber}
                          className="rounded-lg border border-line bg-canvas px-2.5 py-1"
                        >
                          صفحة {p.pageNumber}: {p.method === 'ocr' ? 'OCR محلي' : 'نص مباشر'}
                          {typeof p.ocrConfidence === 'number'
                            ? ` (${Math.round(p.ocrConfidence)}%)`
                            : ''}
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyRawText}
                      disabled={!analysisResult.rawText}
                      className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13px] font-bold disabled:opacity-45"
                    >
                      {copiedRaw ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedRaw ? 'نُسخ النص' : 'نسخ النص المستخرج'}</span>
                    </button>
                  </div>

                  <pre
                    dir="rtl"
                    className="max-h-[380px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-canvas p-4 font-sans text-[14px] leading-relaxed text-ink"
                  >
                    {analysisResult.rawText || 'لم يُستخرج نص مقروء من الوثيقة.'}
                  </pre>
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Unified App Calendar Modal */}
      <ArabicCalendarModal
        open={calendarOpen}
        title="تاريخ الكتاب الرسمي"
        initialValue={tryConvertDisplayDateToIso(bookDate)}
        baghdadToday={baghdadToday}
        onConfirm={(isoDate) => {
          const parsed = parseIsoCalendarDate(isoDate);
          if (parsed) {
            setBookDate(formatCalendarDate(parsed.year, parsed.month, parsed.day));
          }
          setCalendarOpen(false);
        }}
        onCancel={() => setCalendarOpen(false)}
      />
    </div>
  );
}
