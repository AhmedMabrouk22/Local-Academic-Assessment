# Story 05: Quiz Authoring (MCQ / True-False)

**Status:** Approved by user on 2026-12-29
**Covers:** M5, M9
**Session:** Start a fresh session for implementation.

## Goal
Let the TA create, edit, and delete course quizzes with a countdown duration and English LTR MCQ/true-false questions inside the Arabic RTL UI, so quizzes are ready before lab starts (authoring only; no student runtime).

## Acceptance Criteria
- **Normal:** Given an authenticated TA and an existing course, When they create a quiz (English title, `duration_minutes` 1–300) and add an MCQ question (English text, 2–6 options, exactly 1 correct, points 1–100) and a true/false question (`True` / `False`, correct answer selected, points 1–100), Then the API stores them and the TA UI lists/opens the quiz with all questions/options in stable authoring order.
- **Normal (edit/delete):** Given an existing quiz/question, When the TA edits quiz fields or replaces a question (including MCQ options/correct choice or T/F correct answer) or deletes a question/quiz, Then changes persist atomically (delete cascades questions/options) and the UI reflects the result.
- **Failure:** Given unauthenticated TA requests, missing/invalid body or IDs, unknown course/quiz/question, invalid title/duration/points/type, MCQ with <2 or >6 options or not exactly 1 correct or blank option text, or invalid T/F correct answer, When submitted, Then the API returns clear Arabic JSON 400/401/404 (or 409 where applicable) with no partial writes.
- **Edge case:** Given an existing Story 04 database, When migration `005_quizzes` runs twice, Then it applies atomically and idempotently with zero data loss. Given a quiz with questions/options, When the quiz is deleted, Then question/option rows are removed by cascade.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `src/server/db/index.js` | Edit | Add transactional idempotent migration `005_quizzes` (`quizzes`, `quiz_questions`, `quiz_options`, indexes) |
| `src/server/services/quizzes.js` | New | Validation, Arabic errors, and transactional quiz/question CRUD |
| `src/server/routes/quizzes.js` | New | Protected TA quiz endpoints under `/api/ta` |
| `src/server/app.js` | Edit | Mount quizzes router after `requireTaAuth` |
| `package.json` | Edit | Add new server files to `node --check` lint chain (no new deps) |
| `tests/scaffold.test.js` | Edit | Update migration-list assertions to include `005_quizzes` |
| `tests/quizzes.test.js` | New | Normal/failure/edge API + migration/cascade tests |
| `src/client/src/components/QuizzesSection.jsx` | New | TA quiz authoring UI (list/create/edit/delete quiz + question editor) |
| `src/client/src/pages/TaDashboardPage.jsx` | Edit | Add “الاختبارات” tab |
| `src/client/src/styles.css` | Edit | Minimal styles for quiz/question editor; keep RTL UI + LTR blocks |
| `plan.md` | Edit | Set Story 05 status to `Done` only after verification (set `Approved` during implementation start if needed) |
| `plans/05-quiz-authoring.md` | New | This approved story plan |

## Steps (In Order)
1. **Migration + schema (DB only)**
   - Add `005_quizzes` in `src/server/db/index.js`.
   - `quizzes`: `id`, `course_id` FK -> `courses(id)` ON UPDATE CASCADE ON DELETE RESTRICT, `title` TEXT NOT NULL, `duration_minutes` INTEGER NOT NULL CHECK (1..300), `created_at` TEXT NOT NULL DEFAULT `datetime('now')`.
   - `quiz_questions`: `id`, `quiz_id` FK -> `quizzes(id)` ON UPDATE CASCADE ON DELETE CASCADE, `type` TEXT CHECK (`mcq`/`true_false`), `text` TEXT NOT NULL, `points` INTEGER CHECK (1..100), `position` INTEGER NOT NULL, `correct_bool` INTEGER NULL CHECK (0/1), UNIQUE(`quiz_id`,`position`).
   - `quiz_options`: `id`, `question_id` FK -> `quiz_questions(id)` ON UPDATE CASCADE ON DELETE CASCADE, `text` TEXT NOT NULL, `is_correct` INTEGER CHECK (0/1), `position` INTEGER NOT NULL, UNIQUE(`question_id`,`position`).
   - Indexes: `quizzes(course_id)`, `quiz_questions(quiz_id)`, `quiz_options(question_id)`.
   - Update migration-list assertions (`tests/scaffold.test.js` and any other full-list assertion) to include `005_quizzes`; run tests.

2. **Service layer (rules/transactions)**
   - Create `src/server/services/quizzes.js` with `QuizzesError` (Arabic, `expose:true`, status).
   - Validators: object body; positive int IDs; title required/max 120; duration integer 1–300; points integer 1–100; type enum; question/option text required (max 1000/500); booleans.
   - Quiz ops: `listQuizzes` (optional `courseId`, returns question count), `getQuizDetail` (ordered questions/options), `createQuiz`, `updateQuiz`, `deleteQuiz`.
   - Question ops: `createQuestion`, `updateQuestion` (atomic replace of fields/options), `deleteQuestion`.
   - Rules: MCQ requires 2–6 options and exactly 1 correct; no blank option text; T/F requires boolean `correctBool` and stores no option rows. All multi-row writes transactional.

3. **TA API + wiring**
   - Create `src/server/routes/quizzes.js` (factory requires db).
   - Endpoints:
     - `GET /api/ta/quizzes` (`?courseId=` optional) -> `200 { quizzes }`
     - `POST /api/ta/quizzes` -> `201 { quiz }`
     - `GET /api/ta/quizzes/:quizId` -> `200 { quiz }` (detail with questions/options)
     - `PUT /api/ta/quizzes/:quizId` -> `200 { quiz }`
     - `DELETE /api/ta/quizzes/:quizId` -> `200 { deleted: true }`
     - `POST /api/ta/quizzes/:quizId/questions` -> `201 { question }`
     - `PUT /api/ta/questions/:questionId` -> `200 { question }`
     - `DELETE /api/ta/questions/:questionId` -> `200 { deleted: true }`
   - Mount in `src/server/app.js` after `requireTaAuth`.
   - Add new server files to `package.json` lint chain.

4. **TA UI**
   - Add `QuizzesSection.jsx`: quiz list/create/edit/delete; selected quiz detail; add/edit/delete questions.
   - MCQ editor: English text, points, 2–6 option inputs with correct-option radio and add/remove controls.
   - T/F editor: English text, points, fixed `True` / `False` answer selector.
   - Add “الاختبارات” tab in `TaDashboardPage.jsx`.
   - Keep Arabic RTL labels/messages; use `dir="ltr" lang="en"` for title/questions/options/numbers/IDs.

5. **Tests + verification**
   - Add `tests/quizzes.test.js` for normal/failure/edge cases.
   - Run `npm run lint && npm run build && npm test` and offline/Arabic bundle sanity check.
   - Review diff against plan, paste real evidence, update `plan.md` Story 05 status to Done.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | Create quiz, add MCQ (2+ options, 1 correct) and T/F question, list/detail, edit quiz/question, delete question/quiz | `npm test` (`tests/quizzes.test.js`) |
| Failure | Unauthenticated -> 401; invalid body/ids/fields; unknown course/quiz/question -> 400/404; MCQ invalid option count/correctness/blank text; invalid T/F answer; no partial writes | `npm test` (`tests/quizzes.test.js`) |
| Edge | Migration 005 upgrades existing DB and is idempotent; cascade delete removes questions/options; positions/order stable as designed | `npm test` (`tests/quizzes.test.js`, `tests/scaffold.test.js`) |
| Build & Lint | Syntax-check server files, build React bundle, verify no external CDN URLs and Arabic/RTL markers | `npm run lint && npm run build` + bundle sanity check |

## Risks & Rollback
- **Risk:** Story 06 will add quiz sessions/attempts referencing quizzes/questions; delete must be restricted once attempts exist. **Mitigation:** S05 only (no attempts); note constraint for S06.
- **Risk:** Bad question writes could partially persist. **Mitigation:** transaction + replace-options atomically.
- **Risk:** D-13 future FK rule. **Mitigation:** no `student_id` references in S05; S06 must use `ON UPDATE CASCADE`.
- **Rollback:** Revert new files/edits; back up `data/app.db*` before dropping migration 005 on any non-disposable DB.

## Assumptions
- `duration_minutes` integer 1–300 (user-confirmed recommendation).
- Quiz title max 120 chars; question text max 1000; option text max 500 (Assumption).
- Question order is stable authoring `position` (append); no drag-reorder UI in S05.
- `GET /api/ta/quizzes` returns summaries including `questionCount`; detail endpoint returns full questions/options.

## Done When
- [x] All acceptance criteria pass with real tests
- [x] Lint / typecheck passes
- [x] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

## Evidence

### `npm run lint` (exit 0)
```text
> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/auth.js && node --check src/server/services/management.js && node --check src/server/services/attendance.js && node --check src/server/services/quizzes.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/routes/management.js && node --check src/server/routes/attendance.js && node --check src/server/routes/attendance-public.js && node --check src/server/routes/quizzes.js && node --check src/server/app.js && node --check src/server/index.js
```

### `npm run build` (exit 0)
```text
> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
✓ 26 modules transformed.
dist/index.html                   0.45 kB │ gzip:  0.32 kB
dist/assets/index-BADeQ3fF.css    6.15 kB │ gzip:  1.70 kB
dist/assets/index-SHu-49zP.js   265.80 kB │ gzip: 77.18 kB
✓ built in 81ms
```

### `npm test` (exit 0) — 41/41 pass
```text
✔ unauthenticated requests to all TA quiz endpoints return 401 Arabic JSON (103.899318ms)
✔ normal quiz authoring flow: create/edit/delete quiz and MCQ/TF questions (75.720338ms)
✔ quiz validation failures return Arabic 4xx and do not create partial data (66.548214ms)
✔ migration 005 upgrades an existing Story 04 database and is idempotent; delete cascades questions/options (1.976095ms)
... (all prior Story 01-04 tests also passed)

ℹ tests 41
ℹ suites 0
ℹ pass 41
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1143.402379
```

### Offline / Arabic bundle sanity check
```text
HTML_AR_RTL: True
EXTERNAL_URLS (excluding React/SVG/XML namespace URIs): []  # react.dev error strings present in bundled React runtime, not fetched CDN assets
HAS_AR_QUIZZES: True
HAS_TRUE_FALSE: True
HAS_LTR_ATTR (compiled as dir: prop): True
HAS_DURATION_LABEL: True
```

### Notes
- Updated migration-list assertions in `tests/scaffold.test.js`, `tests/courses-groups-students.test.js`, and `tests/attendance.test.js` to include `005_quizzes` (existing schema-expectation tests; no tests weakened).
