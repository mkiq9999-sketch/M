import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { DEFAULT_VEHICLES } from '../src/data/defaultVehicles.ts';
import { EXAMPLES, PATTERNS } from '../src/data/knowledgeBase.ts';
import {
  analyzeConversationThread,
  classifyInternalTask,
  extractDestinationProvince,
  retrieveTemplatesForRequest,
  warmKnowledgeBaseIndex,
} from '../src/lib/assistantEngine.ts';
import { getCachedBaseIndex, memoryBlocks } from '../src/lib/retrieval.ts';
import type { MemoryStore } from '../src/types.ts';
import {
  buildGenerationUserPrompt,
  buildVehiclePromptBlock,
  shouldInjectVehiclesForTask,
} from '../server/prompts/index.ts';
import { resolveBaghdadDates } from '../src/lib/baghdadTime.ts';

const EMPTY_MEMORY: MemoryStore = { rules: [], corrections: [] };

describe('Phase 2 — Cached RAG Index, Iraqi Dialect, Memory Ranking & Vehicle Isolation', () => {
  it('preserves all 829 knowledge examples and all 22 default vehicles intact', () => {
    assert.equal(EXAMPLES.length, 829);
    assert.equal(DEFAULT_VEHICLES.length, 22);
  });

  it('caches the base knowledge index across calls and runs warm retrieval under 5ms on average', () => {
    const first = warmKnowledgeBaseIndex(EXAMPLES);
    const second = getCachedBaseIndex(EXAMPLES);
    assert.strictEqual(first, second);
    assert.equal(first.docs.length, 829);

    // Warm JIT once
    retrieveTemplatesForRequest('سويلي كتاب إيفاد لفلان للنجف باجر.', 'write', EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);

    const queries = [
      'سويلي كتاب إيفاد لفلان للنجف باجر.',
      'نريد ندز السائق ويا فلان لبابل يومين.',
      'أريد كتاب إجازة.',
      'حسن صياغة هذا الكتاب.',
    ];
    const timings: number[] = [];
    for (let i = 0; i < 40; i++) {
      const q = queries[i % queries.length];
      const cls = classifyInternalTask(q, [], false);
      const t0 = performance.now();
      retrieveTemplatesForRequest(q, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      timings.push(performance.now() - t0);
    }
    const avgMs = timings.reduce((a, b) => a + b, 0) / timings.length;
    assert.ok(avgMs < 5, `Expected warm average latency < 5ms, got ${avgMs.toFixed(3)}ms`);
  });

  it('handles all 6 mandatory Phase 2 prompts accurately (classification, RAG precision, & vehicle isolation)', () => {
    const emptyStaff = {
      matches: [],
      confirmedMatches: [],
      ambiguousMatches: [],
      duplicateMatches: [],
      promptBlock: '',
    };

    // 1. Formal dispatch with Iraqi time/preposition phrasing ("للنجف باجر")
    {
      const prompt = 'سويلي كتاب إيفاد لفلان للنجف باجر.';
      const cls = classifyInternalTask(prompt, [], false);
      assert.equal(cls.internalTask, 'write');
      assert.equal(cls.mappedIntent, 'write');
      assert.equal(extractDestinationProvince(prompt), 'النجف');

      const ret = retrieveTemplatesForRequest(prompt, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      assert.equal(ret.qcat, 'الإيفادات');
      assert.equal(ret.qtype, 'إيفاد');
      assert.ok(ret.picked.slice(0, 3).every((p) => p.item.type === 'إيفاد'));

      const ctx = {
        intent: cls.mappedIntent,
        internalTask: cls.internalTask,
        qcat: ret.effCat ?? ret.qcat,
        qtype: ret.qtype,
        userRequest: prompt,
        vehicles: DEFAULT_VEHICLES,
      };
      assert.equal(shouldInjectVehiclesForTask(ctx), true);
      const vBlock = buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt, ctx);
      assert.ok(vBlock.includes('دليل عجلات القسم المعتمدة'));
    }

    // 2. Colloquial Iraqi dispatch without literal "إيفاد" ("نريد ندز السائق ويا فلان لبابل يومين.")
    {
      const prompt = 'نريد ندز السائق ويا فلان لبابل يومين.';
      const cls = classifyInternalTask(prompt, [], false);
      assert.equal(cls.internalTask, 'write');
      assert.equal(cls.mappedIntent, 'write');
      assert.equal(cls.detectedCategory, 'الإيفادات');
      assert.equal(cls.detectedType, 'إيفاد');
      assert.equal(extractDestinationProvince(prompt), 'بابل');

      const ret = retrieveTemplatesForRequest(prompt, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      assert.equal(ret.qcat, 'الإيفادات');
      assert.equal(ret.qtype, 'إيفاد');
      assert.ok(ret.picked.length >= 3);
      assert.ok(ret.picked.slice(0, 3).every((p) => p.item.type === 'إيفاد' && p.item.cat === 'الإيفادات'));

      const ctx = {
        intent: cls.mappedIntent,
        internalTask: cls.internalTask,
        qcat: ret.effCat ?? ret.qcat,
        qtype: ret.qtype,
        userRequest: prompt,
        vehicles: DEFAULT_VEHICLES,
      };
      assert.equal(shouldInjectVehiclesForTask(ctx), true);
      const vBlock = buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt, ctx);
      assert.ok(vBlock.includes('دليل عجلات القسم المعتمدة'));
    }

    // 3. Pure fix ("صححلي هذا النص فقط.") — zero templates, zero vehicles
    {
      const prompt = 'صححلي هذا النص فقط.';
      const cls = classifyInternalTask(prompt, [], false);
      assert.equal(cls.internalTask, 'fix');
      assert.equal(cls.mappedIntent, 'fix');

      const ret = retrieveTemplatesForRequest(prompt, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      assert.equal(ret.picked.length, 0);
      assert.equal(ret.examplesPromptBlock, '');

      const ctx = {
        intent: cls.mappedIntent,
        internalTask: cls.internalTask,
        qcat: ret.effCat ?? ret.qcat,
        qtype: ret.qtype,
        userRequest: prompt,
        vehicles: DEFAULT_VEHICLES,
      };
      assert.equal(shouldInjectVehiclesForTask(ctx), false);
      assert.equal(buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt, ctx), '');
      assert.equal(buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt), '');
    }

    // 4. Generic refine ("حسن صياغة هذا الكتاب.") — clean صياغة templates (no meta-chat noise), zero vehicles
    {
      const prompt = 'حسن صياغة هذا الكتاب.';
      const cls = classifyInternalTask(prompt, [], false);
      assert.equal(cls.internalTask, 'refine');
      assert.equal(cls.mappedIntent, 'refine');

      const ret = retrieveTemplatesForRequest(prompt, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      assert.ok(ret.picked.length >= 3);
      assert.ok(ret.picked.slice(0, 3).every((p) => p.item.type === 'صياغة'));

      const ctx = {
        intent: cls.mappedIntent,
        internalTask: cls.internalTask,
        qcat: ret.effCat ?? ret.qcat,
        qtype: ret.qtype,
        userRequest: prompt,
        vehicles: DEFAULT_VEHICLES,
      };
      assert.equal(shouldInjectVehiclesForTask(ctx), false);
      assert.equal(buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt, ctx), '');
    }

    // 5. Administrative QA in Iraqi dialect ("شنو المقصود بهذا الإجراء الإداري؟") — zero templates, zero vehicles
    {
      const prompt = 'شنو المقصود بهذا الإجراء الإداري؟';
      const cls = classifyInternalTask(prompt, [], false);
      assert.equal(cls.internalTask, 'administrative_qa');
      assert.equal(cls.mappedIntent, 'question');

      const ret = retrieveTemplatesForRequest(prompt, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      assert.equal(ret.picked.length, 0);

      const ctx = {
        intent: cls.mappedIntent,
        internalTask: cls.internalTask,
        qcat: ret.effCat ?? ret.qcat,
        qtype: ret.qtype,
        userRequest: prompt,
        vehicles: DEFAULT_VEHICLES,
      };
      assert.equal(shouldInjectVehiclesForTask(ctx), false);
      assert.equal(buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt, ctx), '');
    }

    // 6. Leave letter ("أريد كتاب إجازة.") — leave templates, ZERO vehicles in final user prompt
    {
      const prompt = 'أريد كتاب إجازة.';
      const cls = classifyInternalTask(prompt, [], false);
      assert.equal(cls.internalTask, 'write');
      assert.equal(cls.mappedIntent, 'write');

      const ret = retrieveTemplatesForRequest(prompt, cls.mappedIntent, EXAMPLES, PATTERNS, EMPTY_MEMORY, 6);
      assert.equal(ret.qcat, 'الإجازات');
      assert.equal(ret.qtype, 'إجازة');
      assert.ok(ret.picked.slice(0, 3).every((p) => p.item.cat === 'الإجازات' && p.item.type === 'إجازة'));

      const ctx = {
        intent: cls.mappedIntent,
        internalTask: cls.internalTask,
        qcat: ret.effCat ?? ret.qcat,
        qtype: ret.qtype,
        userRequest: prompt,
        vehicles: DEFAULT_VEHICLES,
      };
      assert.equal(shouldInjectVehiclesForTask(ctx), false);

      const userPrompt = buildGenerationUserPrompt({
        internalTask: cls.internalTask,
        intent: cls.mappedIntent,
        isGeneral: false,
        dateReport: resolveBaghdadDates(prompt, new Date('2026-12-29T08:00:00Z')),
        staffReport: emptyStaff,
        vehiclePromptBlock: buildVehiclePromptBlock(DEFAULT_VEHICLES, prompt, ctx),
        positionPromptBlock: '',
        retrieval: ret,
        previousLetter: '',
        history: [],
        threadAnalysis: analyzeConversationThread(prompt, [], ''),
        userRequest: prompt,
      });
      assert.equal(userPrompt.includes('دليل عجلات القسم'), false);
    }
  });

  it('ranks rules and corrections by relevance, category/type match, active status, and recency', () => {
    const richMemory: MemoryStore = {
      rules: [
        {
          id: 'r-disabled',
          cat: 'الإيفادات',
          text: 'قاعدة معطلة يجب عدم حقنها أبداً',
          time: '2026-12-28T10:00:00.000Z',
          status: 'disabled',
        },
        {
          id: 'r-leave',
          cat: 'الإجازات',
          text: 'قاعدة خاصة بالإجازات الاعتيادية فقط',
          time: '2026-12-28T12:00:00.000Z',
          status: 'active',
        },
        {
          id: 'r-global-old',
          cat: '*',
          text: 'قاعدة عامة قديمة للجميع',
          time: '2026-01-01T10:00:00.000Z',
          status: 'active',
        },
        {
          id: 'r-dispatch-old',
          cat: 'الإيفادات',
          text: 'قاعدة إيفاد أقدم',
          time: '2026-02-01T10:00:00.000Z',
          status: 'active',
        },
        {
          id: 'r-dispatch-new',
          cat: 'الإيفادات',
          text: 'قاعدة إيفاد للنجف والسائق حديثة جداً',
          time: '2026-12-28T09:00:00.000Z',
          status: 'active',
        },
      ],
      corrections: [
        {
          id: 'c-leave',
          cat: 'الإجازات',
          type: 'إجازة',
          request: 'أريد كتاب إجازة مرضية',
          wrong: 'خطأ قديم',
          right: 'صحيح إجازة',
          note: '',
          time: '2026-12-27T10:00:00.000Z',
        },
        {
          id: 'c-disp-old',
          cat: 'الإيفادات',
          type: 'إيفاد',
          request: 'إيفاد إلى كربلاء',
          wrong: 'ابتداءً من',
          right: 'في يوم كذا',
          note: '',
          time: '2026-01-01T10:00:00.000Z',
        },
        {
          id: 'c-disp-new',
          cat: 'الإيفادات',
          type: 'إيفاد',
          request: 'إيفاد السائق للنجف غداً',
          wrong: 'خطأ إيفاد للنجف',
          right: 'صحيح إيفاد للنجف والسائق',
          note: 'تثبيت صيغة النجف والسائق',
          time: '2026-12-28T11:00:00.000Z',
        },
      ],
    };

    const block = memoryBlocks(
      richMemory,
      'الإيفادات',
      'إيفاد',
      'سويلي كتاب إيفاد للسائق للنجف باجر',
      'write',
    );

    assert.equal(block.includes('قاعدة معطلة'), false);
    assert.equal(block.includes('قاعدة خاصة بالإجازات'), false);
    assert.equal(block.includes('صحيح إجازة'), false);

    const idxNewDispRule = block.indexOf('قاعدة إيفاد للنجف والسائق حديثة جداً');
    const idxOldDispRule = block.indexOf('قاعدة إيفاد أقدم');
    const idxGlobalRule = block.indexOf('قاعدة عامة قديمة للجميع');
    assert.ok(idxNewDispRule !== -1 && idxOldDispRule !== -1 && idxGlobalRule !== -1);
    assert.ok(idxNewDispRule < idxOldDispRule, 'Newer matching rule should rank before older rule');
    assert.ok(idxOldDispRule < idxGlobalRule, 'Category rule should rank before wildcard rule');

    const idxNewCor = block.indexOf('صحيح إيفاد للنجف والسائق');
    const idxOldCor = block.indexOf('في يوم كذا');
    assert.ok(idxNewCor !== -1 && idxOldCor !== -1);
    assert.ok(idxNewCor < idxOldCor, 'More relevant/recent dispatch correction should rank first');
  });
});
