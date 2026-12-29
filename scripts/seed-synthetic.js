import fs from 'node:fs';
import path from 'node:path';
import { initDb } from '../src/server/db/index.js';

const STUDENT_COUNT = 30;

function resolveTargetDbPath(env = process.env) {
  const raw = (env.DB_PATH ?? 'data/app.db').trim();
  if (!raw || raw === ':memory:') {
    throw new Error('Synthetic seed requires a file DB_PATH (not ":memory:").');
  }
  return path.resolve(raw);
}

function resetDatabaseFile(dbPath) {
  if (fs.existsSync(dbPath) && fs.statSync(dbPath).isDirectory()) {
    throw new Error(`DB_PATH "${dbPath}" is a directory, not a database file.`);
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const target = `${dbPath}${suffix}`;
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
    }
  }
}

function seed(db) {
  db.exec('BEGIN');
  try {
    const insertCourse = db.prepare('INSERT INTO courses (code, name) VALUES (?, ?)');
    const insertGroup = db.prepare('INSERT INTO groups (course_id, code, name) VALUES (?, ?, ?)');
    const insertStudent = db.prepare('INSERT INTO students (student_id, name, email) VALUES (?, ?, ?)');
    const insertEnrollment = db.prepare(
      'INSERT INTO enrollments (student_id, course_id, group_id) VALUES (?, ?, ?)'
    );
    const insertQuiz = db.prepare(
      'INSERT INTO quizzes (course_id, title, duration_minutes) VALUES (?, ?, ?)'
    );
    const insertQuestion = db.prepare(
      `INSERT INTO quiz_questions (quiz_id, type, text, points, position, correct_bool)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertOption = db.prepare(
      'INSERT INTO quiz_options (question_id, text, is_correct, position) VALUES (?, ?, ?, ?)'
    );

    const courseId = Number(insertCourse.run('CS101', 'Intro to Programming').lastInsertRowid);
    const groupAId = Number(
      insertGroup.run(courseId, 'A', 'Group A').lastInsertRowid
    );
    insertGroup.run(courseId, 'B', 'Group B');

    for (let i = 1; i <= STUDENT_COUNT; i += 1) {
      const seq = String(i).padStart(2, '0');
      const studentId = `2024${String(i).padStart(4, '0')}`;
      const name = `طالب ${seq}`;
      const email = `student${seq}@example.test`;
      insertStudent.run(studentId, name, email);
      insertEnrollment.run(studentId, courseId, groupAId);
    }

    const quizId = Number(insertQuiz.run(courseId, 'Lab Quiz', 10).lastInsertRowid);

    const mcq1 = Number(
      insertQuestion.run(quizId, 'mcq', 'Which language is used by Node.js?', 2, 0, null)
        .lastInsertRowid
    );
    insertOption.run(mcq1, 'JavaScript', 1, 0);
    insertOption.run(mcq1, 'Ruby', 0, 1);
    insertOption.run(mcq1, 'Rust', 0, 2);

    const tf1 = Number(
      insertQuestion.run(quizId, 'true_false', 'SQLite runs in a single local file.', 3, 1, 1)
        .lastInsertRowid
    );

    const mcq2 = Number(
      insertQuestion.run(quizId, 'mcq', 'Which HTTP status means Created?', 2, 2, null)
        .lastInsertRowid
    );
    insertOption.run(mcq2, '200', 0, 0);
    insertOption.run(mcq2, '201', 1, 1);
    insertOption.run(mcq2, '404', 0, 2);

    insertQuestion.run(quizId, 'true_false', 'The app requires internet access at runtime.', 3, 3, 0);

    db.exec('COMMIT');
    return { courseId, groupAId, quizId };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Preserve the original error.
    }
    throw error;
  }
}

function main() {
  if (fs.existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  const dbPath = resolveTargetDbPath();
  resetDatabaseFile(dbPath);

  const db = initDb(dbPath);
  try {
    seed(db);
  } finally {
    db.close();
  }

  console.log('Synthetic seed complete (dummy data only; no real student records).');
  console.log(`SQLite database: ${dbPath}`);
  console.log('  1 course (CS101), 2 groups (A, B), 30 students, 30 enrollments');
  console.log('  1 quiz (Lab Quiz, 10 min) with 4 questions (2 MCQ, 2 true/false)');
  console.log('  No open attendance or quiz sessions were created.');
}

try {
  main();
} catch (error) {
  console.error(`Synthetic seed failed: ${error.message}`);
  process.exit(1);
}
