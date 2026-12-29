import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASELINE_MIGRATION = '001_schema_migrations';

const MIGRATIONS = [
  {
    name: '002_ta_sessions',
    sql: `
      CREATE TABLE IF NOT EXISTS ta_sessions (
        token_hash TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `
  },
  {
    name: '003_courses_groups_students',
    sql: `
      CREATE TABLE IF NOT EXISTS courses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        UNIQUE (course_id, code),
        UNIQUE (course_id, name),
        UNIQUE (id, course_id)
      );
      CREATE TABLE IF NOT EXISTS students (
        student_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE
      );
      CREATE TABLE IF NOT EXISTS enrollments (
        student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        group_id INTEGER NOT NULL,
        PRIMARY KEY (student_id, course_id),
        FOREIGN KEY (group_id, course_id) REFERENCES groups(id, course_id) ON UPDATE CASCADE ON DELETE RESTRICT
      );
    `
  },
  {
    name: '004_attendance_sessions',
    sql: `
      CREATE TABLE IF NOT EXISTS attendance_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        group_id INTEGER NOT NULL,
        code TEXT NOT NULL,
        allow_cross_group INTEGER NOT NULL DEFAULT 0 CHECK (allow_cross_group IN (0, 1)),
        require_client_ip INTEGER NOT NULL DEFAULT 1 CHECK (require_client_ip IN (0, 1)),
        status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at TEXT,
        FOREIGN KEY (group_id, course_id) REFERENCES groups(id, course_id) ON UPDATE CASCADE ON DELETE RESTRICT,
        UNIQUE (id, course_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_sessions_open_code
        ON attendance_sessions (code)
        WHERE status = 'open';
      CREATE TABLE IF NOT EXISTS attendance_checkins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        course_id INTEGER NOT NULL,
        student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT,
        assigned_group_id INTEGER NOT NULL,
        is_cross_group INTEGER NOT NULL CHECK (is_cross_group IN (0, 1)),
        device_token_hash TEXT NOT NULL,
        client_ip TEXT NOT NULL,
        checked_in_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (session_id, student_id),
        UNIQUE (session_id, device_token_hash),
        FOREIGN KEY (session_id, course_id) REFERENCES attendance_sessions(id, course_id) ON UPDATE CASCADE ON DELETE RESTRICT,
        FOREIGN KEY (assigned_group_id, course_id) REFERENCES groups(id, course_id) ON UPDATE CASCADE ON DELETE RESTRICT
      );
      CREATE INDEX IF NOT EXISTS idx_attendance_checkins_session
        ON attendance_checkins (session_id, checked_in_at);
    `
  },
  {
    name: '005_quizzes',
    sql: `
      CREATE TABLE IF NOT EXISTS quizzes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        title TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 300),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_quizzes_course
        ON quizzes (course_id, created_at DESC, id DESC);

      CREATE TABLE IF NOT EXISTS quiz_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON UPDATE CASCADE ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('mcq', 'true_false')),
        text TEXT NOT NULL,
        points INTEGER NOT NULL CHECK (points BETWEEN 1 AND 100),
        position INTEGER NOT NULL CHECK (position >= 0),
        correct_bool INTEGER CHECK (correct_bool IN (0, 1)),
        CHECK ((type = 'true_false' AND correct_bool IS NOT NULL) OR (type = 'mcq' AND correct_bool IS NULL)),
        UNIQUE (quiz_id, position)
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz
        ON quiz_questions (quiz_id, position);

      CREATE TABLE IF NOT EXISTS quiz_options (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON UPDATE CASCADE ON DELETE CASCADE,
        text TEXT NOT NULL,
        is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
        position INTEGER NOT NULL CHECK (position >= 0),
        UNIQUE (question_id, position)
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_options_question
        ON quiz_options (question_id, position);
    `
  },
  {
    name: '006_quiz_runtime',
    sql: `
      CREATE TABLE IF NOT EXISTS quiz_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        code TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 300),
        require_client_ip INTEGER NOT NULL DEFAULT 1 CHECK (require_client_ip IN (0, 1)),
        status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_sessions_open_code
        ON quiz_sessions (code)
        WHERE status = 'open';
      CREATE INDEX IF NOT EXISTS idx_quiz_sessions_quiz
        ON quiz_sessions (quiz_id, id DESC);

      CREATE TABLE IF NOT EXISTS quiz_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL REFERENCES quiz_sessions(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        course_id INTEGER NOT NULL REFERENCES courses(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        student_id TEXT NOT NULL REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT,
        device_token_hash TEXT NOT NULL,
        client_ip TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted', 'auto_submitted')),
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        deadline_at TEXT NOT NULL,
        submitted_at TEXT,
        score_earned INTEGER CHECK (score_earned >= 0),
        score_total INTEGER CHECK (score_total >= 0),
        UNIQUE (session_id, student_id),
        UNIQUE (session_id, device_token_hash)
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_attempts_session
        ON quiz_attempts (session_id, id DESC);
      CREATE INDEX IF NOT EXISTS idx_quiz_attempts_session_status
        ON quiz_attempts (session_id, status);

      CREATE TABLE IF NOT EXISTS quiz_attempt_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON UPDATE CASCADE ON DELETE CASCADE,
        question_id INTEGER NOT NULL REFERENCES quiz_questions(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        position INTEGER NOT NULL CHECK (position >= 0),
        UNIQUE (attempt_id, question_id),
        UNIQUE (attempt_id, position)
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_attempt_questions_attempt
        ON quiz_attempt_questions (attempt_id, position);

      CREATE TABLE IF NOT EXISTS quiz_attempt_options (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_question_id INTEGER NOT NULL REFERENCES quiz_attempt_questions(id) ON UPDATE CASCADE ON DELETE CASCADE,
        option_id INTEGER NOT NULL REFERENCES quiz_options(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        position INTEGER NOT NULL CHECK (position >= 0),
        UNIQUE (attempt_question_id, option_id),
        UNIQUE (attempt_question_id, position)
      );
      CREATE INDEX IF NOT EXISTS idx_quiz_attempt_options_attempt_question
        ON quiz_attempt_options (attempt_question_id, position);

      CREATE TABLE IF NOT EXISTS quiz_attempt_answers (
        attempt_question_id INTEGER PRIMARY KEY REFERENCES quiz_attempt_questions(id) ON UPDATE CASCADE ON DELETE CASCADE,
        selected_option_id INTEGER REFERENCES quiz_options(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        selected_bool INTEGER CHECK (selected_bool IN (0, 1)),
        CHECK (NOT (selected_option_id IS NOT NULL AND selected_bool IS NOT NULL))
      );
    `
  }
];

export function initDb(dbPath) {
  if (typeof dbPath !== 'string' || !dbPath.trim()) {
    throw new Error('Invalid DB_PATH: must be a non-empty file path or ":memory:".');
  }

  const target = dbPath.trim();
  const isMemory = target === ':memory:';

  if (!isMemory) {
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      throw new Error(`Invalid DB_PATH "${target}": path is a directory, not a database file.`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }

  let db;
  try {
    db = new DatabaseSync(target);
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
    if (!isMemory) {
      const modeRow = db.prepare('PRAGMA journal_mode = WAL').get();
      if (modeRow?.journal_mode !== 'wal') {
        throw new Error(
          `Expected SQLite WAL journal mode, got "${modeRow?.journal_mode ?? 'unknown'}".`
        );
      }
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const insertMigration = db.prepare(
      'INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)'
    );
    insertMigration.run(BASELINE_MIGRATION);

    const selectMigration = db.prepare('SELECT 1 AS applied FROM schema_migrations WHERE name = ?');
    const insertAppliedMigration = db.prepare('INSERT INTO schema_migrations (name) VALUES (?)');

    for (const migration of MIGRATIONS) {
      if (selectMigration.get(migration.name)) {
        continue;
      }

      db.exec('BEGIN');
      try {
        db.exec(migration.sql);
        insertAppliedMigration.run(migration.name);
        db.exec('COMMIT');
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Preserve the original migration error.
        }
        throw error;
      }
    }

    return db;
  } catch (error) {
    if (db) {
      try {
        db.close();
      } catch {
        // Preserve the original initialization error.
      }
    }
    throw new Error(`Failed to initialize SQLite database at "${target}": ${error.message}`, {
      cause: error
    });
  }
}

export function checkDbHealth(db) {
  const row = db.prepare('SELECT 1 AS ok').get();
  return row?.ok === 1;
}
