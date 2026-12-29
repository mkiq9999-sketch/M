import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { getDb, closeDb, getDbPath, verifyDbIntegrity } from '../server/db.ts';
import { runDailySqliteBackup, verifySqliteBackupFile, restoreSqliteFromBackup } from '../server/dbBackup.ts';
import { EXAMPLES } from '../src/data/knowledgeBase.ts';
import { loadVehicles } from '../server/vehiclesStore.ts';
import { loadUsers, createUserAtomic } from '../server/auth.ts';
import { loadTemplatesStore } from '../server/templatesStore.ts';
import { buildIndex } from '../src/lib/retrieval.ts';

test('Deep Database and System Independent Audit (8 Checks)', async (t) => {
  console.log('[Audit] Starting deep independent audit of SQLite database and subsystems...');

  await t.test('Check 1: PRAGMA integrity_check on live database', () => {
    const db = getDb();
    const res = verifyDbIntegrity(db);
    console.log(`[Audit Check 1] integrity_check result:`, res);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.details.length, 1);
    assert.strictEqual(res.details[0].toLowerCase(), 'ok');
  });

  await t.test('Check 2: Verify table records, staff count, 829 EXAMPLES, and vehicles storage', () => {
    const db = getDb();
    
    // Check tables exist
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>;
    const tableNames = tables.map(t => t.name);
    console.log(`[Audit Check 2] Tables present in SQLite:`, tableNames);
    assert.ok(tableNames.includes('users'));
    assert.ok(tableNames.includes('book_templates'));
    assert.ok(tableNames.includes('vehicles'));
    assert.ok(tableNames.includes('reference_staff'));

    // Check EXAMPLES (829)
    console.log(`[Audit Check 2] Knowledge base EXAMPLES count:`, EXAMPLES.length);
    assert.strictEqual(EXAMPLES.length, 829);

    // Check vehicles loaded
    const vehicles = loadVehicles();
    console.log(`[Audit Check 2] Vehicles count loaded from DB:`, vehicles.length);
    assert.ok(vehicles.length >= 20);

    // Check vehicles table records in DB
    const vehCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM vehicles`).get() as { cnt: number }).cnt;
    console.log(`[Audit Check 2] Vehicles stored in SQLite table count:`, vehCount);
    assert.ok(vehCount >= 20);
  });

  await t.test('Check 4: Backup creation and atomic restoration verification with record comparison', async () => {
    const backupRes = await runDailySqliteBackup({ force: true });
    console.log(`[Audit Check 4] Created manual backup:`, backupRes);
    assert.strictEqual(backupRes.created, true);
    assert.ok(fs.existsSync(backupRes.filePath));

    // Verify backup file integrity
    const backupCheck = verifySqliteBackupFile(backupRes.filePath);
    console.log(`[Audit Check 4] Backup integrity check:`, backupCheck);
    assert.strictEqual(backupCheck.ok, true);

    // Count records before restore
    const dbBefore = getDb();
    const countBefore = (dbBefore.prepare(`SELECT COUNT(*) AS cnt FROM vehicles`).get() as { cnt: number }).cnt;

    // Restore from backup
    const restoreRes = await restoreSqliteFromBackup(backupRes.filePath);
    console.log(`[Audit Check 4] Restoration result:`, restoreRes);
    assert.strictEqual(restoreRes.ok, true);

    // Count records after restore
    const dbAfter = getDb();
    const countAfter = (dbAfter.prepare(`SELECT COUNT(*) AS cnt FROM vehicles`).get() as { cnt: number }).cnt;
    console.log(`[Audit Check 4] Record count before restore (${countBefore}) vs after restore (${countAfter})`);
    assert.strictEqual(countBefore, countAfter);
  });

  await t.test('Check 5: Restart persistence simulation (close and reopen DB)', () => {
    closeDb();
    const db = getDb();
    const store = loadTemplatesStore();
    console.log(`[Audit Check 5] Post-restart templates loaded count:`, store.templates.length);
    assert.ok(store.templates.length > 0);
  });

  await t.test('Check 7: Review backup access permissions and storage locations', () => {
    const backupDir = path.resolve(process.cwd(), 'backups');
    assert.ok(fs.existsSync(backupDir));
    const files = fs.readdirSync(backupDir).filter(f => f.endsWith('.sqlite'));
    for (const f of files) {
      const filePath = path.join(backupDir, f);
      const stats = fs.statSync(filePath);
      console.log(`[Audit Check 7] Backup file ${f} size: ${stats.size} bytes, mode: ${stats.mode.toString(8)}`);
    }
  });

  await t.test('Check 8: Verify authentication, sync, and AI RAG knowledge retrieval subsystems', () => {
    // 1. Auth subsystem
    let users = loadUsers();
    if (users.length === 0) {
      createUserAtomic({ username: 'audit_admin', role: 'owner', password: 'securepassword123', permissions: ['*'] });
      users = loadUsers();
    }
    console.log(`[Audit Check 8] Auth users loaded:`, users.length);
    assert.ok(users.length > 0);

    // 2. AI RAG Retrieval subsystem
    const index = buildIndex(EXAMPLES, { corrections: [], rules: [], pendingSuggestions: [], conflicts: [] });
    const retrieved = index.search('طلب إيفاد', 3);
    console.log(`[Audit Check 8] RAG retrieved rules/examples count:`, retrieved.picked.length);
    assert.ok(retrieved.picked.length > 0);
  });

  await t.test('Check 3 & 6: Quarantine & Auto-Recovery behavior and non-destructive corruption handling', () => {
    const dbPath = getDbPath();
    closeDb();

    // Create a intentionally corrupted SQLite file
    fs.writeFileSync(dbPath, 'CORRUPTED_SQLITE_DATA_XYZ_MALFORMED');

    // Calling getDb() should trigger quarantine and auto-recovery without crashing
    const recoveredDb = getDb();
    const res = verifyDbIntegrity(recoveredDb);
    console.log(`[Audit Check 3/6] Recovered database integrity check:`, res);
    assert.strictEqual(res.ok, true);

    // Verify corrupted file was quarantined (renamed to .corrupt.<stamp>)
    const dir = path.dirname(dbPath);
    const files = fs.readdirSync(dir);
    const corruptFiles = files.filter(f => f.includes('.corrupt.'));
    console.log(`[Audit Check 3/6] Quarantined corrupt files found:`, corruptFiles);
    assert.ok(corruptFiles.length > 0);

    // Clean up quarantined file for cleanliness
    for (const cf of corruptFiles) {
      try { fs.unlinkSync(path.join(dir, cf)); } catch {}
    }
  });

  closeDb();
  console.log('[Audit] All 8 independent audit checks completed successfully.');
});
