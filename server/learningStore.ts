import crypto from 'crypto';
import type { LearnedReplacementRule } from '../src/lib/arabicProofreader.ts';
import {
  buildCompactLearnedStylePrompt,
  classifyUserEdit,
  computeLearningConfidence,
  testCandidateRule,
  type LearnedRuleRecord,
  type LearnedTermRecord,
  type LearningCaseRecord,
  type LearningCategory,
  type LearningEditType,
  type LearningScope,
  type LearningSettingsRecord,
  type LearningStatus,
  type RuleTestReport,
} from '../src/lib/learningEngine.ts';
import { getDb } from './db.ts';

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface ActiveLearningContext {
  version: number;
  rules: LearnedRuleRecord[];
  terms: LearnedTermRecord[];
  replacements: LearnedReplacementRule[];
  stylePromptBlock: string;
}

let learningVersion = 1;
const activeContextCache = new Map<string, ActiveLearningContext>();

export function getLearningCacheVersion(): number {
  return learningVersion;
}

export function invalidateLearningCache(): void {
  learningVersion++;
  activeContextCache.clear();
}

function rowToCase(r: Record<string, unknown>): LearningCaseRecord {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    taskType: String(r.task_type || 'fix'),
    originalText: String(r.original_text || ''),
    suggestedText: String(r.suggested_text || ''),
    approvedText: String(r.approved_text || ''),
    errorTypes: safeParseJson<string[]>(r.error_types_json as string, []),
    editType: String(r.edit_type || 'one_off_non_rule') as LearningEditType,
    category: String(r.category || 'correction_example') as LearningCategory,
    diffSummary: String(r.diff_summary || ''),
    confidence: Number(r.confidence ?? 0),
    notes: String(r.notes || ''),
    createdAt: String(r.created_at || ''),
  };
}

function rowToRule(r: Record<string, unknown>): LearnedRuleRecord {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    scope: String(r.scope || 'personal') as LearningScope,
    category: String(r.category || 'linguistic') as LearningCategory,
    editType: String(r.edit_type || 'spelling') as LearningEditType,
    sourcePattern: String(r.source_pattern || ''),
    targetReplacement: String(r.target_replacement || ''),
    rationale: String(r.rationale || ''),
    status: String(r.status || 'pending') as LearningStatus,
    evidenceCount: Number(r.evidence_count ?? 1),
    confidence: Number(r.confidence ?? 50),
    usageCount: Number(r.usage_count ?? 0),
    conflictFlag: Boolean(Number(r.conflict_flag ?? 0)),
    testPassed: Boolean(Number(r.test_passed ?? 0)),
    testReport: safeParseJson<RuleTestReport | null>(r.test_report_json as string, null),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
    approvedBy: r.approved_by ? String(r.approved_by) : null,
  };
}

function rowToTerm(r: Record<string, unknown>): LearnedTermRecord {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    scope: String(r.scope || 'personal') as LearningScope,
    term: String(r.term || ''),
    preferredForm: String(r.preferred_form || ''),
    domain: String(r.domain || 'عام'),
    status: String(r.status || 'active') as LearningStatus,
    notes: String(r.notes || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

export function getLearningSettings(userId: string): LearningSettingsRecord {
  const db = getDb();
  const row = db
    .prepare(`SELECT owner_id, auto_learn_enabled, updated_at FROM learning_settings WHERE owner_id = ?`)
    .get(userId) as { owner_id?: string; auto_learn_enabled?: number; updated_at?: string } | undefined;
  if (!row) {
    return {
      ownerId: userId,
      autoLearnEnabled: true,
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    ownerId: String(row.owner_id),
    autoLearnEnabled: Number(row.auto_learn_enabled ?? 1) === 1,
    updatedAt: String(row.updated_at || ''),
  };
}

export function updateLearningSettings(
  userId: string,
  autoLearnEnabled: boolean,
): LearningSettingsRecord {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO learning_settings (owner_id, auto_learn_enabled, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(owner_id) DO UPDATE SET
       auto_learn_enabled = excluded.auto_learn_enabled,
       updated_at = excluded.updated_at`,
  ).run(userId, autoLearnEnabled ? 1 : 0, now);
  invalidateLearningCache();
  return { ownerId: userId, autoLearnEnabled, updatedAt: now };
}

export function getActiveLearningContextForUser(userId: string): ActiveLearningContext {
  const cached = activeContextCache.get(userId);
  if (cached && cached.version === learningVersion) {
    return cached;
  }

  const db = getDb();
  const ruleRows = db
    .prepare(
      `SELECT * FROM learning_rules
       WHERE status = 'active'
         AND test_passed = 1
         AND (scope = 'global' OR owner_id = ?)
       ORDER BY scope = 'personal' DESC, confidence DESC, updated_at DESC`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const termRows = db
    .prepare(
      `SELECT * FROM learning_terms
       WHERE status = 'active'
         AND (scope = 'global' OR owner_id = ?)
       ORDER BY scope = 'personal' DESC, updated_at DESC`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const rules = ruleRows.map(rowToRule);
  const terms = termRows.map(rowToTerm);

  // Deduplicate by sourcePattern so personal rules override global rules cleanly
  const seenSources = new Set<string>();
  const replacements: LearnedReplacementRule[] = [];

  for (const r of rules) {
    const key = r.sourcePattern.trim();
    if (!key || seenSources.has(key)) continue;
    seenSources.add(key);
    replacements.push({
      ruleId: r.id,
      source: key,
      target: r.targetReplacement,
      rationale: r.rationale || r.editType,
    });
  }

  for (const t of terms) {
    const key = t.term.trim();
    if (!key || seenSources.has(key)) continue;
    seenSources.add(key);
    replacements.push({
      ruleId: t.id,
      source: key,
      target: t.preferredForm,
      rationale: `مصطلح معتمد`,
    });
  }

  const ctx: ActiveLearningContext = {
    version: learningVersion,
    rules,
    terms,
    replacements,
    stylePromptBlock: buildCompactLearnedStylePrompt(rules, terms, 8),
  };
  activeContextCache.set(userId, ctx);
  return ctx;
}

export function incrementLearnedRuleUsage(ruleIds: string[]): void {
  if (!ruleIds || ruleIds.length === 0) return;
  const uniqueIds = Array.from(new Set(ruleIds.filter(Boolean)));
  const db = getDb();
  const stmt = db.prepare(
    `UPDATE learning_rules SET usage_count = usage_count + 1 WHERE id = ?`,
  );
  for (const id of uniqueIds) {
    try {
      stmt.run(id);
    } catch {
      // ignore term IDs or deleted IDs
    }
  }
}

export function listLearningOverview(userId: string, isOwner: boolean) {
  const db = getDb();
  const caseRows = db
    .prepare(
      `SELECT * FROM learning_cases
       WHERE owner_id = ?
       ORDER BY created_at DESC
       LIMIT 200`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const ruleRows = isOwner
    ? (db
        .prepare(
          `SELECT * FROM learning_rules
           WHERE owner_id = ? OR scope = 'global'
           ORDER BY updated_at DESC
           LIMIT 200`,
        )
        .all(userId) as Array<Record<string, unknown>>)
    : (db
        .prepare(
          `SELECT * FROM learning_rules
           WHERE owner_id = ? OR (scope = 'global' AND status = 'active')
           ORDER BY updated_at DESC
           LIMIT 200`,
        )
        .all(userId) as Array<Record<string, unknown>>);

  const termRows = db
    .prepare(
      `SELECT * FROM learning_terms
       WHERE owner_id = ? OR scope = 'global'
       ORDER BY updated_at DESC
       LIMIT 200`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  const cases = caseRows.map(rowToCase);
  const rules = ruleRows.map(rowToRule);
  const terms = termRows.map(rowToTerm);
  const settings = getLearningSettings(userId);

  const activeRulesCount = rules.filter((r) => r.status === 'active').length;
  const pendingRulesCount = rules.filter((r) => r.status === 'pending').length;
  const totalApplications = rules.reduce((acc, r) => acc + r.usageCount, 0);
  const lastUpdatedAt =
    [
      cases[0]?.createdAt ?? '',
      rules[0]?.updatedAt ?? '',
      terms[0]?.updatedAt ?? '',
    ]
      .filter(Boolean)
      .sort()
      .reverse()[0] || null;

  return {
    cases,
    rules,
    terms,
    settings,
    stats: {
      totalCases: cases.length,
      activeRulesCount,
      pendingRulesCount,
      totalTerms: terms.filter((t) => t.status === 'active').length,
      totalApplications,
      lastUpdatedAt,
    },
  };
}

export function recordLearningCase(params: {
  ownerId: string;
  taskType: string;
  originalText: string;
  suggestedText: string;
  approvedText: string;
  notes?: string;
  autoPromoteRepeated?: boolean;
}): {
  learningCase: LearningCaseRecord;
  proposedRules: LearnedRuleRecord[];
  autoLearnEnabled: boolean;
} {
  const db = getDb();
  const settings = getLearningSettings(params.ownerId);
  const now = new Date().toISOString();

  const classification = classifyUserEdit({
    originalText: params.originalText,
    suggestedText: params.suggestedText,
    approvedText: params.approvedText,
    taskType: params.taskType,
  });

  const caseId = genId('lc');
  db.prepare(
    `INSERT INTO learning_cases (
       id, owner_id, task_type, original_text, suggested_text, approved_text,
       error_types_json, edit_type, category, diff_summary, confidence, notes, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    caseId,
    params.ownerId,
    params.taskType || 'fix',
    params.originalText.slice(0, 12000),
    params.suggestedText.slice(0, 12000),
    params.approvedText.slice(0, 12000),
    JSON.stringify(classification.errorTypes),
    classification.editType,
    classification.category,
    classification.diffSummary,
    classification.confidence,
    (params.notes || '').slice(0, 1000),
    now,
  );

  const proposedRules: LearnedRuleRecord[] = [];

  if (settings.autoLearnEnabled && classification.generalizable) {
    for (const cand of classification.candidates) {
      const existingSame = db
        .prepare(
          `SELECT * FROM learning_rules
           WHERE owner_id = ? AND scope = 'personal'
             AND source_pattern = ? AND target_replacement = ?
           LIMIT 1`,
        )
        .get(params.ownerId, cand.sourcePattern, cand.targetReplacement) as
        | Record<string, unknown>
        | undefined;

      const conflicting = db
        .prepare(
          `SELECT id, target_replacement FROM learning_rules
           WHERE owner_id = ? AND scope = 'personal'
             AND source_pattern = ? AND target_replacement != ?
             AND status IN ('pending', 'active')
           LIMIT 1`,
        )
        .get(params.ownerId, cand.sourcePattern, cand.targetReplacement) as
        | { id: string; target_replacement: string }
        | undefined;

      const hasConflict = Boolean(conflicting);
      const testReport = testCandidateRule(
        {
          sourcePattern: cand.sourcePattern,
          targetReplacement: cand.targetReplacement,
          editType: cand.editType,
        },
        [{ originalText: params.suggestedText || params.originalText, approvedText: params.approvedText }],
      );

      if (existingSame) {
        const nextEvidence = Number(existingSame.evidence_count ?? 1) + 1;
        const nextConf = computeLearningConfidence(
          nextEvidence,
          cand.editType,
          testReport.passed,
          hasConflict || Boolean(Number(existingSame.conflict_flag ?? 0)),
        );
        // Only keep pending or auto-promote safe personal rule on >= 2 consistent observations if requested
        const currentStatus = String(existingSame.status || 'pending') as LearningStatus;
        let nextStatus: LearningStatus = currentStatus;
        if (
          params.autoPromoteRepeated !== false &&
          currentStatus === 'pending' &&
          nextEvidence >= 2 &&
          testReport.passed &&
          !hasConflict
        ) {
          nextStatus = 'active';
        }
        db.prepare(
          `UPDATE learning_rules
           SET evidence_count = ?, confidence = ?, conflict_flag = ?,
               test_passed = ?, test_report_json = ?, status = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          nextEvidence,
          nextConf,
          hasConflict || Boolean(Number(existingSame.conflict_flag ?? 0)) ? 1 : 0,
          testReport.passed ? 1 : 0,
          JSON.stringify(testReport),
          nextStatus,
          now,
          String(existingSame.id),
        );
        const updated = db
          .prepare(`SELECT * FROM learning_rules WHERE id = ?`)
          .get(String(existingSame.id)) as Record<string, unknown>;
        proposedRules.push(rowToRule(updated));
      } else {
        const ruleId = genId('lr');
        const initialConf = computeLearningConfidence(1, cand.editType, testReport.passed, hasConflict);
        const rationale = hasConflict
          ? `${cand.rationale} (تعارض محتمل مع قاعدة أخرى)`
          : cand.rationale;
        // Single occurrence stays 'pending' so we NEVER generalize from one isolated edit!
        db.prepare(
          `INSERT INTO learning_rules (
             id, owner_id, scope, category, edit_type, source_pattern, target_replacement,
             rationale, status, evidence_count, confidence, usage_count,
             conflict_flag, test_passed, test_report_json, created_at, updated_at, approved_by
           ) VALUES (?, ?, 'personal', ?, ?, ?, ?, ?, 'pending', 1, ?, 0, ?, ?, ?, ?, ?, NULL)`,
        ).run(
          ruleId,
          params.ownerId,
          cand.category,
          cand.editType,
          cand.sourcePattern,
          cand.targetReplacement,
          rationale,
          initialConf,
          hasConflict ? 1 : 0,
          testReport.passed ? 1 : 0,
          JSON.stringify(testReport),
          now,
          now,
        );
        if (conflicting) {
          db.prepare(`UPDATE learning_rules SET conflict_flag = 1, updated_at = ? WHERE id = ?`).run(
            now,
            conflicting.id,
          );
        }
        const inserted = db
          .prepare(`SELECT * FROM learning_rules WHERE id = ?`)
          .get(ruleId) as Record<string, unknown>;
        proposedRules.push(rowToRule(inserted));
      }
    }
  }

  invalidateLearningCache();

  const savedCase = db
    .prepare(`SELECT * FROM learning_cases WHERE id = ?`)
    .get(caseId) as Record<string, unknown>;
  return {
    learningCase: rowToCase(savedCase),
    proposedRules,
    autoLearnEnabled: settings.autoLearnEnabled,
  };
}

export function updateLearningCase(
  userId: string,
  caseId: string,
  patch: { approvedText?: string; notes?: string },
): LearningCaseRecord | null {
  const db = getDb();
  const existing = db
    .prepare(`SELECT * FROM learning_cases WHERE id = ? AND owner_id = ?`)
    .get(caseId, userId) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const nextApproved =
    typeof patch.approvedText === 'string' && patch.approvedText.trim()
      ? patch.approvedText.trim().slice(0, 12000)
      : String(existing.approved_text);
  const nextNotes =
    typeof patch.notes === 'string' ? patch.notes.slice(0, 1000) : String(existing.notes || '');

  const classification = classifyUserEdit({
    originalText: String(existing.original_text),
    suggestedText: String(existing.suggested_text),
    approvedText: nextApproved,
    taskType: String(existing.task_type),
  });

  db.prepare(
    `UPDATE learning_cases
     SET approved_text = ?, notes = ?, error_types_json = ?, edit_type = ?,
         category = ?, diff_summary = ?, confidence = ?
     WHERE id = ? AND owner_id = ?`,
  ).run(
    nextApproved,
    nextNotes,
    JSON.stringify(classification.errorTypes),
    classification.editType,
    classification.category,
    classification.diffSummary,
    classification.confidence,
    caseId,
    userId,
  );
  invalidateLearningCache();

  const updated = db
    .prepare(`SELECT * FROM learning_cases WHERE id = ?`)
    .get(caseId) as Record<string, unknown>;
  return rowToCase(updated);
}

export function deleteLearningCase(userId: string, caseId: string): boolean {
  const db = getDb();
  const info = db
    .prepare(`DELETE FROM learning_cases WHERE id = ? AND owner_id = ?`)
    .run(caseId, userId);
  if (info.changes > 0) invalidateLearningCache();
  return info.changes > 0;
}

export function runRuleSafetyTest(
  userId: string,
  isOwner: boolean,
  ruleId: string,
): LearnedRuleRecord | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM learning_rules WHERE id = ?`)
    .get(ruleId) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (String(row.owner_id) !== userId && !(isOwner && String(row.scope) === 'global')) {
    return null;
  }

  const caseRows = db
    .prepare(`SELECT original_text, approved_text FROM learning_cases WHERE owner_id = ? LIMIT 100`)
    .all(String(row.owner_id)) as Array<{ original_text: string; approved_text: string }>;

  const report = testCandidateRule(
    {
      sourcePattern: String(row.source_pattern),
      targetReplacement: String(row.target_replacement),
      editType: String(row.edit_type) as LearningEditType,
    },
    caseRows.map((c) => ({ originalText: c.original_text, approvedText: c.approved_text })),
  );

  const nextConf = computeLearningConfidence(
    Number(row.evidence_count ?? 1),
    String(row.edit_type) as LearningEditType,
    report.passed,
    Boolean(Number(row.conflict_flag ?? 0)),
  );
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE learning_rules
     SET test_passed = ?, test_report_json = ?, confidence = ?, updated_at = ?
     WHERE id = ?`,
  ).run(report.passed ? 1 : 0, JSON.stringify(report), nextConf, now, ruleId);

  invalidateLearningCache();
  const updated = db
    .prepare(`SELECT * FROM learning_rules WHERE id = ?`)
    .get(ruleId) as Record<string, unknown>;
  return rowToRule(updated);
}

export function updateLearnedRuleStatus(params: {
  actorId: string;
  actorName: string;
  isOwner: boolean;
  ruleId: string;
  status: LearningStatus;
  scope?: LearningScope;
}): { rule?: LearnedRuleRecord; error?: string; statusCode?: number } {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM learning_rules WHERE id = ?`)
    .get(params.ruleId) as Record<string, unknown> | undefined;
  if (!row) return { error: 'القاعدة غير موجودة.', statusCode: 404 };

  const currentScope = String(row.scope) as LearningScope;
  const targetScope = params.scope ?? currentScope;

  // Global rule changes strictly require owner role
  if ((currentScope === 'global' || targetScope === 'global') && !params.isOwner) {
    return {
      error: 'اعتماد أو تعديل القواعد العامة للنظام متاح للمالك فقط.',
      statusCode: 403,
    };
  }
  if (currentScope === 'personal' && String(row.owner_id) !== params.actorId && !params.isOwner) {
    return { error: 'لا تملك صلاحية تعديل قاعدة مستخدم آخر.', statusCode: 403 };
  }

  let testPassed = Boolean(Number(row.test_passed ?? 0));
  let testReportJson = row.test_report_json ? String(row.test_report_json) : null;

  // Activation strictly requires passing the safety regression test
  if (params.status === 'active') {
    const report = testCandidateRule({
      sourcePattern: String(row.source_pattern),
      targetReplacement: String(row.target_replacement),
      editType: String(row.edit_type) as LearningEditType,
    });
    testPassed = report.passed;
    testReportJson = JSON.stringify(report);
    if (!report.passed) {
      return {
        error: `تعذّر تفعيل القاعدة لأنها لم تجتز فحص السلامة: ${report.reasons.join(' ')}`,
        statusCode: 400,
      };
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE learning_rules
     SET status = ?, scope = ?, test_passed = ?, test_report_json = ?,
         updated_at = ?, approved_by = ?
     WHERE id = ?`,
  ).run(
    params.status,
    targetScope,
    testPassed ? 1 : 0,
    testReportJson,
    now,
    params.status === 'active'
      ? params.actorName
      : row.approved_by
        ? String(row.approved_by)
        : null,
    params.ruleId,
  );

  invalidateLearningCache();
  const updated = db
    .prepare(`SELECT * FROM learning_rules WHERE id = ?`)
    .get(params.ruleId) as Record<string, unknown>;
  return { rule: rowToRule(updated) };
}

export function deleteLearnedRule(
  actorId: string,
  isOwner: boolean,
  ruleId: string,
): { ok: boolean; error?: string; statusCode?: number } {
  const db = getDb();
  const row = db
    .prepare(`SELECT id, owner_id, scope FROM learning_rules WHERE id = ?`)
    .get(ruleId) as { id: string; owner_id: string; scope: string } | undefined;
  if (!row) return { ok: false, error: 'القاعدة غير موجودة.', statusCode: 404 };
  if (row.scope === 'global' && !isOwner) {
    return { ok: false, error: 'حذف القواعد العامة متاح للمالك فقط.', statusCode: 403 };
  }
  if (row.scope === 'personal' && row.owner_id !== actorId && !isOwner) {
    return { ok: false, error: 'لا تملك صلاحية حذف قاعدة مستخدم آخر.', statusCode: 403 };
  }
  db.prepare(`DELETE FROM learning_rules WHERE id = ?`).run(ruleId);
  invalidateLearningCache();
  return { ok: true };
}

export function upsertLearnedTerm(params: {
  ownerId: string;
  isOwner: boolean;
  scope: LearningScope;
  term: string;
  preferredForm: string;
  domain?: string;
  notes?: string;
}): { termRecord?: LearnedTermRecord; error?: string; statusCode?: number } {
  const term = params.term.trim();
  const preferredForm = params.preferredForm.trim();
  if (!term || !preferredForm || term === preferredForm) {
    return { error: 'يرجى إدخال المصطلح الأصلي والصيغة المعتمدة بشكل مختلفين.', statusCode: 400 };
  }
  if (params.scope === 'global' && !params.isOwner) {
    return { error: 'إضافة مصطلح عام لجميع المستخدمين متاحة للمالك فقط.', statusCode: 403 };
  }
  const safety = testCandidateRule({ sourcePattern: term, targetReplacement: preferredForm, editType: 'terminology' });
  if (!safety.passed) {
    return { error: `تعذّر حفظ المصطلح: ${safety.reasons.join(' ')}`, statusCode: 400 };
  }

  const db = getDb();
  const now = new Date().toISOString();
  const id = genId('lt');
  db.prepare(
    `INSERT INTO learning_terms (
       id, owner_id, scope, term, preferred_form, domain, status, notes, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
  ).run(
    id,
    params.ownerId,
    params.scope,
    term.slice(0, 80),
    preferredForm.slice(0, 120),
    (params.domain || 'عام').slice(0, 60),
    (params.notes || '').slice(0, 400),
    now,
    now,
  );
  invalidateLearningCache();
  const row = db
    .prepare(`SELECT * FROM learning_terms WHERE id = ?`)
    .get(id) as Record<string, unknown>;
  return { termRecord: rowToTerm(row) };
}

export function deleteLearnedTerm(
  actorId: string,
  isOwner: boolean,
  termId: string,
): { ok: boolean; error?: string; statusCode?: number } {
  const db = getDb();
  const row = db
    .prepare(`SELECT id, owner_id, scope FROM learning_terms WHERE id = ?`)
    .get(termId) as { id: string; owner_id: string; scope: string } | undefined;
  if (!row) return { ok: false, error: 'المصطلح غير موجود.', statusCode: 404 };
  if (row.scope === 'global' && !isOwner) {
    return { ok: false, error: 'حذف المصطلحات العامة متاح للمالك فقط.', statusCode: 403 };
  }
  if (row.scope === 'personal' && row.owner_id !== actorId && !isOwner) {
    return { ok: false, error: 'لا تملك صلاحية حذف مصطلح مستخدم آخر.', statusCode: 403 };
  }
  db.prepare(`DELETE FROM learning_terms WHERE id = ?`).run(termId);
  invalidateLearningCache();
  return { ok: true };
}

export interface LearningBackupPayload {
  version: 1;
  exportedAt: string;
  cases: LearningCaseRecord[];
  rules: LearnedRuleRecord[];
  terms: LearnedTermRecord[];
  settings: LearningSettingsRecord;
}

export function exportLearningBackup(userId: string, isOwner: boolean): LearningBackupPayload {
  const overview = listLearningOverview(userId, isOwner);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    cases: overview.cases,
    rules: overview.rules.filter((r) => r.ownerId === userId || (isOwner && r.scope === 'global')),
    terms: overview.terms.filter((t) => t.ownerId === userId || (isOwner && t.scope === 'global')),
    settings: overview.settings,
  };
}

export function restoreLearningBackup(
  userId: string,
  isOwner: boolean,
  payload: unknown,
): { ok: boolean; restoredCases: number; restoredRules: number; restoredTerms: number; error?: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, restoredCases: 0, restoredRules: 0, restoredTerms: 0, error: 'ملف النسخة الاحتياطية غير صالح.' };
  }
  const obj = payload as Partial<LearningBackupPayload>;
  const cases = Array.isArray(obj.cases) ? obj.cases.slice(0, 500) : [];
  const rules = Array.isArray(obj.rules) ? obj.rules.slice(0, 500) : [];
  const terms = Array.isArray(obj.terms) ? obj.terms.slice(0, 500) : [];

  const db = getDb();
  const now = new Date().toISOString();
  let restoredCases = 0;
  let restoredRules = 0;
  let restoredTerms = 0;

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const c of cases) {
      if (!c?.approvedText || typeof c.approvedText !== 'string') continue;
      const cid = typeof c.id === 'string' && c.id.length <= 64 ? c.id : genId('lc');
      db.prepare(
        `INSERT OR REPLACE INTO learning_cases (
           id, owner_id, task_type, original_text, suggested_text, approved_text,
           error_types_json, edit_type, category, diff_summary, confidence, notes, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        cid,
        userId,
        String(c.taskType || 'fix'),
        String(c.originalText || '').slice(0, 12000),
        String(c.suggestedText || '').slice(0, 12000),
        String(c.approvedText).slice(0, 12000),
        JSON.stringify(Array.isArray(c.errorTypes) ? c.errorTypes : []),
        String(c.editType || 'one_off_non_rule'),
        String(c.category || 'correction_example'),
        String(c.diffSummary || ''),
        Number(c.confidence ?? 0),
        String(c.notes || '').slice(0, 1000),
        String(c.createdAt || now),
      );
      restoredCases++;
    }

    for (const r of rules) {
      if (!r?.sourcePattern || !r?.targetReplacement) continue;
      const safeScope: LearningScope = r.scope === 'global' && isOwner ? 'global' : 'personal';
      const safety = testCandidateRule({
        sourcePattern: String(r.sourcePattern),
        targetReplacement: String(r.targetReplacement),
        editType: (r.editType || 'spelling') as LearningEditType,
      });
      const safeStatus: LearningStatus =
        r.status === 'active' && safety.passed ? 'active' : r.status === 'rejected' ? 'rejected' : 'pending';
      const rid = typeof r.id === 'string' && r.id.length <= 64 ? r.id : genId('lr');
      db.prepare(
        `INSERT OR REPLACE INTO learning_rules (
           id, owner_id, scope, category, edit_type, source_pattern, target_replacement,
           rationale, status, evidence_count, confidence, usage_count,
           conflict_flag, test_passed, test_report_json, created_at, updated_at, approved_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        rid,
        userId,
        safeScope,
        String(r.category || 'linguistic'),
        String(r.editType || 'spelling'),
        String(r.sourcePattern).slice(0, 80),
        String(r.targetReplacement).slice(0, 120),
        String(r.rationale || '').slice(0, 400),
        safeStatus,
        Math.max(1, Number(r.evidenceCount ?? 1)),
        Math.max(5, Math.min(99, Number(r.confidence ?? 50))),
        Math.max(0, Number(r.usageCount ?? 0)),
        r.conflictFlag ? 1 : 0,
        safety.passed ? 1 : 0,
        JSON.stringify(safety),
        String(r.createdAt || now),
        now,
        r.approvedBy ? String(r.approvedBy) : null,
      );
      restoredRules++;
    }

    for (const t of terms) {
      if (!t?.term || !t?.preferredForm) continue;
      const safeScope: LearningScope = t.scope === 'global' && isOwner ? 'global' : 'personal';
      const safety = testCandidateRule({
        sourcePattern: String(t.term),
        targetReplacement: String(t.preferredForm),
        editType: 'terminology',
      });
      if (!safety.passed) continue;
      const tid = typeof t.id === 'string' && t.id.length <= 64 ? t.id : genId('lt');
      db.prepare(
        `INSERT OR REPLACE INTO learning_terms (
           id, owner_id, scope, term, preferred_form, domain, status, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        tid,
        userId,
        safeScope,
        String(t.term).slice(0, 80),
        String(t.preferredForm).slice(0, 120),
        String(t.domain || 'عام').slice(0, 60),
        t.status === 'disabled' ? 'disabled' : 'active',
        String(t.notes || '').slice(0, 400),
        String(t.createdAt || now),
        now,
      );
      restoredTerms++;
    }

    if (obj.settings && typeof obj.settings.autoLearnEnabled === 'boolean') {
      db.prepare(
        `INSERT INTO learning_settings (owner_id, auto_learn_enabled, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(owner_id) DO UPDATE SET
           auto_learn_enabled = excluded.auto_learn_enabled,
           updated_at = excluded.updated_at`,
      ).run(userId, obj.settings.autoLearnEnabled ? 1 : 0, now);
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    return {
      ok: false,
      restoredCases: 0,
      restoredRules: 0,
      restoredTerms: 0,
      error: err instanceof Error ? err.message : 'فشلت استعادة النسخة الاحتياطية.',
    };
  }

  invalidateLearningCache();
  return { ok: true, restoredCases, restoredRules, restoredTerms };
}
