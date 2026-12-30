import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';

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
  if (lines.length === 0) {
    throw new Error(`No JSON found in output:\n${stdout}`);
  }
  return JSON.parse(lines[lines.length - 1]) as T;
}

test('Staff Directory Import, CRUD, Duplicate Prevention, Audit Log & Persistence', async (t) => {
  const dataRoot = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataRoot, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(dataRoot, '.staff-crud-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const backupDir = path.join(tmpDir, 'backups');
  const env = {
    SQLITE_DB_PATH: dbPath,
    SQLITE_BACKUP_DIR: backupDir,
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

  await t.test('1. Backup-first import loads all 610 attached staff records safely (602 confirmed, 6 missing ID, 2 duplicate ID 34213 flagged)', () => {
    const out = runIsolated(
      `
      import fs from 'fs';
      import { closeDb } from './server/db.ts';
      import { mergeImportReferenceStaff } from './server/staffDirectoryService.ts';
      import { verifySqliteBackupFile } from './server/dbBackup.ts';
      import { analyzeStaffDirectory } from './src/lib/staffParser.ts';

      (async () => {
        const raw = fs.readFileSync('public/assets/aistudio/Paste_December_30__2026_-_11_15AM_6f42b280', 'utf-8');
        const res = await mergeImportReferenceStaff(raw, {
          actorId: 'test_owner',
          actorName: 'مالك اختباري',
          sourceLabel: 'attached-test',
        });
        const backupOk = res.backupFilePath ? verifySqliteBackupFile(res.backupFilePath).ok : false;
        const analysis = analyzeStaffDirectory(res.rawNames);
        closeDb();
        console.log(JSON.stringify({
          backupOk,
          totalLinesRead: res.totalLinesRead,
          skippedHeaders: res.skippedHeaders,
          addedCount: res.addedCount,
          addedConfirmedCount: res.addedConfirmedCount,
          addedMissingIdCount: res.addedMissingIdCount,
          addedDuplicateFlaggedCount: res.addedDuplicateFlaggedCount,
          conflictsCount: res.conflicts.length,
          analysisTotal: analysis.totalCount,
          analysisConfirmed: analysis.confirmedCount,
          analysisReview: analysis.reviewCount,
          duplicateIds: analysis.duplicateIds,
        }));
      })().catch((e) => { console.error(e); process.exit(1); });
      `,
      env,
    );

    const res = parseLastJson<{
      backupOk: boolean;
      totalLinesRead: number;
      skippedHeaders: number;
      addedCount: number;
      addedConfirmedCount: number;
      addedMissingIdCount: number;
      addedDuplicateFlaggedCount: number;
      conflictsCount: number;
      analysisTotal: number;
      analysisConfirmed: number;
      analysisReview: number;
      duplicateIds: string[];
    }>(out);

    assert.equal(res.backupOk, true);
    assert.equal(res.totalLinesRead, 611);
    assert.equal(res.skippedHeaders, 1);
    assert.equal(res.addedCount, 610);
    assert.equal(res.addedConfirmedCount, 602);
    assert.equal(res.addedMissingIdCount, 6);
    assert.equal(res.addedDuplicateFlaggedCount, 2);
    assert.equal(res.conflictsCount, 2);
    assert.equal(res.analysisTotal, 610);
    assert.equal(res.analysisConfirmed, 602);
    assert.equal(res.analysisReview, 8);
    assert.deepEqual(res.duplicateIds, ['34213']);
  });

  await t.test('2. Re-importing same list skips all duplicates, and conflicting record does NOT overwrite existing DB data', () => {
    const out = runIsolated(
      `
      import fs from 'fs';
      import { closeDb } from './server/db.ts';
      import { mergeImportReferenceStaff } from './server/staffDirectoryService.ts';
      import { parseCanonicalStaffList } from './src/lib/staffParser.ts';

      (async () => {
        const raw = fs.readFileSync('public/assets/aistudio/Paste_December_30__2026_-_11_15AM_6f42b280', 'utf-8');
        const reimport = await mergeImportReferenceStaff(raw, {
          actorId: 'test_owner',
          actorName: 'مالك اختباري',
          sourceLabel: 'reimport',
          skipBackup: true,
        });

        const conflictImport = await mergeImportReferenceStaff(
          [
            'الاء احمد جاسب محمد | 99999 | مؤكد',
            'اسم جديد متعارض الرقم | 34176 | مؤكد',
          ].join('\\n'),
          {
            actorId: 'test_owner',
            actorName: 'مالك اختباري',
            sourceLabel: 'conflict-test',
            skipBackup: true,
          },
        );

        const alaa = parseCanonicalStaffList(conflictImport.rawNames).find(e => e.name === 'الاء احمد جاسب محمد');
        closeDb();
        console.log(JSON.stringify({
          reimportAdded: reimport.addedCount,
          reimportSkipped: reimport.skippedDuplicates.length,
          conflictAdded: conflictImport.addedCount,
          conflictCount: conflictImport.conflicts.length,
          alaaIdAfter: alaa?.employeeId,
        }));
      })().catch((e) => { console.error(e); process.exit(1); });
      `,
      env,
    );

    const res = parseLastJson<{
      reimportAdded: number;
      reimportSkipped: number;
      conflictAdded: number;
      conflictCount: number;
      alaaIdAfter: string;
    }>(out);

    assert.equal(res.reimportAdded, 0);
    assert.equal(res.reimportSkipped, 610); // All 610 exact matches skipped cleanly
    assert.equal(res.conflictAdded, 0);
    assert.equal(res.conflictCount, 2);
    assert.equal(res.alaaIdAfter, '34176');
  });

  await t.test('3. Manual Add, Edit, Delete, duplicate rejection (409), persistence after reopen, and audit trail', () => {
    const out = runIsolated(
      `
      import { closeDb } from './server/db.ts';
      import {
        addReferenceStaffMember,
        updateReferenceStaffMember,
        deleteReferenceStaffMember,
        loadStaffAuditLog,
        StaffConflictError,
      } from './server/staffDirectoryService.ts';
      import { loadReferenceStaff } from './server/userDataStore.ts';
      import { resolveStaffMentions } from './src/lib/assistantEngine.ts';
      import { resolveStaffSelection } from './src/lib/templateEngine.ts';
      import { parseCanonicalStaffList } from './src/lib/staffParser.ts';

      // Duplicate ID must fail with 409
      let dupIdStatus = 0;
      try {
        addReferenceStaffMember({ name: 'اختبار مكرر رقم', employeeId: '34176', actorId: 'u1', actorName: 'أحمد' });
      } catch (e) {
        if (e instanceof StaffConflictError) dupIdStatus = e.statusCode;
      }

      // Add new valid member with Arabic-Indic digits normalized
      const added = addReferenceStaffMember({
        name: 'سيف الدين كريم مهدي علي',
        employeeId: '٩٩٨٨٧',
        actorId: 'u1',
        actorName: 'أحمد',
      });

      // Add new member without ID (must NOT fabricate an ID)
      const addedNoId = addReferenceStaffMember({
        name: 'حسين بلا رقم اختباري كامل',
        employeeId: '',
        actorId: 'u1',
        actorName: 'أحمد',
      });

      // Edit added member name & ID
      const updated = updateReferenceStaffMember({
        originalLineIndex: added.member.lineIndex,
        originalName: added.member.name,
        originalEmployeeId: added.member.employeeId,
        name: 'سيف الدين كريم مهدي حسن',
        employeeId: '99888',
        actorId: 'u2',
        actorName: 'مدير الدليل',
      });

      // Cross-section visibility check before close
      const entries = parseCanonicalStaffList(updated.rawNames);
      const selected = resolveStaffSelection('99888', entries);
      const mentioned = resolveStaffMentions('إيفاد سيف الدين كريم مهدي حسن إلى بغداد', updated.rawNames);

      // Reopen DB to prove persistence
      closeDb();
      const reloaded = loadReferenceStaff();
      const reloadedEntries = parseCanonicalStaffList(reloaded.rawNames);
      const foundReloaded = reloadedEntries.find(e => e.employeeId === '99888');

      // Delete both test entries
      const del1 = deleteReferenceStaffMember({
        lineIndex: foundReloaded.lineIndex,
        name: foundReloaded.name,
        employeeId: foundReloaded.employeeId,
        actorId: 'u2',
        actorName: 'مدير الدليل',
      });
      const noIdEntry = parseCanonicalStaffList(del1.rawNames).find(e => e.name === 'حسين بلا رقم اختباري كامل');
      deleteReferenceStaffMember({
        lineIndex: noIdEntry.lineIndex,
        name: noIdEntry.name,
        employeeId: '',
        actorId: 'u2',
        actorName: 'مدير الدليل',
      });

      const audit = loadStaffAuditLog(10);
      closeDb();

      console.log(JSON.stringify({
        dupIdStatus,
        addedId: added.member.employeeId,
        addedNoId: addedNoId.member.employeeId,
        addedNoIdStatus: addedNoId.member.status,
        updatedName: updated.member.name,
        updatedId: updated.member.employeeId,
        selectedName: selected?.name,
        mentionedCount: mentioned.confirmedMatches.length,
        persistedName: foundReloaded?.name,
        auditActions: audit.slice(0, 5).map(a => a.action),
        auditActor: audit[0]?.actorName,
      }));
      `,
      env,
    );

    const res = parseLastJson<{
      dupIdStatus: number;
      addedId: string;
      addedNoId: string;
      addedNoIdStatus: string;
      updatedName: string;
      updatedId: string;
      selectedName: string;
      mentionedCount: number;
      persistedName: string;
      auditActions: string[];
      auditActor: string;
    }>(out);

    assert.equal(res.dupIdStatus, 409);
    assert.equal(res.addedId, '99887');
    assert.equal(res.addedNoId, '');
    assert.equal(res.addedNoIdStatus, 'بدون رقم وظيفي');
    assert.equal(res.updatedName, 'سيف الدين كريم مهدي حسن');
    assert.equal(res.updatedId, '99888');
    assert.equal(res.selectedName, 'سيف الدين كريم مهدي حسن');
    assert.equal(res.mentionedCount, 1);
    assert.equal(res.persistedName, 'سيف الدين كريم مهدي حسن');
    assert.deepEqual(res.auditActions, ['delete', 'delete', 'update', 'create', 'create']);
    assert.equal(res.auditActor, 'مدير الدليل');
  });
});
