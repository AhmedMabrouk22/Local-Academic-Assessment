import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { initDb } from '../src/server/db/index.js';
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  SESSION_TTL_MS,
  createPasswordVerifier,
  createSession,
  deleteSession,
  findValidSession
} from '../src/server/services/auth.js';
import { createRequireTaAuth, parseCookies } from '../src/server/middleware/auth.js';

const GUARD_401_BODY = { error: 'غير مصرّح بالوصول. يرجى تسجيل الدخول.' };
const TEST_PASSWORD = 'auth-unit-test-password-123';

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-auth-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function startServer(t, app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
  });
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

test('session constants and cookie options match plain-HTTP LAN requirements', () => {
  assert.equal(SESSION_COOKIE_NAME, 'ta_session');
  assert.equal(SESSION_TTL_MS, 43_200_000);
  assert.deepEqual(SESSION_COOKIE_OPTIONS, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/'
  });
  assert.equal('secure' in SESSION_COOKIE_OPTIONS, false);
});

test('createPasswordVerifier verifies exact password only and handles invalid candidates', async (t) => {
  const verifier = createPasswordVerifier(TEST_PASSWORD);
  assert.deepEqual(Object.keys(verifier), ['verify']);
  assert.ok(!JSON.stringify(verifier).includes(TEST_PASSWORD));

  assert.equal(await verifier.verify(TEST_PASSWORD), true);
  for (const bad of [
    'wrong-password-456',
    TEST_PASSWORD + 'x',
    TEST_PASSWORD.slice(1),
    '',
    undefined,
    null,
    12345678,
    ['auth-unit-test-password-123'],
    { password: TEST_PASSWORD }
  ]) {
    assert.equal(await verifier.verify(bad), false);
  }

  // Independent verifiers hash with different salts yet both verify the same password.
  const secondVerifier = createPasswordVerifier(TEST_PASSWORD);
  assert.equal(await secondVerifier.verify(TEST_PASSWORD), true);

  for (const badConfig of ['', undefined, null, 12345678]) {
    assert.throws(() => createPasswordVerifier(badConfig), /non-empty password string/);
  }
});

test('session store hashes tokens in SQLite, enforces format/expiry, and prunes lazily', (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'sessions.db'));
  t.after(() => db.close());

  const { token, expiresAt } = createSession(db);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(token.length, 43);

  const rows = db.prepare('SELECT * FROM ta_sessions').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, sha256Hex(token));
  assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(rows[0].token_hash, token);
  assert.ok(!JSON.stringify(rows[0]).includes(token));
  assert.equal(rows[0].expires_at, expiresAt);
  assert.equal(rows[0].expires_at - rows[0].created_at, SESSION_TTL_MS);
  assert.ok(Math.abs(rows[0].created_at - Date.now()) < 5_000);

  const found = findValidSession(db, token);
  assert.deepEqual(found, {
    tokenHash: sha256Hex(token),
    expiresAt
  });

  for (const badToken of [
    '',
    'short',
    token + 'a',
    token.slice(1),
    '!'.repeat(43),
    token.slice(0, 10) + ' ' + token.slice(11),
    null,
    undefined,
    12345
  ]) {
    assert.equal(findValidSession(db, badToken), null);
  }

  // Invalid deletes are no-ops; valid delete revokes immediately.
  deleteSession(db, 'not-a-valid-token');
  assert.notEqual(findValidSession(db, token), null);
  deleteSession(db, token);
  assert.equal(findValidSession(db, token), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 0);

  // createSession lazily prunes already-expired rows without touching valid ones.
  const keep = createSession(db);
  db.prepare(
    'INSERT INTO ta_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)'
  ).run('c'.repeat(64), Date.now() - 10_000, Date.now() - 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 2);

  createSession(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 2);
  assert.notEqual(findValidSession(db, keep.token), null);

  // Expired rows are also rejected and removed on lookup.
  db.prepare('UPDATE ta_sessions SET expires_at = ? WHERE token_hash = ?').run(
    Date.now() - 1,
    sha256Hex(keep.token)
  );
  assert.equal(findValidSession(db, keep.token), null);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS count FROM ta_sessions WHERE token_hash = ?').get(sha256Hex(keep.token)).count,
    0
  );
});

test('parseCookies handles encoding, extra equals signs, bad escapes, and prototype keys', () => {
  assert.equal(Object.keys(parseCookies(undefined)).length, 0);
  assert.equal(Object.keys(parseCookies('')).length, 0);
  assert.equal(Object.keys(parseCookies(42)).length, 0);

  const parsed = parseCookies('a=1; ta_session=abc_def-123; other=x=y; bad=%ZZ; cut=%E0%A4%A; also=1');
  assert.equal(parsed.a, '1');
  assert.equal(parsed.ta_session, 'abc_def-123');
  assert.equal(parsed.other, 'x=y');
  assert.equal(parsed.also, '1');
  assert.equal('bad' in parsed, false);
  assert.equal('cut' in parsed, false);
  assert.equal(parseCookies('name=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7').name, 'مرحبا');

  const protoCookies = parseCookies('__proto__=safe; toString=own; constructor=c; ta_session=tok');
  assert.equal(protoCookies.__proto__, 'safe');
  assert.equal(protoCookies.toString, 'own');
  assert.equal(protoCookies.constructor, 'c');
  assert.equal(protoCookies.ta_session, 'tok');
  assert.equal(protoCookies.missing, undefined);
});

test('createRequireTaAuth guards all HTTP methods, attaches session, and forwards DB errors', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'guard.db'));

  const app = express();
  app.use('/api/ta', createRequireTaAuth({ db }));
  app.get('/api/ta/session', (req, res) => {
    res.status(200).json({ ok: true, session: req.taSession });
  });
  app.all('/api/ta/future-route', (req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use((err, _req, res, _next) => {
    res.status(500).json({ error: 'handled-by-error-middleware' });
  });

  const baseUrl = await startServer(t, app);

  // Unauthenticated requests fail with Arabic 401 JSON (never HTML or 500).
  for (const [method, path] of [
    ['GET', '/api/ta/session'],
    ['POST', '/api/ta/session'],
    ['GET', '/api/ta/future-route'],
    ['DELETE', '/api/ta/future-route']
  ]) {
    const res = await fetch(baseUrl + path, { method });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), GUARD_401_BODY);
  }

  // Valid session cookie authenticates and attaches req.taSession.
  const { token } = createSession(db);
  const okRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: `ta_session=${token}` }
  });
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.ok, true);
  assert.equal(okBody.session.tokenHash, sha256Hex(token));

  // Tampered token, wrong cookie name, and malformed percent-encoding all get 401.
  const tamperedLastChar = token.endsWith('A') ? 'B' : 'A';
  const tampered = token.slice(0, -1) + tamperedLastChar;
  for (const cookieHeader of [
    `ta_session=${tampered}`,
    `other_session=${token}`,
    'ta_session=%ZZ',
    'ta_session=%E0%A4%A',
    'ta_session=',
    'garbage-without-equals'
  ]) {
    const res = await fetch(`${baseUrl}/api/ta/session`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), GUARD_401_BODY);
  }

  // Logout-equivalent revocation and expiry both reject the previously valid cookie.
  deleteSession(db, token);
  const revokedRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: `ta_session=${token}` }
  });
  assert.equal(revokedRes.status, 401);

  const expiredSession = createSession(db);
  db.prepare('UPDATE ta_sessions SET expires_at = ? WHERE token_hash = ?').run(
    Date.now() - 10,
    sha256Hex(expiredSession.token)
  );
  const expiredRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: `ta_session=${expiredSession.token}` }
  });
  assert.equal(expiredRes.status, 401);

  // Database errors go to next(err) (Express error handler) rather than being swallowed as 401.
  // Uses a syntactically valid token so findValidSession queries the closed DB.
  db.close();
  const dbErrorRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: `ta_session=${expiredSession.token}` }
  });
  assert.equal(dbErrorRes.status, 500);
  assert.deepEqual(await dbErrorRes.json(), { error: 'handled-by-error-middleware' });
});
