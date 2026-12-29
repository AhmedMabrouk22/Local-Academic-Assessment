import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const TEST_PASSWORD = 'csv-test-password';
const UNAUTHORIZED_ERROR = 'Unauthorized. Please sign in.';
const ROSTER_HEADER = 'student_id,name,email,course_code,group_code';
const QUESTION_HEADER = 'type,text,points,option_1,option_2,option_3,option_4,option_5,option_6,correct_option';

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-csv-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

async function startServer(t) {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'app.db');
  const db = initDb(dbPath);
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
  return { baseUrl, db, cookie };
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
  const buffer = await res.arrayBuffer();
  const text = new TextDecoder('utf-8').decode(buffer);
  let json = null;
  try { json = JSON.parse(text); } catch { /* csv or plain text */ }
  return {
    status: res.status,
    text,
    buffer,
    json,
    contentType: res.headers.get('content-type') ?? '',
    contentDisposition: res.headers.get('content-disposition') ?? ''
  };
}

async function taRequest(baseUrl, method, apiPath, options = {}) {
  return request(baseUrl, method, `/api/ta${apiPath}`, options);
}

async function seedCourseGroup(ctx) {
  const { baseUrl, cookie } = ctx;
  const course = await taRequest(baseUrl, 'POST', '/courses', {
    cookie,
    body: { code: 'CS101', name: 'Intro to Programming' }
  });
  assert.equal(course.status, 201);
  const groupA = await taRequest(baseUrl, 'POST', `/courses/${course.json.course.id}/groups`, {
    cookie,
    body: { code: 'A', name: 'Group A' }
  });
  assert.equal(groupA.status, 201);
  const groupB = await taRequest(baseUrl, 'POST', `/courses/${course.json.course.id}/groups`, {
    cookie,
    body: { code: 'B', name: 'Group B' }
  });
  assert.equal(groupB.status, 201);
  return {
    courseId: course.json.course.id,
    groupAId: groupA.json.group.id,
    groupBId: groupB.json.group.id
  };
}

test('unauthenticated requests to all TA CSV endpoints return 401 English JSON', async (t) => {
  const { baseUrl } = await startServer(t);
  const endpoints = [
    ['POST', '/students/import-csv'],
    ['POST', '/quizzes/1/import-questions-csv'],
    ['GET', '/attendance-sessions/1/export.csv'],
    ['GET', '/quiz-sessions/1/export.csv']
  ];
  for (const [method, apiPath] of endpoints) {
    const res = await taRequest(baseUrl, method, apiPath, { body: {} });
    assert.equal(res.status, 401, `${method} ${apiPath}`);
    assert.equal(res.json.error, UNAUTHORIZED_ERROR);
  }
});

test('roster CSV import creates/updates students and enrollments atomically and idempotently', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  await seedCourseGroup(ctx);

  const csv = [
    '\uFEFF' + ROSTER_HEADER,
    '20240001,Sara Ahmed,sara@example.edu,CS101,A',
    '20240002,Omar Ali,omar@example.edu,CS101,B'
  ].join('\r\n');

  const first = await taRequest(baseUrl, 'POST', '/students/import-csv', { cookie, body: { csv } });
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, {
    ok: true, rows: 2, studentsCreated: 2, studentsUpdated: 0, enrollmentsUpserted: 2
  });

  const second = await taRequest(baseUrl, 'POST', '/students/import-csv', { cookie, body: { csv } });
  assert.equal(second.status, 200);
  assert.deepEqual(second.json, {
    ok: true, rows: 2, studentsCreated: 0, studentsUpdated: 2, enrollmentsUpserted: 2
  });

  // Re-import student 20240001 into group B on the same course (update enrollment).
  const updateGroup = await taRequest(baseUrl, 'POST', '/students/import-csv', {
    cookie,
    body: { csv: `${ROSTER_HEADER}\n20240001,Sara Ahmed,sara@example.edu,CS101,B` }
  });
  assert.equal(updateGroup.status, 200);
  assert.equal(updateGroup.json.studentsUpdated, 1);

  const enrollments = db.prepare('SELECT s.student_id, g.code AS group_code FROM enrollments e JOIN students s ON s.student_id = e.student_id JOIN groups g ON g.id = e.group_id').all();
  assert.deepEqual(enrollments.map((row) => ({ ...row })), [
    { student_id: '20240001', group_code: 'B' },
    { student_id: '20240002', group_code: 'B' }
  ]);
});

test('roster CSV import reports all row errors and writes nothing', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  await seedCourseGroup(ctx);

  const csv = [
    ROSTER_HEADER,
    '20240001,Sara,bad-email,CS101,A',
    '20240002,Omar,omar@example.edu,NO_COURSE,A',
    '20240003,Lina,lina@example.edu,CS101,NO_GROUP',
    '20240004,"Quoted, Name",quoted@example.edu,CS101,A',
    '20240004,Other,conflict@example.edu,CS101,A'
  ].join('\r\n');

  const res = await taRequest(baseUrl, 'POST', '/students/import-csv', { cookie, body: { csv } });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /Could not import/);
  assert.ok(Array.isArray(res.json.details));
  assert.equal(res.json.details.length, 4);
  assert.deepEqual(res.json.details.map((d) => d.row), [2, 3, 4, 6]);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM students').get().c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM enrollments').get().c, 0);
});

test('roster CSV rejects missing/invalid headers, duplicate enrollment, and mismatched email owner', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  await seedCourseGroup(ctx);

  const badHeader = await taRequest(baseUrl, 'POST', '/students/import-csv', {
    cookie,
    body: { csv: 'student_id,name,email\n1,A,a@example.com' }
  });
  assert.equal(badHeader.status, 400);

  const missingCsv = await taRequest(baseUrl, 'POST', '/students/import-csv', { cookie, body: {} });
  assert.equal(missingCsv.status, 400);

  const dup = await taRequest(baseUrl, 'POST', '/students/import-csv', {
    cookie,
    body: { csv: `${ROSTER_HEADER}\n1,A,a@example.com,CS101,A\n1,A,a@example.com,CS101,B` }
  });
  assert.equal(dup.status, 400);
  assert.equal(dup.json.details[0].row, 3);

  const seed = await taRequest(baseUrl, 'POST', '/students/import-csv', {
    cookie,
    body: { csv: `${ROSTER_HEADER}\n1,A,a@example.com,CS101,A` }
  });
  assert.equal(seed.status, 200);

  const conflict = await taRequest(baseUrl, 'POST', '/students/import-csv', {
    cookie,
    body: { csv: `${ROSTER_HEADER}\n2,B,a@example.com,CS101,A` }
  });
  assert.equal(conflict.status, 400);
  assert.match(conflict.json.details[0].message, /already registered to another student/);
});

test('question CSV import replaces all questions in row order with MCQ and True/False', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseId } = await seedCourseGroup(ctx);

  const quizRes = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Quiz 1', durationMinutes: 10 }
  });
  assert.equal(quizRes.status, 201);
  const quizId = quizRes.json.quiz.id;

  await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: { type: 'true_false', text: 'Old question', points: 1, correctBool: true }
  });

  const csv = [
    '\uFEFF' + QUESTION_HEADER,
    'mcq,"What, is 1+1?",2,1,2,3,,,,2',
    'true_false,"Line 1\nLine 2",1,,,,,,,False'
  ].join('\r\n');

  const res = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/import-questions-csv`, {
    cookie,
    body: { csv }
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true, quizId, questionsImported: 2 });

  const questions = db.prepare('SELECT id, type, text, points, position, correct_bool FROM quiz_questions WHERE quiz_id = ? ORDER BY position').all(quizId);
  assert.equal(questions.length, 2);
  assert.equal(questions[0].type, 'mcq');
  assert.equal(questions[0].text, 'What, is 1+1?');
  assert.equal(questions[0].points, 2);
  assert.equal(questions[0].position, 0);
  assert.equal(questions[1].type, 'true_false');
  assert.equal(questions[1].text, 'Line 1\nLine 2');
  assert.equal(questions[1].correct_bool, 0);

  const options = db.prepare('SELECT text, is_correct, position FROM quiz_options WHERE question_id = ? ORDER BY position').all(questions[0].id);
  assert.deepEqual(options.map((row) => ({ ...row })), [
    { text: '1', is_correct: 0, position: 0 },
    { text: '2', is_correct: 1, position: 1 },
    { text: '3', is_correct: 0, position: 2 }
  ]);
});

test('question CSV import reports row errors atomically and blocks quizzes with sessions', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseId } = await seedCourseGroup(ctx);

  const quizRes = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Quiz 1', durationMinutes: 10 }
  });
  const quizId = quizRes.json.quiz.id;
  const existing = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: { type: 'mcq', text: 'Keep this?', points: 1, options: [{ text: 'Yes', isCorrect: true }, { text: 'No', isCorrect: false }] }
  });
  assert.equal(existing.status, 201);

  const csv = [
    QUESTION_HEADER,
    'unknown,What?,1,A,B,,, ,1',
    'mcq,Gap options,1,A,,C,,,1',
    'mcq,Bad correct index,1,A,B,,, ,9',
    'true_false,TF with options,1,X,,,,,,True'
  ].join('\n');

  const bad = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/import-questions-csv`, { cookie, body: { csv } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.json.details.map((d) => d.row), [2, 3, 4, 5]);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM quiz_questions WHERE quiz_id = ?').get(quizId).c, 1);

  const notFound = await taRequest(baseUrl, 'POST', '/quizzes/999/import-questions-csv', {
    cookie,
    body: { csv: `${QUESTION_HEADER}\ntrue_false,Q,1,,,,,,,True` }
  });
  assert.equal(notFound.status, 404);

  // Once a quiz session exists, question import must be blocked (Story 06 integrity guard).
  const sessionRes = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: true }
  });
  assert.equal(sessionRes.status, 201);

  const blocked = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/import-questions-csv`, {
    cookie,
    body: { csv: `${QUESTION_HEADER}\ntrue_false,Q,1,,,,,,,True` }
  });
  assert.equal(blocked.status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM quiz_questions WHERE quiz_id = ?').get(quizId).c, 1);
});

test('attendance CSV export includes BOM, headers, cross-group flag, and formula-safe cells', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseId, groupAId } = await seedCourseGroup(ctx);

  const sessionRes = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: true, requireClientIp: true }
  });
  assert.equal(sessionRes.status, 201);
  const session = sessionRes.json.session;

  db.prepare("INSERT INTO students (student_id, name, email) VALUES ('1', '=SUM(A1:A2)', 'a@example.com')").run();
  db.prepare("INSERT INTO students (student_id, name, email) VALUES ('2', '+Bob', 'b@example.com')").run();
  db.prepare('INSERT INTO enrollments (student_id, course_id, group_id) VALUES (?, ?, ?)').run('1', courseId, groupAId);
  db.prepare('INSERT INTO enrollments (student_id, course_id, group_id) VALUES (?, ?, ?)').run('2', courseId, groupAId);
  db.prepare(`INSERT INTO attendance_checkins
    (session_id, course_id, student_id, assigned_group_id, is_cross_group, device_token_hash, client_ip)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(session.id, courseId, '1', groupAId, 0, 'h1', '10.0.0.1');
  db.prepare(`INSERT INTO attendance_checkins
    (session_id, course_id, student_id, assigned_group_id, is_cross_group, device_token_hash, client_ip)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(session.id, courseId, '2', groupAId, 1, 'h2', '10.0.0.2');

  const res = await taRequest(baseUrl, 'GET', `/attendance-sessions/${session.id}/export.csv`, { cookie });
  assert.equal(res.status, 200);
  assert.match(res.contentType, /text\/csv/);
  assert.match(res.contentDisposition, /filename="attendance-session-[A-Z0-9]+\.csv"/);
  assert.deepEqual([...new Uint8Array(res.buffer).slice(0, 3)], [0xEF, 0xBB, 0xBF]);
  const body = res.text;
  const lines = body.trimEnd().split('\r\n');
  assert.equal(lines[0], 'session_code,course_code,course_name,group_code,group_name,student_id,student_name,student_email,assigned_group_code,assigned_group_name,is_cross_group,checked_in_at,client_ip');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].includes("'=SUM(A1:A2)"));
  assert.ok(lines[1].includes(',false,'));
  assert.ok(lines[2].includes("'+Bob"));
  assert.ok(lines[2].includes(',true,'));

  const notFound = await taRequest(baseUrl, 'GET', '/attendance-sessions/999/export.csv', { cookie });
  assert.equal(notFound.status, 404);
});

test('quiz grades CSV export includes BOM, headers, attempts, and empty-session headers', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseId } = await seedCourseGroup(ctx);

  const quizRes = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Quiz 1', durationMinutes: 10 }
  });
  const quizId = quizRes.json.quiz.id;
  await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: { type: 'true_false', text: 'Q', points: 5, correctBool: true }
  });

  const s1 = await taRequest(baseUrl, 'POST', '/quiz-sessions', { cookie, body: { quizId, requireClientIp: true } });
  assert.equal(s1.status, 201);
  const session1 = s1.json.session;
  const s2 = await taRequest(baseUrl, 'POST', '/quiz-sessions', { cookie, body: { quizId, requireClientIp: true } });
  const session2 = s2.json.session;

  db.prepare("INSERT INTO students (student_id, name, email) VALUES ('1', '@Alice', 'a@example.com')").run();
  db.prepare(`INSERT INTO quiz_attempts
    (session_id, quiz_id, course_id, student_id, device_token_hash, client_ip, status, started_at, deadline_at, submitted_at, score_earned, score_total)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    session1.id, quizId, courseId, '1', 'h1', '10.0.0.1', 'submitted',
    '2026-01-01 10:00:00', '2026-01-01 10:10:00', '2026-01-01 10:04:00', 5, 5
  );

  const res = await taRequest(baseUrl, 'GET', `/quiz-sessions/${session1.id}/export.csv`, { cookie });
  assert.equal(res.status, 200);
  assert.match(res.contentType, /text\/csv/);
  assert.match(res.contentDisposition, /filename="quiz-grades-session-[A-Z0-9]+\.csv"/);
  assert.deepEqual([...new Uint8Array(res.buffer).slice(0, 3)], [0xEF, 0xBB, 0xBF]);
  const lines = res.text.trimEnd().split('\r\n');
  assert.equal(lines[0], 'session_code,quiz_title,course_code,course_name,student_id,student_name,student_email,status,score_earned,score_total,submitted_at,deadline_at');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes("'@Alice"));
  assert.ok(lines[1].includes(',submitted,5,5,'));

  const empty = await taRequest(baseUrl, 'GET', `/quiz-sessions/${session2.id}/export.csv`, { cookie });
  assert.equal(empty.status, 200);
  assert.equal(empty.text.trimEnd(), lines[0]);

  const notFound = await taRequest(baseUrl, 'GET', '/quiz-sessions/999/export.csv', { cookie });
  assert.equal(notFound.status, 404);
});
