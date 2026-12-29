# REPLICATE.md

Self-contained guide to replicate this project’s workflow and setup from scratch. Grounded only in files present in this repository (`AGENTS.md`, `brief.md`, `plan.md`, `plans/_template.md`, `plans/01-*.md`–`plans/09-*.md`, `case-study.md`, `README.md`, `package.json`, `.env.example`, `.gitignore`).

## 1. Quick Overview

**What this setup achieves (verified):** A lightweight, LAN-only Node.js + React + SQLite web app for a single TA to run code-based attendance and auto-graded MCQ/true-false quizzes for ~30 lab PCs. The workflow uses a brief → high-level plan → one-story-at-a-time plans → evidence-backed implementation → case study, with hard rules against invented facts and unverified claims.

**Exact file/folder tree to create (workflow skeleton + this project’s verified shape):**

```text
.
├── AGENTS.md                  # core rules for any AI assistant (required)
├── brief.md                   # single source of truth (confirmed before planning)
├── plan.md                    # high-level architecture, decisions (D-xx), risks, ordered stories
├── case-study.md              # written last, from verified files only
├── README.md                  # setup/hosting/verification docs
├── package.json
├── package-lock.json
├── .env.example               # committed template (no secrets)
├── .env                       # local only, gitignored (never commit)
├── .gitignore
├── vite.config.js
├── data/                      # runtime SQLite DB (gitignored)
├── dist/                      # built React assets (gitignored)
├── plans/
│   ├── _template.md           # per-story plan template
│   └── XX-short-name.md       # one approved plan per story (e.g. 01-scaffold-lan-server.md)
├── scripts/
│   └── seed-synthetic.*       # synthetic/dummy data only (no real records)
├── src/
│   ├── server/
│   │   ├── index.*            # server entry point / LAN startup
│   │   ├── app.*              # web server setup, middleware, routes, static UI serving
│   │   ├── config.*
│   │   ├── db/                # SQLite connection, schema/migrations, data access
│   │   ├── middleware/        # TA auth guard, device tracking, error handling
│   │   ├── routes/            # API endpoints
│   │   └── services/          # core logic (grading, timer, CSV, etc.)
│   └── client/
│       ├── index.html
│       └── src/
│           ├── pages/         # student + TA views
│           ├── components/    # shared UI pieces
│           ├── utils/
│           └── styles.css
└── tests/                     # automated tests (unit/API/concurrency as needed)
```

Notes (verified): `data/`, `dist/`, `.env`, `*.db`, `*.csv` are gitignored; `node_modules/` is gitignored. The `src/` shape above reflects this project’s actual structure; adapt names to the project while keeping the workflow files the same.

## 2. Core Rules

Ready-to-save files:

### `AGENTS.md`
````markdown
# AGENTS.md

Rules for any AI assistant working in this repository.

## Workflow (Follow in Order)

1. **Brief first:** Do not plan or code until `brief.md` is filled and confirmed by the user.
2. **High-level map:** Keep the overall scope, simple architecture, decisions, and ordered story list in `plan.md`. Do not write detailed code plans for future stories here.
3. **One story at a time (Plan before code):**
   - Pick the next story from `plan.md`.
   - Copy `plans/_template.md` to `plans/XX-short-name.md` and fill it in.
   - **STOP** and wait for the user to reply `APPROVED`.
   - Only after approval, update `Status:` to `Approved by <name> on <date>` and start editing code.
4. **Build & verify:** Implement only what the approved plan lists. If the plan turns out to be wrong, stop, update the plan, and ask for approval again.
5. **Review:** Before marking a story done, check the diff against the plan, run all checks, and paste real output under `Evidence` in the story plan.
6. **Fresh context:** Recommend starting a new chat session before moving to the next story.
7. **Case study last:** Write `case-study.md` strictly from `brief.md`, `plan.md`, and completed `plans/*.md`.

## Hard Rules

- **Never invent facts:** No made-up stats, interviews, benchmarks, or results. Write `Assumption:` or `Not measured yet`.
- **Never claim it works without running it:** Always show real test/build/lint output.
- **Keep scope tight:** Do not add dependencies, abstractions, or extra features not in the approved plan.
- **Protect tests:** Never delete, skip, or weaken a test to make a build pass.
- **Keep secrets out:** Never commit secrets, API keys, or real personal data.
- **Record real trade-offs:** Whenever you choose between real alternatives, add a short `D-xx` entry in `plan.md`.

## Self-Check Before Finishing Any Phase

- [ ] Everything traces back to `brief.md` (no unrequested scope).
- [ ] Every assumption is explicitly labeled `Assumption:`.
- [ ] No placeholder text (`TBD`, `TODO`) left in approved docs.
- [ ] Commands and test outputs shown are real.
````

## 3. Workflow

### End-to-End Flow

| Phase | What happens | Exit signal |
|---|---|---|
| Discovery | Discuss the problem, users, constraints, and scope before touching files. Capture unknowns as assumptions. | User says `READY` |
| Brief | Fill `brief.md` as the single source of truth (problem, users, must-haves, out of scope, constraints, success measures, stack/commands, assumptions). | User confirms brief (`Status: Confirmed`) |
| High-Level Plan | Write `plan.md`: architecture, folder structure, key decisions (`D-xx`), risks, ordered story roadmap. No detailed future-story code plans. | User says `APPROVED` |
| Story Loop | Execute one story per fresh session (see below). | Story marked `Done` with real evidence |
| Case Study | Write `case-study.md` strictly from `brief.md`, `plan.md`, and completed `plans/*.md`. No invented numbers/results. | Case study reflects only verified evidence |

### Per-Story Loop

| Step | Action | Exit signal |
|---|---|---|
| 1. Pick | Pick the next `Todo` story from `plan.md` (respect order/risk unless the user explicitly reorders; record deviation). | Story selected |
| 2. Analyze | Read relevant code/docs. Discuss existing code, constraints, and trade-offs. Do not code. | User says `GO PLAN` |
| 3. Plan | Copy `plans/_template.md` to `plans/XX-short-name.md`. Fill goal, acceptance criteria (normal/failure/edge), files, <= ~8 steps, tests, risks/rollback. | User says `APPROVED` |
| 4. Approve | Set plan `Status:` to `Approved by <name> on <YYYY-MM-DD>`. | Status updated |
| 5. Execute | Implement only approved steps. Work one step at a time. Run relevant checks after each step. Make one git commit per step (small, reviewable). If the plan is wrong, stop, update plan, get approval again. | User says `NEXT` (or equivalent) per step |
| 6. Verify | Run all required checks (lint/test/build as applicable). Paste real output under `Evidence` in the story plan. Optionally review `git diff` against the plan. | Evidence recorded |
| 7. Close | Update story status in `plan.md` to `Done`. Recommend a fresh session for the next story. | Story `Done` |

### Adding a New Feature

1. **Scope check:** Confirm the feature traces to `brief.md`. If not in scope, update `brief.md` first and get confirmation.
2. **Decision:** If there is a real alternative, add a `D-xx` entry in `plan.md` (never delete old decisions; supersede them).
3. **Roadmap:** Append a new ordered story to `plan.md` with covers/acceptance/plan file/status.
4. **Execute:** Run the Per-Story Loop (new fresh session, plan first, approval before code).

### Hard Rules

- Plan before code. No implementation until the story plan is `APPROVED`.
- No invented facts/numbers. Use `Assumption:` or `Not measured yet`.
- No unverified claims. Do not claim it works without running it; show real output.
- Tight scope. No unapproved dependencies, abstractions, or extra features.
- Protect tests. Never delete, skip, or weaken a test to make a build pass.
- One commit per step (small, reviewable commits during story execution).
- No secrets. Never commit secrets, API keys, real passwords, or real personal data.

## 4. Templates

### `brief.md`
````markdown
# Project Brief

**Project Name:** <name>
**One-Liner:** <one sentence describing what it is and who it is for>
**Status:** Draft <!-- Confirmed only after user confirmation -->

## 1. The Problem
<What problem exists, for whom, and why it matters. Label unknowns as `Assumption:`.>

## 2. Target Users
- **<User type>:** <what they need to do>

## 3. Must-Haves (First Release / MVP)
- **M1:** <must-have>
- **M2:** <must-have>

## 4. Out of Scope (Not Building Now)
- <explicitly excluded item>
- `Assumption:` <excluded item that was inferred>

## 5. Constraints & Limits
- **C1:** <constraint>
- **C2:** `Assumption:` <constraint inferred from context>

## 6. Success Measures
- **G1:** <measure> / Baseline: Not measured yet / Target: <target>
- **G2:** <measure> / Baseline: Not measured yet / Target: <target>

## 7. Tech Stack & Commands
- **Platform:** <platform>
- **Frontend / UI:** <stack or `Assumption:`>
- **Backend / API:** <stack or `Assumption:`>
- **Database / Storage:** <stack or `Assumption:`>
- **Testing:** <stack or `Assumption:`>
- **Install:** `<command>` (verified or mark as planned)
- **Lint / Typecheck:** `<command>` (verified or mark as planned/not configured)
- **Test:** `<command>` (verified or mark as planned)
- **Build:** `<command>` (verified or mark as planned)

## 8. Assumptions
- `Assumption:` <assumption>
````

### `plan.md`
````markdown
# Project Plan & Roadmap

**Status:** Draft <!-- Approved by <name> on <YYYY-MM-DD> -->

> This file holds the **big picture** only. Detailed files, steps, and test cases live inside `plans/XX-name.md` and are written one story at a time.

## 1. High-Level Architecture
<1 short paragraph: how the system runs, major components, key boundaries.>

## 2. Folder Structure
```text
<planned/actual high-level tree>
```

## 3. Key Decisions
Add an entry only when there was a real alternative. Never delete old decisions; supersede them.

| ID | Decision | Why | What We Gave Up |
|---|---|---|---|
| D-01 | <chosen option> over <alternative> | <reason> | <trade-off> |

## 4. Risks
| Risk | Likelihood | Mitigation / Early Check |
|---|---|---|
| <risk> | Low/Medium/High | <mitigation> |

## 5. Story / Feature Roadmap (Build Order)
Order by value and risk. Build **one story per chat session**.

| # | Story | Covers | Acceptance Criteria (short) | Plan File | Status |
|---|---|---|---|---|---|
| 01 | As a <user>, I want ..., so that ... | M1 | <short acceptance> | `plans/01-short-name.md` | Todo |

Status values: `Todo` | `Planning` | `Approved` | `Done`
````

### `plans/_template.md`
````markdown
# Story XX: <Title>

**Status:** Draft <!-- Change to: Approved by <name> on <YYYY-MM-DD> ONLY after approval -->
**Covers:** M1 / G1
**Session:** Start a fresh session for this story.

## Goal
What the user can do when this story is finished (1–2 sentences).

## Acceptance Criteria
- **Normal:** Given ..., When ..., Then ...
- **Failure:** Given ..., When ..., Then ...
- **Edge case:** Given ..., When ..., Then ...

## Files to Create / Change
| File | Action (New / Edit) | Why |
|---|---|---|
| | | |

## Steps (In Order)
Keep to ~8 steps max. If bigger, split the story into two.
1. 
2. 
3. 

## Test Plan
| Criterion | Test Description | How to Run |
|---|---|---|
| Normal | | |
| Failure | | |
| Edge case | | |

## Risks & Rollback
What could break and how to undo it safely.

## Done When
- [ ] All acceptance criteria pass with real tests
- [ ] Lint / typecheck passes
- [ ] Build passes
- [ ] Diff matches this plan (no extra unrequested changes)
- [ ] `plan.md` status updated to `Done`

## Evidence
Paste real command output here after building.
````

### `case-study.md`
````markdown
# Case Study: <Project Name>

## Outcome
<What was delivered. Separate measured evidence from unmeasured items.>
- **Measured / evidence:** <real command/test output references, file references>
- **Not measured yet:** <anything not actually measured>

## Problem & Users
- **Problem:** <from brief.md; label assumptions>
- **Users:** <from brief.md>

## Scope
**Built:**
- <what was actually built, mapped to M/G/D/story IDs>

**Not built:**
- <explicit out-of-scope / not-built items>

## Key Decisions & Trade-offs
| ID | Chosen | Why | Trade-off |
|---|---|---|---|
| D-01 | <chosen> | <why> | <trade-off> |

## What Changed or Went Wrong
- <real issue/deviation/limitation; if none, say so explicitly>
- <lesson learned>

## Verification
- **IDs referenced:** <list M/G/D/Story IDs that exist in source docs>
- **Sources used:** `brief.md`, `plan.md`, completed `plans/*.md` (and git log only for confirmation if needed)
- **Rules check:** No invented facts/benchmarks/interviews; unmeasured items marked `Not measured yet`.
````

## 5. Stack & Lessons Learned

### Verified Stack (from `brief.md`, `package.json`, `README.md`)
- **Platform:** Linux laptop host serving browser clients over LAN (Node `v26.15.1`, npm `11.21.3` recorded in brief).
- **Frontend:** React 19 + Vite 8 (`@vitejs/plugin-react`), built into static assets served by Node.js (no external CDNs).
- **Backend:** Node.js + Express 5.
- **Database:** SQLite via built-in `node:sqlite` `DatabaseSync` (local file, WAL mode; runtime DB gitignored).
- **Testing:** Node.js built-in test runner (`node --test`).
- **Config:** `.env` (gitignored) loaded by server; `.env.example` committed as template.

### Exact Verified Commands (from `package.json` / `README.md`)

| Purpose | Command | Notes (verified) |
|---|---|---|
| Install | `npm install` | Installs dependencies from `package.json` / lockfile. |
| Lint | `npm run lint` | Runs `node --check` on an explicit list of server/script files (see `package.json`). |
| Typecheck | *(not configured)* | No `typecheck` script exists in `package.json`. |
| Test | `npm test` | Runs `node --test` (includes unit/API/concurrency tests; concurrency test uses ephemeral port + temp SQLite DB). |
| Build | `npm run build` | Runs `vite build` (outputs to `dist/`). |
| Dev (server) | `npm run dev:server` | `node --watch --watch-path=src/server --watch-kill-signal=SIGTERM src/server/index.js` |
| Dev (client) | `npm run dev:client` | `vite` |
| Dev (both) | `npm run dev` | Starts watched server + Vite together. |
| Start (production/LAN) | `npm start` | `node src/server/index.js` (build UI first for real lab use). |
| Seed synthetic data | `npm run seed` | Resets target DB and inserts dummy data only. |

**Verified setup sequence (README):**
```bash
cp .env.example .env
# Edit .env and set a strong private TA password (minimum 8 characters)
npm install
npm run build
npm start
```

### Lessons Learned / Gotchas (verified)

1. **TA password is mandatory and fail-fast.** `TA_PASSWORD` must be set in `.env` (minimum 8 characters). The server fails fast on bad/missing config; there is no default/fallback password. Changing `TA_PASSWORD` requires restarting the server. Never commit `.env` or real credentials. (README, D-10)
2. **Seed resets the DB (including sidecar files).** `npm run seed` resets the target SQLite database file (`DB_PATH`, default `data/app.db`) and its SQLite sidecar files, then inserts obvious dummy records only. Use `DB_PATH=/tmp/... npm run seed` to avoid touching a real local DB. Never put real student names/IDs/emails/passwords in seeds, tests, or git. (README)
3. **Lint is an explicit file list; no typecheck script.** `npm run lint` uses `node --check` on explicitly listed files in `package.json` (not ESLint, no TS typecheck). When adding/renaming server or script files, update the lint script or new files can be missed. (package.json)
4. **Record execution-order deviations.** Story 08 was executed before Story 07 by explicit user request despite roadmap order; this was recorded in the story plan/case study. If order changes, document it so evidence and dependencies remain traceable. (case-study, Story 08 plan note)
5. **"Not measured yet" stays honest.** Automated local 30-client concurrency tests passed (G1 evidence), but real 30-lab-PC LAN dry run, grading-latency baseline, and setup-time measurement were not measured. Login brute-force rate limiting was deferred (D-12). Do not present these as measured/solved. (case-study, D-12)

*End of REPLICATE.md*
