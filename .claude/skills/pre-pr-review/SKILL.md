---
name: pre-pr-review
description: Review your own change before every push to a pull request, using the defect classes that actually get caught here rather than a generic checklist — comparing code against its own comments, a check's body against its name, the PR description against its diff, and every documented guarantee against the line that enforces it, then hunting the runtime bugs Copilot review keeps finding (late async answers, writes cut off by a closing view, per-item state, partial failures, colliding ids, prototype-key lookups) on the diff against the PR's real base. Use before every `git push` to a PR branch and every `gh pr create`, after the gate is green, and when asked to self-review, pre-review, or "check this before I raise the PR".
---

# Review it before the reviewer does

Run this after the gate is green and **before every push** to a pull request branch, not only
before `gh pr create`. A review round costs a push; each round Copilot found something a
local pass could have found.

```bash
BASE=$(gh pr view --json baseRefName -q .baseRefName 2>/dev/null || echo main)  # the PR's real base
git fetch origin "$BASE"
node scripts/pre-pr-review.mjs --base "origin/$BASE"   # the mechanisable part; non-zero on a finding
git diff "origin/$BASE...HEAD"                          # what the deep review reads
```

The base matters. A branch that targets `integration/…` and is diffed against `main` drags in
the integration branch's whole history, so the review reads the wrong change. The script
defaults to `origin/main`.

Then work the four comparisons below, and after them [the runtime bug hunt](#then-hunt-the-runtime-bugs).
**The script is the floor, not the review.** It covers the three mechanisable classes and three
runtime constructions, and most of what reviewers find is judgement. `npm run review:analysis -- stats`
shows how the weight falls on the record; the runtime hunt's evidence is in
`AGENTS/08-bug-patterns.md` §33–§44.

## Why this is not a generic checklist

Built from every finding a reviewer has left on a pull request here, each classified by _why_
it was missed. The record lives on
[PR Review analysis by Copilot](https://hyland.atlassian.net/wiki/x/lwFlAAE) — one row per
finding, with its class and the reason it got past the author — and `publish` appends to it at
the end of each review round.

**This file quotes no counts on purpose.** Read the current distribution from the record:

```bash
npm run review:analysis -- stats        # classes by weight, fetched from the page
npm run review:analysis -- check-order  # do the sections below still match that ranking?
```

An embedded table would be a second copy of a number that only ever grows, and keeping it in
step meant every pull request that went through a review round carried the regenerated skill and
its two mirrors in its diff — four files of bookkeeping on changes that had nothing to do with
it. It was also the copy that fell behind, because the rows were published from branches that
had not merged yet. So the counts are fetched and this file keeps what does not go stale: the
classes, and the four comparisons below.

The ordering of the numbered sections is the one claim here about the distribution — the reader
is told what to look at first. `check-order` verifies it against the page and names the new
ranking when it has changed, so re-order them by hand when it does. It needs Confluence
credentials and is therefore deliberately not a gate; run it when you touch this file.

Almost none were logic errors. In every case the author understood the problem and wrote code
that solved it. What went wrong was **the gap between what the code does and what its author
believed it does** — and that gap is invisible from the inside, because the belief is what
produced the code. Re-reading your own diff more carefully does not help: you will read your
intention off the page.

So every check here **compares two artifacts**. That is the only reliable way to see your own
blind spot: not by looking harder at one thing, but by holding two things that should agree
next to each other and finding that they do not.

---

## 1. Each check's body against its own name — `proxy-check`

The largest class by a distance, and always the same shape: the code tests something
_adjacent_ to what its name claims, because the adjacent thing was easier to query.

Real examples, all shipped:

| The check said            | It actually tested                                                          |
| ------------------------- | --------------------------------------------------------------------------- |
| the element is visible    | `isConnected` — `display:none`, zero-size and off-screen all passed         |
| the reproduction failed   | `verdict !== 'pass'` — which also admits `error` and `precondition-not-met` |
| the ticket was updated    | a `jira` phase mark existed — which opens a phase, not closes it            |
| my overlay survived       | an element with that id existed — a _replacement_ looked like survival      |
| the page navigated        | a `load` event fired — hash routing never fires one                         |
| the spotlight is fine now | the current state — a loss that healed left no trace                        |
| this run's phases         | the first `start` in the log — a second run merged into the first           |

**Read every assertion and predicate you added, and ask: does this test the noun in its own
name?** If the name says "visible" and the body says "connected", one of them is wrong. Rename
it or fix it — an honest narrow name is better than a broad one that lies.

Watch for the tell: you reached for a property because it was one call away.

## 2. Documented guarantees against the lines that enforce them — `unenforced-guarantee`

A promise made in prose that the code lets a caller break.

- A colour documented as derived from the phase, with an override parameter still exposed.
- "Fetches everything", with `first:60` and no pagination.
- A same-actions contract reported in the output but never made a condition of the verdict.
- "No hardcoded credentials" ticked on the PR, with an `Administrator` fallback in the code.
- A validated vocabulary of four values, and a default that was a fifth.
- Restoration failures recorded, and used only to word the message.

**Grep your diff and its docs for every `must`, `never`, `always`, `only` and "guarantee", and
name the line that enforces each one.** If you cannot point at it, the guarantee is a comment.
Either enforce it or delete the claim — the second is often right and always honest.

Also check the inverse: a parameter you added that lets a caller contradict something you
documented as fixed.

## 3. Your prose against your code — `stale-prose`

The fix lands and text describing the old behaviour survives beside it — usually in the same
file, often a header far above the change, twice in a frontmatter that drives selection.

**After changing a default, a name or a behaviour, grep the file _and its docs_ for the claim
you just invalidated.** Specifically:

- the module or script header, which was written when the design was different
- a table of options, ids or buckets — add a row to the data, add it to the header too
- frontmatter `description`, and the `Recommended extras` / DoD sections of a skill
- the _other_ place the same rule is stated; two statements of one rule is two things to update

If you added an exception to a rule, find every place that states the rule.

## 4. The PR description against the diff — `false-claim`

- A body listing a file the diff never touched.
- A checklist item ticked that the code contradicted.
- A count quoted from the wrong measurement (top-level keys reported as entries).
- Documented legacy support that would have failed on first execution.

**Read the description with `git diff origin/main...HEAD` open beside it.** Every claim is
either visible in the diff or has evidence you ran. Tick a box only after doing the thing.

A claim about _why_ is not verifiable and is fine. A claim about _what_ is verifiable, so
verify it.

---

## Then hunt the runtime bugs

The four comparisons find the gap between a change and its author's belief about it. They do
not find the bug class that cost PR 875 about nine Copilot rounds. There, the code did exactly what
its author believed, in the world its author pictured, and that world changed while an async
step was in flight. Mining every Copilot inline comment on this repository (§33–§44 of
`AGENTS/08-bug-patterns.md`, with the PR numbers) found the same dozen shapes recurring across
the repository's PRs, from a handful each to nearly seventy. They are judgement, so they are a checklist, worked on the diff against the
PR's real base before every push.

**Make it a bug hunt, not a re-read.** Re-reading your own diff finds what you meant. Better, hand
the diff and this checklist to a reviewer that did not write the code: a subagent, `/code-review`,
or a colleague. Give it the diff and the checklist, not your conclusions. If you do it yourself, do
it as an adversary. For each item, construct the input or interleaving that breaks the line, and
only then decide it cannot happen.

For **every `subscribe`, `effect`, `setTimeout`, promise and write you added or changed**, ask:

1. **A later answer wins (§36).** Can an older or slower answer arrive after a newer one, after a
   write's own re-read, or after the item changed? Is the request claimed per item (a token,
   a generation or `switchMap`), not by one counter shared by every item, and is the answer also
   dropped when its item is no longer the one shown? Neither check alone is enough.
2. **The view closes (§35).** If the component is destroyed mid-way, does a write the _user_
   asked for still finish, and does its failure still reach the user? `takeUntilDestroyed` on a
   write cancels it. Can Back, Escape or `closeOnNavigation` close the view while it runs?
3. **The user changes (§36).** Does deferred work (Undo, a queued DELETE, a toast action) run
   with the identity that started it, or with whoever is signed in when it fires? Does a
   root-scoped subscription survive sign-out?
4. **The item changes (§37).** List every signal and field that describes _the current item_:
   errors, busy counts, claims, dirty flags, focus targets, pending Undo. Does each one reset when
   the input changes? Does each deferred action capture its item's id when created?
5. **Step k of n fails (§38).** For every `forkJoin`, `concat`, `toArray` or write loop: what does
   the server hold, what does the UI say, and what does Retry send, when the middle write fails?
6. **The failure path (§39).** For each subscribe, what state do `next`, `error`, _superseded_ and
   _never answers_ each leave? Can anything in `next` throw? Is a failed verification reported as
   success? Does every path leave the user a way out?
7. **Identity (§34).** Is every id or key built from parts that cannot contain its separator? Is
   any row, file or entry addressed by its array index while the list can change under a pending
   action? Do two writers, or two managers, produce entries that this code matches as one?
8. **Keys from outside (§33).** Is any plain object indexed, or tested with `in`, using a key from
   a user, server, URL or file? Do `constructor`, `toString` and `__proto__` do the right thing?
9. **"All" (§40).** Does anything named or labelled _all_, _every_ or a total read more than one
   page? After a local removal, are the page index and total still consistent?
10. **Sibling surfaces (§41).** If the action exists in two places (header and row, toolbar and
    menu, dialog and panel), are the permission checks, disabled states and target resolution the
    same code?
11. **Text and focus (§42, §43).** Does translated text follow a language change, and does every
    new key exist in each fallback? After each remove, replace or open, where does focus go, and is
    an async refocus skipped when the user has moved on?
12. **The test (§44).** For each behaviour above that the change touches, which test fails if it is
    reverted? Revert it once and watch the test go red. Does every fake or story still implement
    what the code now calls?

Edge cases recur in the same comments: blank and whitespace-only strings, time zones and
day-only dates (§29), case and trailing-dot host forms (§26), locales with a comma decimal. Try
one hostile value per new input.

`scripts/pre-pr-review.mjs` flags three of these by construction, on the lines the branch
added: `prototype-lookup` (item 8), `joined-id` (item 7) and `write-cut-off` (item 2). Each one
accepts a comment above the line that says why the construction is safe here. A clean run means
those three constructions are absent from the added lines. It does not mean items 1–12 hold.

## The rest, briefly

**`ordering`** — guards appended after the code they guard, because that is where you were
editing; validation before the state it validates; a gate run before the push whose result it
depends on. Read your new sequence as a sequence, and ask what each step needs to already be
true.

**`silent-failure`** — the script catches `curl` writes that cannot fail and empty
`.catch()`. It cannot catch an `|| true`, an ignored exit code, or a `try` that logs and
continues.

**`incomplete-fetch`** — one page, one source, one of three connections. If you wrote
"every" or "all", prove it.

**`scope`** — a second change bundled in, or one the title does not mention. Either split
it or describe it.

## Re-check the previous round, not only the new diff

Three findings were **regressions of fixes made earlier in the same review loop**: a latch
discarded by a later re-injection, a guard applied to one of two injectors, a `curl` flag fixed
in one call and not its twin.

When you fix a class of defect, grep for the _pattern_, not the instance. And on the second and
later rounds of a review, re-verify the earlier findings still hold.

## What this cannot do

It will not find a wrong algorithm or a misunderstood requirement. The four comparisons are built
for the distance between a change and its author's belief about it, and the runtime hunt for the
interleavings its author did not picture. Both are only as good as the adversary working them.
Expect a reviewer with no stake in the code to keep seeing things, and keep sending the PR to
one.
