import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const TEST_PASSWORD = 'concurrency-test-password';
const CLIENT_COUNT = 30;
const REQUEST_TIMEOUT_MS = 15000;

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-concurrency-'));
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
    body: JSON.stringify({ password: TEST_PASSWORD }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  return { baseUrl, db, cookie };
}

async function request(baseUrl, method, apiPath, { cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${apiPath}`, {
    method,
    headers,
    body: payload,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function taRequest(baseUrl, method, apiPath, options = {}) {
  return request(baseUrl, method, `/api/ta${apiPath}`, options);
}

function deviceCookieFor(index) {
  return `laa_device=${String(index).padStart(2, '0').repeat(32)}`;
}

function studentIdFor(index) {
  return `2024${String(index).padStart(4, '0')}`;
}

async function seedFixture(ctx) {
  const { baseUrl, cookie } = ctx;
  const course = await taRequest(baseUrl, 'POST', '/courses', {
    cookie,
    body: { code: 'CS101', name: 'Intro to Programming' }
  });
  assert.equal(course.status, 201);
  const courseId = course.json.course.id;

  const groupA = await taRequest(baseUrl, 'POST', `/courses/${courseId}/groups`, {
    cookie,
    body: { code: 'A', name: 'Group A' }
  });
  assert.equal(groupA.status, 201);
  const groupAId = groupA.json.group.id;

  for (let i = 1; i <= CLIENT_COUNT; i += 1) {
    const student = await taRequest(baseUrl, 'POST', '/students', {
      cookie,
      body: {
        studentId: studentIdFor(i),
        name: `طالب ${String(i).padStart(2, '0')}`,
        email: `student${String(i).padStart(2, '0')}@example.test`
      }
    });
    assert.equal(student.status, 201, `create student ${i}`);
    const enroll = await taRequest(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, {
      cookie,
      body: { studentId: studentIdFor(i), groupId: groupAId }
    });
    assert.equal(enroll.status, 200, `enroll student ${i}`);
  }

  const quiz = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Lab Quiz', durationMinutes: 10 }
  });
  assert.equal(quiz.status, 201);
  const quizId = quiz.json.quiz.id;

  const question1 = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: {
      type: 'mcq',
      text: 'MCQ 1',
      points: 2,
      options: [
        { text: 'A', isCorrect: true },
        { text: 'B', isCorrect: false }
      ]
    }
  });
  assert.equal(question1.status, 201);
  const question2 = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: { type: 'true_false', text: 'TF 1', points: 3, correctBool: true }
  });
  assert.equal(question2.status, 201);

  const attendance = await taRequest(baseUrl, 'POST', '/attendance-sessions', {
    cookie,
    body: { courseId, groupId: groupAId, allowCrossGroup: false, requireClientIp: false }
  });
  assert.equal(attendance.status, 201);

  const quizSession = await taRequest(baseUrl, 'POST', '/quiz-sessions', {
    cookie,
    body: { quizId, requireClientIp: false }
  });
  assert.equal(quizSession.status, 201);

  return {
    attendanceCode: attendance.json.session.code,
    attendanceSessionId: attendance.json.session.id,
    quizCode: quizSession.json.session.code,
    quizSessionId: quizSession.json.session.id,
    totalPoints: 5
  };
}

test('30 concurrent attendance check-ins and 30 concurrent quiz join+submits succeed without errors', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const fixture = await seedFixture(ctx);

  const checkinResults = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      const i = idx + 1;
      return request(baseUrl, 'POST', '/api/attendance/check-in', {
        cookie: deviceCookieFor(i),
        body: { code: fixture.attendanceCode, studentId: studentIdFor(i) }
      });
    })
  );
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    assert.equal(checkinResults[i].status, 201, `check-in ${i + 1}`);
  }
  assert.equal(
    db.prepare('SELECT COUNT(*) AS count FROM attendance_checkins WHERE session_id = ?')
      .get(fixture.attendanceSessionId).count,
    CLIENT_COUNT
  );

  const joinedResults = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      const i = idx + 1;
      return request(baseUrl, 'POST', '/api/quiz/join', {
        cookie: deviceCookieFor(i),
        body: { code: fixture.quizCode, studentId: studentIdFor(i) }
      });
    })
  );
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    assert.equal(joinedResults[i].status, 201, `quiz join ${i + 1}`);
    assert.equal(joinedResults[i].json.attempt.questions.length, 2);
    assert.equal(joinedResults[i].json.result, undefined);
  }

  const submitResults = await Promise.all(
    joinedResults.map((joined, idx) =>
      request(
        baseUrl,
        'POST',
        `/api/quiz/attempts/${joined.json.attempt.attemptId}/submit`,
        { cookie: deviceCookieFor(idx + 1), body: {} }
      )
    )
  );
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    assert.equal(submitResults[i].status, 200, `quiz submit ${i + 1}`);
    const result = submitResults[i].json.result;
    assert.deepEqual(Object.keys(result).sort(), ['scoreEarned', 'scoreTotal', 'status']);
    assert.equal(result.status, 'submitted');
    assert.equal(result.scoreTotal, fixture.totalPoints);
    assert.equal(typeof result.scoreEarned, 'number');
    assert.equal(result.scoreEarned >= 0 && result.scoreEarned <= fixture.totalPoints, true);
  }

  const attempts = db.prepare(
    'SELECT COUNT(*) AS count FROM quiz_attempts WHERE session_id = ? AND status = ? AND score_earned IS NOT NULL'
  ).get(fixture.quizSessionId, 'submitted');
  assert.equal(attempts.count, CLIENT_COUNT);

  const detail = await taRequest(baseUrl, 'GET', `/quiz-sessions/${fixture.quizSessionId}`, { cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.attempts.length, CLIENT_COUNT);
  const attendanceDetail = await taRequest(
    baseUrl,
    'GET',
    `/attendance-sessions/${fixture.attendanceSessionId}`,
    { cookie }
  );
  assert.equal(attendanceDetail.status, 200);
  assert.equal(attendanceDetail.json.session.checkinCount, CLIENT_COUNT);
});
