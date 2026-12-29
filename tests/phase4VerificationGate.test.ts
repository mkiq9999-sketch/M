import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { runCentralVerificationGate } from '../src/lib/verificationGate.ts';
import { resolveStaffMentions } from '../src/lib/assistantEngine.ts';
import { calculateInclusiveReturnDate } from '../src/lib/baghdadTime.ts';
import { buildOfficialDispatchLetter } from '../src/lib/dispatchBuilder.ts';
import { buildOfficialLeaveLetterReport } from '../src/lib/leaveBuilder.ts';
import {
  buildNoFamilyAllowanceEndorsement,
  buildServiceContinuityEndorsement,
} from '../src/lib/endorsementBuilder.ts';
import {
  renderDynamicTemplate,
  resolveStaffSelection,
} from '../src/lib/templateEngine.ts';
import { buildOutgoingActionLetter } from '../src/lib/outgoingActionParser.ts';
import type { DynamicBookTemplate } from '../src/types.ts';

const STAFF_SAMPLE = [
  'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
  'أحمد حسن علي كريم | 608 | تحقق_الرقم_مكرر',
  'محمود جاسم ناصر حسن | 608 | تحقق_الرقم_مكرر',
  'زمن حسام كاظم مهدي | 22126 | تحقق_الرقم_مكرر',
  'حسين فاضل كريم جبر | 22126 | تحقق_الرقم_مكرر',
  'علي حسين علي خضير | 29457 | تحقق_الرقم_مكرر',
  'كرار هادي جواد موسى | 29457 | تحقق_الرقم_مكرر',
  'علي طالب موسى جاسم | 547 | مؤكد',
].join('\n');

describe('Phase 4 — Central Mandatory Verification Gate', () => {
  it('applies safe auto-repair + mandatory re-verification for forbidden dispatch phrasing', () => {
    const calc = calculateInclusiveReturnDate('2026-12-29', 2);
    const staffReport = resolveStaffMentions(
      'إيفاد مرتضى عبد الأمير جواد جمال الدين إلى بغداد',
      STAFF_SAMPLE,
    );

    const draftWithForbidden =
      `يرجى التفضل بالموافقة على إيفاد السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486)) إلى محافظة بغداد، وذلك ابتداءً من يوم (${calc.departure.weekdayName}) الموافق (${calc.departure.dateFormatted})، ولمدة يومين والعودة بتاريخ (${calc.returnDate.dateFormatted}).`;

    const res = runCentralVerificationGate({
      source: 'gemini',
      intent: 'write',
      text: draftWithForbidden,
      userRequest: 'إيفاد مرتضى عبد الأمير إلى بغداد لمدة يومين',
      qtype: 'إيفاد',
      staffReport,
      rawNames: STAFF_SAMPLE,
      dispatch: calc,
    });

    assert.equal(res.repaired, true);
    assert.equal(res.reverified, true);
    assert.equal(res.passed, true);
    assert.equal(res.status, 'repaired_and_passed');
    assert.equal(res.beforeIssues.length > 0, true);
    assert.equal(res.issues.length, 0);
    assert.equal(res.finalText.includes('ابتداءً من'), false);
    assert.equal(res.autoRepairs.length > 0, true);
  });

  it('still blocks and sets reverified=true when auto-repair cannot resolve a factual date conflict', () => {
    const calc = calculateInclusiveReturnDate('2026-12-29', 3); // return: 31/12/2026
    const staffReport = resolveStaffMentions(
      'إيفاد مرتضى عبد الأمير جواد جمال الدين إلى النجف',
      STAFF_SAMPLE,
    );

    const brokenDraft =
      `يرجى التفضل بالموافقة على إيفاد السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486)) إلى محافظة النجف، وذلك ابتداءً من يوم (${calc.departure.weekdayName}) الموافق (${calc.departure.dateFormatted})، ولمدة ثلاثة أيام والعودة بتاريخ (05/01/2027).`;

    const res = runCentralVerificationGate({
      source: 'gemini',
      intent: 'write',
      text: brokenDraft,
      userRequest: 'إيفاد مرتضى عبد الأمير إلى النجف لمدة 3 أيام',
      qtype: 'إيفاد',
      staffReport,
      rawNames: STAFF_SAMPLE,
      dispatch: calc,
    });

    assert.equal(res.repaired, true);
    assert.equal(res.reverified, true);
    assert.equal(res.passed, false);
    assert.equal(res.status, 'blocked');
    assert.ok(res.issues.some((i) => i.includes('31/12/2026')));
  });

  it('blocks duplicate-ID guessing in resolveStaffSelection and flags unconfirmed IDs (608, 22126, 29457) across manual & dynamic paths', () => {
    const staffEntries = [
      { raw: 'أحمد حسن علي كريم | 608 | تحقق_الرقم_مكرر', name: 'أحمد حسن علي كريم', employeeId: '608', status: 'تحقق_الرقم_مكرر', needsReview: true, lineIndex: 1 },
      { raw: 'محمود جاسم ناصر حسن | 608 | تحقق_الرقم_مكرر', name: 'محمود جاسم ناصر حسن', employeeId: '608', status: 'تحقق_الرقم_مكرر', needsReview: true, lineIndex: 2 },
    ];
    assert.equal(resolveStaffSelection('608', staffEntries), null);

    for (const [name, dupId] of [
      ['أحمد حسن علي كريم', '608'],
      ['زمن حسام كاظم مهدي', '22126'],
      ['علي حسين علي خضير', '29457'],
    ]) {
      const gate = runCentralVerificationGate({
        source: 'manual',
        intent: 'refine',
        text: `إشارة إلى الأمر الإداري، يوفد السيد (${name} / الرقم الوظيفي (${dupId})) إلى محافظة بغداد.`,
        rawNames: STAFF_SAMPLE,
      });
      assert.equal(gate.passed, false, `must block duplicate ID ${dupId} for ${name}`);
      assert.equal(gate.status, 'needs_clarification');
      assert.ok(gate.clarificationQuestion);
    }
  });

  it('blocks financial digits-vs-words mismatch across Gemini, manual, and saved_letter sources', () => {
    const badFinancial =
      'يرجى التفضل بالموافقة على صرف مبلغ (500,000) ثلاثمائة ألف دينار عراقي للسيد مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486).';

    for (const source of ['gemini', 'manual', 'saved_letter'] as const) {
      const gate = runCentralVerificationGate({
        source,
        intent: 'write',
        text: badFinancial,
        rawNames: STAFF_SAMPLE,
      });
      assert.equal(gate.passed, false, `source=${source} should reject mismatch`);
      assert.ok(gate.issues.some((i) => i.includes('يختلف عن المبلغ المكتوب بالحروف')));
    }
  });

  it('enforces leave rule: requires full name and forbids leaking employee ID into letter body', () => {
    const validLeave = buildOfficialLeaveLetterReport({
      selectedStaff: {
        raw: 'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
        name: 'مرتضى عبد الأمير جواد جمال الدين',
        employeeId: '486',
        status: 'مؤكد',
        needsReview: false,
        lineIndex: 1,
      },
      leaveType: 'براتب تام',
      durationRaw: '3',
      startDateIso: '2026-12-29',
      reason: 'لظرف عائلي طارئ',
    });

    assert.equal(validLeave.text.includes('مرتضى عبد الأمير جواد جمال الدين'), true);
    assert.equal(validLeave.text.includes('486'), false);
    assert.equal(validLeave.warnings.some((w) => w.includes('يُمنع')), false);

    const leakedLeave = runCentralVerificationGate({
      source: 'admin_leave',
      intent: 'write',
      text: 'يرجى التفضل بالموافقة على منح السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486)) إجازة لمدة (3) أيام اعتباراً من تاريخ (29/12/2026).',
      selectedStaff: [{ name: 'مرتضى عبد الأمير جواد جمال الدين', employeeId: '486' }],
    });
    assert.equal(leakedLeave.passed, false);
    assert.ok(leakedLeave.issues.some((i) => i.includes('يُمنع ذكر الرقم الوظيفي')));
  });

  it('rejects unrendered {{field}} placeholders and verifies fix-mode number retention', () => {
    const unrendered = runCentralVerificationGate({
      source: 'dynamic_template',
      text: 'العدد: {{letter_number}}\nيرجى الموافقة على إيفاد المنتسب في المهمة الرسمية.',
    });
    assert.equal(unrendered.passed, false);
    assert.ok(unrendered.issues.some((i) => i.includes('{{letter_number}}')));

    const droppedFixDate = runCentralVerificationGate({
      source: 'gemini',
      intent: 'fix',
      userRequest: 'يرجى الموافقة على الكتاب ذي العدد 245 في 15/12/2026',
      text: 'يرجى الموافقة على الكتاب ذي العدد 245 في التاريخ المذكور.',
    });
    assert.equal(droppedFixDate.passed, false);
    assert.ok(droppedFixDate.issues.some((i) => i.includes('15/12/2026')));
  });

  it('routes all deterministic builders (dispatch, endorsement, outgoing, dynamicTemplate) cleanly through the gate', () => {
    const staffEntries = [
      {
        raw: 'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
        name: 'مرتضى عبد الأمير جواد جمال الدين',
        employeeId: '486',
        status: 'مؤكد',
        needsReview: false,
        lineIndex: 1,
      },
    ];

    const disp = buildOfficialDispatchLetter({
      governorate: 'بغداد',
      governorates: ['بغداد'],
      dispatchDateIso: '2026-12-29',
      durationInput: '2',
      purpose: 'لحضور الاجتماع التنظيمي',
      delegates: [{ id: 'd1', role: 'السيد', staff: { name: staffEntries[0].name, employeeId: '486' } }],
      vehiclePlate: '',
      vehicleType: '',
      staffEntries,
    });
    assert.equal(disp.valid, true);
    assert.equal(disp.letterText.includes('والعودة بتاريخ (30/12/2026)'), true);

    const end1 = buildServiceContinuityEndorsement({
      selectedStaff: staffEntries[0],
      destination: 'مصرف الرافدين',
    });
    assert.equal(end1.valid, true);
    assert.equal(end1.text.includes('486'), true);

    const end2 = buildNoFamilyAllowanceEndorsement({
      selectedStaff: staffEntries[0],
      wifeName: 'زينب علي محمد',
      destination: 'مديرية تربية كربلاء',
    });
    assert.equal(end2.valid, true);
    assert.equal(end2.text.includes('زينب علي محمد'), true);

    const outgoing = buildOutgoingActionLetter({
      bookNumber: '1122',
      bookDate: '29/12/2026',
      marginOwner: 'المتولي الشرعي',
      marginOwnerDisplay: 'المتزولي الشرعي',
      marginSubject: 'الموافقة على إيفاد الفريق',
      additionalNotes: '',
    });
    assert.equal(outgoing.valid, true);
    assert.equal(outgoing.letterText.includes('المتولي'), true);
    assert.equal(outgoing.letterText.includes('السيد سماحة'), false);

    const tpl: DynamicBookTemplate = {
      id: 'TPL_FIN',
      name: 'طلب سلفة',
      category: 'مالية',
      description: 'نموذج صرف',
      bodyTemplate: 'يرجى الموافقة على صرف مبلغ {{amount}} للمنتسب {{staff}}.',
      fields: [
        { id: 'f1', key: 'staff', label: 'المنتسب', type: 'staff_single', order: 1, required: true },
        { id: 'f2', key: 'amount', label: 'المبلغ', type: 'currency', order: 2, required: true },
      ],
      isActive: true,
      isFavorite: false,
      createdAt: '2026-12-28T00:00:00Z',
      updatedAt: '2026-12-28T00:00:00Z',
      createdBy: 'admin',
    };

    const rendered = renderDynamicTemplate({
      template: tpl,
      rawNames: STAFF_SAMPLE,
      values: {
        staff: { name: staffEntries[0].name, employeeId: '486', lineIndex: 1 },
        amount: { amount: '250000', words: '', currencyUnit: 'دينار عراقي' },
      },
    });
    assert.equal(rendered.valid, true);
    assert.equal(rendered.renderedText.includes('250,000'), true);
  });

  it('HTTP save guard POST /api/generated-letters blocks invalid drafts (422) and accepts verified drafts (201)', () => {
    const tempDir = path.join(
      process.cwd(),
      'data',
      `phase4_http_${crypto.randomBytes(6).toString('hex')}`,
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

            saveReferenceStaff(${JSON.stringify(STAFF_SAMPLE)}, 'system');
            const setup = createInitialOwnerAtomic({
              username: 'p4_admin',
              password: 'StrongPassword123!',
            });
            if (!setup.ok) throw new Error(setup.error);
            const token = createSession(setup.owner);
            const app = await createApp();
            const server = app.listen(0, '127.0.0.1');
            await new Promise((r) => server.once('listening', r));
            const port = server.address().port;
            const url = 'http://127.0.0.1:' + port + '/api/generated-letters';

            const resUnrendered = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
              body: JSON.stringify({
                templateId: 'T1',
                templateName: 'كتاب إيفاد',
                category: 'إيفاد',
                staffNames: [],
                finalText: 'يرجى الموافقة على إيفاد {{staff_name}} إلى محافظة بغداد.',
                values: {},
              }),
            });

            const resMoneyMismatch = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
              body: JSON.stringify({
                templateId: 'T2',
                templateName: 'طلب صرف',
                category: 'مالية',
                staffNames: [],
                finalText: 'يرجى التفضل بالموافقة على صرف مبلغ (500,000) مائتا ألف دينار عراقي لشراء مستلزمات القسم.',
                values: {},
              }),
            });

            const resValid = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
              body: JSON.stringify({
                templateId: 'T3',
                templateName: 'كتاب إيفاد',
                category: 'إيفاد',
                staffNames: ['مرتضى عبد الأمير جواد جمال الدين'],
                finalText: 'يرجى التفضل بالموافقة على إيفاد السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486)) إلى محافظة النجف الأشرف لمدة يوم واحد، والعودة في اليوم نفسه.',
                values: {},
              }),
            });

            const bodyBad1 = await resUnrendered.json();
            const bodyBad2 = await resMoneyMismatch.json();
            const bodyOk = await resValid.json();

            await new Promise((r) => server.close(r));
            closeDb();
            console.log(JSON.stringify({
              s1: resUnrendered.status,
              r1: bodyBad1.blockingReasons,
              s2: resMoneyMismatch.status,
              r2: bodyBad2.blockingReasons,
              s3: resValid.status,
              id: bodyOk.letter?.id,
            }));
          })();
          `,
        ],
        { cwd: process.cwd(), env, encoding: 'utf-8' },
      ).trim();

      const parsed = JSON.parse(out.split('\n').filter(Boolean).pop()!);
      assert.equal(parsed.s1, 422);
      assert.equal(Array.isArray(parsed.r1) && parsed.r1.length > 0, true);
      assert.equal(parsed.s2, 422);
      assert.equal(Array.isArray(parsed.r2) && parsed.r2.length > 0, true);
      assert.equal(parsed.s3, 201);
      assert.equal(typeof parsed.id, 'string');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
