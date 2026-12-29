import type {
  DispatchDelegateItem,
  StaffEntry,
  VehicleRecord,
} from '../types.ts';
import {
  calculateInclusiveReturnDate,
  parseIsoCalendarDate,
  type ArabicWeekday,
} from './baghdadTime.ts';
import { normAr } from './retrieval.ts';
import { resolveStaffSelection } from './templateEngine.ts';
import {
  proofreadFreeTextField,
  proofreadGeneratedLetter,
} from './arabicProofreader.ts';
import { runCentralVerificationGate } from './verificationGate.ts';

export interface GovernorateOption {
  label: string;
  aliases?: string;
}

export const IRAQ_DISPATCH_DESTINATIONS: GovernorateOption[] = [
  { label: 'بغداد', aliases: 'العاصمة' },
  { label: 'كربلاء المقدسة', aliases: 'كربلاء' },
  { label: 'قضاء عين التمر', aliases: 'عين التمر شثاثة كربلاء' },
  { label: 'النجف الأشرف', aliases: 'النجف' },
  { label: 'بابل', aliases: 'الحلة' },
  { label: 'البصرة', aliases: 'بصرة' },
  { label: 'ذي قار', aliases: 'الناصرية ذي قار' },
  { label: 'ميسان', aliases: 'العمارة' },
  { label: 'المثنى', aliases: 'السماوة' },
  { label: 'القادسية', aliases: 'الديوانية قادسية' },
  { label: 'واسط', aliases: 'الكوت' },
  { label: 'ديالى', aliases: 'بعقوبة' },
  { label: 'الأنبار', aliases: 'الرمادي الفلوجة انبار' },
  { label: 'صلاح الدين', aliases: 'تكريت سامراء' },
  { label: 'كركوك', aliases: 'التأميم' },
  { label: 'نينوى', aliases: 'الموصل' },
  { label: 'أربيل', aliases: 'اربيل هولير' },
  { label: 'السليمانية', aliases: 'سليمانية' },
  { label: 'دهوك', aliases: 'زاخو' },
];

export const DISPATCH_DURATION_OPTIONS: number[] = Array.from(
  { length: 100 },
  (_, idx) => idx + 1,
);

export function searchDispatchDestinations(query: string): GovernorateOption[] {
  const q = normAr(query);
  if (!q) return IRAQ_DISPATCH_DESTINATIONS;
  return IRAQ_DISPATCH_DESTINATIONS.filter((item) => {
    const hay = normAr(`${item.label} ${item.aliases || ''}`);
    return hay.includes(q);
  });
}

export function normalizePlateToken(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\s\-_/\\]+/g, '')
    .trim()
    .toUpperCase();
}

export function findRegisteredVehicleByPlate(
  plateInput: string,
  vehicles: VehicleRecord[],
): VehicleRecord | null {
  const target = normalizePlateToken(plateInput);
  if (!target) return null;
  return (
    vehicles.find((v) => normalizePlateToken(v.plateNumber) === target) ?? null
  );
}

export function searchRegisteredVehiclesByPlate(
  plateInput: string,
  vehicles: VehicleRecord[],
  limit = 50,
): VehicleRecord[] {
  const raw = String(plateInput || '').trim();
  const targetPlate = normalizePlateToken(raw);
  const targetText = normAr(raw);
  if (!targetPlate && !targetText) {
    return vehicles.slice(0, limit);
  }
  return vehicles
    .filter((v) => {
      const plateHit =
        Boolean(targetPlate) && normalizePlateToken(v.plateNumber).includes(targetPlate);
      const typeHit =
        Boolean(targetText) && normAr(v.vehicleType).includes(targetText);
      return plateHit || typeHit;
    })
    .slice(0, limit);
}

export function parsePositiveDurationDays(raw: string): {
  valid: boolean;
  days: number | null;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: false, days: null, error: 'اختر مدة الإيفاد بالأيام.' };
  }
  const western = trimmed
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

  if (!/^\d+$/.test(western)) {
    return {
      valid: false,
      days: null,
      error: 'مدة الإيفاد تقبل الأرقام الصحيحة الموجبة فقط (1 فأكثر).',
    };
  }
  const num = Number(western);
  if (!Number.isInteger(num) || num < 1) {
    return {
      valid: false,
      days: null,
      error: 'مدة الإيفاد يجب أن تكون يوماً واحداً على الأقل.',
    };
  }
  if (num > 365) {
    return {
      valid: false,
      days: null,
      error: 'مدة الإيفاد يجب أن لا تتجاوز 365 يوماً.',
    };
  }
  return { valid: true, days: num };
}

export function formatGovernoratePhrase(rawGov: string): string {
  const trimmed = rawGov.trim();
  if (!trimmed) return '';
  if (/^قضاء\s+/u.test(trimmed)) {
    return trimmed;
  }
  const clean = trimmed.replace(/^محافظة\s+/u, '').trim();
  return clean ? `محافظة ${clean}` : '';
}

function stripGovernoratePrefix(rawGov: string): string {
  const trimmed = rawGov.trim();
  if (!trimmed) return '';
  if (/^قضاء\s+/u.test(trimmed)) return trimmed;
  return trimmed.replace(/^محافظة\s+/u, '').trim();
}

export function dedupeGovernorates(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const key = normAr(stripGovernoratePrefix(trimmed));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/**
 * Formats one or more dispatch destinations for the official letter body:
 * - 1 destination  -> "محافظة بابل" / "قضاء عين التمر"
 * - 2+ destinations -> "المحافظات (بابل وواسط والنجف)"
 */
export function formatGovernoratesPhrase(governorates: string[]): string {
  const unique = dedupeGovernorates(governorates);
  if (unique.length === 0) return '';
  if (unique.length === 1) return formatGovernoratePhrase(unique[0]);
  const cleanNames = unique.map((g) => stripGovernoratePrefix(g)).filter(Boolean);
  if (cleanNames.length === 0) return '';
  if (cleanNames.length === 1) return formatGovernoratePhrase(unique[0]);
  return `المحافظات (${cleanNames.join(' و')})`;
}

export interface DispatchPreviewCalculation {
  departure: {
    dateFormatted: string;
    weekdayName: ArabicWeekday;
    isoDate: string;
  };
  returnDate: {
    dateFormatted: string;
    weekdayName: ArabicWeekday;
    isoDate: string;
  };
  sameDayReturn: boolean;
  durationDays: number;
  durationPhrase: string;
  requiredWording: string;
}

export function computeDispatchDatesPreview(
  dispatchDateIso: string,
  durationInput: string,
): DispatchPreviewCalculation | null {
  if (!parseIsoCalendarDate(dispatchDateIso)) return null;
  const dur = parsePositiveDurationDays(durationInput);
  if (!dur.valid || dur.days === null) return null;
  try {
    const calc = calculateInclusiveReturnDate(dispatchDateIso, dur.days);
    return {
      departure: calc.departure,
      returnDate: calc.returnDate,
      sameDayReturn: calc.sameDayReturn,
      durationDays: dur.days,
      durationPhrase: calc.durationPhrase,
      requiredWording: calc.requiredWording,
    };
  } catch {
    return null;
  }
}

export interface BuildDispatchLetterInput {
  governorate: string;
  governorates?: string[];
  dispatchDateIso: string;
  durationInput: string;
  purpose: string;
  delegates: DispatchDelegateItem[];
  vehiclePlate: string;
  vehicleType: string;
  staffEntries: StaffEntry[];
}

export interface BuildDispatchLetterResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  letterText: string;
  dateCalculation: DispatchPreviewCalculation | null;
}

export function buildOfficialDispatchLetter(
  input: BuildDispatchLetterInput,
): BuildDispatchLetterResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const effectiveGovList =
    Array.isArray(input.governorates) && input.governorates.length > 0
      ? dedupeGovernorates(input.governorates)
      : input.governorate.trim()
        ? [input.governorate.trim()]
        : [];
  const govPhrase = formatGovernoratesPhrase(effectiveGovList);
  if (!govPhrase) {
    errors.push('اختر أو اكتب اسم المحافظة أولاً.');
  }

  const parsedDate = parseIsoCalendarDate(input.dispatchDateIso);
  if (!parsedDate) {
    errors.push('اختر تاريخ الإيفاد بشكل صحيح.');
  }

  const durCheck = parsePositiveDurationDays(input.durationInput);
  if (!durCheck.valid || durCheck.days === null) {
    errors.push(durCheck.error || 'مدة الإيفاد غير صالحة.');
  }

  const cleanPurpose = input.purpose.trim();
  if (!cleanPurpose) {
    errors.push('أدخل الغرض من الإيفاد.');
  }

  if (!Array.isArray(input.delegates) || input.delegates.length === 0) {
    errors.push('أضف مكلفاً واحداً على الأقل بالإيفاد.');
  }

  const resolvedDelegates: Array<{
    role: DispatchDelegateItem['role'];
    entry: StaffEntry;
  }> = [];

  input.delegates.forEach((del, idx) => {
    if (!del.staff) {
      errors.push(`اختر اسم المنتسب رقم (${idx + 1}) من قائمة البحث الفوري.`);
      return;
    }
    const matched = resolveStaffSelection(del.staff, input.staffEntries);
    if (!matched) {
      errors.push(
        `المنتسب في الصف رقم (${idx + 1}) غير موجود في قاعدة البيانات المعتمدة.`,
      );
      return;
    }
    if (matched.needsReview || !matched.employeeId) {
      warnings.push(
        `تنبيه: الرقم الوظيفي للمنتسب «${matched.name}» موسوم للمراجعة (تحقق من عدم التكرار).`,
      );
    }
    resolvedDelegates.push({ role: del.role, entry: matched });
  });

  const hasDriver = input.delegates.some((d) => d.role === 'السائق');
  const cleanPlate = input.vehiclePlate.trim();
  const cleanType = input.vehicleType.trim();

  if (hasDriver) {
    if (!cleanPlate) {
      errors.push('أدخل رقم العجلة المخصصة للسائق.');
    }
    if (!cleanType) {
      errors.push('أدخل نوع العجلة المخصصة للسائق.');
    }
  } else if ((cleanPlate && !cleanType) || (!cleanPlate && cleanType)) {
    errors.push('أكمل كلاً من رقم العجلة ونوعها، أو اترك حقلي العجلة فارغين.');
  }

  const dateCalc = computeDispatchDatesPreview(
    input.dispatchDateIso,
    input.durationInput,
  );

  if (errors.length > 0 || !dateCalc) {
    return {
      valid: false,
      errors,
      warnings,
      letterText: '',
      dateCalculation: dateCalc,
    };
  }

  // Proofread free-text purpose while keeping protected destination/vehicle tokens untouched
  const protectedTokens: string[] = [
    govPhrase,
    ...effectiveGovList.map((g) => stripGovernoratePrefix(g)),
    dateCalc.departure.weekdayName,
    dateCalc.departure.dateFormatted,
    dateCalc.returnDate.weekdayName,
    dateCalc.returnDate.dateFormatted,
    dateCalc.requiredWording,
    cleanPlate,
    cleanType,
    ...resolvedDelegates.flatMap((d) => [d.entry.name, d.entry.employeeId]),
  ].filter(Boolean);

  const proofreadPurpose = proofreadFreeTextField(
    cleanPurpose,
    protectedTokens,
    true,
  );

  let assembledLetter = '';

  if (resolvedDelegates.length === 1) {
    const item = resolvedDelegates[0];
    const idSegment =
      item.entry.needsReview || !item.entry.employeeId
        ? 'يرجى مراجعة الرقم الوظيفي'
        : `الرقم الوظيفي (${item.entry.employeeId})`;
    // Inline body format: اللقب (الاسم / الرقم الوظيفي (12345))
    const inlineDelegate = `${item.role} (${item.entry.name} / ${idSegment})`;
    const vehicleClause =
      cleanPlate && cleanType
        ? `، بصحبة العجلة المرقمة (${cleanPlate}) نوع (${cleanType})`
        : '';
    if (item.role === 'السائق' && vehicleClause) {
      assembledLetter = `يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر على إصدار أمر إداري بإيفاد ${inlineDelegate}، بصحبة العجلة المرقمة (${cleanPlate}) نوع (${cleanType})، إلى ${govPhrase}، لغرض ${proofreadPurpose}، وذلك في يوم (${dateCalc.departure.weekdayName}) الموافق (${dateCalc.departure.dateFormatted}) ${dateCalc.requiredWording}.`;
    } else {
      assembledLetter = `يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر على إصدار أمر إداري بإيفاد ${inlineDelegate} إلى ${govPhrase}، لغرض ${proofreadPurpose}، وذلك في يوم (${dateCalc.departure.weekdayName}) الموافق (${dateCalc.departure.dateFormatted}) ${dateCalc.requiredWording}${vehicleClause}.`;
    }
  } else {
    const introLine = `يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر على إصدار أمر إداري بإيفاد السادة المدرجة أسماؤهم أدناه إلى ${govPhrase}، لغرض ${proofreadPurpose}، وذلك في يوم (${dateCalc.departure.weekdayName}) الموافق (${dateCalc.departure.dateFormatted}) ${dateCalc.requiredWording}:`;

    const delegateLines = resolvedDelegates.map((item, idx) => {
      const idSegment =
        item.entry.needsReview || !item.entry.employeeId
          ? 'يرجى مراجعة الرقم الوظيفي'
          : `الرقم الوظيفي (${item.entry.employeeId})`;
      // Numbered list format: الاسم / الرقم الوظيفي (12345) — parentheses around ID only
      const core = `${item.role} ${item.entry.name} / ${idSegment}`;
      const lineBody =
        item.role === 'السائق'
          ? `${core}، بصحبة العجلة المرقمة (${cleanPlate}) نوع (${cleanType}).`
          : `${core}.`;
      return `${idx + 1}- ${lineBody}`;
    });

    const extraVehicleLine =
      !hasDriver && cleanPlate && cleanType
        ? [`بصحبة العجلة المرقمة (${cleanPlate}) نوع (${cleanType}).`]
        : [];

    assembledLetter = [introLine, '', ...delegateLines, ...extraVehicleLine].join('\n');
  }

  const proofreadFinal = proofreadGeneratedLetter(
    assembledLetter,
    protectedTokens,
    false,
  );

  const gateCheck = runCentralVerificationGate({
    source: 'admin_dispatch',
    intent: 'write',
    text: proofreadFinal.text,
    qtype: 'إيفاد',
    dispatch: {
      ...dateCalc,
      isDispatch: true,
      verifiedInclusiveDays: dateCalc.durationDays,
      conflict: false,
      missingDeparture: false,
    },
    selectedStaff: resolvedDelegates.map((d) => ({
      name: d.entry.name,
      employeeId: d.entry.employeeId,
      needsReview: d.entry.needsReview,
      roleTitle: d.role,
    })),
    expectedFacts: {
      dates: [
        dateCalc.departure.dateFormatted,
        ...(dateCalc.returnDate ? [dateCalc.returnDate.dateFormatted] : []),
      ],
      weekdays: [dateCalc.departure.weekdayName],
      governorates: effectiveGovList.map((g) => stripGovernoratePrefix(g)).filter(Boolean),
    },
    protectedTokens,
  });

  const allWarnings = Array.from(
    new Set([...warnings, ...proofreadFinal.warnings, ...gateCheck.warnings]),
  );

  if (!gateCheck.passed) {
    return {
      valid: false,
      errors: gateCheck.issues,
      warnings: allWarnings,
      letterText: '',
      dateCalculation: dateCalc,
    };
  }

  return {
    valid: true,
    errors: [],
    warnings: allWarnings,
    letterText: gateCheck.finalText,
    dateCalculation: dateCalc,
  };
}

export interface ParsedNaturalDispatch {
  governorate: string;
  durationInput: string;
  purpose: string;
  delegates: DispatchDelegateItem[];
  vehiclePlate: string;
  vehicleType: string;
  extractedNames: string[];
  missingFields: string[];
}

export function parseNaturalDispatchText(
  text: string,
  staffEntries: StaffEntry[],
): ParsedNaturalDispatch {
  const clean = text.trim();
  const norm = normAr(clean);

  // 1. Governorate search
  let matchedGov = '';
  for (const gov of IRAQ_DISPATCH_DESTINATIONS) {
    const govNorm = normAr(gov.label);
    const aliasNorm = normAr(gov.aliases || '');
    if (
      norm.includes(govNorm) ||
      (aliasNorm && aliasNorm.split(' ').some((a) => a.length >= 3 && norm.includes(a)))
    ) {
      matchedGov = gov.label;
      break;
    }
  }

  // 2. Duration search
  let durationStr = '1';
  if (/يومين|يومان/.test(norm)) durationStr = '2';
  else if (/ثلاثة ايام|ثلاث ايام|3 ايام/.test(norm)) durationStr = '3';
  else if (/ربعة ايام|اربعة ايام|4 ايام/.test(norm)) durationStr = '4';
  else if (/خمسه ايام|خمسة ايام|5 ايام/.test(norm)) durationStr = '5';
  else if (/اسبوع|٧ ايام|7 ايام/.test(norm)) durationStr = '7';
  else {
    const numMatch = clean.match(/(\d+)\s*(?:يوم|ايام|أيام)/);
    if (numMatch && numMatch[1]) {
      durationStr = numMatch[1];
    }
  }

  // 3. Purpose extraction
  let purpose = '';
  const pMatch = clean.match(/(?:لغرض|بهدف|بسبب|من أجل|بصدد)\s+([^,.\n]+(?:,\s*[^,.\n]+)?)/u);
  if (pMatch && pMatch[1]) {
    purpose = pMatch[1].trim();
  } else {
    purpose = 'المشاركة في النشاطات والمهام الرسمية المكلف بها';
  }

  // 4. Staff name matching
  const foundDelegates: DispatchDelegateItem[] = [];
  const extractedNames: string[] = [];

  for (const entry of staffEntries) {
    const entryNameNorm = normAr(entry.name);
    const staffTokens = entryNameNorm.split(' ').filter(Boolean);
    let matched = false;
    if (norm.includes(entryNameNorm)) {
      matched = true;
    } else if (staffTokens.length >= 2) {
      const first = staffTokens[0];
      const last = staffTokens[staffTokens.length - 1];
      if (norm.includes(first) && norm.includes(last)) {
        matched = true;
      }
    }
    if (matched) {
      extractedNames.push(entry.name);
      const role =
        norm.includes('سائق') && norm.indexOf(entryNameNorm) < norm.indexOf('سائق') + 15
          ? 'السائق'
          : 'السيد';
      foundDelegates.push({
        id: 'DEL_' + Math.random().toString(36).slice(2, 8),
        role,
        staff: { name: entry.name, employeeId: entry.employeeId },
      });
    }
  }

  const missingFields: string[] = [];
  if (!matchedGov) missingFields.push('المحافظة');
  if (foundDelegates.length === 0) missingFields.push('أسماء المنتسبين');

  return {
    governorate: matchedGov,
    durationInput: durationStr,
    purpose,
    delegates: foundDelegates.length > 0 ? foundDelegates : [{ id: 'DEL_DEFAULT', role: 'السيد', staff: '' }],
    vehiclePlate: '',
    vehicleType: '',
    extractedNames,
    missingFields,
  };
}
