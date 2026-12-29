# Local Academic Assessment

A lightweight LAN-only web app for a single TA to run code-based attendance and auto-graded MCQ / true-false quizzes for ~30 lab PCs. The app runs on the TA's Linux laptop with Node.js and SQLite; no internet connection is needed at runtime.

The interface is English LTR (`lang="en"`, `dir="ltr"`) throughout, including user-facing API errors. Students land on a home hub at `/` with Attendance and Quiz cards; the quiz runs one question at a time with a question navigator. The TA dashboard is reached directly at `/ta/login` (or `/ta`, which redirects there).

## Prerequisites

- Linux laptop with Node.js `v26.15.1` or newer (uses built-in `node:sqlite`) and npm.
- A local network (LAN) shared with the lab PCs.
- A built UI (`npm run build`) before starting the server for a real lab session.

## Setup

```bash
cp .env.example .env
# Edit .env and set a strong private TA password (minimum 8 characters)
npm install
npm run build
npm start
```

Configuration (`.env`, gitignored — never commit it):

| Variable | Default | Meaning |
|---|---|---|
| `TA_PASSWORD` | required | Single TA login password (minimum 8 characters; fail-fast on startup) |
| `HOST` | `0.0.0.0` | Bind address (`0.0.0.0` serves on the LAN) |
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `data/app.db` | Local SQLite database file (gitignored) |
| `DIST_DIR` | `dist` | Built React static assets (gitignored) |

Changing `TA_PASSWORD` requires restarting the server.

## LAN Access

On startup the server prints its health/DB status and the reachable URL(s), for example:

```text
Server listening on 0.0.0.0:3000
SQLite database: /path/to/project/data/app.db
  -> http://localhost:3000
  -> http://192.168.1.42:3000
```

- Give students the printed LAN URL (e.g. `http://192.168.1.42:3000`), not `localhost`.
- Find the laptop's LAN IP with `ip addr` (look for the active non-`127.0.0.1` IPv4 address).
- The laptop and lab PCs must be on the same LAN/subnet.
- The app serves plain HTTP over a trusted lab LAN (no TLS certificate setup for MVP). Do not expose it to the public internet.

## Linux Firewall

Allow incoming TCP connections to the chosen port from the lab network.

**UFW (Ubuntu/Debian):**

```bash
sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
# Or for any source on the local network:
sudo ufw allow 3000/tcp
sudo ufw status
```

**firewalld (Fedora/RHEL):**

```bash
sudo firewall-cmd --permanent --add-port=3000/tcp
sudo firewall-cmd --reload
sudo firewall-cmd --list-ports
```

Replace `3000` with your `PORT` and `192.168.1.0/24` with your lab subnet. If students still cannot connect, check the laptop firewall, the bind address (`HOST`), and that the laptop and PCs share the same LAN.

## Synthetic Seed Data

To populate the local database with obvious dummy records for testing (zero real student data):

```bash
npm run seed
```

This **resets** the target SQLite database file (`DB_PATH`, default `data/app.db`) and its SQLite sidecar files, then inserts 1 course, 2 groups, 30 synthetic students, 30 enrollments, and 1 quiz with 4 questions. No open attendance or quiz sessions are created. To target another file, set `DB_PATH` before running (e.g. `DB_PATH=/tmp/opencode/laa-seed-test.db npm run seed`).

**Never put real student names, IDs, emails, or real passwords in seed scripts, tests, or git.** Runtime DB files, `.env`, CSV files, and built assets are gitignored.

## Verification

```bash
npm run lint    # Syntax checks for server code and seed script
npm test        # Unit, API, and 30-client concurrency tests
npm run build   # Build the offline React UI into dist/
```

`tests/concurrency.test.js` runs locally against an ephemeral port and a temporary SQLite database, with 30 concurrent attendance check-ins and 30 concurrent quiz join+submit flows (`requireClientIp: false`, unique browser device cookie per client). For real lab PCs with distinct LAN IPs, sessions can also enable the optional client IP check (D-05).
