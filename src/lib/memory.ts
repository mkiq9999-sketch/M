import type {
  HistoryRecord,
  MemoryStore,
  PendingRuleSuggestion,
  RuleConflict,
  RuleRecord,
} from '../types';

export const MAX_RULES = 60;
export const NAMES_KEY = 'sadeed_names_v2';
export const THEME_KEY = 'sadeed_theme_mode_v2';

function memoryStorageKey(userId: string): string {
  return `sadeed_memory_v2:${userId || 'local'}`;
}

function preMigrationBackupKey(userId: string): string {
  return `sadid_pre_sqlite_migration_backup_v1:${userId || 'local'}`;
}

export interface PreSqliteMigrationBackup {
  backedUpAt: string;
  userId: string;
  memoryUser?: MemoryStore;
  memoryLocal?: MemoryStore;
  historyUser?: HistoryRecord[];
  historyLocal?: HistoryRecord[];
  customNames?: string;
}

export function createPreSqliteMigrationBackup(
  userId: string,
  snapshot: Omit<PreSqliteMigrationBackup, 'backedUpAt' | 'userId'>,
): boolean {
  try {
    const key = preMigrationBackupKey(userId);
    const existing = window.localStorage.getItem(key);
    const hasAnyData = Boolean(
      (snapshot.memoryUser &&
        (snapshot.memoryUser.rules.length > 0 ||
          snapshot.memoryUser.corrections.length > 0 ||
          (snapshot.memoryUser.pendingSuggestions?.length ?? 0) > 0)) ||
        (snapshot.memoryLocal &&
          (snapshot.memoryLocal.rules.length > 0 ||
            snapshot.memoryLocal.corrections.length > 0 ||
            (snapshot.memoryLocal.pendingSuggestions?.length ?? 0) > 0)) ||
        (snapshot.historyUser && snapshot.historyUser.length > 0) ||
        (snapshot.historyLocal && snapshot.historyLocal.length > 0) ||
        (snapshot.customNames && snapshot.customNames.trim().length > 0),
    );
    if (!hasAnyData) return false;
    if (existing) {
      // Preserve first pre-migration snapshot unless it was empty
      try {
        const parsed = JSON.parse(existing) as Partial<PreSqliteMigrationBackup>;
        if (parsed && parsed.backedUpAt) return true;
      } catch {
        // overwrite corrupted entry
      }
    }
    const payload: PreSqliteMigrationBackup = {
      backedUpAt: new Date().toISOString(),
      userId,
      ...snapshot,
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadPreSqliteMigrationBackup(
  userId: string,
): PreSqliteMigrationBackup | null {
  try {
    const raw = window.localStorage.getItem(preMigrationBackupKey(userId));
    if (!raw) return null;
    return JSON.parse(raw) as PreSqliteMigrationBackup;
  } catch {
    return null;
  }
}

export function normalizeMemoryStore(raw: Partial<MemoryStore> | null | undefined): MemoryStore {
  const corrections = Array.isArray(raw?.corrections) ? raw!.corrections : [];
  const rules = Array.isArray(raw?.rules)
    ? raw!.rules.slice(-MAX_RULES).map((r) => ({
        ...r,
        status: r.status ?? 'active',
      }))
    : [];
  const pendingSuggestions = Array.isArray(raw?.pendingSuggestions)
    ? raw!.pendingSuggestions
    : [];
  const conflicts = Array.isArray(raw?.conflicts) ? raw!.conflicts : [];

  return { corrections, rules, pendingSuggestions, conflicts };
}

export function loadMemory(userId = 'local'): { memory: MemoryStore; persistent: boolean } {
  try {
    const raw = window.localStorage.getItem(memoryStorageKey(userId));
    if (!raw) {
      return {
        memory: { corrections: [], rules: [], pendingSuggestions: [], conflicts: [] },
        persistent: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<MemoryStore>;
    return {
      memory: normalizeMemoryStore(parsed),
      persistent: true,
    };
  } catch {
    return {
      memory: { corrections: [], rules: [], pendingSuggestions: [], conflicts: [] },
      persistent: false,
    };
  }
}

export function saveMemory(memory: MemoryStore, userId = 'local'): boolean {
  try {
    const normalized = normalizeMemoryStore(memory);
    window.localStorage.setItem(memoryStorageKey(userId), JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function loadCustomNames(fallback: string): string {
  try {
    const saved = window.localStorage.getItem(NAMES_KEY);
    return saved !== null ? saved : fallback;
  } catch {
    return fallback;
  }
}

export function saveCustomNames(raw: string): boolean {
  try {
    window.localStorage.setItem(NAMES_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function saveTheme(theme: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

function normForConflict(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NEGATION_MARKERS = ['لا ', 'عدم ', 'يمنع ', 'ممنوع ', 'بدون ', 'دون ', 'تجاهل '];

/**
 * Automated conflict & contradiction check comparing a candidate rule against active rules.
 */
export function detectRuleConflict(
  candidateText: string,
  candidateCat: string,
  existingRules: RuleRecord[],
): { rule: RuleRecord; reason: string } | null {
  const normCand = normForConflict(candidateText);
  const candTokens = new Set(
    normCand.split(' ').filter((w) => w.length >= 3),
  );
  if (candTokens.size === 0) return null;

  const candHasNeg = NEGATION_MARKERS.some((m) => normCand.includes(normForConflict(m)));

  for (const r of existingRules) {
    if ((r.status ?? 'active') !== 'active') continue;
    const sameScope =
      r.cat === '*' || candidateCat === '*' || r.cat === candidateCat;
    if (!sameScope) continue;

    const normEx = normForConflict(r.text);
    const exTokens = new Set(normEx.split(' ').filter((w) => w.length >= 3));
    if (exTokens.size === 0) continue;

    let overlap = 0;
    for (const tok of candTokens) {
      if (exTokens.has(tok)) overlap++;
    }
    const similarity = overlap / Math.max(1, Math.min(candTokens.size, exTokens.size));
    const exHasNeg = NEGATION_MARKERS.some((m) => normEx.includes(normForConflict(m)));

    if (similarity >= 0.55 && candHasNeg !== exHasNeg) {
      return {
        rule: r,
        reason: 'تناقض محتمل بين الإثبات والنفي في نفس الموضوع والتصنيف.',
      };
    }
    if (similarity >= 0.8) {
      return {
        rule: r,
        reason: 'تداخل كبير مع قاعدة نشطة موجودة مسبقاً.',
      };
    }
  }
  return null;
}

export function createPendingSuggestion(
  text: string,
  cat: string,
  existingRules: RuleRecord[],
  source = 'إضافة يدوية',
): { suggestion: PendingRuleSuggestion; conflict: RuleConflict | null } {
  const id = 'PS' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const found = detectRuleConflict(text, cat, existingRules);
  const suggestion: PendingRuleSuggestion = {
    id,
    time: new Date().toISOString(),
    cat: cat || '*',
    text: text.trim(),
    source,
    conflictWithId: found?.rule.id,
  };
  const conflict: RuleConflict | null = found
    ? {
        id: 'CF' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        time: new Date().toISOString(),
        existingRuleId: found.rule.id,
        existingRuleText: found.rule.text,
        candidateId: id,
        candidateText: text.trim(),
        cat: cat || '*',
        reason: found.reason,
        resolved: false,
      }
    : null;
  return { suggestion, conflict };
}

export function purgeLocalMemoryStorage(
  userId: string,
  purgeCustomNames = false,
  purgePreMigrationBackup = false,
): void {
  try {
    window.localStorage.removeItem(memoryStorageKey(userId));
    if (purgeCustomNames) {
      window.localStorage.removeItem(NAMES_KEY);
    }
    if (purgePreMigrationBackup) {
      window.localStorage.removeItem(preMigrationBackupKey(userId));
    }
  } catch {
    // ignore
  }
}
