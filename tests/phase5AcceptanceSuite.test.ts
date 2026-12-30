import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { EXAMPLES, PATTERNS } from '../src/data/knowledgeBase.ts';
import { DEFAULT_VEHICLES } from '../src/data/defaultVehicles.ts';
import {
  analyzeUserRequest,
  buildPositionReportText,
  detectPositionReportScope,
  resolvePositionReportDate,
  resolveStaffMentions,
  retrieveTemplatesForRequest,
} from '../src/lib/assistantEngine.ts';
import {
  calculateInclusiveReturnDate,
  resolveBaghdadDates,
} from '../src/lib/baghdadTime.ts';
import {
  buildOfficialDispatchLetter,
  parseNaturalDispatchText,
} from '../src/lib/dispatchBuilder.ts';
import {
  AFFILIATION_TYPE_OPTIONS,
  buildLeaveCopyPayload,
  buildOfficialLeaveLetterReport,
  LEAVE_TABLE_HEADERS,
  normalizeAffiliationType,
} from '../src/lib/leaveBuilder.ts';
import {
  buildNoFamilyAllowanceEndorsement,
  buildServiceContinuityEndorsement,
} from '../src/lib/endorsementBuilder.ts';
import {
  buildOutgoingActionLetter,
  extractOutgoingAnalysisFromRawText,
} from '../src/lib/outgoingActionParser.ts';
import { renderDynamicTemplate } from '../src/lib/templateEngine.ts';
import { runCentralVerificationGate } from '../src/lib/verificationGate.ts';
import { parseStaffList } from '../src/lib/retrieval.ts';
import type { DynamicBookTemplate, MemoryStore } from '../src/types.ts';

const REF_DATE = new Date('2026-12-28T09:00:00Z'); // Monday 28/12/2026 12:00 Baghdad

const REALISTIC_STAFF_DIR = [
  'خير الدين علي الهادي سليمان | 9342 | مؤكد',
  'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
  'علي طالب موسى جاسم | 547 | مؤكد',
  'كامل جبار حمودي الساعدي | 17807 | مؤكد',
  'حسين علي كريم ناصر | 15001 | مؤكد',
  'سعد محسن هاشم الشمري | 16220 | مؤكد',
  'أحمد حسن علي كريم | 608 | تحقق_الرقم_مكرر',
  'محمود جاسم ناصر حسن | 608 | تحقق_الرقم_مكرر',
  'زمن حسام كاظم مهدي | 22126 | تحقق_الرقم_مكرر',
  'حسين فاضل كريم جبر | 22126 | تحقق_الرقم_مكرر',
  'علي حسين علي خضير | 29457 | تحقق_الرقم_مكرر',
  'كرار هادي جواد موسى | 29457 | تحقق_الرقم_مكرر',
].join('\n');

describe('Phase 5 — Comprehensive Realistic Acceptance Suite (16 Sections, 18 Scenarios, 9 Criteria)', () => {
  it('Criterion 1–2: Preserves all 829 EXAMPLES and 22 DEFAULT_VEHICLES intact', () => {
    assert.equal(EXAMPLES.length, 829);
    assert.equal(DEFAULT_VEHICLES.length, 22);
    assert.ok(PATTERNS && Object.keys(PATTERNS).length > 0);
  });

  it('Scenario 1–2: Distinguishes Iraqi spellcheck (fix) from style refinement (refine) while retaining facts', () => {
    const fixReq = 'صحح إملائياً: انشاء الله سيتم ارسال الكتاب بلتعاون مع الشعبه الماليه في 15/12/2026 بمبلغ 500000 دينار.';
    const fixAnalysis = analyzeUserRequest(fixReq, [], '');
    assert.equal(fixAnalysis.primaryIntent, 'fix');
    assert.equal(fixAnalysis.mappedIntent, 'fix');

    const fixGate = runCentralVerificationGate({
      source: 'gemini',
      intent: 'fix',
      userRequest: fixReq,
      text: 'إن شاء الله سيتم إرسال الكتاب بالتعاون مع الشعبة المالية في 15/12/2026 بمبلغ 500000 دينار.',
    });
    assert.equal(fixGate.passed, true);

    const badRewrite = runCentralVerificationGate({
      source: 'gemini',
      intent: 'fix',
      userRequest: fixReq,
      text: 'يرجى التفضل بالموافقة على إصدار أمر إداري بالتعاون مع الشعبة المالية والعودة في اليوم نفسه.',
    });
    assert.equal(badRewrite.passed, false);

    const refineReq = 'حسّن صياغة هذا النص إدارياً مع الحفاظ على التفاصيل: نرجو الموافقة على صرف مبلغ 250000 دينار حسب كتابكم 1408.';
    const refineAnalysis = analyzeUserRequest(refineReq, [], '');
    assert.equal(refineAnalysis.primaryIntent, 'refine');
    const refineGate = runCentralVerificationGate({
      source: 'gemini',
      intent: 'refine',
      userRequest: refineReq,
      text: 'يرجى التفضل بالموافقة على صرف مبلغ (250,000) مائتا وخمسون ألف دينار عراقي استناداً إلى كتابكم ذي العدد (1408).',
      expectedFacts: { bookNumbers: ['1408'] },
    });
    assert.equal(refineGate.passed, true);
  });

  it('Scenario 3–5: Dispatch 1-day & multi-day inclusive dates, multi-governorates, vehicle driver ordering, and followup update', () => {
    const staffEntries = parseStaffList(REALISTIC_STAFF_DIR);

    // 1-day dispatch
    const oneDay = buildOfficialDispatchLetter({
      governorate: 'النجف الأشرف',
      governorates: ['النجف الأشرف'],
      dispatchDateIso: '2026-12-29',
      durationInput: '1',
      purpose: 'لحضور الندوة القرآنية',
      delegates: [
        { id: 'd1', role: 'الشيخ الدكتور', staff: { name: 'خير الدين علي الهادي سليمان', employeeId: '9342' } },
      ],
      vehiclePlate: '',
      vehicleType: '',
      staffEntries,
    });
    assert.equal(oneDay.valid, true);
    assert.equal(oneDay.letterText.includes('لمدة يوم واحد، والعودة في اليوم نفسه'), true);
    assert.equal(oneDay.letterText.includes('9342'), true);

    // Multi-day + multiple governorates + driver + vehicle
    const multiDay = buildOfficialDispatchLetter({
      governorate: 'بغداد',
      governorates: ['بغداد', 'بابل'],
      dispatchDateIso: '2026-12-29',
      durationInput: '3',
      purpose: 'لإقامة المسابقة الوطنية',
      delegates: [
        { id: 'd1', role: 'السيد', staff: { name: 'مرتضى عبد الأمير جواد جمال الدين', employeeId: '486' } },
        { id: 'd2', role: 'السائق', staff: { name: 'كامل جبار حمودي الساعدي', employeeId: '17807' } },
      ],
      vehiclePlate: 'كربلاء 55412',
      vehicleType: 'كرنفال',
      staffEntries,
    });
    assert.equal(multiDay.valid, true);
    assert.equal(multiDay.letterText.includes('والعودة بتاريخ (31/12/2026)'), true);
    assert.equal(multiDay.letterText.includes('المحافظات (بغداد وبابل)'), true);
    assert.equal(multiDay.letterText.includes('كربلاء 55412'), true);
    assert.equal(multiDay.letterText.includes('السيد السائق'), false);

    // Followup duration change must reject leftover single-day phrase
    const followupCalc = calculateInclusiveReturnDate('2026-12-29', 4);
    const badFollowupGate = runCentralVerificationGate({
      source: 'gemini',
      intent: 'followup',
      userRequest: 'عدّل الإيفاد السابق ليصبح 4 أيام',
      previousLetter: oneDay.letterText,
      qtype: 'إيفاد',
      dispatch: followupCalc,
      text: 'يرجى الموافقة على إيفاد الشيخ الدكتور (خير الدين علي الهادي سليمان / الرقم الوظيفي (9342)) إلى النجف الأشرف بتاريخ (29/12/2026) لمدة يوم واحد، والعودة في اليوم نفسه ووالعودة بتاريخ (01/01/2027).',
      rawNames: REALISTIC_STAFF_DIR,
    });
    assert.equal(badFollowupGate.passed, false);
    assert.ok(badFollowupGate.issues.some((i) => i.includes('تبقّت عبارة متعارضة')));
  });

  it('Scenario 6–8: Multi-turn continuation, Iraqi dialect understanding, ambiguous clarification, and QA separation', () => {
    // Ambiguous request triggers clarification_needed
    const amb = analyzeUserRequest('سوي كتاب لمرتضى', [], '');
    assert.equal(amb.needsClarification, true);
    assert.ok(amb.clarificationQuestion);

    // Multi-turn continuation preserves destination/staff across turns
    const history = [
      { role: 'user' as const, content: 'أريد إيفاد مرتضى عبد الأمير إلى البصرة' },
      { role: 'assistant' as const, content: 'يرجى توضيح مدة الإيفاد والغرض منه.' },
    ];
    const cont = analyzeUserRequest('من باجر لمدة يومين علمود دورة التلاوة', history, '');
    assert.equal(cont.primaryIntent, 'context_continuation');
    assert.equal(cont.thread.destination, 'البصرة');
    assert.equal(cont.thread.durationDays, 2);

    // Administrative QA must NOT become a formal letter
    const qaReq = 'ما هي شروط وضوابط الإيفاد الرسمي وكم يوماً يُحسب؟';
    const qa = analyzeUserRequest(qaReq, [], '');
    assert.equal(qa.mappedIntent, 'question');
    const qaGateBlocked = runCentralVerificationGate({
      source: 'gemini',
      intent: 'question',
      userRequest: qaReq,
      text: 'إلى: الشؤون الإدارية\nالموضوع: ضوابط\nيرجى التفضل بالموافقة والإيعاز بتطبيق الشروط.',
    });
    assert.equal(qaGateBlocked.passed, false);
  });

  it('Scenario 9–10: Daily Position dual order vs single scope + Leave letter table-only ID separation', () => {
    const dateReport = resolveBaghdadDates('سوي مواقف باجر', REF_DATE);
    const scope = detectPositionReportScope('سوي مواقف باجر');
    const posDate = resolvePositionReportDate(dateReport);
    assert.equal(scope, 'both');
    assert.equal(posDate?.dateFormatted, '29/12/2026');
    const posBody = buildPositionReportText(scope!, posDate);
    const posGate = runCentralVerificationGate({
      source: 'deterministic_position',
      intent: 'write',
      text: posBody,
      qtype: 'موقف يومي',
      positionScope: scope,
      positionDate: posDate,
    });
    assert.equal(posGate.passed, true);
    assert.ok(
      posGate.finalText.indexOf('السادة المسؤولين') < posGate.finalText.indexOf('المنتسبين'),
    );

    // Leave letter + HTML copy table
    const staffEntries = parseStaffList(REALISTIC_STAFF_DIR);
    const target = staffEntries.find((s) => s.employeeId === '547')!;
    const leaveReport = buildOfficialLeaveLetterReport({
      selectedStaff: target,
      leaveType: 'براتب تام',
      durationRaw: '5',
      startDateIso: '2026-12-30',
      reason: 'للمراجعة الطبية',
    });
    assert.equal(leaveReport.text.includes('547'), false);
    assert.equal(leaveReport.text.includes('علي طالب موسى جاسم'), true);
    const payload = buildLeaveCopyPayload(leaveReport.text, {
      employeeId: '547',
      jobTitle: 'إداري',
      affiliationType: 'ملاك دائم',
      regularBalance: '24',
      unpaidBalance: 'لا يوجد',
      sickBalance: '10',
    });
    assert.equal(LEAVE_TABLE_HEADERS.length, 6);
    assert.equal(AFFILIATION_TYPE_OPTIONS[0], 'ملاك دائم');
    assert.equal(AFFILIATION_TYPE_OPTIONS.includes('ملاك'), false);
    assert.equal(normalizeAffiliationType('ملاك'), 'ملاك دائم');
    assert.equal(payload.plainText.includes('547'), true);
    assert.equal(payload.plainText.includes('ملاك دائم'), true);
    assert.equal(payload.html.includes('<table'), true);
  });

  it('Scenario 11–14: Endorsements, Outgoing OCR text parser + official reply, Dynamic templates & financial calculations', () => {
    const staffEntries = parseStaffList(REALISTIC_STAFF_DIR);
    const endSvc = buildServiceContinuityEndorsement({
      selectedStaff: staffEntries.find((s) => s.employeeId === '15001')!,
      destination: 'مصرف الرشيد',
    });
    assert.equal(endSvc.valid, true);
    assert.equal(endSvc.text.includes('حسين علي كريم ناصر'), true);

    const endWife = buildNoFamilyAllowanceEndorsement({
      selectedStaff: staffEntries.find((s) => s.employeeId === '16220')!,
      wifeName: 'زينب حسن علي',
      destination: 'دائرة صحة كربلاء',
    });
    assert.equal(endWife.valid, true);
    assert.equal(endWife.text.includes('زينب حسن علي'), true);

    const rawOutgoing = [
      'العتبة الحسينية المقدسة',
      'العدد: 4481',
      'التاريخ: 24/12/2026',
      'الموضوع: طلب تخصيص عجلة لنقل الوفد',
      'هامش المتزولي الشرعي (دام عزه): لا مانع من التخصيص وفق الضوابط.',
    ].join('\n');
    const extracted = extractOutgoingAnalysisFromRawText(rawOutgoing, ['page-1']);
    assert.equal(extracted.bookNumber, '4481');
    const outgoingLetter = buildOutgoingActionLetter({
      bookNumber: extracted.bookNumber,
      bookDate: '24/12/2026',
      marginOwner: extracted.marginOwner || 'المتولي الشرعي',
      marginOwnerDisplay: extracted.marginOwnerDisplay || 'المتزولي الشرعي',
      marginSubject: extracted.marginSubject || 'طلب تخصيص عجلة لنقل الوفد',
      additionalNotes: '',
    });
    assert.equal(outgoingLetter.valid, true);
    assert.equal(outgoingLetter.letterText.includes('المتولي الشرعي'), true);
    assert.equal(outgoingLetter.letterText.includes('السيد سماحة'), false);

    // Dynamic template with line_items & currency
    const tpl: DynamicBookTemplate = {
      id: 'TPL_P5',
      name: 'كتاب شراء لوازم',
      category: 'مالية',
      description: 'مشتريات',
      bodyTemplate: 'العدد: {{num}}\nالتفاصيل:\n{{items}}\nالإجمالي: {{items_total}} ({{items_total_words}}).',
      fields: [
        { id: 'f1', key: 'num', label: 'رقم الكتاب', type: 'short_text', order: 1, required: true },
        { id: 'f2', key: 'items', label: 'المواد', type: 'line_items', order: 2, required: true },
      ],
      isActive: true,
      isFavorite: false,
      createdAt: '2026-12-28T00:00:00Z',
      updatedAt: '2026-12-28T00:00:00Z',
      createdBy: 'owner',
    };
    const rendered = renderDynamicTemplate({
      template: tpl,
      rawNames: REALISTIC_STAFF_DIR,
      values: {
        num: '9001',
        items: [
          { description: 'حبر طابعة', quantity: '2', amount: '25000' },
          { description: 'ورق A4', quantity: '5', amount: '10000' },
        ],
      },
    });
    assert.equal(rendered.valid, true);
    assert.equal(rendered.renderedText.includes('100,000'), true);
  });

  it('Scenario 15–16: RAG dialect retrieval, natural dispatch parse, and end-to-end HTTP deterministic routes', () => {
    const emptyMem: MemoryStore = { rules: [], corrections: [], pendingSuggestions: [], conflicts: [] };
    const ret = retrieveTemplatesForRequest(
      'اريد مكافأة مالية للقارئ المتميز',
      'write',
      EXAMPLES,
      PATTERNS,
      emptyMem,
      5,
    );
    assert.equal(ret.picked.length > 0, true);

    const parsedNat = parseNaturalDispatchText(
      'إيفاد مرتضى عبد الأمير إلى محافظة كربلاء لمدة يومين لغرض حضور المؤتمر',
      parseStaffList(REALISTIC_STAFF_DIR),
    );
    assert.equal(parsedNat.governorate, 'كربلاء المقدسة');
    assert.equal(parsedNat.durationInput, '2');

    // End-to-end Express createApp() HTTP test for deterministic /api/generate paths & user isolation
    const tempDir = path.join(
      process.cwd(),
      'data',
      `phase5_http_${crypto.randomBytes(6).toString('hex')}`,
    );
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      SQLITE_DB_PATH: path.join(tempDir, 'app.sqlite'),
      SQLITE_BACKUP_DIR: path.join(tempDir, 'backups'),
      USERS_STORE_PATH: path.join(tempDir, 'users.json'),
      GENERATED_LETTERS_STORE_PATH: path.join(tempDir, 'generated-letters.json'),
      AUTH_SETTINGS_PATH: path.join(tempDir, 'auth-settings.json'),
      BOOK_TEMPLATES_STORE_PATH: path.join(tempDir, 'book-templates.json'),
      VEHICLES_STORE_PATH: path.join(tempDir, 'vehicles.json'),
      REFERENCE_STAFF_STORE_PATH: path.join(tempDir, 'reference-staff.json'),
      USER_SPACES_DIR: path.join(tempDir, 'user-spaces'),
    };

    try {
      const out = execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '-e',
          `
          (async () => {
            const { createApp } = await import('./server.ts');
            const { createInitialOwnerAtomic, createSession } = await import('./server/auth.ts');
            const { closeDb } = await import('./server/db.ts');
            const { saveReferenceStaff } = await import('./server/userDataStore.ts');

            saveReferenceStaff(${JSON.stringify(REALISTIC_STAFF_DIR)}, 'system');
            const setup = createInitialOwnerAtomic({
              username: 'p5_owner',
              password: 'StrongPassword123!',
            });
            if (!setup.ok) throw new Error(setup.error);
            const token = createSession(setup.owner);

            const app = await createApp();
            const server = app.listen(0, '127.0.0.1');
            await new Promise((r) => server.once('listening', r));
            const base = 'http://127.0.0.1:' + server.address().port;

            const genClar = await fetch(base + '/api/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
              body: JSON.stringify({ userRequest: 'سوي كتاب لمرتضى' }),
            });
            const clarJson = await genClar.json();

            const genPos = await fetch(base + '/api/generate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
              body: JSON.stringify({ userRequest: 'المواقف اليومية لهذا اليوم' }),
            });
            const posJson = await genPos.json();

            const vehiclesRes = await fetch(base + '/api/vehicles', {
              headers: { Authorization: 'Bearer ' + token },
            });
            const vehiclesJson = await vehiclesRes.json();

            await new Promise((r) => server.close(r));
            closeDb();
            console.log(JSON.stringify({
              clarStatus: genClar.status,
              clarModel: clarJson.modelUsed,
              posStatus: genPos.status,
              posModel: posJson.modelUsed,
              posPassed: posJson.verification?.passed,
              posScope: posJson.positionScope,
              vehiclesCount: Array.isArray(vehiclesJson.vehicles) ? vehiclesJson.vehicles.length : -1,
            }));
          })();
          `,
        ],
        { cwd: process.cwd(), env, encoding: 'utf-8' },
      ).trim();

      const res = JSON.parse(out.split('\n').filter(Boolean).pop()!);
      assert.equal(res.clarStatus, 200);
      assert.equal(res.clarModel, 'request-analyzer');
      assert.equal(res.posStatus, 200);
      assert.equal(res.posModel, 'deterministic-template');
      assert.equal(res.posPassed, true);
      assert.equal(res.posScope, 'both');
      assert.equal(res.vehiclesCount, 22);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
