# Navigation layout and Escape follow-up

Verified on 9 December 2026 in the isolated preview at `http://localhost:4206`, on
`fix/nxsat-820-navigation-overlap`, based on PR commit `7a0b18ec2` (integration base `f7b0e52f3`).
The browser report records that base plus the working-tree files exercised before committing the review fixes.
This is a separate app-shell follow-up to #706, targeting `integration/nxsat-ux`.

## Behavior and scope

- Above 675px, expanding navigation pushes and shrinks the workspace. Content remains clickable.
  Collapse restores the 56px rail.
- At 675px and below, navigation stays an overlay with a dimmed backdrop and outside-click dismissal.
- Escape closes expanded navigation and focuses the visible desktop or mobile trigger. A child
  control that already consumed Escape retains ownership of the event.
- In Search, Escape closes navigation first; subsequent Escape retains Search's existing behavior.
  Escape during IME composition leaves both navigation and Search open.
- Resizing an open panel switches between these layouts. Reduced motion disables workspace movement.

The implementation retains native Satori navigation, state, width (308px), breakpoint (675px),
items, skip link and motion tokens. Satori 1.0 has no docked-container input, so three scoped
style adaptations adjust the content offset and pointer handling and hide the desktop backdrop.
These deliberately documented adaptations do not patch dependency source. This matches the
requested push/overlay behavior while retaining Satori's dimensions, rather than introducing
the design guide's 288px/720px dimensions.

Department, new search scopes, search APIs and result components are outside this change.

## Verification

- **12/12 headless Chrome cases passed**, at 1440, 1024, 768, 676, 675 and 390px in light and dark themes.
- Actual element bounds show desktop content begins at x=308 (the panel's right edge) and shrinks
  by 252px compared with the collapsed rail. Mobile content stays at x=0 under the overlay.
- Real clicks verify desktop filters remain usable while navigation stays open; filter Escape
  does not also close navigation. Mobile backdrop dismissal, Escape, focus restoration, Search
  Escape priority, IME Escape, Dashboard selection, resizing and reduced motion pass.
- `npx nx affected -t lint build test --base=origin/integration/nxsat-ux --parallel=3 --outputStyle=static`
  passed. The application suite passed **775 ChromeHeadless tests**, including thirteen new
  navigation dismissal/focus/composition regressions. The shared component suite passed 2,219 tests,
  including two new picker Escape tests. Existing lint and build warnings remain.
- Changed-SCSS stylelint and the repository pre-PR scan passed.
- The browser uses deterministic HTTP fixtures. This verifies client layout and interactions,
  not live-server authentication, persistence or authorization. It is not a WCAG certification.

[Reproduction instructions](../../../apps/nuxeo-ui/e2e/README-design-audit.md) ·
[Browser report with all case measurements](report.json)

The full local capture is in `output/headless-audit/navigation-round6-fixed` (58 screenshots);
representative screenshots are committed below. The literal markup in document titles is
intentional fixture data used to verify escaped text rendering.

## Review regression checks

Copilot identified picker Escape bubbling and a narrow desktop Search-header overlap. The
pre-fix browser run reproduced picker dismissal failures at 1440px and 676px. After fixing the
shared picker and using a workspace container query, all 12 cases passed. The expanded audit
checks picker dismissal/focus, Search and Clear clicks, Settings, actual filter dismissal,
and absence of renderer errors before reporting success.

A second Copilot round found that shell propagation stops prevented a hovered About tooltip
from closing while focus was in Search. Two real-component Chrome regressions reproduced this
with navigation expanded and collapsed; both pass after removing the propagation stops.
The navigation guards still prevent duplicate dismissal, and all 12 browser cases pass.

A third round reproduced collection-rename Escape also closing navigation. The collection
editor and comment editor now prevent the event's default while
allowing it to bubble for document-level tooltip dismissal. Their three regression tests fail
before the fix and pass after it. The browser audit exercises the real collection editor inside
the shell at every desktop width, checking cancellation without an update, unchanged title,
expanded navigation, pencil focus, and clickable Save/Cancel controls. It also exposed a narrow
editable-title overlap with global Search; the title and Search now occupy separate rows when
space is limited, and the editor input can shrink.

![Collection rename controls remain accessible at narrow desktop width](collection-editing.png)

![Escape cancels renaming and keeps desktop navigation expanded](collection-escape.png)

A fourth round extended Assets picker Escape coverage from its backdrop to the actual checkbox,
Reset and Done controls. Those three regressions reproduced the missed dismissal. The picker now
handles Escape throughout its panel, ignores consumed/composition events, and uses the existing
Angular CDK overlay and focus trap to stay above the filter drawer at narrow desktop widths.
Reset still buffers the default columns until Done; cancellation never applies pending columns.
The Chrome audit verifies initial focus, Tab/Shift+Tab containment, dismissal from each control,
opener focus and unchanged navigation/columns. Outside-click dismissal uses the CDK native
backdrop, so overlay transforms cannot shrink its hit area. The audit clicks outside the picker
and checks dismissal/focus without closing navigation. All 12 cases pass with zero renderer errors.
The picker accessible name also has a compiled English fallback for catalogue-load failure.

![Assets picker remains usable above the feature drawer at 676px](assets-picker-open.png)

![Assets picker Escape restores its opener without collapsing navigation](assets-picker-escape.png)

A fifth round found two boundary cases. CDK's automatic Escape close is disabled so the Assets
picker's consumed/IME guard owns dismissal; tests now use keyCode 27 and assert the dialog stays
attached, followed by normal dismissal and reopening. The pre-fix browser run reproduced a
consumed Escape detaching the dialog. Comment-edit Escape is handled by the whole composer,
covering its textarea, Save and Cancel buttons for both comments and replies. Four shared
component regressions and two real-component Chrome shell regressions reproduced the missed
button cancellation/navigation collapse before the fix and pass afterward.

A sixth round reproduced focus falling to the document body when Escape canceled editing from
Save or Cancel. Explicit cancellation now restores focus after rendering to the matching comment
or reply actions button; background resets do not move focus. Four shared regressions and two
real-component Chrome shell regressions assert the exact focus destination. Sonar's dialog
semantics finding is also fixed by using a native dialog element for the Assets picker while
retaining its CDK focus trap, backdrop and guarded dismissal. All 12 browser cases pass.

![Narrow desktop Search header without overlapping actions](desktop-narrow.png)

## Desktop: content pushed to the right

![Desktop expanded navigation and resized workspace](desktop-after.png)

![Desktop expanded navigation in dark theme](desktop-dark.png)

## Mobile: overlay retained

![Mobile expanded navigation with dimmed backdrop](mobile-overlay.png)

## Mobile: Escape restores focus

![Mobile after Escape, with focus on the navigation trigger](mobile-escape.png)
