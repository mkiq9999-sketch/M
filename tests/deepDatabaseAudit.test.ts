import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';
import { EXAMPLES } from '../src/data/knowledgeBase.ts';
import { buildIndex } from '../src/lib/retrieval.ts';

function runIsolatedAuditScript(code: string, envOverrides: Record<string, string>): string {
  return execFileSync(process.execPath, ['--import', 'tsx', '-e', code], {
    cwd: process.cwd(),
    env: { ...process.env, ...envOverrides },
    encoding: 'utf-8',
  });
}

function parseLastJsonLine<T>(stdout: string): T {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{') || l.startsWith('['));
  if (lines.length === 0) {
    throw new Error(`No JSON line found in subprocess output:\n${stdout}`);
  }
  return JSON.parse(lines[lines.length - 1]) as T;
}

test('Deep Database and System Independent Audit (Isolated Temp DB — Safe)', async (t) => {
  const dataRoot = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataRoot, { recursive: true });
  // Keep isolated temp directory inside workspace root so resolveSafeDataPath accepts it.
  const tmpDir = fs.mkdtempSync(path.join(dataRoot, '.sadeed-audit-'));
  const dbPath = path.join(tmpDir, 'audit.sqlite');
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

  await t.test('Check 1: PRAGMA integrity_check on isolated database', () => {
    const out = runIsolatedAuditScript(
      `
      import { getDb, closeDb, verifyDbIntegrity } from './server/db.ts';
      const db = getDb();
      const res = verifyDbIntegrity(db);
      closeDb();
      console.log(JSON.stringify(res));
      `,
      env,
    );
    const res = parseLastJsonLine<{ ok: boolean; details: string[] }>(out);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.details[0]?.toLowerCase(), 'ok');
  });

  await t.test('Check 2: Verify core tables exist and 829 EXAMPLES are intact', () => {
    assert.strictEqual(EXAMPLES.length, 829);

    const out = runIsolatedAuditScript(
      `
      import { getDb, closeDb } from './server/db.ts';
      const db = getDb();
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
      closeDb();
      console.log(JSON.stringify(tables));
      `,
      env,
    );
    const tableNames = parseLastJsonLine<string[]>(out);
    assert.ok(tableNames.includes('users'));
    assert.ok(tableNames.includes('book_templates'));
    assert.ok(tableNames.includes('vehicles'));
    assert.ok(tableNames.includes('reference_staff'));
  });

  await t.test('Check 4: Backup creation, verification, and atomic restoration preserve exact records', () => {
    const out = runIsolatedAuditScript(
      `
      import { getDb, closeDb } from './server/db.ts';
      import { saveVehicles } from './server/vehiclesStore.ts';
      import { runDailySqliteBackup, verifySqliteBackupFile, restoreSqliteFromBackup } from './server/dbBackup.ts';

      (async () => {
        saveVehicles([
          {
            id: 'TEST_VEH_1',
            plateNumber: 'TEST-100',
            vehicleType: 'بيك اب',
            notes: 'سجل اختبار معزول',
            ownerId: 'audit_owner',
            createdBy: 'audit_owner',
            visibility: 'shared',
            sharedWith: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }
        ]);

        const backupRes = await runDailySqliteBackup({ force: true });
        const checkRes = verifySqliteBackupFile(backupRes.filePath);
        const countBefore = getDb().prepare('SELECT COUNT(*) AS cnt FROM vehicles').get().cnt;
        const restoreRes = await restoreSqliteFromBackup(backupRes.filePath);
        const countAfter = getDb().prepare('SELECT COUNT(*) AS cnt FROM vehicles').get().cnt;
        closeDb();
        console.log(JSON.stringify({ created: backupRes.created, checkOk: checkRes.ok, restoreOk: restoreRes.ok, countBefore, countAfter }));
      })().catch((e) => { console.error(e); process.exit(1); });
      `,
      env,
    );
    const res = parseLastJsonLine<{
      created: boolean;
      checkOk: boolean;
      restoreOk: boolean;
      countBefore: number;
      countAfter: number;
    }>(out);
    assert.strictEqual(res.created, true);
    assert.strictEqual(res.checkOk, true);
    assert.strictEqual(res.restoreOk, true);
    assert.strictEqual(res.countBefore, 1);
    assert.strictEqual(res.countAfter, 1);
  });

  await t.test('Check 5: Restart persistence (close and reopen DB keeps records)', () => {
    const out = runIsolatedAuditScript(
      `
      import { getDb, closeDb } from './server/db.ts';
      import { loadTemplatesStore } from './server/templatesStore.ts';
      const count = getDb().prepare('SELECT COUNT(*) AS cnt FROM vehicles').get().cnt;
      const store = loadTemplatesStore();
      closeDb();
      console.log(JSON.stringify({ count, templatesCount: store.templates.length }));
      `,
      env,
    );
    const res = parseLastJsonLine<{ count: number; templatesCount: number }>(out);
    assert.strictEqual(res.count, 1);
    assert.ok(res.templatesCount >= 0);
  });

  await t.test('Check 7: Backup directory exists and contains verified SQLite backups', () => {
    assert.ok(fs.existsSync(backupDir));
    const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.sqlite'));
    assert.ok(files.length > 0);
  });

  await t.test('Check 8: Verify auth subsystem and RAG knowledge retrieval', () => {
    const out = runIsolatedAuditScript(
      `
      import { closeDb } from './server/db.ts';
      import { loadUsers, createUserAtomic } from './server/auth.ts';
      let users = loadUsers();
      if (users.length === 0) {
        createUserAtomic({ username: 'audit_admin', role: 'owner', password: 'securepassword123', permissions: ['*'] });
        users = loadUsers();
      }
      closeDb();
      console.log(JSON.stringify({ usersCount: users.length }));
      `,
      env,
    );
    const res = parseLastJsonLine<{ usersCount: number }>(out);
    assert.ok(res.usersCount > 0);

    const index = buildIndex(EXAMPLES, {
      corrections: [],
      rules: [],
      pendingSuggestions: [],
      conflicts: [],
    });
    const retrieved = index.search('طلب إيفاد', 3);
    assert.ok(retrieved.picked.length > 0);
  });

  await t.test('Check 3 & 6: Quarantine & Auto-Recovery runs strictly on temp DB and preserves corrupt original', () => {
    const corruptDbDir = fs.mkdtempSync(path.join(tmpDir, 'corrupt-'));
    const corruptDbPath = path.join(corruptDbDir, 'corrupt.sqlite');
    fs.writeFileSync(corruptDbPath, 'CORRUPTED_SQLITE_DATA_XYZ_MALFORMED');

    const out = runIsolatedAuditScript(
      `
      import fs from 'fs';
      import path from 'path';
      import { getDb, closeDb, verifyDbIntegrity } from './server/db.ts';
      const db = getDb();
      const res = verifyDbIntegrity(db);
      closeDb();
      const dir = path.dirname(process.env.SQLITE_DB_PATH);
      const corruptFiles = fs.readdirSync(dir).filter(f => f.includes('.corrupt.'));
      console.log(JSON.stringify({ ok: res.ok, corruptFilesCount: corruptFiles.length }));
      `,
      {
        ...env,
        SQLITE_DB_PATH: corruptDbPath,
        SQLITE_BACKUP_DIR: path.join(corruptDbDir, 'backups'),
      },
    );
    const res = parseLastJsonLine<{ ok: boolean; corruptFilesCount: number }>(out);
    assert.strictEqual(res.ok, true);
    assert.ok(res.corruptFilesCount > 0);
  });
});
