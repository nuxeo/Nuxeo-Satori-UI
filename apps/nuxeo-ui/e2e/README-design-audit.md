# NXSAT-820 headless UI audit

This is a real Chrome UI audit with two explicit data modes. `--mode live` requires
`NUXEO_USER` and `NUXEO_PASS` and validates the identity through the repository's shared
identity guard. `--mode fixture` intercepts Nuxeo requests with deterministic test data.
Live mode is restricted to `--only layout`, requires a populated Search result set, and
verifies the live principal before and after rendering. All functional scenarios require
fixture mode because their assertions depend on the declared fixture data.
Fixture results demonstrate client rendering and interaction behavior; they **do not**
demonstrate backend search correctness, live authentication, or server persistence.
The harness changes no application source or runtime authentication implementation.

Install the audit dependency separately from repository dependencies:

```powershell
npm install --prefix output/headless-audit --no-save --package-lock=false playwright@1.65.2
```

Start the app in a separate terminal with the intended proxy and an available port. The
audit does not start or stop the app server. For example:

```powershell
node node_modules/@angular/cli/bin/ng.js serve nuxeo-ui --host=127.0.0.1 --port=4205 --proxy-config=<existing-proxy-config>
```

Run against the served application, using installed Google Chrome in headless mode:

```powershell
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase final-verified --widths 1440,1400,1024,768,390
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase extended-verified --only extended --widths 1440 --themes light
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase suggestion-verified --only suggestions --widths 1440 --themes light
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase responsive-verified --only layout --widths 320,375,390,640 --themes light,dark
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode live --phase live-layout --only layout
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase navigation-user-verified --only navigation --fixture-role user --widths 1440
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase navigation-admin-verified --only navigation --fixture-role admin --widths 1440
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --mode fixture --phase metadata-verified --only metadata --widths 1440 --themes light
```

`--base-url` defaults to `http://127.0.0.1:4205`; `--height` defaults to 900. The default
themes are `light,dark`. Use a new `--phase` name to keep separate attempts. Screenshots,
CSV downloads, and `report.json` are written beneath `output/headless-audit/<phase>/`.
Reports identify the checked-out commit and modified tracked files, so an uncommitted
staged run cannot be mistaken for a published-head run. Credentials and storage state are
not written to artifacts.
The modified-file list compares against `HEAD`, so it includes both staged and unstaged changes.

For the separate navigation layout follow-up, use its isolated preview:

```powershell
node apps/nuxeo-ui/e2e/nxsat-820-design-audit.mjs --base-url http://127.0.0.1:4206 --mode fixture --only navigation-layout --phase navigation-final --widths 1440,1024,768,676,675,390 --themes light,dark
```

This checks desktop push layout and workspace clicks, the native mobile overlay and outside
click, Escape dismissal/focus restoration, independent filter and Search dismissal, navigation
selection, reduced motion, and resizing an open panel across the mobile breakpoint. These are
interaction contracts, not a new WCAG conformance verdict.

The matrix checks all nine filter dialogs, viewport fit, focus capture and Escape
restoration, switched-dialog Tab navigation, applied query versus unsubmitted draft,
literal title/description/path rendering, keyboard saved-filter selection, Files scope
and Reset, pagination, sort, all three result views, page selection and clearing, and
keyboard document navigation. It records fonts, theme, divider widths, reduced-motion
navigation duration, computed workspace shadows, browser exceptions, and failed API responses. Wide viewports also
capture expanded navigation.
The table assertion measures the first description's right edge against the next grid
cell's left edge and requires at least 16 pixels of separation. Phone runs scroll the
actual page container to pagination and capture the reachable controls.

The fixture-only extended flow drives the actual Save Search dialog and a POST/GET
round trip against an in-memory fixture map, then checks Clear/reopen/Reset, empty results,
an injected HTTP 500 followed by Retry, and CSV download. Live writes are deliberately
disabled in this flow. The suggestion flow uses actual browser hit-testing on rows that
overlap the filter workspace.

The supplemental navigation scenarios verify administrator and ordinary-user presentation:
Administration visibility, no Search navigation entry, exact label order and group boundaries,
40-pixel collapsed dividers, and expanded-navigation screenshots. `--fixture-role` defaults
to `user`; these are client visibility-rule checks, not server authorization tests.
Expanded-navigation captures wait for finite native animations to finish and assert every
visible navigation icon stays inside the settled panel and viewport. The report records
the animation count and icon rectangles. These expanded captures use Playwright's "animations: 'allow'"
after settling: disabling animations during capture can change the native navigation's painted icon positions.
Visual inspection complements the element bounds check.
The metadata scenario selects and clears date, nature, size, People, Coverage, Categories,
Tags, and Collections through their actual controls, asserting outgoing parameters and
selected checkboxes/chips. It also checks that Logic remains informational. Fixture results
are deliberately stable: these assertions do not certify backend filtering correctness.

Keep the development server stable during a run: hot module replacement can interrupt a
case and is reported as a failed attempt. A failed fixture selector or timed-out rebuild
is not negative evidence of a product defect. Inspect the JSON and screenshots before
characterizing a failure.
