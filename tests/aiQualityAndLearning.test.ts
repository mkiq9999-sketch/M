import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { proofreadArabicOutput } from '../src/lib/arabicProofreader.ts';
import { buildIndex } from '../src/lib/retrieval.ts';
import { EXAMPLES } from '../src/data/knowledgeBase.ts';
import { tryLocalFastPath } from '../src/lib/localFastPath.ts';
import { evaluateOutputQuality } from '../src/lib/qualityEvaluator.ts';
import {
  classifyUserEdit,
  testCandidateRule,
} from '../src/lib/learningEngine.ts';
import type { VehicleRecord } from '../src/types.ts';

// Isolated temporary SQLite database for learning store verification (never touches live data/app.sqlite)
const tmpDbName = `.sadeed-learning-test-${Date.now()}.sqlite`;
const tmpDbPath = path.resolve(process.cwd(), 'data', tmpDbName);
process.env.SQLITE_DB_PATH = tmpDbName;

async function runTests() {
  const { closeDb } = await import('../server/db.ts');
  const learning = await import('../server/learningStore.ts');

  const sampleStaff = `1- علي طالب موسى جاسم 547\n2- مرتضى عبد الأمير جواد جمال الدين 486`;
  const sampleVehicles: VehicleRecord[] = [
    {
      id: 'v1',
      plateNumber: '70929',
      vehicleType: 'ستاركس',
      notes: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'v2',
      plateNumber: '24196',
      vehicleType: 'كوستر تويوتا',
      notes: '',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  let passed = 0;
  function test(name: string, fn: () => void) {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  }

  try {
    console.log('=== 15-CASE IRAQI QUALITY, SPEED & CONTINUOUS LEARNING SUITE ===');
    const proofTimings: number[] = [];

    // 1. Consecutive duplicate words + intentional emphasis guard
    test('Case 1: duplicate words removed while intentional emphasis preserved', () => {
      const t0 = performance.now();
      const r1 = proofreadArabicOutput('يرجى يرجى التفضل بالموافقة على على صرف المبلغ المبلغ المطلوب.', { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.equal(r1.text, 'يرجى التفضل بالموافقة على صرف المبلغ المطلوب.');
      assert.ok(r1.errorTypes.includes('deduplication'));

      const r2 = proofreadArabicOutput('نشكر جهودكم جداً جداً في إنجاز العمل.', { mode: 'free_text' });
      assert.ok(r2.text.includes('جداً جداً'), `Expected intentional emphasis preserved, got: ${r2.text}`);
    });

    // 2. Duplicate 2-6 word phrase
    test('Case 2: duplicate multi-word phrase removed', () => {
      const t0 = performance.now();
      const r = proofreadArabicOutput('نرجو التفضل بالموافقة نرجو التفضل بالموافقة على تجهيز القسم بالمستلزمات.', { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.equal(r.text, 'نرجو التفضل بالموافقة على تجهيز القسم بالمستلزمات.');
    });

    // 3. Duplicate full sentence
    test('Case 3: duplicate full sentence removed', () => {
      const t0 = performance.now();
      const r = proofreadArabicOutput('يرجى متابعة الموضوع وإعلامنا. يرجى متابعة الموضوع وإعلامنا.', { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.equal(r.text, 'يرجى متابعة الموضوع وإعلامنا.');
    });

    // 4. Multi-error spelling, phonetic dad/dha, and grammar agreement
    test('Case 4: multi-typo and phonetic dad/dha errors corrected', () => {
      const t0 = performance.now();
      const r = proofreadArabicOutput('يرجى تائيد مباشرت الموضف مع ملاحضة الظوابط واصدار امر الاداري.', { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.equal(r.text, 'يرجى تأييد مباشرة الموظف مع ملاحظة الضوابط وإصدار الأمر الإداري.');
    });

    // 5. Iraqi phonetic dictation errors
    test('Case 5: Iraqi phonetic dictation errors corrected', () => {
      const t0 = performance.now();
      const r = proofreadArabicOutput('نرجو صيانه المكيف وتجهيس القرطاسيه مع بيان اسعارها حسب الصرفيات.', { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.equal(r.text, 'نرجو صيانة المكيف وتجهيز القرطاسية مع بيان أسعارها حسب الصرفيات.');
    });

    // 6. Long messy official admin text
    test('Case 6: long messy official text fully cleaned without losing facts', () => {
      const input =
        'السيد رئيس قسم دار القران الكريم المحترم تحيه طيبه وبعد يرجى يرجى الموافقه على تكليف المنتسب باعمال المتابعه و اعداد التقرير الشهري التقرير الشهري ورفعه الينا بالسرعه الممكنه مع التقدير.';
      const t0 = performance.now();
      const r = proofreadArabicOutput(input, { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.ok(r.text.includes('القرآن الكريم'));
      assert.ok(r.text.includes('تحية طيبة'));
      assert.ok(!r.text.includes('يرجى يرجى'));
      assert.ok(r.text.includes('الموافقة'));
      assert.ok(r.text.includes('بأعمال المتابعة'));
      assert.ok(r.text.includes('وإعداد التقرير الشهري ورفعه'));
      assert.ok(!r.text.includes('التقرير الشهري التقرير الشهري'));
      assert.ok(r.text.includes('إلينا بالسرعة الممكنة'));
    });

    // 7. Already-clean text returned unchanged via fast path
    test('Case 7: clean text returned unchanged on local-fix-clean fast path', () => {
      const clean =
        'يرجى التفضل بالموافقة على منح المنتسب إجازة اعتيادية لمدة يومين اعتباراً من يوم الأحد الموافق 15/3/2026.';
      const t0 = performance.now();
      const fp = tryLocalFastPath({
        userRequest: clean,
        internalTask: 'fix',
        mappedIntent: 'fix',
        rawNames: sampleStaff,
        vehicles: sampleVehicles,
      });
      const ms = performance.now() - t0;
      assert.ok(fp && fp.route === 'local-fix-clean', `Expected local-fix-clean, got ${fp?.route}`);
      assert.equal(fp.reply, clean);
      assert.ok(ms < 50, `Expected fast path < 50ms, got ${ms.toFixed(2)}ms`);
    });

    // 8. Fix-only never adds letter boilerplate headers
    test('Case 8: fix-only quality evaluation catches unwanted headers', () => {
      const badEval = evaluateOutputQuality({
        intent: 'fix',
        originalInput: 'يرجى متابعة الموضوع وإعلامنا.',
        outputText: 'إلى / مدير القسم\nالموضوع / متابعة\nيرجى متابعة الموضوع وإعلامنا.',
      });
      assert.equal(badEval.passed, false);
      assert.ok(badEval.criticalIssues.length > 0);
    });

    // 9. Fact preservation (book number, date, amount, employee name, ID)
    test('Case 9: critical facts preserved verbatim & currency formatted', () => {
      const input = 'إشارة إلى كتابكم ذي العدد 1234/د في 2026/02/10، تقرر صرف مبلغ (500,000) دينار للمنتسب علي حسين كاظم (12345).';
      const t0 = performance.now();
      const r = proofreadArabicOutput(input, { mode: 'free_text' });
      proofTimings.push(performance.now() - t0);
      assert.ok(r.text.includes('1234/د'));
      assert.ok(r.text.includes('2026/02/10'));
      assert.ok(r.text.includes('500,000'));
      assert.ok(r.text.includes('خمسمائة ألف دينار'));
      assert.ok(r.text.includes('علي حسين كاظم'));
      assert.ok(r.text.includes('12345'));

      const qEval = evaluateOutputQuality({ intent: 'fix', originalInput: input, outputText: r.text });
      assert.equal(qEval.dimensions.factFidelity, 100);
      assert.equal(qEval.passed, true);
    });

    // 10. Fast-path cliché FAQ
    test('Case 10: local cliché FAQ answers instantly', () => {
      const t0 = performance.now();
      const fp = tryLocalFastPath({
        userRequest: 'شنو كليشة المباشرة الرسمية؟',
        internalTask: 'cliche_search',
        mappedIntent: 'question',
        rawNames: sampleStaff,
        vehicles: sampleVehicles,
      });
      const ms = performance.now() - t0;
      assert.ok(fp && fp.route === 'local-cliche-qa');
      assert.ok(fp.reply.includes('باشر السيد'));
      assert.ok(ms < 20);
    });

    // 11. Fast-path staff directory lookup
    test('Case 11: local staff lookup resolves employee ID instantly', () => {
      const fp = tryLocalFastPath({
        userRequest: 'شنو الرقم الوظيفي للمنتسب علي طالب موسى؟',
        internalTask: 'administrative_qa',
        mappedIntent: 'question',
        rawNames: sampleStaff,
        vehicles: sampleVehicles,
      });
      assert.ok(fp && fp.route === 'local-staff-lookup');
      assert.ok(fp.reply.includes('547'));
    });

    // 12. Fast-path vehicle lookup
    test('Case 12: local vehicle lookup resolves plate type instantly', () => {
      const fp = tryLocalFastPath({
        userRequest: 'شنو نوع العجلة رقم 70929؟',
        internalTask: 'administrative_qa',
        mappedIntent: 'question',
        rawNames: sampleStaff,
        vehicles: sampleVehicles,
      });
      assert.ok(fp && fp.route === 'local-vehicle-lookup');
      assert.ok(fp.reply.includes('ستاركس'));
    });

    // 13. Retrieval overlay speedup (was 417ms before!)
    const q = 'إيفاد منتسب بسيارة القسم إلى محافظة النجف';
    const memWith1 = {
      corrections: [{ id: 'c1', cat: 'الإيفادات', type: 'إيفاد', request: 'إيفاد بسيارة إلى كربلاء', wrong: 'موضف', right: 'موظف', note: '', time: new Date().toISOString() }],
      rules: [],
      pendingSuggestions: [],
      conflicts: [],
    };
    buildIndex(EXAMPLES, memWith1).search(q, 5); // warm base once
    let r1Sum = 0;
    for (let i = 0; i < 5; i++) {
      const tx = performance.now();
      const res = buildIndex(EXAMPLES, memWith1).search(q, 5);
      r1Sum += performance.now() - tx;
      assert.ok(res.picked.length > 0);
    }
    const r1Avg = r1Sum / 5;
    test('Case 13: retrieval with user corrections uses overlay (< 25ms vs 417ms baseline)', () => {
      assert.ok(r1Avg < 25, `Expected retrieval overlay < 25ms, got ${r1Avg.toFixed(2)}ms`);
    });

    // 14. Real Continuous Learning cycle: 2 consistent edits -> auto-promoted -> improves unseen input!
    test('Case 14: continuous learning promotes recurring safe rule and improves unseen sentence', () => {
      // Edit #1 -> stays PENDING (must NOT generalize from 1 edit!)
      const first = learning.recordLearningCase({
        ownerId: 'u1',
        taskType: 'fix',
        originalText: 'يرجى جلب المستمسكات المطلوبة.',
        suggestedText: 'يرجى جلب المستمسكات المطلوبة.',
        approvedText: 'يرجى جلب الوثائق الرسمية المطلوبة.',
      });
      assert.ok(first.proposedRules.length >= 1);
      assert.equal(first.proposedRules[0].status, 'pending');

      const ctxAfter1 = learning.getActiveLearningContextForUser('u1');
      assert.equal(ctxAfter1.replacements.length, 0, 'Single edit must NOT auto-activate a rule');

      // Edit #2 (consistent evidence) -> passes safety gate -> promotes to ACTIVE
      const second = learning.recordLearningCase({
        ownerId: 'u1',
        taskType: 'fix',
        originalText: 'نرجو تسليم المستمسكات إلى الشعبة.',
        suggestedText: 'نرجو تسليم المستمسكات إلى الشعبة.',
        approvedText: 'نرجو تسليم الوثائق الرسمية إلى الشعبة.',
      });
      assert.equal(second.proposedRules[0].evidenceCount, 2);
      assert.equal(second.proposedRules[0].status, 'active');

      // Now test on a BRAND-NEW unseen sentence
      const ctxAfter2 = learning.getActiveLearningContextForUser('u1');
      assert.ok(ctxAfter2.replacements.length >= 1);
      const unseen = proofreadArabicOutput('تقديم المستمسكات الخاصة بالدورة يوم الأحد.', {
        mode: 'free_text',
        learnedReplacements: ctxAfter2.replacements,
      });
      assert.ok(
        unseen.text.includes('الوثائق الرسمية'),
        `Expected unseen sentence to use learned rule, got: ${unseen.text}`,
      );
      assert.ok(unseen.appliedLearnedRuleIds.length >= 1);
      learning.incrementLearnedRuleUsage(unseen.appliedLearnedRuleIds);
      const overview = learning.listLearningOverview('u1', false);
      assert.equal(overview.stats.totalApplications, 1);
    });

    // 15. Non-overgeneralization, owner isolation & backup/restore
    test('Case 15: protects names/numbers, blocks unsafe rules, isolates users, and restores backups', () => {
      // Number/date edit classified as name_or_number and never generalized
      const numClass = classifyUserEdit({
        originalText: 'تاريخ الكتاب 2026/01/05.',
        suggestedText: 'تاريخ الكتاب 2026/01/05.',
        approvedText: 'تاريخ الكتاب 2026/01/09.',
      });
      assert.equal(numClass.editType, 'name_or_number');
      assert.equal(numClass.generalizable, false);

      // Unsafe rule modifying a common word / official entity rejected by safety gate
      const unsafe = testCandidateRule({ sourcePattern: 'في', targetReplacement: 'بـ' });
      assert.equal(unsafe.passed, false);
      const entityUnsafe = testCandidateRule({ sourcePattern: 'العتبة الحسينية المقدسة', targetReplacement: 'العتبة' });
      assert.equal(entityUnsafe.passed, false);

      // Personal rule for u1 MUST NOT leak to u2
      const u2Ctx = learning.getActiveLearningContextForUser('u2');
      assert.equal(u2Ctx.replacements.length, 0);

      // Standard user CANNOT promote a rule to global scope (403)
      const u1Rules = learning.listLearningOverview('u1', false).rules;
      const blocked = learning.updateLearnedRuleStatus({
        actorId: 'u1',
        actorName: 'std-user',
        isOwner: false,
        ruleId: u1Rules[0].id,
        status: 'active',
        scope: 'global',
      });
      assert.equal(blocked.statusCode, 403);

      // Owner CAN promote to global -> now u2 receives it!
      const promoted = learning.updateLearnedRuleStatus({
        actorId: 'owner1',
        actorName: 'owner',
        isOwner: true,
        ruleId: u1Rules[0].id,
        status: 'active',
        scope: 'global',
      });
      assert.equal(promoted.rule?.scope, 'global');
      assert.ok(learning.getActiveLearningContextForUser('u2').replacements.length >= 1);

      // Export & restore round-trip
      const backup = learning.exportLearningBackup('u1', false);
      assert.ok(backup.cases.length >= 2);
      const restored = learning.restoreLearningBackup('u3', false, backup);
      assert.equal(restored.ok, true);
      assert.equal(restored.restoredCases, backup.cases.length);
    });

    const avgProofMs = proofTimings.reduce((a, b) => a + b, 0) / proofTimings.length;
    console.log(`\n=== AFTER METRICS ===`);
    console.log(`Passed: ${passed}/15`);
    console.log(`AVG proofread ms: ${avgProofMs.toFixed(2)}`);
    console.log(`AVG retrieval(1 corr overlay) ms: ${r1Avg.toFixed(2)} (baseline was 417.44 ms)`);
  } finally {
    closeDb();
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        const f = tmpDbPath + suffix;
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
