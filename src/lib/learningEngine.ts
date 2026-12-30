/**
 * Shared Continuous Learning Engine for «سَديد».
 * Pure TypeScript module (browser + Node safe, zero side effects).
 *
 * Design principles:
 * - Never treat every user edit as a general rule.
 * - Classify every edit into one of the 9 canonical categories.
 * - Strictly isolate entity/number/date edits (never over-generalize them).
 * - Require recurring evidence + safety regression test pass before promoting rules.
 * - Keep personal preferences isolated from owner-approved global rules.
 */

export type LearningEditType =
  | 'spelling'
  | 'grammar'
  | 'deduplication'
  | 'terminology'
  | 'phrasing'
  | 'boilerplate'
  | 'name_or_number'
  | 'formatting'
  | 'one_off_non_rule';

export const EDIT_TYPE_LABELS: Record<LearningEditType, string> = {
  spelling: 'تصحيح إملائي',
  grammar: 'تصحيح نحوي',
  deduplication: 'حذف تكرار',
  terminology: 'تعديل مصطلح',
  phrasing: 'تحسين صياغة',
  boilerplate: 'تعديل كليشة إدارية',
  name_or_number: 'تصحيح اسم أو رقم',
  formatting: 'تغيير تنسيق',
  one_off_non_rule: 'تعديل خاص لا يمثل قاعدة عامة',
};

export type LearningCategory =
  | 'linguistic'
  | 'administrative'
  | 'terminology'
  | 'style'
  | 'correction_example'
  | 'rule';

export const LEARNING_CATEGORY_LABELS: Record<LearningCategory, string> = {
  linguistic: 'ذاكرة لغوية',
  administrative: 'ذاكرة إدارية',
  terminology: 'مصطلحات معتمدة',
  style: 'تفضيلات أسلوب',
  correction_example: 'تصحيح سابق',
  rule: 'قاعدة عامة',
};

export type LearningScope = 'personal' | 'global';
export type LearningStatus = 'pending' | 'active' | 'rejected' | 'disabled';

export const LEARNING_STATUS_LABELS: Record<LearningStatus, string> = {
  pending: 'بانتظار الاعتماد',
  active: 'نشط',
  rejected: 'مرفوض',
  disabled: 'معطّل',
};

export interface LearningCaseRecord {
  id: string;
  ownerId: string;
  taskType: string;
  originalText: string;
  suggestedText: string;
  approvedText: string;
  errorTypes: string[];
  editType: LearningEditType;
  category: LearningCategory;
  diffSummary: string;
  confidence: number;
  notes: string;
  createdAt: string;
}

export interface RuleTestReport {
  passed: boolean;
  reasons: string[];
  sampleHits: number;
  collateralHits: number;
  testedAt: string;
}

export interface LearnedRuleRecord {
  id: string;
  ownerId: string;
  scope: LearningScope;
  category: LearningCategory;
  editType: LearningEditType;
  sourcePattern: string;
  targetReplacement: string;
  rationale: string;
  status: LearningStatus;
  evidenceCount: number;
  confidence: number;
  usageCount: number;
  conflictFlag: boolean;
  testPassed: boolean;
  testReport: RuleTestReport | null;
  createdAt: string;
  updatedAt: string;
  approvedBy: string | null;
}

export interface LearnedTermRecord {
  id: string;
  ownerId: string;
  scope: LearningScope;
  term: string;
  preferredForm: string;
  domain: string;
  status: LearningStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LearningSettingsRecord {
  ownerId: string;
  autoLearnEnabled: boolean;
  updatedAt: string;
}

export interface LearningReplacementCandidate {
  sourcePattern: string;
  targetReplacement: string;
  editType: LearningEditType;
  category: LearningCategory;
  rationale: string;
}

export interface EditClassificationResult {
  editType: LearningEditType;
  category: LearningCategory;
  errorTypes: string[];
  diffSummary: string;
  confidence: number;
  generalizable: boolean;
  candidates: LearningReplacementCandidate[];
}

const PROTECTED_ENTITY_FRAGMENTS = [
  'العتبة الحسينية المقدسة',
  'الأمانة العامة للعتبة الحسينية المقدسة',
  'قسم دار القرآن الكريم',
  'دار القرآن الكريم',
  'الرقم الوظيفي',
  'السماحة',
  'المتولي الشرعي',
  'الأمين العام',
  'نائب الأمين العام',
  'ق.ظ',
  'ب.ظ',
];

// Clean baseline sentences used as regression checks to ensure a learned rule causes zero collateral damage
const CLEAN_REGRESSION_SENTENCES: ReadonlyArray<string> = [
  'يرجى التفضل بالموافقة على منح المنتسب إجازة اعتيادية لمدة يومين اعتباراً من يوم الأحد الموافق 15/3/2026.',
  'إشارة إلى كتابكم ذي العدد 400 في 2026/02/10، باشر السيد علي طالب موسى جاسم في مقر عمله ق.ظ.',
  'نرفق لكم الموقف اليومي الخاص بالسادة المسؤولين ليوم الأربعاء الموافق 2026/03/18، للتفضل بالعلم مع التقدير.',
  'تقرر صرف مبلغ (500,000) خمسمائة ألف دينار لغرض صيانة الأجهزة المكتبية في قسم دار القرآن الكريم.',
  'للتفضل بالعلم والاطلاع واتخاذ ما يلزم بصدد الموضوع أعلاه، مع فائق التقدير والاحترام.',
];

// Ambiguous short particles/pronouns that must never be turned into blind replacement rules
const UNSAFE_GLOBAL_SOURCES = new Set([
  'في',
  'من',
  'إلى',
  'الى',
  'على',
  'علي',
  'عن',
  'مع',
  'أن',
  'ان',
  'لا',
  'ما',
  'هو',
  'هي',
  'تم',
  'قد',
  'و',
  'أو',
  'او',
  'كل',
  'هذا',
  'هذه',
  'ذلك',
  'يوم',
  'سنة',
  'عدد',
  'رقم',
  'مبلغ',
  'السيد',
  'الست',
]);

const BOILERPLATE_MARKERS = [
  'يرجى التفضل',
  'نرجو التفضل',
  'للتفضل بالعلم',
  'للتفضل بالاطلاع',
  'إشارة إلى',
  'إلحاقاً بكتابنا',
  'بناءً على',
  'استناداً إلى',
  'مع التقدير',
  'مع فائق التقدير',
  'والاحترام',
  'تقرر',
  'نود إعلامكم',
  'نرفق لكم',
  'طياً',
  'مقر عمله',
  'اتخاذ ما يلزم',
];

function stripDiacriticsAndFold(s: string): string {
  return s
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForFormatCheck(s: string): string {
  return s
    .replace(/[\s،.؛؟!:«»()[\]{}"'ـ]+/g, '')
    .trim();
}

function tokenizeWords(s: string): string[] {
  return s
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^[،.؛؟!:«»()[\]{}"']+|[،.؛؟!:«»()[\]{}"']+$/g, ''))
    .filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

interface DiffChunk {
  removed: string[];
  added: string[];
  beforeIndex: number;
}

/**
 * Lightweight LCS-based word diff (handles realistic administrative text lengths smoothly).
 */
function computeWordDiffChunks(beforeTokens: string[], afterTokens: string[]): DiffChunk[] {
  // Trim common prefix & suffix first for O(1) fast path
  let start = 0;
  while (
    start < beforeTokens.length &&
    start < afterTokens.length &&
    beforeTokens[start] === afterTokens[start]
  ) {
    start++;
  }
  let endB = beforeTokens.length;
  let endA = afterTokens.length;
  while (
    endB > start &&
    endA > start &&
    beforeTokens[endB - 1] === afterTokens[endA - 1]
  ) {
    endB--;
    endA--;
  }

  const bSlice = beforeTokens.slice(start, endB);
  const aSlice = afterTokens.slice(start, endA);

  if (bSlice.length === 0 && aSlice.length === 0) return [];
  if (bSlice.length > 80 || aSlice.length > 80) {
    return [{ removed: bSlice, added: aSlice, beforeIndex: start }];
  }

  const m = bSlice.length;
  const n = aSlice.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (bSlice[i] === aSlice[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const chunks: DiffChunk[] = [];
  let i = 0;
  let j = 0;
  let curRem: string[] = [];
  let curAdd: string[] = [];
  let curIdx = start;

  const flush = () => {
    if (curRem.length > 0 || curAdd.length > 0) {
      chunks.push({ removed: curRem, added: curAdd, beforeIndex: curIdx });
      curRem = [];
      curAdd = [];
    }
  };

  while (i < m && j < n) {
    if (bSlice[i] === aSlice[j]) {
      flush();
      i++;
      j++;
      curIdx = start + i;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      if (curRem.length === 0 && curAdd.length === 0) curIdx = start + i;
      curRem.push(bSlice[i]);
      i++;
    } else {
      if (curRem.length === 0 && curAdd.length === 0) curIdx = start + i;
      curAdd.push(aSlice[j]);
      j++;
    }
  }
  while (i < m) {
    if (curRem.length === 0 && curAdd.length === 0) curIdx = start + i;
    curRem.push(bSlice[i++]);
  }
  while (j < n) {
    if (curRem.length === 0 && curAdd.length === 0) curIdx = start + i;
    curAdd.push(aSlice[j++]);
  }
  flush();
  return chunks;
}

function hasDigitsOrDates(text: string): boolean {
  return /[\d٠-٩]/.test(text);
}

function containsProtectedEntity(text: string): boolean {
  return PROTECTED_ENTITY_FRAGMENTS.some((frag) => text.includes(frag));
}

function looksLikeBoilerplate(text: string): boolean {
  return BOILERPLATE_MARKERS.some((marker) => text.includes(marker));
}

function isSafeCandidatePair(source: string, target: string): boolean {
  const s = source.trim();
  const t = target.trim();
  if (!s || !t || s === t) return false;
  if (s.length < 2 || t.length < 2) return false;
  if (s.length > 48 || t.length > 64) return false;
  if (hasDigitsOrDates(s) || hasDigitsOrDates(t)) return false;
  if (UNSAFE_GLOBAL_SOURCES.has(s)) return false;
  if (containsProtectedEntity(s) || containsProtectedEntity(t)) return false;
  const sWords = tokenizeWords(s);
  const tWords = tokenizeWords(t);
  if (sWords.length > 3 || tWords.length > 4) return false;
  if (sWords.length === 0 || tWords.length === 0) return false;
  // Never replace punctuation-only tokens
  if (!/[\u0621-\u064A]/.test(s) || !/[\u0621-\u064A]/.test(t)) return false;
  return true;
}

/**
 * Classifies a user's approved edit relative to the assistant's suggested text
 * (or the original text if no suggestion existed) into one of the 9 required categories.
 */
export function classifyUserEdit(params: {
  originalText: string;
  suggestedText: string;
  approvedText: string;
  taskType?: string;
}): EditClassificationResult {
  const baseline = (params.suggestedText || params.originalText || '').trim();
  const approved = (params.approvedText || '').trim();

  if (!approved || baseline === approved) {
    return {
      editType: 'one_off_non_rule',
      category: 'correction_example',
      errorTypes: [],
      diffSummary: 'لا يوجد تعديل على النص المعتمد.',
      confidence: 0,
      generalizable: false,
      candidates: [],
    };
  }

  // 1. Pure formatting / punctuation / whitespace change
  if (normalizeForFormatCheck(baseline) === normalizeForFormatCheck(approved)) {
    return {
      editType: 'formatting',
      category: 'style',
      errorTypes: ['formatting', 'punctuation'],
      diffSummary: 'تغيير في علامات الترقيم أو المسافات والتنسيق فقط.',
      confidence: 90,
      generalizable: false,
      candidates: [],
    };
  }

  const beforeTokens = tokenizeWords(baseline);
  const afterTokens = tokenizeWords(approved);
  const chunks = computeWordDiffChunks(beforeTokens, afterTokens);

  const removedAll = chunks.flatMap((c) => c.removed);
  const addedAll = chunks.flatMap((c) => c.added);

  // 2. Check if edit touches digits, IDs, dates, book numbers, or amounts -> NEVER generalize!
  if (
    hasDigitsOrDates(removedAll.join(' ')) ||
    hasDigitsOrDates(addedAll.join(' '))
  ) {
    return {
      editType: 'name_or_number',
      category: 'correction_example',
      errorTypes: ['name_or_number'],
      diffSummary: 'تعديل خاص برقم أو تاريخ أو مبلغ أو معرّف وظيفي (لا يُعمَّم كقاعدة).',
      confidence: 95,
      generalizable: false,
      candidates: [],
    };
  }

  // 3. Pure deduplication (tokens only removed and each removed token still appears immediately nearby)
  if (addedAll.length === 0 && removedAll.length > 0) {
    const isDuplicateRemoval = chunks.every((c) => {
      const prev = beforeTokens[c.beforeIndex - 1];
      const next = beforeTokens[c.beforeIndex + c.removed.length];
      return c.removed.every(
        (tok) =>
          (prev && stripDiacriticsAndFold(prev) === stripDiacriticsAndFold(tok)) ||
          (next && stripDiacriticsAndFold(next) === stripDiacriticsAndFold(tok)) ||
          c.removed.filter((x) => stripDiacriticsAndFold(x) === stripDiacriticsAndFold(tok)).length > 1,
      );
    });
    if (isDuplicateRemoval) {
      return {
        editType: 'deduplication',
        category: 'linguistic',
        errorTypes: ['deduplication'],
        diffSummary: `حذف تكرار غير مقصود (${removedAll.slice(0, 3).join(' ')}).`,
        confidence: 92,
        generalizable: false, // handled structurally by deduplicator
        candidates: [],
      };
    }
  }

  // 4. Detect proper-name / single-case edits (e.g. preceded by السيد/الست/السائق/المنتسب or 3+ word person name)
  const precedesPersonTitle = chunks.some((c) => {
    const prev = beforeTokens[c.beforeIndex - 1] ?? '';
    return /^(?:السيد|الست|الدكتور|الشيخ|السائق|القارئ|المصور|للمنتسب|المنتسب|باسم)$/.test(prev);
  });
  if (
    precedesPersonTitle &&
    removedAll.length >= 2 &&
    addedAll.length >= 2 &&
    !looksLikeBoilerplate(removedAll.join(' ')) &&
    !looksLikeBoilerplate(addedAll.join(' '))
  ) {
    return {
      editType: 'name_or_number',
      category: 'correction_example',
      errorTypes: ['name_or_number'],
      diffSummary: 'تصحيح اسم شخص أو بيان خاص (محمي ولا يُعمَّم كقاعدة).',
      confidence: 88,
      generalizable: false,
      candidates: [],
    };
  }

  // 5. Large rewrite (> 60% of words changed or > 8 changed words in one block)
  const totalChanged = removedAll.length + addedAll.length;
  const maxLen = Math.max(beforeTokens.length, afterTokens.length, 1);
  if (
    chunks.some((c) => c.removed.length >= 7 || c.added.length >= 7) ||
    (maxLen >= 6 && totalChanged / maxLen > 0.75)
  ) {
    const isBoiler =
      looksLikeBoilerplate(addedAll.join(' ')) ||
      looksLikeBoilerplate(removedAll.join(' '));
    return {
      editType: isBoiler ? 'boilerplate' : 'phrasing',
      category: isBoiler ? 'administrative' : 'style',
      errorTypes: [isBoiler ? 'boilerplate' : 'phrasing'],
      diffSummary: isBoiler
        ? 'إعادة صياغة كليشة إدارية كاملة (مثال مرجعي).'
        : 'إعادة صياغة واسعة للنص (لا تُحوَّل إلى استبدال آلي مباشر).',
      confidence: 70,
      generalizable: false,
      candidates: [],
    };
  }

  // 6. Inspect small targeted chunks to distinguish spelling / grammar / terminology / boilerplate
  let spellingCount = 0;
  let grammarCount = 0;
  let terminologyCount = 0;
  let boilerplateCount = 0;
  const candidates: LearningReplacementCandidate[] = [];

  for (const chunk of chunks) {
    const src = chunk.removed.join(' ').trim();
    const tgt = chunk.added.join(' ').trim();
    if (!src || !tgt) continue;

    const srcFold = stripDiacriticsAndFold(src);
    const tgtFold = stripDiacriticsAndFold(tgt);

    // Check boilerplate phrase replacement
    if (
      (chunk.removed.length >= 2 || chunk.added.length >= 2) &&
      (looksLikeBoilerplate(src) || looksLikeBoilerplate(tgt))
    ) {
      boilerplateCount++;
      if (isSafeCandidatePair(src, tgt)) {
        candidates.push({
          sourcePattern: src,
          targetReplacement: tgt,
          editType: 'boilerplate',
          category: 'administrative',
          rationale: `تفضيل كليشة: «${src}» ← «${tgt}»`,
        });
      }
      continue;
    }

    // Single-word spelling/hamza/ta-marbuta/phonetic difference
    if (chunk.removed.length === 1 && chunk.added.length === 1) {
      const dist = levenshtein(src, tgt);
      const isGrammarSwap =
        (srcFold === 'تم' && tgtFold === 'تمت') ||
        (srcFold === 'تمت' && tgtFold === 'تم') ||
        (srcFold === 'ذي' && tgtFold === 'ذات') ||
        (srcFold === 'ذات' && tgtFold === 'ذي') ||
        (srcFold === 'علي' && tgtFold === 'علي') ||
        (src === 'علي' && tgt === 'على') ||
        (src === 'الي' && tgt === 'إلى') ||
        (src.endsWith('ون') && tgt.endsWith('ين') && src.slice(0, -2) === tgt.slice(0, -2)) ||
        (src.endsWith('ين') && tgt.endsWith('ون') && src.slice(0, -2) === tgt.slice(0, -2));

      if (isGrammarSwap) {
        grammarCount++;
      } else if (srcFold === tgtFold || dist <= 2) {
        spellingCount++;
        if (isSafeCandidatePair(src, tgt)) {
          candidates.push({
            sourcePattern: src,
            targetReplacement: tgt,
            editType: 'spelling',
            category: 'linguistic',
            rationale: `تصحيح إملائي: «${src}» ← «${tgt}»`,
          });
        }
      } else {
        terminologyCount++;
        if (isSafeCandidatePair(src, tgt)) {
          candidates.push({
            sourcePattern: src,
            targetReplacement: tgt,
            editType: 'terminology',
            category: 'terminology',
            rationale: `مصطلح معتمد: «${src}» ← «${tgt}»`,
          });
        }
      }
      continue;
    }

    // Short 2-3 word phrase terminology/phrasing tweak
    if (chunk.removed.length <= 3 && chunk.added.length <= 3) {
      terminologyCount++;
      if (isSafeCandidatePair(src, tgt)) {
        candidates.push({
          sourcePattern: src,
          targetReplacement: tgt,
          editType: 'terminology',
          category: 'terminology',
          rationale: `صيغة مفضلة: «${src}» ← «${tgt}»`,
        });
      }
    }
  }

  // Decide dominant edit type
  let editType: LearningEditType = 'one_off_non_rule';
  let category: LearningCategory = 'correction_example';
  let confidence = 55;

  if (boilerplateCount > 0 && boilerplateCount >= terminologyCount) {
    editType = 'boilerplate';
    category = 'administrative';
    confidence = 80;
  } else if (spellingCount > 0 && spellingCount >= grammarCount && spellingCount >= terminologyCount) {
    editType = 'spelling';
    category = 'linguistic';
    confidence = 86;
  } else if (grammarCount > 0 && grammarCount >= terminologyCount) {
    editType = 'grammar';
    category = 'linguistic';
    confidence = 82;
  } else if (terminologyCount > 0) {
    editType = 'terminology';
    category = 'terminology';
    confidence = 76;
  } else if (chunks.length > 0) {
    editType = 'phrasing';
    category = 'style';
    confidence = 65;
  }

  const summaryParts = chunks.slice(0, 3).map((c) => {
    const r = c.removed.join(' ');
    const a = c.added.join(' ');
    if (r && a) return `«${r}» ← «${a}»`;
    if (a) return `إضافة «${a}»`;
    return `حذف «${r}»`;
  });

  return {
    editType,
    category,
    errorTypes: [editType],
    diffSummary: summaryParts.join(' | ') || 'تعديل معتمد.',
    confidence,
    generalizable: candidates.length > 0,
    candidates,
  };
}

/**
 * Safety & regression test gate run BEFORE activating a candidate learned rule.
 */
export function testCandidateRule(
  rule: { sourcePattern: string; targetReplacement: string; editType?: LearningEditType },
  exampleCases: ReadonlyArray<{ originalText: string; approvedText: string }> = [],
): RuleTestReport {
  const reasons: string[] = [];
  const src = (rule.sourcePattern || '').trim();
  const tgt = (rule.targetReplacement || '').trim();
  const now = new Date().toISOString();

  if (!src || !tgt) {
    return {
      passed: false,
      reasons: ['النص المصدر أو البديل فارغ.'],
      sampleHits: 0,
      collateralHits: 0,
      testedAt: now,
    };
  }
  if (src === tgt) {
    return {
      passed: false,
      reasons: ['النص المصدر مطابق للنص البديل ولا يحدث أي فرق.'],
      sampleHits: 0,
      collateralHits: 0,
      testedAt: now,
    };
  }
  if (src.length < 2) {
    reasons.push('النص المصدر قصير جداً وقد يسبب استبدالاً خاطئاً.');
  }
  if (UNSAFE_GLOBAL_SOURCES.has(src)) {
    reasons.push(`الكلمة «${src}» حرف أو كلمة شائعة متعددة المعاني ولا يجوز تعميمها كاستبدال ثابت.`);
  }
  if (hasDigitsOrDates(src) || hasDigitsOrDates(tgt)) {
    reasons.push('لا يُسمح بأن تتضمن القواعد العامة أرقاماً أو تواريخ أو مبالغ.');
  }
  if (containsProtectedEntity(src) || containsProtectedEntity(tgt)) {
    reasons.push('لا يُسمح للقاعدة المتعلمة بتعديل الجهات أو الاختصارات الرسمية المحمية.');
  }

  const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?<![\\p{L}\\u064B-\\u0652\\u0640])${escaped}(?![\\p{L}\\u064B-\\u0652\\u0640])`, 'gu');

  let collateralHits = 0;
  for (const cleanSent of CLEAN_REGRESSION_SENTENCES) {
    rx.lastIndex = 0;
    if (rx.test(cleanSent)) {
      collateralHits++;
    }
  }
  if (collateralHits > 0) {
    reasons.push(`تسببت القاعدة بتغيير غير مرغوب في ${collateralHits} من الجمل الرسمية السليمة المرجعية.`);
  }

  let sampleHits = 0;
  for (const ex of exampleCases) {
    if (ex.originalText.includes(src) && ex.approvedText.includes(tgt)) {
      sampleHits++;
    }
  }

  return {
    passed: reasons.length === 0,
    reasons,
    sampleHits,
    collateralHits,
    testedAt: now,
  };
}

export function computeLearningConfidence(
  evidenceCount: number,
  editType: LearningEditType,
  testPassed: boolean,
  conflictFlag = false,
): number {
  let base =
    editType === 'spelling'
      ? 68
      : editType === 'grammar'
        ? 64
        : editType === 'boilerplate'
          ? 62
          : editType === 'terminology'
            ? 58
            : 40;
  const evidenceBoost = Math.min(28, Math.max(0, evidenceCount - 1) * 14);
  let score = base + evidenceBoost;
  if (!testPassed) score = Math.min(score, 35);
  if (conflictFlag) score = Math.min(score, 45);
  return Math.max(5, Math.min(99, Math.round(score)));
}

/**
 * Produces a lean, task-relevant prompt hint block from active learned rules & terms.
 */
export function buildCompactLearnedStylePrompt(
  rules: ReadonlyArray<LearnedRuleRecord>,
  terms: ReadonlyArray<LearnedTermRecord>,
  maxItems = 8,
): string {
  const lines: string[] = [];

  const activeTerms = terms
    .filter((t) => t.status === 'active' && t.term.trim() && t.preferredForm.trim())
    .slice(0, Math.ceil(maxItems / 2));
  for (const t of activeTerms) {
    lines.push(`- اعتمد المصطلح «${t.preferredForm}» بدلاً من «${t.term}».`);
  }

  const activeBoilerRules = rules
    .filter(
      (r) =>
        r.status === 'active' &&
        (r.editType === 'boilerplate' || r.editType === 'terminology' || r.editType === 'grammar'),
    )
    .slice(0, maxItems - lines.length);
  for (const r of activeBoilerRules) {
    lines.push(`- فضّل «${r.targetReplacement}» بدلاً من «${r.sourcePattern}».`);
  }

  if (lines.length === 0) return '';
  return `تفضيلات ومصطلحات معتمدة من التعلم المستمر:\n${lines.join('\n')}`;
}
