# Navigation layout and Escape follow-up

Verified on 9 December 2026 in the isolated preview at `http://localhost:4206`, on
`fix/nxsat-820-navigation-overlap`, based on integration commit `f7b0e52f3`.
The browser report records that base plus the working-tree files exercised before committing.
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
- `npx nx affected -t lint build test --base=origin/integration/nxsat-ux --parallel=2 --outputStyle=static`
  passed. The application suite passed **770 ChromeHeadless tests**, including eight new
  navigation dismissal/focus/composition regressions. Existing lint and build warnings remain.
- Changed-SCSS stylelint and the repository pre-PR scan passed.
- The browser uses deterministic HTTP fixtures. This verifies client layout and interactions,
  not live-server authentication, persistence or authorization. It is not a WCAG certification.

[Reproduction instructions](../../../apps/nuxeo-ui/e2e/README-design-audit.md) ·
[Browser report with all case measurements](report.json)

The full local capture is in `output/headless-audit/navigation-pr-verified` (38 screenshots);
representative screenshots are committed below. The literal markup in document titles is
intentional fixture data used to verify escaped text rendering.

## Desktop: content pushed to the right

![Desktop expanded navigation and resized workspace](desktop-after.png)

![Desktop expanded navigation in dark theme](desktop-dark.png)

## Mobile: overlay retained

![Mobile expanded navigation with dimmed backdrop](mobile-overlay.png)

## Mobile: Escape restores focus

![Mobile after Escape, with focus on the navigation trigger](mobile-escape.png)
