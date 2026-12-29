import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'ta_session';
export const SESSION_TTL_MS = 43_200_000; // 12 hours
export const SESSION_COOKIE_OPTIONS = Object.freeze({
  httpOnly: true,
  sameSite: 'lax',
  path: '/'
});

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function runScrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, (error, derivedKey) => {
      if (error) {
        reject(error);
      } else {
        resolve(derivedKey);
      }
    });
  });
}

export function createPasswordVerifier(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('createPasswordVerifier requires a non-empty password string.');
  }

  const salt = crypto.randomBytes(SALT_LENGTH);
  const expectedHash = crypto.scryptSync(password, salt, KEY_LENGTH);

  return {
    async verify(candidate) {
      const derived = await runScrypt(
        typeof candidate === 'string' ? candidate : '',
        salt
      );
      const isValidString = typeof candidate === 'string' && candidate.length > 0;
      return isValidString && crypto.timingSafeEqual(derived, expectedHash);
    }
  };
}

export function createSession(db) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  db.prepare('DELETE FROM ta_sessions WHERE expires_at <= ?').run(now);
  db.prepare(
    'INSERT INTO ta_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)'
  ).run(tokenHash, now, expiresAt);

  return { token, expiresAt };
}

export function findValidSession(db, token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    return null;
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare('SELECT token_hash, expires_at FROM ta_sessions WHERE token_hash = ?')
    .get(tokenHash);

  if (!row) {
    return null;
  }

  if (row.expires_at <= Date.now()) {
    db.prepare('DELETE FROM ta_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return { tokenHash: row.token_hash, expiresAt: row.expires_at };
}

export function deleteSession(db, token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    return;
  }

  db.prepare('DELETE FROM ta_sessions WHERE token_hash = ?').run(hashToken(token));
}
