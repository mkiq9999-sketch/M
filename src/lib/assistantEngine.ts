import { parseCanonicalStaffList } from './staffParser.ts';
import type {
  ExampleItem,
  MemoryStore,
  PatternMap,
  ScoredExample,
  StaffEntry,
} from '../types.ts';
import type { DateResolutionReport, DispatchCalculation } from './baghdadTime.ts';
import {
  analyzeDocMeta,
  expandIraqiAdministrativeTerms,
  extractFeatureCounts,
  getCachedBaseIndex,
  memoryBlocks,
  vectorizeWithIdf,
  warmKnowledgeBaseIndex,
} from './retrieval.ts';

export { warmKnowledgeBaseIndex };

export type InternalTaskType =
  | 'fix'                   // 1. تصحيح إملائي ونحوي فقط
  | 'refine'                // 2. تحسين الصياغة الإدارية
  | 'write'                 // 3. إعداد كتاب رسمي
  | 'administrative_qa'     // 4. الإجابة عن سؤال إداري
  | 'followup'              // 5. إعداد أو استكمال كتاب سابق
  | 'cliche_search'         // 6. البحث عن كليشة أو قاعدة إدارية
  | 'general_chat'          // 7. محادثة أو استفسار عام
  | 'incoming_analysis'     // 8. تحليل نص أو كتاب وارد
  | 'context_continuation'  // 9. تنفيذ طلب مرتبط بسياق سابق
  | 'clarification_needed'; // 10. طلب غامض أو ناقص يتطلب سؤالاً توضيحياً قبل التنفيذ

export type TaskIntent = 'write' | 'fix' | 'refine' | 'followup' | 'question';

export type AdministrativeDomain =
  | 'الإيفادات'
  | 'المواقف اليومية'
  | 'المباشرات والانفكاكات'
  | 'الإجازات'
  | 'المكافآت'
  | 'الصرف والسلف المستديمة'
  | 'الشراء'
  | 'تشكيل اللجان'
  | 'تأييدات الاستمرارية بالخدمة'
  | 'الكتب الصادرة والواردة'
  | 'طلبات الموافقة والإيعاز'
  | 'الاستفسارات الإدارية'
  | 'تدقيق وتصحيح لغوي'
  | 'تحسين صياغة'
  | 'تعديل كتاب سابق'
  | 'قواعد وكليشات'
  | 'محادثة عامة'
  | 'غير محدد';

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
    case 'clarification_needed':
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

export interface ExtractedRequestFacts {
  destination: string | null;
  durationDays: number | null;
  durationPhrase: string | null;
  purpose: string | null;
  leaveType: string | null;
  targetEntity: string | null;
  dateHints: string[];
  hasConcreteDate: boolean;
  amountPhrases: string[];
  bookRefHints: string[];
  vehicleHints: string[];
  addedParagraph: string | null;
  removedTarget: string | null;
  preserveRest: boolean;
  hasEmbeddedTextBody: boolean;
}

export interface MultiGoalSubTask {
  order: number;
  task: InternalTaskType;
  action: string;
  description: string;
}

export interface MultiGoalPlan {
  isMultiGoal: boolean;
  subTasks: MultiGoalSubTask[];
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

export interface RequestAnalysisResult {
  primaryIntent: InternalTaskType;
  mappedIntent: TaskIntent;
  operationType: string;
  domain: AdministrativeDomain;
  retrievalCategory: string | null;
  detectedType: string;
  extractedFacts: ExtractedRequestFacts;
  missingFields: string[];
  needsClarification: boolean;
  clarificationQuestion: string | null;
  isFollowupOnPrevious: boolean;
  multiGoal: MultiGoalPlan;
  thread: ConversationThreadAnalysis;
  classification: TaskClassification;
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
// Category & Type Detection (Enhanced with Iraqi dialect, phonetics & 12 Domains)
// ---------------------------------------------------------------------------

export const ENHANCED_CAT_KEYS: Array<[string, string[]]> = [
  ['الإيفادات', ['ايفاد', 'ايفاده', 'محفل', 'سفر', 'الي محافظه', 'زياره ميدانيه', 'ندوه', 'موفد', 'ندز', 'نودي', 'دز']],
  ['المباشرات والانفكاكات', ['مباشر', 'مباشره', 'باشر', 'انفك', 'انفكاك', 'داوم', 'التحق']],
  ['المواقف', ['موقف يومي', 'الموقف اليومي', 'موقف', 'مواقف']],
  ['الصرف والمكافآت', ['صرف', 'مكافا', 'مكافاه', 'مكافئ', 'مكافيه', 'اكراميه', 'نكافئ', 'مبلغ', 'سلفه', 'مستديمه', 'دينار', 'مستحقات']],
  ['المخصصات', ['مخصص', 'مخصصات', 'زوجيه', 'طفل', 'شهاده', 'اطفال']],
  ['الإجازات', ['اجاز', 'اجازه', 'عمره', 'مرضيه', 'اعتياديه', 'رخصه']],
  ['شراء وتجهيز وصيانة', ['شراء', 'تجهيز', 'صيانه', 'سبلت', 'اطار', 'تكييف', 'مواد', 'مستلزمات', 'تصليح', 'مكتبه']],
  ['عمل صادر', ['عمل صادر', 'صادر', 'هامش']],
  ['تأييدات ومخاطبات', ['تاييد', 'نؤيد', 'استمراريه', 'شكر وتقدير']],
];

export const ENHANCED_TYPE_KEYS: Array<[string, string[]]> = [
  ['موقف يومي', ['موقف يومي', 'الموقف اليومي', 'مواقف اليوم', 'مواقف', 'المواقف', 'موقف المسؤولين', 'موقف الساده المسؤولين', 'موقف منتسب', 'موقف المنتسبين', 'موقف الاخوه', 'موقف الساده', 'بيان موقف', 'موقف']],
  ['انفكاك', ['انفكاك', 'انفك', 'فك ارتباط']],
  ['مباشرة', ['مباشره', 'مباشر', 'باشر', 'داوم', 'التحق']],
  ['تمديد', ['تمديد']],
  ['إيفاد', ['ايفاد', 'موفد', 'ندز', 'نودي']],
  ['مكافأة', ['مكافا', 'مكافاه', 'مكافئ', 'مكافيه', 'اكراميه', 'نكافئ']],
  ['صرف', ['سلفه', 'مستديمه', 'صرف سلفه', 'صرف مبلغ', 'صرف']],
  ['شراء', ['شراء', 'اطار', 'تجهيز', 'صيانه', 'تصليح']],
  ['تأييد', ['تاييد', 'نؤيد', 'استمراريه']],
  ['شكر وتقدير', ['شكر وتقدير', 'كتاب شكر', 'تثمين']],
  ['مخصصات', ['مخصصات', 'مخصص']],
  ['إجازة', ['اجازه', 'اجاز', 'رخصه']],
  ['راتب', ['راتب', 'رواتب']],
  ['أمر إداري', ['امر اداري', 'تشكيل لجنه', 'لجنه']],
];

function normalizeRequestPhonetics(req: string): string {
  return normalizeArabic(req)
    .replace(/موضف/g, 'موظف')
    .replace(/الوضيف/g, 'الوظيف')
    .replace(/وضيفه/g, 'وظيفه')
    .replace(/محافضه/g, 'محافظه')
    .replace(/(^|\s)(?:افضل|افظل)(?=\s|$)/g, '$1افضل')
    .replace(/حظور/g, 'حضور')
    .replace(/نضام/g, 'نظام')
    .replace(/(^|\s)(?:نضر|نضرا)(?=\s|$)/g, '$1نظر')
    .replace(/فظلا|تفظل/g, 'تفضل')
    .replace(/ظوابط/g, 'ضوابط')
    .replace(/(^|\s)(?:ايفاذ|ايفات)(?=\s|$)/g, '$1ايفاد')
    .replace(/(^|\s)(?:سياغه|سياغ)(?=\s|$)/g, '$1صياغه')
    .replace(/(^|\s)استماريه(?=\s|$)/g, '$1استمراريه')
    .replace(/(^|\s)سيانه(?=\s|$)/g, '$1صيانه')
    .replace(/(^|\s)(?:نكافي|نكافئ|مكافيه|مكافايه)(?=\s|$)/g, '$1مكافاه')
    .replace(/(^|\s)(?:سويللي|سولي)(?=\s|$)/g, '$1سويلي')
    .replace(/(^|\s)(?:عدللي|عدلي)(?=\s|$)/g, '$1عدل لي')
    .replace(/(^|\s)(?:رتبلي|ردبلي)(?=\s|$)/g, '$1رتب لي')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasColloquialDispatchCues(req: string): boolean {
  const norm = normalizeRequestPhonetics(req);
  const hasSendVerb = /(?:^|\s)(?:ندز|دز|دزلي|تدز|نودي|ودي|وديلي|طرش|نبعث)(?=\s|$)/.test(norm);
  const hasDestOrStaffOrDriver =
    Boolean(extractDestinationProvince(req)) ||
    /(سائق|عجله|سياره|ويا|موفد|فلان|منتسب|محافظه|يومين|ايام|يوم واحد|باجر)/.test(norm);
  const hasNonDispatchDomain = /(اجازه|مباشره|انفكاك|راتب|مكافاه|تاييد|شراء|موقف|كتاب شكر|شكر وتقدير|سلفه)/.test(norm);
  return hasSendVerb && hasDestOrStaffOrDriver && !hasNonDispatchDomain;
}

export function detectRequestCategory(req: string): string | null {
  const r = expandIraqiAdministrativeTerms(normalizeRequestPhonetics(req));
  if (hasColloquialDispatchCues(req)) return 'الإيفادات';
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
  const n = normalizeRequestPhonetics(req);
  const r = expandIraqiAdministrativeTerms(n);
  // Check more specific combos first
  if (n.includes('تمديد') && n.includes('ايفاد')) return 'تمديد';
  if (n.includes('تمديد') && n.includes('اجاز')) return 'تمديد';
  if (hasColloquialDispatchCues(req)) return 'إيفاد';
  if (/(مكافاه|اكراميه|تكريم)/.test(r)) return 'مكافأة';
  if (/(صرف|سلفه|مستديمه)/.test(n) && !/(مكافاه)/.test(n)) return 'صرف';
  if (/(تشكيل لجنه|لجنه جرد|لجنه تحقيق|لجنه مشتريات|امر اداري)/.test(n)) return 'أمر إداري';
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
  const dePrepositioned = norm.replace(/(^|\s)لل(?=\S)/g, '$1ال');
  for (const prov of IRAQI_PROVINCES) {
    const pNorm = normalizeArabic(prov);
    if (norm.includes(pNorm) || dePrepositioned.includes(pNorm)) {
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
    /^(تصحيح فقط|صحح فقط|تدقيق املائي فقط|تدقيق املائي|حسن الصياغه|تحسين الصياغه|باشر|انفك|المواقف|موقف|موقف يومي|سويلي كتاب|سوي كتاب|سو كتاب|اريد كتاب|اكتب كتاب|عمل صادر|كتاب شكر|تاييد|شكر وتقدير|ما هي عاصمه|من انت|شكرا)(?=\s|$)/i.test(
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
      /(مع|للمنتسب|للسيد|للموظف|بتاريخ|السيد|الشيخ|الدكتور|السائق|القارئ|المصور|خليه|خلي|أضف|ضيف|بدل|غير|عدل|احذف|ارفع|كمل|استمر|نفسه|السابق|إلى|الى)/.test(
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
    } else {
      parts.push(`إعداد كتاب رسمي (${detectedTopic})`);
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

function extractFactsFromRequest(
  userRequest: string,
  previousLetter: string,
  thread: ConversationThreadAnalysis,
): ExtractedRequestFacts {
  const raw = userRequest.trim();
  const q = normalizeRequestPhonetics(raw);

  const destination = extractDestinationProvince(raw) || thread.destination;
  const duration = extractDurationExpression(raw) ?? (
    thread.durationDays && thread.durationPhrase
      ? { days: thread.durationDays, phrase: thread.durationPhrase }
      : null
  );
  const purpose = extractPurposeExpression(raw) || thread.purpose;

  const leaveMatch = q.match(/(مرضيه|اعتياديه|عمره|امومه|زمنيه|دراسيه)/);
  const leaveType = leaveMatch ? leaveMatch[1] : null;

  const targetMatch = raw.match(
    /(?:للسيد|إلى|الى|في|لصالح|على|لـ)?\s*(للمتولي(?:\s+الشرعي)?|المتولي(?:\s+الشرعي)?|قسم\s+[^\n،.]+|شعبة\s+[^\n،.]+|مكتب\s+[^\n،.]+|المكتبة|دار القرآن الكريم|الشؤون الإدارية(?: والمالية)?)/,
  );
  const rawTarget = targetMatch ? targetMatch[1].trim() : null;
  const targetEntity = rawTarget ? rawTarget.replace(/^للمتولي/, 'المتولي') : null;

  const dateHints: string[] = [];
  const dateMatches = raw.match(/\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*\d{2,4}/g);
  if (dateMatches) dateHints.push(...dateMatches.map((d) => d.replace(/\s+/g, '')));
  const relDateMatches = Array.from(
    q.matchAll(
      /(?:^|\s)(باجر|بكره|غدا|عكبه|عقب باجر|بعد غد|اليوم|امس|البارحه|الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه|السبت)(?=\s|$)/g,
    ),
  ).map((m) => m[1]);
  if (relDateMatches.length > 0) dateHints.push(...Array.from(new Set(relDateMatches)));
  const hasConcreteDate = dateHints.length > 0;

  const amountPhrases: string[] = [];
  const amountMatches = raw.match(/(?:\d[\d,.\u0660-\u0669]*\s*(?:ألف|الف|مليون|دينار)[^\n،.]*|مبلغ\s+(?:وقدره|قدره)?\s*[^\n،.]+)/g);
  if (amountMatches) amountPhrases.push(...amountMatches.map((m) => m.trim()));

  const bookRefHints: string[] = [];
  const refMatches = raw.match(/(?:كتاب(?:كم)?\s+ذي\s+العدد|ذي\s+العدد|الامر\s+الاداري\s+ذي\s+العدد)\s*[^\n،.]+/g);
  if (refMatches) bookRefHints.push(...refMatches.map((m) => m.trim()));

  const vehicleHints: string[] = [];
  const vehMatches = raw.match(/(?:السائق|عجلة\s+[^\n،.]+|المرقمة\s+[^\n،.]+|سيارة\s+[^\n،.]+|كوستر|ستاركس|باص|كرنفال)/g);
  if (vehMatches) vehicleHints.push(...Array.from(new Set(vehMatches.map((m) => m.trim()))));

  const addMatch = raw.match(
    /(?:ضيف|اضف|أضف|و?\s*ضيف|و?\s*اضف|و?\s*أضف)\s*(?:الفقرة\s*التالية|هذه?\s*الفقرة|هاي\s*المعلومة|المعلومة\s*التالية|العبارة\s*التالية|فقرة)?\s*[:\-]?\s*([^\n][\s\S]*)$/i,
  );
  let addedParagraph: string | null = null;
  if (addMatch && addMatch[1]) {
    const candidate = addMatch[1].trim();
    if (
      candidate &&
      !/^(التاليه|هذه|هاي|المعلومه|الفقره)\.?$/.test(normalizeRequestPhonetics(candidate))
    ) {
      addedParagraph = candidate;
    }
  }

  const removeMatch = raw.match(
    /(?:شيل|وخر|احذف|الغي)\s+(الفقرة\s*(?:الاولى|الأولى|الثانية|الثالثة|الأخيرة|\d+)|هاي\s*العبارة|هذه\s*العبارة|العبارة\s*[^\n،.]+)/i,
  );
  const removedTarget = removeMatch ? removeMatch[1].trim() : null;

  const preserveRest =
    /(خلي باقي الكتاب مثل ما هو|باقي الكتاب مثل ما هو|نفس الكتاب بس|خلي نفس الكتاب|مع الابقاء على|دون تغيير الباقي|ولا تغير الكلام)/.test(
      q,
    );

  const hasEmbeddedTextBody =
    Boolean(previousLetter && previousLetter.trim().length > 20) ||
    raw.includes('\n') ||
    /[:：]\s*\S{12,}/.test(raw) ||
    /(يرجي التفضل|اشاره الي|نرفق لكم|نود اعلامكم|الموما اليه|وبعد التحيه)/.test(q) ||
    raw.length >= 90;

  return {
    destination,
    durationDays: duration?.days ?? null,
    durationPhrase: duration?.phrase ?? null,
    purpose,
    leaveType,
    targetEntity,
    dateHints,
    hasConcreteDate,
    amountPhrases,
    bookRefHints,
    vehicleHints,
    addedParagraph,
    removedTarget,
    preserveRest,
    hasEmbeddedTextBody,
  };
}

function mapDomainToRetrievalCategory(domain: AdministrativeDomain, fallbackCat: string | null): string | null {
  switch (domain) {
    case 'الإيفادات':
      return 'الإيفادات';
    case 'المواقف اليومية':
      return 'المواقف';
    case 'المباشرات والانفكاكات':
      return 'المباشرات والانفكاكات';
    case 'الإجازات':
      return 'الإجازات';
    case 'المكافآت':
    case 'الصرف والسلف المستديمة':
      return 'الصرف والمكافآت';
    case 'الشراء':
      return 'شراء وتجهيز وصيانة';
    case 'تأييدات الاستمرارية بالخدمة':
      return 'تأييدات ومخاطبات';
    case 'تشكيل اللجان':
      return 'كتب ومخاطبات أخرى';
    case 'الكتب الصادرة والواردة':
      return fallbackCat === 'عمل صادر' ? 'عمل صادر' : 'كتب ومخاطبات أخرى';
    case 'طلبات الموافقة والإيعاز':
      return fallbackCat || 'كتب ومخاطبات أخرى';
    default:
      return fallbackCat;
  }
}

function detectAdministrativeDomain(
  raw: string,
  q: string,
  thread: ConversationThreadAnalysis,
  qcat: string | null,
  qtype: string,
): AdministrativeDomain {
  if (/(تشكيل لجنه|لجنه جرد|لجنه تحقيق|لجنه مشتريات)|(?:^|\s)لجنه(?=\s|$)/.test(q)) {
    return 'تشكيل اللجان';
  }
  if (/(تاييد|نؤيد|استمراريه بالخدمه|استمراريه)/.test(q) || qtype === 'تأييد') {
    return 'تأييدات الاستمرارية بالخدمة';
  }
  if (/(موقف يومي|مواقف|المواقف)|(?:^|\s)موقف(?=\s|$)/.test(q) || qcat === 'المواقف') {
    return 'المواقف اليومية';
  }
  if (/(مباشره|انفكاك|داوم|فك ارتباط)|(?:^|\s)(?:مباشر|باشر|انفك)(?=\s|$)/.test(q) || qcat === 'المباشرات والانفكاكات') {
    return 'المباشرات والانفكاكات';
  }
  if (/(اجازه|عمره|اعتياديه|مرضيه|رخصه)|(?:^|\s)يجاز(?=\s|$)/.test(q) || qcat === 'الإجازات') {
    return 'الإجازات';
  }
  if (/(مكافاه|اكراميه|تكريم)|(?:^|\s)نكافئ(?=\s|$)/.test(q) || qtype === 'مكافأة') {
    return 'المكافآت';
  }
  if (/(سلفه|مستديمه|صرف من السلفه|صرف مبلغ)|(?:^|\s)صرف(?=\s|$)/.test(q) || qtype === 'صرف') {
    return 'الصرف والسلف المستديمة';
  }
  if (/(شراء|تجهيز|صيانه|تصليح|نشتري|اشتري|مواد للمكتبه|سبلت|اطار|مواد)/.test(q) || qcat === 'شراء وتجهيز وصيانة') {
    return 'الشراء';
  }
  if (
    /(طلب موافقه|موافقه والايعاز|موافقه المتولي|استحصال موافقه|الايعاز الي|تاييد شكر|شكر وتقدير|كتاب شكر)/.test(
      q,
    ) &&
    !/(ايفاد|موفد|ندز|نودي|تمديد ايفاد)/.test(q)
  ) {
    return 'طلبات الموافقة والإيعاز';
  }
  if (/(ايفاد|موفد|تمديد ايفاد)/.test(q) || hasColloquialDispatchCues(raw) || qcat === 'الإيفادات') {
    return 'الإيفادات';
  }
  if (/(عمل صادر|كتاب وارد|هامش)|(?:^|\s)(?:صادر|وارد)(?=\s|$)/.test(q) || qcat === 'عمل صادر') {
    return 'الكتب الصادرة والواردة';
  }
  if (/للمتولي/.test(q)) {
    return 'طلبات الموافقة والإيعاز';
  }
  if (thread.activeTopic) {
    if (thread.activeTopic === 'الإيفادات') return 'الإيفادات';
    if (thread.activeTopic === 'المباشرات والانفكاكات') return 'المباشرات والانفكاكات';
    if (thread.activeTopic === 'الإجازات') return 'الإجازات';
    if (thread.activeTopic === 'المواقف') return 'المواقف اليومية';
    if (thread.activeTopic === 'الصرف والمكافآت') {
      return qtype === 'مكافأة' ? 'المكافآت' : 'الصرف والسلف المستديمة';
    }
    if (thread.activeTopic === 'شراء وتجهيز وصيانة') return 'الشراء';
    if (thread.activeTopic === 'تأييدات ومخاطبات') return 'تأييدات الاستمرارية بالخدمة';
    if (thread.activeTopic === 'عمل صادر') return 'الكتب الصادرة والواردة';
  }
  return 'غير محدد';
}

function collectMissingWriteFields(
  raw: string,
  domain: AdministrativeDomain,
  qtype: string,
  facts: ExtractedRequestFacts,
): string[] {
  const q = normalizeRequestPhonetics(raw);
  const missing: string[] = [];

  if (domain === 'الإيفادات') {
    if (!facts.destination) missing.push('الوجهة أو المحافظة');
    if (!facts.durationPhrase && !facts.hasConcreteDate) missing.push('تاريخ الإيفاد أو مدته');
  } else if (domain === 'المباشرات والانفكاكات') {
    if (!facts.hasConcreteDate || /بتاريخ محدد|في تاريخ محدد|يوم كذا/.test(q)) {
      missing.push('التاريخ المحدد');
    }
    if (!/(السيد|المنتسب|الموظف|السائق|الشيخ|الدكتور|القارئ|المصور|مرتضى|علي|خير الدين|فلان)/.test(q)) {
      missing.push('اسم المنتسب');
    }
  } else if (domain === 'الصرف والسلف المستديمة' || domain === 'المكافآت') {
    if (facts.amountPhrases.length === 0) missing.push('المبلغ المالي');
    if (
      domain === 'المكافآت' &&
      (/(هذا المنتسب)/.test(q) ||
        /(?:^|\s)(?:للمنتسب|للموظف)(?=\s|$)/.test(q) ||
        !/(السيد|الشيخ|الدكتور|القارئ|المصور|السائق|الست|فلان)\s+\S+/.test(q))
    ) {
      missing.push('اسم المنتسب');
    }
  } else if (domain === 'الشراء') {
    if (!facts.targetEntity && !facts.purpose && !/(مكتبه|قرطاسيه|مواد|سبلت|اطار|اجهزه)/.test(q)) {
      missing.push('تفاصيل المواد المطلوب شراؤها والجهة');
    }
  } else if (domain === 'غير محدد' && qtype === 'عام') {
    missing.push('موضوع الكتاب أو نوع المعاملة', 'الجهة المعنية');
  }

  return missing;
}

export function analyzeUserRequest(
  userRequest: string,
  history: ConversationHistoryMessage[] = [],
  previousLetter = '',
): RequestAnalysisResult {
  const raw = userRequest.trim();
  const q = normalizeRequestPhonetics(raw);
  const hasPreviousLetter = Boolean(previousLetter && previousLetter.trim().length > 20);
  const thread = analyzeConversationThread(raw, history, hasPreviousLetter ? previousLetter : '');
  const facts = extractFactsFromRequest(raw, previousLetter, thread);
  const qcat = detectRequestCategory(raw);
  const qtype = detectRequestType(raw);
  const domain = detectAdministrativeDomain(raw, q, thread, qcat, qtype);
  const wordCount = q ? q.split(/\s+/).filter(Boolean).length : 0;

  const isQuestionPhrasing =
    /^(مرحبا|اهلا|السلام عليكم|وعليكم السلام|صباح الخير|مساء الخير|من انت|ما وظيفتك|من صنعك|شكرا|تسلم|جزاك الله|الله يعطيك العافيه|يعطيك العافيه)/.test(
      q,
    ) ||
    /^(كيف|لماذا|شنو|شلون|ليش|متي|اين|هل|ما|من|كم|ماذا|هل يمكنك|هل تستطيع|اشرح|ما هو|ما هي|ما معني|ما الفرق|ما المقصود|كم عدد|اخبرني|عرفني|وضحلي|فهمني)(?=\s|$)/.test(
      q,
    ) ||
    raw.endsWith('؟') ||
    raw.endsWith('?');

  const hasCreationCommand =
    /(اعداد كتاب|اكتب كتاب|اكتب لي كتاب|صياغه كتاب|انشئ كتاب|انشاء كتاب|سوي كتاب|سويلي كتاب|سويلنا كتاب|سو كتاب|اريد كتاب|عمل صادر)/.test(
      q,
    );

  // Explicit vague command indicator ("دون تحديد موضوعه أو الجهة المعنية" or bare "اكتب كتاب رسمي")
  const explicitUnspecifiedTopicMarker =
    /(دون تحديد موضوعه|بدون تحديد موضوع|دون تحديد الجهة|بدون موضوع)/.test(raw) ||
    (hasCreationCommand && domain === 'غير محدد' && qtype === 'عام' && !thread.activeTopic);

  // Multi-goal detection
  const hasFixVerb = /(تصحيح|صحح|صححلي|دقق|دققلي|صلح الاخطاء|تصحيح الاخطاء)/.test(q);
  const hasAddVerb = /(ضيف|اضف|مع اضافه|زياده فقره)/.test(q);
  const hasAddParagraphTarget = /(الفقره|فقره|العباره|عباره|المعلومه|معلومه|الجمله)/.test(q);
  const isFixAndAddMultiGoal = hasFixVerb && hasAddVerb && hasAddParagraphTarget;

  const hasFollowupEditVerb =
    /(عدل التاريخ|غير التاريخ|بدل التاريخ|نفس الكتاب السابق|الكتاب السابق|نفس الكتاب بس|خلي نفس الكتاب|خلي باقي الكتاب مثل ما هو|شيل الفقره|وخر الفقره|احذف الفقره|شيل هاي العباره|ضيف هاي المعلومه|عدل لي هذا الكتاب|خلي الكتاب للمتولي)/.test(
      q,
    ) ||
    (hasPreviousLetter &&
      (/^(عدل|غير|بدل|اضف|ضيف|احذف|شيل|وخر|خليه|خليها|خلي|اجعله|استبدل|زيد|نقص|ارفع|الغي)(?=\s|$)/.test(q) ||
        /(غير الاسم|بدل الاسم|غير المحافظه|بدل المحافظه|اضف السائق|ضيف السائق|خليه يومين|سوي يومين|ارفع الاسم|غير الغرض)/.test(q)) &&
      raw.length <= 240);

  const buildResult = (opts: {
    primaryIntent: InternalTaskType;
    operationType: string;
    domain: AdministrativeDomain;
    retrievalCategory: string | null;
    detectedType: string;
    confidence: number;
    isContinuation: boolean;
    reasoning: string;
    missingFields?: string[];
    needsClarification?: boolean;
    clarificationQuestion?: string | null;
    multiGoal?: MultiGoalPlan;
  }): RequestAnalysisResult => {
    const mappedIntent = mapInternalTaskToIntent(opts.primaryIntent);
    const isGeneralQuestion = mappedIntent === 'question';
    const classification: TaskClassification = {
      internalTask: opts.primaryIntent,
      mappedIntent,
      confidence: opts.confidence,
      detectedCategory: opts.retrievalCategory || opts.domain,
      detectedType: opts.detectedType,
      isConversationalContinuation: opts.isContinuation,
      isGeneralQuestion,
      reasoningSummary: opts.reasoning,
    };
    return {
      primaryIntent: opts.primaryIntent,
      mappedIntent,
      operationType: opts.operationType,
      domain: opts.domain,
      retrievalCategory: opts.retrievalCategory,
      detectedType: opts.detectedType,
      extractedFacts: facts,
      missingFields: opts.missingFields ?? [],
      needsClarification: Boolean(opts.needsClarification),
      clarificationQuestion: opts.clarificationQuestion ?? null,
      isFollowupOnPrevious:
        opts.primaryIntent === 'followup' || opts.primaryIntent === 'context_continuation',
      multiGoal: opts.multiGoal ?? { isMultiGoal: false, subTasks: [] },
      thread,
      classification,
    };
  };

  // 0. Bare / explicitly underspecified creation command (Case #16: "اكتب كتاب رسمي، دون تحديد موضوعه أو الجهة المعنية.")
  if (explicitUnspecifiedTopicMarker && !facts.hasEmbeddedTextBody) {
    return buildResult({
      primaryIntent: 'clarification_needed',
      operationType: 'طلب توضيح موضوع الكتاب الرسمي',
      domain: 'غير محدد',
      retrievalCategory: null,
      detectedType: 'عام',
      confidence: 0.96,
      isContinuation: false,
      missingFields: ['موضوع الكتاب أو نوع المعاملة', 'الجهة المعنية', 'التفاصيل الأساسية'],
      needsClarification: true,
      clarificationQuestion:
        'يرجى تحديد موضوع الكتاب الرسمي المطلوب (مثل: إيفاد، مباشرة، انفكاك، إجازة، مكافأة، صرف سلفة، شراء، تشكيل لجنة، أو تأييد استمرارية) والجهة المعنية والتفاصيل الأساسية لإعداده بدقة دون تخمين.',
      reasoning: 'الطلب عام لإنشاء كتاب رسمي دون تحديد موضوع المعاملة أو الجهة المعنية، ما يتطلب توضيحاً قبل التنفيذ.',
    });
  }

  // 1. Multi-goal: Fix spelling + Append paragraph ("صحح الكتاب وضيف الفقرة التالية")
  if (isFixAndAddMultiGoal) {
    const missingForFixAdd: string[] = [];
    if (!hasPreviousLetter && !facts.hasEmbeddedTextBody) {
      missingForFixAdd.push('نص الكتاب المراد تصحيحه');
    }
    if (!facts.addedParagraph && !hasPreviousLetter) {
      missingForFixAdd.push('الفقرة المطلوب إضافتها');
    }
    return buildResult({
      primaryIntent: 'followup',
      operationType: 'طلب متعدد الأهداف (تصحيح لغوي + إضافة فقرة)',
      domain: domain !== 'غير محدد' ? domain : 'تعديل كتاب سابق',
      retrievalCategory: mapDomainToRetrievalCategory(domain, qcat),
      detectedType: qtype !== 'عام' ? qtype : 'تصحيح وإضافة',
      confidence: 0.96,
      isContinuation: true,
      missingFields: missingForFixAdd,
      needsClarification: !hasPreviousLetter && !facts.hasEmbeddedTextBody,
      clarificationQuestion:
        !hasPreviousLetter && !facts.hasEmbeddedTextBody
          ? 'يرجى تزويدي بنص الكتاب المراد تصحيحه والفقرة التي تود إضافتها لتنفيذ التصحيح والإضافة معاً دون تغيير بقية النص.'
          : null,
      multiGoal: {
        isMultiGoal: true,
        subTasks: [
          {
            order: 1,
            task: 'fix',
            action: 'تصحيح لغوي وإملائي',
            description: 'تصحيح الأخطاء الإملائية والنحوية في النص الأصلي فقط دون إعادة صياغة الجمل السليمة.',
          },
          {
            order: 2,
            task: 'followup',
            action: 'إضافة الفقرة المطلوبة',
            description: 'إضافة الفقرة المحددة في نهاية أو موضعها المناسب مع الحفاظ على ترابط الكتاب.',
          },
        ],
      },
      reasoning: 'طلب مركب يتطلب أولاً تصحيح الأخطاء الإملائية دون المساس بالأسلوب ثم إضافة الفقرة المحددة.',
    });
  }

  // 2. Pure Explicit Spell/Grammar Fix («تصحيح» / «تصحيح فقط»)
  const isExplicitFix =
    /(تصحيح فقط|صحح فقط|تدقيق املائي فقط|تصحيح املائي فقط|صحح الاخطاء فقط|لا تغير الكلام|دون تغيير الكلام|تصحيح الاخطاء|صلح الاخطاء|صححلي هذا النص)/.test(
      q,
    ) ||
    /^(تصحيح|صحح|صححلي|دققلي|دقق املائي|دقق)(?=\s|$)/.test(q) ||
    /^(?:(?:يرجي|نرجو|لطفا|بلا زحمه)\s+)?(?:تصحيح فقط|صحح فقط|تدقيق املائي فقط|تصحيح)(?=\s|$)/.test(q);

  if (isExplicitFix && !hasCreationCommand && !hasAddVerb) {
    return buildResult({
      primaryIntent: 'fix',
      operationType: 'تصحيح إملائي ونحوي فقط',
      domain: 'تدقيق وتصحيح لغوي',
      retrievalCategory: null,
      detectedType: 'تصحيح إملائي ونحوي',
      confidence: 1.0,
      isContinuation: false,
      reasoning: 'طلب صريح لتصحيح الأخطاء الإملائية والنحوية فقط دون تعديل الصياغة أو تحويل النص لكتاب.',
    });
  }

  // 3. Explicit Style Refinement («تحسين الصياغة» / «رتبلي الموضوع» / «اكتبها بصيغة رسمية»)
  const isExplicitRefine =
    /(حسن\s*(ال)?صياغ|تحسين\s*(ال)?صياغ|اعد\s*(ال)?صياغ|اعاده\s*(ال)?صياغ|صياغه\s*افضل|اجعل\s*الاسلوب|صغها|صغ\s*النص|حسن\s*(ال)?اسلوب|حسن\s*هذا\s*الكتاب|حسن\s*النص|رتب\s*الكلام|رتب\s*لي\s*الموضوع|رتب\s*الموضوع|رتب\s*الاسلوب|خليه\s*رسمي|صغها\s*رسمي|اكتبها\s*بصيغه\s*رسميه|بصيغه\s*رسميه)/.test(
      q,
    ) ||
    /^(صياغه|حسن\s*(?:ال)?صياغه|تحسين\s*(?:ال)?صياغه|صياغه\s*فقط)(?=\s|$)/.test(q) ||
    q.startsWith('صياغه:') ||
    q.startsWith('حسن الصياغه:');

  if (isExplicitRefine && !hasFollowupEditVerb) {
    const bareRefineNoContent =
      !hasPreviousLetter &&
      !facts.hasEmbeddedTextBody &&
      wordCount <= 5 &&
      /(رتب لي الموضوع|رتب الموضوع)/.test(q);
    const bareRefineBookNoText =
      !hasPreviousLetter &&
      !facts.hasEmbeddedTextBody &&
      wordCount <= 6 &&
      /(حسن صياغه هذا الكتاب|اكتبها بصيغه رسميه|حسن هذا الكتاب)/.test(q);

    return buildResult({
      primaryIntent: 'refine',
      operationType: 'تحسين الصياغة الإدارية',
      domain: domain !== 'غير محدد' ? domain : 'تحسين صياغة',
      retrievalCategory: mapDomainToRetrievalCategory(domain, qcat),
      detectedType: qtype,
      confidence: 0.97,
      isContinuation: false,
      missingFields: bareRefineNoContent || bareRefineBookNoText ? ['النص أو الموضوع المراد صياغته'] : [],
      needsClarification: bareRefineNoContent || bareRefineBookNoText,
      clarificationQuestion:
        bareRefineNoContent || bareRefineBookNoText
          ? 'يرجى تزويدي بنص الكتاب أو تفاصيل الموضوع المراد تحسين صياغته لأرتبها بأسلوب رسمي مع الحفاظ على جميع المعلومات.'
          : null,
      reasoning: 'طلب تحسين وترقية الصياغة الإدارية مع الحفاظ الصارم على كامل المعلومات والأسماء والأرقام.',
    });
  }

  // 4. Cliche / Administrative Rule Search
  const isClicheSearch =
    /(شنو كليشه|انطيني كليشه|اعطني كليشه|ما هي كليشه|كليشه المباشره|كليشه الانفكاك|كليشه الايفاد|نموذج كتاب شكر|نموذج كليشه|صيغه المباشره الرسميه|صيغه الانفكاك الرسميه|كليشه التاييد|كليشه امر اداري|ابحث عن نموذج)/.test(
      q,
    );
  if (isClicheSearch) {
    return buildResult({
      primaryIntent: 'cliche_search',
      operationType: 'البحث عن كليشة رسمية',
      domain: 'قواعد وكليشات',
      retrievalCategory: mapDomainToRetrievalCategory(domain, qcat),
      detectedType: qtype,
      confidence: 0.95,
      isContinuation: false,
      reasoning: 'استفسار أو بحث عن الكليشة الرسمية المعتمدة وقواعدها.',
    });
  }

  // 5. Incoming Document Analysis / Response Drafting
  const isIncomingAnalysis =
    /(حلل هذا الكتاب|اكتب جواب علي هذا الكتاب|سوي جواب علي هذا الكتاب|رد علي كتاب|رد علي الكتاب|جاوب علي هذا الكتاب|جاوب علي كتاب|ما رايك بهذا الكتاب الوارد|لخص مضمون هذا الكتاب|هامش اداري علي هذا الطلب|حلل الوارد)/.test(
      q,
    );
  if (isIncomingAnalysis) {
    return buildResult({
      primaryIntent: 'incoming_analysis',
      operationType: 'تحليل كتاب وارد والرد عليه',
      domain: 'الكتب الصادرة والواردة',
      retrievalCategory: 'كتب ومخاطبات أخرى',
      detectedType: 'إجابة على كتاب وارد',
      confidence: 0.93,
      isContinuation: false,
      reasoning: 'تحليل كتاب وارد أو إعداد جواب رسمي / هامش إداري عليه.',
    });
  }

  // 6. Administrative Q&A («الاستفسارات الإدارية»)
  const hasAdminKeyword = /(?:اجازه|ايفاد|ترفيع|علاوه|مخصصات|مباشره|باشر|انفكاك|انفك|صرف|مكافاه|اداري|اداريه|اداريا|معامله|كتاب|دوام|ملاك|تعيين|تقاعد|رقم وظيفي|سلفه|شراء|لجنه|تاييد|شكر|استمراريه|اجراء|هامش|ضوابط|شروط)/.test(q);
  const isAdministrativeQA =
    !hasCreationCommand &&
    !hasColloquialDispatchCues(raw) &&
    hasAdminKeyword &&
    /(ما هي شروط|كيف يتم احتساب|ما هو الهامش|ما الفرق بين|ما هي ضوابط|ما الاجراء|شنو الاجراء|شنو المقصود|ما المقصود|شنو يعني|ما معني|الاجراء الاداري|المعامله الاداريه|هل يجوز الجمع|كيف يكتب كتاب|شروط منح|ضوابط الترفيع|تعليمات المباشره)/.test(
      q,
    ) &&
    (isQuestionPhrasing || q.includes('شروط') || q.includes('ضوابط') || q.includes('المقصود'));

  if (isAdministrativeQA) {
    return buildResult({
      primaryIntent: 'administrative_qa',
      operationType: 'إجابة عن استفسار إداري',
      domain: 'الاستفسارات الإدارية',
      retrievalCategory: null,
      detectedType: 'سؤال إداري',
      confidence: 0.95,
      isContinuation: false,
      reasoning: 'سؤال إداري تخصصي يستوجب إجابة موضوعية مباشرة دون تحويل إلى كتاب رسمي.',
    });
  }

  // 7. Follow-up / Modification of an existing generated letter
  if (hasFollowupEditVerb) {
    const isDateEditWithoutDate =
      /(عدل التاريخ|غير التاريخ|بدل التاريخ|خلي.*بتاريخ محدد)/.test(q) && !facts.hasConcreteDate;
    const isMissingSourceBook = !hasPreviousLetter && !facts.hasEmbeddedTextBody;
    const missingFollowup: string[] = [];
    if (isMissingSourceBook) missingFollowup.push('نص الكتاب السابق المراد تعديله');
    if (isDateEditWithoutDate) missingFollowup.push('التاريخ الجديد المحدد');

    const preserveSubTasks: MultiGoalSubTask[] = [];
    if (/(عدل التاريخ|غير التاريخ|بدل التاريخ)/.test(q)) {
      preserveSubTasks.push({
        order: 1,
        task: 'followup',
        action: 'تحديث التاريخ',
        description: 'تحديث التاريخ في الكتاب وفق المطلوب فقط.',
      });
    } else if (facts.removedTarget) {
      preserveSubTasks.push({
        order: 1,
        task: 'followup',
        action: 'حذف الفقرة أو العبارة المحددة',
        description: `حذف ${facts.removedTarget} بدقة.`,
      });
    } else if (facts.addedParagraph || hasAddVerb) {
      preserveSubTasks.push({
        order: 1,
        task: 'followup',
        action: 'إضافة المعلومة المطلوبة',
        description: 'إضافة المعلومة أو الفقرة المطلوبة في موضعها.',
      });
    } else {
      preserveSubTasks.push({
        order: 1,
        task: 'followup',
        action: 'تطبيق التعديل المحدد',
        description: 'تطبيق التعديل المطلوب على الكتاب السابق.',
      });
    }
    if (facts.preserveRest) {
      preserveSubTasks.push({
        order: 2,
        task: 'followup',
        action: 'حفظ بقية المتن دون تغيير',
        description: 'الإبقاء التام على جميع المعلومات والأسماء والفقرات الأخرى كما هي.',
      });
    }

    let clarificationQ: string | null = null;
    if (isMissingSourceBook && isDateEditWithoutDate) {
      clarificationQ = 'يرجى تزويدي بنص الكتاب السابق وتحديد التاريخ الجديد الذي تود اعتماده.';
    } else if (isMissingSourceBook) {
      clarificationQ = 'يرجى تزويدي بنص الكتاب المراد تعديله حتى أنفذ التعديل المطلوب بدقة دون تغيير بقية المعلومات.';
    } else if (isDateEditWithoutDate) {
      clarificationQ = 'ما هو التاريخ الجديد المحدد الذي تريد اعتماده في الكتاب؟';
    }

    return buildResult({
      primaryIntent: 'followup',
      operationType: 'متابعة وتعديل كتاب سابق',
      domain: domain !== 'غير محدد' ? domain : 'تعديل كتاب سابق',
      retrievalCategory: mapDomainToRetrievalCategory(domain, thread.activeTopic || qcat),
      detectedType: thread.activeType && thread.activeType !== 'عام' ? thread.activeType : qtype !== 'عام' ? qtype : 'تعديل',
      confidence: 0.96,
      isContinuation: true,
      missingFields: missingFollowup,
      needsClarification: Boolean(clarificationQ),
      clarificationQuestion: clarificationQ,
      multiGoal: {
        isMultiGoal: preserveSubTasks.length > 1,
        subTasks: preserveSubTasks.length > 1 ? preserveSubTasks : [],
      },
      reasoning: 'تعديل محدد على كتاب سابق أو متابعة نص قائم مع الحفاظ على بقية المعلومات.',
    });
  }

  // 8. Context Continuation across multiple messages
  if (thread.isContinuation && thread.activeTopic) {
    return buildResult({
      primaryIntent: 'context_continuation',
      operationType: 'استكمال طلب عبر سياق المحادثة',
      domain: detectAdministrativeDomain(raw, q, thread, thread.activeTopic, thread.activeType || qtype),
      retrievalCategory: thread.activeTopic,
      detectedType: thread.activeType || qtype || 'إيفاد',
      confidence: 0.93,
      isContinuation: true,
      reasoning: 'استكمال بيانات كتاب رسمي عبر حوار مستمر وتجميع الحقول المتتابعة.',
    });
  }

  // 9. General Chat / General Questions
  const isGeneralGenerativeCommand =
    /^(?:اشرح|وضح|وضحلي|فسر|فسرلي|لخص|لخصلي|قارن بين|حدثني|تحدث عن|عرفني|اخبرني|اذكر لي|عدد لي|ترجم|ترجملي|اقترح لي|اعطني نصائح|اعطني افكار|انطيني افكار|اعطني مثال|اعطني امثله|هات مثال|اكتب نبذه|اكتب لي نبذه|اكتب مقال|اكتب لي مقال|اكتب قصه|اكتب فقره عن|ما عاصمه|ما اسباب|ما فوائد|ما اضرار|ما اهميه|ما تعريف|ما حكم|ما اطول|ما اكبر|ما اصغر|ما اقدم|ما احدث|ما نوع|ماهو|ماهي|من هو|من هي|كم عدد|كم تبلغ|كم يبعد|كم يستغرق|اين |متي |لماذا |كيف |هل )(?=\s|$)/.test(
      q,
    ) ||
    /(?:اريد منك ان تشرح|اريد اعرف|حاب اسال|عندي سؤال|ممكن تشرح|ممكن توضح|ممكن تكتب لي نبذه)/.test(
      q,
    );

  const isGeneralScienceOrTechQuestion =
    /(?:الذكاء الاصطناعي|تعلم الاله|التضخم|الحوسبه السحابيه|فيزياء|كيمياء|فلك|برمجه|تطوير برمجيات|تكنولوجيا|ترجمه)/.test(
      q,
    ) ||
    (!hasAdminKeyword && /(?:ما الفرق بين|ما معني|ما معنى|ما المقصود|شنو يعني|اشرح|وضح|تحدث عن|لخص)/.test(q));

  const colloquialDispatchWrite =
    !isQuestionPhrasing && !isGeneralGenerativeCommand && hasColloquialDispatchCues(raw);
  const strongDomainCue =
    !isGeneralScienceOrTechQuestion && domain !== 'غير محدد' && !isQuestionPhrasing && !isGeneralGenerativeCommand;
  const strongLetterKeywords =
    colloquialDispatchWrite ||
    hasCreationCommand ||
    strongDomainCue ||
    /(ايفاد|مباشره|مباشر|باشر|انفكاك|انفك|صرف|مكافاه|مكافا|مخصصات|اجازه|تاييد|شراء|تجهيز|صيانه|موقف يومي|موقف|مواقف|امر اداري|عمل صادر|كتاب شكر|شكر وتقدير|اعداد كتاب|تمديد ايفاد|تمديد اجازه|نرفق لكم|يرجي التفضل|اشاره الي كتاب)/.test(
      q,
    );

  if (!strongLetterKeywords && (isQuestionPhrasing || isGeneralGenerativeCommand || isGeneralScienceOrTechQuestion)) {
    return buildResult({
      primaryIntent: 'general_chat',
      operationType: 'محادثة أو سؤال عام',
      domain: 'محادثة عامة',
      retrievalCategory: null,
      detectedType: 'استفسار عام',
      confidence: 0.96,
      isContinuation: false,
      reasoning: 'محادثة أو سؤال عام يستوجب رداً حوارياً طبيعياً دون تحويل إلى كتاب رسمي.',
    });
  }

  // 10. Formal Letter Creation across all domains (Word-Order Invariant!)
  if (hasCreationCommand || colloquialDispatchWrite || strongDomainCue) {
    const retrievalCat = mapDomainToRetrievalCategory(domain, qcat) || 'كتب ومخاطبات أخرى';
    const resolvedType = qtype !== 'عام' ? qtype : domain === 'الإيفادات' ? 'إيفاد' : 'عام';
    const missingWrite = collectMissingWriteFields(raw, domain, resolvedType, facts);

    // Sub-tasks for multi-goal writes (e.g. إيفاد + سائق وعجلة، أو صرف + المبلغ بالأرقام والحروف)
    const writeSubTasks: MultiGoalSubTask[] = [];
    if (domain === 'الإيفادات' && (facts.vehicleHints.length > 0 || /(سائق|عجله|سياره)/.test(q))) {
      writeSubTasks.push(
        { order: 1, task: 'write', action: 'إعداد كتاب الإيفاد', description: 'صياغة متن الإيفاد وفق القالب الرسمي وتاريخ الذهاب والعودة.' },
        { order: 2, task: 'write', action: 'تحديد السائق والعجلة', description: 'إدراج السائق آخر القائمة مع بيانات العجلة المعتمدة دون تخمين.' },
      );
    } else if (
      (domain === 'الصرف والسلف المستديمة' || domain === 'المكافآت') &&
      (/(بالارقام والحروف|رقم وكتابه|مبلغ)/.test(q) || facts.amountPhrases.length > 0)
    ) {
      writeSubTasks.push(
        { order: 1, task: 'write', action: 'إعداد كتاب الصرف أو المكافأة', description: 'صياغة طلب الموافقة على الصرف أو المكافأة.' },
        { order: 2, task: 'write', action: 'توثيق المبلغ بالأرقام والحروف', description: 'تثبيت المبلغ بالأرقام ثم بالحروف مع كلمة دينار متطابقين أو (…) إن غاب.' },
      );
    }

    // Specific blocking check for placeholder date phrase like "خلي المباشرة بتاريخ محدد." without actual date
    const isBlockingUnspecifiedDate =
      domain === 'المباشرات والانفكاكات' &&
      /(بتاريخ محدد|في تاريخ محدد|بيوم محدد)/.test(q) &&
      !facts.hasConcreteDate;

    return buildResult({
      primaryIntent: 'write',
      operationType: `إعداد كتاب رسمي (${domain})`,
      domain,
      retrievalCategory: retrievalCat,
      detectedType: resolvedType,
      confidence: 0.95,
      isContinuation: false,
      missingFields: missingWrite,
      needsClarification: isBlockingUnspecifiedDate,
      clarificationQuestion: isBlockingUnspecifiedDate
        ? 'ما هو التاريخ المحدد للمباشرة (اليوم والشهر والسنة) وما اسم المنتسب المعني؟'
        : null,
      multiGoal: {
        isMultiGoal: writeSubTasks.length > 1,
        subTasks: writeSubTasks.length > 1 ? writeSubTasks : [],
      },
      reasoning: `طلب إعداد كتاب رسمي في مجال (${domain}) بالصيغ المعتمدة ودون اختلاق بيانات ناقصة.`,
    });
  }

  // 11. Already-written administrative text or complete prose sentence -> fix
  const looksLikeAlreadyWrittenText =
    raw.length >= 25 &&
    !hasCreationCommand &&
    !isGeneralGenerativeCommand &&
    !isQuestionPhrasing &&
    ((/(يرجي التفضل|نرجو التفضل|اشاره الي|نود اعلامكم|نرفق لكم|تحيه طيبه|السلام عليكم ورحمه|تفضلوا|مع التقدير|الموما اليه|للتفضل بالعلم|للتفضل بالاطلاع)/.test(
      q,
    )) ||
      (wordCount >= 8 && !/^(خلي|سوي|اريد|اكتب|عدل|شيل|ضيف|لخص|اشرح|وضح|قارن|تحدث|ترجم)(?=\s|$)/.test(q)));

  if (looksLikeAlreadyWrittenText) {
    return buildResult({
      primaryIntent: 'fix',
      operationType: 'تصحيح نص مكتوب مسبقاً',
      domain: 'تدقيق وتصحيح لغوي',
      retrievalCategory: null,
      detectedType: 'نص إداري جاهز للتصحيح',
      confidence: 0.9,
      isContinuation: false,
      reasoning: 'نص مكتوب مسبقاً بحاجة إلى تصحيح لغوي وإملائي فقط دون إعادة صياغة.',
    });
  }

  // 12. Ambiguous / Underspecified input: ask ONE specific clarifying question, NEVER guess fix/write!
  return buildResult({
    primaryIntent: 'clarification_needed',
    operationType: 'طلب غامض يحتاج توضيحاً',
    domain: 'غير محدد',
    retrievalCategory: null,
    detectedType: 'عام',
    confidence: 0.75,
    isContinuation: false,
    missingFields: ['تحديد نوع المهمة المطلوبة (تصحيح / صياغة / إعداد كتاب) وتفاصيلها'],
    needsClarification: true,
    clarificationQuestion:
      'الطلب غير مكتمل أو يحتمل أكثر من معنى؛ هل تريد إعداد كتاب رسمي (يرجى ذكر نوع الكتاب والجهة والتفاصيل) أم تصحيح نص إملائياً أم تعديل كتاب سابق؟',
    reasoning: 'النص قصير أو غير واضح القصد؛ تم تجنّب التخمين وطلب توضيح محدد قبل التنفيذ.',
  });
}

export function classifyInternalTask(
  userRequest: string,
  history: ConversationHistoryMessage[] = [],
  hasPreviousLetter = false,
  _threadAnalysis?: ConversationThreadAnalysis,
): TaskClassification {
  return analyzeUserRequest(
    userRequest,
    history,
    hasPreviousLetter ? (_threadAnalysis?.previousLetter || '.'.repeat(24)) : '',
  ).classification;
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
  return parseCanonicalStaffList(rawNames);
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
      memoryPromptBlock: buildMemoryPrompt(memory, null, qtype, userRequest, intent),
    };
  }

  // Reuse precomputed cached base index (built once per baseExamples array, ~0.2-1ms per query)
  const baseCache = getCachedBaseIndex(baseExamples, 40);
  const extraMetas = (memory.corrections || []).map((c) => {
    const item: ExampleItem = {
      id: c.id,
      cat: c.cat,
      type: c.type,
      req: c.request,
      out: c.right,
      boost: 0.45,
      source: 'تصحيح',
    };
    return analyzeDocMeta(item);
  });

  const querySeed =
    intent === 'refine' && qtype === 'عام' && !qcat
      ? `صياغة تحسين صياغة ${userRequest}`
      : `${qtype} ${qcat ?? ''} ${userRequest}`;
  const qCounts = extractFeatureCounts(querySeed);
  const qVec = vectorizeWithIdf(qCounts, baseCache.idf);

  // Accumulate sparse dot products against cached base documents via inverted postings
  const baseN = baseCache.docs.length;
  const baseDots = new Float64Array(baseN);
  for (const [term, qw] of qVec) {
    const list = baseCache.postings.get(term);
    if (!list) continue;
    for (let j = 0; j < list.length; j++) {
      const entry = list[j];
      baseDots[entry.idx] += qw * entry.w;
    }
  }

  const scoreDoc = (
    meta: ReturnType<typeof analyzeDocMeta>,
    dot: number,
    indexInAll: number,
  ): ScoredExample => {
    const item = meta.item;
    const catMatch = Boolean(qcat && item.cat === qcat);
    const typeMatch = Boolean(qtype !== 'عام' && item.type === qtype);
    const isRefineGeneric = intent === 'refine' && qtype === 'عام' && !qcat;

    const qualityBonus =
      (meta.hasEmployeeIdFormat ? 0.08 : 0) +
      (meta.hasMediumLength ? 0.05 : 0) +
      (meta.hasOfficialOpening ? 0.05 : 0) +
      (isRefineGeneric && item.type === 'صياغة' ? 0.34 : 0) +
      (qtype === 'موقف يومي' && (item.type === 'موقف يومي' || item.cat === 'المواقف') ? 0.45 : 0) +
      (qtype === 'إيفاد' && meta.hasDispatchCmd ? 0.14 : 0) +
      (qtype === 'مباشرة' && meta.hasBashar ? 0.18 : 0) +
      (qtype === 'انفكاك' && meta.hasInfakk ? 0.18 : 0) +
      (qtype === 'مكافأة' && meta.hasRewardPhrase ? 0.18 : 0) +
      (qtype === 'إجازة' && meta.hasLeavePhrase ? 0.1 : 0);

    const mismatchPenalty =
      (meta.isMetaNoise ? -0.65 : 0) +
      (qtype !== 'عام' && qtype === 'مباشرة' && !meta.hasBashar ? -0.15 : 0) +
      (qtype !== 'عام' && qtype === 'انفكاك' && !meta.hasInfakk ? -0.15 : 0) +
      (isRefineGeneric && item.type === 'تصحيح' ? -0.25 : 0);

    const score =
      dot +
      (catMatch ? 0.18 : 0) +
      (typeMatch ? 0.28 : 0) +
      qualityBonus +
      mismatchPenalty +
      (item.boost ?? 0);

    return { i: indexInAll, sim: dot, catMatch, score, item };
  };

  const scored: ScoredExample[] = [];
  for (let i = 0; i < extraMetas.length; i++) {
    const meta = extraMetas[i];
    const counts = extractFeatureCounts(`${meta.item.type} ${meta.item.cat} ${meta.item.req}`);
    const vec = vectorizeWithIdf(counts, baseCache.idf);
    let dot = 0;
    for (const [term, qw] of qVec) {
      dot += qw * (vec.get(term) ?? 0);
    }
    scored.push(scoreDoc(meta, dot, i));
  }

  const isRefineGeneric = intent === 'refine' && qtype === 'عام' && !qcat;
  for (let i = 0; i < baseN; i++) {
    const dot = baseDots[i];
    const meta = baseCache.docs[i];
    if (
      scored.length >= k &&
      dot === 0 &&
      !(qcat && meta.item.cat === qcat) &&
      !(qtype !== 'عام' && meta.item.type === qtype) &&
      !(isRefineGeneric && meta.item.type === 'صياغة')
    ) {
      continue;
    }
    scored.push(scoreDoc(meta, dot, extraMetas.length + i));
  }

  scored.sort((a, b) => b.score - a.score);

  // Pick only relevant top examples without stuffing unrelated tail noise
  const picked: ScoredExample[] = [];
  const typeCount = new Map<string, number>();
  for (const s of scored) {
    if (s.score < 0.05 && picked.length >= 1) continue;
    const isRefineMatch = intent === 'refine' && qtype === 'عام' && !qcat && s.item.type === 'صياغة';
    const isRelevant =
      s.sim >= 0.08 ||
      s.catMatch ||
      (qtype !== 'عام' && s.item.type === qtype) ||
      s.item.source === 'تصحيح' ||
      isRefineMatch;
    if (picked.length >= 2 && !isRelevant) continue;
    if (picked.length >= 4 && s.sim < 0.14 && !s.catMatch && !isRefineMatch) continue;

    const t = s.item.type;
    const cap = qtype !== 'عام' && t === qtype ? Math.min(k, 5) : 3;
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
    memoryPromptBlock: buildMemoryPrompt(memory, effCat, qtype, userRequest, intent),
  };
}

function buildMemoryPrompt(
  mem: MemoryStore,
  effCat: string | null,
  reqType: string,
  userRequest = '',
  intent?: TaskIntent,
): string {
  return memoryBlocks(mem, effCat, reqType, userRequest, intent);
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
    requestAnalysis?: RequestAnalysisResult;
  } = {},
): string {
  const { internalTask } = classification;
  const { previousLetter = '', thread, requestAnalysis } = params;

  const missingSection =
    requestAnalysis && requestAnalysis.missingFields.length > 0 && internalTask !== 'fix'
      ? `\nبيانات غير مذكورة في طلب المستخدم (يُمنع تخمينها أو أخذها من القوالب؛ ضع (…) مكانها فقط):\n- ${requestAnalysis.missingFields.join('\n- ')}\n`
      : '';

  const multiGoalSection =
    requestAnalysis && requestAnalysis.multiGoal.isMultiGoal
      ? `\nخطة تنفيذ المهام المتعددة بالترتيب الإلزامي:\n${requestAnalysis.multiGoal.subTasks
          .map((st) => `${st.order}. ${st.action}: ${st.description}`)
          .join('\n')}\n`
      : '';

  if (internalTask === 'clarification_needed') {
    const q =
      requestAnalysis?.clarificationQuestion ||
      'يرجى توضيح نوع المطلوب وموضوع الكتاب أو النص المراد معالجته.';
    return `
المهمة المحددة لهذا الطلب: طلب غامض أو ينقصه تحديد الموضوع أو النص.
قواعد إلزامية:
1. يُمنع منعاً باتاً تخمين نوع كتاب أو اختراع تفاصيل غير مذكورة.
2. اطرح سؤالاً واحداً محدداً وواضحاً على المستخدم:
[إجابة عامة]:
${q}
`.trim();
  }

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
${missingSection}5. أخرج النتيجة حصراً بالصيغة الآتية:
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
${multiGoalSection}قواعد إلزامية:
1. اقرأ متن الكتاب السابق أدناه بدقة متناهية:
${previousLetter ? previousLetter : '(لا يوجد نص سابق محفوظ)'}
2. طبّق التعديل الذي طلبه المستخدم تحديداً (مثل تغيير التاريخ، أو تعديل الاسم، أو تغيير المدة، أو حذف فقرة، أو تصحيح الأخطاء وإضافة الفقرة الجديدة دون تغيير الجمل السليمة).
3. حافظ حرفياً على جميع المعلومات الأخرى في الكتاب السابق دون أي حذف أو تشويه.
4. إذا تغيرت مدة الإيفاد أو تاريخه، حدّث تاريخ الذهاب وتاريخ العودة وفق المرجع الزمني المحسوب أدناه.
5. أعد كتابة **متن الكتاب كاملاً المحدّث**، جاهزاً للنسخ مباشرة، دون الاكتفاء بسطر واحد يصف التعديل.
${missingSection}6. أخرج النتيجة حصراً بالصيغة الآتية:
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
${slotInfo}${multiGoalSection}قواعد إلزامية:
1. ادمج جميع البيانات التي قدمها المستخدم عبر الرسائل المتتابعة (الوجهة/المحافظة، أسماء المنتسبين المعتمدة وأرقامهم الوظيفية، المدة المحسوبة، الغرض، بيانات العجلة إن وجدت).
2. لا تطلب من المستخدم إعادة أي معلومة سبق أن ذكرها في الرسائل السابقة.
3. التزم بالقالب المعتمد واعرض الكتاب الرسمي كاملاً ومكتملاً بالبيانات المتوفرة حتى الآن.
${missingSection}4. أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة موجزة لموضوع الكتاب)

[المتن]:
(متن الكتاب الإداري الرسمي كاملاً)
`.trim();
  }

  // internalTask === 'write'
  return `
المهمة المحددة لهذا الطلب: إعداد كتاب إداري رسمي مكتمل وفق الكليشات المعتمدة في قاعدة المعرفة.
${multiGoalSection}قواعد إلزامية لا يجوز مخالفتها:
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
${missingSection}8. التزم بالسلامة اللغوية التامة واستخدم الحركات الضرورية فقط (مثل تنوين الفتح).
9. أخرج النتيجة حصراً بالصيغة:
[المختصر]:
(خلاصة موجزة جداً من سطر واحد لموضوع الكتاب)

[المتن]:
(متن الكتاب الإداري الرسمي كاملاً فقط، دون ترويسة مؤسسة، ودون عنوان أو موضوع، ودون عبارة إلى/م، ودون تحية خارجية، ودون خاتمة أو توقيع، جاهزاً للنسخ الفوري)
`.trim();
}
