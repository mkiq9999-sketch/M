import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import express from 'express';
import type { Request } from 'express';
import {
  resolveStaffMentions,
  verifyAssistantOutput,
} from '../src/lib/assistantEngine.ts';
import {
  calculateInclusiveReturnDate,
  resolveBaghdadDates,
} from '../src/lib/baghdadTime.ts';
import {
  checkLoginRateLimit,
  clearRateLimitsForTesting,
  recordLoginFailure,
} from '../server/auth.ts';
import { loginRateLimiter } from '../server/middleware.ts';
import {
  detectFileKind,
  extractAndAnalyzeOutgoingDocument,
  terminateOfflineOcrWorker,
} from '../server/outgoingExtractor.ts';
import { sanitizeMemoryForPrompt } from '../server/userDataStore.ts';

const REF_DATE = new Date('2026-12-28T09:00:00Z'); // 12:00 Asia/Baghdad

const STAFF_FIXTURE = [
  'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
  'كامل جبار حمودي الساعدي | 17807 | مؤكد',
  'سالم رضا ناصر | 9910 | مؤكد',
  'نادر قاسم فليح | 9910 | مؤكد',
  'طارق سلمان فاضل عبود | 888 | تحقق_الرقم_مكرر',
  'ماجد حسين كاظم |  | بدون رقم وظيفي',
  'عبداللـ موسى جابر | 701 | مؤكد',
  'هبه الـ... عواد وعد | 702 | مؤكد',
].join('\n');

describe('Task 4 & 6.1 — staff matching safety', () => {
  it('matches exact confirmed staff name', () => {
    const report = resolveStaffMentions('إيفاد مرتضى عبد الأمير جواد جمال الدين إلى النجف', STAFF_FIXTURE);
    assert.equal(report.confirmedMatches.length, 1);
    assert.equal(report.confirmedMatches[0].status, 'confirmed');
    assert.equal(report.confirmedMatches[0].matched?.employeeId, '486');
  });

  it('matches partial confirmed staff name uniquely', () => {
    const report = resolveStaffMentions('تكليف كامل جبار حمودي بمهمة', STAFF_FIXTURE);
    assert.equal(report.confirmedMatches.length, 1);
    assert.equal(report.confirmedMatches[0].matched?.employeeId, '17807');
  });

  it('matches staff by explicit employee ID (4+ digits and contextual short ID)', () => {
    const byLongId = resolveStaffMentions('إيفاد الموظف 17807 إلى كربلاء', STAFF_FIXTURE);
    assert.equal(byLongId.confirmedMatches.length, 1);
    assert.equal(byLongId.confirmedMatches[0].matched?.employeeId, '17807');

    const byContextShortId = resolveStaffMentions('إيفاد الرقم الوظيفي 486 إلى بغداد', STAFF_FIXTURE);
    assert.equal(byContextShortId.confirmedMatches.length, 1);
    assert.equal(byContextShortId.confirmedMatches[0].matched?.employeeId, '486');
  });

  it('(a) never auto-selects non-مؤكد entries (تحقق_الرقم_مكرر or بدون رقم وظيفي)', () => {
    const dupStatus = resolveStaffMentions('باشر طارق سلمان فاضل عبود', STAFF_FIXTURE);
    assert.equal(dupStatus.confirmedMatches.length, 0);
    assert.equal(dupStatus.ambiguousMatches.length, 1);
    assert.equal(dupStatus.ambiguousMatches[0].status, 'ambiguous');

    const missingId = resolveStaffMentions('إيفاد ماجد حسين كاظم', STAFF_FIXTURE);
    assert.equal(missingId.confirmedMatches.length, 0);
    assert.equal(missingId.ambiguousMatches.length, 1);
    assert.equal(missingId.ambiguousMatches[0].status, 'ambiguous');
  });

  it('(b) treats duplicate employee IDs as ambiguous even when marked مؤكد', () => {
    const byName = resolveStaffMentions('إيفاد سالم رضا ناصر', STAFF_FIXTURE);
    assert.equal(byName.confirmedMatches.length, 0);
    assert.equal(byName.ambiguousMatches.length, 1);
    assert.equal(byName.ambiguousMatches[0].status, 'ambiguous');

    const byId = resolveStaffMentions('الرقم الوظيفي 9910', STAFF_FIXTURE);
    assert.equal(byId.confirmedMatches.length, 0);
    assert.equal(byId.ambiguousMatches.length, 1);
    assert.equal(byId.ambiguousMatches[0].status, 'ambiguous');
    assert.equal(byId.ambiguousMatches[0].candidates.length, 2);
  });

  it('(c) flags truncated names containing اللـ or الـ... without completing them', () => {
    const first = resolveStaffMentions('إيفاد عبداللـ موسى جابر', STAFF_FIXTURE);
    assert.equal(first.confirmedMatches.length, 0);
    assert.equal(first.ambiguousMatches.length, 1);
    assert.equal(first.ambiguousMatches[0].status, 'ambiguous');
    assert.equal(first.ambiguousMatches[0].matched?.name.includes('عبداللـ'), true);
    assert.equal(first.ambiguousMatches[0].matched?.name.includes('عبدالله'), false);

    const second = resolveStaffMentions('إيفاد هبه الـ... عواد وعد', STAFF_FIXTURE);
    assert.equal(second.confirmedMatches.length, 0);
    assert.equal(second.ambiguousMatches.length, 1);
    assert.equal(second.ambiguousMatches[0].status, 'ambiguous');
    assert.equal(second.ambiguousMatches[0].matched?.name.includes('الـ...'), true);
    assert.equal(second.ambiguousMatches[0].matched?.name.includes('الله'), false);
  });
});

describe('Task 6.2 — date & dispatch regression checks', () => {
  it('returns the same date for a 1-day trip', () => {
    const calc = calculateInclusiveReturnDate('2026-12-29', 1);
    assert.equal(calc.departure.dateFormatted, '29/12/2026');
    assert.equal(calc.returnDate.dateFormatted, '29/12/2026');
    assert.equal(calc.sameDayReturn, true);
    assert.equal(calc.verifiedInclusiveDays, 1);
  });

  it('computes multi-day inclusive return date accurately', () => {
    const calc = calculateInclusiveReturnDate('2026-12-29', 4);
    assert.equal(calc.departure.dateFormatted, '29/12/2026');
    assert.equal(calc.returnDate.dateFormatted, '01/01/2027');
    assert.equal(calc.verifiedInclusiveDays, 4);
  });

  it('sets hasInvalidDate for invalid calendar dates', () => {
    const report = resolveBaghdadDates('بتاريخ 31/02/2026', REF_DATE);
    assert.equal(report.hasInvalidDate, true);
  });
});

describe('Task 6.3 — verifyAssistantOutput catches missing staff names', () => {
  it('fails when a confirmed staff name present in input is missing from output', () => {
    const staffReport = resolveStaffMentions('إيفاد مرتضى عبد الأمير', STAFF_FIXTURE);
    const result = verifyAssistantOutput({
      intent: 'write',
      userRequest: 'إيفاد مرتضى عبد الأمير إلى النجف لمدة يوم واحد',
      body: 'يرجى التفضل بالموافقة على الإيفاد إلى محافظة النجف الأشرف لمدة يوم واحد.',
      staffReport,
      dispatch: null,
      qtype: 'إيفاد',
    });
    assert.equal(result.passed, false);
    assert.equal(result.issues.length > 0, true);
  });
});

describe('Task 6.4 — sanitizeMemoryForPrompt', () => {
  it('drops rules >= 300 chars and strips ASCII control characters', () => {
    const over300 = 'أ'.repeat(301);
    const exact300 = 'ب'.repeat(300);
    const validWithCtrl = 'قاعدة\u0000 رسمية\u0007 معتمدة\u001F للتجربة';

    const sanitized = sanitizeMemoryForPrompt({
      rules: [
        { id: 'r1', time: '2026-12-28T00:00:00Z', cat: '*', text: over300, status: 'active' },
        { id: 'r2', time: '2026-12-28T00:00:00Z', cat: '*', text: exact300, status: 'active' },
        { id: 'r3', time: '2026-12-28T00:00:00Z', cat: 'إيفاد\u0008', text: validWithCtrl, status: 'active' },
      ],
      corrections: [
        {
          id: 'c1',
          time: '2026-12-28T00:00:00Z',
          cat: 'عام',
          type: 'عام',
          request: 'طلب\u0000',
          wrong: 'خطأ\u000B',
          right: 'نص مصحح\u000C بدون تحكم',
          note: 'ملاحظة\u007F',
        },
      ],
    });

    assert.equal(sanitized.rules.length, 1);
    assert.equal(sanitized.rules[0].id, 'r3');
    assert.equal(sanitized.rules[0].cat, 'إيفاد');
    assert.equal(sanitized.rules[0].text, 'قاعدة رسمية معتمدة للتجربة');
    assert.equal(sanitized.corrections[0].right, 'نص مصحح بدون تحكم');
    assert.equal(sanitized.corrections[0].request, 'طلب');
    assert.equal(sanitized.corrections[0].wrong, 'خطأ');
    assert.equal(sanitized.corrections[0].note, 'ملاحظة');
  });
});

describe('Task 6.5 — detectFileKind rejects unsupported formats in Arabic', () => {
  it('rejects .doc with an Arabic message', () => {
    const res = detectFileKind('letter.doc', Buffer.from('legacy'));
    assert.equal('error' in res, true);
    if ('error' in res) {
      assert.match(res.error, /[\u0600-\u06FF]/);
      assert.match(res.error, /\.doc/);
    }
  });

  it('rejects unknown extensions (.exe, .txt) with Arabic messages', () => {
    for (const file of ['payload.exe', 'notes.txt', 'archive.zip']) {
      const res = detectFileKind(file, Buffer.from('abc'));
      assert.equal('error' in res, true);
      if ('error' in res) {
        assert.match(res.error, /[\u0600-\u06FF]/);
      }
    }
  });
});

describe('Task 5b — outgoingExtractor temp dir cleanup on error', () => {
  it('removes sadeed-outgoing-* temp dir in finally even when OCR fails', async () => {
    const listOutgoingDirs = () =>
      fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('sadeed-outgoing-'));

    const before = new Set(listOutgoingDirs());
    // Valid PNG magic header followed by truncated/corrupt bytes forces failure after temp dir creation
    const corruptPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff,
    ]);

    try {
      await assert.rejects(() =>
        extractAndAnalyzeOutgoingDocument('broken.png', corruptPng),
      );
    } finally {
      await terminateOfflineOcrWorker();
    }

    const after = listOutgoingDirs().filter((name) => !before.has(name));
    assert.deepEqual(after, []);
  });
});

describe('Task 5d — login rate limiting (per-username and per-IP)', () => {
  it('locks out a username globally after 10 failures across distinct IPs', () => {
    clearRateLimitsForTesting();
    const targetUser = 'global-lock-user';

    for (let i = 1; i <= 10; i++) {
      const fakeReq = { ip: `10.0.0.${i}`, socket: { remoteAddress: `10.0.0.${i}` } } as unknown as Request;
      const before = checkLoginRateLimit(fakeReq, targetUser);
      assert.equal(before.allowed, true, `attempt ${i} should still be allowed before recording failure`);
      recordLoginFailure(fakeReq, targetUser);
    }

    const brandNewIpReq = { ip: '203.0.113.99', socket: { remoteAddress: '203.0.113.99' } } as unknown as Request;
    const blocked = checkLoginRateLimit(brandNewIpReq, targetUser);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSec > 0, true);
    clearRateLimitsForTesting();
  });

  it('triggers HTTP 429 on loginRateLimiter after 10 requests from the same IP', async () => {
    const testApp = express();
    testApp.post('/login', loginRateLimiter, (_req, res) => {
      res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    });

    const server = testApp.listen(0, '127.0.0.1');
    try {
      await new Promise<void>((resolve) => server.once('listening', resolve));
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const url = `http://127.0.0.1:${addr.port}/login`;

      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        const res = await fetch(url, { method: 'POST' });
        statuses.push(res.status);
      }

      assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
      assert.equal(statuses[10], 429);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Task 6.6 — SQLite isolation, idempotent migration, and 14-copy backup pruning', () => {
  it('keeps user letters after session revocation, migrates JSON idempotently, and retains exactly 14 backups', () => {
    const tempDir = path.join(
      process.cwd(),
      'data',
      `qa_test_${crypto.randomBytes(6).toString('hex')}`,
    );
    const backupDir = path.join(tempDir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });

    const dbPath = path.join(tempDir, 'app.sqlite');
    const legacyUsersPath = path.join(tempDir, 'users.json');
    const legacyLettersPath = path.join(tempDir, 'generated-letters.json');

    const userRecord = {
      id: 'u_test_alpha',
      username: 'alpha_user',
      role: 'standard',
      permissions: ['letters:read', 'letters:create'],
      disabled: false,
      salt: '0011223344556677',
      passwordHash: 'deadbeef'.repeat(16),
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const letterRecord = {
      id: 'LET_TEST_001',
      templateId: 'TPL_1',
      templateName: 'كتاب اختبار',
      title: 'اختبار',
      body: 'نص اختبار رسمي',
      values: {},
      ownerId: userRecord.id,
      createdBy: userRecord.id,
      visibility: 'private',
      sharedWith: [],
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    fs.writeFileSync(legacyUsersPath, JSON.stringify([userRecord]), 'utf-8');
    fs.writeFileSync(legacyLettersPath, JSON.stringify([letterRecord]), 'utf-8');

    // Seed 16 old daily backups
    for (let day = 1; day <= 16; day++) {
      const name = `app-2025-01-${String(day).padStart(2, '0')}.sqlite`;
      fs.writeFileSync(path.join(backupDir, name), 'dummy', 'utf-8');
    }

    const baseEnv = {
      ...process.env,
      SQLITE_DB_PATH: dbPath,
      SQLITE_BACKUP_DIR: backupDir,
      USERS_STORE_PATH: legacyUsersPath,
      GENERATED_LETTERS_STORE_PATH: legacyLettersPath,
      AUTH_SETTINGS_PATH: path.join(tempDir, 'auth-settings.json'),
      BOOK_TEMPLATES_STORE_PATH: path.join(tempDir, 'book-templates.json'),
      VEHICLES_STORE_PATH: path.join(tempDir, 'vehicles.json'),
      REFERENCE_STAFF_STORE_PATH: path.join(tempDir, 'reference-staff.json'),
      USER_SPACES_DIR: path.join(tempDir, 'user-spaces'),
    };

    const runInSubprocess = (code: string): string =>
      execFileSync(
        process.execPath,
        ['--import', 'tsx', '-e', code],
        { cwd: process.cwd(), env: baseEnv, encoding: 'utf-8' },
      ).trim();

    try {
      // Run 1: initial JSON -> SQLite migration, create session, revoke sessions, verify letters remain, run backup
      const out1 = runInSubprocess(`
        (async () => {
          const { getDb, closeDb } = await import('./server/db.ts');
          const { loadUsers, createSession, revokeUserSessions } = await import('./server/auth.ts');
          const { loadGeneratedLetters } = await import('./server/templatesStore.ts');
          const { runDailySqliteBackup } = await import('./server/dbBackup.ts');

          getDb();
          const users = loadUsers();
          const token = createSession(users[0]);
          revokeUserSessions(users[0].id);
          const lettersAfterRevoke = loadGeneratedLetters();
          const activeSessions = getDb().prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE revoked_at IS NULL').get().cnt;
          const backupRes = await runDailySqliteBackup({ force: true });
          closeDb();
          console.log(JSON.stringify({
            hasToken: token.length > 10,
            usersCount: users.length,
            lettersCount: lettersAfterRevoke.length,
            activeSessions,
            backupCreated: backupRes.created,
            prunedCount: backupRes.pruned.length,
          }));
        })();
      `);
      const res1 = JSON.parse(out1.split('\n').filter(Boolean).pop()!);
      assert.equal(res1.hasToken, true);
      assert.equal(res1.usersCount, 1);
      assert.equal(res1.lettersCount, 1);
      assert.equal(res1.activeSessions, 0);
      assert.equal(res1.backupCreated, true);
      assert.equal(res1.prunedCount, 3); // 16 seeded + 1 new = 17 -> prune 3 -> 14 kept

      const backupsOnDisk = fs
        .readdirSync(backupDir)
        .filter((f) => /^app-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f));
      assert.equal(backupsOnDisk.length, 14);

      // Run 2: place identical legacy JSON files again to verify idempotency (no duplicates)
      fs.writeFileSync(legacyUsersPath, JSON.stringify([userRecord]), 'utf-8');
      fs.writeFileSync(legacyLettersPath, JSON.stringify([letterRecord]), 'utf-8');

      const out2 = runInSubprocess(`
        const { getDb, closeDb } = await import('./server/db.ts');
        getDb();
        const usersCount = getDb().prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
        const lettersCount = getDb().prepare('SELECT COUNT(*) AS cnt FROM generated_letters').get().cnt;
        closeDb();
        console.log(JSON.stringify({ usersCount, lettersCount }));
      `);
      const res2 = JSON.parse(out2.split('\n').filter(Boolean).pop()!);
      assert.equal(res2.usersCount, 1);
      assert.equal(res2.lettersCount, 1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
