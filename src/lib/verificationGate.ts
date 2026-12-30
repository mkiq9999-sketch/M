import {
  proofreadArabicOutput,
} from './arabicProofreader.ts';
import {
  normalizeArabic,
  resolveStaffMentions,
  sanitizeForbiddenDispatchPhrases,
  verifyAssistantOutput,
  type InternalTaskType,
  type PositionReportScope,
  type ResolvedPositionDate,
  type StaffResolutionReport,
  type TaskIntent,
} from './assistantEngine.ts';
import type { DispatchCalculation } from './baghdadTime.ts';
import { processFinancialAmountsInText } from './financialAmounts.ts';
import { normAr, parseStaffList } from './retrieval.ts';

export interface DispatchLike {
  departure: DispatchCalculation['departure'];
  returnDate: DispatchCalculation['returnDate'];
  sameDayReturn: boolean;
  durationDays?: number;
  durationPhrase: string;
  requiredWording: string;
  verifiedInclusiveDays?: number;
  isDispatch?: boolean;
  conflict?: boolean;
  missingDeparture?: boolean;
}

export type VerificationSource =
  | 'gemini'
  | 'deterministic_position'
  | 'admin_dispatch'
  | 'admin_leave'
  | 'admin_endorsement'
  | 'admin_mobashara'
  | 'admin_infikak'
  | 'admin_position'
  | 'dynamic_template'
  | 'outgoing_letter'
  | 'manual'
  | 'saved_letter';

export type VerificationGateStatus =
  | 'passed'
  | 'repaired_and_passed'
  | 'needs_clarification'
  | 'blocked';

export interface SelectedStaffExpectation {
  name: string;
  employeeId?: string;
  needsReview?: boolean;
  roleTitle?: string;
}

export interface VerificationExpectedFacts {
  dates?: string[];
  weekdays?: string[];
  bookNumbers?: string[];
  governorates?: string[];
  removedTarget?: string | null;
}

export interface CentralVerificationInput {
  source: VerificationSource;
  text: string;
  intent?: TaskIntent;
  internalTask?: InternalTaskType;
  bypassGeneralVerification?: boolean;
  userRequest?: string;
  previousLetter?: string;
  qtype?: string;
  staffReport?: StaffResolutionReport;
  rawNames?: string;
  dispatch?: DispatchCalculation | DispatchLike | null;
  selectedStaff?: SelectedStaffExpectation[];
  expectedFacts?: VerificationExpectedFacts;
  positionScope?: PositionReportScope | null;
  positionDate?: ResolvedPositionDate | null;
  protectedTokens?: string[];
  autoRepair?: boolean;
  allowEmptyText?: boolean;
}

export interface CentralVerificationResult {
  status: VerificationGateStatus;
  passed: boolean;
  bypassed?: boolean;
  finalText: string;
  repaired: boolean;
  reverified: boolean;
  autoRepairs: string[];
  beforeIssues: string[];
  issues: string[];
  warnings: string[];
  clarificationQuestion?: string;
}

const EMPTY_STAFF_REPORT: StaffResolutionReport = {
  matches: [],
  confirmedMatches: [],
  ambiguousMatches: [],
  duplicateMatches: [],
  promptBlock: '',
};

const CRITICAL_FINANCIAL_PATTERNS = [
  'يختلف عن المبلغ المكتوب بالحروف',
  'غير صالحة أو غير واضحة',
  'مغايرة',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function defaultIntentForSource(source: VerificationSource): TaskIntent {
  if (source === 'manual') return 'refine';
  return 'write';
}

function collectProtectedTokens(input: CentralVerificationInput): string[] {
  const tokens = new Set<string>();
  for (const t of input.protectedTokens ?? []) {
    if (t && t.trim()) tokens.add(t.trim());
  }
  if (input.staffReport) {
    for (const m of input.staffReport.confirmedMatches) {
      if (m.matched?.name) tokens.add(m.matched.name);
      if (m.matched?.employeeId) tokens.add(m.matched.employeeId);
      if (m.formattedInline) tokens.add(m.formattedInline);
    }
  }
  for (const s of input.selectedStaff ?? []) {
    if (s.name?.trim()) tokens.add(s.name.trim());
    if (s.employeeId?.trim()) tokens.add(s.employeeId.trim());
  }
  if (input.dispatch?.departure) {
    tokens.add(input.dispatch.departure.dateFormatted);
    tokens.add(input.dispatch.departure.weekdayName);
  }
  if (input.dispatch?.returnDate) {
    tokens.add(input.dispatch.returnDate.dateFormatted);
    tokens.add(input.dispatch.returnDate.weekdayName);
  }
  if (input.positionDate) {
    tokens.add(input.positionDate.dateFormatted);
    tokens.add(input.positionDate.weekdayName);
  }
  for (const d of input.expectedFacts?.dates ?? []) {
    if (d.trim()) tokens.add(d.trim());
  }
  for (const w of input.expectedFacts?.weekdays ?? []) {
    if (w.trim()) tokens.add(w.trim());
  }
  for (const b of input.expectedFacts?.bookNumbers ?? []) {
    if (b.trim()) tokens.add(b.trim());
  }
  return Array.from(tokens);
}

function applySafeDeterministicRepairs(
  rawText: string,
  input: CentralVerificationInput,
  intent: TaskIntent,
): { text: string; repairs: string[]; proofreadWarnings: string[] } {
  let current = rawText;
  const repairs: string[] = [];

  // 1. Strip redundant "السيد " before explicit occupational/religious titles
  const strippedTitles = current.replace(
    /(?:^|(?<=[\s()«»"']))السيد\s+(السائق|القارئ|المصور|الشيخ|سماحة|جناب|فضيلة)(?=[\s()«»"']|$)/gu,
    '$1',
  );
  if (strippedTitles !== current) {
    current = strippedTitles;
    repairs.push('إزالة كلمة "السيد" المكررة قبل الصفة أو اللقب');
  }

  // 2. Fix known typo "المتزولي" -> "المتولي"
  const fixedMutawalli = current.replace(/المتزول[يى]/gu, 'المتولي');
  if (fixedMutawalli !== current) {
    current = fixedMutawalli;
    repairs.push('تصحيح لقب "المتولي"');
  }

  // 3. Enforce canonical dispatch wording & remove forbidden "ابتداءً من"
  const isDispatch =
    input.source === 'admin_dispatch' ||
    input.qtype === 'إيفاد' ||
    input.qtype === 'تمديد' ||
    Boolean(input.dispatch && !input.dispatch.conflict && !input.dispatch.missingDeparture);

  if (isDispatch && (intent === 'write' || intent === 'followup' || intent === 'refine')) {
    const sanitized = sanitizeForbiddenDispatchPhrases(
      current,
      input.qtype || 'إيفاد',
      isDispatch,
    );
    if (sanitized !== current) {
      current = sanitized;
      repairs.push('توحيد صيغة الإيفاد المعتمدة وإزالة عبارة "ابتداءً من"');
    }
  }

  // 4. Unified central Arabic proofreading with full entity protection
  const isQuestion = intent === 'question';
  const protectedValues = collectProtectedTokens(input);
  try {
    const proof = proofreadArabicOutput(current, {
      mode: isQuestion ? 'general' : intent === 'fix' ? 'auto' : 'letter',
      protectedValues,
      preserveTemplateStructure:
        intent === 'write' || intent === 'followup' || intent === 'refine',
      addTerminalPunctuation:
        !isQuestion &&
        input.source !== 'manual' &&
        (intent !== 'fix' || (input.userRequest?.length ?? 0) >= 25),
    });

    if (proof.changed && proof.text.trim()) {
      current = proof.text;
      if (proof.appliedRules.length > 0) {
        repairs.push(...proof.appliedRules.slice(0, 4));
      } else {
        repairs.push('تدقيق إملائي وترقيمي مركزي');
      }
    }

    return {
      text: current,
      repairs: Array.from(new Set(repairs)),
      proofreadWarnings: proof.warnings,
    };
  } catch {
    return {
      text: current,
      repairs: Array.from(new Set(repairs)),
      proofreadWarnings: [],
    };
  }
}

function evaluateDraftIntegrity(
  draft: string,
  input: CentralVerificationInput,
  intent: TaskIntent,
): {
  issues: string[];
  warnings: string[];
  clarificationQuestion?: string;
} {
  const issues: string[] = [];
  const warnings: string[] = [];
  let clarificationQuestion: string | undefined;

  const trimmed = draft.trim();
  const normBody = normalizeArabic(trimmed);
  const userRequest = input.userRequest ?? '';
  const qtype = input.qtype ?? '';

  if (!trimmed) {
    if (!input.allowEmptyText) {
      issues.push('النص الناتج فارغ تماماً.');
    }
    return { issues, warnings };
  }
  // Fix intent check: ensure fix requests don't get turned into brand new letters or lose facts
  if (intent === 'fix') {
    const digitsInReq = userRequest.match(/\d{2,}\/\d{2}\/\d{4}|\d{4,}/g) ?? [];
    for (const d of digitsInReq) {
      const normalizedD = d.replace(/[,،\s]/g, '');
      const normalizedTrimmed = trimmed.replace(/[,،\s]/g, '');
      if (!normalizedTrimmed.includes(normalizedD)) {
        issues.push(`فُقد الرقم أو التاريخ الأساسي (${d}) من النص المصحح.`);
      }
    }
    const hasAdministrativeFabrication = /يرجى التفضل بالموافقة|أمر إداري|إيفاد/u.test(trimmed) && !/يرجى التفضل بالموافقة|أمر إداري|إيفاد/u.test(userRequest);
    if (hasAdministrativeFabrication) {
      issues.push('طلب التصحيح الإملائي لا يتضمن إصدار أمر إداري أو إيفاد جديد.');
    }
  }

  // 1. Unrendered template placeholders
  const unrenderedTags = trimmed.match(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g);
  if (unrenderedTags && unrenderedTags.length > 0) {
    issues.push(
      `لا تزال هناك وسوم حقول غير معوضة داخل النص (${unrenderedTags.slice(0, 3).join('، ')}).`,
    );
  }

  // 2. Duplicate/illegal role prefix check across all sources
  if (/(?:^|[\s()«»"'])السيد\s+(?:السائق|القارئ|المصور|سماحة|جناب)(?=[\s()«»"']|$)/u.test(trimmed)) {
    issues.push('وردت كلمة "السيد" مكررة قبل الصفة أو اللقب الإداري.');
  }

  // 3. Minimum completeness & truncation check for official outputs
  const isOfficialBuilderOrSaved =
    input.source !== 'manual' && intent !== 'question' && intent !== 'fix';
  if (isOfficialBuilderOrSaved) {
    if (trimmed.length < 35) {
      issues.push(
        `متن الكتاب الناتج مبتور أو قصير جداً (${trimmed.length} حرفاً). يجب استكمال الصياغة الرسمية المعتمدة.`,
      );
    }
    if (
      /(استنادا الي ابلاغ|يرجي التفضل|الي محافظه|الرقم الوظيفي|الموافق)\s*$/.test(normBody)
    ) {
      issues.push('متن الكتاب مقطوع في منتصف الجملة ولم يكتمل.');
    }
  } else if (input.source === 'manual') {
    if (trimmed.length < 8) {
      issues.push('النص المدخل يدوياً قصير جداً ولا يصلح للمعالجة أو الاعتماد.');
    } else if (/(الرقم الوظيفي|الموافق|بتاريخ)\s*$/.test(normBody)) {
      issues.push('النص المدخل يبدو مبتوراً في نهايته.');
    }
  }

  // 4. Core Assistant Engine verification checks (for Gemini & deterministic position)
  const effectiveStaffReport: StaffResolutionReport =
    input.staffReport ??
    (input.rawNames && userRequest
      ? resolveStaffMentions(userRequest, input.rawNames)
      : EMPTY_STAFF_REPORT);

  if (
    input.source === 'gemini' ||
    input.source === 'deterministic_position' ||
    input.source === 'admin_position'
  ) {
    const core = verifyAssistantOutput({
      intent,
      userRequest,
      body: trimmed,
      staffReport: effectiveStaffReport,
      dispatch: (input.dispatch as DispatchCalculation | null) ?? null,
      qtype,
      previousLetter: input.previousLetter,
      positionScope: input.positionScope ?? null,
      positionDate: input.positionDate ?? null,
    });
    issues.push(...core.issues);
    warnings.push(...core.warnings);

    if (
      effectiveStaffReport.duplicateMatches.length > 0 &&
      core.issues.some((iss) => iss.includes('تحقق') || iss.includes('غير مؤكد'))
    ) {
      const dupNames = effectiveStaffReport.duplicateMatches
        .map((m) => m.matched?.name || m.queryPhrase)
        .filter(Boolean)
        .join('، ');
      clarificationQuestion = `يرجى تأكيد الرقم الوظيفي الصحيح للمنتسب (${dupNames}) لأن الرقم المسجل قيد المراجعة ومكرر في الدليل.`;
    }
  }

  // 5. Fix mode numerical/date fidelity check (no accidental drops)
  if (intent === 'fix' && userRequest.trim()) {
    const dateOrLongNumbers = Array.from(
      new Set(userRequest.match(/\d{1,2}\/\d{1,2}\/\d{4}|\d{3,}/g) ?? []),
    );
    for (const tok of dateOrLongNumbers) {
      const normTok = tok.replace(/[,،\s]/g, '');
      const normTrimmed = trimmed.replace(/[,،\s]/g, '');
      if (!normTrimmed.includes(normTok)) {
        issues.push(`فُقد الرقم أو التاريخ (${tok}) من النص الأصلي أثناء التصحيح الإملائي.`);
      }
    }
  }

  // 6. Selected staff verification (for deterministic builders, dynamic templates, leave)
  if (input.selectedStaff && input.selectedStaff.length > 0) {
    for (const staff of input.selectedStaff) {
      const sName = staff.name.trim();
      const sId = (staff.employeeId || '').trim();
      if (!sName) continue;

      if (!normBody.includes(normalizeArabic(sName))) {
        issues.push(`لم يُدرج الاسم الكامل للمنتسب (${sName}) في متن الكتاب.`);
      }

      if (input.source === 'admin_leave') {
        // Leave letter rule: employee ID belongs ONLY in the 6-column table, NEVER in letter body
        if (sId && new RegExp(`(?<!\\d)${escapeRegExp(sId)}(?!\\d)`).test(trimmed)) {
          issues.push(
            `يُمنع ذكر الرقم الوظيفي (${sId}) داخل متن كتاب الإجازة؛ يُدرج في الجدول المرفق فقط.`,
          );
        }
      } else if (sId) {
        if (staff.needsReview) {
          const hasReviewNotice = normBody.includes(normalizeArabic('يرجى مراجعة الرقم الوظيفي'));
          if (trimmed.includes(`(${sId})`) && !hasReviewNotice) {
            issues.push(
              `تم إدراج الرقم الوظيفي المكرر أو غير المؤكد (${sId}) للمنتسب (${sName}) دون توضيح المراجعة.`,
            );
            clarificationQuestion = `يرجى تأكيد الرقم الوظيفي الصحيح للمنتسب (${sName}) لأنه قيد المراجعة.`;
          }
        } else if (!trimmed.includes(sId)) {
          issues.push(`لم يُدرج الرقم الوظيفي (${sId}) للمنتسب (${sName}).`);
        }
      }
    }
  }

  // 7. Cross-directory duplicate/unconfirmed ID guard (catches rawNames duplicates in ANY mode incl. manual & saved_letter)
  if (input.rawNames && input.rawNames.trim() && input.source !== 'admin_leave' && intent !== 'question') {
    const entries = parseStaffList(input.rawNames);
    const idCount = new Map<string, number>();
    for (const entry of entries) {
      const id = entry.employeeId.trim();
      if (!id) continue;
      idCount.set(id, (idCount.get(id) ?? 0) + 1);
    }

    for (const entry of entries) {
      const id = entry.employeeId.trim();
      if (!id) continue;
      const isDuplicateOrUnconfirmed =
        entry.needsReview ||
        entry.status !== 'مؤكد' ||
        (idCount.get(id) ?? 0) > 1;
      if (!isDuplicateOrUnconfirmed) continue;

      const fullNorm = normalizeArabic(entry.name);
      if (fullNorm && normBody.includes(fullNorm)) {
        const hasIdInParen = new RegExp(`الرقم\\s+الوظيفي\\s*\\(\\s*${escapeRegExp(id)}\\s*\\)`).test(trimmed);
        const hasReviewNotice = normBody.includes(normalizeArabic('يرجى مراجعة الرقم الوظيفي'));
        if (hasIdInParen && !hasReviewNotice) {
          issues.push(
            `الرقم الوظيفي (${id}) للمنتسب (${entry.name}) مكرر أو غير مؤكد في الدليل؛ يجب مراجعته وعدم اعتماده رقمياً دون تأكيد.`,
          );
          if (!clarificationQuestion) {
            clarificationQuestion = `يرجى تأكيد الرقم الوظيفي الصحيح للمنتسب (${entry.name}) قبل الاعتماد أو الحفظ.`;
          }
        }
      }
    }
  }

  // 8. Expected concrete facts preservation (dates, weekdays, book numbers, governorates)
  if (input.expectedFacts) {
    const removedNorm = input.expectedFacts.removedTarget
      ? normalizeArabic(input.expectedFacts.removedTarget)
      : '';

    for (const dateStr of input.expectedFacts.dates ?? []) {
      const cleanDate = dateStr.trim();
      if (!cleanDate) continue;
      if (removedNorm && removedNorm.includes(normalizeArabic(cleanDate))) continue;
      if (!trimmed.includes(cleanDate)) {
        issues.push(`لم يُحفظ التاريخ المطلوب (${cleanDate}) داخل النص النهائي.`);
      }
    }

    for (const weekday of input.expectedFacts.weekdays ?? []) {
      const cleanDay = weekday.trim();
      if (!cleanDay) continue;
      if (!normBody.includes(normalizeArabic(cleanDay))) {
        issues.push(`لم يُدرج يوم الأسبوع الصحيح (${cleanDay}) داخل النص النهائي.`);
      }
    }

    for (const bookNum of input.expectedFacts.bookNumbers ?? []) {
      const cleanNum = bookNum.trim();
      if (!cleanNum) continue;
      if (removedNorm && removedNorm.includes(cleanNum)) continue;
      if (!trimmed.includes(cleanNum)) {
        issues.push(`فُقد رقم الكتاب (${cleanNum}) من النص النهائي.`);
      }
    }

    for (const gov of input.expectedFacts.governorates ?? []) {
      const cleanGov = normAr(gov);
      if (!cleanGov) continue;
      if (removedNorm && removedNorm.includes(cleanGov)) continue;
      if (!normBody.includes(cleanGov)) {
        issues.push(`لم تُذكر المحافظة المطلوبة (${gov}) داخل النص النهائي.`);
      }
    }
  }

  // 9. Financial amount digits-vs-words consistency across ALL sources
  if (intent !== 'question') {
    const fin = processFinancialAmountsInText(trimmed);
    for (const w of fin.warnings) {
      const isCritical = CRITICAL_FINANCIAL_PATTERNS.some((pat) => w.includes(pat));
      if (isCritical) {
        issues.push(w);
      } else {
        warnings.push(w);
      }
    }
  }

  return {
    issues: Array.from(new Set(issues)),
    warnings: Array.from(new Set(warnings)),
    clarificationQuestion,
  };
}

/**
 * Central Mandatory Verification Gate for ALL administrative outputs across sadeed:
 * Gemini answers, deterministic templates, builders (dispatch/leave/endorsement/mobashara/infikak/position),
 * outgoing reply generator, manual editor apply, and saved letters guard.
 */
export function runCentralVerificationGate(
  input: CentralVerificationInput,
): CentralVerificationResult {
  const intent: TaskIntent = input.intent ?? defaultIntentForSource(input.source);
  const initialText = String(input.text ?? '').trim();

  // General non-administrative chat / questions bypass administrative verification & mutations
  if (input.bypassGeneralVerification || input.internalTask === 'general_chat') {
    const passed = initialText.length > 0 || Boolean(input.allowEmptyText);
    return {
      status: passed ? 'passed' : 'blocked',
      passed,
      bypassed: true,
      finalText: initialText,
      repaired: false,
      reverified: false,
      autoRepairs: [],
      beforeIssues: passed ? [] : ['النص الناتج فارغ.'],
      issues: passed ? [] : ['النص الناتج فارغ.'],
      warnings: [],
    };
  }

  // 1. Evaluate draft BEFORE any deterministic auto-repair
  const beforeEval = evaluateDraftIntegrity(initialText, input, intent);

  if (!initialText) {
    return {
      status: input.allowEmptyText ? 'passed' : 'blocked',
      passed: Boolean(input.allowEmptyText),
      finalText: '',
      repaired: false,
      reverified: false,
      autoRepairs: [],
      beforeIssues: beforeEval.issues,
      issues: beforeEval.issues,
      warnings: beforeEval.warnings,
    };
  }

  // 2. Apply safe deterministic auto-repairs (never guesses missing facts/IDs/amounts)
  let candidateText = initialText;
  let repaired = false;
  let autoRepairs: string[] = [];
  let proofWarnings: string[] = [];

  if (input.autoRepair !== false) {
    const repairOutcome = applySafeDeterministicRepairs(initialText, input, intent);
    candidateText = repairOutcome.text;
    autoRepairs = repairOutcome.repairs;
    proofWarnings = repairOutcome.proofreadWarnings;
    repaired = candidateText !== initialText;
  }

  // 3. Mandatory re-verification whenever text changed during repair
  const finalEval = repaired
    ? evaluateDraftIntegrity(candidateText, input, intent)
    : beforeEval;
  const reverified = repaired;

  const combinedWarnings = Array.from(
    new Set([...finalEval.warnings, ...proofWarnings]),
  );

  const passed = finalEval.issues.length === 0;
  let status: VerificationGateStatus;
  if (passed) {
    status = repaired ? 'repaired_and_passed' : 'passed';
  } else if (finalEval.clarificationQuestion) {
    status = 'needs_clarification';
  } else {
    status = 'blocked';
  }

  return {
    status,
    passed,
    finalText: candidateText,
    repaired,
    reverified,
    autoRepairs,
    beforeIssues: beforeEval.issues,
    issues: finalEval.issues,
    warnings: combinedWarnings,
    ...(finalEval.clarificationQuestion
      ? { clarificationQuestion: finalEval.clarificationQuestion }
      : {}),
  };
}
