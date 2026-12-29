import { Router } from 'express';
import { parseCookies } from '../middleware/auth.js';
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  SESSION_TTL_MS,
  createSession,
  deleteSession
} from '../services/auth.js';

const INVALID_PASSWORD_MESSAGE = 'كلمة المرور غير صحيحة.';

export function createTaPublicAuthRouter({ db, passwordVerifier }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createTaPublicAuthRouter requires an initialized db instance.');
  }
  if (!passwordVerifier || typeof passwordVerifier.verify !== 'function') {
    throw new Error('createTaPublicAuthRouter requires a passwordVerifier with a verify method.');
  }

  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const isValid = await passwordVerifier.verify(req.body?.password);
      if (!isValid) {
        return res.status(401).json({ error: INVALID_PASSWORD_MESSAGE });
      }

      const { token } = createSession(db);
      res.cookie(SESSION_COOKIE_NAME, token, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: SESSION_TTL_MS
      });
      return res.status(200).json({ authenticated: true });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/logout', (req, res, next) => {
    try {
      const token = parseCookies(req.headers?.cookie)[SESSION_COOKIE_NAME];
      if (token) {
        deleteSession(db, token);
      }
      res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);
      return res.status(200).json({ authenticated: false });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

export function createTaProtectedRouter() {
  const router = Router();

  router.get('/session', (_req, res) => {
    return res.status(200).json({ authenticated: true });
  });

  return router;
}
