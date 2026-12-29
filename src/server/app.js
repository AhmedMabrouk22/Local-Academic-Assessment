import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { checkDbHealth } from './db/index.js';

export function createApp({ db, distDir }) {
  if (!db) {
    throw new Error('createApp requires an initialized db instance.');
  }
  if (typeof distDir !== 'string' || !distDir.trim()) {
    throw new Error('createApp requires a non-empty distDir path.');
  }

  const resolvedDistDir = path.resolve(distDir.trim());
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    try {
      const ok = checkDbHealth(db);
      if (!ok) {
        return res.status(503).json({ status: 'error', db: 'error' });
      }
      return res.status(200).json({ status: 'ok', db: 'ok' });
    } catch {
      return res.status(503).json({ status: 'error', db: 'error' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(express.static(resolvedDistDir));

  const indexHtmlPath = path.join(resolvedDistDir, 'index.html');
  app.use((req, res, next) => {
    if (req.method !== 'GET') {
      return next();
    }
    if (req.path.startsWith('/assets/') || path.extname(req.path) !== '') {
      return res.status(404).type('text/plain').send('Not found');
    }
    if (!fs.existsSync(indexHtmlPath)) {
      return res.status(404).json({ error: 'Client build not found. Run npm run build.' });
    }
    return res.sendFile(indexHtmlPath);
  });

  app.use((err, _req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    const status = Number.isInteger(err.status) ? err.status : 500;
    const hideMessage = status >= 500 || err.expose === false;
    const message = hideMessage
      ? status >= 500
        ? 'Internal server error.'
        : 'Request failed.'
      : err.message;
    if (status >= 500) {
      console.error('Unhandled server error:', err);
    }
    return res.status(status).json({ error: message });
  });

  return app;
}
