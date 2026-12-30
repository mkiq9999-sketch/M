import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeUserRequest } from '../src/lib/assistantEngine.ts';
import { runCentralVerificationGate } from '../src/lib/verificationGate.ts';
import { buildGenerationSystemPrompt } from '../server/prompts/index.ts';
import { finalizeGeneratedResponse } from '../server/services/generateHelpers.ts';
import { resolveBaghdadDates } from '../src/lib/baghdadTime.ts';

describe('Item 11 — General Non-Administrative Questions Classification & Verification Gate Bypass', () => {
  it('classifies non-administrative general questions and requests as general_chat without misrouting into administrative_qa, fix, or clarification', () => {
    const generalPrompts = [
      'ما الفرق بين الذكاء الاصطناعي وتعلم الآلة؟',
      'ما معنى التضخم الاقتصادي؟',
      'ما المقصود بالحوسبة السحابية؟',
      'شنو يعني الذكاء الاصطناعي التوليدي؟',
      'ما عاصمة اليابان',
      'ما هي فوائد السفر؟',
      'لخص فوائد الطاقة الشمسية في حياتنا اليومية',
      'اكتب نبذة عن تاريخ مكتبة الإسكندرية',
      'تحدث عن تاريخ مدينة بغداد العريقة باختصار',
      'اشرح لي قانون أوم في الفيزياء',
      'كيف يعمل المحرك الكهربائي',
      'ترجم عبارة Good morning إلى العربية',
      'كيف أكتب إيميلاً رسمياً باللغة الإنجليزية؟',
    ];

    for (const prompt of generalPrompts) {
      const res = analyzeUserRequest(prompt, [], '');
      assert.equal(
        res.primaryIntent,
        'general_chat',
        `Expected general_chat for "${prompt}", got "${res.primaryIntent}" (domain="${res.domain}")`,
      );
      assert.equal(res.mappedIntent, 'question');
      assert.equal(res.domain, 'محادثة عامة');
      assert.equal(res.needsClarification, false);
      assert.equal(res.classification.isGeneralQuestion, true);
    }
  });

  it('keeps genuine administrative Q&A, cliché lookups, letters, fixes, and ambiguous admin prompts strictly administrative', () => {
    const cases: Array<[string, string]> = [
      ['شنو المقصود بهذا الإجراء الإداري؟', 'administrative_qa'],
      ['ما الفرق بين الإجازة الاعتيادية والزمنية وما ضوابطها؟', 'administrative_qa'],
      ['ما هي شروط وضوابط الإيفاد الرسمي وكم يوماً يُحسب؟', 'administrative_qa'],
      ['شنو كليشة المباشرة الرسمية؟', 'cliche_search'],
      ['أريد كتاب شراء مواد للمكتبة.', 'write'],
      ['صححلي هذا النص فقط.', 'fix'],
      ['اكتب كتاب رسمي', 'clarification_needed'],
      ['ممكن مساعدة', 'clarification_needed'],
    ];

    for (const [prompt, expectedIntent] of cases) {
      const res = analyzeUserRequest(prompt, [], '');
      assert.equal(
        res.primaryIntent,
        expectedIntent,
        `Expected ${expectedIntent} for "${prompt}", got ${res.primaryIntent}`,
      );
    }
  });

  it('bypasses administrative verificationGate cleanly for general_chat while preserving strict checks for administrative tasks', () => {
    const rawGeneralText =
      'الموضوع: الذكاء الاصطناعي\nيُقدّر السوق العالمي بنحو 500000 دينار في النموذج الأولي.\nإلى: قسم البحث العلمي\nابتداءً من العام القادم سيتوسع الاستخدام.';

    const bypassedGate = runCentralVerificationGate({
      source: 'gemini',
      intent: 'question',
      internalTask: 'general_chat',
      bypassGeneralVerification: true,
      userRequest: 'اشرح لي تطور الذكاء الاصطناعي؟',
      text: rawGeneralText,
    });

    assert.equal(bypassedGate.passed, true);
    assert.equal(bypassedGate.status, 'passed');
    assert.equal(bypassedGate.bypassed, true);
    assert.equal(bypassedGate.repaired, false);
    assert.equal(bypassedGate.reverified, false);
    assert.deepEqual(bypassedGate.issues, []);
    assert.deepEqual(bypassedGate.warnings, []);
    assert.equal(bypassedGate.finalText, rawGeneralText);

    // Administrative Q&A (without bypass) still rejects leaked official letter headers
    const adminQaGate = runCentralVerificationGate({
      source: 'gemini',
      intent: 'question',
      internalTask: 'administrative_qa',
      userRequest: 'ما هي ضوابط الإيفاد الرسمي؟',
      text: 'إلى: الشؤون الإدارية\nالموضوع: ضوابط\nيرجى التفضل بالموافقة والإيعاز.',
    });
    assert.equal(adminQaGate.passed, false);
    assert.notEqual(adminQaGate.bypassed, true);
  });

  it('omits administrative DATE_RULES from general_chat system prompt and returns unmutated response from finalizeGeneratedResponse without retry calls', async () => {
    const userRequest = 'ما الفرق بين التضخم والانكماش الاقتصادي؟';
    const analysis = analyzeUserRequest(userRequest, [], '');
    assert.equal(analysis.primaryIntent, 'general_chat');

    const systemPrompt = buildGenerationSystemPrompt({
      taskClassification: analysis.classification,
      isGeneral: true,
      previousLetter: '',
      threadAnalysis: analysis.thread,
      positionScope: null,
      requestAnalysis: analysis,
    });
    assert.equal(systemPrompt.includes('المهمة المحددة لهذا الطلب: محادثة حوارية عامة'), true);
    assert.equal(systemPrompt.includes('توقيت بغداد'), false);

    let aiRetryCalled = false;
    const mockAi = {
      interactions: {
        create: async () => {
          aiRetryCalled = true;
          throw new Error('Retry should never be called for general_chat');
        },
      },
    } as unknown as Parameters<typeof finalizeGeneratedResponse>[0]['ai'];

    const sampleModelAnswer =
      '[إجابة عامة]: التضخم يعني ارتفاعاً مستمراً في المستوى العام للأسعار (مثلاً من 100000 دينار إلى 150000 دينار)، بينما الانكماش هو انخفاض عام في الأسعار.\nالموضوع: مقارنة اقتصادية مبسطة.';
    const dateReport = resolveBaghdadDates(userRequest, new Date('2026-12-29T09:00:00Z'));

    const { responsePayload, canCache } = await finalizeGeneratedResponse({
      ai: mockAi,
      rawReply: sampleModelAnswer,
      modelUsed: 'gemini-helium',
      degraded: false,
      intent: analysis.mappedIntent,
      internalTask: analysis.primaryIntent,
      isGeneral: true,
      userRequest,
      effectiveRequest: userRequest,
      previousLetter: '',
      rawNames: '',
      staffReport: {
        matches: [],
        confirmedMatches: [],
        ambiguousMatches: [],
        duplicateMatches: [],
        promptBlock: '',
      },
      vehiclePromptBlock: '',
      positionPromptBlock: '',
      positionScope: null,
      positionDate: null,
      dateReport,
      retrieval: {
        intent: analysis.mappedIntent,
        qcat: null,
        effCat: 'محادثة عامة',
        qtype: 'استفسار عام',
        picked: [],
        patternPhrases: [],
        patternCount: 0,
        examplesPromptBlock: '',
        memoryPromptBlock: '',
      },
      requestAnalysis: analysis,
      requestAnalysisSummary: {
        primaryIntent: analysis.primaryIntent,
        operationType: analysis.operationType,
        domain: analysis.domain,
        detectedType: analysis.detectedType,
        missingFields: analysis.missingFields,
        needsClarification: analysis.needsClarification,
        isFollowupOnPrevious: analysis.isFollowupOnPrevious,
        multiGoal: analysis.multiGoal,
      },
      learningReplacements: [],
      system: systemPrompt,
      desiredThinking: 'minimal',
      requestId: 'test-general-bypass',
      deadlineAt: Date.now() + 30_000,
      isAborted: () => false,
      parentSignal: new AbortController().signal,
      timings: {
        startedAt: Date.now() - 50,
        analysisMs: 1,
        retrievalMs: 0,
        staffMs: 0,
        vehicleMs: 0,
        localMs: 0,
        llmMs: 45,
      },
    });

    assert.equal(aiRetryCalled, false);
    assert.equal(canCache, true);
    assert.equal(responsePayload.isGeneralQuestion, true);
    assert.equal(responsePayload.detectedCategory, 'محادثة عامة');
    assert.equal(responsePayload.verification.passed, true);
    assert.equal(responsePayload.verification.bypassed, true);
    assert.equal(responsePayload.verification.retried, false);
    assert.equal(responsePayload.verification.repaired, false);
    assert.deepEqual(responsePayload.verification.issues, []);
    assert.deepEqual(responsePayload.verification.warnings, []);
    // Confirm digits/currency words & headings were NOT mutated by Arabic administrative proofreader
    assert.equal(responsePayload.reply.includes('100000 دينار'), true);
    assert.equal(responsePayload.reply.includes('مائة ألف'), false);
    assert.equal(responsePayload.reply.includes('الموضوع: مقارنة اقتصادية مبسطة.'), true);
  });
});
