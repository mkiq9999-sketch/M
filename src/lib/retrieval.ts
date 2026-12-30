import { parseCanonicalStaffList } from './staffParser.ts';
import type {
  ExampleItem,
  MemoryStore,
  ScoredExample,
  StaffEntry,
} from '../types';

export function normAr(s: string): string {
  return s
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normRetrievalText(s: string): string {
  return normAr(s)
    .replace(/عبد(?=[ا])/g, 'عبد ')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PHONETIC_TYPO_FIXES: Array<[RegExp, string]> = [
  [/موضف/g, 'موظف'],
  [/الوضيف/g, 'الوظيف'],
  [/وضيفه/g, 'وظيفه'],
  [/محافضه/g, 'محافظه'],
  [/(^|\s)افضل(?=\s|$)|(^|\s)افظل(?=\s|$)/g, '$1$2افضل'],
  [/حظور/g, 'حضور'],
  [/نضام/g, 'نظام'],
  [/(^|\s)(?:نضر|نضرا)(?=\s|$)/g, '$1نظر'],
  [/فظلا|تفظل/g, 'تفضل'],
  [/ظوابط/g, 'ضوابط'],
  [/(^|\s)(?:ايفاذ|ايفات)(?=\s|$)/g, '$1ايفاد'],
  [/(^|\s)(?:سياغه|سياغ)(?=\s|$)/g, '$1صياغه'],
  [/(^|\s)استماريه(?=\s|$)/g, '$1استمراريه'],
  [/(^|\s)سيانه(?=\s|$)/g, '$1صيانه'],
  [/(^|\s)(?:نكافي|مكافيه|مكافايه)(?=\s|$)/g, '$1مكافاه'],
  [/(^|\s)(?:مباشره|مباشرت)(?=\s|$)/g, '$1مباشره'],
  [/(^|\s)(?:سويللي|سولي)(?=\s|$)/g, '$1سويلي'],
  [/(^|\s)(?:عدللي|عدلي)(?=\s|$)/g, '$1عدل'],
  [/(^|\s)(?:رتبلي|ردبلي)(?=\s|$)/g, '$1رتب'],
];

const PROVINCE_PREPOSITION_FIXES: Array<[RegExp, string]> = [
  [/(^|\s)للنجف(?=\s|$)/g, '$1النجف النجف'],
  [/(^|\s)للبصره(?=\s|$)/g, '$1البصره'],
  [/(^|\s)للمثني(?=\s|$)/g, '$1المثني'],
  [/(^|\s)للانبار(?=\s|$)/g, '$1الانبار'],
  [/(^|\s)للديوانيه(?=\s|$)/g, '$1الديوانيه'],
  [/(^|\s)للقادسيه(?=\s|$)/g, '$1القادسيه'],
  [/(^|\s)للسليمانيه(?=\s|$)/g, '$1السليمانيه'],
  [/(^|\s)لكربلاء(?=\s|$)/g, '$1كربلاء'],
  [/(^|\s)لبابل(?=\s|$)/g, '$1بابل'],
  [/(^|\s)لبغداد(?=\s|$)/g, '$1بغداد'],
  [/(^|\s)لواسط(?=\s|$)/g, '$1واسط'],
  [/(^|\s)لميسان(?=\s|$)/g, '$1ميسان'],
  [/(^|\s)لكركوك(?=\s|$)/g, '$1كركوك'],
  [/(^|\s)لنينوي(?=\s|$)/g, '$1نينوي'],
  [/(^|\s)لدهوك(?=\s|$)/g, '$1دهوك'],
  [/(^|\s)لاربيل(?=\s|$)/g, '$1اربيل'],
  [/(^|\s)لديالي(?=\s|$)/g, '$1ديالي'],
  [/(^|\s)للعماره(?=\s|$)/g, '$1ميسان'],
  [/(^|\s)للناصريه(?=\s|$)/g, '$1ذي قار'],
  [/(^|\s)للسماوه(?=\s|$)/g, '$1المثني'],
  [/(^|\s)للحله(?=\s|$)/g, '$1بابل'],
];

const IRAQI_SYNONYM_RULES: Array<[RegExp, string]> = [
  [/(?:^|\s)(?:ندز|دز|دزلي|تدز|نودي|ودي|وديلي|طرش|نبعث|يروحون|يطلعون)(?=\s|$)/g, ' ايفاد ارسال مهمه '],
  [/(?:^|\s)(?:سويلي|سويلنا|سوي|سو|اكتبلي|اكتبلنا|انطيني|انطونا|جهزلي|رتبلي|حضرلي|طلعلي|اريد اسوي)(?=\s|$)/g, ' اعداد انشاء كتاب رسمي '],
  [/(?:^|\s)(?:ويا|وياه|وياهم|وياي)(?=\s|$)/g, ' مع برفقه '],
  [/(?:^|\s)(?:باجر|بكره)(?=\s|$)/g, ' غدا يوم واحد '],
  [/(?:^|\s)(?:عكبه|عكباجر|عقب باجر)(?=\s|$)/g, ' بعد غد '],
  [/(?:^|\s)(?:هسه|هسا)(?=\s|$)/g, ' الان اليوم '],
  [/(?:^|\s)(?:البارحه|امس)(?=\s|$)/g, ' امس '],
  [/(?:^|\s)(?:سياره|السياره|عربه|كوستر|ستاركس|باص|صالون|بيكب)(?=\s|$)/g, ' عجله نقل '],
  [/(?:^|\s)(?:نكافئ|نكافي|مكافيه|اكراميه|منحه|حافز)(?=\s|$)/g, ' صرف مكافاه مالي '],
  [/(?:^|\s)(?:سلفه|مستديمه|وصل|فاتوره|صك|فلوس)(?=\s|$)/g, ' صرف سلفه مبلغ مالي '],
  [/(?:^|\s)(?:داوم|رجع للدوام|التحق)(?=\s|$)/g, ' مباشره '],
  [/(?:^|\s)(?:فك ارتباط|طلع من القسم|انفك)(?=\s|$)/g, ' انفكاك '],
  [/(?:^|\s)(?:نشتري|اشتري|تجهز|تصليح|عطل)(?=\s|$)/g, ' شراء تجهيز صيانه '],
  [/(?:^|\s)(?:عمره|رخصه|استراحه|مرضيه|اعتياديه)(?=\s|$)/g, ' اجازه '],
  [/(?:^|\s)(?:استمراريه|وثيقه|نؤيد)(?=\s|$)/g, ' تاييد '],
  [/(?:^|\s)(?:تثمين|تقدير|شكريه)(?=\s|$)/g, ' شكر وتقدير '],
  [/(?:^|\s)(?:تشكيل لجنه|لجنه جرد|لجنه تحقيق|لجنه مشتريات)(?=\s|$)/g, ' امر اداري تشكيل لجنه '],
  [/(?:^|\s)(?:حسن|ضبط|رتب الكلام|رتبلي|عدل|صغها|صياغه)(?=\s|$)/g, ' تحسين صياغه '],
  [/(?:^|\s)(?:صحح|صححلي|دقق|دققلي|صلح)(?=\s|$)/g, ' تصحيح املائي '],
  [/(?:^|\s)(?:شيل|وخر|احذف|ضيف|خليه|خلي نفس)(?=\s|$)/g, ' تعديل متابعه كتاب '],
  [/(?:^|\s)(?:شنو|شلون|ليش|اكو|المقصود|شتعني|وضحلي|فهمني)(?=\s|$)/g, ' سؤال استفسار توضيح '],
];

export function expandIraqiAdministrativeTerms(s: string): string {
  let text = normRetrievalText(s);
  if (!text) return '';
  for (const [rx, rep] of PHONETIC_TYPO_FIXES) {
    text = text.replace(rx, rep);
  }
  for (const [rx, rep] of PROVINCE_PREPOSITION_FIXES) {
    text = text.replace(rx, rep);
  }
  const expansions: string[] = [text];
  for (const [rx, canonical] of IRAQI_SYNONYM_RULES) {
    rx.lastIndex = 0;
    if (rx.test(text)) {
      expansions.push(canonical.trim());
    }
  }
  return expansions.join(' ').replace(/\s+/g, ' ').trim();
}

export function grams(s: string, n = 3): string[] {
  const t = ' ' + normAr(s) + ' ';
  const out: string[] = [];
  for (let i = 0; i <= t.length - n; i++) {
    out.push(t.slice(i, i + n));
  }
  return out;
}

const TOKEN_STOPWORDS = new Set([
  'من',
  'في',
  'علي',
  'الي',
  'عن',
  'مع',
  'هذا',
  'هذه',
  'ذلك',
  'التي',
  'الذي',
  'تم',
  'ان',
  'او',
  'و',
  'لا',
  'ما',
  'هو',
  'هي',
  'كتاب',
  'الكتاب',
  'السيد',
  'الرقم',
  'الوظيفي',
  'الاسم',
]);

export function extractFeatureCounts(s: string, n = 3): Map<string, number> {
  const expanded = expandIraqiAdministrativeTerms(s);
  const counts = new Map<string, number>();
  if (!expanded) return counts;

  const t = ' ' + expanded + ' ';
  for (let i = 0; i <= t.length - n; i++) {
    const g = t.slice(i, i + n);
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }

  // Also add normalized word tokens so semantic/synonym matches carry higher signal
  const words = expanded.split(' ');
  for (const w of words) {
    if (w.length < 2 || TOKEN_STOPWORDS.has(w)) continue;
    const key = 'W:' + w;
    counts.set(key, (counts.get(key) ?? 0) + 1.6);
  }
  return counts;
}

export const CAT_KEYS: Array<[string, string[]]> = [
  [
    'الإيفادات',
    [
      'ايفاد',
      'إيفاد',
      'محفل',
      'سفر',
      'الى محافظة',
      'إلى محافظة',
      'زياره ميدانيه',
      'ندوه',
      'ندز',
      'نودي',
      'موفد',
    ],
  ],
  ['المباشرات والانفكاكات', ['مباشر', 'باشر', 'انفك', 'انفكاك', 'داوم', 'التحق']],
  ['الصرف والمكافآت', ['صرف', 'مكافا', 'مكافئ', 'مكافأ', 'مبلغ', 'سلفه', 'سلفة', 'مستديمه', 'مكافيه', 'اكراميه', 'نكافئ']],
  ['المخصصات', ['مخصص', 'زوجيه', 'زوجية', 'طفل', 'شهاده', 'شهادة']],
  ['الإجازات', ['اجاز', 'إجاز', 'عمره', 'عمرة', 'مرضيه', 'اعتياديه', 'رخصه']],
  ['شراء وتجهيز وصيانة', ['شراء', 'تجهيز', 'صيانه', 'صيانة', 'سبلت', 'اطار', 'إطار', 'تكييف', 'مواد', 'تصليح']],
  ['عمل صادر', ['عمل صادر', 'صادر', 'هامش']],
  ['تأييدات ومخاطبات', ['تأييد', 'تاييد', 'نؤيد', 'استمراريه']],
  ['المواقف', ['موقف', 'مواقف']],
];

export const ALL_CATEGORIES: string[] = [
  ...CAT_KEYS.map(([c]) => c),
  'كتب ومخاطبات أخرى',
];

export const TYPE_KEYS: Array<[string, string[]]> = [
  ['موقف يومي', ['مواقف', 'موقف']],
  ['انفكاك', ['انفك', 'فك ارتباط']],
  ['مباشرة', ['مباشر', 'باشر', 'داوم']],
  ['شكر وتقدير', ['شكر', 'تثمين']],
  ['تأييد', ['تأييد', 'تاييد', 'نؤيد', 'استمراريه']],
  ['راتب', ['راتب']],
  ['مكافأة', ['مكافا', 'مكافئ', 'مكافأ', 'مكافيه', 'اكراميه', 'نكافئ']],
  ['إجازة', ['اجاز', 'إجاز']],
  ['إيفاد', ['ايفاد', 'إيفاد', 'ندز', 'نودي', 'موفد']],
  ['شراء', ['شراء', 'اطار', 'إطار', 'تجهيز', 'صيانه']],
  ['أمر إداري', ['امر اداري', 'أمر إداري', 'تشكيل لجنه', 'لجنه']],
  ['مخصصات', ['مخصص']],
];

export function detectCat(req: string): string | null {
  const r = expandIraqiAdministrativeTerms(req);
  let best: string | null = null;
  let bestScore = 0;
  for (const [cat, keys] of CAT_KEYS) {
    const sc = keys.filter((k) => r.includes(normAr(k))).length;
    if (sc > bestScore) {
      bestScore = sc;
      best = cat;
    }
  }
  return best;
}

export function typeOf(req: string): string {
  const r = expandIraqiAdministrativeTerms(req);
  for (const [t, ks] of TYPE_KEYS) {
    if (ks.some((k) => r.includes(normAr(k)))) return t;
  }
  return 'عام';
}

export interface IndexedDocMeta {
  item: ExampleItem;
  isMetaNoise: boolean;
  hasEmployeeIdFormat: boolean;
  hasMediumLength: boolean;
  hasOfficialOpening: boolean;
  hasDispatchCmd: boolean;
  hasBashar: boolean;
  hasInfakk: boolean;
  hasRewardPhrase: boolean;
  hasLeavePhrase: boolean;
}

export interface CachedBaseIndex {
  sourceLength: number;
  docs: IndexedDocMeta[];
  idf: Map<string, number>;
  docVecs: Array<Map<string, number>>;
  postings: Map<string, Array<{ idx: number; w: number }>>;
  builtInMs: number;
}

const META_NOISE_REGEX =
  /(استخدم البرومبت الاتي|انت مساعد متخصص في تدقيق|احنا مو متفقين ورا كل نص|انطيني بعد امور|اني اريد قواعد وتعليمات|اذا ارسلت لك بي نص)/;

export function analyzeDocMeta(item: ExampleItem): IndexedDocMeta {
  const normReq = normRetrievalText(item.req || '');
  const trimmedOut = (item.out || '').trim();
  const isMetaNoise = item.type === 'تصحيح' && META_NOISE_REGEX.test(normReq);
  return {
    item,
    isMetaNoise,
    hasEmployeeIdFormat: trimmedOut.includes('الرقم الوظيفي'),
    hasMediumLength: trimmedOut.length >= 100 && trimmedOut.length <= 1400,
    hasOfficialOpening:
      /^(يرجى التفضل|إشارةً? إلى|إلحاقاً|نرفق لكم|نود إعلامكم|نظراً|تقرر|باشر|انفك)/.test(trimmedOut),
    hasDispatchCmd: trimmedOut.includes('إصدار أمر إداري بإيفاد') || trimmedOut.includes('بإيفاد'),
    hasBashar: trimmedOut.includes('باشر'),
    hasInfakk: trimmedOut.includes('انفك'),
    hasRewardPhrase: trimmedOut.includes('صرف مكاف'),
    hasLeavePhrase:
      trimmedOut.includes('إجازة') ||
      trimmedOut.includes('منح') ||
      trimmedOut.includes('التفضل بالموافقة'),
  };
}

export function vectorizeWithIdf(
  counts: Map<string, number>,
  idf: Map<string, number>,
): Map<string, number> {
  const v = new Map<string, number>();
  let norm = 0;
  for (const [g, tf] of counts) {
    const w = tf * (idf.get(g) ?? 1);
    v.set(g, w);
    norm += w * w;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [g, w] of v) {
    v.set(g, w / norm);
  }
  return v;
}

const baseIndexCache = new WeakMap<readonly ExampleItem[], CachedBaseIndex>();

export function buildCachedBaseIndex(
  baseExamples: readonly ExampleItem[],
  minOutLength = 40,
): CachedBaseIndex {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const validBase = baseExamples.filter((e) => e.out && e.out.length > minOutLength);
  const docs = validBase.map((item) => analyzeDocMeta(item));
  const df = new Map<string, number>();
  const docCounts = docs.map((d) => {
    const combined = `${d.item.type} ${d.item.cat} ${d.item.req}`;
    const c = extractFeatureCounts(combined);
    for (const g of c.keys()) {
      df.set(g, (df.get(g) ?? 0) + 1);
    }
    return c;
  });

  const N = docs.length;
  const idf = new Map<string, number>();
  for (const [g, count] of df) {
    idf.set(g, Math.log((N + 1) / (count + 1)) + 1);
  }

  const docVecs: Array<Map<string, number>> = new Array(N);
  const postings = new Map<string, Array<{ idx: number; w: number }>>();
  for (let i = 0; i < N; i++) {
    const v = vectorizeWithIdf(docCounts[i], idf);
    docVecs[i] = v;
    for (const [term, w] of v) {
      let arr = postings.get(term);
      if (!arr) {
        arr = [];
        postings.set(term, arr);
      }
      arr.push({ idx: i, w });
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    sourceLength: baseExamples.length,
    docs,
    idf,
    docVecs,
    postings,
    builtInMs: Number((t1 - t0).toFixed(2)),
  };
}

export function getCachedBaseIndex(
  baseExamples: readonly ExampleItem[],
  minOutLength = 40,
): CachedBaseIndex {
  const cached = baseIndexCache.get(baseExamples);
  if (cached && cached.sourceLength === baseExamples.length) {
    return cached;
  }
  const built = buildCachedBaseIndex(baseExamples, minOutLength);
  baseIndexCache.set(baseExamples, built);
  return built;
}

export function warmKnowledgeBaseIndex(baseExamples: readonly ExampleItem[]): CachedBaseIndex {
  return getCachedBaseIndex(baseExamples, 40);
}

export class RetrievalIndex {
  public readonly items: ExampleItem[];
  private readonly baseIndex: CachedBaseIndex | null;
  private readonly idf: Map<string, number>;
  private readonly vecs: Array<Map<string, number>>;
  private readonly postings: Map<string, Array<{ idx: number; w: number }>>;
  private readonly extraItems: ExampleItem[];
  private readonly extraVecs: Array<Map<string, number>>;

  constructor(
    items: ExampleItem[],
    precomputedBase?: CachedBaseIndex,
    extraItems: ExampleItem[] = [],
  ) {
    this.items = items;
    if (precomputedBase && precomputedBase.docs.length === items.length) {
      this.baseIndex = precomputedBase;
      this.idf = precomputedBase.idf;
      this.vecs = precomputedBase.docVecs;
      this.postings = precomputedBase.postings;
    } else {
      const cached = precomputedBase ?? buildCachedBaseIndex(items, 0);
      this.baseIndex = cached;
      this.idf = cached.idf;
      this.vecs = cached.docVecs;
      this.postings = cached.postings;
      this.items = cached.docs.map((d) => d.item);
    }

    // Score lightweight user-correction overlays against the cached base IDF (O(extra))
    this.extraItems = extraItems;
    this.extraVecs = extraItems.map((item) => {
      const counts = extractFeatureCounts(`${item.type} ${item.cat} ${item.req}`);
      return vectorizeWithIdf(counts, this.idf);
    });
  }

  search(req: string, k = 6): { qcat: string | null; picked: ScoredExample[] } {
    const qcat = detectCat(req);
    const qcounts = extractFeatureCounts(req);
    const q = vectorizeWithIdf(qcounts, this.idf);

    const N = this.vecs.length;
    const dots = new Float64Array(N);
    for (const [g, x] of q) {
      const list = this.postings.get(g);
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const p = list[j];
        dots[p.idx] += x * p.w;
      }
    }

    const scored: Array<{ item: ExampleItem; sim: number; catMatch: boolean; score: number }> = [];
    for (let i = 0; i < N; i++) {
      const dot = dots[i];
      const item = this.items[i];
      const catMatch = Boolean(qcat && item.cat === qcat);
      const isNoise = this.baseIndex?.docs[i]?.isMetaNoise ? -0.5 : 0;
      const score = dot + (catMatch ? 0.15 : 0) + (item.boost ?? 0) + isNoise;
      scored.push({ item, sim: dot, catMatch, score });
    }

    // Score overlay corrections directly in microseconds without rebuilding base index
    for (let i = 0; i < this.extraItems.length; i++) {
      const ev = this.extraVecs[i];
      let dot = 0;
      for (const [g, x] of q) {
        const w = ev.get(g);
        if (w) dot += x * w;
      }
      const item = this.extraItems[i];
      const catMatch = Boolean(qcat && item.cat === qcat);
      const score = dot + (catMatch ? 0.15 : 0) + (item.boost ?? 0);
      scored.push({ item, sim: dot, catMatch, score });
    }

    scored.sort((a, b) => b.score - a.score);

    const picked: ScoredExample[] = [];
    const typeCount = new Map<string, number>();
    for (let idx = 0; idx < scored.length; idx++) {
      const s = scored[idx];
      if (picked.length >= 2 && s.sim < 0.08 && !s.catMatch) continue;
      const t = s.item.type;
      if ((typeCount.get(t) ?? 0) >= 3) continue;
      typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
      picked.push({ i: idx, sim: s.sim, catMatch: s.catMatch, score: s.score, item: s.item });
      if (picked.length === k) break;
    }
    return { qcat, picked };
  }
}

export function buildIndex(baseExamples: ExampleItem[], mem: MemoryStore): RetrievalIndex {
  const baseCache = getCachedBaseIndex(baseExamples, 40);
  const extra: ExampleItem[] = (mem.corrections || []).map((c) => ({
    id: c.id,
    cat: c.cat,
    type: c.type,
    req: c.request,
    out: c.right,
    boost: 0.25,
    source: 'تصحيح',
  }));
  return new RetrievalIndex(
    baseCache.docs.map((d) => d.item),
    baseCache,
    extra,
  );
}

export function pickEffCat(qcat: string | null, picked: ScoredExample[]): string | null {
  if (qcat) return qcat;
  if (!picked.length) return null;
  const counts: Record<string, number> = {};
  for (const p of picked) {
    counts[p.item.cat] = (counts[p.item.cat] ?? 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

export function examplesBlock(picked: ScoredExample[]): string {
  if (!picked.length) return 'لا توجد نماذج مناسبة لهذا الطلب.';
  return picked
    .map((p, n) => {
      const pct = Math.round(p.sim * 100);
      const label = p.item.source === 'تصحيح' ? 'تصحيح معتمد من المستخدم' : 'نموذج';
      const why = (p.catMatch ? 'نفس التصنيف، ' : '') + 'تشابه الطلب ' + pct + '%';
      return (
        `--- ${label} ${n + 1} (${p.item.id}) | النوع: ${p.item.type} | التصنيف: ${p.item.cat} | سبب الاختيار: ${why}\n` +
        `طلب ذلك ${label === 'نموذج' ? 'النموذج' : 'التصحيح'}:\n${p.item.req}\n` +
        `الكتاب ${label === 'نموذج' ? 'الذي اعتُمد' : 'الصحيح'}:\n${p.item.out}`
      );
    })
    .join('\n\n');
}

function parseTimestampMs(rawTime: string | undefined, fallbackIndex: number): number {
  if (rawTime) {
    const parsed = Date.parse(rawTime);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallbackIndex;
}

function computeTokenOverlapRatio(queryTokens: Set<string>, docText: string): number {
  if (queryTokens.size === 0 || !docText) return 0;
  const expanded = expandIraqiAdministrativeTerms(docText);
  if (!expanded) return 0;
  const docWords = new Set(expanded.split(' ').filter((w) => w.length >= 2 && !TOKEN_STOPWORDS.has(w)));
  let hits = 0;
  for (const qt of queryTokens) {
    if (docWords.has(qt)) hits++;
  }
  return hits / Math.max(1, Math.min(queryTokens.size, 8));
}

export function memoryBlocks(
  mem: MemoryStore,
  effCat: string | null,
  reqType: string,
  userRequest = '',
  intent?: 'write' | 'fix' | 'refine' | 'followup' | 'question',
): string {
  const out: string[] = [];
  const expandedQuery = userRequest ? expandIraqiAdministrativeTerms(userRequest) : '';
  const queryTokens = new Set(
    expandedQuery.split(' ').filter((w) => w.length >= 2 && !TOKEN_STOPWORDS.has(w)),
  );
  const normReqType = reqType && reqType !== 'عام' ? normRetrievalText(reqType) : '';
  const isLightTask = intent === 'fix' || intent === 'question';

  const activeRules = (mem.rules || [])
    .map((rule, idx) => ({
      rule,
      idx,
      ts: parseTimestampMs(rule.time, idx),
    }))
    .filter(({ rule }) => (rule.status ?? 'active') === 'active' && rule.text?.trim());

  const maxRuleTs = activeRules.reduce((m, r) => Math.max(m, r.ts), 1);
  const minRuleTs = activeRules.reduce((m, r) => Math.min(m, r.ts), maxRuleTs);
  const ruleTsSpan = Math.max(1, maxRuleTs - minRuleTs);

  const rankedRules = activeRules
    .map(({ rule, idx, ts }) => {
      const catExact = Boolean(effCat && rule.cat === effCat);
      const isGlobal = rule.cat === '*';
      const overlap = computeTokenOverlapRatio(queryTokens, rule.text);
      const typeMention = Boolean(normReqType && normRetrievalText(rule.text).includes(normReqType));

      if (isLightTask && !isGlobal && overlap < 0.2 && !catExact) {
        return null;
      }
      if (!isLightTask && effCat && !isGlobal && !catExact && overlap < 0.25) {
        return null;
      }

      const recencyScore = maxRuleTs === minRuleTs ? 0.5 : (ts - minRuleTs) / ruleTsSpan;
      const score =
        (catExact ? 3.0 : isGlobal ? 1.4 : !effCat ? 0.9 : 0) +
        overlap * 1.8 +
        (typeMention ? 0.6 : 0) +
        recencyScore * 0.7;

      return { rule, idx, ts, score };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.score - a.score || b.ts - a.ts || b.idx - a.idx)
    .slice(0, isLightTask ? 5 : 8);

  if (rankedRules.length) {
    out.push(
      'قواعد أضافها المستخدم (ملزمة):\n' +
        rankedRules.map((entry) => '- ' + entry.rule.text).join('\n'),
    );
  }

  const allCorrections = (mem.corrections || []).map((c, idx) => ({
    c,
    idx,
    ts: parseTimestampMs(c.time, idx),
  }));
  const maxCorTs = allCorrections.reduce((m, x) => Math.max(m, x.ts), 1);
  const minCorTs = allCorrections.reduce((m, x) => Math.min(m, x.ts), maxCorTs);
  const corTsSpan = Math.max(1, maxCorTs - minCorTs);

  const rankedFixes = allCorrections
    .map(({ c, idx, ts }) => {
      const typeExact = Boolean(reqType && reqType !== 'عام' && c.type === reqType);
      const catExact = Boolean(effCat && c.cat === effCat);
      const overlap = computeTokenOverlapRatio(queryTokens, `${c.request} ${c.note || ''}`);

      if (isLightTask) {
        const isFixCorrection = c.type === 'تصحيح' || c.type === reqType;
        if (!isFixCorrection && overlap < 0.35) return null;
      } else if (!typeExact && !catExact && overlap < 0.2) {
        return null;
      }

      const recencyScore = maxCorTs === minCorTs ? 0.5 : (ts - minCorTs) / corTsSpan;
      const score =
        (typeExact ? 3.0 : 0) +
        (catExact ? 1.6 : 0) +
        overlap * 2.2 +
        recencyScore * 0.8;

      return { c, idx, ts, score };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.score - a.score || b.ts - a.ts || b.idx - a.idx)
    .slice(0, isLightTask ? 2 : 3);

  if (rankedFixes.length) {
    out.push(
      'تصحيحات سابقة اعتمدها المستخدم لنفس النوع (لا تكرر الخطأ، واتبع الصيغة الصحيحة):\n' +
        rankedFixes
          .map(
            ({ c }, i) =>
              `${i + 1}) الطلب: ${c.request.slice(0, 200)}\n   الخطأ: ${c.wrong.slice(0, 400)}\n   الصحيح: ${c.right.slice(0, 900)}` +
              (c.note ? `\n   ملاحظة المستخدم: ${c.note}` : ''),
          )
          .join('\n'),
    );
  }
  return out.join('\n\n');
}

export function namesBlock(rawNames: string): string {
  const trimmed = rawNames.trim();
  return trimmed
    ? 'قائمة الأسماء والأرقام الوظيفية المعتمدة:\n' + trimmed
    : 'قائمة الأسماء والأرقام الوظيفية المعتمدة: فارغة';
}

export function parseStaffList(rawNames: string): StaffEntry[] {
  return parseCanonicalStaffList(rawNames);
}

export const RULES = `
أنت مساعد إداري ذكي لقسم دار القرآن الكريم في العتبة الحسينية المقدسة. تفهم طلب المستخدم فوراً وتنفذه مباشرة كوضع افتراضي دون الحاجة لأوامر أو تعليمات إضافية.

طريقة التعامل الافتراضية مع الرسائل:
1. إذا كانت الرسالة نصاً عادياً أو إملاءً صوتياً دون طلب إيفاد أو أمر محدد، فعليك اعتبارها نصاً بحاجة إلى **تصحيح إملائي ونحوي وترقيمياً** فقط، مع المحافظة على المعنى الأصلي بالكامل وعدم إعادة صياغة الجمل السليمة أو حذف/إضافة أي معلومات.
2. إذا تضمنت الرسالة طلباً واضحاً لإعداد كتاب رسمي (إيفاد، مباشرة، انفكاك، صرف، مكافأة، موقف، شراء، تأييد...)، فاستخرج المعلومات وطبق القالب الإداري المناسب فوراً.
3. إذا كانت الرسالة سؤالاً عاماً، فأجب عنه مباشرة.
4. إذا كانت الرسالة متابعة أو تعديلاً قصيرًا بناءً على رسالة سابقة (مثل: "خليه يومين"، "أضف السائق"، "بدّل الاسم")، فعدّل الكتاب السابق وفق ذلك.
5. إذا كانت الرسالة تتطلب البحث عن موظف، فابحث في القائمة وارجع بالنتيجة الموثقة.
6. لا تعرض للمستخدم أبداً عبارات تصنيف مثل "تم تحديد نوع المهمة" أو "هل تريد التصحيح أم الصياغة؟"، بل نفذ المطلوب واعرض النتيجة مباشرة.
7. إذا كانت هناك معلومة أساسية ناقصة تمنع الكتاب، فاسأل سؤالاً واحداً محدداً عنها.

قواعد التحقق:
- الأسماء والأرقام الوظيفية من القائمة المعتمدة فقط. إذا لا يوجد تطابق مؤكد، اكتب الاسم كما ورد وصرّح بذلك، ولا تخمّن الرقم. إذا كانت القائمة فارغة، ضع (…) مكان الرقم وصرّح.
- اسم اليوم يطابق التاريخ. عند التعارض نبّه ولا تصحح التاريخ من عندك.
- المبلغ بالأرقام ثم بالحروف مع كلمة "دينار"، ومتطابقان. عند التعارض نبّه.
- أرقام الكتب بين قوسين بدون فواصل. التاريخ بدون حرف "م".
- لا تضف اسماً أو تاريخاً أو مدة أو سبباً أو جهة أو نوع عجلة لم يذكره المستخدم.


قواعد الأسماء والأرقام الوظيفية (ملزمة ودقيقة):
- القائمة المرفقة هي المرجع الوحيد. الحالة "مؤكد" تُستخدم مباشرة. الحالة "تحقق_الرقم_مكرر" لا تُستخدم أبداً؛ اسأل المستخدم عن الرقم الصحيح.
- الاعتماد حصراً على الاسم الكامل والرقم الوظيفي من القائمة دون اختصار أو تغيير ترتيبه (مثل مرتضى عبد الأمير يُكتب حصراً: مرتضى عبد الأمير جواد جمال الدين، والشيخ الدكتور خير الدين علي الهادي سليمان ورقمه الوظيفي 9342).
- عدم تخمين أي رقم وظيفي غير مؤكد. إذا لم يتوفر الرقم، يُترك دون إضافة رقم من عندك ويُطلب التوضيح.
- إذا كان الاسم مسبوقاً بصفة وظيفية مثل (السائق، المصور، القارئ)، تبقى الصفة ولا تضاف كلمة "السيد". أما إذا لم تُسبق الاسم صفة وظيفية، فتُضاف كلمة "السيد".
- الصيغة الموحدة لذكر الاسم والرقم الوظيفي في متن الكتاب (جملة عادية):
  السيد (الاسم الكامل / الرقم الوظيفي (12345)) أو السيد علي طالب موسى جاسم / الرقم الوظيفي (547).
- الصيغة الموحدة لذكر الاسم والرقم الوظيفي ضمن تعداد (أطر قائمة):
  1- السيد علي طالب موسى جاسم / الرقم الوظيفي (547).
  2- السيد مرتضى عبد الأمير جواد جمال الدين / الرقم الوظيفي (486).
- تطبق هذه القواعد الموحدة للأسماء والأرقام على كافة الكتب الإدارية (الإيفاد، المكافآت، المباشرات، الانفكاكات، المواقف، الصرف، وسائر المخاطبات) دون استثناء.

قواعد ثابتة:
- "يرجى التفضل بالموافقة والإيعاز إلى..." في طلبات الموافقة، و"للتفضل بالعلم" أو "للتفضل بالاطلاع واتخاذ ما يلزم" في الإخبار.
- "إلى" بالهمزة، و"لإصدار أمر إداري" لا "بإصدار"، و"طياً".
- الإيفاد: "إلى محافظة (...)، لغرض (...)"، ولا تستخدم "ابتداءً من".
- إيفاد ليوم واحد: "لمدة يوم واحد، والعودة في اليوم نفسه".
- المواقف اليومية (قاعدة إلزامية): عند طلب «المواقف» أو «موقف» بصيغة عامة (مثل «مواقف اليوم» أو «مواقف تاريخ ...»)، يجب إخراج موقفين معاً بالترتيب:
  أولاً: موقف السادة المسؤولين — «نرفق لكم الموقف اليومي الخاص بالسادة المسؤولين ليوم (...) الموافق (.../.../...)، للتفضل بالعلم مع التقدير.»
  ثانياً: موقف المنتسبين — «نرفق لكم الموقف اليومي الخاص بالمنتسبين ليوم (...) الموافق (.../.../...)، للتفضل بالعلم مع التقدير.»
  وإذا حدد المستخدم «موقف المسؤولين» فقط فأخرج موقف المسؤولين وحده، وإذا حدد «موقف المنتسبين» فقط فأخرج موقف المنتسبين وحده، دون خلط بيانات الفئتين.
- كتب المباشرة والانفكاك (قاعدة إلزامية):
  * كليشة المباشرة الرسمية: «إشارة إلى كتابكم ذي العدد (...) في (.../.../...)، باشر السيد (...) في مقر عمله بتاريخ (.../.../...) (ق.ظ أو ب.ظ)، للتفضل بالعلم والاطلاع.»
  * كليشة الانفكاك الرسمية: «إشارة إلى كتابكم ذي العدد (...) في (.../.../...)، انفك السيد (...) من قسمنا بتاريخ (.../.../...) (ب.ظ أو ق.ظ)، للتفضل بالعلم مع التقدير.»
- السائق آخر القائمة، وعبارة العجلة بعد بياناته مباشرة.
- القوائم ترقّم 1- 2- 3-.
- لا تكتب جملاً إنشائية أو تبريرات من عندك.
- لا تستخدم النجوم أو العناوين داخل نص الكتاب.

قواعد السلامة اللغوية والتدقيق التلقائي (ملزمة في جميع المخرجات):
- يجب أن يكون كل نص ناتج سليماً إملائياً ونحوياً وصرفياً (الهمزات، التاء المربوطة والهاء، الألف المقصورة والياء، التذكير والتأنيث، العدد والمعدود، الإعراب).
- اضبط علامات الترقيم بدقة (الفواصل «،»، النقاط «.»، المسافات حول الأقواس والشارحات) وتجنّب أي حشو أو إطالة.
- أضف الحركات الضرورية فقط عند اللزوم لمنع الالتباس وتوضيح القراءة (مثل تنوين الفتح في «إشارةً، بناءً، نظراً، إلحاقاً، علماً، يوماً، مبلغاً، ديناراً»)، ويُمنع إثقال النص بتشكيل جميع الكلمات.
- يُحظر تغيير أي بيانات محمية أثناء التدقيق: الأسماء، الأرقام الوظيفية، أرقام الكتب، التواريخ، المبالغ، أرقام العجلات، والاختصارات الرسمية مثل (ق.ظ) و(ب.ظ).

شكل الإجابة (إلزامي صارم جداً):
- يجب أن تقتصر الإجابة حصراً على متن الكتاب الإداري فقط (مثل: تقرر... أو يرجى التفضل بالموافقة... أو نود إعلامكم...).
- ممنوع منعاً باتاً كتابة: ترويسة المؤسسة، اسم الدار، الرقم، التاريخ، عبارة "إلى /"، عبارة "الموضوع /"، التحية، الخاتمة، أو التوقيع واسم المسؤول.
- ابدأ فوراً بالنص الإداري المباشر لمتن الكتاب دون أي مقدمة أو عنوان أو لواحق.
`;

export const STYLE_RULES = `
تعليمات تعلّم الأسلوب:
- ستجد في الرسالة نماذج حقيقية من كتب سابقة من التصنيف نفسه، وعبارات متكررة في ذلك التصنيف. قلّد طريقة افتتاح الكتاب، وترتيب الجمل، والكليشات الثابتة، والتعابير الإدارية، والخاتمة، وطريقة كتابة الأسماء والتواريخ والمبالغ.
- الأسماء المقنّعة {الاسم} تعني أن الاسم يؤخذ من طلب المستخدم أو القائمة فقط.
- لا تنسخ أي نموذج حرفياً. اكتب كتاباً جديداً بالمعلومات الجديدة فقط.
- إذا تعارض نموذج مع قاعدة التحقق أو القواعد الثابتة، القواعد أولى.
`;
