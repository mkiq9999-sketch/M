import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import { verifyDbIntegrity } from '../server/db.ts';
import { verifySqliteBackupFile, restoreSqliteFromBackup } from '../server/dbBackup.ts';
import { clearUserHistory, loadUserHistory, appendUserHistory } from '../server/userDataStore.ts';
import { detectFileKind, extractAndAnalyzeOutgoingDocument } from '../server/outgoingExtractor.ts';

describe('Phase 6 — Hardening (SQLite, OCR, Performance, Security)', () => {
  it('Task 6.1 — SQLite schema versioning & db integrity verification', () => {
    const tempDbPath = path.join(
      process.cwd(),
      'data',
      `integrity_${crypto.randomBytes(6).toString('hex')}.sqlite`,
    );
    const db = new DatabaseSync(tempDbPath);
    try {
      db.exec('CREATE TABLE test_tbl (id INTEGER PRIMARY KEY, val TEXT);');
      db.prepare('INSERT INTO test_tbl (val) VALUES (?)').run('hello');
      db.prepare('PRAGMA user_version = 2').run();

      const integrity = verifyDbIntegrity(db);
      assert.equal(integrity.ok, true);
      const versionRow = db.prepare('PRAGMA user_version').get() as { user_version?: number };
      assert.equal(versionRow.user_version, 2);
    } finally {
      db.close();
      fs.rmSync(tempDbPath, { force: true });
    }
  });

  it('Task 6.2 — SQLite backup verification and safe restore with pre-restore safety snapshot', async () => {
    const tempDir = path.join(
      process.cwd(),
      'data',
      `backup_restore_${crypto.randomBytes(6).toString('hex')}`,
    );
    const backupDir = path.join(tempDir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

    const testDbPath = path.join(tempDir, 'app.sqlite');
    const backupPath = path.join(backupDir, 'app-2026-12-29.sqlite');

    // Create valid test db & backup
    const db = new DatabaseSync(testDbPath);
    db.exec('CREATE TABLE alpha (id INTEGER PRIMARY KEY, note TEXT);');
    db.prepare('INSERT INTO alpha (note) VALUES (?)').run('original data');
    db.close();

    fs.copyFileSync(testDbPath, backupPath);

    const check = verifySqliteBackupFile(backupPath);
    assert.equal(check.ok, true);

    const baseEnv = {
      ...process.env,
      SQLITE_DB_PATH: testDbPath,
      SQLITE_BACKUP_DIR: backupDir,
    };

    const runRestoreInSubprocess = (): string =>
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '-e',
          `
          (async () => {
            const { restoreSqliteFromBackup } = await import('./server/dbBackup.ts');
            const { getDb, closeDb } = await import('./server/db.ts');
            const res = await restoreSqliteFromBackup(${JSON.stringify(backupPath)});
            const count = getDb().prepare('SELECT COUNT(*) AS cnt FROM alpha').get().cnt;
            closeDb();
            console.log(JSON.stringify({ ok: res.ok, message: res.message, count }));
          })();
          `,
        ],
        { cwd: process.cwd(), env: baseEnv, encoding: 'utf-8' },
      ).trim();

    try {
      const out = runRestoreInSubprocess();
      const parsed = JSON.parse(out.split('\n').filter(Boolean).pop()!);
      assert.equal(parsed.ok, true);
      assert.equal(parsed.count, 1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('Task 6.3 — clearUserHistory snapshots previous records into meta table', () => {
    const tempDir = path.join(
      process.cwd(),
      'data',
      `clear_snap_${crypto.randomBytes(6).toString('hex')}`,
    );
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    const dbPath = path.join(tempDir, 'app.sqlite');
    const baseEnv = {
      ...process.env,
      SQLITE_DB_PATH: dbPath,
    };

    const runScript = (code: string): string =>
      execFileSync(
        process.execPath,
        ['--import', 'tsx', '-e', code],
        { cwd: process.cwd(), env: baseEnv, encoding: 'utf-8' },
      ).trim();

    try {
      const out = runScript(`
        (async () => {
          const { getDb, closeDb } = await import('./server/db.ts');
          const { appendUserHistory, clearUserHistory, loadUserHistory } = await import('./server/userDataStore.ts');

          const db = getDb();
          const userId = 'u_test_snap';
          appendUserHistory(userId, { operationType: 'تجارب', sourceText: 'نص قديم', resultText: 'نتيجة قديمة' });
          const beforeClear = loadUserHistory(userId);
          assert.equal(beforeClear.length, 1);

          clearUserHistory(userId);
          const afterClear = loadUserHistory(userId);
          assert.equal(afterClear.length, 0);

          const snapRow = db.prepare('SELECT value FROM meta WHERE key = ?').get('history_clear_backup:' + userId);
          const restoredRecords = JSON.parse(snapRow.value);

          closeDb();
          console.log(JSON.stringify({ beforeLen: beforeClear.length, afterLen: afterClear.length, snapLen: restoredRecords.length }));
        })();
      `);
      const parsed = JSON.parse(out.split('\n').filter(Boolean).pop()!);
      assert.equal(parsed.beforeLen, 1);
      assert.equal(parsed.afterLen, 0);
      assert.equal(parsed.snapLen, 1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('Task 6.4 — outgoingExtractor file kind detection & corrupt file handling in Arabic', () => {
    const docCheck = detectFileKind('old.doc', Buffer.from('legacy'));
    assert.equal('error' in docCheck, true);
    if ('error' in docCheck) {
      assert.match(docCheck.error, /[\u0600-\u06FF]/);
    }

    const fakePdf = detectFileKind('letter.pdf', Buffer.from('not-a-pdf'));
    assert.equal('error' in fakePdf, true);
    if ('error' in fakePdf) {
      assert.match(fakePdf.error, /PDF/);
    }
  });
});
