import type { VehicleRecord } from '../types.ts';

const OFFICIAL_SEED_TIMESTAMP = '2026-12-30T00:00:00.000Z';
const OFFICIAL_OWNER_SENTINEL = '__legacy_owner__';

/**
 * Official department vehicles registry source (22 vehicles).
 *
 * Used strictly to seed the SQLite `vehicles` table once when the table has never
 * been initialized. All runtime lookups, Dispatch forms, AI prompts, and edits
 * read/write directly against SQLite as the single source of truth.
 */
export const DEFAULT_VEHICLES: VehicleRecord[] = [
  { id: 'VEH_DEF_01', vehicleType: 'بيك اب تويوتا', plateNumber: '12441', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_02', vehicleType: 'بيك اب تويوتا', plateNumber: '53102', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_03', vehicleType: 'ستاركس', plateNumber: '70929', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_04', vehicleType: 'ستاركس', plateNumber: '60983', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_05', vehicleType: 'ستاركس', plateNumber: '61174', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_06', vehicleType: 'ستاركس', plateNumber: '29382', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_07', vehicleType: 'ستاركس', plateNumber: '54409', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_08', vehicleType: 'ستاركس', plateNumber: '70927', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_09', vehicleType: 'سنتافي', plateNumber: '29432', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_10', vehicleType: 'كرنفال', plateNumber: '37469', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_11', vehicleType: 'كرنفال', plateNumber: '96051', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_12', vehicleType: 'كرنفال', plateNumber: '81691', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_13', vehicleType: 'كرنفال', plateNumber: '33290', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_14', vehicleType: 'كرنفال', plateNumber: '21271', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_15', vehicleType: 'كرنفال', plateNumber: '50390', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_16', vehicleType: 'كرنفال', plateNumber: '48504', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_17', vehicleType: 'كيا ريو', plateNumber: '25057', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_18', vehicleType: 'نيفارا نيسان', plateNumber: '93502', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_19', vehicleType: 'هايسا', plateNumber: '94691', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_20', vehicleType: 'هايسا تويوتا', plateNumber: '18985', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_21', vehicleType: 'كوستر تويوتا', plateNumber: '24196', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
  { id: 'VEH_DEF_22', vehicleType: 'كوستر تويوتا', plateNumber: '24194', ownerId: OFFICIAL_OWNER_SENTINEL, createdBy: OFFICIAL_OWNER_SENTINEL, visibility: 'shared', sharedWith: ['*'], createdAt: OFFICIAL_SEED_TIMESTAMP, updatedAt: OFFICIAL_SEED_TIMESTAMP },
];
