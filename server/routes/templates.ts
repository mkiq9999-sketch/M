import { Router } from 'express';
import type { DynamicBookTemplate } from '../../src/types.ts';
import { getAuthUser, requireAuth, requirePermission } from '../auth.ts';
import {
  canDeleteResource,
  canReadResource,
  canShareResource,
  canUpdateResource,
} from '../permissions.ts';
import {
  createTemplateId,
  formatTemplateForUser,
  loadTemplatesStore,
  sanitizeTemplateFields,
  saveTemplatesStore,
} from '../templatesStore.ts';
import { rejectOwnerTampering, sanitizeSharedWithInput } from './shared.ts';

export function createTemplatesRouter(): Router {
  const router = Router();

  router.get('/', requireAuth, requirePermission('templates:read'), (req, res) => {
    const authUser = getAuthUser(req)!;
    if (rejectOwnerTampering(req, res, authUser)) return;
    const store = loadTemplatesStore();
    const visible = store.templates
      .filter((t) => canReadResource(authUser, t, 'templates'))
      .map((t) => formatTemplateForUser(t, authUser.userId));
    res.json({
      categories: store.categories,
      templates: visible,
    });
  });

  router.post('/', requireAuth, requirePermission('templates:create'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 140) : '';
      const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
      const description =
        typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '';
      const bodyTemplate = typeof body.bodyTemplate === 'string' ? body.bodyTemplate.trim() : '';

      if (!name || !category || !bodyTemplate) {
        res.status(400).json({ error: 'اسم القالب والتصنيف ونص الكليشة حقول مطلوبة.' });
        return;
      }
      if (bodyTemplate.length > 25000) {
        res.status(400).json({ error: 'نص الكليشة يتجاوز الحد المسموح.' });
        return;
      }

      const fields = sanitizeTemplateFields(body.fields);
      const now = new Date().toISOString();
      const isFav = Boolean(body.isFavorite);
      const created: DynamicBookTemplate = {
        id: createTemplateId(),
        name,
        category,
        description,
        bodyTemplate,
        fields,
        isActive: body.isActive === undefined ? true : Boolean(body.isActive),
        isFavorite: isFav,
        favoritedBy: isFav ? [authUser.userId] : [],
        isSample: Boolean(body.isSample),
        createdAt: now,
        updatedAt: now,
        createdBy: authUser.userId,
        ownerId: authUser.userId,
        visibility: 'private',
        sharedWith: [],
      };

      const store = loadTemplatesStore();
      saveTemplatesStore({
        categories: [...store.categories, category],
        templates: [created, ...store.templates],
      });
      res.status(201).json({
        template: formatTemplateForUser(created, authUser.userId),
        categories: loadTemplatesStore().categories,
      });
    } catch (err) {
      console.error('[book-templates POST error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر حفظ القالب الجديد.' });
    }
  });

  router.put('/:id', requireAuth, requirePermission('templates:update'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const store = loadTemplatesStore();
      const idx = store.templates.findIndex((t) => t.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'القالب غير موجود.' });
        return;
      }
      const existing = store.templates[idx];
      if (!canUpdateResource(authUser, existing, 'templates')) {
        res.status(403).json({ error: 'ليست لديك صلاحية تعديل هذا القالب.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 140) : existing.name;
      const category =
        typeof body.category === 'string' && body.category.trim()
          ? body.category.trim().slice(0, 80)
          : existing.category;
      const description =
        typeof body.description === 'string'
          ? body.description.trim().slice(0, 400)
          : existing.description;
      const bodyTemplate =
        typeof body.bodyTemplate === 'string' ? body.bodyTemplate.trim() : existing.bodyTemplate;

      if (!name || !category || !bodyTemplate) {
        res.status(400).json({ error: 'اسم القالب والتصنيف ونص الكليشة حقول مطلوبة.' });
        return;
      }

      const updated: DynamicBookTemplate = {
        ...existing,
        name,
        category,
        description,
        bodyTemplate,
        fields: body.fields !== undefined ? sanitizeTemplateFields(body.fields) : existing.fields,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
        isSample: body.isSample !== undefined ? Boolean(body.isSample) : existing.isSample,
        updatedAt: new Date().toISOString(),
        ownerId: existing.ownerId,
        createdBy: existing.createdBy,
        visibility: existing.visibility,
        sharedWith: existing.sharedWith,
      };

      const nextTemplates = store.templates.slice();
      nextTemplates[idx] = updated;
      saveTemplatesStore({ categories: [...store.categories, category], templates: nextTemplates });
      res.json({
        template: formatTemplateForUser(updated, authUser.userId),
        categories: loadTemplatesStore().categories,
      });
    } catch (err) {
      console.error('[book-templates PUT error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر تحديث القالب.' });
    }
  });

  router.patch('/:id/sharing', requireAuth, requirePermission('templates:share'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const store = loadTemplatesStore();
      const idx = store.templates.findIndex((t) => t.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'القالب غير موجود.' });
        return;
      }
      const existing = store.templates[idx];
      if (!canShareResource(authUser, existing, 'templates')) {
        res.status(403).json({ error: 'ليست لديك صلاحية مشاركة هذا القالب.' });
        return;
      }

      const body = (req.body ?? {}) as { visibility?: unknown; sharedWith?: unknown };
      const visibility = body.visibility === 'shared' ? 'shared' : 'private';
      const sharedWith =
        visibility === 'shared' ? sanitizeSharedWithInput(body.sharedWith) : [];

      const updated: DynamicBookTemplate = {
        ...existing,
        visibility,
        sharedWith,
        updatedAt: new Date().toISOString(),
      };
      const next = store.templates.slice();
      next[idx] = updated;
      saveTemplatesStore({ categories: store.categories, templates: next });
      res.json({ template: formatTemplateForUser(updated, authUser.userId) });
    } catch (err) {
      console.error('[book-templates SHARING error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر تحديث إعدادات المشاركة.' });
    }
  });

  router.delete('/:id', requireAuth, requirePermission('templates:delete'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const store = loadTemplatesStore();
      const existing = store.templates.find((t) => t.id === id);
      if (!existing) {
        res.status(404).json({ error: 'القالب غير موجود.' });
        return;
      }
      if (!canDeleteResource(authUser, existing, 'templates')) {
        res.status(403).json({ error: 'ليست لديك صلاحية حذف هذا القالب.' });
        return;
      }
      saveTemplatesStore({
        categories: store.categories,
        templates: store.templates.filter((t) => t.id !== id),
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('[book-templates DELETE error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر حذف القالب.' });
    }
  });

  router.post('/:id/duplicate', requireAuth, requirePermission('templates:create'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const store = loadTemplatesStore();
      const source = store.templates.find((t) => t.id === id);
      if (!source || !canReadResource(authUser, source, 'templates')) {
        res.status(404).json({ error: 'القالب المطلوب نسخه غير موجود أو غير متاح لك.' });
        return;
      }
      const now = new Date().toISOString();
      const copy: DynamicBookTemplate = {
        ...source,
        id: createTemplateId(),
        name: `${source.name} (نسخة)`,
        isFavorite: false,
        favoritedBy: [],
        isSample: source.isSample,
        createdAt: now,
        updatedAt: now,
        lastUsedAt: undefined,
        createdBy: authUser.userId,
        ownerId: authUser.userId,
        visibility: 'private',
        sharedWith: [],
      };
      saveTemplatesStore({
        categories: store.categories,
        templates: [copy, ...store.templates],
      });
      res.status(201).json({ template: formatTemplateForUser(copy, authUser.userId) });
    } catch (err) {
      console.error('[book-templates DUPLICATE error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر نسخ القالب.' });
    }
  });

  router.patch('/:id/toggle', requireAuth, requirePermission('templates:update'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const store = loadTemplatesStore();
      const idx = store.templates.findIndex((t) => t.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'القالب غير موجود.' });
        return;
      }
      const existing = store.templates[idx];
      if (!canUpdateResource(authUser, existing, 'templates')) {
        res.status(403).json({ error: 'ليست لديك صلاحية تغيير حالة هذا القالب.' });
        return;
      }
      const updated: DynamicBookTemplate = {
        ...existing,
        isActive: !existing.isActive,
        updatedAt: new Date().toISOString(),
      };
      const next = store.templates.slice();
      next[idx] = updated;
      saveTemplatesStore({ categories: store.categories, templates: next });
      res.json({ template: formatTemplateForUser(updated, authUser.userId) });
    } catch (err) {
      console.error('[book-templates TOGGLE error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر تغيير حالة القالب.' });
    }
  });

  router.patch('/:id/favorite', requireAuth, requirePermission('templates:read'), (req, res) => {
    try {
      const authUser = getAuthUser(req)!;
      if (rejectOwnerTampering(req, res, authUser)) return;
      const id = String(req.params.id || '');
      const store = loadTemplatesStore();
      const idx = store.templates.findIndex((t) => t.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'القالب غير موجود.' });
        return;
      }
      const existing = store.templates[idx];
      if (!canReadResource(authUser, existing, 'templates')) {
        res.status(403).json({ error: 'ليست لديك صلاحية الوصول إلى هذا القالب.' });
        return;
      }
      const favs = new Set(Array.isArray(existing.favoritedBy) ? existing.favoritedBy : []);
      if (favs.has(authUser.userId)) {
        favs.delete(authUser.userId);
      } else {
        favs.add(authUser.userId);
      }
      const updated: DynamicBookTemplate = {
        ...existing,
        favoritedBy: Array.from(favs),
      };
      const next = store.templates.slice();
      next[idx] = updated;
      saveTemplatesStore({ categories: store.categories, templates: next });
      res.json({ template: formatTemplateForUser(updated, authUser.userId) });
    } catch (err) {
      console.error('[book-templates FAVORITE error]', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'تعذّر تحديث المفضلة.' });
    }
  });

  return router;
}
