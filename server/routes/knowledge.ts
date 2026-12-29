import { Router } from 'express';
import { EXAMPLES, PATTERNS } from '../../src/data/knowledgeBase.ts';
import { requireAuth, requirePermission } from '../auth.ts';

export function createKnowledgeRouter(): Router {
  const router = Router();

  router.get(
    '/examples',
    requireAuth,
    requirePermission('templates:read'),
    (_req, res) => {
      const categories = Object.keys(PATTERNS);
      const examples = EXAMPLES.filter((e) => e.out && e.out.length > 40).slice(
        0,
        100,
      );
      res.json({ categories, examples });
    },
  );

  return router;
}
