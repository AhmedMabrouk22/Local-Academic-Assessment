# Story 09: English LTR UI, Student Home Hub, and Exam-Style Quiz

**Status:** Approved by user on 2026-12-30
**Covers:** M9 (revised to English LTR), M5, M6 (exam presentation only); preserves M1–M4, M7, M8 behavior
**Session:** Start a fresh session for this story.

## Goal
Switch the entire application UI and user-facing API error messages from Arabic RTL to English LTR. Make `/` a clean student-first home hub with Attendance and Quiz cards and no TA login button, and turn the student quiz runner into a modern exam interface with one question at a time, a clickable question navigator, low-time timer warning, and a submit confirmation dialog. Backend grading, randomization, autosave, server timer, device locks, and numeric-score-only rules stay unchanged.

## User Decisions Locked (Interactive Q&A, 2026-12-30)
1. **Language:** Full switch to English LTR everywhere: `<html lang="en" dir="ltr">`, English `<title>`, all student and TA UI strings, `HealthStatus`, client fallback strings, and server user-facing API error strings (including CSV import validation messages). Quiz questions, MCQ options, and `True` / `False` stay English LTR. Tests are updated to English equivalents (never deleted, skipped, or weakened). Brief M9 and plan D-09 are superseded.
2. **Home page (`/`):** Remains `/` and serves as a student hub with two prominent cards (Attendance → `/attendance`, Quiz → `/quiz`). No TA login button or link on Home. `<HealthStatus />` is removed from Home and kept on the TA dashboard. TA login is reached only via direct URL `/ta/login` (and existing `/ta` redirect when signed out).
3. **Visual style:** Modern light academic — light slate background, white surfaces, indigo/blue primary accent, strong typography, soft borders/shadows, generous spacing, system fonts only (no external fonts/CDNs/icons, no new dependencies). Visual redesign applies to Home and Quiz; Attendance, TA login, and TA dashboard get English translation and LTR alignment fixes only.
4. **Quiz exam mode:**
   - Left sidebar navigator + question panel on the right, with sticky top bar (quiz title, course code, existing autosave text translated to English, countdown timer).
   - Navigator states: Current (indigo ring + `aria-current="step"`), Answered (green fill/border), Unanswered (white/gray) + legend. No "Mark for review" flag.
   - Selecting an option does NOT auto-advance; student moves via Previous / Next buttons or clicking a question number.
   - Always-visible `Submit Exam` button in navigator sidebar footer plus a primary `Submit Exam` button on the last question; both open a confirmation modal showing answered/unanswered counts and clickable unanswered question numbers that jump to that question. Timer expiry auto-submits immediately without modal.
   - Extras: ONLY the low-time timer warning (`remainingSeconds <= 60` → amber/red warning style). No keyboard shortcuts, no progress bar, no extra "X of N answered" header summary, no new prominent autosave badge (existing small `saveState` text stays, translated).
5. **Roadmap position:** Story 09, after Story 07 (CSV) and Story 08 (LAN verification & docs) are `Done`. Existing story numbers are not renumbered.

## Fixed Backend / Domain Rules (Do Not Change)
- HTTP status codes, JSON response keys (`{ error }`, row-error arrays/objects, `attempt`, `result`, `checkin`, etc.), database schema, and migrations are unchanged — only user-facing message text changes from Arabic to English.
- Per-attempt question/option randomization and `position` values from the server are unchanged (questions arrive ordered by `position`, so array index `i` displays number `i + 1` and equals `question.position + 1`).
- Autosave stays a 700ms debounced `PATCH /api/quiz/attempts/:id/answers` with `{ answers: buildAnswersPayload(attempt, answers) }`, syncing `remainingSeconds` from server response and handling `409` via `finishAttempt('timer')`.
- Server-side countdown and expiry auto-submit (`finishAttempt('timer')`) remain authoritative (D-06). `finishingRef` double-submit guard stays.
- Never send or display answer keys or right/wrong breakdowns; result view shows only numeric score `scoreEarned / scoreTotal` (M6, D-07).
- CSV column headers remain English and exports keep UTF-8 BOM; one-per-student and one-per-device rules and device cookie/IP behavior stay unchanged.

## Acceptance Criteria
- **Normal:**
  - **Language & direction:** Given the built app, When a user opens `/`, `/attendance`, `/quiz`, `/ta/login`, or `/ta`, Then `<html>` has `lang="en"` and `dir="ltr"`, `<title>` is `Local Academic Assessment`, and all headings, labels, buttons, placeholders/hints, status messages, alerts, empty states, modal text, and displayed API error messages are in English with LTR layout.
  - **Student home hub:** Given a student on a lab PC, When opening `/` (or an unknown SPA path that redirects to `/`), Then Home displays the English title/subtitle and two large action cards linking to `/attendance` (`Go to Attendance`) and `/quiz` (`Go to Quiz`), with no `/ta/login` link or button and no `<HealthStatus />` widget on Home.
  - **TA login via direct URL:** Given Home has no TA login entry, When the TA opens `/ta/login` directly (or `/ta` while unauthenticated), Then the English password login form appears, valid password navigates to `/ta` (English dashboard with `HealthStatus`), and logout returns to `/ta/login` in English.
  - **One question at a time + navigator:** Given an attempt with `N` questions is started or resumed, When the exam view renders, Then exactly one question card is visible showing `Question X of N` and its points, alongside a left sidebar `Question navigator` with numbered buttons `1` through `N` in order, a three-item legend (`Current`, `Answered`, `Unanswered`), and an always-visible `Submit Exam` button in the sidebar footer.
  - **Navigation and states:** Given a student selects options (including `False` on a true/false question), When viewing the navigator, Then those questions are styled as Answered without changing the currently displayed question, only the current question's navigator button has `aria-current="step"` and the current ring, and clicking a navigator number or `Previous` / `Next` switches to exactly that single question.
  - **Submit confirmation flow:** Given an attempt in progress with both answered and unanswered questions, When the student clicks `Submit Exam` (sidebar footer or last-question primary button), Then a modal (`role="dialog"`, `aria-modal="true"`) opens showing answered and unanswered counts and clickable buttons for each unanswered question number; clicking an unanswered number closes the modal and displays that question without submitting; clicking `Cancel` closes the modal with no submission; clicking `Confirm Submit` submits once via `finishAttempt('submit')` and renders only the English numeric score view (`scoreEarned / scoreTotal`) with no right/wrong breakdown.
- **Failure:**
  - **Auth and validation errors in English:** Given a wrong TA password, unauthenticated `/api/ta/*` call, bad attendance/quiz code, unenrolled student, disabled cross-group attendance, duplicate student or device, closed session/quiz, invalid course/group/student/quiz/question data, or invalid CSV import rows, When the API is called, Then it returns the exact same HTTP status and response JSON shape as before Story 09 with an English message, and client alerts render that English message.
  - **Autosave network failure mid-exam:** Given a student changes an answer and the debounced `PATCH` cannot reach the server, When the request fails, Then the exam does not crash or change `currentIndex`, `saveState` shows the English failure text (`Save failed`), in-memory answers are kept, and `Confirm Submit` still sends all answers through `buildAnswersPayload`.
- **Edge case:**
  - **Answered-state truthiness (`False`):** Given a true/false question answered `False`, Then `isQuestionAnswered` returns `true` (never uses truthiness of `selectedBool`), the navigator marks it Answered, and autosave/submit payload sends `selectedBool: false`.
  - **Modal with 0 or all answered:** Given 0 or `N` answered questions, When the submit modal opens, Then it shows accurate `0` or `N` answered counts; when no questions are unanswered it shows `All questions are answered.` instead of an unanswered jump list, and `Confirm Submit` still works.
  - **Bounds and single-question quiz:** Given a 1-question quiz or a student on question 1 or question `N`, Then `Previous` is disabled on question 1, `Next` is disabled on question `N` (both disabled when `currentIndex` is out of bounds or while `pending` submit is in flight), `clampQuestionIndex` keeps index in `[0, N-1]`, and sidebar `Submit Exam` remains available.
  - **Low-time warning and timer expiry during modal:** Given `remainingSeconds` is `<= 60`, Then the timer box has the low-time warning class; and given the confirmation modal is open when `remainingSeconds` reaches `0`, When the timer effect fires, Then `finishAttempt('timer')` auto-submits immediately without needing modal confirmation, closes/hides the modal via attempt end, and `finishingRef` blocks any duplicate submit.
  - **Narrow viewport:** Given a browser viewport narrower than `768px`, When an attempt is active, Then the exam grid stacks with the current question panel above the navigator so students can answer immediately.

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| `plans/09-english-ui-exam-quiz.md` | New (copy of this file into repo once out of Plan mode) | Story plan per `AGENTS.md` workflow; status set to `Approved by <name> on <date>` only after `APPROVED` |
| `brief.md` | Edit | Update M9 to English LTR UI + English user-facing API errors; update Arabic UI/font/API-error assumptions; keep Western digits, offline system fonts, and CSV English headers + UTF-8 BOM assumptions |
| `plan.md` | Edit | Add D-17 superseding D-09 (and Arabic-UI notes in D-12/D-14) without deleting old rows; add roadmap row 09 (`plans/09-english-ui-exam-quiz.md`); Status values per `plan.md` (`Planning` → `Approved` → `Done`) |
| `src/client/index.html` | Edit | `<html lang="en" dir="ltr">` and `<title>Local Academic Assessment</title>` |
| `src/client/src/utils/exam.js` | New | Pure ESM helpers (no JSX, no browser globals) for question answered checks, navigator items, prev/next bounds, index clamping, unanswered indexes, timer formatting/low-time check, `buildAnswersPayload`/`extractAnswers` |
| `src/client/src/pages/HomePage.jsx` | Edit | Student hub with Attendance & Quiz cards, English text, no TA login link, no `HealthStatus` |
| `src/client/src/pages/QuizPage.jsx` | Edit | English join/result screens; replace 5-per-page pagination with one-question-at-a-time exam layout, left navigator, Prev/Next, low-time timer class, submit modal; keep autosave/timer/grading logic |
| `src/client/src/pages/AttendancePage.jsx` | Edit | English UI strings and fallback error strings (layout otherwise unchanged) |
| `src/client/src/pages/TaLoginPage.jsx` | Edit | English UI strings and fallback error strings, comment wording |
| `src/client/src/pages/TaDashboardPage.jsx` | Edit | English UI strings and error strings; keep `<HealthStatus />` and `/ta/login` redirects |
| `src/client/src/components/HealthStatus.jsx` | Edit | English health status strings |
| `src/client/src/components/AttendanceSection.jsx` | Edit | English UI strings |
| `src/client/src/components/CoursesSection.jsx` | Edit | English UI strings |
| `src/client/src/components/StudentsSection.jsx` | Edit | English UI strings |
| `src/client/src/components/EnrollmentsSection.jsx` | Edit | English UI strings |
| `src/client/src/components/QuizzesSection.jsx` | Edit | English UI strings (`True` / `False` labels remain as-is) |
| `src/client/src/components/QuizSessionsSection.jsx` | Edit | English UI strings |
| `src/client/src/components/CsvControls.jsx` | Edit | English UI strings (verify exact path after Story 07 completes) |
| `src/client/src/styles.css` | Edit | LTR table alignment (`text-align: left` instead of `right` in both `.data-table` blocks), system LTR font stack, Modern light academic theme variables/utilities, student home card styles, exam layout/sidebar/option-row/timer-low/modal styles; leave TA `.radio-label` behavior intact |
| `src/server/app.js` | Edit | English JSON 404/400 error strings (5 Arabic lines today) |
| `src/server/middleware/auth.js` | Edit | English unauthorized error string (1 Arabic line today) |
| `src/server/routes/auth.js` | Edit | English auth error string (1 Arabic line today) |
| `src/server/services/attendance.js` | Edit | English service error strings (21 Arabic lines today) |
| `src/server/services/csv.js` | Edit | English CSV validation error strings (4 Arabic lines today); headers unchanged |
| `src/server/services/csv-import-export.js` | Edit | English import/row error strings (39 Arabic lines today); CSV headers & BOM unchanged; coordinate after Story 07 is Done |
| `src/server/services/management.js` | Edit | English service error strings (17 Arabic lines today) |
| `src/server/services/quiz-runtime.js` | Edit | English runtime error strings (28 Arabic lines today); scoring/timer logic unchanged |
| `src/server/services/quizzes.js` | Edit | English quiz authoring error strings (20 Arabic lines today) |
| `tests/scaffold.test.js` | Edit | Rename Arabic shell test to English/LTR assertions (`lang="en"`, `dir="ltr"`), update `createDistFixture` HTML and exact English 404/400 message expectations |
| `tests/auth.test.js` | Edit | Update fixture HTML to `lang="en" dir="ltr"` and Arabic error expectations to exact English strings (keep all status and shape checks) |
| `tests/attendance.test.js` | Edit | Update Arabic error message assertions to exact English strings |
| `tests/courses-groups-students.test.js` | Edit | Update Arabic error message assertions to exact English strings |
| `tests/quiz-runtime.test.js` | Edit | Update Arabic error message assertions to exact English strings |
| `tests/quizzes.test.js` | Edit | Update Arabic error message assertions to exact English strings |
| `tests/exam-ui-helpers.test.js` | New | Unit tests for `utils/exam.js`, English `index.html` shell check, and no-Arabic-character scan across `src/client` and `src/server` source files |
| `README.md` | Edit (only if Story 08 README exists and mentions Arabic UI or Home TA login button) | Align hosting/user notes with English UI and `/ta/login` direct URL |

## Exact Proposed Doc Edits (Applied in Step 1)
Apply these in Step 1 of implementation so `brief.md`/`plan.md` stay consistent with code and do not disrupt Story 07 or Story 08 while they are in flight.

1. `brief.md` **M9** replacement:
   > - **M9:** English (`lang="en"`, `dir="ltr"`) interface for all application UI and user-facing messages, including API error messages. Quiz questions, MCQ options, and True/False labels (`True` / `False`) are also in English (`lang="en"`, `dir="ltr"`). (Supersedes the Arabic RTL M9 for Stories 01–08 from Story 09 onward.)
2. `brief.md` **Section 8 Assumptions** updates:
   - Replace the Western digits / Arabic fonts assumption with:
     > - `Assumption:` Standard Western digits (`0-9`) are used for IDs, codes, timers, and numeric scores; timers and scores render `dir="ltr"`. English UI uses offline Linux system fonts only (no external font CDN).
   - Replace the Arabic API errors assumption with:
     > - `Assumption:` Starting in Story 09, user-facing API error messages are returned in English (superseding the earlier Arabic API error assumption for Stories 02–08). CSV column headers stay in English and exports include a UTF-8 BOM so Excel displays non-ASCII student names correctly.
3. `plan.md` **D-17** row appended to Key Decisions (keep D-09, D-12, D-14 rows unchanged):
   > | D-17 | Full English LTR UI (`<html lang="en" dir="ltr">`) and English user-facing API errors, superseding D-09 and the Arabic-UI parts of D-12/D-14 and brief M9 (originals kept for history); student-first Home hub without TA login link; exam-style one-question-at-a-time quiz with left question navigator and submit confirmation modal | User decision on 2026-12-30 to standardize UI and messages in English LTR, present students a clean default home hub, and use an exam-style quiz layout | Arabic RTL UI and Arabic server error text from Stories 01–08; students cannot click a TA login button on Home (TA uses `/ta/login` URL directly); existing Arabic error and `lang="ar"` test assertions must be rewritten to equivalent English assertions |
4. `plan.md` **Section 5 roadmap** row appended after row `08`:
   > | 09 | As a student, I want an English LTR interface, a student-focused home page without TA login clutter, and an exam-style one-question-at-a-time quiz with a question navigator, so that taking attendance and quizzes is clear and focused; and as the TA, I want the full UI and API messages in English. | M9 (revised), M5, M6 (presentation) | `<html lang="en" dir="ltr">` and English UI + API errors across client/server; Home at `/` has Attendance & Quiz cards only (no login link, no HealthStatus); `/ta/login` still works directly; quiz shows one question at a time with clickable numbered navigator (Current/Answered/Unanswered), manual Prev/Next (no auto-advance), low-time timer warning at `<= 60s`, and submit confirmation modal with unanswered jump links; numeric score only and server timer/autosave unchanged | `plans/09-english-ui-exam-quiz.md` | Planning |

## Steps (In Order)
1. **Apply doc changes:** Update `brief.md` (M9 and the two assumptions) and `plan.md` (D-17 and roadmap row 09 with `Status: Planning` and Plan File path `plans/09-english-ui-exam-quiz.md`) exactly as specified above, after placing this file at `plans/09-english-ui-exam-quiz.md`. Confirm with user that brief update reflects their 2026-12-30 decisions. Keep story `Status:` at `Draft` until the user replies `APPROVED`, then set `Approved by <name> on <YYYY-MM-DD>` before editing code.
2. **Shell + server English strings:** Change `src/client/index.html` to `<html lang="en" dir="ltr">` with `<title>Local Academic Assessment</title>`. Translate all Arabic message values to clear, specific English in `src/server/app.js`, `middleware/auth.js`, `routes/auth.js`, and `services/{attendance,csv,management,quiz-runtime,quizzes,csv-import-export}.js` (and complete `csv-import-export` edits only after confirming Story 07's uncommitted work is merged/clean). Do not touch status codes, error object keys, SQL, timer/score logic, CSV column names, or BOM handling.
3. **Translate non-redesigned UI pages/components + base LTR CSS:** Translate all Arabic JSX strings and fallback `Error(...)` strings to English in `AttendancePage.jsx`, `TaLoginPage.jsx`, `TaDashboardPage.jsx`, and every file in `src/client/src/components/` (`HealthStatus`, `AttendanceSection`, `CoursesSection`, `StudentsSection`, `EnrollmentsSection`, `QuizzesSection`, `QuizSessionsSection`, `CsvControls`). In `styles.css`, switch base font stack to system LTR fonts, change both `.data-table th, .data-table td` `text-align: right` rules to `text-align: left`, and update directional margins to logical properties where needed. Run `npm test` after Step 2–3 string changes to find and update every old Arabic test assertion to the exact new English string (never delete/skip/weaken tests; also update `lang="ar"`/`dir="rtl"` assertions and fixtures in `scaffold.test.js` and `auth.test.js`).
4. **Create pure exam helper module:** Create `src/client/src/utils/exam.js` exporting pure functions (no React/DOM imports):
   - `LOW_TIME_SECONDS = 60`
   - `isQuestionAnswered(question, answer)` → for `question.type === 'mcq'`, `answer?.selectedOptionId != null`; otherwise (true/false), `answer?.selectedBool !== null && answer?.selectedBool !== undefined` (so `false` counts as answered).
   - `getAnsweredCount(questions, answers)` and `getUnansweredIndexes(questions, answers)` (ascending 0-based indexes).
   - `getNavigatorItems(questions, answers, currentIndex)` → `[{ index, number: index + 1, answered: boolean, isCurrent: index === currentIndex }]` (uses array position, so numbers are always sequential `1..N` even with randomized order).
   - `getPrevNextState(currentIndex, totalCount, pending = false)` → `{ canPrev: !pending && currentIndex > 0, canNext: !pending && totalCount > 0 && currentIndex >= 0 && currentIndex < totalCount - 1 }`.
   - `clampQuestionIndex(index, totalCount)` → integer clamped to `[0, totalCount - 1]` (returns `0` when `totalCount <= 0`).
   - `isTimerLow(remainingSeconds)` → `Number.isFinite(remainingSeconds) && remainingSeconds >= 0 && remainingSeconds <= LOW_TIME_SECONDS`.
   - Move `formatTimer`, `buildAnswersPayload`, and `extractAnswers` from `QuizPage.jsx` into this module and export them so `QuizPage.jsx` imports them and unit tests cover the exact payload shape.
5. **Rebuild `HomePage.jsx` as student hub:** Remove `<HealthStatus />` and the `/ta/login` anchor. Render a semantic `<main className="shell home-shell">` with a hero header (`Local Academic Assessment` `<h1>`, English subtitle about attendance and quizzes on the local network) and a responsive two-card grid (`<nav aria-label="Student actions">` or `<div className="home-grid">`): an **Attendance** card (short English description + `Go to Attendance` link to `/attendance`) and a **Quiz** card (short English description + `Go to Quiz` link to `/quiz`). Reuse the SPA click handler pattern already in `HomePage.jsx` so normal left-clicks use `navigate(...)` while modifier/middle clicks still work. Apply Modern light academic classes (`home-hero`, `home-grid`, `home-action-card`, indigo primary accent, soft shadows, visible focus outlines).
6. **Refactor `QuizPage.jsx` to exam mode:**
   - Remove `PAGE_SIZE`, `page`, `pageCount`, `visibleQuestions`, and the old pagination block. Add `currentIndex` (`useState(0)`), `showSubmitModal` (`useState(false)`), reset both on new join (`setCurrentIndex(0)`).
   - **Join view (no attempt, no result):** English title `Take a Quiz`, English subtitle, labels `Quiz code` and `Student ID` (inputs keep `dir="ltr"`/`className="ltr-input"`), submit button `Start / Resume Quiz` (`Loading...` while `pending`), secondary link `Back to Home` → `/`.
   - **Result view:** English `Quiz graded.` / score label, numeric score only `<p className="quiz-score" dir="ltr" lang="en">{result.scoreEarned} / {result.scoreTotal}</p>`. No answer review or right/wrong indicators.
   - **Active attempt view:** Use a wide exam shell (e.g., `<main className="shell exam-shell">` with inner container `max-width` ~`68rem`). Sticky top bar `.exam-topbar` shows quiz title, course code, existing small `saveState` text translated to English (`Saving...`, `Answers saved`, `Save failed`), and timer `<div className={...} dir="ltr" lang="en" role="timer" aria-label="Time remaining">` adding `.quiz-timer-low` when `isTimerLow(remainingSeconds)` is true.
   - **Two-column layout** `.exam-layout`: left `<aside className="exam-sidebar">` containing `<nav aria-label="Question navigator">`, `Questions` heading, a button grid of `getNavigatorItems(attempt.questions, answers, currentIndex)` (`type="button"`, `aria-current={item.isCurrent ? 'step' : undefined}`, `aria-label` including number and Answered/Unanswered state, classes `navigator-btn`, conditional `is-answered` and `is-current`), a legend with three swatches (`Current`, `Answered`, `Unanswered`), and footer button `Submit Exam` (`type="button"`, `className="button button-primary navigator-submit"`, `onClick={() => setShowSubmitModal(true)}`, `disabled={pending}`).
   - **Right question panel:** Render only `attempt.questions[clampedIndex]` (use `clampQuestionIndex` so an unexpected index can never render `undefined`). Show `Question {index + 1} of {attempt.questions.length}` and `{question.points} pt` in header, `.question-text`, and full-width option rows using dedicated `.exam-options` / `.exam-option` classes (not modifying TA `.radio-label` nowrap rules) with radio inputs named `question-${question.id}` and existing `setAnswer` handler (no index change on select). Add a selected visual class in React (`is-selected` when checked) so styling never relies solely on `:has()`. Below the question, render `Previous` (`disabled={!canPrev}` → `setCurrentIndex(i => clampQuestionIndex(i - 1, total))`) and `Next` (`disabled={!canNext}` → `setCurrentIndex(i => clampQuestionIndex(i + 1, total))`) plus a primary `Submit Exam` button on the last question (`index === total - 1`) that opens the modal (`type="button"`, never implicit form submit).
   - **Confirmation modal:** When `showSubmitModal && attempt`, render a backdrop + panel `role="dialog" aria-modal="true" aria-labelledby="submit-modal-title"` with heading `Submit exam?`, counts (`Answered: X of N` and `Unanswered: U`), and either clickable buttons `Question {n}` for each `getUnansweredIndexes` (onClick: `setCurrentIndex(idx); setShowSubmitModal(false);`) or `All questions are answered.` Actions: `Cancel` (`type="button"`, closes modal, disabled while `pending`) and `Confirm Submit` (`type="button"`, calls `finishAttempt('submit')`). Set the form's `onSubmit` to `event.preventDefault()` only so pressing Enter never submits accidentally; only modal `Confirm Submit` calls `finishAttempt('submit')` and timer expiry calls `finishAttempt('timer')`. Close modal automatically when `attempt` becomes `null` (after submit) — e.g., clear `showSubmitModal` inside `finishAttempt` success and guard render with `attempt &&`.
   - Keep `finishAttempt`, timer countdown effect, and 700ms autosave effect logic intact (only translating their English strings).
7. **Add exam and home styles in `styles.css`:** Modern light academic tokens (page bg `#f1f5f9`, card `#ffffff`, border `#e2e8f0`, text `#0f172a` / muted `#475569`, primary indigo `#4338ca` with hover `#3730a3`, focus ring `rgba(67, 56, 202, 0.25)`). Style `.home-hero`, `.home-grid` (`grid-template-columns: repeat(2, minmax(0, 1fr))`, 1fr below `640px`), `.home-action-card`. Style `.exam-shell` (align items start, wider container ~`68rem`), sticky `.exam-topbar`, `.exam-layout` (`grid-template-columns: 15rem minmax(0, 1fr)` with gap), `.navigator-grid` (4–5 column grid of square buttons), `.navigator-btn` states (`.is-answered` green tint/border, `.is-current` indigo outer ring + border via `box-shadow`, base white/gray), legend swatches, `.exam-option` rows (`display: flex; align-items: flex-start; gap: 0.75rem; width: 100%; padding: 0.85rem 1rem; border: 1px solid #cbd5e1; border-radius: 0.5rem; cursor: pointer; white-space: normal;` with `.is-selected` indigo tint/border and `input { margin-top: 0.2rem; }`), `.quiz-timer-low` (high-contrast amber/red background `#fee2e2`, border/text `#b91c1c`), and modal backdrop/dialog styles. Under `@media (max-width: 767px)`, stack `.exam-layout` to one column with question panel ordered first (`order: 1`) and sidebar second (`order: 2`).
8. **Add automated tests and run all checks:** Write `tests/exam-ui-helpers.test.js` per Test Plan (importing `../src/client/src/utils/exam.js` directly with Node ESM), including the no-Arabic-characters (`/[\u0600-\u06FF]/`) scan over all `.js`, `.jsx`, `.html` files in `src/client` and `src/server`. Run `npm run lint`, `npm test`, and `npm run build`, verify `dist/index.html` contains `lang="en"` and `dir="ltr"`, run the manual browser smoke steps in Test Plan against the locally started built server, and paste all real outputs and manual results into `Evidence` before requesting review. Update `plan.md` row 09 status to `Done` only after checks pass and diff is reviewed against this plan.

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal — English LTR shell & no Arabic strings left | In `tests/exam-ui-helpers.test.js`: read `src/client/index.html` and assert `lang="en"`, `dir="ltr"`, `<title>Local Academic Assessment</title>`. Recursively read every `.js`, `.jsx`, `.html` file under `src/client` and `src/server` and assert none match `/[\u0600-\u06FF]/`. Update `tests/scaffold.test.js` shell test to assert `lang="en"` and `dir="ltr"`. | `node --test tests/exam-ui-helpers.test.js` and `node --test tests/scaffold.test.js` |
| Normal / Failure — English UI & API errors with unchanged status/shape | Translate every Arabic error assertion in `tests/auth.test.js`, `tests/attendance.test.js`, `tests/courses-groups-students.test.js`, `tests/quiz-runtime.test.js`, `tests/quizzes.test.js`, `tests/scaffold.test.js` to the exact new English strings. Keep every HTTP status assertion, `deepEqual` response shape check, row-error count check, and 401/403/404/409/400 scenario. Also update `auth.test.js` `createDistFixture` HTML to `<html lang="en" dir="ltr">`. Run the full suite (includes randomization, autosave, expiry auto-grade, device locks, numeric-score-only, CSV tests). | `npm test` |
| Normal / Edge — Answer detection including `False` | Unit tests for `isQuestionAnswered`: MCQ `{}`/null `selectedOptionId` → `false`; MCQ id → `true`; T/F `{ selectedBool: true }` → `true`; T/F `{ selectedBool: false }` → `true`; T/F `{ selectedBool: null }` → `false`. `buildAnswersPayload` preserves `selectedBool: false` and sends `null` for unanswered fields across all questions. | `node --test tests/exam-ui-helpers.test.js` |
| Normal / Edge — Navigator numbering & states | `getNavigatorItems` with shuffled-id questions returns sequential `number` `1..N` matching array order, `isCurrent` true only at `currentIndex`, `answered` matching mixed answers; `getAnsweredCount` and `getUnansweredIndexes` return exact counts and ascending indexes (empty array when all answered). | `node --test tests/exam-ui-helpers.test.js` |
| Edge — Prev/Next bounds & no auto-advance | `getPrevNextState`: at index `0` of 10 → `{ canPrev: false, canNext: true }`; at index `9` → `{ canPrev: true, canNext: false }`; single question (`totalCount = 1`, index `0`) → both `false`; `pending = true` → both `false`. `clampQuestionIndex(-3, 10)` → `0`, `clampQuestionIndex(99, 10)` → `9`, `clampQuestionIndex(0, 0)` → `0`. Verify `setAnswer` in `QuizPage.jsx` only updates `answers` and never touches `currentIndex` (manual browser step confirms selecting option stays on same question). | `node --test tests/exam-ui-helpers.test.js` + manual browser check |
| Edge — Timer formatting & low-time threshold | `formatTimer(65)` → `'01:05'`, `formatTimer(0)` → `'00:00'`. `isTimerLow(61)` → `false`, `isTimerLow(60)` → `true`, `isTimerLow(1)` → `true`, `isTimerLow(0)` → `true`. Existing `tests/quiz-runtime.test.js` timer-expiry API tests still pass. | `node --test tests/exam-ui-helpers.test.js` and `npm test` |
| Build & syntax checks | Run lint (server `node --check`), full test suite, and Vite production build (compiles all JSX/CSS), then assert built `dist/index.html` has `lang="en"` and `dir="ltr"`. | `npm run lint && npm test && npm run build && node -e "const h=require('fs').readFileSync('dist/index.html','utf8'); if(!/lang=\"en\"/.test(h)||!/dir=\"ltr\"/.test(h)) process.exit(1); console.log('dist html OK');"` |
| Manual browser smoke check (no DOM runner in repo — do not skip recording results) | Start built app (`npm start` with `TA_PASSWORD` set in `.env`), open in a desktop browser on the LAN/local URL and check: (1) `/` shows 2 student cards, English text, no TA login link, no health widget; unknown path redirects to `/`. (2) `/ta/login` typed directly logs in with English UI and all TA tabs show English labels, tables aligned left, `HealthStatus` in English; logout returns to `/ta/login`. (3) Create seed quiz (MCQ + true/false, ≥6 questions, randomized) and open quiz, verify one question at a time + sidebar numbers `1..N`, click option on Q1 → stays on Q1 and button turns Answered, answer T/F with `False` → marked Answered, jump via navigator to Q5, `Previous`/`Next` work and disable at ends. (4) Reload page, re-join with same code + Student ID → saved answers restored (resume still works) in exam view. (5) Click sidebar `Submit Exam` with unanswered left → modal shows counts, click an unanswered number → jumps to that question and closes modal without submitting; reopen modal → `Cancel` keeps attempt open; reopen → `Confirm Submit` submits once and shows numeric score only. (6) Verify timer turns warning color when `<= 60s` (or unit/style verification plus short-duration test quiz with TA-set duration if supported) and auto-submits without modal at `00:00`. (7) Narrow browser window below `768px` → question panel appears above navigator. Paste observed results honestly under `Evidence` (write `Not measured yet` for anything not actually run). | Manual run against `npm start` (document each numbered item Pass/Fail in `Evidence`) |

## Risks & Rollback
- **In-flight Story 07 / Story 08 collision:** Story 07 is currently `Approved` with uncommitted changes in `src/server/services/csv-import-export.js`, and `CsvControls.jsx` originates from Story 07. Story 08 adds concurrency tests, seed script, and README. Starting Story 09 before 07 and 08 are `Done` and committed risks overwriting user work. Mitigation: confirm `git status` is clean and `plan.md` marks 07 and 08 `Done` before Step 1.
- **Many exact-string assertions across 6 test files:** `deepEqual` on `{ error }` means even minor wording differences fail tests. Mitigation: keep existing error-message constant objects in each server file and translate their values in place (minimal diff, easy to read exact strings when updating test expectations); run `npm test` immediately after server string edits and fix every mismatch by matching the exact server string without loosening assertions or changing status codes.
- **LTR switch side effects on TA tables/options:** Hard-coded `text-align: right` in `.data-table` and `white-space: nowrap` in `.radio-label` would look wrong in English LTR. Mitigation: set `text-align: left` on `.data-table` and use separate `.exam-option` classes for student options so TA quiz-authoring option rows are not broken. Verify TA tabs in manual smoke step.
- **Accidental form submission on Enter or double-click:** Wrapping the exam in `<form>` can submit on Enter if `onSubmit` calls `finishAttempt`. Mitigation: make every exam navigation/open-modal button `type="button"`, set `form onSubmit` to `preventDefault()` only, and rely on `finishingRef` (already in `QuizPage.jsx`) to block duplicate submissions.
- **No browser DOM test framework installed:** Repo has no jsdom/Playwright/Testing Library and `AGENTS.md` forbids unplanned dependencies. Mitigation: put all state/answer/navigation decisions in pure `src/client/src/utils/exam.js` covered by `node --test` unit tests, rely on Vite build + full API suite + source string scan for automation, and explicitly run and record manual browser smoke results in `Evidence` (never claim browser behavior is verified by automated tests alone).
- **Rollback:** This story makes zero database schema or migration changes and alters no API routes/shapes. To undo, `git revert` the Story 09 commit(s) (including its `brief.md` and `plan.md` doc edits), then run `npm run build && npm test` and confirm both pass.

## Done When
- [x] All acceptance criteria pass with real tests (`npm test` output pasted below)
- [x] Lint / typecheck passes (`npm run lint` output pasted below)
- [x] Build passes (`npm run build` plus `dist/index.html` `lang="en" dir="ltr"` check output pasted below)
- [x] Manual browser smoke checklist executed and honest results recorded below
- [x] Diff reviewed against this plan (no extra unrequested changes, no weakened/deleted/skipped tests, `brief.md` and `plan.md` updated as specified)
- [x] `plan.md` status updated to `Done`
- [x] Recommend starting a fresh chat session before the next story (per `AGENTS.md` rule 6)

## Evidence

### `npm run lint` (exit 0)
```text
> local-academic-assessment@0.1.0 lint
> node --check src/server/config.js && node --check src/server/db/index.js && node --check src/server/services/csv.js && node --check src/server/services/csv-import-export.js && node --check src/server/services/auth.js && node --check src/server/services/management.js && node --check src/server/services/attendance.js && node --check src/server/services/quizzes.js && node --check src/server/services/quiz-runtime.js && node --check src/server/middleware/auth.js && node --check src/server/routes/auth.js && node --check src/server/routes/management.js && node --check src/server/routes/attendance.js && node --check src/server/routes/attendance-public.js && node --check src/server/routes/quizzes.js && node --check src/server/routes/quiz-runtime.js && node --check src/server/routes/quiz-public.js && node --check src/server/routes/csv.js && node --check src/server/app.js && node --check src/server/index.js && node --check scripts/seed-synthetic.js
```

### `npm test` (exit 0)
```text
> local-academic-assessment@0.1.0 test
> node --test

✔ unauthenticated requests to all TA attendance endpoints return 401 English JSON (119.292478ms)
✔ normal attendance flow: auto code, check-in, live list, cross-group flagged (111.111638ms)
✔ failure cases: bad code, closed, not enrolled, cross-group disabled, invalid body (75.384854ms)
✔ duplicate student and duplicate device are rejected; IP rule follows session setting (81.518547ms)
✔ reopen keeps existing check-ins and allows new check-ins; invalid session IDs rejected (73.053155ms)
✔ migration 004 upgrades Story 03 DB and student ID edit cascades to attendance_checkins (2.573407ms)
✔ TA create-session validation rejects bad input and cross-course group mismatch (54.912279ms)
✔ session constants and cookie options match plain-HTTP LAN requirements (0.883604ms)
✔ createPasswordVerifier verifies exact password only and handles invalid candidates (376.687337ms)
✔ session store hashes tokens in SQLite, enforces format/expiry, and prunes lazily (2.880915ms)
✔ parseCookies handles encoding, extra equals signs, bad escapes, and prototype keys (0.179114ms)
✔ createRequireTaAuth guards all HTTP methods, attaches session, and forwards DB errors (44.218421ms)
✔ full app login, guarded session, and logout set/clear cookies and revoke server-side (41.023038ms)
✔ full app rejects bad credentials, guards /api/ta namespace, and returns English errors (214.477897ms)
✔ full app rejects forged, wrong-name, malformed, and revoked cookies with 401 English JSON (34.924769ms)
✔ session survives full DB close/reopen and createApp restart with freshly salted verifier (90.663624ms)
✔ two concurrent cookies are independent across logout and expiry; expired logout still clears (48.818861ms)
✔ src/server/index.js fails fast without TA_PASSWORD or .env (74.290714ms)
✔ src/server/index.js loads .env from cwd, authenticates with it, and shuts down cleanly (169.884576ms)
✔ 30 concurrent attendance check-ins and 30 concurrent quiz join+submits succeed without errors (297.576088ms)
✔ unauthenticated requests to all management endpoints return 401 English JSON (110.52779ms)
✔ normal lifecycle: courses, groups, students, different groups per course, edits and transfer (99.89224ms)
✔ validation rejects bad fields, non-object bodies, and bad path IDs in English (91.845699ms)
✔ uniqueness conflicts and cross-course group rejection produce no writes (73.5003ms)
✔ migration 003 upgrades a Story 02 database with a live session atomically and idempotently (2.909711ms)
✔ student ID edit cascades across all courses; duplicate target ID rolls back completely (60.88555ms)
✔ unauthenticated requests to all TA CSV endpoints return 401 English JSON (110.825469ms)
✔ roster CSV import creates/updates students and enrollments atomically and idempotently (90.044752ms)
✔ roster CSV import reports all row errors and writes nothing (78.220899ms)
✔ roster CSV rejects missing/invalid headers, duplicate enrollment, and mismatched email owner (68.176895ms)
✔ question CSV import replaces all questions in row order with MCQ and True/False (61.614947ms)
✔ question CSV import reports row errors atomically and blocks quizzes with sessions (61.135556ms)
✔ attendance CSV export includes BOM, headers, cross-group flag, and formula-safe cells (59.034981ms)
✔ quiz grades CSV export includes BOM, headers, attempts, and empty-session headers (55.476534ms)
✔ isQuestionAnswered handles MCQ, true, and false selections correctly (0.582954ms)
✔ navigator uses sequential numbers and accurate answered/current states (0.474057ms)
✔ prev/next bounds and index clamping protect exam navigation (0.14029ms)
✔ timer formatting and low-time threshold (0.079249ms)
✔ answer payload and extractAnswers preserve false and unanswered nulls (0.167929ms)
✔ client HTML shell declares English language and LTR direction (0.205727ms)
✔ client and server runtime sources contain no Arabic UI or error strings (5.752693ms)
✔ unauthenticated requests to all TA quiz session endpoints return 401 English JSON (146.722166ms)
✔ normal runtime: session join, no answer keys, autosave, submit numeric score only, TA results (100.109475ms)
✔ randomization differs per student/attempt and resume preserves original order and answers (84.586997ms)
✔ expiry lazy grading, late edits, close auto-submits in-progress, and blocks new joins (82.948951ms)
✔ failure cases: bad body/code/IDs, unauth student, device and IP locks, invalid answers (73.993016ms)
✔ migration 006 upgrades existing Story 05 DB, is idempotent, and student ID edit cascades (51.141979ms)
✔ quiz sessions require at least one question; IP toggle allows same-IP different-device (58.991031ms)
✔ unauthenticated requests to all TA quiz endpoints return 401 English JSON (144.893374ms)
✔ normal quiz authoring flow: create/edit/delete quiz and MCQ/TF questions (113.119645ms)
✔ quiz validation failures return English 4xx and do not create partial data (81.247016ms)
✔ quiz and question edits/deletes are blocked once a quiz session exists (63.847399ms)
✔ migration 005 upgrades an existing Story 04 database and is idempotent; delete cascades questions/options (2.402082ms)
✔ loadConfig returns defaults and rejects invalid env values (1.639385ms)
✔ initDb enables WAL, foreign_keys, busy_timeout, schema_migrations, and is idempotent (5.22826ms)
✔ initDb upgrades an existing Story 01 database without losing rows and stays idempotent (3.420352ms)
✔ initDb throws clearly when DB_PATH points to an existing directory (0.393905ms)
✔ app serves health JSON, static assets, SPA HTML, and 404/400 JSON errors (74.000001ms)
✔ createApp fails closed when passwordVerifier is missing or invalid (3.35152ms)
✔ app returns 503 JSON on DB error and 404 JSON when client build is missing (17.01229ms)
▶ app error handler returns English JSON for 500, hidden non-5xx, and exposed non-5xx errors
  ✔ generic error without status returns 500 English JSON and logs without password (4.762433ms)
  ✔ non-5xx with expose === false returns generic English message (4.773531ms)
  ✔ non-5xx without expose === false surfaces err.message (4.355714ms)
✔ app error handler returns English JSON for 500, hidden non-5xx, and exposed non-5xx errors (16.585742ms)
✔ client HTML shell declares English language and LTR direction (0.137932ms)
ℹ tests 65
ℹ suites 0
ℹ pass 65
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1235.639734
```

### `npm run build` + built `dist/index.html` check (exit 0)
```text
> local-academic-assessment@0.1.0 build
> vite build

vite v8.4.6 building client environment for production...
transforming...
✓ 30 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.42 kB │ gzip:  0.28 kB
dist/assets/index-C30416nx.css   12.72 kB │ gzip:  3.14 kB
dist/assets/index-2aOVh3sq.js   284.22 kB │ gzip: 80.30 kB

✓ built in 93ms
dist html OK
```

### Manual browser smoke checklist (real headless Chromium via locally installed Python Playwright, no repo dependencies added; built app started with `npm start` against a temporary seeded SQLite DB in `/tmp/opencode`)
1. **Home hub / English LTR / unknown redirect / Attendance & Quiz cards:** PASS — `<html lang="en" dir="ltr">`, title `Local Academic Assessment`, exactly 2 cards (`Attendance` → `/attendance`, `Quiz` → `/quiz`), no `/ta/login` link, no health status text; `/unknown-path` redirected to `/`; both student pages rendered in English.
2. **TA login via direct URL / English dashboard:** PASS — wrong password showed `Incorrect password.`; valid login reached `/ta` with `Server and database are ready.`, all 6 tabs showed English headings, all computed `.data-table th` alignments were `left`, logout returned to `/ta/login`.
3. **Exam mode / navigator / no auto-advance / `False` answered / Prev-Next bounds:** PASS — 7-question randomized quiz displayed exactly one `.exam-question-card` with `Question 1 of 7`, sidebar buttons `1..7`, legend (`Current`, `Answered`, `Unanswered`), sidebar `Submit Exam`; selecting an option on Q1 kept `Question 1 of 7` and marked button 1 Answered with sole `aria-current="step"`; answering `False` on a true/false question marked it Answered; navigator jump to Q5 and Previous/Next worked; Previous disabled on Q1, Next disabled on Q7, with last-question `Submit Exam` present.
4. **Reload / resume:** PASS — after 700ms autosave, reloading `/quiz` and rejoining with the same code + Student ID restored answered numbers `[1, 3]` in the exam view.
5. **Submit confirmation modal / numeric score only:** PASS — sidebar `Submit Exam` opened `role="dialog" aria-modal="true"` showing answered and unanswered counts; clicking an unanswered jump button closed the modal and showed that question; `Cancel` kept the attempt open; `Confirm Submit` graded once and showed only `2 / 15` with no answer review or `Correct` breakdown.
6. **Low-time warning + expiry auto-submit:** PASS — on a 1-minute quiz, timer started at `01:00` with `.quiz-timer-low`; with the confirmation modal open, expiry auto-submitted without extra confirmation and showed `0 / 1`.
7. **Narrow viewport (<768px):** PASS — at `600px` width, `.exam-question-area` bounding box y=`153` was above `.exam-sidebar` y=`511`.

### Diff review against this plan
- `git diff --check`: clean (no whitespace errors).
- 34 modified tracked files + 3 new files (`plans/09-english-ui-exam-quiz.md`, `src/client/src/utils/exam.js`, `tests/exam-ui-helpers.test.js`), matching the Files to Create / Change table; `README.md` updated to English LTR UI and `/ta/login` direct URL.
- No DB schema/migration, HTTP status code, JSON key, grading, randomization, autosave timing, device/IP lock, CSV header/BOM, or test-deletion/skip/weakening changes; existing Arabic error assertions were rewritten to exact English equivalents, keeping all status/shape assertions.
- `brief.md` M9 + two assumptions and `plan.md` D-17 + roadmap row 09 match the approved plan.
- `plan.md` row 09 status updated to `Done` after these checks.
