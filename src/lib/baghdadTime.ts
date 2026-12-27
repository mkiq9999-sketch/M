export const BAGHDAD_TIMEZONE = 'Asia/Baghdad';

export const ARABIC_WEEKDAYS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

export type ArabicWeekday = (typeof ARABIC_WEEKDAYS)[number];

export interface BaghdadNow {
  year: number;
  month: number;
  day: number;
  weekdayIndex: number; // 0 = Sunday ... 6 = Saturday
  weekdayName: ArabicWeekday;
  hour: number;
  minute: number;
  second: number;
  dateFormatted: string; // DD/MM/YYYY (no trailing م)
  timeFormatted: string; // HH:MM
  isoDate: string; // YYYY-MM-DD
  timezone: typeof BAGHDAD_TIMEZONE;
  timestampUtc: string;
}

export interface ResolvedDateExpression {
  kind: 'relative' | 'explicit' | 'range' | 'ambiguous' | 'invalid';
  phrase: string;
  label: string;
  dateFormatted?: string; // DD/MM/YYYY
  weekdayName?: ArabicWeekday;
  isoDate?: string;
  rangeStart?: { dateFormatted: string; weekdayName: ArabicWeekday };
  rangeEnd?: { dateFormatted: string; weekdayName: ArabicWeekday };
  weekend?: {
    friday: { dateFormatted: string; weekdayName: ArabicWeekday };
    saturday: { dateFormatted: string; weekdayName: ArabicWeekday };
  };
  alternatives?: Array<{ dateFormatted: string; weekdayName: ArabicWeekday; note: string }>;
  ambiguous?: boolean;
  ambiguityReason?: string;
  weekdayConflict?: boolean;
  claimedWeekday?: ArabicWeekday;
  actualWeekday?: ArabicWeekday;
  note?: string;
}

export interface DispatchCalculation {
  isDispatch: boolean;
  durationDays: number;
  durationPhrase: string;
  departure?: {
    dateFormatted: string;
    weekdayName: ArabicWeekday;
    isoDate: string;
  };
  returnDate?: {
    dateFormatted: string;
    weekdayName: ArabicWeekday;
    isoDate: string;
  };
  sameDayReturn: boolean;
  verifiedInclusiveDays?: number;
  verificationPassed?: boolean;
  requiredWording: string;
  conflict?: boolean;
  conflictMessage?: string;
  missingDeparture?: boolean;
}

export interface DateResolutionReport {
  now: BaghdadNow;
  expressions: ResolvedDateExpression[];
  dispatch: DispatchCalculation | null;
  hasAmbiguity: boolean;
  hasConflict: boolean;
  hasInvalidDate: boolean;
  promptBlock: string;
  summaryLine: string;
}

const WEEKDAY_MAP: Record<string, number> = {
  الاحد: 0,
  احد: 0,
  الاثنين: 1,
  اثنين: 1,
  الثلاثاء: 2,
  ثلاثاء: 2,
  الاربعاء: 3,
  اربعاء: 3,
  الخميس: 4,
  خميس: 4,
  الجمعه: 5,
  جمعه: 5,
  السبت: 6,
  سبت: 6,
};

const EN_WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const ARABIC_NUMBER_WORDS: Record<string, number> = {
  واحد: 1,
  واحده: 1,
  يوم: 1,
  يومين: 2,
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
  احد: 11,
  اثنا: 12,
  اربعه_عشر: 14,
  اسبوع: 7,
  اسبوعين: 14,
  شهر: 30,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toWesternDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function normalizeToken(s: string): string {
  return toWesternDigits(s)
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/چ/g, 'ج')
    .trim();
}

export function formatCalendarDate(year: number, month: number, day: number): string {
  return `${pad2(day)}/${pad2(month)}/${year}`;
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function getCalendarWeekday(year: number, month: number, day: number): {
  weekdayIndex: number;
  weekdayName: ArabicWeekday;
} {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const weekdayIndex = dt.getUTCDay();
  return {
    weekdayIndex,
    weekdayName: ARABIC_WEEKDAYS[weekdayIndex],
  };
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function addCalendarDays(
  base: { year: number; month: number; day: number },
  deltaDays: number,
): {
  year: number;
  month: number;
  day: number;
  weekdayIndex: number;
  weekdayName: ArabicWeekday;
  dateFormatted: string;
  isoDate: string;
} {
  const dt = new Date(Date.UTC(base.year, base.month - 1, base.day + deltaDays));
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  const weekdayIndex = dt.getUTCDay();
  return {
    year,
    month,
    day,
    weekdayIndex,
    weekdayName: ARABIC_WEEKDAYS[weekdayIndex],
    dateFormatted: formatCalendarDate(year, month, day),
    isoDate: toIsoDate(year, month, day),
  };
}

export function parseIsoCalendarDate(isoDate: string): {
  year: number;
  month: number;
  day: number;
} | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return { year, month, day };
}

/**
 * Inclusive calendar day count between two ISO dates (counts both departure and return days).
 * Example: 2026-12-27 to 2026-12-27 => 1; 2026-12-27 to 2026-12-28 => 2; 2026-12-27 to 2026-12-29 => 3.
 */
export function inclusiveDaysBetween(startIso: string, endIso: string): number | null {
  const start = parseIsoCalendarDate(startIso);
  const end = parseIsoCalendarDate(endIso);
  if (!start || !end) return null;
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  return Math.round((endMs - startMs) / 86_400_000) + 1;
}

/**
 * Formats dispatch duration in natural Iraqi administrative Arabic.
 */
export function formatDurationArabic(days: number): string {
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومين';
  const words: Record<number, string> = {
    3: 'ثلاثة أيام',
    4: 'أربعة أيام',
    5: 'خمسة أيام',
    6: 'ستة أيام',
    7: 'سبعة أيام',
    8: 'ثمانية أيام',
    9: 'تسعة أيام',
    10: 'عشرة أيام',
  };
  if (words[days]) return words[days];
  return `${days} ${days <= 10 ? 'أيام' : 'يوماً'}`;
}

/**
 * Authoritative dispatch return-date calculator.
 * Rule: returnDate = departureDate + (durationDays - 1)
 * Verifies programmatically that inclusiveDaysBetween(departureDate, returnDate) === durationDays.
 */
export function calculateInclusiveReturnDate(
  departureIso: string,
  durationDays: number,
): {
  departure: { dateFormatted: string; weekdayName: ArabicWeekday; isoDate: string };
  returnDate: { dateFormatted: string; weekdayName: ArabicWeekday; isoDate: string };
  sameDayReturn: boolean;
  verifiedInclusiveDays: number;
  verificationPassed: boolean;
  durationPhrase: string;
  requiredWording: string;
} {
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) {
    throw new Error(`Invalid dispatch duration: ${durationDays}`);
  }
  const parsed = parseIsoCalendarDate(departureIso);
  if (!parsed) {
    throw new Error(`Invalid departure date: ${departureIso}`);
  }
  const dep = addCalendarDays(parsed, 0);
  const ret = addCalendarDays(parsed, durationDays - 1);
  const verifiedInclusiveDays = inclusiveDaysBetween(dep.isoDate, ret.isoDate) ?? 0;
  const verificationPassed = verifiedInclusiveDays === durationDays;
  const durationPhrase = formatDurationArabic(durationDays);
  const sameDayReturn = durationDays === 1;
  const requiredWording = sameDayReturn
    ? `لمدة يوم واحد، والعودة في اليوم نفسه`
    : `لمدة ${durationPhrase} والعودة بتاريخ (${ret.dateFormatted})`;

  return {
    departure: {
      dateFormatted: dep.dateFormatted,
      weekdayName: dep.weekdayName,
      isoDate: dep.isoDate,
    },
    returnDate: {
      dateFormatted: ret.dateFormatted,
      weekdayName: ret.weekdayName,
      isoDate: ret.isoDate,
    },
    sameDayReturn,
    verifiedInclusiveDays,
    verificationPassed,
    durationPhrase,
    requiredWording,
  };
}

/**
 * Returns the exact current date and time in Asia/Baghdad from the system clock.
 * Never caches, never uses server local timezone or UTC date directly.
 */
export function getBaghdadNow(referenceDate: Date = new Date()): BaghdadNow {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BAGHDAD_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(referenceDate);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  // Some ICU builds emit "24" for midnight when hour12:false
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const weekdayIndex = EN_WEEKDAY_TO_INDEX[map.weekday] ?? getCalendarWeekday(year, month, day).weekdayIndex;

  return {
    year,
    month,
    day,
    weekdayIndex,
    weekdayName: ARABIC_WEEKDAYS[weekdayIndex],
    hour,
    minute,
    second,
    dateFormatted: formatCalendarDate(year, month, day),
    timeFormatted: `${pad2(hour)}:${pad2(minute)}`,
    isoDate: toIsoDate(year, month, day),
    timezone: BAGHDAD_TIMEZONE,
    timestampUtc: referenceDate.toISOString(),
  };
}

function parseArabicCount(token: string): number | null {
  const n = normalizeToken(token);
  if (/^\d+$/.test(n)) {
    const val = Number(n);
    if (val >= 0 && val <= 365) return val;
  }
  return ARABIC_NUMBER_WORDS[n] ?? null;
}

function lookupWeekday(token: string): number | null {
  const n = normalizeToken(token);
  return WEEKDAY_MAP[n] ?? null;
}

/**
 * In Iraq, the official week starts on Sunday (0) and workdays are Sunday–Thursday (0–4).
 * The official weekend (نهاية الأسبوع) is Friday (5) and Saturday (6).
 */
function getNextIraqiWeek(now: BaghdadNow) {
  const daysToNextSunday = 7 - now.weekdayIndex; // Sunday(0)->7, Mon(1)->6, ..., Sat(6)->1
  const sun = addCalendarDays(now, daysToNextSunday);
  const thu = addCalendarDays(now, daysToNextSunday + 4);
  const fri = addCalendarDays(now, daysToNextSunday + 5);
  const sat = addCalendarDays(now, daysToNextSunday + 6);
  return { sun, thu, fri, sat, daysToNextSunday };
}

function getCurrentIraqiWeekend(now: BaghdadNow) {
  // Upcoming (or current) Friday & Saturday of the current Iraqi week
  let daysToFriday: number;
  if (now.weekdayIndex <= 5) {
    daysToFriday = 5 - now.weekdayIndex;
  } else {
    // Today is Saturday (6): yesterday was Friday (-1) and today is Saturday (0)
    daysToFriday = -1;
  }
  const friday = addCalendarDays(now, daysToFriday);
  const saturday = addCalendarDays(now, daysToFriday + 1);
  return { friday, saturday };
}

/**
 * Resolves all natural Arabic/Iraqi temporal expressions and explicit dates
 * found inside a user's request text using the live Asia/Baghdad clock.
 */
export function resolveBaghdadDates(
  userText: string,
  referenceDate: Date = new Date(),
): DateResolutionReport {
  const now = getBaghdadNow(referenceDate);
  const rawWestern = toWesternDigits(userText);
  const text = normalizeToken(userText);
  const expressions: ResolvedDateExpression[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (key: string, expr: ResolvedDateExpression) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    expressions.push(expr);
  };

  // 1) Keep track of spans matched by multi-word expressions so shorter rules don't double-match.
  let masked = text;
  const maskMatch = (regex: RegExp, handler: (m: RegExpExecArray) => void) => {
    let m: RegExpExecArray | null;
    const globalRe = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
    const replacements: Array<[number, number]> = [];
    while ((m = globalRe.exec(masked)) !== null) {
      handler(m);
      replacements.push([m.index, m.index + m[0].length]);
    }
    if (replacements.length > 0) {
      let result = '';
      let cursor = 0;
      for (const [start, end] of replacements) {
        result += masked.slice(cursor, start) + ' '.repeat(end - start);
        cursor = end;
      }
      result += masked.slice(cursor);
      masked = result;
    }
  };

  // 2) Explicit dates with optional preceding weekday (check consistency!)
  // Support: (يوم)? (الأحد|...) (الموافق)? DD/MM/YYYY or YYYY-MM-DD
  const weekdayAlt = '(?:السبت|الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه|سبت|احد|اثنين|ثلاثاء|اربعاء|خميس|جمعه)';

  // Match DD/MM/YYYY or DD-MM-YYYY with optional weekday before it
  maskMatch(
    new RegExp(`(?:(?:يوم\\s+)?(${weekdayAlt})(?:\\s+الموافق)?\\s+)?(?<![\\d/\\-])(\\d{1,2})[/\\-](\\d{1,2})[/\\-](\\d{4})(?:\\s*م)?(?![\\d/\\-])`, 'g'),
    (m) => {
      const claimedRaw = m[1];
      const day = Number(m[2]);
      const month = Number(m[3]);
      const year = Number(m[4]);
      if (!isValidCalendarDate(year, month, day)) {
        pushUnique(`invalid:${m[2]}/${m[3]}/${m[4]}`, {
          kind: 'invalid',
          phrase: m[0].trim(),
          label: 'تاريخ غير صالح',
          note: `التاريخ (${m[2]}/${m[3]}/${m[4]}) غير موجود في التقويم الميلادي.`,
        });
        return;
      }
      const { weekdayIndex, weekdayName } = getCalendarWeekday(year, month, day);
      const formatted = formatCalendarDate(year, month, day);
      const claimedIdx = claimedRaw ? lookupWeekday(claimedRaw) : null;
      const conflict = claimedIdx !== null && claimedIdx !== weekdayIndex;
      pushUnique(`explicit:${formatted}`, {
        kind: 'explicit',
        phrase: m[0].trim(),
        label: conflict ? 'تاريخ صريح مع تعارض في اسم اليوم' : 'تاريخ صريح تم التحقق منه',
        dateFormatted: formatted,
        weekdayName,
        isoDate: toIsoDate(year, month, day),
        weekdayConflict: conflict,
        claimedWeekday: claimedIdx !== null ? ARABIC_WEEKDAYS[claimedIdx] : undefined,
        actualWeekday: weekdayName,
        note: conflict
          ? `اسم اليوم المذكور (${ARABIC_WEEKDAYS[claimedIdx]}) لا يطابق التاريخ (${formatted})، واليوم الفعلي الصحيح هو (${weekdayName}). نبّه المستخدم ولا تصحح التاريخ تلقائياً.`
          : `مطابق: يوم ${weekdayName} الموافق (${formatted}).`,
      });
    },
  );

  // Match ISO explicit dates YYYY-MM-DD or YYYY/MM/DD
  maskMatch(
    new RegExp(`(?:(?:يوم\\s+)?(${weekdayAlt})(?:\\s+الموافق)?\\s+)?(?<![\\d/\\-])(\\d{4})[/\\-](\\d{1,2})[/\\-](\\d{1,2})(?:\\s*م)?(?![\\d/\\-])`, 'g'),
    (m) => {
      const claimedRaw = m[1];
      const year = Number(m[2]);
      const month = Number(m[3]);
      const day = Number(m[4]);
      if (!isValidCalendarDate(year, month, day)) {
        pushUnique(`invalid:${m[2]}-${m[3]}-${m[4]}`, {
          kind: 'invalid',
          phrase: m[0].trim(),
          label: 'تاريخ غير صالح',
          note: `التاريخ (${m[2]}-${m[3]}-${m[4]}) غير موجود في التقويم الميلادي.`,
        });
        return;
      }
      const { weekdayIndex, weekdayName } = getCalendarWeekday(year, month, day);
      const formatted = formatCalendarDate(year, month, day);
      const claimedIdx = claimedRaw ? lookupWeekday(claimedRaw) : null;
      const conflict = claimedIdx !== null && claimedIdx !== weekdayIndex;
      pushUnique(`explicit:${formatted}`, {
        kind: 'explicit',
        phrase: m[0].trim(),
        label: conflict ? 'تاريخ صريح مع تعارض في اسم اليوم' : 'تاريخ صريح تم التحقق منه',
        dateFormatted: formatted,
        weekdayName,
        isoDate: toIsoDate(year, month, day),
        weekdayConflict: conflict,
        claimedWeekday: claimedIdx !== null ? ARABIC_WEEKDAYS[claimedIdx] : undefined,
        actualWeekday: weekdayName,
        note: conflict
          ? `اسم اليوم المذكور (${ARABIC_WEEKDAYS[claimedIdx]}) لا يطابق التاريخ (${formatted})، واليوم الفعلي الصحيح هو (${weekdayName}). نبّه المستخدم ولا تصحح التاريخ تلقائياً.`
          : `مطابق: يوم ${weekdayName} الموافق (${formatted}).`,
      });
    },
  );

  // 3) "يوم [الاسم] من الأسبوع القادم" (always unambiguous in next Iraqi week Sun–Sat)
  maskMatch(
    new RegExp(`(?<![\\p{L}])(?:يوم\\s+)?(${weekdayAlt})\\s+(?:من\\s+|في\\s+)?الاسبوع\\s+(?:القادم|الجاي|المقبل|الاتي)(?![\\p{L}])`, 'gu'),
    (m) => {
      const targetIdx = lookupWeekday(m[1]);
      if (targetIdx === null) return;
      const nextWeek = getNextIraqiWeek(now);
      const target = addCalendarDays(now, nextWeek.daysToNextSunday + targetIdx);
      pushUnique(`nextweek_day:${target.isoDate}`, {
        kind: 'relative',
        phrase: m[0].trim(),
        label: `يوم ${target.weekdayName} من الأسبوع القادم`,
        dateFormatted: target.dateFormatted,
        weekdayName: target.weekdayName,
        isoDate: target.isoDate,
      });
    },
  );

  // 4) "يوم [الاسم] القادم / الجاي / المقبل"
  maskMatch(
    new RegExp(`(?<![\\p{L}])(?:يوم\\s+)?(${weekdayAlt})\\s+(?:القادم|الجاي|المقبل|الاتي)(?![\\p{L}])`, 'gu'),
    (m) => {
      const targetIdx = lookupWeekday(m[1]);
      if (targetIdx === null) return;

      const rawDelta = (targetIdx - now.weekdayIndex + 7) % 7;
      const delta = rawDelta === 0 ? 7 : rawDelta;
      const nearest = addCalendarDays(now, delta);

      // In Iraq, the week starts on Sunday (0).
      // For a weekday strictly later in the CURRENT Iraqi week (e.g. today=Monday, "الخميس القادم"),
      // "القادم" can mean either THIS week's Thursday or NEXT week's Thursday.
      // For Sunday (0), both definitions yield the exact same date on every day of the week.
      const nextWeek = getNextIraqiWeek(now);
      const inNextWeek = addCalendarDays(now, nextWeek.daysToNextSunday + targetIdx);
      const isAmbiguous = inNextWeek.isoDate !== nearest.isoDate;

      pushUnique(`upcoming_day:${nearest.isoDate}:${isAmbiguous}`, {
        kind: 'relative',
        phrase: m[0].trim(),
        label: `يوم ${nearest.weekdayName} القادم`,
        dateFormatted: nearest.dateFormatted,
        weekdayName: nearest.weekdayName,
        isoDate: nearest.isoDate,
        ambiguous: isAmbiguous,
        ambiguityReason: isAmbiguous
          ? `التعبير "${m[0].trim()}" قد يقصد ${nearest.weekdayName} الأقرب (${nearest.dateFormatted}) أو ${inNextWeek.weekdayName} من الأسبوع القادم (${inNextWeek.dateFormatted}).`
          : undefined,
        alternatives: isAmbiguous
          ? [
              { dateFormatted: nearest.dateFormatted, weekdayName: nearest.weekdayName, note: 'الأقرب في هذا الأسبوع' },
              { dateFormatted: inNextWeek.dateFormatted, weekdayName: inNextWeek.weekdayName, note: 'في الأسبوع القادم' },
            ]
          : undefined,
      });
    },
  );

  // 5) "يوم [الاسم] الماضي / السابق / الفائت / اللي فات"
  maskMatch(
    new RegExp(`(?<![\\p{L}])(?:يوم\\s+)?(${weekdayAlt})\\s+(?:الماضي|السابق|الفائت|اللي\\s+فات)(?![\\p{L}])`, 'gu'),
    (m) => {
      const targetIdx = lookupWeekday(m[1]);
      if (targetIdx === null) return;
      const rawDelta = (now.weekdayIndex - targetIdx + 7) % 7;
      const delta = rawDelta === 0 ? 7 : rawDelta;
      const target = addCalendarDays(now, -delta);
      pushUnique(`past_day:${target.isoDate}`, {
        kind: 'relative',
        phrase: m[0].trim(),
        label: `يوم ${target.weekdayName} الماضي`,
        dateFormatted: target.dateFormatted,
        weekdayName: target.weekdayName,
        isoDate: target.isoDate,
      });
    },
  );

  // 6) "نهاية الأسبوع القادم" and "نهاية الأسبوع" (Iraqi weekend: Friday & Saturday)
  maskMatch(/(?<![\p{L}])(?:عطله\s+)?نهايه\s+الاسبوع\s+(?:القادم|الجاي|المقبل)(?![\p{L}])/gu, (m) => {
    const nextWeek = getNextIraqiWeek(now);
    pushUnique(`next_weekend:${nextWeek.fri.isoDate}`, {
      kind: 'ambiguous',
      phrase: m[0].trim(),
      label: 'نهاية الأسبوع القادم (العطلة العراقية)',
      rangeStart: { dateFormatted: nextWeek.fri.dateFormatted, weekdayName: nextWeek.fri.weekdayName },
      rangeEnd: { dateFormatted: nextWeek.sat.dateFormatted, weekdayName: nextWeek.sat.weekdayName },
      weekend: {
        friday: { dateFormatted: nextWeek.fri.dateFormatted, weekdayName: nextWeek.fri.weekdayName },
        saturday: { dateFormatted: nextWeek.sat.dateFormatted, weekdayName: nextWeek.sat.weekdayName },
      },
      ambiguous: true,
      ambiguityReason: `نهاية الأسبوع القادم في العراق تشمل يومي الجمعة (${nextWeek.fri.dateFormatted}) والسبت (${nextWeek.sat.dateFormatted}). حدد إن كان المقصود الجمعة أم السبت أم اليومين معاً.`,
      alternatives: [
        { dateFormatted: nextWeek.fri.dateFormatted, weekdayName: nextWeek.fri.weekdayName, note: 'الجمعة' },
        { dateFormatted: nextWeek.sat.dateFormatted, weekdayName: nextWeek.sat.weekdayName, note: 'السبت' },
      ],
    });
  });

  maskMatch(/(?<![\p{L}])(?:عطله\s+)?نهايه\s+(?:هذا\s+|هال)?الاسبوع(?:\s+الحالي)?(?![\p{L}])/gu, (m) => {
    const we = getCurrentIraqiWeekend(now);
    pushUnique(`weekend:${we.friday.isoDate}`, {
      kind: 'ambiguous',
      phrase: m[0].trim(),
      label: 'نهاية الأسبوع (الجمعة والسبت في العراق)',
      rangeStart: { dateFormatted: we.friday.dateFormatted, weekdayName: we.friday.weekdayName },
      rangeEnd: { dateFormatted: we.saturday.dateFormatted, weekdayName: we.saturday.weekdayName },
      weekend: {
        friday: { dateFormatted: we.friday.dateFormatted, weekdayName: we.friday.weekdayName },
        saturday: { dateFormatted: we.saturday.dateFormatted, weekdayName: we.saturday.weekdayName },
      },
      ambiguous: true,
      ambiguityReason: `نهاية الأسبوع الرسمية في العراق تشمل يومي الجمعة (${we.friday.dateFormatted}) والسبت (${we.saturday.dateFormatted}). وضّح إن كان المقصود يوم الجمعة أم السبت أم اليومين معاً.`,
      alternatives: [
        { dateFormatted: we.friday.dateFormatted, weekdayName: we.friday.weekdayName, note: 'الجمعة' },
        { dateFormatted: we.saturday.dateFormatted, weekdayName: we.saturday.weekdayName, note: 'السبت' },
      ],
    });
  });

  // 7) Standalone "الأسبوع القادم" (without a specific weekday) -> range + ambiguity
  maskMatch(/(?<![\p{L}])(?:خلال\s+|في\s+)?الاسبوع\s+(?:القادم|الجاي|المقبل|الاتي)(?![\p{L}])/gu, (m) => {
    const nw = getNextIraqiWeek(now);
    pushUnique(`next_week:${nw.sun.isoDate}`, {
      kind: 'ambiguous',
      phrase: m[0].trim(),
      label: 'الأسبوع القادم (الدوام العراقي)',
      rangeStart: { dateFormatted: nw.sun.dateFormatted, weekdayName: nw.sun.weekdayName },
      rangeEnd: { dateFormatted: nw.thu.dateFormatted, weekdayName: nw.thu.weekdayName },
      weekend: {
        friday: { dateFormatted: nw.fri.dateFormatted, weekdayName: nw.fri.weekdayName },
        saturday: { dateFormatted: nw.sat.dateFormatted, weekdayName: nw.sat.weekdayName },
      },
      ambiguous: true,
      ambiguityReason: `الأسبوع القادم يمتد من الأحد (${nw.sun.dateFormatted}) إلى الخميس (${nw.thu.dateFormatted}) (مع عطلة الجمعة والسبت ${nw.fri.dateFormatted} - ${nw.sat.dateFormatted}). إذا كان الكتاب يتطلب تاريخاً محدداً فيُرجى طلب تحديد اليوم المطلوب.`,
    });
  });

  // 8) "بعد باجر" / "بعد غد" / "بعد بكرة" / "بعد يومين" (+2)
  maskMatch(/(?<![\p{L}])(?:و|ف)?(?:بعد\s+باجر|بعد\s+غد|بعد\s+بكره|عقب\s+باجر|بعد\s+يومين|خلال\s+يومين)(?![\p{L}])/gu, (m) => {
    const target = addCalendarDays(now, 2);
    pushUnique(`rel:+2`, {
      kind: 'relative',
      phrase: m[0].trim(),
      label: 'بعد يومين (بعد باجر)',
      dateFormatted: target.dateFormatted,
      weekdayName: target.weekdayName,
      isoDate: target.isoDate,
    });
  });

  // 9) "بعد N أيام" / "بعد [كلمة رقم] أيام" / "بعد أسبوع" / "بعد أسبوعين"
  maskMatch(/(?<![\p{L}])(?:و|ف)?بعد\s+(اسبوعين|اسبوع|\d{1,3}|واحد|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع|عشره|عشر)(?:\s+(?:ايام|يوم|يوما))?(?![\p{L}])/gu, (m) => {
    const count = parseArabicCount(m[1]);
    if (count === null) return;
    const target = addCalendarDays(now, count);
    pushUnique(`rel:+${count}`, {
      kind: 'relative',
      phrase: m[0].trim(),
      label: `بعد ${count === 7 ? 'أسبوع' : count === 14 ? 'أسبوعين' : `${count} أيام`}`,
      dateFormatted: target.dateFormatted,
      weekdayName: target.weekdayName,
      isoDate: target.isoDate,
    });
  });

  // 10) "قبل يومين" / "أول أمس" / "أول البارحة" (-2)
  maskMatch(/(?<![\p{L}])(?:و|ف)?(?:قبل\s+يومين|اول\s+امس|اول\s+البارحه|اول\s+بارحه)(?![\p{L}])/gu, (m) => {
    const target = addCalendarDays(now, -2);
    pushUnique(`rel:-2`, {
      kind: 'relative',
      phrase: m[0].trim(),
      label: 'قبل يومين (أول أمس)',
      dateFormatted: target.dateFormatted,
      weekdayName: target.weekdayName,
      isoDate: target.isoDate,
    });
  });

  // 11) "قبل N أيام" / "قبل أسبوع" / "قبل أسبوعين"
  maskMatch(/(?<![\p{L}])(?:و|ف)?قبل\s+(اسبوعين|اسبوع|\d{1,3}|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع|عشره|عشر)(?:\s+(?:ايام|يوم|يوما))?(?![\p{L}])/gu, (m) => {
    const count = parseArabicCount(m[1]);
    if (count === null) return;
    const target = addCalendarDays(now, -count);
    pushUnique(`rel:-${count}`, {
      kind: 'relative',
      phrase: m[0].trim(),
      label: `قبل ${count === 7 ? 'أسبوع' : count === 14 ? 'أسبوعين' : `${count} أيام`}`,
      dateFormatted: target.dateFormatted,
      weekdayName: target.weekdayName,
      isoDate: target.isoDate,
    });
  });

  // 12) "باجر" / "غداً" / "يوم غد" / "بكرة" (+1) — strict word boundaries prevent matching inside "بغداد"!
  maskMatch(/(?<![\p{L}])(?:و|ف)?(?:يوم\s+غد|باجر|غدا|بكره)(?![\p{L}])/gu, (m) => {
    const target = addCalendarDays(now, 1);
    pushUnique(`rel:+1`, {
      kind: 'relative',
      phrase: m[0].trim().replace(/^[وف](?=باجر|غدا|بكره|يوم)/, ''),
      label: 'غداً (باجر)',
      dateFormatted: target.dateFormatted,
      weekdayName: target.weekdayName,
      isoDate: target.isoDate,
    });
  });

  // 13) "أمس" / "البارحة" (-1) — strict word boundaries prevent matching inside "خامس" or "لامس"!
  maskMatch(/(?<![\p{L}])(?:و|ف)?(?:امس|البارحه|البارح)(?![\p{L}])/gu, (m) => {
    const target = addCalendarDays(now, -1);
    pushUnique(`rel:-1`, {
      kind: 'relative',
      phrase: m[0].trim().replace(/^[وف](?=امس|البارح)/, ''),
      label: 'أمس (اليوم السابق)',
      dateFormatted: target.dateFormatted,
      weekdayName: target.weekdayName,
      isoDate: target.isoDate,
    });
  });

  // 14) "اليوم" (ignore idiomatic phrases like "اليوم نفسه", "اليوم التالي", "اليوم الاول", "من اليوم نفسه")
  const filteredForToday = masked
    .replace(/(?:في\s+)?اليوم\s+نفسه/g, '              ')
    .replace(/اليوم\s+(?:التالي|السابق|الاول|الاخير)/g, '             ');

  if (/(?:^|[\s،,.;:()\-])اليوم(?:$|[\s،,.;:()\-])/.test(filteredForToday)) {
    pushUnique('rel:0', {
      kind: 'relative',
      phrase: 'اليوم',
      label: 'اليوم الحالي',
      dateFormatted: now.dateFormatted,
      weekdayName: now.weekdayName,
      isoDate: now.isoDate,
    });
  }

  // Silence unused variable notice while ensuring rawWestern was available for debugging if needed
  void rawWestern;

  // 15) Dispatch / Official Trip (إيفاد) inclusive duration & return-date calculation
  const dispatch = resolveDispatchDuration(text, expressions);

  const hasAmbiguity = expressions.some((e) => e.ambiguous);
  const hasConflict =
    expressions.some((e) => e.weekdayConflict) || Boolean(dispatch?.conflict);
  const hasInvalidDate = expressions.some((e) => e.kind === 'invalid');

  const promptBlock = buildDatePromptBlock(now, expressions, dispatch);
  const summaryLine = buildDateSummaryLine(expressions, dispatch);

  return {
    now,
    expressions,
    dispatch,
    hasAmbiguity,
    hasConflict,
    hasInvalidDate,
    promptBlock,
    summaryLine,
  };
}

function extractDispatchDurationDays(normalizedText: string): number | null {
  // Explicit 1-day phrases
  if (/(?:لمده|بمده|مده)?\s*(?:يوم\s+واحد|ليوم\s+واحد|اليوم\s+فقط|لهذا\s+اليوم\s+فقط|يوما\s+واحدا)/.test(normalizedText)) {
    return 1;
  }

  // "لمدة يومين" / "بمدة يومين" / "مدة يومين" / "ليومين" / "إيفاد ... يومين"
  if (/(?:لمده|بمده|مده)\s+(?:يومين|يومان)/.test(normalizedText) || /(?:^|[\s،,])ليومين(?:$|[\s،,.])/.test(normalizedText)) {
    return 2;
  }

  // "لمدة اسبوعين" / "لمدة اسبوع"
  if (/(?:لمده|بمده|مده)\s+اسبوعين/.test(normalizedText) || /(?:^|[\s،,])لاسبوعين(?:$|[\s،,.])/.test(normalizedText)) {
    return 14;
  }
  if (/(?:لمده|بمده|مده)\s+اسبوع(?:$|[\s،,.])/.test(normalizedText) || /(?:^|[\s،,])لاسبوع(?:$|[\s،,.])/.test(normalizedText)) {
    return 7;
  }

  // "لمدة N أيام / يوم / يوماً" or "لمدة ثلاثة أيام" ... "لمدة عشرة أيام"
  const numWordAlt = '(\\d{1,3}|واحد|يومين|يومان|اثنين|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع|عشره|عشر)';
  const explicitDur = normalizedText.match(
    new RegExp(`(?:لمده|بمده|مده)\\s+${numWordAlt}(?:\\s+(?:ايام|يوم|يوما))?`),
  );
  if (explicitDur) {
    const count = parseArabicCount(explicitDur[1]);
    if (count && count >= 1 && count <= 365) return count;
  }

  // Short Iraqi dispatch phrasing without "لمدة", e.g., "ايفاد باجر ثلاثة أيام" or "ايفاد يوم 27/12/2026 اربعة ايام"
  // Guard: never match "بعد X أيام" or "قبل X أيام" (those are offsets, not durations!)
  const cleanedNoOffsets = normalizedText
    .replace(/(?:بعد|قبل)\s+(?:\d{1,3}|يومين|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع|عشره|عشر)(?:\s+(?:ايام|يوم|يوما))?/g, ' ')
    .replace(/(?:بعد|قبل)\s+(?:اسبوعين|اسبوع)/g, ' ');

  if (/(?:^|[\s،,])يومين(?:$|[\s،,.])/.test(cleanedNoOffsets)) {
    return 2;
  }

  const looseDur = cleanedNoOffsets.match(
    new RegExp(`(?:^|[\\s،,])${numWordAlt}\\s+(?:ايام|يوم|يوما)(?:$|[\\s،,.])`),
  );
  if (looseDur) {
    const count = parseArabicCount(looseDur[1]);
    if (count && count >= 1 && count <= 365) return count;
  }

  return null;
}

export function resolveDispatchDuration(
  normalizedText: string,
  expressions: ResolvedDateExpression[],
): DispatchCalculation | null {
  const isDispatch = /(?:ايفاد|موفد|موفدين|سفر\s+رسمي)/.test(normalizedText);
  if (!isDispatch) return null;

  const durationDays = extractDispatchDurationDays(normalizedText);
  const concreteDates = expressions.filter(
    (e) =>
      e.isoDate &&
      e.dateFormatted &&
      e.weekdayName &&
      e.kind !== 'invalid' &&
      !e.rangeStart,
  );

  // Explicit range case: user wrote BOTH start and end dates AND a duration (e.g., من 27/12/2026 إلى 30/12/2026 لمدة ثلاثة أيام)
  const hasRangeConnector = /(?:(?<![\p{L}])من\s+[\d\p{L}\/\-]+\s*(?:يوم\s+[\p{L}]+\s+)?(?:الي|حتى|لغايه)|لغايه\s+\S|حتى\s+(?:تاريخ|يوم))/u.test(normalizedText);
  if (durationDays !== null && concreteDates.length >= 2 && hasRangeConnector) {
    const sorted = concreteDates.slice().sort((a, b) => (a.isoDate! < b.isoDate! ? -1 : 1));
    const depExpr = sorted[0];
    const retExpr = sorted[sorted.length - 1];
    const calc = calculateInclusiveReturnDate(depExpr.isoDate!, durationDays);
    const actualInclusive = inclusiveDaysBetween(depExpr.isoDate!, retExpr.isoDate!) ?? 0;

    if (actualInclusive !== durationDays) {
      return {
        isDispatch: true,
        durationDays,
        durationPhrase: calc.durationPhrase,
        departure: calc.departure,
        returnDate: {
          dateFormatted: retExpr.dateFormatted!,
          weekdayName: retExpr.weekdayName!,
          isoDate: retExpr.isoDate!,
        },
        sameDayReturn: actualInclusive === 1,
        verifiedInclusiveDays: actualInclusive,
        verificationPassed: false,
        requiredWording: calc.requiredWording,
        conflict: true,
        conflictMessage: `تعارض في مدة الإيفاد: المدة المطلوبة (${calc.durationPhrase} = ${durationDays} أيام)، بينما الفترة من (${depExpr.dateFormatted}) إلى (${retExpr.dateFormatted}) تشمل (${actualInclusive}) أيام مع احتساب الذهاب والعودة. تاريخ العودة المطابق لمدة (${calc.durationPhrase}) هو يوم ${calc.returnDate.weekdayName} (${calc.returnDate.dateFormatted}).`,
      };
    }

    return {
      isDispatch: true,
      durationDays,
      durationPhrase: calc.durationPhrase,
      departure: calc.departure,
      returnDate: calc.returnDate,
      sameDayReturn: calc.sameDayReturn,
      verifiedInclusiveDays: calc.verifiedInclusiveDays,
      verificationPassed: calc.verificationPassed,
      requiredWording: calc.requiredWording,
    };
  }

  if (durationDays === null) return null;

  if (concreteDates.length === 0) {
    return {
      isDispatch: true,
      durationDays,
      durationPhrase: formatDurationArabic(durationDays),
      sameDayReturn: durationDays === 1,
      requiredWording:
        durationDays === 1
          ? 'لمدة يوم واحد، والعودة في اليوم نفسه'
          : `لمدة ${formatDurationArabic(durationDays)} والعودة بتاريخ (يُحدد بعد معرفة تاريخ الذهاب)`,
      missingDeparture: true,
    };
  }

  // Pick departure date: prefer the earliest explicit/relative non-ambiguous date
  const dep = concreteDates[0];
  const calc = calculateInclusiveReturnDate(dep.isoDate!, durationDays);

  return {
    isDispatch: true,
    durationDays,
    durationPhrase: calc.durationPhrase,
    departure: calc.departure,
    returnDate: calc.returnDate,
    sameDayReturn: calc.sameDayReturn,
    verifiedInclusiveDays: calc.verifiedInclusiveDays,
    verificationPassed: calc.verificationPassed,
    requiredWording: calc.requiredWording,
  };
}

export function buildDatePromptBlock(
  now: BaghdadNow,
  expressions: ResolvedDateExpression[],
  dispatch: DispatchCalculation | null = null,
): string {
  const nextWeek = getNextIraqiWeek(now);
  const currentWeekend = getCurrentIraqiWeekend(now);
  const tomorrow = addCalendarDays(now, 1);
  const dayAfter = addCalendarDays(now, 2);
  const yesterday = addCalendarDays(now, -1);

  const lines: string[] = [
    `المرجع الزمني الرسمي المعتمد حالياً (حسب ساعة النظام الفعلية بتوقيت ${BAGHDAD_TIMEZONE} حصراً):`,
    `- اليوم الحالي: ${now.weekdayName} الموافق (${now.dateFormatted})، الساعة (${now.timeFormatted}) بتوقيت بغداد.`,
    `- أمس: ${yesterday.weekdayName} (${yesterday.dateFormatted}) | باجر/غداً: ${tomorrow.weekdayName} (${tomorrow.dateFormatted}) | بعد باجر/بعد يومين: ${dayAfter.weekdayName} (${dayAfter.dateFormatted}).`,
    `- نظام الأسبوع المعتمد في العراق: الدوام الرسمي من الأحد إلى الخميس، ونهاية الأسبوع (العطلة) الجمعة (${currentWeekend.friday.dateFormatted}) والسبت (${currentWeekend.saturday.dateFormatted}).`,
    `- الأسبوع القادم في العراق: من الأحد (${nextWeek.sun.dateFormatted}) إلى الخميس (${nextWeek.thu.dateFormatted})، وعطلة نهايته الجمعة (${nextWeek.fri.dateFormatted}) والسبت (${nextWeek.sat.dateFormatted}).`,
  ];

  if (expressions.length > 0) {
    lines.push('');
    lines.push('التعبيرات الزمنية والتواريخ المستخرجة والمحسوبة برمجياً من طلب المستخدم الحالي (ملزمة حرفياً ولا يُسمح بتغييرها أو تخمين غيرها):');
    for (const expr of expressions) {
      if (expr.kind === 'invalid') {
        lines.push(`- "${expr.phrase}": تاريخ غير صالح! ${expr.note ?? ''}`);
      } else if (expr.weekdayConflict) {
        lines.push(`- "${expr.phrase}": تعارض مؤكد! ${expr.note ?? ''}`);
      } else if (expr.kind === 'explicit') {
        lines.push(`- "${expr.phrase}": يوم ${expr.weekdayName} الموافق (${expr.dateFormatted}) [تاريخ صريح مؤكد].`);
      } else if (expr.ambiguous && expr.rangeStart && expr.rangeEnd) {
        lines.push(`- "${expr.phrase}" [غامض - اطلب توضيحاً قبل اعتماد تاريخ واحد]: ${expr.ambiguityReason ?? ''}`);
      } else if (expr.ambiguous) {
        lines.push(
          `- "${expr.phrase}" [يحتمل أكثر من معنى - اطلب توضيحاً قبل إعداد الكتاب]: ${expr.ambiguityReason ?? ''} الأقرب: ${expr.weekdayName} (${expr.dateFormatted}).`,
        );
      } else if (expr.dateFormatted && expr.weekdayName) {
        lines.push(`- "${expr.phrase}" => يوم ${expr.weekdayName} الموافق (${expr.dateFormatted}) [محسوب برمجياً ومطابق].`);
      }
    }
  }

  if (dispatch) {
    lines.push('');
    lines.push('حساب أيام الإيفاد وتاريخ العودة (محسوب ومتحقق منه برمجياً — يوم الذهاب يُحتسب اليوم الأول):');
    if (dispatch.conflict) {
      lines.push(`- تعارض مؤكد: ${dispatch.conflictMessage}`);
      lines.push('- نبّه المستخدم بوضوح في قسم "تنبيهات" ولا تصدر كتاباً بتاريخ أو مدة متعارضة.');
    } else if (dispatch.missingDeparture) {
      lines.push(`- المدة المطلوبة: ${dispatch.durationPhrase} (${dispatch.durationDays} يوم/أيام)، لكن تاريخ الذهاب غير محدد.`);
      lines.push('- اسأل المستخدم عن تاريخ الذهاب ولا تخمّن تاريخاً من عندك.');
    } else if (dispatch.departure && dispatch.returnDate) {
      lines.push(`- تاريخ الذهاب الفعلي (اليوم الأول): يوم ${dispatch.departure.weekdayName} الموافق (${dispatch.departure.dateFormatted}).`);
      lines.push(`- مدة الإيفاد المطلوبة: ${dispatch.durationPhrase} (${dispatch.durationDays}).`);
      lines.push(
        `- تاريخ العودة المحسوب (الذهاب + ${dispatch.durationDays - 1}): يوم ${dispatch.returnDate.weekdayName} الموافق (${dispatch.returnDate.dateFormatted}).`,
      );
      lines.push(
        `- التحقق البرمجي: عدد الأيام الشامل (من ${dispatch.departure.dateFormatted} إلى ${dispatch.returnDate.dateFormatted} مع احتساب اليومين) = ${dispatch.verifiedInclusiveDays} ${dispatch.verificationPassed ? 'مطابق تماماً' : 'غير مطابق'}.`,
      );
      lines.push(`- الصياغة الإلزامية داخل متن الكتاب: "${dispatch.requiredWording}".`);
    }
  }

  return lines.join('\n');
}

export function buildDateSummaryLine(
  expressions: ResolvedDateExpression[],
  dispatch: DispatchCalculation | null = null,
): string {
  const parts: string[] = [];

  if (expressions.length > 0) {
    parts.push(
      expressions
        .map((e) => {
          if (e.kind === 'invalid') return `${e.phrase} ← تاريخ غير صالح`;
          if (e.weekdayConflict) {
            return `${e.phrase} ← تعارض (${e.actualWeekday} وليس ${e.claimedWeekday})`;
          }
          if (e.rangeStart && e.rangeEnd) {
            return `${e.phrase} ← ${e.rangeStart.weekdayName} ${e.rangeStart.dateFormatted} إلى ${e.rangeEnd.weekdayName} ${e.rangeEnd.dateFormatted}`;
          }
          if (e.dateFormatted && e.weekdayName) {
            return `${e.phrase} ← ${e.weekdayName} ${e.dateFormatted}`;
          }
          return e.phrase;
        })
        .join(' · '),
    );
  }

  if (dispatch) {
    if (dispatch.conflict) {
      parts.push(
        `إيفاد: تعارض (${dispatch.durationPhrase} مقابل ${dispatch.verifiedInclusiveDays} أيام فعلية)`,
      );
    } else if (dispatch.missingDeparture) {
      parts.push(`إيفاد: ${dispatch.durationPhrase} (حدد تاريخ الذهاب)`);
    } else if (dispatch.departure && dispatch.returnDate) {
      parts.push(
        dispatch.sameDayReturn
          ? `إيفاد: يوم واحد · الذهاب والعودة ${dispatch.departure.weekdayName} ${dispatch.departure.dateFormatted}`
          : `إيفاد: ${dispatch.durationPhrase} · الذهاب ${dispatch.departure.weekdayName} ${dispatch.departure.dateFormatted} · العودة ${dispatch.returnDate.weekdayName} ${dispatch.returnDate.dateFormatted}`,
      );
    }
  }

  return parts.join(' | ');
}

export const DATE_RULES = `
قواعد الوقت والتاريخ (ملزمة ودقيقة):
- اعتمد فقط على "المرجع الزمني الرسمي المعتمد حالياً" بتوقيت Asia/Baghdad المرفق في هذه الرسالة، ولا تعتمد أبداً على أي تاريخ قديم من نماذج سابقة أو رسائل سابقة في المحادثة.
- حوّل كل تعبير زمني طبيعي في الطلب (اليوم، باجر، بعد باجر، بعد يومين، بعد 3 أيام، أمس، قبل يومين، يوم الأحد القادم...) إلى اسم اليوم والتاريخ الفعليين المحسوبين برمجياً، واكتبهما في الكتاب بالأسلوب الإداري العراقي مثل: يوم الإثنين الموافق (28/12/2026).
- تنسيق التاريخ المعتمد في الكتب: (DD/MM/YYYY) بدون حرف (م) بعد التاريخ مطلقاً.
- تحقق دائماً من تطابق اسم اليوم مع التاريخ المحسوب. إذا ورد تعارض بين اسم اليوم والتاريخ الصريح الذي ذكره المستخدم، فلا تصحح التاريخ من عندك بل نبّه المستخدم صراحةً في قسم "تنبيهات".
- إذا كان التعبير الزمني يحتمل أكثر من معنى (مثل: "الأسبوع القادم" دون تحديد يوم، أو "نهاية الأسبوع" دون تحديد الجمعة أم السبت، أو يوم من وسط الأسبوع قد يلتبس بين هذا الأسبوع والأسبوع القادم)، فاذكر الخيارات المحسوبة بدقة واطلب توضيحاً قصيراً قبل اعتماد تاريخ نهائي في الكتاب.
- إذا ذُكر تاريخ غير صالح تقويمياً (مثل 31/02/2026)، فنبه المستخدم ولا تصدر كتاباً بتاريخ خاطئ.

قواعد احتساب أيام الإيفاد وتاريخ العودة (ملزمة):
- يُحتسب يوم الذهاب بوصفه اليوم الأول من مدة الإيفاد. قاعدة الحساب العامة: تاريخ العودة = تاريخ الذهاب + (عدد أيام الإيفاد - 1).
- لا تحتسب يوم العودة يوماً إضافياً خارج مدة الإيفاد، ولا تضف يوماً إلى المدة.
- إذا كانت المدة يوماً واحداً ("اليوم فقط" أو "لمدة يوم واحد"): اكتب تاريخ الذهاب ثم: "لمدة يوم واحد، والعودة في اليوم نفسه".
- إذا كانت المدة يومين فأكثر: يجب أن يتضمن الكتاب (1) تاريخ الذهاب الفعلي، (2) مدة الإيفاد المطلوبة، (3) تاريخ العودة المحسوب برمجياً، بالصيغة المختصرة الدقيقة مثل: "لمدة يومين والعودة بتاريخ (29/12/2026)" (دون إضافة اسم اليوم أو كلمة "الموافق" بعد "بتاريخ").
- اعتمد حرفياً القيم الموجودة في قسم "حساب أيام الإيفاد وتاريخ العودة" ولا تعدلها أو تضف يوماً إليها.
`;
