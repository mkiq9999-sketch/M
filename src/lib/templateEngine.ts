import type {
  AttachmentFieldItem,
  CurrencyFieldValue,
  DynamicBookTemplate,
  LineItemFieldRow,
  StaffEntry,
  StaffSelectionValue,
  TemplateField,
  TemplateFieldType,
  TemplateFieldValue,
} from '../types.ts';
import {
  calculateInclusiveReturnDate,
  formatCalendarDate,
  getCalendarWeekday,
  parseIsoCalendarDate,
} from './baghdadTime.ts';
import { normAr, parseStaffList } from './retrieval.ts';
import {
  proofreadFreeTextField,
  proofreadGeneratedLetter,
} from './arabicProofreader.ts';

export const FIELD_TYPE_LABELS: Record<TemplateFieldType, string> = {
  short_text: 'نص قصير',
  long_text: 'نص طويل',
  number: 'رقم',
  date: 'تاريخ مع تقويم',
  select: 'اختيار من قائمة منسدلة',
  multiselect: 'اختيار متعدد',
  staff_single: 'بحث واختيار منتسب من قاعدة البيانات',
  staff_multiple: 'إضافة عدة منتسبين',
  currency: 'مبلغ مالي مع تحويله إلى الحروف',
  line_items: 'إضافة عناصر أو مبالغ متعددة',
  attachments: 'إرفاق مستندات عند الحاجة',
};

// ─────────────────────────────────────────────────────────────────────────────
// Arabic Number to Words (Tafqeet) for Iraqi Financial Accuracy
// ─────────────────────────────────────────────────────────────────────────────

const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثانون',
  'تسعون',
];

// Fix typo cleanly: 80 in Arabic is ثمانون
TENS[8] = 'ثمانون';

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function underThousandToArabic(n: number): string {
  const num = Math.floor(n);
  if (num <= 0) return '';
  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];

  if (h > 0 && HUNDREDS[h]) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 10) {
      parts.push(ONES[rem]);
    } else if (rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) {
        parts.push(`${ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function scaleGroupToArabic(
  val: number,
  singular: string,
  dual: string,
  plural: string,
): string {
  if (val === 0) return '';
  if (val === 1) return singular;
  if (val === 2) return dual;
  const words = underThousandToArabic(val);
  const lastTwo = val % 100;
  if (lastTwo >= 3 && lastTwo <= 10) {
    return `${words} ${plural}`;
  }
  return `${words} ${singular}`;
}

export function integerToArabicWords(rawInt: number): string {
  if (!Number.isFinite(rawInt) || rawInt < 0) return '';
  const n = Math.floor(rawInt);
  if (n === 0) return 'صفر';
  if (n > 999_999_999_999) {
    return String(n);
  }

  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  const segments: string[] = [];
  if (billions > 0) {
    segments.push(scaleGroupToArabic(billions, 'مليار', 'ملياران', 'مليارات'));
  }
  if (millions > 0) {
    segments.push(scaleGroupToArabic(millions, 'مليون', 'مليونان', 'ملايين'));
  }
  if (thousands > 0) {
    segments.push(scaleGroupToArabic(thousands, 'ألف', 'ألفان', 'آلاف'));
  }
  if (rest > 0) {
    segments.push(underThousandToArabic(rest));
  }

  return segments.join(' و');
}

export function normalizeNumericInput(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٬,\s]/g, '')
    .trim();
}

export function numberToArabicCurrencyWords(
  rawAmount: string | number,
  currencyUnit = 'دينار عراقي',
): string {
  const cleaned =
    typeof rawAmount === 'number'
      ? String(rawAmount)
      : normalizeNumericInput(rawAmount);
  if (!cleaned || !/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return '';
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return '';

  const intPart = Math.floor(num);
  const fracStr = cleaned.includes('.') ? cleaned.split('.')[1] : '';
  const words = integerToArabicWords(intPart);
  if (!words) return '';

  if (fracStr && Number(fracStr) > 0) {
    const fils = Number(fracStr.padEnd(3, '0').slice(0, 3));
    const filsWords = integerToArabicWords(fils);
    return `فقط ${words} ${currencyUnit} و${filsWords} فلساً لا غير`;
  }
  return `فقط ${words} ${currencyUnit} لا غير`;
}

export function formatMoneyDigits(rawAmount: string): string {
  const cleaned = normalizeNumericInput(rawAmount);
  if (!cleaned || !/^\d+(?:\.\d+)?$/.test(cleaned)) return rawAmount.trim();
  const [intStr, decStr] = cleaned.split('.');
  const formattedInt = Number(intStr).toLocaleString('en-US');
  return decStr ? `${formattedInt}.${decStr}` : formattedInt;
}

// ─────────────────────────────────────────────────────────────────────────────
// Staff formatting strictly from approved DB
// ─────────────────────────────────────────────────────────────────────────────

export function formatApprovedStaffEntry(entry: StaffEntry, titlePrefix = 'السيد'): string {
  const safeName = entry.name.trim();
  if (!safeName) return '';
  if (entry.needsReview || !entry.employeeId) {
    return `${titlePrefix} (${safeName} / يرجى مراجعة الرقم الوظيفي)`;
  }
  return `${titlePrefix} (${safeName} / الرقم الوظيفي (${entry.employeeId}))`;
}

export function formatApprovedStaffInline(entry: StaffEntry): string {
  const safeName = entry.name.trim();
  if (!safeName) return '';
  if (entry.needsReview || !entry.employeeId) {
    return `${safeName} / يرجى مراجعة الرقم الوظيفي`;
  }
  return `${safeName} / الرقم الوظيفي (${entry.employeeId})`;
}

export function isStaffSelectionValue(val: unknown): val is StaffSelectionValue {
  return (
    typeof val === 'object' &&
    val !== null &&
    'name' in val &&
    'employeeId' in val &&
    typeof (val as StaffSelectionValue).name === 'string' &&
    typeof (val as StaffSelectionValue).employeeId === 'string'
  );
}

export function resolveStaffSelection(
  token: string | StaffSelectionValue,
  staffEntries: StaffEntry[],
): StaffEntry | null {
  if (isStaffSelectionValue(token)) {
    const normName = normAr(token.name);
    const id = token.employeeId.trim();
    if (!normName) return null;
    if (typeof token.lineIndex === 'number') {
      const exactLine = staffEntries.find(
        (e) =>
          e.lineIndex === token.lineIndex &&
          normAr(e.name) === normName &&
          e.employeeId === id,
      );
      if (exactLine) return exactLine;
    }
    return (
      staffEntries.find((e) => normAr(e.name) === normName && e.employeeId === id) ??
      staffEntries.find((e) => normAr(e.name) === normName) ??
      null
    );
  }

  const trimmed = String(token || '').trim();
  if (!trimmed) return null;

  if (trimmed.includes('|')) {
    const [rawN, rawId = ''] = trimmed.split('|').map((p) => p.trim());
    const nNorm = normAr(rawN);
    const id = rawId.trim();
    const matchedBoth = staffEntries.find(
      (e) => normAr(e.name) === nNorm && (!id || e.employeeId === id),
    );
    if (matchedBoth) return matchedBoth;
  }

  const byIdMatches = staffEntries.filter((e) => e.employeeId === trimmed);
  if (byIdMatches.length === 1) return byIdMatches[0];

  const norm = normAr(trimmed);
  const exactName = staffEntries.find((e) => normAr(e.name) === norm);
  if (exactName) return exactName;

  if (byIdMatches.length > 0) return byIdMatches[0];
  return null;
}

export function findStaffEntryByIdOrName(
  token: string | StaffSelectionValue,
  staffEntries: StaffEntry[],
): StaffEntry | null {
  return resolveStaffSelection(token, staffEntries);
}

// ─────────────────────────────────────────────────────────────────────────────
// Conditional Visibility & Default Values
// ─────────────────────────────────────────────────────────────────────────────

export function getInitialFieldValues(
  template: DynamicBookTemplate,
): Record<string, TemplateFieldValue> {
  const values: Record<string, TemplateFieldValue> = {};
  const sorted = [...template.fields].sort((a, b) => a.order - b.order);
  for (const field of sorted) {
    if (field.type === 'multiselect' || field.type === 'staff_multiple') {
      values[field.key] = field.defaultValue
        ? field.defaultValue.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    } else if (field.type === 'currency') {
      const def = field.defaultValue || '';
      values[field.key] = {
        amount: def,
        words: def ? numberToArabicCurrencyWords(def) : '',
        currencyUnit: 'دينار عراقي',
      };
    } else if (field.type === 'line_items') {
      values[field.key] = [{ description: '', quantity: '1', amount: '' }];
    } else if (field.type === 'attachments') {
      values[field.key] = [];
    } else {
      values[field.key] = field.defaultValue ?? '';
    }
  }
  return values;
}

export function stringifyFieldValueForCondition(val: TemplateFieldValue | undefined): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (typeof item === 'string') return item;
        if ('name' in item) return item.name;
        if ('description' in item) return item.description;
        return '';
      })
      .filter(Boolean)
      .join(' , ');
  }
  if (isStaffSelectionValue(val)) {
    return `${val.name} ${val.employeeId}`.trim();
  }
  if (typeof val === 'object' && 'amount' in val) {
    return val.amount.trim();
  }
  return '';
}

export function isFieldVisible(
  field: TemplateField,
  values: Record<string, TemplateFieldValue>,
): boolean {
  const cond = field.visibilityCondition;
  if (!cond || !cond.dependsOnKey) return true;

  const actual = stringifyFieldValueForCondition(values[cond.dependsOnKey]);
  const target = (cond.value ?? '').trim();

  if (cond.operator === 'not_empty') return actual.length > 0;
  if (cond.operator === 'equals') return normAr(actual) === normAr(target);
  if (cond.operator === 'not_equals') return normAr(actual) !== normAr(target);
  if (cond.operator === 'contains') {
    return target.length > 0 && normAr(actual).includes(normAr(target));
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation & Deterministic Rendering
// ─────────────────────────────────────────────────────────────────────────────

export interface RenderTemplateResult {
  valid: boolean;
  errors: Array<{ key: string; label: string; message: string }>;
  warnings: string[];
  renderedText: string;
  staffNames: string[];
  letterNumber?: string;
}

function isFieldEmpty(field: TemplateField, val: TemplateFieldValue | undefined): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  if (Array.isArray(val)) {
    if (field.type === 'line_items') {
      const rows = val as LineItemFieldRow[];
      return rows.every((r) => !r.description.trim() && !r.amount.trim());
    }
    return val.length === 0;
  }
  if (isStaffSelectionValue(val)) {
    return !val.name.trim();
  }
  if (typeof val === 'object' && 'amount' in val) {
    return !val.amount.trim();
  }
  return true;
}

function formatTemplateDateValue(rawIsoOrFormatted: string): {
  formatted: string;
  weekdayName: string;
  isoDate: string;
} | null {
  const trimmed = rawIsoOrFormatted.trim();
  if (!trimmed) return null;
  const isoParsed = parseIsoCalendarDate(trimmed);
  if (isoParsed) {
    const { weekdayName } = getCalendarWeekday(isoParsed.year, isoParsed.month, isoParsed.day);
    return {
      formatted: formatCalendarDate(isoParsed.year, isoParsed.month, isoParsed.day),
      weekdayName,
      isoDate: trimmed,
    };
  }
  const dmy = trimmed.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (parseIsoCalendarDate(iso)) {
      const { weekdayName } = getCalendarWeekday(year, month, day);
      return {
        formatted: formatCalendarDate(year, month, day),
        weekdayName,
        isoDate: iso,
      };
    }
  }
  return null;
}

export function renderDynamicTemplate(params: {
  template: DynamicBookTemplate;
  values: Record<string, TemplateFieldValue>;
  rawNames: string;
}): RenderTemplateResult {
  const { template, values, rawNames } = params;
  const staffEntries = parseStaffList(rawNames);
  const sortedFields = [...template.fields].sort((a, b) => a.order - b.order);

  const errors: Array<{ key: string; label: string; message: string }> = [];
  const warnings: string[] = [];
  const replacements: Record<string, string> = {};
  const collectedStaffNames: string[] = [];
  const protectedTokens: string[] = ['ق.ظ', 'ب.ظ'];
  const freeTextFieldKeys: string[] = [];
  let detectedLetterNumber: string | undefined;

  for (const field of sortedFields) {
    const visible = isFieldVisible(field, values);
    if (!visible) {
      replacements[field.key] = '';
      replacements[`${field.key}_inline`] = '';
      replacements[`${field.key}_name`] = '';
      replacements[`${field.key}_id`] = '';
      replacements[`${field.key}_weekday`] = '';
      replacements[`${field.key}_words`] = '';
      replacements[`${field.key}_total`] = '';
      replacements[`${field.key}_total_words`] = '';
      continue;
    }

    const rawVal = values[field.key];
    const empty = isFieldEmpty(field, rawVal);

    if (field.required && empty) {
      errors.push({
        key: field.key,
        label: field.label,
        message: `الحقل «${field.label}» إلزامي ولا يمكن إنشاء الكتاب بدونه.`,
      });
      continue;
    }

    if (empty) {
      replacements[field.key] = '';
      replacements[`${field.key}_inline`] = '';
      replacements[`${field.key}_name`] = '';
      replacements[`${field.key}_id`] = '';
      replacements[`${field.key}_weekday`] = '';
      replacements[`${field.key}_words`] = '';
      replacements[`${field.key}_total`] = '';
      replacements[`${field.key}_total_words`] = '';
      continue;
    }

    // Track letter number if a field represents it
    if (
      typeof rawVal === 'string' &&
      (field.key === 'letter_number' ||
        field.key === 'book_number' ||
        field.label.includes('رقم الكتاب') ||
        field.label.includes('العدد'))
    ) {
      detectedLetterNumber = rawVal.trim();
    }

    if (field.type === 'short_text' || field.type === 'long_text' || field.type === 'select') {
      const str = String(rawVal).trim();
      const v = field.validation;
      if (v?.minLength && str.length < v.minLength) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `الحقل «${field.label}» يجب أن لا يقل عن ${v.minLength} حرفاً.`,
        });
      }
      if (v?.maxLength && str.length > v.maxLength) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `الحقل «${field.label}» يجب أن لا يتجاوز ${v.maxLength} حرفاً.`,
        });
      }
      if (v?.pattern) {
        try {
          const re = new RegExp(v.pattern);
          if (!re.test(str)) {
            errors.push({
              key: field.key,
              label: field.label,
              message: v.patternMessage || `تنسيق الحقل «${field.label}» غير مطابق للصيغة المطلوبة.`,
            });
          }
        } catch {
          // ignore malformed regex safely
        }
      }
      const isIdentifierOrProtectedCode =
        field.type === 'select' ||
        field.key === 'letter_number' ||
        field.key === 'book_number' ||
        field.key === 'vehicle_plate' ||
        field.key === 'plate_number' ||
        field.label.includes('رقم الكتاب') ||
        field.label.includes('العدد') ||
        field.label.includes('رقم العجلة') ||
        field.label.includes('اللوحة');

      if (isIdentifierOrProtectedCode) {
        replacements[field.key] = str;
        protectedTokens.push(str);
      } else {
        // Defer free-text proofreading until all identifier fields are collected, or store key
        replacements[field.key] = str;
        freeTextFieldKeys.push(field.key);
      }
    } else if (field.type === 'number') {
      const normalized = normalizeNumericInput(String(rawVal));
      const num = Number(normalized);
      if (!Number.isFinite(num)) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `الحقل «${field.label}» يجب أن يحتوي على رقم صالح.`,
        });
        continue;
      }
      const v = field.validation;
      if (v?.min !== undefined && num < v.min) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `قيمة «${field.label}» يجب أن لا تقل عن ${v.min}.`,
        });
      }
      if (v?.max !== undefined && num > v.max) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `قيمة «${field.label}» يجب أن لا تتجاوز ${v.max}.`,
        });
      }
      replacements[field.key] = String(num);
      protectedTokens.push(String(num));
    } else if (field.type === 'date') {
      const parsedDate = formatTemplateDateValue(String(rawVal));
      if (!parsedDate) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `التاريخ في «${field.label}» غير صالح.`,
        });
        continue;
      }
      replacements[field.key] = parsedDate.formatted;
      replacements[`${field.key}_weekday`] = parsedDate.weekdayName;
      protectedTokens.push(parsedDate.formatted, parsedDate.weekdayName);
    } else if (field.type === 'multiselect') {
      const arr = Array.isArray(rawVal) ? rawVal.map(String).filter(Boolean) : [];
      replacements[field.key] = arr.join('، ');
      protectedTokens.push(...arr);
    } else if (field.type === 'staff_single') {
      const token = isStaffSelectionValue(rawVal) ? rawVal : String(rawVal).trim();
      const matched = resolveStaffSelection(token, staffEntries);
      if (!matched) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `المنتسب المحدد في «${field.label}» غير موجود في قاعدة بيانات المنتسبين المعتمدة.`,
        });
        continue;
      }
      if (matched.needsReview) {
        warnings.push(
          `تنبيه: الرقم الوظيفي للمنتسب «${matched.name}» موسوم للمراجعة (تحقق من عدم التكرار).`,
        );
      }
      collectedStaffNames.push(matched.name);
      const formattedFull = formatApprovedStaffEntry(matched);
      const formattedInline = formatApprovedStaffInline(matched);
      replacements[field.key] = formattedFull;
      replacements[`${field.key}_inline`] = formattedInline;
      replacements[`${field.key}_name`] = matched.name;
      replacements[`${field.key}_id`] = matched.employeeId;
      protectedTokens.push(formattedFull, formattedInline, matched.name);
      if (matched.employeeId) protectedTokens.push(matched.employeeId);
    } else if (field.type === 'staff_multiple') {
      const tokens = Array.isArray(rawVal)
        ? rawVal.filter((item): item is string | StaffSelectionValue =>
            isStaffSelectionValue(item) ? Boolean(item.name.trim()) : Boolean(String(item).trim()),
          )
        : [];
      const lines: string[] = [];
      tokens.forEach((tok, idx) => {
        const matched = resolveStaffSelection(tok, staffEntries);
        if (!matched) {
          const displayTok = isStaffSelectionValue(tok) ? tok.name : String(tok);
          errors.push({
            key: field.key,
            label: field.label,
            message: `المنتسب (${displayTok}) غير موجود في قاعدة بيانات المنتسبين المعتمدة.`,
          });
          return;
        }
        if (matched.needsReview) {
          warnings.push(
            `تنبيه: الرقم الوظيفي للمنتسب «${matched.name}» موسوم للمراجعة.`,
          );
        }
        collectedStaffNames.push(matched.name);
        const formattedFull = formatApprovedStaffEntry(matched);
        protectedTokens.push(formattedFull, matched.name);
        if (matched.employeeId) protectedTokens.push(matched.employeeId);
        lines.push(`${idx + 1}- ${formattedFull}`);
      });
      replacements[field.key] = lines.join('\n');
    } else if (field.type === 'currency') {
      const cVal = rawVal as CurrencyFieldValue;
      const cleanAmt = normalizeNumericInput(cVal.amount);
      if (!/^\d+(?:\.\d{1,3})?$/.test(cleanAmt)) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `المبلغ المالي في «${field.label}» غير صالح.`,
        });
        continue;
      }
      const unit = cVal.currencyUnit || 'دينار عراقي';
      const expectedWords = numberToArabicCurrencyWords(cleanAmt, unit);
      const userWords = (cVal.words || '').trim();
      if (userWords && normAr(userWords) !== normAr(expectedWords)) {
        errors.push({
          key: field.key,
          label: field.label,
          message: `المبلغ كتابةً في «${field.label}» لا يطابق المبلغ الرقمي (${formatMoneyDigits(cleanAmt)} = ${expectedWords}).`,
        });
        continue;
      }
      const finalWords = userWords || expectedWords;
      const digitsFormatted = formatMoneyDigits(cleanAmt);
      const combinedMoney = `${digitsFormatted} دينار (${finalWords})`;
      replacements[field.key] = combinedMoney;
      replacements[`${field.key}_digits`] = digitsFormatted;
      replacements[`${field.key}_words`] = finalWords;
      protectedTokens.push(combinedMoney, digitsFormatted, finalWords);
    } else if (field.type === 'line_items') {
      const rows = (Array.isArray(rawVal) ? rawVal : []) as LineItemFieldRow[];
      const validRows = rows.filter((r) => r.description.trim() || r.amount.trim());
      if (validRows.length === 0) {
        if (field.required) {
          errors.push({
            key: field.key,
            label: field.label,
            message: `أضف عنصراً واحداً على الأقل في «${field.label}».`,
          });
        }
        replacements[field.key] = '';
        continue;
      }
      let total = 0;
      const formattedLines: string[] = [];
      for (let i = 0; i < validRows.length; i++) {
        const row = validRows[i];
        const qty = Number(normalizeNumericInput(row.quantity || '1'));
        const amt = Number(normalizeNumericInput(row.amount || '0'));
        if (!row.description.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(amt) || amt < 0) {
          errors.push({
            key: field.key,
            label: field.label,
            message: `تحقق من بيانات السطر (${i + 1}) في «${field.label}».`,
          });
          continue;
        }
        const rowSum = qty * amt;
        total += rowSum;
        const rowSumFormatted = formatMoneyDigits(String(rowSum));
        const cleanDesc = proofreadFreeTextField(row.description.trim(), protectedTokens, true);
        protectedTokens.push(String(qty), rowSumFormatted);
        formattedLines.push(
          `${i + 1}- ${cleanDesc} — العدد (${qty}) — المبلغ (${rowSumFormatted} دينار)`,
        );
      }
      const totalStr = String(Math.round(total * 1000) / 1000);
      const totalFormatted = formatMoneyDigits(totalStr);
      const totalWords = numberToArabicCurrencyWords(totalStr);
      replacements[field.key] = formattedLines.join('\n');
      replacements[`${field.key}_total`] = totalFormatted;
      replacements[`${field.key}_total_words`] = totalWords;
      protectedTokens.push(totalFormatted, totalWords);
    } else if (field.type === 'attachments') {
      const files = (Array.isArray(rawVal) ? rawVal : []) as AttachmentFieldItem[];
      files.forEach((f) => {
        if (f.name) protectedTokens.push(f.name);
      });
      replacements[field.key] =
        files.length > 0
          ? files.map((f, idx) => `${idx + 1}- ${f.name}`).join('\n')
          : '';
    }
  }

  // Proofread user free-text fields now that all protected entities are collected
  for (const fk of freeTextFieldKeys) {
    if (replacements[fk]) {
      replacements[fk] = proofreadFreeTextField(replacements[fk], protectedTokens, false);
    }
  }

  // Optional deterministic dispatch/duration helper when template explicitly defines start_date + duration_days
  const startDateRaw = values['start_date'];
  const durationRaw = values['duration_days'];
  if (typeof startDateRaw === 'string' && typeof durationRaw === 'string') {
    const startParsed = formatTemplateDateValue(startDateRaw);
    const daysNum = Number(normalizeNumericInput(durationRaw));
    if (startParsed && Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 365) {
      try {
        const calc = calculateInclusiveReturnDate(startParsed.isoDate, daysNum);
        replacements['return_date'] = calc.returnDate.dateFormatted;
        replacements['return_weekday'] = calc.returnDate.weekdayName;
        replacements['dispatch_duration_text'] = calc.requiredWording;
        protectedTokens.push(
          calc.returnDate.dateFormatted,
          calc.returnDate.weekdayName,
          calc.requiredWording,
        );
      } catch {
        // leave unpopulated if calculation fails
      }
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      warnings,
      renderedText: '',
      staffNames: collectedStaffNames,
      letterNumber: detectedLetterNumber,
    };
  }

  // Deterministic placeholder replacement — preserves exact boilerplate order & layout
  let rendered = template.bodyTemplate.replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (_match, key: string) => {
      if (Object.prototype.hasOwnProperty.call(replacements, key)) {
        return replacements[key];
      }
      return '';
    },
  );

  // Clean up redundant empty lines left by hidden optional fields while keeping paragraph rhythm
  rendered = rendered
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Unified proofreading & sensitive-data safety verification after merging all fields
  const verifiedOutput = proofreadGeneratedLetter(rendered, protectedTokens, false);

  return {
    valid: true,
    errors: [],
    warnings,
    renderedText: verifiedOutput.text,
    staffNames: Array.from(new Set(collectedStaffNames)),
    letterNumber: detectedLetterNumber,
  };
}
