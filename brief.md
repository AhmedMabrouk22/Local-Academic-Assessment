# Project Brief

**Project Name:** Local Academic Assessment
**One-Liner:** A lightweight local-network (LAN) web app hosted on a TA's laptop for ~30 college lab PCs to handle code-based attendance (with optional cross-group attendance) and randomized, auto-graded MCQ and true/false quizzes with instant scores.
**Status:** Confirmed

## 1. The Problem
College TAs running lab sessions across ~30 lab PCs in multi-group courses need to record attendance (including students temporarily attending a different group) and administer auto-graded MCQ and true/false quizzes where a student's assigned group can vary by course. Assumption: Without a lightweight local tool, TAs either spend lab time on manual/paper attendance and grading (slow, error-prone, delayed feedback) or depend on external internet/cloud tools that may be unreliable or restricted inside college lab networks.

## 2. Target Users
- **Teaching Assistants (TAs):** Host the app on their laptop; manage courses, groups, student records (name, ID, email), attendance sessions, and quizzes.
- **College Students:** Connect from ~30 lab PCs over the LAN to check in to code-based attendance sessions and complete auto-graded quizzes.

## 3. Must-Haves (First Release / MVP)
- **M1:** Support courses with multiple groups where a student's assigned group can differ per course.
- **M2:** Single-TA authentication (one TA login/password) protecting management views.
- **M3:** TA management of student records: add and edit student records (name, ID, email).
- **M4:** Open code-based attendance sessions with optional cross-group attendance, enforcing one submission per student and one submission per device per session.
- **M5:** Open code-based auto-graded quizzes supporting multiple-choice (MCQ) and true/false questions, with a countdown timer and auto-submit on expiry, enforcing one submission per student and one submission per device per quiz.
- **M6:** Randomize question order and option order per quiz attempt, and display only the instant numeric score upon submission (no right/wrong answer breakdown).
- **M7:** CSV import (student rosters and quiz questions) and CSV export (attendance sheets and quiz grades).
- **M8:** Lightweight Node.js web app hosted on a Linux laptop and accessible over the LAN by ~30 concurrent lab PCs.
- **M9:** English (`lang="en"`, `dir="ltr"`) interface for all application UI and user-facing messages, including API error messages; quiz questions, MCQ options, and True/False labels (`True` / `False`) are also English (`lang="en"`, `dir="ltr"`). (Supersedes the Arabic RTL M9 for Stories 01–08 from Story 09 onward.)

## 4. Out of Scope (Not Building Now)
- Multiple TA accounts / per-course permissions (single TA for MVP).
- Showing right/wrong answer breakdowns to students after submit (numeric score only in MVP).
- Student account registration, passwords, or PINs (`session/quiz code + Student ID` with one-per-student and one-per-device limits for MVP).
- Cloud hosting or internet-dependent features (`Assumption:` strictly LAN-hosted on a single Linux laptop for MVP).
- Manual/open-ended/essay/file-upload quiz question grading (only MCQ and true/false requested).
- `Assumption:` Native desktop or mobile apps (browser-based web app only).
- `Assumption:` LMS integrations (e.g., Moodle, Canvas, Blackboard) and automated email sending.
- `Assumption:` OS-level exam proctoring or lockdown browser features.

## 5. Constraints & Limits
- **C1:** Hosted on a Linux laptop running Node.js (local environment: Node `v26.15.1`, npm `11.21.3`) and accessed over a local network (LAN) without requiring internet access.
- **C2:** Must comfortably serve ~30 concurrent college lab PCs.
- **C3:** Must be lightweight to run on a standard laptop.
- **C4:** `Assumption:` Student records include personal data (name, ID, email); real student data and secrets must never be committed to version control.

## 6. Success Measures
- **G1:** Concurrent LAN reliability / Baseline: Not measured yet / Target: ~30 lab PCs can submit attendance and quizzes concurrently without errors or timeouts.
- **G2:** Quiz grading turnaround / Baseline: Not measured yet / Target: Instant numeric score shown immediately on submission or timer expiry.
- **G3:** Hosting simplicity / Baseline: Not measured yet / Target: Runs locally on the Linux laptop with minimal setup and serves clients over the LAN address.

## 7. Tech Stack & Commands
- **Platform:** Linux laptop host serving browser clients over LAN
- **Frontend / UI:** React (`Assumption:` built into static assets with Vite and served locally by Node.js, no external CDNs)
- **Backend / API:** Node.js (`v26.15.1` installed) (`Assumption:` Express HTTP server)
- **Database / Storage:** SQLite (`Assumption:` built-in `node:sqlite` `DatabaseSync` with WAL mode, stored in a local file excluded from git)
- **Testing:** `Assumption:` Node.js built-in test runner (`node --test`)
- **Install:** `npm install` (planned — repo not scaffolded yet)
- **Lint / Typecheck:** `npm run lint` (planned — configured in Story 01)
- **Test:** `npm test` (planned — configured in Story 01)
- **Build:** `npm run build` (planned — configured in Story 01)

## 8. Assumptions
- `Assumption:` "Local Academic Assessment" (the folder name) is the working project name.
- `Assumption:` No internet connection is needed at runtime; all UI assets are served locally with no external CDNs.
- `Assumption:` The app serves over plain HTTP on the trusted lab LAN (no TLS certificate setup required for MVP).
- `Assumption:` One-submission-per-device enforcement uses a server-issued browser token/cookie alongside client IP tracking per session/quiz (exact trade-off for shared NAT vs. cookie clearing will be recorded in `plan.md`).
- `Assumption:` TAs can create/edit courses and groups and enroll students into a specific group per course (in addition to adding/editing student records).
- `Assumption:` Student ID uniquely identifies a student across courses.
- `Assumption:` Cross-group attendance toggles whether students enrolled in another group of the same course can check in, and records both their assigned group and the session they attended.
- `Assumption:` Question order and MCQ option order are randomized per student attempt; true/false options stay fixed (`True` / `False`) unless requested otherwise.
- `Assumption:` Countdown timer is configured per quiz session and enforced server-side (auto-submitting/grading when time runs out, plus a live countdown in the browser); TAs can also manually open and close sessions/quizzes.
- `Assumption:` In-progress quiz selections are saved/submitted automatically when the timer expires so partial answers are graded accurately.
- `Assumption:` CSV import covers student rosters and quiz questions (MCQ and true/false), and CSV export covers attendance sheets and quiz grades; exact column formats will be defined during story planning.
- `Assumption:` Data is persisted locally in a single-file database (e.g., SQLite) so records survive restarts.
- `Assumption:` Only synthetic/dummy student data will be used in code, tests, and demos; real student records stay out of git.
- `Assumption:` Standard Western digits (`0-9`) are used for IDs, codes, timers, and numeric scores; timers and scores render `dir="ltr"`. English UI uses offline Linux system fonts only (no external font CDN).
- `Assumption:` Starting in Story 09, user-facing API error messages are returned in English (superseding the earlier Arabic API error assumption for Stories 02–08). CSV column headers stay in English and exports include a UTF-8 BOM so Excel displays non-ASCII student names correctly.
