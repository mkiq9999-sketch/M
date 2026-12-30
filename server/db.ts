import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { ensureDir, resolveSafeDataPath } from './backup.ts';

export interface MigrationSummary {
  dbPath: string;
  migratedFiles: string[];
  counts: {
    users: number;
    authSettings: number;
    templates: number;
    generatedLetters: number;
    vehicles: number;
    referenceStaff: number;
    userMemories: number;
    userHistories: number;
    userStaff: number;
  };
  skippedFiles: string[];
}

const DB_PATH = resolveSafeDataPath(process.env.SQLITE_DB_PATH, 'app.sqlite');

// Keep existing store-path env vars working for one-time JSON → SQLite import
const LEGACY_PATHS = {
  users: resolveSafeDataPath(process.env.USERS_STORE_PATH, 'users.json'),
  authSettings: resolveSafeDataPath(
    process.env.AUTH_SETTINGS_PATH,
    'auth-settings.json',
  ),
  templates: resolveSafeDataPath(
    process.env.BOOK_TEMPLATES_STORE_PATH,
    'book-templates.json',
  ),
  generatedLetters: resolveSafeDataPath(
    process.env.GENERATED_LETTERS_STORE_PATH,
    'generated-letters.json',
  ),
  vehicles: resolveSafeDataPath(process.env.VEHICLES_STORE_PATH, 'vehicles.json'),
  referenceStaff: resolveSafeDataPath(
    process.env.REFERENCE_STAFF_STORE_PATH,
    'reference-staff.json',
  ),
  userSpacesDir: resolveSafeDataPath(process.env.USER_SPACES_DIR, 'user-spaces'),
};

let dbInstance: DatabaseSync | null = null;
let lastMigrationSummary: MigrationSummary | null = null;

export function getDbPath(): string {
  return DB_PATH;
}

export function getLastMigrationSummary(): MigrationSummary | null {
  return lastMigrationSummary;
}

const SCHEMA_VERSION = 2;

function safeChmod(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.chmodSync(filePath, 0o600);
  } catch {
    // Ignore on filesystems without POSIX permissions
  }
}

function migrateSchema(db: DatabaseSync): void {
  try {
    const row = db.prepare(`PRAGMA user_version`).get() as { user_version?: number } | undefined;
    const currentVersion = Number(row?.user_version ?? 0);
    if (currentVersion >= SCHEMA_VERSION) {
      return;
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (currentVersion < 1) {
        // Initial tables already created by initSchema
      }
      if (currentVersion < 2) {
        db.exec(`
          CREATE TABLE IF NOT EXISTS db_migrations_log (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL,
            description TEXT NOT NULL
          );
        `);
        const nowIso = new Date().toISOString();
        db.prepare(
          `INSERT OR IGNORE INTO db_migrations_log (version, applied_at, description)
           VALUES (?, ?, ?)`,
        ).run(2, nowIso, 'Version 2 schema hardening and audit indexes');
      }

      db.prepare(`PRAGMA user_version = ${SCHEMA_VERSION}`).run();
      db.exec('COMMIT;');
      console.log(`[db] Successfully migrated SQLite database schema to version ${SCHEMA_VERSION}`);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  } catch (err) {
    console.error('[db] Schema migration error:', err instanceof Error ? err.message : String(err));
  }
}

export function verifyDbIntegrity(db: DatabaseSync): { ok: boolean; details: string[] } {
  try {
    const rows = db.prepare(`PRAGMA integrity_check`).all() as Array<{ integrity_check?: string }>;
    const details = rows.map((r) => String(r.integrity_check ?? 'ok'));
    const ok = details.length === 1 && details[0].toLowerCase() === 'ok';
    return { ok, details };
  } catch (err) {
    return {
      ok: false,
      details: [err instanceof Error ? err.message : String(err)],
    };
  }
}

function renameToImportedBak(filePath: string): string {
  let target = `${filePath}.imported.bak`;
  if (fs.existsSync(target)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    target = `${filePath}.${stamp}.imported.bak`;
  }
  fs.renameSync(filePath, target);
  safeChmod(target);
  return target;
}

function initSchema(db: DatabaseSync): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      role TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS auth_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      lock_enabled INTEGER NOT NULL DEFAULT 0,
      allowed_sync_emails_json TEXT NOT NULL,
      owner_email TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS book_templates (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_book_templates_owner ON book_templates(owner_id);

    CREATE TABLE IF NOT EXISTS generated_letters (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_generated_letters_owner ON generated_letters(owner_id);

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      plate_norm TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vehicles_owner_plate ON vehicles(owner_id, plate_norm);

    CREATE TABLE IF NOT EXISTS reference_staff (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      raw_names TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_staff (
      owner_id TEXT PRIMARY KEY,
      raw_names TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_memory (
      owner_id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_history (
      owner_id TEXT PRIMARY KEY,
      records_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_staff_audit_created_at ON staff_audit_log(created_at DESC);

    CREATE TABLE IF NOT EXISTS user_preferences (
      owner_id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS learning_cases (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      original_text TEXT NOT NULL,
      suggested_text TEXT NOT NULL,
      approved_text TEXT NOT NULL,
      error_types_json TEXT NOT NULL,
      edit_type TEXT NOT NULL,
      category TEXT NOT NULL,
      diff_summary TEXT NOT NULL,
      confidence INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_learning_cases_owner_created ON learning_cases(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS learning_rules (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      category TEXT NOT NULL,
      edit_type TEXT NOT NULL,
      source_pattern TEXT NOT NULL,
      target_replacement TEXT NOT NULL,
      rationale TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      evidence_count INTEGER NOT NULL DEFAULT 1,
      confidence INTEGER NOT NULL DEFAULT 50,
      usage_count INTEGER NOT NULL DEFAULT 0,
      conflict_flag INTEGER NOT NULL DEFAULT 0,
      test_passed INTEGER NOT NULL DEFAULT 0,
      test_report_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      approved_by TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_learning_rules_scope_status ON learning_rules(scope, status);
    CREATE INDEX IF NOT EXISTS idx_learning_rules_owner ON learning_rules(owner_id, status);

    CREATE TABLE IF NOT EXISTS learning_terms (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      term TEXT NOT NULL,
      preferred_form TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'عام',
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_learning_terms_owner ON learning_terms(owner_id, scope, status);

    CREATE TABLE IF NOT EXISTS learning_settings (
      owner_id TEXT PRIMARY KEY,
      auto_learn_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
  `);
}

function readJsonFile(filePath: string): unknown | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch (err) {
    console.error(
      `[db] Failed to parse legacy JSON file ${path.basename(filePath)}:`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

function normalizePlateForIndex(raw: string): string {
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

function countRows(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as
    | { cnt?: number }
    | undefined;
  return Number(row?.cnt ?? 0);
}

/**
 * One-time safe import of legacy JSON store files into SQLite.
 * Only imports files that exist and renames each successfully imported file to *.imported.bak.
 */
function migrateJsonFilesToSqlite(db: DatabaseSync): MigrationSummary {
  const summary: MigrationSummary = {
    dbPath: DB_PATH,
    migratedFiles: [],
    counts: {
      users: 0,
      authSettings: 0,
      templates: 0,
      generatedLetters: 0,
      vehicles: 0,
      referenceStaff: 0,
      userMemories: 0,
      userHistories: 0,
      userStaff: 0,
    },
    skippedFiles: [],
  };

  const toRename: string[] = [];
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE;');
  try {
    // 1. users.json
    if (fs.existsSync(LEGACY_PATHS.users)) {
      const parsed = readJsonFile(LEGACY_PATHS.users);
      if (Array.isArray(parsed) && countRows(db, 'users') === 0) {
        const insert = db.prepare(
          `INSERT OR IGNORE INTO users
             (id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const u = item as Record<string, unknown>;
          if (
            typeof u.id !== 'string' ||
            typeof u.username !== 'string' ||
            typeof u.salt !== 'string' ||
            typeof u.passwordHash !== 'string'
          ) {
            continue;
          }
          const role = u.role === 'owner' ? 'owner' : 'standard';
          const perms =
            role === 'owner'
              ? ['*']
              : Array.isArray(u.permissions)
                ? u.permissions
                : [];
          insert.run(
            u.id.trim(),
            u.username.trim(),
            role,
            JSON.stringify(perms),
            u.disabled ? 1 : 0,
            u.salt,
            u.passwordHash,
            typeof u.createdAt === 'string' ? u.createdAt : nowIso,
            typeof u.updatedAt === 'string' ? u.updatedAt : null,
          );
          summary.counts.users++;
        }
        toRename.push(LEGACY_PATHS.users);
      } else {
        summary.skippedFiles.push(LEGACY_PATHS.users);
      }
    }

    // 2. auth-settings.json
    if (fs.existsSync(LEGACY_PATHS.authSettings)) {
      const parsed = readJsonFile(LEGACY_PATHS.authSettings);
      if (parsed && typeof parsed === 'object' && countRows(db, 'auth_settings') === 0) {
        const s = parsed as Record<string, unknown>;
        const emails = Array.isArray(s.allowedSyncEmails)
          ? s.allowedSyncEmails.filter((e): e is string => typeof e === 'string')
          : [];
        db.prepare(
          `INSERT OR IGNORE INTO auth_settings
             (id, lock_enabled, allowed_sync_emails_json, owner_email)
           VALUES (1, ?, ?, ?)`,
        ).run(
          s.lockEnabled ? 1 : 0,
          JSON.stringify(emails),
          typeof s.ownerEmail === 'string' ? s.ownerEmail : '',
        );
        summary.counts.authSettings = 1;
        toRename.push(LEGACY_PATHS.authSettings);
      } else {
        summary.skippedFiles.push(LEGACY_PATHS.authSettings);
      }
    }

    // 3. book-templates.json
    if (fs.existsSync(LEGACY_PATHS.templates)) {
      const parsed = readJsonFile(LEGACY_PATHS.templates);
      if (
        parsed &&
        typeof parsed === 'object' &&
        countRows(db, 'book_templates') === 0
      ) {
        const obj = parsed as Record<string, unknown>;
        const templates = Array.isArray(obj.templates) ? obj.templates : [];
        const insertTpl = db.prepare(
          `INSERT OR IGNORE INTO book_templates
             (id, sort_order, data_json, owner_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );
        templates.forEach((tpl, idx) => {
          if (!tpl || typeof tpl !== 'object') return;
          const t = tpl as Record<string, unknown>;
          if (typeof t.id !== 'string' || !t.id.trim()) return;
          const ownerId =
            typeof t.ownerId === 'string' && t.ownerId.trim()
              ? t.ownerId.trim()
              : typeof t.createdBy === 'string' && t.createdBy.trim()
                ? t.createdBy.trim()
                : '__legacy_unassigned__';
          insertTpl.run(
            t.id.trim(),
            idx,
            JSON.stringify(t),
            ownerId,
            typeof t.createdAt === 'string' ? t.createdAt : nowIso,
            typeof t.updatedAt === 'string' ? t.updatedAt : nowIso,
          );
          summary.counts.templates++;
        });
        const metaPayload = {
          categories: Array.isArray(obj.categories) ? obj.categories : [],
          seededDefaults: Array.isArray(obj.seededDefaults) ? obj.seededDefaults : [],
          schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 2,
        };
        db.prepare(
          `INSERT OR REPLACE INTO meta (key, value, updated_at)
           VALUES ('templates_meta', ?, ?)`,
        ).run(JSON.stringify(metaPayload), nowIso);
        toRename.push(LEGACY_PATHS.templates);
      } else {
        summary.skippedFiles.push(LEGACY_PATHS.templates);
      }
    }

    // 4. generated-letters.json
    if (fs.existsSync(LEGACY_PATHS.generatedLetters)) {
      const parsed = readJsonFile(LEGACY_PATHS.generatedLetters);
      if (Array.isArray(parsed) && countRows(db, 'generated_letters') === 0) {
        const insertLet = db.prepare(
          `INSERT OR IGNORE INTO generated_letters
             (id, sort_order, data_json, owner_id, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        );
        parsed.forEach((rec, idx) => {
          if (!rec || typeof rec !== 'object') return;
          const l = rec as Record<string, unknown>;
          if (typeof l.id !== 'string' || !l.id.trim()) return;
          const ownerId =
            typeof l.ownerId === 'string' && l.ownerId.trim()
              ? l.ownerId.trim()
              : typeof l.createdBy === 'string' && l.createdBy.trim()
                ? l.createdBy.trim()
                : '__legacy_unassigned__';
          insertLet.run(
            l.id.trim(),
            idx,
            JSON.stringify(l),
            ownerId,
            typeof l.createdAt === 'string' ? l.createdAt : nowIso,
          );
          summary.counts.generatedLetters++;
        });
        toRename.push(LEGACY_PATHS.generatedLetters);
      } else {
        summary.skippedFiles.push(LEGACY_PATHS.generatedLetters);
      }
    }

    // 5. vehicles.json
    if (fs.existsSync(LEGACY_PATHS.vehicles)) {
      const parsed = readJsonFile(LEGACY_PATHS.vehicles);
      if (Array.isArray(parsed) && countRows(db, 'vehicles') === 0) {
        const insertVeh = db.prepare(
          `INSERT OR IGNORE INTO vehicles
             (id, sort_order, data_json, owner_id, plate_norm, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );
        parsed.forEach((rec, idx) => {
          if (!rec || typeof rec !== 'object') return;
          const v = rec as Record<string, unknown>;
          if (
            typeof v.id !== 'string' ||
            typeof v.plateNumber !== 'string' ||
            typeof v.vehicleType !== 'string'
          ) {
            return;
          }
          const ownerId =
            typeof v.ownerId === 'string' && v.ownerId.trim()
              ? v.ownerId.trim()
              : typeof v.createdBy === 'string' && v.createdBy.trim()
                ? v.createdBy.trim()
                : '__legacy_unassigned__';
          insertVeh.run(
            v.id.trim(),
            idx,
            JSON.stringify(v),
            ownerId,
            normalizePlateForIndex(v.plateNumber),
            typeof v.createdAt === 'string' ? v.createdAt : nowIso,
            typeof v.updatedAt === 'string' ? v.updatedAt : nowIso,
          );
          summary.counts.vehicles++;
        });
        toRename.push(LEGACY_PATHS.vehicles);
      } else {
        summary.skippedFiles.push(LEGACY_PATHS.vehicles);
      }
    }

    // 6. reference-staff.json
    if (fs.existsSync(LEGACY_PATHS.referenceStaff)) {
      const parsed = readJsonFile(LEGACY_PATHS.referenceStaff);
      if (
        parsed &&
        typeof parsed === 'object' &&
        countRows(db, 'reference_staff') === 0
      ) {
        const r = parsed as Record<string, unknown>;
        if (typeof r.rawNames === 'string') {
          db.prepare(
            `INSERT OR IGNORE INTO reference_staff (id, raw_names, updated_at, updated_by)
             VALUES (1, ?, ?, ?)`,
          ).run(
            r.rawNames,
            typeof r.updatedAt === 'string' ? r.updatedAt : nowIso,
            typeof r.updatedBy === 'string' ? r.updatedBy : 'system',
          );
          summary.counts.referenceStaff = 1;
        }
        toRename.push(LEGACY_PATHS.referenceStaff);
      } else {
        summary.skippedFiles.push(LEGACY_PATHS.referenceStaff);
      }
    }

    // 7. user-spaces/<userId>/{memory,history,staff}.json
    if (fs.existsSync(LEGACY_PATHS.userSpacesDir)) {
      const entries = fs.readdirSync(LEGACY_PATHS.userSpacesDir, {
        withFileTypes: true,
      });
      const resolvedBase = path.resolve(LEGACY_PATHS.userSpacesDir);
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (!/^[a-zA-Z0-9_-]{2,80}$/.test(entry.name)) continue;
        const userDir = path.resolve(resolvedBase, entry.name);
        if (!userDir.startsWith(resolvedBase + path.sep)) continue;
        const userId = entry.name;

        const memFile = path.join(userDir, 'memory.json');
        if (fs.existsSync(memFile)) {
          const parsed = readJsonFile(memFile);
          if (parsed && typeof parsed === 'object') {
            const m = parsed as Record<string, unknown>;
            if (m.ownerId === userId) {
              const info = db
                .prepare(
                  `INSERT OR IGNORE INTO user_memory (owner_id, data_json, updated_at)
                   VALUES (?, ?, ?)`,
                )
                .run(
                  userId,
                  JSON.stringify({
                    corrections: Array.isArray(m.corrections) ? m.corrections : [],
                    rules: Array.isArray(m.rules) ? m.rules : [],
                    pendingSuggestions: Array.isArray(m.pendingSuggestions)
                      ? m.pendingSuggestions
                      : [],
                    conflicts: Array.isArray(m.conflicts) ? m.conflicts : [],
                  }),
                  typeof m.updatedAt === 'string' ? m.updatedAt : nowIso,
                );
              if (Number(info.changes) > 0) summary.counts.userMemories++;
              toRename.push(memFile);
            } else {
              summary.skippedFiles.push(memFile);
            }
          }
        }

        const histFile = path.join(userDir, 'history.json');
        if (fs.existsSync(histFile)) {
          const parsed = readJsonFile(histFile);
          if (parsed && typeof parsed === 'object') {
            const h = parsed as Record<string, unknown>;
            if (h.ownerId === userId && Array.isArray(h.records)) {
              const info = db
                .prepare(
                  `INSERT OR IGNORE INTO user_history (owner_id, records_json, updated_at)
                   VALUES (?, ?, ?)`,
                )
                .run(
                  userId,
                  JSON.stringify(h.records),
                  typeof h.updatedAt === 'string' ? h.updatedAt : nowIso,
                );
              if (Number(info.changes) > 0) summary.counts.userHistories++;
              toRename.push(histFile);
            } else {
              summary.skippedFiles.push(histFile);
            }
          }
        }

        const staffFile = path.join(userDir, 'staff.json');
        if (fs.existsSync(staffFile)) {
          const parsed = readJsonFile(staffFile);
          if (parsed && typeof parsed === 'object') {
            const st = parsed as Record<string, unknown>;
            if (st.ownerId === userId && typeof st.rawNames === 'string') {
              const info = db
                .prepare(
                  `INSERT OR IGNORE INTO user_staff (owner_id, raw_names, updated_at)
                   VALUES (?, ?, ?)`,
                )
                .run(
                  userId,
                  st.rawNames,
                  typeof st.updatedAt === 'string' ? st.updatedAt : nowIso,
                );
              if (Number(info.changes) > 0) summary.counts.userStaff++;
              toRename.push(staffFile);
            } else {
              summary.skippedFiles.push(staffFile);
            }
          }
        }
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  // Only rename source JSON files AFTER the SQLite transaction committed cleanly
  for (const filePath of toRename) {
    try {
      renameToImportedBak(filePath);
      summary.migratedFiles.push(filePath);
    } catch (err) {
      console.error(
        `[db] Imported ${path.basename(filePath)} but failed to rename to .imported.bak:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  if (summary.migratedFiles.length > 0) {
    db.prepare(
      `INSERT OR REPLACE INTO meta (key, value, updated_at)
       VALUES ('last_json_migration', ?, ?)`,
    ).run(JSON.stringify(summary), nowIso);
    console.log(
      `[db] Migrated ${summary.migratedFiles.length} legacy JSON file(s) into SQLite:`,
      summary.counts,
    );
  }

  return summary;
}

/**
 * Lazily opens (and migrates on first run) the SQLite database.
 * Lazy initialization ensures pure unit tests importing helper functions never touch disk.
 */
export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDir(DB_PATH, true);
  try {
    const db = new DatabaseSync(DB_PATH);
    safeChmod(DB_PATH);
    initSchema(db);
    migrateSchema(db);
    const integrity = verifyDbIntegrity(db);
    if (!integrity.ok) {
      console.error('[db] WARNING: SQLite database integrity check reported issues:', integrity.details);
      const isCorrupt = integrity.details.some(
        (d) => d.toLowerCase().includes('malformed') || d.toLowerCase().includes('corrupt')
      );
      if (isCorrupt) {
        throw new Error(`SQLITE_CORRUPT: ${integrity.details.join(' • ')}`);
      }
    }
    lastMigrationSummary = migrateJsonFilesToSqlite(db);
    dbInstance = db;
    return db;
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : String(err);
    if (
      errMessage.toLowerCase().includes('malformed') ||
      errMessage.toLowerCase().includes('corrupt') ||
      errMessage.toLowerCase().includes('not a database')
    ) {
      console.error('[db] CRITICAL: SQLite database corruption detected. Attempting recovery...', errMessage);
      closeDb();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const corruptBackup = `${DB_PATH}.corrupt.${stamp}`;
      try {
        if (fs.existsSync(DB_PATH)) {
          fs.renameSync(DB_PATH, corruptBackup);
        }
        if (fs.existsSync(`${DB_PATH}-wal`)) {
          fs.renameSync(`${DB_PATH}-wal`, `${corruptBackup}-wal`);
        }
        if (fs.existsSync(`${DB_PATH}-shm`)) {
          fs.renameSync(`${DB_PATH}-shm`, `${corruptBackup}-shm`);
        }
        console.log(`[db] Moved corrupted SQLite database to ${corruptBackup}`);
      } catch (backupErr) {
        console.error('[db] Failed to quarantine corrupted DB:', backupErr);
      }
      const freshDb = new DatabaseSync(DB_PATH);
      safeChmod(DB_PATH);
      initSchema(freshDb);
      migrateSchema(freshDb);
      dbInstance = freshDb;
      return freshDb;
    }
    throw err;
  }
}

/**
 * Runs a synchronous callback inside an IMMEDIATE SQLite transaction.
 */
export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if connection already rolled back
    }
    throw err;
  }
}

export function closeDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // Ignore close errors
    }
    dbInstance = null;
  }
}
