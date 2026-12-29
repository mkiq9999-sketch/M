import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DEFAULT_VEHICLES } from '../src/data/defaultVehicles.ts';
import { EXAMPLES } from '../src/data/knowledgeBase.ts';
import {
  analyzeUserRequest,
  buildUnifiedTaskInstructions,
  classifyInternalTask,
  detectRequestCategory,
  detectRequestType,
  type AdministrativeDomain,
  type ConversationHistoryMessage,
} from '../src/lib/assistantEngine.ts';
import {
  buildGenerationSystemPrompt,
  shouldInjectVehiclesForTask,
} from '../server/prompts/index.ts';
import { parseModelResponse } from '../server/services/generation.ts';

const SAMPLE_PREVIOUS_LETTER =
  'إشارة إلى كتابكم ذي العدد (125) في (10/12/2026)، نرجو التفضل بالموافقة على إيفاد السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486)) إلى محافظة النجف الأشرف لمدة يومين.\n\nالفقرة الثانية: يتحمل الموفد أعباء التنسيق مع الفرع المعني وإنجاز المهام المكلف بها.';

describe('Phase 3 — Request Understanding, Iraqi Dialect, Domains, Multi-Goal & Clarification Gate', () => {
  it('preserves Phase 1 & 2 assets intact (829 examples, 22 vehicles)', () => {
    assert.equal(EXAMPLES.length, 829);
    assert.equal(DEFAULT_VEHICLES.length, 22);
  });

  it('analyzes all 16 mandatory Phase 3 prompts accurately', () => {
    // 1. "صححلي هذا النص فقط."
    {
      const res = analyzeUserRequest('صححلي هذا النص فقط.', [], '');
      assert.equal(res.primaryIntent, 'fix');
      assert.equal(res.mappedIntent, 'fix');
      assert.equal(res.needsClarification, false);
    }

    // 2. "حسن صياغة هذا الكتاب."
    {
      const bare = analyzeUserRequest('حسن صياغة هذا الكتاب.', [], '');
      assert.equal(bare.primaryIntent, 'refine');
      assert.equal(bare.mappedIntent, 'refine');
      assert.equal(bare.needsClarification, true);
      assert.ok(bare.clarificationQuestion);

      const withPrev = analyzeUserRequest('حسن صياغة هذا الكتاب.', [], SAMPLE_PREVIOUS_LETTER);
      assert.equal(withPrev.primaryIntent, 'refine');
      assert.equal(withPrev.needsClarification, false);
    }

    // 3. "سويلي كتاب إيفاد لفلان للنجف باجر."
    {
      const res = analyzeUserRequest('سويلي كتاب إيفاد لفلان للنجف باجر.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.mappedIntent, 'write');
      assert.equal(res.domain, 'الإيفادات');
      assert.equal(res.detectedType, 'إيفاد');
      assert.equal(res.extractedFacts.destination, 'النجف');
      assert.equal(res.extractedFacts.hasConcreteDate, true);
      assert.equal(res.needsClarification, false);
    }

    // 4. "نريد ندز السائق ويا فلان لبابل يومين."
    {
      const res = analyzeUserRequest('نريد ندز السائق ويا فلان لبابل يومين.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'الإيفادات');
      assert.equal(res.detectedType, 'إيفاد');
      assert.equal(res.extractedFacts.destination, 'بابل');
      assert.equal(res.extractedFacts.durationDays, 2);
      assert.equal(res.multiGoal.isMultiGoal, true);
      assert.equal(res.needsClarification, false);
    }

    // 5. "أريد كتاب مكافأة لهذا المنتسب."
    {
      const res = analyzeUserRequest('أريد كتاب مكافأة لهذا المنتسب.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'المكافآت');
      assert.equal(res.detectedType, 'مكافأة');
      assert.ok(res.missingFields.includes('المبلغ المالي'));
      assert.ok(res.missingFields.includes('اسم المنتسب'));
    }

    // 6. "خلي المباشرة بتاريخ محدد." (must block & ask clarifying date)
    {
      const res = analyzeUserRequest('خلي المباشرة بتاريخ محدد.', [], '');
      assert.equal(res.domain, 'المباشرات والانفكاكات');
      assert.equal(res.detectedType, 'مباشرة');
      assert.equal(res.needsClarification, true);
      assert.ok(res.clarificationQuestion && res.clarificationQuestion.includes('التاريخ'));

      const withPrev = analyzeUserRequest('خلي المباشرة بتاريخ محدد.', [], SAMPLE_PREVIOUS_LETTER);
      assert.equal(withPrev.needsClarification, true);
    }

    // 7. "أريد كتاب انفكاك."
    {
      const res = analyzeUserRequest('أريد كتاب انفكاك.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'المباشرات والانفكاكات');
      assert.equal(res.detectedType, 'انفكاك');
      assert.ok(res.missingFields.includes('التاريخ المحدد'));
    }

    // 8. "سويلي كتاب صرف من السلفة المستديمة."
    {
      const res = analyzeUserRequest('سويلي كتاب صرف من السلفة المستديمة.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'الصرف والسلف المستديمة');
      assert.equal(res.detectedType, 'صرف');
      assert.ok(res.missingFields.includes('المبلغ المالي'));
    }

    // 9. "عدل التاريخ وخلي باقي الكتاب مثل ما هو."
    {
      const bare = analyzeUserRequest('عدل التاريخ وخلي باقي الكتاب مثل ما هو.', [], '');
      assert.equal(bare.primaryIntent, 'followup');
      assert.equal(bare.multiGoal.isMultiGoal, true);
      assert.equal(bare.extractedFacts.preserveRest, true);
      assert.equal(bare.needsClarification, true);

      const withPrevAndDate = analyzeUserRequest(
        'عدل التاريخ إلى 15/1/2027 وخلي باقي الكتاب مثل ما هو.',
        [],
        SAMPLE_PREVIOUS_LETTER,
      );
      assert.equal(withPrevAndDate.primaryIntent, 'followup');
      assert.equal(withPrevAndDate.multiGoal.isMultiGoal, true);
      assert.equal(withPrevAndDate.needsClarification, false);
    }

    // 10. "شيل الفقرة الثانية فقط."
    {
      const bare = analyzeUserRequest('شيل الفقرة الثانية فقط.', [], '');
      assert.equal(bare.primaryIntent, 'followup');
      assert.equal(bare.extractedFacts.removedTarget, 'الفقرة الثانية');
      assert.equal(bare.needsClarification, true);

      const withPrev = analyzeUserRequest('شيل الفقرة الثانية فقط.', [], SAMPLE_PREVIOUS_LETTER);
      assert.equal(withPrev.primaryIntent, 'followup');
      assert.equal(withPrev.extractedFacts.removedTarget, 'الفقرة الثانية');
      assert.equal(withPrev.needsClarification, false);
    }

    // 11. "شنو المقصود بهذا الإجراء الإداري؟"
    {
      const res = analyzeUserRequest('شنو المقصود بهذا الإجراء الإداري؟', [], '');
      assert.equal(res.primaryIntent, 'administrative_qa');
      assert.equal(res.mappedIntent, 'question');
      assert.equal(res.domain, 'الاستفسارات الإدارية');
      assert.equal(res.needsClarification, false);
    }

    // 12. "أريد كتاب إجازة."
    {
      const res = analyzeUserRequest('أريد كتاب إجازة.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'الإجازات');
      assert.equal(res.detectedType, 'إجازة');
    }

    // 13. "صحح الكتاب وضيف الفقرة التالية."
    {
      const bare = analyzeUserRequest('صحح الكتاب وضيف الفقرة التالية.', [], '');
      assert.equal(bare.primaryIntent, 'followup');
      assert.equal(bare.multiGoal.isMultiGoal, true);
      assert.equal(bare.multiGoal.subTasks.length, 2);
      assert.equal(bare.multiGoal.subTasks[0].task, 'fix');
      assert.equal(bare.multiGoal.subTasks[1].task, 'followup');
      assert.equal(bare.needsClarification, true);

      const withPrev = analyzeUserRequest(
        'صحح الكتاب وضيف الفقرة التالية: علماً أن المذكور أنجز المهمة المكلف بها.',
        [],
        SAMPLE_PREVIOUS_LETTER,
      );
      assert.equal(withPrev.primaryIntent, 'followup');
      assert.equal(withPrev.multiGoal.isMultiGoal, true);
      assert.equal(withPrev.needsClarification, false);
      assert.ok(withPrev.extractedFacts.addedParagraph?.includes('أنجز المهمة'));
    }

    // 14. "أريد كتاب شراء مواد للمكتبة."
    {
      const res = analyzeUserRequest('أريد كتاب شراء مواد للمكتبة.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'الشراء');
      assert.equal(res.detectedType, 'شراء');
      assert.equal(res.retrievalCategory, 'شراء وتجهيز وصيانة');
    }

    // 15. "اكتب كتاب تأييد استمرارية بالخدمة."
    {
      const res = analyzeUserRequest('اكتب كتاب تأييد استمرارية بالخدمة.', [], '');
      assert.equal(res.primaryIntent, 'write');
      assert.equal(res.domain, 'تأييدات الاستمرارية بالخدمة');
      assert.equal(res.detectedType, 'تأييد');
    }

    // 16. "اكتب كتاب رسمي، دون تحديد موضوعه أو الجهة المعنية."
    {
      const res = analyzeUserRequest('اكتب كتاب رسمي، دون تحديد موضوعه أو الجهة المعنية.', [], '');
      assert.equal(res.primaryIntent, 'clarification_needed');
      assert.equal(res.mappedIntent, 'question');
      assert.equal(res.needsClarification, true);
      assert.ok(res.clarificationQuestion);
      assert.equal(shouldInjectVehiclesForTask({
        intent: res.mappedIntent,
        internalTask: res.primaryIntent,
        userRequest: 'اكتب كتاب رسمي',
        vehicles: DEFAULT_VEHICLES,
      }), false);
    }
  });

  it('handles all 15 Section 4 Iraqi colloquial phrases accurately', () => {
    assert.equal(analyzeUserRequest('سويلي كتاب', [], '').primaryIntent, 'clarification_needed');
    assert.equal(analyzeUserRequest('سويلي كتاب', [], '').needsClarification, true);

    const p2 = analyzeUserRequest('نريد ندز فلان', [], '');
    assert.equal(p2.primaryIntent, 'write');
    assert.equal(p2.domain, 'الإيفادات');
    assert.equal(p2.detectedType, 'إيفاد');

    const p3 = analyzeUserRequest('خلي الكتاب للمتولي', [], SAMPLE_PREVIOUS_LETTER);
    assert.equal(p3.primaryIntent, 'followup');
    assert.equal(p3.extractedFacts.targetEntity, 'المتولي');
    assert.equal(p3.needsClarification, false);

    const p4 = analyzeUserRequest('عدللي هذا الكتاب', [], SAMPLE_PREVIOUS_LETTER);
    assert.equal(p4.primaryIntent, 'followup');

    const p5 = analyzeUserRequest('رتبلي الموضوع', [], '');
    assert.equal(p5.primaryIntent, 'refine');
    assert.equal(p5.needsClarification, true);

    const p6 = analyzeUserRequest('شيل هاي العبارة', [], SAMPLE_PREVIOUS_LETTER);
    assert.equal(p6.primaryIntent, 'followup');
    assert.equal(p6.extractedFacts.removedTarget, 'هاي العبارة');

    const p7 = analyzeUserRequest('ضيف هاي المعلومة: بتاريخ غدٍ صباحاً.', [], SAMPLE_PREVIOUS_LETTER);
    assert.equal(p7.primaryIntent, 'followup');
    assert.ok(p7.extractedFacts.addedParagraph);

    const p8 = analyzeUserRequest('اكتبها بصيغة رسمية', [], SAMPLE_PREVIOUS_LETTER);
    assert.equal(p8.primaryIntent, 'refine');
    assert.equal(p8.needsClarification, false);

    const p9 = analyzeUserRequest('شنو المقصود بهذا الإجراء؟', [], '');
    assert.equal(p9.primaryIntent, 'administrative_qa');
    assert.equal(p9.mappedIntent, 'question');

    const p10 = analyzeUserRequest('خلي نفس الكتاب بس غير التاريخ', [], SAMPLE_PREVIOUS_LETTER);
    assert.equal(p10.primaryIntent, 'followup');
    assert.equal(p10.extractedFacts.preserveRest, true);
    assert.equal(p10.multiGoal.isMultiGoal, true);
    assert.equal(p10.needsClarification, true); // missing new concrete date!

    const p11 = analyzeUserRequest('أريد كتاب صرف من السلفة', [], '');
    assert.equal(p11.primaryIntent, 'write');
    assert.equal(p11.domain, 'الصرف والسلف المستديمة');

    const p12 = analyzeUserRequest('نريد نكافئ المنتسب', [], '');
    assert.equal(p12.primaryIntent, 'write');
    assert.equal(p12.domain, 'المكافآت');
    assert.equal(p12.detectedType, 'مكافأة');

    const p13 = analyzeUserRequest('باشر فلان يوم كذا', [], '');
    assert.equal(p13.primaryIntent, 'write');
    assert.equal(p13.domain, 'المباشرات والانفكاكات');
    assert.equal(p13.detectedType, 'مباشرة');

    const p14 = analyzeUserRequest('انفك فلان من العمل', [], '');
    assert.equal(p14.primaryIntent, 'write');
    assert.equal(p14.domain, 'المباشرات والانفكاكات');
    assert.equal(p14.detectedType, 'انفكاك');

    const p15 = analyzeUserRequest('صحح الأخطاء فقط ولا تغير الكلام', [], '');
    assert.equal(p15.primaryIntent, 'fix');
    assert.equal(p15.mappedIntent, 'fix');
  });

  it('covers all 12 administrative domains accurately', () => {
    const cases: Array<[string, AdministrativeDomain, string]> = [
      ['أريد كتاب إيفاد إلى كربلاء لمدة يومين', 'الإيفادات', 'write'],
      ['أعد الموقف اليومي للسادة المسؤولين والمنتسبين', 'المواقف اليومية', 'write'],
      ['باشر السيد مرتضى في مقر عمله بتاريخ 1/1/2027', 'المباشرات والانفكاكات', 'write'],
      ['نطلب منح المنتسب إجازة اعتيادية لمدة ثلاثة أيام', 'الإجازات', 'write'],
      ['أريد كتاب مكافأة مالية للسيد علي طالب بمبلغ 100 ألف دينار', 'المكافآت', 'write'],
      ['سويلي كتاب صرف من السلفة المستديمة بمبلغ 250 ألف دينار', 'الصرف والسلف المستديمة', 'write'],
      ['نرجو الموافقة على شراء مستلزمات ومواد قرطاسية', 'الشراء', 'write'],
      ['أصدر أمر إداري بتشكيل لجنة جرد واستلام المواد', 'تشكيل اللجان', 'write'],
      ['أريد كتاب تأييد استمرارية بالخدمة للمنتسب', 'تأييدات الاستمرارية بالخدمة', 'write'],
      ['جاوب على هذا الكتاب الوارد ذي العدد 45 في 5/12/2026', 'الكتب الصادرة والواردة', 'incoming_analysis'],
      ['نرجو استحصال موافقة المتولي الشرعي والإيعاز بإقامة المحفل', 'طلبات الموافقة والإيعاز', 'write'],
      ['ما الفرق بين الإجازة الاعتيادية والزمنية وما ضوابطها؟', 'الاستفسارات الإدارية', 'administrative_qa'],
    ];

    for (const [text, expectedDomain, expectedTask] of cases) {
      const res = analyzeUserRequest(text, [], '');
      assert.equal(res.domain, expectedDomain, `Domain mismatch for "${text}"`);
      assert.equal(res.primaryIntent, expectedTask, `Intent mismatch for "${text}"`);
    }
  });

  it('normalizes Iraqi phonetic/spelling typos and handles reordered wording equivalently', () => {
    // Typos: سويللي، ايفاذ، محافضة، سياغة، استمارية، نكافي، سيانة
    assert.equal(detectRequestCategory('سويللي كتاب ايفاذ لمحافضة بابل'), 'الإيفادات');
    assert.equal(detectRequestType('نكافي الموضف على جهوده'), 'مكافأة');
    assert.equal(detectRequestType('تاييد استمارية بالخدمة'), 'تأييد');
    assert.equal(detectRequestCategory('سيانة السبلت في القاعة'), 'شراء وتجهيز وصيانة');
    assert.equal(analyzeUserRequest('حسن سياغة هذا النص الإداري: يرجي التفضل بالموافقه.', [], '').primaryIntent, 'refine');

    // Word-order invariance
    const a = analyzeUserRequest('سويلي كتاب إيفاد لفلان للنجف باجر.', [], '');
    const b = analyzeUserRequest('للنجف باجر لفلان سويلي كتاب إيفاد.', [], '');
    assert.equal(a.primaryIntent, b.primaryIntent);
    assert.equal(a.domain, b.domain);
    assert.equal(a.detectedType, b.detectedType);
    assert.equal(a.extractedFacts.destination, b.extractedFacts.destination);

    const c = analyzeUserRequest('للمكتبة مواد شراء أريد كتاب.', [], '');
    assert.equal(c.primaryIntent, 'write');
    assert.equal(c.domain, 'الشراء');
  });

  it('blocks arbitrary unclear inputs without guessing fix/write and supports multi-turn follow-up', () => {
    for (const vague of ['كتاب', '...', 'رتبها', 'ممكن مساعدة', 'اكتب كتاب رسمي']) {
      const res = analyzeUserRequest(vague, [], '');
      assert.equal(res.primaryIntent, 'clarification_needed', `Should clarify vague prompt: ${vague}`);
      assert.equal(res.needsClarification, true);
      assert.ok(res.clarificationQuestion);
      assert.notEqual(res.mappedIntent, 'fix');
      assert.notEqual(res.mappedIntent, 'write');
    }

    // Multi-turn clarification follow-up resolution
    const history: ConversationHistoryMessage[] = [
      { role: 'user', content: 'خلي المباشرة بتاريخ محدد.' },
      { role: 'assistant', content: 'ما هو التاريخ المحدد للمباشرة (اليوم والشهر والسنة) وما اسم المنتسب المعني؟' },
    ];
    const follow = analyzeUserRequest('بتاريخ 15/1/2027 للسيد مرتضى', history, '');
    assert.equal(follow.primaryIntent, 'context_continuation');
    assert.equal(follow.mappedIntent, 'write');
    assert.equal(follow.domain, 'المباشرات والانفكاكات');
    assert.equal(follow.needsClarification, false);

    // classifyInternalTask delegates cleanly without parallel drift
    const cls = classifyInternalTask('نريد ندز السائق ويا فلان لبابل يومين.', [], false);
    const direct = analyzeUserRequest('نريد ندز السائق ويا فلان لبابل يومين.', [], '').classification;
    assert.deepEqual(cls, direct);
  });

  it('injects anti-hallucination missingFields & ordered multiGoal plan into system prompt and handles clarification parse', () => {
    const analysis = analyzeUserRequest('صحح الكتاب وضيف الفقرة التالية: علماً أن المذكور باشر في الموعد المحدد.', [], SAMPLE_PREVIOUS_LETTER);
    const sys = buildGenerationSystemPrompt({
      taskClassification: analysis.classification,
      isGeneral: false,
      previousLetter: SAMPLE_PREVIOUS_LETTER,
      threadAnalysis: analysis.thread,
      positionScope: null,
      requestAnalysis: analysis,
    });
    assert.ok(sys.includes('خطة تنفيذ المهام المتعددة'));
    assert.ok(sys.includes('تصحيح لغوي وإملائي'));
    assert.ok(sys.includes('إضافة الفقرة المطلوبة'));

    const missingAnalysis = analyzeUserRequest('أريد كتاب مكافأة لهذا المنتسب.', [], '');
    const inst = buildUnifiedTaskInstructions(missingAnalysis.classification, {
      requestAnalysis: missingAnalysis,
    });
    assert.ok(inst.includes('بيانات غير مذكورة في طلب المستخدم'));
    assert.ok(inst.includes('المبلغ المالي'));

    const parsed = parseModelResponse('يرجى تحديد نوع الكتاب المطلوب.', 'question', 'clarification_needed');
    assert.equal(parsed.isGeneralQuestion, true);
  });

  it('short-circuits ambiguous/underspecified requests deterministically in POST /api/generate without calling Gemini', () => {
    const tempDir = path.join(
      process.cwd(),
      'data',
      `phase3_e2e_${crypto.randomBytes(6).toString('hex')}`,
    );
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    try {
      const env = {
        ...process.env,
        NODE_ENV: 'test',
        SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
        OWNER_INITIAL_PASSWORD: 'P3-Test-Owner-Password!2026',
        SQLITE_DB_PATH: path.join(tempDir, 'test.sqlite'),
        SQLITE_BACKUP_DIR: path.join(tempDir, 'backups'),
        USERS_STORE_PATH: path.join(tempDir, 'users.json'),
        AUTH_SETTINGS_PATH: path.join(tempDir, 'auth-settings.json'),
        BOOK_TEMPLATES_STORE_PATH: path.join(tempDir, 'book-templates.json'),
        GENERATED_LETTERS_STORE_PATH: path.join(tempDir, 'generated-letters.json'),
        VEHICLES_STORE_PATH: path.join(tempDir, 'vehicles.json'),
        REFERENCE_STAFF_STORE_PATH: path.join(tempDir, 'reference-staff.json'),
        USER_SPACES_DIR: path.join(tempDir, 'user-spaces'),
        LEGACY_VEHICLES_JSON_PATH: path.join(tempDir, 'legacy-vehicles.json'),
        GEMINI_API_KEY: '', // intentionally empty: proves Gemini is NOT called for clarification requests!
      };

      const output = execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          `
          import assert from 'node:assert/strict';
          import { createApp } from './server.ts';
          import { closeDb, getDb } from './server/db.ts';

          (async () => {
            getDb();
            const app = createApp();
            const server = app.listen(0, '127.0.0.1');
            await new Promise((r) => server.once('listening', r));
            const addr = server.address();
            const base = 'http://127.0.0.1:' + addr.port;

            const setupRes = await fetch(base + '/api/auth/setup-owner', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ username: 'owner_p3', password: process.env.OWNER_INITIAL_PASSWORD }),
            });
            assert.equal(setupRes.status, 201);
            const { token } = await setupRes.json();
            const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };

            const prompts = [
              'اكتب كتاب رسمي، دون تحديد موضوعه أو الجهة المعنية.',
              'خلي المباشرة بتاريخ محدد.',
              'حسن صياغة هذا الكتاب.',
              'شيل الفقرة الثانية فقط.',
              'عدل التاريخ وخلي باقي الكتاب مثل ما هو.',
            ];

            for (const userRequest of prompts) {
              const res = await fetch(base + '/api/generate', {
                method: 'POST',
                headers,
                body: JSON.stringify({ userRequest, content: userRequest, history: [], previousLetter: '' }),
              });
              assert.equal(res.status, 200, 'Expected 200 deterministic clarification for: ' + userRequest);
              const data = await res.json();
              assert.equal(data.modelUsed, 'request-analyzer');
              assert.equal(data.isGeneralQuestion, true);
              assert.equal(data.intent, 'question');
              assert.equal(data.requestAnalysis?.needsClarification, true);
              assert.ok(typeof data.reply === 'string' && data.reply.length > 10);
            }

            await new Promise((r) => server.close(r));
            closeDb();
            console.log(JSON.stringify({ ok: true, checked: prompts.length }));
          })();
          `,
        ],
        { cwd: process.cwd(), env, encoding: 'utf-8' },
      ).trim();

      const parsed = JSON.parse(output.split('\n').filter(Boolean).pop()!);
      assert.equal(parsed.ok, true);
      assert.equal(parsed.checked, 5);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
