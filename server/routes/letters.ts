import { Router } from 'express';
import type { GeneratedLetterRecord } from '../../src/types.ts';
import { getAuthUser, requireAuth, requirePermission } from '../auth.ts';
import {
  canDeleteResource,
  canReadResource,
  canUpdateResource,
} from '../permissions.ts';
import { runCentralVerificationGate } from '../../src/lib/verificationGate.ts';
import {
  createGeneratedLetterId,
  loadGeneratedLetters,
  loadTemplatesStore,
  saveGeneratedLetters,
  saveTemplatesStore,
} from '../templatesStore.ts';
import { resolveAuthoritativeStaffForUser } from '../userDataStore.ts';
import { rejectOwnerTampering } from './shared.ts';

export function createLettersRouter(): Router {
  const router = Router();

  router.get('/', requireAuth, requirePermission('letters:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const visible = loadGeneratedLetters().filter((l) =>
      canReadResource(authUser, l, 'letters'),
    );
    res.json({ letters: visible });
  });

  router.post('/', requireAuth, requirePermission('letters:create'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
      const templateName =
        typeof body.templateName === 'string' ? body.templateName.trim().slice(0, 140) : '';
      const category =
        typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
      const finalText = typeof body.finalText === 'string' ? body.finalText.trim() : '';
      const letterNumber =
        typeof body.letterNumber === 'string'
          ? body.letterNumber.trim().slice(0, 60)
          : undefined;
      const staffNames = Array.isArray(body.staffNames)
        ? body.staffNames
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 50)
        : [];
      const values =
        body.values && typeof body.values === 'object' && !Array.isArray(body.values)
          ? (body.values as GeneratedLetterRecord['values'])
          : {};

      if (!templateId || !finalText) {
        res.status(400).json({ error: 'بيانات الكتاب النهائي غير مكتملة.' });
        return;
      }

      const authoritativeRawNames = resolveAuthoritativeStaffForUser(authUser.userId);
      const gateResult = runCentralVerificationGate({
        source: 'saved_letter',
        intent: 'write',
        text: finalText,
        userRequest: templateName || category,
        rawNames: authoritativeRawNames,
        expectedFacts: letterNumber ? { bookNumbers: [letterNumber] } : undefined,
        protectedTokens: letterNumber ? [letterNumber] : undefined,
      });

      if (!gateResult.passed) {
        res.status(422).json({
          error:
            gateResult.issues[0] ||
            'تعذّر حفظ الكتاب لوجود أخطاء جوهرية تمنع الاعتماد.',
          blockingReasons: gateResult.issues,
          warnings: gateResult.warnings,
        });
        return;
      }

      const now = new Date().toISOString();
      const record: GeneratedLetterRecord = {
        id: createGeneratedLetterId(),
        templateId,
        templateName: templateName || 'قالب',
        category: category || 'عام',
        createdAt: now,
        letterNumber,
        staffNames,
        finalText: gateResult.finalText.slice(0, 40000),
        values,
        createdBy: authUser.userId,
        ownerId: authUser.userId,
        visibility: 'private',
        sharedWith: [],
      };

      const existing = loadGeneratedLetters();
      saveGeneratedLetters([record, ...existing]);

      const store = loadTemplatesStore();
      const tIdx = store.templates.findIndex((t) => t.id === templateId);
      if (tIdx !== -1 && canUpdateResource(authUser, store.templates[tIdx], 'templates')) {
        const next = store.templates.slice();
        next[tIdx] = { ...next[tIdx], lastUsedAt: now };
        saveTemplatesStore({ categories: store.categories, templates: next });
      }

      res.status(201).json({ letter: record });
    } catch (err) {
      console.error('[generated-letters POST error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر حفظ الكتاب في السجل.' });
    }
  });

  router.delete('/:id', requireAuth, requirePermission('letters:delete'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const letters = loadGeneratedLetters();
      const target = letters.find((l) => l.id === id);
      if (!target) {
        res.status(404).json({ error: 'السجل غير موجود.' });
        return;
      }
      if (!canDeleteResource(authUser, target, 'letters')) {
        res.status(403).json({ error: 'ليست لديك صلاحية حذف هذا السجل.' });
        return;
      }
      saveGeneratedLetters(letters.filter((l) => l.id !== id));
      res.json({ ok: true });
    } catch (err) {
      console.error('[generated-letters DELETE error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر حذف الكتاب من السجل.' });
    }
  });

  return router;
}
