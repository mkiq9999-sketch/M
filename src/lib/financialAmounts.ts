/**
 * Unified Financial Amounts Engine (Digits <-> Arabic Words & Integrity Verification)
 * Used across the central proofreader, book templates, and all administrative sections.
 *
 * Rules:
 * - Digits only -> add Arabic words: (400,000) أربعمائة ألف دينار
 * - Words only -> add digits: (400,000) أربعمائة ألف دينار
 * - Both digits and words -> verify exact match without rounding; warn on mismatch without guessing
 * - Unclear amount or missing currency -> warn user and leave untouched
 * - Never classify book numbers, dates, employee IDs, durations, or plate numbers as money
 */

const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

export function normalizeDigitsToWesternSimple(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

export function normalizeNumericInput(raw: string): string {
  return normalizeDigitsToWesternSimple(raw)
    .replace(/[٬,\s]/g, '')
    .trim();
}

export function formatMoneyDigits(rawAmount: string): string {
  const cleaned = normalizeNumericInput(rawAmount);
  if (!cleaned || !/^\d+(?:\.\d+)?$/.test(cleaned)) return String(rawAmount || '').trim();
  const [intStr, decStr] = cleaned.split('.');
  const formattedInt = Number(intStr).toLocaleString('en-US');
  return decStr !== undefined ? `${formattedInt}.${decStr}` : formattedInt;
}

function underThousandToArabic(n: number): string {
  const num = Math.floor(n);
  if (num <= 0) return '';
  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];

  if (h > 0 && HUNDREDS[h]) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 10) {
      parts.push(ONES[rem]);
    } else if (rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) {
        parts.push(`${ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function scaleGroupToArabic(
  val: number,
  singular: string,
  dual: string,
  plural: string,
): string {
  if (val === 0) return '';
  if (val === 1) return singular;
  if (val === 2) return dual;
  const words = underThousandToArabic(val);
  const lastTwo = val % 100;
  if (lastTwo >= 3 && lastTwo <= 10) {
    return `${words} ${plural}`;
  }
  return `${words} ${singular}`;
}

export function integerToArabicWords(rawInt: number): string {
  if (!Number.isFinite(rawInt) || rawInt < 0) return '';
  const n = Math.floor(rawInt);
  if (n === 0) return 'صفر';
  if (n > 999_999_999_999) {
    return String(n);
  }

  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  const segments: string[] = [];
  if (billions > 0) {
    segments.push(scaleGroupToArabic(billions, 'مليار', 'ملياران', 'مليارات'));
  }
  if (millions > 0) {
    segments.push(scaleGroupToArabic(millions, 'مليون', 'مليونان', 'ملايين'));
  }
  if (thousands > 0) {
    segments.push(scaleGroupToArabic(thousands, 'ألف', 'ألفان', 'آلاف'));
  }
  if (rest > 0) {
    segments.push(underThousandToArabic(rest));
  }

  return segments.join(' و');
}

/**
 * Formats bare currency words (without "فقط ... لا غير") for unified inline format:
 * e.g. 400000 + "دينار" -> "(400,000) أربعمائة ألف دينار"
 */
export function buildInlineCurrencyWords(
  rawAmount: string | number,
  currencyUnit = 'دينار',
): string {
  const cleaned =
    typeof rawAmount === 'number'
      ? String(rawAmount)
      : normalizeNumericInput(rawAmount);
  if (!cleaned || !/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return '';
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return '';

  const intPart = Math.floor(num);
  const fracStr = cleaned.includes('.') ? cleaned.split('.')[1] : '';
  const words = integerToArabicWords(intPart);
  if (!words) return '';

  const cleanUnit = currencyUnit.trim() || 'دينار';
  if (fracStr && Number(fracStr) > 0) {
    const isDollarOrEuro = /دولار|يورو/.test(cleanUnit);
    if (isDollarOrEuro) {
      const cents = Number(fracStr.padEnd(2, '0').slice(0, 2));
      const subUnit = /يورو/.test(cleanUnit) ? 'سنتاً' : 'سنتاً';
      const subWords = integerToArabicWords(cents);
      return `${words} ${cleanUnit} و${subWords} ${subUnit}`;
    }
    const fils = Number(fracStr.padEnd(3, '0').slice(0, 3));
    const filsWords = integerToArabicWords(fils);
    return `${words} ${cleanUnit} و${filsWords} فلساً`;
  }

  return `${words} ${cleanUnit}`;
}

/**
 * Unified canonical display format required across the entire app:
 * (400,000) أربعمائة ألف دينار
 */
export function formatUnifiedFinancialAmount(
  rawAmount: string | number,
  currencyUnit = 'دينار',
): string {
  const cleaned =
    typeof rawAmount === 'number'
      ? String(rawAmount)
      : normalizeNumericInput(rawAmount);
  if (!cleaned || !/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return '';
  const digits = formatMoneyDigits(cleaned);
  const wordsClause = buildInlineCurrencyWords(cleaned, currencyUnit);
  if (!digits || !wordsClause) return '';
  return `(${digits}) ${wordsClause}`;
}

export function numberToArabicCurrencyWords(
  rawAmount: string | number,
  currencyUnit = 'دينار عراقي',
): string {
  const inline = buildInlineCurrencyWords(rawAmount, currencyUnit);
  if (!inline) return '';
  return `فقط ${inline} لا غير`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Arabic Number Words -> Numeric Value Parser
// ─────────────────────────────────────────────────────────────────────────────

function normWordToken(w: string): string {
  return w
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .trim();
}

const SINGLE_NUM_WORD_VALUES: Record<string, number> = {
  صفر: 0,
  واحد: 1,
  واحده: 1,
  احد: 1,
  احدي: 1,
  اثنان: 2,
  اثنتان: 2,
  اثنين: 2,
  اثنتين: 2,
  ثلاث: 3,
  ثلاثه: 3,
  اربع: 4,
  اربعه: 4,
  خمس: 5,
  خمسه: 5,
  ست: 6,
  سته: 6,
  سبع: 7,
  سبعه: 7,
  ثمان: 8,
  ثماني: 8,
  ثمانيه: 8,
  تسع: 9,
  تسعه: 9,
  عشر: 10,
  عشره: 10,
  عشرون: 20,
  عشرين: 20,
  ثلاثون: 30,
  ثلاثين: 30,
  اربعون: 40,
  اربعين: 40,
  خمسون: 50,
  خمسين: 50,
  ستون: 60,
  ستين: 60,
  سبعون: 70,
  سبعين: 70,
  ثمانون: 80,
  ثمانين: 80,
  تسعون: 90,
  تسعين: 90,
  مايه: 100,
  ميه: 100,
  مائه: 100,
  مئه: 100,
  مايتان: 200,
  ميتان: 200,
  مائتان: 200,
  مئتان: 200,
  مايتين: 200,
  ميتين: 200,
  مائتين: 200,
  مئتين: 200,
  مايتا: 200,
  ميتا: 200,
  مائتا: 200,
  مئتا: 200,
  مايتي: 200,
  ميتي: 200,
  مائتي: 200,
  مئتي: 200,
  ثلاثمايه: 300,
  ثلاثميه: 300,
  ثلاثمائه: 300,
  ثلاثمئه: 300,
  اربعمايه: 400,
  اربعميه: 400,
  اربعمائه: 400,
  اربعمئه: 400,
  خمسمايه: 500,
  خمسميه: 500,
  خمسمائه: 500,
  خمسمئه: 500,
  ستمايه: 600,
  ستميه: 600,
  ستمائه: 600,
  ستمئه: 600,
  سبعمايه: 700,
  سبعميه: 700,
  سبعمائه: 700,
  سبعمئه: 700,
  ثمانمايه: 800,
  ثمانميه: 800,
  ثمانمائه: 800,
  ثمانمئه: 800,
  ثمانيمايه: 800,
  ثمانيميه: 800,
  تسعمايه: 900,
  تسعميه: 900,
  تسعمائه: 900,
  تسعمئه: 900,
};

const SCALE_WORDS: Record<string, number> = {
  الف: 1_000,
  الفا: 1_000,
  الاف: 1_000,
  الفان: 2_000,
  الفين: 2_000,
  الفي: 2_000,
  مليون: 1_000_000,
  مليونا: 1_000_000,
  ملايين: 1_000_000,
  مليونان: 2_000_000,
  مليونين: 2_000_000,
  مليوني: 2_000_000,
  مليار: 1_000_000_000,
  مليارا: 1_000_000_000,
  مليارات: 1_000_000_000,
  ملياران: 2_000_000_000,
  مليارين: 2_000_000_000,
};

const AMBIGUOUS_NUMBER_WORDS = new Set([
  'بضع',
  'بضعه',
  'عده',
  'عدة',
  'عشرات',
  'مئات',
  'نحو',
  'قرابه',
  'تقريبا',
  'حوالي',
  'اكثر',
  'اقل',
  'شيء',
  'كذا',
]);

function isRecognizedNumberWordToken(rawToken: string): boolean {
  const clean = normWordToken(rawToken);
  if (!clean) return false;
  const noWa = clean.startsWith('و') && clean.length > 2 ? clean.slice(1) : clean;
  return (
    Object.prototype.hasOwnProperty.call(SINGLE_NUM_WORD_VALUES, noWa) ||
    Object.prototype.hasOwnProperty.call(SCALE_WORDS, noWa)
  );
}

/**
 * Parses an Arabic worded number into a finite number, or null if ambiguous / unparseable.
 */
export function arabicWordsToNumber(rawPhrase: string): number | null {
  const cleaned = String(rawPhrase || '')
    .replace(/[()«»،.;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  // Strip optional wrapper words and trailing currency words if passed whole phrase
  const stripped = cleaned
    .replace(/^فقط\s+/u, '')
    .replace(/\s+لا\s+غير$/u, '')
    .replace(/\s+(?:دينار(?:\s+عراقي)?|دولار(?:\s+أمريكي|\s+امريكي)?|يورو|د\.ع)(?:\s+لا\s+غير)?$/u, '')
    .trim();

  if (!stripped) return null;

  // Reject vague / approximate phrases
  const rawTokens = stripped.split(/\s+/);
  for (const tok of rawTokens) {
    const n = normWordToken(tok);
    const noWa = n.startsWith('و') && n.length > 2 ? n.slice(1) : n;
    if (AMBIGUOUS_NUMBER_WORDS.has(noWa)) return null;
  }

  // Handle decimal fraction clauses: "... [دينار/دولار] وخمسمائة فلساً" or "... وخمسون سنتاً"
  let fractionPart = 0;
  let integerPhrase = stripped;
  const subUnitEndMatch = stripped.match(
    /^(.+)\s+(فلساً|فلسا|فلس|سنتاً|سنتا|سنت)$/u,
  );
  if (subUnitEndMatch) {
    const beforeSubUnit = subUnitEndMatch[1].trim();
    const subUnit = subUnitEndMatch[2];
    const divisor = /سنت/.test(subUnit) ? 100 : 1000;

    // Case A: explicit currency delimiter between integer and fraction ("ألف دولار وخمسة وعشرون")
    const curDelimMatch = beforeSubUnit.match(
      /^(.+?)\s+(?:دينار(?:\s+عراقي)?|دولار(?:\s+أمريكي|\s+امريكي)?|يورو|د\.ع)\s+و\s*(.+)$/u,
    );
    if (curDelimMatch) {
      const fracVal = arabicWordsToNumber(curDelimMatch[2].trim());
      if (fracVal === null || fracVal >= divisor) return null;
      fractionPart = fracVal / divisor;
      integerPhrase = curDelimMatch[1].trim();
    } else {
      // Case B: no currency delimiter; scan candidate " و" boundaries from right to left (max 5 tokens)
      const beforeToks = beforeSubUnit.split(/\s+/).filter(Boolean);
      let resolvedSplit: { intStr: string; fracVal: number } | null = null;
      const minIdx = Math.max(1, beforeToks.length - 5);
      for (let splitIdx = beforeToks.length - 1; splitIdx >= minIdx; splitIdx--) {
        const tok = normWordToken(beforeToks[splitIdx]);
        let fracSliceWords: string[] | null = null;
        if (tok === 'و' && splitIdx + 1 < beforeToks.length) {
          fracSliceWords = beforeToks.slice(splitIdx + 1);
        } else if (tok.startsWith('و') && tok.length > 2) {
          fracSliceWords = [beforeToks[splitIdx].slice(1), ...beforeToks.slice(splitIdx + 1)];
        }
        if (!fracSliceWords || fracSliceWords.length === 0) continue;
        const fracCandidate = fracSliceWords.join(' ');
        if (/(?:ألف|الف|مليون|مليار)/.test(fracCandidate)) continue;
        const fv = arabicWordsToNumber(fracCandidate);
        if (fv !== null && fv >= 0 && fv < divisor) {
          resolvedSplit = {
            intStr: beforeToks.slice(0, splitIdx).join(' '),
            fracVal: fv,
          };
        }
      }
      if (!resolvedSplit) return null;
      fractionPart = resolvedSplit.fracVal / divisor;
      integerPhrase = resolvedSplit.intStr;
    }
  }

  const tokens = integerPhrase.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  let total = 0;
  let currentGroup = 0;
  let recognizedCount = 0;
  let seenScale = Infinity;
  let prevWasHundredMultiplier = false;

  for (let i = 0; i < tokens.length; i++) {
    let tok = normWordToken(tokens[i]);
    if (tok === 'و') continue;
    if (tok.startsWith('و') && tok.length > 2) {
      const candidate = tok.slice(1);
      if (
        Object.prototype.hasOwnProperty.call(SINGLE_NUM_WORD_VALUES, candidate) ||
        Object.prototype.hasOwnProperty.call(SCALE_WORDS, candidate)
      ) {
        tok = candidate;
      }
    }

    if (tok === 'فقط' || tok === 'لا' || tok === 'غير') {
      return null;
    }

    // Handle split hundreds like "ثلاث مائة" / "أربع مئة"
    if (
      (tok === 'ثلاث' ||
        tok === 'اربع' ||
        tok === 'خمس' ||
        tok === 'ست' ||
        tok === 'سبع' ||
        tok === 'ثمان' ||
        tok === 'ثماني' ||
        tok === 'تسع') &&
      i + 1 < tokens.length
    ) {
      const nextNorm = normWordToken(tokens[i + 1]);
      if (nextNorm === 'مائه' || nextNorm === 'مئه' || nextNorm === 'مايه' || nextNorm === 'ميه') {
        currentGroup += SINGLE_NUM_WORD_VALUES[tok] * 100;
        recognizedCount++;
        prevWasHundredMultiplier = false;
        i++;
        continue;
      }
    }

    if (Object.prototype.hasOwnProperty.call(SINGLE_NUM_WORD_VALUES, tok)) {
      const val = SINGLE_NUM_WORD_VALUES[tok];
      // Prevent malformed repeated tens/ones inside the same group without scale
      if (val === 0 && tokens.length > 1) return null;
      currentGroup += val;
      recognizedCount++;
      prevWasHundredMultiplier = false;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(SCALE_WORDS, tok)) {
      const scaleVal = SCALE_WORDS[tok];
      if (scaleVal >= seenScale && currentGroup === 0) {
        return null;
      }
      seenScale = scaleVal;
      recognizedCount++;
      const isDualScale =
        tok === 'الفان' ||
        tok === 'الفين' ||
        tok === 'الفي' ||
        tok === 'مليونان' ||
        tok === 'مليونين' ||
        tok === 'مليوني' ||
        tok === 'ملياران' ||
        tok === 'مليارين';

      if (isDualScale) {
        if (currentGroup > 0) return null;
        total += scaleVal;
      } else {
        const multiplier = currentGroup === 0 ? 1 : currentGroup;
        total += multiplier * scaleVal;
        currentGroup = 0;
      }
      prevWasHundredMultiplier = false;
      continue;
    }

    // Any unknown non-number token makes the whole phrase uncertain -> return null!
    void prevWasHundredMultiplier;
    return null;
  }

  if (recognizedCount === 0) return null;
  return total + currentGroup + fractionPart;
}

// ─────────────────────────────────────────────────────────────────────────────
// Text-Level Financial Detection, Normalization & Verification
// ─────────────────────────────────────────────────────────────────────────────

export interface FinancialProcessResult {
  text: string;
  changed: boolean;
  warnings: string[];
  appliedRules: string[];
}

const CURRENCY_CANONICAL_RX = '(?:دينار\\s+عراقي|دينار|د\\.ع|دولار\\s+أمريكي|دولار\\s+امريكي|دولار|يورو)';
const NUM_TOKEN_RX = '[\\d\\u0660-\\u0669]+(?:[,٬][\\d\\u0660-\\u0669]+)*(?:\\.[\\d\\u0660-\\u0669]{1,3})?';

function canonicalCurrencyLabel(rawUnit: string): string {
  const clean = rawUnit.replace(/\s+/g, ' ').trim();
  if (clean === 'د.ع') return 'دينار';
  if (clean === 'دولار امريكي') return 'دولار أمريكي';
  return clean;
}

function approxEqualMoney(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.0005;
}

function parseNumString(raw: string): number | null {
  const normalized = normalizeNumericInput(raw);
  if (!normalized || !/^\d+(?:\.\d{1,3})?$/.test(normalized)) return null;
  const val = Number(normalized);
  return Number.isFinite(val) ? val : null;
}

function isProtectedPlaceholder(str: string): boolean {
  return /[\uE000\uE001]/.test(str);
}

interface ExtractedArabicNumberWords {
  leadingText: string;
  wordsText: string;
  hasFakat: boolean;
  uncertainPhrase?: string;
}

/**
 * Extracts contiguous Arabic number words immediately preceding a currency word.
 * Scans backwards from the word just before the currency so leading prose words are untouched.
 */
function extractTrailingArabicNumberWords(
  prefixChunk: string,
): ExtractedArabicNumberWords | null {
  // Strip optional trailing whitespace
  const rawTokens = prefixChunk.trimEnd().split(/(\s+)/);
  // rawTokens alternates word / whitespace from the end
  let idx = rawTokens.length - 1;
  while (idx >= 0 && /^\s+$/.test(rawTokens[idx])) idx--;
  if (idx < 0) return null;

  const collectedReversed: string[] = [];
  let hasNumberWord = false;

  while (idx >= 0) {
    const tok = rawTokens[idx];
    if (/^\s+$/.test(tok)) {
      collectedReversed.push(tok);
      idx--;
      continue;
    }
    if (isProtectedPlaceholder(tok)) break;

    const norm = normWordToken(tok);
    if (isRecognizedNumberWordToken(tok) || norm === 'و') {
      if (norm !== 'و') hasNumberWord = true;
      collectedReversed.push(tok);
      idx--;
      continue;
    }
    break;
  }

  // Check if an ambiguous quantifier immediately precedes (e.g. "بضعة آلاف", "عشرات الآلاف", "نحو مليون")
  // or stands alone just before currency (e.g. "بضعة دينار" / "مبلغ غير محدد")
  let ambCheckIdx = idx;
  while (ambCheckIdx >= 0 && /^\s+$/.test(rawTokens[ambCheckIdx])) {
    ambCheckIdx--;
  }
  const prevTok = ambCheckIdx >= 0 ? rawTokens[ambCheckIdx] : '';
  const prevNorm = normWordToken(prevTok);
  const prevIsAmbiguous =
    Boolean(prevNorm) &&
    (AMBIGUOUS_NUMBER_WORDS.has(prevNorm) ||
      (prevNorm.startsWith('و') && AMBIGUOUS_NUMBER_WORDS.has(prevNorm.slice(1))));

  if (!hasNumberWord) {
    if (prevIsAmbiguous) {
      return {
        leadingText: rawTokens.slice(0, ambCheckIdx).join(''),
        wordsText: prevTok,
        hasFakat: false,
        uncertainPhrase: prevTok,
      };
    }
    return null;
  }

  // Determine exact boundary inside rawTokens from earliest collected token (idx + 1)
  let firstTokIdx = idx + 1;
  while (firstTokIdx < rawTokens.length && /^\s+$/.test(rawTokens[firstTokIdx])) {
    firstTokIdx++;
  }
  // If earliest token is bare conjunction "و", keep it in leadingText
  while (firstTokIdx < rawTokens.length && normWordToken(rawTokens[firstTokIdx]) === 'و') {
    firstTokIdx++;
    while (firstTokIdx < rawTokens.length && /^\s+$/.test(rawTokens[firstTokIdx])) {
      firstTokIdx++;
    }
  }
  if (firstTokIdx >= rawTokens.length) return null;

  let leading = rawTokens.slice(0, firstTokIdx).join('');
  const tailSliceTokens = rawTokens.slice(firstTokIdx);
  const firstWord = tailSliceTokens[0] || '';
  const firstNorm = normWordToken(firstWord);
  if (
    firstNorm.startsWith('و') &&
    firstNorm.length > 2 &&
    isRecognizedNumberWordToken(firstNorm.slice(1)) &&
    !SINGLE_NUM_WORD_VALUES[firstNorm]
  ) {
    leading += 'و';
    tailSliceTokens[0] = firstWord.slice(1);
  }

  const wordsSlice = tailSliceTokens.join('').trim();
  if (!wordsSlice) return null;

  if (prevIsAmbiguous) {
    return {
      leadingText: rawTokens.slice(0, ambCheckIdx).join(''),
      wordsText: `${prevTok} ${wordsSlice}`,
      hasFakat: false,
      uncertainPhrase: `${prevTok} ${wordsSlice}`,
    };
  }

  let hasFakat = false;
  if (/(?:^|\s)فقط\s*$/u.test(leading)) {
    leading = leading.replace(/فقط\s*$/u, '');
    hasFakat = true;
  }

  return {
    leadingText: leading,
    wordsText: wordsSlice,
    hasFakat,
  };
}

/**
 * Detects, verifies, and normalizes all financial amounts across free prose and official letters.
 * Assumes Phase-A sensitive entities (book numbers, dates, employee IDs, staff names) are already masked
 * using \uE000P...\uE001 so they can NEVER be mistaken for financial amounts.
 */
export function processFinancialAmountsInText(input: string): FinancialProcessResult {
  if (!input || !input.trim()) {
    return { text: input, changed: false, warnings: [], appliedRules: [] };
  }

  let out = input;
  const warnings = new Set<string>();
  const rules = new Set<string>();
  const stashedHandled: string[] = [];

  const stashHandled = (val: string): string => {
    const i = stashedHandled.push(val) - 1;
    return `\uE020F${i}\uE021`;
  };

  // ── Pass 1: Both Digits AND Words explicitly paired with a currency ──
  // 1A-paren: "(400,000) دينار? (فقط? <words> <currency>? لا غير?)"
  const digitsBeforeParenWordsRx = new RegExp(
    `(\\(\\s*${NUM_TOKEN_RX}\\s*\\)|${NUM_TOKEN_RX})(?:\\s+(${CURRENCY_CANONICAL_RX}))?\\s*\\(\\s*(?:فقط\\s+)?([\\p{Script=Arabic}\\s]+?)\\s*(?:(${CURRENCY_CANONICAL_RX})\\s*)?(?:لا\\s+غير\\s*)?\\)`,
    'gu',
  );

  out = out.replace(digitsBeforeParenWordsRx, (fullMatch: string, numRawMatched: string, cur1: string, parenWords: string, parenCur: string) => {
    if (isProtectedPlaceholder(fullMatch)) return fullMatch;
    const numRaw = String(numRawMatched).replace(/[()]/g, '').trim();
    const currencyRaw = cur1 || parenCur;
    if (!currencyRaw) return fullMatch;
    const rawWordsCandidate = (parenWords || '').trim();
    if (!rawWordsCandidate) return fullMatch;

    const numVal = parseNumString(numRaw);
    const wordsVal = arabicWordsToNumber(rawWordsCandidate);
    if (numVal === null) return fullMatch;

    const wordTokens = rawWordsCandidate.split(/\s+/).filter(Boolean);
    const hasNumericWord = wordTokens.some((w: string) => isRecognizedNumberWordToken(w));
    const hasAmbiguousWord = wordTokens.some((w: string) => AMBIGUOUS_NUMBER_WORDS.has(normWordToken(w)));
    if (!hasNumericWord && !hasAmbiguousWord) return fullMatch;

    if (wordsVal === null || hasAmbiguousWord) {
      warnings.add(
        `تنبيه مالي: تعذر التحقق من تطابق المبلغ المكتوب بالأرقام (${formatMoneyDigits(numRaw)}) مع الصياغة اللفظية «${rawWordsCandidate}»؛ يرجى المراجعة قبل الاعتماد.`,
      );
      return stashHandled(fullMatch);
    }

    if (!approxEqualMoney(numVal, wordsVal)) {
      warnings.add(
        `تنبيه مالي: المبلغ المكتوب بالأرقام (${formatMoneyDigits(numRaw)}) يختلف عن المبلغ المكتوب بالحروف (${rawWordsCandidate} = ${formatMoneyDigits(String(wordsVal))})؛ يرجى تصحيح الاختلاف يدوياً.`,
      );
      return stashHandled(fullMatch);
    }

    const formatted = formatUnifiedFinancialAmount(
      normalizeNumericInput(numRaw),
      canonicalCurrencyLabel(currencyRaw),
    );
    if (!formatted) return stashHandled(fullMatch);
    if (formatted !== fullMatch) {
      rules.add('تنسيق المبلغ بالأرقام والحروف');
    }
    return stashHandled(formatted);
  });

  // 1A-inline: "(400,000) أربعمائة ألف دينار [وخمسون سنتاً]" (only number words directly between digits and currency)
  const digitsBeforeInlineWordsRx = new RegExp(
    `(\\(\\s*${NUM_TOKEN_RX}\\s*\\)|${NUM_TOKEN_RX})\\s+((?:[\\p{Script=Arabic}]+\\s+){1,12})(${CURRENCY_CANONICAL_RX})(?:\\s+(و[\\p{Script=Arabic}\\s]+?\\s+(?:فلساً|فلسا|فلس|سنتاً|سنتا|سنت)))?(?:\\s+لا\\s+غير)?`,
    'gu',
  );

  out = out.replace(digitsBeforeInlineWordsRx, (fullMatch: string, numRawMatched: string, rawWordsSpan: string, currencyRaw: string, fracClause?: string) => {
    if (isProtectedPlaceholder(fullMatch)) return fullMatch;
    const numRaw = String(numRawMatched).replace(/[()]/g, '').trim();
    const rawWordsCandidate = rawWordsSpan.replace(/^فقط\s+/u, '').trim();
    if (!rawWordsCandidate) return fullMatch;

    const wordTokens = rawWordsCandidate.split(/\s+/).filter(Boolean);
    const allTokensAreNumericOrConj = wordTokens.every((w: string) => {
      const nw = normWordToken(w);
      return (
        nw === 'و' ||
        isRecognizedNumberWordToken(w) ||
        AMBIGUOUS_NUMBER_WORDS.has(nw)
      );
    });
    if (!allTokensAreNumericOrConj) return fullMatch;

    const numVal = parseNumString(numRaw);
    const wordsForParse = fracClause
      ? `${rawWordsCandidate} ${currencyRaw} ${String(fracClause).trim()}`
      : rawWordsCandidate;
    const wordsVal = arabicWordsToNumber(wordsForParse);
    if (numVal === null) return fullMatch;

    const hasAmbiguousWord = wordTokens.some((w: string) => AMBIGUOUS_NUMBER_WORDS.has(normWordToken(w)));
    if (wordsVal === null || hasAmbiguousWord) {
      warnings.add(
        `تنبيه مالي: تعذر التحقق من تطابق المبلغ المكتوب بالأرقام (${formatMoneyDigits(numRaw)}) مع الصياغة اللفظية «${wordsForParse}»؛ يرجى المراجعة قبل الاعتماد.`,
      );
      return stashHandled(fullMatch);
    }

    if (!approxEqualMoney(numVal, wordsVal)) {
      warnings.add(
        `تنبيه مالي: المبلغ المكتوب بالأرقام (${formatMoneyDigits(numRaw)}) يختلف عن المبلغ المكتوب بالحروف (${wordsForParse} = ${formatMoneyDigits(String(wordsVal))})؛ يرجى تصحيح الاختلاف يدوياً.`,
      );
      return stashHandled(fullMatch);
    }

    const formatted = formatUnifiedFinancialAmount(
      normalizeNumericInput(numRaw),
      canonicalCurrencyLabel(currencyRaw),
    );
    if (!formatted) return stashHandled(fullMatch);
    if (formatted !== fullMatch) {
      rules.add('تنسيق المبلغ بالأرقام والحروف');
    }
    return stashHandled(formatted);
  });

  // 1B: Words before parenthesized digits: "(فقط)? <words> <currency> (لا غير)? (400,000)"
  const wordsBeforeDigitsRx = new RegExp(
    `([^\\n\\uE000\\uE001\\uE020\\uE021]+?)\\s+(${CURRENCY_CANONICAL_RX})(?:\\s+لا\\s+غير)?\\s*\\(\\s*(${NUM_TOKEN_RX})(?:\\s*${CURRENCY_CANONICAL_RX})?\\s*\\)`,
    'gu',
  );

  out = out.replace(wordsBeforeDigitsRx, (fullMatch, prefixChunk, currencyRaw, numRaw) => {
    const extracted = extractTrailingArabicNumberWords(prefixChunk);
    if (!extracted) return fullMatch;
    if (extracted.uncertainPhrase) {
      warnings.add(
        `تنبيه مالي: تعذر التحقق من تطابق الصياغة التقريبية «${extracted.uncertainPhrase}» مع (${formatMoneyDigits(numRaw)})؛ يرجى تحديد المبلغ بدقة.`,
      );
      return stashHandled(fullMatch);
    }

    const numVal = parseNumString(numRaw);
    const wordsVal = arabicWordsToNumber(extracted.wordsText);
    if (numVal === null || wordsVal === null) {
      warnings.add(
        `تنبيه مالي: تعذر التحقق من تطابق المبلغ «${extracted.wordsText}» مع (${formatMoneyDigits(numRaw)})؛ يرجى المراجعة.`,
      );
      return stashHandled(fullMatch);
    }

    if (!approxEqualMoney(numVal, wordsVal)) {
      warnings.add(
        `تنبيه مالي: المبلغ المكتوب بالأرقام (${formatMoneyDigits(numRaw)}) يختلف عن المبلغ المكتوب بالحروف (${extracted.wordsText} = ${formatMoneyDigits(String(wordsVal))})؛ يرجى تصحيح الاختلاف يدوياً.`,
      );
      return stashHandled(fullMatch);
    }

    const formatted = formatUnifiedFinancialAmount(
      normalizeNumericInput(numRaw),
      canonicalCurrencyLabel(currencyRaw),
    );
    rules.add('تنسيق المبلغ بالأرقام والحروف');
    return `${extracted.leadingText}${stashHandled(formatted)}`;
  });

  // ── Pass 2: Digits ONLY + Currency -> add Arabic words ──
  const digitsOnlyCurrencyRx = new RegExp(
    `(\\(\\s*${NUM_TOKEN_RX}\\s*\\)|${NUM_TOKEN_RX})\\s+(${CURRENCY_CANONICAL_RX})`,
    'gu',
  );

  out = out.replace(digitsOnlyCurrencyRx, (fullMatch, numRawMatched, currencyRaw) => {
    if (isProtectedPlaceholder(fullMatch)) return fullMatch;
    const numRaw = String(numRawMatched).replace(/[()]/g, '').trim();
    const cleanDigits = normalizeNumericInput(numRaw);
    const formatted = formatUnifiedFinancialAmount(
      cleanDigits,
      canonicalCurrencyLabel(currencyRaw),
    );
    if (!formatted) {
      warnings.add(
        `تنبيه مالي: قيمة المبلغ (${numRaw}) غير صالحة أو غير واضحة؛ يرجى مراجعته.`,
      );
      return stashHandled(fullMatch);
    }
    rules.add('إضافة تفقيط المبلغ المالي بالحروف');
    return stashHandled(formatted);
  });

  // ── Pass 3: Words ONLY + Currency -> add digits ──
  // Matches any segment up to a currency keyword on the same line (outside stashed tokens)
  const wordsOnlyCurrencyRx = new RegExp(
    `([^\\n\\uE000\\uE001\\uE020\\uE021]+?)\\s+(${CURRENCY_CANONICAL_RX})(?:\\s+لا\\s+غير)?`,
    'gu',
  );

  out = out.replace(wordsOnlyCurrencyRx, (fullMatch, prefixChunk, currencyRaw) => {
    const extracted = extractTrailingArabicNumberWords(prefixChunk);
    if (!extracted) {
      // Check if an ambiguous quantifier precedes currency (e.g. "بمبلغ غير محدد دينار")
      const ambMatch = prefixChunk.match(
        /(?:بمبلغ|مبلغ(?:اً)?(?:\s+قدره)?|قدره|قدرها|بقيمة|بسعر|سلفة(?:\s+قدرها)?|مكافأة(?:\s+قدرها)?)\s+([^\n،.()]+)$/u,
      );
      if (ambMatch && ambMatch[1] && !/[\uE000\uE020]/.test(ambMatch[1])) {
        const suspect = ambMatch[1].trim();
        if (suspect && !/^(?:من|في|إلى|على|بالعملة)$/.test(suspect)) {
          warnings.add(
            `تنبيه مالي: تعذر تحديد قيمة المبلغ المذكور قبل «${currencyRaw}» (${suspect})؛ يرجى كتابته بالأرقام أو بصياغة واضحة.`,
          );
        }
      }
      return fullMatch;
    }

    if (extracted.uncertainPhrase) {
      warnings.add(
        `تنبيه مالي: قيمة المبلغ «${extracted.uncertainPhrase} ${currencyRaw}» تقريبية أو غير محددة بدقة؛ يرجى كتابة المبلغ بصورة واضحة ودقيقة.`,
      );
      return stashHandled(fullMatch);
    }

    const parsedVal = arabicWordsToNumber(extracted.wordsText);
    if (parsedVal === null) {
      warnings.add(
        `تنبيه مالي: قيمة المبلغ المكتوب بالحروف «${extracted.wordsText}» غير واضحة أو تحتمل التباساً؛ يرجى مراجعتها.`,
      );
      return stashHandled(fullMatch);
    }

    const formatted = formatUnifiedFinancialAmount(
      parsedVal,
      canonicalCurrencyLabel(currencyRaw),
    );
    if (!formatted) return stashHandled(fullMatch);

    rules.add('إضافة القيمة الرقمية للمبلغ المكتوب بالحروف');
    return `${extracted.leadingText}${stashHandled(formatted)}`;
  });

  // ── Pass 4: Financial cue + bare digits WITHOUT any currency nearby ──
  // Strictly avoids book numbers, dates, employee IDs, durations because only explicit financial cues match
  const bareFinancialCueRx = new RegExp(
    `(?:بمبلغ|المبلغ|مبلغ(?:اً)?(?:\\s+قدره|\\s+مالي(?:\\s+قدره)?)?|مكافأة(?:\\s+مالية)?(?:\\s+قدرها)?|سلفة(?:\\s+مالية)?(?:\\s+قدرها)?|بقيمة|بسعر|بكلفة)\\s+(?:قدره\\s+|قدرها\\s+)?\\(?\\s*(${NUM_TOKEN_RX})\\s*\\)?(?!\\s*(?:${CURRENCY_CANONICAL_RX}|[\\p{Script=Arabic}]+\\s+${CURRENCY_CANONICAL_RX}|يوم|أيام|ايام|شهر|أشهر|سنة|كتاب|كتب|نسخة|نسخ|قطعة|قطع|شخص|أشخاص|منتسب|منتسبين|درجة))`,
    'gu',
  );

  out = out.replace(bareFinancialCueRx, (fullMatch, numRaw) => {
    if (isProtectedPlaceholder(fullMatch)) return fullMatch;
    warnings.add(
      `تنبيه مالي: ورد مبلغ (${formatMoneyDigits(numRaw)}) دون تحديد نوع العملة (مثل: دينار أو دولار)؛ يرجى تحديد العملة بوضوح.`,
    );
    return fullMatch;
  });

  // Unstash handled financial tokens
  out = out.replace(/\uE020F(\d+)\uE021/g, (_m, idx) => stashedHandled[Number(idx)] ?? '');

  return {
    text: out,
    changed: out !== input,
    warnings: Array.from(warnings),
    appliedRules: Array.from(rules),
  };
}
