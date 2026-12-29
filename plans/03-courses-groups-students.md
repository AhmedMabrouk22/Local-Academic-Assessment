# Story 03: Courses, Per-Course Groups, Students, and Enrollments

**Status:** Approved by user on 2026-12-29
**Covers:** M1, M3
**Session:** Planned and approved in the previous session; implementation runs in this fresh session.

## Goal
Let the TA manage courses and their groups, maintain student records (name, ID, email), and enroll/transfer each student into a group **per course**, so the same student can belong to different groups in two courses while duplicate IDs or invalid emails are rejected.

## Acceptance Criteria
- **Normal:** Given an authenticated TA, When they create two courses (`code` + English `name`) with groups (`code` + English `name`, unique per course), add a student (`studentId` digits-only, `name`, unique `email`), and enroll that student in `CS101/A` and `MATH101/B`, Then `GET /api/ta/courses`, `GET /api/ta/students`, and `GET /api/ta/courses/:courseId/enrollments` return the correct nested data and the Arabic RTL `/ta` UI displays all of it with English codes/names, Student IDs, and emails in `dir="ltr" lang="en"` blocks. Editing course/group/student fields and transferring an enrollment to another group in the same course succeed; re-enrolling in the same group is idempotent.
- **Failure:** Given unauthenticated requests, When any `/api/ta` management endpoint is called, Then `401` Arabic JSON is returned. Given invalid codes, non-digit Student IDs, invalid or duplicate emails (case-insensitive), duplicate course code, duplicate group code or name within a course, duplicate Student ID, a group from a different course, non-object JSON, or bad path IDs, When submitted, Then `400`/`404`/`409` Arabic JSON is returned with no partial writes.
- **Edge case:** Given an existing Story 02 database with a live `ta_sessions` row, When migration `003_courses_groups_students` runs twice, Then it applies atomically and idempotently with zero data loss. When a student's ID is edited, Then `ON UPDATE CASCADE` updates enrollments in every course; a duplicate target ID returns `409` with full transaction rollback. Editing an entity to its own code/email succeeds, and identical group codes/names in different courses are allowed.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `src/server/db/index.js` | Edit | Transactional idempotent `003_courses_groups_students` migration: `courses`, `groups` (with `UNIQUE(id, course_id)`), `students`, `enrollments` (composite FK `(group_id, course_id)`, `ON UPDATE CASCADE`) |
| `src/server/services/management.js` | New | Validation rules, Arabic `ManagementError` with HTTP status, and transactional queries/upserts |
| `src/server/routes/management.js` | New | 10 protected `/api/ta` endpoints per the approved contract |
| `src/server/app.js` | Edit | Mount management router after `app.use('/api/ta', requireTaAuth)` |
| `package.json` | Edit | Extend `lint` `node --check` chain to new server files (no new dependencies) |
| `tests/scaffold.test.js` | Edit | Update 4 migration-list assertions to include `003_courses_groups_students` without weakening checks |
| `tests/courses-groups-students.test.js` | New | Normal/failure/edge API + migration + cascade tests |
| `src/client/src/pages/TaDashboardPage.jsx` | Edit | 3-tab Arabic management UI + shared `apiFetch` (Arabic errors, `401` redirect) |
| `src/client/src/components/CoursesSection.jsx` | New | Nested course cards with group tables and inline edit forms |
| `src/client/src/components/StudentsSection.jsx` | New | Student list, add/inline-edit forms, per-course enrollment summary |
| `src/client/src/components/EnrollmentsSection.jsx` | New | Per-course student → group picker (enroll/transfer) |
| `src/client/src/styles.css` | Edit | Tab, table, inline-form, and `dir="ltr"` cell styles (offline fonts only) |
| `plan.md` | Edit | Add decisions `D-13` (editable ID + cascade), `D-14` (English code/name in LTR blocks); update Story 03 status |
| `plans/03-courses-groups-students.md` | New | This approved story plan |

### Approved API Contract (all under `/api/ta`, behind `requireTaAuth`)
| Method & Path | Body | Success | Main Failures |
|---|---|---|---|
| `GET /courses` | — | `200 { courses: [{ id, code, name, groups: [{ id, code, name }] }] }` | `401` |
| `POST /courses` | `{ code, name }` | `201 { course: { id, code, name } }` | `400`, `409` |
| `PUT /courses/:courseId` | `{ code, name }` | `200 { course }` | `400`, `404`, `409` |
| `POST /courses/:courseId/groups` | `{ code, name }` | `201 { group: { id, courseId, code, name } }` | `400`, `404`, `409` |
| `PUT /groups/:groupId` | `{ code, name }` | `200 { group }` | `400`, `404`, `409` |
| `GET /students` | — | `200 { students: [{ studentId, name, email, enrollments: [{ courseId, courseCode, courseName, groupId, groupCode, groupName }] }] }` | `401` |
| `POST /students` | `{ studentId, name, email }` | `201 { student: { studentId, name, email } }` | `400`, `409` |
| `PUT /students/:studentId` | `{ studentId, name, email }` | `200 { student: { studentId, name, email } }` (ID change cascades) | `400`, `404`, `409` |
| `GET /courses/:courseId/enrollments` | — | `200 { course, groups, enrollments: [{ studentId, studentName, studentEmail, groupId, groupCode, groupName }] }` | `400`, `404` |
| `PUT /courses/:courseId/enrollments` | `{ studentId, groupId }` | `200 { enrollment: { studentId, courseId, groupId } }` (insert or transfer) | `400`, `404` |

### Approved Validation & Arabic Error Contract
| Field | Rule | Failure |
|---|---|---|
| `code` (course, group) | `/^[A-Za-z0-9_-]{1,32}$/` | `400` `'رمز غير صالح.'` |
| `name` (course, group, student) | Non-blank, ≤ 120 chars `Assumption:` | `400` `'الاسم مطلوب.'` / `'الاسم طويل جدًا.'` |
| `studentId` | `/^[0-9]{1,32}$/` (Western digits, D-09) | `400` `'رقم الطالب يجب أن يتكون من أرقام فقط.'` |
| `email` | Required, `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, ≤ 254, unique case-insensitively (`COLLATE NOCASE`) | `400` `'البريد الإلكتروني مطلوب.'` / `'صيغة البريد الإلكتروني غير صحيحة.'`, `409` `'البريد الإلكتروني مسجل بالفعل.'` |
| Course `code` | Globally unique | `409` `'رمز المقرر مستخدم بالفعل.'` |
| Group `code` and `name` | Both unique within their course | `409` `'رمز المجموعة مستخدم بالفعل في هذا المقرر.'` / `'اسم المجموعة مستخدم بالفعل في هذا المقرر.'` |
| Enrollment | Student + course + group must exist, and group must belong to that course | `404` / `400` `'المجموعة لا تنتمي إلى هذا المقرر.'` |

## Steps (In Order)
1. Confirm baseline `npm run lint`, `npm run build`, `npm test` pass; snapshot edited files to `/tmp/opencode/laa-pre-story03/` for diff/rollback.
2. Add migration `003_courses_groups_students` in `src/server/db/index.js` and update `tests/scaffold.test.js` migration assertions; run `npm test` to verify upgrade on an existing DB.
3. Implement `services/management.js` + `routes/management.js`, mount in `app.js` after `requireTaAuth`, and extend `lint`.
4. Write `tests/courses-groups-students.test.js` covering all Test Plan cases; run `npm test` and fix root causes.
5. Implement the three client sections, update `TaDashboardPage.jsx` and `styles.css` (Arabic RTL, LTR English blocks, inline edits, nested course/group layout).
6. Run `npm run lint`, `npm run build`, `npm test`, and offline/Arabic bundle checks (zero external URLs; `lang="ar" dir="rtl"`).
7. Review full `git diff` against this plan, paste real output under `Evidence`, tick `Done When`, set `plan.md` Story 03 status to `Done`, and recommend a fresh session.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | Create 2 courses/2 groups each, 1 student, enroll in different groups per course; edit fields; transfer enrollment; idempotent re-enroll | `npm test` (`tests/courses-groups-students.test.js`) |
| Failure | All 10 endpoints unauthenticated → `401`; bad code/ID/email/name/body → `400`; duplicates (incl. case-insensitive email) → `409`; cross-course group → `400`; bad/missing IDs → `400`/`404`; all errors Arabic JSON | `npm test` |
| Edge | Migration upgrade from Story 02 DB with live session + idempotency; Student ID edit cascades; duplicate target ID rolls back; self-unchanged edits allowed; group uniqueness scoped per course | `npm test`, `tests/scaffold.test.js` |
| Build & Lint | Syntax-check all server files, build React bundle, verify no external CDNs | `npm run lint && npm run build` |

## Risks & Rollback
- **Risk:** Stories 04–06 tables referencing `students.student_id` must declare `ON UPDATE CASCADE`, or ID edits will fail/leave stale records → recorded in `D-13` and checked in those stories.
- **Risk:** Composite FK requires `UNIQUE(id, course_id)` on `groups`; enforced in migration `003`.
- **Rollback:** Remove new files and revert edits to the 6 existing files; back up `data/app.db*` before dropping migration `003` on any non-disposable database.

## Done When
- [x] All acceptance criteria pass with real tests
- [x] Lint / typecheck passes
- [x] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

## Evidence

### `npm run lint && npm run build && npm test` (exit 0)
```text
> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/auth.js && node --check src/server/services/management.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/routes/management.js && node --check src/server/app.js && node --check src/server/index.js


> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
transforming...
✓ 23 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:  0.32 kB
dist/assets/index-TWhkfiZK.css    4.10 kB │ gzip:  1.30 kB
dist/assets/index-CAvD4BiG.js   240.74 kB │ gzip: 72.97 kB

✓ built in 71ms

> local-academic-assessment@0.1.0 test
> node --test

✔ session constants and cookie options match plain-HTTP LAN requirements (0.772912ms)
✔ createPasswordVerifier verifies exact password only and handles invalid candidates (298.331082ms)
✔ session store hashes tokens in SQLite, enforces format/expiry, and prunes lazily (2.295632ms)
✔ parseCookies handles encoding, extra equals signs, bad escapes, and prototype keys (0.166569ms)
✔ createRequireTaAuth guards all HTTP methods, attaches session, and forwards DB errors (38.103445ms)
✔ full app login, guarded session, and logout set/clear cookies and revoke server-side (33.000553ms)
✔ full app rejects bad credentials, guards /api/ta namespace, and returns Arabic errors (202.528187ms)
✔ full app rejects forged, wrong-name, malformed, and revoked cookies with 401 Arabic JSON (34.949775ms)
✔ session survives full DB close/reopen and createApp restart with freshly salted verifier (88.394973ms)
✔ two concurrent cookies are independent across logout and expiry; expired logout still clears (48.446572ms)
✔ src/server/index.js fails fast without TA_PASSWORD or .env (70.162757ms)
✔ src/server/index.js loads .env from cwd, authenticates with it, and shuts down cleanly (170.39579ms)
✔ unauthenticated requests to all management endpoints return 401 Arabic JSON (97.502784ms)
✔ normal lifecycle: courses, groups, students, different groups per course, edits and transfer (71.090627ms)
✔ validation rejects bad fields, non-object bodies, and bad path IDs in Arabic (68.16667ms)
✔ uniqueness conflicts and cross-course group rejection produce no writes (59.595275ms)
✔ migration 003 upgrades a Story 02 database with a live session atomically and idempotently (1.432203ms)
✔ student ID edit cascades across all courses; duplicate target ID rolls back completely (53.907132ms)
✔ loadConfig returns defaults and rejects invalid env values (0.943974ms)
✔ initDb enables WAL, foreign_keys, busy_timeout, schema_migrations, and is idempotent (1.936557ms)
✔ initDb upgrades an existing Story 01 database without losing rows and stays idempotent (1.155126ms)
✔ initDb throws clearly when DB_PATH points to an existing directory (0.190668ms)
✔ app serves health JSON, static assets, SPA HTML, and 404/400 JSON errors (40.748326ms)
✔ createApp fails closed when passwordVerifier is missing or invalid (1.005959ms)
✔ app returns 503 JSON on DB error and 404 JSON when client build is missing (8.643676ms)
▶ app error handler returns Arabic JSON for 500, hidden non-5xx, and exposed non-5xx errors
  ✔ generic error without status returns 500 Arabic JSON and logs without password (2.871947ms)
  ✔ non-5xx with expose === false returns generic Arabic message (2.065294ms)
  ✔ non-5xx without expose === false surfaces err.message (1.965513ms)
✔ app error handler returns Arabic JSON for 500, hidden non-5xx, and exposed non-5xx errors (8.150585ms)
✔ client HTML shell declares Arabic language and RTL direction (0.137158ms)
ℹ tests 30
ℹ suites 0
ℹ pass 30
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1095.698012
```

### Offline / Arabic RTL bundle check (exit 0)
```text
HTML_AR_RTL: true
HTML_CSS_EXTERNAL_URLS: []
JS_EXTERNAL_URLS_ONLY_KNOWN_REACT_W3C: true
ARABIC_UI_LABELS: true
LTR_ISOLATION_CSS: true
DIR_LTR_LANG_EN_IN_COMPONENTS: true
```

### Live server startup on a copy of the local Story 02 database (temp DB, synthetic password, exit 0)
```text
STARTUP: {"status":"ok","db":"ok"}
LOGIN: 200 COOKIE_SET: true
GET_COURSES: 200 {"courses":[]}
GET_STUDENTS: 200 {"students":[]}
SPA_TA: 200 AR_RTL: true
MIGRATIONS: [
  '001_schema_migrations',
  '002_ta_sessions',
  '003_courses_groups_students'
]
SHUTDOWN_CODE: 0 STDERR: ""
```

### Diff review
`git status --short` shows only the 6 edited files in this plan plus 7 new files (`plans/03-courses-groups-students.md`, 2 server modules, 3 client components, 1 test file). `package.json` changed only the `lint` script; no dependencies were added, no secrets or real student data appear in tracked files.
