import path from 'node:path';
import express from 'express';
import compression from 'compression';
import { config } from './config.js';
import { buildClient, serveClient } from './static-assets.js';
import { createRepositories } from './db/pg/repositories.js';
import { createAuthService } from './services/auth.service.js';
import { createFileService } from './services/file.service.js';
import { createRecurringService } from './services/recurring.service.js';
import { createWorkspaceService } from './services/workspace.service.js';
import { createApiRouter } from './routes/index.js';
import { createLedgerRouter } from './routes/ledger.js';
import { errorHandler, notFoundApi, securityHeaders } from './middleware/index.js';

/** Composition root: pool → repositories → services → routes. The PostgreSQL pool is required. */
export function createApp({ pool, bundle = config.isProduction }) {
  const repos = createRepositories(pool);
  const auth = createAuthService(repos);
  const recurring = createRecurringService(repos);
  const workspaces = createWorkspaceService(repos, recurring);
  const files = createFileService(repos, workspaces.assertOwned);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(securityHeaders);
  if (bundle) app.use(serveClient(buildClient(config.clientDir)));   // before compression: already compressed
  app.use(compression());
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'up', time: new Date().toISOString() }); }
    catch { res.status(503).json({ ok: false, database: 'down' }); }
  });
  app.use('/api/ledger', createLedgerRouter({ pool, repos }));
  app.use('/api', createApiRouter({ repos, auth, workspaces, files }), notFoundApi);
  app.use(express.static(config.clientDir, { extensions: ['html'], maxAge: bundle ? '7d' : 0 }));
  app.get(/\.[a-z0-9]+$/i, (_req, res) => res.status(404).type('txt').send('Not found'));   // never answer a missing file with HTML
  app.get('/{*splat}', (_req, res) => bundle ? res.redirect('/') : res.sendFile(path.join(config.clientDir, 'index.html')));
  app.use(errorHandler);

  return { app, repos, services: { auth, workspaces, recurring, files } };
}
