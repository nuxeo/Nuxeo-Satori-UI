# NXSAT-820 design audit — 3 December 2026

Reference: [Nuxeo end-user design guide, draft v0.2](https://github.com/ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design/tree/9ed540540643d8209da1d885eaebb6ec8e3d59d1).
This pass covers navigation grouping and the existing Search workspace in PR #706.
It does not certify unrelated Browse, document-preview, administration or dashboard designs.

## Implemented presentation corrections

| Surface               | Correction                                                                                                                                                                            | Existing behavior retained                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Header                | Centered 280 × 40px resting field, 24px icon, 16px Satori text; supported Actions projection keeps it available on narrow screens.                                                    | Click/Enter activation, focus-only suggestions, draft preservation and Escape return.         |
| Header actions        | Tonal Clear and filled Search; expanded input and actions wrap on narrow screens.                                                                                                     | Clear, submit, Close and focus restoration handlers.                                          |
| Filter workspace      | Full-width surface, 24px desktop inset, 16px/32px gaps and specified shadow; responsive flow.                                                                                         | Search/Ask separation, saved set, expandable Advanced Filters and extension outlet.           |
| Dropdown triggers     | Shared component: 36px height, 8px radius, 16px/8px padding, 4px gap, registered solid Satori arrow.                                                                                  | All nine existing dropdowns, choice/application rules, keyboard focus and dismissal.          |
| Filter set            | Opt-in shared compact presentation: 200px host, 36px input, 13px/18px label and 6px gap.                                                                                              | Searchable saved sets, Default, clear and selection; other consumers retain normal density.   |
| Result summary        | Count plus applied keyword, singular/plural translation; draft text does not mislabel existing results.                                                                               | Search request and result count.                                                              |
| Search hits           | Dedicated light/dark amber roles.                                                                                                                                                     | Unicode-safe text highlighting and escaping.                                                  |
| Result rows           | 12px container radius, 76px minimum row height, 14px text, existing path and optional description as escaped text. Long metadata ellipsizes with a 16px inset before the next column. | Configurable columns, document activation, selection, paging, sorting, view modes and export. |
| Dark List view        | Replaced fixed white/grey surfaces with theme roles.                                                                                                                                  | Existing List actions.                                                                        |
| Typography and motion | Search uses Satori typography tokens; custom search transitions respect reduced motion. The public Satori navigation-duration token disables motion when requested.                   | Native navigation retains its normal 400ms duration.                                          |

Description is read from `dc:description` in the existing `dublincore,file,common`
response. No endpoint, requested schema, query, matching rule or permission was added.
The optional exported model field is recorded in the generated API snapshot.

## Deliberately unchanged or requiring a separate decision

- Department and new app-area/current-folder/Assets scopes remain excluded.
- Geographic Coverage, Collections and server date buckets retain existing semantics.
- Search still opens on explicit activation, not keyboard focus; Escape retains existing behavior.
- Header checkbox still selects the current page; its adjacent menu offers page/all/clear.
- Default page size stays 40, with existing choices and URL persistence.
- Row preview, arrow-key row navigation and selection-driven Ask Agent replacement would change
  existing interactions and are not introduced by this visual pass.
- Ask Agent/Question/Clear Ask remain behind the application-wide disabled AI flag. This is an
  outstanding ticket availability constraint, not a tested AI backend capability.
- Full-text snippets are not supplied by the existing search-result contract. No fabricated
  snippet, additional request or new search capability is added.
- Native Satori navigation differs from the draft: expanded width 308px versus 288px,
  mobile-hide breakpoint 675px versus 720px, default transition 400ms versus 280ms,
  selected-item artwork and collapsed initialization. The guide asks that native component
  differences be raised with design rather than overridden. Five groups and 40px collapsed
  dividers are retained. User's Configurable View remains a documented prototype placeholder.
- The guide does not supply the complete dropdown-option specification or referenced prototype
  source. Existing functional options are retained; missing specification is not treated as approval
  to invent options.

## Verification boundaries

The headless audit uses the real application and browser with deterministic HTTP fixtures.
Screenshots from this pass show synthetic data, not a signed-in integration session.
The configured beta credentials were checked against `/nuxeo/api/v1/me` and returned HTTP 401;
known local Nuxeo endpoints were unavailable. No production authentication code was changed.
Fixture saved-search reloads verify client behavior, not real-server persistence or authorization.

The browser report records viewport/theme cases, dropdown fit and focus, screenshots and
interaction assertions. Automated unit/router/Chrome regressions additionally cover existing
search behavior.
Earlier live-beta observations in README.md remain dated 25 November and are not relabelled
as verification of this change.

## Local validation results

- Affected lint and build passed for 25 projects plus their dependent tasks, using
  `nx affected -t lint build --base=origin/main --parallel=1 --outputStyle=static`.
- All 21 affected library test targets passed with `nx run-many -t test`, the affected project
  list excluding `nuxeo-ui`, `--parallel=1 --maxWorkers=2`: **6,875 tests**. This includes
  Search **341**, shared Satori components **2,180**, Nuxeo client **889**, Browse **565**
  and document detail **698**.
- `nx run nuxeo-ui:test --outputStyle=static` passed **723 ChromeHeadless tests**.
  The combined total is **7,598 passing tests**.
- `node scripts/beta-harness/api-surface.mjs` passed after regenerating the optional
  description field in the snapshot. Changed-SCSS stylelint and `git diff --check` passed.
- `node scripts/pre-pr-review.mjs --base origin/main` passed. Manual comparison also checked
  the assertions against their claims, retained behavior and supported Satori APIs.

The first broad parallel attempt encountered worker-start timeouts and was not counted as a pass.
The completed lower-concurrency run above is the recorded verdict. Existing lint warnings and
Angular/CommonJS build advisories remain; there were no lint errors or build failures.

The first pre-push guardrail rejected a literal workspace shadow and missing translator context
for the two new result-summary strings. The shadow now uses `--mat-sys-shadow` through
`color-mix`, and both strings have English translator context. The refreshed 10-case main
browser matrix passes; every theme/viewport computes the same 14% shadow. No search behavior
changed in this follow-up.

Follow-up validation finished on 4 December: affected lint/build and the remaining test targets,
including all 723 Chrome tests, passed. The Browse target encountered a cleanup-hook timeout
during a roughly four-hour machine pause. Its fresh retry with `--maxWorkers=2 --skip-nx-cache`
passed all 565 tests without application or test changes. The interrupted invocation is not
reported as an all-green command; the successful target results and fresh retry establish the
final validation result.

## CI follow-up

The current CI run exposed two existing exceptions that expired on 30 November:
the [Quill security acceptance](quill-exception-review.md) and
[owning-project coverage debt](coverage-debt-review.md). Their reviews are recorded separately.
The real Search-state service now has two regression tests and its exception is removed;
the fresh Nuxeo-client run passed 891 tests. This brings the verified test total to 7,600.
No UI or production behavior changes were made in this CI follow-up, so the screenshots
below still represent the final UI.

## Reproducible headless checks

[Harness and run instructions](../../../apps/nuxeo-ui/e2e/README-design-audit.md) describe
the explicit fixture and live-layout modes. The complete interaction suite requires fixtures;
live layout requires valid environment credentials and nonempty Search results.

| Run                   | Coverage                                                                                                                                                                                                                                                       | Evidence                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Main matrix           | 1440, 1400, 1024, 768 and 390px, light and dark; all nine dialogs, focus/Escape, switched-dialog Tab, draft versus applied keyword, escaped metadata, saved-filter keyboard selection, Files/Reset, paging, sorting, views, selection and document navigation. | [JSON report](design-audit/final-verified/report.json)      |
| Extended interactions | Save dialog, fixture POST/GET roundtrip, Clear/reopen/Reset, empty response, injected 500 then Retry, CSV download.                                                                                                                                            | [JSON report](design-audit/extended-verified/report.json)   |
| Suggestions           | Actual hit-testing confirms four suggestion rows remain clickable over the workspace.                                                                                                                                                                          | [JSON report](design-audit/suggestion-verified/report.json) |
| Responsive layout     | 320, 375, 390 and 640px, both themes; no document overflow and actual phone scrolling to pagination.                                                                                                                                                           | [JSON report](design-audit/responsive-verified/report.json) |

Supplemental checks cover [administrator navigation](design-audit/navigation-admin-verified/report.json)
and [ordinary-user navigation](design-audit/navigation-user-verified/report.json) in both themes:
five groups/four dividers for administrators, four groups/three dividers for ordinary users,
correct Administration visibility, exact label order and no Search sidebar entry.
The [metadata interaction report](design-audit/metadata-verified/report.json) verifies actual
selection and clearing of Date, Nature, Size, People, Coverage, Categories, Tags and Collections,
checking the corresponding request parameters and selected checkbox/chip state. Logic remains
informational. These checks demonstrate client behavior, not backend authorization or filtering.

The screenshots use synthetic names and angle-bracket strings intentionally to verify escaping.
Noto Sans loads for the body, header, triggers and result rows. Collapsed navigation dividers
measure 40px. The row-spacing check reproduced a 0px gap before the final inset correction.
The API failure in the extended report is the deliberately injected error used to test Retry.
The final runs passed all 25 cases with zero failures and produced 186 screenshots;
the representative selection below is committed. Every final case measures the corrected
description-to-next-column gap at 16px.

## Screenshots

- [Light desktop and collapsed section dividers](design-audit/final-verified/light-1440-search.png)
- [Dark desktop](design-audit/final-verified/dark-1440-search.png)
- [Expanded native Satori navigation](design-audit/final-verified/light-1440-expanded-navigation.png)
- [Administrator navigation with all five groups](design-audit/navigation-admin-verified/light-1440-admin-navigation-expanded.png)
- [Files dropdown](design-audit/final-verified/light-1440-filter-1.png)
- [Date dropdown](design-audit/final-verified/light-1440-filter-4.png)
- [People dropdown](design-audit/final-verified/light-1440-filter-5.png)
- [Categories dropdown](design-audit/final-verified/light-1440-filter-7.png)
- [Tags dropdown](design-audit/final-verified/light-1440-filter-8.png)
- [Collections dropdown](design-audit/final-verified/light-1440-filter-9.png)
- [Saved filter set](design-audit/final-verified/light-1440-saved-filter.png)
- [Phone search](design-audit/final-verified/light-390-search.png)
- [Dark phone Properties dropdown](design-audit/final-verified/dark-390-filter-3.png)
- [Phone scrolled to the pager](design-audit/responsive-verified/light-390-pagination-scrolled.png)
- [Save dialog](design-audit/extended-verified/light-1440-save-dialog.png)
- [Reopened saved search](design-audit/extended-verified/light-1440-saved-reopened.png)
- [Empty results](design-audit/extended-verified/light-1440-empty.png)
- [Error state](design-audit/extended-verified/light-1440-error.png)
- [Successful Retry](design-audit/extended-verified/light-1440-retried.png)
- [Suggestions over the workspace](design-audit/suggestion-verified/light-1440-suggestions.png)
- [Selected date filter](design-audit/metadata-verified/light-1440-metadata-date.png)
- [Selected Nature filter](design-audit/metadata-verified/light-1440-metadata-nature.png)
- [Selected Size filter](design-audit/metadata-verified/light-1440-metadata-size.png)
- [Selected People filter](design-audit/metadata-verified/light-1440-metadata-people.png)
- [Selected Coverage filter](design-audit/metadata-verified/light-1440-metadata-coverage.png)
- [Selected Categories filter](design-audit/metadata-verified/light-1440-metadata-categories.png)
- [Selected Tags filter](design-audit/metadata-verified/light-1440-metadata-tags.png)
- [Selected Collections filter](design-audit/metadata-verified/light-1440-metadata-collections.png)
