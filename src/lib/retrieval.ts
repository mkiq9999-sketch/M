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

export function grams(s: string, n = 3): string[] {
  const t = ' ' + normAr(s) + ' ';
  const out: string[] = [];
  for (let i = 0; i <= t.length - n; i++) {
    out.push(t.slice(i, i + n));
  }
  return out;
}

export const CAT_KEYS: Array<[string, string[]]> = [
  ['الإيفادات', ['ايفاد', 'إيفاد', 'محفل', 'سفر', 'الى محافظة', 'إلى محافظة', 'زياره ميدانيه', 'ندوه']],
  ['المباشرات والانفكاكات', ['مباشر', 'باشر', 'انفك', 'انفكاك']],
  ['الصرف والمكافآت', ['صرف', 'مكافا', 'مكافئ', 'مكافأ', 'مبلغ', 'سلفه', 'سلفة']],
  ['المخصصات', ['مخصص', 'زوجيه', 'زوجية', 'طفل', 'شهاده', 'شهادة']],
  ['الإجازات', ['اجاز', 'إجاز', 'عمره', 'عمرة', 'مرضيه', 'اعتياديه']],
  ['شراء وتجهيز وصيانة', ['شراء', 'تجهيز', 'صيانه', 'صيانة', 'سبلت', 'اطار', 'إطار', 'تكييف', 'مواد']],
  ['عمل صادر', ['عمل صادر', 'صادر', 'هامش']],
  ['تأييدات ومخاطبات', ['تأييد', 'تاييد', 'نؤيد']],
  ['المواقف', ['موقف', 'مواقف']],
];

export const ALL_CATEGORIES: string[] = [
  ...CAT_KEYS.map(([c]) => c),
  'كتب ومخاطبات أخرى',
];

export const TYPE_KEYS: Array<[string, string[]]> = [
  ['انفكاك', ['انفك']],
  ['مباشرة', ['مباشر', 'باشر']],
  ['شكر وتقدير', ['شكر']],
  ['تأييد', ['تأييد', 'تاييد']],
  ['موقف يومي', ['مواقف', 'موقف']],
  ['راتب', ['راتب']],
  ['مكافأة', ['مكافا', 'مكافئ', 'مكافأ']],
  ['إجازة', ['اجاز', 'إجاز']],
  ['إيفاد', ['ايفاد', 'إيفاد']],
  ['شراء', ['شراء', 'اطار', 'إطار']],
  ['أمر إداري', ['امر اداري', 'أمر إداري']],
  ['مخصصات', ['مخصص']],
];

export function detectCat(req: string): string | null {
  const r = normAr(req);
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
  const r = normAr(req);
  for (const [t, ks] of TYPE_KEYS) {
    if (ks.some((k) => r.includes(normAr(k)))) return t;
  }
  return 'عام';
}

export class RetrievalIndex {
  public readonly items: ExampleItem[];
  private readonly idf: Map<string, number>;
  private readonly vecs: Array<Map<string, number>>;

  constructor(items: ExampleItem[]) {
    this.items = items;
    const df = new Map<string, number>();
    const docs = items.map((e) => {
      const c = new Map<string, number>();
      for (const g of grams(e.req)) {
        c.set(g, (c.get(g) ?? 0) + 1);
      }
      for (const g of c.keys()) {
        df.set(g, (df.get(g) ?? 0) + 1);
      }
      return c;
    });

    const N = items.length;
    this.idf = new Map<string, number>();
    for (const [g, c] of df) {
      this.idf.set(g, Math.log((N + 1) / (c + 1)) + 1);
    }
    this.vecs = docs.map((c) => this.vec(c));
  }

  private vec(counts: Map<string, number>): Map<string, number> {
    const v = new Map<string, number>();
    let n = 0;
    for (const [g, tf] of counts) {
      const w = tf * (this.idf.get(g) ?? 1);
      v.set(g, w);
      n += w * w;
    }
    n = Math.sqrt(n) || 1;
    for (const [g, w] of v) {
      v.set(g, w / n);
    }
    return v;
  }

  search(req: string, k = 6): { qcat: string | null; picked: ScoredExample[] } {
    const qcat = detectCat(req);
    const qcounts = new Map<string, number>();
    for (const g of grams(req)) {
      qcounts.set(g, (qcounts.get(g) ?? 0) + 1);
    }
    const q = this.vec(qcounts);
    const scored = this.vecs
      .map((v, i) => {
        let dot = 0;
        for (const [g, x] of q) {
          dot += x * (v.get(g) ?? 0);
        }
        const catMatch = Boolean(qcat && this.items[i].cat === qcat);
        return {
          i,
          sim: dot,
          catMatch,
          score: dot + (catMatch ? 0.15 : 0) + (this.items[i].boost ?? 0),
        };
      })
      .sort((a, b) => b.score - a.score);

    const picked: ScoredExample[] = [];
    const typeCount = new Map<string, number>();
    for (const s of scored) {
      const t = this.items[s.i].type;
      if ((typeCount.get(t) ?? 0) >= 3) continue;
      typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
      picked.push({ ...s, item: this.items[s.i] });
      if (picked.length === k) break;
    }
    return { qcat, picked };
  }
}

export function buildIndex(baseExamples: ExampleItem[], mem: MemoryStore): RetrievalIndex {
  const base = baseExamples.filter((e) => e.out && e.out.length > 40);
  const extra: ExampleItem[] = mem.corrections.map((c) => ({
    id: c.id,
    cat: c.cat,
    type: c.type,
    req: c.request,
    out: c.right,
    boost: 0.25,
    source: 'تصحيح',
  }));
  return new RetrievalIndex([...extra, ...base]);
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

export function memoryBlocks(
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

export function namesBlock(rawNames: string): string {
  const trimmed = rawNames.trim();
  return trimmed
    ? 'قائمة الأسماء والأرقام الوظيفية المعتمدة:\n' + trimmed
    : 'قائمة الأسماء والأرقام الوظيفية المعتمدة: فارغة';
}

export function parseStaffList(rawNames: string): StaffEntry[] {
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
    const name = parts[0] ?? line;
    const employeeId = parts[1] ?? '';
    const status = parts.slice(2).join(' | ') || (employeeId ? 'مؤكد' : 'غير محدد');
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
