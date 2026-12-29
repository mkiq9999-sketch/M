import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyIntent,
  resolveStaffMentions,
  safeCleanLetterBody,
  verifyAssistantOutput,
} from '../src/lib/assistantEngine.ts';
import { calculateInclusiveReturnDate } from '../src/lib/baghdadTime.ts';

const SAMPLE_STAFF_DIR = [
  'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
  'خير الدين علي الهادي سليمان | 9342 | مؤكد',
  'علي طالب موسى جاسم | 547 | مؤكد',
  'حسام كاظم رحيم عباس | 712 | مؤكد',
  'طارق سلمان فاضل عبود | 888 | تحقق_الرقم_مكرر',
  'سجاد محمود عبد الله حسين | 901 | مؤكد',
  'سجاد محمود جابر كاظم | 902 | مؤكد',
].join('\n');

describe('assistantEngine — classifyIntent', () => {
  it('classifies explicit spell-check requests as fix', () => {
    assert.equal(classifyIntent('تصحيح فقط: يرجي التفضل بلموافقه', false), 'fix');
    assert.equal(classifyIntent('صححلي هذا النص الإملائي', false), 'fix');
  });

  it('classifies style refinement requests as refine', () => {
    assert.equal(classifyIntent('حسن الصياغة لهذا الكتاب الرسمي', false), 'refine');
    assert.equal(classifyIntent('أعد صياغة النص بأسلوب رسمي', false), 'refine');
  });

  it('classifies formal letter requests as write', () => {
    assert.equal(
      classifyIntent('إيفاد السيد مرتضى إلى محافظة النجف لمدة يوم واحد', false),
      'write',
    );
    assert.equal(classifyIntent('سويلي كتاب مباشرة عمل', false), 'write');
    assert.equal(classifyIntent('المواقف', false), 'write');
  });

  it('classifies greetings, general questions, and cliché searches as question', () => {
    assert.equal(classifyIntent('السلام عليكم', false), 'question');
    assert.equal(classifyIntent('ما هي شروط الإيفاد؟', false), 'question');
    assert.equal(classifyIntent('شنو كليشة المباشرة؟', false), 'question');
  });

  it('classifies targeted edits on a previous letter as followup', () => {
    assert.equal(classifyIntent('خليه يومين', true), 'followup');
    assert.equal(classifyIntent('غير التاريخ إلى باجر', true), 'followup');
  });

  it('defaults already-written administrative text to fix', () => {
    const existing =
      'يرجى التفضل بالموافقة على طلب الموظف المذكور أعلاه للتفضل بالعلم مع التقدير.';
    assert.equal(classifyIntent(existing, false), 'fix');
  });
});

describe('assistantEngine — resolveStaffMentions', () => {
  it('matches confirmed staff with default title السيد', () => {
    const report = resolveStaffMentions('إيفاد مرتضى عبد الأمير إلى كربلاء', SAMPLE_STAFF_DIR);
    assert.equal(report.confirmedMatches.length, 1);
    assert.equal(report.ambiguousMatches.length, 0);
    assert.equal(report.duplicateMatches.length, 0);
    const m = report.confirmedMatches[0];
    assert.equal(m.status, 'confirmed');
    assert.equal(m.preferredTitle, 'السيد');
    assert.equal(m.matched?.employeeId, '486');
    assert.equal(
      m.formattedInline,
      'السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486))',
    );
  });

  it('enforces الشيخ الدكتور honorific for خير الدين', () => {
    const report = resolveStaffMentions('إيفاد خير الدين علي الهادي', SAMPLE_STAFF_DIR);
    assert.equal(report.confirmedMatches.length, 1);
    assert.equal(report.confirmedMatches[0].preferredTitle, 'الشيخ الدكتور');
    assert.equal(report.confirmedMatches[0].hasRoleTitle, true);
    assert.equal(
      report.confirmedMatches[0].formattedInline,
      'الشيخ الدكتور (خير الدين علي الهادي سليمان / الرقم الوظيفي (9342))',
    );
  });

  it('preserves functional role title السائق without adding السيد', () => {
    const report = resolveStaffMentions('مع السائق حسام كاظم', SAMPLE_STAFF_DIR);
    assert.equal(report.confirmedMatches.length, 1);
    assert.equal(report.confirmedMatches[0].preferredTitle, 'السائق');
    assert.equal(report.confirmedMatches[0].hasRoleTitle, true);
    assert.equal(
      report.confirmedMatches[0].formattedInline,
      'السائق (حسام كاظم رحيم عباس / الرقم الوظيفي (712))',
    );
  });

  it('returns non-confirmed records (such as تحقق_الرقم_مكرر) as ambiguous instead of confirmed', () => {
    const report = resolveStaffMentions('باشر طارق سلمان فاضل', SAMPLE_STAFF_DIR);
    assert.equal(report.ambiguousMatches.length, 1);
    assert.equal(report.confirmedMatches.length, 0);
    assert.equal(report.duplicateMatches.length, 0);
    assert.equal(report.ambiguousMatches[0].status, 'ambiguous');
    assert.equal(report.ambiguousMatches[0].matched?.employeeId, '888');
  });

  it('never auto-selects any status other than مؤكد and ignores # comment lines', () => {
    const dirWithComments = [
      '# تعليق للمراجعة البشرية — يجب تجاهله',
      'كريم حسن جابر علي | 777 | قيد_المراجعة',
      SAMPLE_STAFF_DIR,
    ].join('\n');
    const report = resolveStaffMentions('إيفاد كريم حسن جابر', dirWithComments);
    assert.equal(report.confirmedMatches.length, 0);
    assert.equal(report.ambiguousMatches.length, 1);
    assert.equal(report.ambiguousMatches[0].matched?.status, 'قيد_المراجعة');
    assert.equal(report.promptBlock.includes('يُمنع إدراج الرقم الوظيفي تلقائياً'), true);
  });

  it('flags ambiguous matches when multiple employees share the same prefix', () => {
    const report = resolveStaffMentions('إيفاد سجاد محمود', SAMPLE_STAFF_DIR);
    assert.equal(report.ambiguousMatches.length, 1);
    assert.equal(report.ambiguousMatches[0].candidates.length, 2);
  });

  it('returns empty report for blank input or unmatched text', () => {
    const empty = resolveStaffMentions('', SAMPLE_STAFF_DIR);
    assert.equal(empty.matches.length, 0);
    assert.equal(empty.promptBlock, '');
  });
});

describe('assistantEngine — safeCleanLetterBody', () => {
  it('strips markdown bold, section tags, top headers, and bottom signatures while preserving body', () => {
    const raw = [
      'بسم الله الرحمن الرحيم',
      'العتبة الحسينية المقدسة',
      'قسم دار القرآن الكريم',
      'إلى / قسم الشؤون الإدارية والمالية',
      'م / إيفاد',
      'العدد: 123',
      'التاريخ: 28/12/2026',
      'تحية طيبة وبعد،',
      '',
      '**[المتن]:** يرجى التفضل بالموافقة على إيفاد المسؤول المذكور أدناه إلى محافظة النجف الأشرف.',
      'وذلك ليوم الثلاثاء الموافق (29/12/2026).',
      '',
      'وتفضلوا بقبول فائق الاحترام',
      'رئيس قسم دار القرآن الكريم',
    ].join('\n');

    const cleaned = safeCleanLetterBody(raw);
    assert.equal(cleaned.includes('بسم الله الرحمن الرحيم'), false);
    assert.equal(cleaned.includes('العدد: 123'), false);
    assert.equal(cleaned.includes('رئيس قسم دار القرآن الكريم'), false);
    assert.equal(cleaned.includes('**'), false);
    assert.equal(cleaned.includes('المسؤول المذكور أدناه'), true);
    assert.equal(cleaned.includes('محافظة النجف الأشرف'), true);
  });

  it('does not truncate inside the body when the word مسؤول appears mid-letter', () => {
    const raw =
      'يرجى التفضل بالموافقة على تكليف السيد مسؤول الشعبة بمهمة إدارية رسمية لمدة يوم واحد.';
    assert.equal(safeCleanLetterBody(raw), raw);
  });
});

describe('assistantEngine — verifyAssistantOutput', () => {
  const emptyStaff = resolveStaffMentions('', '');

  it('passes a valid single-day dispatch letter with matched staff', () => {
    const staffReport = resolveStaffMentions('إيفاد مرتضى عبد الأمير', SAMPLE_STAFF_DIR);
    const calc = calculateInclusiveReturnDate('2026-12-29', 1);
    const dispatch = { isDispatch: true, durationDays: 1, ...calc };
    const body =
      'يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر بإصدار أمر إداري بإيفاد السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486)) إلى محافظة النجف الأشرف، وذلك في يوم الثلاثاء الموافق (29/12/2026)، لمدة يوم واحد، والعودة في اليوم نفسه.';

    const result = verifyAssistantOutput({
      intent: 'write',
      userRequest: 'إيفاد مرتضى عبد الأمير إلى النجف لمدة يوم واحد',
      body,
      staffReport,
      dispatch,
      qtype: 'إيفاد',
    });
    assert.equal(result.passed, true);
    assert.deepEqual(result.issues, []);
  });

  it('rejects missing employee ID and forbidden "ابتداءً من" phrase in dispatch', () => {
    const staffReport = resolveStaffMentions('إيفاد مرتضى عبد الأمير', SAMPLE_STAFF_DIR);
    const calc = calculateInclusiveReturnDate('2026-12-29', 2);
    const dispatch = { isDispatch: true, durationDays: 2, ...calc };
    const badBody =
      'يرجى التفضل بالموافقة على إيفاد مرتضى عبد الأمير جواد جمال الدين ابتداءً من يوم الثلاثاء الموافق (29/12/2026) إلى محافظة كربلاء المقدسة.';

    const result = verifyAssistantOutput({
      intent: 'write',
      userRequest: 'إيفاد مرتضى عبد الأمير إلى كربلاء لمدة يومين',
      body: badBody,
      staffReport,
      dispatch,
      qtype: 'إيفاد',
    });
    assert.equal(result.passed, false);
    assert.equal(
      result.issues.some((i) => i.includes('الرقم الوظيفي (486)')),
      true,
    );
    assert.equal(
      result.issues.some((i) => i.includes('ابتداءً من')),
      true,
    );
    assert.equal(
      result.issues.some((i) => i.includes('30/12/2026')),
      true,
    );
  });

  it('rejects turning a general question into a formal letter', () => {
    const result = verifyAssistantOutput({
      intent: 'question',
      userRequest: 'ما هي شروط الإيفاد؟',
      body: 'إلى / قسم الشؤون الإدارية\nالموضوع / إيفاد\nيرجى التفضل بالموافقة والإيعاز.',
      staffReport: emptyStaff,
      dispatch: null,
      qtype: 'عام',
    });
    assert.equal(result.passed, false);
    assert.equal(result.issues.length, 1);
  });

  it('rejects invented vehicle types not present in the user request', () => {
    const result = verifyAssistantOutput({
      intent: 'write',
      userRequest: 'إيفاد إلى كربلاء لمدة يوم واحد',
      body: 'يرجى التفضل بالموافقة على إيفاد الموظف إلى محافظة كربلاء بعجلة نوع كوستر لمدة يوم واحد.',
      staffReport: emptyStaff,
      dispatch: null,
      qtype: 'إيفاد',
    });
    assert.equal(result.passed, false);
    assert.equal(
      result.issues.some((i) => i.includes('كوستر')),
      true,
    );
  });

  it('enforces dual position-report ordering (managers before staff)', () => {
    const wrongOrder =
      'أولاً: موقف المنتسبين ليوم الإثنين الموافق (28/12/2026).\nثانياً: موقف السادة المسؤولين ليوم الإثنين الموافق (28/12/2026).';
    const result = verifyAssistantOutput({
      intent: 'write',
      userRequest: 'المواقف',
      body: wrongOrder,
      staffReport: emptyStaff,
      dispatch: null,
      qtype: 'موقف يومي',
      positionScope: 'both',
      positionDate: { weekdayName: 'الإثنين', dateFormatted: '28/12/2026' },
    });
    assert.equal(result.passed, false);
    assert.equal(
      result.issues.some((i) => i.includes('الترتيب المعتمد')),
      true,
    );
  });

  it('rejects empty output immediately', () => {
    const result = verifyAssistantOutput({
      intent: 'fix',
      userRequest: 'نص',
      body: '   ',
      staffReport: emptyStaff,
      dispatch: null,
      qtype: 'عام',
    });
    assert.equal(result.passed, false);
    assert.deepEqual(result.issues, ['النص الناتج فارغ تماماً.']);
  });
});
