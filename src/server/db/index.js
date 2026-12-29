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
