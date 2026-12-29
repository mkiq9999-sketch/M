import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarDays,
  calculateInclusiveReturnDate,
  formatCalendarDate,
  formatDurationArabic,
  getBaghdadNow,
  inclusiveDaysBetween,
  isValidCalendarDate,
  resolveBaghdadDates,
} from '../src/lib/baghdadTime.ts';

// Fixed reference instant: Monday 2026-12-28 09:00 UTC === 12:00 Asia/Baghdad
const REF_DATE = new Date('2026-12-28T09:00:00Z');

describe('baghdadTime — clock & calendar utilities', () => {
  it('computes Baghdad local time accurately from UTC reference', () => {
    const now = getBaghdadNow(REF_DATE);
    assert.deepEqual(
      {
        year: now.year,
        month: now.month,
        day: now.day,
        weekdayIndex: now.weekdayIndex,
        weekdayName: now.weekdayName,
        hour: now.hour,
        minute: now.minute,
        dateFormatted: now.dateFormatted,
        timeFormatted: now.timeFormatted,
        isoDate: now.isoDate,
        timezone: now.timezone,
      },
      {
        year: 2026,
        month: 12,
        day: 28,
        weekdayIndex: 1,
        weekdayName: 'الإثنين',
        hour: 12,
        minute: 0,
        dateFormatted: '28/12/2026',
        timeFormatted: '12:00',
        isoDate: '2026-12-28',
        timezone: 'Asia/Baghdad',
      },
    );
  });

  it('validates calendar dates including leap years', () => {
    assert.equal(isValidCalendarDate(2024, 2, 29), true);
    assert.equal(isValidCalendarDate(2026, 2, 29), false);
    assert.equal(isValidCalendarDate(2026, 2, 31), false);
    assert.equal(isValidCalendarDate(2026, 12, 31), true);
    assert.equal(isValidCalendarDate(2026, 13, 1), false);
  });

  it('formats calendar dates as DD/MM/YYYY without suffix', () => {
    assert.equal(formatCalendarDate(2026, 1, 5), '05/01/2026');
    assert.equal(formatCalendarDate(2026, 12, 28), '28/12/2026');
  });

  it('adds calendar days across month and year boundaries', () => {
    const plus4 = addCalendarDays({ year: 2026, month: 12, day: 28 }, 4);
    assert.equal(plus4.dateFormatted, '01/01/2027');
    assert.equal(plus4.weekdayName, 'الجمعة');
  });

  it('calculates inclusive days between dates', () => {
    assert.equal(inclusiveDaysBetween('2026-12-28', '2026-12-28'), 1);
    assert.equal(inclusiveDaysBetween('2026-12-28', '2026-12-29'), 2);
    assert.equal(inclusiveDaysBetween('2026-12-28', '2026-12-30'), 3);
    assert.equal(inclusiveDaysBetween('2026-12-30', '2026-12-28'), -1);
  });

  it('formats Arabic dispatch durations', () => {
    assert.equal(formatDurationArabic(1), 'يوم واحد');
    assert.equal(formatDurationArabic(2), 'يومين');
    assert.equal(formatDurationArabic(3), 'ثلاثة أيام');
    assert.equal(formatDurationArabic(7), 'سبعة أيام');
    assert.equal(formatDurationArabic(12), '12 يوماً');
  });
});

describe('baghdadTime — dispatch return dates', () => {
  it('handles single-day dispatch with same-day return wording', () => {
    const calc = calculateInclusiveReturnDate('2026-12-28', 1);
    assert.equal(calc.sameDayReturn, true);
    assert.equal(calc.verificationPassed, true);
    assert.equal(calc.verifiedInclusiveDays, 1);
    assert.equal(calc.departure.dateFormatted, '28/12/2026');
    assert.equal(calc.returnDate.dateFormatted, '28/12/2026');
    assert.equal(calc.requiredWording, 'لمدة يوم واحد، والعودة في اليوم نفسه');
  });

  it('handles two-day dispatch inclusively (departure = day 1)', () => {
    const calc = calculateInclusiveReturnDate('2026-12-29', 2);
    assert.equal(calc.sameDayReturn, false);
    assert.equal(calc.verificationPassed, true);
    assert.equal(calc.verifiedInclusiveDays, 2);
    assert.equal(calc.returnDate.dateFormatted, '30/12/2026');
    assert.equal(calc.returnDate.weekdayName, 'الأربعاء');
    assert.equal(calc.requiredWording, 'لمدة يومين والعودة بتاريخ (30/12/2026)');
  });

  it('handles multi-day dispatch crossing year boundary', () => {
    const calc = calculateInclusiveReturnDate('2026-12-30', 5);
    assert.equal(calc.verifiedInclusiveDays, 5);
    assert.equal(calc.returnDate.dateFormatted, '03/01/2027');
    assert.equal(calc.returnDate.weekdayName, 'الأحد');
    assert.equal(calc.requiredWording, 'لمدة خمسة أيام والعودة بتاريخ (03/01/2027)');
  });
});

describe('baghdadTime — resolveBaghdadDates (Iraqi/Arabic expressions & conflicts)', () => {
  it('resolves "باجر" and two-day dispatch calculation', () => {
    const report = resolveBaghdadDates('إيفاد باجر لمدة يومين', REF_DATE);
    assert.equal(report.hasAmbiguity, false);
    assert.equal(report.hasConflict, false);
    assert.equal(report.hasInvalidDate, false);
    assert.equal(report.expressions.length, 1);
    assert.equal(report.expressions[0].dateFormatted, '29/12/2026');
    assert.equal(report.expressions[0].weekdayName, 'الثلاثاء');
    assert.equal(report.dispatch?.isDispatch, true);
    assert.equal(report.dispatch?.departure?.dateFormatted, '29/12/2026');
    assert.equal(report.dispatch?.returnDate?.dateFormatted, '30/12/2026');
    assert.equal(
      report.dispatch?.requiredWording,
      'لمدة يومين والعودة بتاريخ (30/12/2026)',
    );
    assert.equal(
      report.summaryLine,
      'باجر ← الثلاثاء 29/12/2026 | إيفاد: يومين · الذهاب الثلاثاء 29/12/2026 · العودة الأربعاء 30/12/2026',
    );
  });

  it('resolves "بعد باجر", "أمس", and "بعد 3 أيام"', () => {
    const baadBajer = resolveBaghdadDates('مباشرة بعد باجر', REF_DATE);
    assert.equal(baadBajer.expressions[0]?.dateFormatted, '30/12/2026');
    assert.equal(baadBajer.expressions[0]?.weekdayName, 'الأربعاء');

    const ams = resolveBaghdadDates('انفك أمس', REF_DATE);
    assert.equal(ams.expressions[0]?.dateFormatted, '27/12/2026');
    assert.equal(ams.expressions[0]?.weekdayName, 'الأحد');

    const after3 = resolveBaghdadDates('بعد 3 أيام', REF_DATE);
    assert.equal(after3.expressions[0]?.dateFormatted, '31/12/2026');
    assert.equal(after3.expressions[0]?.weekdayName, 'الخميس');
  });

  it('flags "الأسبوع القادم" and "نهاية الأسبوع" as ambiguous Iraqi ranges', () => {
    const nextWeek = resolveBaghdadDates('إيفاد الأسبوع القادم', REF_DATE);
    assert.equal(nextWeek.hasAmbiguity, true);
    assert.equal(nextWeek.expressions[0]?.rangeStart?.dateFormatted, '03/01/2027');
    assert.equal(nextWeek.expressions[0]?.rangeEnd?.dateFormatted, '07/01/2027');

    const weekend = resolveBaghdadDates('مهمة نهاية الأسبوع', REF_DATE);
    assert.equal(weekend.hasAmbiguity, true);
    assert.equal(weekend.expressions[0]?.rangeStart?.dateFormatted, '01/01/2027');
    assert.equal(weekend.expressions[0]?.rangeEnd?.dateFormatted, '02/01/2027');
  });

  it('detects weekday conflict against an explicit date', () => {
    const report = resolveBaghdadDates('يوم الجمعة الموافق 28/12/2026', REF_DATE);
    assert.equal(report.hasConflict, true);
    assert.equal(report.expressions[0]?.weekdayConflict, true);
    assert.equal(report.expressions[0]?.claimedWeekday, 'الجمعة');
    assert.equal(report.expressions[0]?.actualWeekday, 'الإثنين');
  });

  it('flags invalid calendar dates such as 31/02/2026', () => {
    const report = resolveBaghdadDates('بتاريخ 31/02/2026', REF_DATE);
    assert.equal(report.hasInvalidDate, true);
    assert.equal(report.expressions[0]?.kind, 'invalid');
    assert.equal(report.expressions[0]?.phrase, '31/02/2026');
  });

  it('detects dispatch duration vs date-range conflict', () => {
    const report = resolveBaghdadDates(
      'إيفاد لمدة 3 أيام من 28/12/2026 إلى 29/12/2026',
      REF_DATE,
    );
    assert.equal(report.dispatch?.conflict, true);
    assert.equal(report.dispatch?.verifiedInclusiveDays, 2);
    assert.equal(report.dispatch?.verificationPassed, false);
    assert.equal(
      report.dispatch?.requiredWording,
      'لمدة ثلاثة أيام والعودة بتاريخ (30/12/2026)',
    );
  });

  it('parses dates cleanly when accompanied by ق.ظ / ب.ظ abbreviations (not handled inside baghdadTime)', () => {
    const report = resolveBaghdadDates(
      'باشر بتاريخ 28/12/2026 (ق.ظ) وانفك بتاريخ 29/12/2026 (ب.ظ)',
      REF_DATE,
    );
    assert.deepEqual(
      report.expressions.map((e) => ({
        phrase: e.phrase,
        dateFormatted: e.dateFormatted,
        weekdayName: e.weekdayName,
      })),
      [
        { phrase: '28/12/2026', dateFormatted: '28/12/2026', weekdayName: 'الإثنين' },
        { phrase: '29/12/2026', dateFormatted: '29/12/2026', weekdayName: 'الثلاثاء' },
      ],
    );
    assert.equal(report.hasAmbiguity, false);
    assert.equal(report.hasConflict, false);
    assert.equal(report.hasInvalidDate, false);
  });
});
