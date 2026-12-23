---
name: capture-phase-evidence
description: Capture verified image evidence for a step or phase of Nuxeo-Satori-UI using the Playwright phase harness — write an assertion-bearing steps file, run it against the dev server, and produce a screenshot report (manifest.json plus INDEX.md with inlined images) that exits non-zero if any check fails. Use when asked to capture evidence, take before/after screenshots, prove a change works, produce artifacts for a PR or Confluence page, or record a Beta phase outcome.
---

# Capture phase evidence

Evidence exists to let a reviewer disbelieve you and be proved wrong. A folder of
screenshots does not do that; screenshots tied to assertions do.

Harness: `scripts/beta-harness/` (see its README). For single-JIRA-ticket bug
work use `npm run evidence:collect` instead — same helper contract, ticket-shaped
output.

## Prerequisites

```bash
node -e "require.resolve('@playwright/test')" 2>/dev/null && echo available || echo missing
# if missing (deliberately untracked, so CI installs stay unaffected). One command, because a
# later --no-save install removes an earlier one; the axe pair is pinned (scripts/beta-harness/axe-engine.mjs):
npm install --no-save @playwright/test @axe-core/playwright@4.14.0 axe-core@4.14.1 && npx playwright install chromium

# optional, only to use h.a11yCheck (section 3). Same single command plus scout, which bundles the same
# axe-core 4.14.1, so phase-6-a11y still accepts the install:
npm install --no-save @playwright/test @axe-core/playwright@4.14.0 axe-core@4.14.1 @hylandsoftware/a11y-scout@0.5.0

export NUXEO_USER=<user> NUXEO_PASS=<password>   # required — there is no default
npm run beta:backend     # start nuxeo + nuxeo-opensearch, wait for the REST API
npx nx serve nuxeo-ui    # separate terminal, must be running
```

**The credentials have no default.** Unset, `beta:backend` exits **2** (precondition not met),
and so does `beta:evidence` for any steps file that needs them, before a browser opens — fix the
environment, not the code. A steps file that needs no backend says so with
`export const skipHttpCredentials = true` and runs without them;
`git grep -l skipHttpCredentials scripts/beta-harness/steps` lists which do.

**`phase-6-a11y` refuses any axe engine but the pinned one**, also with exit 2 and before it
scans: an engine moved by an unpinned install changed the published WCAG verdict with no commit.
Reinstall with the line above. Every `beta:evidence` manifest records `playwright`,
`axeCorePlaywright` and `axeCore` under `environment`; quote them with any accessibility verdict.
a11y-scout pins 4.13.0, so its preflight refuses this install, and this one refuses its install.

**Check the backend before diagnosing selector failures.** A stopped container
produces a dozen scattered "selector not visible" reds that read exactly like
broken components. `npm run beta:backend -- --check` answers it in a second, and
`EVIDENCE_ENSURE_BACKEND=1` makes the runner do it for you.

The one exception is `phase-0-no-backend`, which requires the backend to be
**down** — it proves the app degrades gracefully without one. With Nuxeo running it
correctly reports `precondition-not-met`, and that is not a failure to fix.

## 1. Write the steps file

Copy `scripts/beta-harness/steps/_template.mjs` to
`scripts/beta-harness/steps/<phase-id>.mjs`.

```js
export default async function run(page, h) {
  h.step('Document list shows the Last Contributor column');
  await h.login();
  await h.goTo('/#/browse');
  await h.expectVisible('document list rendered', 'nxs-document-list');
  await h.expectText('Last Contributor column present', 'nxs-document-list', 'Last Contributor');
  await h.screenshot('document-list-columns');

  h.step('Health');
  h.expectNoConsoleErrors();
}
```

Helpers: `step`, `screenshot`, `check`, `note`, `requirePrecondition`,
`expectVisible`, `expectText`, `expectNoConsoleErrors`, `a11yCheck`, `goTo`, `goToDoc`,
`login`, `baseUrl`.

If the steps file only makes sense in a particular environment, say so in the first
step and abort rather than asserting into a mismatch:

```js
h.requirePrecondition(
  'Nuxeo is unreachable',
  probe?.status() !== 200,
  'a backend IS available — run phase-0-baseline instead',
);
```

Verdict becomes `precondition-not-met` and the exit code is **2**. That is not a
defect and not something to iterate on. A `phase-0-no-backend` run once recorded
"9 of 13 checks failed" — about auth guards and login rendering — when the single
cause was that Nuxeo happened to be up. Acting on those reds means editing a
working auth guard.

For something a run deliberately does not cover, use `h.note(text)`, never
`h.check(name, true)`. A check that cannot fail certifies nothing and inflates the
total; notes render as `_not covered:_` and stay out of the count.

## 2. Five rules that make a capture count

1. **Every step records at least one check.** The runner fails a run with zero
   checks on purpose.
2. **Assert the claim, not the pulse.** "`nxs-document-list` is visible" proves
   the app booted. "The first row is a folder and the Version column reads 1.0"
   proves the phase delivered something.
3. **Capture the failure paths too.** If the phase adds an error state, drive it
   and photograph it. Reviewers ask about those first.
4. **Finish with `expectNoConsoleErrors()`.** It catches the regressions a
   screenshot cannot show.
5. **A screenshot's name must match what it shows.** The runner hashes every shot
   and reports how many distinct images the run actually produced. In one Phase 2
   bundle, sixteen shots were ten pictures — `07-manifest-relabels-nav.png` was
   byte-identical to the default-manifest shot and showed a collapsed icon rail
   with no labels on it at all. If two shots come out identical, either change what
   is on screen before capturing, or rename the shot to what it really depicts and
   let the DOM check carry the claim.

## 3. Accessibility observation: `h.a11yCheck`

Every screen or state a feature **adds** gets one, where its screenshot is taken:

```js
await h.screenshot('create-dialog-open');
await h.a11yCheck('create-dialog-open');
// the step that ends a flow can also walk the keyboard: await h.a11yCheck('final', { keyboard: true });
```

It scans the page the step is showing and writes `NN-<name>.a11y.json` beside the screenshot. `INDEX.md`
gets an `_a11y observation:_` line, and `manifest.json` keeps the findings on the step.

Rules, each of which a control in `a11y-check.selftest.mjs` proves:

1. **An observation, not a verdict.** Findings never fail the run and never count in `totals.checks`.
   `phase-6-a11y` owns the WCAG verdict (`docs/accessibility.md`: one owning layer per concern). Do not
   quote a finding count as conformance. A finding that disagrees with phase-6 is triaged against it.
   The line reports **confirmed** findings apart from **need review** ones: scout turns axe's
   `incomplete` results (axe could not decide, such as a partly obscured background or a dialog still
   fading in) into findings with a violation's severity. Do not call a need-review item a blocker, and do
   not add the two together; say "N confirmed, M need review".
2. **Mock AI.** The helper sets the mock provider itself, because a11y-scout otherwise picks Bedrock
   whenever `AWS_PROFILE` is set and sends page content to a paid model. Pass `{ ai: true }` only when
   asked. The step records "AI content review not run": an empty content-quality list is not measured.
3. **Keyboard walk is off by default.** It presses real keys and can close the dialog the next screenshot
   should show. Turn it on only for the step that ends a flow.
4. **Settle first.** Call it after the screenshot's wait, not before: a scan of a loading spinner
   reports the spinner.
5. **Not installed is not a pass.** Without scout (or with another version than `0.5.0`) the step carries
   a `_not covered:_` note with the install line. Say so in your report; do not write "no a11y findings".
6. **Never `h.check` on the result.** Asserting `total === 0` turns an unowned, baseline-less number
   into a gate. If a finding is real, fix it or raise it; if it needs a gate, that is a separate decision.

Report the observation lines and the counts honestly, including the `_not covered:_` lines next to them.

For a per-flow review of a feature (scored report, findings traced to the template line), the developer can
run `npm run a11y:audit -- check`. It needs Node 26, a global install and a hand-driven recording, so it is
a developer's step, not an agent's: say that it is available, do not run `new` yourself.

## 4. Run

```bash
npm run beta:evidence -- <phase-id>
```

Output in `$AGENTIC_UI_EVIDENCE_DIR/beta/<phase-id>/<timestamp>/`:

- `NN-*.png` numbered by step
- `*.webm` video of the run
- `manifest.json` — steps, checks, environment, `screenshotAudit`, verdict
- `INDEX.md` — narrative report with images inlined, ready to paste into a PR

Exit code 0 means every check passed. Non-zero means the phase is not done —
treat it exactly like a failing test.

Read the **Screenshot audit** section of `INDEX.md` before quoting an image count.
It lists any shots that came out byte-identical. The run fails outright only if
_every_ shot is the same image; otherwise duplicates are reported and it is on you
to justify or fix them. `EVIDENCE_STRICT_SCREENSHOTS=1` fails on any duplicate —
use it when each step claims a distinct visual observation.

Useful variables: `EVIDENCE_HEADLESS=1` for CI-style runs, `EVIDENCE_SLOWMO=600`
to make a recording easier to follow, `NUXEO_DOC_UID` for doc-specific steps.

## 5. Report it

Give the user the `INDEX.md` path and **inline the key screenshots** in your
response using their absolute paths, so they can see the result without opening
files. Quote the verdict line verbatim.

## Common problems

| Symptom                                   | Cause                                                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `ERR_CONNECTION_REFUSED`                  | Dev server not running.                                                                                   |
| Exit 2, "NUXEO_USER and NUXEO_PASS must…" | The credentials are not exported. There is no default; export them.                                       |
| Many scattered "selector not visible"     | Backend down before you suspect a component. `npm run beta:backend -- --check`.                           |
| Login appears to work but pages are empty | Nuxeo unreachable through the proxy; check `proxy.conf` and that Nuxeo is up.                             |
| Every check fails on selectors            | Component selectors changed. Verify with `grep -rh "selector: '" libs/shared/satori-components/src/lib/`. |
| Verdict `fail` with 0 checks              | The steps file captured screenshots but asserted nothing. Add checks.                                     |
| Screenshots blank at the top of the run   | Add a short wait after `login()`; the shell needs a beat to hydrate.                                      |
| Screenshot audit check failed             | Every shot in the run is the same image. The visual record proves nothing — fix the steps.                |
| Note: accessibility scan did not run      | Scout is missing or not `0.5.0`. Use the optional install line under Prerequisites.                       |

## Never

- Never commit evidence output into the repo — it lives outside the tree.
- Never hardcode credentials in a steps file; they come from the environment.
- Never present a capture from a previous run as evidence for a new change.
