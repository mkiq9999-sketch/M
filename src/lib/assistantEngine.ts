import type {
  ExampleItem,
  MemoryStore,
  PatternMap,
  ScoredExample,
  StaffEntry,
} from '../types.ts';
import type { DateResolutionReport, DispatchCalculation } from './baghdadTime.ts';

export type TaskIntent = 'write' | 'fix' | 'refine' | 'followup' | 'question';

export type PositionReportScope = 'both' | 'managers' | 'staff';

export interface ResolvedPositionDate {
  weekdayName: string;
  dateFormatted: string;
}

export interface StaffMatch {
  queryPhrase: string;
  explicitTitle: string; // e.g. السائق, القارئ, المصور, الشيخ الدكتور, السيد, الست, ''
  preferredTitle: string; // title to actually print before the name
  hasRoleTitle: boolean; // true for السائق/القارئ/المصور/الشيخ/الدكتور/الحاج (do NOT prepend السيد)
  status: 'confirmed' | 'ambiguous' | 'duplicate_id';
  matched?: StaffEntry;
  candidates: StaffEntry[];
  formattedInline?: string;
}

export interface StaffResolutionReport {
  matches: StaffMatch[];
  confirmedMatches: StaffMatch[];
  ambiguousMatches: StaffMatch[];
  duplicateMatches: StaffMatch[];
  promptBlock: string;
}

export interface TemplateRetrievalResult {
  intent: TaskIntent;
  qcat: string | null;
  qtype: string;
  effCat: string | null;
  picked: ScoredExample[];
  patternPhrases: string[];
  patternCount: number;
  examplesPromptBlock: string;
  memoryPromptBlock: string;
}

export interface VerificationResult {
  passed: boolean;
  issues: string[];
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Arabic Normalization Helpers
// ---------------------------------------------------------------------------

export function normalizeArabic(input: string): string {
  return input
    .replace(/[\u064B-\u0652\u0640]/g, '') // diacritics & tatweel
    .replace(/عبد\s*الل(?:ـ|\.)+\.?/g, 'عبد الله')
    .replace(/الل(?:ـ|\.)+\.?/g, 'الله')
    .replace(/عبد(?=[أإآا])/g, 'عبد ') // عبدالامير -> عبد الامير
    .replace(/([أإآا])بو(?=[أإآا])/g, 'ابو ')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normGrams(s: string, n = 3): string[] {
  const t = ' ' + normalizeArabic(s) + ' ';
  const out: string[] = [];
  for (let i = 0; i <= t.length - n; i++) {
    out.push(t.slice(i, i + n));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Category & Type Detection (Enhanced so المواقف / موقف يومي / عمل صادر work!)
// ---------------------------------------------------------------------------

export const ENHANCED_CAT_KEYS: Array<[string, string[]]> = [
  ['الإيفادات', ['ايفاد', 'ايفاده', 'محفل', 'سفر', 'الي محافظه', 'زياره ميدانيه', 'ندوه', 'موفد']],
  ['المباشرات والانفكاكات', ['مباشر', 'مباشره', 'باشر', 'انفك', 'انفكاك']],
  ['المواقف', ['موقف يومي', 'الموقف اليومي', 'موقف', 'مواقف']],
  ['الصرف والمكافآت', ['صرف', 'مكافا', 'مكافاه', 'مكافئ', 'مبلغ', 'سلفه', 'دينار', 'مستحقات']],
  ['المخصصات', ['مخصص', 'مخصصات', 'زوجيه', 'طفل', 'شهاده', 'اطفال']],
  ['الإجازات', ['اجاز', 'اجازه', 'عمره', 'مرضيه', 'اعتياديه']],
  ['شراء وتجهيز وصيانة', ['شراء', 'تجهيز', 'صيانه', 'سبلت', 'اطار', 'تكييف', 'مواد', 'مستلزمات']],
  ['عمل صادر', ['عمل صادر', 'صادر', 'هامش']],
  ['تأييدات ومخاطبات', ['تاييد', 'نؤيد', 'شكر وتقدير']],
];

export const ENHANCED_TYPE_KEYS: Array<[string, string[]]> = [
  ['موقف يومي', ['موقف يومي', 'الموقف اليومي', 'مواقف اليوم', 'مواقف', 'المواقف', 'موقف المسؤولين', 'موقف الساده المسؤولين', 'موقف منتسب', 'موقف المنتسبين', 'موقف الاخوه', 'موقف الساده', 'بيان موقف', 'موقف']],
  ['انفكاك', ['انفكاك', 'انفك']],
  ['مباشرة', ['مباشره', 'مباشر', 'باشر']],
  ['تمديد', ['تمديد']],
  ['إيفاد', ['ايفاد', 'موفد']],
  ['مكافأة', ['مكافا', 'مكافاه', 'مكافئ']],
  ['شراء', ['شراء', 'اطار', 'تجهيز', 'صيانه']],
  ['تأييد', ['تاييد', 'نؤيد']],
  ['شكر وتقدير', ['شكر وتقدير', 'كتاب شكر']],
  ['مخصصات', ['مخصصات', 'مخصص']],
  ['إجازة', ['اجازه', 'اجاز']],
  ['راتب', ['راتب', 'رواتب']],
  ['أمر إداري', ['امر اداري']],
];

export function detectRequestCategory(req: string): string | null {
  const r = normalizeArabic(req);
  let best: string | null = null;
  let bestScore = 0;
  for (const [cat, keys] of ENHANCED_CAT_KEYS) {
    let sc = 0;
    for (const k of keys) {
      const nk = normalizeArabic(k);
      if (nk && r.includes(nk)) {
        sc += nk.includes(' ') ? 2 : 1;
      }
    }
    if (sc > bestScore) {
      bestScore = sc;
      best = cat;
    }
  }
  return best;
}

export function detectRequestType(req: string): string {
  const r = normalizeArabic(req);
  // Check more specific combos first
  if (r.includes('تمديد') && r.includes('ايفاد')) return 'تمديد';
  if (r.includes('تمديد') && r.includes('اجاز')) return 'تمديد';
  for (const [t, ks] of ENHANCED_TYPE_KEYS) {
    if (ks.some((k) => r.includes(normalizeArabic(k)))) return t;
  }
  return 'عام';
}

// ---------------------------------------------------------------------------
// Intent Classification (Strict separation: fix vs write vs refine vs followup vs question)
// ---------------------------------------------------------------------------

export function classifyIntent(
  userRequest: string,
  hasPreviousLetter: boolean,
): TaskIntent {
  const raw = userRequest.trim();
  const q = normalizeArabic(raw);

  // 1. Explicit Spell/Grammar Fix requests
  if (
    /^(تصحيح|صحح|صححلي|تدقيق املائي|التصحيح الاملائي|دقق)\b/.test(q) &&
    !/(اعداد كتاب|اكتب كتاب|صياغه كتاب|انشئ كتاب|كتاب ايفاد|كتاب مباشره|كتاب صرف)/.test(q)
  ) {
    return 'fix';
  }

  // 2. Explicit Style Refinement requests
  if (
    /(حسن صياغ|تحسين الصياغ|اعد صياغ|اعاده صياغ|صياغه افضل|اجعل الاسلوب|صغها بصوره رسميه|حسن اسلوب|حسن هذا الكتاب|حسن النص)/.test(q)
  ) {
    return 'refine';
  }

  // 3. Follow-up / Edit of previous letter (only if there IS a previous letter!)
  if (hasPreviousLetter) {
    const isShort = raw.length <= 160;
    const hasEditVerb =
      /(خليه|خليها|خلها|اجعله|اجعلها|اضف|ضيف|بدل|غير|عدل|احذف|شيل|ازل|انقص|نقص|زيد|ارفع|ضع|استبدل|اعد الكتاب|اعادة الكتاب|حوله الي|حولها الي|اكتبه بصيغه|اكتبها بصيغه|ارسلها مع|المدة تصبح|المدة صارت|خلي)/.test(q);
    const hasFollowupNoun =
      /(يومين|ثلاثه ايام|ثلاث ايام|اربعه ايام|خمسه ايام|يوم واحد|اسبوع|السائق|القاري|المصور|العجله|السياره|الاسم|الرقم|التاريخ|المحافظه|المبلغ|الغرض|السبب|العدد|بدل|باجر|بعد باجر|اليوم|غدا|الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه|السبت|الكتاب السابق|النسخه السابقه)/.test(q);

    // Explicitly modifying the previous letter
    if (isShort && hasEditVerb && hasFollowupNoun) {
      return 'followup';
    }
    if (
      /^(عدل|غير|بدل|اضف|ضيف|احذف|خليه|خليها|خلي|اجعله|استبدل|زيد|نقص|ارفع|الغي|شيل)\b/.test(q) &&
      raw.length <= 220
    ) {
      return 'followup';
    }
  }

  // 4. Greetings / General questions (NOT formal letters)
  const strongLetterKeywords =
    /(ايفاد|مباشره|مباشر|باشر|انفكاك|انفك|صرف|مكافاه|مكافا|مخصصات|اجازه|تاييد|شراء|تجهيز|صيانه|موقف يومي|موقف|مواقف|امر اداري|عمل صادر|كتاب شكر|شكر وتقدير|اعداد كتاب|اكتب كتاب|اكتب لي كتاب|صيغه كتاب|نموذج كتاب|مخاطبه رسميه|انشاء كتاب|سو كتاب|سوي كتاب|تمديد ايفاد|تمديد اجازه|نرفق لكم|يرجي التفضل|اشاره الي كتاب)/.test(q);

  if (!strongLetterKeywords) {
    if (
      /^(مرحبا|اهلا|السلام عليكم|وعليكم السلام|صباح الخير|مساء الخير|من انت|ما وظيفتك|من صنعك|شكرا|تسلم|جزاك الله|الله يعطيك العافيه|يعطيك العافيه)/.test(q) ||
      /^(كيف|لماذا|هل يمكنك|هل تستطيع|اشرح|ما هو|ما هي|ما معني|ما الفرق|كم عدد|متي|اين|اخبرني|عرفني)\b/.test(q) ||
      raw.endsWith('؟') ||
      raw.endsWith('?')
    ) {
      return 'question';
    }
  }

  // 5. Formal Letter Creation / Administrative Transaction
  if (
    /(اعداد كتاب|اكتب كتاب|اكتب لي كتاب|انشئ كتاب|سوي كتاب|سو كتاب|صياغه كتاب|كتاب رسمي|مخاطبه رسميه)/.test(q)
  ) {
    return 'write';
  }

  // Check if it's an already-written paragraph/letter sent directly WITHOUT a "write/create" command (plain spell correction mode!)
  const hasExplicitCreationCommand =
    /(اعداد|انشاء|اكتب|سوي|سو |اعمل|اصدر|جهز|حضر|اريد كتاب|اطلب كتاب|نحتاج كتاب|صيغه كتاب|نموذج كتاب)/.test(q);
  const hasStructuredDispatchShorthand =
    /^(ايفاد|مباشره|باشر|انفكاك|مواقف|المواقف|موقف|الموقف|صرف|مكافاه|شراء|تجهيز|تمديد|تاييد)\b/.test(q);
  const looksLikeAlreadyWrittenText =
    raw.length >= 30 &&
    !hasExplicitCreationCommand &&
    !hasStructuredDispatchShorthand &&
    /(يرجي التفضل|نرجو التفضل|اشاره الي|نود اعلامكم|نرفق لكم|تحيه طيبه|السلام عليكم ورحمه|تفضلوا|مع التقدير|المومأ اليه|للتفضل بالعلم|للتفضل بالاطلاع)/.test(q);

  // If the user literally pasted an existing paragraph/letter with typos (e.g. "يرجي التفضل بلموافقه علي ارسال الوفد..."), default to FIX!
  if (looksLikeAlreadyWrittenText) {
    return 'fix';
  }

  // Administrative request triggers (short/structured commands like "إيفاد مرتضى عبد الأمير...", "باشر المنتسب...", "موقف يومي...", "صرف مكافأة...")
  if (strongLetterKeywords) {
    return 'write';
  }

  // Default behavior: Spell, grammar & punctuation correction ONLY (preserve exact meaning, NO rewriting!)
  return 'fix';
}

// ---------------------------------------------------------------------------
// Staff Directory Parsing & Deterministic Matching
// ---------------------------------------------------------------------------

export function parseStaffDirectory(rawNames: string): StaffEntry[] {
  const lines = rawNames.split(/\r?\n/);
  const entries: StaffEntry[] = [];
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) return;
    const pipeParts = line.split('|').map((p) => p.trim());
    const parts =
      pipeParts.length >= 2
        ? pipeParts
        : line.split(/[,،]/).map((p) => p.trim());
    const name = (parts[0] ?? line).trim();
    const employeeId = (parts[1] ?? '').trim();
    const status =
      parts.slice(2).join(' | ').trim() || (employeeId ? 'مؤكد' : 'غير محدد');
    const needsReview =
      status.includes('تحقق_الرقم_مكرر') || status.includes('مكرر');
    entries.push({
      lineIndex: idx,
      name,
      employeeId,
      status,
      needsReview,
      raw: line,
    });
  });
  return entries;
}

const ROLE_TITLES = [
  'الشيخ الدكتور',
  'الدكتور الشيخ',
  'السائق',
  'سائق',
  'القارئ',
  'قارئ',
  'المصور',
  'مصور',
  'الحاج',
  'حاج',
  'الشيخ',
  'شيخ',
  'الدكتور',
  'دكتور',
  'الأستاذ',
  'أستاذ',
  'الاستاذ',
  'استاذ',
  'المحاسب',
  'محاسب',
  'المهندس',
  'مهندس',
];

const HONORIFIC_KEEP_TITLES = new Set([
  'السائق',
  'القارئ',
  'المصور',
  'الحاج',
  'الشيخ',
  'الدكتور',
  'الشيخ الدكتور',
  'الدكتور الشيخ',
  'المحاسب',
  'المهندس',
  'الأستاذ',
]);

const GENERIC_SKIP_TOKENS = new Set([
  'عبد',
  'ابو',
  'ام',
  'بن',
  'بنت',
  'الدين',
  'الله',
  'علي',
  'محمد',
  'احمد',
  'حسين',
  'حسن',
  'كاظم',
  'جاسم',
  'كريم',
  'عباس',
  'هادي',
  'مهدي',
  'سالم',
  'رضا',
  'حيدر',
  'فاطمه',
  'زهراء',
  'زينب',
  'نور',
  'صالح',
  'جواد',
  'امين',
  'سيد',
  'السيد',
  'الست',
  'ست',
  'الاخ',
  'اخ',
  'المنتسب',
  'منتسب',
  'الموظف',
  'موظف',
  'الساده',
  'ساده',
  'الي',
  'علي',
  'في',
  'من',
  'عن',
  'مع',
  'بعد',
  'قبل',
  'يوم',
  'لمده',
  'مده',
  'باجر',
  'اليوم',
  'غدا',
  'ايفاد',
  'مباشره',
  'باشر',
  'انفكاك',
  'صرف',
  'مكافاه',
  'موقف',
  'النجف',
  'كربلاء',
  'البصره',
  'بغداد',
  'واسط',
  'بابل',
  'محافظه',
  'الاشرف',
  'المقدسه',
  'فرع',
  'قسم',
  'دار',
  'القران',
  'الكريم',
  'الشؤون',
  'الاداريه',
  'الماليه',
  'كتاب',
  'امر',
  'اداري',
  'تاريخ',
  'بتاريخ',
  'انتهاء',
  'ايفاده',
  'اجازته',
  'العمل',
  'عمل',
  'لغرض',
  'المشاركه',
  'محفل',
  'قراني',
  'العجله',
  'عجله',
  'السياره',
  'سياره',
  'نوع',
  'رقم',
  'الرقم',
  'الوظيفي',
  'دينار',
  'الف',
  'مليون',
  'مبلغ',
  'قدرها',
  'قدره',
  'بسبب',
  'تثمين',
  'الجهود',
  'جهود',
  'التطوع',
  'ساعات',
  'عقد',
  'شهريا',
  'العتبه',
  'الحسينيه',
  'الشريف',
  'الصحن',
]);

function normalizeTitle(rawTitle: string): string {
  const n = normalizeArabic(rawTitle);
  if (n === 'الشيخ الدكتور' || n === 'الدكتور الشيخ') return 'الشيخ الدكتور';
  if (n === 'السايق' || n === 'سايق') return 'السائق';
  if (n === 'القاري' || n === 'قاري') return 'القارئ';
  if (n === 'المصور' || n === 'مصور') return 'المصور';
  if (n === 'الحاج' || n === 'حاج') return 'الحاج';
  if (n === 'الشيخ' || n === 'شيخ') return 'الشيخ';
  if (n === 'الدكتور' || n === 'دكتور') return 'الدكتور';
  if (n === 'الاستاذ' || n === 'استاذ') return 'الأستاذ';
  if (n === 'المحاسب' || n === 'محاسب') return 'المحاسب';
  if (n === 'المهندس' || n === 'مهندس') return 'المهندس';
  if (n === 'الست' || n === 'ست') return 'الست';
  if (n === 'السيد' || n === 'سيد') return 'السيد';
  return '';
}

function getEffectiveTitle(explicitTitle: string, staffName: string): {
  title: string;
  hasRoleTitle: boolean;
} {
  const normName = normalizeArabic(staffName);
  const normExplicit = normalizeTitle(explicitTitle);

  // Special honorific rule: خير الدين is الشيخ الدكتور (unless overridden by a functional role like السائق/المصور/القارئ)
  if (normName.includes('خير الدين')) {
    if (normExplicit === 'السائق' || normExplicit === 'المصور' || normExplicit === 'القارئ') {
      return { title: normExplicit, hasRoleTitle: true };
    }
    return { title: 'الشيخ الدكتور', hasRoleTitle: true };
  }

  // If explicit role title (السائق / القارئ / المصور / الشيخ / الدكتور / الحاج / إلخ) keep it and do NOT add السيد!
  if (normExplicit && HONORIFIC_KEEP_TITLES.has(normExplicit)) {
    return { title: normExplicit, hasRoleTitle: true };
  }

  if (normExplicit === 'الست') {
    return { title: 'الست', hasRoleTitle: false };
  }

  // Default: السيد
  return { title: 'السيد', hasRoleTitle: false };
}

function formatNameForDisplay(rawName: string): string {
  // Fix display of truncated "عبد اللـ.." ONLY for presentation without altering the staff directory file
  return rawName
    .replace(/عبد\s*الل(?:ـ|\.)+\.?/g, 'عبد الله')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildTokenSpans(text: string): Array<{ raw: string; norm: string; start: number; end: number }> {
  const spans: Array<{ raw: string; norm: string; start: number; end: number }> = [];
  const regex = /[\p{L}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const raw = m[0];
    const norm = normalizeArabic(raw);
    if (norm) {
      spans.push({ raw, norm, start: m.index, end: m.index + raw.length });
    }
  }
  return spans;
}

function findPrecedingTitle(tokens: Array<{ raw: string; norm: string }>, startIdx: number): string {
  if (startIdx >= 2) {
    const pair = `${tokens[startIdx - 2].norm} ${tokens[startIdx - 1].norm}`;
    if (pair === 'الشيخ الدكتور' || pair === 'الدكتور الشيخ') {
      return 'الشيخ الدكتور';
    }
  }
  if (startIdx >= 1) {
    const prev = tokens[startIdx - 1].raw;
    const prevNorm = tokens[startIdx - 1].norm;
    for (const rt of ROLE_TITLES) {
      if (prevNorm === normalizeArabic(rt)) return normalizeTitle(rt);
    }
    if (prevNorm === 'الست' || prevNorm === 'ست') return 'الست';
    if (prevNorm === 'السيد' || prevNorm === 'سيد') return 'السيد';
    // Strip Arabic prepositions attached to title (using normalized forms where ئ -> ي and ة -> ه!)
    if (/^(للسيد|والسيد|بالسيد|فالسيد)$/.test(prevNorm)) return 'السيد';
    if (/^(للست|والست|بالست|فالست)$/.test(prevNorm)) return 'الست';
    if (/^(للسايق|والسايق|بالسايق|فالسايق|سايق|السايق)$/.test(prevNorm)) return 'السائق';
    if (/^(للقاري|والقاري|بالقاري|فالقاري|قاري|القاري)$/.test(prevNorm)) return 'القارئ';
    if (/^(للمصور|والمصور|بالمصور|فالمصور|مصور|المصور)$/.test(prevNorm)) return 'المصور';
    if (/^(للشيخ|والشيخ|بالشيخ|فالشيخ|شيخ|الشيخ)$/.test(prevNorm)) return 'الشيخ';
    if (/^(للدكتور|والدكتور|بالدكتور|فالدكتور|دكتور|الدكتور)$/.test(prevNorm)) return 'الدكتور';
    if (/^(للحاج|والحاج|بالحاج|فالحاج|حاج|الحاج)$/.test(prevNorm)) return 'الحاج';
    if (/^(للمهندس|والمهندس|بالمهندس|مهندس|المهندس)$/.test(prevNorm)) return 'المهندس';
    if (/^(للمحاسب|والمحاسب|بالمحاسب|محاسب|المحاسب)$/.test(prevNorm)) return 'المحاسب';
    if (prev.startsWith('ل') && normalizeTitle(prev.slice(1))) return normalizeTitle(prev.slice(1));
  }
  return '';
}

function normalizeStaffTokens(staffName: string): string[] {
  return normalizeArabic(staffName).split(' ').filter(Boolean);
}

/**
 * Matches an ordered window of query tokens against a staff entry's normalized tokens.
 * Returns score (>0) if matched, 0 otherwise.
 */
function scoreTokenMatch(queryTokens: string[], staffTokens: string[]): number {
  if (queryTokens.length === 0 || staffTokens.length === 0) return 0;

  const qNorm = queryTokens.join(' ');
  const sNorm = staffTokens.join(' ');

  // Exact full match
  if (qNorm === sNorm) return 100 + staffTokens.length;

  // Query starts with exact consecutive prefix of staffTokens
  if (queryTokens.length >= 2) {
    // Allow prefix match with exact tokens (e.g. "مرتضى عبد الامير" -> matches "مرتضى عبد الامير جواد جمال الدين")
    if (sNorm.startsWith(qNorm + ' ') || sNorm === qNorm) {
      return 80 + queryTokens.length * 5;
    }
    // Also allow consecutive subsequence starting at index 0 after normalization of first token prefix (e.g. "لمرتضى" / "بمرتضى")
    const firstQ = queryTokens[0];
    if (
      firstQ.length >= 4 &&
      (firstQ.startsWith('ل') || firstQ.startsWith('ب') || firstQ.startsWith('و') || firstQ.startsWith('ف')) &&
      firstQ.slice(1) === staffTokens[0]
    ) {
      const alt = [firstQ.slice(1), ...queryTokens.slice(1)].join(' ');
      if (sNorm.startsWith(alt + ' ') || sNorm === alt) {
        return 75 + queryTokens.length * 5;
      }
    }
    // Subsequence match (2+ tokens in order, first token matches index 0 or compound name)
    if (
      queryTokens.length >= 2 &&
      queryTokens[0] === staffTokens[0] &&
      queryTokens[1] === staffTokens[1]
    ) {
      let idx = 0;
      let allFound = true;
      for (const qt of queryTokens) {
        const pos = staffTokens.indexOf(qt, idx);
        if (pos === -1) {
          allFound = false;
          break;
        }
        idx = pos + 1;
      }
      if (allFound) return 60 + queryTokens.length * 4;
    }
  }

  // Unique 2-token compound (like "خير الدين") or 3+ tokens inside staff name
  if (queryTokens.length === 2 && sNorm.includes(qNorm)) {
    // Must not be just "عبد الله" or "محمد علي" matching everyone
    const bothGeneric = queryTokens.every((t) => GENERIC_SKIP_TOKENS.has(t));
    if (!bothGeneric) {
      return 50 + queryTokens.length * 3;
    }
  }

  return 0;
}

export function resolveStaffMentions(
  text: string,
  rawNames: string,
): StaffResolutionReport {
  const entries = parseStaffDirectory(rawNames);
  if (!entries.length || !text.trim()) {
    return {
      matches: [],
      confirmedMatches: [],
      ambiguousMatches: [],
      duplicateMatches: [],
      promptBlock: '',
    };
  }

  const parsedEntries = entries.map((entry) => ({
    entry,
    tokens: normalizeStaffTokens(entry.name),
    normFull: normalizeArabic(entry.name),
  }));

  const spans = buildTokenSpans(text);
  // Pre-clean leading conjunction/preposition tokens like "و", "للسيد" stay in spans for title lookup
  const usedIndices = new Set<number>();
  const matches: StaffMatch[] = [];

  // Scan longest windows first (6 -> 5 -> 4 -> 3 -> 2 tokens)
  for (let winLen = 6; winLen >= 2; winLen--) {
    for (let i = 0; i <= spans.length - winLen; i++) {
      let overlaps = false;
      for (let k = i; k < i + winLen; k++) {
        if (usedIndices.has(k)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      const windowTokens = spans.slice(i, i + winLen).map((s) => s.norm);
      const firstRaw = spans[i].raw.replace(/[\u064B-\u0652\u0640]/g, '');
      // Skip if window starts or ends with a stopword/preposition/keyword (distinguish preposition على from first name علي!)
      if (
        firstRaw === 'على' ||
        firstRaw === 'وعلى' ||
        ['في', 'الي', 'من', 'عن', 'مع', 'لمده', 'يوم', 'تاريخ', 'بتاريخ', 'لغرض', 'بخصوص', 'بعد', 'قبل', 'مده', 'باجر', 'اليوم', 'غدا', 'ايفاد', 'مباشره', 'باشر', 'انفكاك', 'صرف', 'مكافاه', 'موقف', 'الرقم', 'الوظيفي', 'السيد', 'الست', 'الشيخ', 'الدكتور', 'السائق', 'القاري', 'المصور', 'المنتسب', 'الموظف', 'الموافق', 'الاحد', 'الاثنين', 'الثلاثاء', 'الاربعاء', 'الخميس', 'الجمعه', 'السبت'].includes(windowTokens[0])
      ) {
        continue;
      }
      if (
        ['في', 'الي', 'من', 'عن', 'مع', 'لمده', 'يوم', 'تاريخ', 'بتاريخ', 'لغرض', 'بخصوص', 'بعد', 'قبل', 'مده', 'باجر', 'اليوم', 'غدا', 'الرقم', 'الوظيفي', 'الموافق', 'نوع', 'عجله', 'بمبلغ', 'مبلغ', 'قدره', 'قدرها', 'بسبب', 'محافظه'].includes(windowTokens[windowTokens.length - 1])
      ) {
        continue;
      }

      // Skip windows that are all numbers
      if (windowTokens.every((t) => /^\d+$/.test(t))) continue;

      // Score against all staff entries
      const scored: Array<{ entry: StaffEntry; score: number }> = [];
      let topScore = 0;
      for (const pe of parsedEntries) {
        const sc = scoreTokenMatch(windowTokens, pe.tokens);
        if (sc > 0) {
          scored.push({ entry: pe.entry, score: sc });
          if (sc > topScore) topScore = sc;
        }
      }

      if (!scored.length) continue;

      // Keep top-scoring candidates (tie-break if exact full match exists)
      const best = scored
        .filter((x) => x.score >= topScore - 2)
        .map((x) => x.entry);

      // Deduplicate by raw name + id
      const uniqueCandidates: StaffEntry[] = [];
      const seenKey = new Set<string>();
      for (const c of best) {
        const key = `${c.name}|${c.employeeId}`;
        if (!seenKey.has(key)) {
          seenKey.add(key);
          uniqueCandidates.push(c);
        }
      }

      // Require >=2 non-trivial tokens OR an exact compound match (e.g. "خير الدين")
      const nonTrivialCount = windowTokens.filter((t) => !GENERIC_SKIP_TOKENS.has(t)).length;
      if (winLen === 2 && nonTrivialCount === 0 && uniqueCandidates.length > 2) {
        continue;
      }

      // For a 2-token match that matches more than 5 people, skip unless exact full name
      if (uniqueCandidates.length > 5) continue;

      // Mark indices as used so shorter sub-windows don't double-match
      for (let k = i; k < i + winLen; k++) {
        usedIndices.add(k);
      }

      const rawPhrase = text.slice(spans[i].start, spans[i + winLen - 1].end).trim();
      const explicitTitle = findPrecedingTitle(spans, i);

      if (uniqueCandidates.length === 1) {
        const entry = uniqueCandidates[0];
        const effTitle = getEffectiveTitle(explicitTitle, entry.name);
        const displayName = formatNameForDisplay(entry.name);
        if (entry.needsReview) {
          matches.push({
            queryPhrase: rawPhrase,
            explicitTitle,
            preferredTitle: effTitle.title,
            hasRoleTitle: effTitle.hasRoleTitle,
            status: 'duplicate_id',
            matched: entry,
            candidates: uniqueCandidates,
          });
        } else {
          matches.push({
            queryPhrase: rawPhrase,
            explicitTitle,
            preferredTitle: effTitle.title,
            hasRoleTitle: effTitle.hasRoleTitle,
            status: 'confirmed',
            matched: entry,
            candidates: uniqueCandidates,
            formattedInline: `${effTitle.title} (${displayName} / الرقم الوظيفي (${entry.employeeId}))`,
          });
        }
      } else {
        // Check if ALL candidates share the exact same confirmed ID (rare) or are truly ambiguous/duplicate
        const anyDuplicate = uniqueCandidates.some((c) => c.needsReview);
        const effTitle = getEffectiveTitle(explicitTitle, uniqueCandidates[0].name);
        matches.push({
          queryPhrase: rawPhrase,
          explicitTitle,
          preferredTitle: effTitle.title,
          hasRoleTitle: effTitle.hasRoleTitle,
          status: anyDuplicate ? 'duplicate_id' : 'ambiguous',
          candidates: uniqueCandidates,
        });
      }
    }
  }

  // Deduplicate if the same confirmed employee matched twice in the same request
  const deduped: StaffMatch[] = [];
  const seenEmp = new Set<string>();
  for (const m of matches) {
    if (m.status === 'confirmed' && m.matched) {
      const k = m.matched.employeeId;
      if (seenEmp.has(k)) continue;
      seenEmp.add(k);
    }
    deduped.push(m);
  }

  const confirmedMatches = deduped.filter((m) => m.status === 'confirmed');
  const ambiguousMatches = deduped.filter((m) => m.status === 'ambiguous');
  const duplicateMatches = deduped.filter((m) => m.status === 'duplicate_id');

  const lines: string[] = [];
  if (deduped.length > 0) {
    lines.push('نتائج المطابقة الآلية الموثقة من دليل الموظفين المعتمد (إلزامية حرفياً — لا تختصر الاسم ولا تحذف الرقم الوظيفي):');
    for (const m of confirmedMatches) {
      if (!m.matched) continue;
      const displayName = formatNameForDisplay(m.matched.name);
      lines.push(
        `- طابق النص "${m.queryPhrase}" → يجب كتابته حصراً بالصيغة:\n  ${m.preferredTitle} (${displayName} / الرقم الوظيفي (${m.matched.employeeId}))` +
          (m.hasRoleTitle ? ' [احتفظ بهذه الصفة ولا تكتب كلمة السيد قبلها]' : ''),
      );
    }
    for (const m of duplicateMatches) {
      const list = m.candidates
        .map((c) => `${formatNameForDisplay(c.name)} (رقم مكرر قيد المراجعة: ${c.employeeId})`)
        .join(' | ');
      lines.push(
        `- تحذير مهم للنص "${m.queryPhrase}": السجل حالته (تحقق_الرقم_مكرر). يُمنع إدراج الرقم المكرر أو التخمين! اكتب الاسم دون رقم واطلب من المستخدم تأكيد الرقم الوظيفي الصحيح. السجلات: ${list}`,
      );
    }
    for (const m of ambiguousMatches) {
      const list = m.candidates
        .map((c) => `${formatNameForDisplay(c.name)} / الرقم الوظيفي (${c.employeeId})`)
        .join(' | ');
      lines.push(
        `- تنبيه تطابق متعدد للنص "${m.queryPhrase}": يوجد أكثر من موظف مطابق. لا تخمّن الرقم الوظيفي؛ اذكر للمستخدم الأسماء المطابقة واطلب التحديد: ${list}`,
      );
    }
  } else {
    // Also provide quick check for any short 1-word known names explicitly mentioned in user rules
    const normText = normalizeArabic(text);
    if (normText.includes('خير الدين')) {
      const khair = entries.find((e) => normalizeArabic(e.name).includes('خير الدين'));
      if (khair && !khair.needsReview) {
        const formatted = `الشيخ الدكتور (${formatNameForDisplay(khair.name)} / الرقم الوظيفي (${khair.employeeId}))`;
        confirmedMatches.push({
          queryPhrase: 'خير الدين',
          explicitTitle: 'الشيخ الدكتور',
          preferredTitle: 'الشيخ الدكتور',
          hasRoleTitle: true,
          status: 'confirmed',
          matched: khair,
          candidates: [khair],
          formattedInline: formatted,
        });
        lines.push('نتائج المطابقة الآلية الموثقة من دليل الموظفين المعتمد (إلزامية حرفياً):');
        lines.push(`- طابق النص "خير الدين" → يجب كتابته حصراً بالصيغة:\n  ${formatted}`);
      }
    }
  }

  return {
    matches: deduped.length > 0 ? deduped : confirmedMatches,
    confirmedMatches,
    ambiguousMatches,
    duplicateMatches,
    promptBlock: lines.join('\n'),
  };
}

// ---------------------------------------------------------------------------
// Clean Example Output (strips old chat chatter ONLY inside prompt context)
// ---------------------------------------------------------------------------

function cleanExampleForPrompt(out: string): string {
  let text = out.trim();
  // Remove trailing chat meta notes accidentally captured in old examples (e.g. "التصحيح والملاحظات:...")
  const metaMarkers = [
    /\n+\s*التصحيح والملاحظات\s*:[\s\S]*$/,
    /\n+\s*إذا تحتاجه بصيغة[\s\S]*$/,
    /\n+\s*اذا تحتاجه بصيغة[\s\S]*$/,
    /\n+\s*ملاحظة\s*:\s*تم[\s\S]*$/,
  ];
  for (const rx of metaMarkers) {
    text = text.replace(rx, '');
  }
  return text.trim();
}

// ---------------------------------------------------------------------------
// Smart Template & Knowledge Retrieval
// ---------------------------------------------------------------------------

export function retrieveTemplatesForRequest(
  userRequest: string,
  intent: TaskIntent,
  baseExamples: ExampleItem[],
  patterns: PatternMap,
  memory: MemoryStore,
  k = 6,
): TemplateRetrievalResult {
  const qcat = detectRequestCategory(userRequest);
  const qtype = detectRequestType(userRequest);

  // For pure spell correction or general questions, do NOT dump letter templates!
  if (intent === 'fix' || intent === 'question') {
    return {
      intent,
      qcat,
      qtype,
      effCat: null,
      picked: [],
      patternPhrases: [],
      patternCount: 0,
      examplesPromptBlock: '',
      memoryPromptBlock: buildMemoryPrompt(memory, null, qtype),
    };
  }

  // Merge user corrections (highest priority) + valid base examples from knowledgeBase.ts
  const validBase = baseExamples.filter((e) => e.out && e.out.length > 40);
  const extra: ExampleItem[] = memory.corrections.map((c) => ({
    id: c.id,
    cat: c.cat,
    type: c.type,
    req: c.request,
    out: c.right,
    boost: 0.45,
    source: 'تصحيح',
  }));
  const allItems = [...extra, ...validBase];

  // Build TF-IDF on 3-grams of req + type + cat so retrieval matches BOTH phrasing and letter type!
  const df = new Map<string, number>();
  const docCounts = allItems.map((e) => {
    const c = new Map<string, number>();
    const combined = `${e.type} ${e.cat} ${e.req}`;
    for (const g of normGrams(combined)) {
      c.set(g, (c.get(g) ?? 0) + 1);
    }
    for (const g of c.keys()) {
      df.set(g, (df.get(g) ?? 0) + 1);
    }
    return c;
  });

  const N = allItems.length;
  const idf = new Map<string, number>();
  for (const [g, count] of df) {
    idf.set(g, Math.log((N + 1) / (count + 1)) + 1);
  }

  const toVec = (counts: Map<string, number>) => {
    const v = new Map<string, number>();
    let norm = 0;
    for (const [g, tf] of counts) {
      const w = tf * (idf.get(g) ?? 1);
      v.set(g, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [g, w] of v) v.set(g, w / norm);
    return v;
  };

  const qCounts = new Map<string, number>();
  for (const g of normGrams(`${qtype} ${qcat ?? ''} ${userRequest}`)) {
    qCounts.set(g, (qCounts.get(g) ?? 0) + 1);
  }
  const qVec = toVec(qCounts);

  const scored = docCounts
    .map((dc, i) => {
      const v = toVec(dc);
      let dot = 0;
      for (const [g, x] of qVec) {
        dot += x * (v.get(g) ?? 0);
      }
      const item = allItems[i];
      const catMatch = Boolean(qcat && item.cat === qcat);
      const typeMatch = Boolean(qtype !== 'عام' && item.type === qtype);

      // Prefer rich templates with employee ID format / official openings
      const qualityBonus =
        (item.out.includes('الرقم الوظيفي') ? 0.08 : 0) +
        (item.out.length >= 100 && item.out.length <= 1400 ? 0.05 : 0) +
        (/^(يرجى التفضل|إشارةً? إلى|إلحاقاً|نرفق لكم|نود إعلامكم|نظراً|تقرر|باشر|انفك)/.test(item.out.trim()) ? 0.05 : 0) +
        // For daily report ("موقف يومي") strongly boost examples containing numbered items or بيان الموقف
        (qtype === 'موقف يومي' && (item.type === 'موقف يومي' || item.cat === 'المواقف') ? 0.45 : 0) +
        // For dispatch, prefer examples mentioning محافظة / يوم واحد / الرقم الوظيفي
        (qtype === 'إيفاد' && item.out.includes('إصدار أمر إداري بإيفاد') ? 0.14 : 0) +
        // For مباشرة, prefer actual مباشرة letters (not تمديد إجازة or unrelated)
        (qtype === 'مباشرة' && item.out.includes('باشر') ? 0.18 : 0) +
        // For انفكاك, prefer actual انفكاك letters
        (qtype === 'انفكاك' && item.out.includes('انفك') ? 0.18 : 0) +
        // For مكافأة/صرف, prefer letters mentioning صرف مكافأة / دينار
        (qtype === 'مكافأة' && item.out.includes('صرف مكاف') ? 0.18 : 0);

      // Penalize mismatched templates when a clear type was detected
      const mismatchPenalty =
        (qtype !== 'عام' && qtype === 'مباشرة' && !item.out.includes('باشر') ? -0.15 : 0) +
        (qtype !== 'عام' && qtype === 'انفكاك' && !item.out.includes('انفك') ? -0.15 : 0);

      const score =
        dot +
        (catMatch ? 0.18 : 0) +
        (typeMatch ? 0.28 : 0) +
        qualityBonus +
        mismatchPenalty +
        (item.boost ?? 0);

      return { i, sim: dot, catMatch, score, item };
    })
    .sort((a, b) => b.score - a.score);

  // Pick top k ensuring good representation of the detected type (allow up to 5 of same exact type!)
  const picked: ScoredExample[] = [];
  const typeCount = new Map<string, number>();
  for (const s of scored) {
    const t = s.item.type;
    const cap = qtype !== 'عام' && t === qtype ? 5 : 2;
    if ((typeCount.get(t) ?? 0) >= cap) continue;
    typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
    picked.push(s);
    if (picked.length === k) break;
  }

  let effCat = qcat;
  if (!effCat && picked.length > 0) {
    const counts: Record<string, number> = {};
    for (const p of picked) counts[p.item.cat] = (counts[p.item.cat] ?? 0) + 1;
    effCat = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  }

  const pat = effCat && patterns[effCat] ? patterns[effCat] : null;
  const patternPhrases = pat?.phrases ?? [];
  const patternCount = pat?.n ?? 0;

  const examplesPromptBlock = picked.length
    ? [
        `القوالب والنماذج المعتمدة المسترجعة من قاعدة المعرفة (النوع المكتشف: ${qtype} | التصنيف: ${effCat || 'عام'}):`,
        ...picked.map((p, n) => {
          const pct = Math.round(p.sim * 100);
          const label = p.item.source === 'تصحيح' ? 'تصحيح معتمد من المستخدم' : 'نموذج رسمي سابق';
          return (
            `--- ${label} ${n + 1} (${p.item.id}) | النوع: ${p.item.type} | التصنيف: ${p.item.cat} | تشابه: ${pct}%\n` +
            `طلب النموذج:\n${p.item.req.slice(0, 500)}\n` +
            `متن الكتاب المعتمد:\n${cleanExampleForPrompt(p.item.out).slice(0, 1200)}`
          );
        }),
        ...(patternPhrases.length
          ? [
              `عبارات إدارية متكررة في تصنيف (${effCat}) من ${patternCount} كتاباً سابقاً (استخدم المناسب منها):\n` +
                patternPhrases.map((x) => `- ${x}`).join('\n'),
            ]
          : []),
      ].join('\n\n')
    : '';

  return {
    intent,
    qcat,
    qtype,
    effCat,
    picked,
    patternPhrases,
    patternCount,
    examplesPromptBlock,
    memoryPromptBlock: buildMemoryPrompt(memory, effCat, qtype),
  };
}

function buildMemoryPrompt(
  mem: MemoryStore,
  effCat: string | null,
  reqType: string,
): string {
  const out: string[] = [];
  const rules = mem.rules.filter(
    (r) => r.cat === '*' || !effCat || r.cat === effCat,
  );
  if (rules.length) {
    out.push(
      'قواعد أضافها المستخدم (ملزمة):\n' + rules.map((r) => '- ' + r.text).join('\n'),
    );
  }
  const fixes = mem.corrections
    .filter((c) => c.type === reqType)
    .slice(-3)
    .reverse();
  if (fixes.length) {
    out.push(
      'تصحيحات سابقة اعتمدها المستخدم لنفس النوع (لا تكرر الخطأ، واتبع الصيغة الصحيحة):\n' +
        fixes
          .map(
            (c, i) =>
              `${i + 1}) الطلب: ${c.request.slice(0, 200)}\n   الخطأ: ${c.wrong.slice(0, 400)}\n   الصحيح: ${c.right.slice(0, 900)}` +
              (c.note ? `\n   ملاحظة المستخدم: ${c.note}` : ''),
          )
          .join('\n'),
    );
  }
  return out.join('\n\n');
}

// ---------------------------------------------------------------------------
// SAFE Output Cleaner (NEVER truncates inside letter body on words like مسؤول!)
// ---------------------------------------------------------------------------

export function safeCleanLetterBody(raw: string): string {
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/\*\*/g, '')
    .replace(/^#+\s+/gm, '')
    .trim();

  // Remove accidental section tags at the start of the body
  text = text.replace(/^\[?(المتن|النص المصحح|النص المقترح|النص|الكتاب)\]?\s*:\s*/i, '').trim();

  const lines = text.split('\n');

  // Remove ONLY genuine standalone header lines from the TOP
  const headerLinePatterns = [
    /^\s*بسم الله الرحمن الرحيم\s*$/,
    /^\s*العتبة الحسينية المقدسة\s*$/,
    /^\s*(?:الأمانة العامة للعتبة الحسينية المقدسة|قسم دار القرآن الكريم|شعبة .*|وحدة .*)\s*$/,
    /^\s*(?:إلى|الى)\s*[:/]\s*/,
    /^\s*(?:م|الموضوع)\s*[:/]\s*/,
    /^\s*(?:العدد|الرقم)\s*[:/]\s*/,
    /^\s*التاريخ\s*[:/]\s*/,
    /^\s*السلام عليكم ورحمة الله وبركاته[،,.]?\s*$/,
    /^\s*تحية طيبة(?: وبعد)?[،,.]?\s*$/,
    /^\s*بعد التحية(?: والسلام)?[،,.]?\s*$/,
  ];

  while (lines.length > 1) {
    const first = lines[0].trim();
    if (!first) {
      lines.shift();
      continue;
    }
    if (headerLinePatterns.some((rx) => rx.test(first))) {
      lines.shift();
      continue;
    }
    break;
  }

  // Remove ONLY genuine standalone signature lines from the BOTTOM
  const signatureLinePatterns = [
    /^\s*(?:التوقيع|الختم|التوقيع والختم)\s*[:/]?.*$/,
    /^\s*(?:مدير دار القرآن الكريم|رئيس قسم دار القرآن الكريم|المسؤول المباشر)\s*$/,
    /^\s*مع (?:فائق )?الشكر والتقدير\s*[.,]?\s*$/,
    /^\s*وتفضلوا بقبول فائق الاحترام.*$/,
  ];

  while (lines.length > 1) {
    const last = lines[lines.length - 1].trim();
    if (!last) {
      lines.pop();
      continue;
    }
    if (signatureLinePatterns.some((rx) => rx.test(last))) {
      lines.pop();
      continue;
    }
    break;
  }

  return lines.join('\n').trim();
}

// ---------------------------------------------------------------------------
// Mandatory Post-Generation Verification Gate
// ---------------------------------------------------------------------------

function userProvidedMoney(userRequest: string): boolean {
  const n = normalizeArabic(userRequest);
  return (
    /\d{2,}/.test(userRequest) && /(دينار|الف|مليون|مبلغ|مكافا|صرف)/.test(n) ||
    /(الف دينار|مليون دينار|مائه الف|مائتا الف|مئتان|ثلاثمائه|اربعمائه|خمسمائه|ستمائه|سبعمائه|ثمانمائه|تسعمائه|مليوني|مليونان|عشرون الف|ثلاثون الف|خمسون الف|خمسه وعشرون|سبعون الف)/.test(n)
  );
}

function outputHasInventedMoney(userRequest: string, body: string): boolean {
  if (userProvidedMoney(userRequest)) return false;
  // Detect any concrete dinar amount written with digits or spelled numbers (ignoring placeholder `(…)`)
  const hasDigitAmount = /\(\s*[\d,.\u0660-\u0669]{3,}\s*\)\s*(?:[^\n]{0,25})?دينار/.test(body) ||
    /[\d,.\u0660-\u0669]{3,}\s*(?:الف|ألف|مليون)?\s*دينار/.test(body);
  const hasWordAmount = /(مائة|مئة|مئتان|مئتا|خمسون|مائتين|ثلاثمائة|اربعمائة|أربعمائة|خمسمائة|ستمائة|سبعمائة|ثمانمائة|تسعمائة|عشرة|عشرون|ثلاثون|أربعون|سبعون|ثمانون|تسعون)\s+(ألف|الف|مليون|ملايين)?\s*دينار/.test(body);
  return hasDigitAmount || hasWordAmount;
}

// ---------------------------------------------------------------------------
// First-Class Daily Position Reports («المواقف»): Dual vs Single Approved Templates
// ---------------------------------------------------------------------------

/**
 * Determines whether a request asks for both daily position reports (managers + staff),
 * managers only, or staff only. Returns null if the request is not a «المواقف» request.
 */
export function detectPositionReportScope(
  userRequest: string,
): PositionReportScope | null {
  const n = normalizeArabic(userRequest);
  const mentionsPosition = /\b(موقف|الموقف|مواقف|المواقف|موقفي|موقفين)\b/.test(n);
  if (!mentionsPosition) return null;

  const mentionsManagers = /(المسؤولين|المسؤولون|الساده المسؤولين|الساده المسئولين|المسئولين)/.test(n);
  const mentionsStaff = /(المنتسبين|المنتسبون|المنتسب|الاخوه المنتسبين|اخوه منتسبين|موظفين|الموظفين)/.test(n);

  if (mentionsManagers && mentionsStaff) return 'both';
  if (mentionsManagers && !mentionsStaff) return 'managers';
  if (mentionsStaff && !mentionsManagers) return 'staff';
  return 'both';
}

/**
 * Checks whether the request includes attendance/absence details or specific staff names
 * that require combining the approved template(s) with verified directory data.
 */
export function hasPositionDetailMentions(
  userRequest: string,
  staffReport: StaffResolutionReport,
): boolean {
  if (staffReport.matches.length > 0) return true;
  const n = normalizeArabic(userRequest);
  return /(حاضر|الحاضر|حاضرين|الحاضرين|حضور|غايب|غائب|الغائب|غائبين|الغائبين|غياب|مجاز|المجاز|مجازين|المجازين|اجازه|اجازة|موفد|الموفد|موفدين|الموفدين|ايفاد|خفر|مناوب|مناوبه|اسماء|الاسماء|جدول|نسب|ملخص|عدد الحاضرين|عدد الغائبين|عدد|مقارنه|متاخر|متأخر|متاخرين|زمني|زمنيه)/.test(n);
}

/**
 * Picks the resolved explicit/relative date from BaghdadDateReport for «المواقف».
 * Returns null if the user did not supply a date (so placeholders `(...)` are kept).
 */
export function resolvePositionReportDate(
  dateReport: DateResolutionReport,
): ResolvedPositionDate | null {
  const valid = dateReport.expressions.find(
    (e) =>
      (e.kind === 'explicit' || e.kind === 'relative') &&
      Boolean(e.weekdayName) &&
      Boolean(e.dateFormatted),
  );
  if (!valid || !valid.weekdayName || !valid.dateFormatted) {
    return null;
  }
  return {
    weekdayName: valid.weekdayName,
    dateFormatted: valid.dateFormatted,
  };
}

/**
 * Builds the exact approved template text for «المواقف» (dual or single).
 */
export function buildPositionReportText(
  scope: PositionReportScope,
  resolvedDate: ResolvedPositionDate | null,
): string {
  const dayToken = resolvedDate ? resolvedDate.weekdayName : '...';
  const dateToken = resolvedDate ? resolvedDate.dateFormatted : '.../.../...';

  const managersLine = `نرفق لكم الموقف اليومي الخاص بالسادة المسؤولين ليوم (${dayToken}) الموافق (${dateToken})، للتفضل بالعلم مع التقدير.`;
  const staffLine = `نرفق لكم الموقف اليومي الخاص بالمنتسبين ليوم (${dayToken}) الموافق (${dateToken})، للتفضل بالعلم مع التقدير.`;

  if (scope === 'managers') {
    return managersLine;
  }
  if (scope === 'staff') {
    return staffLine;
  }
  return [
    'أولاً: موقف السادة المسؤولين',
    '',
    managersLine,
    '',
    'ثانياً: موقف المنتسبين',
    '',
    staffLine,
  ].join('\n');
}

/**
 * Mandatory prompt instructions for complex «المواقف» requests that include names/attendance details.
 */
export function buildPositionReportPromptBlock(
  scope: PositionReportScope,
  resolvedDate: ResolvedPositionDate | null,
): string {
  const template = buildPositionReportText(scope, resolvedDate);
  const scopeDesc =
    scope === 'both'
      ? 'الطلب عام («المواقف» / «موقف»)، ويجب إخراج موقفين معاً بالترتيب: أولاً موقف السادة المسؤولين، ثم ثانياً موقف المنتسبين.'
      : scope === 'managers'
        ? 'الطلب مخصّص لموقف السادة المسؤولين فقط. لا تُدرج موقف المنتسبين.'
        : 'الطلب مخصّص لموقف المنتسبين فقط. لا تُدرج موقف السادة المسؤولين.';

  return [
    'قاعدة إلزامية لنوع «المواقف» اليومية:',
    `- ${scopeDesc}`,
    '- يُمنع خلط بيانات السادة المسؤولين ببيانات المنتسبين.',
    '- التزم حرفياً بالقالب المعتمد التالي (مع إدراج الأسماء الموثقة وأرقامها الوظيفية من الدليل فقط دون تخمين عند طلب ذكر الحاضرين أو الغائبين):',
    template,
  ].join('\n');
}

export function verifyAssistantOutput(params: {
  intent: TaskIntent;
  userRequest: string;
  body: string;
  staffReport: StaffResolutionReport;
  dispatch: DispatchCalculation | null;
  qtype: string;
  previousLetter?: string;
  positionScope?: PositionReportScope | null;
  positionDate?: ResolvedPositionDate | null;
}): VerificationResult {
  const {
    intent,
    userRequest,
    body,
    staffReport,
    dispatch,
    qtype,
    previousLetter,
    positionScope = null,
    positionDate = null,
  } = params;
  const issues: string[] = [];
  const warnings: string[] = [];
  const normBody = normalizeArabic(body);

  if (!body.trim()) {
    issues.push('النص الناتج فارغ تماماً.');
    return { passed: false, issues, warnings };
  }

  // 1. General Question: minimal checks
  if (intent === 'question') {
    return { passed: true, issues, warnings };
  }

  // 2. Spell-Check Mode ('fix'): must NOT turn plain text into a drafted formal letter!
  if (intent === 'fix') {
    const reqNorm = normalizeArabic(userRequest);
    if (
      !reqNorm.includes('اصدار امر اداري') &&
      normBody.includes('اصدار امر اداري')
    ) {
      issues.push('تم تحويل نص عادي للتصحيح الإملائي إلى كتاب أمر إداري دون طلب المستخدم.');
    }
    if (
      !reqNorm.includes('ايفاد') &&
      normBody.includes('العوده في اليوم نفسه')
    ) {
      issues.push('أُضيفت عبارات إيفاد غير موجودة في النص الأصلي أثناء التصحيح الإملائي.');
    }
    // Check significant unrequested length bloat (e.g. rewriting a short sentence into a huge letter)
    if (userRequest.trim().length < 120 && body.trim().length > userRequest.trim().length * 2.5 + 80) {
      issues.push('تجاوز التصحيح الإملائي حدود النص الأصلي وتمت إعادة صياغة مطولة غير مطلوبة.');
    }
    return { passed: issues.length === 0, issues, warnings };
  }

  // 3. Letter / Refinement / Follow-up completeness check
  if (intent === 'write' || intent === 'followup') {
    if (body.trim().length < 40) {
      issues.push(`متن الكتاب الناتج مبتور أو قصير جداً (${body.trim().length} حرفاً). يجب كتابة المتن كاملاً وفق القالب المعتمد.`);
    }
    // Check truncation endings
    if (/(استنادا الي ابلاغ|يرجي التفضل|الي محافظه|السيد|الرقم الوظيفي)\s*$/.test(normBody)) {
      issues.push('متن الكتاب مقطوع في منتصف الجملة ولم يكتمل.');
    }
  }

  // 4. Mandatory FULL NAME & EMPLOYEE ID check for uniquely confirmed matches
  if (intent === 'write' || intent === 'followup' || intent === 'refine') {
    for (const m of staffReport.confirmedMatches) {
      if (!m.matched) continue;
      const fullNorm = normalizeArabic(m.matched.name);
      const id = m.matched.employeeId;

      if (!normBody.includes(fullNorm)) {
        issues.push(
          `لم يُدرج الاسم الكامل المعتمد للموظف "${m.queryPhrase}". يجب كتابة: ${formatNameForDisplay(m.matched.name)}`,
        );
      }
      if (id && !body.includes(id)) {
        issues.push(
          `لم يُدرج الرقم الوظيفي (${id}) للموظف ${formatNameForDisplay(m.matched.name)}. يجب استخدام الصيغة: ${m.formattedInline}`,
        );
      }
      // Role title check (no "السيد السائق" / "السيد القارئ" / "السيد المصور")
      if (m.hasRoleTitle && /(السيد\s+السائق|السيد\s+القارئ|السيد\s+المصور|السيد\s+الشيخ)/.test(body)) {
        issues.push(`أُضيفت كلمة "السيد" قبل الصفة الوظيفية "${m.preferredTitle}". يجب الاحتفاظ بالصفة فقط.`);
      }
      // Special title check for خير الدين
      if (fullNorm.includes('خير الدين') && !/(الشيخ الدكتور|الدكتور الشيخ)/.test(body)) {
        issues.push('يجب كتابة لقب "الشيخ الدكتور" أو "الدكتور الشيخ" قبل اسم خير الدين علي الهادي سليمان.');
      }
    }

    // Check duplicate-ID records were NOT guessed/inserted
    for (const m of staffReport.duplicateMatches) {
      for (const c of m.candidates) {
        if (c.employeeId && body.includes(`(${c.employeeId})`)) {
          issues.push(
            `تم إدراج رقم وظيفي مكرر قيد المراجعة (${c.employeeId}) للموظف ${formatNameForDisplay(c.name)}. يُمنع استخدامه؛ يجب طلب توضيح الرقم الصحيح.`,
          );
        }
      }
    }
  }

  // 5. Dispatch (إيفاد) date, forbidden phrase & wording check
  const isDispatchLetter =
    Boolean(dispatch && !dispatch.conflict && !dispatch.missingDeparture) ||
    qtype === 'إيفاد' ||
    qtype === 'تمديد';

  if (isDispatchLetter && (intent === 'write' || intent === 'followup' || intent === 'refine')) {
    if (/(ابتداءً\s*من|ابتداءا\s*من|ابتداء\s*من)/.test(body)) {
      issues.push('يُمنع استخدام عبارة "ابتداءً من" في كتب الإيفاد. استخدم الصيغة المعتمدة: "وذلك في يوم (...) الموافق (...)، ولمدة (...)، والعودة بتاريخ (...)".');
    }
  }

  if (dispatch && !dispatch.conflict && !dispatch.missingDeparture && (intent === 'write' || intent === 'followup')) {
    if (dispatch.departure && !body.includes(dispatch.departure.dateFormatted)) {
      issues.push(
        `لم يُدرج تاريخ الذهاب الصحيح (${dispatch.departure.dateFormatted}) داخل متن كتاب الإيفاد.`,
      );
    }
    if (dispatch.sameDayReturn) {
      if (!normBody.includes('يوم واحد') || !normBody.includes('العوده في اليوم نفسه')) {
        issues.push('في إيفاد اليوم الواحد يجب كتابة العبارة المعتمدة: "لمدة يوم واحد، والعودة في اليوم نفسه".');
      }
    } else if (dispatch.returnDate) {
      if (!body.includes(dispatch.returnDate.dateFormatted)) {
        issues.push(
          `لم يُدرج تاريخ العودة المحسوب (${dispatch.returnDate.dateFormatted}) ضمن متن كتاب الإيفاد.`,
        );
      }
      // For multi-day follow-up edits, reject leftover single-day phrases from the old letter!
      if (normBody.includes('العوده في اليوم نفسه') || normBody.includes('لمده يوم واحد')) {
        issues.push('تبقّت عبارة متعارضة من كتاب اليوم الواحد ("لمدة يوم واحد" أو "العودة في اليوم نفسه") رغم أن مدة الإيفاد متعددة الأيام.');
      }
    }
  }

  // 6. Financial (صرف / مكافأة): forbid fabricating a money amount!
  if ((qtype === 'مكافأة' || normalizeArabic(userRequest).includes('صرف')) && intent === 'write') {
    if (outputHasInventedMoney(userRequest, body)) {
      issues.push('تم اختراع مبلغ مالي غير مذكور في طلب المستخدم. استخدم (…) للمبلغ غير المذكور واطلب التوضيح عند الحاجة.');
    }
  }

  // 7. Follow-up must return the FULL updated letter (not a tiny snippet)
  if (intent === 'followup' && previousLetter && previousLetter.length > 80) {
    if (body.length < previousLetter.length * 0.45) {
      issues.push('في تعديل الكتاب السابق يجب إعادة كتابة متن الكتاب كاملاً بعد التعديل وليس سطراً أو جزءاً مختصراً.');
    }
  }

  // 8. Forbid inventing vehicle types copied from templates (e.g. كرنفال / كوستر / هايس)
  if (intent === 'write' || intent === 'followup') {
    const sourceNorm = normalizeArabic(`${userRequest} ${previousLetter ?? ''}`);
    const vehicles = ['كرنفال', 'كوستر', 'هايس', 'لاندكروزر', 'تاهو', 'برادو', 'كامري', 'النترا', 'كورولا', 'بيك اب'];
    for (const v of vehicles) {
      if (normBody.includes(v) && !sourceNorm.includes(v)) {
        issues.push(`تم اختراع نوع عجلة (${v}) غير مذكور في طلب المستخدم. احذف نوع العجلة أو ضع (…) فقط.`);
      }
    }
  }

  // 9. Daily Position Reports («المواقف»): enforce dual vs single approved template & order
  if (positionScope && (intent === 'write' || intent === 'followup' || intent === 'refine')) {
    const idxManagers = normBody.indexOf(normalizeArabic('السادة المسؤولين'));
    const idxStaff = normBody.indexOf(normalizeArabic('المنتسبين'));

    if (positionScope === 'both') {
      if (idxManagers === -1) {
        issues.push('يجب تضمين فقرة «أولاً: موقف السادة المسؤولين» في طلب المواقف العام.');
      }
      if (idxStaff === -1) {
        issues.push('يجب تضمين فقرة «ثانياً: موقف المنتسبين» مع موقف السادة المسؤولين في طلب المواقف العام.');
      }
      if (idxManagers !== -1 && idxStaff !== -1 && idxManagers > idxStaff) {
        issues.push('يجب الالتزام بالترتيب المعتمد: أولاً موقف السادة المسؤولين ثم ثانياً موقف المنتسبين.');
      }
    } else if (positionScope === 'managers') {
      if (idxManagers === -1) {
        issues.push('يجب تضمين نص موقف السادة المسؤولين.');
      }
      if (normBody.includes(normalizeArabic('موقف المنتسبين')) || normBody.includes(normalizeArabic('الخاص بالمنتسبين'))) {
        issues.push('الطلب محدد لموقف السادة المسؤولين فقط؛ يجب عدم إدراج موقف المنتسبين.');
      }
    } else if (positionScope === 'staff') {
      if (idxStaff === -1) {
        issues.push('يجب تضمين نص موقف المنتسبين.');
      }
      if (normBody.includes(normalizeArabic('موقف السادة المسؤولين')) || normBody.includes(normalizeArabic('الخاص بالسادة المسؤولين'))) {
        issues.push('الطلب محدد لموقف المنتسبين فقط؛ يجب عدم إدراج موقف السادة المسؤولين.');
      }
    }

    if (positionDate) {
      if (!body.includes(positionDate.dateFormatted)) {
        issues.push(`يجب إدراج التاريخ (${positionDate.dateFormatted}) داخل قالب المواقف.`);
      }
      if (!normBody.includes(normalizeArabic(positionDate.weekdayName))) {
        issues.push(`يجب إدراج يوم الأسبوع الصحيح (${positionDate.weekdayName}) المطابق للتاريخ (${positionDate.dateFormatted}) داخل قالب المواقف.`);
      }
    }
  }

  return {
    passed: issues.length === 0,
    issues,
    warnings,
  };
}

export function sanitizeForbiddenDispatchPhrases(
  body: string,
  qtype: string,
  isDispatch: boolean,
): string {
  if (!isDispatch && qtype !== 'إيفاد' && qtype !== 'تمديد') {
    return body;
  }
  return body
    .replace(/وذلك\s+ابتداء[ًًا]?\s+من\s+(?=يوم\b)/g, 'وذلك في ')
    .replace(/وذلك\s+ابتداء[ًًا]?\s+من\s+(?=تاريخ\b)/g, 'وذلك بتاريخ ')
    .replace(/وذلك\s+ابتداء[ًًا]?\s+من\s+/g, 'وذلك في ')
    .replace(/ابتداء[ًًا]?\s+من\s+(?=يوم\b)/g, 'في ')
    .replace(/ابتداء[ًًا]?\s+من\s+(?=تاريخ\b)/g, 'بتاريخ ')
    .replace(/ابتداء[ًًا]?\s+من\s+/g, 'في ')
    // Enforce exact return wording: "لمدة يومين والعودة بتاريخ (29/12/2026)"
    .replace(
      /[،,]?\s*والعودة\s+بتاريخ\s+(?:يوم\s+)?(?:الأحد|الاحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|الجمعه|السبت)\s+الموافق\s*\(?\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*\)?/g,
      ' والعودة بتاريخ ($1)',
    )
    .replace(
      /،\s*والعودة\s+بتاريخ\s*\(?\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*\)?/g,
      ' والعودة بتاريخ ($1)',
    )
    .replace(/\s{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

// ---------------------------------------------------------------------------
// Accurate Concise Summary Generator (never replaces or truncates the body!)
// ---------------------------------------------------------------------------

export function buildConciseSummary(
  intent: TaskIntent,
  rawSummary: string,
  body: string,
  staffReport: StaffResolutionReport,
  qtype: string,
  dispatch: DispatchCalculation | null,
  positionScope?: PositionReportScope | null,
  positionDate?: ResolvedPositionDate | null,
): string {
  if (intent === 'question') return '';

  const cleanRaw = rawSummary.replace(/\*\*/g, '').replace(/^\[?المختصر\]?\s*:\s*/i, '').trim();
  if (cleanRaw && cleanRaw.length >= 10 && cleanRaw.length <= 260) {
    return cleanRaw;
  }

  if (intent === 'fix') {
    return 'تصحيح إملائي ونحوي وترقيمي للنص المرسل مع الحفاظ الكامل على المعنى الأصلي.';
  }

  const firstStaff = staffReport.confirmedMatches[0]?.matched
    ? formatNameForDisplay(staffReport.confirmedMatches[0].matched.name)
    : '';

  if (qtype === 'إيفاد' || qtype === 'تمديد') {
    const destMatch = body.match(/محافظة\s+([^\s,،.()]+)/);
    const dest = destMatch ? `إلى محافظة ${destMatch[1]}` : '';
    const dur = dispatch ? `لمدة ${dispatch.durationPhrase}` : '';
    return `كتاب ${qtype} ${firstStaff} ${dest} ${dur}`.replace(/\s+/g, ' ').trim();
  }
  if (qtype === 'مباشرة') {
    return `كتاب مباشرة عمل ${firstStaff}`.trim();
  }
  if (qtype === 'انفكاك') {
    return `كتاب انفكاك ${firstStaff}`.trim();
  }
  if (qtype === 'موقف يومي') {
    const dateSuffix = positionDate
      ? ` ليوم ${positionDate.weekdayName} الموافق ${positionDate.dateFormatted}`
      : '';
    if (positionScope === 'managers') {
      return `إعداد موقف السادة المسؤولين${dateSuffix}.`;
    }
    if (positionScope === 'staff') {
      return `إعداد موقف المنتسبين${dateSuffix}.`;
    }
    return `إعداد موقفي السادة المسؤولين والمنتسبين${dateSuffix}.`;
  }
  if (qtype === 'مكافأة') {
    return `كتاب طلب موافقة على صرف مكافأة ${firstStaff}`.trim();
  }

  const firstSentence = body.split(/[\n.،]/)[0] || '';
  return firstSentence.slice(0, 140).trim();
}
