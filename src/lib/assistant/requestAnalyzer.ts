import {
  mapInternalTaskToIntent,
  normalizeArabic,
  type AdministrativeDomain,
  type ConversationHistoryMessage,
  type ConversationThreadAnalysis,
  type ExtractedRequestFacts,
  type InternalTaskType,
  type MultiGoalPlan,
  type MultiGoalSubTask,
  type RequestAnalysisResult,
  type TaskClassification,
  type TaskIntent,
} from './types.ts';
import { expandIraqiAdministrativeTerms } from '../retrieval.ts';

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

  const isGeneralGenerativeCommand =
    /^(?:اشرح|وضح|وضحلي|فسر|فسرلي|لخص|لخصلي|قارن بين|حدثني|تحدث عن|عرفني|اخبرني|اذكر لي|عدد لي|ترجم|ترجملي|اقترح لي|اعطني نصائح|اعطني افكار|انطيني افكار|اعطني مثال|اعطني امثله|هات مثال|اكتب نبذه|اكتب لي نبذه|اكتب مقال|اكتب لي مقال|اكتب قصه|اكتب فقره عن|ما عاصمه|ما اسباب|ما فوائد|ما اضرار|ما اهميه|ما تعريف|ما حكم|ما اطول|ما اكبر|ما اصغر|ما اقدم|ما احدث|ما نوع|ماهو|ماهي|من هو|من هي|كم عدد|كم تبلغ|كم يبعد|كم يستغرق|اين |متي |لماذا |كيف |هل )(?=\s|$)/.test(
      q,
    ) ||
    /(?:اريد منك ان تشرح|اريد اعرف|حاب اسال|عندي سؤال|ممكن تشرح|ممكن توضح|ممكن تكتب لي نبذه)/.test(
      q,
    );

  const hasExplicitAdminQAContext =
    /(?:^|\s)(?:اداري|اداريه|الاداري|الاداريه|اداريا|اجازه|الاجازه|اجازات|ايفاد|الايفاد|موفد|مباشره|المباشره|انفكاك|الانفكاك|ترفيع|الترفيع|علاوه|العلاوه|مخصصات|المخصصات|تقاعد|التقاعد|ملاك|الملاك|تعيين|التعيين|منتسب|المنتسب|المنتسبين|موظف|الموظف|الموظفين|سائق|السائق|عجله|العجله|عجلات|موقف|الموقف|مواقف|معامله|المعامله|هامش|الهامش|كليشه|الكليشه|كليشات|ديوان|الديوان|العتبه|مكافاه|المكافاه|سلفه|السلفه|صرف|الصرف|شراء|الشراء|تاييد|التاييد|شكر وتقدير|استمراريه|الاستمراريه|رقم وظيفي|الرقم الوظيفي|رقمه الوظيفي|تمديد|التمديد|دوام|الدوام|الاجراء|اجراء|الاجراءات|اجراءات)(?=\s|$)/.test(
      q,
    );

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

  // 9. General Chat / General Non-Administrative Questions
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
