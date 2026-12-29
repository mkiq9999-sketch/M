import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
export const BACKUP_DIR = path.join(DEFAULT_DATA_DIR, 'backups');

/**
 * Resolves a store file path while strictly confining it inside the workspace root.
 */
export function resolveSafeDataPath(
  envValue: string | undefined,
  fallbackFile: string,
): string {
  if (!envValue || !envValue.trim()) {
    return path.join(DEFAULT_DATA_DIR, fallbackFile);
  }
  const candidate = path.resolve(envValue.trim());
  const cwd = path.resolve(process.cwd());
  if (candidate.startsWith(cwd + path.sep)) {
    return candidate;
  }
  return path.join(DEFAULT_DATA_DIR, fallbackFile);
}

/**
 * Validates and confines a user-scoped storage directory under a base directory.
 * Rejects traversal sequences and unexpected characters.
 */
export function resolveConfinedUserDir(baseDir: string, userId: string): string {
  const safeId = String(userId || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,80}$/.test(safeId)) {
    throw new Error('INVALID_USER_ID_FOR_STORAGE');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, safeId);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('STORAGE_PATH_TRAVERSAL_BLOCKED');
  }
  return resolvedTarget;
}

export function ensureDir(dirOrFilePath: string, isFilePath = true): void {
  const dir = isFilePath ? path.dirname(dirOrFilePath) : dirOrFilePath;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

/**
 * Writes JSON atomically with restrictive owner-only permissions (0o600).
 */
export function atomicWriteJson(filePath: string, data: unknown): void {
  ensureDir(filePath, true);
  const nonce = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${nonce}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, filePath);
}

/**
 * Creates a one-time backup copy of an existing file before a migration mutates it.
 * Never throws on read failure — returns the backup path or null.
 */
export function backupFileBeforeMigration(
  filePath: string,
  migrationTag: string,
): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const baseName = path.basename(filePath);
    const safeTag = migrationTag.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const targetDir = path.join(path.dirname(filePath), 'backups');
    ensureDir(targetDir, false);
    const backupPath = path.join(targetDir, `${baseName}.${safeTag}.${stamp}.bak`);
    fs.copyFileSync(filePath, backupPath);
    try {
      fs.chmodSync(backupPath, 0o600);
    } catch {
      // ignore chmod errors on filesystems without POSIX perms
    }
    return backupPath;
  } catch (err) {
    console.error(
      '[backup] Failed to create migration backup:',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

/**
 * Acquires a synchronous exclusive lockfile to serialize critical sections
 * such as atomic first-owner creation across concurrent requests/workers.
 */
export function withExclusiveFileLock<T>(lockFilePath: string, fn: () => T): T {
  ensureDir(lockFilePath, true);
  let fd: number | null = null;
  const maxWaitMs = 3000;
  const start = Date.now();

  while (fd === null) {
    try {
      fd = fs.openSync(lockFilePath, 'wx', 0o600);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code !== 'EEXIST') throw err;

      // Clear stale lockfiles older than 15 seconds to avoid permanent deadlock after crash
      try {
        const stat = fs.statSync(lockFilePath);
        if (Date.now() - stat.mtimeMs > 15_000) {
          fs.unlinkSync(lockFilePath);
          continue;
        }
      } catch {
        continue;
      }

      if (Date.now() - start > maxWaitMs) {
        const timeoutErr = new Error('LOCK_TIMEOUT');
        (timeoutErr as Error & { code?: string }).code = 'LOCK_TIMEOUT';
        throw timeoutErr;
      }

      // Brief synchronous spin wait (Atomics.wait keeps CPU idle)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }

  try {
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore close error
    }
    try {
      fs.unlinkSync(lockFilePath);
    } catch {
      // ignore unlink error
    }
  }
}
