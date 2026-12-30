import type { StaffEntry } from '../types';
import {
  formatCalendarDate,
  parseIsoCalendarDate,
} from './baghdadTime';
import { copyToClipboard } from './letterParser';
import {
  proofreadFreeTextField,
  proofreadGeneratedLetter,
} from './arabicProofreader';
import { runCentralVerificationGate } from './verificationGate';

export const LEAVE_TYPES = ['براتب تام', 'بدون راتب'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_DURATION_MIN = 1;
export const LEAVE_DURATION_MAX = 100;
export const LEAVE_DURATION_OPTIONS: number[] = Array.from(
  { length: LEAVE_DURATION_MAX },
  (_, idx) => idx + 1,
);

export const LEAVE_BALANCE_MAX = 180;
export const LEAVE_BALANCE_NONE = 'لا يوجد';
export const LEAVE_BALANCE_OPTIONS: string[] = [
  LEAVE_BALANCE_NONE,
  ...Array.from({ length: LEAVE_BALANCE_MAX }, (_, idx) => String(idx + 1)),
];

/**
 * Affiliation / appointment options derived from existing app knowledge base
 * records, plus the explicitly requested "ساعات" option.
 */
export const AFFILIATION_TYPE_OPTIONS: readonly string[] = [
  'ملاك دائم',
  'عقد',
  'عقد تشغيلي',
  'قطعة',
  'ساعات',
  'تطوع',
  'تنسيب',
  'إعارة',
  'تكليف',
];

export function normalizeAffiliationType(value: string): string {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (trimmed === 'ملاك') return 'ملاك دائم';
  return trimmed;
}

/**
 * Job title options drawn from existing app records and department roles.
 */
export const JOB_TITLE_OPTIONS: readonly string[] = [
  'منتسب',
  'مسؤول شعبة',
  'مسؤول وحدة',
  'معاون مسؤول',
  'مدير فرع',
  'معلم قرآن',
  'معلمة قرآن',
  'قارئ قرآن',
  'مرشد ديني',
  'إداري',
  'كاتب',
  'سكرتير',
  'محاسب',
  'مهندس',
  'مبرمج',
  'فني',
  'مصور',
  'مصمم',
  'محرر',
  'مقدم برامج',
  'سائق',
  'مراسل',
  'حارس أمني',
  'خدمات',
  'مستشار',
];

export interface LeaveTableData {
  employeeId: string;
  jobTitle: string;
  affiliationType: string;
  regularBalance: string;
  unpaidBalance: string;
  sickBalance: string;
}

export interface LeaveLetterInput {
  selectedStaff: StaffEntry | null;
  leaveType: LeaveType;
  durationRaw: string;
  startDateIso: string;
  reason: string;
}

export interface LeaveDurationValidation {
  valid: boolean;
  days: number | null;
  error?: string;
}

export const LEAVE_TABLE_HEADERS = [
  'الرقم الوظيفي',
  'العنوان الوظيفي',
  'نوع الانتساب',
  'مقدار رصيد الإجازات الاعتيادية',
  'مقدار رصيد الإجازات بدون راتب',
  'مقدار رصيد الإجازات المرضية',
] as const;

export function normalizeDigitsToWestern(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

/**
 * Validates leave duration as a strict integer between 1 and 100 inclusive.
 */
export function parseLeaveDurationDays(raw: string): LeaveDurationValidation {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      days: null,
      error: 'أدخل مدة الإجازة أو اخترها من القائمة (من 1 إلى 100 يوم).',
    };
  }

  const western = normalizeDigitsToWestern(trimmed);
  if (!/^-?\d+$/.test(western)) {
    return {
      valid: false,
      days: null,
      error: 'مدة الإجازة يجب أن تكون عدداً صحيحاً بين 1 و100.',
    };
  }

  const num = Number.parseInt(western, 10);
  if (!Number.isInteger(num) || num < LEAVE_DURATION_MIN) {
    return {
      valid: false,
      days: null,
      error: 'مدة الإجازة يجب أن لا تقل عن يوم واحد (1).',
    };
  }
  if (num > LEAVE_DURATION_MAX) {
    return {
      valid: false,
      days: null,
      error: 'مدة الإجازة يجب أن لا تزيد على 100 يوم.',
    };
  }

  return { valid: true, days: num };
}

/**
 * Grammatically sound Arabic phrasing for leave duration (1..100).
 */
export function formatLeaveDurationPhrase(days: number): string {
  if (days === 1) return 'لمدة يوم واحد';
  if (days === 2) return 'لمدة يومين';
  if (days >= 3 && days <= 10) return `لمدة (${days}) أيام`;
  if (days >= 11 && days <= 99) return `لمدة (${days}) يوماً`;
  return `لمدة (${days}) يوم`;
}

export function isRegularLeaveBalanceFilled(value: string): boolean {
  return String(value ?? '').trim().length > 0;
}

/**
 * Formats leave balance display value for dropdown labels and table output.
 * Empty input stays empty so required balance validation works properly.
 */
export function formatLeaveBalanceDisplay(value: string): string {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (trimmed === LEAVE_BALANCE_NONE) return LEAVE_BALANCE_NONE;
  const western = normalizeDigitsToWestern(trimmed);
  if (!/^\d+$/.test(western)) return trimmed;
  const num = Number.parseInt(western, 10);
  if (!Number.isInteger(num) || num < 1) return LEAVE_BALANCE_NONE;
  if (num === 1) return 'يوم واحد';
  if (num === 2) return 'يومان';
  if (num >= 3 && num <= 10) return `${num} أيام`;
  const mod100 = num % 100;
  if (mod100 >= 3 && mod100 <= 10) return `${num} يوماً`;
  if (mod100 === 0) return `${num} يوم`;
  return `${num} يوماً`;
}

export function formatLeaveDateDisplay(isoDate: string): string {
  const parsed = parseIsoCalendarDate(isoDate);
  if (!parsed) return '(…/…/…)';
  return formatCalendarDate(parsed.year, parsed.month, parsed.day);
}

function cleanReasonClause(rawReason: string): string {
  const cleaned = rawReason.trim().replace(/[.،؛]+$/, '').trim();
  if (!cleaned) return '(سبب الإجازة)';
  // Prevent duplicating "وذلك" when user already typed it
  return cleaned.replace(/^وذلك\s+/, '').trim();
}

/**
 * Builds the official leave letter body WITHOUT the employee ID,
 * running the central Arabic proofreader across the free-text reason and final letter.
 */
export function buildOfficialLeaveLetterReport(input: LeaveLetterInput): {
  text: string;
  warnings: string[];
} {
  const staffName = input.selectedStaff?.name?.trim() || '(اسم المنتسب)';
  const durationCheck = parseLeaveDurationDays(input.durationRaw);
  const durationPhrase =
    durationCheck.valid && durationCheck.days !== null
      ? formatLeaveDurationPhrase(durationCheck.days)
      : 'لمدة (…) أيام';
  const dateDisplay = formatLeaveDateDisplay(input.startDateIso);
  const rawReasonClause = cleanReasonClause(input.reason);
  const protectedTokens = [
    staffName,
    input.selectedStaff?.employeeId?.trim() || '',
    dateDisplay,
    durationPhrase,
  ].filter(Boolean);

  const reasonClause =
    rawReasonClause === '(سبب الإجازة)'
      ? rawReasonClause
      : proofreadFreeTextField(rawReasonClause, protectedTokens, true);

  const assembled = `يرجى التفضل بالموافقة والإيعاز إلى قسم الشؤون الإدارية الموقر لإصدار أمر إداري بمنح السيد (${staffName}) إجازة ${input.leaveType} ${durationPhrase}، اعتباراً من تاريخ (${dateDisplay})، وذلك ${reasonClause}، مع التقدير.`;
  const report = proofreadGeneratedLetter(assembled, protectedTokens, true);
  const gateCheck = runCentralVerificationGate({
    source: 'admin_leave',
    intent: 'write',
    text: report.text,
    selectedStaff: input.selectedStaff
      ? [
          {
            name: input.selectedStaff.name,
            employeeId: input.selectedStaff.employeeId,
            needsReview: input.selectedStaff.needsReview,
          },
        ]
      : undefined,
    expectedFacts:
      dateDisplay !== '(…/…/…)' ? { dates: [dateDisplay] } : undefined,
    protectedTokens,
  });

  const combinedWarnings = Array.from(
    new Set([...report.warnings, ...gateCheck.warnings, ...gateCheck.issues]),
  );

  return {
    text: gateCheck.finalText || report.text,
    warnings: combinedWarnings,
  };
}

export function buildOfficialLeaveLetter(input: LeaveLetterInput): string {
  return buildOfficialLeaveLetterReport(input).text;
}

export function buildLeaveTableValues(table: LeaveTableData): string[] {
  return [
    table.employeeId.trim() || '—',
    table.jobTitle.trim() || '—',
    normalizeAffiliationType(table.affiliationType) || '—',
    formatLeaveBalanceDisplay(table.regularBalance),
    formatLeaveBalanceDisplay(table.unpaidBalance),
    formatLeaveBalanceDisplay(table.sickBalance),
  ];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates both rich RTL HTML (with bordered official table) and plain text
 * representation for seamless pasting into Word, Google Docs, or text apps.
 */
export function buildLeaveCopyPayload(
  bodyText: string,
  table: LeaveTableData,
): { html: string; plainText: string } {
  const cleanBody = bodyText.trim();
  const rowValues = buildLeaveTableValues(table);

  const headerCellsHtml = LEAVE_TABLE_HEADERS.map(
    (h) =>
      `<th style="border:1px solid;padding:6px 8px;text-align:center;font-weight:bold;">${escapeHtml(h)}</th>`,
  ).join('');

  const bodyCellsHtml = rowValues
    .map(
      (v) =>
        `<td style="border:1px solid;padding:6px 8px;text-align:center;">${escapeHtml(v)}</td>`,
    )
    .join('');

  const html = `<div dir="rtl" style="direction:rtl;text-align:right;">
<p style="margin:0 0 12pt 0;">${escapeHtml(cleanBody).replace(/\n/g, '<br/>')}</p>
<table dir="rtl" border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse;direction:rtl;text-align:center;">
<thead><tr>${headerCellsHtml}</tr></thead>
<tbody><tr>${bodyCellsHtml}</tr></tbody>
</table>
</div>`;

  const plainHeader = LEAVE_TABLE_HEADERS.join('\t');
  const plainRow = rowValues.join('\t');
  const plainText = `${cleanBody}\n\n${plainHeader}\n${plainRow}`;

  return { html, plainText };
}

/**
 * Copies the complete letter together with the formatted RTL HTML table.
 * Falls back cleanly to plain text copy if ClipboardItem is unavailable.
 */
export async function copyLeaveLetterWithTable(
  bodyText: string,
  table: LeaveTableData,
): Promise<boolean> {
  const { html, plainText } = buildLeaveCopyPayload(bodyText, table);

  if (
    typeof ClipboardItem !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    window.isSecureContext
  ) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      // Fall through to plain text clipboard fallback
    }
  }

  return copyToClipboard(plainText);
}
