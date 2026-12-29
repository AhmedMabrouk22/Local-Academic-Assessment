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
