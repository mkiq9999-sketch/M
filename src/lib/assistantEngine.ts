import type {
  ExampleItem,
  MemoryStore,
  PatternMap,
  ScoredExample,
  StaffEntry,
} from '../types.ts';
import type { DateResolutionReport, DispatchCalculation } from './baghdadTime.ts';

export type InternalTaskType =
  | 'fix'                   // 1. تصحيح إملائي ونحوي فقط
  | 'refine'                // 2. تحسين الصياغة الإدارية
  | 'write'                 // 3. إعداد كتاب رسمي
  | 'administrative_qa'     // 4. الإجابة عن سؤال إداري
  | 'followup'              // 5. إعداد أو استكمال كتاب سابق
  | 'cliche_search'         // 6. البحث عن كليشة أو قاعدة إدارية
  | 'general_chat'          // 7. محادثة أو استفسار عام
  | 'incoming_analysis'     // 8. تحليل نص أو كتاب وارد
  | 'context_continuation'; // 9. تنفيذ طلب مرتبط بسياق سابق

export type TaskIntent = 'write' | 'fix' | 'refine' | 'followup' | 'question';

export function mapInternalTaskToIntent(task: InternalTaskType): TaskIntent {
  switch (task) {
    case 'fix':
      return 'fix';
    case 'refine':
      return 'refine';
    case 'write':
      return 'write';
    case 'followup':
      return 'followup';
    case 'context_continuation':
      return 'write';
    case 'administrative_qa':
    case 'cliche_search':
    case 'general_chat':
      return 'question';
    case 'incoming_analysis':
      return 'write';
  }
}

export interface ConversationHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ConversationThreadAnalysis {
  activeTopic: string | null;
  activeType: string | null;
  destination: string | null;
  staffPhrases: string[];
  durationDays: number | null;
  durationPhrase: string | null;
  purpose: string | null;
  vehiclePhrase: string | null;
  isTopicSwitch: boolean;
  isContinuation: boolean;
  accumulatedRequest: string;
  previousLetter: string;
  summaryOfSlots: string;
}

export interface TaskClassification {
  internalTask: InternalTaskType;
  mappedIntent: TaskIntent;
  confidence: number;
  detectedCategory: string | null;
  detectedType: string;
  isConversationalContinuation: boolean;
  isGeneralQuestion: boolean;
  reasoningSummary: string;
}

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
// 9-Category Internal Task Classification & Conversational Thread Engine
// ---------------------------------------------------------------------------

export const IRAQI_PROVINCES = [
  'بغداد',
  'بابل',
  'النجف',
  'النجف الأشرف',
  'كربلاء',
  'كربلاء المقدسة',
  'البصرة',
  'نينوى',
  'أربيل',
  'ميسان',
  'ذي قار',
  'المثنى',
  'الديوانية',
  'القادسية',
  'صلاح الدين',
  'ديالى',
  'الأنبار',
  'كركوك',
  'واسط',
  'دهوك',
  'السليمانية',
  'عين التمر',
];

export function extractDestinationProvince(text: string): string | null {
  const norm = normalizeArabic(text);
  for (const prov of IRAQI_PROVINCES) {
    const pNorm = normalizeArabic(prov);
    if (norm.includes(pNorm)) {
      return prov.replace(/\s*(المقدسة|الأشرف)$/, '');
    }
  }
  return null;
}

export function extractDurationExpression(text: string): { days: number; phrase: string } | null {
  const norm = normalizeArabic(text);
  if (/(لمده يوم واحد|يوم واحد|يوم فقط)/.test(norm)) {
    return { days: 1, phrase: 'يوم واحد' };
  }
  if (/(لمده يومين|يومين|يومان)/.test(norm)) {
    return { days: 2, phrase: 'يومين' };
  }
  if (/(ثلاثه ايام|ثلاث ايام)/.test(norm)) {
    return { days: 3, phrase: 'ثلاثة أيام' };
  }
  if (/(اربعه ايام|اربع ايام)/.test(norm)) {
    return { days: 4, phrase: 'أربعة أيام' };
  }
  if (/(خمسه ايام|خمس ايام)/.test(norm)) {
    return { days: 5, phrase: 'خمسة أيام' };
  }
  if (/(سته ايام|ست ايام)/.test(norm)) {
    return { days: 6, phrase: 'ستة أيام' };
  }
  if (/(سبعه ايام|سبع ايام|اسبوع)/.test(norm)) {
    return { days: 7, phrase: 'سبعة أيام' };
  }
  const digitMatch = norm.match(/(?:لمده\s*)?(\d+)\s*(?:ايام|يوم)/);
  if (digitMatch) {
    const num = Number.parseInt(digitMatch[1], 10);
    if (num > 0 && num <= 100) {
      return { days: num, phrase: `${num} أيام` };
    }
  }
  return null;
}

export function extractPurposeExpression(text: string): string | null {
  const norm = normalizeArabic(text);
  const m = norm.match(/(?:لغرض|الغرض|بسبب|بمناسبه|المشاركه في|لالقاء|لاقامة|لتغطية|زياره)\s+([^\n.،]+)/);
  if (m && m[1].trim().length >= 3) {
    // Return original phrasing slice corresponding to purpose
    const rawMatch = text.match(/(?:لغرض|الغرض|بسبب|بمناسبة|المشاركة في|لإلقاء|لإقامة|لتغطية|زيارة)\s+([^\n.،]+)/i);
    return rawMatch ? rawMatch[1].trim() : m[1].trim();
  }
  return null;
}

export function analyzeConversationThread(
  currentRequest: string,
  history: ConversationHistoryMessage[] = [],
  previousLetter = '',
): ConversationThreadAnalysis {
  const q = normalizeArabic(currentRequest.trim());
  const hasHistory = Array.isArray(history) && history.length > 0;

  // 1. Detect if the user explicitly triggered a fresh command or topic switch
  const isExplicitNewCommand =
    /^(تصحيح فقط|صحح فقط|تدقيق املائي فقط|تدقيق املائي|حسن الصياغة|تحسين الصياغة|باشر|انفك|المواقف|موقف|موقف يومي|سويلي كتاب|سوي كتاب|سو كتاب|اريد كتاب|اكتب كتاب|عمل صادر|كتاب شكر|تاييد|شكر وتقدير|ما هي عاصمة|من انت|شكرا)\b/i.test(
      q,
    ) ||
    currentRequest.includes('تصحيح فقط') ||
    currentRequest.includes('حسن الصياغة');

  // If explicit new command, start clean thread
  if (isExplicitNewCommand || !hasHistory) {
    const dest = extractDestinationProvince(currentRequest);
    const dur = extractDurationExpression(currentRequest);
    const purp = extractPurposeExpression(currentRequest);
    return {
      activeTopic: detectRequestCategory(currentRequest),
      activeType: detectRequestType(currentRequest),
      destination: dest,
      staffPhrases: [],
      durationDays: dur ? dur.days : null,
      durationPhrase: dur ? dur.phrase : null,
      purpose: purp,
      vehiclePhrase: null,
      isTopicSwitch: isExplicitNewCommand && hasHistory,
      isContinuation: false,
      accumulatedRequest: currentRequest.trim(),
      previousLetter: previousLetter.trim(),
      summaryOfSlots: '',
    };
  }

  // 2. Scan recent conversation history in chronological order
  let detectedTopic: string | null = null;
  let detectedType = 'عام';
  let activeDestination: string | null = null;
  const staffPhrases: string[] = [];
  let durationDays: number | null = null;
  let durationPhrase: string | null = null;
  let activePurpose: string | null = null;
  let activeVehicle: string | null = null;

  for (const msg of history.slice(-10)) {
    if (msg.role !== 'user') continue;
    const cat = detectRequestCategory(msg.content);
    if (cat && cat !== 'عام') detectedTopic = cat;
    const typ = detectRequestType(msg.content);
    if (typ && typ !== 'عام') detectedType = typ;

    const dest = extractDestinationProvince(msg.content);
    if (dest) activeDestination = dest;

    const dur = extractDurationExpression(msg.content);
    if (dur) {
      durationDays = dur.days;
      durationPhrase = dur.phrase;
    }

    const purp = extractPurposeExpression(msg.content);
    if (purp) activePurpose = purp;

    const veh = msg.content.match(/(?:عجلة|سيارة|رقم العجلة|نوع العجلة)\s*([^\n.،]+)/i);
    if (veh) activeVehicle = veh[0].trim();
  }

  // 3. Integrate current message updates
  const curDest = extractDestinationProvince(currentRequest);
  if (curDest) activeDestination = curDest;

  const curDur = extractDurationExpression(currentRequest);
  if (curDur) {
    durationDays = curDur.days;
    durationPhrase = curDur.phrase;
  }

  const curPurp = extractPurposeExpression(currentRequest);
  if (curPurp) activePurpose = curPurp;

  const curVeh = currentRequest.match(/(?:عجلة|سيارة|رقم العجلة|نوع العجلة)\s*([^\n.،]+)/i);
  if (curVeh) activeVehicle = curVeh[0].trim();

  // 4. Check if current message is an entity slot continuation or conversational step
  const isShortContinuation =
    currentRequest.trim().length <= 160 &&
    (Boolean(curDest) ||
      Boolean(curDur) ||
      Boolean(curPurp) ||
      /(مع|للمنتسب|السيد|الشيخ|الدكتور|السائق|القارئ|المصور|خليه|خلي|أضف|ضيف|بدل|غير|عدل|احذف|ارفع|كمل|استمر|نفسه|السابق|إلى|الى)/.test(
        currentRequest,
      ));

  const isContinuation = Boolean(detectedTopic) && isShortContinuation;

  // 5. Synthesize cumulative administrative request text when continuation is detected
  let accumulated = currentRequest.trim();
  if (isContinuation && detectedTopic) {
    const parts: string[] = [];
    if (detectedType === 'إيفاد' || detectedTopic === 'الإيفادات') {
      parts.push('إعداد كتاب إيفاد رسمي');
      if (activeDestination) parts.push(`إلى محافظة ${activeDestination}`);
      if (durationPhrase) parts.push(`لمدة ${durationPhrase}`);
      if (activePurpose) parts.push(`لغرض ${activePurpose}`);
      if (activeVehicle) parts.push(`بواسطة ${activeVehicle}`);
      // Append raw user additions that might be names or instructions
      parts.push(`تفاصيل الإضافة الحالية: ${currentRequest.trim()}`);
      accumulated = parts.join(' - ');
    } else if (detectedType === 'مباشرة') {
      parts.push('إعداد كتاب مباشرة عمل رسمي');
      parts.push(currentRequest.trim());
      accumulated = parts.join(' - ');
    } else if (detectedType === 'انفكاك') {
      parts.push('إعداد كتاب انفكاك رسمي');
      parts.push(currentRequest.trim());
      accumulated = parts.join(' - ');
    }
  }

  const slotSummaryItems = [
    detectedTopic ? `الموضوع: ${detectedTopic}` : '',
    activeDestination ? `الوجهة: محافظة ${activeDestination}` : '',
    durationPhrase ? `المدة: ${durationPhrase}` : '',
    activePurpose ? `الغرض: ${activePurpose}` : '',
    activeVehicle ? `العجلة: ${activeVehicle}` : '',
  ].filter(Boolean);

  return {
    activeTopic: detectedTopic || detectRequestCategory(currentRequest),
    activeType: detectedType !== 'عام' ? detectedType : detectRequestType(currentRequest),
    destination: activeDestination,
    staffPhrases,
    durationDays,
    durationPhrase,
    purpose: activePurpose,
    vehiclePhrase: activeVehicle,
    isTopicSwitch: false,
    isContinuation,
    accumulatedRequest: accumulated,
    previousLetter: previousLetter.trim(),
    summaryOfSlots: slotSummaryItems.join(' | '),
  };
}

export function classifyInternalTask(
  userRequest: string,
  history: ConversationHistoryMessage[] = [],
  hasPreviousLetter = false,
  threadAnalysis?: ConversationThreadAnalysis,
): TaskClassification {
  const raw = userRequest.trim();
  const q = normalizeArabic(raw);
  const thread = threadAnalysis ?? analyzeConversationThread(raw, history, hasPreviousLetter ? '...' : '');

  // 1. Explicit Spell/Grammar Fix requests («تصحيح» / «تصحيح فقط»)
  const isExplicitFix =
    /^(تصحيح فقط|صحح فقط|تدقيق املائي فقط|تصحيح املائي فقط|تصحيح|صحح|صححلي|دققلي|دقق املائي|دقق|صلح الاخطاء|تصحيح الاخطاء)\b/.test(
      q,
    ) ||
    /^(يرجى|نرجو|لطفا|بلا زحمة)?\s*(تصحيح فقط|صحح فقط|تدقيق املائي فقط|تصحيح)/.test(q) ||
    q.endsWith('تصحيح فقط') ||
    q.endsWith('صحح فقط');

  const hasCreationCommand =
    /(اعداد كتاب|اكتب كتاب|صياغه كتاب|انشئ كتاب|كتاب ايفاد|كتاب مباشره|كتاب صرف|سوي كتاب|سويلي كتاب|سو كتاب|عمل صادر)/.test(
      q,
    );

  if (isExplicitFix && !hasCreationCommand) {
    return {
      internalTask: 'fix',
      mappedIntent: 'fix',
      confidence: 1.0,
      detectedCategory: 'تدقيق وتصحيح لغوي',
      detectedType: 'تصحيح إملائي ونحوي',
      isConversationalContinuation: false,
      isGeneralQuestion: false,
      reasoningSummary: 'طلب صريح لتصحيح الأخطاء الإملائية والنحوية فقط دون تعديل الصياغة أو تحويل النص لكتاب.',
    };
  }

  // 2. Explicit Style Refinement requests («صياغة» / «حسن الصياغة»)
  const isExplicitRefine =
    /(حسن\s*(ال)?صياغ|تحسين\s*(ال)?صياغ|اعد\s*(ال)?صياغ|اعاده\s*(ال)?صياغ|صياغ[ةه]\s*افضل|اجعل\s*الاسلوب|صغها|صغ\s*النص|حسن\s*(ال)?اسلوب|حسن\s*هذا\s*الكتاب|حسن\s*النص|رتب\s*الكلام\s*وخليه\s*رسمي|رتب\s*الاسلوب|خليه\s*رسمي|صغها\s*رسمي)/.test(
      q,
    ) ||
    /^(صياغ[ةه]|حسن\s*(ال)?صياغ[ةه]|تحسين\s*(ال)?صياغ[ةه]|صياغه\s*فقط|صياغة\s*فقط)\b/.test(q) ||
    q.startsWith('صياغه:') ||
    q.startsWith('صياغة:') ||
    q.startsWith('حسن الصياغه:') ||
    q.startsWith('حسن الصياغة:');

  if (isExplicitRefine) {
    return {
      internalTask: 'refine',
      mappedIntent: 'refine',
      confidence: 0.98,
      detectedCategory: thread.activeTopic || detectRequestCategory(raw) || 'تحسين صياغة',
      detectedType: thread.activeType || detectRequestType(raw),
      isConversationalContinuation: false,
      isGeneralQuestion: false,
      reasoningSummary: 'طلب تحسين وترقية الصياغة الإدارية مع الحفاظ الصارم على كامل المعلومات والأسماء والأرقام.',
    };
  }

  // 3. Cliche / Administrative Rule Search («البحث عن كليشة أو قاعدة إدارية»)
  const isClicheSearch =
    /(شنو كليشه|انطيني كليشه|اعطني كليشه|ما هي كليشه|كليشه المباشره|كليشه الانفكاك|كليشه الايفاد|نموذج كتاب شكر|نموذج كليشه|صيغه المباشره الرسميه|صيغه الانفكاك الرسميه|كليشه التاييد|كليشه امر اداري|ابحث عن نموذج)/.test(
      q,
    );
  if (isClicheSearch) {
    return {
      internalTask: 'cliche_search',
      mappedIntent: 'question',
      confidence: 0.95,
      detectedCategory: detectRequestCategory(raw) || 'قواعد وكليشات',
      detectedType: detectRequestType(raw),
      isConversationalContinuation: false,
      isGeneralQuestion: true,
      reasoningSummary: 'استفسار أو بحث عن الكليشة الرسمية المعتمدة وقواعدها.',
    };
  }

  // 4. Incoming Document Analysis / Response Drafting («تحليل نص أو كتاب وارد»)
  const isIncomingAnalysis =
    /(حلل هذا الكتاب|اكتب جواب على هذا الكتاب|سوي جواب على هذا الكتاب|رد على كتاب|ما رايك بهذا الكتاب الوارد|لخص مضمون هذا الكتاب|هامش اداري على هذا الطلب|حلل الوارد)/.test(
      q,
    );
  if (isIncomingAnalysis) {
    return {
      internalTask: 'incoming_analysis',
      mappedIntent: 'write',
      confidence: 0.92,
      detectedCategory: 'كتب ومخاطبات أخرى',
      detectedType: 'إجابة على كتاب وارد',
      isConversationalContinuation: false,
      isGeneralQuestion: false,
      reasoningSummary: 'تحليل كتاب وارد أو إعداد جواب رسمي / هامش إداري عليه.',
    };
  }

  // 5. Administrative Q&A («الإجابة عن سؤال إداري»)
  const isAdministrativeQA =
    /(ما هي شروط الايفاد|كيف يتم احتساب|ما هو الهامش الاداري|ما الفرق بين المباشره والانفكاك|ما الفرق بين التنسيب والنقل|ما هي ضوابط صرف|ما الاجراء المتبع|هل يجوز الجمع|كيف يكتب كتاب|شروط منح الاجازه|ضوابط الترفيع|تعليمات المباشره)/.test(
      q,
    );
  if (isAdministrativeQA) {
    return {
      internalTask: 'administrative_qa',
      mappedIntent: 'question',
      confidence: 0.94,
      detectedCategory: 'استفسارات إدارية',
      detectedType: 'سؤال إداري',
      isConversationalContinuation: false,
      isGeneralQuestion: true,
      reasoningSummary: 'سؤال إداري تخصصي يستوجب إجابة موضوعية مباشرة دون تحويل إلى كتاب رسمي.',
    };
  }

  // 6. Follow-up / Targeted Edit of an existing generated letter («إعداد أو استكمال كتاب سابق»)
  if (hasPreviousLetter) {
    const hasFollowupKeywords =
      /(نفس الكتاب السابق|الكتاب السابق|نفسه بس|غير الاسم|غير التاريخ|عدل التاريخ|بدل التاريخ|غير المحافظه|بدل المحافظه|اضف السائق|ضيف السائق|احذف العباره|خليه يومين|سوي يومين|ارفع الاسم|غير الغرض)/.test(
        q,
      ) ||
      (/^(عدل|غير|بدل|اضف|ضيف|احذف|خليه|خليها|خلي|اجعله|استبدل|زيد|نقص|ارفع|الغي|شيل)\b/.test(q) &&
        raw.length <= 220);

    if (hasFollowupKeywords) {
      return {
        internalTask: 'followup',
        mappedIntent: 'followup',
        confidence: 0.97,
        detectedCategory: thread.activeTopic || 'تعديل كتاب سابق',
        detectedType: thread.activeType || 'تعديل',
        isConversationalContinuation: true,
        isGeneralQuestion: false,
        reasoningSummary: 'تعديل جزئي محدد على كتاب سابق مع إعادة إخراج المتن كاملاً بعد التعديل.',
      };
    }
  }

  // 7. Context Continuation across multiple messages («تنفيذ طلب مرتبط بسياق سابق»)
  if (thread.isContinuation) {
    return {
      internalTask: 'context_continuation',
      mappedIntent: 'write',
      confidence: 0.93,
      detectedCategory: thread.activeTopic || 'الإيفادات',
      detectedType: thread.activeType || 'إيفاد',
      isConversationalContinuation: true,
      isGeneralQuestion: false,
      reasoningSummary: 'استكمال بيانات كتاب رسمي عبر حوار مستمر وتجميع الحقول المتتابعة.',
    };
  }

  // 8. General Chat / General Questions («محادثة أو استفسار عام»)
  const strongLetterKeywords =
    /(ايفاد|مباشره|مباشر|باشر|انفكاك|انفك|صرف|مكافاه|مكافا|مخصصات|اجازه|تاييد|شراء|تجهيز|صيانه|موقف يومي|موقف|مواقف|امر اداري|عمل صادر|كتاب شكر|شكر وتقدير|اعداد كتاب|اكتب كتاب|اكتب لي كتاب|صيغه كتاب|نموذج كتاب|مخاطبه رسميه|انشاء كتاب|سو كتاب|سوي كتاب|سويلي كتاب|اريد كتاب|تمديد ايفاد|تمديد اجازه|نرفق لكم|يرجي التفضل|اشاره الي كتاب)/.test(
      q,
    );

  if (!strongLetterKeywords) {
    if (
      /^(مرحبا|اهلا|السلام عليكم|وعليكم السلام|صباح الخير|مساء الخير|من انت|ما وظيفتك|من صنعك|شكرا|تسلم|جزاك الله|الله يعطيك العافيه|يعطيك العافيه)/.test(
        q,
      ) ||
      /^(كيف|لماذا|هل يمكنك|هل تستطيع|اشرح|ما هو|ما هي|ما معني|ما الفرق|كم عدد|متي|اين|اخبرني|عرفني)\b/.test(
        q,
      ) ||
      raw.endsWith('؟') ||
      raw.endsWith('?')
    ) {
      return {
        internalTask: 'general_chat',
        mappedIntent: 'question',
        confidence: 0.96,
        detectedCategory: 'محادثة عامة',
        detectedType: 'استفسار عام',
        isConversationalContinuation: false,
        isGeneralQuestion: true,
        reasoningSummary: 'محادثة أو سؤال عام يستوجب رداً حوارياً طبيعياً دون تحويل إلى كتاب رسمي.',
      };
    }
  }

  // 9. Formal Letter Creation («إعداد كتاب رسمي»)
  if (
    hasCreationCommand ||
    /^(ايفاد|مباشره|باشر|انفكاك|انفك|مواقف|المواقف|موقف|الموقف|صرف|مكافاه|شراء|تجهيز|تمديد|تاييد|عمل صادر)\b/.test(
      q,
    )
  ) {
    return {
      internalTask: 'write',
      mappedIntent: 'write',
      confidence: 0.95,
      detectedCategory: thread.activeTopic || detectRequestCategory(raw) || 'الإيفادات',
      detectedType: thread.activeType || detectRequestType(raw) || 'إيفاد',
      isConversationalContinuation: false,
      isGeneralQuestion: false,
      reasoningSummary: 'طلب إعداد كتاب رسمي مكتمل وفق الكليشات المعتمدة وقاعدة المنتسبين.',
    };
  }

  // Check if it's already-written text (default to fix)
  const looksLikeAlreadyWrittenText =
    raw.length >= 25 &&
    !hasCreationCommand &&
    /(يرجي التفضل|نرجو التفضل|اشاره الي|نود اعلامكم|نرفق لكم|تحيه طيبه|السلام عليكم ورحمه|تفضلوا|مع التقدير|المومأ اليه|للتفضل بالعلم|للتفضل بالاطلاع)/.test(
      q,
    );

  if (looksLikeAlreadyWrittenText) {
    return {
      internalTask: 'fix',
      mappedIntent: 'fix',
      confidence: 0.9,
      detectedCategory: 'تدقيق وتصحيح لغوي',
      detectedType: 'نص إداري جاهز للتصحيح',
      isConversationalContinuation: false,
      isGeneralQuestion: false,
      reasoningSummary: 'نص إداري مكتوب مسبقاً بحاجة إلى تصحيح لغوي فقط دون إعادة صياغة.',
    };
  }

  if (strongLetterKeywords) {
    return {
      internalTask: 'write',
      mappedIntent: 'write',
      confidence: 0.88,
      detectedCategory: thread.activeTopic || detectRequestCategory(raw) || 'كتب ومخاطبات أخرى',
      detectedType: thread.activeType || detectRequestType(raw),
      isConversationalContinuation: false,
      isGeneralQuestion: false,
      reasoningSummary: 'طلب يتضمن مفاتيح إدارية لكتاب رسمي.',
    };
  }

  // Default: fix
  return {
    internalTask: 'fix',
    mappedIntent: 'fix',
    confidence: 0.8,
    detectedCategory: 'تدقيق وتصحيح لغوي',
    detectedType: 'نص عام',
    isConversationalContinuation: false,
    isGeneralQuestion: false,
    reasoningSummary: 'الوضع الافتراضي للنصوص العادية: تصحيح إملائي ونحوي مع الحفاظ على المعنى.',
  };
}

export function classifyIntent(
  userRequest: string,
  hasPreviousLetter: boolean,
  history: ConversationHistoryMessage[] = [],
): TaskIntent {
  const result = classifyInternalTask(userRequest, history, hasPreviousLetter);
  return result.mappedIntent;
}

// ---------------------------------------------------------------------------
// Staff Directory Parsing & Deterministic Matching
// ---------------------------------------------------------------------------

export function parseStaffDirectory(rawNames: string): StaffEntry[] {
  const lines = rawNames.split(/\r?\n/);
  const entries: StaffEntry[] = [];
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const pipeParts = line.split('|').map((p) => p.trim());
    const parts =
      pipeParts.length >= 2
        ? pipeParts
        : line.split(/[,،]/).map((p) => p.trim());
    const name = (parts[0] ?? line).trim();
    const employeeId = (parts[1] ?? '').trim();
    const status =
      parts.slice(2).join(' | ').trim() || (employeeId ? 'مؤكد' : 'غير محدد');
    const hasTruncatedToken = name.includes('اللـ') || name.includes('الـ...');
    const needsReview = status !== 'مؤكد' || hasTruncatedToken || !employeeId;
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
    // Subsequence match (2+ tokens in order, first token matches index 0 or starts with name)
    const matchesFirst =
      queryTokens[0] === staffTokens[0] ||
      (queryTokens[0].length >= 4 &&
        (queryTokens[0].startsWith('ل') ||
          queryTokens[0].startsWith('ب') ||
          queryTokens[0].startsWith('و') ||
          queryTokens[0].startsWith('ف')) &&
        queryTokens[0].slice(1) === staffTokens[0]);

    if (queryTokens.length >= 2 && matchesFirst) {
      let idx = 1;
      let allFound = true;
      for (let q = 1; q < queryTokens.length; q++) {
        const pos = staffTokens.indexOf(queryTokens[q], idx);
        if (pos === -1) {
          allFound = false;
          break;
        }
        idx = pos + 1;
      }
      if (allFound) {
        return 82 + queryTokens.length * 5;
      }
    }
  }

  // Single-token query (e.g. "مرتضى" or "خير" or "قحطان")
  if (queryTokens.length === 1) {
    const rawQ = queryTokens[0];
    const cleanQ =
      rawQ.length >= 4 && (rawQ.startsWith('ل') || rawQ.startsWith('ب') || rawQ.startsWith('و') || rawQ.startsWith('ف'))
        ? rawQ.slice(1)
        : rawQ;

    if (cleanQ === staffTokens[0]) {
      // Bonus if it's the canonical staff member for that first name
      const isCanonical =
        (cleanQ === 'مرتضى' && sNorm.includes('جمال الدين')) ||
        (cleanQ === 'خير' && sNorm.includes('علي الهادي')) ||
        (cleanQ === 'محمد' && sNorm.includes('عارف')) ||
        (cleanQ === 'علي' && sNorm.includes('طالب موسى'));
      return isCanonical ? 75 : 50;
    }
  }

  // Unique 2-token compound (like "خير الدين" or "جمال الدين") or 3+ tokens inside staff name
  if (queryTokens.length >= 2 && sNorm.includes(qNorm)) {
    // Must not be just "عبد الله" or "محمد علي" matching everyone
    const bothGeneric = queryTokens.every((t) => GENERIC_SKIP_TOKENS.has(t));
    if (!bothGeneric) {
      return 60 + queryTokens.length * 3;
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

  // Detect any duplicate non-empty employee IDs across the directory
  const idCounts = new Map<string, number>();
  for (const entry of entries) {
    const id = entry.employeeId.trim();
    if (!id) continue;
    idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }
  const duplicateEmployeeIds = new Set<string>();
  for (const [id, count] of idCounts.entries()) {
    if (count > 1) duplicateEmployeeIds.add(id);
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

  // Scan longest windows first (6 -> 5 -> 4 -> 3 -> 2 -> 1 tokens)
  for (let winLen = 6; winLen >= 1; winLen--) {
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

      // For single numeric token, match exact employee IDs (respecting duplicate/status/truncation guards)
      if (winLen === 1 && /^\d{2,7}$/.test(windowTokens[0])) {
        const idToken = windowTokens[0];
        const prevNorm = i > 0 ? spans[i - 1].norm : '';
        const prev2Norm = i > 1 ? spans[i - 2].norm : '';
        const nextNorm = i + 1 < spans.length ? spans[i + 1].norm : '';
        const looksLikeAmount = /^(دينار|الف|ألف|مليون|دولار)$/.test(nextNorm);
        const looksLikeBookOrDate = /^(كتاب|ذي|العدد|عدد|سنه|سنة|عام|تاريخ|بتاريخ|يوم|شهر|\/)$/.test(prevNorm) ||
          /^(كتاب|ذي|العدد)$/.test(prev2Norm) ||
          /\//.test(text.slice(Math.max(0, spans[i].start - 2), Math.min(text.length, spans[i].end + 2)));
        const hasIdContext = /^(الوظيفي|الرقم|رقم)$/.test(prevNorm) || /^(الرقم|رقم)$/.test(prev2Norm);
        if (!looksLikeAmount && !looksLikeBookOrDate) {
          const idMatches = entries.filter((e) => e.employeeId.trim() === idToken);
          if (idMatches.length > 0 && (hasIdContext || idToken.length >= 4)) {
            const isDup = duplicateEmployeeIds.has(idToken) || idMatches.length > 1;
            const entry = idMatches[0];
            const isTruncated = entry.name.includes('اللـ') || entry.name.includes('الـ...');
            const mustReview =
              isDup || isTruncated || entry.status !== 'مؤكد' || entry.needsReview;
            if (!isDup && !mustReview) {
              usedIndices.add(i);
              const effTitle = getEffectiveTitle('', entry.name);
              const displayName = formatNameForDisplay(entry.name);
              matches.push({
                queryPhrase: spans[i].raw,
                explicitTitle: '',
                preferredTitle: effTitle.title,
                hasRoleTitle: effTitle.hasRoleTitle,
                status: 'confirmed',
                matched: entry,
                candidates: idMatches,
                formattedInline: `${effTitle.title} (${displayName} / الرقم الوظيفي (${entry.employeeId}))`,
              });
              continue;
            }
            if (isDup || mustReview) {
              usedIndices.add(i);
              const effTitle = getEffectiveTitle('', entry.name);
              matches.push({
                queryPhrase: spans[i].raw,
                explicitTitle: '',
                preferredTitle: effTitle.title,
                hasRoleTitle: effTitle.hasRoleTitle,
                status: 'ambiguous',
                matched: idMatches.length === 1 ? entry : undefined,
                candidates: idMatches,
              });
              continue;
            }
          }
        }
        continue;
      }

      // Skip multi-token windows that are all numbers
      if (windowTokens.every((t) => /^\d+$/.test(t))) continue;

      // For 1-token window, require it to NOT be a generic preposition/stopword, and length >= 3
      if (winLen === 1) {
        if (GENERIC_SKIP_TOKENS.has(windowTokens[0]) && windowTokens[0] !== 'مرتضى') {
          continue;
        }
        if (windowTokens[0].length < 3) continue;
      }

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

      // If candidates include canonical department member for "مرتضى" (486), resolve to them
      if (uniqueCandidates.length > 1 && (windowTokens[0] === 'مرتضى' || windowTokens[0] === 'ومرتضى')) {
        const canonical = uniqueCandidates.find((c) => c.employeeId === '486');
        if (canonical) {
          uniqueCandidates.splice(0, uniqueCandidates.length, canonical);
        }
      }

      // Require >=2 non-trivial tokens OR an exact compound match (e.g. "خير الدين")
      const nonTrivialCount = windowTokens.filter((t) => !GENERIC_SKIP_TOKENS.has(t)).length;
      if (winLen === 2 && nonTrivialCount === 0 && uniqueCandidates.length > 2) {
        continue;
      }

      // For a match that matches more than 5 people without canonical resolution, skip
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
        const isDuplicateId =
          Boolean(entry.employeeId.trim()) &&
          duplicateEmployeeIds.has(entry.employeeId.trim());
        const isTruncated =
          entry.name.includes('اللـ') || entry.name.includes('الـ...');
        if (
          entry.status !== 'مؤكد' ||
          entry.needsReview ||
          isDuplicateId ||
          isTruncated ||
          !entry.employeeId.trim()
        ) {
          matches.push({
            queryPhrase: rawPhrase,
            explicitTitle,
            preferredTitle: effTitle.title,
            hasRoleTitle: effTitle.hasRoleTitle,
            status: 'ambiguous',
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
        const effTitle = getEffectiveTitle(explicitTitle, uniqueCandidates[0].name);
        matches.push({
          queryPhrase: rawPhrase,
          explicitTitle,
          preferredTitle: effTitle.title,
          hasRoleTitle: effTitle.hasRoleTitle,
          status: 'ambiguous',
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
      const hasUnconfirmed = m.candidates.some(
        (c) => c.status !== 'مؤكد' || c.needsReview,
      );
      if (hasUnconfirmed) {
        const list = m.candidates
          .map(
            (c) =>
              `${formatNameForDisplay(c.name)} (الحالة: ${c.status} — قيد المراجعة: ${c.employeeId})`,
          )
          .join(' | ');
        lines.push(
          `- تنبيه مهم للنص "${m.queryPhrase}": السجل حالته غير مؤكدة ويحتاج تأكيداً يدوياً. يُمنع إدراج الرقم الوظيفي تلقائياً أو التخمين! اكتب الاسم دون رقم واطلب من المستخدم التأكيد. السجلات: ${list}`,
        );
      } else {
        const list = m.candidates
          .map((c) => `${formatNameForDisplay(c.name)} / الرقم الوظيفي (${c.employeeId})`)
          .join(' | ');
        lines.push(
          `- تنبيه تطابق متعدد للنص "${m.queryPhrase}": يوجد أكثر من موظف مطابق. لا تخمّن الرقم الوظيفي؛ اذكر للمستخدم الأسماء المطابقة واطلب التحديد: ${list}`,
        );
      }
    }
  } else {
    // Also provide quick check for any short 1-word known names explicitly mentioned in user rules
    const normText = normalizeArabic(text);
    if (normText.includes('خير الدين')) {
      const khair = entries.find((e) => normalizeArabic(e.name).includes('خير الدين'));
      if (khair && khair.status === 'مؤكد' && !khair.needsReview) {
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
  const mentionsPosition =
    /(?:^|[^\u0621-\u064A])(موقف|الموقف|مواقف|المواقف|موقفي|موقفين)(?:[^\u0621-\u064A]|$)/.test(n) ||
    /(موقف|مواقف)/.test(n);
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

  // 1. General Question / Administrative QA: must NOT turn into an administrative letter
  if (intent === 'question') {
    if (/(?:إلى|الى)\s*[:/]|الموضوع\s*[:/]|(?:العدد|الرقم)\s*[:/]|يرجى التفضل بالموافقة والإيعاز|إشارة إلى كتابكم ذي العدد/.test(body)) {
      issues.push('تم تحويل استفسار عام إلى كتاب رسمي دون مبرر. يجب الإجابة مباشرة بشكل حواري وموضوعي.');
    }
    return { passed: issues.length === 0, issues, warnings };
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

    // Check duplicate-ID / non-confirmed records were NOT guessed/inserted
    for (const m of [...staffReport.duplicateMatches, ...staffReport.ambiguousMatches]) {
      for (const c of m.candidates) {
        if ((c.status !== 'مؤكد' || c.needsReview) && c.employeeId && body.includes(`(${c.employeeId})`)) {
          issues.push(
            `تم إدراج رقم وظيفي غير مؤكد قيد المراجعة (${c.employeeId}) للموظف ${formatNameForDisplay(c.name)}. يُمنع استخدامه؛ يجب طلب توضيح الرقم الصحيح.`,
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

// ---------------------------------------------------------------------------
// Unified Task Instructions for All 9 Internal Categories
// ---------------------------------------------------------------------------

export function buildUnifiedTaskInstructions(
  classification: TaskClassification,
  params: {
    previousLetter?: string;
    thread?: ConversationThreadAnalysis;
    positionScope?: PositionReportScope | null;
  } = {},
): string {
  const { internalTask } = classification;
  const { previousLetter = '', thread } = params;

  if (internalTask === 'fix') {
    return `
المهمة المحددة لهذا الطلب: تدقيق وتصحيح إملائي ونحوي وترقيمي فقط.
قواعد إلزامية صارمة:
1. صحّح حصراً الأخطاء الإملائية (الهمزات بأنواعها، التاء المربوطة والهاء، الألف المقصورة والياء، باء الجر المتصلة بأل التعريف، والخلط الصوتي بين الضاد والظاء، والكلمات الملتحمة خطأً) والأخطاء النحوية والترقيم (الفواصل، النقاط، علامات الاستفهام).
2. استخدم الحركات الضرورية فقط لمنع اللبس (تنوين الفتح في: بناءً، نظراً، إشارةً، إلحاقاً، أيضاً، جداً، يوماً، مبلغاً) ودون تشكيل كامل الكلمات.
3. يُمنع منعاً باتاً ونهائياً إعادة صياغة الجمل السليمة أو تغيير أسلوب الكاتب أو ترتيب العبارات إذا كانت صحيحة لغوياً.
4. يُمنع منعاً باتاً تحويل النص العادي إلى كتاب رسمي أو أمر إداري إذا لم يكن النص أصلاً كتاباً إدارياً.
5. يُمنع منعاً باتاً حذف أي معلومة أو إضافة أي معلومة أو تفاصيل أو مبالغ أو تواريخ لم يكتبها المستخدم.
6. أخرج النتيجة حصراً بالصيغة الآتية:
[المختصر]:
تصحيح إملائي ونحوي وترقيمي للنص مع الحفاظ الكامل على المعنى الأصلي.

[المتن]:
(النص كاملاً بعد التصحيح فقط، دون أي تعليق أو شرح أو قائمة أخطاء أو مقدمات)
`.trim();
  }

  if (internalTask === 'refine') {
    return `
المهمة المحددة لهذا الطلب: تحسين الصياغة الإدارية وترقية الأسلوب الرسمي.
قواعد إلزامية صارمة:
1. حسّن الأسلوب الإداري العراقي الرصين، ورتب الأفكار بتسلسل منطقي سليم، واحذف التكرار والحشو اللفظي غير المفيد.
2. حافظ بدقة تامة على 100% من جميع المعلومات الواردة: الأسماء الكاملة، الأرقام الوظيفية، التواريخ، المدد، المبالغ المالية، الأسباب، والجهات.
3. اضبط علامات الترقيم (الفواصل الإدارية، النقاط) واستخدم الحركات الضرورية فقط عند الحاجة لتوضيح المعنى.
4. التزم بالصيغة الموحدة للأسماء الوظيفية المعتمدة.
5. أخرج النتيجة حصراً بالصيغة الآتية:
[المختصر]:
(خلاصة موجزة جداً من سطر واحد لموضوع النص)

[المتن]:
(متن النص كاملاً بعد تحسين الصياغة الإدارية، دون ترويسة مؤسسة أو عنوان أو إلى/م أو توقيع)
`.trim();
  }

  if (internalTask === 'administrative_qa') {
    return `
المهمة المحددة لهذا الطلب: الإجابة الإدارية المتخصصة عن سؤال أو استفسار تنظيمي.
قواعد إلزامية:
1. أجب مباشرة بموضوعية ووضوح واحترافية استناداً إلى أصول المخاطبات الإدارية العراقية والأنظمة والتعليمات النافذة.
2. ناقش الاستفسار واشرح الخطوات أو الشروط بدقة، وإذا طلب رأياً أو مقترحاً قدم اقتراحات عملية رصينة.
3. لا تحوّل الاستفسار إلى كتاب رسمي أو صيغ روتينية جامدة ولا تضع ترويسة أو كليشة كتاب.
4. ابدأ إجابتك مباشرة بالوسم:
[إجابة عامة]:
ثم نص الإجابة والشرح الإداري الشامل والمباشر.
`.trim();
  }

  if (internalTask === 'cliche_search') {
    return `
المهمة المحددة لهذا الطلب: عرض وتوضيح الكليشة الرسمية المعتمدة وبيان حقولها وشروط استخدامها.
قواعد إلزامية:
1. اعرض نص الكليشة الرسمية المعتمدة بدقة كما نصت عليها ضوابط القسم (مثل كليشة المباشرة، كليشة الانفكاك، كليشة الإيفاد، كليشة الشكر، كليشة التأييد).
2. بيّن الحقول المتغيرة التي يجب ملؤها (مثل الاسم والرقم الوظيفي، العدد والتاريخ، المحافظة، المدة) بأسلوب إرشادي واضح.
3. لا تؤلف كليشات تخمينية غير مطابقة لأصول المخاطبات الرسمية.
4. ابدأ بالوسم:
[إجابة عامة]:
ثم النموذج والشرح الإرشادي المباشر.
`.trim();
  }

  if (internalTask === 'general_chat') {
    return `
المهمة المحددة لهذا الطلب: محادثة حوارية عامة أو إجابة عن استفسار عام.
قواعد إلزامية:
1. أجب بأسلوب ذكي وطبيعي ومباشر ولطيف، تماماً كمساعد إداري خبير وذكي.
2. لا تحوّل الأسئلة العامة أو التحايا إلى كتب إدارية إطلاقاً.
3. كن واضحاً وموجزاً في الأمور البسيطة، وشاملاً ومفصلاً عندما يتطلب السؤال ذلك.
4. ابدأ إجابتك مباشرة بالوسم:
[إجابة عامة]:
ثم نص الرد المباشر.
`.trim();
  }

  if (internalTask === 'incoming_analysis') {
    return `
المهمة المحددة لهذا الطلب: تحليل كتاب رسمي وارد واستخلاص محاوره وإعداد مقترح إجابة رسمية أو هامش إداري عليه.
قواعد إلزامية:
1. استخلص بدقة: جهة الإصدار، رقم وتاريخ الكتاب الوارد، الموضوع الأساسي، والقرار أو التوجيه المطلوب.
2. إذا كان المطلوب إعداد جواب رسمي: صغ متن كتاب الجواب كاملاً وفق الأسلوب الإداري المعتمد، مشيراً إلى كتابهم الوارد: «إشارة إلى كتابكم ذي العدد (...) في (.../.../...)»، وأخرج النتيجة بصيغة:
[المختصر]:
(خلاصة الجواب)

[المتن]:
(متن كتاب الإجابة الرسمي كاملاً جاهزاً للنسخ)
3. إذا كان المطلوب تحليلاً أو صياغة هامش إداري: ابدأ بـ [إجابة عامة]: واعرض التحليل أو الهامش المقترح.
`.trim();
  }

  if (internalTask === 'followup') {
    return `
المهمة المحددة لهذا الطلب: تعديل كتاب سابق وإعادة كتابته كاملاً بعد تطبيق التعديل.
قواعد إلزامية:
1. اقرأ متن الكتاب السابق أدناه بدقة متناهية:
${previousLetter ? previousLetter : '(لا يوجد نص سابق محفوظ)'}
2. طبّق التعديل الذي طلبه المستخدم تحديداً (مثل تغيير التاريخ، أو تعديل الاسم، أو تغيير المدة، أو إضافة سائق/عجلة).
3. حافظ حرفياً على جميع المعلومات الأخرى في الكتاب السابق دون أي حذف أو تشويه.
4. إذا تغيرت مدة الإيفاد أو تاريخه، حدّث تاريخ الذهاب وتاريخ العودة وفق المرجع الزمني المحسوب أدناه.
5. أعد كتابة **متن الكتاب كاملاً المحدّث**، جاهزاً للنسخ مباشرة، دون الاكتفاء بسطر واحد يصف التعديل.
6. أخرج النتيجة حصراً بالصيغة الآتية:
[المختصر]:
(خلاصة موجزة جداً لموضوع الكتاب بعد التعديل)

[المتن]:
(متن الكتاب الكامل المحدّث كاملاً)
`.trim();
  }

  if (internalTask === 'context_continuation') {
    const slotInfo = thread?.summaryOfSlots ? `البيانات المتراكمة عبر الحوار:\n${thread.summaryOfSlots}\n` : '';
    return `
المهمة المحددة لهذا الطلب: استكمال كتاب رسمي يجري بناؤه عبر حوار متصل وتجميع الحقول من الرسائل المتتابعة.
${slotInfo}قواعد إلزامية:
1. ادمج جميع البيانات التي قدمها المستخدم عبر الرسائل المتتابعة (الوجهة/المحافظة، أسماء المنتسبين المعتمدة وأرقامهم الوظيفية، المدة المحسوبة، الغرض، بيانات العجلة إن وجدت).
2. لا تطلب من المستخدم إعادة أي معلومة سبق أن ذكرها في الرسائل السابقة.
3. التزم بالقالب المعتمد واعرض الكتاب الرسمي كاملاً ومكتملاً بالبيانات المتوفرة حتى الآن.
4. أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة موجزة لموضوع الكتاب)

[المتن]:
(متن الكتاب الإداري الرسمي كاملاً)
`.trim();
  }

  // internalTask === 'write'
  return `
المهمة المحددة لهذا الطلب: إعداد كتاب إداري رسمي مكتمل وفق الكليشات المعتمدة في قاعدة المعرفة.
قواعد إلزامية لا يجوز مخالفتها:
1. استند إلى القوالب والنماذج الرسمية المسترجعة أدناه وأكمل متن الكتاب وفق أسلوبها الرسمي وعباراتها المعتمدة — لا تؤلف سطراً مختصراً وحافظ على جميع التفاصيل التي ذكرها المستخدم.
2. التزم حرفياً بـ «نتائج المطابقة الآلية الموثقة من دليل الموظفين المعتمد» أدناه:
   - اكتب الاسم الكامل كما هو موثق دون اختصار.
   - اكتب الرقم الوظيفي دائماً بهذه الصيغة الموحدة:
     في متن الكتاب: اللقب (الاسم الكامل / الرقم الوظيفي (الرقم))
     مثال: السيد (مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486))
     وعند التعداد أو القائمة (بدون قوسين خارجيين، القوسان حول الرقم فقط):
     1- السيد علي طالب موسى جاسم / الرقم الوظيفي (547).
   - إذا كانت الصفة الوظيفية (السائق، القارئ، المصور، الشيخ، الدكتور، الحاج) مذكورة، احتفظ بها ولا تضع قبلها كلمة "السيد".
   - اسم خير الدين يُكتب حصراً: الشيخ الدكتور (خير الدين علي الهادي سليمان / الرقم الوظيفي (9342)) ما لم تُحدد صفة وظيفية أخرى.
   - يُمنع منعاً باتاً تخمين أي رقم وظيفي غير موجود أو استخدام رقم حالته (تحقق_الرقم_مكرر).
3. في كتب المباشرة: الكليشة الرسمية:
   «إشارة إلى كتابكم ذي العدد (...) في (.../.../...)، باشر السيد (الاسم الكامل / الرقم الوظيفي (...)) في مقر عمله بتاريخ (.../.../...) (ق.ظ)، للتفضل بالعلم والاطلاع.»
   لا تخترع رقم الكتاب المرجعي غير المذكور، وضع (...) مكانه.
4. في كتب الانفكاك: الكليشة الرسمية:
   «إشارة إلى كتابكم ذي العدد (...) في (.../.../...)، انفك السيد (الاسم الكامل / الرقم الوظيفي (...)) من قسمنا بتاريخ (.../.../...) (ب.ظ)، للتفضل بالعلم مع التقدير.»
5. في الإيفادات:
   - ليوم واحد: «لمدة يوم واحد، والعودة في اليوم نفسه» مع ذكر اليوم والتاريخ.
   - لعدة أيام: «لمدة يومين والعودة بتاريخ (29/12/2026)» (المدة ثم والعودة بتاريخ (التاريخ) مباشرة دون اسم اليوم أو كلمة الموافق بعد بتاريخ).
   - يُمنع منعاً باتاً استخدام عبارة «ابتداءً من» في كتب الإيفاد.
   - السائق إن وُجد يُذكر آخر القائمة مع بيانات العجلة إن ذكرها المستخدم.
6. في المواقف اليومية:
   - عند طلب «المواقف» بصيغة عامة، يجب إخراج موقفين معاً بالترتيب: أولاً موقف السادة المسؤولين، ثم ثانياً موقف المنتسبين.
7. لا تخترع أي معلومة لم يذكرها المستخدم: لا مبلغ مالي، لا سبب غير مذكور، لا رقم كتاب، لا نوع عجلة. ضع (…) مكان غير المذكور.
8. التزم بالسلامة اللغوية التامة واستخدم الحركات الضرورية فقط (مثل تنوين الفتح).
9. أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة موجزة جداً من سطر واحد لموضوع الكتاب)

[المتن]:
(متن الكتاب الإداري الرسمي كاملاً فقط، دون ترويسة مؤسسة، ودون عنوان أو موضوع، ودون عبارة إلى/م، ودون تحية خارجية، ودون خاتمة أو توقيع، جاهزاً للنسخ الفوري)
`.trim();
}
