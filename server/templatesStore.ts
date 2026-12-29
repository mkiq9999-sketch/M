import crypto from 'crypto';
import type {
  DynamicBookTemplate,
  GeneratedLetterRecord,
  TemplateField,
} from '../src/types.ts';
import { BOOK_TEMPLATE_DEFAULT_CATEGORIES } from '../src/types.ts';
import { getDb, withTransaction } from './db.ts';
import { LEGACY_OWNER_SENTINEL, resolveEffectiveOwnerId } from './permissions.ts';

interface TemplatesStoreData {
  categories: string[];
  templates: DynamicBookTemplate[];
  seededDefaults?: string[];
  schemaVersion?: number;
}

interface TemplatesMeta {
  categories: string[];
  seededDefaults: string[];
  schemaVersion: number;
}

function withPrivateDefaults<T extends DynamicBookTemplate>(tpl: T): T {
  const ownerId = resolveEffectiveOwnerId(tpl);
  return {
    ...tpl,
    ownerId,
    createdBy: tpl.createdBy || ownerId,
    visibility: tpl.visibility === 'shared' ? 'shared' : 'private',
    sharedWith: Array.isArray(tpl.sharedWith)
      ? tpl.sharedWith.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [],
    favoritedBy: Array.isArray(tpl.favoritedBy)
      ? tpl.favoritedBy.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : tpl.isFavorite && ownerId !== LEGACY_OWNER_SENTINEL
        ? [ownerId]
        : [],
  };
}

function withPrivateLetterDefaults<T extends GeneratedLetterRecord>(rec: T): T {
  const ownerId = resolveEffectiveOwnerId(rec);
  return {
    ...rec,
    ownerId,
    createdBy: rec.createdBy || ownerId,
    visibility: rec.visibility === 'shared' ? 'shared' : 'private',
    sharedWith: Array.isArray(rec.sharedWith)
      ? rec.sharedWith.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [],
  };
}

function buildMobasharaTemplate(now: string): DynamicBookTemplate {
  return {
    id: 'TPL_DIRECT_MOBASHARA_01',
    name: 'كتاب مباشرة منتسب',
    category: 'شؤون المنتسبين',
    description:
      'إعداد كتاب مباشرة رسمي وفق الكليشة المعتمدة مع البحث الفوري عن المنتسب من قاعدة البيانات وتحديد وقت المباشرة (ق.ظ / ب.ظ).',
    bodyTemplate:
      'إشارة إلى كتابكم ذي العدد ({{letter_number}}) في ({{letter_date}})، باشر السيد ({{staff_member_inline}}) في مقر عمله بتاريخ ({{resumption_date}}) ({{resumption_time}})، للتفضل بالعلم والاطلاع.',
    fields: [
      {
        id: 'f_mob_num',
        key: 'letter_number',
        label: 'رقم الكتاب',
        type: 'short_text',
        order: 1,
        required: true,
        placeholder: 'مثال: 1234',
      },
      {
        id: 'f_mob_ldate',
        key: 'letter_date',
        label: 'تاريخ الكتاب',
        type: 'date',
        order: 2,
        required: true,
      },
      {
        id: 'f_mob_staff',
        key: 'staff_member',
        label: 'المنتسب',
        type: 'staff_single',
        order: 3,
        required: true,
        placeholder: 'ابدأ بكتابة اسم المنتسب أو رقمه الوظيفي...',
      },
      {
        id: 'f_mob_rdate',
        key: 'resumption_date',
        label: 'تاريخ المباشرة',
        type: 'date',
        order: 4,
        required: true,
      },
      {
        id: 'f_mob_time',
        key: 'resumption_time',
        label: 'وقت المباشرة',
        type: 'select',
        order: 5,
        required: true,
        options: ['ق.ظ', 'ب.ظ'],
        defaultValue: 'ق.ظ',
      },
    ],
    isActive: true,
    isFavorite: true,
    isSample: false,
    ownerId: LEGACY_OWNER_SENTINEL,
    createdBy: LEGACY_OWNER_SENTINEL,
    visibility: 'private',
    sharedWith: [],
    createdAt: now,
    updatedAt: now,
  };
}

function buildInfikakTemplate(now: string): DynamicBookTemplate {
  return {
    id: 'TPL_DIRECT_INFIKAK_01',
    name: 'كتاب انفكاك منتسب',
    category: 'شؤون المنتسبين',
    description:
      'إعداد كتاب انفكاك رسمي وفق الكليشة المعتمدة مع البحث الفوري عن المنتسب من قاعدة البيانات وتحديد وقت الانفكاك (ب.ظ / ق.ظ).',
    bodyTemplate:
      'إشارة إلى كتابكم ذي العدد ({{letter_number}}) في ({{letter_date}})، انفك السيد ({{staff_member_inline}}) من قسمنا بتاريخ ({{detachment_date}}) ({{detachment_time}})، للتفضل بالعلم مع التقدير.',
    fields: [
      {
        id: 'f_inf_num',
        key: 'letter_number',
        label: 'رقم الكتاب',
        type: 'short_text',
        order: 1,
        required: true,
        placeholder: 'مثال: 19922',
      },
      {
        id: 'f_inf_ldate',
        key: 'letter_date',
        label: 'تاريخ الكتاب',
        type: 'date',
        order: 2,
        required: true,
      },
      {
        id: 'f_inf_staff',
        key: 'staff_member',
        label: 'المنتسب',
        type: 'staff_single',
        order: 3,
        required: true,
        placeholder: 'ابدأ بكتابة اسم المنتسب أو رقمه الوظيفي...',
      },
      {
        id: 'f_inf_ddate',
        key: 'detachment_date',
        label: 'تاريخ الانفكاك',
        type: 'date',
        order: 4,
        required: true,
      },
      {
        id: 'f_inf_time',
        key: 'detachment_time',
        label: 'وقت الانفكاك',
        type: 'select',
        order: 5,
        required: true,
        options: ['ب.ظ', 'ق.ظ'],
        defaultValue: 'ب.ظ',
      },
    ],
    isActive: true,
    isFavorite: true,
    isSample: false,
    ownerId: LEGACY_OWNER_SENTINEL,
    createdBy: LEGACY_OWNER_SENTINEL,
    visibility: 'private',
    sharedWith: [],
    createdAt: now,
    updatedAt: now,
  };
}

function buildInitialDemoTemplates(): DynamicBookTemplate[] {
  const now = new Date().toISOString();
  return [
    buildMobasharaTemplate(now),
    buildInfikakTemplate(now),
    {
      id: 'TPL_DEMO_FLEX_01',
      name: '[قالب تجريبي] نموذج تكليف منتسب مع شروط مرنة',
      category: 'القوالب المرنة',
      description:
        'قالب تجريبي غير معتمد لاختبار محرك القوالب: بحث منتسب واحد، تاريخ، قائمة منسدلة مع إظهار حقول شرطية، ومرفقات.',
      bodyTemplate: [
        'العدد: {{letter_number}}',
        'التاريخ: {{issue_date}} ({{issue_date_weekday}})',
        '',
        'المكلف: {{target_staff}}',
        'نوع المهمة: {{task_mode}}',
        'تفاصيل النقل: {{transport_details}}',
        'البيان: {{notes}}',
        'المرفقات:',
        '{{attachments}}',
      ].join('\n'),
      fields: [
        {
          id: 'f_num',
          key: 'letter_number',
          label: 'رقم الكتاب (اختياري)',
          type: 'short_text',
          order: 1,
          required: false,
          placeholder: 'مثال: 1024',
        },
        {
          id: 'f_date',
          key: 'issue_date',
          label: 'تاريخ الكتاب',
          type: 'date',
          order: 2,
          required: true,
        },
        {
          id: 'f_staff',
          key: 'target_staff',
          label: 'المنتسب المعني',
          type: 'staff_single',
          order: 3,
          required: true,
        },
        {
          id: 'f_mode',
          key: 'task_mode',
          label: 'طبيعة التكليف',
          type: 'select',
          order: 4,
          required: true,
          options: ['داخلي', 'خارجي بعجلة'],
          defaultValue: 'داخلي',
        },
        {
          id: 'f_trans',
          key: 'transport_details',
          label: 'بيانات العجلة والسائق (يظهر عند اختيار خارجي)',
          type: 'short_text',
          order: 5,
          required: true,
          placeholder: 'نوع العجلة ورقمها',
          visibilityCondition: {
            dependsOnKey: 'task_mode',
            operator: 'equals',
            value: 'خارجي بعجلة',
          },
        },
        {
          id: 'f_notes',
          key: 'notes',
          label: 'نص البيان',
          type: 'long_text',
          order: 6,
          required: true,
          validation: { minLength: 5 },
        },
        {
          id: 'f_att',
          key: 'attachments',
          label: 'المرفقات (اختياري)',
          type: 'attachments',
          order: 7,
          required: false,
        },
      ],
      isActive: true,
      isFavorite: true,
      isSample: true,
      ownerId: LEGACY_OWNER_SENTINEL,
      createdBy: LEGACY_OWNER_SENTINEL,
      visibility: 'private',
      sharedWith: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'TPL_DEMO_FIN_02',
      name: '[قالب تجريبي] نموذج مطالبة مالية وعناصر متعددة',
      category: 'الشؤون المالية',
      description:
        'قالب تجريبي غير معتمد لاختبار الحقول المالية وتحويل المبلغ إلى الحروف وجدول العناصر والمبالغ المتعددة.',
      bodyTemplate: [
        'التاريخ: {{request_date}}',
        'المستفيدون:',
        '{{staff_list}}',
        '',
        'المبلغ الإجمالي المطلوب: {{main_amount}}',
        'تفاصيل البنود:',
        '{{expense_items}}',
        'المجموع الحسابي للبنود: {{expense_items_total}} دينار ({{expense_items_total_words}})',
      ].join('\n'),
      fields: [
        {
          id: 'f_rdate',
          key: 'request_date',
          label: 'تاريخ المطالبة',
          type: 'date',
          order: 1,
          required: true,
        },
        {
          id: 'f_slist',
          key: 'staff_list',
          label: 'المنتسبون',
          type: 'staff_multiple',
          order: 2,
          required: true,
        },
        {
          id: 'f_amt',
          key: 'main_amount',
          label: 'المبلغ المالي',
          type: 'currency',
          order: 3,
          required: true,
        },
        {
          id: 'f_items',
          key: 'expense_items',
          label: 'جدول العناصر والمبالغ',
          type: 'line_items',
          order: 4,
          required: true,
        },
      ],
      isActive: true,
      isFavorite: false,
      isSample: true,
      ownerId: LEGACY_OWNER_SENTINEL,
      createdBy: LEGACY_OWNER_SENTINEL,
      visibility: 'private',
      sharedWith: [],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function readMeta(): TemplatesMeta | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT value FROM meta WHERE key = 'templates_meta'`)
    .get() as { value?: string } | undefined;
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<TemplatesMeta>;
    return {
      categories: Array.isArray(parsed.categories)
        ? parsed.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        : [],
      seededDefaults: Array.isArray(parsed.seededDefaults)
        ? parsed.seededDefaults.filter((s): s is string => typeof s === 'string')
        : [],
      schemaVersion: typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 2,
    };
  } catch {
    return null;
  }
}

export function loadTemplatesStore(): TemplatesStoreData {
  try {
    const db = getDb();
    let meta = readMeta();
    const rows = db
      .prepare(`SELECT data_json FROM book_templates ORDER BY sort_order ASC`)
      .all() as unknown as Array<{ data_json: string }>;

    if (rows.length === 0 && !meta) {
      const initialTemplates = buildInitialDemoTemplates();
      const initial: TemplatesStoreData = {
        categories: [...BOOK_TEMPLATE_DEFAULT_CATEGORIES],
        templates: initialTemplates,
        seededDefaults: ['TPL_DIRECT_MOBASHARA_01', 'TPL_DIRECT_INFIKAK_01'],
        schemaVersion: 2,
      };
      saveTemplatesStore(initial);
      return initial;
    }

    const rawTemplates: DynamicBookTemplate[] = [];
    for (const r of rows) {
      try {
        rawTemplates.push(JSON.parse(r.data_json) as DynamicBookTemplate);
      } catch {
        // Skip malformed row safely
      }
    }

    const categories = Array.from(
      new Set([...BOOK_TEMPLATE_DEFAULT_CATEGORIES, ...(meta?.categories ?? [])]),
    );
    const seededDefaults = (meta?.seededDefaults ?? []).slice();

    let needsWrite = !meta || meta.schemaVersion !== 2;
    let templates = rawTemplates.map((t) => {
      if (!t.ownerId || !t.visibility || !Array.isArray(t.sharedWith)) {
        needsWrite = true;
      }
      return withPrivateDefaults(t);
    });

    if (!seededDefaults.includes('TPL_DIRECT_MOBASHARA_01')) {
      if (!templates.some((t) => t.id === 'TPL_DIRECT_MOBASHARA_01')) {
        templates = [buildMobasharaTemplate(new Date().toISOString()), ...templates];
      }
      seededDefaults.push('TPL_DIRECT_MOBASHARA_01');
      needsWrite = true;
    }

    if (!seededDefaults.includes('TPL_DIRECT_INFIKAK_01')) {
      if (!templates.some((t) => t.id === 'TPL_DIRECT_INFIKAK_01')) {
        templates = [buildInfikakTemplate(new Date().toISOString()), ...templates];
      }
      seededDefaults.push('TPL_DIRECT_INFIKAK_01');
      needsWrite = true;
    }

    if (needsWrite) {
      saveTemplatesStore({
        categories,
        templates,
        seededDefaults,
        schemaVersion: 2,
      });
    }

    return { categories, templates, seededDefaults, schemaVersion: 2 };
  } catch (err) {
    console.error(
      '[templatesStore] Failed to load templates:',
      err instanceof Error ? err.message : String(err),
    );
    return {
      categories: [...BOOK_TEMPLATE_DEFAULT_CATEGORIES],
      templates: [],
      seededDefaults: [],
      schemaVersion: 2,
    };
  }
}

export function saveTemplatesStore(data: TemplatesStoreData): void {
  const normalizedTemplates = data.templates.map(withPrivateDefaults);
  const existingMeta = readMeta();
  const mergedCategories = Array.from(
    new Set([
      ...BOOK_TEMPLATE_DEFAULT_CATEGORIES,
      ...data.categories.map((c) => c.trim()).filter(Boolean),
      ...normalizedTemplates.map((t) => t.category.trim()).filter(Boolean),
    ]),
  );
  const seededDefaults = data.seededDefaults ?? existingMeta?.seededDefaults ?? [
    'TPL_DIRECT_MOBASHARA_01',
    'TPL_DIRECT_INFIKAK_01',
  ];

  withTransaction((db) => {
    const incomingIds = new Set(normalizedTemplates.map((t) => t.id));
    const existingRows = db
      .prepare(`SELECT id FROM book_templates`)
      .all() as unknown as Array<{ id: string }>;
    const deleteStmt = db.prepare(`DELETE FROM book_templates WHERE id = ?`);
    for (const row of existingRows) {
      if (!incomingIds.has(row.id)) {
        deleteStmt.run(row.id);
      }
    }

    const upsert = db.prepare(
      `INSERT OR REPLACE INTO book_templates
         (id, sort_order, data_json, owner_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    normalizedTemplates.forEach((t, idx) => {
      upsert.run(
        t.id,
        idx,
        JSON.stringify(t),
        resolveEffectiveOwnerId(t),
        t.createdAt || new Date().toISOString(),
        t.updatedAt || new Date().toISOString(),
      );
    });
    db.prepare(
      `INSERT OR REPLACE INTO meta (key, value, updated_at)
       VALUES ('templates_meta', ?, ?)`,
    ).run(
      JSON.stringify({
        categories: mergedCategories,
        seededDefaults,
        schemaVersion: 2,
      }),
      new Date().toISOString(),
    );
  });
}

export function loadGeneratedLetters(): GeneratedLetterRecord[] {
  try {
    const db = getDb();
    const rows = db
      .prepare(`SELECT data_json FROM generated_letters ORDER BY sort_order ASC`)
      .all() as unknown as Array<{ data_json: string }>;

    const records: GeneratedLetterRecord[] = [];
    for (const r of rows) {
      try {
        records.push(withPrivateLetterDefaults(JSON.parse(r.data_json) as GeneratedLetterRecord));
      } catch {
        // Skip malformed row safely
      }
    }
    return records;
  } catch (err) {
    console.error(
      '[templatesStore] Failed to load generated letters:',
      err instanceof Error ? err.message : String(err),
    );
    return [];
  }
}

export function saveGeneratedLetters(records: GeneratedLetterRecord[]): void {
  const normalized = records.slice(0, 500).map(withPrivateLetterDefaults);
  withTransaction((db) => {
    const incomingIds = new Set(normalized.map((rec) => rec.id));
    const existingRows = db
      .prepare(`SELECT id FROM generated_letters`)
      .all() as unknown as Array<{ id: string }>;
    const deleteStmt = db.prepare(`DELETE FROM generated_letters WHERE id = ?`);
    for (const row of existingRows) {
      if (!incomingIds.has(row.id)) {
        deleteStmt.run(row.id);
      }
    }

    const upsert = db.prepare(
      `INSERT OR REPLACE INTO generated_letters
         (id, sort_order, data_json, owner_id, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    normalized.forEach((rec, idx) => {
      upsert.run(
        rec.id,
        idx,
        JSON.stringify(rec),
        resolveEffectiveOwnerId(rec),
        rec.createdAt || new Date().toISOString(),
      );
    });
  });
}

export function claimLegacyTemplatesAndLetters(ownerId: string): {
  claimedTemplates: number;
  claimedLetters: number;
} {
  // Ensure initial defaults are seeded before running the atomic claim transaction
  loadTemplatesStore();
  let claimedTemplates = 0;
  let claimedLetters = 0;

  withTransaction((db) => {
    const tplRows = db
      .prepare(`SELECT id, data_json FROM book_templates ORDER BY sort_order ASC`)
      .all() as unknown as Array<{ id: string; data_json: string }>;
    const updateTpl = db.prepare(
      `UPDATE book_templates SET data_json = ?, owner_id = ?, updated_at = ? WHERE id = ?`,
    );
    const now = new Date().toISOString();

    for (const row of tplRows) {
      try {
        const parsed = withPrivateDefaults(JSON.parse(row.data_json) as DynamicBookTemplate);
        if (resolveEffectiveOwnerId(parsed) === LEGACY_OWNER_SENTINEL) {
          const next = { ...parsed, ownerId, createdBy: ownerId, updatedAt: now };
          updateTpl.run(JSON.stringify(next), ownerId, now, row.id);
          claimedTemplates++;
        }
      } catch {
        // Skip malformed row safely
      }
    }

    const letterRows = db
      .prepare(`SELECT id, data_json FROM generated_letters ORDER BY sort_order ASC`)
      .all() as unknown as Array<{ id: string; data_json: string }>;
    const updateLetter = db.prepare(
      `UPDATE generated_letters SET data_json = ?, owner_id = ? WHERE id = ?`,
    );

    for (const row of letterRows) {
      try {
        const parsed = withPrivateLetterDefaults(
          JSON.parse(row.data_json) as GeneratedLetterRecord,
        );
        if (resolveEffectiveOwnerId(parsed) === LEGACY_OWNER_SENTINEL) {
          const next = { ...parsed, ownerId, createdBy: ownerId };
          updateLetter.run(JSON.stringify(next), ownerId, row.id);
          claimedLetters++;
        }
      } catch {
        // Skip malformed row safely
      }
    }
  });

  return { claimedTemplates, claimedLetters };
}

export function formatTemplateForUser(
  tpl: DynamicBookTemplate,
  userId: string,
): DynamicBookTemplate {
  const favs = Array.isArray(tpl.favoritedBy) ? tpl.favoritedBy : [];
  return {
    ...tpl,
    isFavorite: favs.includes(userId),
  };
}

const VALID_FIELD_TYPES = new Set([
  'short_text',
  'long_text',
  'number',
  'date',
  'select',
  'multiselect',
  'staff_single',
  'staff_multiple',
  'currency',
  'line_items',
  'attachments',
]);

export function sanitizeTemplateFields(rawFields: unknown): TemplateField[] {
  if (!Array.isArray(rawFields)) return [];
  const cleaned: TemplateField[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < rawFields.length && cleaned.length < 50; i++) {
    const f = rawFields[i] as Partial<TemplateField> | null;
    if (!f || typeof f !== 'object') continue;
    const rawKey = typeof f.key === 'string' ? f.key.trim().replace(/[^a-zA-Z0-9_]/g, '_') : '';
    const key = rawKey || `field_${i + 1}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const label = typeof f.label === 'string' ? f.label.trim().slice(0, 120) : '';
    if (!label) continue;

    const type =
      typeof f.type === 'string' && VALID_FIELD_TYPES.has(f.type)
        ? (f.type as TemplateField['type'])
        : 'short_text';

    cleaned.push({
      id: typeof f.id === 'string' && f.id.trim() ? f.id.trim() : 'F_' + crypto.randomBytes(4).toString('hex'),
      key,
      label,
      type,
      order: typeof f.order === 'number' && Number.isFinite(f.order) ? f.order : cleaned.length + 1,
      required: Boolean(f.required),
      defaultValue: typeof f.defaultValue === 'string' ? f.defaultValue.slice(0, 500) : undefined,
      placeholder: typeof f.placeholder === 'string' ? f.placeholder.slice(0, 200) : undefined,
      helpText: typeof f.helpText === 'string' ? f.helpText.slice(0, 300) : undefined,
      options: Array.isArray(f.options)
        ? f.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).map((o) => o.trim().slice(0, 100))
        : undefined,
      validation: f.validation && typeof f.validation === 'object' ? {
        minLength: typeof f.validation.minLength === 'number' ? f.validation.minLength : undefined,
        maxLength: typeof f.validation.maxLength === 'number' ? f.validation.maxLength : undefined,
        min: typeof f.validation.min === 'number' ? f.validation.min : undefined,
        max: typeof f.validation.max === 'number' ? f.validation.max : undefined,
        pattern: typeof f.validation.pattern === 'string' ? f.validation.pattern.slice(0, 200) : undefined,
        patternMessage: typeof f.validation.patternMessage === 'string' ? f.validation.patternMessage.slice(0, 200) : undefined,
      } : undefined,
      visibilityCondition:
        f.visibilityCondition &&
        typeof f.visibilityCondition === 'object' &&
        typeof f.visibilityCondition.dependsOnKey === 'string' &&
        f.visibilityCondition.dependsOnKey.trim()
          ? {
              dependsOnKey: f.visibilityCondition.dependsOnKey.trim(),
              operator: ['equals', 'not_equals', 'contains', 'not_empty'].includes(
                String(f.visibilityCondition.operator),
              )
                ? f.visibilityCondition.operator
                : 'equals',
              value:
                typeof f.visibilityCondition.value === 'string'
                  ? f.visibilityCondition.value.slice(0, 200)
                  : undefined,
            }
          : undefined,
    });
  }

  return cleaned.sort((a, b) => a.order - b.order);
}

export function createTemplateId(): string {
  return 'TPL_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function createGeneratedLetterId(): string {
  return 'LET_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(3).toString('hex').toUpperCase();
}
