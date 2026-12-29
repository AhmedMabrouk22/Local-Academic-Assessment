# Project Plan & Roadmap

**Status:** Approved by user on 2026-12-29

> This file holds the **big picture** only. Detailed files, steps, and test cases live inside `plans/XX-name.md` and are written one story at a time.

## 1. High-Level Architecture
A single Node.js web server runs on the TA's Linux laptop and binds to the local network (LAN). It serves the locally built React single-page app (with zero external CDNs) and exposes a REST API backed by a local SQLite database file. The TA signs in with a single password to manage courses, per-course groups, students, enrollments, attendance sessions, quizzes, and CSV import/export. Students on ~30 lab PCs open the app in a browser, enter a session or quiz code plus their Student ID, and submit attendance or complete randomized, timed quizzes. The server enforces enrollment, optional cross-group rules, one submission per student and per device, server-side deadlines with auto-submit, and server-side grading that returns only the numeric score.

## 2. Folder Structure
```text
src/
  server/
    index              # Server entry point and LAN startup
    app                # Web server setup, middleware, routes, static UI serving
    db/                # SQLite connection, schema migrations, data access
    middleware/        # TA auth guard, device tracking, error handling
    routes/            # API endpoints (health, auth, courses, students, attendance, quizzes, csv)
    services/          # Core logic (randomization, grading, timer expiry, CSV import/export)
  client/
    src/
      pages/           # Student join/attendance/quiz views and TA management views
      components/      # Shared UI pieces (timer, forms, tables, CSV upload)
scripts/
  seed-synthetic       # Generates dummy data for local testing (no real student records)
tests/                 # Automated unit, API, and 30-client concurrency tests
data/                  # Runtime SQLite database file (gitignored)
dist/                  # Built React static assets (gitignored)
plans/                 # One-story-at-a-time implementation plans
```

## 3. Key Decisions
Add an entry only when there was a real alternative. Never delete old decisions; supersede them.

| ID | Decision | Why | What We Gave Up |
|---|---|---|---|
| D-01 | SQLite (via Node.js built-in module) over PostgreSQL or plain JSON files | Zero extra DB server on the TA's laptop, native support in the installed Node.js `v26.15.1` (no native build step), and relational integrity/transactions for ~30 lab PCs | Multi-server horizontal write scaling and full Postgres feature set |
| D-02 | React + Vite static build served by the Node.js server over Next.js/SSR | Matches user preference for React; single process serves both API and offline static UI over LAN with no external CDNs | SSR and full-stack meta-framework conventions |
| D-03 | Express over raw Node HTTP | Simple, familiar routing, middleware, and static/file handling with minimal boilerplate | Zero-dependency HTTP layer |
| D-04 | Built-in Node password hashing + SQLite-backed TA session cookie over JWT/Passport | Minimal dependencies, simple single-TA login, and instant server-side logout/revocation | Multi-TA accounts and external SSO (out of scope) |
| D-05 | Hybrid device lock (persistent browser cookie + optional client IP check per session) | Cookie separates lab PCs behind shared NAT; optional IP check deters cookie clearing/incognito when lab PCs have distinct LAN IPs | Hardware fingerprinting (unreliable in browsers) |
| D-06 | Server-authoritative quiz timer with answer autosave and automatic expiry grading | Prevents client clock tampering and ensures in-progress selections are graded even on disconnect or tab close | Simpler client-only submission flow |
| D-07 | Never send answer keys to the student browser; return only numeric score | Prevents inspecting network responses to cheat and enforces the numeric-score-only requirement | Offline client-side grading |
| D-08 | Atomic CSV import validation and formula-safe CSV export | Prevents half-imported rosters/questions on bad rows and protects TA spreadsheets from dangerous cell prefixes | Permissive partial imports |
| D-09 | Direct Arabic RTL UI strings + isolated English LTR blocks (`dir="ltr" lang="en"`) for quiz questions/options, identifiers, timers, and scores (no i18n library) | Matches single-language Arabic UI requirement with English assessment content, zero extra dependencies, and clean BiDi layout; Western digits (`0-9`), English CSV headers with UTF-8 BOM on export, and Arabic user-facing API errors (from Story 02) | Runtime language switcher (not requested) |
| D-10 | Password-only TA login with `TA_PASSWORD` from environment/gitignored `.env` (minimum 8 chars, fail-fast startup) and an in-memory salted `scrypt` verifier over DB-stored credentials or default fallback passwords | Zero secrets in git, no first-run setup screens, built-in Node crypto | Changing the password requires editing `.env` and restarting; no in-app password change UI |
| D-11 | Guard all TA management APIs under `/api/ta/*` via one `requireTaAuth` mount point between public auth routes and protected routers (student APIs outside `/api/ta`), plus zero-dependency `history.pushState` routing over `react-router-dom` | Future TA routes are protected by construction, student endpoints cannot be blocked accidentally, no extra dependency | Nested route matching/loader conventions of a router library |
| D-12 | Defer login brute-force rate limiting in Story 02 (rely on `scrypt` work factor, 8-character minimum password, and uniform Arabic `401` errors) over per-IP throttling now | User decision (A5) to avoid NAT/Vite-proxy IP ambiguity and lockout complexity during auth bring-up | Online password guessing is not throttled per IP unless added later |
| D-13 | Editable Student ID with child-side `ON UPDATE CASCADE` on `enrollments` (and required in Stories 04–06) over immutable IDs | M3 explicitly includes editing Student ID; cascading foreign keys keep enrollment and future attendance/quiz history attached to the same student | Stories 04–06 must also use `ON UPDATE CASCADE` on `student_id`, and a TA editing an ID must correct any external paper records |
| D-14 | English `code` + English `name` for courses and groups (rendered in `dir="ltr" lang="en"` blocks) over Arabic labels | User decision for code + English name on both entities; keeps assessment/course identifiers uniform for CSV workflows in Story 07 and consistent with D-09 LTR isolation | TA must enter course/group names in English inside an otherwise Arabic RTL UI |
| D-15 | System-generated attendance session codes (short unambiguous alphanumeric) + explicit reopen action over TA-entered codes and close-only lifecycle | User decision: avoids announcing/typing collisions and keeps codes easy to display; reopen supports accidental close while preserving existing check-ins and lock rules | TA cannot choose a memorable custom code; reopen must remain blocked only by normal session/code rules |
| D-16 | CSV import via JSON `{csv}` body (no multipart dep) + validate-all/return-all row errors (cap 200) + replace-all question import over multipart parser and fail-fast/append modes | Avoids new dependency, keeps browser upload simple (`File.text()`), gives TA a full fix list in one pass, and makes question re-import deterministic | Larger request bodies than multipart (acceptable for lab CSVs); no partial import; replace deletes existing questions before reinsert in one transaction |
| D-17 | Full English LTR UI (`<html lang="en" dir="ltr">`) and English user-facing API errors, superseding D-09 and the Arabic-UI parts of D-12/D-14 and brief M9 (originals kept for history); student-first Home hub without TA login link; exam-style one-question-at-a-time quiz with left question navigator and submit confirmation modal | User decision on 2026-12-30 to standardize UI and messages in English LTR, present students a clean default home hub, and use an exam-style quiz layout | Arabic RTL UI and Arabic server error text from Stories 01–08; students cannot click a TA login button on Home (TA uses `/ta/login` URL directly); existing Arabic error and `lang="ar"` test assertions must be rewritten to equivalent English assertions |

## 4. Risks
| Risk | Likelihood | Mitigation / Early Check |
|---|---|---|
| Lab PCs share a NAT/proxy IP, causing false device-lock rejections | Medium | Make IP matching configurable per session (default cookie + IP, switchable to cookie-only); check during lab dry run |
| Student clears cookies or uses incognito to bypass device lock | Medium | Combine persistent device cookie with optional client IP check plus unique student-per-session rule |
| ~30 simultaneous submissions trigger SQLite write contention | Low | Use WAL mode, short transactions, and busy retries; verify with automated 30-client concurrency test in Story 08 |
| Linux laptop firewall blocks incoming LAN traffic | Medium | Bind to the LAN interface, print the host LAN URL on startup, and document firewall setup steps |
| Committing real student personal data or TA credentials | Low | Ignore local DB, env, and uploaded CSV files in git; use synthetic seed data only in code and tests |
| Student PC clock drifts from host laptop clock | Medium | Server tracks deadlines and sends remaining time; server enforces expiry on every save/submit |

## 5. Story / Feature Roadmap (Build Order)
Order by value and risk — minimal foundation and auth guard first so core routes are protected from day one, then the riskiest core domain slices (multi-group data model, device-locked attendance, live randomized/timed quizzes), followed by CSV workflows and the 30-client LAN verification. Build **one story per chat session**.

| # | Story | Covers | Acceptance Criteria (short) | Plan File | Status |
|---|---|---|---|---|---|
| 01 | As a TA, I want the Node.js + React + SQLite app to start cleanly on my Linux laptop and serve over the LAN, so that lab PCs can reach it with zero internet. | M8 | Starts with one command on the LAN interface, initializes the SQLite database, exposes a health check, and serves the built React shell locally; fails clearly on bad DB/config | `plans/01-scaffold-lan-server.md` | Done |
| 02 | As the TA, I want to sign in with a single password-protected account, so that students cannot access management views. | M2 | Valid credentials start a TA session and unlock TA views; logout ends the session; invalid password and unauthenticated TA requests are rejected | `plans/02-ta-auth.md` | Done |
| 03 | As a TA, I want to manage courses, per-course groups, student records (name, ID, email), and enrollments, so that a student's group can differ per course. | M1, M3 | Add/edit courses, groups, and students; assign the same student to different groups across two courses; duplicate student ID or invalid email is rejected clearly | `plans/03-courses-groups-students.md` | Done |
| 04 | As a TA, I want to open and close code-based attendance sessions with optional cross-group attendance and one-per-student/device limits, so that I can track accurate lab attendance. | M4 | Student checks in with code + Student ID; enrolled students succeed once; cross-group check-ins succeed only when enabled (and are flagged); duplicate student/device, closed session, or bad code is rejected; TA sees live list | `plans/04-attendance-sessions.md` | Done |
| 05 | As a TA, I want to create and edit quizzes with MCQ and true/false questions and a countdown duration, so that quizzes are ready before lab starts. | M5, M9 | Create, edit, and delete quizzes, English LTR MCQ questions (2+ options, 1 correct), and true/false questions (`True` / `False`) with points and duration inside the Arabic RTL UI; invalid questions are rejected | `plans/05-quiz-authoring.md` | Done |
| 06 | As a student, I want to join a live quiz by code with randomized questions/options, autosave, a countdown timer, auto-submit, and instant numeric score only, so that I get fair immediate feedback. | M5, M6, M9 | One attempt per student and device; per-attempt randomized English LTR question and MCQ option order with no answer keys exposed inside the Arabic RTL UI; autosave survives refresh; server grades on submit or expiry; UI shows numeric score only (`0-9`, LTR); repeat attempts and late edits are rejected | `plans/06-live-quiz-runtime.md` | Done |
| 07 | As a TA, I want to import rosters and quiz questions via CSV and export attendance sheets and quiz grades via CSV, so that setup and grading are fast. | M7 | Atomic CSV import for rosters/enrollments and quiz questions with row-level error reporting (no partial writes on invalid files); safe CSV export for attendance (with cross-group flag) and quiz grades | `plans/07-csv-import-export.md` | Done |
| 08 | As a TA, I want a 30-client concurrency test, synthetic seed data, LAN URL startup printout, and Linux hosting guide, so that I can trust the app before a real lab session. | M8, G1–G3 | Synthetic seed uses zero real data; automated test simulates ~30 concurrent attendance and quiz submissions with zero errors or timeouts; startup prints LAN URL; README documents Linux hosting and firewall steps | `plans/08-lan-verification-docs.md` | Done |
| 09 | As a student, I want an English LTR interface, a student-focused home page without TA login clutter, and an exam-style one-question-at-a-time quiz with a question navigator, so that taking attendance and quizzes is clear and focused; and as the TA, I want the full UI and API messages in English. | M9 (revised), M5, M6 (presentation) | `<html lang="en" dir="ltr">` and English UI + API errors across client/server; Home at `/` has Attendance & Quiz cards only (no login link, no HealthStatus); `/ta/login` still works directly; quiz shows one question at a time with clickable numbered navigator (Current/Answered/Unanswered), manual Prev/Next (no auto-advance), low-time timer warning at `<= 60s`, and submit confirmation modal with unanswered jump links; numeric score only and server timer/autosave unchanged | `plans/09-english-ui-exam-quiz.md` | Done |

Status values: `Todo` | `Planning` | `Approved` | `Done`
