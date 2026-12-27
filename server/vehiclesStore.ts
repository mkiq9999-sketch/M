import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VehicleRecord } from '../src/types.ts';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');

function resolveSafeDataPath(envValue: string | undefined, fallbackFile: string): string {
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

const VEHICLES_FILE = resolveSafeDataPath(
  process.env.VEHICLES_STORE_PATH,
  'vehicles.json',
);

function ensureDir(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  ensureDir(filePath);
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, filePath);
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
 * Loads the central section vehicles registry.
 * Starts completely empty ([]) — never seeds fake or experimental vehicle data.
 */
export function loadVehicles(): VehicleRecord[] {
  try {
    if (!fs.existsSync(VEHICLES_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(VEHICLES_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VehicleRecord =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.plateNumber === 'string' &&
            typeof item.vehicleType === 'string',
        ),
    );
  } catch (err) {
    console.error(
      '[vehiclesStore] Failed to load vehicles:',
      err instanceof Error ? err.message : String(err),
    );
    return [];
  }
}

export function saveVehicles(records: VehicleRecord[]): void {
  atomicWriteJson(VEHICLES_FILE, records.slice(0, 1000));
}

export function createVehicleId(): string {
  return (
    'VEH_' +
    Date.now().toString(36).toUpperCase() +
    '_' +
    crypto.randomBytes(3).toString('hex').toUpperCase()
  );
}
