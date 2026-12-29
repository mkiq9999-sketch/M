import type { StaffEntry } from '../types';
import { normAr } from './retrieval';
import {
  proofreadFreeTextField,
  proofreadGeneratedLetter,
} from './arabicProofreader';
import { runCentralVerificationGate } from './verificationGate';

export type EndorsementModelType = 'service_continuity' | 'no_family_allowance';

export const ENDORSEMENT_DESTINATIONS_STORAGE_KEY =
  'sadeed_endorsement_destinations_v1';
export const MAX_SAVED_DESTINATIONS = 60;

export interface EndorsementBuildResult {
  valid: boolean;
  text: string;
  missingFields: string[];
  errorMessage: string;
  warnings: string[];
}

export interface ServiceContinuityInput {
  selectedStaff: StaffEntry | null;
  destination: string;
}

export interface NoFamilyAllowanceInput {
  selectedStaff: StaffEntry | null;
  wifeName: string;
  destination: string;
}

export function normalizeEndorsementInput(value: string): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateSelectedStaff(selectedStaff: StaffEntry | null): {
  name: string;
  employeeId: string;
  missingField: string | null;
} {
  const cleanName = normalizeEndorsementInput(selectedStaff?.name ?? '');
  const cleanId = normalizeEndorsementInput(selectedStaff?.employeeId ?? '');

  if (!selectedStaff || !cleanName) {
    return { name: '', employeeId: '', missingField: 'اسم المنتسب' };
  }

  if (!cleanId || cleanId === '-' || cleanId === '—') {
    return {
      name: cleanName,
      employeeId: '',
      missingField: 'الرقم الوظيفي للمنتسب',
    };
  }

  return { name: cleanName, employeeId: cleanId, missingField: null };
}

function formatMissingFieldsError(missingFields: string[]): string {
  if (missingFields.length === 0) return '';
  if (missingFields.length === 1) {
    return `يرجى استكمال حقل «${missingFields[0]}» قبل إنشاء النص النهائي.`;
  }
  const formatted = missingFields.map((f) => `«${f}»`).join('، ');
  return `يرجى استكمال الحقول المطلوبة التالية قبل إنشاء النص النهائي: ${formatted}.`;
}

/**
 * النموذج الأول: تأييد استمرارية بالخدمة (كليشة رسمية ثابتة دون أي تدخل من الذكاء الاصطناعي)
 */
export function buildServiceContinuityEndorsement(
  input: ServiceContinuityInput,
): EndorsementBuildResult {
  const missingFields: string[] = [];

  const staffCheck = validateSelectedStaff(input.selectedStaff);
  if (staffCheck.missingField) {
    missingFields.push(staffCheck.missingField);
  }

  const rawDestination = normalizeEndorsementInput(input.destination);
  if (!rawDestination) {
    missingFields.push('الجهة الموجه إليها الكتاب');
  }

  if (missingFields.length > 0) {
    return {
      valid: false,
      text: '',
      missingFields,
      errorMessage: formatMissingFieldsError(missingFields),
      warnings: [],
    };
  }

  const protectedIdentity = [staffCheck.name, staffCheck.employeeId].filter(Boolean);
  const cleanDestination = proofreadFreeTextField(rawDestination, protectedIdentity, true);
  const rawText = `يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر لإصدار كتاب تأييد استمرارية بالخدمة للسيد (${staffCheck.name} / الرقم الوظيفي (${staffCheck.employeeId}))، معنون إلى (${cleanDestination})، يؤيد استمراره بالعمل لدى العتبة الحسينية المقدسة.`;
  const proofreadFinal = proofreadGeneratedLetter(
    rawText,
    [...protectedIdentity, cleanDestination],
    true,
  );
  const gateCheck = runCentralVerificationGate({
    source: 'admin_endorsement',
    intent: 'write',
    text: proofreadFinal.text,
    selectedStaff: input.selectedStaff
      ? [
          {
            name: staffCheck.name,
            employeeId: staffCheck.employeeId,
            needsReview: input.selectedStaff.needsReview,
          },
        ]
      : undefined,
    protectedTokens: [...protectedIdentity, cleanDestination],
  });

  const combinedWarnings = Array.from(
    new Set([...proofreadFinal.warnings, ...gateCheck.warnings]),
  );

  if (!gateCheck.passed) {
    return {
      valid: false,
      text: '',
      missingFields: [],
      errorMessage: gateCheck.issues[0] || 'تعذّر التحقق من صحة كتاب التأييد.',
      warnings: combinedWarnings,
    };
  }

  return {
    valid: true,
    text: gateCheck.finalText,
    missingFields: [],
    errorMessage: '',
    warnings: combinedWarnings,
  };
}

/**
 * النموذج الثاني: تأييد عدم استلام مخصصات زوجية وأطفال (كليشة رسمية ثابتة مع تصحيح لغوي مركزي)
 */
export function buildNoFamilyAllowanceEndorsement(
  input: NoFamilyAllowanceInput,
): EndorsementBuildResult {
  const missingFields: string[] = [];

  const staffCheck = validateSelectedStaff(input.selectedStaff);
  if (staffCheck.missingField) {
    missingFields.push(staffCheck.missingField);
  }

  const cleanWifeName = normalizeEndorsementInput(input.wifeName);
  if (!cleanWifeName) {
    missingFields.push('اسم الزوجة');
  }

  const rawDestination = normalizeEndorsementInput(input.destination);
  if (!rawDestination) {
    missingFields.push('مكان عمل الزوجة (الجهة الموجه إليها الكتاب)');
  }

  if (missingFields.length > 0) {
    return {
      valid: false,
      text: '',
      missingFields,
      errorMessage: formatMissingFieldsError(missingFields),
      warnings: [],
    };
  }

  const protectedIdentity = [
    staffCheck.name,
    staffCheck.employeeId,
    cleanWifeName,
  ].filter(Boolean);
  const cleanDestination = proofreadFreeTextField(rawDestination, protectedIdentity, true);
  const rawText = `يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر لإصدار كتاب تأييد للسيد (${staffCheck.name} / الرقم الوظيفي (${staffCheck.employeeId}))، معنون إلى (${cleanDestination})، يؤيد فيه عدم استلامه مخصصات الزوجية والأطفال، كون زوجته الأخت (${cleanWifeName}) موظفة في الدائرة أعلاه، وتستلم المخصصات المذكورة.`;
  const proofreadFinal = proofreadGeneratedLetter(
    rawText,
    [...protectedIdentity, cleanDestination],
    true,
  );
  const gateCheck = runCentralVerificationGate({
    source: 'admin_endorsement',
    intent: 'write',
    text: proofreadFinal.text,
    selectedStaff: input.selectedStaff
      ? [
          {
            name: staffCheck.name,
            employeeId: staffCheck.employeeId,
            needsReview: input.selectedStaff.needsReview,
          },
        ]
      : undefined,
    protectedTokens: [...protectedIdentity, cleanDestination],
  });

  const combinedWarnings = Array.from(
    new Set([...proofreadFinal.warnings, ...gateCheck.warnings]),
  );

  if (!gateCheck.passed) {
    return {
      valid: false,
      text: '',
      missingFields: [],
      errorMessage: gateCheck.issues[0] || 'تعذّر التحقق من صحة كتاب التأييد.',
      warnings: combinedWarnings,
    };
  }

  return {
    valid: true,
    text: gateCheck.finalText,
    missingFields: [],
    errorMessage: '',
    warnings: combinedWarnings,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Saved Destinations Persistence & Suggestions
// ─────────────────────────────────────────────────────────────────────────────

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function getDefaultBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage restriction
  }
  return null;
}

export function dedupeDestinations(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = normalizeEndorsementInput(item);
    if (!clean) continue;
    const key = normAr(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_SAVED_DESTINATIONS) break;
  }
  return out;
}

export function loadSavedDestinations(
  storage: StorageLike | null = getDefaultBrowserStorage(),
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(ENDORSEMENT_DESTINATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const strings = parsed.filter((x): x is string => typeof x === 'string');
    return dedupeDestinations(strings);
  } catch {
    return [];
  }
}

export function upsertDestinationInList(
  list: string[],
  destination: string,
): string[] {
  const clean = normalizeEndorsementInput(destination);
  if (!clean) return dedupeDestinations(list);
  const targetKey = normAr(clean);
  const filtered = list.filter((item) => normAr(normalizeEndorsementInput(item)) !== targetKey);
  return dedupeDestinations([clean, ...filtered]);
}

export function persistSavedDestination(
  destination: string,
  storage: StorageLike | null = getDefaultBrowserStorage(),
): string[] {
  const current = loadSavedDestinations(storage);
  const updated = upsertDestinationInList(current, destination);
  if (storage) {
    try {
      storage.setItem(ENDORSEMENT_DESTINATIONS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore quota error
    }
  }
  return updated;
}

export function removeDestinationFromList(
  list: string[],
  destination: string,
): string[] {
  const targetKey = normAr(normalizeEndorsementInput(destination));
  if (!targetKey) return list;
  return list.filter((item) => normAr(normalizeEndorsementInput(item)) !== targetKey);
}

export function deleteSavedDestination(
  destination: string,
  storage: StorageLike | null = getDefaultBrowserStorage(),
): string[] {
  const current = loadSavedDestinations(storage);
  const updated = removeDestinationFromList(current, destination);
  if (storage) {
    try {
      storage.setItem(ENDORSEMENT_DESTINATIONS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore quota error
    }
  }
  return updated;
}

export function filterDestinationSuggestions(
  list: string[],
  query: string,
): string[] {
  const cleanQuery = normalizeEndorsementInput(query);
  if (!cleanQuery) return list;
  const normQuery = normAr(cleanQuery);
  if (!normQuery) return list;
  return list.filter((item) => normAr(item).includes(normQuery));
}
