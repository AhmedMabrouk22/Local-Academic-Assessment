# Story 04: Attendance Sessions, Device-Locked Check-in, and Live List

**Status:** Approved by user on 2026-12-29
**Covers:** M4
**Session:** Plan approved in this session; implement in a fresh session (one story per chat session).

## Goal
Let the TA open, close, and reopen code-based attendance sessions for a course/group with optional cross-group attendance and a per-session client-IP lock toggle, while students check in once per student and once per device and the TA sees a live attendance list.

## Acceptance Criteria
- **Normal:** Given an authenticated TA with a course/group and enrolled students, When they create an attendance session (system auto-generates code, `allow_cross_group`/`require_client_ip` selected), Then `POST /api/ta/attendance-sessions` returns the session with its generated code and `/ta` shows it. When an enrolled student submits the code + Student ID on `/attendance`, Then check-in succeeds once, stores assigned group, and the TA session detail/live list shows the record.
- **Cross-group / device rules:** Given a student enrolled in a different group of the same course, When they check in, Then it succeeds only if `allow_cross_group=true` and the record is flagged as cross-group; if disabled it is rejected. When the same student checks in again, or a different student uses the same device token for the same session, or (when `require_client_ip=true`) the same client IP is reused by a different device in the same session, Then the request is rejected with a clear Arabic 4xx error and no duplicate row is written.
- **Failure / edge:** Given bad/closed-session code, missing/invalid body, unknown student, student not enrolled in the course, unauthenticated TA request, or bad session ID, When called, Then the API returns Arabic JSON 400/401/404/409 as appropriate with no partial writes. Given a closed session, When TA reopens it, Then it becomes open again and existing check-ins remain. Given migration upgrade from a Story 03 DB and a later student ID edit, Then `004_attendance_sessions` applies atomically/idempotently and attendance check-ins cascade on `student_id` update (D-13).

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `src/server/db/index.js` | Edit | Add transactional idempotent migration `004_attendance_sessions` (`attendance_sessions`, `attendance_checkins`, constraints/indexes) |
| `src/server/services/attendance.js` | New | Validation, Arabic errors, code generation, TA session operations, student check-in transaction/device-lock logic |
| `src/server/routes/attendance.js` | New | Protected TA attendance endpoints under `/api/ta` |
| `src/server/routes/attendance-public.js` | New | Public student check-in endpoint outside `/api/ta` |
| `src/server/app.js` | Edit | Mount public attendance router outside `/api/ta`; mount TA attendance router after `requireTaAuth` |
| `package.json` | Edit | Add new server files to `node --check` lint chain (no new dependencies) |
| `tests/scaffold.test.js` | Edit | Update migration-list assertions to include `004_attendance_sessions` |
| `tests/attendance.test.js` | New | Normal/failure/edge API + migration + cascade + device/IP rule tests |
| `src/client/src/pages/AttendancePage.jsx` | New | Public student check-in page (`/attendance`) |
| `src/client/src/components/AttendanceSection.jsx` | New | TA attendance management + live check-in list UI |
| `src/client/src/pages/TaDashboardPage.jsx` | Edit | Add “الحضور” tab |
| `src/client/src/App.jsx` | Edit | Add `/attendance` route |
| `src/client/src/pages/HomePage.jsx` | Edit | Add “تسجيل الحضور” link to `/attendance` |
| `src/client/src/styles.css` | Edit | Styles for attendance forms/tables/status badges; keep RTL UI + LTR blocks |
| `plan.md` | Edit | Add D-15 (auto-gen code + reopen) and set Story 04 status |

## Steps (In Order)
1. **Migration + schema (DB only)**
   - Add `004_attendance_sessions` in `src/server/db/index.js`.
   - `attendance_sessions`: `id`, `course_id` FK, `group_id` FK, `code` TEXT, `allow_cross_group` INTEGER (0/1), `require_client_ip` INTEGER (0/1), `status` TEXT (`open`/`closed`), `created_at` TEXT, `closed_at` TEXT nullable; CHECKs for booleans/status; FK/group-course integrity.
   - `attendance_checkins`: `id`, `session_id` FK, `student_id` TEXT FK `REFERENCES students(student_id) ON UPDATE CASCADE ON DELETE RESTRICT`, `assigned_group_id` FK, `is_cross_group` INTEGER (0/1), `device_token_hash` TEXT, `client_ip` TEXT, `checked_in_at` TEXT.
   - Constraints/indexes: `UNIQUE(session_id, student_id)`, `UNIQUE(session_id, device_token_hash)`, partial unique open code index (`WHERE status='open'`).
   - Update `tests/scaffold.test.js` migration assertions; run `npm test`.

2. **Service layer (rules)**
   - Create `src/server/services/attendance.js` with Arabic errors/validators following `management.js` style.
   - Code generator: crypto-random 6-char unambiguous uppercase `A-Z0-9` (Assumption A1), generated server-side.
   - TA ops: create session (validate course/group belong together, defaults respected), list sessions (optional course filter + check-in counts), get session detail/check-ins, close session, reopen session.
   - Check-in tx: find open session by code; validate student exists and is enrolled in session course; resolve assigned group; reject not-enrolled; handle cross-group (allow+flag only when enabled); reject duplicate student; enforce device-token uniqueness; if `require_client_ip=true` reject same-IP different-device reuse in session; insert check-in; return minimal safe payload.

3. **TA protected API**
   - Create `src/server/routes/attendance.js`; mount in `src/server/app.js` after `requireTaAuth`.
   - Endpoints:
     - `POST /api/ta/attendance-sessions` `{ courseId, groupId, allowCrossGroup, requireClientIp }` -> `201 { session }`
     - `GET /api/ta/attendance-sessions` (`?courseId=` optional) -> `200 { sessions }`
     - `GET /api/ta/attendance-sessions/:sessionId` -> `200 { session, checkins }`
     - `POST /api/ta/attendance-sessions/:sessionId/close` -> `200 { session }`
     - `POST /api/ta/attendance-sessions/:sessionId/reopen` -> `200 { session }`
   - Add new server files to `package.json` lint chain.

4. **Public student check-in API**
   - Create `src/server/routes/attendance-public.js`; mount outside `/api/ta` (e.g. `/api/attendance`).
   - `POST /api/attendance/check-in` `{ code, studentId }` -> `201 { checkin }` (or safe success payload).
   - Read/set `laa_device` cookie (random token, HttpOnly, SameSite=Lax, Path `/`, long max-age). Normalize client IP from `req.socket.remoteAddress`.
   - Return Arabic 4xx for bad code/closed/not enrolled/cross-group disabled/duplicate student/duplicate device/IP lock; no TA-only data.

5. **TA UI**
   - Add `AttendanceSection.jsx`: create form (course, host group, allow cross-group, require client IP default on), session list, close/reopen actions, selected session detail with live check-in table.
   - Poll selected session detail every ~4s while active/open view; manual refresh; stop polling on unmount/close selection.
   - Update `TaDashboardPage.jsx` with “الحضور” tab. Arabic labels/messages; codes/IDs/emails/names shown with `dir="ltr" lang="en"` where appropriate.

6. **Student UI + routing**
   - Add `AttendancePage.jsx` with code + Student ID form, loading/success/error states, explicit cross-group success message.
   - Update `App.jsx` route `/attendance`; update `HomePage.jsx` with “تسجيل الحضور” link.
   - Keep unknown-path redirect behavior safe.

7. **Tests + verification + evidence**
   - Add `tests/attendance.test.js` covering all acceptance criteria.
   - Run `npm run lint && npm run build && npm test` and offline/Arabic bundle sanity check.
   - Review diff against plan, paste real evidence, update `plan.md` status to Done.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | TA creates session (auto code returned), enrolled host-group student checks in once; TA detail lists check-in; cross-group-enabled session accepts different-group same-course student and flags record | `npm test` (`tests/attendance.test.js`) |
| Failure | All TA attendance endpoints unauthenticated -> 401 Arabic; bad/missing body, bad IDs/code, unknown session/student -> 400/404 Arabic; closed/bad code/not enrolled/cross-group disabled -> clear 4xx Arabic; duplicate student rejected; duplicate device rejected | `npm test` |
| Edge | `require_client_ip=true` rejects same-IP different-device; `require_client_ip=false` allows it (device token still unique); reopen works and existing check-ins remain; migration 004 upgrades Story 03 DB with data and is idempotent; student ID edit cascades to attendance_checkins (D-13) | `npm test`, `tests/scaffold.test.js` |
| Build & Lint | Syntax-check all server files, build React bundle, verify no external CDN URLs and Arabic/RTL shell markers remain | `npm run lint && npm run build` + bundle sanity check |

## Risks & Rollback
- **Risk:** Shared lab NAT can make IP lock reject legitimate PCs -> per-session `require_client_ip` toggle (default on, can be turned off).
- **Risk:** Concurrent check-ins may race -> DB unique constraints + transaction; convert conflicts to Arabic 409/clear 4xx.
- **Risk:** D-13 violation would break student ID edits -> FK uses `ON UPDATE CASCADE` and test proves it.
- **Risk:** Public endpoint could leak TA data -> return minimal payload only; keep outside `/api/ta`.
- **Rollback:** Revert new files/edits; back up `data/app.db*` before dropping migration 004 on any non-disposable DB.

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
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/auth.js && node --check src/server/services/management.js && node --check src/server/services/attendance.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/routes/management.js && node --check src/server/routes/attendance.js && node --check src/server/routes/attendance-public.js && node --check src/server/app.js && node --check src/server/index.js


> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
transforming...
✓ 25 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:  0.31 kB
dist/assets/index-BGauiqOn.css    5.34 kB │ gzip:  1.55 kB
dist/assets/index-CTSeF9YE.js   252.31 kB │ gzip: 74.98 kB

✓ built in 88ms

> local-academic-assessment@0.1.0 test
> node --test

...
✔ unauthenticated requests to all TA attendance endpoints return 401 Arabic JSON (87.036339ms)
✔ normal attendance flow: auto code, check-in, live list, cross-group flagged (68.213903ms)
✔ failure cases: bad code, closed, not enrolled, cross-group disabled, invalid body (59.181313ms)
✔ duplicate student and duplicate device are rejected; IP rule follows session setting (60.688980ms)
✔ reopen keeps existing check-ins and allows new check-ins; invalid session IDs rejected (55.270561ms)
✔ migration 004 upgrades Story 03 DB and student ID edit cascades to attendance_checkins (1.750674ms)
✔ TA create-session validation rejects bad input and cross-course group mismatch (51.165165ms)
...
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1218.937895
```

### Offline / Arabic bundle sanity check
```text
HTML_AR_RTL: True
EXTERNAL_URLS: []
JS_URLS: only React/SVG/XML namespace URIs (http://www.w3.org/1999/xlink, http://www.w3.org/2000/svg, http://www.w3.org/1998/Math/MathML)
HAS_AR_ATTENDANCE: True
HAS_LTR_ATTR: True
```

### Notes
- `tests/courses-groups-students.test.js` migration-list assertions were updated to include `004_attendance_sessions` because the real DB init now applies that migration (expectation strengthened to current schema, not weakened).
