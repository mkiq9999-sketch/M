import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { ensureDir } from './backup.ts';
import { getDb, closeDb, getDbPath } from './db.ts';

export const MAX_DAILY_BACKUPS = 14;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function resolveBackupDir(): string {
  const envDir = process.env.SQLITE_BACKUP_DIR?.trim();
  const cwd = path.resolve(process.cwd());
  if (envDir) {
    const candidate = path.resolve(envDir);
    if (candidate.startsWith(cwd + path.sep)) {
      return candidate;
    }
  }
  return path.join(cwd, 'backups');
}

function getBackupDateKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function pruneOldBackups(backupDir: string, keep: number): string[] {
  const deleted: string[] = [];
  if (!fs.existsSync(backupDir)) return deleted;
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => /^app-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f))
    .sort((a, b) => b.localeCompare(a));

  for (const stale of files.slice(keep)) {
    const target = path.resolve(backupDir, stale);
    if (!target.startsWith(backupDir + path.sep)) continue;
    try {
      fs.unlinkSync(target);
      deleted.push(stale);
    } catch {
      // Ignore individual unlink failures
    }
  }
  return deleted;
}

/**
 * Verifies the SQLite integrity of a backup file using PRAGMA integrity_check.
 */
export function verifySqliteBackupFile(backupPath: string): { ok: boolean; details: string[] } {
  try {
    const resolved = path.resolve(backupPath);
    if (!fs.existsSync(resolved)) {
      return { ok: false, details: ['ملف النسخة الاحتياطية غير موجود.'] };
    }
    const tempDb = new DatabaseSync(resolved, { readOnly: true });
    try {
      const rows = tempDb.prepare(`PRAGMA integrity_check`).all() as Array<{ integrity_check?: string }>;
      const details = rows.map((r) => String(r.integrity_check ?? 'ok'));
      const ok = details.length === 1 && details[0].toLowerCase() === 'ok';
      return { ok, details };
    } finally {
      try {
        tempDb.close();
      } catch {
        // ignore
      }
    }
  } catch (err) {
    return {
      ok: false,
      details: [err instanceof Error ? err.message : String(err)],
    };
  }
}

/**
 * Restores the live SQLite database from a verified backup file safely:
 * checks integrity of backup -> takes pre-restore safety snapshot -> closes live db -> atomic copy -> verifies restored db.
 */
export async function restoreSqliteFromBackup(backupPath: string): Promise<{ ok: boolean; message: string }> {
  const resolvedBackup = path.resolve(backupPath);
  if (!fs.existsSync(resolvedBackup)) {
    return { ok: false, message: 'ملف النسخة الاحتياطية المحدد غير موجود.' };
  }

  const check = verifySqliteBackupFile(resolvedBackup);
  if (!check.ok) {
    return {
      ok: false,
      message: `رُفضت الاستعادة: ملف النسخة الاحتياطية غير سليم (${check.details.join(' • ')}).`,
    };
  }

  const liveDbPath = getDbPath();
  // Close active connection
  closeDb();

  const backupDir = resolveBackupDir();
  ensureDir(backupDir, false);
  const safetySnapshot = path.join(backupDir, `app-prerestore-safety-${Date.now()}.sqlite`);

  try {
    if (fs.existsSync(liveDbPath)) {
      fs.copyFileSync(liveDbPath, safetySnapshot);
    }

    fs.copyFileSync(resolvedBackup, liveDbPath);
    try {
      fs.chmodSync(liveDbPath, 0o600);
    } catch {
      // ignore
    }

    // Verify restored db via getDb()
    const restoredDb = getDb();
    const restCheck = restoredDb.prepare(`PRAGMA integrity_check`).get() as { integrity_check?: string } | undefined;
    if (!restCheck || String(restCheck.integrity_check).toLowerCase() !== 'ok') {
      // Rollback to safety snapshot if restoration test fails
      if (fs.existsSync(safetySnapshot)) {
        closeDb();
        fs.copyFileSync(safetySnapshot, liveDbPath);
      }
      return { ok: false, message: 'فشلت مطابقة سلامة قاعدة البيانات بعد الاستعادة، وتم التراجع تلقائياً.' };
    }

    return { ok: true, message: 'تمت استعادة قاعدة البيانات بنجاح وبصورة آمنة.' };
  } catch (err) {
    return {
      ok: false,
      message: `تعذّرت استعادة قاعدة البيانات: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Creates a hot-consistent daily backup of the SQLite database inside backups/
 * using node:sqlite online backup, retaining strictly the last 14 daily copies.
 */
export async function runDailySqliteBackup(opts?: {
  force?: boolean;
}): Promise<{ created: boolean; filePath: string; pruned: string[] }> {
  const backupDir = resolveBackupDir();
  ensureDir(backupDir, false);
  const fileName = `app-${getBackupDateKey()}.sqlite`;
  const targetPath = path.resolve(backupDir, fileName);

  if (!targetPath.startsWith(backupDir + path.sep)) {
    throw new Error('BACKUP_PATH_TRAVERSAL_BLOCKED');
  }

  if (!opts?.force && fs.existsSync(targetPath)) {
    const pruned = pruneOldBackups(backupDir, MAX_DAILY_BACKUPS);
    return { created: false, filePath: targetPath, pruned };
  }

  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  const db = getDb();
  try {
    db.exec('PRAGMA wal_checkpoint(FULL);');
    const dbPath = getDbPath();
    if (fs.existsSync(dbPath)) {
      fs.copyFileSync(dbPath, tmpPath);
    } else {
      db.exec(`VACUUM INTO '${tmpPath.replace(/'/g, "''")}'`);
    }
    fs.renameSync(tmpPath, targetPath);
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      // Ignore on filesystems without POSIX perms
    }
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }

  const pruned = pruneOldBackups(backupDir, MAX_DAILY_BACKUPS);
  console.log(
    `[db-backup] Created daily SQLite backup: backups/${fileName}` +
      (pruned.length ? ` (pruned ${pruned.length} old backup(s))` : ''),
  );
  return { created: true, filePath: targetPath, pruned };
}

let backupInterval: NodeJS.Timeout | null = null;

/**
 * Runs an initial daily backup check on server startup and schedules subsequent checks every 24h.
 * Uses unref() so the interval never prevents clean shutdown.
 */
export function startDailyBackupScheduler(): void {
  void runDailySqliteBackup().catch((err) => {
    console.error(
      '[db-backup] Initial backup failed:',
      err instanceof Error ? err.message : String(err),
    );
  });

  if (backupInterval) return;
  backupInterval = setInterval(() => {
    void runDailySqliteBackup().catch((err) => {
      console.error(
        '[db-backup] Scheduled backup failed:',
        err instanceof Error ? err.message : String(err),
      );
    });
  }, ONE_DAY_MS);
  backupInterval.unref();
}
