import express, { Router } from 'express';
import type { MemoryStore } from '../../src/types.ts';
import { getAuthUser, requireAuth, requirePermission } from '../auth.ts';
import { BODY_LIMITS } from '../config.ts';
import { outgoingRateLimiter } from '../middleware.ts';
import {
  checkExternalBinaries,
  extractAndAnalyzeOutgoingDocument,
  getMissingOutgoingBinariesMessage,
  MAX_OUTGOING_FILE_BYTES,
} from '../outgoingExtractor.ts';
import { hasPermission } from '../permissions.ts';
import {
  addUserCorrection,
  addUserRule,
  appendUserHistory,
  clearUserHistory,
  deleteUserCorrection,
  deleteUserHistoryItem,
  deleteUserRule,
  loadReferenceStaff,
  loadUserHistory,
  loadUserMemory,
  loadUserPreferences,
  mergeUserHistory,
  mergeUserMemory,
  resolveAuthoritativeStaffDetailsForUser,
  saveReferenceStaff,
  saveUserMemory,
  saveUserPreferences,
  saveUserPrivateStaff,
} from '../userDataStore.ts';
import {
  addReferenceStaffMember,
  deleteReferenceStaffMember,
  loadStaffAuditLog,
  mergeImportReferenceStaff,
  StaffConflictError,
  updateReferenceStaffMember,
} from '../staffDirectoryService.ts';
import { sanitizeThemeConfig } from '../../src/lib/theme.ts';
import { rejectOwnerTampering } from './shared.ts';

const uploadJsonParser = express.json({ limit: BODY_LIMITS.upload });
const activeOutgoingByUser = new Set<string>();

export function createUserDataRouter(): Router {
  const router = Router();

  // Memory routes
  router.get('/memory', requireAuth, requirePermission('memory:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    res.json({ memory: loadUserMemory(authUser.userId) });
  });

  router.put('/memory', requireAuth, requirePermission('memory:update'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as Partial<MemoryStore>;
    const saved = saveUserMemory(authUser.userId, body);
    res.json({ memory: saved });
  });

  router.post('/memory/merge', requireAuth, requirePermission('memory:update'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as Partial<MemoryStore>;
    const result = mergeUserMemory(authUser.userId, body);
    res.json(result);
  });

  router.post('/memory/rules', requireAuth, requirePermission('memory:create'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const created = addUserRule(authUser.userId, (req.body ?? {}) as Record<string, unknown>);
    if (!created) {
      res.status(400).json({ error: 'نص القاعدة مطلوب.' });
      return;
    }
    res.status(201).json({ rule: created });
  });

  router.delete('/memory/rules/:id', requireAuth, requirePermission('memory:delete'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const deleted = deleteUserRule(authUser.userId, String(req.params.id || ''));
    if (!deleted) {
      res.status(404).json({ error: 'القاعدة غير موجودة.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/memory/corrections', requireAuth, requirePermission('memory:create'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const created = addUserCorrection(
      authUser.userId,
      (req.body ?? {}) as Record<string, unknown>,
    );
    if (!created) {
      res.status(400).json({ error: 'النص المصحح مطلوب.' });
      return;
    }
    res.status(201).json({ correction: created });
  });

  router.delete('/memory/corrections/:id', requireAuth, requirePermission('memory:delete'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const deleted = deleteUserCorrection(authUser.userId, String(req.params.id || ''));
    if (!deleted) {
      res.status(404).json({ error: 'التصحيح غير موجود.' });
      return;
    }
    res.json({ ok: true });
  });

  // History routes
  router.get('/history', requireAuth, requirePermission('history:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    res.json({ records: loadUserHistory(authUser.userId) });
  });

  router.post('/history', requireAuth, requirePermission('history:create'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const rec = appendUserHistory(authUser.userId, req.body);
    if (!rec) {
      res.status(400).json({ error: 'بيانات السجل غير صالحة.' });
      return;
    }
    res.status(201).json({ record: rec });
  });

  router.post('/history/merge', requireAuth, requirePermission('history:create'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as { records?: unknown };
    const result = mergeUserHistory(authUser.userId, body.records);
    res.json(result);
  });

  router.delete('/history/:id', requireAuth, requirePermission('history:delete'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const deleted = deleteUserHistoryItem(authUser.userId, String(req.params.id || ''));
    if (!deleted) {
      res.status(404).json({ error: 'السجل غير موجود.' });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/history', requireAuth, requirePermission('history:delete'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    clearUserHistory(authUser.userId);
    res.json({ ok: true });
  });

  // Local Outgoing Action («عمل صادر») — ZERO AI, ZERO External APIs
  router.post(
    '/outgoing/analyze',
    requireAuth,
    requirePermission('generate:create'),
    outgoingRateLimiter,
    uploadJsonParser,
    async (req, res) => {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;

      const binaries = await checkExternalBinaries();
      const missingMsg = getMissingOutgoingBinariesMessage(binaries);
      if (missingMsg) {
        res.status(503).json({ error: missingMsg });
        return;
      }

      if (activeOutgoingByUser.has(authUser.userId)) {
        res.status(429).json({
          error: 'جاري تحليل ملف آخر حالياً لهذا الحساب. يرجى الانتظار حتى اكتمال التحليل ثم إعادة المحاولة.',
        });
        return;
      }

      activeOutgoingByUser.add(authUser.userId);
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const fileName =
          typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 180) : '';
        const dataBase64 =
          typeof body.dataBase64 === 'string' ? body.dataBase64.trim() : '';

        if (!fileName || !dataBase64) {
          res.status(400).json({ error: 'يرجى إرفاق ملف الكتاب أولاً.' });
          return;
        }

        const cleanedBase64 = dataBase64.includes(',')
          ? dataBase64.slice(dataBase64.indexOf(',') + 1)
          : dataBase64;
        const buffer = Buffer.from(cleanedBase64, 'base64');

        if (buffer.length === 0) {
          res.status(400).json({ error: 'تعذّر قراءة بيانات الملف المرفق.' });
          return;
        }
        if (buffer.length > MAX_OUTGOING_FILE_BYTES) {
          res.status(413).json({ error: 'حجم الملف يتجاوز الحد المسموح به (15 ميجابايت).' });
          return;
        }

        const analysis = await extractAndAnalyzeOutgoingDocument(fileName, buffer);
        res.json({ ok: true, analysis });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'تعذّر تحليل الملف محلياً.';
        console.error('[outgoing/analyze error]', message);
        res.status(400).json({ error: message });
      } finally {
        activeOutgoingByUser.delete(authUser.userId);
      }
    },
  );

  // Staff directory & per-user private supplement routes
  router.get('/staff-directory', requireAuth, requirePermission('staff:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
    res.json({
      rawNames: details.mergedRawNames,
      referenceRawNames: details.referenceRawNames,
      privateNames: details.privateNames,
      conflicts: details.conflicts,
      updatedAt: details.referenceUpdatedAt,
      updatedBy: details.referenceUpdatedBy,
      updatedByName: details.referenceUpdatedByName,
      auditLog: loadStaffAuditLog(30),
      source: details.source,
    });
  });

  router.get('/staff', requireAuth, requirePermission('staff:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
    const canManage = hasPermission(authUser, 'staff:manage');
    res.json({
      referenceUpdatedAt: details.referenceUpdatedAt,
      referenceUpdatedBy: details.referenceUpdatedBy,
      referenceUpdatedByName: details.referenceUpdatedByName,
      auditLog: loadStaffAuditLog(30),
      rawNames: details.mergedRawNames,
      referenceRawNames: details.referenceRawNames,
      privateNames: details.privateNames,
      acceptedPrivateNames: details.acceptedPrivateNames,
      conflicts: details.conflicts,
      source: details.source,
      canEditReference: canManage,
      canCreateReference: canManage || hasPermission(authUser, 'staff:create'),
      canUpdateReference: canManage || hasPermission(authUser, 'staff:update'),
      canDeleteReference: canManage || hasPermission(authUser, 'staff:delete'),
    });
  });

  router.get('/staff/audit', requireAuth, requirePermission('staff:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const limit = Number(req.query.limit ?? 30);
    res.json({
      auditLog: loadStaffAuditLog(limit),
    });
  });

  router.put('/staff/private', requireAuth, requirePermission('staff:update'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as { rawNames?: unknown };
    const rawNames = typeof body.rawNames === 'string' ? body.rawNames : '';
    const saved = saveUserPrivateStaff(authUser.userId, rawNames);
    const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
    res.json({
      ok: true,
      updatedAt: saved.updatedAt,
      rawNames: details.mergedRawNames,
      privateNames: details.privateNames,
      conflicts: details.conflicts,
    });
  });

  router.put('/staff/reference', requireAuth, requirePermission('staff:manage'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as { rawNames?: unknown };
    const rawNames = typeof body.rawNames === 'string' ? body.rawNames.trim() : '';
    if (!rawNames) {
      res.status(400).json({ error: 'الدليل المرجعي لا يمكن أن يكون فارغاً.' });
      return;
    }
    const saved = saveReferenceStaff(rawNames, authUser.userId, authUser.username);
    const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
    res.json({
      ok: true,
      updatedAt: saved.updatedAt,
      updatedBy: saved.updatedBy,
      updatedByName: details.referenceUpdatedByName,
      auditLog: loadStaffAuditLog(30),
      rawNames: details.mergedRawNames,
      referenceRawNames: details.referenceRawNames,
      conflicts: details.conflicts,
    });
  });

  router.post(
    '/staff/reference/members',
    requireAuth,
    (req, res) => {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      if (
        !hasPermission(authUser, 'staff:manage') &&
        !hasPermission(authUser, 'staff:create')
      ) {
        res.status(403).json({ error: 'لا تملك صلاحية إضافة منتسب إلى الدليل المعتمد.' });
        return;
      }
      try {
        const body = (req.body ?? {}) as { name?: unknown; employeeId?: unknown };
        const result = addReferenceStaffMember({
          name: typeof body.name === 'string' ? body.name : '',
          employeeId: typeof body.employeeId === 'string' ? body.employeeId : '',
          actorId: authUser.userId,
          actorName: authUser.username,
        });
        const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
        res.status(201).json({
          ok: true,
          member: result.member,
          updatedAt: result.updatedAt,
          updatedBy: result.updatedBy,
          updatedByName: result.updatedByName,
          auditEntry: result.auditEntry,
          auditLog: loadStaffAuditLog(30),
          rawNames: details.mergedRawNames,
          referenceRawNames: details.referenceRawNames,
        });
      } catch (err) {
        if (err instanceof StaffConflictError) {
          res.status(err.statusCode).json({ error: err.message, details: err.details });
          return;
        }
        console.error('[staff/reference/members POST error]', err);
        res.status(500).json({ error: 'تعذّرت إضافة المنتسب إلى قاعدة البيانات.' });
      }
    },
  );

  router.put(
    '/staff/reference/members',
    requireAuth,
    (req, res) => {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      if (
        !hasPermission(authUser, 'staff:manage') &&
        !hasPermission(authUser, 'staff:update')
      ) {
        res.status(403).json({ error: 'لا تملك صلاحية تعديل سجلات الدليل المعتمد.' });
        return;
      }
      try {
        const body = (req.body ?? {}) as {
          originalLineIndex?: unknown;
          originalName?: unknown;
          originalEmployeeId?: unknown;
          name?: unknown;
          employeeId?: unknown;
        };
        const result = updateReferenceStaffMember({
          originalLineIndex:
            typeof body.originalLineIndex === 'number' ? body.originalLineIndex : undefined,
          originalName: typeof body.originalName === 'string' ? body.originalName : '',
          originalEmployeeId:
            typeof body.originalEmployeeId === 'string' ? body.originalEmployeeId : '',
          name: typeof body.name === 'string' ? body.name : '',
          employeeId: typeof body.employeeId === 'string' ? body.employeeId : '',
          actorId: authUser.userId,
          actorName: authUser.username,
        });
        const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
        res.json({
          ok: true,
          member: result.member,
          updatedAt: result.updatedAt,
          updatedBy: result.updatedBy,
          updatedByName: result.updatedByName,
          auditEntry: result.auditEntry,
          auditLog: loadStaffAuditLog(30),
          rawNames: details.mergedRawNames,
          referenceRawNames: details.referenceRawNames,
        });
      } catch (err) {
        if (err instanceof StaffConflictError) {
          res.status(err.statusCode).json({ error: err.message, details: err.details });
          return;
        }
        console.error('[staff/reference/members PUT error]', err);
        res.status(500).json({ error: 'تعذّر تعديل بيانات المنتسب في قاعدة البيانات.' });
      }
    },
  );

  router.delete(
    '/staff/reference/members',
    requireAuth,
    (req, res) => {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      if (
        !hasPermission(authUser, 'staff:manage') &&
        !hasPermission(authUser, 'staff:delete')
      ) {
        res.status(403).json({ error: 'لا تملك صلاحية حذف منتسب من الدليل المعتمد.' });
        return;
      }
      try {
        const body = (req.body ?? {}) as {
          lineIndex?: unknown;
          name?: unknown;
          employeeId?: unknown;
        };
        const result = deleteReferenceStaffMember({
          lineIndex: typeof body.lineIndex === 'number' ? body.lineIndex : undefined,
          name: typeof body.name === 'string' ? body.name : '',
          employeeId: typeof body.employeeId === 'string' ? body.employeeId : '',
          actorId: authUser.userId,
          actorName: authUser.username,
        });
        const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
        res.json({
          ok: true,
          deletedMember: result.deletedMember,
          updatedAt: result.updatedAt,
          updatedBy: result.updatedBy,
          updatedByName: result.updatedByName,
          auditEntry: result.auditEntry,
          auditLog: loadStaffAuditLog(30),
          rawNames: details.mergedRawNames,
          referenceRawNames: details.referenceRawNames,
        });
      } catch (err) {
        if (err instanceof StaffConflictError) {
          res.status(err.statusCode).json({ error: err.message, details: err.details });
          return;
        }
        console.error('[staff/reference/members DELETE error]', err);
        res.status(500).json({ error: 'تعذّر حذف المنتسب من قاعدة البيانات.' });
      }
    },
  );

  router.post(
    '/staff/reference/import',
    requireAuth,
    requirePermission('staff:manage'),
    async (req, res) => {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      try {
        const body = (req.body ?? {}) as { rawNames?: unknown; sourceLabel?: unknown };
        const rawNames = typeof body.rawNames === 'string' ? body.rawNames.trim() : '';
        if (!rawNames) {
          res.status(400).json({ error: 'قائمة الاستيراد فارغة.' });
          return;
        }
        const result = await mergeImportReferenceStaff(rawNames, {
          actorId: authUser.userId,
          actorName: authUser.username,
          sourceLabel:
            typeof body.sourceLabel === 'string' && body.sourceLabel.trim()
              ? body.sourceLabel.trim().slice(0, 100)
              : 'استيراد من الواجهة',
        });
        const details = resolveAuthoritativeStaffDetailsForUser(authUser.userId);
        res.json({
          ok: true,
          ...result,
          rawNames: details.mergedRawNames,
          referenceRawNames: details.referenceRawNames,
          auditLog: loadStaffAuditLog(30),
        });
      } catch (err) {
        console.error('[staff/reference/import error]', err);
        res.status(500).json({
          error:
            err instanceof Error && err.message
              ? err.message
              : 'تعذّر استيراد قائمة المنتسبين.',
        });
      }
    },
  );

  // Per-user appearance preferences (synced independently per user in SQLite)
  router.get('/preferences', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const saved = loadUserPreferences(authUser.userId);
    res.json({
      themeConfig: saved.themeConfig ? sanitizeThemeConfig(saved.themeConfig) : null,
      updatedAt: saved.updatedAt,
    });
  });

  router.put('/preferences', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as { themeConfig?: unknown };
    if (!body.themeConfig || typeof body.themeConfig !== 'object') {
      res.status(400).json({ error: 'بيانات المظهر غير صالحة.' });
      return;
    }
    const clean = sanitizeThemeConfig(body.themeConfig);
    const saved = saveUserPreferences(
      authUser.userId,
      clean as unknown as Record<string, unknown>,
    );
    res.json({
      ok: true,
      themeConfig: clean,
      updatedAt: saved.updatedAt,
    });
  });

  return router;
}
