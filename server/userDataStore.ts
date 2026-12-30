import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  CorrectionRecord,
  HistoryRecord,
  MemoryStore,
  PendingRuleSuggestion,
  RuleConflict,
  RuleRecord,
} from '../src/types.ts';
import { DEFAULT_DATA_DIR, resolveSafeDataPath } from './backup.ts';
import { getDb, withTransaction } from './db.ts';
import {
  mergeHistoryRecordsSafe,
  mergeMemoryStoresSafe,
  mergeStaffWithPrecedence,
  type StaffMergeConflict,
} from '../src/lib/userSync.ts';
import {
  lookupStaffActorName,
  recordStaffAuditEntry,
} from './staffDirectoryService.ts';
import { parseCanonicalStaffList } from '../src/lib/staffParser.ts';

const USER_SPACES_DIR = resolveSafeDataPath(
  process.env.USER_SPACES_DIR,
  'user-spaces',
);

const MAX_RULES = 60;
const MAX_CORRECTIONS = 100;
const MAX_PROMPT_RULES = 20;
const MAX_PROMPT_CORRECTIONS = 20;
const MAX_PROMPT_RULE_CHARS = 300;
const MAX_HISTORY_ITEMS = 30;
const MAX_STAFF_CHARS = 500_000;

const SERVER_DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const STAFF_DIRECTORY_FILE = path.resolve(SERVER_DATA_DIR, 'staff-directory.txt');

const CONTROL_CHARS_RX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS_RX, '');
}

interface StoredReferenceStaff {
  rawNames: string;
  updatedAt: string;
  updatedBy: string;
}

interface StoredUserStaff {
  ownerId: string;
  rawNames: string;
  updatedAt: string;
}

// ─────────────────────────────────────────────────────────────────
// Authoritative Server-Side Reference Staff Directory (SQLite)
// ─────────────────────────────────────────────────────────────────

export function loadReferenceStaff(): StoredReferenceStaff {
  try {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT raw_names, updated_at, updated_by FROM reference_staff WHERE id = 1`,
      )
      .get() as
      | { raw_names: string; updated_at: string; updated_by: string }
      | undefined;

    if (row && typeof row.raw_names === 'string' && row.raw_names.trim().length > 0) {
      return {
        rawNames: row.raw_names,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
      };
    }

    const fileStaff = loadStaffDirectoryFile();
    const initial: StoredReferenceStaff = {
      rawNames: fileStaff.rawNames,
      updatedAt: fileStaff.updatedAt,
      updatedBy: 'system',
    };
    if (initial.rawNames.trim()) {
      db.prepare(
        `INSERT OR REPLACE INTO reference_staff (id, raw_names, updated_at, updated_by)
         VALUES (1, ?, ?, ?)`,
      ).run(initial.rawNames.slice(0, MAX_STAFF_CHARS), initial.updatedAt, initial.updatedBy);
    }
    return initial;
  } catch (err) {
    console.error(
      '[userDataStore] Failed to load reference staff:',
      err instanceof Error ? err.message : String(err),
    );
    const fileStaff = loadStaffDirectoryFile();
    return {
      rawNames: fileStaff.rawNames,
      updatedAt: fileStaff.updatedAt,
      updatedBy: 'system',
    };
  }
}

export function saveReferenceStaff(
  rawNames: string,
  updatedByUserId = 'system',
  updatedByName?: string,
): StoredReferenceStaff {
  const actorId = updatedByUserId || 'system';
  return withTransaction((db) => {
    const prevRow = db
      .prepare(`SELECT raw_names FROM reference_staff WHERE id = 1`)
      .get() as { raw_names?: string } | undefined;
    const prevCount = parseCanonicalStaffList(prevRow?.raw_names ?? '').length;
    const nextRaw = rawNames.slice(0, MAX_STAFF_CHARS);
    const nextCount = parseCanonicalStaffList(nextRaw).length;
    const record: StoredReferenceStaff = {
      rawNames: nextRaw,
      updatedAt: new Date().toISOString(),
      updatedBy: actorId,
    };
    db.prepare(
      `INSERT OR REPLACE INTO reference_staff (id, raw_names, updated_at, updated_by)
       VALUES (1, ?, ?, ?)`,
    ).run(record.rawNames, record.updatedAt, record.updatedBy);
    recordStaffAuditEntry(db, {
      action: 'replace',
      summary: `اعتماد وحفظ الدليل المرجعي (${nextCount} سجل)`,
      actorId,
      actorName: updatedByName,
      before: { totalCount: prevCount },
      after: { totalCount: nextCount },
    });
    return record;
  });
}

// ─────────────────────────────────────────────────────────────────
// Per-User Isolated Private Staff Supplement (SQLite)
// ─────────────────────────────────────────────────────────────────

export function loadUserPrivateStaff(userId: string): string {
  try {
    const db = getDb();
    const row = db
      .prepare(`SELECT raw_names FROM user_staff WHERE owner_id = ?`)
      .get(userId) as { raw_names?: string } | undefined;
    return typeof row?.raw_names === 'string' ? row.raw_names : '';
  } catch {
    return '';
  }
}

export function saveUserPrivateStaff(userId: string, rawNames: string): StoredUserStaff {
  const db = getDb();
  const record: StoredUserStaff = {
    ownerId: userId,
    rawNames: rawNames.slice(0, MAX_STAFF_CHARS),
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT OR REPLACE INTO user_staff (owner_id, raw_names, updated_at)
     VALUES (?, ?, ?)`,
  ).run(record.ownerId, record.rawNames, record.updatedAt);
  return record;
}

/**
 * Reads the authoritative server-only staff directory from server/data/staff-directory.txt.
 * Preserves the exact line format ("name | employeeId | status") and # review comments.
 */
export function loadStaffDirectoryFile(): { rawNames: string; updatedAt: string } {
  try {
    if (!STAFF_DIRECTORY_FILE.startsWith(SERVER_DATA_DIR + path.sep)) {
      throw new Error('STAFF_DIRECTORY_PATH_TRAVERSAL_BLOCKED');
    }
    if (fs.existsSync(STAFF_DIRECTORY_FILE)) {
      const stat = fs.statSync(STAFF_DIRECTORY_FILE);
      const raw = fs.readFileSync(STAFF_DIRECTORY_FILE, 'utf-8');
      if (raw.trim().length > 0) {
        return {
          rawNames: raw.slice(0, MAX_STAFF_CHARS),
          updatedAt: stat.mtime.toISOString(),
        };
      }
    }
  } catch (err) {
    console.error(
      '[userDataStore] Failed to load server/data/staff-directory.txt:',
      err instanceof Error ? err.message : String(err),
    );
  }
  return {
    rawNames: '',
    updatedAt: new Date().toISOString(),
  };
}

export interface AuthoritativeStaffResolution {
  referenceRawNames: string;
  referenceUpdatedAt: string;
  referenceUpdatedBy: string;
  referenceUpdatedByName: string;
  privateNames: string;
  acceptedPrivateNames: string;
  mergedRawNames: string;
  conflicts: StaffMergeConflict[];
  source: 'sqlite-reference' | 'server-file' | 'empty';
}

/**
 * Authoritative staff directory details for generation & UI:
 * reads the SQLite reference_staff (falling back to server/data/staff-directory.txt if empty)
 * and merges the user's SQLite private staff with Reference Precedence on conflicts.
 */
export function resolveAuthoritativeStaffDetailsForUser(
  userId: string,
): AuthoritativeStaffResolution {
  const ref = loadReferenceStaff();
  const referenceRawNames = ref.rawNames.trim();
  const privateNames = loadUserPrivateStaff(userId).trim();
  const merged = mergeStaffWithPrecedence(referenceRawNames, privateNames);
  const source: AuthoritativeStaffResolution['source'] = referenceRawNames
    ? ref.updatedBy === 'system' && fs.existsSync(STAFF_DIRECTORY_FILE)
      ? 'server-file'
      : 'sqlite-reference'
    : 'empty';

  return {
    referenceRawNames,
    referenceUpdatedAt: ref.updatedAt,
    referenceUpdatedBy: ref.updatedBy,
    referenceUpdatedByName: lookupStaffActorName(ref.updatedBy),
    privateNames,
    acceptedPrivateNames: merged.acceptedPrivateRaw,
    mergedRawNames: merged.mergedRaw,
    conflicts: merged.conflicts,
    source,
  };
}

/**
 * Authoritative staff directory for generation:
 * combines SQLite reference_staff (or server file fallback) with the authenticated user's
 * SQLite-stored private staff supplement under Reference-Wins conflict precedence —
 * NEVER trusts client req.body.rawNames.
 */
export function resolveAuthoritativeStaffForUser(userId: string): string {
  return resolveAuthoritativeStaffDetailsForUser(userId).mergedRawNames;
}

// ─────────────────────────────────────────────────────────────────
// Per-User Isolated Memory Store (SQLite)
// ─────────────────────────────────────────────────────────────────

function sanitizeRuleRecord(raw: unknown): RuleRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<RuleRecord>;
  if (typeof r.text !== 'string' || !r.text.trim()) return null;
  const status =
    r.status === 'active' || r.status === 'disabled' || r.status === 'superseded'
      ? r.status
      : 'active';
  return {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim().slice(0, 64)
        : 'R_' + crypto.randomBytes(4).toString('hex'),
    time: typeof r.time === 'string' ? r.time : new Date().toISOString(),
    cat: typeof r.cat === 'string' && r.cat.trim() ? r.cat.trim().slice(0, 80) : '*',
    text: r.text.trim().slice(0, 1500),
    status,
    ...(typeof r.supersededBy === 'string' ? { supersededBy: r.supersededBy.slice(0, 64) } : {}),
  };
}

function sanitizeCorrectionRecord(raw: unknown): CorrectionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<CorrectionRecord>;
  if (typeof c.right !== 'string' || !c.right.trim()) return null;
  return {
    id:
      typeof c.id === 'string' && c.id.trim()
        ? c.id.trim().slice(0, 64)
        : 'C_' + crypto.randomBytes(4).toString('hex'),
    time: typeof c.time === 'string' ? c.time : new Date().toISOString(),
    cat: typeof c.cat === 'string' && c.cat.trim() ? c.cat.trim().slice(0, 80) : 'عام',
    type: typeof c.type === 'string' && c.type.trim() ? c.type.trim().slice(0, 80) : 'عام',
    request: typeof c.request === 'string' ? c.request.slice(0, 4000) : '',
    wrong: typeof c.wrong === 'string' ? c.wrong.slice(0, 6000) : '',
    right: c.right.trim().slice(0, 6000),
    note: typeof c.note === 'string' ? c.note.slice(0, 1000) : '',
  };
}

export function loadUserMemory(userId: string): MemoryStore {
  try {
    const db = getDb();
    const row = db
      .prepare(`SELECT data_json FROM user_memory WHERE owner_id = ?`)
      .get(userId) as { data_json?: string } | undefined;
    if (!row?.data_json) {
      return { corrections: [], rules: [], pendingSuggestions: [], conflicts: [] };
    }
    const parsed = JSON.parse(row.data_json) as Partial<MemoryStore>;
    const rules = Array.isArray(parsed.rules)
      ? parsed.rules
          .map(sanitizeRuleRecord)
          .filter((x): x is RuleRecord => x !== null)
          .slice(-MAX_RULES)
      : [];
    const corrections = Array.isArray(parsed.corrections)
      ? parsed.corrections
          .map(sanitizeCorrectionRecord)
          .filter((x): x is CorrectionRecord => x !== null)
          .slice(-MAX_CORRECTIONS)
      : [];
    const pendingSuggestions = Array.isArray(parsed.pendingSuggestions)
      ? (parsed.pendingSuggestions.slice(-40) as PendingRuleSuggestion[])
      : [];
    const conflicts = Array.isArray(parsed.conflicts)
      ? (parsed.conflicts.slice(-40) as RuleConflict[])
      : [];
    return { corrections, rules, pendingSuggestions, conflicts };
  } catch {
    return { corrections: [], rules: [], pendingSuggestions: [], conflicts: [] };
  }
}

export function saveUserMemory(userId: string, input: Partial<MemoryStore>): MemoryStore {
  const rules = Array.isArray(input.rules)
    ? input.rules
        .map(sanitizeRuleRecord)
        .filter((x): x is RuleRecord => x !== null)
        .slice(-MAX_RULES)
    : [];
  const corrections = Array.isArray(input.corrections)
    ? input.corrections
        .map(sanitizeCorrectionRecord)
        .filter((x): x is CorrectionRecord => x !== null)
        .slice(-MAX_CORRECTIONS)
    : [];
  const pendingSuggestions = Array.isArray(input.pendingSuggestions)
    ? (input.pendingSuggestions.slice(-40) as PendingRuleSuggestion[])
    : [];
  const conflicts = Array.isArray(input.conflicts)
    ? (input.conflicts.slice(-40) as RuleConflict[])
    : [];

  const payload: MemoryStore = { corrections, rules, pendingSuggestions, conflicts };
  withTransaction((db) => {
    db.prepare(
      `INSERT OR REPLACE INTO user_memory (owner_id, data_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(payload), new Date().toISOString());
  });
  return payload;
}

export function mergeUserMemory(
  userId: string,
  incoming: Partial<MemoryStore>,
): {
  memory: MemoryStore;
  changed: boolean;
  addedRules: number;
  addedCorrections: number;
  updatedItems: number;
} {
  return withTransaction((db) => {
    const current = loadUserMemory(userId);
    const sanitizedIncoming: MemoryStore = {
      rules: Array.isArray(incoming.rules)
        ? incoming.rules
            .map(sanitizeRuleRecord)
            .filter((x): x is RuleRecord => x !== null)
        : [],
      corrections: Array.isArray(incoming.corrections)
        ? incoming.corrections
            .map(sanitizeCorrectionRecord)
            .filter((x): x is CorrectionRecord => x !== null)
        : [],
      pendingSuggestions: Array.isArray(incoming.pendingSuggestions)
        ? (incoming.pendingSuggestions.slice(-40) as PendingRuleSuggestion[])
        : [],
      conflicts: Array.isArray(incoming.conflicts)
        ? (incoming.conflicts.slice(-40) as RuleConflict[])
        : [],
    };
    const res = mergeMemoryStoresSafe(current, sanitizedIncoming, {
      maxRules: MAX_RULES,
      maxCorrections: MAX_CORRECTIONS,
    });
    if (res.changedFromServer) {
      db.prepare(
        `INSERT OR REPLACE INTO user_memory (owner_id, data_json, updated_at)
         VALUES (?, ?, ?)`,
      ).run(userId, JSON.stringify(res.merged), new Date().toISOString());
    }
    return {
      memory: res.merged,
      changed: res.changedFromServer,
      addedRules: res.addedRules,
      addedCorrections: res.addedCorrections,
      updatedItems: res.updatedItems,
    };
  });
}

/**
 * Sanitizes memory before injecting it into the AI prompt:
 * - strips ASCII control characters
 * - accepts ONLY rules whose cleaned text is strictly under 300 characters
 * - caps total injected rules and corrections count
 */
export function sanitizeMemoryForPrompt(input: unknown): MemoryStore {
  if (!input || typeof input !== 'object') {
    return { corrections: [], rules: [] };
  }
  const obj = input as Partial<MemoryStore>;
  const rawRules = Array.isArray(obj.rules) ? obj.rules : [];
  const rules: RuleRecord[] = [];
  for (const item of rawRules) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<RuleRecord>;
    if ((r.status ?? 'active') !== 'active') continue;
    if (typeof r.text !== 'string') continue;
    const cleanText = stripControlChars(r.text).trim();
    if (!cleanText || cleanText.length >= MAX_PROMPT_RULE_CHARS) continue;
    const cleanCat =
      typeof r.cat === 'string' && stripControlChars(r.cat).trim()
        ? stripControlChars(r.cat).trim().slice(0, 80)
        : '*';
    rules.push({
      id:
        typeof r.id === 'string' && r.id.trim()
          ? stripControlChars(r.id).trim().slice(0, 64)
          : 'R_' + crypto.randomBytes(4).toString('hex'),
      time: typeof r.time === 'string' ? r.time : new Date().toISOString(),
      cat: cleanCat,
      text: cleanText,
      status: 'active',
    });
    if (rules.length >= MAX_PROMPT_RULES) break;
  }

  const rawCorrections = Array.isArray(obj.corrections) ? obj.corrections : [];
  const corrections: CorrectionRecord[] = [];
  for (const item of rawCorrections.slice(-MAX_PROMPT_CORRECTIONS)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Partial<CorrectionRecord>;
    if (typeof c.right !== 'string') continue;
    const cleanRight = stripControlChars(c.right).trim().slice(0, 6000);
    if (!cleanRight) continue;
    corrections.push({
      id:
        typeof c.id === 'string' && c.id.trim()
          ? stripControlChars(c.id).trim().slice(0, 64)
          : 'C_' + crypto.randomBytes(4).toString('hex'),
      time: typeof c.time === 'string' ? c.time : new Date().toISOString(),
      cat:
        typeof c.cat === 'string' && stripControlChars(c.cat).trim()
          ? stripControlChars(c.cat).trim().slice(0, 80)
          : 'عام',
      type:
        typeof c.type === 'string' && stripControlChars(c.type).trim()
          ? stripControlChars(c.type).trim().slice(0, 80)
          : 'عام',
      request: typeof c.request === 'string' ? stripControlChars(c.request).slice(0, 4000) : '',
      wrong: typeof c.wrong === 'string' ? stripControlChars(c.wrong).slice(0, 6000) : '',
      right: cleanRight,
      note: typeof c.note === 'string' ? stripControlChars(c.note).slice(0, 1000) : '',
    });
  }

  return { corrections, rules };
}

export function getActiveUserMemoryForGeneration(userId: string): MemoryStore {
  return sanitizeMemoryForPrompt(loadUserMemory(userId));
}

export function addUserRule(
  userId: string,
  payload: { cat?: unknown; text?: unknown; status?: unknown },
): RuleRecord | null {
  const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 1500) : '';
  if (!text) return null;
  return withTransaction((db) => {
    const current = loadUserMemory(userId);
    const created: RuleRecord = {
      id: 'R_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'),
      time: new Date().toISOString(),
      cat:
        typeof payload.cat === 'string' && payload.cat.trim()
          ? payload.cat.trim().slice(0, 80)
          : '*',
      text,
      status: payload.status === 'disabled' ? 'disabled' : 'active',
    };
    const nextPayload: MemoryStore = {
      ...current,
      rules: [...current.rules, created].slice(-MAX_RULES),
    };
    db.prepare(
      `INSERT OR REPLACE INTO user_memory (owner_id, data_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(nextPayload), new Date().toISOString());
    return created;
  });
}

export function deleteUserRule(userId: string, ruleId: string): boolean {
  return withTransaction((db) => {
    const current = loadUserMemory(userId);
    const nextRules = current.rules.filter((r) => r.id !== ruleId);
    if (nextRules.length === current.rules.length) return false;
    const nextPayload: MemoryStore = { ...current, rules: nextRules };
    db.prepare(
      `INSERT OR REPLACE INTO user_memory (owner_id, data_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(nextPayload), new Date().toISOString());
    return true;
  });
}

export function addUserCorrection(
  userId: string,
  payload: {
    cat?: unknown;
    type?: unknown;
    request?: unknown;
    wrong?: unknown;
    right?: unknown;
    note?: unknown;
  },
): CorrectionRecord | null {
  const right = typeof payload.right === 'string' ? payload.right.trim().slice(0, 6000) : '';
  if (!right) return null;
  return withTransaction((db) => {
    const current = loadUserMemory(userId);
    const created: CorrectionRecord = {
      id: 'C_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'),
      time: new Date().toISOString(),
      cat:
        typeof payload.cat === 'string' && payload.cat.trim()
          ? payload.cat.trim().slice(0, 80)
          : 'عام',
      type:
        typeof payload.type === 'string' && payload.type.trim()
          ? payload.type.trim().slice(0, 80)
          : 'عام',
      request: typeof payload.request === 'string' ? payload.request.slice(0, 4000) : '',
      wrong: typeof payload.wrong === 'string' ? payload.wrong.slice(0, 6000) : '',
      right,
      note: typeof payload.note === 'string' ? payload.note.slice(0, 1000) : '',
    };
    const nextPayload: MemoryStore = {
      ...current,
      corrections: [...current.corrections, created].slice(-MAX_CORRECTIONS),
    };
    db.prepare(
      `INSERT OR REPLACE INTO user_memory (owner_id, data_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(nextPayload), new Date().toISOString());
    return created;
  });
}

export function deleteUserCorrection(userId: string, correctionId: string): boolean {
  return withTransaction((db) => {
    const current = loadUserMemory(userId);
    const next = current.corrections.filter((c) => c.id !== correctionId);
    if (next.length === current.corrections.length) return false;
    const nextPayload: MemoryStore = { ...current, corrections: next };
    db.prepare(
      `INSERT OR REPLACE INTO user_memory (owner_id, data_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(nextPayload), new Date().toISOString());
    return true;
  });
}

// ─────────────────────────────────────────────────────────────────
// Per-User Isolated History Store (SQLite, capped at 30 records)
// ─────────────────────────────────────────────────────────────────

function sanitizeHistoryRecord(raw: unknown): HistoryRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const h = raw as Partial<HistoryRecord>;
  if (typeof h.sourceText !== 'string' && typeof h.resultText !== 'string') return null;
  return {
    id:
      typeof h.id === 'string' && h.id.trim()
        ? h.id.trim().slice(0, 64)
        : 'H_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'),
    timestamp:
      typeof h.timestamp === 'string' ? h.timestamp : new Date().toISOString(),
    operationType:
      typeof h.operationType === 'string'
        ? h.operationType.slice(0, 80)
        : 'عملية',
    ...(typeof h.letterType === 'string'
      ? { letterType: h.letterType.slice(0, 80) }
      : {}),
    sourceText: typeof h.sourceText === 'string' ? h.sourceText.slice(0, 50_000) : '',
    resultText: typeof h.resultText === 'string' ? h.resultText.slice(0, 50_000) : '',
    ...(typeof h.summaryText === 'string'
      ? { summaryText: h.summaryText.slice(0, 1000) }
      : {}),
    ...(typeof h.detectedCategory === 'string'
      ? { detectedCategory: h.detectedCategory.slice(0, 80) }
      : {}),
    mode: h.mode === 'manual' ? 'manual' : 'auto',
  };
}

export function loadUserHistory(userId: string): HistoryRecord[] {
  try {
    const db = getDb();
    const row = db
      .prepare(`SELECT records_json FROM user_history WHERE owner_id = ?`)
      .get(userId) as { records_json?: string } | undefined;
    if (!row?.records_json) return [];
    const parsed = JSON.parse(row.records_json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeHistoryRecord)
      .filter((x): x is HistoryRecord => x !== null)
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function appendUserHistory(
  userId: string,
  payload: unknown,
): HistoryRecord | null {
  const rec = sanitizeHistoryRecord(payload);
  if (!rec) return null;
  return withTransaction((db) => {
    const current = loadUserHistory(userId);
    const next = [rec, ...current.filter((item) => item.id !== rec.id)].slice(
      0,
      MAX_HISTORY_ITEMS,
    );
    db.prepare(
      `INSERT OR REPLACE INTO user_history (owner_id, records_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(next), new Date().toISOString());
    return rec;
  });
}

export function mergeUserHistory(
  userId: string,
  incomingRaw: unknown,
): { records: HistoryRecord[]; changed: boolean; addedCount: number } {
  const incomingList = Array.isArray(incomingRaw)
    ? incomingRaw
        .map(sanitizeHistoryRecord)
        .filter((x): x is HistoryRecord => x !== null)
    : [];
  return withTransaction((db) => {
    const current = loadUserHistory(userId);
    const res = mergeHistoryRecordsSafe(current, incomingList, MAX_HISTORY_ITEMS);
    if (res.changedFromServer) {
      db.prepare(
        `INSERT OR REPLACE INTO user_history (owner_id, records_json, updated_at)
         VALUES (?, ?, ?)`,
      ).run(userId, JSON.stringify(res.merged), new Date().toISOString());
    }
    return {
      records: res.merged,
      changed: res.changedFromServer,
      addedCount: res.addedCount,
    };
  });
}

export function deleteUserHistoryItem(userId: string, recordId: string): boolean {
  return withTransaction((db) => {
    const current = loadUserHistory(userId);
    const next = current.filter((item) => item.id !== recordId);
    if (next.length === current.length) return false;
    db.prepare(
      `INSERT OR REPLACE INTO user_history (owner_id, records_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(next), new Date().toISOString());
    return true;
  });
}

export function clearUserHistory(userId: string): void {
  withTransaction((db) => {
    const current = loadUserHistory(userId);
    if (current.length > 0) {
      db.prepare(
        `INSERT OR REPLACE INTO meta (key, value, updated_at)
         VALUES (?, ?, ?)`,
      ).run(`history_clear_backup:${userId}`, JSON.stringify(current), new Date().toISOString());
    }
    db.prepare(
      `INSERT OR REPLACE INTO user_history (owner_id, records_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify([]), new Date().toISOString());
  });
}

export function getUserSpacesBaseDir(): string {
  return path.resolve(USER_SPACES_DIR || path.join(DEFAULT_DATA_DIR, 'user-spaces'));
}

export function loadUserPreferences(userId: string): {
  themeConfig: Record<string, unknown> | null;
  updatedAt: string | null;
} {
  try {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT data_json, updated_at FROM user_preferences WHERE owner_id = ?`,
      )
      .get(userId) as { data_json?: string; updated_at?: string } | undefined;
    if (!row || typeof row.data_json !== 'string') {
      return { themeConfig: null, updatedAt: null };
    }
    const parsed = JSON.parse(row.data_json) as { themeConfig?: Record<string, unknown> };
    return {
      themeConfig:
        parsed && typeof parsed.themeConfig === 'object' && parsed.themeConfig !== null
          ? parsed.themeConfig
          : null,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    };
  } catch {
    return { themeConfig: null, updatedAt: null };
  }
}

export function saveUserPreferences(
  userId: string,
  themeConfig: Record<string, unknown>,
): { themeConfig: Record<string, unknown>; updatedAt: string } {
  const nowIso = new Date().toISOString();
  const payload = { themeConfig };
  withTransaction((db) => {
    db.prepare(
      `INSERT OR REPLACE INTO user_preferences (owner_id, data_json, updated_at)
       VALUES (?, ?, ?)`,
    ).run(userId, JSON.stringify(payload), nowIso);
  });
  return { themeConfig, updatedAt: nowIso };
}
