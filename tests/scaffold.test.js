import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/server/config.js';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const scaffoldPasswordVerifier = createPasswordVerifier('scaffold-test-password');

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-scaffold-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function createDistFixture(baseDir) {
  const distDir = path.join(baseDir, 'dist');
  fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html><head><title>Local Academic Assessment</title></head><body><div id="root"></div></body></html>'
  );
  fs.writeFileSync(path.join(distDir, 'assets', 'app.js'), 'console.log("ok");');
  return distDir;
}

async function startTestServer(t, { db, distDir, passwordVerifier = scaffoldPasswordVerifier }) {
  const app = createApp({ db, distDir, passwordVerifier });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

test('loadConfig returns defaults and rejects invalid env values', () => {
  const defaults = loadConfig({ TA_PASSWORD: 'scaffold-test-password' });
  assert.equal(defaults.host, '0.0.0.0');
  assert.equal(defaults.port, 3000);
  assert.ok(defaults.dbPath.endsWith(path.join('data', 'app.db')));
  assert.ok(defaults.distDir.endsWith('dist'));
  assert.equal(defaults.taPassword, 'scaffold-test-password');

  for (const badPort of ['', 'abc', '0', '65536', '-1', '3000.5']) {
    assert.throws(() => loadConfig({ PORT: badPort }), /Invalid PORT/);
  }
  for (const blank of ['', '   ']) {
    assert.throws(() => loadConfig({ HOST: blank }), /Invalid HOST/);
    assert.throws(() => loadConfig({ DB_PATH: blank }), /Invalid DB_PATH/);
    assert.throws(() => loadConfig({ DIST_DIR: blank }), /Invalid DIST_DIR/);
  }

  for (const badPassword of [undefined, '', '1234567', '        ', 12345678, null]) {
    assert.throws(
      () => loadConfig({ TA_PASSWORD: badPassword }),
      /Invalid TA_PASSWORD: must be a non-blank string of at least 8 characters\./
    );
  }
  assert.throws(() => loadConfig({}), /Invalid TA_PASSWORD/);
  assert.equal(loadConfig({ TA_PASSWORD: ' pass word 1 ' }).taPassword, ' pass word 1 ');
});

test('initDb enables WAL, foreign_keys, busy_timeout, schema_migrations, and is idempotent', (t) => {
  const tempDir = createTempDir(t);
  const dbPath = path.join(tempDir, 'nested', 'test.db');

  const db1 = initDb(dbPath);
  const mode = db1.prepare('PRAGMA journal_mode').get();
  const foreignKeys = db1.prepare('PRAGMA foreign_keys').get();
  const busyTimeout = db1.prepare('PRAGMA busy_timeout').get();
  const migrations1 = db1.prepare('SELECT name FROM schema_migrations ORDER BY id').all();
  const sessionColumns = db1.prepare('PRAGMA table_info(ta_sessions)').all();
  const sessionCount = db1.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count;
  db1.close();

  assert.equal(mode.journal_mode, 'wal');
  assert.equal(foreignKeys.foreign_keys, 1);
  assert.equal(busyTimeout.timeout, 5000);
  assert.deepEqual(migrations1.map((row) => row.name), [
    '001_schema_migrations',
    '002_ta_sessions',
    '003_courses_groups_students',
    '004_attendance_sessions',
    '005_quizzes',
    '006_quiz_runtime'
  ]);
  assert.deepEqual(
    sessionColumns.map((col) => [col.name, col.type, col.pk]),
    [
      ['token_hash', 'TEXT', 1],
      ['created_at', 'INTEGER', 0],
      ['expires_at', 'INTEGER', 0]
    ]
  );
  assert.equal(sessionColumns.find((col) => col.name === 'created_at').notnull, 1);
  assert.equal(sessionColumns.find((col) => col.name === 'expires_at').notnull, 1);
  assert.equal(sessionCount, 0);

  const db2 = initDb(dbPath);
  const migrations2 = db2.prepare('SELECT name FROM schema_migrations ORDER BY id').all();
  db2.close();

  assert.deepEqual(migrations2.map((row) => row.name), [
    '001_schema_migrations',
    '002_ta_sessions',
    '003_courses_groups_students',
    '004_attendance_sessions',
    '005_quizzes',
    '006_quiz_runtime'
  ]);
});

test('initDb upgrades an existing Story 01 database without losing rows and stays idempotent', (t) => {
  const tempDir = createTempDir(t);
  const dbPath = path.join(tempDir, 'story01.db');

  const story01Db = new DatabaseSync(dbPath);
  story01Db.exec(`
    CREATE TABLE schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO schema_migrations (name) VALUES ('001_schema_migrations');
  `);
  story01Db.close();

  const upgraded = initDb(dbPath);
  try {
    const migrations = upgraded.prepare('SELECT id, name FROM schema_migrations ORDER BY id').all();
    assert.equal(migrations.length, 6);
    assert.deepEqual(
      migrations.map((row) => row.name),
      ['001_schema_migrations', '002_ta_sessions', '003_courses_groups_students', '004_attendance_sessions', '005_quizzes', '006_quiz_runtime']
    );
    assert.equal(migrations[0].id, 1);

    const insertSession = upgraded.prepare(
      'INSERT INTO ta_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)'
    );
    const now = Date.now();
    insertSession.run('a'.repeat(64), now, now + 60_000);
    assert.throws(() => insertSession.run('a'.repeat(64), now, now + 60_000));
    assert.throws(() =>
      upgraded
        .prepare('INSERT INTO ta_sessions (token_hash, created_at, expires_at) VALUES (?, ?, NULL)')
        .run('b'.repeat(64), now)
    );

    const stored = upgraded.prepare('SELECT * FROM ta_sessions').get();
    assert.equal(stored.token_hash, 'a'.repeat(64));
    assert.ok(Number.isInteger(stored.created_at) && Number.isInteger(stored.expires_at));
  } finally {
    upgraded.close();
  }

  const reopened = initDb(dbPath);
  try {
    const rows = reopened.prepare('SELECT name FROM schema_migrations ORDER BY id').all();
    assert.deepEqual(rows.map((row) => row.name), [
      '001_schema_migrations',
      '002_ta_sessions',
      '003_courses_groups_students',
      '004_attendance_sessions',
      '005_quizzes',
      '006_quiz_runtime'
    ]);
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);
  } finally {
    reopened.close();
  }
});

test('initDb throws clearly when DB_PATH points to an existing directory', (t) => {
  const tempDir = createTempDir(t);
  assert.throws(() => initDb(tempDir), /directory/);
});

test('app serves health JSON, static assets, SPA HTML, and 404/400 JSON errors', async (t) => {
  const tempDir = createTempDir(t);
  const dbPath = path.join(tempDir, 'app.db');
  const distDir = createDistFixture(tempDir);
  const relativeDistDir = path.relative(process.cwd(), distDir);
  const db = initDb(dbPath);
  t.after(() => db.close());

  const baseUrl = await startTestServer(t, { db, distDir: relativeDistDir });

  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { status: 'ok', db: 'ok' });

  const missingApiRes = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(missingApiRes.status, 404);
  assert.match(missingApiRes.headers.get('content-type') ?? '', /application\/json/);
  assert.deepEqual(await missingApiRes.json(), { error: 'Requested route not found.' });

  const badJsonRes = await fetch(`${baseUrl}/api/unknown`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{invalid'
  });
  assert.equal(badJsonRes.status, 400);
  assert.match(badJsonRes.headers.get('content-type') ?? '', /application\/json/);
  assert.deepEqual(await badJsonRes.json(), { error: 'Request body is not valid JSON.' });

  const assetRes = await fetch(`${baseUrl}/assets/app.js`);
  assert.equal(assetRes.status, 200);
  assert.match(await assetRes.text(), /console\.log/);

  const missingAssetRes = await fetch(`${baseUrl}/assets/missing.js`);
  assert.equal(missingAssetRes.status, 404);
  assert.doesNotMatch(missingAssetRes.headers.get('content-type') ?? '', /text\/html/);

  const rootRes = await fetch(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);
  assert.match(rootRes.headers.get('content-type') ?? '', /text\/html/);
  assert.match(await rootRes.text(), /Local Academic Assessment/);

  const spaRes = await fetch(`${baseUrl}/ta/login`);
  assert.equal(spaRes.status, 200);
  assert.match(spaRes.headers.get('content-type') ?? '', /text\/html/);
  assert.match(await spaRes.text(), /Local Academic Assessment/);

  const taShellRes = await fetch(`${baseUrl}/ta`);
  assert.equal(taShellRes.status, 200);
  assert.match(taShellRes.headers.get('content-type') ?? '', /text\/html/);
  assert.match(await taShellRes.text(), /Local Academic Assessment/);
});

test('createApp fails closed when passwordVerifier is missing or invalid', (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'app.db'));
  t.after(() => db.close());

  assert.throws(
    () => createApp({ db, distDir: tempDir }),
    /createApp requires a passwordVerifier with a verify method\./
  );
  for (const invalidVerifier of [undefined, null, {}, { verify: 'not-a-function' }]) {
    assert.throws(
      () => createApp({ db, distDir: tempDir, passwordVerifier: invalidVerifier }),
      /createApp requires a passwordVerifier with a verify method\./
    );
  }
});

test('app returns 503 JSON on DB error and 404 JSON when client build is missing', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'app.db'));
  const missingDistDir = path.join(tempDir, 'no-dist');
  const baseUrl = await startTestServer(t, { db, distDir: missingDistDir });

  const missingBuildRes = await fetch(`${baseUrl}/`);
  assert.equal(missingBuildRes.status, 404);
  assert.match(missingBuildRes.headers.get('content-type') ?? '', /application\/json/);
  assert.deepEqual(await missingBuildRes.json(), {
    error: 'UI build files are missing. Run npm run build.'
  });

  db.close();
  const unhealthyRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(unhealthyRes.status, 503);
  assert.deepEqual(await unhealthyRes.json(), { status: 'error', db: 'error' });
});

test('app error handler returns English JSON for 500, hidden non-5xx, and exposed non-5xx errors', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'errors.db'));
  t.after(() => db.close());
  const distDir = createDistFixture(tempDir);
  const loginPassword = 'scaffold-test-password';

  const cases = [
    {
      name: 'generic error without status returns 500 English JSON and logs without password',
      makeError() {
        return new Error('kaboom internal detail');
      },
      expectedStatus: 500,
      expectedBody: { error: 'An internal server error occurred.' },
      expectLogged: true
    },
    {
      name: 'non-5xx with expose === false returns generic English message',
      makeError() {
        const err = new Error('hidden internal detail');
        err.status = 403;
        err.expose = false;
        return err;
      },
      expectedStatus: 403,
      expectedBody: { error: 'Could not process the request.' },
      expectLogged: false
    },
    {
      name: 'non-5xx without expose === false surfaces err.message',
      makeError() {
        const err = new Error('Visible error message');
        err.status = 422;
        return err;
      },
      expectedStatus: 422,
      expectedBody: { error: 'Visible error message' },
      expectLogged: false
    }
  ];

  for (const testCase of cases) {
    await t.test(testCase.name, async (t) => {
      const passwordVerifier = {
        async verify() {
          throw testCase.makeError();
        }
      };
      const baseUrl = await startTestServer(t, { db, distDir, passwordVerifier });

      const loggedArgs = [];
      const originalConsoleError = console.error;
      console.error = (...args) => {
        loggedArgs.push(args);
      };
      t.after(() => {
        console.error = originalConsoleError;
      });

      const res = await fetch(`${baseUrl}/api/ta/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword })
      });
      console.error = originalConsoleError;

      assert.equal(res.status, testCase.expectedStatus);
      assert.match(res.headers.get('content-type') ?? '', /application\/json/);
      assert.deepEqual(await res.json(), testCase.expectedBody);
      assert.equal(res.headers.get('set-cookie'), null);
      if (testCase.expectLogged) {
        assert.equal(loggedArgs.length, 1);
        assert.ok(!JSON.stringify(loggedArgs).includes(loginPassword));
      } else {
        assert.equal(loggedArgs.length, 0);
      }
    });
  }
});

test('client HTML shell declares English language and LTR direction', () => {
  const html = fs.readFileSync(path.resolve('src/client/index.html'), 'utf8');
  assert.match(html, /<html[^>]*\blang="en"[^>]*>/);
  assert.match(html, /<html[^>]*\bdir="ltr"[^>]*>/);
});
