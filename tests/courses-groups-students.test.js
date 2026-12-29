import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initDb } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { createPasswordVerifier } from '../src/server/services/auth.js';

const TEST_PASSWORD = 'management-test-password';
const UNAUTHORIZED_ERROR = 'غير مصرّح بالوصول. يرجى تسجيل الدخول.';

function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laa-management-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

async function startServer(t) {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'app.db');
  const db = initDb(dbPath);
  t.after(() => db.close());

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
  const res = await fetch(`${baseUrl}/api/ta${apiPath}`, {
    method,
    headers,
    body: payload
  });
  const json = await res.json();
  return { status: res.status, json, contentType: res.headers.get('content-type') ?? '' };
}

async function seedTwoCoursesAndGroups(ctx) {
  const { baseUrl, cookie } = ctx;
  const c1 = await request(baseUrl, 'POST', '/courses', {
    cookie,
    body: { code: 'CS101', name: 'Intro to Programming' }
  });
  const c2 = await request(baseUrl, 'POST', '/courses', {
    cookie,
    body: { code: 'MATH101', name: 'Calculus I' }
  });
  assert.equal(c1.status, 201);
  assert.equal(c2.status, 201);

  const g1 = await request(baseUrl, 'POST', `/courses/${c1.json.course.id}/groups`, {
    cookie,
    body: { code: 'A', name: 'Group A' }
  });
  const g2 = await request(baseUrl, 'POST', `/courses/${c1.json.course.id}/groups`, {
    cookie,
    body: { code: 'B', name: 'Group B' }
  });
  const g3 = await request(baseUrl, 'POST', `/courses/${c2.json.course.id}/groups`, {
    cookie,
    body: { code: 'A', name: 'Group A' }
  });
  const g4 = await request(baseUrl, 'POST', `/courses/${c2.json.course.id}/groups`, {
    cookie,
    body: { code: 'B', name: 'Group B' }
  });
  for (const res of [g1, g2, g3, g4]) {
    assert.equal(res.status, 201);
  }
  return {
    courseIds: [c1.json.course.id, c2.json.course.id],
    groupIds: [g1.json.group.id, g2.json.group.id, g3.json.group.id, g4.json.group.id]
  };
}

test('unauthenticated requests to all management endpoints return 401 Arabic JSON', async (t) => {
  const { baseUrl } = await startServer(t);
  const endpoints = [
    ['GET', '/courses'],
    ['POST', '/courses'],
    ['PUT', '/courses/1'],
    ['POST', '/courses/1/groups'],
    ['PUT', '/groups/1'],
    ['GET', '/students'],
    ['POST', '/students'],
    ['PUT', '/students/20240001'],
    ['GET', '/courses/1/enrollments'],
    ['PUT', '/courses/1/enrollments']
  ];

  for (const [method, apiPath] of endpoints) {
    const res = await request(baseUrl, method, apiPath, { body: {} });
    assert.equal(res.status, 401, `${method} ${apiPath}`);
    assert.match(res.contentType, /application\/json/);
    assert.deepEqual(res.json, { error: UNAUTHORIZED_ERROR });
  }

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', db: 'ok' });
});

test('normal lifecycle: courses, groups, students, different groups per course, edits and transfer', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseIds, groupIds } = await seedTwoCoursesAndGroups(ctx);
  const [csId, mathId] = courseIds;
  const [csA, csB, , mathB] = groupIds;

  const createdStudent = await request(baseUrl, 'POST', '/students', {
    cookie,
    body: { studentId: ' 20240001 ', name: ' سارة أحمد ', email: ' Sara.Ahmed@Example.edu ' }
  });
  assert.equal(createdStudent.status, 201);
  assert.deepEqual(createdStudent.json, {
    student: { studentId: '20240001', name: 'سارة أحمد', email: 'Sara.Ahmed@Example.edu' }
  });

  const enrollCs = await request(baseUrl, 'PUT', `/courses/${csId}/enrollments`, {
    cookie,
    body: { studentId: '20240001', groupId: csA }
  });
  const enrollMath = await request(baseUrl, 'PUT', `/courses/${mathId}/enrollments`, {
    cookie,
    body: { studentId: '20240001', groupId: mathB }
  });
  assert.equal(enrollCs.status, 200);
  assert.deepEqual(enrollCs.json, {
    enrollment: { studentId: '20240001', courseId: csId, groupId: csA }
  });
  assert.equal(enrollMath.status, 200);
  assert.deepEqual(enrollMath.json, {
    enrollment: { studentId: '20240001', courseId: mathId, groupId: mathB }
  });

  const coursesRes = await request(baseUrl, 'GET', '/courses', { cookie });
  assert.equal(coursesRes.status, 200);
  assert.deepEqual(coursesRes.json.courses, [
    {
      id: csId,
      code: 'CS101',
      name: 'Intro to Programming',
      groups: [
        { id: csA, code: 'A', name: 'Group A' },
        { id: csB, code: 'B', name: 'Group B' }
      ]
    },
    {
      id: mathId,
      code: 'MATH101',
      name: 'Calculus I',
      groups: [
        { id: groupIds[2], code: 'A', name: 'Group A' },
        { id: mathB, code: 'B', name: 'Group B' }
      ]
    }
  ]);

  const studentsRes = await request(baseUrl, 'GET', '/students', { cookie });
  assert.equal(studentsRes.status, 200);
  assert.deepEqual(studentsRes.json.students, [
    {
      studentId: '20240001',
      name: 'سارة أحمد',
      email: 'Sara.Ahmed@Example.edu',
      enrollments: [
        {
          courseId: csId,
          courseCode: 'CS101',
          courseName: 'Intro to Programming',
          groupId: csA,
          groupCode: 'A',
          groupName: 'Group A'
        },
        {
          courseId: mathId,
          courseCode: 'MATH101',
          courseName: 'Calculus I',
          groupId: mathB,
          groupCode: 'B',
          groupName: 'Group B'
        }
      ]
    }
  ]);

  const courseEnrollmentsRes = await request(
    baseUrl,
    'GET',
    `/courses/${csId}/enrollments`,
    { cookie }
  );
  assert.equal(courseEnrollmentsRes.status, 200);
  assert.deepEqual(courseEnrollmentsRes.json, {
    course: { id: csId, code: 'CS101', name: 'Intro to Programming' },
    groups: [
      { id: csA, code: 'A', name: 'Group A' },
      { id: csB, code: 'B', name: 'Group B' }
    ],
    enrollments: [
      {
        studentId: '20240001',
        studentName: 'سارة أحمد',
        studentEmail: 'Sara.Ahmed@Example.edu',
        groupId: csA,
        groupCode: 'A',
        groupName: 'Group A'
      }
    ]
  });

  const updateCourse = await request(baseUrl, 'PUT', `/courses/${csId}`, {
    cookie,
    body: { code: 'CS102', name: 'Programming II' }
  });
  assert.equal(updateCourse.status, 200);
  assert.deepEqual(updateCourse.json, {
    course: { id: csId, code: 'CS102', name: 'Programming II' }
  });

  const updateGroup = await request(baseUrl, 'PUT', `/groups/${csA}`, {
    cookie,
    body: { code: 'A1', name: 'Group A1' }
  });
  assert.equal(updateGroup.status, 200);
  assert.deepEqual(updateGroup.json, {
    group: { id: csA, courseId: csId, code: 'A1', name: 'Group A1' }
  });

  const updateStudent = await request(baseUrl, 'PUT', '/students/20240001', {
    cookie,
    body: { studentId: '20240001', name: 'سارة علي', email: 'Sara.Ali@Example.edu' }
  });
  assert.equal(updateStudent.status, 200);
  assert.deepEqual(updateStudent.json, {
    student: { studentId: '20240001', name: 'سارة علي', email: 'Sara.Ali@Example.edu' }
  });

  const transfer = await request(baseUrl, 'PUT', `/courses/${csId}/enrollments`, {
    cookie,
    body: { studentId: '20240001', groupId: csB }
  });
  assert.equal(transfer.status, 200);
  assert.deepEqual(transfer.json, {
    enrollment: { studentId: '20240001', courseId: csId, groupId: csB }
  });

  const sameGroupAgain = await request(baseUrl, 'PUT', `/courses/${csId}/enrollments`, {
    cookie,
    body: { studentId: '20240001', groupId: csB }
  });
  assert.equal(sameGroupAgain.status, 200);
  assert.equal(
    db
      .prepare('SELECT COUNT(*) AS count FROM enrollments WHERE student_id = ? AND course_id = ?')
      .get('20240001', csId).count,
    1
  );

  const finalStudents = await request(baseUrl, 'GET', '/students', { cookie });
  assert.equal(finalStudents.json.students[0].name, 'سارة علي');
  assert.equal(finalStudents.json.students[0].email, 'Sara.Ali@Example.edu');
  assert.equal(finalStudents.json.students[0].enrollments[0].courseCode, 'CS102');
  assert.equal(finalStudents.json.students[0].enrollments[0].groupCode, 'B');
  assert.equal(finalStudents.json.students[0].enrollments[1].groupCode, 'B');
});

test('validation rejects bad fields, non-object bodies, and bad path IDs in Arabic', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie } = ctx;
  const { courseIds } = await seedTwoCoursesAndGroups(ctx);
  const csId = courseIds[0];

  const cases = [
    ['POST', '/courses', { code: 'bad code', name: 'Course' }, 400, 'رمز غير صالح.'],
    ['POST', '/courses', { code: 'A'.repeat(33), name: 'Course' }, 400, 'رمز غير صالح.'],
    ['POST', '/courses', { code: 123, name: 'Course' }, 400, 'رمز غير صالح.'],
    ['POST', '/courses', { code: 'NEW1', name: '   ' }, 400, 'الاسم مطلوب.'],
    ['POST', '/courses', { code: 'NEW1', name: 'x'.repeat(121) }, 400, 'الاسم طويل جدًا.'],
    ['POST', '/courses', [], 400, 'جسم الطلب يجب أن يكون كائنًا صالحًا.'],
    ['POST', '/courses', null, 400, 'جسم الطلب ليس بصيغة JSON صالحة.'],
    ['POST', '/courses', 'text', 400, 'جسم الطلب ليس بصيغة JSON صالحة.'],
    ['POST', '/students', { studentId: '12A', name: 'S', email: 's@x.com' }, 400, 'رقم الطالب يجب أن يتكون من أرقام فقط.'],
    ['POST', '/students', { studentId: '20240001', name: 'S', email: '' }, 400, 'البريد الإلكتروني مطلوب.'],
    ['POST', '/students', { studentId: '20240001', name: 'S', email: 'not-an-email' }, 400, 'صيغة البريد الإلكتروني غير صحيحة.'],
    ['POST', '/students', { studentId: '20240001', name: 'S', email: `a@${'b'.repeat(250)}.com` }, 400, 'صيغة البريد الإلكتروني غير صحيحة.'],
    ['PUT', '/courses/abc', { code: 'CS9', name: 'X' }, 400, 'معرّف غير صالح.'],
    ['PUT', '/courses/0', { code: 'CS9', name: 'X' }, 400, 'معرّف غير صالح.'],
    ['PUT', '/groups/-1', { code: 'A', name: 'X' }, 400, 'معرّف غير صالح.'],
    ['GET', '/courses/0/enrollments', undefined, 400, 'معرّف غير صالح.'],
    ['POST', '/courses/999/groups', { code: 'C', name: 'Group C' }, 404, 'المقرر غير موجود.'],
    ['PUT', '/courses/999', { code: 'CS9', name: 'X' }, 404, 'المقرر غير موجود.'],
    ['PUT', '/groups/999', { code: 'A', name: 'X' }, 404, 'المجموعة غير موجودة.'],
    ['PUT', '/students/99999999', { studentId: '99999999', name: 'X', email: 'x@x.com' }, 404, 'الطالب غير موجود.'],
    ['GET', '/courses/999/enrollments', undefined, 404, 'المقرر غير موجود.'],
    ['PUT', `/courses/${csId}/enrollments`, { studentId: '12A', groupId: 1 }, 400, 'رقم الطالب يجب أن يتكون من أرقام فقط.'],
    ['PUT', `/courses/${csId}/enrollments`, { studentId: '20240001', groupId: 'abc' }, 400, 'معرّف غير صالح.'],
    ['PUT', `/courses/${csId}/enrollments`, { studentId: '20240001', groupId: 0 }, 400, 'معرّف غير صالح.'],
    ['PUT', `/courses/${csId}/enrollments`, { studentId: '99999999', groupId: 1 }, 404, 'الطالب غير موجود.']
  ];

  for (const [method, apiPath, body, expectedStatus, expectedError] of cases) {
    const res = await request(baseUrl, method, apiPath, { cookie, body });
    assert.equal(res.status, expectedStatus, `${method} ${apiPath} ${JSON.stringify(body)}`);
    assert.match(res.contentType, /application\/json/);
    assert.deepEqual(res.json, { error: expectedError });
  }

  const badJson = await request(baseUrl, 'POST', '/courses', {
    cookie,
    rawBody: '{invalid'
  });
  assert.equal(badJson.status, 400);
  assert.deepEqual(badJson.json, { error: 'جسم الطلب ليس بصيغة JSON صالحة.' });

  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM courses').get().count, 2);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM groups').get().count, 4);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS count FROM students').get().count, 0);
});

test('uniqueness conflicts and cross-course group rejection produce no writes', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseIds, groupIds } = await seedTwoCoursesAndGroups(ctx);
  const [csId, mathId] = courseIds;
  const [csA, , mathA] = groupIds;

  for (const [studentId, name, email] of [
    ['20240001', 'طالب واحد', 'Sara@Example.edu'],
    ['20240002', 'طالب ثانٍ', 'other@example.edu']
  ]) {
    const student = await request(baseUrl, 'POST', '/students', {
      cookie,
      body: { studentId, name, email }
    });
    assert.equal(student.status, 201);
  }

  const cases = [
    ['POST', '/courses', { code: ' CS101 ', name: 'Duplicate' }, 409, 'رمز المقرر مستخدم بالفعل.'],
    ['PUT', `/courses/${csId}`, { code: 'MATH101', name: 'Duplicate' }, 409, 'رمز المقرر مستخدم بالفعل.'],
    ['POST', `/courses/${csId}/groups`, { code: 'A', name: 'Other' }, 409, 'رمز المجموعة مستخدم بالفعل في هذا المقرر.'],
    ['POST', `/courses/${csId}/groups`, { code: 'C', name: 'Group A' }, 409, 'اسم المجموعة مستخدم بالفعل في هذا المقرر.'],
    ['PUT', `/groups/${csA}`, { code: 'B', name: 'Renamed' }, 409, 'رمز المجموعة مستخدم بالفعل في هذا المقرر.'],
    ['PUT', `/groups/${csA}`, { code: 'A1', name: 'Group B' }, 409, 'اسم المجموعة مستخدم بالفعل في هذا المقرر.'],
    ['POST', '/students', { studentId: '20240001', name: 'Other', email: 'other@example.edu' }, 409, 'رقم الطالب مسجل بالفعل.'],
    ['POST', '/students', { studentId: '20240003', name: 'Other', email: 'sara@example.edu' }, 409, 'البريد الإلكتروني مسجل بالفعل.'],
    ['PUT', '/students/20240001', { studentId: '20240002', name: 'Other', email: 'other@example.edu' }, 409, 'رقم الطالب مسجل بالفعل.'],
    ['PUT', `/courses/${csId}/enrollments`, { studentId: '20240001', groupId: mathA }, 400, 'المجموعة لا تنتمي إلى هذا المقرر.']
  ];

  for (const [method, apiPath, body, expectedStatus, expectedError] of cases) {
    const res = await request(baseUrl, method, apiPath, { cookie, body });
    assert.equal(res.status, expectedStatus, `${method} ${apiPath} ${JSON.stringify(body)}`);
    assert.deepEqual(res.json, { error: expectedError });
  }

  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM courses').get().count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM groups').get().count, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM students').get().count, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM enrollments').get().count, 0);
  assert.deepEqual(
    db.prepare('SELECT student_id, name, email FROM students ORDER BY student_id').all().map((row) => ({ ...row })),
    [
      { student_id: '20240001', name: 'طالب واحد', email: 'Sara@Example.edu' },
      { student_id: '20240002', name: 'طالب ثانٍ', email: 'other@example.edu' }
    ]
  );
});

test('migration 003 upgrades a Story 02 database with a live session atomically and idempotently', (t) => {
  const dir = createTempDir(t);
  const dbPath = path.join(dir, 'story02.db');
  const now = Date.now();
  const seed = new DatabaseSync(dbPath);
  seed.exec(`
    CREATE TABLE schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ta_sessions (
      token_hash TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    INSERT INTO schema_migrations (name) VALUES ('001_schema_migrations'), ('002_ta_sessions');
  `);
  seed
    .prepare('INSERT INTO ta_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)')
    .run('a'.repeat(64), now, now + 60_000);
  seed.close();

  const db = initDb(dbPath);
  const migrations = db.prepare('SELECT name FROM schema_migrations ORDER BY id').all();
  assert.deepEqual(
    migrations.map((row) => row.name),
    ['001_schema_migrations', '002_ta_sessions', '003_courses_groups_students', '004_attendance_sessions', '005_quizzes', '006_quiz_runtime']
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);
  assert.equal(
    db.prepare('SELECT token_hash FROM ta_sessions').get().token_hash,
    'a'.repeat(64)
  );

  db.exec(`
    INSERT INTO courses (code, name) VALUES ('CS101', 'Intro'), ('MATH101', 'Calc');
    INSERT INTO groups (course_id, code, name) VALUES (1, 'A', 'Group A'), (2, 'B', 'Group B');
    INSERT INTO students VALUES ('20240001', 'Student', 'A@x.com');
    INSERT INTO enrollments VALUES ('20240001', 1, 1);
  `);
  assert.throws(() =>
    db.prepare('INSERT INTO students VALUES (?, ?, ?)').run('20240002', 'Other', 'a@x.com')
  );
  assert.throws(() =>
    db.prepare('INSERT INTO enrollments VALUES (?, ?, ?)').run('20240001', 1, 2)
  );
  db.close();

  const reopened = initDb(dbPath);
  try {
    assert.deepEqual(
      reopened.prepare('SELECT name FROM schema_migrations ORDER BY id').all().map((r) => r.name),
      ['001_schema_migrations', '002_ta_sessions', '003_courses_groups_students', '004_attendance_sessions', '005_quizzes', '006_quiz_runtime']
    );
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM ta_sessions').get().count, 1);
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM enrollments').get().count, 1);
  } finally {
    reopened.close();
  }
});

test('student ID edit cascades across all courses; duplicate target ID rolls back completely', async (t) => {
  const ctx = await startServer(t);
  const { baseUrl, cookie, db } = ctx;
  const { courseIds, groupIds } = await seedTwoCoursesAndGroups(ctx);
  const [csId, mathId] = courseIds;
  const [csA, csB, , mathB] = groupIds;

  for (const [studentId, name, email] of [
    ['20240001', 'طالب أول', 'first@example.edu'],
    ['20240002', 'طالب ثانٍ', 'second@example.edu']
  ]) {
    const res = await request(baseUrl, 'POST', '/students', {
      cookie,
      body: { studentId, name, email }
    });
    assert.equal(res.status, 201);
  }

  for (const [courseId, studentId, groupId] of [
    [csId, '20240001', csA],
    [mathId, '20240001', mathB],
    [csId, '20240002', csB]
  ]) {
    const res = await request(baseUrl, 'PUT', `/courses/${courseId}/enrollments`, {
      cookie,
      body: { studentId, groupId }
    });
    assert.equal(res.status, 200);
  }

  const rename = await request(baseUrl, 'PUT', '/students/20240001', {
    cookie,
    body: { studentId: '20249999', name: 'طالب أول', email: 'first@example.edu' }
  });
  assert.equal(rename.status, 200);
  assert.deepEqual(rename.json, {
    student: { studentId: '20249999', name: 'طالب أول', email: 'first@example.edu' }
  });

  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM students WHERE student_id = ?').get('20240001').count, 0);
  assert.deepEqual(
    db
      .prepare('SELECT course_id, student_id, group_id FROM enrollments ORDER BY course_id, student_id')
      .all()
      .map((row) => ({ ...row })),
    [
      { course_id: csId, student_id: '20240002', group_id: csB },
      { course_id: csId, student_id: '20249999', group_id: csA },
      { course_id: mathId, student_id: '20249999', group_id: mathB }
    ]
  );

  const studentsAfter = await request(baseUrl, 'GET', '/students', { cookie });
  assert.equal(studentsAfter.json.students[1].studentId, '20249999');
  assert.equal(studentsAfter.json.students[1].enrollments.length, 2);
  assert.equal(studentsAfter.json.students[1].enrollments[0].courseId, csId);
  assert.equal(studentsAfter.json.students[1].enrollments[1].courseId, mathId);

  const duplicateRename = await request(baseUrl, 'PUT', '/students/20249999', {
    cookie,
    body: { studentId: '20240002', name: 'طالب أول (معدّل)', email: 'changed@example.edu' }
  });
  assert.equal(duplicateRename.status, 409);
  assert.deepEqual(duplicateRename.json, { error: 'رقم الطالب مسجل بالفعل.' });

  assert.deepEqual(
    db
      .prepare('SELECT student_id, name, email FROM students ORDER BY student_id')
      .all()
      .map((row) => ({ ...row })),
    [
      { student_id: '20240002', name: 'طالب ثانٍ', email: 'second@example.edu' },
      { student_id: '20249999', name: 'طالب أول', email: 'first@example.edu' }
    ]
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM enrollments').get().count, 3);
});
