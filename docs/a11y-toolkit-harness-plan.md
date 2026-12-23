# Plan — run the Hyland a11y-toolkit alongside our Playwright evidence capture

Status (2026-12-24): **Phases 0 to 3 are built and in PR 882; Phase 1b (git hooks) is not built; CI is out
of scope.** Everything is **opt-in**: no git hook runs an accessibility scan, and no steps file calls
`h.a11yCheck` yet, so nothing runs automatically today. Each phase's section ends with what was and was not
verified; no evidence run has reached `verdict pass` on the author's machine. Text below the results blocks
is the original proposal and may describe intent rather than what exists.

## Goal

Whenever a feature is developed and its Playwright evidence is captured (`npm run beta:evidence`,
`scripts/collect-evidence/`), an accessibility check of **the same screens, in the same run** is
produced as well, so that the developer or AI agent does not run a separate tool by hand. **Today** that
holds only for a steps file that calls `h.a11yCheck` (opt-in; none does yet).

## What already exists (this changes the plan)

`docs/accessibility.md` already defines **four layers with exactly one owning layer per concern**:

| Layer            | Entry point                                             | Verdict it owns                                  |
| ---------------- | ------------------------------------------------------- | ------------------------------------------------ |
| Static templates | `npm run a11y`                                          | angular-eslint template rules                    |
| axe at runtime   | `npm run beta:evidence -- phase-6-a11y`                 | WCAG 2.1 AA conformance (the published number)   |
| a11y-scout       | `npm run a11y:scan -- surfaces\|states\|modes\|journey` | keyboard traps, focus, reflow, AI content checks |
| Manual           | —                                                       | everything automation cannot decide              |

Consequences:

1. **a11y-scout from the toolkit is already integrated** (`a11y/`, `a11y.yml`). We are not adding
   it; we are changing _when_ it runs (per feature, not per phase) and possibly _what drives it_.
2. **The new, genuinely different tool is the Audit CLI** (`@hylandsoftware/a11y-audit`): a scored,
   per-flow report with the template line for each finding and Claude Code fixes. Under the
   one-owner rule it **must not own a verdict**. It is an observation / triage aid, like Storybook's
   a11y panel. If it disagrees with phase-6, phase-6 is investigated, not overridden.
3. **Engine pins collide.** a11y-scout is pinned to axe-core 4.13.0 (`a11y/versions.mjs`), our
   phase-6 to 4.14.1 (`scripts/beta-harness/axe-engine.mjs`), and one `node_modules` holds one
   version. The Audit CLI is installed globally and ships its own Playwright 1.65.1 and axe-core
   4.14.1 (seen in `a11y-audit doctor`), so it does not collide with the repo, and its engine happens
   to match phase-6. Keep it out of `package.json` and the lockfile.
4. **Node 26 vs our Node 24.** The Audit CLI needs Node 26; the repo is pinned to 24 (Angular 22
   refuses 26). It must run as a separate process under its own Node, never inside the harness
   process.

## Decision to make first

The user's intent is "run **along with** the Playwright scripts". There are two integration shapes,
and they differ a lot:

|                                         | A. Piggy-back on our harness steps                                                                                   | B. Let the Audit CLI drive its own recording                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| How                                     | Our step files already log in and visit screens. After each `h.screenshot()` also run an a11y scan on the same page. | The Audit CLI records a flow once (codegen) and replays it.     |
| Fits "runs with every evidence capture" | Yes                                                                                                                  | No — the recording is manual and the replay is a second browser |
| Same screens as the evidence            | Guaranteed                                                                                                           | Only if someone recorded the same flow                          |
| Tool used                               | a11y-scout core / axe (programmatic)                                                                                 | Audit CLI                                                       |
| Verdict risk                            | Must respect the one-owner rule                                                                                      | Observation only                                                |

**Recommendation: A for the per-feature check; B kept as an optional deeper review a developer runs for
a feature (Phase 3). Feeding B's replay from our step files was dropped: the CLI only creates audits from
its own recording.** Do not try to make the Audit CLI the per-run harness; its design is interactive.

## Phases

### Phase 0 — spike (half a day, answers the open questions)

- Can a11y-scout core be called with an existing `Page` (no `@playwright/test` fixture)? Our steps are
  plain `.mjs` scripts using `createHelpers(page, outDir, recorder)` from
  `scripts/beta-harness/helpers.mjs`, not `@playwright/test` tests, so the
  `@hylandsoftware/a11y-scout-playwright` `a11y.scanPage()` fixture does not apply directly. _(verify)_
- Can the Audit CLI replay an existing Playwright spec, or only its own generated one? Its replay is
  `.a11y-audit/<slug>/tests/*.a11y.spec.ts` with injected checkpoints. _(verify)_
- Does the global Node 26 CLI run cleanly against `localhost:4200` with our session injected
  (`a11y/session.mjs` already does this for scout)?
- Output of the spike: a one-page note appended here, and a go/no-go on shape A.

#### Phase 0 results (2026-12-23)

Run in a scratch folder outside the repo, Node 26.15.1, `@hylandsoftware/a11y-scout@0.5.0`,
`@hylandsoftware/a11y-scout-playwright@0.3.3`, `@playwright/test@1.65.1`. Nothing in the repo changed.

1. **a11y-scout can scan a plain Playwright `Page`: YES.** The library API is
   `scanPage({ page: PageDriver, url, level, llm })` and `createPlaywrightPageDriver(page)` is exported
   from `@hylandsoftware/a11y-scout`. A 25-line `.mjs` script with no `@playwright/test` fixture scanned
   `http://localhost:4200/` in about 34 s (with LLM calls; 3 to 11 s in mock mode, see 3) and returned 7 findings (axe 3, keyboard 1, content-quality 3),
   50 passes and 44 inapplicable rules. So our `.mjs` step files can call it. Shape A is feasible.
2. **Audit CLI replaying an existing spec: PARTLY.** Its audit spec is an ordinary Playwright spec that
   imports `test` from the CLI's own `runtime/fixtures` and calls
   `a.checkpoint(id, name, { auto, keyboard })`. A spec of ours could do the same. But it imports by the
   CLI's install path, needs the `A11Y_RUN_DIR`, `A11Y_FEATURE_DIR` and `A11Y_AUTH` environment, and
   cannot be combined with `apps/nuxeo-ui-e2e/src/fixtures.ts`'s own `test` (the same two-`test`-objects
   problem `a11y/fixtures.ts` documents). Coupling to CLI internals makes shape B fragile. Keep it
   optional, as planned.
3. **Session injection against our app: YES, once the session is injected the way `a11y/session.mjs`
   does.** With `npm run beta:backend` up, a second run set `sessionStorage['agentic_ui_nuxeo_session']`
   (basic session built from `NUXEO_USER` / `NUXEO_PASS`) in an init script. `/#/dashboard` and
   `/#/browse` both stayed on the real route, the stored session was kept and the page text never said
   Anonymous. Mock provider, signed in:

   | Route          | Scan time | Findings               | Passes |
   | -------------- | --------- | ---------------------- | ------ |
   | `/#/dashboard` | 3.5 s     | 4 (axe 3, keyboard 1)  | 50     |
   | `/#/browse`    | 11.3 s    | 16 (axe 9, keyboard 7) | 55     |

   `httpCredentials` alone does **not** sign in: that attempt rendered as Anonymous, which is what the
   identity guard (NXSAT-643) exists to reject. The helper must inject the session and verify the
   identity, not trust a 200. Reuse `a11y/session.mjs` rather than copying it again.

   Not verified: the adoption and identity checks of `a11y/session.mjs` were not run, only the visible
   text and the stored session were checked. These scans ran against the dev server already on :4200,
   which the NXSAT-912 session later identified as `ng serve` of another worktree (`goofy-moore-e4859c`),
   not of this branch and not of main, so they say nothing about either.

   **Correction (same day).** This section first read `/#/browse` as `color-contrast` blockers that
   disagreed with phase-6, and called `/#/dashboard`'s `aria-valid-attr-value` a blocker. Both were
   misreadings. scout emits axe's `incomplete` results (axe could not decide) with the severity a
   violation would get and `requiresHumanReview: true`. Split by that flag, on the same server:
   `/#/dashboard` is 2 confirmed (`region`, severe) and 1 needs review (`aria-valid-attr-value`); `/#/browse`
   is 2 confirmed (`region`, severe) and 7 need review (`color-contrast`, `aria-valid-attr-value`). That
   explains the disagreement with phase-6, which counts violations only. It is a reading of the scout source
   and of two scans, not a re-measurement of phase-6. `h.a11yCheck` now counts the two apart.

Findings that change the plan:

- **Node 26 is required by the published packages** (`engines: >=26 <27`). Our harness runs on Node 24, so
  the scan must run in a **separate Node 26 child process**, not inside the harness process.
- **Our `a11y/` runs hand-distributed `a11y-scout@0.3.0` tarballs; the registry now serves 0.5.0** under
  `@hylandsoftware/*`. Moving to the registry removes the "downloaded from SharePoint" caveat in
  `docs/accessibility.md` but is a re-measurement (engine and rules change), so it is its own task.
- **Real LLM calls happen by default, and `A11Y_HAIP_MOCK=1` does not stop them.** Provider detection
  (`detectProvider`) is: explicit `A11Y_LLM_PROVIDER`, then Bedrock if `AWS_PROFILE` is set (and no
  `HAIP_API_KEY`) or `CLAUDE_CODE_USE_BEDROCK=1`, then `A11Y_HAIP_MOCK=1`, then HAIP. Any developer with
  `AWS_PROFILE` set (this machine has it) is silently sent to Bedrock: paid calls, page content leaving
  the machine. Two spike runs did this before the cause was found. Only `A11Y_LLM_PROVIDER=mock` forces
  mock. The helper must set that on the child process itself, never rely on the developer's shell, and
  report "AI review: not run". An opt-in flag may allow a real provider. Some `fix-html` calls also
  failed (`Colon expected at position ...`) under Bedrock.
- **Scan time is per page** (3.5 to 11 s in mock mode, about 34 s with LLM calls). Per-screen scanning in every
  evidence run needs a switch for cheap axe-only versus full, and `keyboard: false` /
  `focusChecks: false` exist for that.

Go / no-go: **go on shape A**, with the Node 26 child process and mock-by-default.

### Phase 1 — `h.a11y()` helper in the evidence harness (shape A)

- Add an opt-in helper next to `h.screenshot()` in `scripts/beta-harness/helpers.mjs`, e.g.
  `await h.a11yCheck('<screen name>')`. It runs the scan on the current page and writes findings next
  to the screenshot in the evidence folder and into `manifest.json` / `INDEX.md`.
- Reuse `a11y/session.mjs`, `a11y/surface.mjs` (settle wait, error-state classes) rather than
  re-implementing them.
- Findings are **recorded as observations**, never as a failing check, until a baseline exists
  (same stance `a11y/` takes today with `failOnBlockers: false`).
- Tool lives under the same removable-folder discipline as `a11y/` (`docs/accessibility.md`,
  "Removing this").
- Add self-tests with a deliberate violation to prove the check can go red
  (CLAUDE.md: "a gate is not evidence until you have seen it fail on purpose").

#### Phase 1 results (2026-12-23) — built, partly verified

Built: `scripts/beta-harness/a11y-check.mjs` (the scan), `h.a11yCheck(name, options?)` in `helpers.mjs`,
an "a11y observation" line in `phase-runner.mjs`'s `INDEX.md`, the `_template.mjs` reference line and
`npm run beta:a11y-check-selftest`. Not committed.

Decisions, each with a control in `a11y-check.selftest.mjs` that goes red when it is broken:

- Observation only: findings are recorded on the step and written to `NN-name.a11y.json`; they never
  fail the run and never count in `totals.checks`.
- Mock LLM unless `ai: true` / `A11Y_AI=1`, set explicitly on the provider rather than read from the shell.
- Keyboard walk off unless `keyboard: true` / `A11Y_KEYBOARD=1`, because it presses keys mid-flow.
- Not installed, or any version other than `0.5.0`: a visible "not covered" note, never a silent pass.
  A scan that throws: a failed check.
- Runs in the harness process on Node 24; the Node version and scout version are written with each result.

Verified: 14 controls pass (12 with a fake scout; 2 against the real engine, where a page with an
image without `alt` and a nameless button is reported for `image-alt` and `button-name`, and the fixed
page is not). Breaking the provider default and the keyboard default turned 3 controls red. `npm run
review:guardrails` passes. `package-lock.json` is untouched and `--no-save` installs one axe-core
(4.14.1). The finding landed in `INDEX.md` and `manifest.json` in a real runner run.

**Not verified: a clean end-to-end run.** On this machine the identity guard rejects every run,
including the existing `phase-0-baseline` (the app sends `GET /nuxeo/login.jsp` and
`GET /nuxeo/agentic-ui/` without `Authorization`; `/agentic-ui-config/*.json` return 404). It happens on
the dev server that was already on :4200 and on one started from this worktree on :4300, so it is the
local Nuxeo (probably missing the agentic-ui config package), not this change. Until that is fixed, no
`h.a11yCheck` run can reach `verdict pass`.

Open after Phase 1:

- `h.a11yCheck` is not yet used by any steps file; Phase 2 adds it to the skill and template guidance.
- The self-test is an npm script, not a gate in `verify-gate.mjs`: a gate whose real-engine half skips
  when scout is not installed would be a control that quietly never runs.
- The scan mutates nothing but takes 3 to 11 s per page; use it on the screens a feature adds.
- Pre-existing, not touched: `helpers.mjs` and `phase-runner.mjs` are not Prettier-clean at HEAD, and
  `helpers.mjs:437` has an ESLint `no-empty-function` error.

### Phase 2 — wire it into the AI workflow

- `.cursor/skills/capture-phase-evidence/SKILL.md` and `_template.mjs`: add "call `h.a11yCheck` on every
  new screen and state your feature adds" to the rules, then `npm run mirror:agents`
  (the `agent-mirror` gate fails otherwise).
- `scripts/collect-evidence/` per-ticket runner: same helper, since the helper contract is a superset.
- Feature definition of done in `AGENTS/05-test-standards.md`: new screens list their a11y observations
  in the PR evidence.

#### Phase 2 results (2026-12-23) — done, guidance only

Changed (all text or rendering; no new scan behaviour):

- `.cursor/skills/capture-phase-evidence/SKILL.md`: optional install line (scout added to the single
  `--no-save` command, which keeps the pinned axe), a new section 3 "Accessibility observation:
  `h.a11yCheck`" with six rules, `a11yCheck` in the helper list, and a "Common problems" row. Mirrored to
  `.claude/` and `.agent/` with `npm run mirror:agents`; `agent-mirror` check passes.
- `.cursor/skills/build-feature/SKILL.md`: the 5b row points new surfaces at `h.a11yCheck`.
- `AGENTS/05-test-standards.md`: "Accessibility evidence for a new screen", which puts the observation
  lines and the `_not covered:_` lines in the PR description and forbids "no accessibility findings"
  unless the scan ran.
- `scripts/beta-harness/README.md`: the optional install and an "Accessibility observation" section.
- `scripts/collect-evidence/story-runner.mjs`: the per-ticket runner already shared `createHelpers`, so
  `h.a11yCheck` works there and `manifest.json` carries the step's observations; `STORY.md` now renders the
  same `a11y observation` line. Only a syntax check was run on that edit, not a ticket run.

Verified: `npm run mirror:agents` then `check` pass, `review:guardrails` passes, the assertion audit
exits 0, and ESLint reports nothing in the lines this phase changed (the file has older
`no-empty-function` errors).

Not done: no real steps file uses `h.a11yCheck` yet, so nothing instructs an agent more strongly than the
skill text, and nothing fails a PR for omitting it. That would be a gate, which Phase 2 deliberately is not.

### Phase 3 — optional deep review with the Audit CLI (shape B)

- A script `npm run a11y:audit -- <ticket>` that: checks Node 26 is available via nvm, starts nothing
  itself, runs `a11y-audit` in generic mode with `--repo .` against a running app, and points the
  report at the evidence folder. Document the manual sign-in/record steps.
- If the spike shows replay can reuse our step's navigation, generate the audit spec from the step
  file instead of recording.
- Reports go to `~/Desktop/agentic-ui-evidence/...` like other evidence, never into the repo.
  (`.a11y-audit/` is git-ignored by the tool; confirm in a real checkout.)

#### Phase 3 results (2026-12-23) — launcher built, the interactive part not run

Built (uncommitted): `scripts/a11y-audit.mjs`, `scripts/a11y-audit.selftest.mjs`, `npm run a11y:audit`
and `npm run a11y:audit-selftest`, plus a README section and one line in the evidence skill.

- `check` reports Node 26, the CLI, the app and Nuxeo, with the fix for each miss. `new` launches the
  interactive wizard. `rerun <ticket>` runs headless (`--ci`). `export <ticket>` copies the report out.
- Decisions, each with a control that goes red when broken (two were broken on purpose): the CLI runs
  under Node 26 found by explicit path, never the shell's `node`; Claude steps are off unless
  `--with-claude`, and `--ai-fixes` is separate; `--mode generic --repo <root>` always; `new` passes no
  `--feature` (the CLI would resume instead of create); ticket ids that could escape a folder are refused;
  export copies only `report/`, never `auth.json` (the signed-in session) or the recording.
- Starts nothing: no Docker, no dev server.

Findings:

- **Correction to Phase 0:** I reported that the Audit CLI's Claude steps cost about $0.40 in the demo. That
  was wrong. The demo runs `mockClaude` with a scripted `demoScript`, so it spends nothing, and
  `--no-claude` is forced for it anyway. Real audits do call Claude Code in the refine and troubleshoot
  steps, so the default-off launcher stands, but the cost of a real audit is unmeasured.
- **The replay cannot reuse our step files** in any supported way: audits are created by the wizard from a
  hand recording, and `new` takes no flags for the URL or flow. The "generate the audit spec from the
  step file" idea in this phase is dropped, not deferred. Our evidence steps and the Audit CLI stay
  separate.
- `.a11y-audit/` carries its own `.gitignore` containing `*` (seen in a real run), so audits and sessions
  cannot be committed. The harness still depends on the tool writing it.

Verified: 10 controls pass; `check` finds Node 26.15.1, the CLI, the app and Nuxeo on this machine;
`rerun` on a missing audit starts the real CLI under Node 26, reports "No audit", creates nothing in the
repo and exits non-zero; invalid ids and a missing report exit 2. Guardrails, the assertion audit and
ESLint pass, and the agent mirror check passes.

Not verified: `new` (needs a display and a person), a real `rerun` or `export` of a real audit through the
launcher, and Windows (`nvm` and the CLI's location differ there; `A11Y_AUDIT_NODE` is the override).

### Phase 1b — code scan as a git pre-hook

> **Status: not implemented.** `.husky/pre-commit` still only runs `npx lint-staged` (formatting) and
> `.husky/pre-push` still only runs `npm run review:guardrails`. No hook runs `npm run a11y` or any
> accessibility scan. What follows is the proposal, kept so the decision can be made.

"Code scan" here means the **static template layer** (`npm run a11y`, `scripts/a11y-scan.mjs`): it is
the only layer that needs no browser, backend or Node 26, so it is the only one that can run before a
commit. It judges against `tools/a11y/baseline.json` ("no new violations"), exits 0/1/2, and takes
seconds.

Current hooks: `.husky/pre-commit` runs `npx lint-staged`; `.husky/pre-push` runs
`npm run review:guardrails`.

- **pre-commit:** add a `lint-staged` entry for `*.html` that runs the template scan, so it only fires
  when a template is staged. Check whether `scripts/a11y-scan.mjs` can take file arguments; if it only
  scans the whole tree, run it unscoped (seconds) and only when an `.html` is staged.
- **pre-push:** add `npm run a11y` as a backstop for commits made with `--no-verify` or from tools that
  skip pre-commit. Keep it after `review:guardrails` so a guardrail failure is reported first.
- Not in hooks: axe at runtime, a11y-scout and the Audit CLI. They need the app and Nuxeo up, run for
  minutes, and the Audit CLI needs Node 26 and a token. They run via the evidence harness (Phase 1) and
  CI (Phase 4).
- Prove it goes red: stage a template with a deliberate violation (for example an `<img>` without
  `alt`) and confirm the hook rejects it. Then confirm `git commit` on an unrelated change is unaffected.
- Care with the baseline: a hook that fails on debt nobody owns gets bypassed
  (`scripts/a11y-scan.mjs` header documents this). Keep the baseline verdict; do not switch to `--all`.

### Phase 4 — CI: out of scope

Decision: this runs **on every developer's machine**, not in CI. `a11y.yml` stays as it is. Nothing in
this plan adds a CI job, and no CI-only secret or Node 26 runner is needed. If CI is wanted later, the
observation-to-gate promotion (per rule class, with a baseline, as phase-6 did) is the way in.

### Local setup for every developer

What reaches every developer once merged, because it is tracked in the repo (all of it opt-in):

- Git hooks: `package.json` has `"prepare": "husky"`, so `npm install` wires `.husky/pre-commit` and
  `.husky/pre-push` for everyone. **Neither runs a scan today** (see Phase 1b), so this is the route a
  hook would take if Phase 1b is built, not coverage that exists.
- The evidence-harness helper (Phase 1) ships in `scripts/beta-harness/`. A developer gets observations
  with the screenshots **only when the steps file calls `await h.a11yCheck(...)`**; none does yet, and the
  scan is skipped with a visible note unless scout is installed with `--no-save`.

What needs a one-time install per machine, and why it cannot be automatic:

| Need                                  | Why                                                                         | How                                                                                                                                    |
| ------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Node 26 beside Node 24                | the Audit CLI requires 26, the repo is pinned to 24                         | `nvm install 26`; never change `.nvmrc`                                                                                                |
| `@hylandsoftware/a11y-audit` globally | kept out of `package.json` and the lockfile                                 | `npm i -g` with the `@hylandsoftware` scope and a `read:packages` token                                                                |
| Token                                 | GitHub Packages rejects unauthenticated installs (401 seen in this session) | developers already need `SATORI_GH_READONLY_TOKEN` for the repo install; verify it also reads the toolkit package before relying on it |
| Chromium for the CLI                  | first use downloads it                                                      | `a11y-audit doctor`                                                                                                                    |
| Claude Code CLI                       | used by the CLI's refine and fix steps                                      | already part of this team's tooling; `--no-claude` otherwise                                                                           |

Deliver this as one command, `npm run a11y:setup` (**not built**; `npm run a11y:audit -- check` covers the Audit CLI half), that **checks and reports, installs only what the
developer confirms**: Node 26 present, the CLI installed and at the expected version, token able to
read the package, `a11y-audit doctor` green, and prints the exact fix for each miss. It must not store
or echo a token. Missing optional pieces (the Audit CLI) must **not** block commits or pushes: any hook (not built,
Phase 1b) would need only the static scan, which uses repo dependencies.

Failure modes to design out:

- A developer without Node 26 or the token must still be able to commit, push and run the evidence
  harness. The Audit CLI is optional and a skipped step says "not installed", never a silent pass.
- Wrong Node on `PATH`: the wrapper script runs the CLI under Node 26 explicitly (via nvm) rather than
  relying on the shell's current version, and refuses if the Node 24 app server shares the terminal.
- Version drift between machines: the setup script pins the expected CLI version, the same way
  `axe-engine.mjs` pins axe, so two developers do not produce different reports.
- Windows: the repo supports Windows (`windows-gate.yml`). nvm, the global install path and the TUI
  need checking there before promising it. _(verify)_

## Risks and what we will not claim

- Neither tool is a conformance assessment (the toolkit's own warning). Evidence says "these checks
  ran on these pages and found N", nothing more.
- AI findings are suggestions; empty AI output in mock mode means _not measured_ (already documented).
- Running two axe engines on one page can produce two disagreeing counts. Per the one-owner rule the
  phase-6 number is the published one; anything else is a cross-check.
- The Audit CLI invokes Claude Code during refine/replay (about $0.40 for the demo). Budget it before
  making it routine; `--no-claude` disables it.
- Token handling: the `@hylandsoftware` install needs a `read:packages` token. Never commit it;
  CI already has `registry-auth.yml`.
- Scope: modals, upload, dark mode and login are already listed in `docs/accessibility.md` as not
  covered. A per-feature helper is the first thing that can reach feature-specific dialogs.

## Open questions for the owner

1. Is shape A (scan inside our evidence run) acceptable, given the Audit CLI is then secondary?
2. Should per-feature a11y output be allowed to fail a PR, or stay observation-only for now?
3. Who owns the baseline and the triage when a11y-scout/Audit CLI disagree with phase-6?
