import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { EXAMPLES } from './src/data/knowledgeBase.ts';
import { getBaghdadNow } from './src/lib/baghdadTime.ts';
import { warmKnowledgeBaseIndex } from './src/lib/retrieval.ts';
import { bootstrapInitialOwnerFromEnv } from './server/auth.ts';
import {
  AI_MODELS,
  BODY_LIMITS,
  getGeminiApiKey,
  getTrustProxyHops,
} from './server/config.ts';
import { getDb } from './server/db.ts';
import { startDailyBackupScheduler } from './server/dbBackup.ts';
import { checkExternalBinaries } from './server/outgoingExtractor.ts';
import {
  buildHelmetMiddleware,
  securityHeadersMiddleware,
} from './server/middleware.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createGenerateRouter } from './server/routes/generate.ts';
import { createKnowledgeRouter } from './server/routes/knowledge.ts';
import { createLearningRouter } from './server/routes/learning.ts';
import { createLettersRouter } from './server/routes/letters.ts';
import { createTemplatesRouter } from './server/routes/templates.ts';
import { createUserDataRouter } from './server/routes/userData.ts';
import { createVehiclesRouter } from './server/routes/vehicles.ts';
import { claimLegacyTemplatesAndLetters } from './server/templatesStore.ts';
import { claimLegacyVehicles } from './server/vehiclesStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(opts?: { ownerEnvConfiguredAtStartup?: boolean }) {
  warmKnowledgeBaseIndex(EXAMPLES);
  const ownerEnvConfigured =
    opts?.ownerEnvConfiguredAtStartup ??
    Boolean(process.env.OWNER_INITIAL_PASSWORD?.trim());

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', getTrustProxyHops());
  app.use(buildHelmetMiddleware());
  app.use(securityHeadersMiddleware);

  // Standard API payload limit (1 MB); /api/outgoing/analyze applies its own 25 MB parser
  app.use((req, res, next) => {
    if (req.path === '/api/outgoing/analyze') {
      next();
      return;
    }
    express.json({ limit: BODY_LIMITS.standard })(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      modelsConfigured: Boolean(AI_MODELS.primary),
      hasApiKey: Boolean(getGeminiApiKey()),
    });
  });

  app.get('/api/time', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const now = getBaghdadNow(new Date());
    res.json({
      now,
      serverEpochMs: Date.now(),
    });
  });

  app.use('/api/auth', createAuthRouter(ownerEnvConfigured));
  app.use('/api/book-templates', createTemplatesRouter());
  app.use('/api/generated-letters', createLettersRouter());
  app.use('/api/vehicles', createVehiclesRouter());
  app.use('/api/generate', createGenerateRouter());
  app.use('/api/knowledge', createKnowledgeRouter());
  app.use('/api/learning', createLearningRouter());
  app.use('/api', createUserDataRouter());

  return app;
}

async function start() {
  const PORT = Number(process.env.PORT) || 3000;
  const ownerEnvConfiguredAtStartup = Boolean(
    process.env.OWNER_INITIAL_PASSWORD?.trim(),
  );

  // Open SQLite and run one-time JSON → SQLite migration before accepting traffic
  getDb();
  const bootstrappedOwner = bootstrapInitialOwnerFromEnv();
  if (bootstrappedOwner) {
    claimLegacyTemplatesAndLetters(bootstrappedOwner.id);
    claimLegacyVehicles(bootstrappedOwner.id);
  }

  startDailyBackupScheduler();
  void checkExternalBinaries(true);

  const app = createApp({ ownerEnvConfiguredAtStartup });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

// Run only when executed directly as entrypoint (not when imported by tests)
const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectEntry) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
