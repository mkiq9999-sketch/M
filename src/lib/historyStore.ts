import type { HistoryRecord } from '../types';

export const MAX_HISTORY_ITEMS = 30;
export const MAX_REF_CHARS = 35_000;
export const MAX_SOURCE_CHARS = 50_000;

function historyKey(userId: string): string {
  return `sadeed_history_v2:${userId || 'local'}`;
}

function backupKey(userId: string): string {
  return `sadeed_history_backup_v2:${userId || 'local'}`;
}

function clampRecord(item: HistoryRecord): HistoryRecord {
  return {
    ...item,
    sourceText: (item.sourceText || '').slice(0, MAX_SOURCE_CHARS),
    resultText: (item.resultText || '').slice(0, MAX_SOURCE_CHARS),
    summaryText: item.summaryText ? item.summaryText.slice(0, 1000) : undefined,
  };
}

export function loadHistory(userId: string): HistoryRecord[] {
  try {
    const raw = window.localStorage.getItem(historyKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return (parsed as HistoryRecord[]).slice(0, MAX_HISTORY_ITEMS);
      }
    }
    // Check backup if main key is missing
    const backup = window.localStorage.getItem(backupKey(userId));
    if (backup) {
      const parsedBackup = JSON.parse(backup);
      if (Array.isArray(parsedBackup)) {
        return (parsedBackup as HistoryRecord[]).slice(0, MAX_HISTORY_ITEMS);
      }
    }
  } catch {
    // ignore corrupted storage safely
  }
  return [];
}

export function loadHistoryBackup(userId: string): HistoryRecord[] {
  try {
    const raw = window.localStorage.getItem(backupKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(
  userId: string,
  records: HistoryRecord[],
): { ok: boolean; error?: string; records: HistoryRecord[] } {
  const normalized = records.slice(0, MAX_HISTORY_ITEMS).map(clampRecord);
  try {
    const serialized = JSON.stringify(normalized);
    window.localStorage.setItem(historyKey(userId), serialized);
    window.localStorage.setItem(backupKey(userId), serialized);
    return { ok: true, records: normalized };
  } catch {
    return {
      ok: false,
      error: 'تعذّر حفظ السجل في مساحة المتصفح؛ بقيت البيانات السابقة محفوظة دون حذف.',
      records,
    };
  }
}

export function appendHistoryItem(
  userId: string,
  current: HistoryRecord[],
  item: HistoryRecord,
): { ok: boolean; error?: string; records: HistoryRecord[] } {
  const clamped = clampRecord(item);
  // Newest first, capped strictly at 30 items (oldest automatically pruned)
  const next = [clamped, ...current].slice(0, MAX_HISTORY_ITEMS);
  return saveHistory(userId, next);
}

export function deleteHistoryItem(
  userId: string,
  current: HistoryRecord[],
  id: string,
): { ok: boolean; error?: string; records: HistoryRecord[] } {
  const next = current.filter((item) => item.id !== id);
  return saveHistory(userId, next);
}

export function clearHistory(userId: string): { ok: boolean; error?: string } {
  try {
    window.localStorage.setItem(historyKey(userId), JSON.stringify([]));
    return { ok: true };
  } catch {
    return { ok: false, error: 'تعذّر مسح السجل حالياً.' };
  }
}

export function clampHistoryItem(item: HistoryRecord): HistoryRecord {
  return clampRecord(item);
}

export function normalizeHistoryList(records: HistoryRecord[]): HistoryRecord[] {
  return records.slice(0, MAX_HISTORY_ITEMS).map(clampRecord);
}

export function purgeLocalHistoryStorage(userId: string): void {
  try {
    window.localStorage.removeItem(historyKey(userId));
    window.localStorage.removeItem(backupKey(userId));
  } catch {
    // ignore
  }
}
