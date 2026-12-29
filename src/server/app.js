import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { checkDbHealth } from './db/index.js';
import { createRequireTaAuth } from './middleware/auth.js';
import { createAttendancePublicRouter } from './routes/attendance-public.js';
import { createTaAttendanceRouter } from './routes/attendance.js';
import { createTaProtectedRouter, createTaPublicAuthRouter } from './routes/auth.js';
import { createTaManagementRouter } from './routes/management.js';
import { createQuizPublicRouter } from './routes/quiz-public.js';
import { createTaQuizRuntimeRouter } from './routes/quiz-runtime.js';
import { createTaQuizzesRouter } from './routes/quizzes.js';
import { createTaCsvRouter } from './routes/csv.js';

export function createApp({ db, distDir, passwordVerifier }) {
  if (!db) {
    throw new Error('createApp requires an initialized db instance.');
  }
  if (typeof distDir !== 'string' || !distDir.trim()) {
    throw new Error('createApp requires a non-empty distDir path.');
  }
  if (!passwordVerifier || typeof passwordVerifier.verify !== 'function') {
    throw new Error('createApp requires a passwordVerifier with a verify method.');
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

  const requireTaAuth = createRequireTaAuth({ db });

  app.use('/api/ta', createTaPublicAuthRouter({ db, passwordVerifier }));

  // Public student-facing endpoints (outside /api/ta).
  app.use('/api/attendance', createAttendancePublicRouter({ db }));
  app.use('/api/quiz', createQuizPublicRouter({ db }));

  // Guard boundary: all TA management routers in Stories 03-07 must mount after this
  // line under /api/ta. Student-facing endpoints must mount outside /api/ta.
  app.use('/api/ta', requireTaAuth);
  app.use('/api/ta', createTaProtectedRouter());
  app.use('/api/ta', createTaManagementRouter({ db }));
  app.use('/api/ta', createTaAttendanceRouter({ db }));
  app.use('/api/ta', createTaQuizzesRouter({ db }));
  app.use('/api/ta', createTaQuizRuntimeRouter({ db }));
  app.use('/api/ta', createTaCsvRouter({ db }));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Requested route not found.' });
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
      return res.status(404).json({ error: 'UI build files are missing. Run npm run build.' });
    }
    return res.sendFile(indexHtmlPath);
  });

  app.use((err, _req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Request body is not valid JSON.' });
    }
    const status = Number.isInteger(err.status) ? err.status : 500;
    const hideMessage = status >= 500 || err.expose === false;
    const message = hideMessage
      ? status >= 500
        ? 'An internal server error occurred.'
        : 'Could not process the request.'
      : err.message;
    if (status >= 500) {
      console.error('Unhandled server error:', err);
    }
    const payload = { error: message };
    if (!hideMessage && Array.isArray(err.details) && err.details.length > 0) {
      payload.details = err.details;
    }
    return res.status(status).json(payload);
  });

  return app;
}
