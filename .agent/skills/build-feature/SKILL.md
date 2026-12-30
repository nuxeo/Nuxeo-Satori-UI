---
name: build-feature
description: >-
  End-to-end agentic playbook for building a feature, enhancement or new module in the
  Nuxeo-Satori-UI Nx/Angular monorepo. Extends the fix-bug skill: inherits its workspace,
  evidence story, gate, PR, CI, Jira and metrics machinery, and overrides the bug-shaped
  phases with a planning workspace, design inputs (prototype and design guide), prior art from
  the classic Web UI, layer placement, sub-task and PR slicing, vertical-slice delivery,
  extension points, public API review, docs as deliverables and a QA hand-off. Use when asked
  to implement a feature or Jira story, build a new module or page, extend an existing feature,
  or make something customer configurable. Runs autonomously, with two stops: the user reviews
  the plan before code, and approves every Jira change.
---

# Build a feature — agentic, end-to-end

> **This skill extends [`fix-bug`](../fix-bug/SKILL.md). Read that first.**
> Everything there applies unless overridden below. This file is the diff, not a copy — a
> second full playbook would drift from the first within a month, and the half that is wrong
> is the half you would not notice.

Same YOLO contract as `fix-bug`, with **two stops that features always make**:

1. **Plan review (end of Phase 3.5).** A feature has product and design choices a bug fix does not.
   Show the user the planning workspace (Phase 0.5): the ticket review, the open questions, the
   design and the sub-tasks. Wait for their answers before Phase 4. Do not build on a guess.
2. **Every Jira change.** Comments, sub-tasks, field edits, links, transitions: show the exact text
   and wait for a yes (`fix-bug`, Phase 7.5).

The other hard stops are `fix-bug`'s Guardrails plus the Stop conditions in Phase 3.5 below.

## Phase map: every phase a feature run goes through

| Phase       | What                                                             | Where it is defined            |
| ----------- | ---------------------------------------------------------------- | ------------------------------ |
| Setup check | Tools, auth, Node, Docker                                        | `fix-bug`                      |
| 0           | Plan (TODO list)                                                 | `fix-bug`                      |
| 0.5         | Planning workspace outside the repo                              | **here**                       |
| 1           | Understand the story, testable acceptance criteria               | **here**                       |
| 1.4         | Base branch, chosen before anything is captured                  | **here**                       |
| 1.5         | Isolated ticket workspace, cut from that base (`--base`)         | `fix-bug` + base from **here** |
| 1.6         | Prior art: this repo, Satori, Nuxeo server, **classic Web UI**   | **here**                       |
| 1.7         | Design inputs: prototype, design guide, UX alignment             | **here**                       |
| 1.8         | Lessons from the last review in the same area                    | **here**                       |
| 2           | Baseline capture                                                 | **here**                       |
| 3           | Branch: already cut in 1.5, from the base chosen in 1.4          | `fix-bug`, base from **here**  |
| 3.5         | Design, layer, dependencies, sub-tasks → **plan review stop**    | **here**                       |
| 4, 4a, 4b   | Build one slice at a time, demo capture, tests                   | **here**                       |
| 4.5         | Blast radius and API surface                                     | `fix-bug` + **here**           |
| 5, 5a, 5b   | Gate, coverage, validation                                       | `fix-bug`                      |
| 5c          | Docs as deliverables                                             | **here**                       |
| 5d          | **Mandatory** independent pre-PR review, every slice             | **here** + `pre-pr-review`     |
| 6           | Signed commit + PR, one per slice                                | `fix-bug`                      |
| 7, 7a, 7b   | CI, review loop to a zero round                                  | `fix-bug`                      |
| 7.5         | Jira comment: short, plain, approved; final-state evidence only  | `fix-bug` + override **here**  |
| 8           | Definition of Done self-check, with the evidence item overridden | `fix-bug` + override **here**  |
| 8.5         | QA hand-off (`create-qa-subtask`)                                | **here**                       |
| 9           | Final summary (chat and PR, not Jira)                            | **here**                       |
| 10          | Clean up and report                                              | `fix-bug`                      |

Record metrics with `--kind feature` so feature runs are never averaged with bug runs:

```bash
node scripts/agent-metrics.mjs start "$TICKET" --kind feature --model <the model you are>
```

## What is inherited unchanged

Do not re-derive these — follow `fix-bug` exactly:

| Phase                                    | Notes                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Setup check                              | Same prerequisites, including Playwright in the primary checkout                    |
| 1.5 Ticket workspace                     | Same script, same `--nuxeo shared` default, plus `--base` from Phase 1.4            |
| 5 Local gate (`beta:gate`) + 5a coverage | Same gates. Features add code, so coverage matters more                             |
| 5b `validate-fix`                        | A new surface is a new accessibility surface                                        |
| 6 Commit + PR                            | `feat(` not `fix(`, branch `feature/<desc>`, base from Phase 1.4; only after 5d     |
| 7 CI + review loop · 10 Cleanup          | Identical, including looping the review to a zero round and publishing the analysis |
| 7.5 Jira                                 | Same comment rules and approval. When to post, and what to attach, is below         |
| Time budget, metrics, Guardrails         | Identical, with the budgets below                                                   |

## What is removed

There is no bug, so these have no meaning and must not be faked:

- **Reproduce the bug.** Replaced by the baseline capture (Phase 2 below).
- **Root cause.** Replaced by the design decision (Phase 3.5 below).
- **A regression test that must fail first.** Replaced by tests for new behaviour (Phase 4b).

Do not write a "regression test" for a feature and claim it went red before the change. It went
red because the feature did not exist yet, which proves nothing about the test.

## Time budget

Features are not bugs and should not be measured against a bug's clock:

| Phase                                              | Budget  | On overrun                                                                 |
| -------------------------------------------------- | ------- | -------------------------------------------------------------------------- |
| 0.5–1.8 workspace, story, prior art, design inputs | ~1 h    | Acceptance criteria still ambiguous → put it in the questions, per Phase 1 |
| 3.5 design + layer placement                       | ~45 min | Cannot place it in a layer → stop, it is an architecture call              |
| 4 build, per vertical slice                        | ~90 min | A slice that will not close → cut its scope, do not extend it              |
| Whole run                                          | ~1 day  | More than a day means it should have been several PRs                      |

**If the whole thing will not fit in one reviewable PR, say so at Phase 3.5 and deliver slices.**
A 40-file PR does not get reviewed, it gets approved.

---

## Phase 0.5 — Planning workspace _(adds)_

A feature runs for days and across several PRs, so its thinking needs somewhere to live that is
not the chat and not the repo. Create `~/Desktop/agentic-ui-evidence/<TICKET>/` (the evidence root
`fix-bug` already uses). **Never put it in the repo and never commit it.** Start with these files:

| File                   | What goes in it                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| `README.md`            | Read order, current state in two lines                                                                     |
| `00-context.md`        | Sources read and not read, what exists in the repo, decisions already taken                                |
| `01-plan.md`           | Phases, what is blocked, what "done" means                                                                 |
| `03-open-questions.md` | Every question for the user, product or design: who can answer, what it unblocks, the answer when it comes |
| `04-progress-log.md`   | Status board per sub-task, acceptance coverage table, dated log                                            |
| `06-ticket-review.md`  | Every acceptance bullet against the repo, the prototype and the data, plus the proposed sub-tasks          |
| `reference/`           | A copy of the ticket text, the prototype export, the design guide copy                                     |

Copy the structure from the most recent feature folder if one exists, **without** its evidence,
QA screenshots or review replies. Only the structure and the reusable skills carry over.

Keep each file factual and dated. Record an answer with who gave it and when. When a later finding
overturns an earlier conclusion, **correct it where it was written and say so in the log**. Do not
leave the wrong version standing.

## Phase 1 — Understand the story _(overrides)_

Stories usually _do_ have Acceptance Criteria, which changes the job: the risk is not absence
but **ambiguity that reads like precision**.

- Fetch the issue and every comment as `fix-bug` Phase 1 describes.
- **Restate each acceptance criterion as something testable**, and flag any that is not. "The
  page should be intuitive" is not a criterion; "the filter panel remembers its state across a
  reload" is. Mark each `[from ticket]`, `[derived]` or `[needs decision]`.
- A `[needs decision]` criterion goes into `03-open-questions.md` for the plan review, not
  something to resolve by picking the reading that is easiest to build.
- Read the comments as carefully as the description. A comment often adds or questions scope ("check
  with product whether this tab is needed"). Track that as an open question, not as a settled bullet.
- Give each bullet an id (`R1`, `S2`…) in `reference/jira-<TICKET>.md` so tests, the ticket review
  and the coverage table can cite it.
- Load `AGENTS/04-feature-scaffold.md` in addition to the usual context.

## Phase 1.4 — Base branch, before the workspace _(adds)_

`fix-bug` assumes `main`. Feature work often targets an integration branch (for example
`integration/nxsat-ux`), sometimes stacked on another story's open branch. **Ask the user which
base, and record it** in the progress log. Do it here, before Phase 1.5: the workspace is cut from
the base, and prior art (1.6) and the baseline (2) are read and captured on it. A workspace cut
from `main` and switched later has its research and its before capture on the wrong code.

Then create the workspace from that base:

```bash
bash .cursor/skills/fix-bug/scripts/new-ticket-workspace.sh "$TICKET" \
  --branch feature/<desc> --base <base>
```

`--base` fetches `origin/<base>` and cuts the branch from it with no upstream, so a bare
`git push` cannot land on the base. Without it the script cuts from `origin/main`. And:

- PRs target the base. If stacked, the PR targets the parent branch until that merges, then is
  retargeted. Only on the user's say-so.
- Bring in new base commits by **rebase**, not merge, and only when the user agrees. A merge of an
  integration branch puts other stories' code in your diff, and reviewers then review it.

## Phase 1.6 — Prior art _(overrides)_

`fix-bug` establishes what correct _is_, because a bug is a deviation from it. A feature has no
prior correct behaviour to establish — but it does need to know what already exists, because the
most common failure here is building a second thing that does what an existing thing nearly
does. **Search before you scaffold.**

1. Does **this repo** already have most of it? Check `AGENTS/01-services.md` for an existing
   service method and `libs/shared/ui/` for an existing component before writing either.
2. Does **`libs/shared/satori-components`** ship it? If an `nxs-` component exists, use it
   rather than writing a lookalike — see `AGENTS/00-architecture.md`, "Adding a component".
3. Does the **Nuxeo server** already expose what you need? Check `AGENTS/02-nuxeo-apis.md` for
   the endpoint, enricher or automation operation, and probe the running instance to confirm the
   response shape before designing around an assumed one.
4. How does the **classic Web UI** do it? Most Satori features replace a Web UI screen. Its source
   (`nuxeo/nuxeo-web-ui`, and `nuxeo/nuxeo-elements` for shared elements) shows which endpoints,
   queries, page providers and audit events the screen really uses, and how it handles empty data
   and permissions. Reuse its data path unless there is a reason not to, and write the reason down.
   If the user has a running Web UI to compare against, look at it.

**Before concluding that the server cannot do something, check a server with the same packages as
the target.** The local Docker Nuxeo is not the product: it can lack an addon a customer server
has. A 404 locally means "not installed here", until a server that runs the Web UI feature shows the
same. Ask the user which environment is the reference, and state which one you checked.

If the server truly lacks an API the feature needs, do not build around it in the client. Use
[`raise-backend-ticket`](../raise-backend-ticket/SKILL.md) to draft a backend ticket for the user to
review, and mark the dependent sub-tasks as blocked.

Record what you found and what you are reusing. "Nothing existed" is a claim, and it needs the
searches behind it.

## Phase 1.7 — Design inputs _(adds)_

The ticket says what; the design says how it looks and behaves. Read both before designing code.

**CSS values come from the design guide repository only, never from the prototype.** Sizes,
spacing, radii, colours, type and breakpoints are read from the guide. The prototype shows
behaviour, flow, states and proposed copy; no number is taken from it, even when the guide is
silent.

1. **Prototype.** The ticket usually links a claude.ai artifact. If you cannot open it, ask the
   user for an export and put it in `reference/prototype/`. Find the code for this feature, and
   write what you rely on (behaviour, flow, states, texts) into `reference/prototype-excerpts.md`
   with line anchors. **Never copy its code, and never take a CSS value from it.**
2. **Design guide.** The source is the designer's repository, `ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design`
   (private). **Refresh the copy from its latest commit at the start of every feature, and check
   again before each sub-task.** A copy from an earlier folder is weeks old, and the guide changes
   almost daily. Record the commit you copied in `reference/ux-guide/SOURCE.txt`, and read its
   `CHANGELOG.md` entries for the area.
3. **Alignment table.** List every value the feature needs with its guide `file:line` and its token
   (`--mat-sys-*`, `--sat-sys-*`, `--nxs-*`). Spacing stays on the guide's 4px grid. Where the
   guide gives no value, do not fill it from the prototype: ask the designer
   (`docs/ux-design-guide.md`). If the work cannot wait, use a placeholder on the grid, list it as a
   gap in the PR, and replace it with the designer's answer. Where the guide contradicts itself, follow the
   later dated entry and raise it. A difference from Satori goes to the designer, not overridden
   in CSS.
4. **Compare ticket, prototype and guide.** Note every difference in the ticket review: a text that
   differs, a state the ticket asks for that the prototype lacks, a control placed elsewhere. Each
   one is an open question or a recorded decision, never a silent choice.

## Phase 1.8 — Lessons from the last review _(adds)_

Reviewers repeat themselves. Before writing code, read the review threads of the most recent
merged or open PR in the same area (`gh api --paginate repos/nuxeo/Nuxeo-Satori-UI/pulls/<n>/comments`),
and the human reviewer's comments first. Turn each recurring point into a rule for this feature,
for example "no `::ng-deep`", "no function calls in templates", "every size declared once". Apply
the rules from the first commit. Fixing them in round six is how a PR reaches 19 review rounds.

## Phase 2 — Baseline capture _(overrides "reproduce")_

There is no bug to reproduce, but there is still a before. Capture the surface **as it is
today**, using the same story tooling and the same scenes file you will run again at the end:

```bash
APP_URL="$APP_URL" EVIDENCE_PHASE=before npm run evidence:collect -- "$TICKET" \
  scripts/collect-evidence/$TICKET.mjs
```

Act 2 scenes will fail on the before run, because the feature is not there yet — **that is
correct**. `expectVisible` records a failed check rather than throwing, so the before capture
comes out `fail`, which is exactly what `evidence:story` expects of a before half. A before
capture that passes everything means your scenes are not asserting the new behaviour.

If the feature has no visible surface at all (a service, a generator, a build gate), say so and
skip the capture — then the gate and its tests are your only evidence, and the summary must say
that plainly rather than implying a demo exists.

## Phase 3.5 — Design and layer placement _(overrides "choose the approach")_

The single most consequential decision in this repo, and the one with a written contract.

### Which layer does this belong in?

Ask before writing code. **Behaviour a manifest can express must not be hardcoded; behaviour
needing code must not be faked in configuration.**

| Layer | What it is                                                       | Ship vehicle         |
| ----- | ---------------------------------------------------------------- | -------------------- |
| 0     | Theme tokens, nav items, action visibility, presets, labels      | JSON + CSS, no build |
| 1     | Manifest references components, rules, actions, routes by **ID** | JSON, no build       |
| 2     | New components, actions, rules, guards in the customer's library | Their build          |
| 3     | Knowledge base, generators, guardrails that make Layer 2 cheap   | Ours                 |

**Anything a customer might plausibly want to change goes through Layer 0 or 1, not a hardcoded
value.** If you are adding a list of actions, a nav entry, a route or a theme value, it is
almost certainly Layer 0/1 work — use [`add-extension-point`](../add-extension-point/SKILL.md).

### Then the usual comparison

Enumerate at least two designs as `fix-bug` Phase 3.5 requires — where each lives, what it
costs, how it fails — and additionally, for each: **what public API surface it adds**, and
**what a customer would have to do to change it later**.

### Slice it

State the vertical slices and which PR each lands in. A slice is shippable on its own and
leaves `main` green: service method + its tests, then the component that consumes it, then the
manifest wiring. Not "all the services, then all the components" — that leaves dead code on
`main` for a week.

### Base branch

Settled in Phase 1.4, before the workspace existed. If the design changes it (the story turns
out to need another story's open branch), stop and ask: a new base means a new workspace and a new
baseline, not a rebase of this one.

### New dependencies

Prefer what the repo and Satori already have. If a new package is still the right call, compare at
least two options and record them in the planning workspace:

- licence: OSI-approved only; read "SEE LICENSE" before assuming;
- runtime dependencies pulled in: count them (`npm view <pkg> dependencies`);
- Angular peer range covering the version the repo is on;
- maintenance;
- size;
- whether its types would leak into a public API.

**The user decides.** Every new entry is lockfile risk (`fix-bug`'s lockfile rules apply in full).

### Sub-tasks

Turn the slices into proposed sub-tasks in `06-ticket-review.md`. For each: what it covers (the
bullet ids), what it depends on, a size and which PR it lands in. Mark which can run in parallel
because they touch different files. **Do not create them in Jira.** Creating sub-tasks is a Jira
change, so it waits for the user's approval of the list.

### Plan review: stop and wait

Show the user the ticket review, the design, the sub-tasks and the open questions, with the
blocking ones first. Wait for answers. Record each answer in `03-open-questions.md`, with the date
and who gave it, and update every file it affects. Start Phase 4 only when the user says so.

### Stop conditions — all of `fix-bug`'s, plus

- The feature cannot be placed in a layer, or spans Layer 2 and our own source.
- It needs a **new** public API on the platform package, or a new registered extension ID that
  is not obviously permanent — a registered ID is a published contract you cannot rename.
- It needs a third-party component type in a public signature (stop: public APIs expose `nxs-`
  components and platform types only).
- It touches `install.xml`, marketplace packaging, or customer-facing config inside the packaged
  web directory — `install.xml` copies that with `overwrite="true"` and destroys it on upgrade.
- It would take more than a day and you cannot find slice boundaries.

## Phase 4 — Build, one slice at a time _(overrides "fix")_

> **Print the design decision and the slice list first**, so both are in the record before code.

- **Scaffold with the generators**, not by hand — `AGENTS/04-feature-scaffold.md` and
  `tools/satori-generators/`. A hand-rolled library is missing the `scope:`/`type:` tags, and
  **an untagged project cannot depend on anything**.
- Follow every convention `fix-bug` Phase 4 lists — `standalone: true`, `inject()`, `signal()`,
  `takeUntilDestroyed()`, `templateUrl`, blob-URL cleanup, no cross-feature imports.
- **Close each slice before opening the next**: its tests pass, `beta:gate --gates guardrails,lint`
  is green, nothing is left referencing something that does not exist yet.
- **No new hardcoded action lists, nav entries or theme values.** Route them through Layer 0/1.
- **Third-party component types must never appear in our public API** — public APIs expose
  `nxs-` components and platform types only. Pin exact versions for any new dependency, never a
  range or a dist-tag.

### 4a — Demo capture _(overrides)_

Run the after half and the comparison exactly as `fix-bug` 4a does. The difference is what the
diptychs show: not a defect and its repair, but **absence and arrival**. Every acceptance
criterion from Phase 1 must be asserted by a scene.

### 4b — Tests _(overrides "regression test")_

- **Every new service method needs a unit test including its error path.** This is a Beta
  non-negotiable, not a preference.
- Component tests for the new behaviour, including empty, loading and error states — and check
  the loading signal resets on the error branch.
- Do not claim a test "failed before the change". It failed because the code did not exist.

## Phase 4.5 — Blast radius and API surface _(extends)_

Everything `fix-bug` 4.5 requires, plus two additions specific to adding rather than changing:

- **What did you add to the public API?** Run the `api-surface` gate and read its diff. Anything
  new there is a promise to customers.
- **What did you register?** New extension IDs go in `docs/extension-reference.md`. The
  `reference-drift` gate fails when the registry and the code disagree — do not discover that
  in CI.

## Phase 5c — Docs are deliverables, not a checklist _(adds)_

For a feature these are part of the work, in the same PR:

- `AGENTS/01-services.md` — every new service method with its signature.
- `docs/api-integrations.md` — every new Nuxeo endpoint.
- `docs/extension-reference.md` — every new registered ID.
- `AGENTS/00-architecture.md` — only if the architecture actually changed.
- `AGENTS.md` §2 — if you added a route or feature module.

A feature whose docs land in a follow-up PR is a feature nobody else can use yet.

## Phase 5d — Independent pre-PR review _(adds; mandatory, every slice)_

**No PR is opened, and no push made for one, until this is done for the commit you are about to
push.** It runs last, after the gate is green and the docs are written, so it reviews what ships.
It also runs again on any later push that adds behaviour, including a push of review fixes: on
PR 894 the fix commit went out unreviewed and the next round found three more defects.

**Prepare the review candidate first.** Move Phase 6's staging and signed-commit steps here,
including its artifact exclusions and signature check, but do not push or open the PR. Commit
all intended slice changes, including new files, so the base-to-head diff contains the complete
implementation. Phase 6 then pushes the reviewed commit rather than first committing the slice.
If review fixes change the candidate, commit them and repeat the review before pushing.

1. **Independent review.** Run [`pre-pr-review`](../pre-pr-review/SKILL.md) section 0: a fresh
   agent, **never a fork**, given the ticket's acceptance criteria, the user's decisions, the base
   and head commits and the seven attack lists word for word. Not the PR description, your notes,
   your test results or your evidence. A feature touches manifests, shared frames and automatic
   state far more than a bug fix does, which is where all nine misses on PR 894 were.
2. **Verify every finding yourself.** Reproduce it, or cite the line that disproves it. Fix what
   holds, with a unit test or evidence check that fails without the fix. Rerun the gates the fix
   touches.
3. **Then the rest of `pre-pr-review`:** `npm run review:pre-pr` and the four comparisons.
4. **Record it in the PR description** under "Pre-PR review": how many findings the independent
   reviewer raised, how many held and were fixed, and each one dismissed, with the reason.

A PR description with no "Pre-PR review" section means this phase was skipped. Phase 8 fails it.

## Phase 7.5 — When to post to Jira, and what to attach _(extends, overrides the uploads)_

The comment rules, the checker and the approval are `fix-bug`'s Phase 7.5, unchanged. A feature
adds timing, and replaces the upload recipe:

- **One comment per PR that changes what a user can do,** after that PR's last review round, not
  while the review is still finding things. On a long review, evidence posted early describes code
  that no longer exists.
- **A closing comment when the story is done:** what the user can now do, how to try it, and what
  was left out on purpose. Link every PR.
- Attach images and recordings of the **final** state only. This **overrides** `fix-bug`'s upload
  recipe: upload the after half's images and its recording, and **not** the before/after contact
  sheet or the before recording. The baseline from Phase 2 stays in the evidence folder; it proves
  the scenes assert the new behaviour, and it is not what the reader of the ticket needs.

  ```bash
  upload after/$TICKET-after.webm "$TICKET.webm"
  for f in after/*.png; do upload "$f" "$TICKET-$(basename "${f%.png}" | sed 's/^[0-9]*-//').png"; done
  ```

  `upload` is `fix-bug`'s helper, unchanged. Confirm what landed with its attachment listing.

## Phase 8 — Definition of Done _(overrides one item)_

`fix-bug`'s Phase 8 table, unchanged except its evidence item, which for a feature reads:
**final-state evidence in both forms attached to the ticket** (images and the recording, named for
what they show), **and the Phase 2 baseline captured and kept in the evidence folder**, not
attached. A feature with no visible surface marks the item NA and says why. Every other item,
including "no harness artifact attached, none committed", stands as written.

It also **adds one item, never NA:** every PR of the story ran Phase 5d on its final pushed
commit, and its description has the "Pre-PR review" section to show it.

## Phase 8.5 — QA hand-off _(adds)_

When the last PR is ready for QA, draft the QA sub-task with
[`create-qa-subtask`](../create-qa-subtask/SKILL.md). It covers what to verify per acceptance
criterion, how to try each one, and the agreed differences from the ticket. Show it to the user
before creating it.

## Phase 9 — Final summary _(overrides)_

`fix-bug`'s nine sections, printed in chat and used for the PR description (not Jira), with
three swapped:

- **§3 Root cause** → **Design decision**: the layer, the alternatives rejected, and what a
  customer must do to change this later.
- **§4 Fix provided** → **What was built**: the slices, which PR each landed in, the new public
  API surface, and the new registered IDs.
- **§5 Steps to reproduce** → **How to try it**: the exact route, the permissions or data
  needed, and the manifest snippet if it is Layer 0/1 configurable.

Keep §7 (regression surface) exactly as it is. A feature's blast radius is usually larger than a
bug fix's, not smaller — new shared code reaches all eight feature modules.
