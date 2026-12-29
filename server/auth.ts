import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { AUTH_LIMITS } from './config.ts';
import { getDb, withTransaction } from './db.ts';
import {
  OWNER_WILDCARD_PERMISSION,
  STANDARD_DEFAULT_PERMISSIONS,
  hasPermission,
  sanitizePermissions,
  type AuthSubject,
  type Permission,
} from './permissions.ts';

export type UserRole = 'owner' | 'standard';

export interface StoredUser {
  id: string;
  username: string;
  role: UserRole;
  permissions: Permission[];
  disabled?: boolean;
  salt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AuthSettings {
  lockEnabled: boolean;
  allowedSyncEmails: string[];
  ownerEmail: string;
}

export interface PublicUser {
  id: string;
  username: string;
  role: UserRole;
  permissions: Permission[];
  disabled: boolean;
  createdAt: string;
}

interface UserRow {
  id: string;
  username: string;
  role: string;
  permissions_json: string;
  disabled: number;
  salt: string;
  password_hash: string;
  created_at: string;
  updated_at: string | null;
}

interface SessionRow {
  token_hash: string;
  user_id: string;
  username: string;
  role: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthSubject;
}

const MAX_SESSIONS_PER_USER = 10;

// In-memory sliding-window rate limiting (defense-in-depth alongside express-rate-limit)
interface RateBucket {
  timestamps: number[];
  blockedUntil: number;
}
const loginAttemptsByKey = new Map<string, RateBucket>();
const setupAttemptsByIp = new Map<string, RateBucket>();

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_ATTEMPTS_PER_PAIR = 5;
const LOGIN_MAX_ATTEMPTS_PER_IP = 20;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

const SETUP_WINDOW_MS = 15 * 60 * 1000;
const SETUP_MAX_ATTEMPTS_PER_IP = 10;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim().slice(0, 80);
}

function pruneBucket(bucket: RateBucket, now: number, windowMs: number): void {
  const cutoff = now - windowMs;
  while (bucket.timestamps.length > 0 && bucket.timestamps[0] < cutoff) {
    bucket.timestamps.shift();
  }
}

const LOGIN_MAX_ATTEMPTS_PER_USER = 10;

export function checkLoginRateLimit(
  req: Request,
  username: string,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const ip = getClientIp(req);
  const normUser = username.trim().toLowerCase().slice(0, 64);
  const pairKey = `${ip}::${normUser}`;
  const ipKey = `ip::${ip}`;
  const userKey = `user::${normUser}`;

  const pairBucket = loginAttemptsByKey.get(pairKey);
  const ipBucket = loginAttemptsByKey.get(ipKey);
  const userBucket = normUser ? loginAttemptsByKey.get(userKey) : undefined;

  let blockedUntil = 0;
  if (pairBucket && pairBucket.blockedUntil > now) {
    blockedUntil = Math.max(blockedUntil, pairBucket.blockedUntil);
  }
  if (ipBucket && ipBucket.blockedUntil > now) {
    blockedUntil = Math.max(blockedUntil, ipBucket.blockedUntil);
  }
  if (userBucket && userBucket.blockedUntil > now) {
    blockedUntil = Math.max(blockedUntil, userBucket.blockedUntil);
  }

  if (blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(req: Request, username: string): void {
  const now = Date.now();
  const ip = getClientIp(req);
  const normUser = username.trim().toLowerCase().slice(0, 64);
  const pairKey = `${ip}::${normUser}`;
  const ipKey = `ip::${ip}`;
  const userKey = `user::${normUser}`;

  const update = (key: string, maxAttempts: number) => {
    let bucket = loginAttemptsByKey.get(key);
    if (!bucket) {
      bucket = { timestamps: [], blockedUntil: 0 };
      loginAttemptsByKey.set(key, bucket);
    }
    pruneBucket(bucket, now, LOGIN_WINDOW_MS);
    bucket.timestamps.push(now);
    if (bucket.timestamps.length >= maxAttempts) {
      bucket.blockedUntil = now + LOGIN_LOCKOUT_MS;
    }
  };

  update(pairKey, LOGIN_MAX_ATTEMPTS_PER_PAIR);
  update(ipKey, LOGIN_MAX_ATTEMPTS_PER_IP);
  if (normUser) update(userKey, LOGIN_MAX_ATTEMPTS_PER_USER);

  if (loginAttemptsByKey.size > 5000) {
    for (const [k, b] of loginAttemptsByKey) {
      pruneBucket(b, now, LOGIN_WINDOW_MS);
      if (b.timestamps.length === 0 && b.blockedUntil <= now) {
        loginAttemptsByKey.delete(k);
      }
    }
  }
}

export function resetLoginFailures(req: Request, username: string): void {
  const ip = getClientIp(req);
  const normUser = username.trim().toLowerCase().slice(0, 64);
  loginAttemptsByKey.delete(`${ip}::${normUser}`);
  if (normUser) loginAttemptsByKey.delete(`user::${normUser}`);
}

export function checkSetupRateLimit(req: Request): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const ip = getClientIp(req);
  let bucket = setupAttemptsByIp.get(ip);
  if (!bucket) {
    bucket = { timestamps: [], blockedUntil: 0 };
    setupAttemptsByIp.set(ip, bucket);
  }
  pruneBucket(bucket, now, SETUP_WINDOW_MS);
  if (bucket.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)),
    };
  }
  bucket.timestamps.push(now);
  if (bucket.timestamps.length > SETUP_MAX_ATTEMPTS_PER_IP) {
    bucket.blockedUntil = now + SETUP_WINDOW_MS;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil(SETUP_WINDOW_MS / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function clearRateLimitsForTesting(): void {
  loginAttemptsByKey.clear();
  setupAttemptsByIp.clear();
}

export function hashPassword(
  password: string,
  existingSalt?: string,
): {
  salt: string;
  passwordHash: string;
} {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash: derived };
}

export function verifyPassword(
  password: string,
  salt: string,
  storedHash: string,
): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function rowToStoredUser(row: UserRow): StoredUser {
  const role: UserRole = row.role === 'owner' ? 'owner' : 'standard';
  let parsedPerms: unknown = [];
  try {
    parsedPerms = JSON.parse(row.permissions_json);
  } catch {
    parsedPerms = [];
  }
  return {
    id: row.id,
    username: row.username,
    role,
    permissions:
      role === 'owner'
        ? [OWNER_WILDCARD_PERMISSION]
        : sanitizePermissions(parsedPerms, false),
    disabled: Boolean(row.disabled),
    salt: row.salt,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? undefined,
  };
}

export function loadUsers(): StoredUser[] {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at
         FROM users
         ORDER BY created_at ASC`,
      )
      .all() as unknown as UserRow[];
    return rows.map(rowToStoredUser);
  } catch {
    return [];
  }
}

export function saveUsers(users: StoredUser[]): void {
  withTransaction((db) => {
    db.exec('DELETE FROM users;');
    const insert = db.prepare(
      `INSERT INTO users
         (id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const u of users) {
      const role: UserRole = u.role === 'owner' ? 'owner' : 'standard';
      const perms =
        role === 'owner'
          ? [OWNER_WILDCARD_PERMISSION]
          : sanitizePermissions(u.permissions, false);
      insert.run(
        u.id,
        u.username,
        role,
        JSON.stringify(perms),
        u.disabled ? 1 : 0,
        u.salt,
        u.passwordHash,
        u.createdAt,
        u.updatedAt ?? null,
      );
    }
  });
}

export function loadAuthSettings(): AuthSettings {
  try {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT lock_enabled, allowed_sync_emails_json, owner_email
         FROM auth_settings WHERE id = 1`,
      )
      .get() as
      | {
          lock_enabled: number;
          allowed_sync_emails_json: string;
          owner_email: string;
        }
      | undefined;
    if (!row) {
      return {
        lockEnabled: false,
        allowedSyncEmails: [],
        ownerEmail: '',
      };
    }
    let emails: string[] = [];
    try {
      const parsed = JSON.parse(row.allowed_sync_emails_json);
      if (Array.isArray(parsed)) {
        emails = parsed.filter((e): e is string => typeof e === 'string');
      }
    } catch {
      emails = [];
    }
    return {
      lockEnabled: Boolean(row.lock_enabled),
      allowedSyncEmails: emails,
      ownerEmail: row.owner_email || '',
    };
  } catch {
    return {
      lockEnabled: false,
      allowedSyncEmails: [],
      ownerEmail: '',
    };
  }
}

export function saveAuthSettings(settings: AuthSettings): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO auth_settings
       (id, lock_enabled, allowed_sync_emails_json, owner_email)
     VALUES (1, ?, ?, ?)`,
  ).run(
    settings.lockEnabled ? 1 : 0,
    JSON.stringify(settings.allowedSyncEmails ?? []),
    settings.ownerEmail ?? '',
  );
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    permissions:
      user.role === 'owner'
        ? [OWNER_WILDCARD_PERMISSION]
        : sanitizePermissions(user.permissions, false),
    disabled: Boolean(user.disabled),
    createdAt: user.createdAt,
  };
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim();
  if (trimmed.length < AUTH_LIMITS.minUsernameLen) {
    return `اسم المستخدم يجب أن لا يقل عن ${AUTH_LIMITS.minUsernameLen} حرفاً.`;
  }
  if (trimmed.length > 64) {
    return 'اسم المستخدم طويل جداً.';
  }
  if (/\s/.test(trimmed)) {
    return 'اسم المستخدم يجب أن لا يحتوي على مسافات.';
  }
  return null;
}

/**
 * Atomically creates the very first owner account inside an IMMEDIATE SQLite transaction.
 */
export function createInitialOwnerAtomic(input: {
  username: string;
  password: string;
  ownerEmail?: string;
  enableLock?: boolean;
}): { ok: true; owner: StoredUser; settings: AuthSettings } | { ok: false; status: number; error: string } {
  return withTransaction((db) => {
    const existingOwner = db
      .prepare(`SELECT id FROM users WHERE role = 'owner' LIMIT 1`)
      .get();
    if (existingOwner) {
      return { ok: false, status: 409, error: 'تم إعداد حساب المالك مسبقاً.' };
    }

    const username = input.username.trim();
    const uErr = validateUsername(username);
    if (uErr) {
      return { ok: false, status: 400, error: uErr };
    }
    if (input.password.length < AUTH_LIMITS.minOwnerInitialPasswordLen) {
      return {
        ok: false,
        status: 400,
        error: `كلمة مرور المالك الأولية يجب أن لا تقل عن ${AUTH_LIMITS.minOwnerInitialPasswordLen} حرفاً.`,
      };
    }

    const dupUser = db
      .prepare(`SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1`)
      .get(username);
    if (dupUser) {
      return { ok: false, status: 409, error: 'اسم المستخدم موجود مسبقاً.' };
    }

    const { salt, passwordHash } = hashPassword(input.password);
    const now = new Date().toISOString();
    const owner: StoredUser = {
      id: 'u_owner_' + crypto.randomBytes(6).toString('hex'),
      username,
      role: 'owner',
      permissions: [OWNER_WILDCARD_PERMISSION],
      disabled: false,
      salt,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    };

    db.prepare(
      `INSERT INTO users
         (id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    ).run(
      owner.id,
      owner.username,
      owner.role,
      JSON.stringify(owner.permissions),
      owner.salt,
      owner.passwordHash,
      owner.createdAt,
      owner.updatedAt ?? now,
    );

    const settingsRow = db
      .prepare(
        `SELECT lock_enabled, allowed_sync_emails_json, owner_email
         FROM auth_settings WHERE id = 1`,
      )
      .get() as
      | {
          lock_enabled: number;
          allowed_sync_emails_json: string;
          owner_email: string;
        }
      | undefined;

    let currentEmails: string[] = [];
    if (settingsRow) {
      try {
        const parsed = JSON.parse(settingsRow.allowed_sync_emails_json);
        if (Array.isArray(parsed)) {
          currentEmails = parsed.filter((e): e is string => typeof e === 'string');
        }
      } catch {
        currentEmails = [];
      }
    }

    const ownerEmail = (input.ownerEmail ?? '').trim();
    const nextSettings: AuthSettings = {
      lockEnabled: Boolean(input.enableLock),
      ownerEmail,
      allowedSyncEmails: ownerEmail
        ? Array.from(new Set([...currentEmails, ownerEmail]))
        : currentEmails,
    };

    db.prepare(
      `INSERT OR REPLACE INTO auth_settings
         (id, lock_enabled, allowed_sync_emails_json, owner_email)
       VALUES (1, ?, ?, ?)`,
    ).run(
      nextSettings.lockEnabled ? 1 : 0,
      JSON.stringify(nextSettings.allowedSyncEmails),
      nextSettings.ownerEmail,
    );

    return { ok: true, owner, settings: nextSettings };
  });
}

/**
 * Seeds the initial owner strictly once from environment variables when no owner exists.
 * Clears OWNER_INITIAL_PASSWORD / OWNER_USERNAME from process.env after seeding.
 */
export function bootstrapInitialOwnerFromEnv(): StoredUser | null {
  const envPassword = process.env.OWNER_INITIAL_PASSWORD?.trim();
  const envUsername = process.env.OWNER_USERNAME?.trim() || 'owner';
  if (!envPassword) return null;

  const result = createInitialOwnerAtomic({
    username: envUsername,
    password: envPassword,
    enableLock: true,
  });

  if (!result.ok) {
    if (result.status !== 409) {
      console.warn('[auth] OWNER_INITIAL_PASSWORD ignored:', result.error);
    }
    return null;
  }

  delete process.env.OWNER_INITIAL_PASSWORD;
  delete process.env.OWNER_USERNAME;
  return result.owner;
}

export function createUserAtomic(input: {
  username: string;
  password: string;
  role: UserRole;
  permissions?: unknown;
}): { ok: true; user: StoredUser } | { ok: false; status: number; error: string } {
  return withTransaction((db) => {
    const username = input.username.trim();
    const uErr = validateUsername(username);
    if (uErr) return { ok: false, status: 400, error: uErr };

    const minLen =
      input.role === 'owner'
        ? AUTH_LIMITS.minOwnerInitialPasswordLen
        : AUTH_LIMITS.minStandardPasswordLen;
    if (input.password.length < minLen) {
      return {
        ok: false,
        status: 400,
        error:
          input.role === 'owner'
            ? `كلمة مرور المالك يجب أن لا تقل عن ${minLen} حرفاً.`
            : `كلمة مرور المستخدم يجب أن لا تقل عن ${minLen} أحرف.`,
      };
    }

    const dup = db
      .prepare(`SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1`)
      .get(username);
    if (dup) {
      return { ok: false, status: 409, error: 'اسم المستخدم موجود مسبقاً.' };
    }

    const { salt, passwordHash } = hashPassword(input.password);
    const now = new Date().toISOString();
    const permissions: Permission[] =
      input.role === 'owner'
        ? [OWNER_WILDCARD_PERMISSION]
        : input.permissions !== undefined
          ? sanitizePermissions(input.permissions, false)
          : [...STANDARD_DEFAULT_PERMISSIONS];

    const created: StoredUser = {
      id: 'u_' + crypto.randomBytes(6).toString('hex'),
      username,
      role: input.role,
      permissions,
      disabled: false,
      salt,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    };

    db.prepare(
      `INSERT INTO users
         (id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    ).run(
      created.id,
      created.username,
      created.role,
      JSON.stringify(created.permissions),
      created.salt,
      created.passwordHash,
      created.createdAt,
      created.updatedAt ?? now,
    );

    return { ok: true, user: created };
  });
}

export function updateUserPermissionsAtomic(
  targetId: string,
  updates: { permissions?: unknown; disabled?: unknown },
): { ok: true; user: StoredUser } | { ok: false; status: number; error: string } {
  return withTransaction((db) => {
    const row = db
      .prepare(
        `SELECT id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at
         FROM users WHERE id = ?`,
      )
      .get(targetId) as unknown as UserRow | undefined;
    if (!row) {
      return { ok: false, status: 404, error: 'المستخدم غير موجود.' };
    }

    const existing = rowToStoredUser(row);
    const nextDisabled =
      typeof updates.disabled === 'boolean' ? updates.disabled : Boolean(existing.disabled);

    if (existing.role === 'owner' && nextDisabled) {
      const cntRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM users WHERE id != ? AND role = 'owner' AND disabled = 0`,
        )
        .get(targetId) as { cnt?: number } | undefined;
      if (Number(cntRow?.cnt ?? 0) === 0) {
        return { ok: false, status: 400, error: 'لا يمكن تعطيل آخر حساب مالك نشط.' };
      }
    }

    const nextPermissions: Permission[] =
      existing.role === 'owner'
        ? [OWNER_WILDCARD_PERMISSION]
        : updates.permissions !== undefined
          ? sanitizePermissions(updates.permissions, false)
          : existing.permissions;

    const updatedAt = new Date().toISOString();
    db.prepare(
      `UPDATE users SET permissions_json = ?, disabled = ?, updated_at = ? WHERE id = ?`,
    ).run(JSON.stringify(nextPermissions), nextDisabled ? 1 : 0, updatedAt, targetId);

    if (nextDisabled) {
      db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(
        Date.now(),
        targetId,
      );
    }

    return {
      ok: true,
      user: {
        ...existing,
        permissions: nextPermissions,
        disabled: nextDisabled,
        updatedAt,
      },
    };
  });
}

export function deleteUserAtomic(
  targetId: string,
): { ok: true } | { ok: false; status: number; error: string } {
  return withTransaction((db) => {
    const row = db
      .prepare(`SELECT id, role FROM users WHERE id = ?`)
      .get(targetId) as { id: string; role: string } | undefined;
    if (!row) {
      return { ok: false, status: 404, error: 'المستخدم غير موجود.' };
    }
    if (row.role === 'owner') {
      const cntRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM users WHERE id != ? AND role = 'owner' AND disabled = 0`,
        )
        .get(targetId) as { cnt?: number } | undefined;
      if (Number(cntRow?.cnt ?? 0) === 0) {
        return { ok: false, status: 400, error: 'لا يمكن حذف آخر حساب مالك نشط.' };
      }
    }
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
    db.prepare(`DELETE FROM users WHERE id = ?`).run(targetId);
    return { ok: true };
  });
}

function pruneExpiredSessions(now: number): void {
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(now);
}

/**
 * Persists a new Bearer session in SQLite keyed by SHA-256 hash of the token.
 * Uses the 12-hour TTL from AUTH_LIMITS.sessionTtlMs and caps active sessions per user.
 */
export function createSession(user: StoredUser): string {
  const now = Date.now();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);

  pruneExpiredSessions(now);

  withTransaction((db) => {
    const active = db
      .prepare(
        `SELECT token_hash FROM sessions
         WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY created_at ASC`,
      )
      .all(user.id, now) as unknown as Array<{ token_hash: string }>;

    if (active.length >= MAX_SESSIONS_PER_USER) {
      const toRevoke = active.slice(0, active.length - MAX_SESSIONS_PER_USER + 1);
      const revokeStmt = db.prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`);
      for (const s of toRevoke) {
        revokeStmt.run(now, s.token_hash);
      }
    }

    db.prepare(
      `INSERT INTO sessions (token_hash, user_id, username, role, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    ).run(tokenHash, user.id, user.username, user.role, now, now + AUTH_LIMITS.sessionTtlMs);
  });

  return token;
}

export function revokeSession(token: string): void {
  const db = getDb();
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`).run(
    Date.now(),
    hashToken(token),
  );
}

export function revokeUserSessions(userId: string): void {
  const db = getDb();
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(
    Date.now(),
    userId,
  );
}

export function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Verifies the Bearer token against SQLite sessions and resolves live user state.
 * Rejects expired, revoked, or disabled-user sessions immediately.
 */
export function verifySessionFromReq(req: Request): AuthSubject | null {
  const token = getBearerToken(req);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const now = Date.now();

  const db = getDb();
  const record = db
    .prepare(
      `SELECT token_hash, user_id, username, role, created_at, expires_at, revoked_at
       FROM sessions WHERE token_hash = ?`,
    )
    .get(tokenHash) as unknown as SessionRow | undefined;

  if (!record) return null;
  if (record.revoked_at !== null) return null;
  if (record.expires_at <= now) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    return null;
  }

  const userRow = db
    .prepare(
      `SELECT id, username, role, permissions_json, disabled, salt, password_hash, created_at, updated_at
       FROM users WHERE id = ?`,
    )
    .get(record.user_id) as unknown as UserRow | undefined;

  if (!userRow || userRow.disabled) {
    db.prepare(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`).run(now, tokenHash);
    return null;
  }

  const liveUser = rowToStoredUser(userRow);
  return {
    userId: liveUser.id,
    username: liveUser.username,
    role: liveUser.role,
    permissions:
      liveUser.role === 'owner'
        ? [OWNER_WILDCARD_PERMISSION]
        : sanitizePermissions(liveUser.permissions, false),
  };
}

export function getAuthUser(req: Request): AuthSubject | null {
  return (req as AuthenticatedRequest).authUser ?? verifySessionFromReq(req);
}

/**
 * Mandatory server-side authentication middleware.
 * NEVER bypassed by the UI lock toggle (lockEnabled).
 */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const session = verifySessionFromReq(req);
  if (!session) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول للمتابعة.' });
    return;
  }
  (req as AuthenticatedRequest).authUser = session;
  next();
}

/**
 * Requires an authenticated user holding the specified fine-grained permission (or owner role).
 */
export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const session = (req as AuthenticatedRequest).authUser ?? verifySessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'يلزم تسجيل الدخول للمتابعة.' });
      return;
    }
    (req as AuthenticatedRequest).authUser = session;
    if (!hasPermission(session, permission)) {
      res.status(403).json({ error: 'ليست لديك الصلاحية المطلوبة لتنفيذ هذا الإجراء.' });
      return;
    }
    next();
  };
}

/**
 * Strictly requires an authenticated owner account. Never bypassed when lock is disabled.
 */
export function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const session = verifySessionFromReq(req);
  if (!session) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بصلاحية المالك.' });
    return;
  }
  if (session.role !== 'owner') {
    res.status(403).json({ error: 'هذا الإجراء متاح للمالك فقط.' });
    return;
  }
  (req as AuthenticatedRequest).authUser = session;
  next();
}
