import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const TEST_PASSWORD = 'attendance-test-password';
const UNAUTHORIZED_ERROR = 'Unauthorized. Please sign in.';

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-attendance-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

async function startServer(t) {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'app.db');
  let db = initDb(dbPath);
  t.after(() => {
    try { db.close(); } catch { /* already closed */ }
  });

  const app = createApp({
    db,
    distDir: path.join(dir, 'dist'),
    passwordVerifier: createPasswordVerifier(TEST_PASSWORD)
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      })
  );

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const loginRes = await fetch(`${baseUrl}/api/ta/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: TEST_PASSWORD })
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  return { baseUrl, db, dbPath, cookie };
}

async function request(baseUrl, method, apiPath, { cookie, body, rawBody } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  let payload;
  if (method !== 'GET' && method !== 'HEAD') {
    if (rawBody !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = rawBody;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(`${baseUrl}${apiPath}`, { method, headers, body: payload });
  const json = await res.json();
  return {
    status: res.status,
    json,
    contentType: res.headers.get('content-type') ?? '',
    setCookie: res.headers.get('set-cookie')
  };
}

async function taRequest(baseUrl, method, apiPath, options = {}) {
  return request(baseUrl, method, `/api/ta${apiPath}`, options);
}

async function seedCourseGroupStudent(ctx) {
  const { baseUrl, cookie } = ctx;
  const course = await taRequest(baseUrl, 'POST', '/courses', { cookie, body: { code: 'CS101', name: 'Intro to Programming' } });
  assert.equal(course.status, 201);
  const groupA = await taRequest(baseUrl, 'POST', `/courses/${course.json.course.id}/groups`, { cookie, body: { code: 'A', name: 'Group A' } });
  const groupB = await taRequest(baseUrl, 'POST', `/courses/${course.json.course.id}/groups`, { cookie, body: { code: 'B', name: 'Group B' } });
  assert.equal(groupA.status, 201);
  assert.equal(groupB.status, 201);
  const student = await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240001', name: 'سارة أحمد', email: 'sara@example.edu' } });
  assert.equal(student.status, 201);
  const enroll = await taRequest(baseUrl, 'PUT', `/courses/${course.json.course.id}/enrollments`, { cookie, body: { studentId: '20240001', groupId: groupA.json.group.id } });
  assert.equal(enroll.status, 200);
  return {
    courseId: course.json.course.id,
    groupAId: groupA.json.group.id,
    groupBId: groupB.json.group.id
  };
}

function deviceCookieFrom(res) {
  const header = res.setCookie;
  if (!header) return null;
  return header.split(';')[0];
}

test('unauthenticated requests to all TA attendance endpoints return 401 English JSON', async (t) => {
  const { baseUrl } = await startServer(t);
  const endpoints = [
    ['GET', '/attendance-sessions'],
    ['POST', '/attendance-sessions'],
    ['GET', '/attendance-sessions/1'],
    ['POST', '/attendance-sessions/1/close'],
    ['POST', '/attendance-sessions/1/reopen']
  ];
  for (const [method, apiPath] of endpoints) {
    const res = await taRequest(baseUrl, method, apiPath, { body: {} });
    assert.equal(res.status, 401, `${method} ${apiPath}`);
    assert.match(res.contentType, /application\/json/);
    assert.deepEqual(res.json, { error: UNAUTHORIZED_ERROR });
  }
});

test('normal attendance flow: auto code, check-in, live list, cross-group flagged', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, groupAId, groupBId } = await seedCourseGroupStudent(ctx);

  const s2 = await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240002', name: 'عمر علي', email: 'omar@example.edu' } });
  assert.equal(s2.status, 201);
  const enroll2 = await taRequest(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, { cookie, body: { studentId: '20240002', groupId: groupBId } });
  assert.equal(enroll2.status, 200);

  const created = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: true, requireClientIp: false }
  });
  assert.equal(created.status, 201);
  assert.match(created.json.session.code, /^[A-Z0-9]{6}$/);
  assert.equal(created.json.session.status, 'open');
  assert.equal(created.json.session.allowCrossGroup, true);
  assert.equal(created.json.session.requireClientIp, false);

  const code = created.json.session.code;
  const checkin1 = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    body: { code, studentId: '20240001' }
  });
  assert.equal(checkin1.status, 201);
  assert.equal(checkin1.json.checkin.isCrossGroup, false);
  assert.equal(checkin1.json.checkin.studentName, 'سارة أحمد');
  const deviceCookie1 = deviceCookieFrom(checkin1);
  assert.match(deviceCookie1 ?? '', /^laa_device=/);

  const checkin2 = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    body: { code, studentId: '20240002' }
  });
  assert.equal(checkin2.status, 201);
  assert.equal(checkin2.json.checkin.isCrossGroup, true);
  assert.equal(checkin2.json.checkin.assignedGroupCode, 'B');

  const detail = await taRequest(baseUrl, 'GET', `/attendance-sessions/${created.json.session.id}`, { cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.session.checkinCount, 2);
  assert.equal(detail.json.checkins.length, 2);
  const ids = detail.json.checkins.map((c) => c.studentId).sort();
  assert.deepEqual(ids, ['20240001', '20240002']);
  const flagged = detail.json.checkins.find((c) => c.studentId === '20240002');
  assert.equal(flagged.isCrossGroup, true);
  assert.equal(flagged.assignedGroupCode, 'B');
});

test('failure cases: bad code, closed, not enrolled, cross-group disabled, invalid body', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, groupAId, groupBId } = await seedCourseGroupStudent(ctx);

  const created = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: false, requireClientIp: true }
  });
  const code = created.json.session.code;

  const badCode = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code: 'ZZZZ99', studentId: '20240001' } });
  assert.equal(badCode.status, 404);
  assert.match(badCode.json.error, /attendance session code/);

  const badBody = await request(baseUrl, 'POST', '/api/attendance/check-in', { rawBody: '[]' });
  assert.equal(badBody.status, 400);

  const invalidStudent = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: 'abc' } });
  assert.equal(invalidStudent.status, 400);
  assert.match(invalidStudent.json.error, /Student ID/);

  const unknownStudent = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: '99999999' } });
  assert.equal(unknownStudent.status, 404);
  assert.match(unknownStudent.json.error, /Student not found/);

  // student in different group, cross-group disabled
  await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240002', name: 'عمر علي', email: 'omar@example.edu' } });
  await taRequest(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, { cookie, body: { studentId: '20240002', groupId: groupBId } });
  const crossDisabled = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: '20240002' } });
  assert.equal(crossDisabled.status, 409);
  assert.match(crossDisabled.json.error, /another group/);

  // not enrolled in course
  await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240003', name: 'ليلى', email: 'laila@example.edu' } });
  const notEnrolled = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: '20240003' } });
  assert.equal(notEnrolled.status, 409);
  assert.match(notEnrolled.json.error, /not enrolled/);

  // close then reject
  const closed = await taRequest(baseUrl, 'POST', `/attendance-sessions/${created.json.session.id}/close`, { cookie });
  assert.equal(closed.status, 200);
  assert.equal(closed.json.session.status, 'closed');
  const closedCheckin = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: '20240001' } });
  assert.equal(closedCheckin.status, 409);
  assert.match(closedCheckin.json.error, /closed/);
});

test('duplicate student and duplicate device are rejected; IP rule follows session setting', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, groupAId } = await seedCourseGroupStudent(ctx);
  await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240002', name: 'عمر علي', email: 'omar@example.edu' } });
  await taRequest(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, { cookie, body: { studentId: '20240002', groupId: groupAId } });
  await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240003', name: 'ليلى', email: 'laila@example.edu' } });
  await taRequest(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, { cookie, body: { studentId: '20240003', groupId: groupAId } });

  // IP enforcement ON (default) - same test host IP means different device cookie is blocked by IP rule.
  const sessionIpOn = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: false, requireClientIp: true }
  });
  const codeOn = sessionIpOn.json.session.code;

  const first = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code: codeOn, studentId: '20240001' } });
  assert.equal(first.status, 201);
  const device1 = deviceCookieFrom(first);

  const dupStudent = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    cookie: 'laa_device=deadbeef'.padEnd(74, '0'),
    body: { code: codeOn, studentId: '20240001' }
  });
  assert.equal(dupStudent.status, 409);
  assert.match(dupStudent.json.error, /already checked in/);

  const dupDevice = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    cookie: device1,
    body: { code: codeOn, studentId: '20240002' }
  });
  assert.equal(dupDevice.status, 409);
  assert.match(dupDevice.json.error, /This device/);

  const diffDeviceSameIp = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    cookie: 'laa_device=' + 'a'.repeat(64),
    body: { code: codeOn, studentId: '20240002' }
  });
  assert.equal(diffDeviceSameIp.status, 409);
  assert.match(diffDeviceSameIp.json.error, /This IP address/);

  // IP enforcement OFF - different device from same IP is allowed.
  const sessionIpOff = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: false, requireClientIp: false }
  });
  const codeOff = sessionIpOff.json.session.code;
  const off1 = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code: codeOff, studentId: '20240001' } });
  assert.equal(off1.status, 201);
  const off2 = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    cookie: 'laa_device=' + 'b'.repeat(64),
    body: { code: codeOff, studentId: '20240002' }
  });
  assert.equal(off2.status, 201);
  const off3 = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    cookie: 'laa_device=' + 'c'.repeat(64),
    body: { code: codeOff, studentId: '20240003' }
  });
  assert.equal(off3.status, 201);
});

test('reopen keeps existing check-ins and allows new check-ins; invalid session IDs rejected', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, groupAId } = await seedCourseGroupStudent(ctx);
  await taRequest(baseUrl, 'POST', '/students', { cookie, body: { studentId: '20240002', name: 'عمر علي', email: 'omar@example.edu' } });
  await taRequest(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, { cookie, body: { studentId: '20240002', groupId: groupAId } });

  const created = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: false, requireClientIp: false }
  });
  const sessionId = created.json.session.id;
  const code = created.json.session.code;

  const first = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: '20240001' } });
  assert.equal(first.status, 201);

  const closeRes = await taRequest(baseUrl, 'POST', `/attendance-sessions/${sessionId}/close`, { cookie });
  assert.equal(closeRes.status, 200);
  assert.equal(closeRes.json.session.status, 'closed');

  const blocked = await request(baseUrl, 'POST', '/api/attendance/check-in', { body: { code, studentId: '20240002' } });
  assert.equal(blocked.status, 409);

  const reopenRes = await taRequest(baseUrl, 'POST', `/attendance-sessions/${sessionId}/reopen`, { cookie });
  assert.equal(reopenRes.status, 200);
  assert.equal(reopenRes.json.session.status, 'open');
  assert.equal(reopenRes.json.session.closedAt, null);

  const detailBefore = await taRequest(baseUrl, 'GET', `/attendance-sessions/${sessionId}`, { cookie });
  assert.equal(detailBefore.json.checkins.length, 1);

  const second = await request(baseUrl, 'POST', '/api/attendance/check-in', {
    cookie: 'laa_device=' + 'd'.repeat(64),
    body: { code, studentId: '20240002' }
  });
  assert.equal(second.status, 201);

  const detailAfter = await taRequest(baseUrl, 'GET', `/attendance-sessions/${sessionId}`, { cookie });
  assert.equal(detailAfter.json.checkins.length, 2);

  const badId = await taRequest(baseUrl, 'GET', '/attendance-sessions/abc', { cookie });
  assert.equal(badId.status, 400);
  const missing = await taRequest(baseUrl, 'GET', '/attendance-sessions/99999', { cookie });
  assert.equal(missing.status, 404);
});

test('migration 004 upgrades Story 03 DB and student ID edit cascades to attendance_checkins', async (t) => {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'story03.db');

  // Simulate a Story 03-era DB by initializing then inserting data before 004 existed? 
  // We can't remove 004 from code, but we can prove upgrade path by creating a DB with
  // pre-004 schema_migrations state and data, then running initDb.
  const legacy = new DatabaseSync(dbPath);
  legacy.exec('PRAGMA foreign_keys = ON;');
  legacy.exec(`
    CREATE TABLE schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO schema_migrations (name) VALUES ('001_schema_migrations');
    INSERT INTO schema_migrations (name) VALUES ('002_ta_sessions');
    INSERT INTO schema_migrations (name) VALUES ('003_courses_groups_students');
    CREATE TABLE ta_sessions (
      token_hash TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );
    CREATE TABLE groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      UNIQUE (course_id, code),
      UNIQUE (course_id, name),
      UNIQUE (id, course_id)
    );
    CREATE TABLE students (
      student_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE
    );
    CREATE TABLE enrollments (
      student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      group_id INTEGER NOT NULL,
      PRIMARY KEY (student_id, course_id),
      FOREIGN KEY (group_id, course_id) REFERENCES groups(id, course_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
    INSERT INTO ta_sessions (token_hash, created_at, expires_at) VALUES ('${'f'.repeat(64)}', 1, 9999999999999);
    INSERT INTO courses (id, code, name) VALUES (1, 'CS101', 'Intro to Programming');
    INSERT INTO groups (id, course_id, code, name) VALUES (10, 1, 'A', 'Group A');
    INSERT INTO students (student_id, name, email) VALUES ('20240001', 'سارة', 'sara@example.edu');
    INSERT INTO enrollments (student_id, course_id, group_id) VALUES ('20240001', 1, 10);
  `);
  legacy.close();

  let db = initDb(dbPath);
  t.after(() => {
    try { db.close(); } catch { /* already closed */ }
  });

  const migrations = db.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name);
  assert.deepEqual(migrations, [
    '001_schema_migrations',
    '002_ta_sessions',
    '003_courses_groups_students',
    '004_attendance_sessions',
    '005_quizzes',
    '006_quiz_runtime'
  ]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM enrollments').get().count, 1);

  // insert attendance rows and prove cascade on student_id update (D-13)
  db.prepare(
    `INSERT INTO attendance_sessions (id, course_id, group_id, code, allow_cross_group, require_client_ip, status)
     VALUES (1, 1, 10, 'ABC123', 0, 1, 'open')`
  ).run();
  db.prepare(
    `INSERT INTO attendance_checkins (session_id, course_id, student_id, assigned_group_id, is_cross_group, device_token_hash, client_ip)
     VALUES (1, 1, '20240001', 10, 0, '${'1'.repeat(64)}', '127.0.0.1')`
  ).run();

  db.prepare("UPDATE students SET student_id = '20249999' WHERE student_id = '20240001'").run();
  const checkin = db.prepare('SELECT student_id FROM attendance_checkins WHERE session_id = 1').get();
  assert.equal(checkin.student_id, '20249999');

  // idempotent reopen
  db.close();
  db = initDb(dbPath);
  const migrations2 = db.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name);
  assert.deepEqual(migrations2, migrations);
  assert.equal(db.prepare('SELECT student_id FROM attendance_checkins WHERE session_id = 1').get().student_id, '20249999');
});

test('TA create-session validation rejects bad input and cross-course group mismatch', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, groupAId } = await seedCourseGroupStudent(ctx);

  const otherCourse = await taRequest(baseUrl, 'POST', '/courses', { cookie, body: { code: 'MATH101', name: 'Calculus I' } });
  const otherGroup = await taRequest(baseUrl, 'POST', `/courses/${otherCourse.json.course.id}/groups`, { cookie, body: { code: 'Z', name: 'Group Z' } });

  const mismatch = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: otherGroup.json.group.id, allowCrossGroup: false, requireClientIp: true }
  });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.json.error, /does not belong/);

  const badBool = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: 'yes', requireClientIp: true }
  });
  assert.equal(badBool.status, 400);

  const missing = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId: 99999, groupId: groupAId, allowCrossGroup: false, requireClientIp: true }
  });
  assert.equal(missing.status, 404);
});
