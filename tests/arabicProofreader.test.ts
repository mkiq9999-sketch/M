import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  proofreadArabicOutput,
  proofreadFreeTextField,
  proofreadGeneratedLetter,
} from '../src/lib/arabicProofreader.ts';

describe('arabicProofreader — spelling, grammar, entities & protection', () => {
  it('corrects institutional typos, prepositions, hamzas, and ta marbuta', () => {
    const report = proofreadArabicOutput(
      'يرجي التفضل بلموافقه علي استلام كتاب جاكعة كربلا وتكليف المتزولي بلحضور',
    );
    assert.equal(report.changed, true);
    assert.equal(report.revertedForSafety, false);
    assert.equal(
      report.text,
      'يرجى التفضل بالموافقة على استلام كتاب جامعة كربلاء وتكليف المتولي بالحضور',
    );
    assert.equal(report.warnings.length, 0);
  });

  it('preserves protected staff tuples, employee IDs, book numbers, dates, and ق.ظ verbatim', () => {
    const input =
      'إشارة إلى كتابكم ذي العدد (125/م) في 28/12/2026، باشر السيد (أحمد حسن كاظم / الرقم الوظيفي (501)) بتاريخ 28/12/2026 (ق.ظ)';
    const report = proofreadArabicOutput(input);
    assert.equal(report.text, input);
    assert.equal(report.changed, false);
    assert.equal(report.revertedForSafety, false);
    assert.equal(report.protectedCount, 5);
  });

  it('preserves ب.ظ while fixing spacing, ASCII comma, and preposition', () => {
    const report = proofreadArabicOutput(
      'انفك من قسمنا بتاريخ 28/12/2026 (ب.ظ) , للتفضل بلعلم .',
    );
    assert.equal(report.changed, true);
    assert.equal(report.text, 'انفك من قسمنا بتاريخ 28/12/2026 (ب.ظ)، للتفضل بالعلم.');
    assert.equal(report.protectedCount, 2);
  });

  it('formats financial amounts and emits a warning on digits-vs-words mismatch', () => {
    const report = proofreadArabicOutput(
      'بمبلغ قدره 500000 دينار، وسبق صرف مبلغ (250,000) ثلاثمائة ألف دينار',
    );
    assert.equal(report.changed, true);
    assert.equal(
      report.text,
      'بمبلغ قدره (500,000) خمسمائة ألف دينار، وسبق صرف مبلغ (250,000) ثلاثمائة ألف دينار',
    );
    assert.equal(report.warnings.length, 1);
    assert.equal(report.warnings[0].includes('250,000'), true);
    assert.equal(report.warnings[0].includes('300,000'), true);
  });

  it('proofreadFreeTextField strips trailing punctuation when requested without adding a period', () => {
    const out = proofreadFreeTextField(
      'المشاركه في المحفل القراني في محافظه كربلا.',
      [],
      true,
    );
    assert.equal(out, 'المشاركة في المحفل القرآني في محافظة كربلاء');
  });

  it('proofreadGeneratedLetter polishes grammar and adds terminal period', () => {
    const report = proofreadGeneratedLetter(
      'يرجي التفضل بلموافقه علي ايفاد الموظف الي محافظه النجف الاشرف لمدة يومان',
    );
    assert.equal(report.changed, true);
    assert.equal(report.revertedForSafety, false);
    assert.equal(
      report.text,
      'يرجى التفضل بالموافقة على إيفاد الموظف إلى محافظة النجف الأشرف لمدة يومين.',
    );
  });

  it('returns empty or whitespace strings unchanged', () => {
    const report = proofreadArabicOutput('   ');
    assert.equal(report.text, '   ');
    assert.equal(report.changed, false);
    assert.equal(report.revertedForSafety, false);
  });
});
