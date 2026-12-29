import {
  APPROVED_DEPUTY_LABEL,
  APPROVED_MUTAWALLI_AND_DEPUTY_LABEL,
  APPROVED_MUTAWALLI_AND_SECRETARY_LABEL,
  APPROVED_MUTAWALLI_LABEL,
  APPROVED_SECRETARY_LABEL,
} from './officialMarginConstants';
import {
  proofreadFreeTextField,
  proofreadGeneratedLetter,
} from './arabicProofreader';
import { runCentralVerificationGate } from './verificationGate';

export {
  APPROVED_DEPUTY_LABEL,
  APPROVED_MUTAWALLI_AND_DEPUTY_LABEL,
  APPROVED_MUTAWALLI_AND_SECRETARY_LABEL,
  APPROVED_MUTAWALLI_LABEL,
  APPROVED_SECRETARY_LABEL,
};

export const MARGIN_OWNER_OPTIONS = [
  'المتولي الشرعي',
  'الأمين العام',
  'النائب',
  'المتولي والأمين',
  'المتولي والنائب',
  'أخرى',
] as const;

export type MarginOwnerOption = (typeof MARGIN_OWNER_OPTIONS)[number];
export type MarginOwnerValue = '' | MarginOwnerOption;

export type SingleRoleOption = 'المتولي الشرعي' | 'الأمين العام' | 'النائب';
export type StandardMarginOwnerOption = Exclude<MarginOwnerOption, 'أخرى'>;

export const ROLE_HONORIFICS: Record<SingleRoleOption, string> = {
  'المتولي الشرعي': 'دام عزه',
  'الأمين العام': 'دامت بركاته',
  النائب: 'دام توفيقه',
};

export const APPROVED_MARGIN_OWNER_PRESETS: Record<StandardMarginOwnerOption, string> = {
  'المتولي الشرعي': APPROVED_MUTAWALLI_LABEL,
  'الأمين العام': APPROVED_SECRETARY_LABEL,
  النائب: APPROVED_DEPUTY_LABEL,
  'المتولي والأمين': APPROVED_MUTAWALLI_AND_SECRETARY_LABEL,
  'المتولي والنائب': APPROVED_MUTAWALLI_AND_DEPUTY_LABEL,
};

export const APPROVED_MARGIN_OWNER_LIST: ReadonlyArray<{
  owner: StandardMarginOwnerOption;
  display: string;
}> = [
  { owner: 'المتولي الشرعي', display: APPROVED_MUTAWALLI_LABEL },
  { owner: 'الأمين العام', display: APPROVED_SECRETARY_LABEL },
  { owner: 'النائب', display: APPROVED_DEPUTY_LABEL },
  { owner: 'المتولي والأمين', display: APPROVED_MUTAWALLI_AND_SECRETARY_LABEL },
  { owner: 'المتولي والنائب', display: APPROVED_MUTAWALLI_AND_DEPUTY_LABEL },
];

export type OutgoingExtractionMethod =
  | 'pdf_text'
  | 'pdf_ocr'
  | 'image_ocr'
  | 'docx_text'
  | 'mixed';

export interface ExtractedPageText {
  pageNumber: number;
  text: string;
  method: 'text' | 'ocr';
  ocrConfidence?: number;
}

export interface OutgoingFieldEvidence {
  pageNumber: number | null;
  sourceSnippet: string;
  confidence: 'high' | 'medium' | 'low' | 'missing';
  note?: string;
}

export interface OutgoingAnalysisResult {
  fileName: string;
  extractionMethod: OutgoingExtractionMethod;
  pageCount: number;
  bookNumber: string;
  bookDate: string;
  marginOwner: MarginOwnerValue;
  marginOwnerCustom: string;
  marginOwnerFullName: string;
  marginOwnerHonorific: string;
  marginOwnerDisplay: string;
  marginOwnerMutawalliName: string;
  marginOwnerDeputyName: string;
  marginSubject: string;
  evidence: {
    bookNumber: OutgoingFieldEvidence;
    bookDate: OutgoingFieldEvidence;
    marginOwner: OutgoingFieldEvidence;
    marginOwnerDisplay: OutgoingFieldEvidence;
    marginSubject: OutgoingFieldEvidence;
  };
  warnings: string[];
  needsReviewFields: Array<
    | 'bookNumber'
    | 'bookDate'
    | 'marginOwner'
    | 'marginOwnerDisplay'
    | 'marginSubject'
  >;
  rawText: string;
  pages: ExtractedPageText[];
  analysisDurationMs: number;
  localOnly: true;
  usedAi: false;
}

export interface OutgoingLetterInput {
  bookNumber: string;
  bookDate: string;
  marginOwner: MarginOwnerValue;
  marginOwnerDisplay: string;
  marginSubject: string;
  additionalNotes: string;
}

export interface OutgoingLetterBuildResult {
  valid: boolean;
  missingFields: string[];
  letterText: string;
  warnings: string[];
}

/**
 * Curated style-pattern metadata referencing previous outgoing actions in the
 * app's knowledge base. Strictly for phrasing patterns — never copied as data.
 */
export const OUTGOING_STYLE_REFERENCE_NUMBERS = [
  '1053',
  '1054',
  '1058',
  '1067',
  '1270',
  '1271',
  '1423',
] as const;

export const OUTGOING_STYLE_PATTERNS = [
  'نرفق لكم كتابنا ذي العدد (...) في (...)، والمتضمن هامش السيد (...) (...)، بخصوص (...)، للتفضل بالاطلاع واتخاذ ما يلزم.',
  'التمييز الدقيق بين الجهة المرسلة والجهة المخاطَبة وصاحب الهامش/التأشيرة الفعلية.',
  'استخراج الاسم الكامل وعبارة التعظيم كما وردت في الكتاب المرفق دون تخمين أو قيم ثابتة.',
] as const;

const ARABIC_INDIC_MAP = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_INDIC_MAP = '۰۱۲۳۴۵۶۷۸۹';

function normalizeDigitsForMatch(value: string): string {
  return String(value || '')
    .replace(/[٠-٩]/g, (ch) => String(ARABIC_INDIC_MAP.indexOf(ch)))
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_INDIC_MAP.indexOf(ch)));
}

function normalizeArabicForMatch(value: string): string {
  return normalizeDigitsForMatch(value)
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[«»""„‟''`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanLine(line: string): string {
  return line
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPlaceholderToken(token: string): boolean {
  const t = token.trim();
  return !t || /^[.…\-_/\\()\s]+$/.test(t);
}

interface IndexedLine {
  pageNumber: number;
  lineIndex: number;
  raw: string;
  norm: string;
  isHeaderZone: boolean;
  isFooterZone: boolean;
}

function buildIndexedLines(pages: ExtractedPageText[]): IndexedLine[] {
  const result: IndexedLine[] = [];
  for (const page of pages) {
    const lines = String(page.text || '')
      .split(/\r?\n/)
      .map(cleanLine)
      .filter((l) => l.length > 0);
    const total = lines.length;
    lines.forEach((raw, idx) => {
      result.push({
        pageNumber: page.pageNumber,
        lineIndex: idx,
        raw,
        norm: normalizeArabicForMatch(raw),
        isHeaderZone: page.pageNumber === 1 && idx < 12,
        isFooterZone: total > 6 && idx >= total - 5,
      });
    });
  }
  return result;
}

function extractBookNumber(lines: IndexedLine[]): {
  value: string;
  evidence: OutgoingFieldEvidence;
} {
  const candidates: Array<{
    value: string;
    score: number;
    line: IndexedLine;
  }> = [];

  const headerPatterns: Array<{ regex: RegExp; baseScore: number }> = [
    // Explicit header: العدد: 1234 or العدد / 1234/أ
    {
      regex: /(?:^|[\s،,.;(])العدد\s*[:/：\-ـ]?\s*\(?([0-9٠-٩۰-۹]{1,8}(?:[\/\-][0-9٠-٩۰-۹\u0621-\u064A]{1,4}){0,2})\)?/u,
      baseScore: 100,
    },
    // Explicit label: رقم الكتاب: 1234
    {
      regex: /رقم\s+الكتاب\s*[:/：\-ـ]?\s*\(?([0-9٠-٩۰-۹]{1,8}(?:[\/\-][0-9٠-٩۰-۹\u0621-\u064A]{1,4}){0,2})\)?/u,
      baseScore: 95,
    },
    // Self-reference: كتابنا ذي العدد (1234) or صادرنا 1234
    {
      regex: /(?:كتابنا\s+(?:ذي\s+)?العدد|صادرنا)\s*[:/：\-ـ]?\s*\(?([0-9٠-٩۰-۹]{1,8}(?:[\/\-][0-9٠-٩۰-۹\u0621-\u064A]{1,4}){0,2})\)?/u,
      baseScore: 90,
    },
    // Generic "ذي العدد (1234)" (lower priority because it may reference an incoming letter)
    {
      regex: /ذي\s+العدد\s*[:/：\-ـ]?\s*\(?([0-9٠-٩۰-۹]{1,8}(?:[\/\-][0-9٠-٩۰-۹\u0621-\u064A]{1,4}){0,2})\)?/u,
      baseScore: 55,
    },
  ];

  for (const line of lines) {
    // Deprioritize explicit incoming references like "إشارة إلى كتابكم ذي العدد ..."
    const isIncomingRef = /(?:اشاره\s+الي\s+كتابكم|كتابكم\s+ذي\s+العدد|الامر\s+الاداري\s+ذي\s+العدد|عقد\s+الاستئجار\s+ذي\s+العدد)/u.test(
      line.norm,
    );

    for (const { regex, baseScore } of headerPatterns) {
      const m = line.raw.match(regex);
      if (!m || !m[1]) continue;
      const candidate = m[1].trim();
      if (isPlaceholderToken(candidate)) continue;

      let score = baseScore;
      if (line.isHeaderZone) score += 20;
      if (isIncomingRef && baseScore < 90) score -= 50;
      if (isIncomingRef && /كتابكم/u.test(line.norm)) score -= 45;
      if (normalizeDigitsForMatch(candidate).replace(/[^\d]/g, '').length === 4 && line.isHeaderZone) {
        score += 5;
      }

      if (score >= 40) {
        candidates.push({ value: candidate, score, line });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best) {
    return {
      value: '',
      evidence: {
        pageNumber: null,
        sourceSnippet: '',
        confidence: 'missing',
        note: 'لم يُعثر على رقم كتاب واضح داخل المستند؛ يرجى إدخاله يدوياً.',
      },
    };
  }

  // If two distinct high-confidence numbers conflict in the header, flag as medium
  const conflicting = candidates.find(
    (c) =>
      c.score >= best.score - 10 &&
      normalizeDigitsForMatch(c.value) !== normalizeDigitsForMatch(best.value),
  );

  return {
    value: best.value,
    evidence: {
      pageNumber: best.line.pageNumber,
      sourceSnippet: best.line.raw.slice(0, 140),
      confidence: conflicting ? 'medium' : best.score >= 95 ? 'high' : 'medium',
      note: conflicting
        ? `تم رصد أكثر من رقم محتمل (${best.value} / ${conflicting.value})؛ يرجى التحقق.`
        : undefined,
    },
  };
}

function extractBookDate(lines: IndexedLine[]): {
  value: string;
  evidence: OutgoingFieldEvidence;
} {
  const dateCore =
    '([0-9٠-٩۰-۹]{1,4}[\\/\\-.][0-9٠-٩۰-۹]{1,2}(?:[\\/\\-.][0-9٠-٩۰-۹]{2,4})?)';
  const labeledPatterns: Array<{ regex: RegExp; baseScore: number }> = [
    {
      regex: new RegExp(`(?:التاريخ|تاريخ\\s+الكتاب|تاريخه)\\s*[:/：\\-ـ]?\\s*\\(?${dateCore}\\)?`, 'u'),
      baseScore: 105,
    },
    {
      regex: new RegExp(`كتابنا\\s+(?:ذي\\s+)?العدد\\s*\\(?[0-9٠-٩۰-۹/\\-]+\\)?\\s*في\\s*\\(?${dateCore}\\)?`, 'u'),
      baseScore: 95,
    },
    {
      regex: new RegExp(`في\\s*\\(?${dateCore}\\)?`, 'u'),
      baseScore: 70,
    },
    {
      regex: new RegExp(`بتاريخ\\s*\\(?${dateCore}\\)?`, 'u'),
      baseScore: 55,
    },
  ];

  const standaloneDateRegex = new RegExp(`^\\(?${dateCore}\\)?$`, 'u');
  const candidates: Array<{ value: string; score: number; line: IndexedLine }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isIncomingRef = /(?:اشاره\s+الي\s+كتابكم|كتابكم\s+ذي\s+العدد|الامر\s+الاداري|عقد\s+الاستئجار)/u.test(
      line.norm,
    );

    let matchedOnLine = false;
    for (const { regex, baseScore } of labeledPatterns) {
      const m = line.raw.match(regex);
      if (!m || !m[1]) continue;
      const rawDate = m[1].trim();
      if (!isPlausibleDateToken(rawDate)) continue;

      let score = baseScore;
      if (line.isHeaderZone) score += 20;
      if (isIncomingRef && baseScore < 95) score -= 50;
      if (hasFourDigitYear(rawDate)) score += 8;

      if (score >= 45) {
        candidates.push({ value: rawDate, score, line });
        matchedOnLine = true;
      }
    }

    // Standalone date in header zone (common right under "التاريخ:" in scanned Iraqi letters)
    if (!matchedOnLine && line.isHeaderZone) {
      const sm = line.raw.match(standaloneDateRegex);
      if (sm && sm[1] && isPlausibleDateToken(sm[1])) {
        const prevNorm = i > 0 ? lines[i - 1].norm : '';
        const nearLabel = /(?:التاريخ|العدد)/u.test(prevNorm);
        candidates.push({
          value: sm[1].trim(),
          score: nearLabel ? 100 : 75,
          line,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best) {
    return {
      value: '',
      evidence: {
        pageNumber: null,
        sourceSnippet: '',
        confidence: 'missing',
        note: 'لم يُعثر على تاريخ كتاب واضح داخل المستند؛ يرجى اختياره أو إدخاله يدوياً.',
      },
    };
  }

  return {
    value: best.value,
    evidence: {
      pageNumber: best.line.pageNumber,
      sourceSnippet: best.line.raw.slice(0, 140),
      confidence: best.score >= 95 ? 'high' : 'medium',
    },
  };
}

function hasFourDigitYear(rawDate: string): boolean {
  const western = normalizeDigitsForMatch(rawDate);
  return /(?:19|20)\d{2}/.test(western);
}

function isPlausibleDateToken(rawDate: string): boolean {
  const western = normalizeDigitsForMatch(rawDate);
  const parts = western.split(/[\/\-.]/).map((p) => Number.parseInt(p, 10));
  if (parts.length < 2 || parts.length > 3) return false;
  if (parts.some((n) => !Number.isFinite(n))) return false;
  if (parts.length === 2) {
    // e.g. 17/9 or 9/17
    const [a, b] = parts;
    return (a >= 1 && a <= 31 && b >= 1 && b <= 12) || (a >= 1 && a <= 12 && b >= 1 && b <= 31);
  }
  const [a, b, c] = parts;
  if (a >= 1900 && a <= 2100) {
    return b >= 1 && b <= 12 && c >= 1 && c <= 31;
  }
  if (c >= 1900 && c <= 2100) {
    return a >= 1 && a <= 31 && b >= 1 && b <= 12;
  }
  if (c >= 20 && c <= 40) {
    return a >= 1 && a <= 31 && b >= 1 && b <= 12;
  }
  return false;
}

const MARGIN_SIGNAL_REGEX =
  /(?:هامش|بهامش|تاشير|تاشيره|توجيه|حصلت\s+الموافقه|يوافق|(?:^|[\s،,.;:\-—])موافق(?=$|[\s،,.;:\-—])|لا\s+مانع|اوافق|يرجي\s+اتخاذ\s+اللازم|للعمل\s+بموجبه|للايعاز|لاجراء\s+اللازم|اللازم\s+رجاء|حسب\s+التوجيه|حسب\s+الهامش|نوافق|يعتمد|مصادق)/u;

const NON_MARGIN_ADDRESSEE_REGEX =
  /^(?:الي\s*[/／:-]|تحيه\s+طيبه|السلام\s+عليكم|نسخه\s+منه\s+الي|م\s*[/／:-]|الموضوع\s*[:/：])/u;

/**
 * Carefully detects the ACTUAL margin/endorsement owner while distinguishing
 * addressee ("إلى / سماحة المتولي الشرعي"), CC ("نسخة منه إلى"), and sender signatures.
 * Maps strictly to the 6 approved options:
 * المتولي الشرعي | الأمين العام | النائب | المتولي والأمين | المتولي والنائب | أخرى
 */
function extractMarginOwner(lines: IndexedLine[]): {
  owner: MarginOwnerValue;
  custom: string;
  evidence: OutgoingFieldEvidence;
  marginLine: IndexedLine | null;
  mutawalliLine: IndexedLine | null;
  secretaryLine: IndexedLine | null;
  deputyLine: IndexedLine | null;
} {
  interface OwnerCandidate {
    owner: MarginOwnerOption;
    custom: string;
    score: number;
    line: IndexedLine;
    snippet: string;
  }

  const candidates: OwnerCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 && lines[i - 1].pageNumber === line.pageNumber ? lines[i - 1] : null;
    const next = i + 1 < lines.length && lines[i + 1].pageNumber === line.pageNumber ? lines[i + 1] : null;

    const isAddresseeOrCc = NON_MARGIN_ADDRESSEE_REGEX.test(line.norm);
    const hasExplicitMarginWord = /(?:هامش|بهامش|تاشير|تاشيره)/u.test(line.norm);
    const hasDirectiveWord = MARGIN_SIGNAL_REGEX.test(line.norm);

    if (isAddresseeOrCc && !hasExplicitMarginWord) {
      continue;
    }

    const windowNorm = [
      prev && !NON_MARGIN_ADDRESSEE_REGEX.test(prev.norm) ? prev.norm : '',
      line.norm,
      next && !NON_MARGIN_ADDRESSEE_REGEX.test(next.norm) ? next.norm : '',
    ]
      .filter(Boolean)
      .join(' | ');
    const hasWindowSignal = hasDirectiveWord || MARGIN_SIGNAL_REGEX.test(windowNorm);

    if (!hasWindowSignal) {
      continue;
    }

    const snippet = [prev?.raw, line.raw, next?.raw].filter(Boolean).join(' — ').slice(0, 200);
    // Tolerates common typo/OCR variant "المتزولي" in addition to "المتولي"
    const hasMutawalli = /المتز?[وؤ]?لي(?:\s+الشرعي)?/u.test(line.norm);
    const hasDeputy = /(?:نائب\s+الامين\s+العام|معاون\s+الامين\s+العام|(?:^|[\s/]|و)النائب(?=$|[\s،,.;:\-—]))/u.test(
      line.norm,
    );
    const normWithoutDeputy = line.norm.replace(/(?:نائب|معاون)\s+الامين\s+العام/gu, ' ');
    const hasSecretary = /(?:الامين\s+العام|امين\s+عام|و\s*الامين(?=$|[\s،,.;:\-—]))/u.test(
      normWithoutDeputy,
    );

    // Combined margin on the same line: المتولي والأمين
    if (hasMutawalli && hasSecretary && !hasDeputy) {
      let score = 85;
      if (hasExplicitMarginWord) score += 35;
      else if (hasDirectiveWord) score += 20;
      candidates.push({
        owner: 'المتولي والأمين',
        custom: '',
        score,
        line,
        snippet,
      });
      continue;
    }

    // Combined margin on the same line: المتولي والنائب
    if (hasMutawalli && hasDeputy) {
      let score = 85;
      if (hasExplicitMarginWord) score += 35;
      else if (hasDirectiveWord) score += 20;
      candidates.push({
        owner: 'المتولي والنائب',
        custom: '',
        score,
        line,
        snippet,
      });
      continue;
    }

    // Specific role first: نائب الأمين العام / النائب MUST come before الأمين العام!
    if (hasDeputy) {
      let score = 75;
      if (hasExplicitMarginWord) score += 35;
      else if (hasDirectiveWord) score += 20;
      if (/(?:هامش|تاشيره?)\s+(?:جناب\s+)?(?:السيد\s+)?(?:نائب|معاون|النائب)/u.test(line.norm)) {
        score += 20;
      }
      if (line.isHeaderZone && !hasExplicitMarginWord && !hasDirectiveWord) score -= 20;
      candidates.push({
        owner: 'النائب',
        custom: '',
        score,
        line,
        snippet: line.raw.slice(0, 180),
      });
      continue;
    }

    if (hasSecretary) {
      let score = 75;
      if (hasExplicitMarginWord) score += 35;
      else if (hasDirectiveWord) score += 20;
      if (/(?:هامش|تاشيره?)\s+(?:جناب\s+)?(?:السيد\s+)?الامين\s+العام/u.test(line.norm)) {
        score += 20;
      }
      if (line.isHeaderZone && !hasExplicitMarginWord && !hasDirectiveWord) score -= 20;
      candidates.push({
        owner: 'الأمين العام',
        custom: '',
        score,
        line,
        snippet,
      });
      continue;
    }

    if (hasMutawalli) {
      let score = 75;
      if (hasExplicitMarginWord) score += 35;
      else if (hasDirectiveWord) score += 20;
      if (/(?:هامش|تاشيره?)\s+(?:سماحه\s+)?المتز?[وؤ]?لي(?:\s+الشرعي)?/u.test(line.norm)) {
        score += 20;
      }
      if (line.isHeaderZone && !hasExplicitMarginWord && !hasDirectiveWord) score -= 20;
      candidates.push({
        owner: 'المتولي الشرعي',
        custom: '',
        score,
        line,
        snippet,
      });
      continue;
    }

    // Explicit "هامش (صاحب الهامش)" for another title/name
    const otherMarginMatch = line.raw.match(
      /(?:هامش|بهامش|تأشيرة)\s+(?:السيد\s+|سماحة\s+|جناب\s+السيد\s+|الأستاذ\s+|الدكتور\s+|الشيخ\s+)?([^،,.;\n]{3,60}?)(?:\s+بخصوص|\s+حول|\s+المتضمن|\s*\(|$)/u,
    );
    if (otherMarginMatch && otherMarginMatch[1]) {
      const candidateName = otherMarginMatch[1].trim();
      const candNorm = normalizeArabicForMatch(candidateName);
      if (
        candNorm &&
        !/^(?:ملاحظ|موافق|اعلاه|ادناه|السابق|الكتاب|رقم|العدد|صادر|المؤرخ|بتاريخ)/u.test(candNorm) &&
        candidateName.length >= 4
      ) {
        candidates.push({
          owner: 'أخرى',
          custom: candidateName,
          score: 65,
          line,
          snippet: line.raw.slice(0, 180),
        });
      }
    }
  }

  // Check dual combinations on the same line or across separate lines
  const bestMutawalli = candidates
    .filter((c) => c.owner === 'المتولي الشرعي' && c.score >= 70)
    .sort((a, b) => b.score - a.score)[0];
  const bestSecretary = candidates
    .filter((c) => c.owner === 'الأمين العام' && c.score >= 70)
    .sort((a, b) => b.score - a.score)[0];
  const bestDeputy = candidates
    .filter((c) => c.owner === 'النائب' && c.score >= 70)
    .sort((a, b) => b.score - a.score)[0];
  const bestDualSecSameLine = candidates
    .filter((c) => c.owner === 'المتولي والأمين' && c.score >= 75)
    .sort((a, b) => b.score - a.score)[0];
  const bestDualDepSameLine = candidates
    .filter((c) => c.owner === 'المتولي والنائب' && c.score >= 75)
    .sort((a, b) => b.score - a.score)[0];

  if (bestDualSecSameLine) {
    return {
      owner: 'المتولي والأمين',
      custom: '',
      marginLine: bestDualSecSameLine.line,
      mutawalliLine: bestDualSecSameLine.line,
      secretaryLine: bestDualSecSameLine.line,
      deputyLine: null,
      evidence: {
        pageNumber: bestDualSecSameLine.line.pageNumber,
        sourceSnippet: bestDualSecSameLine.snippet.slice(0, 180),
        confidence: bestDualSecSameLine.score >= 100 ? 'high' : 'medium',
      },
    };
  }

  if (bestDualDepSameLine) {
    return {
      owner: 'المتولي والنائب',
      custom: '',
      marginLine: bestDualDepSameLine.line,
      mutawalliLine: bestDualDepSameLine.line,
      secretaryLine: null,
      deputyLine: bestDualDepSameLine.line,
      evidence: {
        pageNumber: bestDualDepSameLine.line.pageNumber,
        sourceSnippet: bestDualDepSameLine.snippet.slice(0, 180),
        confidence: bestDualDepSameLine.score >= 100 ? 'high' : 'medium',
      },
    };
  }

  if (bestMutawalli && bestSecretary && !bestDeputy) {
    return {
      owner: 'المتولي والأمين',
      custom: '',
      marginLine: bestMutawalli.line,
      mutawalliLine: bestMutawalli.line,
      secretaryLine: bestSecretary.line,
      deputyLine: null,
      evidence: {
        pageNumber: bestMutawalli.line.pageNumber,
        sourceSnippet: `${bestMutawalli.line.raw} | ${bestSecretary.line.raw}`.slice(0, 200),
        confidence: 'high',
      },
    };
  }

  if (bestMutawalli && bestDeputy) {
    return {
      owner: 'المتولي والنائب',
      custom: '',
      marginLine: bestMutawalli.line,
      mutawalliLine: bestMutawalli.line,
      secretaryLine: null,
      deputyLine: bestDeputy.line,
      evidence: {
        pageNumber: bestMutawalli.line.pageNumber,
        sourceSnippet: `${bestMutawalli.line.raw} | ${bestDeputy.line.raw}`.slice(0, 200),
        confidence: 'high',
      },
    };
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aStd = a.owner !== 'أخرى' ? 1 : 0;
    const bStd = b.owner !== 'أخرى' ? 1 : 0;
    return bStd - aStd;
  });

  const best = candidates[0];
  if (!best || best.score < 65) {
    return {
      owner: '',
      custom: '',
      marginLine: null,
      mutawalliLine: null,
      secretaryLine: null,
      deputyLine: null,
      evidence: {
        pageNumber: null,
        sourceSnippet: '',
        confidence: 'missing',
        note: 'لم يُحدد صاحب الهامش بصورة واضحة؛ يرجى اختياره يدوياً من القائمة.',
      },
    };
  }

  // Flag ambiguity if two DIFFERENT standard roles conflict closely (e.g. الأمين العام vs النائب)
  const ambiguous = candidates.find(
    (c) =>
      c.owner !== best.owner &&
      c.owner !== 'أخرى' &&
      best.owner !== 'أخرى' &&
      Math.abs(c.score - best.score) <= 10 &&
      c.score >= 70,
  );
  if (ambiguous) {
    return {
      owner: '',
      custom: '',
      marginLine: null,
      mutawalliLine: null,
      secretaryLine: null,
      deputyLine: null,
      evidence: {
        pageNumber: best.line.pageNumber,
        sourceSnippet: `${best.line.raw} | ${ambiguous.line.raw}`.slice(0, 200),
        confidence: 'low',
        note: `تعددت الإشارات المحتملة بين (${best.owner}) و(${ambiguous.owner})؛ يرجى اختيار صاحب الهامش الفعلي يدوياً.`,
      },
    };
  }

  return {
    owner: best.owner,
    custom: best.custom,
    marginLine: best.line,
    mutawalliLine: best.owner === 'المتولي الشرعي' ? best.line : null,
    secretaryLine: best.owner === 'الأمين العام' ? best.line : null,
    deputyLine: best.owner === 'النائب' ? best.line : null,
    evidence: {
      pageNumber: best.line.pageNumber,
      sourceSnippet: best.snippet.slice(0, 180),
      confidence: best.score >= 100 ? 'high' : 'medium',
    },
  };
}

const HONORIFIC_EXTRACT_REGEX =
  /\(?\s*((?:أدام|ادام)\s+الله\s+(?:توفيقه|توفيقاته|بركاته|عزه|بقاءه|ظله|تأييده)|دامت\s+(?:بركاته|توفيقاته|إفاضاته|افاضاته|معاليه|فضائله|مساعيه)|دام\s+(?:توفيقه|عزه|ظله|فضله|بقاءه|تأييده|عطاؤه)|أطال\s+الله\s+(?:بقاءه|عمره|في\s+عمره)|حفظه\s+الله(?:\s+تعالى)?|رعاه\s+الله|سدد\s+الله\s+خطاه|أيده\s+الله|وفقه\s+الله)\s*\)?/u;

const ROLE_ONLY_REGEX =
  /^(?:المتولي\s+الشرعي|الامين\s+العام|نائب\s+الامين\s+العام|معاون\s+الامين\s+العام|رئيس\s+القسم|مدير\s+القسم|المدير\s+العام|الامانه\s+العامه|شعبه|قسم|اداره|وحده|اللجنه|لجنه)/u;

const LEADING_NAME_TITLES_REGEX =
  /^(?:هامش|بهامش|تأشيرة|تأشيره|توجيه|موافقة|موافقه|توقيع|الاسم|سماحة|سماحه|جناب|حضرة|حضره|فضيلة|فضيله|معالي|المتولي\s+الشرعي|نائب\s+الأمين\s+العام|نائب\s+الامين\s+العام|معاون\s+الأمين\s+العام|معاون\s+الامين\s+العام|الأمين\s+العام|الامين\s+العام|النائب|الأستاذ|الاستاذ|الدكتور|الشيخ|المهندس|الحاج|الأخ|الاخ|السيد|سيد|المحترم|الموقر|المكرم|[:/：\-ـ()«»\s])+/u;

const TRAILING_NAME_NOISE_REGEX =
  /(?:\s+(?:المحترم|الموقر|المكرم|الأمين\s+العام|الامين\s+العام|نائب\s+الأمين\s+العام|نائب\s+الامين\s+العام|معاون\s+الأمين\s+العام|المتولي\s+الشرعي|رئيس\s+القسم|مدير\s+القسم|بخصوص|حول|المتضمن|موافق|لا\s+مانع|للايعاز|للإيعاز|لإجراء|لاجراء|يرجى|نرجو|بتاريخ|في|العدد|[:/：\-ـ،,.;()]))+.*$/u;

function extractExactHonorific(text: string): string {
  const m = String(text || '').match(HONORIFIC_EXTRACT_REGEX);
  if (!m || !m[1]) return '';
  return m[1].replace(/\s+/g, ' ').trim();
}

function stripRedundantHonorificPrefix(name: string): string {
  return String(name || '')
    .replace(/^(?:سماحة\s+|جناب\s+|حضرة\s+|السيد\s+)+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCandidateFullName(raw: string): string {
  // Remove any embedded honorific phrase first so it never pollutes the full name
  const withoutHonorific = String(raw || '').replace(HONORIFIC_EXTRACT_REGEX, ' ');
  const cleaned = withoutHonorific
    .replace(LEADING_NAME_TITLES_REGEX, '')
    .replace(TRAILING_NAME_NOISE_REGEX, '')
    .replace(/[()«»""'،,.;:\/\-ـ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 5) return '';
  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  // Require at least 2 words for a real full name (never accept a single token or pure title)
  if (words.length < 2 || words.length > 7) return '';
  const norm = normalizeArabicForMatch(cleaned);
  if (ROLE_ONLY_REGEX.test(norm)) return '';
  if (/(?:موافق|اللازم|تاريخ|العدد|كتابنا|كتابكم|نسخه|بخصوص|الموضوع|تحيه|السلام|اطلاع|اجراء|عمل)/u.test(norm)) {
    return '';
  }
  return words.join(' ');
}

/**
 * Extracts the ACTUAL margin owner's FULL NAME and exact HONORIFIC phrase as written
 * in the original letter header/margin, strictly distinguishing them from addressee,
 * CC lines, and sender signature lines. Never invents a name or default honorific.
 */
function extractMarginOwnerDetails(
  lines: IndexedLine[],
  marginLine: IndexedLine | null,
): {
  fullName: string;
  fullNameEvidence: OutgoingFieldEvidence;
  honorific: string;
  honorificEvidence: OutgoingFieldEvidence;
} {
  interface NameCandidate {
    fullName: string;
    honorific: string;
    score: number;
    line: IndexedLine;
    snippet: string;
  }

  const candidates: NameCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const prev = i > 0 && lines[i - 1].pageNumber === line.pageNumber ? lines[i - 1] : null;
    const next =
      i + 1 < lines.length && lines[i + 1].pageNumber === line.pageNumber ? lines[i + 1] : null;

    const isAddresseeOrCc = NON_MARGIN_ADDRESSEE_REGEX.test(line.norm);
    const hasExplicitMargin = /(?:هامش|بهامش|تاشير|تاشيره)/u.test(line.norm);
    const hasHonorific = HONORIFIC_EXTRACT_REGEX.test(line.raw);
    const hasDirective = MARGIN_SIGNAL_REGEX.test(line.norm);
    const isNearDetectedMargin =
      marginLine !== null &&
      line.pageNumber === marginLine.pageNumber &&
      Math.abs(line.lineIndex - marginLine.lineIndex) <= 2;

    // Strictly skip addressee ("إلى / ..."), CC ("نسخة منه إلى"), and subject lines
    if (isAddresseeOrCc && !hasExplicitMargin) {
      continue;
    }

    // Must be either: near the detected margin/directive, explicitly labeled as margin,
    // or in the top header zone carrying a real honorific/directive (typical scanned Iraqi margin)
    const eligible =
      hasExplicitMargin ||
      isNearDetectedMargin ||
      (line.isHeaderZone && (hasHonorific || hasDirective));
    if (!eligible) continue;

    // Try extracting name after explicit margin/title cues on this line
    let rawNameSegment = line.raw;
    const explicitCue = line.raw.match(
      /(?:هامش|بهامش|تأشيرة|تأشيره|توجيه)\s+(?:سماحة\s+|جناب\s+|حضرة\s+)?(?:السيد\s+|الشيخ\s+|الأستاذ\s+|الدكتور\s+)?(.+)/u,
    );
    if (explicitCue && explicitCue[1]) {
      rawNameSegment = explicitCue[1];
    } else if (/(?:السيد|سماحة|جناب\s+السيد|الشيخ|الدكتور|الأستاذ)\s+/u.test(line.raw)) {
      const titleCue = line.raw.match(
        /(?:سماحة\s+|جناب\s+|حضرة\s+)?(?:السيد|الشيخ|الدكتور|الأستاذ|المهندس)\s+(.+)/u,
      );
      if (titleCue && titleCue[1]) {
        rawNameSegment = titleCue[1];
      }
    }

    // Reject lines in the body/footer that are clearly just a sender signature without margin signal
    if (line.isFooterZone && !hasExplicitMargin && !isNearDetectedMargin) {
      continue;
    }

    const candidateName = cleanCandidateFullName(rawNameSegment);
    if (!candidateName) continue;

    // Extract honorific verbatim ONLY from the SAME line or immediately attached adjacent line
    let honorific = extractExactHonorific(line.raw);
    if (!honorific && next && !NON_MARGIN_ADDRESSEE_REGEX.test(next.norm)) {
      const nextHon = extractExactHonorific(next.raw);
      // Only attach next line's honorific if the next line is short (like "(دام توفيقه)")
      if (nextHon && next.raw.length <= 36) {
        honorific = nextHon;
      }
    }

    let score = 55;
    if (hasExplicitMargin) score += 35;
    if (isNearDetectedMargin) score += 20;
    if (line.isHeaderZone) score += 18;
    if (hasHonorific) score += 15;
    if (hasDirective) score += 12;
    if (prev && NON_MARGIN_ADDRESSEE_REGEX.test(prev.norm) && !hasExplicitMargin && !hasDirective) {
      score -= 25;
    }

    const snippet = [line.raw, honorific && !line.raw.includes(honorific) ? next?.raw : '']
      .filter(Boolean)
      .join(' — ')
      .slice(0, 180);

    candidates.push({ fullName: candidateName, honorific, score, line, snippet });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // If no explicit full name found, check if there is at least a verbatim honorific attached to the detected margin line
  if (!best || best.score < 65) {
    const fallbackHon = marginLine ? extractExactHonorific(marginLine.raw) : '';
    return {
      fullName: '',
      fullNameEvidence: {
        pageNumber: marginLine?.pageNumber ?? null,
        sourceSnippet: marginLine ? marginLine.raw.slice(0, 160) : '',
        confidence: 'missing',
        note: marginLine
          ? 'تم رصد صفة صاحب الهامش دون ذكر الاسم الكامل بوضوح؛ يرجى كتابة الاسم الكامل يدوياً (ولم يُخمّن أي اسم).'
          : 'لم يُعثر على اسم كامل واضح لصاحب الهامش في أعلى الكتاب؛ يرجى إدخاله يدوياً.',
      },
      honorific: fallbackHon,
      honorificEvidence: fallbackHon
        ? {
            pageNumber: marginLine?.pageNumber ?? null,
            sourceSnippet: marginLine?.raw.slice(0, 160) ?? '',
            confidence: 'medium',
          }
        : {
            pageNumber: null,
            sourceSnippet: '',
            confidence: 'missing',
            note: 'لم ترد عبارة تعظيم واضحة في نص الهامش؛ يرجى إدخالها يدوياً كما وردت في الكتاب الأصلي.',
          },
    };
  }

  // Flag ambiguity if two different full names tie closely at high score
  const conflict = candidates.find(
    (c) =>
      normalizeArabicForMatch(c.fullName) !== normalizeArabicForMatch(best.fullName) &&
      Math.abs(c.score - best.score) <= 8 &&
      c.score >= 70,
  );
  if (conflict) {
    return {
      fullName: '',
      fullNameEvidence: {
        pageNumber: best.line.pageNumber,
        sourceSnippet: `${best.line.raw} | ${conflict.line.raw}`.slice(0, 200),
        confidence: 'low',
        note: `تعددت الأسماء المحتملة في منطقة الهامش (${best.fullName} / ${conflict.fullName})؛ يرجى إدخال اسم صاحب الهامش الفعلي يدوياً.`,
      },
      honorific: '',
      honorificEvidence: {
        pageNumber: null,
        sourceSnippet: '',
        confidence: 'missing',
        note: 'يرجى تحديد عبارة التعظيم يدوياً بعد التأكد من صاحب الهامش.',
      },
    };
  }

  return {
    fullName: best.fullName,
    fullNameEvidence: {
      pageNumber: best.line.pageNumber,
      sourceSnippet: best.snippet,
      confidence: best.score >= 95 ? 'high' : 'medium',
    },
    honorific: best.honorific,
    honorificEvidence: best.honorific
      ? {
          pageNumber: best.line.pageNumber,
          sourceSnippet: best.snippet,
          confidence: best.score >= 90 ? 'high' : 'medium',
        }
      : {
          pageNumber: best.line.pageNumber,
          sourceSnippet: best.line.raw.slice(0, 160),
          confidence: 'missing',
          note: 'لم تُرصد عبارة تعظيم مثبتة مع الاسم في الكتاب؛ يرجى إدخالها يدوياً كما وردت في الأصل.',
        },
  };
}

function cleanSubjectPhrase(raw: string): string {
  return raw
    .replace(/^(?:بخصوص|حول|في\s+شأن|المتعلقة\s+بـ|الخاص\s+بـ|م\s*[/／:-]\s*|الموضوع\s*[:/：]\s*)/u, '')
    .replace(/\s*[،,؛:.]+\s*(?:للتفضل|راجين|مع\s+التقدير|مع\s+وافر|وتقبلوا|والأمر\s+إليكم).*$/u, '')
    .replace(/^(?:الموافقة\s+على\s+الموافقة\s+على)/u, 'الموافقة على')
    .replace(/[،,؛:.]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOILERPLATE_BODY_LINE_REGEX =
  /^(?:العدد|التاريخ|تاريخ|رقم\s+الكتاب|الي\s*[/／:-]|نسخه\s+منه\s+الي|تحيه\s+طيبه|السلام\s+عليكم|مع\s+التقدير|مع\s+وافر|وتقبلوا|فائق\s+الاحترام|المرفقات|المرافقات|الامانه\s+العامه|قسم\s+|شعبه\s+|والسلام\s+عليكم)/u;

const SUBSTANTIVE_ACTION_REGEX =
  /(?:الموافقه\s+علي|تخصيص|صرف|تجديد|نقل|تنسيب|تكليف|ايفاد|شراء|صيانه|تزويد|تاهيل|استحداث|الغاء|تمديد|منح|معالجه|تشكيل\s+لجنه|رفع|تعديل|استكمال|اعفاء|قبول|ابرام|احاله|تاجير|استئجار|فتح|اغلاق|انشاء|ترميم|تنظيم|المشاركه\s+في|اقامه|صادق|تخويل|اعتماد|تجهيز|تامين)/u;

const VAGUE_REQUEST_REGEX =
  /^(?:يرجي\s+ارسال\s+الاوليات|يرجي\s+الاطلاع|للاطلاع\s+فقط|حسب\s+التوجيه|لاحقا|المرفقات)/u;

function truncateGracefully(text: string, maxLen = 220): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.65 ? slice.slice(0, lastSpace) : slice).replace(/[،,؛:.]+$/, '').trim();
}

function isSubstantiveBodyLine(line: IndexedLine): boolean {
  if (line.raw.length < 18) return false;
  if (BOILERPLATE_BODY_LINE_REGEX.test(line.norm)) return false;
  if (VAGUE_REQUEST_REGEX.test(line.norm)) return false;
  // Ignore lines that are purely standalone dates or numbers
  if (/^[0-9٠-٩۰-۹\/\-\s.]+$/.test(line.raw)) return false;
  return true;
}

function extractSubstantiveClauseFromLine(raw: string): string {
  let clause = raw.trim();
  // Strip leading reference boilerplate when followed by actual request/purpose
  clause = clause.replace(
    /^(?:إشارة|اشارة|إلحاقاً|الحاقا|عطفاً|عطفا|استناداً|استنادا)\s+إلى\s+[^،.]{8,110}[،,]\s*/u,
    '',
  );
  clause = clause.replace(
    /^(?:يرجى|نرجو|راجين|نود|نرفع\s+إليكم|نرفق\s+لكم)\s+(?:التفضل\s+)?(?:بالموافقة\s+على|الإيعاز\s+إلى|الايعاز\s+إلى|بالاطلاع\s+والموافقة\s+على|ب|إعلامكم\s+بـ?)?\s*/u,
    '',
  );
  clause = clause.replace(
    /\s*[،,؛:.]*\s*(?:للتفضل\s+بالاطلاع|راجين\s+اتخاذ|مع\s+(?:وافر\s+)?التقدير|وتقبلوا\s+فائق|ولكم\s+فائق|والأمر\s+إليكم|لإجراء\s+اللازم|واتخاذ\s+ما\s+يلزم).*$/u,
    '',
  );
  return cleanSubjectPhrase(clause);
}

/**
 * Produces a concise, faithful administrative summary ("نبذة مختصرة وافية") grounded
 * strictly in the actual body content of the letter — never just echoing a short title
 * when meaningful body details exist, and never inventing details absent from the text.
 */
function extractMarginSubject(
  lines: IndexedLine[],
  marginLine: IndexedLine | null,
): {
  value: string;
  evidence: OutgoingFieldEvidence;
} {
  let titleValue = '';
  let titleLine: IndexedLine | null = null;
  for (const line of lines) {
    const m = line.raw.match(/^(?:م\s*[/／:\-]\s*|الموضوع\s*[:/：\-]\s*)(.{4,220})$/u);
    if (m && m[1]) {
      const cleaned = cleanSubjectPhrase(m[1]);
      if (cleaned.length >= 4 && !/^(?:تحيه|السلام|نرفق)/u.test(normalizeArabicForMatch(cleaned))) {
        titleValue = cleaned;
        titleLine = line;
        break;
      }
    }
  }

  // Priority 1: Substantive body sentence containing administrative action/purpose details
  let bestBodySummary = '';
  let bestBodyLine: IndexedLine | null = null;
  let bestBodyScore = 0;

  for (const line of lines) {
    if (!isSubstantiveBodyLine(line)) continue;
    if (titleLine && line.pageNumber === titleLine.pageNumber && line.lineIndex === titleLine.lineIndex) {
      continue;
    }
    const norm = line.norm;
    if (!SUBSTANTIVE_ACTION_REGEX.test(norm) && !/(?:بخصوص|حول|لغرض)/u.test(norm)) {
      continue;
    }

    const explicitMatch = line.raw.match(/(?:بخصوص|حول|لغرض)\s+([^\n.]{8,260})/u);
    const extracted =
      explicitMatch && explicitMatch[1]
        ? cleanSubjectPhrase(explicitMatch[1])
        : extractSubstantiveClauseFromLine(line.raw);

    if (extracted.length < 10) continue;
    const extNorm = normalizeArabicForMatch(extracted);
    if (VAGUE_REQUEST_REGEX.test(extNorm)) continue;

    let score = 50;
    if (explicitMatch) score += 20;
    if (SUBSTANTIVE_ACTION_REGEX.test(extNorm)) score += 20;
    if (marginLine && line.pageNumber === marginLine.pageNumber && line.lineIndex === marginLine.lineIndex) {
      score += 25;
    }
    if (/[0-9٠-٩]/.test(extracted)) score += 10; // Contains concrete amount/duration/count
    if (extracted.length >= 25 && extracted.length <= 180) score += 12;

    if (score > bestBodyScore) {
      bestBodyScore = score;
      bestBodySummary = extracted;
      bestBodyLine = line;
    }
  }

  // If we found a rich body summary that carries more detail than the bare title, use it!
  if (bestBodySummary && bestBodyLine) {
    const bodyNorm = normalizeArabicForMatch(bestBodySummary);
    const titleNorm = normalizeArabicForMatch(titleValue);
    const isBodyRicher =
      !titleValue ||
      bestBodySummary.length > titleValue.length + 6 ||
      !titleNorm.includes(bodyNorm);

    if (isBodyRicher) {
      const summary = truncateGracefully(bestBodySummary, 220);
      return {
        value: summary,
        evidence: {
          pageNumber: bestBodyLine.pageNumber,
          sourceSnippet: bestBodyLine.raw.slice(0, 180),
          confidence: bestBodyScore >= 85 ? 'high' : 'medium',
          note:
            titleValue && !bodyNorm.includes(titleNorm)
              ? `تم تلخيص المضمون الأساسي من متن الكتاب (العنوان: ${titleValue}).`
              : undefined,
        },
      };
    }
  }

  // Priority 2: Explicit "بخصوص ..." inside/after the detected margin line
  if (marginLine) {
    const m1 = marginLine.raw.match(/(?:بخصوص|حول)\s+([^\n.]{5,240})/u);
    if (m1 && m1[1]) {
      const cleaned = truncateGracefully(cleanSubjectPhrase(m1[1]), 220);
      if (cleaned.length >= 4) {
        return {
          value: cleaned,
          evidence: {
            pageNumber: marginLine.pageNumber,
            sourceSnippet: marginLine.raw.slice(0, 180),
            confidence: 'high',
          },
        };
      }
    }
  }

  // Priority 3: Clear subject header line if no richer body sentence existed
  if (titleValue && titleLine) {
    return {
      value: truncateGracefully(titleValue, 220),
      evidence: {
        pageNumber: titleLine.pageNumber,
        sourceSnippet: titleLine.raw.slice(0, 180),
        confidence: 'medium',
        note: 'استُخلص الموضوع من عنوان الكتاب لعدم توفر تفصيل إضافي واضح في المتن؛ يرجى مراجعته.',
      },
    };
  }

  // Priority 4: Clear core request line
  for (const line of lines) {
    const m = line.raw.match(/(?:يرجى|نرجو|راجين)\s+التفضل\s+(?:ب)?([^\n.]{8,220})/u);
    if (m && m[1]) {
      const cleaned = cleanSubjectPhrase(m[1]);
      if (cleaned.length >= 8 && !VAGUE_REQUEST_REGEX.test(normalizeArabicForMatch(cleaned))) {
        return {
          value: truncateGracefully(cleaned, 220),
          evidence: {
            pageNumber: line.pageNumber,
            sourceSnippet: line.raw.slice(0, 180),
            confidence: 'low',
            note: 'تم استخلاص النبذة من الطلب الرئيسي في المتن؛ يرجى مراجعتها قبل الاعتماد.',
          },
        };
      }
    }
  }

  return {
    value: '',
    evidence: {
      pageNumber: null,
      sourceSnippet: '',
      confidence: 'missing',
      note: 'لم يُعثر على مضمون واضح للكتاب أو الهامش؛ يرجى كتابة النبذة يدوياً.',
    },
  };
}

/**
 * Pure local rule-based analyzer — ZERO AI, ZERO external network requests.
 */
export function analyzeOfficialLetterText(
  pages: ExtractedPageText[],
  fileName: string,
  extractionMethod: OutgoingExtractionMethod,
  durationMs = 0,
): OutgoingAnalysisResult {
  const safePages = pages.map((p, idx) => ({
    pageNumber: p.pageNumber || idx + 1,
    text: String(p.text || '').trim(),
    method: p.method,
    ...(typeof p.ocrConfidence === 'number' ? { ocrConfidence: p.ocrConfidence } : {}),
  }));

  const rawText = safePages
    .map((p) => (safePages.length > 1 ? `--- صفحة ${p.pageNumber} ---\n${p.text}` : p.text))
    .join('\n\n')
    .trim();

  const lines = buildIndexedLines(safePages);
  const warnings: string[] = [];

  if (!rawText || lines.length === 0) {
    warnings.push(
      'تعذّر استخراج نص مقروء من الملف. تأكد من وضوح الصورة أو الملف، أو أدخل البيانات يدوياً.',
    );
  }

  const usedOcr = safePages.some((p) => p.method === 'ocr');
  if (usedOcr) {
    const lowConfPages = safePages.filter(
      (p) => p.method === 'ocr' && typeof p.ocrConfidence === 'number' && p.ocrConfidence < 65,
    );
    if (lowConfPages.length > 0) {
      warnings.push(
        `دقة التعرف الضوئي (OCR) متوسطة أو منخفضة في الصفحة (${lowConfPages.map((p) => p.pageNumber).join('، ')})؛ يرجى مراجعة الأرقام والأسماء بعناية.`,
      );
    }
  }

  const bookNumber = extractBookNumber(lines);
  const bookDate = extractBookDate(lines);
  const marginOwner = extractMarginOwner(lines);
  const ownerDetails = extractMarginOwnerDetails(lines, marginOwner.marginLine);
  const marginSubject = extractMarginSubject(lines, marginOwner.marginLine);

  // Extract individual names for dual المتولي والنائب when both are present
  let mutawalliName = '';
  let deputyName = '';
  if (marginOwner.owner === 'المتولي والنائب') {
    if (marginOwner.mutawalliLine && marginOwner.deputyLine && marginOwner.mutawalliLine === marginOwner.deputyLine) {
      // Split same line on "و" (e.g., "هامش سماحة المتولي الشرعي فلان الفلاني (دام عزه) وجناب السيد علان العلاني (دام توفيقه)")
      const parts = marginOwner.mutawalliLine.raw.split(/\s+و(?=(?:جناب|سماحة|حضرة|السيد|النائب|نائب))/u);
      if (parts.length >= 2) {
        mutawalliName = cleanCandidateFullName(parts[0]);
        deputyName = cleanCandidateFullName(parts[1]);
      }
    } else {
      if (marginOwner.mutawalliLine) {
        const mExact = extractMarginOwnerDetails([marginOwner.mutawalliLine], marginOwner.mutawalliLine);
        mutawalliName = mExact.fullName;
      }
      if (marginOwner.deputyLine) {
        const dExact = extractMarginOwnerDetails([marginOwner.deputyLine], marginOwner.deputyLine);
        deputyName = dExact.fullName;
      }
    }
  } else if (marginOwner.owner === 'المتولي الشرعي') {
    mutawalliName = ownerDetails.fullName;
  } else if (marginOwner.owner === 'النائب') {
    deputyName = ownerDetails.fullName;
  }

  // Auto-apply the approved official full titles + honorifics for all 5 standard roles
  let marginOwnerDisplay = '';
  let marginOwnerDisplayEvidence: OutgoingFieldEvidence;

  if (
    marginOwner.owner === 'المتولي الشرعي' ||
    marginOwner.owner === 'الأمين العام' ||
    marginOwner.owner === 'النائب' ||
    marginOwner.owner === 'المتولي والأمين' ||
    marginOwner.owner === 'المتولي والنائب'
  ) {
    marginOwnerDisplay = APPROVED_MARGIN_OWNER_PRESETS[marginOwner.owner];
    marginOwnerDisplayEvidence = {
      pageNumber: marginOwner.evidence.pageNumber,
      sourceSnippet: marginOwner.evidence.sourceSnippet,
      confidence: marginOwner.evidence.confidence === 'high' ? 'high' : 'medium',
      note: `تم اعتماد الصيغة الرسمية الموحّدة تلقائياً لخيار (${marginOwner.owner}).`,
    };
  } else {
    // أخرى or unknown
    const auto = ownerDetails.fullName
      ? autoCorrectMarginOwnerText(
          ownerDetails.honorific
            ? `${ownerDetails.fullName} (${ownerDetails.honorific})`
            : ownerDetails.fullName,
        )
      : { owner: '' as MarginOwnerValue, display: '', corrected: false };
    marginOwnerDisplay = auto.display;
    marginOwnerDisplayEvidence = marginOwnerDisplay
      ? {
          pageNumber: ownerDetails.fullNameEvidence.pageNumber,
          sourceSnippet: ownerDetails.fullNameEvidence.sourceSnippet,
          confidence: auto.corrected ? 'high' : 'medium',
          note: auto.corrected
            ? 'تم تصحيح الصيغة تلقائياً وفق الأسماء الرسمية المعتمدة.'
            : undefined,
        }
      : ownerDetails.fullNameEvidence;
  }

  const needsReviewFields: OutgoingAnalysisResult['needsReviewFields'] = [];
  if (!bookNumber.value || bookNumber.evidence.confidence !== 'high') {
    needsReviewFields.push('bookNumber');
  }
  if (!bookDate.value || bookDate.evidence.confidence !== 'high') {
    needsReviewFields.push('bookDate');
  }
  if (!marginOwner.owner || marginOwner.evidence.confidence !== 'high') {
    needsReviewFields.push('marginOwner');
  }
  if (!marginOwnerDisplay || marginOwnerDisplayEvidence.confidence !== 'high') {
    needsReviewFields.push('marginOwnerDisplay');
  }
  if (!marginSubject.value || marginSubject.evidence.confidence !== 'high') {
    needsReviewFields.push('marginSubject');
  }

  if (bookNumber.evidence.note) warnings.push(bookNumber.evidence.note);
  if (bookDate.evidence.note) warnings.push(bookDate.evidence.note);
  if (marginOwner.evidence.note) warnings.push(marginOwner.evidence.note);
  if (marginOwnerDisplayEvidence.note) warnings.push(marginOwnerDisplayEvidence.note);
  if (marginSubject.evidence.note) warnings.push(marginSubject.evidence.note);

  return {
    fileName,
    extractionMethod,
    pageCount: safePages.length,
    bookNumber: bookNumber.value,
    bookDate: bookDate.value,
    marginOwner: marginOwner.owner,
    marginOwnerCustom: marginOwner.custom,
    marginOwnerFullName: ownerDetails.fullName,
    marginOwnerHonorific: ownerDetails.honorific,
    marginOwnerDisplay,
    marginOwnerMutawalliName: mutawalliName,
    marginOwnerDeputyName: deputyName,
    marginSubject: marginSubject.value,
    evidence: {
      bookNumber: bookNumber.evidence,
      bookDate: bookDate.evidence,
      marginOwner: marginOwner.evidence,
      marginOwnerDisplay: marginOwnerDisplayEvidence,
      marginSubject: marginSubject.evidence,
    },
    warnings: Array.from(new Set(warnings)),
    needsReviewFields,
    rawText,
    pages: safePages,
    analysisDurationMs: Math.max(0, Math.round(durationMs)),
    localOnly: true,
    usedAi: false,
  };
}

const PRESERVED_TITLE_PREFIX_REGEX =
  /^(?:سماحة|سماحه|جناب|حضرة|حضره|فضيلة|فضيله|معالي|السيد|الست|الشيخ|الدكتور|الأستاذ|الاستاذ|المهندس|الأخ|الاخ|أصحاب|السادة)\s+/u;

/**
 * Checks whether a string matches one of the 5 approved canonical margin owner phrases.
 */
export function isApprovedMarginOwnerPreset(raw: string): boolean {
  const norm = normalizeArabicForMatch(raw);
  if (!norm) return false;
  return APPROVED_MARGIN_OWNER_LIST.some((item) => normalizeArabicForMatch(item.display) === norm);
}

/**
 * Auto-corrects any mention or typo of المتولي / المتزولي / الأمين العام / النائب
 * (including dual combinations) into the exact approved official title + honorific phrase.
 */
export function autoCorrectMarginOwnerText(raw: string): {
  owner: MarginOwnerValue;
  display: string;
  corrected: boolean;
} {
  const trimmed = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return { owner: '', display: '', corrected: false };

  // Normalize stray spaces inside parentheses like "(دام عزه )" -> "(دام عزه)"
  const parenFixed = trimmed
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\.+$/g, '')
    .trim();

  const norm = normalizeArabicForMatch(parenFixed);
  const hasMutawalli = /المتز?[وؤ]?لي(?:\s+الشرعي)?/u.test(norm);
  const hasDeputy =
    /(?:نائب\s+الامين\s+العام|معاون\s+الامين\s+العام|(?:^|[\s/]|و)النائب(?=$|[\s،,.;:\-—()]))/u.test(
      norm,
    );
  const normWithoutDeputy = norm.replace(/(?:نائب|معاون)\s+الامين\s+العام/gu, ' ');
  const hasSecretary = /(?:الامين\s+العام|امين\s+عام|و\s*الامين(?=$|[\s،,.;:\-—()]))/u.test(
    normWithoutDeputy,
  );

  // Dual combinations first
  if (hasMutawalli && hasSecretary && !hasDeputy) {
    return {
      owner: 'المتولي والأمين',
      display: APPROVED_MUTAWALLI_AND_SECRETARY_LABEL,
      corrected: parenFixed !== APPROVED_MUTAWALLI_AND_SECRETARY_LABEL,
    };
  }
  if (hasMutawalli && hasDeputy) {
    return {
      owner: 'المتولي والنائب',
      display: APPROVED_MUTAWALLI_AND_DEPUTY_LABEL,
      corrected: parenFixed !== APPROVED_MUTAWALLI_AND_DEPUTY_LABEL,
    };
  }

  // Only replace single roles when the text is clearly referring to the official title (not a completely different person name with extra unrelated words)
  const isOfficialTitleText =
    /^(?:سماحه\s+|جناب\s+|حضره\s+|السيد\s+|سيد\s+)*(?:المتز?[وؤ]?لي(?:\s+الشرعي)?|نائب\s+الامين\s+العام|معاون\s+الامين\s+العام|النائب|الامين\s+العام|امين\s+عام)(?:\s+للعتبه\s+الحسينيه\s+المقدسه)?(?:\s*\([^)]*\))?$/u.test(
      norm,
    );

  if (isOfficialTitleText) {
    if (hasDeputy) {
      return {
        owner: 'النائب',
        display: APPROVED_DEPUTY_LABEL,
        corrected: parenFixed !== APPROVED_DEPUTY_LABEL,
      };
    }
    if (hasSecretary) {
      return {
        owner: 'الأمين العام',
        display: APPROVED_SECRETARY_LABEL,
        corrected: parenFixed !== APPROVED_SECRETARY_LABEL,
      };
    }
    if (hasMutawalli) {
      return {
        owner: 'المتولي الشرعي',
        display: APPROVED_MUTAWALLI_LABEL,
        corrected: parenFixed !== APPROVED_MUTAWALLI_LABEL,
      };
    }
  }

  // Safe fallback typo replacement if "المتزولي" appeared inside a longer custom phrase
  const replacedTypo = parenFixed.replace(/المتزول[يى]/gu, 'المتولي');
  return {
    owner: '',
    display: replacedTypo,
    corrected: replacedTypo !== trimmed,
  };
}

/**
 * Checks whether a string contains ONLY a short job title/role without an actual full name
 * or approved canonical institutional label.
 */
export function isRoleOnlyMarginText(raw: string): boolean {
  if (isApprovedMarginOwnerPreset(raw)) return false;
  const norm = normalizeArabicForMatch(
    String(raw || '').replace(/\(.*?\)/g, ' ').replace(/السيد|سماحة|جناب/g, ' '),
  );
  if (!norm) return true;
  if (
    /^(?:النائب|الامين\s+العام|نائب\s+الامين\s+العام|معاون\s+الامين\s+العام|المتز?[وؤ]?لي\s+الشرعي|المتولي\s+والامين|المتولي\s+والنائب|المتز?[وؤ]?لي|اخري|أخرى)$/u.test(
      norm,
    )
  ) {
    return true;
  }
  const words = norm.split(' ').filter((w) => w.length >= 2);
  return words.length < 2;
}

/**
 * Extracts clean full name & optional honorific phrase from a merged field string
 * (e.g. "أحمد حسن علي (دام توفيقه)" -> { name: "أحمد حسن علي", honorific: "دام توفيقه" }).
 */
export function splitMergedMarginOwner(merged: string): { name: string; honorific: string } {
  const raw = String(merged || '').trim();
  if (!raw) return { name: '', honorific: '' };
  const honorific = extractExactHonorific(raw);
  const withoutHon = raw
    .replace(HONORIFIC_EXTRACT_REGEX, ' ')
    .replace(/\([^)]*\)\s*$/g, ' ');
  const cleaned = withoutHon.replace(/\s+/g, ' ').trim();
  const name = isApprovedMarginOwnerPreset(raw)
    ? cleaned
    : stripRedundantHonorificPrefix(cleaned);
  return { name, honorific };
}

/**
 * Merges a single role owner's FULL NAME with its honorific phrase into ONE string.
 * If the input matches a canonical role title (e.g. المتولي الشرعي / المتزولي / الأمين العام / النائب),
 * returns its exact approved official phrase + honorific.
 */
export function formatSingleMarginOwnerWithHonorific(
  rawName: string,
  role?: SingleRoleOption,
  explicitHonorific?: string,
): string {
  const auto = autoCorrectMarginOwnerText(rawName);
  if (auto.owner && auto.display) {
    return auto.display;
  }
  const parsed = splitMergedMarginOwner(auto.display || rawName);
  const cleanName = stripRedundantHonorificPrefix(parsed.name || rawName);
  if (!cleanName || isRoleOnlyMarginText(cleanName)) return '';
  const hon = (explicitHonorific || parsed.honorific || (role ? ROLE_HONORIFICS[role] : ''))
    .replace(/^[()«»\s]+|[()«»\s]+$/g, '')
    .trim();
  return hon ? `${cleanName} (${hon})` : cleanName;
}

/**
 * Merges BOTH full names for «المتولي والنائب» with their respective honorific phrases.
 */
export function formatDualMutawalliAndDeputy(
  mutawalliRaw: string,
  deputyRaw: string,
  mutawalliHonorific?: string,
  deputyHonorific?: string,
): string {
  const mutMerged = formatSingleMarginOwnerWithHonorific(
    mutawalliRaw,
    'المتولي الشرعي',
    mutawalliHonorific,
  );
  const depMerged = formatSingleMarginOwnerWithHonorific(
    deputyRaw,
    'النائب',
    deputyHonorific,
  );
  if (!mutMerged || !depMerged) return '';
  const sep = PRESERVED_TITLE_PREFIX_REGEX.test(depMerged) ? ' و' : ' والسيد ';
  return `${mutMerged}${sep}${depMerged}`;
}

/**
 * Generates the exact approved outgoing action wording ONLY when all required
 * fields are present. Automatically normalizes approved titles (المتولي/المتزولي،
 * الأمين العام، النائب) and avoids duplicating prefixes like "السيد سماحة ...".
 */
export function buildOutgoingActionLetter(
  input: OutgoingLetterInput,
): OutgoingLetterBuildResult {
  const missingFields: string[] = [];
  const cleanNum = input.bookNumber.trim();
  const cleanDate = input.bookDate.trim();
  const rawSubject = cleanSubjectPhrase(input.marginSubject.trim());
  const rawNotes = input.additionalNotes.trim();

  const rawDisplay = input.marginOwnerDisplay.trim();
  const auto = autoCorrectMarginOwnerText(rawDisplay);
  const effectiveDisplay = auto.display;
  const effectiveOwner: MarginOwnerValue =
    auto.owner || input.marginOwner || (effectiveDisplay ? 'أخرى' : '');

  if (!cleanNum) missingFields.push('رقم الكتاب');
  if (!cleanDate) missingFields.push('تاريخ الكتاب');
  if (!effectiveDisplay) {
    missingFields.push('صاحب الهامش');
  } else if (
    !isApprovedMarginOwnerPreset(effectiveDisplay) &&
    isRoleOnlyMarginText(effectiveDisplay)
  ) {
    missingFields.push('الاسم الكامل مع عبارة التعظيم في حقل صاحب الهامش');
  } else if (
    (effectiveOwner === 'المتولي والنائب' || effectiveOwner === 'المتولي والأمين') &&
    !isApprovedMarginOwnerPreset(effectiveDisplay) &&
    !/\s+و(?:السيد\s+|سماحة\s+|جناب\s+)?\S+\s+\S+/u.test(effectiveDisplay)
  ) {
    missingFields.push(`الاسم الكامل للطرف الثاني مع عبارة التعظيم (${effectiveOwner})`);
  }
  if (!rawSubject) missingFields.push('موضوع الكتاب');

  if (missingFields.length > 0) {
    return { valid: false, missingFields, letterText: '', warnings: [] };
  }

  let finalOwnerMerged = effectiveDisplay;
  // Auto-ensure appropriate honorific suffix for the 3 single standard roles if user only typed a bare custom full name
  if (
    !isApprovedMarginOwnerPreset(finalOwnerMerged) &&
    (effectiveOwner === 'النائب' ||
      effectiveOwner === 'الأمين العام' ||
      effectiveOwner === 'المتولي الشرعي')
  ) {
    if (!/\([^)]+\)/.test(finalOwnerMerged) && !extractExactHonorific(finalOwnerMerged)) {
      finalOwnerMerged = `${finalOwnerMerged} (${ROLE_HONORIFICS[effectiveOwner]})`;
    }
  }

  // Never prepend "السيد " if the merged phrase already starts with سماحة/جناب/السيد/الدكتور/الشيخ/الأستاذ...
  const ownerPhrase = PRESERVED_TITLE_PREFIX_REGEX.test(finalOwnerMerged)
    ? finalOwnerMerged
    : `السيد ${finalOwnerMerged}`;

  const protectedTokens = [cleanNum, cleanDate, ownerPhrase].filter(Boolean);
  const cleanSubject = proofreadFreeTextField(rawSubject, protectedTokens, true);
  const cleanNotes = rawNotes
    ? proofreadFreeTextField(rawNotes, protectedTokens, false)
    : '';

  const baseLetter = `نرفق لكم كتابنا ذي العدد (${cleanNum}) في (${cleanDate})، والمتضمن هامش ${ownerPhrase}، بخصوص ${cleanSubject}، للتفضل بالاطلاع واتخاذ ما يلزم.`;
  const assembledLetter = cleanNotes ? `${baseLetter}\n\n${cleanNotes}` : baseLetter;
  const proofreadFinal = proofreadGeneratedLetter(
    assembledLetter,
    protectedTokens,
    true,
  );
  const gateCheck = runCentralVerificationGate({
    source: 'outgoing_letter',
    intent: 'write',
    text: proofreadFinal.text,
    expectedFacts: {
      bookNumbers: [cleanNum],
      dates: [cleanDate],
    },
    protectedTokens,
  });

  const combinedWarnings = Array.from(
    new Set([...proofreadFinal.warnings, ...gateCheck.warnings]),
  );

  if (!gateCheck.passed) {
    return {
      valid: false,
      missingFields: gateCheck.issues,
      letterText: '',
      warnings: combinedWarnings,
    };
  }

  return {
    valid: true,
    missingFields: [],
    letterText: gateCheck.finalText,
    warnings: combinedWarnings,
  };
}

export function extractOutgoingAnalysisFromRawText(
  rawText: string,
  pageIdentifiers: string[] = ['page-1'],
): OutgoingAnalysisResult {
  const pages: ExtractedPageText[] = pageIdentifiers.map((id, idx) => ({
    pageNumber: idx + 1,
    text: String(rawText || ''),
    method: 'text',
  }));
  return analyzeOfficialLetterText(pages, 'document.pdf', 'pdf_text', 12);
}
