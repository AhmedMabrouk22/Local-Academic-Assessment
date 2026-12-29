import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
import { createApp } from '../src/server/app.js';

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

const ROUTE_TEST_PASSWORD = 'route-test-password-123';
const routePasswordVerifier = createPasswordVerifier(ROUTE_TEST_PASSWORD);

function createDistFixture(baseDir) {
  const distDir = path.join(baseDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html lang="ar" dir="rtl"><body><div id="root"></div></body></html>'
  );
  return distDir;
}

function startFullApp(t, db, distDir) {
  return startServer(t, createApp({ db, distDir, passwordVerifier: routePasswordVerifier }));
}

async function postLogin(baseUrl, password) {
  return fetch(`${baseUrl}/api/ta/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
}

test('full app login, guarded session, and logout set/clear cookies and revoke server-side', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'full.db'));
  t.after(() => db.close());
  const baseUrl = await startFullApp(t, db, createDistFixture(tempDir));

  // Health contract unchanged with auth configured.
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { status: 'ok', db: 'ok' });

  const loginRes = await postLogin(baseUrl, ROUTE_TEST_PASSWORD);
  assert.equal(loginRes.status, 200);
  assert.deepEqual(await loginRes.json(), { authenticated: true });

  const setCookie = loginRes.headers.get('set-cookie') ?? '';
  assert.ok(setCookie.startsWith('ta_session='), `Unexpected Set-Cookie: ${setCookie}`);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\//);
  assert.match(setCookie, /Max-Age=43200/);
  assert.equal(/secure/i.test(setCookie), false);

  const cookiePair = setCookie.split(';')[0];
  const rawToken = cookiePair.slice('ta_session='.length);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);
  const storedHash = db.prepare('SELECT token_hash FROM ta_sessions').get().token_hash;
  assert.match(storedHash, /^[0-9a-f]{64}$/);
  assert.notEqual(storedHash, rawToken);
  assert.equal(storedHash, sha256Hex(rawToken));

  const sessionRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: cookiePair }
  });
  assert.equal(sessionRes.status, 200);
  assert.deepEqual(await sessionRes.json(), { authenticated: true });

  // Logout with no request body revokes that session in SQLite and expires the cookie.
  const logoutRes = await fetch(`${baseUrl}/api/ta/logout`, {
    method: 'POST',
    headers: { Cookie: cookiePair }
  });
  assert.equal(logoutRes.status, 200);
  assert.deepEqual(await logoutRes.json(), { authenticated: false });
  const clearCookie = logoutRes.headers.get('set-cookie') ?? '';
  assert.ok(clearCookie.startsWith('ta_session=;'), `Unexpected clear cookie: ${clearCookie}`);
  assert.match(clearCookie, /Expires=Thu, 01 Jan 1970/);
  assert.match(clearCookie, /HttpOnly/i);
  assert.match(clearCookie, /SameSite=Lax/i);
  assert.match(clearCookie, /Path=\//);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 0);

  const replayRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: cookiePair }
  });
  assert.equal(replayRes.status, 401);
  assert.deepEqual(await replayRes.json(), GUARD_401_BODY);
});

test('full app rejects bad credentials, guards /api/ta namespace, and returns Arabic errors', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'errors.db'));
  t.after(() => db.close());
  const distDir = createDistFixture(tempDir);
  const baseUrl = await startFullApp(t, db, distDir);

  for (const badBody of [
    { password: 'wrong-password-xyz' },
    { password: '' },
    {},
    { password: 123 },
    { password: 12345678 },
    { password: null },
    { password: {} },
    { password: [ROUTE_TEST_PASSWORD] }
  ]) {
    const res = await fetch(`${baseUrl}/api/ta/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(badBody)
    });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), { error: 'كلمة المرور غير صحيحة.' });
    assert.equal(res.headers.get('set-cookie'), null);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 0);

  // Malformed JSON returns 400 Arabic JSON.
  const badJsonRes = await fetch(`${baseUrl}/api/ta/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid'
  });
  assert.equal(badJsonRes.status, 400);
  assert.match(badJsonRes.headers.get('content-type') ?? '', /application\/json/);
  assert.deepEqual(await badJsonRes.json(), { error: 'جسم الطلب ليس بصيغة JSON صالحة.' });

  // Guarded namespace rejects unauthenticated requests (including unknown future TA paths).
  for (const urlPath of ['/api/ta/session', '/api/ta/courses', '/api/ta/nonexistent']) {
    const res = await fetch(`${baseUrl}${urlPath}`);
    assert.equal(res.status, 401);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), GUARD_401_BODY);
  }

  // Non-TA API paths are never blocked by the TA guard (404 from /api handler, not 401).
  for (const urlPath of ['/api/attendance', '/api/unknown']) {
    const res = await fetch(`${baseUrl}${urlPath}`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), { error: 'المسار المطلوب غير موجود.' });
  }

  // Authenticated unknown /api/ta path falls through guard to Arabic 404 JSON.
  const loginRes = await postLogin(baseUrl, ROUTE_TEST_PASSWORD);
  const cookiePair = loginRes.headers.get('set-cookie').split(';')[0];
  const authedMissingRes = await fetch(`${baseUrl}/api/ta/nope`, {
    headers: { Cookie: cookiePair }
  });
  assert.equal(authedMissingRes.status, 404);
  assert.match(authedMissingRes.headers.get('content-type') ?? '', /application\/json/);
  assert.doesNotMatch(authedMissingRes.headers.get('content-type') ?? '', /text\/html/);
  assert.deepEqual(await authedMissingRes.json(), { error: 'المسار المطلوب غير موجود.' });

  // Idempotent logout without a cookie and with an invalid cookie both return 200 and clear cookie.
  for (const cookieHeader of [undefined, 'ta_session=invalid']) {
    const res = await fetch(`${baseUrl}/api/ta/logout`, {
      method: 'POST',
      headers: cookieHeader ? { Cookie: cookieHeader } : {}
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { authenticated: false });
    assert.match(res.headers.get('set-cookie') ?? '', /^ta_session=;/);
  }

  // SPA HTML fallback works for /, /ta, and /ta/login; unknown /api never serves HTML.
  for (const pagePath of ['/', '/ta', '/ta/login']) {
    const res = await fetch(`${baseUrl}${pagePath}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await res.text(), /id="root"/);
  }

  // Missing client build returns Arabic 404 JSON.
  const tempDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-auth-nobuild-'));
  t.after(() => fs.rmSync(tempDir2, { recursive: true, force: true }));
  const missingBuildBaseUrl = await startServer(
    t,
    createApp({
      db,
      distDir: path.join(tempDir2, 'no-dist'),
      passwordVerifier: routePasswordVerifier
    })
  );
  const missingBuildRes = await fetch(`${missingBuildBaseUrl}/`);
  assert.equal(missingBuildRes.status, 404);
  assert.deepEqual(await missingBuildRes.json(), {
    error: 'ملفات الواجهة غير موجودة. يرجى تشغيل npm run build.'
  });
});

async function listenApp(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  let closed = false;
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    async close() {
      if (closed) return;
      closed = true;
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  };
}

async function getSessionWithCookie(baseUrl, cookiePair) {
  return fetch(`${baseUrl}/api/ta/session`, {
    headers: cookiePair ? { Cookie: cookiePair } : {}
  });
}

test('full app rejects forged, wrong-name, malformed, and revoked cookies with 401 Arabic JSON', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'cookie-matrix.db'));
  t.after(() => db.close());
  const baseUrl = await startFullApp(t, db, createDistFixture(tempDir));

  const loginRes = await postLogin(baseUrl, ROUTE_TEST_PASSWORD);
  assert.equal(loginRes.status, 200);
  const validCookie = loginRes.headers.get('set-cookie').split(';')[0];
  const validToken = validCookie.slice('ta_session='.length);
  const tamperedToken = (validToken.endsWith('A') ? 'B' : 'A') + validToken.slice(1);
  const forged43Token = crypto.randomBytes(32).toString('base64url');
  assert.match(forged43Token, /^[A-Za-z0-9_-]{43}$/);

  const badCookieHeaders = [
    undefined,
    `ta_session=${forged43Token}`,
    `other_session=${validToken}`,
    `ta_session=${tamperedToken}`,
    'ta_session=%ZZ',
    'ta_session=%E0%A4%A',
    'ta_session=',
    'garbage-without-equals'
  ];

  for (const cookieHeader of badCookieHeaders) {
    for (const urlPath of ['/api/ta/session', '/api/ta/courses', '/api/ta/future/subpath']) {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        headers: cookieHeader ? { Cookie: cookieHeader } : {}
      });
      assert.equal(res.status, 401, `Expected 401 for cookie=${cookieHeader} path=${urlPath}`);
      assert.match(res.headers.get('content-type') ?? '', /application\/json/);
      assert.doesNotMatch(res.headers.get('content-type') ?? '', /text\/html/);
      assert.equal(res.headers.get('set-cookie'), null);
      assert.deepEqual(await res.json(), GUARD_401_BODY);
    }
  }

  // Revoke the valid session, then replay its exact cookie on both paths.
  const logoutRes = await fetch(`${baseUrl}/api/ta/logout`, {
    method: 'POST',
    headers: { Cookie: validCookie }
  });
  assert.equal(logoutRes.status, 200);
  for (const urlPath of ['/api/ta/session', '/api/ta/courses']) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      headers: { Cookie: validCookie }
    });
    assert.equal(res.status, 401);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), GUARD_401_BODY);
  }
});

test('session survives full DB close/reopen and createApp restart with freshly salted verifier', async (t) => {
  const tempDir = createTempDir(t);
  const dbPath = path.join(tempDir, 'persistent.db');
  const distDir = createDistFixture(tempDir);

  const db1 = initDb(dbPath);
  let db1Closed = false;
  const closeDb1 = () => {
    if (!db1Closed) {
      db1Closed = true;
      db1.close();
    }
  };
  t.after(closeDb1);

  const verifier1 = createPasswordVerifier(ROUTE_TEST_PASSWORD);
  const server1 = await listenApp(
    createApp({ db: db1, distDir, passwordVerifier: verifier1 })
  );
  t.after(() => server1.close());

  const loginRes = await postLogin(server1.baseUrl, ROUTE_TEST_PASSWORD);
  assert.equal(loginRes.status, 200);
  const cookiePair = loginRes.headers.get('set-cookie').split(';')[0];

  // Full shutdown of the first HTTP server and SQLite handle.
  await server1.close();
  closeDb1();

  const db2 = initDb(dbPath);
  t.after(() => db2.close());
  assert.equal(db2.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);

  const verifier2 = createPasswordVerifier(ROUTE_TEST_PASSWORD);
  assert.notEqual(verifier2, verifier1);
  const server2 = await listenApp(
    createApp({ db: db2, distDir, passwordVerifier: verifier2 })
  );
  t.after(() => server2.close());

  const healthRes = await fetch(`${server2.baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { status: 'ok', db: 'ok' });

  // Old cookie from before restart still authenticates against the reopened DB.
  const persistedRes = await getSessionWithCookie(server2.baseUrl, cookiePair);
  assert.equal(persistedRes.status, 200);
  assert.deepEqual(await persistedRes.json(), { authenticated: true });

  // Freshly salted verifier from the same TA_PASSWORD also authenticates new logins.
  const reloginRes = await postLogin(server2.baseUrl, ROUTE_TEST_PASSWORD);
  assert.equal(reloginRes.status, 200);

  // Forcing expires_at into the past rejects the old cookie (401) and deletes its row.
  const rawToken = cookiePair.slice('ta_session='.length);
  db2.prepare('UPDATE ta_sessions SET expires_at = ? WHERE token_hash = ?').run(
    Date.now() - 1_000,
    sha256Hex(rawToken)
  );
  const expiredRes = await getSessionWithCookie(server2.baseUrl, cookiePair);
  assert.equal(expiredRes.status, 401);
  assert.deepEqual(await expiredRes.json(), GUARD_401_BODY);
  assert.equal(
    db2.prepare('SELECT COUNT(*) AS count FROM ta_sessions WHERE token_hash = ?').get(sha256Hex(rawToken)).count,
    0
  );
});

test('two concurrent cookies are independent across logout and expiry; expired logout still clears', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'concurrent.db'));
  t.after(() => db.close());
  const baseUrl = await startFullApp(t, db, createDistFixture(tempDir));

  const loginA = await postLogin(baseUrl, ROUTE_TEST_PASSWORD);
  const loginB = await postLogin(baseUrl, ROUTE_TEST_PASSWORD);
  assert.equal(loginA.status, 200);
  assert.equal(loginB.status, 200);
  const cookieA = loginA.headers.get('set-cookie').split(';')[0];
  const cookieB = loginB.headers.get('set-cookie').split(';')[0];
  assert.notEqual(cookieA, cookieB);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 2);

  assert.equal((await getSessionWithCookie(baseUrl, cookieA)).status, 200);
  assert.equal((await getSessionWithCookie(baseUrl, cookieB)).status, 200);

  // Logout of A revokes only A; B stays valid.
  const logoutA = await fetch(`${baseUrl}/api/ta/logout`, {
    method: 'POST',
    headers: { Cookie: cookieA }
  });
  assert.equal(logoutA.status, 200);
  assert.deepEqual(await logoutA.json(), { authenticated: false });
  assert.match(logoutA.headers.get('set-cookie') ?? '', /^ta_session=;/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);

  assert.equal((await getSessionWithCookie(baseUrl, cookieA)).status, 401);
  const bStillOk = await getSessionWithCookie(baseUrl, cookieB);
  assert.equal(bStillOk.status, 200);
  assert.deepEqual(await bStillOk.json(), { authenticated: true });

  // Force B's expiry past: rejected on session check, row deleted, and logout with that expired cookie is 200.
  const rawB = cookieB.slice('ta_session='.length);
  db.prepare('UPDATE ta_sessions SET expires_at = ? WHERE token_hash = ?').run(
    Date.now() - 5_000,
    sha256Hex(rawB)
  );
  const expiredB = await getSessionWithCookie(baseUrl, cookieB);
  assert.equal(expiredB.status, 401);
  assert.deepEqual(await expiredB.json(), GUARD_401_BODY);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 0);

  const logoutExpiredB = await fetch(`${baseUrl}/api/ta/logout`, {
    method: 'POST',
    headers: { Cookie: cookieB }
  });
  assert.equal(logoutExpiredB.status, 200);
  assert.deepEqual(await logoutExpiredB.json(), { authenticated: false });
  assert.match(logoutExpiredB.headers.get('set-cookie') ?? '', /^ta_session=;/);
  assert.equal(logoutExpiredB.headers.get('set-cookie').includes('HttpOnly'), true);
});

const SERVER_ENTRY = path.resolve('src/server/index.js');

function cleanChildEnv(overrides = {}) {
  const env = { ...process.env, ...overrides };
  delete env.TA_PASSWORD;
  return env;
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

async function getFreePort() {
  const srv = net.createServer();
  await new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', resolve);
  });
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

function waitForExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
}

test('src/server/index.js fails fast without TA_PASSWORD or .env', async (t) => {
  const tempDir = createTempDir(t);
  const port = await getFreePort();
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: tempDir,
    env: cleanChildEnv({
      HOST: '127.0.0.1',
      PORT: String(port),
      DB_PATH: path.join(tempDir, 'missing-pass.db')
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForExit(child);
    }
  });

  const result = await withTimeout(
    waitForExit(child),
    10_000,
    'Timed out waiting for missing-password exit.'
  );

  assert.equal(result.code, 1, `Expected exit 1, got ${JSON.stringify({ result, stdout, stderr })}`);
  assert.match(stderr, /Invalid TA_PASSWORD: must be a non-blank string of at least 8 characters\./);
  assert.ok(!stdout.includes('Server listening on'), 'Server must not listen when TA_PASSWORD is missing');
});

test('src/server/index.js loads .env from cwd, authenticates with it, and shuts down cleanly', async (t) => {
  const tempDir = createTempDir(t);
  const envFilePassword = 'env-file-secret-password-987';
  fs.writeFileSync(path.join(tempDir, '.env'), `TA_PASSWORD=${envFilePassword}\n`, { mode: 0o600 });
  const port = await getFreePort();

  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: tempDir,
    env: cleanChildEnv({
      HOST: '127.0.0.1',
      PORT: String(port),
      DB_PATH: path.join(tempDir, 'env-loaded.db')
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForExit(child);
    }
  });

  // Poll health until ready (or fail if child exits early).
  const deadline = Date.now() + 10_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Server exited before ready: code=${child.exitCode} stderr=${stderr} stdout=${stdout}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // Not listening yet; retry shortly.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, `Server did not become ready: stderr=${stderr} stdout=${stdout}`);

  const wrongRes = await fetch(`${baseUrl}/api/ta/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'wrong-password-000' })
  });
  assert.equal(wrongRes.status, 401);

  const loginRes = await fetch(`${baseUrl}/api/ta/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: envFilePassword })
  });
  assert.equal(loginRes.status, 200);
  assert.deepEqual(await loginRes.json(), { authenticated: true });
  const cookiePair = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];
  assert.ok(cookiePair.startsWith('ta_session='));

  const sessionRes = await fetch(`${baseUrl}/api/ta/session`, {
    headers: { Cookie: cookiePair }
  });
  assert.equal(sessionRes.status, 200);

  // Logs must never contain the plaintext password.
  assert.ok(!stdout.includes(envFilePassword) && !stderr.includes(envFilePassword));

  child.kill('SIGTERM');
  const exitResult = await withTimeout(
    waitForExit(child),
    8_000,
    'Graceful shutdown timed out.'
  );
  assert.deepEqual(exitResult, { code: 0, signal: null });
});
