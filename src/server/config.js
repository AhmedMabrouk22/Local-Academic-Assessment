import path from 'node:path';

export function loadConfig(env = process.env) {
  const host = (env.HOST ?? '0.0.0.0').trim();
  if (!host) {
    throw new Error('Invalid HOST: must be a non-empty string.');
  }

  const rawPort = env.PORT === undefined ? '3000' : String(env.PORT).trim();
  if (!/^\d+$/.test(rawPort)) {
    throw new Error(`Invalid PORT "${rawPort}": must be an integer between 1 and 65535.`);
  }
  const port = Number(rawPort);
  if (port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${rawPort}": must be an integer between 1 and 65535.`);
  }

  const rawDbPath = (env.DB_PATH ?? 'data/app.db').trim();
  if (!rawDbPath) {
    throw new Error('Invalid DB_PATH: must be a non-empty path or ":memory:".');
  }
  const dbPath = rawDbPath === ':memory:' ? ':memory:' : path.resolve(rawDbPath);

  const rawDistDir = (env.DIST_DIR ?? 'dist').trim();
  if (!rawDistDir) {
    throw new Error('Invalid DIST_DIR: must be a non-empty directory path.');
  }
  const distDir = path.resolve(rawDistDir);

  const taPassword = env.TA_PASSWORD;
  if (typeof taPassword !== 'string' || taPassword.length < 8 || taPassword.trim().length === 0) {
    throw new Error('Invalid TA_PASSWORD: must be a non-blank string of at least 8 characters.');
  }

  return { host, port, dbPath, distDir, taPassword };
}
