# Story 06: Live Quiz Runtime (Join, Randomize, Autosave, Timer, Score)

**Status:** Approved by user on 2026-12-30
**Covers:** M5, M6, M9
**Session:** Implementing in this session (user requested step-by-step implementation with commits after each step).

## Goal
Let a TA open a live quiz session (code-based) for an authored quiz, and let enrolled students join by code + Student ID, complete a randomized timed quiz with autosave and server-authoritative auto-submit, then see only their numeric score (`earned / total`).

## Locked Decisions (from planning)
- **Runtime model:** Separate `quiz_sessions` (not quiz-row activation). TA opens a session for an existing quiz; server generates code; session is `open`/`closed` only (**no reopen**). To run again, TA opens a new session.
- **Close behavior:** Closing blocks new joins and **immediately auto-grades/submits all in-progress attempts** for that session using saved answers.
- **Eligibility:** Student must exist and be enrolled in the quiz's course. Quiz is course-scoped (no group/cross-group toggle).
- **Device lock:** Reuse `laa_device` cookie; per-session `require_client_ip` toggle (default on). Public attempt APIs bind attempt access to the device cookie hash.
- **Duration/timer:** Snapshot `duration_minutes` from quiz into `quiz_sessions` at creation. `deadline_at = started_at + duration`. Server is authoritative. No background sweeper; lazy grading on next server touch after deadline.
- **Attempt flow:** Join creates attempt with **per-student/per-attempt randomized question order and randomized MCQ option order** (True/False option order stays fixed as `True` / `False`), or resumes existing in-progress attempt (same randomized order, saved answers, remaining time). Refresh recovery = re-enter code + Student ID.
- **Autosave/submit:** Autosave on change (client debounce) via bulk answers PATCH; explicit Submit button; client auto-submits at timer 0. Save/submit after deadline triggers lazy grading. After submit/auto-submit/expired, show numeric score only.
- **Score format:** Numeric only, `scoreEarned / scoreTotal` (0-9, LTR). No answer breakdown. No answer keys sent to student browser.
- **Integrity guards:** Block quiz/question edits and quiz delete when **any quiz session exists** for that quiz. `quiz_attempts.student_id` uses `ON UPDATE CASCADE ON DELETE RESTRICT` (D-13).
- **UI:** New TA dashboard tab `جلسات الاختبار`; new student page `/quiz`; Home link to `/quiz`. Quiz attempt uses **paginated sections** (5 questions per page, with Next/Previous navigation and page indicator). Arabic RTL UI; English/LTR for questions/options/codes/IDs/timers/scores.

## Acceptance Criteria
- **Normal (TA session):** Given an authenticated TA and a quiz with questions, When they create a quiz session (`requireClientIp` selected), Then API returns an open session with system-generated code and duration snapshot, and TA can see session/detail/attempt results list.
- **Normal (student runtime):** Given an open session and an enrolled student, When they join with code + Student ID, Then server creates an attempt with server deadline and a **per-student/per-attempt randomized question order and randomized MCQ option order** (T/F remains `True` / `False`), returns only safe question/option fields (no `isCorrect`/`correctBool`), displays questions in paginated sections (5 per page) with navigation, supports autosave+resume after refresh, and on submit/expiry returns numeric score only as `earned / total`.
- **Failure/rules:** Given unauthenticated TA request, invalid body/IDs/code, unknown/closed session, unknown student, student not enrolled in quiz course, duplicate student attempt for same session, duplicate device or IP-rule violation, device mismatch on save/submit, invalid answer payload/foreign question-option IDs, or late edit after submitted/graded, When requested, Then API returns clear Arabic JSON 4xx (401/400/404/409 as appropriate) with no partial/corrupt writes and no answer-key leakage.
- **Edge cases:** Given migration upgrade from existing Story 05 DB, When `006_quiz_runtime` runs twice, Then it applies atomically/idempotently with zero data loss. Given student ID is edited, Then attempt/check-in history remains linked (D-13 cascade). Given session close, Then in-progress attempts are auto-graded/submitted from saved answers and no new joins are allowed. Given a quiz with any session, Then quiz/question edits and quiz delete are rejected.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `src/server/db/index.js` | Edit | Add transactional idempotent migration `006_quiz_runtime` (`quiz_sessions`, `quiz_attempts`, `quiz_attempt_questions`, `quiz_attempt_options`, `quiz_attempt_answers`, indexes/constraints) |
| `src/server/services/quiz-runtime.js` | New | Validation/Arabic errors, session code generation, join/resume, randomization snapshot, autosave, grading, lazy expiry, close-auto-submit, device/IP rules |
| `src/server/services/quizzes.js` | Edit | Block quiz/question create/update/delete when any quiz session exists for the quiz (integrity guard) |
| `src/server/routes/quiz-runtime.js` | New | Protected TA quiz-session endpoints under `/api/ta` |
| `src/server/routes/quiz-public.js` | New | Public student quiz endpoints outside `/api/ta` (`/api/quiz`) |
| `src/server/app.js` | Edit | Mount public quiz router outside `/api/ta`; mount TA quiz-runtime router after `requireTaAuth` |
| `package.json` | Edit | Add new server files to `node --check` lint chain (no new deps) |
| `tests/scaffold.test.js` | Edit | Update migration-list assertions to include `006_quiz_runtime` |
| `tests/quizzes.test.js` | Edit | Add/adjust assertions for new edit/delete guard when sessions exist (and keep existing behavior where valid) |
| `tests/quiz-runtime.test.js` | New | Runtime normal/failure/edge API tests |
| `src/client/src/pages/QuizPage.jsx` | New | Student join/resume, quiz attempt, timer, autosave, submit, numeric score-only result |
| `src/client/src/components/QuizSessionsSection.jsx` | New | TA quiz-session create/list/close + live attempts/results list |
| `src/client/src/pages/TaDashboardPage.jsx` | Edit | Add `جلسات الاختبار` tab |
| `src/client/src/App.jsx` | Edit | Add `/quiz` route |
| `src/client/src/pages/HomePage.jsx` | Edit | Add quiz entry link |
| `src/client/src/styles.css` | Edit | Minimal styles for quiz runtime/timer/result/table; keep RTL UI + LTR blocks |
| `plan.md` | Edit | Set Story 06 status to `Done` only after verification (after approval during implementation start as needed) |
| `plans/06-live-quiz-runtime.md` | New (repo, on implementation handoff) | Final approved story plan copy for the repo workflow |

## Steps (In Order)
1. **Migration + schema (DB only)**
   - Add `006_quiz_runtime` in `src/server/db/index.js` (transactional, idempotent).
   - `quiz_sessions`: `id`, `quiz_id` FK `quizzes(id)` ON UPDATE CASCADE ON DELETE RESTRICT, `course_id` FK `courses(id)` ON UPDATE CASCADE ON DELETE RESTRICT, `code` TEXT NOT NULL, `duration_minutes` INT NOT NULL CHECK 1..300, `require_client_ip` INT NOT NULL CHECK 0/1, `status` TEXT CHECK (`open`,`closed`), `created_at` TEXT default datetime, `closed_at` TEXT NULL.
   - `quiz_attempts`: `id`, `session_id` FK `quiz_sessions(id)` CASCADE, `quiz_id` FK `quizzes(id)` RESTRICT, `course_id` FK `courses(id)` RESTRICT, `student_id` TEXT FK `students(student_id)` ON UPDATE CASCADE ON DELETE RESTRICT, `device_token_hash` TEXT NOT NULL, `client_ip` TEXT NOT NULL, `status` TEXT CHECK (`in_progress`,`submitted`,`auto_submitted`), `started_at` TEXT NOT NULL, `deadline_at` TEXT NOT NULL, `submitted_at` TEXT NULL, `score_earned` INT NULL CHECK >=0, `score_total` INT NULL CHECK >=0.
   - `quiz_attempt_questions`: `id`, `attempt_id` FK `quiz_attempts(id)` CASCADE, `question_id` FK `quiz_questions(id)` RESTRICT, `position` INT NOT NULL CHECK >=0.
   - `quiz_attempt_options`: `id`, `attempt_question_id` FK `quiz_attempt_questions(id)` CASCADE, `option_id` FK `quiz_options(id)` RESTRICT, `position` INT NOT NULL CHECK >=0.
   - `quiz_attempt_answers`: `attempt_question_id` PK/FK `quiz_attempt_questions(id)` CASCADE, `selected_option_id` INTEGER NULL FK `quiz_options(id)` RESTRICT, `selected_bool` INTEGER NULL CHECK 0/1.
   - Constraints/indexes: unique open code (`WHERE status='open'`), unique `(session_id,student_id)`, unique `(session_id,device_token_hash)`, unique `(attempt_id,question_id)`, unique `(attempt_id,position)`, unique `(attempt_question_id,option_id)`, unique `(attempt_question_id,position)`, lookup indexes by session/attempt.
   - Update migration-list assertions (`tests/scaffold.test.js` and any full-list assertions) to include `006_quiz_runtime`.

2. **Quiz authoring integrity guards**
   - In `src/server/services/quizzes.js`, add a guard helper that rejects create/update/delete of quiz/question when any `quiz_sessions` row exists for the quiz (Arabic 409 conflict).
   - Keep existing behavior for quizzes with no sessions.
   - Update `tests/quizzes.test.js` only as needed for this guard (new case), no weakening.

3. **Quiz runtime service (core rules)**
   - Create `src/server/services/quiz-runtime.js` with Arabic `QuizRuntimeError` and validators.
   - TA ops: create session (quiz must exist, snapshot duration, generate unique code), list sessions (optional quizId/course filter as needed), get session detail with attempts/results, close session.
   - Join/resume: validate code+studentId; require open session for new join; require student enrolled in course; enforce device cookie hash uniqueness and per-session IP rule (same pattern as attendance); create attempt transactionally by snapshotting randomized question order and MCQ option order; resume in-progress attempt for same student+device; if already submitted return numeric result only.
   - Autosave: device-bound, attempt must be in-progress and not past deadline; bulk upsert answers; validate question belongs to attempt and answer type matches; reject unknown/foreign option IDs; no correct-answer leakage.
   - Submit/expiry: grade server-side from stored correct answers (`quiz_questions.correct_bool`, `quiz_options.is_correct`) against saved answers; unanswered=0; compute earned/total; mark `submitted` or `auto_submitted`; idempotent return if already graded. Lazy-grade on save/submit/resume/detail/close when deadline passed.

4. **Routes + app wiring**
   - Create `src/server/routes/quiz-runtime.js` (TA): `POST /quiz-sessions`, `GET /quiz-sessions`, `GET /quiz-sessions/:sessionId`, `POST /quiz-sessions/:sessionId/close`.
   - Create `src/server/routes/quiz-public.js` (public): `POST /join`, `PATCH /attempts/:attemptId/answers`, `POST /attempts/:attemptId/submit` under `/api/quiz`.
   - Public router handles `laa_device` cookie like attendance.
   - Mount in `src/server/app.js`: public `/api/quiz` outside `/api/ta`; TA router after `requireTaAuth`.
   - Add new server files to `package.json` lint chain.

5. **TA UI (sessions/results)**
   - Add `QuizSessionsSection.jsx`: select quiz, create session (requireClientIp toggle default on), list sessions, close action, detail view with attempts/results table and polling while open/selected.
   - Add `جلسات الاختبار` tab in `TaDashboardPage.jsx`.
   - Keep RTL labels/messages; show code/IDs/numbers/scores/timestamps in LTR where appropriate.

6. **Student UI + routing**
   - Add `QuizPage.jsx`: join form (code + studentId); attempt view (paginated sections, 5 questions per page, Next/Previous + page indicator, timer, saved-status, submit); result view (numeric score only).
   - Randomized order comes from server payload (per-student/per-attempt question order and MCQ option order); render MCQ options and fixed T/F labels (`True`/`False`) in English LTR.
   - Autosave on answer change with debounce; auto-submit on timer zero; re-join resumes same attempt/order.
   - Update `App.jsx` route `/quiz`; update `HomePage.jsx` with quiz link.
   - Add minimal CSS for timer/result/question/pagination states.

7. **Tests + verification + evidence**
   - Add `tests/quiz-runtime.test.js` covering acceptance criteria.
   - Run `npm run lint && npm run build && npm test` and offline/Arabic bundle sanity check.
   - Review diff against plan, capture real evidence, then mark plan/story done.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | TA creates quiz session (code + duration snapshot). Enrolled student joins; response has randomized question/option order and no `isCorrect`/`correctBool`; autosave persists; submit returns numeric `scoreEarned/scoreTotal` only; TA detail lists attempt/result | `npm test` (`tests/quiz-runtime.test.js`) |
| Randomization | Two students (or two attempts) for the same quiz session receive different per-attempt question and/or MCQ option ordering (while covering same questions/options); T/F options remain `True`/`False`; same student resume keeps original order | `npm test` (`tests/quiz-runtime.test.js`) |
| Resume | Same student+session rejoins with same device: gets same order/saved answers/remaining time; already-submitted attempt returns numeric result only; no second attempt row | `npm test` (`tests/quiz-runtime.test.js`) |
| Expiry/close | Save/submit after deadline is graded by server (lazy); close session auto-grades in-progress attempts and blocks new joins; auto-submitted status/result visible to TA and student resume | `npm test` (`tests/quiz-runtime.test.js`) |
| Failure | Unauth TA endpoints 401 Arabic; bad code/body/IDs 400; unknown session/student 404; closed/not enrolled/duplicate student/duplicate device/IP mismatch/device mismatch/late edit 409/400 as designed; no answer-key leakage in student payloads | `npm test` (`tests/quiz-runtime.test.js`) |
| Edge/integrity | Migration 006 upgrades existing DB and is idempotent; student_id edit cascades to quiz attempts (D-13); quiz/question edit/delete blocked when any session exists; invalid foreign option/question IDs rejected | `npm test` (`tests/quiz-runtime.test.js`, `tests/quizzes.test.js`, `tests/scaffold.test.js`) |
| Build & lint | Syntax-check server files, build React bundle, verify no external CDN URLs and Arabic/RTL + LTR markers | `npm run lint && npm run build` + bundle sanity check |

## Risks & Rollback
- **Risk:** Answer-key leakage to student. **Mitigation:** server maps student payloads to safe fields only; tests assert no `isCorrect`/`correctBool`.
- **Risk:** Duplicate/race attempts or double-submit. **Mitigation:** DB unique constraints + transactions + idempotent submit result.
- **Risk:** Timer tampering/client disconnect. **Mitigation:** server deadline authoritative; lazy grading on every touch; client auto-submit is convenience only.
- **Risk:** Editing/deleting quiz content breaks snapshots. **Mitigation:** block quiz/question mutations when any quiz session exists.
- **Risk:** Shared NAT false IP lock. **Mitigation:** per-session `require_client_ip` toggle (default on) same as attendance.
- **Rollback:** Revert Story 06 files/routes/migration wiring; back up `data/app.db*` before dropping migration 006 tables on any non-disposable DB.

## Assumptions
- `quiz_sessions.duration_minutes` is copied from `quizzes.duration_minutes` at session creation (snapshot).
- Quiz-session code format reuses attendance-style 6-char unambiguous uppercase `A-Z0-9` (Assumption).
- Randomization is per student attempt: question order is shuffled per attempt; MCQ option order is shuffled per attempt; True/False options remain fixed as `True` / `False`. The randomized order is stored with the attempt and reused on resume.
- A student may have at most one attempt per quiz session (`UNIQUE(session_id, student_id)`); submitted/auto-submitted attempts are not re-opened.
- `PATCH /attempts/:attemptId/answers` accepts a bulk `answers` array and upserts valid answers idempotently.
- `POST /attempts/:attemptId/submit` may include optional final `answers` to save before grading; grading uses stored answers after validation.
- Student resume requires same code + Student ID and matching device cookie; if device cookie is lost, normal device/IP session rules apply.
- Quiz attempt UI shows **5 questions per page** (paginated sections with Next/Previous navigation) (Assumption; can be adjusted).
- No reopen for closed quiz sessions (close is final; open a new session to rerun).

## Done When
- [x] All acceptance criteria pass with real tests
- [x] Lint / typecheck passes
- [x] Build passes
- [x] Diff matches this plan (no extra unrequested changes)
- [x] `plan.md` status updated to `Done`

## Evidence
Step commits: `1385b56`, `3ac34ea`, `b60cd75`, `8d5498b`, `3122c7e`, `1fec01c`, `0782908`, plus final verification commit on top.

`npm run lint && npm run build && npm test`:
```text
> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/auth.js && node --check src/server/services/management.js && node --check src/server/services/attendance.js && node --check src/server/services/quizzes.js && node --check src/server/services/quiz-runtime.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/routes/management.js && node --check src/server/routes/attendance.js && node --check src/server/routes/attendance-public.js && node --check src/server/routes/quizzes.js && node --check src/server/routes/quiz-runtime.js && node --check src/server/routes/quiz-public.js && node --check src/server/app.js && node --check src/server/index.js

> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
transforming...
✓ 28 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:  0.32 kB
dist/assets/index-Cv69b_6K.css    6.95 kB │ gzip:  1.82 kB
dist/assets/index-DvC0TXTy.js   280.94 kB │ gzip: 79.06 kB

✓ built in 81ms

> local-academic-assessment@0.1.0 test
> node --test
...
✔ unauthenticated requests to all TA quiz session endpoints return 401 Arabic JSON (114.504035ms)
✔ normal runtime: session join, no answer keys, autosave, submit numeric score only, TA results (89.410728ms)
✔ randomization differs per student/attempt and resume preserves original order and answers (89.683512ms)
✔ expiry lazy grading, late edits, close auto-submits in-progress, and blocks new joins (78.389065ms)
✔ failure cases: bad body/code/IDs, unauth student, device and IP locks, invalid answers (73.14298ms)
✔ migration 006 upgrades existing Story 05 DB, is idempotent, and student ID edit cascades (49.536917ms)
✔ quiz sessions require at least one question; IP toggle allows same-IP different-device (56.577005ms)
...
ℹ tests 49
ℹ suites 0
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1160.693461
```

`node --test tests/quiz-runtime.test.js` repeated 10 times: `ℹ pass 7 ℹ fail 0` on every run (randomization stability check).

Offline/Arabic-RTL bundle sanity check against `dist/`:
```text
html dir=rtl lang=ar: true
external CDN URLs: false
Arabic quiz labels: true
LTR markers: true
pagination labels: true
```

Note on verification fixes: `getSessionCounts` in `src/server/services/quiz-runtime.js` was corrected to map SQL snake_case totals to the camelCase fields used by `mapSession` (session attempt/status counts were otherwise always 0), and the randomization/expiry tests were corrected to compare option order for the same MCQ question across attempts and to pass the explicit device cookie for resume/submit.
