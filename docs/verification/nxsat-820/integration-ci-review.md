# Integration CI follow-up — 4 December 2026

PR #706 targets `integration/nxsat-ux`. The integration branch was created from
`main` at `bf27ec4953791086b2278dffc37a777b51a1769e`; it does not yet contain this PR.
The navigation push-layout/Escape work remains in a separate worktree and is not
included in this follow-up. Department and new search scopes remain excluded.

## Failures on the integration baseline

- [CI run 47284307524](https://github.com/nuxeo/Nuxeo-Satori-UI/actions/runs/47284307524)
  failed its supply-chain gate for vulnerable DOMPurify and the Quill exception
  that expired on 30 November.
- [Sonar workflow 47284307566](https://github.com/nuxeo/Nuxeo-Satori-UI/actions/runs/47284307566)
  failed the repository coverage gate for 19 expired uninstrumented-file entries.
  This is distinct from the hosted Sonar quality-gate verdict.
- PR #706 already contains the [Quill review](quill-exception-review.md), the
  [coverage-debt review](coverage-debt-review.md), and real Search-state tests that
  remove the Search-state service's coverage exception.

The integration baseline will remain red until the fixes are reviewed and merged.
No integration or main merge is part of this follow-up.

## DOMPurify update

The manifest minimum moves from `^3.4.16` to `^3.5.1`; the installed lockfile version
moves from 3.4.17 to 3.5.1. No other dependency is upgraded and no gate is relaxed.
[GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j)
affects versions before 3.5.0.
[DOMPurify 3.5.1](https://github.com/cure53/DOMPurify/releases/tag/3.5.1)
also contains compatibility fixes for DOM-node inputs. The application's callers
use strings; their existing sanitization configuration remains unchanged.

Local verification with an independent dependency installation:

- `render-trusted-html.spec.ts`: 22 passing tests, including rendering sanitized
  content, script/event-handler removal and permitted formatting.
- `note-editor.spec.ts`: 54 passing tests, including sanitized exported HTML.
- `npm run beta:lockfile`: passes all 3,301 dependency edges.
- `npm audit --omit=dev --json`: zero critical, high or moderate findings; the one
  low Quill finding remains covered by the separately documented acceptance.
- The Windows supply-chain invocation stops at its symlink self-test with `EPERM`;
  it is not counted as a local pass. Linux CI must validate the complete gate.

## Search keyboard review fixes

The header ignores Enter and Escape while `KeyboardEvent.isComposing` is true,
preserving IME composition. Normal Enter submission and Escape closing still work.
The shared workspace-opening path restores the applied keyword when there is no
draft, so reopening with Enter behaves like clicking. An intentionally empty draft
continues to submit an empty term.

Four app-shell regressions dispatch actual DOM input/keyboard events to cover
keyboard reopening, an intentionally empty draft, composing Enter and composing
Escape, including normal key behavior after composition ends. These are browser
component tests; they do not claim live backend search or persistence verification.

The complete application suite passes 727 tests in ChromeHeadless. Affected lint
and build pass against `origin/integration/nxsat-ux` (29 projects plus dependency
tasks); the existing bundle-budget and CommonJS build warnings remain.
