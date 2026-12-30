import type { DatabaseSync } from 'node:sqlite';
import type { StaffAuditEntry, StaffEntry } from '../src/types.ts';
import {
  normalizeDigitsToAscii,
  parseCanonicalStaffList,
} from '../src/lib/staffParser.ts';
import { getDb, withTransaction } from './db.ts';
import { runDailySqliteBackup } from './dbBackup.ts';

const MAX_STAFF_CHARS = 500_000;
const CONTROL_CHARS_RX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const HEADER_LINE_RX =
  /^(?:الاسم\s+(?:الرباعي|الكامل)|اسم\s+المنتسب)\s*[\/|,،]\s*(?:الرقم\s+الوظيفي|الرقم\s*الوضيفي)(?:\s*[\/|,،]\s*الحالة)?$/u;

export class StaffConflictError extends Error {
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode = 409,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'StaffConflictError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function normalizeStaffNameKey(name: string): string {
  return normalizeDigitsToAscii(String(name || ''))
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sanitizeTextField(raw: unknown, maxLen = 200): string {
  return String(raw ?? '')
    .replace(CONTROL_CHARS_RX, '')
    .replace(/[|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeEmployeeId(raw: unknown): string {
  const cleaned = normalizeDigitsToAscii(String(raw ?? ''))
    .replace(CONTROL_CHARS_RX, '')
    .trim()
    .replace(/^[(\s]+|[)\s]+$/g, '')
    .trim();
  if (!cleaned || ['/', '-', '—', '–', 'بلا', 'لا يوجد', 'بدون', 'غير محدد'].includes(cleaned)) {
    return '';
  }
  return cleaned;
}

function resolveActorName(db: DatabaseSync, actorId: string, providedName?: string): string {
  const cleanProvided = sanitizeTextField(providedName || '', 120);
  if (cleanProvided) return cleanProvided;
  if (!actorId || actorId === 'system') return 'النظام';
  try {
    const row = db
      .prepare(`SELECT username FROM users WHERE id = ?`)
      .get(actorId) as { username?: string } | undefined;
    if (row?.username) return row.username;
  } catch {
    // Fallback to actorId below
  }
  return actorId;
}

export function lookupStaffActorName(actorId: string): string {
  try {
    const db = getDb();
    return resolveActorName(db, actorId);
  } catch {
    return actorId || 'النظام';
  }
}

export function recordStaffAuditEntry(
  db: DatabaseSync,
  payload: {
    action: StaffAuditEntry['action'];
    summary: string;
    actorId: string;
    actorName?: string;
    before?: unknown;
    after?: unknown;
  },
): StaffAuditEntry {
  const createdAt = new Date().toISOString();
  const actorId = payload.actorId || 'system';
  const actorName = resolveActorName(db, actorId, payload.actorName);
  const beforeJson = payload.before !== undefined ? JSON.stringify(payload.before) : null;
  const afterJson = payload.after !== undefined ? JSON.stringify(payload.after) : null;

  const result = db
    .prepare(
      `INSERT INTO staff_audit_log
         (action, summary, actor_id, actor_name, before_json, after_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      payload.action,
      payload.summary.slice(0, 500),
      actorId,
      actorName,
      beforeJson,
      afterJson,
      createdAt,
    );

  return {
    id: Number(result.lastInsertRowid),
    action: payload.action,
    summary: payload.summary,
    actorId,
    actorName,
    before: payload.before ?? null,
    after: payload.after ?? null,
    createdAt,
  };
}

export function loadStaffAuditLog(limit = 30): StaffAuditEntry[] {
  try {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 30)));
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, action, summary, actor_id, actor_name, before_json, after_json, created_at
         FROM staff_audit_log
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(safeLimit) as unknown as Array<{
      id: number;
      action: StaffAuditEntry['action'];
      summary: string;
      actor_id: string;
      actor_name: string;
      before_json: string | null;
      after_json: string | null;
      created_at: string;
    }>;

    return rows.map((r) => {
      let before: unknown = null;
      let after: unknown = null;
      if (r.before_json) {
        try {
          before = JSON.parse(r.before_json);
        } catch {
          before = r.before_json;
        }
      }
      if (r.after_json) {
        try {
          after = JSON.parse(r.after_json);
        } catch {
          after = r.after_json;
        }
      }
      return {
        id: Number(r.id),
        action: r.action,
        summary: r.summary,
        actorId: r.actor_id,
        actorName: r.actor_name,
        before,
        after,
        createdAt: r.created_at,
      };
    });
  } catch {
    return [];
  }
}

interface EditableStaffRow {
  name: string;
  employeeId: string;
  explicitStatus?: string;
}

function serializeCanonicalRows(rows: EditableStaffRow[]): string {
  const idCount = new Map<string, number>();
  for (const r of rows) {
    if (r.employeeId && /^\d+$/.test(r.employeeId)) {
      idCount.set(r.employeeId, (idCount.get(r.employeeId) ?? 0) + 1);
    }
  }

  return rows
    .map((r) => {
      const hasTruncated = r.name.includes('اللـ') || r.name.includes('الـ...');
      const isDuplicate = r.employeeId ? (idCount.get(r.employeeId) ?? 0) > 1 : false;

      let status: string;
      if (!r.employeeId) {
        status = 'بدون رقم وظيفي';
      } else if (isDuplicate) {
        status = 'تحقق_الرقم_مكرر';
      } else if (hasTruncated) {
        status = 'بحاجة_مراجعة_الاسم';
      } else if (!/^\d+$/.test(r.employeeId)) {
        status = 'للمراجعة';
      } else {
        status = r.explicitStatus && r.explicitStatus !== 'تحقق_الرقم_مكرر' && r.explicitStatus !== 'بدون رقم وظيفي'
          ? r.explicitStatus
          : 'مؤكد';
      }

      return `${r.name} | ${r.employeeId} | ${status}`;
    })
    .join('\n')
    .slice(0, MAX_STAFF_CHARS);
}

function readCurrentReferenceEntriesInTx(db: DatabaseSync): {
  rawNames: string;
  entries: StaffEntry[];
  updatedAt: string;
  updatedBy: string;
} {
  const row = db
    .prepare(`SELECT raw_names, updated_at, updated_by FROM reference_staff WHERE id = 1`)
    .get() as
    | { raw_names?: string; updated_at?: string; updated_by?: string }
    | undefined;

  const rawNames = typeof row?.raw_names === 'string' ? row.raw_names : '';
  return {
    rawNames,
    entries: parseCanonicalStaffList(rawNames),
    updatedAt: row?.updated_at ?? '',
    updatedBy: row?.updated_by ?? '',
  };
}

function findEntryIndex(
  entries: StaffEntry[],
  target: { lineIndex?: number; name?: string; employeeId?: string },
): number {
  const targetNameKey = normalizeStaffNameKey(target.name ?? '');
  const targetId = sanitizeEmployeeId(target.employeeId ?? '');

  if (targetNameKey) {
    // 1. Exact match on both normalized name and employeeId
    const exactBoth = entries.findIndex(
      (e) =>
        normalizeStaffNameKey(e.name) === targetNameKey &&
        sanitizeEmployeeId(e.employeeId) === targetId,
    );
    if (exactBoth >= 0) return exactBoth;

    // 2. Match by lineIndex if name also agrees
    if (typeof target.lineIndex === 'number') {
      const byLine = entries.findIndex(
        (e) =>
          e.lineIndex === target.lineIndex &&
          normalizeStaffNameKey(e.name) === targetNameKey,
      );
      if (byLine >= 0) return byLine;
    }
  }

  if (typeof target.lineIndex === 'number') {
    const byLineOnly = entries.findIndex((e) => e.lineIndex === target.lineIndex);
    if (byLineOnly >= 0) return byLineOnly;
  }

  return -1;
}

export interface StaffMemberMutationResult {
  rawNames: string;
  updatedAt: string;
  updatedBy: string;
  updatedByName: string;
  auditEntry: StaffAuditEntry;
  member: StaffEntry;
}

export function addReferenceStaffMember(input: {
  name: string;
  employeeId?: string;
  actorId: string;
  actorName?: string;
}): StaffMemberMutationResult {
  const name = sanitizeTextField(input.name, 200);
  const employeeId = sanitizeEmployeeId(input.employeeId);

  if (!name) {
    throw new StaffConflictError('الاسم الكامل للمنتسب مطلوب.', 400);
  }
  if (employeeId && !/^\d+$/.test(employeeId)) {
    throw new StaffConflictError(
      'يجب أن يحتوي الرقم الوظيفي على أرقام فقط، أو يُترك فارغاً إذا لم يتوفر.',
      400,
    );
  }

  return withTransaction((db) => {
    const current = readCurrentReferenceEntriesInTx(db);
    const nameKey = normalizeStaffNameKey(name);

    const existingByName = current.entries.find(
      (e) => normalizeStaffNameKey(e.name) === nameKey,
    );
    if (existingByName) {
      throw new StaffConflictError(
        `المنتسب (${existingByName.name}) مسجّل مسبقاً برقم وظيفي (${existingByName.employeeId || 'بدون رقم'}).`,
        409,
        { reason: 'duplicate_name', existing: existingByName },
      );
    }

    if (employeeId) {
      const existingById = current.entries.find(
        (e) => sanitizeEmployeeId(e.employeeId) === employeeId,
      );
      if (existingById) {
        throw new StaffConflictError(
          `الرقم الوظيفي (${employeeId}) مستخدم مسبقاً للمنتسب (${existingById.name}). لا يُسمح بتكرار الرقم الوظيفي.`,
          409,
          { reason: 'duplicate_id', existing: existingById },
        );
      }
    }

    const rows: EditableStaffRow[] = current.entries.map((e) => ({
      name: e.name,
      employeeId: sanitizeEmployeeId(e.employeeId),
      explicitStatus: e.status,
    }));
    rows.push({
      name,
      employeeId,
      explicitStatus: employeeId ? 'مؤكد' : 'بدون رقم وظيفي',
    });

    const nextRaw = serializeCanonicalRows(rows);
    const updatedAt = new Date().toISOString();
    const actorId = input.actorId || 'system';
    const updatedByName = resolveActorName(db, actorId, input.actorName);

    db.prepare(
      `INSERT OR REPLACE INTO reference_staff (id, raw_names, updated_at, updated_by)
       VALUES (1, ?, ?, ?)`,
    ).run(nextRaw, updatedAt, actorId);

    const nextEntries = parseCanonicalStaffList(nextRaw);
    const createdMember = nextEntries[nextEntries.length - 1];

    const auditEntry = recordStaffAuditEntry(db, {
      action: 'create',
      summary: `إضافة منتسب: ${name} (${employeeId || 'بدون رقم وظيفي'})`,
      actorId,
      actorName: updatedByName,
      before: null,
      after: {
        name: createdMember.name,
        employeeId: createdMember.employeeId,
        status: createdMember.status,
      },
    });

    return {
      rawNames: nextRaw,
      updatedAt,
      updatedBy: actorId,
      updatedByName,
      auditEntry,
      member: createdMember,
    };
  });
}

export function updateReferenceStaffMember(input: {
  originalLineIndex?: number;
  originalName: string;
  originalEmployeeId?: string;
  name: string;
  employeeId?: string;
  actorId: string;
  actorName?: string;
}): StaffMemberMutationResult {
  const newName = sanitizeTextField(input.name, 200);
  const newEmployeeId = sanitizeEmployeeId(input.employeeId);

  if (!newName) {
    throw new StaffConflictError('الاسم الكامل للمنتسب مطلوب.', 400);
  }
  if (newEmployeeId && !/^\d+$/.test(newEmployeeId)) {
    throw new StaffConflictError(
      'يجب أن يحتوي الرقم الوظيفي على أرقام فقط، أو يُترك فارغاً إذا لم يتوفر.',
      400,
    );
  }

  return withTransaction((db) => {
    const current = readCurrentReferenceEntriesInTx(db);
    const idx = findEntryIndex(current.entries, {
      lineIndex: input.originalLineIndex,
      name: input.originalName,
      employeeId: input.originalEmployeeId,
    });
    if (idx < 0) {
      throw new StaffConflictError(
        'تعذّر العثور على السجل المطلوب تعديله؛ حدّث الصفحة وحاول مرة أخرى.',
        404,
      );
    }

    const beforeEntry = current.entries[idx];
    const newNameKey = normalizeStaffNameKey(newName);

    const dupName = current.entries.find(
      (e, i) => i !== idx && normalizeStaffNameKey(e.name) === newNameKey,
    );
    if (dupName) {
      throw new StaffConflictError(
        `يوجد سجل آخر بنفس الاسم (${dupName.name}) ورقم وظيفي (${dupName.employeeId || 'بدون رقم'}).`,
        409,
        { reason: 'duplicate_name', existing: dupName },
      );
    }

    if (newEmployeeId) {
      const dupId = current.entries.find(
        (e, i) => i !== idx && sanitizeEmployeeId(e.employeeId) === newEmployeeId,
      );
      if (dupId) {
        throw new StaffConflictError(
          `الرقم الوظيفي (${newEmployeeId}) مستخدم مسبقاً للمنتسب (${dupId.name}). لا يُسمح بتكرار الرقم الوظيفي.`,
          409,
          { reason: 'duplicate_id', existing: dupId },
        );
      }
    }

    const rows: EditableStaffRow[] = current.entries.map((e, i) =>
      i === idx
        ? {
            name: newName,
            employeeId: newEmployeeId,
            explicitStatus: newEmployeeId ? 'مؤكد' : 'بدون رقم وظيفي',
          }
        : {
            name: e.name,
            employeeId: sanitizeEmployeeId(e.employeeId),
            explicitStatus: e.status,
          },
    );

    const nextRaw = serializeCanonicalRows(rows);
    const updatedAt = new Date().toISOString();
    const actorId = input.actorId || 'system';
    const updatedByName = resolveActorName(db, actorId, input.actorName);

    db.prepare(
      `INSERT OR REPLACE INTO reference_staff (id, raw_names, updated_at, updated_by)
       VALUES (1, ?, ?, ?)`,
    ).run(nextRaw, updatedAt, actorId);

    const nextEntries = parseCanonicalStaffList(nextRaw);
    const updatedMember = nextEntries[idx];

    const auditEntry = recordStaffAuditEntry(db, {
      action: 'update',
      summary: `تعديل منتسب: ${beforeEntry.name} (${beforeEntry.employeeId || 'بدون رقم'}) ← ${updatedMember.name} (${updatedMember.employeeId || 'بدون رقم'})`,
      actorId,
      actorName: updatedByName,
      before: {
        name: beforeEntry.name,
        employeeId: beforeEntry.employeeId,
        status: beforeEntry.status,
      },
      after: {
        name: updatedMember.name,
        employeeId: updatedMember.employeeId,
        status: updatedMember.status,
      },
    });

    return {
      rawNames: nextRaw,
      updatedAt,
      updatedBy: actorId,
      updatedByName,
      auditEntry,
      member: updatedMember,
    };
  });
}

export function deleteReferenceStaffMember(input: {
  lineIndex?: number;
  name: string;
  employeeId?: string;
  actorId: string;
  actorName?: string;
}): Omit<StaffMemberMutationResult, 'member'> & { deletedMember: StaffEntry } {
  return withTransaction((db) => {
    const current = readCurrentReferenceEntriesInTx(db);
    const idx = findEntryIndex(current.entries, {
      lineIndex: input.lineIndex,
      name: input.name,
      employeeId: input.employeeId,
    });
    if (idx < 0) {
      throw new StaffConflictError(
        'تعذّر العثور على السجل المطلوب حذفه؛ قد يكون محذوفاً مسبقاً.',
        404,
      );
    }

    const deletedMember = current.entries[idx];
    const rows: EditableStaffRow[] = current.entries
      .filter((_, i) => i !== idx)
      .map((e) => ({
        name: e.name,
        employeeId: sanitizeEmployeeId(e.employeeId),
        explicitStatus: e.status,
      }));

    const nextRaw = serializeCanonicalRows(rows);
    const updatedAt = new Date().toISOString();
    const actorId = input.actorId || 'system';
    const updatedByName = resolveActorName(db, actorId, input.actorName);

    db.prepare(
      `INSERT OR REPLACE INTO reference_staff (id, raw_names, updated_at, updated_by)
       VALUES (1, ?, ?, ?)`,
    ).run(nextRaw, updatedAt, actorId);

    const auditEntry = recordStaffAuditEntry(db, {
      action: 'delete',
      summary: `حذف منتسب: ${deletedMember.name} (${deletedMember.employeeId || 'بدون رقم وظيفي'})`,
      actorId,
      actorName: updatedByName,
      before: {
        name: deletedMember.name,
        employeeId: deletedMember.employeeId,
        status: deletedMember.status,
      },
      after: null,
    });

    return {
      rawNames: nextRaw,
      updatedAt,
      updatedBy: actorId,
      updatedByName,
      auditEntry,
      deletedMember,
    };
  });
}

export interface StaffImportConflict {
  raw: string;
  name: string;
  employeeId: string;
  reason: string;
  existingName?: string;
  existingEmployeeId?: string;
}

export interface StaffMergeImportResult {
  rawNames: string;
  updatedAt: string;
  updatedBy: string;
  updatedByName: string;
  backupFilePath: string | null;
  totalLinesRead: number;
  skippedHeaders: number;
  addedCount: number;
  addedConfirmedCount: number;
  addedMissingIdCount: number;
  addedDuplicateFlaggedCount: number;
  skippedDuplicates: Array<{ name: string; employeeId: string; raw: string }>;
  conflicts: StaffImportConflict[];
  unparseable: string[];
  auditEntry: StaffAuditEntry;
}

/**
 * Safely merges an incoming staff list into SQLite reference_staff:
 * 1. Creates a verified SQLite backup BEFORE writing (unless skipBackup is true for unit tests).
 * 2. Preserves ALL existing records without deleting or overwriting them.
 * 3. Skips exact duplicates cleanly.
 * 4. Reports conflicts against existing records without modifying existing rows.
 * 5. Never invents IDs for records missing an employee ID.
 * 6. Flags duplicate numeric IDs appearing inside the incoming batch for human review.
 */
export async function mergeImportReferenceStaff(
  incomingRaw: string,
  options: {
    actorId: string;
    actorName?: string;
    sourceLabel?: string;
    skipBackup?: boolean;
  },
): Promise<StaffMergeImportResult> {
  let backupFilePath: string | null = null;
  if (!options.skipBackup) {
    const backup = await runDailySqliteBackup({ force: true });
    if (!backup.filePath) {
      throw new Error('تعذّر إنشاء نسخة احتياطية قبل الاستيراد؛ أُلغيت العملية حفاظاً على البيانات.');
    }
    backupFilePath = backup.filePath;
  }

  const rawLines = String(incomingRaw || '')
    .replace(CONTROL_CHARS_RX, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  let skippedHeaders = 0;
  const contentLines: string[] = [];
  for (const line of rawLines) {
    if (HEADER_LINE_RX.test(line)) {
      skippedHeaders++;
      continue;
    }
    contentLines.push(line);
  }

  const parsedIncoming = parseCanonicalStaffList(contentLines.join('\n'));
  const unparseable: string[] = [];
  if (parsedIncoming.length < contentLines.length) {
    const parsedRawSet = new Set(parsedIncoming.map((p) => p.raw));
    for (const line of contentLines) {
      if (!parsedRawSet.has(line)) unparseable.push(line);
    }
  }

  return withTransaction((db) => {
    const current = readCurrentReferenceEntriesInTx(db);
    const existingRows: EditableStaffRow[] = current.entries.map((e) => ({
      name: e.name,
      employeeId: sanitizeEmployeeId(e.employeeId),
      explicitStatus: e.status,
    }));

    const existingByName = new Map<string, StaffEntry>();
    const existingById = new Map<string, StaffEntry>();
    for (const e of current.entries) {
      existingByName.set(normalizeStaffNameKey(e.name), e);
      const cid = sanitizeEmployeeId(e.employeeId);
      if (cid) existingById.set(cid, e);
    }

    const addedRows: EditableStaffRow[] = [];
    const seenIncomingExact = new Set<string>();
    const incomingIdCount = new Map<string, number>();

    for (const item of parsedIncoming) {
      const cid = sanitizeEmployeeId(item.employeeId);
      if (cid && /^\d+$/.test(cid)) {
        incomingIdCount.set(cid, (incomingIdCount.get(cid) ?? 0) + 1);
      }
    }

    const skippedDuplicates: Array<{ name: string; employeeId: string; raw: string }> = [];
    const conflicts: StaffImportConflict[] = [];
    let addedConfirmedCount = 0;
    let addedMissingIdCount = 0;
    let addedDuplicateFlaggedCount = 0;

    for (const item of parsedIncoming) {
      const name = sanitizeTextField(item.name, 200);
      const employeeId = sanitizeEmployeeId(item.employeeId);
      const nameKey = normalizeStaffNameKey(name);
      const exactKey = `${nameKey}::${employeeId}`;

      if (!name) {
        unparseable.push(item.raw);
        continue;
      }

      // Skip duplicates within incoming file itself (same name & same ID)
      if (seenIncomingExact.has(exactKey)) {
        skippedDuplicates.push({ name, employeeId, raw: item.raw });
        continue;
      }
      seenIncomingExact.add(exactKey);

      const matchByName = existingByName.get(nameKey);
      const matchById = employeeId ? existingById.get(employeeId) : undefined;

      // Exact match already in DB -> skip cleanly
      if (matchByName && sanitizeEmployeeId(matchByName.employeeId) === employeeId) {
        skippedDuplicates.push({ name, employeeId, raw: item.raw });
        continue;
      }

      // Same name exists with DIFFERENT employee ID -> conflict (never overwrite!)
      if (matchByName) {
        conflicts.push({
          raw: item.raw,
          name,
          employeeId,
          reason: 'الاسم مسجّل مسبقاً برقم وظيفي مختلف؛ لم يُستبدل السجل الموجود.',
          existingName: matchByName.name,
          existingEmployeeId: matchByName.employeeId,
        });
        continue;
      }

      // Existing DB record already uses this employee ID for a different name -> conflict
      if (matchById) {
        conflicts.push({
          raw: item.raw,
          name,
          employeeId,
          reason: 'الرقم الوظيفي مسجّل مسبقاً لمنتسب آخر؛ لم يُضف السجل المتعارض.',
          existingName: matchById.name,
          existingEmployeeId: matchById.employeeId,
        });
        continue;
      }

      // Brand new record: check if its numeric ID is duplicated within this incoming batch
      const isBatchDup = employeeId ? (incomingIdCount.get(employeeId) ?? 0) > 1 : false;
      if (isBatchDup) {
        addedDuplicateFlaggedCount++;
        conflicts.push({
          raw: item.raw,
          name,
          employeeId,
          reason: 'رقم وظيفي مكرر لأكثر من اسم داخل القائمة المستوردة؛ أُضيف بوسم للمراجعة دون اعتماد رقمي تلقائي.',
        });
        addedRows.push({
          name,
          employeeId,
          explicitStatus: 'تحقق_الرقم_مكرر',
        });
      } else if (!employeeId) {
        addedMissingIdCount++;
        addedRows.push({
          name,
          employeeId: '',
          explicitStatus: 'بدون رقم وظيفي',
        });
      } else if (name.includes('اللـ') || name.includes('الـ...')) {
        addedRows.push({
          name,
          employeeId,
          explicitStatus: 'بحاجة_مراجعة_الاسم',
        });
      } else {
        addedConfirmedCount++;
        addedRows.push({
          name,
          employeeId,
          explicitStatus: 'مؤكد',
        });
      }
    }

    const finalRows = [...existingRows, ...addedRows];
    const nextRaw = serializeCanonicalRows(finalRows);
    const updatedAt = new Date().toISOString();
    const actorId = options.actorId || 'system';
    const updatedByName = resolveActorName(db, actorId, options.actorName);

    db.prepare(
      `INSERT OR REPLACE INTO reference_staff (id, raw_names, updated_at, updated_by)
       VALUES (1, ?, ?, ?)`,
    ).run(nextRaw, updatedAt, actorId);

    const summary = `استيراد قائمة منتسبين (${options.sourceLabel || 'ملف مرفق'}): أُضيف ${addedRows.length}، مكرر متخطّى ${skippedDuplicates.length}، تعارض/مراجعة ${conflicts.length}`;

    const auditEntry = recordStaffAuditEntry(db, {
      action: 'import',
      summary,
      actorId,
      actorName: updatedByName,
      before: { totalCount: existingRows.length },
      after: {
        totalCount: finalRows.length,
        addedCount: addedRows.length,
        addedConfirmedCount,
        addedMissingIdCount,
        addedDuplicateFlaggedCount,
        skippedDuplicatesCount: skippedDuplicates.length,
        conflictsCount: conflicts.length,
        backupFilePath,
      },
    });

    return {
      rawNames: nextRaw,
      updatedAt,
      updatedBy: actorId,
      updatedByName,
      backupFilePath,
      totalLinesRead: rawLines.length,
      skippedHeaders,
      addedCount: addedRows.length,
      addedConfirmedCount,
      addedMissingIdCount,
      addedDuplicateFlaggedCount,
      skippedDuplicates,
      conflicts,
      unparseable,
      auditEntry,
    };
  });
}
