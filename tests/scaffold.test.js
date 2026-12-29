import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';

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

async function startTestServer(t, { db, distDir }) {
  const app = createApp({ db, distDir });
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
  const defaults = loadConfig({});
  assert.equal(defaults.host, '0.0.0.0');
  assert.equal(defaults.port, 3000);
  assert.ok(defaults.dbPath.endsWith(path.join('data', 'app.db')));
  assert.ok(defaults.distDir.endsWith('dist'));

  for (const badPort of ['', 'abc', '0', '65536', '-1', '3000.5']) {
    assert.throws(() => loadConfig({ PORT: badPort }), /Invalid PORT/);
  }
  for (const blank of ['', '   ']) {
    assert.throws(() => loadConfig({ HOST: blank }), /Invalid HOST/);
    assert.throws(() => loadConfig({ DB_PATH: blank }), /Invalid DB_PATH/);
    assert.throws(() => loadConfig({ DIST_DIR: blank }), /Invalid DIST_DIR/);
  }
});

test('initDb enables WAL, foreign_keys, busy_timeout, schema_migrations, and is idempotent', (t) => {
  const tempDir = createTempDir(t);
  const dbPath = path.join(tempDir, 'nested', 'test.db');

  const db1 = initDb(dbPath);
  const mode = db1.prepare('PRAGMA journal_mode').get();
  const foreignKeys = db1.prepare('PRAGMA foreign_keys').get();
  const busyTimeout = db1.prepare('PRAGMA busy_timeout').get();
  const migrations1 = db1.prepare('SELECT name FROM schema_migrations').all();
  db1.close();

  assert.equal(mode.journal_mode, 'wal');
  assert.equal(foreignKeys.foreign_keys, 1);
  assert.equal(busyTimeout.timeout, 5000);
  assert.deepEqual(migrations1.map((row) => row.name), ['001_schema_migrations']);

  const db2 = initDb(dbPath);
  const migrations2 = db2.prepare('SELECT name FROM schema_migrations').all();
  db2.close();

  assert.deepEqual(migrations2.map((row) => row.name), ['001_schema_migrations']);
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
  assert.deepEqual(await missingApiRes.json(), { error: 'API endpoint not found.' });

  const badJsonRes = await fetch(`${baseUrl}/api/unknown`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{invalid'
  });
  assert.equal(badJsonRes.status, 400);
  assert.deepEqual(await badJsonRes.json(), { error: 'Invalid JSON request body.' });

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
});

test('app returns 503 JSON on DB error and 404 JSON when client build is missing', async (t) => {
  const tempDir = createTempDir(t);
  const db = initDb(path.join(tempDir, 'app.db'));
  const missingDistDir = path.join(tempDir, 'no-dist');
  const baseUrl = await startTestServer(t, { db, distDir: missingDistDir });

  const missingBuildRes = await fetch(`${baseUrl}/`);
  assert.equal(missingBuildRes.status, 404);
  assert.deepEqual(await missingBuildRes.json(), {
    error: 'Client build not found. Run npm run build.'
  });

  db.close();
  const unhealthyRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(unhealthyRes.status, 503);
  assert.deepEqual(await unhealthyRes.json(), { status: 'error', db: 'error' });
});

test('client HTML shell declares Arabic language and RTL direction', () => {
  const html = fs.readFileSync(path.resolve('src/client/index.html'), 'utf8');
  assert.match(html, /<html[^>]*\blang="ar"[^>]*>/);
  assert.match(html, /<html[^>]*\bdir="rtl"[^>]*>/);
});
