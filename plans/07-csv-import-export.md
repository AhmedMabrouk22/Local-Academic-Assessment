# Story 07: CSV Import/Export (Rosters, Questions, Attendance, Grades)

**Status:** Approved by user on 2026-12-30
**Covers:** M7
**Session:** Start a fresh session for this story.

## Goal
Let a TA import student rosters/enrollments and quiz questions from CSV (atomically, with row-level errors) and export attendance sheets and quiz-session grades as safe CSV files, so lab setup and grading are fast.

## Locked Decisions (from planning)
- Roster import = students + enrollment in one CSV (`student_id,name,email,course_code,group_code`). Existing `student_id` is updated (name/email); email conflict with another student is an error. Existing enrollment for same course is updated to imported group. Unknown course/group is a row error (no auto-create).
- Quiz question import = into an existing quiz selected in UI; **replaces all existing questions** atomically. Row order = question position.
- Attendance export = one attendance session, check-ins only, includes cross-group flag.
- Quiz grades export = one quiz session, attempt rows only (depends on Story 06 schema/data).
- UI placement = inside existing tabs (Students, Quizzes, Attendance, Quiz Sessions).
- No new dependencies. CSV parsing/serialization is a small local utility.

## Assumptions
- `Assumption:` Import upload uses JSON body `{ "csv": "<file text>" }` (client reads file via `File.text()`); no multipart dependency.
- `Assumption:` Import validates every row and returns all row errors (capped at 200 errors in response) with no DB writes when any error exists.
- `Assumption:` Same `student_id` may appear multiple times only when student name/email are identical (to enroll in multiple courses); conflicting student data or duplicate (student_id, course) in the same CSV is a row error. Duplicate email for different student_ids is a row error.
- `Assumption:` Roster import requires the course/group to already exist (Story 03). It does not create courses/groups.
- `Assumption:` Quiz question import is blocked when the quiz has any quiz session (same integrity rule as quiz edits). Empty-question CSV is rejected.
- `Assumption:` Export filenames are ASCII-safe (`attendance-session-<code>.csv`, `quiz-grades-session-<code>.csv`); CSV content includes UTF-8 BOM.
- `Assumption:` Grades export includes attempt rows only (`in_progress`/`submitted`/`auto_submitted` as stored) with numeric score fields; no answer breakdown.

## Acceptance Criteria
- **Normal (roster import):** Given a valid roster CSV, When TA imports it, Then students are created/updated and enrollments upserted atomically; response reports imported counts; re-importing same file is idempotent.
- **Normal (question import):** Given an existing quiz with no sessions and a valid MCQ/TF CSV, When TA imports it, Then all old questions are replaced by imported questions in row order atomically; quiz detail shows imported questions.
- **Normal (exports):** Given an attendance session with check-ins / a quiz session with attempts, When TA exports CSV, Then server returns UTF-8 BOM CSV with English headers, correct rows, cross-group flag (attendance) and score/status fields (grades), and formula-safe cell values.
- **Failure:** Given missing/invalid headers, invalid row values, unknown course/group, email conflict, duplicate in-file keys, unknown quiz/session id, invalid JSON body, or unauthenticated request, When import/export is requested, Then API returns clear Arabic 4xx JSON (401/400/404/409 as appropriate), no partial DB writes on import, and no malformed CSV.
- **Edge case:** Given CSV with BOM, quoted commas/newlines, and cells starting with `= + - @`, When imported/exported, Then parsing is correct and exported cells are formula-safe. Given empty attendance/attempt lists, export returns header row only.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `src/server/services/csv.js` | New | CSV parse/serialize, BOM handling, header validation, formula-safe escaping |
| `src/server/services/csv-import-export.js` | New | Roster/question import + attendance/grades export business logic |
| `src/server/routes/csv.js` | New | TA-protected CSV import/export endpoints |
| `src/server/app.js` | Edit | Mount TA CSV router after auth guard |
| `package.json` | Edit | Add new server files to lint/check chain |
| `src/client/src/components/CsvControls.jsx` | New | Client helpers for CSV import control and export download |
| `src/client/src/components/StudentsSection.jsx` | Edit | Roster CSV import control + result/error display |
| `src/client/src/components/QuizzesSection.jsx` | Edit | Question CSV import control for selected quiz |
| `src/client/src/components/AttendanceSection.jsx` | Edit | Export attendance CSV button for selected session |
| `src/client/src/components/QuizSessionsSection.jsx` | Edit | Export quiz-grades CSV button for selected session |
| `src/client/src/styles.css` | Edit | Minimal styles for CSV controls/messages |
| `tests/csv.test.js` | New | API/unit tests for import/export normal/failure/edge cases |
| `plans/07-csv-import-export.md` | New | This plan |
| `plan.md` | Edit | Story 07 status updates |

## CSV Formats (English headers)

### Roster import
`student_id,name,email,course_code,group_code`

### Quiz question import
`type,text,points,option_1,option_2,option_3,option_4,option_5,option_6,correct_option`
- `mcq`: 2-6 non-empty options in order, no gaps; `correct_option` = 1-based index.
- `true_false`: option columns empty; `correct_option` = `True` or `False`.

### Attendance export
`session_code,course_code,course_name,group_code,group_name,student_id,student_name,student_email,assigned_group_code,assigned_group_name,is_cross_group,checked_in_at,client_ip`

### Quiz grades export
`session_code,quiz_title,course_code,course_name,student_id,student_name,student_email,status,score_earned,score_total,submitted_at,deadline_at`

## Steps (In Order)
1. **Plan + wiring scaffold** — create this plan, mark Story 07 Approved in `plan.md`, add CSV service/route files and wire lint/app mount with no behavior yet.
2. **CSV utility** — implement CSV parser/serializer/BOM/header validation/formula-safe escape + row error shape.
3. **Roster import API** — implement atomic roster/enrollment import service + `POST /api/ta/students/import-csv`.
4. **Question import API** — implement atomic question-replace import for existing quiz + `POST /api/ta/quizzes/:quizId/import-questions-csv`.
5. **Exports API** — implement attendance and quiz-grades CSV export endpoints with BOM, English headers, formula-safe values.
6. **UI controls** — add import/export buttons/inputs and Arabic result/error display in existing tabs.
7. **Tests** — add `tests/csv.test.js` covering normal/failure/edge cases.
8. **Verify + evidence** — run lint/test/build, review diff against plan, update statuses/evidence.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Roster normal | Valid CSV creates/updates students and upserts enrollments; counts returned; re-import idempotent | `node --test tests/csv.test.js` |
| Roster failure | Unknown course/group, bad email/id, duplicate in-file student/email, conflicting email owner => 400 with row errors and zero DB writes | `node --test tests/csv.test.js` |
| Question normal | Valid MCQ+TF CSV replaces quiz questions in row order; quiz detail reflects new questions | `node --test tests/csv.test.js` |
| Question failure | Bad headers/type/options/correct_option, quiz not found, quiz has session => 4xx with no partial replacement | `node --test tests/csv.test.js` |
| Attendance export | Session export has BOM+English headers, check-in rows, cross-group flag, formula-safe values | `node --test tests/csv.test.js` |
| Grades export | Quiz-session export has BOM+English headers, attempt rows/status/scores; empty session => header only | `node --test tests/csv.test.js` |
| Auth/edge | Unauth export/import rejected; BOM/quoted CSV parsed; invalid JSON/body handled | `node --test tests/csv.test.js` |
| Build/lint | Full project checks pass | `npm run lint && npm test && npm run build` |

## Risks & Rollback
- **Risk:** Partial import on bad row. **Mitigation:** validate everything first, then single transaction; tests assert unchanged DB on failure.
- **Risk:** Spreadsheet formula injection in exported cells. **Mitigation:** formula-safe prefixing for dangerous leading chars; test it.
- **Risk:** CSV parsing edge cases (quotes, commas, BOM, newlines). **Mitigation:** small focused parser with tests; no new dep.
- **Risk:** Question import breaks existing quiz or session integrity. **Mitigation:** replace inside transaction and block when sessions exist.
- **Rollback:** revert Story 07 files/endpoints/UI; no schema migration. Back up `data/app.db` before manual imports on real data.

## Done When
- [x] All acceptance criteria pass with real tests
- [x] Lint / typecheck passes
- [x] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

## Evidence
Command: `npm run lint && npm test && npm run build`

```text
> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/csv.js && node --check src/server/services/csv-import-export.js && node --check src/server/services/auth.js && node --check src/server/services/management.js && node --check src/server/services/attendance.js && node --check src/server/services/quizzes.js && node --check src/server/services/quiz-runtime.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/routes/management.js && node --check src/server/routes/attendance.js && node --check src/server/routes/attendance-public.js && node --check src/server/routes/quizzes.js && node --check src/server/routes/quiz-runtime.js && node --check src/server/routes/quiz-public.js && node --check src/server/routes/csv.js && node --check src/server/app.js && node --check src/server/index.js

> local-academic-assessment@0.1.0 test
> node --test
...
✔ unauthenticated requests to all TA CSV endpoints return 401 Arabic JSON (128.104403ms)
✔ roster CSV import creates/updates students and enrollments atomically and idempotently (90.175143ms)
✔ roster CSV import reports all row errors and writes nothing (66.30624ms)
✔ roster CSV rejects missing/invalid headers, duplicate enrollment, and mismatched email owner (71.397583ms)
✔ question CSV import replaces all questions in row order with MCQ and True/False (60.604973ms)
✔ question CSV import reports row errors atomically and blocks quizzes with sessions (59.118457ms)
✔ attendance CSV export includes BOM, headers, cross-group flag, and formula-safe cells (53.979076ms)
✔ quiz grades CSV export includes BOM, headers, attempts, and empty-session headers (55.621384ms)
...
ℹ tests 57
ℹ suites 0
ℹ pass 57
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1208.635972

> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
transforming...
✓ 29 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:  0.31 kB
dist/assets/index-DuDPGEuf.css    7.28 kB │ gzip:  1.90 kB
dist/assets/index-CcQxDbiu.js   284.04 kB │ gzip: 80.18 kB

✓ built in 85ms
```
