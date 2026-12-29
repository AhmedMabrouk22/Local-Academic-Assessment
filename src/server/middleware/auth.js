import { SESSION_COOKIE_NAME, findValidSession } from '../services/auth.js';

export function parseCookies(header) {
  const cookies = Object.create(null);
  if (typeof header !== 'string' || header.length === 0) {
    return cookies;
  }

  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) {
      continue;
    }

    const name = part.slice(0, eqIndex).trim();
    if (!name) {
      continue;
    }

    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      // Skip malformed cookie pairs instead of failing the whole request.
    }
  }

  return cookies;
}

export function createRequireTaAuth({ db }) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('createRequireTaAuth requires an initialized db instance.');
  }

  return function requireTaAuth(req, res, next) {
    try {
      const cookies = parseCookies(req.headers?.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      const session = token ? findValidSession(db, token) : null;

      if (!session) {
        return res.status(401).json({ error: 'غير مصرّح بالوصول. يرجى تسجيل الدخول.' });
      }

      req.taSession = session;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
