# Story 02: TA Password Authentication and Session Guard

**Status:** Approved by user on 2026-12-29
**Covers:** M2
**Session:** Planned and approved in this session; implementation runs only after `APPROVED`. Recommend a fresh session before Story 03.

## Goal
Allow the TA to sign in with a single password-protected account and receive a revocable, SQLite-backed session cookie that unlocks protected TA APIs and an Arabic RTL TA shell at `/ta`, while unauthenticated students on the LAN receive `401` on all protected TA endpoints. Logging out revokes only that session on the server and clears the browser cookie.

## Acceptance Criteria
- **Normal:** Given `TA_PASSWORD` is set (via environment or a local gitignored `.env` of at least 8 non-blank characters) and the database is initialized, When the TA submits the correct password to `POST /api/ta/login`, Then the server returns `200 { "authenticated": true }`, persists a hashed session token in `ta_sessions` with a 12-hour absolute expiry, sets a `ta_session` cookie with `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=43200` and no `Secure` attribute, and allows `GET /api/ta/session` with that cookie to return `200 { "authenticated": true }`. When the TA calls `POST /api/ta/logout`, Then only that session row is deleted, the cookie is cleared, and replaying the old cookie returns `401`. An authenticated TA opening `/` can reach `/ta/login` (which forwards to `/ta`), and `/ta` renders an Arabic success state with health status and a working logout button.
- **Failure:** Given a wrong, missing, empty, or non-string password, When login is attempted, Then it returns `401 { "error": "كلمة المرور غير صحيحة." }`, creates no session row, and sets no cookie (malformed JSON still returns `400` Arabic JSON). Given no cookie, a forged/malformed cookie, or a revoked cookie, When any request (including unknown paths such as `/api/ta/courses`) hits `/api/ta/*` below the guard, Then it returns `401` Arabic JSON (`Content-Type: application/json`), never HTML or `500`. Given unauthenticated navigation to `/ta` in the SPA, When the page loads, Then it checks `GET /api/ta/session` and redirects to `/ta/login` without flashing protected content. Given startup without a valid `TA_PASSWORD`, When `loadConfig` or `src/server/index.js` runs, Then startup fails fast with a clear `Invalid TA_PASSWORD` error instead of listening.
- **Edge case:** Given an existing Story 01 database (`data/app.db` or a temp copy) initialized with only `001_schema_migrations`, When `initDb` runs on Story 02 code, Then migration `002_ta_sessions` is applied atomically and idempotently without data loss. Given a valid session cookie, When the server process/`createApp` restarts with a fresh in-memory password salt derived from the same `TA_PASSWORD`, Then the session still works until its server-side `expires_at` passes (after which it is rejected and lazily deleted). Given two concurrent TA logins (cookies A and B), When cookie A logs out or expires, Then cookie A is rejected while cookie B remains valid; logout with no/expired cookie still returns `200` and clears the cookie. Given malformed percent-encoding in the `Cookie` header or cross-origin/cookie flags over plain HTTP, Then cookies never crash parsing (`401` for invalid tokens), plain-HTTP cookies work without `Secure`, and `/ta`, `/ta/login`, and `/` continue serving `index.html` (`200` HTML) while `GET /api/health` keeps its exact `{ "status": "ok", "db": "ok" }` shape and non-`/api/ta` paths are not blocked by TA auth. All user-facing JSON API `error` strings (auth `401`, invalid JSON `400`, unknown `/api/*` `404`, missing client build `404`, `500`/generic errors) are in Arabic.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `src/server/config.js` | Edit | Validate required `TA_PASSWORD` (string, length >= 8, non-blank after trim check, returned untrimmed as `taPassword`) and throw `Invalid TA_PASSWORD...` on invalid values |
| `src/server/db/index.js` | Edit | Add transactional, idempotent migration runner for `002_ta_sessions` creating `ta_sessions (token_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)` and recording it in `schema_migrations` |
| `src/server/services/auth.js` | New | Auth constants (`SESSION_COOKIE_NAME = 'ta_session'`, `SESSION_TTL_MS = 12 * 60 * 60 * 1000`, shared cookie options), `createPasswordVerifier(password)` (startup salt + `scrypt` hash, async `verify` with `timingSafeEqual`), session store helpers (SHA-256 token hashing, strict 43-char base64url format check, create/validate/delete, lazy expiry pruning), and safe cookie parsing helper or cookie helpers |
| `src/server/middleware/auth.js` | New | Safe `parseCookies` (guarded `decodeURIComponent` that never throws on bad `%` sequences) and `createRequireTaAuth({ db })` middleware enforcing valid unexpired SQLite session (`401` Arabic JSON otherwise, `next(err)` on DB errors) |
| `src/server/routes/auth.js` | New | Public TA auth router (`POST /login`, `POST /logout`) and protected TA router (`GET /session`) using the service and shared cookie options |
| `src/server/app.js` | Edit | Require `passwordVerifier` in `createApp` (throw if missing, fail closed); mount `/api/health`, then public auth router, then `app.use('/api/ta', requireTaAuth)`, then protected router and future TA routers, then Arabic `/api` 404; translate all JSON API error strings to Arabic; keep static/SPA fallback and health response shape unchanged |
| `src/server/index.js` | Edit | Load `.env` via built-in `process.loadEnvFile('.env')` only when `fs.existsSync('.env')` before `loadConfig()`; build `passwordVerifier` once from `config.taPassword`; pass to `createApp` |
| `package.json` | Edit | Extend `lint` `node --check` chain to include `services/auth.js`, `middleware/auth.js`, and `routes/auth.js`; no dependency changes |
| `.gitignore` | Edit | Add `!.env.example` after `.env.*` so the placeholder template can be committed while real `.env` stays ignored |
| `.env.example` | New | Document `TA_PASSWORD` format with a clearly labeled placeholder (not a real password) and instructions to copy to gitignored `.env` |
| `src/client/src/components/HealthStatus.jsx` | New | Extract Story 01's `/api/health` check and Arabic status messages verbatim from `App.jsx` so `/` and `/ta` share it without duplication |
| `src/client/src/pages/HomePage.jsx` | New | Render app title, subtitle, `HealthStatus`, and a "دخول المدرس" link to `/ta/login` (client-side navigation via handler) |
| `src/client/src/pages/TaLoginPage.jsx` | New | Arabic RTL password form with `dir="ltr"` password input, submit-pending guard, Arabic `role="alert"` error display; checks existing session on mount and redirects to `/ta` if already signed in; POSTs JSON with explicit `Content-Type: application/json` |
| `src/client/src/pages/TaDashboardPage.jsx` | New | Guarded TA shell: checks `GET /api/ta/session` on mount with loading state (`401` → `replaceState` to `/ta/login`; other fetch failure → Arabic error + retry button), renders "تم تسجيل الدخول بنجاح", `HealthStatus`, and "تسجيل الخروج" button (POST logout → `/ta/login`) |
| `src/client/src/App.jsx` | Edit | Minimal zero-dependency path router (`window.location.pathname`, `popstate` listener, `navigate(to, { replace })` using `history.pushState`/`replaceState`) rendering `HomePage` for `/`, `TaLoginPage` for `/ta/login`, `TaDashboardPage` for `/ta`, and redirecting unknown paths to `/` via replace |
| `src/client/src/styles.css` | Edit | Add offline system-font styles for form labels/inputs, password input, primary/link/danger buttons, and alert boxes consistent with existing card design and RTL |
| `tests/scaffold.test.js` | Edit | Update assertions/setup to new contract without deleting, skipping, or weakening tests: shared test `passwordVerifier` passed to `createApp`, Arabic error strings, `['001_schema_migrations', '002_ta_sessions']` migration list, and `TA_PASSWORD` validation cases in `loadConfig` tests |
| `tests/auth.test.js` | New | Automated Story 02 tests: login/logout/guard/revocation, expiry, restart persistence, concurrent sessions, malformed/tampered cookies, Arabic JSON errors, SPA HTML fallback, non-TA paths unblocked, and child-process startup tests for `TA_PASSWORD` failure and `.env` loading |
| `plan.md` | Edit | Add decisions `D-10`, `D-11`, `D-12` to Key Decisions; update Story 02 status (`Approved` on approval, `Done` after verification) |

Note: A local, untracked, gitignored `.env` (never committed) is also created on the laptop in Step 1 so `TA_PASSWORD` is defined for local runs.

## Steps (In Order)
1. **Protect baseline and local secret before touching server code:**
   - Confirm `npm test` and `npm run lint` pass before edits.
   - The repo currently has zero commits (all Story 01 files untracked), so `git diff`/revert cannot isolate Story 02 changes. With user consent, create a Story 01 baseline git commit after verifying `.env`, `.env.*` (except `.env.example`), `data/`, `dist/`, and `node_modules/` are ignored; if the user prefers no commit, snapshot all to-be-edited files into `/tmp/opencode/laa-pre-story02/` for diffing and rollback.
   - Ask the user for their desired local `TA_PASSWORD` (or generate a strong random one and print it once to the terminal only). Write it to project-root `.env` (gitignored; never written to plan files, source, tests, or `Evidence`). Doing this first prevents the already-running `node --watch` dev server from crash-looping when later steps save files requiring `TA_PASSWORD`.
   - Add `!.env.example` to `.gitignore` and create `.env.example` with a comment plus `TA_PASSWORD=replace-with-your-private-password` placeholder.
2. **Database migration and config validation:**
   - In `src/server/db/index.js`, keep baseline `schema_migrations` creation and `001_schema_migrations` `INSERT OR IGNORE`, then run an ordered migration list containing `002_ta_sessions` (SQL `CREATE TABLE IF NOT EXISTS ta_sessions (...)`). Apply each unapplied migration inside `BEGIN` / `COMMIT` (with `ROLLBACK` on error) together with its `INSERT INTO schema_migrations (name)` row so failures never leave partial migration records. All session timestamps are epoch milliseconds integers.
   - In `src/server/config.js`, validate `env.TA_PASSWORD`: must be a string, `length >= 8`, and `trim().length > 0`; return `taPassword` untrimmed. Error message stays an operator-facing startup message consistent with Story 01: `Invalid TA_PASSWORD: must be a non-blank string of at least 8 characters.`
3. **Password verifier, session store, and TA guard middleware:**
   - In `src/server/services/auth.js`:
     - Export `SESSION_COOKIE_NAME = 'ta_session'`, `SESSION_TTL_MS = 43_200_000` (12h), `SESSION_COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax', path: '/' }` (no `secure` flag for plain HTTP LAN).
     - `createPasswordVerifier(password)`: generate a random 16-byte salt, compute `scryptSync(password, salt, 32)` once at startup, keep `{ salt, hash }` in closure only (no plaintext stored on returned object). Return `{ verify(candidate) }` where `verify` always runs async `crypto.scrypt(typeof candidate === 'string' ? candidate : '', salt, 32)` (so empty/non-string inputs do equal scrypt work) and returns `true` only for non-empty strings with `crypto.timingSafeEqual(derived, hash)`.
     - Token helpers: session tokens are `crypto.randomBytes(32).toString('base64url')` (43 chars, matching `/^[A-Za-z0-9_-]{43}$/`); DB stores only SHA-256 hex (`token_hash`).
     - `createSession(db)`: `now = Date.now()`, delete rows with `expires_at <= now` (lazy pruning, no timers), insert `(sha256(token), now, now + SESSION_TTL_MS)`, return `{ token, expiresAt }`.
     - `findValidSession(db, token)`: return `null` immediately if token fails format regex; look up by `sha256(token)`; if missing return `null`; if `expires_at <= Date.now()` delete that row and return `null`; otherwise return `{ tokenHash, expiresAt }`.
     - `deleteSession(db, token)`: delete by `sha256(token)` only when token passes format check (no-op otherwise).
   - In `src/server/middleware/auth.js`:
     - `parseCookies(header)`: split on `;`, split first `=`, trim name/value, wrap `decodeURIComponent` in `try/catch` (skip malformed pairs), return plain object.
     - `createRequireTaAuth({ db })`: return middleware reading `ta_session` from `parseCookies(req.headers.cookie)`, calling `findValidSession`; on missing/invalid session return `401` JSON `{ error: 'غير مصرّح بالوصول. يرجى تسجيل الدخول.' }`; on success attach `req.taSession` and call `next()`; wrap DB work in `try/catch` forwarding errors via `next(err)`.
4. **Auth routes, `app.js` mounting/error Arabic-ization, `index.js`, and `lint` script:**
   - In `src/server/routes/auth.js` (async handlers with `try/catch` → `next(err)`):
     - `createTaPublicAuthRouter({ db, passwordVerifier })`:
       - `POST /login`: `await passwordVerifier.verify(req.body?.password)`; if false → `401` `{ error: 'كلمة المرور غير صحيحة.' }` (never set cookie). If true → `createSession(db)`, `res.cookie(SESSION_COOKIE_NAME, token, { ...SESSION_COOKIE_OPTIONS, maxAge: SESSION_TTL_MS })` (Express takes `maxAge` in **milliseconds**, emitting `Max-Age=43200`), return `200` `{ authenticated: true }`.
       - `POST /logout`: if a `ta_session` cookie is present call `deleteSession(db, token)`; always `res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS)` (Express strips `maxAge` internally; matching `path`/`httpOnly`/`sameSite` ensures removal); return `200` `{ authenticated: false }`. No request body required.
     - `createTaProtectedRouter()` (or router taking deps): `GET /session` → `200` `{ authenticated: true }`.
   - In `src/server/app.js`:
     - Require `passwordVerifier` with a `.verify` function in `createApp({ db, distDir, passwordVerifier })` and throw a clear error if missing (fail closed).
     - Mount in exact order right after `GET /api/health` and before the `/api` 404 catch-all:
       1. `app.use('/api/ta', createTaPublicAuthRouter({ db, passwordVerifier }))`
       2. `app.use('/api/ta', requireTaAuth)` — single guard boundary; add a code comment that all future TA management routers in Stories 03–07 must mount after this line under `/api/ta`, while student endpoints must mount outside `/api/ta`.
       3. `app.use('/api/ta', protectedAuthRouter)` (future protected TA routers mount alongside/after this).
     - Arabic JSON `error` messages:
       - `401` login failure: `'كلمة المرور غير صحيحة.'`
       - `401` guard: `'غير مصرّح بالوصول. يرجى تسجيل الدخول.'`
       - `400` invalid JSON: `'جسم الطلب ليس بصيغة JSON صالحة.'`
       - `404` unknown `/api/*`: `'المسار المطلوب غير موجود.'`
       - `404` missing client build: `'ملفات الواجهة غير موجودة. يرجى تشغيل npm run build.'`
       - `500` fallback: `'حدث خطأ داخلي في الخادم.'` and non-5xx generic `err.expose === false` fallback: `'تعذّر تنفيذ الطلب.'` (keep `console.error` server-side logging of 500 errors without secrets/passwords).
     - Leave `GET /api/health` JSON bodies and SPA/static logic unchanged.
   - In `src/server/index.js`: before `loadConfig()`, if `fs.existsSync('.env')` call `process.loadEnvFile('.env')`; after `loadConfig()` create `const passwordVerifier = createPasswordVerifier(config.taPassword)` and pass `{ db, distDir: config.distDir, passwordVerifier }` to `createApp`. Do not print `TA_PASSWORD` or hashes to stdout/stderr.
   - In `package.json`: extend `lint` to `node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/auth.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/app.js && node --check src/server/index.js`.
5. **Arabic RTL client UI and path routing (zero new dependencies):**
   - Create `components/HealthStatus.jsx` with Story 01's exact health fetch, cleanup guard (`active` flag), status classes, and Arabic strings.
   - Create `HomePage.jsx` rendering existing heading/subtitle, `HealthStatus`, and an `<a href="/ta/login">دخول المدرس</a>` whose click calls `event.preventDefault()` + `navigate('/ta/login')` (preserving middle-click/open-in-new-tab default browser behavior).
   - Create `TaLoginPage.jsx`: on mount (with cancellation guard for StrictMode/unmount) `GET /api/ta/session`; if `200` call `navigate('/ta', { replace: true })`; if `401` show form; while checking show Arabic loading text. Form uses `<label htmlFor="ta-password">كلمة المرور</label>` and `<input id="ta-password" type="password" dir="ltr" autoComplete="current-password" ...>`; client-side empty check shows `'يرجى إدخال كلمة المرور.'`; submit disables button while pending, sends `fetch('/api/ta/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })`; on `response.ok` calls `navigate('/ta', { replace: true })`; otherwise parses JSON and displays `data.error` (fallback `'تعذّر تسجيل الدخول. حاول مرة أخرى.'`) inside a `role="alert"` element; network errors show `'تعذّر الاتصال بالخادم. حاول مرة أخرى.'`. Clear password state after successful login/unmount; never log password.
   - Create `TaDashboardPage.jsx`: `status` state (`loading` | `authenticated` | `error`); on mount fetch `GET /api/ta/session` — on `401` `navigate('/ta/login', { replace: true })` (no protected content rendered); on `200` set `authenticated` (and optionally verify via router guard); on network/5xx set `error` with a retry button; on logout click `fetch('/api/ta/logout', { method: 'POST' })` then `navigate('/ta/login', { replace: true })` (if network fails, show Arabic logout error instead of pretending logged out). Authenticated view shows `تم تسجيل الدخول بنجاح`, `HealthStatus`, and `تسجيل الخروج` button — no course/student management features.
   - Rewrite `App.jsx` as the tiny router: `path` state initialized from `window.location.pathname`, `useEffect` subscribing to `popstate` → `setPath(window.location.pathname)`, `navigate(to, { replace = false } = {})` wrapping `history.pushState`/`replaceState` + `setPath` (`useCallback`), rendering pages by `path` and redirecting unknown paths to `/` via `useEffect` + `navigate('/', { replace: true })`.
   - Add RTL-friendly form, button, and alert styles to `styles.css` using the existing color palette and system font stack only (zero external URLs/fonts).
6. **Update Story 01 scaffold tests to the new contract (without weakening):**
   - In `tests/scaffold.test.js`, create one shared `passwordVerifier = createPasswordVerifier('scaffold-test-password')` at module scope and pass it into `createApp` in `startTestServer` and the direct `createApp` call in test 5.
   - Update `schema_migrations` assertions to `['001_schema_migrations', '002_ta_sessions']` (also assert `SELECT COUNT(*) FROM ta_sessions` is `0` initially).
   - Update exact error JSON assertions to the new Arabic strings (`'المسار المطلوب غير موجود.'`, `'جسم الطلب ليس بصيغة JSON صالحة.'`, `'ملفات الواجهة غير موجودة. يرجى تشغيل npm run build.'`) while keeping all status code and `content-type` assertions, plus `/ta` SPA HTML check alongside `/ta/login`.
   - Update `loadConfig` tests: defaults test uses `loadConfig({ TA_PASSWORD: 'scaffold-test-password' })` and asserts `taPassword`; add assertions that `loadConfig({})`, `TA_PASSWORD: '1234567'`, `TA_PASSWORD: '        '`, and non-string `TA_PASSWORD` all throw `/Invalid TA_PASSWORD/`, and a password with spaces like `' pass word 1 '` is preserved untrimmed.
   - Add assertion that `createApp({ db, distDir })` without `passwordVerifier` throws (fail-closed check).
7. **Write `tests/auth.test.js` and run lint/build/test/bundle checks:**
   - Use `node:test`, `assert/strict`, temp dirs under `os.tmpdir()` cleaned in `t.after`, real HTTP servers on `127.0.0.1` port `0`, and explicit `Cookie` header forwarding (`set-cookie` split at first `;`). All test passwords are synthetic test fixtures; never read the real project `.env` in tests. Always set `'content-type': 'application/json'` for JSON bodies.
   - Implement all test cases listed in the Test Plan below, including child-process tests that spawn `process.execPath` on `path.resolve('src/server/index.js')` with `cwd` set to a temp directory (clean env with `delete env.TA_PASSWORD` so a shell-exported value cannot leak in, plus temp `DB_PATH`, `HOST=127.0.0.1`, free ephemeral port obtained via temporary `net` server), readiness polling on `/api/health` with timeout, `t.after` child cleanup, and graceful `SIGTERM` verification.
   - Run `npm run lint`, `npm run build`, and `npm test`; fix root causes without deleting, skipping, or loosening tests. Run an offline/Arabic bundle check confirming `dist/index.html` has `lang="ar"` and `dir="rtl"`, built JS contains the Arabic auth labels and zero external runtime fetch/CDN URLs beyond Story 01's known React error-doc/W3C namespace strings.
8. **Review against plan, paste Evidence, and close roadmap status:**
   - Inspect the full diff (via `git diff` against the Step 1 baseline commit, or `diff -u` against `/tmp/opencode/laa-pre-story02/`) to confirm every change traces to this plan, no dependencies were added, and `.env`, `data/`, and real secrets are absent from tracked/staged files (`git status --ignored`).
   - Verify the local running dev server (`npm run dev`, port 3000) recovered with `.env` present: real `curl`/node HTTP smoke check for `/api/health`, unauthenticated `/api/ta/session` (`401`), login with `.env` password (`200` + cookie), guarded `/api/ta/session` (`200`), and logout (without writing the real password into `Evidence` — redact cookie values and do not echo the password in command text pasted to `Evidence`).
   - Paste real `npm run lint`, `npm run build`, `npm test`, bundle-check, and smoke outputs under `Evidence`, check all `Done When` boxes, set `plan.md` Story 02 row status to `Done`, and recommend a fresh chat session before Story 03.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | Valid login returns `200 { authenticated: true }`; `Set-Cookie` contains `ta_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=43200` and no `Secure`; `ta_sessions` holds one row whose `token_hash` is 64-char hex and differs from raw cookie token; `GET /api/ta/session` with cookie returns `200`; logout returns `200 { authenticated: false }` with expired/cleared cookie header, deletes the row, and old cookie replay gets `401` | `npm test` (`tests/auth.test.js`) |
| Failure | Wrong password, `""`, missing `password`, non-string (`123`, `null`, `{}`) → all `401` exact Arabic JSON, zero `Set-Cookie`, zero session rows; malformed JSON (`'{invalid'`, JSON content-type) → `400` Arabic JSON; no cookie / forged 43-char random token / wrong cookie name → `401` Arabic JSON on `GET /api/ta/session` and on unknown `/api/ta/courses`; authenticated unknown `/api/ta/nope` → `404` Arabic JSON (not HTML); `createApp` without `passwordVerifier` throws; `loadConfig` rejects missing/short/blank/non-string `TA_PASSWORD` and child `src/server/index.js` without `TA_PASSWORD` or `.env` exits non-zero with `Invalid TA_PASSWORD` on stderr | `npm test` (`tests/auth.test.js`, `tests/scaffold.test.js`) |
| Edge case | Migration idempotency on fresh and pre-existing DB (`schema_migrations` contains exactly the 2 names once); session survives full DB close/reopen + new `createApp` with newly salted `passwordVerifier` from same password (`200`); expired `expires_at` forced to past via SQL is rejected (`401`) and row deleted even though cookie is presented; two concurrent cookies A and B both valid, logout of A leaves B valid; logout with no/invalid cookie still `200` + clears cookie; malformed `Cookie` header (`ta_session=%ZZ`, truncated UTF-8 `%E0%A4%A`) → `401` not `500`; `GET /api/health` returns exact `{ status: 'ok', db: 'ok' }`; non-`/api/ta` paths (e.g. `/api/attendance`) return `404` not `401` | `npm test` (`tests/auth.test.js`, `tests/scaffold.test.js`) |
| Startup & `.env` integration | Child `src/server/index.js` run from temp `cwd` with a temp `.env` containing a synthetic `TA_PASSWORD` (and `TA_PASSWORD` removed from process env) starts, serves health, accepts login with the `.env` password and rejects a wrong password, and exits `0` on `SIGTERM` | `npm test` (`tests/auth.test.js`) |
| SPA HTML & Build & Lint & Offline bundle | `GET /`, `/ta`, `/ta/login` return `200` `text/html` with `index.html` fallback; all new server files pass `node --check`; `vite build` succeeds; built HTML has `lang="ar"` and `dir="rtl"`, built JS contains Arabic login/logout strings and no external CDN/runtime URLs (only React error-doc/W3C namespace strings as in Story 01) | `npm run lint && npm run build && npm test` plus offline bundle check |
| Manual browser checklist (not claimed as automated tests; run and record honestly) | In a real browser against the local server: open `/ta` logged out → lands on `/ta/login` with no content flash; submit wrong password → Arabic error shown; submit correct password → lands on `/ta`; refresh `/ta` → stays logged in; open second tab → shares session; open `/ta/login` while logged in → redirected to `/ta`; click back button → does not expose logged-in content after logout; click logout → returns to `/ta/login` and direct API retry shows `401` | Manual browser run by TA/user; only record steps actually executed under `Evidence` |

## Risks & Rollback
- **Risk:** The currently running `npm run dev` (`node --watch`) restarts on every server file save and would exit repeatedly before `.env` exists. **Mitigation:** Create `.env` in Step 1 before any server edits, and never print `TA_PASSWORD` to logs or `Evidence`.
- **Risk:** Plain HTTP over LAN means session cookies are not encrypted on the wire (packet capture on the lab network could expose a cookie). Brief §8 explicitly assumes plain HTTP without TLS for MVP. **Mitigation:** `HttpOnly` (blocks XSS JS reads), `SameSite=Lax`, no CORS enabled, JSON-only POST bodies for state changes, server-side 12h expiry, and instant logout revocation. Residual network-sniffing risk is accepted for MVP and documented.
- **Risk:** Online password guessing from ~30 LAN students because per-IP rate limiting was intentionally deferred (decision `D-12`). **Mitigation:** `scrypt` cost on every attempt including invalid input types, `timingSafeEqual`, uniform Arabic `401` message, and minimum 8-character password. Residual risk: login guessing is not throttled per IP in Story 02.
- **Risk:** Future TA routes accidentally mounted without auth, or student endpoints accidentally blocked by TA auth. **Mitigation:** Single `app.use('/api/ta', requireTaAuth)` boundary mounted before all protected `/api/ta` routers with an explicit code comment and convention in `app.js`; automated tests prove unauthenticated unknown `/api/ta/*` paths return `401` and non-`/api/ta` paths are unaffected.
- **Risk:** Cookie attribute/unit bugs on plain HTTP (passing `43200` ms instead of `SESSION_TTL_MS` yielding a 43-second cookie; adding `Secure`; `clearCookie` mismatch; browser `fetch` defaulting string bodies to `text/plain` so `req.body` is empty). **Mitigation:** Pass `maxAge: SESSION_TTL_MS` (`43_200_000` ms), share `SESSION_COOKIE_OPTIONS`, omit `maxAge` in `clearCookie`, set `'Content-Type': 'application/json'` explicitly on client/test JSON POSTs, and assert exact `Max-Age=43200` and absence of `Secure` in tests.
- **Risk:** Breaking existing tests or running with auth silently disabled. **Mitigation:** Fail-closed `TA_PASSWORD` config validation and `passwordVerifier` check in `createApp`; update `scaffold.test.js` to equal/stronger assertions (no deletions/skips).
- **Risk:** Repository has no commits, so `git diff` and revert cannot cleanly compare or restore Story 01 files. **Mitigation:** Step 1 baseline commit (with user consent, verifying ignores) or `/tmp` snapshot before edits.
- **Rollback:** Restore edited files from the Step 1 commit or `/tmp/opencode/laa-pre-story02/` snapshot and delete newly created files (`.env.example`, `src/server/services/auth.js`, `src/server/middleware/auth.js`, `src/server/routes/auth.js`, the 4 new client `.jsx` files, `tests/auth.test.js`), restoring `.gitignore` and `package.json` `lint`. Database rollback does **not** require deleting `data/app.db`: `002_ta_sessions` only adds an isolated `ta_sessions` table and one `schema_migrations` row that Story 01 code ignores (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE` on `001` are unaffected). Optionally drop `ta_sessions` and its migration row while the server is stopped if a pristine schema is desired; never delete student or runtime data files. Local `.env` may remain (gitignored) or be removed by the TA.

## Done When
- [x] All acceptance criteria pass with real tests
- [x] Lint / typecheck passes
- [x] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

Note on `Done When` scope and honesty: automated unit/HTTP integration/child-process tests (24/24 pass), `npm run lint`, `npm run build`, the offline Arabic/RTL bundle check, and a real `npm run dev` HTTP smoke check on port 3000 all passed (exit 0, outputs below). This project is plain JavaScript and has no separate `typecheck` script in `package.json` (`npm run lint` runs `node --check` on all 7 server files). Client React pages are verified via production build, offline bundle assertions, and SPA HTTP fallback/smoke checks only: **the manual browser checklist in the Test Plan was NOT executed by the assistant** (no browser was driven, and no DOM/browser test dependency was added per plan). Those browser steps are listed under Manual Browser Checklist below for the TA/user.

## Evidence

### Environment and commit history
- Date of verification: 2026-12-29 (Node v26.15.1, platform linux)
- Baseline commit (Story 01): `6ce6252` (`first commit`)

Step commits from baseline to end of Step 7 (`git log --oneline 6ce6252..HEAD`):
```text
7cc0339 test(story-02): cover restart persistence concurrent sessions and cookie matrix
6b0f758 test(story-02): complete scaffold contract and Arabic error handler coverage
0b077e7 feat(story-02): add Arabic RTL login and TA shell client pages
de2b0bd feat(story-02): wire TA auth routes guard Arabic errors and env loading
dc12f2a feat(story-02): add password verifier session store and TA guard middleware
34d4789 feat(story-02): add TA password config and session table migration
9e1c6a2 feat(story-02): add TA password env template and ignore exception
```

### Full diff, dependency, and secret review
- Every changed source/test/config file maps to a row in the Files table above. `package.json` changes only the `lint` script (adding the 3 new server files); `git diff 6ce6252 -- package-lock.json` is empty (zero dependency changes).
- `plans/02-ta-auth.md` (this file, untracked until the Step 8 final commit) and `plan.md` carry the approval edits (`D-10`–`D-12`, Story 02 status) plus Step 8 Evidence/`Done` updates and are committed together in the final Step 8 commit.
- Small implementation notes within plan scope (no extra features):
  - `parseCookies` returns an `Object.create(null)` map so keys like `__proto__` or `toString` cannot collide with object prototype properties (still a plain object dictionary for property lookup).
  - `TaDashboardPage` treats both network failure and non-2xx logout responses as logout failure (shows an Arabic `role="alert"` error instead of redirecting while the server session may still be active).
  - Step 6 `app.js`/`loadConfig`/migration test updates were applied alongside Steps 2 and 4 so each per-step commit's test suite passed; Step 6 added the explicit two-argument fail-closed check, extra JSON `content-type` assertions, and `500`/`expose:false`/exposed-`err.message` error-handler branch tests.
  - Local gitignored `.env` (mode `0600`) holds the real `TA_PASSWORD` and is never committed or printed.

Pre-final-commit diff stat against baseline `6ce6252` (`git diff 6ce6252 --stat`):
```text
 .env.example                               |   3 +
 .gitignore                                 |   1 +
 package.json                               |   2 +-
 plan.md                                    |   5 +-
 src/client/src/App.jsx                     |  77 ++-
 src/client/src/components/HealthStatus.jsx |  44 ++
 src/client/src/pages/HomePage.jsx          |  33 ++
 src/client/src/pages/TaDashboardPage.jsx   | 111 ++++
 src/client/src/pages/TaLoginPage.jsx       | 119 +++++
 src/client/src/styles.css                  |  93 ++++
 src/server/app.js                          |  26 +-
 src/server/config.js                       |   7 +-
 src/server/db/index.js                     |  36 ++
 src/server/index.js                        |   9 +-
 src/server/middleware/auth.js              |  52 ++
 src/server/routes/auth.js                  |  65 +++
 src/server/services/auth.js                |  93 ++++
 tests/auth.test.js                         | 806 +++++++++++++++++++++++++++++
 tests/scaffold.test.js                     | 215 +++++++-
 19 files changed, 1737 insertions(+), 60 deletions(-)
```

Pre-final-commit working tree including ignored paths (`git status --short --ignored`; `!!` = ignored, not staged or tracked):
```text
 M plan.md
?? plans/02-ta-auth.md
!! .env
!! data/
!! dist/
!! node_modules/
```

Secret scan (script read `TA_PASSWORD` from `.env` via `process.loadEnvFile('.env')` and scanned every tracked file plus `plan.md` and `plans/02-ta-auth.md`; also asserted `.env`, `data/*`, `dist/*` are not in `git ls-files`):
```text
Secret scan passed: 28 files scanned, 0 occurrences of real TA_PASSWORD; .env/data/dist not tracked.
```

### 1. `npm run lint` (all 7 server .js files pass `node --check`)
```text
command: npm run lint
exit code: 0

> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/auth.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/app.js && node --check src/server/index.js
```

### 2. `npm run build` (Vite production build)
```text
command: npm run build
exit code: 0

> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
transforming...
✓ 20 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:  0.31 kB
dist/assets/index-iiaYSgUd.css    1.84 kB │ gzip:  0.77 kB
dist/assets/index-CZchHeyu.js   223.96 kB │ gzip: 70.13 kB

✓ built in 70ms
```

### 3. `npm test` (`node --test`, 24 tests pass, 0 skipped/todo)
```text
command: npm test
exit code: 0

> local-academic-assessment@0.1.0 test
> node --test

✔ session constants and cookie options match plain-HTTP LAN requirements (0.729333ms)
✔ createPasswordVerifier verifies exact password only and handles invalid candidates (275.888987ms)
✔ session store hashes tokens in SQLite, enforces format/expiry, and prunes lazily (2.042452ms)
✔ parseCookies handles encoding, extra equals signs, bad escapes, and prototype keys (0.146638ms)
✔ createRequireTaAuth guards all HTTP methods, attaches session, and forwards DB errors (33.00447ms)
✔ full app login, guarded session, and logout set/clear cookies and revoke server-side (32.415115ms)
✔ full app rejects bad credentials, guards /api/ta namespace, and returns Arabic errors (203.869133ms)
✔ full app rejects forged, wrong-name, malformed, and revoked cookies with 401 Arabic JSON (33.489503ms)
✔ session survives full DB close/reopen and createApp restart with freshly salted verifier (88.038693ms)
✔ two concurrent cookies are independent across logout and expiry; expired logout still clears (48.007023ms)
✔ src/server/index.js fails fast without TA_PASSWORD or .env (69.752935ms)
✔ src/server/index.js loads .env from cwd, authenticates with it, and shuts down cleanly (173.116784ms)
✔ loadConfig returns defaults and rejects invalid env values (0.920707ms)
✔ initDb enables WAL, foreign_keys, busy_timeout, schema_migrations, and is idempotent (1.672062ms)
✔ initDb upgrades an existing Story 01 database without losing rows and stays idempotent (0.929972ms)
✔ initDb throws clearly when DB_PATH points to an existing directory (0.18835ms)
✔ app serves health JSON, static assets, SPA HTML, and 404/400 JSON errors (40.285233ms)
✔ createApp fails closed when passwordVerifier is missing or invalid (0.778258ms)
✔ app returns 503 JSON on DB error and 404 JSON when client build is missing (5.81516ms)
▶ app error handler returns Arabic JSON for 500, hidden non-5xx, and exposed non-5xx errors
  ✔ generic error without status returns 500 Arabic JSON and logs without password (2.664109ms)
  ✔ non-5xx with expose === false returns generic Arabic message (2.00169ms)
  ✔ non-5xx without expose === false surfaces err.message (1.676659ms)
✔ app error handler returns Arabic JSON for 500, hidden non-5xx, and exposed non-5xx errors (7.496152ms)
✔ client HTML shell declares Arabic language and RTL direction (0.127354ms)
ℹ tests 24
ℹ suites 0
ℹ pass 24
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1068.920273
```

### 4. Offline Arabic/RTL bundle check
Script: `node /tmp/opencode/story02-step5-bundle-check.mjs` (kept outside the repo to avoid unrequested repo files). It asserts that `dist/index.html` contains `lang="ar"` and `dir="rtl"`, that built JS contains 12 Arabic UI strings (title, subtitle, health loading/ok messages, `دخول المدرس`, `كلمة المرور`, `يرجى إدخال كلمة المرور.`, login failure/network fallbacks, `تم تسجيل الدخول بنجاح`, `تسجيل الخروج`, logout failure message), that every URL literal in the JS bundle is in Story 01's allowlisted React error-doc (`https://react.dev/errors/`) or W3C namespace (`http://www.w3.org/`) prefixes, and that no Google Fonts or CDN URL strings exist.

Real output:
```text
command: node /tmp/opencode/story02-step5-bundle-check.mjs
exit code: 0
Bundle check passed:
  dist/index.html has lang="ar" and dir="rtl"
  All 12 Arabic UI strings present in index-CZchHeyu.js
  URL literals in JS (allowlisted namespaces only): ["https://react.dev/errors/","http://www.w3.org/2000/svg","http://www.w3.org/1998/Math/MathML","http://www.w3.org/1999/xlink","http://www.w3.org/XML/1998/namespace"]
```

### 5. Live server HTTP smoke check (`npm run dev` on port 3000, secrets redacted)
Method: script `node /tmp/opencode/story02-smoke.mjs` (outside repo) loaded `TA_PASSWORD` from project `.env` via `process.loadEnvFile('.env')`, spawned `npm run dev` with `TA_PASSWORD` **deleted from the child environment** so the server itself had to load `.env` from disk, polled `/api/health` on `http://127.0.0.1:3000` until ready, ran real HTTP requests (asserting status codes, JSON bodies, cookie flags, and HTML attributes), verified the real password never appeared in server stdout/stderr, then sent `SIGTERM` to the dev process group and verified ports 3000 and 5173 were closed afterward. Password is omitted and raw session token values are redacted as `ta_session=<redacted>`; the script asserts no unredacted secret is ever emitted.

Real output (redacted):
```text
command: node /tmp/opencode/story02-smoke.mjs
exit code: 0
Started `npm run dev` with TA_PASSWORD removed from parent env (server loaded .env itself); port 3000 ready.
1. GET /api/health -> 200 {"status":"ok","db":"ok"}
2. GET /api/ta/session (no cookie) -> 401 {"error":"غير مصرّح بالوصول. يرجى تسجيل الدخول."}
3. POST /api/ta/login (wrong password) -> 401 {"error":"كلمة المرور غير صحيحة."} (Set-Cookie: none)
4. POST /api/ta/login (password read from .env, omitted) -> 200 {"authenticated":true}
   Set-Cookie: ta_session=<redacted>; Max-Age=43200; Path=/; Expires=Wed, 30 Dec 2026 08:38:08 GMT; HttpOnly; SameSite=Lax
5. GET /api/ta/session (Cookie: ta_session=<redacted>) -> 200 {"authenticated":true}
6. POST /api/ta/logout (Cookie: ta_session=<redacted>, no body) -> 200 {"authenticated":false}
   Set-Cookie: ta_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax
7. GET /api/ta/session (replayed old cookie) -> 401 {"error":"غير مصرّح بالوصول. يرجى تسجيل الدخول."}
8. GET /          -> 200 (text/html, lang="ar" dir="rtl" HTML)
8. GET /ta/login  -> 200 (text/html, lang="ar" dir="rtl" HTML)
8. GET /ta        -> 200 (text/html, lang="ar" dir="rtl" HTML)
Server stdout/stderr checked: real TA_PASSWORD absent from server logs.
Sent SIGTERM to npm run dev process group (npm wrapper exited code=143 signal=n/a; children terminated by group signal/trap).
Post-smoke data/app.db check (read-only): schema_migrations=["001_schema_migrations","002_ta_sessions"], ta_sessions rows=0 (smoke session revoked).
All smoke assertions passed; ports 3000 and 5173 verified closed after shutdown.
```

Note: starting `npm run dev` with default config used the local gitignored `data/app.db`. Post-smoke read-only check confirmed `schema_migrations` = `["001_schema_migrations","002_ta_sessions"]` and `ta_sessions` returned to 0 rows after logout (no leftover smoke sessions). After the smoke run finished, ports 3000 and 5173 were left closed (the pre-existing dev server had been stopped by the user earlier; start again with `npm run dev` when needed).

### Manual Browser Checklist (Not run by assistant)
Status: **Not run (manual browser verification left for TA/user).** The assistant did not open or drive a browser and did not run DOM automation (no `jsdom`/`playwright` dependencies added per plan), so no browser-only behavior is claimed as verified here. What *was* verified via HTTP smoke against `npm run dev` on port 3000 is listed above (`/api/health` exact body, `401` guard/login Arabic JSON, `200` login with cookie flags, `200` guarded session, logout revocation + cookie clearing + replay `401`, and `200` `lang="ar" dir="rtl"` HTML for `/`, `/ta/login`, `/ta`).

Steps for the TA/user to verify in a real browser against `npm run dev` (Vite URL, typically `http://localhost:5173`, or built server `http://localhost:3000` after `npm run build`):
1. Open `/ta` logged out → lands on `/ta/login` with no protected content flash.
2. Submit wrong password → Arabic error `كلمة المرور غير صحيحة.` shown in `role="alert"`.
3. Submit correct password from `.env` → lands on `/ta` showing `تم تسجيل الدخول بنجاح` and health status.
4. Refresh `/ta` → stays logged in.
5. Open `/ta` in a second tab → shares session (both show authenticated shell).
6. Open `/ta/login` while logged in → redirected to `/ta`.
7. Click browser Back button → history was replaced; after logout Back does not expose authenticated content (dashboard re-checks `/api/ta/session`).
8. Click `تسجيل الخروج` → returns to `/ta/login`; retrying `/api/ta/session` directly returns `401`.
