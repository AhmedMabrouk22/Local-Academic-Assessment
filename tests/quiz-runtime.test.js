import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const TEST_PASSWORD = 'quiz-runtime-test-password';
const UNAUTHORIZED_ERROR = 'Unauthorized. Please sign in.';

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-quiz-runtime-'));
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
}

async function taRequest(baseUrl, method, apiPath, options = {}) {
  return request(baseUrl, method, `/api/ta${apiPath}`, options);
}

function deviceCookieFrom(res) {
  return res.setCookie ? res.setCookie.split(';')[0] : null;
}

async function seedStudentsAndQuiz(ctx, { questionCount = 4, studentCount = 3 } = {}) {
  const { baseUrl, cookie, db } = ctx;
  const course = await taRequest(baseUrl, 'POST', '/courses', {
    cookie,
    body: { code: 'CS101', name: 'Intro to Programming' }
  });
  assert.equal(course.status, 201);
  const group = await taRequest(baseUrl, 'POST', `/courses/${course.json.course.id}/groups`, {
    cookie,
    body: { code: 'A', name: 'Group A' }
  });
  assert.equal(group.status, 201);

  for (let i = 1; i <= studentCount; i += 1) {
    const student = await taRequest(baseUrl, 'POST', '/students', {
      cookie,
      body: {
        studentId: String(20240000 + i),
        name: `Student ${i}`,
        email: `student${i}@example.edu`
      }
    });
    assert.equal(student.status, 201);
    const enroll = await taRequest(baseUrl, 'PUT', `/courses/${course.json.course.id}/enrollments`, {
      cookie,
      body: { studentId: String(20240000 + i), groupId: group.json.group.id }
    });
    assert.equal(enroll.status, 200);
  }

  const quiz = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId: course.json.course.id, title: 'Lab Quiz', durationMinutes: 10 }
  });
  assert.equal(quiz.status, 201);
  const quizId = quiz.json.quiz.id;

  const questionIds = [];
  for (let i = 1; i <= questionCount; i += 1) {
    const question = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
      cookie,
      body: i % 2 === 1
        ? {
            type: 'mcq',
            text: `MCQ ${i}`,
            points: 2,
            options: [
              { text: `A${i}`, isCorrect: true },
              { text: `B${i}`, isCorrect: false },
              { text: `C${i}`, isCorrect: false },
              { text: `D${i}`, isCorrect: false }
            ]
          }
        : {
            type: 'true_false',
            text: `TF ${i}`,
            points: 3,
            correctBool: i === 2
          }
    });
    assert.equal(question.status, 201);
    questionIds.push(question.json.question.id);
  }

  return {
    courseId: course.json.course.id,
    groupId: group.json.group.id,
    quizId,
    questionIds,
    db
  };
}

function assertNoAnswerKeys(attempt) {
  const serialized = JSON.stringify(attempt);
  assert.equal(serialized.includes('isCorrect'), false);
  assert.equal(serialized.includes('correctBool'), false);
  assert.equal(serialized.includes('scoreEarned'), false);
}

test('unauthenticated requests to all TA quiz session endpoints return 401 English JSON', async (t) => {
  const { baseUrl } = await startServer(t);
  const endpoints = [
    ['GET', '/quiz-sessions'],
    ['POST', '/quiz-sessions'],
    ['GET', '/quiz-sessions/1'],
    ['POST', '/quiz-sessions/1/close']
  ];
  for (const [method, apiPath] of endpoints) {
    const res = await taRequest(baseUrl, method, apiPath, { body: {} });
    assert.equal(res.status, 401, `${method} ${apiPath}`);
    assert.deepEqual(res.json, { error: UNAUTHORIZED_ERROR });
  }
});

test('normal runtime: session join, no answer keys, autosave, submit numeric score only, TA results', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { quizId } = await seedStudentsAndQuiz(ctx);

  const created = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: false }
  });
  assert.equal(created.status, 201);
  assert.match(created.json.session.code, /^[A-Z0-9]{6}$/);
  assert.equal(created.json.session.status, 'open');
  assert.equal(created.json.session.durationMinutes, 10);

  const joined = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code: created.json.session.code, studentId: '20240001' }
  });
  assert.equal(joined.status, 201);
  const attempt = joined.json.attempt;
  assertNoAnswerKeys(attempt);
  assert.equal(attempt.questions.length, 4);
  assert.equal(attempt.remainingSeconds > 0, true);
  const device = deviceCookieFrom(joined);
  assert.match(device ?? '', /^laa_device=/);

  const mcq = attempt.questions.find((q) => q.type === 'mcq');
  const tf = attempt.questions.find((q) => q.type === 'true_false');
  assert.equal(mcq.options.length, 4);
  assert.equal(tf.selectedBool, null);

  const correctOptionId = ctx.db
    .prepare('SELECT id FROM quiz_options WHERE question_id = ? AND is_correct = 1')
    .get(mcq.id).id;
  const correctBool = ctx.db
    .prepare('SELECT correct_bool FROM quiz_questions WHERE id = ?')
    .get(tf.id).correct_bool === 1;

  const saved = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${attempt.attemptId}/answers`, {
    cookie: device,
    body: {
      answers: [
        { questionId: mcq.id, selectedOptionId: correctOptionId },
        { questionId: tf.id, selectedBool: !correctBool }
      ]
    }
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.saved, true);

  const submitted = await request(baseUrl, 'POST', `/api/quiz/attempts/${attempt.attemptId}/submit`, {
    cookie: device,
    body: {}
  });
  assert.equal(submitted.status, 200);
  assert.deepEqual(Object.keys(submitted.json.result).sort(), ['scoreEarned', 'scoreTotal', 'status']);
  assert.equal(submitted.json.result.scoreTotal, 10);
  assert.equal(submitted.json.result.scoreEarned, 2);

  const detail = await taRequest(baseUrl, 'GET', `/quiz-sessions/${created.json.session.id}`, { cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.attempts.length, 1);
  assert.equal(detail.json.attempts[0].studentId, '20240001');
  assert.equal(detail.json.attempts[0].scoreEarned, 2);
  assert.equal(detail.json.attempts[0].scoreTotal, 10);

  const list = await taRequest(baseUrl, 'GET', '/quiz-sessions', { cookie });
  assert.equal(list.status, 200);
  assert.equal(list.json.sessions.length, 1);
  assert.equal(list.json.sessions[0].attemptCount, 1);
});

test('randomization differs per student/attempt and resume preserves original order and answers', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { quizId } = await seedStudentsAndQuiz(ctx, { questionCount: 6, studentCount: 6 });

  const created = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: false }
  });
  const code = created.json.session.code;

  const joins = [];
  for (let i = 1; i <= 6; i += 1) {
    const device = 'laa_device=' + String(i).repeat(64);
    const joined = await request(baseUrl, 'POST', '/api/quiz/join', {
      cookie: device,
      body: { code, studentId: String(20240000 + i) }
    });
    assert.equal(joined.status, 201);
    assertNoAnswerKeys(joined.json.attempt);
    joins.push({ joined, device });
  }

  const qOrder1 = joins[0].joined.json.attempt.questions.map((q) => q.id);
  for (const { joined } of joins) {
    assert.deepEqual(
      joined.json.attempt.questions.map((q) => q.id).sort(),
      [...qOrder1].sort()
    );
    for (const q of joined.json.attempt.questions) {
      if (q.type === 'true_false') {
        assert.equal(q.options, undefined);
      }
    }
  }
  assert.ok(
    new Set(joins.map(({ joined }) => JSON.stringify(joined.json.attempt.questions.map((q) => q.id)))).size > 1,
    'question order should vary between attempts'
  );

  // Compare option order for the SAME MCQ question across all attempts.
  const commonMcqId = joins[0].joined.json.attempt.questions.find((q) => q.type === 'mcq').id;
  const optionOrders = joins.map(({ joined }) =>
    joined.json.attempt.questions.find((q) => q.id === commonMcqId).options.map((o) => o.id)
  );
  for (const order of optionOrders) {
    assert.deepEqual([...order].sort(), [...optionOrders[0]].sort());
  }
  assert.ok(
    new Set(optionOrders.map((order) => JSON.stringify(order))).size > 1,
    'MCQ option order should vary between attempts'
  );

  const firstMcq = joins[0].joined.json.attempt.questions.find((q) => q.id === commonMcqId);
  const saved = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${joins[0].joined.json.attempt.attemptId}/answers`, {
    cookie: joins[0].device,
    body: { answers: [{ questionId: firstMcq.id, selectedOptionId: firstMcq.options[0].id }] }
  });
  assert.equal(saved.status, 200);

  const resumed = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: joins[0].device,
    body: { code, studentId: '20240001' }
  });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.json.attempt.attemptId, joins[0].joined.json.attempt.attemptId);
  assert.deepEqual(resumed.json.attempt.questions.map((q) => q.id), qOrder1);
  assert.deepEqual(
    resumed.json.attempt.questions.find((q) => q.id === firstMcq.id).options.map((o) => o.id),
    firstMcq.options.map((o) => o.id)
  );
  assert.equal(
    resumed.json.attempt.questions.find((q) => q.id === firstMcq.id).selectedOptionId,
    firstMcq.options[0].id
  );
});

test('expiry lazy grading, late edits, close auto-submits in-progress, and blocks new joins', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { quizId } = await seedStudentsAndQuiz(ctx, { studentCount: 4 });

  const created = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: false }
  });
  const sessionId = created.json.session.id;
  const code = created.json.session.code;

  const j1 = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code, studentId: '20240001' }
  });
  const j2Device = 'laa_device=' + 'c'.repeat(64);
  const j2 = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: j2Device,
    body: { code, studentId: '20240002' }
  });
  assert.equal(j1.status, 201);
  assert.equal(j2.status, 201);

  const q1 = j1.json.attempt.questions.find((q) => q.type === 'mcq');
  const correctOptionId = db
    .prepare('SELECT id FROM quiz_options WHERE question_id = ? AND is_correct = 1')
    .get(q1.id).id;
  await request(baseUrl, 'PATCH', `/api/quiz/attempts/${j1.json.attempt.attemptId}/answers`, {
    cookie: deviceCookieFrom(j1),
    body: { answers: [{ questionId: q1.id, selectedOptionId: correctOptionId }] }
  });

  const q2 = j2.json.attempt.questions.find((q) => q.type === 'true_false');
  const correctBool = db
    .prepare('SELECT correct_bool FROM quiz_questions WHERE id = ?')
    .get(q2.id).correct_bool === 1;
  await request(baseUrl, 'PATCH', `/api/quiz/attempts/${j2.json.attempt.attemptId}/answers`, {
    cookie: j2Device,
    body: { answers: [{ questionId: q2.id, selectedBool: correctBool }] }
  });

  // An explicit submission produces a 'submitted' attempt alongside auto-submitted ones.
  const j3Device = 'laa_device=' + 'd'.repeat(64);
  const j3 = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: j3Device,
    body: { code, studentId: '20240004' }
  });
  assert.equal(j3.status, 201);
  const explicitSubmit = await request(baseUrl, 'POST', `/api/quiz/attempts/${j3.json.attempt.attemptId}/submit`, {
    cookie: j3Device,
    body: {}
  });
  assert.equal(explicitSubmit.status, 200);
  assert.equal(explicitSubmit.json.result.status, 'submitted');
  assert.equal(explicitSubmit.json.result.scoreEarned, 0);

  // Force attempt 1 past its server deadline.
  db.prepare('UPDATE quiz_attempts SET deadline_at = ? WHERE id = ?').run(String(Date.now() - 1000), j1.json.attempt.attemptId);
  const lateSave = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${j1.json.attempt.attemptId}/answers`, {
    cookie: deviceCookieFrom(j1),
    body: { answers: [] }
  });
  assert.equal(lateSave.status, 409);
  assert.match(lateSave.json.error, /Quiz time has expired/);
  const expiredResult = await request(baseUrl, 'POST', `/api/quiz/attempts/${j1.json.attempt.attemptId}/submit`, {
    cookie: deviceCookieFrom(j1),
    body: {}
  });
  assert.equal(expiredResult.status, 200);
  assert.equal(expiredResult.json.result.status, 'auto_submitted');
  assert.equal(expiredResult.json.result.scoreEarned, 2);

  // Close auto-submits remaining in-progress attempt 2 and blocks new joins.
  const closed = await taRequest(baseUrl, 'POST', `/quiz-sessions/${sessionId}/close`, { cookie });
  assert.equal(closed.status, 200);
  assert.equal(closed.json.session.status, 'closed');
  assert.equal(closed.json.session.attemptCount, 3);
  assert.equal(closed.json.session.inProgressCount, 0);
  assert.equal(closed.json.session.autoSubmittedCount, 2);
  assert.equal(closed.json.session.submittedCount, 1);

  const blockedJoin = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code, studentId: '20240003' }
  });
  assert.equal(blockedJoin.status, 409);
  assert.match(blockedJoin.json.error, /closed/);

  const j2Rejoin = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: j2Device,
    body: { code, studentId: '20240002' }
  });
  assert.equal(j2Rejoin.status, 200);
  assert.equal(j2Rejoin.json.result.status, 'auto_submitted');
  assert.equal(j2Rejoin.json.result.scoreEarned, 3);
  assert.equal(j2Rejoin.json.result.scoreTotal, 10);
  assert.equal(j2Rejoin.json.attempt, undefined);
});

test('failure cases: bad body/code/IDs, unauth student, device and IP locks, invalid answers', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { quizId } = await seedStudentsAndQuiz(ctx);

  const badQuiz = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId: 99999, requireClientIp: false }
  });
  assert.equal(badQuiz.status, 404);
  const badBool = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: 'yes' }
  });
  assert.equal(badBool.status, 400);

  const created = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: true }
  });
  const code = created.json.session.code;

  const badBody = await request(baseUrl, 'POST', '/api/quiz/join', { rawBody: '[]' });
  assert.equal(badBody.status, 400);
  const badCode = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code: 'ZZZZ99', studentId: '20240001' }
  });
  assert.equal(badCode.status, 404);
  const badStudent = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code, studentId: 'abc' }
  });
  assert.equal(badStudent.status, 400);
  const unknownStudent = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code, studentId: '99999999' }
  });
  assert.equal(unknownStudent.status, 404);

  const notEnrolled = await taRequest(baseUrl, 'POST', '/students', {
    cookie,
    body: { studentId: '20249999', name: 'Outside', email: 'outside@example.edu' }
  });
  assert.equal(notEnrolled.status, 201);
  const joinNotEnrolled = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: 'laa_device=' + 'e'.repeat(64),
    body: { code, studentId: '20249999' }
  });
  assert.equal(joinNotEnrolled.status, 409);
  assert.match(joinNotEnrolled.json.error, /not enrolled/);

  const j1 = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code, studentId: '20240001' }
  });
  assert.equal(j1.status, 201);
  const device1 = deviceCookieFrom(j1);
  const attemptId = j1.json.attempt.attemptId;

  const dupStudent = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: 'laa_device=' + 'f'.repeat(64),
    body: { code, studentId: '20240001' }
  });
  assert.equal(dupStudent.status, 409);
  assert.match(dupStudent.json.error, /different device/);

  const dupDevice = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: device1,
    body: { code, studentId: '20240002' }
  });
  assert.equal(dupDevice.status, 409);
  assert.match(dupDevice.json.error, /This device/);

  const dupIp = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: 'laa_device=' + '1'.repeat(64),
    body: { code, studentId: '20240002' }
  });
  assert.equal(dupIp.status, 409);
  assert.match(dupIp.json.error, /This IP address/);

  const wrongDeviceSave = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${attemptId}/answers`, {
    cookie: 'laa_device=' + '2'.repeat(64),
    body: { answers: [] }
  });
  assert.equal(wrongDeviceSave.status, 409);
  assert.match(wrongDeviceSave.json.error, /different device/);

  const question = j1.json.attempt.questions[0];
  const wrongOption = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${attemptId}/answers`, {
    cookie: device1,
    body: { answers: [{ questionId: question.id, selectedOptionId: 99999 }] }
  });
  assert.equal(wrongOption.status, 400);
  const foreignQuestion = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${attemptId}/answers`, {
    cookie: device1,
    body: { answers: [{ questionId: 99999, selectedOptionId: 1 }] }
  });
  assert.equal(foreignQuestion.status, 400);
  const badAnswerShape = await request(baseUrl, 'PATCH', `/api/quiz/attempts/${attemptId}/answers`, {
    cookie: device1,
    rawBody: '{}'
  });
  assert.equal(badAnswerShape.status, 400);
  const badAttemptId = await request(baseUrl, 'POST', '/api/quiz/attempts/abc/submit', {
    cookie: device1,
    body: {}
  });
  assert.equal(badAttemptId.status, 400);
  const missingAttempt = await request(baseUrl, 'POST', '/api/quiz/attempts/99999/submit', {
    cookie: device1,
    body: {}
  });
  assert.equal(missingAttempt.status, 404);
});

test('migration 006 upgrades existing Story 05 DB, is idempotent, and student ID edit cascades', async (t) => {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'story05.db');
  const db = initDb(dbPath);
  t.after(() => {
    try { db.close(); } catch { /* already closed */ }
  });

  db.prepare("INSERT INTO courses (id, code, name) VALUES (1, 'CS101', 'Intro')").run();
  db.prepare("INSERT INTO groups (id, course_id, code, name) VALUES (10, 1, 'A', 'Group A')").run();
  db.prepare("INSERT INTO students (student_id, name, email) VALUES ('20240001', 'Sara', 'sara@example.edu')").run();
  db.prepare("INSERT INTO enrollments (student_id, course_id, group_id) VALUES ('20240001', 1, 10)").run();
  db.prepare("INSERT INTO quizzes (id, course_id, title, duration_minutes) VALUES (1, 1, 'Quiz', 10)").run();
  db.prepare("INSERT INTO quiz_questions (id, quiz_id, type, text, points, position, correct_bool) VALUES (1, 1, 'mcq', 'Q1', 2, 0, NULL)").run();
  db.prepare("INSERT INTO quiz_options (id, question_id, text, is_correct, position) VALUES (100, 1, 'A', 1, 0), (101, 1, 'B', 0, 1)").run();

  const created = await (async () => {
    const app = createApp({
      db,
      distDir: path.join(dir, 'dist'),
      passwordVerifier: createPasswordVerifier(TEST_PASSWORD)
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const loginRes = await fetch(`${baseUrl}/api/ta/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: TEST_PASSWORD })
    });
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];
    const session = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
      cookie,
      body: { quizId: 1, requireClientIp: false }
    });
    const joined = await request(baseUrl, 'POST', '/api/quiz/join', {
      body: { code: session.json.session.code, studentId: '20240001' }
    });
    await new Promise((resolve) => server.close(resolve));
    return { session, joined };
  })();
  assert.equal(created.session.status, 201);
  assert.equal(created.joined.status, 201);

  db.prepare("UPDATE students SET student_id = '20249999' WHERE student_id = '20240001'").run();
  assert.equal(db.prepare('SELECT student_id FROM quiz_attempts').get().student_id, '20249999');

  db.close();
  const reopened = initDb(dbPath);
  try {
    const migrations = reopened.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name);
    assert.deepEqual(migrations, [
      '001_schema_migrations',
      '002_ta_sessions',
      '003_courses_groups_students',
      '004_attendance_sessions',
      '005_quizzes',
      '006_quiz_runtime'
    ]);
    assert.equal(reopened.prepare('SELECT student_id FROM quiz_attempts').get().student_id, '20249999');
  } finally {
    reopened.close();
  }
});

test('quiz sessions require at least one question; IP toggle allows same-IP different-device', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, quizId } = await seedStudentsAndQuiz(ctx);

  const emptyQuiz = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Empty', durationMinutes: 5 }
  });
  assert.equal(emptyQuiz.status, 201);
  const rejected = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId: emptyQuiz.json.quiz.id, requireClientIp: false }
  });
  assert.equal(rejected.status, 400);
  assert.match(rejected.json.error, /questions/);

  const created = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: false }
  });
  const code = created.json.session.code;
  const j1 = await request(baseUrl, 'POST', '/api/quiz/join', {
    body: { code, studentId: '20240001' }
  });
  assert.equal(j1.status, 201);
  const j2 = await request(baseUrl, 'POST', '/api/quiz/join', {
    cookie: 'laa_device=' + 'a'.repeat(64),
    body: { code, studentId: '20240002' }
  });
  assert.equal(j2.status, 201);
});
