import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import { AUTH_LIMITS } from './config.ts';

export type UserRole = 'owner' | 'standard';

export interface StoredUser {
  id: string;
  username: string;
  role: UserRole;
  salt: string;
  passwordHash: string;
  createdAt: string;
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
  createdAt: string;
}

interface SessionRecord {
  token: string;
  userId: string;
  username: string;
  role: UserRole;
  expiresAt: number;
}

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');

function resolveSafeStorePath(envValue: string | undefined, fallbackFile: string): string {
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

const USERS_FILE = resolveSafeStorePath(process.env.USERS_STORE_PATH, 'users.json');
const AUTH_SETTINGS_FILE = resolveSafeStorePath(
  process.env.AUTH_SETTINGS_PATH,
  'auth-settings.json',
);

const sessions = new Map<string, SessionRecord>();

function ensureParentDir(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

export function hashPassword(password: string, existingSalt?: string): {
  salt: string;
  passwordHash: string;
} {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash: derived };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function loadUsers(): StoredUser[] {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    const raw = fs.readFileSync(USERS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
  } catch {
    return [];
  }
}

export function saveUsers(users: StoredUser[]): void {
  ensureParentDir(USERS_FILE);
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
}

export function loadAuthSettings(): AuthSettings {
  try {
    if (!fs.existsSync(AUTH_SETTINGS_FILE)) {
      return {
        lockEnabled: false,
        allowedSyncEmails: [],
        ownerEmail: '',
      };
    }
    const raw = fs.readFileSync(AUTH_SETTINGS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AuthSettings>;
    return {
      lockEnabled: Boolean(parsed.lockEnabled),
      allowedSyncEmails: Array.isArray(parsed.allowedSyncEmails)
        ? parsed.allowedSyncEmails.filter((e): e is string => typeof e === 'string')
        : [],
      ownerEmail: typeof parsed.ownerEmail === 'string' ? parsed.ownerEmail : '',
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
  ensureParentDir(AUTH_SETTINGS_FILE);
  fs.writeFileSync(AUTH_SETTINGS_FILE, JSON.stringify(settings, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim();
  if (trimmed.length < AUTH_LIMITS.minUsernameLen) {
    return `اسم المستخدم يجب أن لا يقل عن ${AUTH_LIMITS.minUsernameLen} حرفاً.`;
  }
  if (/\s/.test(trimmed)) {
    return 'اسم المستخدم يجب أن لا يحتوي على مسافات.';
  }
  return null;
}

/**
 * Seeds the initial owner strictly once from environment variables when the users store is empty.
 * Clears OWNER_INITIAL_PASSWORD / OWNER_USERNAME from process.env after seeding.
 */
export function bootstrapInitialOwnerFromEnv(): void {
  const existing = loadUsers();
  if (existing.length > 0) return;

  const envPassword = process.env.OWNER_INITIAL_PASSWORD?.trim();
  const envUsername = process.env.OWNER_USERNAME?.trim() || 'owner';

  if (!envPassword) return;
  if (envPassword.length < AUTH_LIMITS.minOwnerInitialPasswordLen) {
    console.warn(
      `[auth] OWNER_INITIAL_PASSWORD ignored: minimum length is ${AUTH_LIMITS.minOwnerInitialPasswordLen} characters.`,
    );
    return;
  }

  const usernameErr = validateUsername(envUsername);
  if (usernameErr) {
    console.warn('[auth] OWNER_USERNAME ignored:', usernameErr);
    return;
  }

  const { salt, passwordHash } = hashPassword(envPassword);
  const owner: StoredUser = {
    id: 'u_owner_' + crypto.randomBytes(6).toString('hex'),
    username: envUsername,
    role: 'owner',
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  saveUsers([owner]);
  delete process.env.OWNER_INITIAL_PASSWORD;
  delete process.env.OWNER_USERNAME;
}

export function createSession(user: StoredUser): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    token,
    userId: user.id,
    username: user.username,
    role: user.role,
    expiresAt: Date.now() + AUTH_LIMITS.sessionTtlMs,
  });
  return token;
}

export function revokeSession(token: string): void {
  sessions.delete(token);
}

export function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function verifySessionFromReq(req: Request): SessionRecord | null {
  const token = getBearerToken(req);
  if (!token) return null;
  const record = sessions.get(token);
  if (!record) return null;
  if (record.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return record;
}

export function requireAuthIfLocked(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const settings = loadAuthSettings();
  if (!settings.lockEnabled) {
    next();
    return;
  }
  const session = verifySessionFromReq(req);
  if (!session) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول للمتابعة.' });
    return;
  }
  (req as Request & { authUser?: SessionRecord }).authUser = session;
  next();
}

export function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const users = loadUsers();
  const settings = loadAuthSettings();
  // When lock is disabled and no owner exists yet, allow initial configuration from the owner settings panel
  if (!settings.lockEnabled && users.length === 0) {
    next();
    return;
  }
  const session = verifySessionFromReq(req);
  if (!session) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بصلاحية المالك.' });
    return;
  }
  if (session.role !== 'owner') {
    res.status(403).json({ error: 'هذا الإجراء متاح للمالك فقط.' });
    return;
  }
  (req as Request & { authUser?: SessionRecord }).authUser = session;
  next();
}
