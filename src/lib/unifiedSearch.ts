import type { StaffEntry, VehicleRecord } from '../types.ts';

/**
 * Convert Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII digits (0-9).
 */
export function normalizeSearchDigits(input: string): string {
  return String(input ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

/**
 * Normalize Arabic text strictly for search matching without ever mutating
 * the stored official record shown in UI or printed in official letters.
 *
 * Handles:
 * - Arabic-Indic / Persian digits -> ASCII digits
 * - Diacritics (harakat) & tatweel (ـ) removal
 * - Alef / hamza forms (أ إ آ ٱ -> ا), ؤ -> و, ئ -> ي
 * - Ya / alef maqsura (ى -> ي)
 * - Ta marbuta / ha (ة -> ه)
 * - Iraqi common orthographic interchange (ض / ظ -> ض)
 */
export function normalizeSearchArabic(input: string): string {
  return normalizeSearchDigits(input)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ظ/g, 'ض')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Expand/split common compound Arabic names so spaced and joined spellings
 * match interchangeably (e.g. "عبد الله" <-> "عبدالله", "نور الدين" <-> "نورالدين").
 */
export function splitCompoundArabicNames(normalized: string): string {
  return normalized
    .replace(/(^|\s)عبد(?=ال|الله|اله|رحمن|رحيم|حسين|حسن|علي|رضا|زهرا|امير|كاظم|كريم|عزيز|نبي|وهاب|جبار|ستار|قادر|رزاق|مهدي|عباس|محمد|ساده|رسول|مطلب|لطيف|حميد|مجيد|غني|خالق|فتاح|واحد|سلام|مالك|باقي|هادي|عظيم|حليم|منعم|جليل|رحيم|نافع|قوي|سميع|بصير|خضر)/g, '$1عبد ')
    .replace(/(^|\s)ابو(?=ال|بكر|طالب|تراب|الفضل|القاسم|حسن|حسين|علي|جعفر|ذر|هشام)/g, '$1ابو ')
    .replace(/(^|\s)ام(?=ال|كلثوم|بنين)/g, '$1ام ')
    .replace(/([^\s])الدين(?=\s|$)/g, '$1 الدين')
    .replace(/([^\s])الاسلام(?=\s|$)/g, '$1 الاسلام')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canonical normalized name key suitable for deduplication and matching.
 */
export function normalizeSearchNameKey(name: string): string {
  return splitCompoundArabicNames(normalizeSearchArabic(name));
}

export function getStaffDedupeKey(
  entry: Pick<StaffEntry, 'name' | 'employeeId'>,
): string {
  const normName = normalizeSearchNameKey(entry.name);
  const normId = normalizeSearchDigits(entry.employeeId).trim();
  return `${normName}::${normId}`;
}

export function normalizeVehiclePlate(raw: string): string {
  return normalizeSearchDigits(raw)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\s\-_/\\]+/g, '')
    .trim()
    .toUpperCase();
}

export interface SearchStaffOptions {
  /** Maximum results to return. Pass 0 or Infinity for no limit (e.g. full table). */
  limit?: number;
  /** Exclude already-selected keys (from getStaffDedupeKey). */
  excludeKeys?: ReadonlySet<string>;
  /** Filter by review status. */
  statusFilter?: 'all' | 'confirmed' | 'review';
  /** When true and query is empty, return all matching filtered entries. */
  includeAllWhenEmpty?: boolean;
  /** When true, also match against entry.status text (used in Data Management). */
  matchStatus?: boolean;
}

interface IndexedStaffEntry {
  entry: StaffEntry;
  dedupeKey: string;
  normName: string;
  compactName: string;
  nameTokens: string[];
  normId: string;
  normStatus: string;
}

function indexStaffEntry(entry: StaffEntry): IndexedStaffEntry {
  const normName = normalizeSearchNameKey(entry.name);
  const compactName = normName.replace(/\s+/g, '');
  const nameTokens = normName.split(' ').filter(Boolean);
  const normId = normalizeSearchDigits(entry.employeeId).trim();
  const normStatus = normalizeSearchArabic(entry.status || '');
  return {
    entry,
    dedupeKey: `${normName}::${normId}`,
    normName,
    compactName,
    nameTokens,
    normId,
    normStatus,
  };
}

function scoreStaffEntry(
  item: IndexedStaffEntry,
  normQ: string,
  compactQ: string,
  qTokens: string[],
  isPureNumericQ: boolean,
  matchStatus: boolean,
): number {
  const { normName, compactName, nameTokens, normId, normStatus } = item;

  // 1. Exact ID match
  if (normId && normId === compactQ) return 100;

  // 2. Exact normalized full name match (handles spacing / hamza / compound forms)
  if (normName === normQ || (compactQ.length >= 2 && compactName === compactQ)) {
    return 98;
  }

  // 3. Employee ID prefix match
  if (isPureNumericQ && normId && normId.startsWith(compactQ)) return 88;

  // 4. Full name prefix match
  if (normName.startsWith(normQ) || (compactQ.length >= 3 && compactName.startsWith(compactQ))) {
    return 84;
  }

  // 5. All tokens match word prefixes in order (e.g. "علي حسين" matches "علي حسين محمد ...")
  if (qTokens.length > 0) {
    let searchFrom = 0;
    let allInOrderPrefix = true;
    for (const qt of qTokens) {
      let foundAt = -1;
      for (let i = searchFrom; i < nameTokens.length; i++) {
        if (nameTokens[i].startsWith(qt)) {
          foundAt = i;
          break;
        }
      }
      if (foundAt === -1) {
        allInOrderPrefix = false;
        break;
      }
      searchFrom = foundAt + 1;
    }
    if (allInOrderPrefix) {
      // Slightly prefer queries starting at the very first name token
      return nameTokens[0]?.startsWith(qTokens[0]) ? 80 : 76;
    }
  }

  // 6. Contiguous phrase or compact match anywhere in full name
  if (normName.includes(normQ)) {
    return 72;
  }
  if (compactQ.length >= 3 && compactName.includes(compactQ)) {
    return 70;
  }

  // 7. All query tokens match word prefixes in any order
  if (
    qTokens.length > 1 &&
    qTokens.every(
      (qt) =>
        nameTokens.some((nt) => nt.startsWith(qt)) ||
        (Boolean(normId) && normId.includes(qt)),
    )
  ) {
    return 66;
  }

  // 8. Numeric ID substring match (only when query has at least 2 digits to avoid noise)
  if (isPureNumericQ && compactQ.length >= 2 && normId && normId.includes(compactQ)) {
    return 62;
  }

  // 9. Every query token appears somewhere inside the name or ID (handles mid-string search)
  if (
    qTokens.length > 1 &&
    qTokens.every(
      (qt) => normName.includes(qt) || (Boolean(normId) && normId.includes(qt)),
    )
  ) {
    return 56;
  }

  // 10. Optional status match for Data Management table filtering
  if (matchStatus && normStatus && normStatus.includes(normQ)) {
    return 40;
  }

  return 0;
}

/**
 * Deduplicate and search staff entries using the single canonical Arabic/ID
 * matching engine. Never auto-guesses or mutates official names or IDs.
 */
export function searchStaffEntries(
  entries: StaffEntry[],
  query: string,
  options: SearchStaffOptions = {},
): StaffEntry[] {
  const {
    limit = 25,
    excludeKeys,
    statusFilter = 'all',
    includeAllWhenEmpty = false,
    matchStatus = false,
  } = options;

  // Deduplicate keeping first occurrence
  const seen = new Set<string>();
  const indexed: IndexedStaffEntry[] = [];
  for (const entry of entries) {
    if (!entry.name || !entry.name.trim()) continue;
    if (statusFilter === 'review' && !entry.needsReview) continue;
    if (statusFilter === 'confirmed' && entry.needsReview) continue;
    const item = indexStaffEntry(entry);
    if (seen.has(item.dedupeKey)) continue;
    seen.add(item.dedupeKey);
    if (excludeKeys?.has(item.dedupeKey)) continue;
    indexed.push(item);
  }

  const rawQ = String(query ?? '').trim();
  if (!rawQ) {
    if (!includeAllWhenEmpty) return [];
    const base = indexed.map((i) => i.entry);
    return limit > 0 && Number.isFinite(limit) ? base.slice(0, limit) : base;
  }

  const normQ = normalizeSearchNameKey(rawQ);
  const compactQ = normQ.replace(/\s+/g, '');
  const qTokens = normQ.split(' ').filter(Boolean);
  if (qTokens.length === 0) {
    if (!includeAllWhenEmpty) return [];
    const base = indexed.map((i) => i.entry);
    return limit > 0 && Number.isFinite(limit) ? base.slice(0, limit) : base;
  }

  const isPureNumericQ = /^\d+$/.test(compactQ);
  const scored: Array<{ entry: StaffEntry; score: number }> = [];

  for (const item of indexed) {
    const score = scoreStaffEntry(
      item,
      normQ,
      compactQ,
      qTokens,
      isPureNumericQ,
      matchStatus,
    );
    if (score > 0) {
      scored.push({ entry: item.entry, score });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'ar'),
  );

  const sorted = scored.map((s) => s.entry);
  return limit > 0 && Number.isFinite(limit) ? sorted.slice(0, limit) : sorted;
}

export interface SearchVehicleOptions {
  limit?: number;
  includeAllWhenEmpty?: boolean;
  includeNotes?: boolean;
}

/**
 * Find exact vehicle match by plate number (ignores digits script and separators).
 */
export function findExactVehicleByPlate(
  plateInput: string,
  vehicles: VehicleRecord[],
): VehicleRecord | null {
  const target = normalizeVehiclePlate(plateInput);
  if (!target) return null;
  return (
    vehicles.find((v) => normalizeVehiclePlate(v.plateNumber) === target) ?? null
  );
}

/**
 * Deduplicate and search vehicles by plate number or vehicle type using the
 * unified Arabic/digit normalization rules.
 */
export function searchVehicleRecords(
  vehicles: VehicleRecord[],
  query: string,
  options: SearchVehicleOptions = {},
): VehicleRecord[] {
  const {
    limit = 50,
    includeAllWhenEmpty = true,
    includeNotes = false,
  } = options;

  const seen = new Set<string>();
  const uniqueVehicles: VehicleRecord[] = [];
  for (const v of vehicles) {
    const key = normalizeVehiclePlate(v.plateNumber);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueVehicles.push(v);
  }

  const rawQ = String(query ?? '').trim();
  if (!rawQ) {
    if (!includeAllWhenEmpty) return [];
    return limit > 0 && Number.isFinite(limit)
      ? uniqueVehicles.slice(0, limit)
      : uniqueVehicles;
  }

  const qPlate = normalizeVehiclePlate(rawQ);
  const qText = normalizeSearchArabic(rawQ);
  const qTokens = qText.split(' ').filter(Boolean);

  if (!qPlate && qTokens.length === 0) {
    if (!includeAllWhenEmpty) return [];
    return limit > 0 && Number.isFinite(limit)
      ? uniqueVehicles.slice(0, limit)
      : uniqueVehicles;
  }

  const scored: Array<{ vehicle: VehicleRecord; score: number }> = [];

  for (const v of uniqueVehicles) {
    const vPlate = normalizeVehiclePlate(v.plateNumber);
    const vType = normalizeSearchArabic(v.vehicleType);
    const vTypeCompact = vType.replace(/\s+/g, '');
    const vTypeTokens = vType.split(' ').filter(Boolean);
    const vNotes = includeNotes ? normalizeSearchArabic(v.notes || '') : '';
    const qCompact = qText.replace(/\s+/g, '');

    let score = 0;

    if (qPlate && vPlate === qPlate) {
      score = 100;
    } else if (qPlate && vPlate.startsWith(qPlate)) {
      score = 88;
    } else if (qText && vType === qText) {
      score = 84;
    } else if (qText && vType.startsWith(qText)) {
      score = 78;
    } else if (qPlate && vPlate.includes(qPlate)) {
      score = 72;
    } else if (
      qTokens.length > 0 &&
      qTokens.every((qt) => vTypeTokens.some((vt) => vt.startsWith(qt)))
    ) {
      score = 68;
    } else if (
      (qText && vType.includes(qText)) ||
      (qCompact.length >= 2 && vTypeCompact.includes(qCompact))
    ) {
      score = 62;
    } else if (
      qTokens.length > 1 &&
      qTokens.every(
        (qt) => vType.includes(qt) || vPlate.includes(normalizeVehiclePlate(qt)),
      )
    ) {
      score = 56;
    } else if (includeNotes && qText && vNotes.includes(qText)) {
      score = 45;
    }

    if (score > 0) {
      scored.push({ vehicle: v, score });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.vehicle.vehicleType.localeCompare(b.vehicle.vehicleType, 'ar') ||
      a.vehicle.plateNumber.localeCompare(b.vehicle.plateNumber, 'ar'),
  );

  const sorted = scored.map((s) => s.vehicle);
  return limit > 0 && Number.isFinite(limit) ? sorted.slice(0, limit) : sorted;
}
