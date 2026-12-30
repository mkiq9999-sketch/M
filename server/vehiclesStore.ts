import crypto from 'crypto';
import type { VehicleRecord } from '../src/types.ts';
import { getDb, withTransaction } from './db.ts';
import { LEGACY_OWNER_SENTINEL, resolveEffectiveOwnerId } from './permissions.ts';
import { DEFAULT_VEHICLES } from '../src/data/defaultVehicles.ts';

function withPrivateVehicleDefaults(item: VehicleRecord): VehicleRecord {
  const ownerId = resolveEffectiveOwnerId(item);
  return {
    ...item,
    ownerId,
    createdBy: item.createdBy || ownerId,
    visibility: item.visibility === 'shared' ? 'shared' : 'private',
    sharedWith: Array.isArray(item.sharedWith)
      ? item.sharedWith.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [],
  };
}

export function normalizeVehiclePlate(raw: string): string {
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

/**
 * Loads the vehicles registry from SQLite (lazily initialized so pure unit tests never touch disk).
 * Seeds the 22 official department vehicles once when the registry has never been initialized.
 */
export function loadVehicles(): VehicleRecord[] {
  try {
    const db = getDb();
    const seededMeta = db
      .prepare(`SELECT value FROM meta WHERE key = 'vehicles_seeded'`)
      .get() as { value?: string } | undefined;

    const rows = db
      .prepare(`SELECT data_json FROM vehicles ORDER BY sort_order ASC`)
      .all() as unknown as Array<{ data_json: string }>;

    if (rows.length === 0 && !seededMeta && DEFAULT_VEHICLES.length > 0) {
      const seeded = DEFAULT_VEHICLES.map((v) => ({
        ...v,
        sharedWith: [...(v.sharedWith ?? [])],
      }));
      saveVehicles(seeded);
      return seeded;
    }

    const valid: VehicleRecord[] = [];
    for (const r of rows) {
      try {
        const item = JSON.parse(r.data_json) as VehicleRecord;
        if (
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.plateNumber === 'string' &&
          typeof item.vehicleType === 'string'
        ) {
          valid.push(withPrivateVehicleDefaults(item));
        }
      } catch {
        // Skip malformed row safely
      }
    }
    return valid;
  } catch (err) {
    console.error(
      '[vehiclesStore] Failed to load vehicles:',
      err instanceof Error ? err.message : String(err),
    );
    return [];
  }
}

export function saveVehicles(records: VehicleRecord[]): void {
  const normalized = records.slice(0, 1000).map(withPrivateVehicleDefaults);
  withTransaction((db) => {
    const incomingIds = new Set(normalized.map((v) => v.id));
    const existingRows = db
      .prepare(`SELECT id FROM vehicles`)
      .all() as unknown as Array<{ id: string }>;
    const deleteStmt = db.prepare(`DELETE FROM vehicles WHERE id = ?`);
    for (const row of existingRows) {
      if (!incomingIds.has(row.id)) {
        deleteStmt.run(row.id);
      }
    }

    const upsert = db.prepare(
      `INSERT OR REPLACE INTO vehicles
         (id, sort_order, data_json, owner_id, plate_norm, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    normalized.forEach((v, idx) => {
      upsert.run(
        v.id,
        idx,
        JSON.stringify(v),
        resolveEffectiveOwnerId(v),
        normalizeVehiclePlate(v.plateNumber),
        v.createdAt || new Date().toISOString(),
        v.updatedAt || new Date().toISOString(),
      );
    });
    db.prepare(
      `INSERT OR REPLACE INTO meta (key, value, updated_at)
       VALUES ('vehicles_seeded', '1', ?)`,
    ).run(new Date().toISOString());
  });
}

export function claimLegacyVehicles(ownerId: string): number {
  const vehicles = loadVehicles();
  let claimed = 0;
  const next = vehicles.map((v) => {
    if (resolveEffectiveOwnerId(v) === LEGACY_OWNER_SENTINEL) {
      claimed++;
      return { ...v, ownerId, createdBy: ownerId };
    }
    return v;
  });
  if (claimed > 0) {
    saveVehicles(next);
  }
  return claimed;
}

export function createVehicleId(): string {
  return (
    'VEH_' +
    Date.now().toString(36).toUpperCase() +
    '_' +
    crypto.randomBytes(3).toString('hex').toUpperCase()
  );
}
