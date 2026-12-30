import type {
  CorrectionRecord,
  HistoryRecord,
  MemoryStore,
  PendingRuleSuggestion,
  RuleConflict,
  RuleRecord,
} from '../types';
import { parseStaffList } from './retrieval';

export interface StaffMergeConflict {
  name: string;
  employeeId: string;
  line: string;
  reason: string;
  winner: 'reference';
}

export interface StaffMergeResult {
  mergedRaw: string;
  acceptedPrivateRaw: string;
  conflicts: StaffMergeConflict[];
}

export interface MemoryMergeResult {
  merged: MemoryStore;
  changedFromServer: boolean;
  addedRules: number;
  addedCorrections: number;
  updatedItems: number;
}

export interface HistoryMergeResult {
  merged: HistoryRecord[];
  changedFromServer: boolean;
  addedCount: number;
}

export function normSyncText(value: string): string {
  return String(value || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Merges the authoritative General Reference Directory with a user's private staff entries.
 * Precedence Policy:
 * - General Reference Directory ALWAYS takes precedence on any conflict matching
 *   either employeeId or normalized full name (so official statuses like "تحقق_الرقم_مكرر"
 *   or verified IDs can never be overridden or bypassed by private entries).
 * - Non-conflicting private additions are preserved and appended.
 */
export function mergeStaffWithPrecedence(
  referenceRaw: string,
  privateRaw: string,
): StaffMergeResult {
  const cleanRef = String(referenceRaw || '').trim();
  const cleanPriv = String(privateRaw || '').trim();
  if (!cleanPriv) {
    return {
      mergedRaw: cleanRef,
      acceptedPrivateRaw: '',
      conflicts: [],
    };
  }

  const refEntries = parseStaffList(cleanRef);
  const refLineSet = new Set(refEntries.map((e) => normSyncText(e.raw)));
  const refIdSet = new Set(
    refEntries
      .map((e) => e.employeeId.trim())
      .filter((id) => id.length > 0),
  );
  const refNameSet = new Set(
    refEntries
      .map((e) => normSyncText(e.name))
      .filter((name) => name.length > 0),
  );

  const acceptedPrivateLines: string[] = [];
  const seenPrivateLines = new Set<string>();
  const seenPrivateIds = new Set<string>();
  const seenPrivateNames = new Set<string>();
  const conflicts: StaffMergeConflict[] = [];

  for (const rawLine of cleanPriv.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const normLine = normSyncText(trimmed);
    if (refLineSet.has(normLine) || seenPrivateLines.has(normLine)) {
      continue;
    }

    const parsed = parseStaffList(trimmed)[0];
    if (!parsed) continue;

    const empId = parsed.employeeId.trim();
    const normName = normSyncText(parsed.name);

    const idConflict = Boolean(empId && refIdSet.has(empId));
    const nameConflict = Boolean(normName && refNameSet.has(normName));

    if (idConflict || nameConflict) {
      conflicts.push({
        name: parsed.name,
        employeeId: empId,
        line: trimmed,
        reason:
          idConflict && nameConflict
            ? 'تطابق الرقم الوظيفي والاسم مع الدليل العام المرجعي؛ اعتُمد الدليل العام.'
            : idConflict
              ? 'تعارض الرقم الوظيفي مع الدليل العام المرجعي؛ اعتُمد الدليل العام.'
              : 'تعارض الاسم مع الدليل العام المرجعي؛ اعتُمد الدليل العام.',
        winner: 'reference',
      });
      continue;
    }

    // Also prevent self-duplicates within private list
    if ((empId && seenPrivateIds.has(empId)) || (normName && seenPrivateNames.has(normName))) {
      continue;
    }

    seenPrivateLines.add(normLine);
    if (empId) seenPrivateIds.add(empId);
    if (normName) seenPrivateNames.add(normName);
    acceptedPrivateLines.push(trimmed);
  }

  const acceptedPrivateRaw = acceptedPrivateLines.join('\n');
  const mergedRaw = acceptedPrivateRaw
    ? cleanRef
      ? `${cleanRef}\n\n# إضافات خاصة بالمستخدم\n${acceptedPrivateRaw}`
      : acceptedPrivateRaw
    : cleanRef;

  return {
    mergedRaw,
    acceptedPrivateRaw,
    conflicts,
  };
}

/**
 * Computes private-only staff lines relative to a General Reference Directory
 * so saving a merged staff textarea as a non-owner only persists extra private entries.
 */
export function extractPrivateStaffDelta(
  fullEditedRaw: string,
  referenceRaw: string,
): string {
  const refEntries = parseStaffList(String(referenceRaw || ''));
  const refLines = new Set(
    String(referenceRaw || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'))
      .map((l) => normSyncText(l)),
  );
  const refIdentityKeys = new Set(
    refEntries.map((e) => `${normSyncText(e.name)}::${e.employeeId.trim()}`),
  );
  const delta: string[] = [];
  for (const rawLine of String(fullEditedRaw || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (refLines.has(normSyncText(trimmed))) continue;
    const parsed = parseStaffList(trimmed)[0];
    if (parsed && refIdentityKeys.has(`${normSyncText(parsed.name)}::${parsed.employeeId.trim()}`)) {
      continue;
    }
    delta.push(trimmed);
  }
  return delta.join('\n');
}

/**
 * Non-destructive comparison & merge for MemoryStore:
 * - Never overwrites newer server records with stale local records.
 * - Deduplicates by both ID and normalized semantic content.
 */
export function mergeMemoryStoresSafe(
  serverMem: MemoryStore,
  localMem: MemoryStore,
  limits: { maxRules?: number; maxCorrections?: number } = {},
): MemoryMergeResult {
  const maxRules = limits.maxRules ?? 60;
  const maxCorrections = limits.maxCorrections ?? 100;

  let changedFromServer = false;
  let addedRules = 0;
  let addedCorrections = 0;
  let updatedItems = 0;

  // 1. Rules
  const serverRules = Array.isArray(serverMem.rules) ? serverMem.rules : [];
  const mergedRules: RuleRecord[] = serverRules.map((r) => ({
    ...r,
    status: r.status ?? 'active',
  }));
  const ruleIdxById = new Map<string, number>();
  const ruleIdxBySig = new Map<string, number>();
  mergedRules.forEach((r, idx) => {
    ruleIdxById.set(r.id, idx);
    ruleIdxBySig.set(`${normSyncText(r.cat || '*')}::${normSyncText(r.text)}`, idx);
  });

  for (const rawRule of Array.isArray(localMem.rules) ? localMem.rules : []) {
    if (!rawRule || typeof rawRule.text !== 'string' || !rawRule.text.trim()) continue;
    const cand: RuleRecord = {
      ...rawRule,
      status: rawRule.status ?? 'active',
    };
    const sig = `${normSyncText(cand.cat || '*')}::${normSyncText(cand.text)}`;
    const existingIdx = ruleIdxById.get(cand.id) ?? ruleIdxBySig.get(sig);

    if (existingIdx !== undefined) {
      const existing = mergedRules[existingIdx];
      if (parseTimeMs(cand.time) > parseTimeMs(existing.time)) {
        const nextRule: RuleRecord = {
          ...cand,
          id: existing.id,
        };
        if (JSON.stringify(nextRule) !== JSON.stringify(existing)) {
          mergedRules[existingIdx] = nextRule;
          changedFromServer = true;
          updatedItems++;
        }
      }
      continue;
    }

    const nextIdx = mergedRules.length;
    mergedRules.push(cand);
    ruleIdxById.set(cand.id, nextIdx);
    ruleIdxBySig.set(sig, nextIdx);
    addedRules++;
    changedFromServer = true;
  }

  // 2. Corrections
  const serverCorrections = Array.isArray(serverMem.corrections) ? serverMem.corrections : [];
  const mergedCorrections: CorrectionRecord[] = serverCorrections.map((c) => ({ ...c }));
  const corrIdxById = new Map<string, number>();
  const corrIdxBySig = new Map<string, number>();
  mergedCorrections.forEach((c, idx) => {
    corrIdxById.set(c.id, idx);
    corrIdxBySig.set(
      `${normSyncText(c.request || '')}::${normSyncText(c.right)}`,
      idx,
    );
  });

  for (const cand of Array.isArray(localMem.corrections) ? localMem.corrections : []) {
    if (!cand || typeof cand.right !== 'string' || !cand.right.trim()) continue;
    const sig = `${normSyncText(cand.request || '')}::${normSyncText(cand.right)}`;
    const existingIdx = corrIdxById.get(cand.id) ?? corrIdxBySig.get(sig);

    if (existingIdx !== undefined) {
      const existing = mergedCorrections[existingIdx];
      if (parseTimeMs(cand.time) > parseTimeMs(existing.time)) {
        const nextCorr: CorrectionRecord = {
          ...cand,
          id: existing.id,
        };
        if (JSON.stringify(nextCorr) !== JSON.stringify(existing)) {
          mergedCorrections[existingIdx] = nextCorr;
          changedFromServer = true;
          updatedItems++;
        }
      }
      continue;
    }

    const nextIdx = mergedCorrections.length;
    mergedCorrections.push({ ...cand });
    corrIdxById.set(cand.id, nextIdx);
    corrIdxBySig.set(sig, nextIdx);
    addedCorrections++;
    changedFromServer = true;
  }

  // 3. Pending suggestions
  const mergedPending: PendingRuleSuggestion[] = (
    Array.isArray(serverMem.pendingSuggestions) ? serverMem.pendingSuggestions : []
  ).map((p) => ({ ...p }));
  const pendingIdSet = new Set(mergedPending.map((p) => p.id));
  const pendingSigSet = new Set(
    mergedPending.map((p) => `${normSyncText(p.cat || '*')}::${normSyncText(p.text)}`),
  );

  for (const p of Array.isArray(localMem.pendingSuggestions) ? localMem.pendingSuggestions : []) {
    if (!p || typeof p.text !== 'string' || !p.text.trim()) continue;
    const sig = `${normSyncText(p.cat || '*')}::${normSyncText(p.text)}`;
    if (pendingIdSet.has(p.id) || pendingSigSet.has(sig) || ruleIdxBySig.has(sig)) {
      continue;
    }
    mergedPending.push({ ...p });
    pendingIdSet.add(p.id);
    pendingSigSet.add(sig);
    changedFromServer = true;
  }

  // 4. Conflicts (resolved status strictly preserved)
  const mergedConflicts: RuleConflict[] = (
    Array.isArray(serverMem.conflicts) ? serverMem.conflicts : []
  ).map((cf) => ({ ...cf }));
  const conflictIdxById = new Map<string, number>();
  const conflictIdxBySig = new Map<string, number>();
  mergedConflicts.forEach((cf, idx) => {
    conflictIdxById.set(cf.id, idx);
    conflictIdxBySig.set(
      `${cf.existingRuleId}::${normSyncText(cf.candidateText)}`,
      idx,
    );
  });

  for (const cf of Array.isArray(localMem.conflicts) ? localMem.conflicts : []) {
    if (!cf || typeof cf.candidateText !== 'string') continue;
    const sig = `${cf.existingRuleId}::${normSyncText(cf.candidateText)}`;
    const existingIdx = conflictIdxById.get(cf.id) ?? conflictIdxBySig.get(sig);
    if (existingIdx !== undefined) {
      const existing = mergedConflicts[existingIdx];
      if (!existing.resolved && cf.resolved) {
        mergedConflicts[existingIdx] = {
          ...existing,
          resolved: true,
          resolution: cf.resolution,
        };
        changedFromServer = true;
        updatedItems++;
      }
      continue;
    }
    const nextIdx = mergedConflicts.length;
    mergedConflicts.push({ ...cf });
    conflictIdxById.set(cf.id, nextIdx);
    conflictIdxBySig.set(sig, nextIdx);
    changedFromServer = true;
  }

  return {
    merged: {
      rules: mergedRules.slice(-maxRules),
      corrections: mergedCorrections.slice(-maxCorrections),
      pendingSuggestions: mergedPending.slice(-40),
      conflicts: mergedConflicts.slice(-40),
    },
    changedFromServer,
    addedRules,
    addedCorrections,
    updatedItems,
  };
}

/**
 * Non-destructive comparison & merge for HistoryRecord[]:
 * - Deduplicates by ID and normalized (operationType + sourceText + resultText).
 * - Keeps the newest record on ID collision.
 * - Sorts newest-first and caps at maxItems (default 30).
 */
export function mergeHistoryRecordsSafe(
  serverHistory: HistoryRecord[],
  localHistory: HistoryRecord[],
  maxItems = 30,
): HistoryMergeResult {
  const byKey = new Map<string, HistoryRecord>();
  const sigToKey = new Map<string, string>();
  let changedFromServer = false;
  let addedCount = 0;

  const makeSig = (h: HistoryRecord) =>
    `${normSyncText(h.operationType)}::${normSyncText(h.sourceText)}::${normSyncText(h.resultText)}`;

  for (const item of Array.isArray(serverHistory) ? serverHistory : []) {
    if (!item || typeof item.id !== 'string') continue;
    byKey.set(item.id, { ...item });
    sigToKey.set(makeSig(item), item.id);
  }

  for (const cand of Array.isArray(localHistory) ? localHistory : []) {
    if (!cand || typeof cand.id !== 'string') continue;
    const sig = makeSig(cand);
    const matchedKey = byKey.has(cand.id) ? cand.id : sigToKey.get(sig);

    if (matchedKey) {
      const existing = byKey.get(matchedKey)!;
      if (parseTimeMs(cand.timestamp) > parseTimeMs(existing.timestamp)) {
        const nextRec: HistoryRecord = { ...cand, id: existing.id };
        if (JSON.stringify(nextRec) !== JSON.stringify(existing)) {
          byKey.set(matchedKey, nextRec);
          changedFromServer = true;
        }
      }
      continue;
    }

    byKey.set(cand.id, { ...cand });
    sigToKey.set(sig, cand.id);
    addedCount++;
    changedFromServer = true;
  }

  const merged = Array.from(byKey.values())
    .sort((a, b) => parseTimeMs(b.timestamp) - parseTimeMs(a.timestamp))
    .slice(0, maxItems);

  return {
    merged,
    changedFromServer,
    addedCount,
  };
}
