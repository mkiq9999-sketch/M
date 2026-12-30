import { Router } from 'express';
import { getAuthUser, requireAuth } from '../auth.ts';
import {
  deleteLearnedRule,
  deleteLearnedTerm,
  deleteLearningCase,
  exportLearningBackup,
  listLearningOverview,
  recordLearningCase,
  restoreLearningBackup,
  runRuleSafetyTest,
  updateLearnedRuleStatus,
  updateLearningCase,
  updateLearningSettings,
  upsertLearnedTerm,
} from '../learningStore.ts';
import type { LearningScope, LearningStatus } from '../../src/lib/learningEngine.ts';
import { rejectOwnerTampering } from './shared.ts';

const VALID_STATUSES = new Set<LearningStatus>(['pending', 'active', 'rejected', 'disabled']);
const VALID_SCOPES = new Set<LearningScope>(['personal', 'global']);

export function createLearningRouter(): Router {
  const router = Router();

  router.get('/overview', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const isOwner = authUser.role === 'owner';
    res.json(listLearningOverview(authUser.userId, isOwner));
  });

  router.post('/cases', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const originalText = typeof body.originalText === 'string' ? body.originalText.trim() : '';
    const suggestedText = typeof body.suggestedText === 'string' ? body.suggestedText.trim() : '';
    const approvedText = typeof body.approvedText === 'string' ? body.approvedText.trim() : '';
    const taskType = typeof body.taskType === 'string' ? body.taskType.trim() : 'fix';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    if (!approvedText) {
      res.status(400).json({ error: 'النص المعتمد مطلوب لحفظ حالة التعلم.' });
      return;
    }

    const result = recordLearningCase({
      ownerId: authUser.userId,
      taskType,
      originalText: originalText || suggestedText || approvedText,
      suggestedText: suggestedText || originalText || approvedText,
      approvedText,
      notes,
    });
    res.status(201).json(result);
  });

  router.put('/cases/:id', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const updated = updateLearningCase(authUser.userId, String(req.params.id), {
      approvedText: typeof body.approvedText === 'string' ? body.approvedText : undefined,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'الحالة غير موجودة.' });
      return;
    }
    res.json({ learningCase: updated });
  });

  router.delete('/cases/:id', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const deleted = deleteLearningCase(authUser.userId, String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'الحالة غير موجودة.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/rules/:id/test', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const updated = runRuleSafetyTest(
      authUser.userId,
      authUser.role === 'owner',
      String(req.params.id),
    );
    if (!updated) {
      res.status(404).json({ error: 'القاعدة غير موجودة.' });
      return;
    }
    res.json({ rule: updated });
  });

  router.post('/rules/:id/status', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawStatus = String(body.status || '') as LearningStatus;
    if (!VALID_STATUSES.has(rawStatus)) {
      res.status(400).json({ error: 'حالة القاعدة غير صالحة.' });
      return;
    }
    const rawScope = body.scope !== undefined ? (String(body.scope) as LearningScope) : undefined;
    if (rawScope !== undefined && !VALID_SCOPES.has(rawScope)) {
      res.status(400).json({ error: 'نطاق القاعدة غير صالح.' });
      return;
    }

    const result = updateLearnedRuleStatus({
      actorId: authUser.userId,
      actorName: authUser.username,
      isOwner: authUser.role === 'owner',
      ruleId: String(req.params.id),
      status: rawStatus,
      scope: rawScope,
    });
    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ rule: result.rule });
  });

  router.delete('/rules/:id', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const result = deleteLearnedRule(
      authUser.userId,
      authUser.role === 'owner',
      String(req.params.id),
    );
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/terms', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const scope = (body.scope === 'global' ? 'global' : 'personal') as LearningScope;
    const result = upsertLearnedTerm({
      ownerId: authUser.userId,
      isOwner: authUser.role === 'owner',
      scope,
      term: typeof body.term === 'string' ? body.term : '',
      preferredForm: typeof body.preferredForm === 'string' ? body.preferredForm : '',
      domain: typeof body.domain === 'string' ? body.domain : 'عام',
      notes: typeof body.notes === 'string' ? body.notes : '',
    });
    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.status(201).json({ term: result.termRecord });
  });

  router.delete('/terms/:id', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const result = deleteLearnedTerm(
      authUser.userId,
      authUser.role === 'owner',
      String(req.params.id),
    );
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  router.put('/settings', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.autoLearnEnabled !== 'boolean') {
      res.status(400).json({ error: 'قيمة التفعيل غير صالحة.' });
      return;
    }
    const settings = updateLearningSettings(authUser.userId, body.autoLearnEnabled);
    res.json({ settings });
  });

  router.get('/export', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    const backup = exportLearningBackup(authUser.userId, authUser.role === 'owner');
    res.json(backup);
  });

  router.post('/restore', requireAuth, (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const result = restoreLearningBackup(authUser.userId, authUser.role === 'owner', req.body);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'فشلت استعادة النسخة الاحتياطية.' });
      return;
    }
    res.json(result);
  });

  return router;
}
