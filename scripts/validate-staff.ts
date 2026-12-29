/**
 * Staff Directory Validator
 * Parses server/data/staff-directory.txt (skipping blank lines and # comments)
 * and reports all data-quality issues requiring human review:
 *   1. Truncated names containing "اللـ"
 *   2. Duplicate employee numbers (listing each conflicting group)
 *   3. Entries whose status is not "مؤكد"
 *   4. Malformed lines (missing separator, empty name, or empty employee number)
 *
 * Exits with code 1 if any issue is found, or 0 if clean.
 * NEVER modifies the staff directory file or guesses/completes any data.
 */
import fs from 'node:fs';
import path from 'node:path';

interface ParsedEntry {
  lineNumber: number;
  name: string;
  employeeId: string;
  status: string;
  raw: string;
}

const DEFAULT_STAFF_FILE = path.resolve(
  process.cwd(),
  'server',
  'data',
  'staff-directory.txt',
);

const targetPath = process.argv[2]
  ? path.resolve(process.cwd(), process.argv[2])
  : DEFAULT_STAFF_FILE;

if (!fs.existsSync(targetPath)) {
  console.error(`خطأ: ملف دليل المنتسبين غير موجود: ${targetPath}`);
  process.exit(1);
}

const content = fs.readFileSync(targetPath, 'utf-8');
const lines = content.split(/\r?\n/);

const entries: ParsedEntry[] = [];
const missingIdEntries: ParsedEntry[] = [];
const malformedLines: Array<{ lineNumber: number; raw: string; reason: string }> = [];

lines.forEach((rawLine, index) => {
  const lineNumber = index + 1;
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith('#')) return;

  const parts = trimmed.split('|').map((p) => p.trim());
  if (parts.length < 3) {
    malformedLines.push({
      lineNumber,
      raw: trimmed,
      reason: `عدد الأعمدة غير صحيح (${parts.length} بدلاً من 3 بصيغة: الاسم | الرقم الوظيفي | الحالة)`,
    });
    return;
  }

  const name = parts[0] ?? '';
  const employeeId = parts[1] ?? '';
  const status = parts.slice(2).join(' | ').trim();

  if (!name) {
    malformedLines.push({ lineNumber, raw: trimmed, reason: 'الاسم فارغ' });
    return;
  }
  if (!status) {
    malformedLines.push({ lineNumber, raw: trimmed, reason: 'حقل الحالة فارغ' });
    return;
  }
  if (!employeeId) {
    if (status === 'بدون رقم وظيفي' || status === 'غير محدد') {
      const rec: ParsedEntry = { lineNumber, name, employeeId: '', status, raw: trimmed };
      entries.push(rec);
      missingIdEntries.push(rec);
      return;
    }
    malformedLines.push({ lineNumber, raw: trimmed, reason: 'الرقم الوظيفي فارغ' });
    return;
  }

  entries.push({ lineNumber, name, employeeId, status, raw: trimmed });
});

// 1. Truncated names containing "اللـ" or "الـ..."
const truncatedEntries = entries.filter(
  (e) => e.name.includes('اللـ') || e.name.includes('الـ...'),
);

// 2. Duplicate employee numbers (only among entries that have an employeeId)
const byEmployeeId = new Map<string, ParsedEntry[]>();
for (const e of entries) {
  if (!e.employeeId) continue;
  const list = byEmployeeId.get(e.employeeId) ?? [];
  list.push(e);
  byEmployeeId.set(e.employeeId, list);
}
const duplicateGroups = Array.from(byEmployeeId.entries())
  .filter(([, group]) => group.length > 1)
  .sort((a, b) => Number(a[0]) - Number(b[0]));

// 3. Entries whose status is not "مؤكد"
const nonConfirmedEntries = entries.filter((e) => e.status !== 'مؤكد');

const totalIssues =
  truncatedEntries.length +
  duplicateGroups.length +
  nonConfirmedEntries.length +
  malformedLines.length;

const out: string[] = [];
out.push('# تقرير تدقيق دليل المنتسبين (STAFF_DATA_REVIEW)');
out.push('');
out.push(`- الملف المفحوص: \`${path.relative(process.cwd(), targetPath)}\``);
out.push(`- إجمالي السجلات المقروءة: **${entries.length}** (تم تجاهل الأسطر الفارغة وتعليقات \`#\`)`);
out.push(`- السجلات المؤكدة برقم وظيفي فريد: **${entries.length - nonConfirmedEntries.length}**`);
out.push(`- السجلات بدون رقم وظيفي: **${missingIdEntries.length}**`);
out.push(`- السجلات المبتورة المحتوية على «اللـ» / «الـ...»: **${truncatedEntries.length}**`);
out.push(`- الأرقام الوظيفية المكررة: **${duplicateGroups.length}**`);
out.push(`- السجلات التي حالتها ليست «مؤكد»: **${nonConfirmedEntries.length}**`);
out.push(`- الأسطر غير الصالحة تنسيقياً: **${malformedLines.length}**`);
out.push('');
out.push(
  '> **تنبيه:** لم يتم تعديل أو تخمين أو إكمال أي اسم أو رقم وظيفي تلقائياً. تتطلب جميع البنود أدناه مراجعة وقراراً بشرياً موثقاً من السجلات الرسمية.',
);
out.push('');

out.push('## 1. الأسماء المبتورة (تحتوي على «اللـ»)');
out.push('');
if (truncatedEntries.length === 0) {
  out.push('لا توجد أسماء مبتورة.');
} else {
  out.push('| السطر | الاسم المسجّل حالياً | الرقم الوظيفي | الحالة |');
  out.push('| ---: | --- | ---: | --- |');
  for (const e of truncatedEntries) {
    out.push(`| ${e.lineNumber} | ${e.name} | ${e.employeeId} | ${e.status} |`);
  }
}
out.push('');

out.push('## 2. الأرقام الوظيفية المكررة');
out.push('');
if (duplicateGroups.length === 0) {
  out.push('لا توجد أرقام وظيفية مكررة.');
} else {
  for (const [empId, group] of duplicateGroups) {
    out.push(`### الرقم الوظيفي: \`${empId}\` (${group.length} سجلات متعارضة)`);
    out.push('');
    for (const e of group) {
      out.push(`- سطر ${e.lineNumber}: ${e.name} | ${e.employeeId} | ${e.status}`);
    }
    out.push('');
  }
}

out.push('## 3. السجلات التي حالتها ليست «مؤكد»');
out.push('');
if (nonConfirmedEntries.length === 0) {
  out.push('جميع السجلات بحالة «مؤكد».');
} else {
  out.push('| السطر | الاسم | الرقم الوظيفي | الحالة |');
  out.push('| ---: | --- | ---: | --- |');
  for (const e of nonConfirmedEntries) {
    out.push(`| ${e.lineNumber} | ${e.name} | ${e.employeeId} | ${e.status} |`);
  }
}
out.push('');

out.push('## 4. الأسطر غير الصالحة تنسيقياً (Malformed Lines)');
out.push('');
if (malformedLines.length === 0) {
  out.push('لا توجد أسطر تالفة أو مخالفة للصيغة.');
} else {
  out.push('| السطر | السبب | النص الأصلي |');
  out.push('| ---: | --- | --- |');
  for (const m of malformedLines) {
    out.push(`| ${m.lineNumber} | ${m.reason} | \`${m.raw}\` |`);
  }
}
out.push('');

if (totalIssues > 0) {
  out.push('---');
  out.push('');
  out.push(
    `**النتيجة:** فشل التحقق — تم العثور على ملاحظات تتطلب مراجعة بشرية قبل الاعتماد الكامل للدليل (رمز الخروج: 1).`,
  );
} else {
  out.push('---');
  out.push('');
  out.push('**النتيجة:** الدليل سليم ولا توجد أي ملاحظات (رمز الخروج: 0).');
}

console.log(out.join('\n'));
process.exit(totalIssues > 0 ? 1 : 0);
