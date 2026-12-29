import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASELINE_MIGRATION = '001_schema_migrations';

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
