import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { loadConfig } from './config.js';
import { initDb } from './db/index.js';
import { createApp } from './app.js';
import { createPasswordVerifier } from './services/auth.js';

function getLanUrls(host, port) {
  const urls = [];
  if (host === '0.0.0.0' || host === '::') {
    urls.push(`http://localhost:${port}`);
    const interfaces = os.networkInterfaces();
    for (const entries of Object.values(interfaces)) {
      if (!entries) continue;
      for (const entry of entries) {
        if (entry.family === 'IPv4' && !entry.internal) {
          urls.push(`http://${entry.address}:${port}`);
        }
      }
    }
  } else {
    const formattedHost = host.includes(':') ? `[${host}]` : host;
    urls.push(`http://${formattedHost}:${port}`);
  }
  return urls;
}

function closeDbSafely(db) {
  try {
    db.close();
  } catch {
    // Database may already be closed during shutdown.
  }
}

function main() {
  if (fs.existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  const config = loadConfig();
  const db = initDb(config.dbPath);
  const passwordVerifier = createPasswordVerifier(config.taPassword);
  const app = createApp({ db, distDir: config.distDir, passwordVerifier });

  const server = http.createServer(app);

  server.on('error', (error) => {
    console.error(`Failed to start server on ${config.host}:${config.port}: ${error.message}`);
    closeDbSafely(db);
    process.exit(1);
  });

  server.listen(config.port, config.host, () => {
    console.log(`Server listening on ${config.host}:${config.port}`);
    console.log(`SQLite database: ${config.dbPath}`);
    for (const url of getLanUrls(config.host, config.port)) {
      console.log(`  -> ${url}`);
    }
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`\nReceived ${signal}, shutting down...`);

    const forceTimer = setTimeout(() => {
      server.closeAllConnections?.();
      closeDbSafely(db);
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    server.close(() => {
      clearTimeout(forceTimer);
      closeDbSafely(db);
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
