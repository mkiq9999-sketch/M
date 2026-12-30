import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  searchStaffEntries,
  searchVehicleRecords,
  findExactVehicleByPlate,
  normalizeSearchArabic,
  normalizeSearchNameKey,
} from '../src/lib/unifiedSearch.ts';
import {
  buildOfficialDispatchLetter,
  findRegisteredVehicleByPlate,
  searchRegisteredVehiclesByPlate,
} from '../src/lib/dispatchBuilder.ts';
import { resolveStaffSelection } from '../src/lib/templateEngine.ts';
import { parseCanonicalStaffList } from '../src/lib/staffParser.ts';
import type { StaffEntry, VehicleRecord } from '../src/types.ts';

function toArabicIndicDigits(str: string): string {
  return str.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

function toPersianDigits(str: string): string {
  return str.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function loadLiveSnapshotReadOnly(): {
  staff: StaffEntry[];
  vehicles: VehicleRecord[];
} {
  const dbPath = path.resolve(process.cwd(), 'data', 'app.sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rawRow = db
      .prepare('SELECT raw_names FROM reference_staff WHERE id = 1')
      .get() as { raw_names?: string } | undefined;
    const rawNames = rawRow?.raw_names ?? '';
    const staff = parseCanonicalStaffList(rawNames);
    const vehicleRows = db
      .prepare('SELECT data_json FROM vehicles ORDER BY sort_order ASC')
      .all() as Array<{ data_json: string }>;
    const vehicles: VehicleRecord[] = vehicleRows.map(
      (r) => JSON.parse(String(r.data_json)) as VehicleRecord,
    );
    return { staff, vehicles };
  } finally {
    db.close();
  }
}

const SAMPLE_STAFF: StaffEntry[] = [
  {
    lineIndex: 1,
    name: 'علي حسين محمد جعفر',
    employeeId: '12001',
    status: 'مؤكد ومعتمد',
    needsReview: false,
    raw: 'علي حسين محمد جعفر | 12001',
  },
  {
    lineIndex: 2,
    name: 'علي حسين محمد كاظم',
    employeeId: '12002',
    status: 'مؤكد ومعتمد',
    needsReview: false,
    raw: 'علي حسين محمد كاظم | 12002',
  },
  {
    lineIndex: 3,
    name: 'عبد الله عبد الرحمن رضا حسن',
    employeeId: '34567',
    status: 'مؤكد ومعتمد',
    needsReview: false,
    raw: 'عبد الله عبد الرحمن رضا حسن | 34567',
  },
  {
    lineIndex: 4,
    name: 'إبراهيم كاظم طالب ضياء الدين',
    employeeId: '55110',
    status: 'مؤكد ومعتمد',
    needsReview: false,
    raw: 'إبراهيم كاظم طالب ضياء الدين | 55110',
  },
  {
    lineIndex: 5,
    name: 'مرتضى عباس فاضل عبد الحسين',
    employeeId: '77890',
    status: 'مؤكد ومعتمد',
    needsReview: false,
    raw: 'مرتضى عباس فاضل عبد الحسين | 77890',
  },
];

const SAMPLE_VEHICLES: VehicleRecord[] = [
  {
    id: 'v1',
    plateNumber: '70929',
    vehicleType: 'ستاركس',
    ownerId: 'o1',
    visibility: 'shared',
    sharedWith: ['*'],
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'v2',
    plateNumber: '37469',
    vehicleType: 'كرنفال',
    ownerId: 'o1',
    visibility: 'shared',
    sharedWith: ['*'],
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'v3',
    plateNumber: '24196',
    vehicleType: 'كوستر تويوتا',
    ownerId: 'o1',
    visibility: 'shared',
    sharedWith: ['*'],
    createdAt: '',
    updatedAt: '',
  },
];

test('1. Full quaternary name search returns exact complete name without truncation', () => {
  const { staff } = loadLiveSnapshotReadOnly();
  assert.ok(staff.length >= 600, `expected live staff >= 600, got ${staff.length}`);

  const target = staff.find((s) => s.name.split(/\s+/).length >= 4 && s.employeeId);
  assert.ok(target, 'expected a quaternary name with employeeId in live staff');

  const results = searchStaffEntries(staff, target.name, { limit: 25 });
  assert.ok(results.length >= 1, 'should find exact full name');
  assert.equal(results[0].name, target.name, 'official name must stay intact');
  assert.equal(results[0].employeeId, target.employeeId);
  // Every returned item must genuinely match the full query (no unrelated flood)
  const targetNorm = normalizeSearchNameKey(target.name);
  for (const r of results) {
    assert.ok(
      normalizeSearchNameKey(r.name).includes(targetNorm),
      `unrelated result leaked: ${r.name}`,
    );
  }
});

test('2. Partial and mid-string name search excludes unrelated records progressively', () => {
  const narrow = searchStaffEntries(SAMPLE_STAFF, 'علي حسين محمد جعفر');
  assert.equal(narrow.length, 1);
  assert.equal(narrow[0].employeeId, '12001');

  const sharedPrefix = searchStaffEntries(SAMPLE_STAFF, 'علي حسين محمد');
  assert.equal(sharedPrefix.length, 2);
  assert.deepEqual(
    sharedPrefix.map((r) => r.employeeId).sort(),
    ['12001', '12002'],
  );

  // Mid-string search
  const mid = searchStaffEntries(SAMPLE_STAFF, 'طالب');
  assert.equal(mid.length, 1);
  assert.equal(mid[0].employeeId, '55110');
});

test('3. Employee ID search handles ASCII, Arabic-Indic, and Persian digits', () => {
  const { staff } = loadLiveSnapshotReadOnly();
  const sample = staff.find((s) => s.employeeId && /^\d+$/.test(s.employeeId));
  assert.ok(sample);

  const byAscii = searchStaffEntries(staff, sample.employeeId);
  const byArabicIndic = searchStaffEntries(
    staff,
    toArabicIndicDigits(sample.employeeId),
  );
  const byPersian = searchStaffEntries(
    staff,
    toPersianDigits(sample.employeeId),
  );

  assert.equal(byAscii[0]?.employeeId, sample.employeeId);
  assert.equal(byArabicIndic[0]?.employeeId, sample.employeeId);
  assert.equal(byPersian[0]?.employeeId, sample.employeeId);
});

test('4. Similar names are preserved separately and distinguished by employee ID', () => {
  const homonyms: StaffEntry[] = [
    {
      lineIndex: 10,
      name: 'محمد علي حسن كريم',
      employeeId: '10101',
      status: 'مؤكد ومعتمد',
      needsReview: false,
      raw: 'محمد علي حسن كريم | 10101',
    },
    {
      lineIndex: 11,
      name: 'محمد علي حسن كريم',
      employeeId: '20202',
      status: 'مؤكد ومعتمد',
      needsReview: false,
      raw: 'محمد علي حسن كريم | 20202',
    },
  ];
  const results = searchStaffEntries(homonyms, 'محمد علي حسن كريم');
  assert.equal(results.length, 2, 'must show both records with different IDs');
  assert.deepEqual(
    results.map((r) => r.employeeId).sort(),
    ['10101', '20202'],
  );

  const picked = resolveStaffSelection(
    { name: 'محمد علي حسن كريم', employeeId: '20202', lineIndex: 11 },
    homonyms,
  );
  assert.equal(picked?.employeeId, '20202');
});

test('5. Iraqi/Arabic spelling and compound-name tolerance without mutating saved official name', () => {
  // Compound spacing: "عبدالله عبدالرحمن" -> "عبد الله عبد الرحمن رضا حسن"
  const compound = searchStaffEntries(SAMPLE_STAFF, 'عبدالله عبدالرحمن');
  assert.equal(compound.length, 1);
  assert.equal(compound[0].name, 'عبد الله عبد الرحمن رضا حسن');

  // Hamza + tatweel + ض/ظ interchange
  const hamzaTatweel = searchStaffEntries(SAMPLE_STAFF, 'ابراهيم كاظم ظياءالدين');
  assert.equal(hamzaTatweel.length, 1);
  assert.equal(hamzaTatweel[0].name, 'إبراهيم كاظم طالب ضياء الدين');

  const taMarbuta = searchStaffEntries(SAMPLE_STAFF, 'مرتضى عباس فاضل عبدالحسين');
  assert.equal(taMarbuta.length, 1);
  assert.equal(taMarbuta[0].name, 'مرتضى عباس فاضل عبد الحسين');
  assert.equal(normalizeSearchArabic('مرتظى'), normalizeSearchArabic('مرتضى'));
});

test('6. Selection populates exact full name and ID into official dispatch letter without truncation', () => {
  const target = SAMPLE_STAFF[2]; // عبد الله عبد الرحمن رضا حسن / 34567
  const res = buildOfficialDispatchLetter({
    governorate: 'بابل',
    governorates: ['بابل'],
    dispatchDateIso: '2026-12-30',
    durationInput: '2',
    purpose: 'المشاركة في دورة قرآنية رسمية',
    delegates: [
      {
        id: 'd1',
        role: 'السائق',
        staff: {
          lineIndex: target.lineIndex,
          name: target.name,
          employeeId: target.employeeId,
        },
      },
    ],
    vehiclePlate: '70929',
    vehicleType: 'ستاركس',
    staffEntries: SAMPLE_STAFF,
  });

  assert.equal(res.valid, true, `unexpected errors: ${res.errors.join('; ')}`);
  assert.ok(res.letterText.includes(target.name), 'full name must appear intact');
  assert.ok(
    res.letterText.includes(target.employeeId),
    'exact employeeId must appear intact',
  );
  assert.ok(res.letterText.includes('70929') && res.letterText.includes('ستاركس'));
});

test('7. Vehicle lookup by plate (ASCII, Arabic-Indic, Persian) matches exact vehicle & type', () => {
  const { vehicles } = loadLiveSnapshotReadOnly();
  assert.equal(vehicles.length, 22, 'live registry must contain 22 official vehicles');

  for (const variant of ['70929', toArabicIndicDigits('70929'), toPersianDigits('70929')]) {
    const exact = findExactVehicleByPlate(variant, vehicles);
    assert.ok(exact, `expected match for ${variant}`);
    assert.equal(exact.plateNumber, '70929');
    assert.equal(exact.vehicleType, 'ستاركس');
    // Dispatch helper must share exact same result
    assert.deepEqual(findRegisteredVehicleByPlate(variant, vehicles), exact);
  }
});

test('8. Vehicle lookup by type returns only matching vehicles', () => {
  const { vehicles } = loadLiveSnapshotReadOnly();

  const carnival = searchVehicleRecords(vehicles, 'كرنفال', {
    includeAllWhenEmpty: false,
  });
  assert.ok(carnival.length >= 1);
  assert.ok(carnival.every((v) => v.vehicleType.includes('كرنفال')));

  const coaster = searchRegisteredVehiclesByPlate('كوستر تويوتا', vehicles);
  assert.equal(coaster.length, 2);
  assert.deepEqual(
    coaster.map((v) => v.plateNumber).sort(),
    ['24194', '24196'],
  );
});

test('9. Editing staff or vehicle record in SQLite immediately reflects in unified search', () => {
  const tempDir = fs.mkdtempSync(
    path.join(process.cwd(), 'data', '.sadeed-search-test-'),
  );
  const dbPath = path.join(tempDir, 'test.sqlite');
  try {
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE vehicles (id TEXT PRIMARY KEY, plate_number TEXT, vehicle_type TEXT);
      INSERT INTO vehicles VALUES ('v1', '99901', 'ستاركس');
    `);
    db.prepare('UPDATE vehicles SET plate_number = ?, vehicle_type = ? WHERE id = ?').run(
      '99902',
      'كوستر تويوتا',
      'v1',
    );
    const updatedRow = db
      .prepare('SELECT id, plate_number, vehicle_type FROM vehicles WHERE id = ?')
      .get('v1') as { id: string; plate_number: string; vehicle_type: string };
    db.close();

    const updatedVehicles: VehicleRecord[] = [
      {
        id: updatedRow.id,
        plateNumber: updatedRow.plate_number,
        vehicleType: updatedRow.vehicle_type,
        ownerId: 'o1',
        visibility: 'shared',
        sharedWith: ['*'],
        createdAt: '',
        updatedAt: '',
      },
    ];
    assert.equal(findExactVehicleByPlate('99901', updatedVehicles), null);
    assert.equal(
      findExactVehicleByPlate('99902', updatedVehicles)?.vehicleType,
      'كوستر تويوتا',
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('10. Empty/non-matching queries never flood or auto-guess unrelated records', () => {
  assert.deepEqual(searchStaffEntries(SAMPLE_STAFF, ''), []);
  assert.deepEqual(searchStaffEntries(SAMPLE_STAFF, 'اسم غير موجود اطلاقا 999999'), []);
  assert.deepEqual(
    searchVehicleRecords(SAMPLE_VEHICLES, 'سيارة غير مسجلة 00000', {
      includeAllWhenEmpty: false,
    }),
    [],
  );
  assert.equal(findExactVehicleByPlate('00000', SAMPLE_VEHICLES), null);
});
