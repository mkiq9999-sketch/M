import type { ProcessingMode, QuickActionId } from '../types';
import { PROCESSING_MODE_STORAGE_KEY } from './theme';

export const QUICK_ACTIONS: Array<{
  id: QuickActionId;
  label: string;
  description: string;
}> = [
  { id: 'analyze', label: 'فهم وتحليل', description: 'تحليل المستندات والإجابة عن الأسئلة عليها' },
  { id: 'proofread', label: 'تصحيح فقط', description: 'تدقيق لغوي للنص الموجود دون إعادة كتابة' },
  { id: 'extract', label: 'استخراج معلومات', description: 'استخراج الأسماء والأرقام والتواريخ من المستندات' },
  { id: 'refine', label: 'تحسين الصياغة', description: 'إعادة صياغة النص بأسلوب رسمي' },
  { id: 'types', label: 'أنواع الكتب', description: 'اختيار نوع الكتاب من قائمة الأنواع' },
];

export function loadProcessingMode(): ProcessingMode {
  try {
    const saved = window.localStorage.getItem(PROCESSING_MODE_STORAGE_KEY);
    if (saved === 'manual' || saved === 'auto') return saved;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function saveProcessingMode(mode: ProcessingMode): void {
  try {
    window.localStorage.setItem(PROCESSING_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function buildManualPrompt(text: string, action?: QuickActionId): string {
  const actionGuide: Record<QuickActionId, string> = {
    analyze: 'حلّل النص التالي بدقة وأجب عن الأسئلة المطروحة عليه دون إضافة حقائق غير مذكورة.',
    proofread:
      'صحّح النص التالي إملائياً ونحوياً وترقيمياً فقط مع الحفاظ الكامل على المعنى الأصلي وعدم إعادة صياغة الجمل السليمة.',
    extract:
      'استخرج الأسماء الكاملة والأرقام والتواريخ والجهات والمبالغ المذكورة في النص التالي بصيغة منظمة دون تخمين.',
    refine:
      'حسّن صياغة النص التالي بأسلوب إداري رسمي رصين مع الحفاظ الكامل على جميع الأسماء والتواريخ والأرقام والمعلومات.',
    types:
      'أعدّ كتاباً إدارياً رسمياً كاملاً ومرتباً بالاعتماد على المعطيات الواردة في الطلب دون إضافة أي معلومة غير مذكورة.',
  };

  const instruction = action
    ? actionGuide[action]
    : 'نفّذ الطلب التالي: إن كان نصاً جاهزاً بدون أمر محدد فصحّحه إملائياً ونحوياً وترقيمياً، وإن كان طلب كتاب إداري فأعدّ المتن الرسمي كاملاً.';

  return [
    instruction,
    '',
    'أخرج النتيجة حصراً بالصيغة التالية:',
    '[المختصر]:',
    '(خلاصة قصيرة من سطر واحد)',
    '',
    '[المتن]:',
    '(النص النهائي جاهزاً للنسخ فقط دون شروح أو مقدمات)',
    '',
    'النص / الطلب:',
    text.trim(),
  ].join('\n');
}

export function parseManualPastedResponse(raw: string): {
  body: string;
  summary: string;
} {
  const trimmed = raw.trim();
  const summaryMatch = trimmed.match(/\[المختصر\]\s*:\s*([\s\S]*?)(?=\[المتن\]\s*:|$)/i);
  const bodyMatch = trimmed.match(/\[المتن\]\s*:\s*([\s\S]*)$/i);

  if (summaryMatch && bodyMatch) {
    return {
      summary: summaryMatch[1].trim(),
      body: bodyMatch[1].trim(),
    };
  }
  if (bodyMatch) {
    return {
      summary: '',
      body: bodyMatch[1].trim(),
    };
  }
  return {
    summary: '',
    body: trimmed,
  };
}
