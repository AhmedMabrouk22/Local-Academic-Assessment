# Story 08: LAN Verification, Synthetic Seed, and Hosting Docs

**Status:** Approved by user on 2026-12-30
**Covers:** M8, G1-G3
**Session:** Start a fresh session for this story.

## Goal
Give the TA a safe synthetic-data seed, an automated 30-client LAN-readiness concurrency check, and a Linux hosting guide so the app can be trusted before a real lab session.

## Acceptance Criteria
- **Normal (seed):** Given a clean local environment, when the TA runs the synthetic seed command against the configured DB path, then the DB is reset/recreated with dummy course/group/student/enrollment/quiz data only (no real records), and the command prints a clear summary.
- **Normal (concurrency):** Given 30 synthetic enrolled students and open attendance/quiz sessions (`requireClientIp: false`, unique device cookie per client), when 30 attendance check-ins and 30 quiz join+submit flows run concurrently, then all requests succeed with zero errors/timeouts and persisted results (30 check-ins, 30 quiz attempt results with numeric scores).
- **Normal (LAN/docs):** Given the app starts on the configured host/port, when startup completes, then it prints reachable LAN/localhost URL(s); and `README.md` documents Linux setup, env/password, build/start, LAN URL, firewall steps, seed/test commands, and the no-real-data rule.
- **Failure/edge:** Given a bad/missing DB path target context or an existing custom target, when seed runs, then it only touches the target DB sidecar files (`.db`, `-wal`, `-shm`, `-journal`) and fails clearly on invalid paths; concurrency test remains local-only and deterministic (no external network, temp DB).

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `scripts/seed-synthetic.js` | New | Reset+seed synthetic course/group/student/enrollment/quiz data (zero real data). |
| `tests/concurrency.test.js` | New | Automated 30-client concurrent attendance + quiz join/submit verification. |
| `README.md` | New | Linux hosting/LAN/firewall/synthetic-data guide. |
| `package.json` | Edit | Add `seed` script; include new script in `lint` checks. |
| `plan.md` | Edit | Set Story 08 status to Done after evidence. |
| `plans/08-lan-verification-docs.md` | New | This approved story plan and evidence. |

## Steps (In Order)
1. **Baseline (no behavior change):** confirm `src/server/index.js` already prints LAN URLs (`getLanUrls`) and keep it unchanged (verify-only acceptance). Note ordering deviation: Story 08 planned before Story 07 by explicit user request.
2. **Seed script:** create `scripts/seed-synthetic.js` (ESM). Load `.env` via `process.loadEnvFile('.env')` when present. Resolve DB path from `DB_PATH` (default `data/app.db`); reject `:memory:`. For reset, delete only `<dbPath>`, `<dbPath>-wal`, `<dbPath>-shm`, `<dbPath>-journal` when present. Initialize schema via `initDb(dbPath)`, insert synthetic fixtures in a transaction, close DB, print summary.
3. **Synthetic fixtures (zero real data):** 1 course (`CS101` / `Intro to Programming`), 2 groups (`A`, `B`), 30 students (`20240001`-`20240030`, names `طالب 01`-`طالب 30`, emails `student01@example.test`...), enroll all 30 in group A, 1 quiz (`Lab Quiz`, 10 min) with 4 questions (2 MCQ, 2 true/false) and valid options. No open sessions, no TA password, no real personal data.
4. **npm scripts/lint:** add `"seed": "node scripts/seed-synthetic.js"` to `package.json`; extend `lint` to include `node --check scripts/seed-synthetic.js` (keep existing style; no new deps).
5. **Concurrency test:** add `tests/concurrency.test.js` using Node test runner + existing temp-server pattern. Setup: TA login, create course/group/30 students/enrollments/quiz via API, create open attendance session and open quiz session with `requireClientIp:false`.
6. **Concurrency assertions:** run 30 concurrent attendance check-ins (`Promise.all`) with unique device cookies; assert all 201 and 30 persisted rows. Run 30 concurrent quiz joins; assert all 201 and capture attempt IDs/cookies/questions; run 30 concurrent submits; assert all 200 with numeric `scoreEarned`/`scoreTotal` only, zero failures/timeouts, and 30 persisted attempts with scores.
7. **README:** write `README.md` with Linux prerequisites, `.env`/`TA_PASSWORD` setup, install/build/start commands, LAN URL/startup note, firewall examples (`ufw` and `firewalld`), synthetic seed usage, test commands, and explicit “no real student data / no secrets in git” + trusted-LAN/no-TLS note.
8. **Verify & evidence:** run `npm run lint`, `npm test`, `npm run build`; run a safe local seed smoke (`DB_PATH` temp path or default flow as appropriate) and capture real output; confirm startup prints LAN URL. Update this plan Evidence and set Story 08 `Done` in `plan.md`.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Seed normal | `scripts/seed-synthetic.js` resets target DB and inserts only synthetic fixtures; summary shows expected counts; rerun resets cleanly. | `node --check scripts/seed-synthetic.js` and `DB_PATH=/tmp/opencode/laa-seed-test.db node scripts/seed-synthetic.js` (real output captured) |
| Seed failure/edge | Invalid/unusable target path fails clearly; only DB sidecar files are removed for reset target. | `node --test tests/concurrency.test.js` (indirect) / manual bad-path invocation captured in evidence |
| Concurrency normal | 30 concurrent attendance check-ins all succeed; 30 concurrent quiz joins+submits all succeed with numeric score only; DB counts match. | `node --test tests/concurrency.test.js` |
| LAN URL | Startup prints localhost/LAN URL(s) (existing behavior). | `node src/server/index.js` smoke/startup log capture (or existing code inspection + test run) |
| Regression | Existing tests still pass; lint/build pass. | `npm run lint && npm test && npm run build` |

## Risks & Rollback
- **SQLite contention under 30 concurrent writes:** mitigated by existing WAL + `busy_timeout=5000` and short transactions; concurrency test will expose failures. Rollback by fixing transaction scope; no schema change.
- **Seed deletes wrong files:** mitigate by deleting only explicit DB sidecar suffixes for the resolved DB path (never directories/globs). Rollback: remove script.
- **Flaky concurrency test:** keep all local, deterministic payloads, unique device cookies, `requireClientIp:false`, and explicit assertions. Rollback: adjust test only (no production weakening).
- **Doc drift:** README commands must match actual package scripts.

## Done When
- [ ] All acceptance criteria pass with real tests
- [ ] Lint / typecheck passes
- [ ] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

## Evidence

`npm run lint` (exit 0, output abbreviated to command line):
```text
> node --check src/server/config.js && ... && node --check src/server/index.js && node --check scripts/seed-synthetic.js
```

`npm test` (full suite including new concurrency test):
```text
✔ 30 concurrent attendance check-ins and 30 concurrent quiz join+submits succeed without errors (357.897702ms)
ℹ tests 58
ℹ suites 0
ℹ pass 58
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1204.753053
```

`npm run build`:
```text
vite v8.4.6 building client environment for production...
✓ 29 modules transformed.
dist/index.html                   0.45 kB │ gzip:  0.31 kB
dist/assets/index-DuDPGEuf.css    7.28 kB │ gzip:  1.90 kB
dist/assets/index-CcQxDbiu.js   284.04 kB │ gzip: 80.18 kB
✓ built in 87ms
```

Seed normal + rerun reset (`DB_PATH=/tmp/opencode/laa-seed-test.db npm run seed`):
```text
Synthetic seed complete (dummy data only; no real student records).
SQLite database: /tmp/opencode/laa-seed-test.db
  1 course (CS101), 2 groups (A, B), 30 students, 30 enrollments
  1 quiz (Lab Quiz, 10 min) with 4 questions (2 MCQ, 2 true/false)
  No open attendance or quiz sessions were created.
```
Table counts verified on seeded DB: `courses 1`, `groups 2`, `students 30`, `enrollments 30`, `quizzes 1`, `quiz_questions 4`, `quiz_options 6`, `attendance_sessions 0`, `quiz_sessions 0`.

Seed failure (`DB_PATH=:memory: npm run seed`):
```text
Synthetic seed failed: Synthetic seed requires a file DB_PATH (not ":memory:").
exit=1
```

Startup LAN URL smoke (`TA_PASSWORD=startup-check-password DB_PATH=/tmp/opencode/laa-startup-test.db PORT=3456 npm start`):
```text
Server listening on 0.0.0.0:3456
SQLite database: /tmp/opencode/laa-startup-test.db
  -> http://localhost:3456
  -> http://192.168.1.8:3456

Received SIGTERM, shutting down...
```
