/**
 * Fast Deterministic Self-Evaluation Gate for «سَديد».
 * Scores any output (local or LLM) across meaning preservation, fact fidelity,
 * residual repetition, residual spelling/typo issues, and task compliance.
 */

import { proofreadArabicOutput, removeUnintentionalRepetitions } from './arabicProofreader.ts';

export interface QualityEvaluation {
  score: number;
  passed: boolean;
  needsRetry: boolean;
  dimensions: {
    meaningPreservation: number;
    factFidelity: number;
    deduplication: number;
    spelling: number;
    taskCompliance: number;
  };
  criticalIssues: string[];
  notes: string[];
}

function extractCriticalFactTokens(text: string): string[] {
  const facts = new Set<string>();
  // Dates like 2026/02/10 or 15/3/2026
  const dates = text.match(/\b\d{1,4}\s*[/-]\s*\d{1,2}\s*[/-]\s*\d{1,4}\b/g) || [];
  for (const d of dates) facts.add(d.replace(/\s+/g, ''));

  // Western numbers >= 3 digits (employee IDs, book numbers, amounts, vehicle plates)
  const nums = text.match(/(?<!\d)\d[\d,]{2,}(?!\d)/g) || [];
  for (const n of nums) {
    facts.add(n.replace(/,/g, ''));
  }

  return Array.from(facts);
}

function normalizeDigitsOnly(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/,/g, '')
    .replace(/\s+/g, '');
}

export function evaluateOutputQuality(params: {
  intent: 'write' | 'fix' | 'refine' | 'followup' | 'question';
  originalInput: string;
  outputText: string;
  isGeneralQuestion?: boolean;
}): QualityEvaluation {
  const input = (params.originalInput || '').trim();
  const output = (params.outputText || '').trim();
  const criticalIssues: string[] = [];
  const notes: string[] = [];

  if (!output) {
    return {
      score: 0,
      passed: false,
      needsRetry: true,
      dimensions: {
        meaningPreservation: 0,
        factFidelity: 0,
        deduplication: 0,
        spelling: 0,
        taskCompliance: 0,
      },
      criticalIssues: ['الناتج فارغ.'],
      notes: [],
    };
  }

  // 1. Fact fidelity (dates, IDs, book numbers, amounts, vehicle plates)
  let factFidelity = 100;
  if (params.intent === 'fix' || params.intent === 'refine') {
    const inputFacts = extractCriticalFactTokens(input);
    const normOutDigits = normalizeDigitsOnly(output);
    for (const f of inputFacts) {
      const nf = normalizeDigitsOnly(f);
      if (nf && !normOutDigits.includes(nf)) {
        factFidelity -= 30;
        criticalIssues.push(`فُقد رقم أو تاريخ مهم من النص الأصلي: ${f}`);
      }
    }
  }
  factFidelity = Math.max(0, factFidelity);

  // 2. Meaning preservation & anti-hallucination length check (for fix tasks)
  let meaningPreservation = 100;
  if (params.intent === 'fix') {
    const inCompact = input.replace(/\s+/g, '').length;
    const outCompact = output.replace(/\s+/g, '').length;
    if (inCompact >= 20 && outCompact > inCompact * 1.9) {
      meaningPreservation = 45;
      notes.push('النص الناتج أطول بكثير من النص الأصلي في مهمة تصحيح فقط.');
    } else if (inCompact >= 20 && outCompact < inCompact * 0.4) {
      meaningPreservation = 35;
      criticalIssues.push('حدث حذف مفرط في طول النص مقارنة بالأصل.');
    }
  }

  // 3. Residual unintentional repetition check
  let deduplication = 100;
  const dedupCheck = removeUnintentionalRepetitions(output);
  if (dedupCheck !== output) {
    deduplication = 60;
    notes.push('ما زال النص يحتوي على تكرار غير مقصود.');
  }

  // 4. Residual obvious spelling/phonetic check
  let spelling = 100;
  const residualCheck = proofreadArabicOutput(output, {
    mode: params.intent === 'fix' ? 'free_text' : 'general',
    addTerminalPunctuation: false,
  });
  const nonPunctRules = residualCheck.appliedRules.filter(
    (r) => !/ترقيم|مسافات|تفقيط|مبلغ|عملة/.test(r),
  );
  if (nonPunctRules.length > 0) {
    spelling = Math.max(40, 100 - nonPunctRules.length * 15);
    notes.push(`تبقّت ملاحظات إملائية أو نحوية بسيطة (${nonPunctRules.slice(0, 2).join('، ')}).`);
  }

  // 5. Task compliance
  let taskCompliance = 100;
  if (
    params.intent === 'fix' &&
    /^(?:إلى\s*\/|الموضوع\s*\/|السيد\s+.*المحترم\s*\n\s*تحية طيبة)/m.test(output) &&
    !/(?:إلى\s*\/|الموضوع\s*\/|تحية طيبة)/.test(input)
  ) {
    taskCompliance = 50;
    criticalIssues.push('أضاف المحرك ترويسة كتاب رسمي رغم أن المطلوب تصحيح النص فقط.');
  }
  if (params.intent === 'fix' && /^(?:لا يمكن|عذراً|بصفتي مساعد)/.test(output)) {
    taskCompliance = 30;
    criticalIssues.push('عاد الرد بعبارة اعتذار بدلاً من تصحيح النص.');
  }

  const score = Math.round(
    factFidelity * 0.3 +
      meaningPreservation * 0.25 +
      deduplication * 0.15 +
      spelling * 0.15 +
      taskCompliance * 0.15,
  );
  const passed = score >= 70 && criticalIssues.length === 0;
  const needsRetry =
    criticalIssues.length > 0 || (params.intent === 'fix' && deduplication < 70);

  return {
    score,
    passed,
    needsRetry,
    dimensions: {
      meaningPreservation,
      factFidelity,
      deduplication,
      spelling,
      taskCompliance,
    },
    criticalIssues,
    notes,
  };
}
