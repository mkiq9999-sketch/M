import { Router } from 'express';
import { AUTH_LIMITS } from '../config.ts';
import { loginRateLimiter } from '../middleware.ts';
import {
  checkLoginRateLimit,
  checkSetupRateLimit,
  createInitialOwnerAtomic,
  createSession,
  createUserAtomic,
  deleteUserAtomic,
  getBearerToken,
  loadAuthSettings,
  loadUsers,
  recordLoginFailure,
  requireOwner,
  resetLoginFailures,
  revokeSession,
  saveAuthSettings,
  toPublicUser,
  updateUserPermissionsAtomic,
  verifyPassword,
  verifySessionFromReq,
  type UserRole,
} from '../auth.ts';
import { buildPermissionCatalog } from '../permissions.ts';
import { claimLegacyTemplatesAndLetters } from '../templatesStore.ts';
import { claimLegacyVehicles } from '../vehiclesStore.ts';

export function createAuthRouter(ownerEnvConfiguredAtStartup: boolean): Router {
  const router = Router();

  router.get('/status', (req, res) => {
    const settings = loadAuthSettings();
    const users = loadUsers();
    const session = verifySessionFromReq(req);
    const hasOwner = users.some((u) => u.role === 'owner' && !u.disabled);
    res.json({
      lockEnabled: settings.lockEnabled,
      hasOwner,
      ownerSetupAvailable: !hasOwner && ownerEnvConfiguredAtStartup,
      authenticated: Boolean(session),
      user: session
        ? {
            id: session.userId,
            username: session.username,
            role: session.role,
            permissions: session.permissions,
          }
        : null,
      allowedSyncEmails: session?.role === 'owner' ? settings.allowedSyncEmails : [],
      limits: {
        minUsernameLen: AUTH_LIMITS.minUsernameLen,
        minOwnerPinLen: AUTH_LIMITS.minOwnerInitialPasswordLen,
        minOwnerInitialPasswordLen: AUTH_LIMITS.minOwnerInitialPasswordLen,
        minStandardPasswordLen: AUTH_LIMITS.minStandardPasswordLen,
      },
    });
  });

  router.post('/setup-owner', (req, res) => {
    if (loadUsers().some((u) => u.role === 'owner')) {
      res.status(404).json({ error: 'غير متاح.' });
      return;
    }
    if (!ownerEnvConfiguredAtStartup) {
      res.status(404).json({
        error: 'يلزم ضبط متغير البيئة OWNER_INITIAL_PASSWORD على الخادم لإنشاء حساب المالك.',
      });
      return;
    }
    const rate = checkSetupRateLimit(req);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: 'تم تجاوز عدد محاولات الإعداد المسموح بها. يرجى الانتظار والمحاولة لاحقاً.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      username?: unknown;
      password?: unknown;
      ownerEmail?: unknown;
      enableLock?: unknown;
    };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const ownerEmail = typeof body.ownerEmail === 'string' ? body.ownerEmail.trim() : '';

    try {
      const result = createInitialOwnerAtomic({
        username,
        password,
        ownerEmail,
        enableLock: body.enableLock === undefined ? true : Boolean(body.enableLock),
      });

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      claimLegacyTemplatesAndLetters(result.owner.id);
      claimLegacyVehicles(result.owner.id);

      const token = createSession(result.owner);
      res.status(201).json({
        token,
        user: toPublicUser(result.owner),
        lockEnabled: result.settings.lockEnabled,
      });
    } catch (err) {
      console.error('[auth setup-owner error]', err instanceof Error ? err.message : 'unknown');
      res.status(503).json({ error: 'تعذّر إتمام إعداد حساب المالك حالياً. يرجى المحاولة مجدداً.' });
    }
  });

  router.post('/login', loginRateLimiter, (req, res) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'أدخل اسم المستخدم وكلمة المرور أو الرمز.' });
      return;
    }

    const rate = checkLoginRateLimit(req, username);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: 'تم تجاوز الحد المسموح لمحاولات الدخول. يرجى الانتظار والمحاولة لاحقاً.',
      });
      return;
    }

    const users = loadUsers();
    const matched = users.find(
      (u) => u.username.toLowerCase() === username.toLowerCase(),
    );
    if (
      !matched ||
      matched.disabled ||
      !verifyPassword(password, matched.salt, matched.passwordHash)
    ) {
      recordLoginFailure(req, username);
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
      return;
    }

    resetLoginFailures(req, username);
    const token = createSession(matched);
    res.json({ token, user: toPublicUser(matched) });
  });

  router.post('/logout', (req, res) => {
    const token = getBearerToken(req);
    if (token) revokeSession(token);
    res.json({ ok: true });
  });

  router.get('/permissions', requireOwner, (_req, res) => {
    res.json({ permissions: buildPermissionCatalog() });
  });

  router.get('/users', requireOwner, (_req, res) => {
    res.json({ users: loadUsers().map(toPublicUser) });
  });

  router.post('/users', requireOwner, (req, res) => {
    const body = (req.body ?? {}) as {
      username?: unknown;
      password?: unknown;
      role?: unknown;
      permissions?: unknown;
    };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const role: UserRole = body.role === 'owner' ? 'owner' : 'standard';

    const result = createUserAtomic({
      username,
      password,
      role,
      permissions: body.permissions,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.status(201).json({ user: toPublicUser(result.user) });
  });

  router.put('/users/:id/permissions', requireOwner, (req, res) => {
    const targetId = String(req.params.id || '');
    const body = (req.body ?? {}) as {
      permissions?: unknown;
      disabled?: unknown;
    };

    const result = updateUserPermissionsAtomic(targetId, {
      permissions: body.permissions,
      disabled: body.disabled,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ user: toPublicUser(result.user) });
  });

  router.delete('/users/:id', requireOwner, (req, res) => {
    const targetId = String(req.params.id || '');
    const result = deleteUserAtomic(targetId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  router.put('/settings', requireOwner, (req, res) => {
    const body = (req.body ?? {}) as {
      lockEnabled?: unknown;
      allowedSyncEmails?: unknown;
    };
    const current = loadAuthSettings();
    const users = loadUsers();
    const nextLockEnabled =
      typeof body.lockEnabled === 'boolean' ? body.lockEnabled : current.lockEnabled;

    if (nextLockEnabled && !users.some((u) => u.role === 'owner' && !u.disabled)) {
      res.status(400).json({
        error: 'أنشئ حساب المالك أولاً قبل تفعيل القفل.',
      });
      return;
    }

    const nextEmails = Array.isArray(body.allowedSyncEmails)
      ? body.allowedSyncEmails
          .filter((e): e is string => typeof e === 'string')
          .map((e) => e.trim())
          .filter((e) => e.length > 0 && e.includes('@'))
          .slice(0, 20)
      : current.allowedSyncEmails;

    const updated = {
      ...current,
      lockEnabled: nextLockEnabled,
      allowedSyncEmails: nextEmails,
    };
    saveAuthSettings(updated);
    res.json({ settings: updated });
  });

  return router;
}
