/**
 * One-time safe migration for legacy localStorage keys (sadeed_* v1 and dar_quran_*).
 *
 * Rules:
 * - Never overwrites an existing non-empty canonical v2 key.
 * - Verifies the copied value before removing the legacy key.
 * - Never migrates auth tokens into localStorage (session tokens live in memory only).
 * - Wrapped in try/catch so private browsing / storage quota errors never break startup.
 */

export const LEGACY_KEY_MIGRATIONS: ReadonlyArray<{
  from: string;
  to: string;
}> = [
  { from: 'dar_quran_custom_theme', to: 'sadeed_custom_theme_v2' },
  { from: 'dar_quran_theme_mode', to: 'sadeed_theme_mode_v2' },
  { from: 'dar_quran_pwa_dismissed', to: 'sadeed_pwa_dismissed_v2' },
  { from: 'dar_quran_processing_mode', to: 'sadeed_processing_mode_v2' },
  { from: 'dar_quran_names', to: 'sadeed_names_v2' },
  { from: 'sadeed_custom_theme_v1', to: 'sadeed_custom_theme_v2' },
  { from: 'sadeed_theme_mode_v1', to: 'sadeed_theme_mode_v2' },
  { from: 'sadeed_pwa_dismissed_v1', to: 'sadeed_pwa_dismissed_v2' },
  { from: 'sadeed_processing_mode_v1', to: 'sadeed_processing_mode_v2' },
  { from: 'sadeed_names_v1', to: 'sadeed_names_v2' },
  { from: 'sadeed_memory_v1', to: 'sadeed_memory_v2:local' },
  { from: 'sadeed_history_v1', to: 'sadeed_history_v2:local' },
  { from: 'sadeed_history_backup_v1', to: 'sadeed_history_backup_v2:local' },
];

const DEPRECATED_TOKEN_KEYS: ReadonlyArray<string> = [
  'dar_quran_user_token',
  'sadeed_user_token',
  'sadeed_session_token',
];

export const STORAGE_MIGRATION_DONE_KEY = 'sadeed_storage_migration_v2_done';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function migrateLegacyStorageKeys(storage?: StorageLike): {
  migrated: Array<{ from: string; to: string }>;
  removedTokens: string[];
  skippedExisting: string[];
} {
  const migrated: Array<{ from: string; to: string }> = [];
  const removedTokens: string[] = [];
  const skippedExisting: string[] = [];

  const store: StorageLike | undefined =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) {
    return { migrated, removedTokens, skippedExisting };
  }

  try {
    // Always purge deprecated auth token keys so tokens never linger in localStorage.
    for (const tokenKey of DEPRECATED_TOKEN_KEYS) {
      if (store.getItem(tokenKey) !== null) {
        store.removeItem(tokenKey);
        removedTokens.push(tokenKey);
      }
    }

    if (store.getItem(STORAGE_MIGRATION_DONE_KEY) === '1') {
      return { migrated, removedTokens, skippedExisting };
    }

    for (const { from, to } of LEGACY_KEY_MIGRATIONS) {
      const legacyVal = store.getItem(from);
      if (legacyVal === null) continue;

      const existingTarget = store.getItem(to);
      if (existingTarget === null) {
        store.setItem(to, legacyVal);
        // Verify write succeeded before deleting the old key.
        if (store.getItem(to) === legacyVal) {
          store.removeItem(from);
          migrated.push({ from, to });
        }
      } else if (existingTarget === legacyVal) {
        store.removeItem(from);
        migrated.push({ from, to });
      } else {
        // Keep both intact rather than risking silent user data loss.
        skippedExisting.push(from);
      }
    }

    // Also migrate any user-scoped legacy keys like sadeed_memory_v1:<id> or sadeed_history_v1:<id>.
    if (typeof (store as Storage).length === 'number' && typeof (store as Storage).key === 'function') {
      const nativeStore = store as Storage;
      const dynamicMigrations: Array<{ from: string; to: string }> = [];
      for (let i = 0; i < nativeStore.length; i++) {
        const key = nativeStore.key(i);
        if (!key) continue;
        if (key.startsWith('sadeed_memory_v1:')) {
          dynamicMigrations.push({ from: key, to: key.replace('sadeed_memory_v1:', 'sadeed_memory_v2:') });
        } else if (key.startsWith('sadeed_history_v1:')) {
          dynamicMigrations.push({ from: key, to: key.replace('sadeed_history_v1:', 'sadeed_history_v2:') });
        } else if (key.startsWith('sadeed_history_backup_v1:')) {
          dynamicMigrations.push({
            from: key,
            to: key.replace('sadeed_history_backup_v1:', 'sadeed_history_backup_v2:'),
          });
        } else if (key.startsWith('dar_quran_memory:')) {
          dynamicMigrations.push({ from: key, to: key.replace('dar_quran_memory:', 'sadeed_memory_v2:') });
        } else if (key.startsWith('dar_quran_history:')) {
          dynamicMigrations.push({ from: key, to: key.replace('dar_quran_history:', 'sadeed_history_v2:') });
        }
      }
      for (const { from, to } of dynamicMigrations) {
        const legacyVal = store.getItem(from);
        if (legacyVal === null) continue;
        const existingTarget = store.getItem(to);
        if (existingTarget === null) {
          store.setItem(to, legacyVal);
          if (store.getItem(to) === legacyVal) {
            store.removeItem(from);
            migrated.push({ from, to });
          }
        } else if (existingTarget === legacyVal) {
          store.removeItem(from);
          migrated.push({ from, to });
        } else {
          skippedExisting.push(from);
        }
      }
    }

    if (skippedExisting.length === 0) {
      store.setItem(STORAGE_MIGRATION_DONE_KEY, '1');
    }
  } catch {
    // Ignore storage access errors (private browsing / quota exceeded)
  }

  return { migrated, removedTokens, skippedExisting };
}
