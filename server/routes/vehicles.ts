import { Router } from 'express';
import type { VehicleRecord } from '../../src/types.ts';
import { getAuthUser, requireAuth, requirePermission } from '../auth.ts';
import {
  canDeleteResource,
  canReadResource,
  canShareResource,
  canUpdateResource,
  hasPermission,
} from '../permissions.ts';
import {
  createVehicleId,
  loadVehicles,
  normalizeVehiclePlate,
  saveVehicles,
} from '../vehiclesStore.ts';
import { rejectOwnerTampering, sanitizeSharedWithInput } from './shared.ts';

export function createVehiclesRouter(): Router {
  const router = Router();

  router.get('/', requireAuth, requirePermission('vehicles:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const visible = loadVehicles().filter((v) => canReadResource(authUser, v, 'vehicles'));
    const canManage = hasPermission(authUser, 'vehicles:manage');
    res.json({
      vehicles: visible,
      canCreate: canManage || hasPermission(authUser, 'vehicles:create'),
      canUpdate: canManage || hasPermission(authUser, 'vehicles:update'),
      canDelete: canManage || hasPermission(authUser, 'vehicles:delete'),
    });
  });

  router.post('/', requireAuth, requirePermission('vehicles:create'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const plateNumber =
        typeof body.plateNumber === 'string' ? body.plateNumber.trim().slice(0, 60) : '';
      const vehicleType =
        typeof body.vehicleType === 'string' ? body.vehicleType.trim().slice(0, 120) : '';
      const notes =
        typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

      if (!plateNumber || !vehicleType) {
        res.status(400).json({ error: 'رقم العجلة ونوع العجلة حقول مطلوبة.' });
        return;
      }

      const normPlate = normalizeVehiclePlate(plateNumber);
      if (!normPlate) {
        res.status(400).json({ error: 'أدخل رقم عجلة صالحاً.' });
        return;
      }

      const vehicles = loadVehicles();
      const duplicate = vehicles.find(
        (v) => normalizeVehiclePlate(v.plateNumber) === normPlate,
      );
      if (duplicate) {
        res.status(409).json({
          error: `رقم العجلة (${plateNumber}) مسجل مسبقاً في السجل الرسمي (${duplicate.vehicleType}). لا يُسمح بتكرار أرقام العجلات.`,
        });
        return;
      }

      const isDeptManager =
        authUser.role === 'owner' || hasPermission(authUser, 'vehicles:manage');
      const now = new Date().toISOString();
      const created: VehicleRecord = {
        id: createVehicleId(),
        plateNumber,
        vehicleType,
        ...(notes ? { notes } : {}),
        createdAt: now,
        updatedAt: now,
        createdBy: authUser.userId,
        ownerId: authUser.userId,
        visibility: isDeptManager ? 'shared' : 'private',
        sharedWith: isDeptManager ? ['*'] : [],
      };

      saveVehicles([created, ...vehicles]);
      res.status(201).json({ vehicle: created });
    } catch (err) {
      console.error('[vehicles POST error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر حفظ بيانات العجلة.' });
    }
  });

  router.put('/:id', requireAuth, requirePermission('vehicles:update'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const vehicles = loadVehicles();
      const idx = vehicles.findIndex((v) => v.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'العجلة غير موجودة في السجل.' });
        return;
      }
      const existing = vehicles[idx];
      if (!canUpdateResource(authUser, existing, 'vehicles')) {
        res.status(403).json({ error: 'ليست لديك صلاحية تعديل بيانات هذه العجلة.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const plateNumber =
        typeof body.plateNumber === 'string'
          ? body.plateNumber.trim().slice(0, 60)
          : existing.plateNumber;
      const vehicleType =
        typeof body.vehicleType === 'string'
          ? body.vehicleType.trim().slice(0, 120)
          : existing.vehicleType;
      const notes =
        typeof body.notes === 'string'
          ? body.notes.trim().slice(0, 300)
          : (existing.notes ?? '');

      if (!plateNumber || !vehicleType) {
        res.status(400).json({ error: 'رقم العجلة ونوع العجلة حقول مطلوبة.' });
        return;
      }

      const normPlate = normalizeVehiclePlate(plateNumber);
      if (!normPlate) {
        res.status(400).json({ error: 'أدخل رقم عجلة صالحاً.' });
        return;
      }

      const duplicate = vehicles.find(
        (v) => v.id !== id && normalizeVehiclePlate(v.plateNumber) === normPlate,
      );
      if (duplicate) {
        res.status(409).json({
          error: `رقم العجلة (${plateNumber}) مسجل مسبقاً لعجلة أخرى (${duplicate.vehicleType}). لا يُسمح بتكرار أرقام العجلات.`,
        });
        return;
      }

      const updated: VehicleRecord = {
        ...existing,
        plateNumber,
        vehicleType,
        notes: notes || undefined,
        updatedAt: new Date().toISOString(),
        ownerId: existing.ownerId,
        createdBy: existing.createdBy,
        visibility: existing.visibility,
        sharedWith: existing.sharedWith,
      };

      const next = vehicles.slice();
      next[idx] = updated;
      saveVehicles(next);
      res.json({ vehicle: updated });
    } catch (err) {
      console.error('[vehicles PUT error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر تحديث بيانات العجلة.' });
    }
  });

  router.patch('/:id/sharing', requireAuth, requirePermission('vehicles:share'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const vehicles = loadVehicles();
      const idx = vehicles.findIndex((v) => v.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'العجلة غير موجودة في السجل.' });
        return;
      }
      const existing = vehicles[idx];
      if (!canShareResource(authUser, existing, 'vehicles')) {
        res.status(403).json({ error: 'ليست لديك صلاحية مشاركة بيانات هذه العجلة.' });
        return;
      }
      const body = (req.body ?? {}) as { visibility?: unknown; sharedWith?: unknown };
      const visibility = body.visibility === 'shared' ? 'shared' : 'private';
      const sharedWith =
        visibility === 'shared' ? sanitizeSharedWithInput(body.sharedWith) : [];
      const updated: VehicleRecord = {
        ...existing,
        visibility,
        sharedWith,
        updatedAt: new Date().toISOString(),
      };
      const next = vehicles.slice();
      next[idx] = updated;
      saveVehicles(next);
      res.json({ vehicle: updated });
    } catch (err) {
      console.error('[vehicles SHARING error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر تحديث مشاركة العجلة.' });
    }
  });

  router.delete('/:id', requireAuth, requirePermission('vehicles:delete'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const vehicles = loadVehicles();
      const existing = vehicles.find((v) => v.id === id);
      if (!existing) {
        res.status(404).json({ error: 'العجلة غير موجودة في السجل.' });
        return;
      }
      if (!canDeleteResource(authUser, existing, 'vehicles')) {
        res.status(403).json({ error: 'ليست لديك صلاحية حذف هذه العجلة.' });
        return;
      }
      saveVehicles(vehicles.filter((v) => v.id !== id));
      res.json({ ok: true });
    } catch (err) {
      console.error('[vehicles DELETE error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر حذف العجلة.' });
    }
  });

  return router;
}
