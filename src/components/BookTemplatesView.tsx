import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  CopyPlus,
  Edit3,
  FilePlus2,
  Files,
  History,
  Paperclip,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AttachmentFieldItem,
  CurrencyFieldValue,
  DynamicBookTemplate,
  GeneratedLetterRecord,
  LineItemFieldRow,
  StaffSelectionValue,
  TemplateField,
  TemplateFieldType,
  TemplateFieldValue,
} from '../types';
import { BOOK_TEMPLATE_DEFAULT_CATEGORIES } from '../types';
import { copyToClipboard } from '../lib/letterParser';
import { formatCalendarDate, getCalendarWeekday, parseIsoCalendarDate } from '../lib/baghdadTime';
import { normAr, parseStaffList } from '../lib/retrieval';
import {
  FIELD_TYPE_LABELS,
  formatMoneyDigits,
  getInitialFieldValues,
  isFieldVisible,
  numberToArabicCurrencyWords,
  renderDynamicTemplate,
} from '../lib/templateEngine';
import { StaffSearchInput } from './StaffSearchInput';
import { ClearDatePicker } from './ClearDatePicker';
import { ElectronicBookButton } from './ElectronicBookButton';

type SubView = 'catalog' | 'builder' | 'generator' | 'letters';
type CatalogFilter = 'all' | 'favorites' | 'recent' | string;

interface BookTemplatesViewProps {
  templates: DynamicBookTemplate[];
  categories: string[];
  generatedLetters: GeneratedLetterRecord[];
  rawNames: string;
  loadingTemplates?: boolean;
  onCreateTemplate: (
    payload: Omit<
      DynamicBookTemplate,
      'id' | 'createdAt' | 'updatedAt' | 'lastUsedAt' | 'createdBy'
    >,
  ) => Promise<DynamicBookTemplate | null>;
  onUpdateTemplate: (
    id: string,
    payload: Partial<DynamicBookTemplate>,
  ) => Promise<DynamicBookTemplate | null>;
  onDeleteTemplate: (id: string) => Promise<boolean>;
  onDuplicateTemplate: (id: string) => Promise<DynamicBookTemplate | null>;
  onToggleTemplate: (id: string) => Promise<DynamicBookTemplate | null>;
  onToggleFavorite: (id: string) => Promise<DynamicBookTemplate | null>;
  onSaveGeneratedLetter: (payload: {
    templateId: string;
    templateName: string;
    category: string;
    letterNumber?: string;
    staffNames: string[];
    finalText: string;
    values: Record<string, TemplateFieldValue>;
  }) => Promise<GeneratedLetterRecord | null>;
  onDeleteGeneratedLetter: (id: string) => Promise<boolean>;
}

const ALL_FIELD_TYPES = Object.keys(FIELD_TYPE_LABELS) as TemplateFieldType[];

function makeEmptyField(order: number): TemplateField {
  const rand = Math.random().toString(36).slice(2, 6);
  return {
    id: `f_${Date.now().toString(36)}_${rand}`,
    key: `field_${order}`,
    label: `حقل جديد ${order}`,
    type: 'short_text',
    order,
    required: false,
    placeholder: '',
  };
}

function formatDateBadge(raw: string): string {
  const parsed = parseIsoCalendarDate(raw);
  if (!parsed) return '';
  const { weekdayName } = getCalendarWeekday(parsed.year, parsed.month, parsed.day);
  return `${weekdayName} — ${formatCalendarDate(parsed.year, parsed.month, parsed.day)}`;
}

function formatBaghdadTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      timeZone: 'Asia/Baghdad',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function BookTemplatesView({
  templates,
  categories,
  generatedLetters,
  rawNames,
  loadingTemplates = false,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onDuplicateTemplate,
  onToggleTemplate,
  onToggleFavorite,
  onSaveGeneratedLetter,
  onDeleteGeneratedLetter,
}: BookTemplatesViewProps) {
  const [subView, setSubView] = useState<SubView>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<CatalogFilter>('all');
  const [showDisabled, setShowDisabled] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Builder state
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [builderName, setBuilderName] = useState('');
  const [builderCategory, setBuilderCategory] = useState<string>(BOOK_TEMPLATE_DEFAULT_CATEGORIES[0]);
  const [builderCustomCatMode, setBuilderCustomCatMode] = useState(false);
  const [builderCustomCat, setBuilderCustomCat] = useState('');
  const [builderDesc, setBuilderDesc] = useState('');
  const [builderBody, setBuilderBody] = useState('');
  const [builderFields, setBuilderFields] = useState<TemplateField[]>([]);
  const [builderActive, setBuilderActive] = useState(true);
  const [builderFavorite, setBuilderFavorite] = useState(false);
  const [builderError, setBuilderError] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Generator state
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, TemplateFieldValue>>({});
  const [genErrors, setGenErrors] = useState<Array<{ key: string; label: string; message: string }>>([]);
  const [genWarnings, setGenWarnings] = useState<string[]>([]);
  const [outputText, setOutputText] = useState('');
  const [lastRenderMeta, setLastRenderMeta] = useState<{
    staffNames: string[];
    letterNumber?: string;
  }>({ staffNames: [] });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingLetter, setSavingLetter] = useState(false);
  const [letterSavedBanner, setLetterSavedBanner] = useState(false);

  // Generated Letters Log state
  const [lettersSearch, setLettersSearch] = useState('');
  const [confirmDeleteLetterId, setConfirmDeleteLetterId] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const staffEntries = useMemo(() => parseStaffList(rawNames), [rawNames]);

  const allCategories = useMemo(() => {
    return Array.from(
      new Set([
        ...BOOK_TEMPLATE_DEFAULT_CATEGORIES,
        ...categories,
        ...templates.map((t) => t.category),
      ]),
    ).filter(Boolean);
  }, [categories, templates]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === activeTemplateId) ?? null,
    [templates, activeTemplateId],
  );

  const filteredTemplates = useMemo(() => {
    const q = normAr(searchQuery.trim());
    let list = templates.filter((t) => (showDisabled ? true : t.isActive));

    if (activeFilter === 'favorites') {
      list = list.filter((t) => t.isFavorite);
    } else if (activeFilter === 'recent') {
      list = list
        .filter((t) => Boolean(t.lastUsedAt))
        .sort((a, b) => (b.lastUsedAt || '').localeCompare(a.lastUsedAt || ''));
    } else if (activeFilter !== 'all') {
      list = list.filter((t) => t.category === activeFilter);
    }

    if (q) {
      list = list.filter(
        (t) =>
          normAr(t.name).includes(q) ||
          normAr(t.category).includes(q) ||
          normAr(t.description).includes(q) ||
          normAr(t.bodyTemplate).includes(q),
      );
    }
    return list;
  }, [templates, showDisabled, activeFilter, searchQuery]);

  const filteredLetters = useMemo(() => {
    const q = normAr(lettersSearch.trim());
    if (!q) return generatedLetters;
    return generatedLetters.filter(
      (l) =>
        normAr(l.templateName).includes(q) ||
        normAr(l.category).includes(q) ||
        normAr(l.letterNumber || '').includes(q) ||
        normAr(l.finalText).includes(q) ||
        l.staffNames.some((s) => normAr(s).includes(q)),
    );
  }, [generatedLetters, lettersSearch]);

  function showNotice(kind: 'ok' | 'err', text: string) {
    setStatusNotice({ kind, text });
  }

  async function triggerCopy(targetKey: string, text: string) {
    if (!text.trim()) return;
    const ok = await copyToClipboard(text);
    if (!ok) return;
    setCopiedId(targetKey);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      copyTimerRef.current = null;
    }, 1700);
  }

  // ── Open Create / Edit Builder ──
  function openCreateBuilder() {
    setEditingTemplateId(null);
    setBuilderName('');
    setBuilderCategory(
      activeFilter !== 'all' && activeFilter !== 'favorites' && activeFilter !== 'recent'
        ? activeFilter
        : BOOK_TEMPLATE_DEFAULT_CATEGORIES[0],
    );
    setBuilderCustomCatMode(false);
    setBuilderCustomCat('');
    setBuilderDesc('');
    setBuilderBody('العدد: {{letter_number}}\nالتاريخ: {{issue_date}}\n\nالمعني: {{target_staff}}\n\n{{details}}');
    setBuilderFields([
      {
        id: 'f_init_num',
        key: 'letter_number',
        label: 'رقم الكتاب',
        type: 'short_text',
        order: 1,
        required: false,
        placeholder: 'مثال: 2045',
      },
      {
        id: 'f_init_date',
        key: 'issue_date',
        label: 'تاريخ الكتاب',
        type: 'date',
        order: 2,
        required: true,
      },
      {
        id: 'f_init_staff',
        key: 'target_staff',
        label: 'اسم المنتسب',
        type: 'staff_single',
        order: 3,
        required: true,
      },
      {
        id: 'f_init_details',
        key: 'details',
        label: 'تفاصيل المتن',
        type: 'long_text',
        order: 4,
        required: true,
      },
    ]);
    setBuilderActive(true);
    setBuilderFavorite(false);
    setBuilderError('');
    setSubView('builder');
  }

  function openEditBuilder(tpl: DynamicBookTemplate) {
    setEditingTemplateId(tpl.id);
    setBuilderName(tpl.name);
    setBuilderCategory(tpl.category);
    setBuilderCustomCatMode(false);
    setBuilderCustomCat('');
    setBuilderDesc(tpl.description);
    setBuilderBody(tpl.bodyTemplate);
    setBuilderFields(
      [...tpl.fields]
        .sort((a, b) => a.order - b.order)
        .map((f, i) => ({ ...f, order: i + 1 })),
    );
    setBuilderActive(tpl.isActive);
    setBuilderFavorite(tpl.isFavorite);
    setBuilderError('');
    setSubView('builder');
  }

  function insertPlaceholderToken(token: string) {
    const tag = `{{${token}}}`;
    const el = bodyTextareaRef.current;
    if (!el) {
      setBuilderBody((prev) => (prev ? `${prev}\n${tag}` : tag));
      return;
    }
    const start = el.selectionStart ?? builderBody.length;
    const end = el.selectionEnd ?? builderBody.length;
    const next = builderBody.slice(0, start) + tag + builderBody.slice(end);
    setBuilderBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  }

  function updateBuilderField(idx: number, patch: Partial<TemplateField>) {
    setBuilderFields((prev) =>
      prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    );
  }

  function moveBuilderField(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= builderFields.length) return;
    setBuilderFields((prev) => {
      const next = prev.slice();
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next.map((f, i) => ({ ...f, order: i + 1 }));
    });
  }

  function removeBuilderField(idx: number) {
    setBuilderFields((prev) =>
      prev.filter((_, i) => i !== idx).map((f, i) => ({ ...f, order: i + 1 })),
    );
  }

  async function handleSaveBuilder() {
    const finalCat = (builderCustomCatMode ? builderCustomCat : builderCategory).trim();
    if (!builderName.trim()) {
      setBuilderError('أدخل اسم القالب.');
      return;
    }
    if (!finalCat) {
      setBuilderError('اختر أو أضف تصنيفاً للقالب.');
      return;
    }
    if (!builderBody.trim()) {
      setBuilderError('أدخل نص كليشة القالب.');
      return;
    }

    const keysSeen = new Set<string>();
    const normalizedFields: TemplateField[] = [];
    for (let i = 0; i < builderFields.length; i++) {
      const f = builderFields[i];
      const cleanKey = (f.key || '').trim().replace(/[^a-zA-Z0-9_]/g, '_') || `field_${i + 1}`;
      if (keysSeen.has(cleanKey)) {
        setBuilderError(`مفتاح الحقل «${cleanKey}» مكرر. يجب أن يكون لكل حقل مفتاح فريد.`);
        return;
      }
      keysSeen.add(cleanKey);
      if (!f.label.trim()) {
        setBuilderError(`أدخل اسم العرض للحقل رقم ${i + 1}.`);
        return;
      }
      normalizedFields.push({
        ...f,
        key: cleanKey,
        label: f.label.trim(),
        order: i + 1,
      });
    }

    setBuilderError('');
    setSavingTemplate(true);
    try {
      const payload = {
        name: builderName.trim(),
        category: finalCat,
        description: builderDesc.trim(),
        bodyTemplate: builderBody,
        fields: normalizedFields,
        isActive: builderActive,
        isFavorite: builderFavorite,
        isSample: false,
      };
      if (editingTemplateId) {
        const updated = await onUpdateTemplate(editingTemplateId, payload);
        if (updated) {
          showNotice('ok', `تم تحديث القالب «${updated.name}» بنجاح.`);
          setSubView('catalog');
        } else {
          setBuilderError('تعذّر حفظ التعديلات. تحقق من الصلاحيات أو الاتصال.');
        }
      } else {
        const created = await onCreateTemplate(payload);
        if (created) {
          showNotice('ok', `تمت إضافة القالب «${created.name}» بنجاح.`);
          setSubView('catalog');
        } else {
          setBuilderError('تعذّر إنشاء القالب الجديد.');
        }
      }
    } finally {
      setSavingTemplate(false);
    }
  }

  // ── Open Generator ──
  function openGenerator(
    tpl: DynamicBookTemplate,
    prefillValues?: Record<string, TemplateFieldValue>,
  ) {
    setActiveTemplateId(tpl.id);
    const initial = getInitialFieldValues(tpl);
    if (prefillValues) {
      for (const [k, v] of Object.entries(prefillValues)) {
        if (k in initial) {
          initial[k] = v;
        }
      }
    }
    setFormValues(initial);
    setGenErrors([]);
    setGenWarnings([]);
    setOutputText('');
    setLastRenderMeta({ staffNames: [] });
    setLetterSavedBanner(false);
    setSubView('generator');
  }

  function handleGenerateLetter() {
    if (!activeTemplate) return;
    const res = renderDynamicTemplate({
      template: activeTemplate,
      values: formValues,
      rawNames,
    });
    setGenErrors(res.errors);
    setGenWarnings(res.warnings);
    setLetterSavedBanner(false);
    if (!res.valid) {
      return;
    }
    setOutputText(res.renderedText);
    setLastRenderMeta({
      staffNames: res.staffNames,
      letterNumber: res.letterNumber,
    });
  }

  async function handleSaveOutputToLog() {
    if (!activeTemplate || !outputText.trim()) return;
    setSavingLetter(true);
    try {
      const saved = await onSaveGeneratedLetter({
        templateId: activeTemplate.id,
        templateName: activeTemplate.name,
        category: activeTemplate.category,
        letterNumber: lastRenderMeta.letterNumber,
        staffNames: lastRenderMeta.staffNames,
        finalText: outputText,
        values: formValues,
      });
      if (saved) {
        setLetterSavedBanner(true);
        showNotice('ok', 'تم حفظ الكتاب النهائي في سجل الكتب المنشأة.');
      }
    } finally {
      setSavingLetter(false);
    }
  }

  function handleReuseLetterRecord(rec: GeneratedLetterRecord) {
    const matchedTemplate = templates.find((t) => t.id === rec.templateId);
    if (!matchedTemplate) {
      showNotice(
        'err',
        `القالب الأصلي («${rec.templateName}») لم يعد موجوداً في المكتبة. يمكنك نسخ النص أو إنشاء قالب جديد.`,
      );
      return;
    }
    openGenerator(matchedTemplate, rec.values);
  }

  // ── Render Subview: Builder ──
  if (subView === 'builder') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSubView('catalog')}
              className="btn-secondary flex h-11 items-center gap-2 px-4 text-[15px] font-bold"
            >
              <ArrowRight className="h-5 w-5" />
              <span>العودة إلى القائمة</span>
            </button>
            <h2 className="text-[22px] font-bold text-rock">
              {editingTemplateId ? 'تعديل القالب' : 'إضافة قالب جديد'}
            </h2>
          </div>

          <button
            type="button"
            disabled={savingTemplate}
            onClick={handleSaveBuilder}
            className="primary-action flex h-11 items-center gap-2 px-6 text-[15.5px] font-bold disabled:opacity-50"
          >
            <Save className="h-5 w-5" />
            <span>{savingTemplate ? 'جارٍ الحفظ...' : 'حفظ القالب'}</span>
          </button>
        </div>

        {builderError && (
          <div
            role="alert"
            className="rounded-xl border border-danger-ink/40 bg-danger-surface px-4 py-3 text-[15px] font-bold text-danger-ink"
          >
            {builderError}
          </div>
        )}

        {/* Basic Info */}
        <section className="card-surface space-y-4 p-5 sm:p-6">
          <h3 className="text-[18px] font-bold text-rock">بيانات القالب الأساسية</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[14.5px] font-bold text-ink">
                اسم القالب *
              </label>
              <input
                type="text"
                value={builderName}
                onChange={(e) => setBuilderName(e.target.value)}
                placeholder="مثال: كتاب طلب سلفة تشغيلية"
                className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[14.5px] font-bold text-ink">التصنيف *</label>
                <button
                  type="button"
                  onClick={() => setBuilderCustomCatMode((v) => !v)}
                  className="text-[13px] font-bold text-accent hover:underline"
                >
                  {builderCustomCatMode ? 'اختيار من القائمة' : '+ إضافة تصنيف جديد'}
                </button>
              </div>
              {builderCustomCatMode ? (
                <input
                  type="text"
                  value={builderCustomCat}
                  onChange={(e) => setBuilderCustomCat(e.target.value)}
                  placeholder="اكتب اسم التصنيف الجديد..."
                  className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
                />
              ) : (
                <select
                  value={builderCategory}
                  onChange={(e) => setBuilderCategory(e.target.value)}
                  className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
                >
                  {allCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[14.5px] font-bold text-ink">
              وصف مختصر للقالب
            </label>
            <input
              type="text"
              value={builderDesc}
              onChange={(e) => setBuilderDesc(e.target.value)}
              placeholder="متى يُستخدم هذا القالب وما هي مخرجاته..."
              className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-[15px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={builderActive}
                onChange={(e) => setBuilderActive(e.target.checked)}
                className="h-4 w-4 accent-[var(--pr)]"
              />
              <span>القالب مفعّل ومتاح للاستخدام</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[15px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={builderFavorite}
                onChange={(e) => setBuilderFavorite(e.target.checked)}
                className="h-4 w-4 accent-[var(--pr)]"
              />
              <span>تثبيت في المفضلة ★</span>
            </label>
          </div>
        </section>

        {/* Dynamic Fields Builder */}
        <section className="card-surface space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[18px] font-bold text-rock">
                محرر الحقول الديناميكية ({builderFields.length})
              </h3>
              <p className="text-[13.5px] text-ink-muted">
                أضف الحقول، رتّبها، واختر نوع الإدخال وشروط الظهور.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setBuilderFields((prev) => [...prev, makeEmptyField(prev.length + 1)])
              }
              className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14.5px] font-bold"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة حقل</span>
            </button>
          </div>

          {builderFields.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line p-6 text-center text-[15px] text-ink-muted">
              لا توجد حقول بعد. اضغط «إضافة حقل» لبدء بناء نموذج الإدخال.
            </div>
          ) : (
            <div className="space-y-3">
              {builderFields.map((field, idx) => {
                const otherFields = builderFields.filter((_, j) => j !== idx);
                return (
                  <div
                    key={field.id}
                    className="rounded-xl border border-line bg-surface p-4 shadow-xs"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="icon-badge flex h-7 w-7 items-center justify-center rounded-lg font-mono text-[13px] font-bold">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-ink">{field.label || 'حقل'}</span>
                        <code className="rounded bg-surface-muted px-2 py-0.5 font-mono text-[12.5px] text-ink-muted">
                          {`{{${field.key}}}`}
                        </code>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => moveBuilderField(idx, -1)}
                          disabled={idx === 0}
                          title="تحريك لأعلى"
                          aria-label="تحريك لأعلى"
                          className="icon-btn-tactile flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveBuilderField(idx, 1)}
                          disabled={idx === builderFields.length - 1}
                          title="تحريك لأسفل"
                          aria-label="تحريك لأسفل"
                          className="icon-btn-tactile flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeBuilderField(idx)}
                          title="حذف الحقل"
                          aria-label="حذف الحقل"
                          className="icon-btn-tactile flex h-8 w-8 items-center justify-center rounded-lg text-danger-ink"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-[13px] font-semibold text-ink-muted">
                          اسم العرض *
                        </label>
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) => updateBuilderField(idx, { label: e.target.value })}
                          className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-[14.5px] text-ink"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[13px] font-semibold text-ink-muted">
                          مفتاح المتغير (إنجليزي) *
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={field.key}
                          onChange={(e) =>
                            updateBuilderField(idx, {
                              key: e.target.value.replace(/[^a-zA-Z0-9_]/g, '_'),
                            })
                          }
                          className="h-10 w-full rounded-lg border border-line bg-surface px-3 font-mono text-[14px] text-ink"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[13px] font-semibold text-ink-muted">
                          نوع الحقل
                        </label>
                        <select
                          value={field.type}
                          onChange={(e) =>
                            updateBuilderField(idx, {
                              type: e.target.value as TemplateFieldType,
                            })
                          }
                          className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-[14px] text-ink"
                        >
                          {ALL_FIELD_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {FIELD_TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-end pb-2">
                        <label className="flex cursor-pointer items-center gap-2 text-[14px] font-bold text-ink">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(e) =>
                              updateBuilderField(idx, { required: e.target.checked })
                            }
                            className="h-4 w-4 accent-[var(--pr)]"
                          />
                          <span>حقل إلزامي</span>
                        </label>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[12.5px] font-semibold text-ink-muted">
                          القيمة الافتراضية
                        </label>
                        <input
                          type="text"
                          value={field.defaultValue ?? ''}
                          onChange={(e) =>
                            updateBuilderField(idx, { defaultValue: e.target.value })
                          }
                          className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[12.5px] font-semibold text-ink-muted">
                          نص توضيحي (Placeholder)
                        </label>
                        <input
                          type="text"
                          value={field.placeholder ?? ''}
                          onChange={(e) =>
                            updateBuilderField(idx, { placeholder: e.target.value })
                          }
                          className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink"
                        />
                      </div>

                      {(field.type === 'select' || field.type === 'multiselect') && (
                        <div>
                          <label className="mb-1 block text-[12.5px] font-semibold text-ink-muted">
                            الخيارات (افصل بينها بفاصلة)
                          </label>
                          <input
                            type="text"
                            value={(field.options ?? []).join('، ')}
                            onChange={(e) =>
                              updateBuilderField(idx, {
                                options: e.target.value
                                  .split(/[,،\n]/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder="خيار 1، خيار 2، خيار 3"
                            className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink"
                          />
                        </div>
                      )}

                      {field.type === 'number' && (
                        <div className="flex gap-2">
                          <div className="flex-1">
                            <label className="mb-1 block text-[12.5px] font-semibold text-ink-muted">
                              الحد الأدنى
                            </label>
                            <input
                              type="number"
                              value={field.validation?.min ?? ''}
                              onChange={(e) =>
                                updateBuilderField(idx, {
                                  validation: {
                                    ...field.validation,
                                    min: e.target.value ? Number(e.target.value) : undefined,
                                  },
                                })
                              }
                              className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[13.5px]"
                            />
                          </div>
                          <div className="flex-1">
                            <label className="mb-1 block text-[12.5px] font-semibold text-ink-muted">
                              الحد الأعلى
                            </label>
                            <input
                              type="number"
                              value={field.validation?.max ?? ''}
                              onChange={(e) =>
                                updateBuilderField(idx, {
                                  validation: {
                                    ...field.validation,
                                    max: e.target.value ? Number(e.target.value) : undefined,
                                  },
                                })
                              }
                              className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[13.5px]"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Conditional Visibility Row */}
                    {otherFields.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-line/70 bg-surface-muted/35 px-3 py-2 text-[13px]">
                        <span className="font-bold text-ink-muted">إظهار شرطي:</span>
                        <select
                          value={field.visibilityCondition?.dependsOnKey ?? ''}
                          onChange={(e) => {
                            const dep = e.target.value;
                            if (!dep) {
                              updateBuilderField(idx, { visibilityCondition: undefined });
                            } else {
                              updateBuilderField(idx, {
                                visibilityCondition: {
                                  dependsOnKey: dep,
                                  operator: field.visibilityCondition?.operator ?? 'equals',
                                  value: field.visibilityCondition?.value ?? '',
                                },
                              });
                            }
                          }}
                          className="h-8 rounded-lg border border-line bg-surface px-2 text-[13px]"
                        >
                          <option value="">يظهر دائماً</option>
                          {otherFields.map((of) => (
                            <option key={of.id} value={of.key}>
                              يعتمد على: {of.label}
                            </option>
                          ))}
                        </select>

                        {field.visibilityCondition?.dependsOnKey && (
                          <>
                            <select
                              value={field.visibilityCondition.operator}
                              onChange={(e) =>
                                updateBuilderField(idx, {
                                  visibilityCondition: {
                                    ...field.visibilityCondition!,
                                    operator: e.target.value as
                                      | 'equals'
                                      | 'not_equals'
                                      | 'contains'
                                      | 'not_empty',
                                  },
                                })
                              }
                              className="h-8 rounded-lg border border-line bg-surface px-2 text-[13px]"
                            >
                              <option value="equals">يساوي</option>
                              <option value="not_equals">لا يساوي</option>
                              <option value="contains">يحتوي</option>
                              <option value="not_empty">غير فارغ</option>
                            </select>
                            {field.visibilityCondition.operator !== 'not_empty' && (
                              <input
                                type="text"
                                value={field.visibilityCondition.value ?? ''}
                                onChange={(e) =>
                                  updateBuilderField(idx, {
                                    visibilityCondition: {
                                      ...field.visibilityCondition!,
                                      value: e.target.value,
                                    },
                                  })
                                }
                                placeholder="القيمة المطلوبة..."
                                className="h-8 min-w-[140px] rounded-lg border border-line bg-surface px-2.5 text-[13px]"
                              />
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Body Template Boilerplate Editor */}
        <section className="card-surface space-y-3 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[18px] font-bold text-rock">نص كليشة القالب الثابت</h3>
              <p className="text-[13.5px] text-ink-muted">
                الكليشة ثابتة تماماً ويتم استبدال المتغيرات فقط دون تعديل الصياغة. اضغط على أي متغير لإدراجه:
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {builderFields.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => insertPlaceholderToken(f.key)}
                  className="btn-secondary h-8 px-3 font-mono text-[12.5px] font-bold"
                >
                  {`+ {{${f.key}}}`}
                </button>
                {f.type === 'date' && (
                  <button
                    type="button"
                    onClick={() => insertPlaceholderToken(`${f.key}_weekday`)}
                    className="btn-secondary h-8 px-2.5 font-mono text-[12px]"
                  >
                    {`+ {{${f.key}_weekday}}`}
                  </button>
                )}
                {f.type === 'currency' && (
                  <button
                    type="button"
                    onClick={() => insertPlaceholderToken(`${f.key}_words`)}
                    className="btn-secondary h-8 px-2.5 font-mono text-[12px]"
                  >
                    {`+ {{${f.key}_words}}`}
                  </button>
                )}
                {f.type === 'line_items' && (
                  <button
                    type="button"
                    onClick={() => insertPlaceholderToken(`${f.key}_total`)}
                    className="btn-secondary h-8 px-2.5 font-mono text-[12px]"
                  >
                    {`+ {{${f.key}_total}}`}
                  </button>
                )}
                {f.type === 'staff_single' && (
                  <button
                    type="button"
                    onClick={() => insertPlaceholderToken(`${f.key}_inline`)}
                    className="btn-secondary h-8 px-2.5 font-mono text-[12px]"
                  >
                    {`+ {{${f.key}_inline}}`}
                  </button>
                )}
              </div>
            ))}
          </div>

          <textarea
            ref={bodyTextareaRef}
            dir="rtl"
            rows={10}
            value={builderBody}
            onChange={(e) => setBuilderBody(e.target.value)}
            placeholder="اكتب نص الكليشة الرسمية وأدرج {{المتغيرات}} في المواضع المطلوبة..."
            className="w-full rounded-xl border border-line bg-surface p-4 text-[16.5px] leading-[1.9] text-ink focus:border-accent focus:outline-none"
          />
        </section>
      </div>
    );
  }

  // ── Render Subview: Generator (Use Template) ──
  if (subView === 'generator' && activeTemplate) {
    const sortedFields = [...activeTemplate.fields].sort((a, b) => a.order - b.order);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSubView('catalog')}
              className="btn-secondary flex h-11 items-center gap-2 px-4 text-[15px] font-bold"
            >
              <ArrowRight className="h-5 w-5" />
              <span>العودة إلى القائمة</span>
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[21px] font-bold text-rock">{activeTemplate.name}</h2>
                {activeTemplate.isSample && (
                  <span className="rounded-lg border border-warn-line bg-warn-surface px-2.5 py-0.5 text-[12.5px] font-bold text-warn-ink">
                    قالب تجريبي غير معتمد
                  </span>
                )}
              </div>
              <p className="text-[13.5px] text-ink-muted">
                التصنيف: {activeTemplate.category}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openEditBuilder(activeTemplate)}
            className="btn-secondary flex h-10 items-center gap-2 px-4 text-[14.5px] font-bold"
          >
            <Edit3 className="h-4 w-4" />
            <span>تعديل القالب</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Dynamic Input Form */}
          <section className="card-surface space-y-5 p-5 sm:p-6">
            <h3 className="text-[18px] font-bold text-rock">إدخال بيانات الكتاب</h3>

            {genErrors.length > 0 && (
              <div
                role="alert"
                className="space-y-1 rounded-xl border border-danger-ink/40 bg-danger-surface p-4 text-[14.5px] font-semibold text-danger-ink"
              >
                {genErrors.map((er, i) => (
                  <div key={`${er.key}_${i}`}>• {er.message}</div>
                ))}
              </div>
            )}

            {genWarnings.length > 0 && (
              <div className="space-y-1 rounded-xl border border-warn-line bg-warn-surface p-4 text-[14px] font-semibold text-warn-ink">
                {genWarnings.map((w, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-4">
              {sortedFields.map((field) => {
                if (!isFieldVisible(field, formValues)) return null;
                const val = formValues[field.key];
                const hasErr = genErrors.some((e) => e.key === field.key);

                return (
                  <div
                    key={field.id}
                    className={`rounded-xl border p-4 ${
                      hasErr ? 'border-danger-ink bg-danger-surface/35' : 'border-line bg-surface'
                    }`}
                  >
                    <label className="mb-2 flex items-center justify-between text-[15px] font-bold text-ink">
                      <span>
                        {field.label}{' '}
                        {field.required && <span className="text-danger-ink">*</span>}
                      </span>
                      <span className="font-mono text-[11.5px] text-ink-muted">
                        {FIELD_TYPE_LABELS[field.type]}
                      </span>
                    </label>

                    {field.type === 'short_text' && (
                      <input
                        type="text"
                        value={typeof val === 'string' ? val : ''}
                        placeholder={field.placeholder}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
                      />
                    )}

                    {field.type === 'long_text' && (
                      <textarea
                        rows={4}
                        value={typeof val === 'string' ? val : ''}
                        placeholder={field.placeholder}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="w-full rounded-xl border border-line bg-surface p-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
                      />
                    )}

                    {field.type === 'number' && (
                      <input
                        type="number"
                        dir="ltr"
                        value={typeof val === 'string' ? val : ''}
                        placeholder={field.placeholder}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 font-mono text-[15.5px] text-ink focus:border-accent focus:outline-none"
                      />
                    )}

                    {field.type === 'date' && (
                      <ClearDatePicker
                        label={field.label}
                        value={typeof val === 'string' ? val : ''}
                        onChange={(iso) =>
                          setFormValues((prev) => ({ ...prev, [field.key]: iso }))
                        }
                        selectId={`tpl-date-sel-${field.key}`}
                        dateInputId={`tpl-date-${field.key}`}
                      />
                    )}

                    {field.type === 'select' && (
                      <select
                        value={typeof val === 'string' ? val : ''}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
                      >
                        <option value="">-- اختر --</option>
                        {(field.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    )}

                    {field.type === 'multiselect' && (
                      <div className="flex flex-wrap gap-2">
                        {(field.options ?? []).map((opt) => {
                          const current = Array.isArray(val) ? (val as string[]) : [];
                          const checked = current.includes(opt);
                          return (
                            <label
                              key={opt}
                              className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-[14px] font-semibold ${
                                checked
                                  ? 'border-accent bg-accent-soft text-accent'
                                  : 'border-line bg-surface text-ink'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...current, opt]
                                    : current.filter((x) => x !== opt);
                                  setFormValues((prev) => ({ ...prev, [field.key]: next }));
                                }}
                                className="accent-[var(--pr)]"
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {field.type === 'staff_single' && (
                      <StaffSearchInput
                        staffEntries={staffEntries}
                        mode="single"
                        inputId={`staff-search-${field.key}`}
                        ariaLabel={field.label}
                        placeholder={
                          field.placeholder ||
                          'اكتب اسم المنتسب أو جزءاً منه أو الرقم الوظيفي...'
                        }
                        value={
                          val as
                            | string
                            | StaffSelectionValue
                            | Array<string | StaffSelectionValue>
                            | undefined
                        }
                        onChangeSingle={(picked) =>
                          setFormValues((prev) => ({
                            ...prev,
                            [field.key]: picked,
                          }))
                        }
                      />
                    )}

                    {field.type === 'staff_multiple' && (
                      <StaffSearchInput
                        staffEntries={staffEntries}
                        mode="multiple"
                        inputId={`staff-search-${field.key}`}
                        ariaLabel={field.label}
                        placeholder={
                          field.placeholder ||
                          'اكتب اسم منتسب أو رقمه الوظيفي لإضافته...'
                        }
                        value={
                          val as
                            | string
                            | StaffSelectionValue
                            | Array<string | StaffSelectionValue>
                            | undefined
                        }
                        onChangeMultiple={(pickedList) =>
                          setFormValues((prev) => ({
                            ...prev,
                            [field.key]: pickedList,
                          }))
                        }
                      />
                    )}

                    {field.type === 'currency' && (() => {
                      const cVal = (val as CurrencyFieldValue) ?? {
                        amount: '',
                        words: '',
                        currencyUnit: 'دينار عراقي',
                      };
                      return (
                        <div className="space-y-2.5">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={cVal.amount}
                              placeholder="مثال: 250000"
                              onChange={(e) => {
                                const amt = e.target.value;
                                const autoWords = numberToArabicCurrencyWords(
                                  amt,
                                  cVal.currencyUnit || 'دينار عراقي',
                                );
                                setFormValues((prev) => ({
                                  ...prev,
                                  [field.key]: {
                                    ...cVal,
                                    amount: amt,
                                    words: autoWords,
                                  },
                                }));
                              }}
                              className="h-11 flex-1 rounded-xl border border-line bg-surface px-3.5 font-mono text-[15.5px] text-ink"
                            />
                            <span className="flex h-11 items-center rounded-xl border border-line bg-surface-muted/40 px-3 text-[14px] font-bold text-ink-muted">
                              {cVal.amount ? formatMoneyDigits(cVal.amount) : '0'} د.ع
                            </span>
                          </div>
                          <input
                            type="text"
                            value={cVal.words}
                            placeholder="التفقيط كتابةً (يُملأ تلقائياً ويخضع للتحقق الحسابي)"
                            onChange={(e) =>
                              setFormValues((prev) => ({
                                ...prev,
                                [field.key]: { ...cVal, words: e.target.value },
                              }))
                            }
                            className="h-10 w-full rounded-xl border border-line bg-surface px-3.5 text-[14.5px] text-ink"
                          />
                        </div>
                      );
                    })()}

                    {field.type === 'line_items' && (() => {
                      const rows = (Array.isArray(val) ? val : []) as LineItemFieldRow[];
                      const runningSum = rows.reduce((sum, r) => {
                        const q = Number(r.quantity || 1);
                        const a = Number(r.amount || 0);
                        return Number.isFinite(q) && Number.isFinite(a) ? sum + q * a : sum;
                      }, 0);

                      return (
                        <div className="space-y-2.5">
                          {rows.map((row, rIdx) => (
                            <div key={rIdx} className="grid grid-cols-12 items-center gap-2">
                              <input
                                type="text"
                                placeholder="الوصف"
                                value={row.description}
                                onChange={(e) => {
                                  const next = rows.slice();
                                  next[rIdx] = { ...row, description: e.target.value };
                                  setFormValues((prev) => ({ ...prev, [field.key]: next }));
                                }}
                                className="col-span-5 h-10 rounded-lg border border-line bg-surface px-2.5 text-[14px]"
                              />
                              <input
                                type="number"
                                dir="ltr"
                                placeholder="العدد"
                                value={row.quantity}
                                onChange={(e) => {
                                  const next = rows.slice();
                                  next[rIdx] = { ...row, quantity: e.target.value };
                                  setFormValues((prev) => ({ ...prev, [field.key]: next }));
                                }}
                                className="col-span-2 h-10 rounded-lg border border-line bg-surface px-2 font-mono text-[14px]"
                              />
                              <input
                                type="number"
                                dir="ltr"
                                placeholder="المبلغ"
                                value={row.amount}
                                onChange={(e) => {
                                  const next = rows.slice();
                                  next[rIdx] = { ...row, amount: e.target.value };
                                  setFormValues((prev) => ({ ...prev, [field.key]: next }));
                                }}
                                className="col-span-4 h-10 rounded-lg border border-line bg-surface px-2 font-mono text-[14px]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const next = rows.filter((_, j) => j !== rIdx);
                                  setFormValues((prev) => ({
                                    ...prev,
                                    [field.key]: next.length
                                      ? next
                                      : [{ description: '', quantity: '1', amount: '' }],
                                  }));
                                }}
                                className="col-span-1 flex h-10 items-center justify-center rounded-lg text-danger-ink hover:bg-danger-surface"
                                aria-label="حذف السطر"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setFormValues((prev) => ({
                                  ...prev,
                                  [field.key]: [
                                    ...rows,
                                    { description: '', quantity: '1', amount: '' },
                                  ],
                                }))
                              }
                              className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13.5px] font-bold"
                            >
                              <Plus className="h-4 w-4" />
                              <span>إضافة سطر</span>
                            </button>
                            <div className="text-[13.5px] font-bold text-rock">
                              المجموع: {formatMoneyDigits(String(runningSum))} د.ع —{' '}
                              {runningSum > 0
                                ? numberToArabicCurrencyWords(runningSum)
                                : 'صفر'}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {field.type === 'attachments' && (() => {
                      const files = (Array.isArray(val) ? val : []) as AttachmentFieldItem[];
                      return (
                        <div className="space-y-2">
                          <label className="btn-secondary inline-flex h-10 cursor-pointer items-center gap-2 px-4 text-[14px] font-bold">
                            <Paperclip className="h-4 w-4" />
                            <span>إرفاق ملفات</span>
                            <input
                              type="file"
                              multiple
                              className="hidden"
                              onChange={(e) => {
                                const picked = Array.from(e.target.files ?? []).map((f) => ({
                                  name: f.name,
                                  size: f.size,
                                  type: f.type || 'ملف',
                                }));
                                setFormValues((prev) => ({
                                  ...prev,
                                  [field.key]: [...files, ...picked],
                                }));
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {files.length > 0 && (
                            <ul className="space-y-1 text-[13.5px]">
                              {files.map((f, fIdx) => (
                                <li
                                  key={`${f.name}_${fIdx}`}
                                  className="flex items-center justify-between rounded-lg border border-line px-3 py-1.5"
                                >
                                  <span>
                                    {f.name} ({Math.max(1, Math.round(f.size / 1024))} ك.ب)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFormValues((prev) => ({
                                        ...prev,
                                        [field.key]: files.filter((_, j) => j !== fIdx),
                                      }))
                                    }
                                    className="text-danger-ink"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleGenerateLetter}
              className="btn-execute-3d flex h-12 w-full items-center justify-center gap-2.5 text-[17px] font-bold"
            >
              <Sparkles className="h-5 w-5" />
              <span>إنشاء نص الكتاب</span>
            </button>
          </section>

          {/* Output Directly-Editable Area + Electronic Book button */}
          <div className="flex flex-col gap-3">
            <section className="rect-surface-3d rect-frame-corrected flex min-h-[420px] flex-1 flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-accent-soft px-5 py-4">
                <h3 className="text-[19px] font-bold text-rock">الكتاب النهائي (قابل للتعديل المباشر)</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!outputText.trim()}
                    onClick={() => triggerCopy('gen_out', outputText)}
                    className="btn-secondary flex h-10 items-center gap-1.5 px-3.5 text-[14px] font-bold disabled:opacity-40"
                  >
                    {copiedId === 'gen_out' ? (
                      <Check className="h-4 w-4 text-accent" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    <span>{copiedId === 'gen_out' ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!outputText.trim() || savingLetter}
                    onClick={handleSaveOutputToLog}
                    className="primary-action flex h-10 items-center gap-1.5 px-4 text-[14px] font-bold disabled:opacity-40"
                  >
                    <Save className="h-4 w-4" />
                    <span>{savingLetter ? 'جارٍ الحفظ...' : 'حفظ في السجل'}</span>
                  </button>
                </div>
              </div>

              {letterSavedBanner && (
                <div className="border-b border-line bg-accent-soft/60 px-5 py-2 text-[14px] font-bold text-accent">
                  ✓ تم حفظ الكتاب في «سجل الكتب المنشأة» المستقل.
                </div>
              )}

              <textarea
                dir="rtl"
                value={outputText}
                onChange={(e) => setOutputText(e.target.value)}
                placeholder="عبّئ الحقول واضغط «إنشاء نص الكتاب» ليظهر النص النهائي هنا جاهزاً للتعديل والنسخ..."
                className="min-h-[340px] flex-1 resize-y bg-transparent p-6 text-[18.5px] leading-[1.9] text-ink focus:outline-none"
              />
            </section>
            <div className="no-print">
              <ElectronicBookButton
                variant="sectionFooter"
                onGetCopyPayload={() => {
                  if (!outputText.trim()) {
                    return {
                      ok: false,
                      reason:
                        'لا يوجد نص نهائي جاهز للنسخ حالياً. يرجى تعبئة الحقول والضغط على «إنشاء نص الكتاب» أولاً.',
                    };
                  }
                  return { ok: true, text: outputText };
                }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Render Subview: Generated Letters Log ──
  if (subView === 'letters') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSubView('catalog')}
              className="btn-secondary flex h-11 items-center gap-2 px-4 text-[15px] font-bold"
            >
              <ArrowRight className="h-5 w-5" />
              <span>العودة إلى مكتبة القوالب</span>
            </button>
            <h2 className="text-[22px] font-bold text-rock">
              سجل الكتب المنشأة ({generatedLetters.length})
            </h2>
          </div>

          <div className="relative min-w-[260px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 right-3.5 h-5 w-5 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={lettersSearch}
              onChange={(e) => setLettersSearch(e.target.value)}
              placeholder="ابحث برقم الكتاب أو الاسم أو القالب..."
              className="h-11 w-full rounded-xl border border-line bg-surface pr-10 pl-3.5 text-[15px] text-ink focus:border-accent focus:outline-none"
            />
          </div>
        </div>

        {statusNotice && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-3 text-[14.5px] font-bold ${
              statusNotice.kind === 'err'
                ? 'border-danger-ink/40 bg-danger-surface text-danger-ink'
                : 'border-accent/40 bg-accent-soft text-rock'
            }`}
          >
            <span>{statusNotice.text}</span>
            <button type="button" onClick={() => setStatusNotice(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {filteredLetters.length === 0 ? (
          <div className="card-surface p-10 text-center text-[16px] text-ink-muted">
            لا توجد كتب محفوظة في السجل حالياً.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredLetters.map((rec) => (
              <article key={rec.id} className="card-surface space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[18px] font-bold text-rock">{rec.templateName}</h3>
                      <span className="rounded-lg border border-line bg-surface-muted/50 px-2.5 py-0.5 text-[12.5px] font-semibold text-ink-muted">
                        {rec.category}
                      </span>
                      {rec.letterNumber && (
                        <span className="rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-0.5 font-mono text-[12.5px] font-bold text-accent">
                          العدد: {rec.letterNumber}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[13.5px] text-ink-muted">
                      <span>التاريخ: {formatBaghdadTimestamp(rec.createdAt)}</span>
                      {rec.staffNames.length > 0 && (
                        <span>المنتسبون: {rec.staffNames.join('، ')}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => triggerCopy(rec.id, rec.finalText)}
                      className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13.5px] font-bold"
                    >
                      {copiedId === rec.id ? (
                        <Check className="h-4 w-4 text-accent" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      <span>{copiedId === rec.id ? 'تم النسخ' : 'نسخ'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleReuseLetterRecord(rec)}
                      className="btn-secondary flex h-9 items-center gap-1.5 px-3 text-[13.5px] font-bold"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>إعادة استخدام البيانات</span>
                    </button>

                    {confirmDeleteLetterId === rec.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteGeneratedLetter(rec.id);
                            setConfirmDeleteLetterId(null);
                          }}
                          className="rounded-xl bg-danger-ink px-3 py-1.5 text-[13px] font-bold text-white"
                        >
                          تأكيد الحذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteLetterId(null)}
                          className="btn-secondary h-8 px-2.5 text-[13px]"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLetterId(rec.id)}
                        className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-xl text-danger-ink"
                        aria-label="حذف السجل"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-surface p-4 font-sans text-[15px] leading-[1.8] text-ink">
                  {rec.finalText}
                </pre>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ── Render Subview: Main Catalog ──
  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="flex items-center gap-3.5">
          <span className="icon-badge flex h-12 w-12 items-center justify-center rounded-2xl">
            <Files className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-[22px] font-bold text-rock">قوالب الكتب</h2>
            <p className="text-[14px] text-ink-muted">
              منشئ القوالب الديناميكي والحقول المتعددة مع التحقق الدقيق وسجل الكتب المنشأة
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSubView('letters')}
            className="btn-secondary flex h-11 items-center gap-2 px-4 text-[14.5px] font-bold"
          >
            <History className="h-5 w-5" />
            <span>سجل الكتب المنشأة ({generatedLetters.length})</span>
          </button>

          <button
            type="button"
            onClick={openCreateBuilder}
            className="primary-action flex h-11 items-center gap-2 px-5 text-[15px] font-bold"
          >
            <FilePlus2 className="h-5 w-5" />
            <span>إضافة قالب جديد</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-[14.5px] font-bold ${
            statusNotice.kind === 'err'
              ? 'border-danger-ink/40 bg-danger-surface text-danger-ink'
              : 'border-accent/40 bg-accent-soft text-rock'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button type="button" onClick={() => setStatusNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Search + Category Filter Tabs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 right-3.5 h-5 w-5 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم القالب أو التصنيف أو النص..."
              className="h-11 w-full rounded-xl border border-line bg-surface pr-10 pl-3.5 text-[15.5px] text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-[14px] font-semibold text-ink">
            <input
              type="checkbox"
              checked={showDisabled}
              onChange={(e) => setShowDisabled(e.target.checked)}
              className="h-4 w-4 accent-[var(--pr)]"
            />
            <span>إظهار القوالب المعطّلة</span>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`h-9 rounded-xl px-3.5 text-[14px] font-bold ${
              activeFilter === 'all' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            الكل ({templates.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('favorites')}
            className={`flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[14px] font-bold ${
              activeFilter === 'favorites' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            <Star className="h-4 w-4" />
            <span>المفضلة</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('recent')}
            className={`h-9 rounded-xl px-3.5 text-[14px] font-bold ${
              activeFilter === 'recent' ? 'primary-action' : 'btn-secondary'
            }`}
          >
            آخر استخداماً
          </button>

          {allCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveFilter(cat)}
              className={`h-9 rounded-xl px-3.5 text-[14px] font-bold ${
                activeFilter === cat ? 'primary-action' : 'btn-secondary'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Templates Grid */}
      {loadingTemplates ? (
        <div className="card-surface p-10 text-center text-[16px] text-ink-muted">
          جارٍ تحميل مكتبة القوالب...
        </div>
      ) : filteredTemplates.length === 0 ? (
        <div className="card-surface p-10 text-center text-[16px] text-ink-muted">
          لا توجد قوالب مطابقة للتصنيف أو البحث الحالي.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {filteredTemplates.map((tpl) => {
            const isBusy = busyId === tpl.id;
            return (
              <article
                key={tpl.id}
                className={`card-surface flex flex-col justify-between gap-4 p-5 ${
                  !tpl.isActive ? 'opacity-70' : ''
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[18.5px] font-bold text-rock">{tpl.name}</h3>
                        {tpl.isSample && (
                          <span className="rounded-lg border border-warn-line bg-warn-surface px-2 py-0.5 text-[12px] font-bold text-warn-ink">
                            قالب تجريبي غير معتمد
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink-muted">
                        <span className="rounded-md border border-line bg-surface-muted/45 px-2 py-0.5">
                          {tpl.category}
                        </span>
                        <span>• {tpl.fields.length} حقل</span>
                        {!tpl.isActive && (
                          <span className="text-danger-ink">• معطّل</span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(tpl.id);
                        try {
                          await onToggleFavorite(tpl.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      aria-label={tpl.isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                      title={tpl.isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                      className="icon-btn-tactile flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    >
                      <Star
                        className={`h-5 w-5 ${
                          tpl.isFavorite ? 'fill-amber-400 text-amber-500' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {tpl.description && (
                    <p className="text-[14.5px] leading-relaxed text-ink-muted">
                      {tpl.description}
                    </p>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3.5">
                  <button
                    type="button"
                    disabled={!tpl.isActive}
                    onClick={() => openGenerator(tpl)}
                    className="primary-action flex h-10 items-center gap-2 px-4 text-[14.5px] font-bold disabled:opacity-40"
                  >
                    <Files className="h-4 w-4" />
                    <span>فتح وإنشاء كتاب</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditBuilder(tpl)}
                      title="تعديل"
                      aria-label="تعديل القالب"
                      className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-xl"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(tpl.id);
                        try {
                          const copy = await onDuplicateTemplate(tpl.id);
                          if (copy) showNotice('ok', `تم نسخ القالب إلى «${copy.name}».`);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      title="نسخ القالب"
                      aria-label="نسخ القالب"
                      className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-xl"
                    >
                      <CopyPlus className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(tpl.id);
                        try {
                          await onToggleTemplate(tpl.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      title={tpl.isActive ? 'تعطيل القالب' : 'تفعيل القالب'}
                      aria-label={tpl.isActive ? 'تعطيل القالب' : 'تفعيل القالب'}
                      className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-xl"
                    >
                      {tpl.isActive ? (
                        <Power className="h-4 w-4 text-accent" />
                      ) : (
                        <PowerOff className="h-4 w-4 text-ink-muted" />
                      )}
                    </button>

                    {confirmDeleteId === tpl.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(tpl.id);
                            try {
                              const ok = await onDeleteTemplate(tpl.id);
                              if (ok) showNotice('ok', `تم حذف القالب «${tpl.name}».`);
                              setConfirmDeleteId(null);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="rounded-lg bg-danger-ink px-2.5 py-1 text-[12.5px] font-bold text-white"
                        >
                          تأكيد
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-secondary h-7 px-2 text-[12.5px]"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(tpl.id)}
                        title="حذف القالب"
                        aria-label="حذف القالب"
                        className="icon-btn-tactile flex h-9 w-9 items-center justify-center rounded-xl text-danger-ink"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
