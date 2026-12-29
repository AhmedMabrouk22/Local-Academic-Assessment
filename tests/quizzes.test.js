import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const TEST_PASSWORD = 'quizzes-test-password';
const UNAUTHORIZED_ERROR = 'غير مصرّح بالوصول. يرجى تسجيل الدخول.';

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-quizzes-'));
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, contentType: res.headers.get('content-type') ?? '' };
}

async function taRequest(baseUrl, method, apiPath, options = {}) {
  return request(baseUrl, method, `/api/ta${apiPath}`, options);
}

async function seedCourse(ctx) {
  const { baseUrl, cookie } = ctx;
  const course = await taRequest(baseUrl, 'POST', '/courses', {
    cookie,
    body: { code: 'CS101', name: 'Intro to Programming' }
  });
  assert.equal(course.status, 201);
  return { courseId: course.json.course.id, courseCode: course.json.course.code };
}

const VALID_MCQ = {
  type: 'mcq',
  text: 'What is 1 + 1?',
  points: 5,
  options: [
    { text: '2', isCorrect: true },
    { text: '3', isCorrect: false },
    { text: '4', isCorrect: false }
  ]
};

const VALID_TF = {
  type: 'true_false',
  text: 'The sky is blue.',
  points: 2,
  correctBool: true
};

test('unauthenticated requests to all TA quiz endpoints return 401 Arabic JSON', async (t) => {
  const { baseUrl } = await startServer(t);
  const endpoints = [
    ['GET', '/quizzes'],
    ['POST', '/quizzes'],
    ['GET', '/quizzes/1'],
    ['PUT', '/quizzes/1'],
    ['DELETE', '/quizzes/1'],
    ['POST', '/quizzes/1/questions'],
    ['PUT', '/questions/1'],
    ['DELETE', '/questions/1']
  ];
  for (const [method, apiPath] of endpoints) {
    const res = await taRequest(baseUrl, method, apiPath, { body: {} });
    assert.equal(res.status, 401, `${method} ${apiPath}`);
    assert.match(res.contentType, /application\/json/);
    assert.equal(res.json.error, UNAUTHORIZED_ERROR);
  }
});

test('normal quiz authoring flow: create/edit/delete quiz and MCQ/TF questions', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId, courseCode } = await seedCourse(ctx);

  const createQuiz = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Quiz 1', durationMinutes: 15 }
  });
  assert.equal(createQuiz.status, 201);
  assert.equal(createQuiz.json.quiz.title, 'Quiz 1');
  assert.equal(createQuiz.json.quiz.durationMinutes, 15);
  assert.equal(createQuiz.json.quiz.courseCode, courseCode);
  assert.deepEqual(createQuiz.json.quiz.questions, []);
  const quizId = createQuiz.json.quiz.id;

  const addMcq = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: VALID_MCQ
  });
  assert.equal(addMcq.status, 201);
  assert.equal(addMcq.json.question.type, 'mcq');
  assert.equal(addMcq.json.question.points, 5);
  assert.equal(addMcq.json.question.options.length, 3);
  assert.equal(addMcq.json.question.options.filter((o) => o.isCorrect).length, 1);
  assert.equal(addMcq.json.question.options[0].isCorrect, true);
  const mcqId = addMcq.json.question.id;

  const addTf = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: VALID_TF
  });
  assert.equal(addTf.status, 201);
  assert.equal(addTf.json.question.type, 'true_false');
  assert.equal(addTf.json.question.correctBool, true);
  assert.equal(addTf.json.question.options, undefined);
  const tfId = addTf.json.question.id;

  const list = await taRequest(baseUrl, 'GET', '/quizzes', { cookie });
  assert.equal(list.status, 200);
  assert.equal(list.json.quizzes.length, 1);
  assert.equal(list.json.quizzes[0].questionCount, 2);

  const detail = await taRequest(baseUrl, 'GET', `/quizzes/${quizId}`, { cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.quiz.questions.length, 2);
  assert.equal(detail.json.quiz.questions[0].id, mcqId);
  assert.equal(detail.json.quiz.questions[1].id, tfId);

  const editQuiz = await taRequest(baseUrl, 'PUT', `/quizzes/${quizId}`, {
    cookie,
    body: { title: 'Quiz 1 Updated', durationMinutes: 20 }
  });
  assert.equal(editQuiz.status, 200);
  assert.equal(editQuiz.json.quiz.title, 'Quiz 1 Updated');
  assert.equal(editQuiz.json.quiz.durationMinutes, 20);

  const editMcq = await taRequest(baseUrl, 'PUT', `/questions/${mcqId}`, {
    cookie,
    body: {
      type: 'mcq',
      text: 'What is 2 + 2?',
      points: 10,
      options: [
        { text: '3', isCorrect: false },
        { text: '4', isCorrect: true }
      ]
    }
  });
  assert.equal(editMcq.status, 200);
  assert.equal(editMcq.json.question.text, 'What is 2 + 2?');
  assert.equal(editMcq.json.question.points, 10);
  assert.equal(editMcq.json.question.options.length, 2);
  assert.equal(editMcq.json.question.options[1].isCorrect, true);

  const editTf = await taRequest(baseUrl, 'PUT', `/questions/${tfId}`, {
    cookie,
    body: { type: 'true_false', text: 'The sky is green.', points: 1, correctBool: false }
  });
  assert.equal(editTf.status, 200);
  assert.equal(editTf.json.question.correctBool, false);
  assert.equal(editTf.json.question.text, 'The sky is green.');

  const delQuestion = await taRequest(baseUrl, 'DELETE', `/questions/${mcqId}`, { cookie });
  assert.equal(delQuestion.status, 200);
  assert.deepEqual(delQuestion.json, { deleted: true });

  const detailAfterDelete = await taRequest(baseUrl, 'GET', `/quizzes/${quizId}`, { cookie });
  assert.equal(detailAfterDelete.status, 200);
  assert.equal(detailAfterDelete.json.quiz.questions.length, 1);
  assert.equal(detailAfterDelete.json.quiz.questions[0].id, tfId);

  const delQuiz = await taRequest(baseUrl, 'DELETE', `/quizzes/${quizId}`, { cookie });
  assert.equal(delQuiz.status, 200);
  assert.deepEqual(delQuiz.json, { deleted: true });

  const listAfter = await taRequest(baseUrl, 'GET', '/quizzes', { cookie });
  assert.equal(listAfter.status, 200);
  assert.deepEqual(listAfter.json.quizzes, []);
});

test('quiz validation failures return Arabic 4xx and do not create partial data', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseId } = await seedCourse(ctx);

  const badQuizCases = [
    [{}, 400],
    [{ courseId, title: '', durationMinutes: 10 }, 400],
    [{ courseId, title: 'Q', durationMinutes: 0 }, 400],
    [{ courseId, title: 'Q', durationMinutes: 301 }, 400],
    [{ courseId: 999999, title: 'Q', durationMinutes: 10 }, 404]
  ];
  for (const [body, expected] of badQuizCases) {
    const res = await taRequest(baseUrl, 'POST', '/quizzes', { cookie, body });
    assert.equal(res.status, expected, JSON.stringify(body));
    assert.equal(typeof res.json.error, 'string');
    assert.ok(res.json.error.length > 0);
  }

  const quiz = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Quiz 1', durationMinutes: 10 }
  });
  const quizId = quiz.json.quiz.id;

  const badQuestionCases = [
    {},
    { type: 'mcq', text: '', points: 1, options: VALID_MCQ.options },
    { type: 'mcq', text: 'Q', points: 0, options: VALID_MCQ.options },
    { type: 'mcq', text: 'Q', points: 1, options: [{ text: 'A', isCorrect: true }] },
    { type: 'mcq', text: 'Q', points: 1, options: [
      { text: 'A', isCorrect: false },
      { text: 'B', isCorrect: false }
    ] },
    { type: 'mcq', text: 'Q', points: 1, options: [
      { text: 'A', isCorrect: true },
      { text: 'B', isCorrect: true }
    ] },
    { type: 'mcq', text: 'Q', points: 1, options: [
      { text: '', isCorrect: true },
      { text: 'B', isCorrect: false }
    ] },
    { type: 'true_false', text: 'Q', points: 1, correctBool: 'yes' },
    { type: 'true_false', text: 'Q', points: 1, correctBool: true, options: [] },
    { type: 'essay', text: 'Q', points: 1 }
  ];

  for (const body of badQuestionCases) {
    const res = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, { cookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof res.json.error, 'string');
  }

  // No partial question rows created.
  const detail = await taRequest(baseUrl, 'GET', `/quizzes/${quizId}`, { cookie });
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.json.quiz.questions, []);

  // Unknown targets
  const missingQuiz = await taRequest(baseUrl, 'GET', '/quizzes/999999', { cookie });
  assert.equal(missingQuiz.status, 404);
  const missingQuestion = await taRequest(baseUrl, 'DELETE', '/questions/999999', { cookie });
  assert.equal(missingQuestion.status, 404);

  // Bad IDs
  const badId = await taRequest(baseUrl, 'GET', '/quizzes/abc', { cookie });
  assert.equal(badId.status, 400);
});

test('quiz and question edits/deletes are blocked once a quiz session exists', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseId } = await seedCourse(ctx);

  const created = await taRequest(baseUrl, 'POST', '/quizzes', {
    cookie,
    body: { courseId, title: 'Locked Quiz', durationMinutes: 10 }
  });
  assert.equal(created.status, 201);
  const quizId = created.json.quiz.id;
  const question = await taRequest(baseUrl, 'POST', `/quizzes/${quizId}/questions`, {
    cookie,
    body: VALID_MCQ
  });
  assert.equal(question.status, 201);
  const questionId = question.json.question.id;

  db.prepare(
    `INSERT INTO quiz_sessions (quiz_id, course_id, code, duration_minutes, require_client_ip, status)
     VALUES (?, ?, 'LOCK01', 10, 1, 'open')`
  ).run(quizId, courseId);

  const cases = [
    ['PUT', `/quizzes/${quizId}`, { title: 'Changed', durationMinutes: 20 }],
    ['DELETE', `/quizzes/${quizId}`, undefined],
    ['POST', `/quizzes/${quizId}/questions`, VALID_TF],
    ['PUT', `/questions/${questionId}`, VALID_TF],
    ['DELETE', `/questions/${questionId}`, undefined]
  ];

  for (const [method, apiPath, body] of cases) {
    const res = await taRequest(baseUrl, method, apiPath, { cookie, body });
    assert.equal(res.status, 409, `${method} ${apiPath}`);
    assert.match(res.json.error, /جلسات اختبار/);
  }

  const detail = await taRequest(baseUrl, 'GET', `/quizzes/${quizId}`, { cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.quiz.title, 'Locked Quiz');
  assert.equal(detail.json.quiz.questions.length, 1);
});

test('migration 005 upgrades an existing Story 04 database and is idempotent; delete cascades questions/options', async (t) => {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'story04.db');

  // Simulate a Story 04 schema by creating DB then manually ensuring base tables exist
  // using initDb on a fresh DB gives full schema; to test upgrade path we build a pre-005 DB.
  const seed = new DatabaseSync(dbPath);
  seed.exec('PRAGMA foreign_keys = ON;');
  seed.exec(`
    CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO schema_migrations (name) VALUES ('001_schema_migrations');
    CREATE TABLE ta_sessions (token_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE courses (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
    CREATE TABLE groups (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT, code TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(course_id, code), UNIQUE(course_id, name), UNIQUE(id, course_id));
    CREATE TABLE students (student_id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE);
    CREATE TABLE enrollments (student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT, course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT, group_id INTEGER NOT NULL, PRIMARY KEY(student_id, course_id), FOREIGN KEY(group_id, course_id) REFERENCES groups(id, course_id) ON UPDATE CASCADE ON DELETE RESTRICT);
    CREATE TABLE attendance_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT, group_id INTEGER NOT NULL, code TEXT NOT NULL, allow_cross_group INTEGER NOT NULL DEFAULT 0 CHECK (allow_cross_group IN (0,1)), require_client_ip INTEGER NOT NULL DEFAULT 1 CHECK (require_client_ip IN (0,1)), status TEXT NOT NULL CHECK (status IN ('open','closed')), created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT, FOREIGN KEY(group_id,course_id) REFERENCES groups(id,course_id) ON UPDATE CASCADE ON DELETE RESTRICT, UNIQUE(id,course_id));
    CREATE UNIQUE INDEX idx_attendance_sessions_open_code ON attendance_sessions(code) WHERE status='open';
    CREATE TABLE attendance_checkins (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, course_id INTEGER NOT NULL, student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT, assigned_group_id INTEGER NOT NULL, is_cross_group INTEGER NOT NULL CHECK (is_cross_group IN (0,1)), device_token_hash TEXT NOT NULL, client_ip TEXT NOT NULL, checked_in_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(session_id, student_id), UNIQUE(session_id, device_token_hash), FOREIGN KEY(session_id,course_id) REFERENCES attendance_sessions(id,course_id) ON UPDATE CASCADE ON DELETE RESTRICT, FOREIGN KEY(assigned_group_id,course_id) REFERENCES groups(id,course_id) ON UPDATE CASCADE ON DELETE RESTRICT);
    INSERT INTO schema_migrations (name) VALUES ('002_ta_sessions'), ('003_courses_groups_students'), ('004_attendance_sessions');
    INSERT INTO courses (id, code, name) VALUES (1, 'CS101', 'Intro');
    INSERT INTO groups (id, course_id, code, name) VALUES (10, 1, 'A', 'Group A');
    INSERT INTO students (student_id, name, email) VALUES ('20240001', 'Student', 's@example.edu');
  `);
  seed.close();

  const db = initDb(dbPath);
  const migrations = db.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name);
  assert.ok(migrations.includes('005_quizzes'));
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM courses').get().count, 1);

  // cascade delete proof
  db.prepare("INSERT INTO quizzes (id, course_id, title, duration_minutes) VALUES (1, 1, 'Quiz', 10)").run();
  db.prepare("INSERT INTO quiz_questions (id, quiz_id, type, text, points, position, correct_bool) VALUES (1, 1, 'mcq', 'Q1', 1, 0, NULL)").run();
  db.prepare("INSERT INTO quiz_options (question_id, text, is_correct, position) VALUES (1, 'A', 1, 0), (1, 'B', 0, 1)").run();
  db.prepare("INSERT INTO quiz_questions (id, quiz_id, type, text, points, position, correct_bool) VALUES (2, 1, 'true_false', 'Q2', 1, 1, 1)").run();
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM quiz_questions').get().count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM quiz_options').get().count, 2);
  db.prepare('DELETE FROM quizzes WHERE id = 1').run();
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM quiz_questions').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM quiz_options').get().count, 0);
  db.close();

  const reopened = initDb(dbPath);
  try {
    const names = reopened.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name);
    assert.equal(names.filter((n) => n === '005_quizzes').length, 1);
  } finally {
    reopened.close();
  }
});
