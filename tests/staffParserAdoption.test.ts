import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeStaffDirectory,
  normalizeAndConfirmStaffDirectory,
  parseCanonicalStaffList,
} from '../src/lib/staffParser.ts';
import { parseStaffList } from '../src/lib/retrieval.ts';
import {
  parseStaffDirectory,
  resolveStaffMentions,
} from '../src/lib/assistantEngine.ts';
import { resolveStaffSelection } from '../src/lib/templateEngine.ts';
import {
  extractPrivateStaffDelta,
  mergeStaffWithPrecedence,
} from '../src/lib/userSync.ts';
import { runCentralVerificationGate } from '../src/lib/verificationGate.ts';

describe('Canonical Staff Parser & Cross-Section Adoption', () => {
  const MIXED_RAW = [
    'الاء احمد جاسب محمد / الرقم الوظيفي (٣٤١٧٦)',
    'مرتضى عبد الأمير جواد جمال الدين | 486 | مؤكد',
    'علي طالب موسى جاسم , 547 , مؤكد',
    'سهام احمد خضير عباس / الرقم الوظيفي (۳۴۲۱۳)',
    'سهام احمد علي موسى / الرقم الوظيفي (34213)',
    'اكرام كاظم طالب مكطوف / الرقم الوظيفي (/)',
    'سجاد علي محمد جاسم / الرقم الوظيفي (بلا)',
    'عبد اللـ حسين علي | 99123 | مؤكد',
  ].join('\n');

  it('parses pipe, comma, and Arabic / الرقم الوظيفي (...) formats consistently in retrieval and assistantEngine', () => {
    const a = parseCanonicalStaffList(MIXED_RAW);
    const b = parseStaffList(MIXED_RAW);
    const c = parseStaffDirectory(MIXED_RAW);

    assert.equal(a.length, 8);
    assert.deepEqual(a, b);
    assert.deepEqual(a, c);

    // Arabic-Indic and Persian digits normalized to ASCII
    assert.equal(a[0].name, 'الاء احمد جاسب محمد');
    assert.equal(a[0].employeeId, '34176');
    assert.equal(a[0].status, 'مؤكد');
    assert.equal(a[0].needsReview, false);

    // Pipe & comma formats still work cleanly
    assert.equal(a[1].employeeId, '486');
    assert.equal(a[1].needsReview, false);
    assert.equal(a[2].employeeId, '547');
    assert.equal(a[2].needsReview, false);

    // Duplicate IDs across mixed Persian/ASCII digits automatically flagged
    assert.equal(a[3].employeeId, '34213');
    assert.equal(a[3].status, 'تحقق_الرقم_مكرر');
    assert.equal(a[3].needsReview, true);
    assert.equal(a[4].employeeId, '34213');
    assert.equal(a[4].status, 'تحقق_الرقم_مكرر');
    assert.equal(a[4].needsReview, true);

    // Missing IDs marked properly without fabricating IDs
    assert.equal(a[5].employeeId, '');
    assert.equal(a[5].needsReview, true);
    assert.equal(a[6].employeeId, '');
    assert.equal(a[6].needsReview, true);

    // Truncated name token flagged for review
    assert.equal(a[7].needsReview, true);
  });

  it('analyzes and normalizes directory while preserving unverified records for human review', () => {
    const analysis = analyzeStaffDirectory(MIXED_RAW);
    assert.equal(analysis.totalCount, 8);
    assert.equal(analysis.confirmedCount, 3);
    assert.equal(analysis.reviewCount, 5);
    assert.deepEqual(analysis.duplicateIds, ['34213']);
    assert.equal(analysis.missingIdCount, 2);
    assert.equal(analysis.truncatedCount, 1);

    const normalized = normalizeAndConfirmStaffDirectory(MIXED_RAW);
    assert.equal(normalized.confirmedCount, 3);
    assert.equal(normalized.flaggedCount, 5);
    assert.ok(normalized.normalizedRaw.includes('الاء احمد جاسب محمد | 34176 | مؤكد'));
    assert.ok(normalized.normalizedRaw.includes('سهام احمد خضير عباس | 34213 | تحقق_الرقم_مكرر'));
    assert.ok(normalized.normalizedRaw.includes('اكرام كاظم طالب مكطوف |  | بدون رقم وظيفي'));
    assert.ok(normalized.normalizedRaw.includes('عبد اللـ حسين علي | 99123 | بحاجة_مراجعة_الاسم'));
  });

  it('propagates parsed / الرقم الوظيفي (...) entries across userSync, assistantEngine, templateEngine, and verificationGate', () => {
    const rawRef = 'الاء احمد جاسب محمد / الرقم الوظيفي (٣٤١٧٦)\nسهام احمد خضير عباس / الرقم الوظيفي (34213)\nسهام احمد علي موسى / الرقم الوظيفي (34213)';
    const privAttempt = 'الاء احمد جاسب محمد | 99999 | مؤكد\nحسين كريم مهدي | 77889 | مؤكد';
    const merged = mergeStaffWithPrecedence(rawRef, privAttempt);
    assert.equal(merged.conflicts.length, 1);
    assert.equal(merged.conflicts[0].winner, 'reference');
    assert.ok(merged.acceptedPrivateRaw.includes('77889'));

    const delta = extractPrivateStaffDelta(
      'الاء احمد جاسب محمد | 34176 | مؤكد\nحسين كريم مهدي | 77889 | مؤكد',
      rawRef,
    );
    assert.equal(delta.includes('34176'), false);
    assert.equal(delta.includes('77889'), true);

    const entries = parseStaffList(rawRef);
    const resolvedConfirmed = resolveStaffSelection('34176', entries);
    assert.ok(resolvedConfirmed);
    assert.equal(resolvedConfirmed.name, 'الاء احمد جاسب محمد');

    const resolvedDuplicate = resolveStaffSelection('34213', entries);
    assert.equal(resolvedDuplicate, null);

    const mention = resolveStaffMentions('إيفاد الاء احمد جاسب محمد إلى بغداد', rawRef);
    assert.equal(mention.confirmedMatches.length, 1);
    assert.equal(mention.confirmedMatches[0].matched?.employeeId, '34176');

    const gateBlocked = runCentralVerificationGate({
      source: 'manual',
      intent: 'refine',
      text: 'يرجى إيفاد السيدة (سهام احمد خضير عباس / الرقم الوظيفي (34213)) إلى النجف.',
      rawNames: rawRef,
    });
    assert.equal(gateBlocked.passed, false);
    assert.equal(gateBlocked.status, 'needs_clarification');
  });
});
