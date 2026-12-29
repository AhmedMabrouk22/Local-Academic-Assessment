# Case Study: Local Academic Assessment

## Outcome
Delivered a lightweight LAN-hosted web app (Stories 01-08, Done) for a single TA to run lab attendance and auto-graded quizzes for college courses with per-course groups (M1-M8, and M9 as delivered in Stories 01-08 per D-09: Arabic RTL UI with English/LTR assessment content). It runs on a Linux/Node.js laptop, serves a local React UI over LAN, stores data in local SQLite, and supports code-based attendance/quiz flows with one-per-student and one-per-device limits, randomized quiz order, and numeric score only.

**Measured / evidence (completed plans):**
- G1 (concurrent LAN reliability): Automated local 30-client concurrency test passed with zero errors/timeouts (Story 08 evidence: 30 attendance check-ins + 30 quiz join+submits; 58 tests passing total). Real 30-lab-PC LAN dry run: **Not measured yet**.
- G2 (grading turnaround): Server grades on submit/expiry and returns numeric score only (Stories 06, 08). Latency baseline: **Not measured yet**.
- G3 (hosting simplicity): One-command start, local/LAN URL printout, and Linux/firewall/setup docs (Stories 01, 08). Setup-time baseline: **Not measured yet**.

## Problem & Users
- **Problem (brief.md):** TAs need a simple way to record lab attendance (including cross-group attendance) and run auto-graded MCQ/true-false quizzes across ~30 lab PCs. Manual/paper or internet-dependent tools are slow/unreliable (Assumption).
- **Users:** TA (hosts/manages) and students (join by code + Student ID from lab PCs over LAN) (M2-M6).

## Scope
**Built (MVP, Stories 01-08):**
- M1/M3: Courses, per-course groups, student records (name/ID/email), enrollments (Story 03).
- M2: Single TA password auth protecting `/api/ta/*` management routes (Story 02, D-04/D-10/D-11).
- M4: Code-based attendance sessions, optional cross-group attendance, one submission per student and per device (Story 04).
- M5/M6: Quiz authoring + live runtime (MCQ/true-false), countdown timer, autosave, server-authoritative auto-submit/expiry, randomized question/MCQ option order, numeric score only, no answer-key leakage (Stories 05-06).
- M7: CSV import (rosters/enrollments, quiz questions) and CSV export (attendance, quiz grades) with row-level validation and formula-safe output (Story 07).
- M8: Local Node.js + React + SQLite app, LAN startup/URL printout, synthetic seed, 30-client concurrency test, Linux hosting docs (Stories 01, 08).

**Not built (brief.md out of scope):** Multiple TA accounts, answer breakdowns, student passwords/registration, cloud/internet dependency, manual/essay grading, native apps, LMS/email integrations, OS-level proctoring.

## Key Decisions & Trade-offs
| ID | Chosen | Why | Trade-off |
|---|---|---|---|
| D-01 | SQLite (`node:sqlite`, WAL) over PostgreSQL/JSON files | Zero extra DB server, native in Node v26.15.1, relational integrity for ~30 clients (Story 01/08). | No multi-server horizontal write scaling / full Postgres features. |
| D-02 | React + Vite static build served by Node.js over Next.js/SSR | One local process, offline static UI, matches React preference (Story 01). | No SSR/meta-framework conventions. |
| D-03 | Express over raw Node HTTP | Simple routing/middleware/static handling (Story 01). | Small dependency vs zero-dependency HTTP layer. |
| D-04/D-10 | Single TA password from env (`TA_PASSWORD`), built-in `scrypt` verification + SQLite-backed session cookie; fail-fast startup; no default/fallback password | Simple single-TA auth, no secrets in git, server-side logout/revocation (Story 02). | Password change requires env edit + restart; no in-app password change/multi-TA/SSO. |
| D-11 | Protect TA APIs under `/api/ta/*` with one `requireTaAuth` mount; student APIs outside `/api/ta`; simple client routing (no router dependency) | Future TA routes protected by construction; student endpoints not blocked accidentally (Story 02). | No router-library loaders/nested-route conventions. |
| D-12 | Defer login brute-force rate limiting (Story 02) | Avoid NAT/Vite-proxy IP ambiguity/lockout complexity; rely on `scrypt` + password minimum + uniform 401 errors (Story 02). | Online password guessing not per-IP throttled (accepted MVP risk). |
| D-05 | Hybrid device lock: persistent browser cookie + optional client IP check (configurable per session) | Cookie works behind shared NAT; optional IP adds deterrence where LAN IPs are distinct (Stories 04, 06). | No hardware fingerprinting; cookie clearing/incognito still possible (mitigated by IP option + one-per-student rule). |
| D-06 | Server-authoritative quiz timer + autosave + automatic expiry grading | Prevents client clock tampering; grades saved answers on disconnect/expiry (Story 06). | More server-side state/logic than client-only timer. |
| D-07 | Never send answer keys to student browser; return numeric score only | Prevents network-response cheating; matches M6 (Story 06). | No offline/client-side grading or answer review. |
| D-08/D-16 | Atomic/validate-all CSV import (JSON `{csv}` body, no multipart dep), row errors returned (cap 200), replace-all question import; formula-safe CSV export with UTF-8 BOM | No partial writes, full fix list in one pass, deterministic question re-import, safer spreadsheet output (Story 07). | Larger JSON payloads than multipart; no partial import; replace deletes existing questions before reinsert in one transaction. |
| D-09 | Arabic RTL UI (`lang="ar"`, `dir="rtl"`) with isolated English/LTR for questions/options/IDs/timers/scores (no i18n library) | Matched original Stories 01-08 UI requirement with zero extra deps (Stories 01-08). | No runtime language switcher. |
| D-13 | Editable Student ID with `ON UPDATE CASCADE` on dependent records | Supports M3 ID edits while preserving linked enrollment/attendance/quiz history (Stories 03, 06). | Future tables must also cascade; TA must fix external records if ID changes. |
| D-14 | English `code` + English `name` for courses/groups | Uniform identifiers for CSV/UI workflows; consistent with LTR isolation (Story 03). | TA enters course/group names in English inside Arabic UI. |
| D-15 | System-generated attendance codes + explicit reopen (attendance) | Avoids code collisions/typing issues; supports accidental close while preserving check-ins (Story 04). | No custom attendance code. Quiz sessions used generated codes and no reopen (Story 06). |

## What Changed or Went Wrong
- **Execution order changed:** Story 08 was planned/executed before Story 07 by explicit user request, despite roadmap order (recorded in Story 08 plan: "ordering deviation"). Lesson: if order changes, record it explicitly so evidence/dependencies stay traceable.
- **Known limitation accepted:** Login brute-force rate limiting was deferred (D-12), leaving online guessing unthrottled per IP. Accepted for the trusted-LAN MVP trade-off.
- **Not measured yet:** Real 30-lab-PC LAN dry run, grading-latency baseline, and setup-time measurement are **Not measured yet** (G1-G3). G1 concurrency evidence is automated local testing only (Story 08).

## Verification
- **IDs referenced (all exist):** M1-M8, M9, G1-G3, D-01-D-16, Story 01-08 (`brief.md`, `plan.md`, `plans/01-08*.md`).
- **Sources used only:** `brief.md`, `plan.md`, `plans/01-08*.md`; git log used only to confirm Stories 01-08 were built.
- **Rules check:** No invented facts/benchmarks/interviews; unmeasured items marked `Not measured yet`; includes honest issue/lesson.
