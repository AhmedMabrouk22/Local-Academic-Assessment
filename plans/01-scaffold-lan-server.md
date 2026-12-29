# Story 01: Project Scaffold, SQLite Setup, and LAN-Ready Server

**Status:** Approved by user on 2026-12-29
**Covers:** M8 (and sets foundation for G1, G3)
**Session:** Current session (planning); recommend a fresh session for Story 02.

## Goal
Run a single command on the Linux laptop to build and start a lightweight Node.js (Express) server backed by local SQLite (`node:sqlite` in WAL mode) that serves a locally built React SPA over the LAN with zero external CDN dependencies and exposes `/api/health`.

## Acceptance Criteria
- **Normal:** Given dependencies are installed and the React UI is built (`npm run build`), When the server starts (`npm start`), Then it binds to `0.0.0.0:3000` (configurable), initializes SQLite with WAL mode, foreign keys, busy timeout, and a `schema_migrations` table, responds `200 { "status": "ok", "db": "ok" }` on `GET /api/health`, serves the React `index.html` on `GET /`, and prints local/LAN URLs.
- **Failure:** Given an invalid `PORT` (non-numeric or out of `1–65535`) or an invalid/unwritable `DB_PATH` (such as an existing directory), When config loading or database initialization runs, Then it fails loudly with a clear error instead of starting silently; and requests to unknown `/api/*` routes return `404` JSON instead of HTML.
- **Edge case:** Given an existing initialized SQLite database, When initialization runs again on restart, Then migrations are idempotent with no errors; and `GET` requests to non-API SPA routes (e.g., `/ta/login`) return `dist/index.html` so client-side routing works.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `.gitignore` | New | Exclude `node_modules/`, `dist/`, `data/`, `*.db*`, `.env`, and `*.csv` so secrets and real student data never enter git |
| `package.json` | New | Project metadata, ES modules, minimal deps (`express`, `react`, `react-dom`, devDeps `vite`, `@vitejs/plugin-react`), and scripts (`build`, `start`, `test`, `lint`) |
| `vite.config.js` | New | Build React app from `src/client` into `dist/` and proxy `/api` in dev |
| `src/server/config.js` | New | Load and validate `HOST`, `PORT`, `DB_PATH`, and `DIST_DIR` from environment |
| `src/server/db/index.js` | New | Open `node:sqlite` `DatabaseSync`, apply WAL/FK/`busy_timeout` PRAGMAs, run idempotent `schema_migrations` table creation |
| `src/server/app.js` | New | Express app factory with JSON parser, `/api/health`, unknown `/api/*` 404 JSON handler, local static asset serving, SPA fallback, and error handler |
| `src/server/index.js` | New | Startup entrypoint: load config, init DB, listen on LAN, print URLs, graceful `SIGINT`/`SIGTERM` shutdown |
| `src/client/index.html` | New | Minimal HTML shell with zero external CDN links |
| `src/client/src/main.jsx` | New | React entry point |
| `src/client/src/App.jsx` | New | Minimal shell displaying app title and live `/api/health` status |
| `src/client/src/styles.css` | New | Minimal local styles using system fonts only |
| `tests/scaffold.test.js` | New | Automated tests using built-in `node:test` and `node:assert/strict` |

## Steps (In Order)
1. Create `.gitignore` and `package.json` with minimal dependencies (`express`, `react`, `react-dom`, `vite`, `@vitejs/plugin-react`) and scripts (`build`, `start`, `test`, `lint` using `node --check` on server files to avoid extra linter deps).
2. Run `npm install` (lockfile generated cleanly).
3. Create `vite.config.js` and the minimal offline React shell (`src/client/index.html`, `src/client/src/main.jsx`, `src/client/src/App.jsx`, `src/client/src/styles.css`).
4. Create `src/server/config.js` with strict validation for `HOST`, `PORT`, `DB_PATH`, and `DIST_DIR`.
5. Create `src/server/db/index.js` using built-in `node:sqlite` (`DatabaseSync`), creating the parent directory as needed, enabling WAL mode (for file DBs), foreign keys, `busy_timeout = 5000`, and creating `schema_migrations`.
6. Create `src/server/app.js` and `src/server/index.js` (health check, static `dist/` serving, SPA fallback, 404 JSON for `/api/*`, LAN URL printout, clean shutdown).
7. Add `tests/scaffold.test.js` covering normal, failure, and edge-case acceptance criteria.
8. Run `npm run lint`, `npm run build`, and `npm test`, then paste real output under `Evidence` and update `plan.md`.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | Start app on ephemeral port `0` with a temp SQLite file; verify `WAL` mode, `schema_migrations` table exists, `GET /api/health` returns `200 { status: 'ok', db: 'ok' }`, and `GET /` serves HTML when `dist/` is built | `npm test` |
| Failure | Assert `loadConfig` rejects invalid `PORT` values; assert `initDb` throws when `DB_PATH` points to an existing directory; assert `GET /api/unknown` returns `404` JSON | `npm test` |
| Edge case | Call `initDb` twice against the same temp SQLite file without error; assert `GET /ta/login` serves `index.html` fallback from `dist/` | `npm test` |
| Build & Lint | Syntax-check all server JS files and build React production bundle cleanly | `npm run lint && npm run build` |

## Risks & Rollback
- **Risk:** `npm install` requires internet access once during setup (runtime stays fully offline). **Mitigation:** Keep dependencies minimal (5 packages total) and verify `dist/` has zero external URLs.
- **Risk:** `node:sqlite` API differences across Node versions. **Mitigation:** Verified present on local Node `v26.15.1` (`DatabaseSync` exported); keep DB access isolated inside `src/server/db/index.js`.
- **Rollback:** All changes are new files in an empty repository scaffold; removing the created files restores the repo cleanly.

## Done When
- [x] All acceptance criteria pass with real tests
- [x] Lint / typecheck passes
- [x] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

## Evidence

### `npm run lint && npm run build && npm test` (post-review fixes, exit 0)
```text
> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/app.js && node --check src/server/index.js


> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
✓ 16 modules transformed.
rendering chunks (1)...
computing gzip size...
dist/index.html                   0.41 kB │ gzip:  0.27 kB
dist/assets/index-BWpejRTq.css    0.75 kB │ gzip:  0.44 kB
dist/assets/index-CvXl2gJT.js   219.12 kB │ gzip: 68.72 kB

✓ built in 74ms

> local-academic-assessment@0.1.0 test
> node --test

✔ loadConfig returns defaults and rejects invalid env values (0.823543ms)
✔ initDb enables WAL, foreign_keys, busy_timeout, schema_migrations, and is idempotent (2.112373ms)
✔ initDb throws clearly when DB_PATH points to an existing directory (0.303181ms)
✔ app serves health JSON, static assets, SPA HTML, and 404/400 JSON errors (41.699513ms)
✔ app returns 503 JSON on DB error and 404 JSON when client build is missing (5.980053ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 134.727334
```
(Re-run of `npm run lint && npm test` after switching `src/server/index.js` to `http.createServer(app)` also exited `0` with `5 pass, 0 fail`.)

### Offline bundle check (exit 0)
- `dist/index.html` and `dist/assets/*.css`: `No external URLs in HTML/CSS`
- `dist/assets/index-CvXl2gJT.js`: contains only `https://react.dev/errors/` (React error docs string) and W3C XML/SVG namespace URIs (`http://www.w3.org/...`); zero runtime CDN or network URLs.
- `npm install express react react-dom` and `npm install -D vite @vitejs/plugin-react` completed with `found 0 vulnerabilities`.

### Server startup, double-`SIGTERM`, and `EADDRINUSE` smoke test (exit 0)
```text
HEALTH: 200 {"status":"ok","db":"ok"}
NORMAL_DOUBLE_SIGTERM: {
  code: 0,
  out: 'Server listening on 0.0.0.0:3012\n' +
    'SQLite database: /tmp/laa-smoke-8WXg36/app.db\n' +
    '  -> http://localhost:3012\n' +
    '\n' +
    'Received SIGTERM, shutting down...',
  err: ''
}
EADDRINUSE: {
  code: 1,
  out: '',
  err: 'Failed to start server on 0.0.0.0:3013: listen EADDRINUSE: address already in use 0.0.0.0:3013'
}
```
Note: Inside the isolated command sandbox, only the loopback interface is visible; on a LAN-connected Linux laptop, `getLanUrls()` also prints non-internal IPv4 URLs. Not measured yet on a physical lab LAN.
