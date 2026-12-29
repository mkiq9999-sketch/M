import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';
import { EXAMPLES } from '../src/data/knowledgeBase.ts';
import { DEFAULT_VEHICLES } from '../src/data/defaultVehicles.ts';
import {
  extractPrivateStaffDelta,
  mergeHistoryRecordsSafe,
  mergeMemoryStoresSafe,
  mergeStaffWithPrecedence,
} from '../src/lib/userSync.ts';
import type { HistoryRecord, MemoryStore } from '../src/types.ts';

describe('Phase 1 — Knowledge Base Cleaning & Integrity', () => {
  it('keeps all 829 examples and eliminates {الاسم} concatenations and E0037 meta-chatter', () => {
    assert.equal(EXAMPLES.length, 829);

    let concatCount = 0;
    for (const item of EXAMPLES) {
      for (const text of [item.req, item.out]) {
        const m = text.match(/[\u0621-\u064A\u064B-\u0652]\{الاسم\}|\{الاسم\}[\u0621-\u064A\u064B-\u0652]/g);
        if (m) concatCount += m.length;
      }
    }
    assert.equal(concatCount, 0);

    const e0037 = EXAMPLES.find((e) => e.id === 'E0037');
    assert.ok(e0037);
    assert.equal(e0037.out.includes('التصحيح والملاحظات'), false);
    assert.equal(e0037.out.includes('إذا تحتاجه بصيغة أكثر رسمية'), false);
    assert.match(e0037.out, /للتفضل بالاطلاع/);
  });

  it('preserves all 22 official DEFAULT_VEHICLES untouched', () => {
    assert.equal(DEFAULT_VEHICLES.length, 22);
  });
});

describe('Phase 1 — Staff Precedence & Non-Destructive Memory/History Merge', () => {
  const REF_SAMPLE = [
    '# دليل مرجعي معتمد',
    'علي طالب موسى جاسم | 547 | مؤكد',
    'أحمد كريم حسن | 608 | تحقق_الرقم_مكرر',
    'خالد فالح مهدي | 608 | تحقق_الرقم_مكرر',
  ].join('\n');

  it('enforces Reference Directory precedence over conflicting private staff entries', () => {
    const privateInput = [
      'أحمد كريم حسن | 99999 | مؤكد', // conflicts by name with reference
      'محمود جبار طعمة | 547 | مؤكد', // conflicts by employeeId with reference
      'علي طالب موسى جاسم | 547 | مؤكد', // exact duplicate -> skipped silently
      'سجاد عبد الحسين ناجي | 31415 | مؤكد', // valid non-conflicting addition
    ].join('\n');

    const res = mergeStaffWithPrecedence(REF_SAMPLE, privateInput);
    assert.equal(res.conflicts.length, 2);
    assert.equal(res.conflicts.every((c) => c.winner === 'reference'), true);
    assert.equal(res.acceptedPrivateRaw.includes('سجاد عبد الحسين ناجي | 31415 | مؤكد'), true);
    assert.equal(res.acceptedPrivateRaw.includes('99999'), false);
    assert.equal(res.acceptedPrivateRaw.includes('محمود جبار طعمة'), false);
    assert.equal(res.mergedRaw.includes('أحمد كريم حسن | 608 | تحقق_الرقم_مكرر'), true);

    const delta = extractPrivateStaffDelta(res.mergedRaw, REF_SAMPLE);
    assert.equal(delta, 'سجاد عبد الحسين ناجي | 31415 | مؤكد');
  });

  it('merges memory without duplicates and without overwriting newer server records', () => {
    const serverMem: MemoryStore = {
      rules: [
        {
          id: 'R_srv_1',
          time: '2026-12-29T10:00:00.000Z',
          cat: 'الإيفادات',
          text: 'يذكر السائق في نهاية القائمة',
          status: 'disabled',
        },
        {
          id: 'R_srv_2',
          time: '2026-12-29T08:00:00.000Z',
          cat: '*',
          text: 'عدم تخمين الرقم الوظيفي',
          status: 'active',
        },
      ],
      corrections: [
        {
          id: 'C_srv_1',
          time: '2026-12-29T10:00:00.000Z',
          cat: 'عام',
          type: 'عام',
          request: 'طلب قديم',
          wrong: 'نص خاطئ',
          right: 'نص مصحح معتمد',
          note: '',
        },
      ],
      pendingSuggestions: [],
      conflicts: [],
    };

    const olderAndDuplicateLocal: MemoryStore = {
      rules: [
        {
          id: 'R_srv_1',
          time: '2026-12-28T05:00:00.000Z', // OLDER timestamp -> must NOT overwrite server disabled status
          cat: 'الإيفادات',
          text: 'يذكر السائق في نهاية القائمة',
          status: 'active',
        },
        {
          id: 'R_local_dup',
          time: '2026-12-28T06:00:00.000Z',
          cat: '*',
          text: 'عدم تخمين الرقم الوظيفي', // normalized duplicate -> must NOT duplicate
          status: 'active',
        },
        {
          id: 'R_local_new',
          time: '2026-12-29T11:00:00.000Z', // genuinely new rule -> must be added
          cat: 'المباشرات',
          text: 'اعتماد وقت المباشرة ق.ظ أو ب.ظ',
          status: 'active',
        },
      ],
      corrections: [
        {
          id: 'C_local_dup',
          time: '2026-12-28T00:00:00.000Z',
          cat: 'عام',
          type: 'عام',
          request: 'طلب قديم',
          wrong: 'خطأ',
          right: 'نص مصحح معتمد', // duplicate content -> must NOT duplicate
          note: '',
        },
      ],
    };

    const res = mergeMemoryStoresSafe(serverMem, olderAndDuplicateLocal);
    assert.equal(res.changedFromServer, true);
    assert.equal(res.addedRules, 1);
    assert.equal(res.addedCorrections, 0);
    assert.equal(res.merged.rules.length, 3);
    assert.equal(res.merged.corrections.length, 1);
    assert.equal(
      res.merged.rules.find((r) => r.id === 'R_srv_1')?.status,
      'disabled',
      'Newer server status must not be overwritten by older local entry',
    );
  });

  it('merges history records without duplicates and preserves newest-first ordering', () => {
    const serverHist: HistoryRecord[] = [
      {
        id: 'H1',
        timestamp: '2026-12-29T12:00:00.000Z',
        operationType: 'إعداد كتاب',
        sourceText: 'ايفاد علي',
        resultText: 'نسخة أحدث من الخادم',
        mode: 'auto',
      },
    ];
    const localHist: HistoryRecord[] = [
      {
        id: 'H1',
        timestamp: '2026-12-29T09:00:00.000Z', // older -> ignored
        operationType: 'إعداد كتاب',
        sourceText: 'ايفاد علي',
        resultText: 'نسخة قديمة محلية',
        mode: 'auto',
      },
      {
        id: 'H2',
        timestamp: '2026-12-29T11:30:00.000Z', // genuinely missing locally -> added
        operationType: 'تصحيح تلقائي',
        sourceText: 'نص أولي',
        resultText: 'نص مصحح',
        mode: 'auto',
      },
    ];

    const res = mergeHistoryRecordsSafe(serverHist, localHist, 30);
    assert.equal(res.changedFromServer, true);
    assert.equal(res.addedCount, 1);
    assert.equal(res.merged.length, 2);
    assert.equal(res.merged[0].id, 'H1');
    assert.equal(res.merged[0].resultText, 'نسخة أحدث من الخادم');
    assert.equal(res.merged[1].id, 'H2');
  });
});

describe('Phase 1 — End-to-End SQLite Staff/Memory/History & Transaction Safety', () => {
  it('resolves SQLite reference_staff even without server/data/staff-directory.txt, merges safely via HTTP, and preserves 22 vehicles on targeted upsert', () => {
    const tempDir = path.join(
      process.cwd(),
      'data',
      `phase1_e2e_${crypto.randomBytes(6).toString('hex')}`,
    );
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });

    const ephemeralOwnerPw = `Ephemeral_${crypto.randomBytes(8).toString('hex')}!`;
    const env = {
      ...process.env,
      OWNER_INITIAL_PASSWORD: ephemeralOwnerPw,
      SQLITE_DB_PATH: path.join(tempDir, 'app.sqlite'),
      SQLITE_BACKUP_DIR: path.join(tempDir, 'backups'),
      USERS_STORE_PATH: path.join(tempDir, 'users.json'),
      AUTH_SETTINGS_PATH: path.join(tempDir, 'auth-settings.json'),
      BOOK_TEMPLATES_STORE_PATH: path.join(tempDir, 'book-templates.json'),
      GENERATED_LETTERS_STORE_PATH: path.join(tempDir, 'generated-letters.json'),
      VEHICLES_STORE_PATH: path.join(tempDir, 'vehicles.json'),
      REFERENCE_STAFF_STORE_PATH: path.join(tempDir, 'reference-staff.json'),
      USER_SPACES_DIR: path.join(tempDir, 'user-spaces'),
    };

    try {
      const output = execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '-e',
          `
          (async () => {
            const assert = (await import('node:assert/strict')).default;
            const { getDb, closeDb } = await import('./server/db.ts');
            const { createApp } = await import('./server.ts');
            const {
              saveReferenceStaff,
              saveUserPrivateStaff,
              resolveAuthoritativeStaffForUser,
              getActiveUserMemoryForGeneration,
            } = await import('./server/userDataStore.ts');
            const { loadVehicles, saveVehicles } = await import('./server/vehiclesStore.ts');

            getDb();
            const app = createApp();
            const server = app.listen(0, '127.0.0.1');
            await new Promise((r) => server.once('listening', r));
            const addr = server.address();
            const base = 'http://127.0.0.1:' + addr.port;

            // 1. Setup owner via API
            const setupRes = await fetch(base + '/api/auth/setup-owner', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ username: 'owner_qa', password: process.env.OWNER_INITIAL_PASSWORD }),
            });
            assert.equal(setupRes.status, 201);
            const setupData = await setupRes.json();
            const token = setupData.token;
            const ownerId = setupData.user.id;
            const authHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };

            // 2. Seed SQLite reference_staff and verify resolution WITHOUT file on disk
            const refText = [
              'محمد رضا عبد الأمير | 12345 | مؤكد',
              'حيدر كاظم محسن | 608 | تحقق_الرقم_مكرر',
            ].join('\\n');
            saveReferenceStaff(refText, ownerId);
            saveUserPrivateStaff(ownerId, [
              'حيدر كاظم محسن | 77777 | مؤكد', // should lose to reference_staff
              'سعد فاضل عباس | 54321 | مؤكد',  // valid private addition
            ].join('\\n'));

            const resolvedStaff = resolveAuthoritativeStaffForUser(ownerId);
            assert.equal(resolvedStaff.includes('محمد رضا عبد الأمير | 12345 | مؤكد'), true);
            assert.equal(resolvedStaff.includes('حيدر كاظم محسن | 608 | تحقق_الرقم_مكرر'), true);
            assert.equal(resolvedStaff.includes('77777'), false);
            assert.equal(resolvedStaff.includes('سعد فاضل عباس | 54321 | مؤكد'), true);

            const staffApiRes = await fetch(base + '/api/staff', { headers: authHeaders });
            assert.equal(staffApiRes.status, 200);
            const staffApiData = await staffApiRes.json();
            assert.equal(staffApiData.conflicts.length, 1);
            assert.equal(staffApiData.source, 'sqlite-reference');

            const staffDirRes = await fetch(base + '/api/staff-directory', { headers: authHeaders });
            assert.equal(staffDirRes.status, 200);
            const staffDirData = await staffDirRes.json();
            assert.equal(staffDirData.rawNames.includes('محمد رضا عبد الأمير | 12345 | مؤكد'), true);

            // 3. Test non-destructive /api/memory/merge & /api/history/merge
            await fetch(base + '/api/memory', {
              method: 'PUT',
              headers: authHeaders,
              body: JSON.stringify({
                rules: [{ id: 'R1', time: '2026-12-29T12:00:00Z', cat: '*', text: 'قاعدة أحدث بالخادم', status: 'disabled' }],
                corrections: [],
              }),
            });
            const mergeMemRes = await fetch(base + '/api/memory/merge', {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify({
                rules: [
                  { id: 'R1', time: '2026-12-28T01:00:00Z', cat: '*', text: 'قاعدة أحدث بالخادم', status: 'active' },
                  { id: 'R2', time: '2026-12-29T13:00:00Z', cat: 'إيفاد', text: 'قاعدة محلية جديدة', status: 'active' },
                ],
                corrections: [],
              }),
            });
            const mergeMemData = await mergeMemRes.json();
            assert.equal(mergeMemData.memory.rules.length, 2);
            assert.equal(mergeMemData.memory.rules.find((r) => r.id === 'R1').status, 'disabled');
            const activeForGen = getActiveUserMemoryForGeneration(ownerId);
            assert.equal(activeForGen.rules.length, 1);
            assert.equal(activeForGen.rules[0].id, 'R2');

            const mergeHistRes = await fetch(base + '/api/history/merge', {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify({
                records: [{
                  id: 'H_1',
                  timestamp: '2026-12-29T12:00:00Z',
                  operationType: 'إعداد كتاب',
                  sourceText: 'ايفاد',
                  resultText: 'كتاب تجريبي',
                  mode: 'auto',
                }],
              }),
            });
            const mergeHistData = await mergeHistRes.json();
            assert.equal(mergeHistData.records.length, 1);

            // 4. Verify vehicles remain 22 and targeted upsert works
            const initialVeh = loadVehicles();
            assert.equal(initialVeh.length, 22);
            saveVehicles(initialVeh);
            assert.equal(loadVehicles().length, 22);

            await new Promise((r) => server.close(r));
            closeDb();
            console.log(JSON.stringify({ ok: true }));
          })();
          `,
        ],
        { cwd: process.cwd(), env, encoding: 'utf-8' },
      ).trim();

      const parsed = JSON.parse(output.split('\n').filter(Boolean).pop()!);
      assert.equal(parsed.ok, true);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
