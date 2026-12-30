/**
 * Ultra-fast deterministic local router for «سَديد».
 * Handles crystal-clear simple requests in < 5ms without calling Gemini over the network:
 * 1. Direct staff directory lookups ("شنو الرقم الوظيفي لـ ...", "ابحث عن المنتسب ...")
 * 2. Direct official vehicle lookups ("شنو نوع العجلة رقم ...")
 * 3. Direct official cliché/boilerplate queries ("شنو كليشة المباشرة؟")
 * 4. High-confidence pure proofreading (clean texts unchanged OR unambiguous typos/dups/learned rules)
 */

import type { VehicleRecord } from '../types.ts';
import {
  proofreadArabicOutput,
  type LearnedReplacementRule,
} from './arabicProofreader.ts';
import { evaluateOutputQuality } from './qualityEvaluator.ts';
import { parseCanonicalStaffList } from './staffParser.ts';
import { normalizeArabic } from './assistantEngine.ts';
import { searchStaffEntries, searchVehicleRecords } from './unifiedSearch.ts';

export interface LocalFastPathResult {
  handled: true;
  route:
    | 'local-staff-lookup'
    | 'local-vehicle-lookup'
    | 'local-cliche-qa'
    | 'local-fix-clean'
    | 'local-fix-deterministic';
  reply: string;
  summary: string;
  isGeneralQuestion: boolean;
  intent: 'fix' | 'question';
  appliedLearnedRuleIds: string[];
  qualityScore: number;
  errorTypes: string[];
  warnings: string[];
}

const STAFF_LOOKUP_QUERY_RX =
  /(?:شنو|ما هو|ماهو|انطيني|اعطني|أعطني|كم|ابحث عن|جد|دور على|الرقم الوظيفي|رقمه الوظيفي|رقم وظيفي|معلومات عن المنتسب)/;

const VEHICLE_LOOKUP_QUERY_RX =
  /(?:شنو نوع|ما نوع|ماهو نوع|ما هو نوع|نوع العجل[ةه]|العجل[ةه]\s*(?:رقم|ذات الرقم|المرقم[ةه])?|سيار[ةه]\s*رقم|لوح[ةه]\s*رقم|بيانات العجل[ةه])/;

const AMBIGUOUS_DIALECT_OR_COMPLEX_RX =
  /(?:اريد|أريد|سويلي|اكتبلي|جهزلي|عدللي|خليه|ضيف|شيل|احذف|باجر|عكبه|هسه|دزلي|وديلي|نكافئ|نشتري|شلون|ليش|شنو رأيك|لخصلي|ترجملي|فسرلي)/;

const CLICHE_FAQS: Array<{ match: RegExp; answer: string }> = [
  {
    match: /(?:كليش[ةه]|صيغ[ةه]|نموذج).*(?:مباشر[ةه])/,
    answer:
      'كليشة المباشرة الرسمية المعتمدة:\n«إشارة إلى كتابكم ذي العدد (...) في (.../.../...)، باشر السيد (...) في مقر عمله بتاريخ (.../.../...) (ق.ظ أو ب.ظ)، للتفضل بالعلم والاطلاع.»',
  },
  {
    match: /(?:كليش[ةه]|صيغ[ةه]|نموذج).*(?:انفكاك|فك ارتباط)/,
    answer:
      'كليشة الانفكاك الرسمية المعتمدة:\n«إشارة إلى كتابكم ذي العدد (...) في (.../.../...)، انفك السيد (...) من قسمنا بتاريخ (.../.../...) (ب.ظ أو ق.ظ)، للتفضل بالعلم مع التقدير.»',
  },
  {
    match: /(?:كليش[ةه]|صيغ[ةه]|نموذج).*(?:موقف|مواقف)/,
    answer:
      'صيغ المواقف اليومية المعتمدة:\n1- موقف السادة المسؤولين: «نرفق لكم الموقف اليومي الخاص بالسادة المسؤولين ليوم (...) الموافق (.../.../...)، للتفضل بالعلم مع التقدير.»\n2- موقف المنتسبين: «نرفق لكم الموقف اليومي الخاص بالمنتسبين ليوم (...) الموافق (.../.../...)، للتفضل بالعلم مع التقدير.»',
  },
  {
    match: /(?:كليش[ةه]|صيغ[ةه]|نموذج).*(?:إيفاد|ايفاد)/,
    answer:
      'صيغة الإيفاد الرسمية: يُذكر اسم المحافظة بلفظ «إلى محافظة (...)، لغرض (...)» دون عبارة «ابتداءً من». وإيفاد اليوم الواحد يُكتب: «لمدة يوم واحد، والعودة في اليوم نفسه». ويوضع السائق آخر القائمة متبوعاً بنوع العجلة ورقمها.',
  },
];

// Explicit directive phrases meaning the user only asked to proofread a pasted text
const STRIP_FIX_DIRECTIVE_RX =
  /^(?:صحح(?:\s+لي)?|دقق(?:\s+لي)?|صلح(?:\s+لي)?|راجع(?:\s+لي)?|تصحيح|تدقيق)(?:\s+(?:النص|الإملاء|الاملاء|الأخطاء|الاخطاء|إملائياً|املائيا|التالي|الآتي|الاتي|هذا النص))*\s*[:：\-]?\s*/u;

function cleanArabicLookupQuery(raw: string): string {
  return raw
    .replace(
      /(?:شنو|ما هو|ماهو|ما|كم|انطيني|اعطني|أعطني|ابحث عن|جد|دور على|الرقم الوظيفي|رقمه الوظيفي|رقم وظيفي|للمنتسب|المنتسب|للسيد|السيد|للدكتور|لـ|عن|هذا|هذه|؟|\?|!|\.|،)/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function tryLocalFastPath(params: {
  userRequest: string;
  internalTask: string;
  mappedIntent: 'write' | 'fix' | 'refine' | 'followup' | 'question';
  rawNames: string;
  vehicles: VehicleRecord[];
  learnedReplacements?: ReadonlyArray<LearnedReplacementRule>;
  protectedTokens?: string[];
  allowAggressiveFixBypass?: boolean;
}): LocalFastPathResult | null {
  const req = (params.userRequest || '').trim();
  if (!req) return null;

  // 1. Direct Cliché / Official FAQ lookup (instant, zero network)
  if (
    params.internalTask === 'cliche_search' ||
    params.internalTask === 'administrative_qa' ||
    params.mappedIntent === 'question'
  ) {
    for (const faq of CLICHE_FAQS) {
      if (faq.match.test(req)) {
        return {
          handled: true,
          route: 'local-cliche-qa',
          reply: faq.answer,
          summary: '',
          isGeneralQuestion: true,
          intent: 'question',
          appliedLearnedRuleIds: [],
          qualityScore: 98,
          errorTypes: [],
          warnings: [],
        };
      }
    }
  }

  // 2. Direct Vehicle Lookup (only if a digit plate is mentioned or clear vehicle query)
  if (
    params.vehicles.length > 0 &&
    (params.mappedIntent === 'question' || VEHICLE_LOOKUP_QUERY_RX.test(req)) &&
    VEHICLE_LOOKUP_QUERY_RX.test(req)
  ) {
    const plateMatch = req.match(/[\d٠-٩]{3,7}/);
    const searchKey = plateMatch
      ? plateMatch[0]
      : req
          .replace(
            /(?:شنو|ما هو|ماهو|نوع|العجل[ةه]|السيار[ةه]|رقم|ذات|المرقم[ةه]|بيانات|معلومات|عن|؟|\?)/g,
            ' ',
          )
          .trim();
    if (searchKey.length >= 2) {
      const hits = searchVehicleRecords(params.vehicles, searchKey, { limit: 5, includeAllWhenEmpty: false });
      if (hits.length > 0) {
        const lines = hits.map((v) =>
          `• ${v.vehicleType} — رقم العجلة: ${v.plateNumber}${v.notes ? ` (${v.notes})` : ''}`,
        );
        return {
          handled: true,
          route: 'local-vehicle-lookup',
          reply:
            hits.length === 1
              ? `العجلة المسجلة رسمياً:\n${lines[0]}`
              : `العجلات المطابقة في السجل الرسمي (${hits.length}):\n${lines.join('\n')}`,
          summary: '',
          isGeneralQuestion: true,
          intent: 'question',
          appliedLearnedRuleIds: [],
          qualityScore: 100,
          errorTypes: [],
          warnings: [],
        };
      }
    }
  }

  // 3. Direct Staff Directory Lookup (only when clearly asking for a staff member's ID / info)
  if (
    params.rawNames.trim() &&
    params.mappedIntent === 'question' &&
    STAFF_LOOKUP_QUERY_RX.test(req) &&
    !VEHICLE_LOOKUP_QUERY_RX.test(req)
  ) {
    const cleanQ = cleanArabicLookupQuery(req);
    if (cleanQ.length >= 2) {
      const staff = parseCanonicalStaffList(params.rawNames);
      const hits = searchStaffEntries(staff, cleanQ, { limit: 5, includeAllWhenEmpty: false });
      if (hits.length > 0) {
        const lines = hits.map((s) => {
          const idText = s.employeeId ? `الرقم الوظيفي: (${s.employeeId})` : 'بدون رقم وظيفي مسجل';
          const statusNote = s.status !== 'مؤكد' ? ` — تنبيه: ${s.status}` : '';
          return `• ${s.name} — ${idText}${statusNote}`;
        });
        return {
          handled: true,
          route: 'local-staff-lookup',
          reply:
            hits.length === 1
              ? `البيانات المعتمدة في دليل المنتسبين:\n${lines[0]}`
              : `النتائج المطابقة في دليل المنتسبين (${hits.length}):\n${lines.join('\n')}`,
          summary: '',
          isGeneralQuestion: true,
          intent: 'question',
          appliedLearnedRuleIds: [],
          qualityScore: 100,
          errorTypes: [],
          warnings: [],
        };
      }
    }
  }

  // 4. High-confidence pure proofreading ('fix') fast path
  if (params.internalTask === 'fix' && params.mappedIntent === 'fix') {
    // Only strip explicit directive prefix ("صحح النص التالي:") when there is a body after it
    let targetText = req;
    const stripped = req.replace(STRIP_FIX_DIRECTIVE_RX, '').trim();
    if (stripped.length >= 12 && stripped !== req) {
      targetText = stripped;
    }

    // Do NOT short-circuit short colloquial Iraqi requests needing semantic understanding
    const normTarget = normalizeArabic(targetText);
    const looksLikeColloquialOrComplex =
      targetText.length < 18 ||
      (AMBIGUOUS_DIALECT_OR_COMPLEX_RX.test(normTarget) && !params.allowAggressiveFixBypass);

    if (!looksLikeColloquialOrComplex) {
      const report = proofreadArabicOutput(targetText, {
        mode: 'free_text',
        protectedValues: params.protectedTokens,
        learnedReplacements: params.learnedReplacements,
        addTerminalPunctuation: false,
      });

      const evalRes = evaluateOutputQuality({
        intent: 'fix',
        originalInput: targetText,
        outputText: report.text,
      });

      // Return unchanged clean text immediately only when there are zero warnings/issues
      if (!report.changed && evalRes.passed && evalRes.dimensions.deduplication === 100 && evalRes.dimensions.spelling === 100) {
        // Guard against subtle typos outside our lexicon ONLY when text contains suspicious phonetic markers
        const hasSuspiciousTokens =
          /(?:ضظ|ظض|ؤى|ئا|ءا|ا{3,}|([^\s])\1\1)/.test(targetText);
        if (!hasSuspiciousTokens) {
          return {
            handled: true,
            route: 'local-fix-clean',
            reply: targetText,
            summary: 'النص سليم إملائياً ونحوياً ولا يتطلب تعديلاً.',
            isGeneralQuestion: false,
            intent: 'fix',
            appliedLearnedRuleIds: [],
            qualityScore: evalRes.score,
            errorTypes: [],
            warnings: report.warnings,
          };
        }
      }

      // If deterministic proofreading fixed unambiguous errors/duplicates and passes quality gate cleanly
      if (
        report.changed &&
        !report.revertedForSafety &&
        evalRes.passed &&
        evalRes.score >= 88
      ) {
        // Skip LLM only when the input looks like clean Modern Standard Arabic prose with obvious errors
        // (i.e. not long mixed Iraqi dialect needing deep contextual re-analysis).
        const iraqiMarkers = /(?:اكو|ماكو|هسه|باجر|اريد|علمود|شنو|شلون|هاي|هذول|چ|گ|پ|ڤ)/.test(targetText);
        if (!iraqiMarkers) {
          return {
            handled: true,
            route: 'local-fix-deterministic',
            reply: report.text,
            summary: 'تم تدقيق النص إملائياً ونحوياً وحذف التكرار غير المقصود مع حفظ جميع البيانات.',
            isGeneralQuestion: false,
            intent: 'fix',
            appliedLearnedRuleIds: report.appliedLearnedRuleIds,
            qualityScore: evalRes.score,
            errorTypes: report.errorTypes,
            warnings: report.warnings,
          };
        }
      }
    }
  }

  return null;
}
