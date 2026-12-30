import type { StaffEntry } from '../types.ts';

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigitsToAscii(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
}

function normStaffToken(input: string): string {
  return normalizeDigitsToAscii(input)
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const MISSING_ID_VALUES = new Set(['', '/', '-', '—', '–', 'بلا', 'لا يوجد', 'غير محدد', 'بدون', 'null', 'undefined', 'n/a']);

function cleanEmployeeId(rawId: string): string {
  const normalized = normalizeDigitsToAscii(rawId).trim();
  const compact = normalized.replace(/^[(\s]+|[)\s]+$/g, '').trim();
  if (MISSING_ID_VALUES.has(compact.toLowerCase())) return '';
  if (/^\d+$/.test(compact)) return compact;
  return compact;
}

function parseSingleStaffLine(rawLine: string, lineIndex: number): StaffEntry | null {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) return null;

  let name = '';
  let employeeId = '';
  let explicitStatus = '';

  // Format 1: "الاسم / الرقم الوظيفي (34176)" with optional "| الحالة"
  const slashLabelMatch = line.match(
    /^(.+?)\s*\/\s*(?:الرقم\s+الوظيفي|الرقم\s*الوضيفي|رقم\s+وظيفي|ر\.و\.?)\s*(?:\(([^)]*)\)|[:\-]?\s*([^\s|]+))?(?:\s*\|\s*(.+))?$/u,
  );
  if (slashLabelMatch) {
    name = (slashLabelMatch[1] ?? '').trim();
    const rawId = slashLabelMatch[2] ?? slashLabelMatch[3] ?? '';
    employeeId = cleanEmployeeId(rawId);
    explicitStatus = (slashLabelMatch[4] ?? '').trim();
  } else {
    // Format 2: "الاسم | الرقم الوظيفي | الحالة"
    const pipeParts = line.split('|').map((p) => p.trim());
    if (pipeParts.length >= 2) {
      name = pipeParts[0] ?? '';
      employeeId = cleanEmployeeId(pipeParts[1] ?? '');
      explicitStatus = pipeParts.slice(2).join(' | ').trim();
    } else {
      // Format 3: "الاسم , الرقم الوظيفي , الحالة" (or Arabic comma ،)
      const commaParts = line.split(/[,،]/).map((p) => p.trim());
      if (commaParts.length >= 2) {
        name = commaParts[0] ?? '';
        employeeId = cleanEmployeeId(commaParts[1] ?? '');
        explicitStatus = commaParts.slice(2).join(' | ').trim();
      } else {
        // Format 4: "الاسم / 34176" (only when right-hand side is purely numeric or missing marker)
        const slashSimpleMatch = line.match(/^(.+?)\s*\/\s*([0-9٠-٩۰-۹]+|بلا|لا يوجد|-|\/)\s*$/u);
        if (slashSimpleMatch) {
          name = (slashSimpleMatch[1] ?? '').trim();
          employeeId = cleanEmployeeId(slashSimpleMatch[2] ?? '');
        } else {
          name = line;
          employeeId = '';
        }
      }
    }
  }

  name = name.replace(/\s+/g, ' ').trim();
  if (!name) return null;

  const hasTruncatedToken = name.includes('اللـ') || name.includes('الـ...');
  const status =
    explicitStatus ||
    (hasTruncatedToken
      ? 'بحاجة_مراجعة_الاسم'
      : employeeId
        ? 'مؤكد'
        : 'بدون رقم وظيفي');
  const needsReview = status !== 'مؤكد' || hasTruncatedToken || !employeeId;

  return {
    lineIndex,
    name,
    employeeId,
    status,
    needsReview,
    raw: line,
  };
}

/**
 * Canonical staff directory parser shared across UI, engines, templates, verification gate, and server.
 * Supports:
 *   - "الاسم الكامل | الرقم الوظيفي | الحالة"
 *   - "الاسم الكامل , الرقم الوظيفي , الحالة" (and Arabic comma ،)
 *   - "الاسم الكامل / الرقم الوظيفي (٣٤١٧٦)" (with Arabic-Indic/Persian digits normalized)
 *   - "الاسم الكامل / 34176"
 * Detects missing IDs, truncated name tokens (اللـ / الـ...), and duplicate employee IDs.
 */
export function parseCanonicalStaffList(rawNames: string): StaffEntry[] {
  const lines = String(rawNames || '').split(/\r?\n/);
  const entries: StaffEntry[] = [];
  const idCount = new Map<string, number>();

  lines.forEach((raw, idx) => {
    const parsed = parseSingleStaffLine(raw, idx);
    if (!parsed) return;
    entries.push(parsed);
    if (parsed.employeeId && /^\d+$/.test(parsed.employeeId)) {
      idCount.set(parsed.employeeId, (idCount.get(parsed.employeeId) ?? 0) + 1);
    }
  });

  // Mark duplicate numeric employee IDs for mandatory human review across every section.
  for (const entry of entries) {
    if (entry.employeeId && (idCount.get(entry.employeeId) ?? 0) > 1) {
      entry.needsReview = true;
      if (!entry.status || entry.status === 'مؤكد') {
        entry.status = 'تحقق_الرقم_مكرر';
      }
    }
  }

  return entries;
}

export interface StaffDirectoryAnalysis {
  entries: StaffEntry[];
  totalCount: number;
  confirmedCount: number;
  reviewCount: number;
  duplicateIds: string[];
  duplicateEntryCount: number;
  missingIdCount: number;
  truncatedCount: number;
}

export function analyzeStaffDirectory(rawNames: string): StaffDirectoryAnalysis {
  const entries = parseCanonicalStaffList(rawNames);
  const byId = new Map<string, StaffEntry[]>();
  let missingIdCount = 0;
  let truncatedCount = 0;
  let confirmedCount = 0;

  for (const e of entries) {
    if (!e.employeeId) missingIdCount++;
    if (e.name.includes('اللـ') || e.name.includes('الـ...')) truncatedCount++;
    if (!e.needsReview) confirmedCount++;
    if (e.employeeId && /^\d+$/.test(e.employeeId)) {
      const list = byId.get(e.employeeId) ?? [];
      list.push(e);
      byId.set(e.employeeId, list);
    }
  }

  const duplicateIds: string[] = [];
  let duplicateEntryCount = 0;
  for (const [id, group] of byId.entries()) {
    if (group.length > 1) {
      duplicateIds.push(id);
      duplicateEntryCount += group.length;
    }
  }
  duplicateIds.sort((a, b) => Number(a) - Number(b));

  return {
    entries,
    totalCount: entries.length,
    confirmedCount,
    reviewCount: entries.length - confirmedCount,
    duplicateIds,
    duplicateEntryCount,
    missingIdCount,
    truncatedCount,
  };
}

export interface NormalizedStaffResult {
  normalizedRaw: string;
  analysis: StaffDirectoryAnalysis;
  confirmedCount: number;
  flaggedCount: number;
}

/**
 * Normalizes a staff directory into the canonical "الاسم | الرقم الوظيفي | الحالة" format.
 * Only valid, unique, non-truncated numeric entries are marked "مؤكد".
 * Duplicate IDs, missing IDs, and truncated names are explicitly flagged for review — never fabricated or blindly confirmed.
 */
export function normalizeAndConfirmStaffDirectory(
  rawNames: string,
): NormalizedStaffResult {
  const analysis = analyzeStaffDirectory(rawNames);
  const seenKeys = new Set<string>();
  const lines: string[] = [];

  for (const entry of analysis.entries) {
    const dedupeKey = `${normStaffToken(entry.name)}::${entry.employeeId}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const hasTruncated = entry.name.includes('اللـ') || entry.name.includes('الـ...');
    const isDuplicate = entry.employeeId
      ? analysis.duplicateIds.includes(entry.employeeId)
      : false;

    let finalStatus = entry.status;
    if (!entry.employeeId) {
      finalStatus = 'بدون رقم وظيفي';
    } else if (isDuplicate) {
      finalStatus = 'تحقق_الرقم_مكرر';
    } else if (hasTruncated) {
      finalStatus = 'بحاجة_مراجعة_الاسم';
    } else {
      finalStatus = /^\d+$/.test(entry.employeeId) ? 'مؤكد' : 'للمراجعة';
    }

    lines.push(`${entry.name} | ${entry.employeeId} | ${finalStatus}`);
  }

  const normalizedRaw = lines.join('\n');
  const finalAnalysis = analyzeStaffDirectory(normalizedRaw);

  return {
    normalizedRaw,
    analysis: finalAnalysis,
    confirmedCount: finalAnalysis.confirmedCount,
    flaggedCount: finalAnalysis.reviewCount,
  };
}
