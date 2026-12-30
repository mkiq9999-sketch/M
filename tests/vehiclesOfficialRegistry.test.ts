import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_VEHICLES } from '../src/data/defaultVehicles.ts';
import {
  findRegisteredVehicleByPlate,
  searchRegisteredVehiclesByPlate,
} from '../src/lib/dispatchBuilder.ts';
import { buildVehiclePromptBlock } from '../server/prompts/index.ts';

const EXPECTED_22: Array<[string, string]> = [
  ['بيك اب تويوتا', '12441'],
  ['بيك اب تويوتا', '53102'],
  ['ستاركس', '70929'],
  ['ستاركس', '60983'],
  ['ستاركس', '61174'],
  ['ستاركس', '29382'],
  ['ستاركس', '54409'],
  ['ستاركس', '70927'],
  ['سنتافي', '29432'],
  ['كرنفال', '37469'],
  ['كرنفال', '96051'],
  ['كرنفال', '81691'],
  ['كرنفال', '33290'],
  ['كرنفال', '21271'],
  ['كرنفال', '50390'],
  ['كرنفال', '48504'],
  ['كيا ريو', '25057'],
  ['نيفارا نيسان', '93502'],
  ['هايسا', '94691'],
  ['هايسا تويوتا', '18985'],
  ['كوستر تويوتا', '24196'],
  ['كوستر تويوتا', '24194'],
];

function runIsolated(code: string, envOverrides: Record<string, string>): string {
  return execFileSync(process.execPath, ['--import', 'tsx', '-e', code], {
    cwd: process.cwd(),
    env: { ...process.env, ...envOverrides },
    encoding: 'utf-8',
  });
}

function parseLastJson<T>(stdout: string): T {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{') || l.startsWith('['));
  if (lines.length === 0) throw new Error(`No JSON in output:\n${stdout}`);
  return JSON.parse(lines[lines.length - 1]) as T;
}

test('Official 22 Department Vehicles Registry — Integrity, CRUD, Persistence & Prompt Injection', async (t) => {
  const dataRoot = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataRoot, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(dataRoot, '.vehicles-test-'));
  const env = {
    SQLITE_DB_PATH: path.join(tmpDir, 'vehicles.sqlite'),
    SQLITE_BACKUP_DIR: path.join(tmpDir, 'backups'),
    USERS_STORE_PATH: path.join(tmpDir, 'users.json'),
    AUTH_SETTINGS_PATH: path.join(tmpDir, 'auth-settings.json'),
    BOOK_TEMPLATES_STORE_PATH: path.join(tmpDir, 'book-templates.json'),
    GENERATED_LETTERS_STORE_PATH: path.join(tmpDir, 'generated-letters.json'),
    VEHICLES_STORE_PATH: path.join(tmpDir, 'vehicles.json'),
    REFERENCE_STAFF_STORE_PATH: path.join(tmpDir, 'reference-staff.json'),
    USER_SPACES_DIR: path.join(tmpDir, 'user-spaces'),
  };

  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('1. Exact 22 official vehicles match source table with zero duplicate plates', () => {
    assert.equal(DEFAULT_VEHICLES.length, 22);
    const actualPairs = DEFAULT_VEHICLES.map((v) => [v.vehicleType, v.plateNumber]);
    assert.deepEqual(actualPairs, EXPECTED_22);
    const plates = new Set(DEFAULT_VEHICLES.map((v) => v.plateNumber));
    assert.equal(plates.size, 22);
  });

  await t.test('2. Auto-lookup by plate (ASCII & Arabic-Indic) and dynamic AI prompt block', () => {
    const found = findRegisteredVehicleByPlate('٢٤١٩٦', DEFAULT_VEHICLES);
    assert.ok(found);
    assert.equal(found.vehicleType, 'كوستر تويوتا');

    const matches = searchRegisteredVehiclesByPlate('709', DEFAULT_VEHICLES, 10);
    assert.equal(matches.length, 2);
    assert.deepEqual(
      matches.map((m) => m.plateNumber).sort(),
      ['70927', '70929'],
    );

    const promptBlock = buildVehiclePromptBlock(
      DEFAULT_VEHICLES,
      'إيفاد مع السائق وعجلة رقم 53102 إلى النجف',
    );
    assert.ok(promptBlock.includes('53102'));
    assert.ok(promptBlock.includes('بيك اب تويوتا'));
  });

  await t.test('3. SQLite seeding, add/edit/delete, persistence across reopen, and no re-seeding after deletion', () => {
    const out = runIsolated(
      `
      import { closeDb } from './server/db.ts';
      import { loadVehicles, saveVehicles, normalizeVehiclePlate } from './server/vehiclesStore.ts';

      const seeded = loadVehicles();
      const seededCount = seeded.length;

      // Add new vehicle
      const created = {
        id: 'TEST_VEH_NEW',
        plateNumber: '77777',
        vehicleType: 'هايسا تجريبي',
        ownerId: 'owner1',
        createdBy: 'owner1',
        visibility: 'shared',
        sharedWith: ['*'],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      saveVehicles([created, ...seeded]);

      // Edit added vehicle
      const edited = loadVehicles().map((v) =>
        v.id === 'TEST_VEH_NEW' ? { ...v, plateNumber: '88888', vehicleType: 'كوستر تجريبي' } : v
      );
      saveVehicles(edited);

      // Reopen DB to verify persistence
      closeDb();
      const afterReopen = loadVehicles();
      const foundEdited = afterReopen.find((v) => v.id === 'TEST_VEH_NEW');

      // Delete test vehicle and verify count returns to 22 (not duplicated)
      saveVehicles(afterReopen.filter((v) => v.id !== 'TEST_VEH_NEW'));
      closeDb();
      const afterDelete = loadVehicles();

      // Verify deleting one seeded vehicle does NOT re-seed it on reload
      saveVehicles(afterDelete.filter((v) => v.plateNumber !== '24194'));
      closeDb();
      const afterSeededDelete = loadVehicles();

      console.log(JSON.stringify({
        seededCount,
        foundEditedPlate: foundEdited?.plateNumber,
        foundEditedType: foundEdited?.vehicleType,
        afterDeleteCount: afterDelete.length,
        afterSeededDeleteCount: afterSeededDelete.length,
        normMatch: normalizeVehiclePlate('٥٣١٠٢') === '53102',
      }));
      `,
      env,
    );

    const res = parseLastJson<{
      seededCount: number;
      foundEditedPlate: string;
      foundEditedType: string;
      afterDeleteCount: number;
      afterSeededDeleteCount: number;
      normMatch: boolean;
    }>(out);

    assert.equal(res.seededCount, 22);
    assert.equal(res.foundEditedPlate, '88888');
    assert.equal(res.foundEditedType, 'كوستر تجريبي');
    assert.equal(res.afterDeleteCount, 22);
    assert.equal(res.afterSeededDeleteCount, 21);
    assert.equal(res.normMatch, true);
  });
});
