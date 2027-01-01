# The UX design guide is followed strictly

Every screen and component built for the new end-user UI follows the **Nuxeo end-user design
guide**:
[`ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design`](https://github.com/ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design)
(private; ask the designer for access). It gives exact pixel values for size, spacing, radius,
colour role, elevation and icons. Treat them as requirements, not suggestions.

The designer's prototype is a **behaviour reference only**. Use it to see how something looks and
acts and to check a value. Never copy its code, and never take a value from it that the guide
states differently.

## Before you start

1. **Read the guide's current version, not a copy.** The repository changes often; on 9 Dec 2026
   alone it gained three commits after v0.3, one of them an icon audit. Check the latest commit
   before trusting any local copy, a zip, or a value quoted in a ticket:

   ```bash
   gh api repos/ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design/commits --jq '.[0].commit.committer.date'
   ```

   NXSAT-868's first round of evidence was checked against a v0.2 copy while v0.3 was live.

2. Read it in the order its `README.md` gives: `tokens.css`, `foundations.md`, `layout.md`,
   `components.md`, `behaviours.md`, `decisions-and-gaps.md`.
3. Find every value that applies to what you are building: the component's own section, the
   layout section for where it sits, and the `decisions-and-gaps.md` entries that mention it
   (the icon audit lives there).

## The rules

- **Exact values, from the guide only.** Use the guide's pixel values. **Never take a CSS value
  from the prototype**, including when the guide says a value comes from it ("not measured"): that
  is a gap too. When a value is missing, check `decisions-and-gaps.md`. When it is not there
  either, ask the designer; do not guess. If work cannot wait, use a placeholder on the guide's
  4px grid, list it as a gap in the PR, and replace it with the designer's answer.
- **Colour through variables.** Use the roles in `tokens.css` and our `--nxs-*` tokens
  ([design-tokens.md](design-tokens.md)), never a hand-written colour.
- **Satori icons only.** Every action icon is a Satori icon, by the names in the guide's icon
  audit. Where Satori has none, use the closest Satori icon the guide names, including a rotation
  it gives: Show details is `thumbnails` turned 90° anticlockwise. (The action bar's
  `iconRotation`, which sets that, arrives with NXSAT-878.) Never draw or import a substitute.
- **Satori components are not overridden.** When a Satori component renders differently from the
  guide, flag it to the designer and leave it. Example: Satori's action-bar button is 48 x 40 with
  12px corners; the guide's icon button is a 40px circle. Our own styling, and Material's own
  components, are brought to the guide, through Material's own tokens where they exist. The More
  actions menu is an example: the Satori theme leaves it at Material's defaults, so we set
  Material's menu tokens to the guide's Satori Menu/Basic.
- **A difference is a defect until the guide says otherwise.** "Close enough" is not a verdict.
  Either the value matches, or the difference is listed with where it comes from (our styling, or
  a Satori or Material component's own rendering) and who decides it.

## Evidence must measure the guide's values

A screenshot next to the prototype is not evidence of following the guide. Spacing problems are
invisible at a glance and obvious to a designer. Every UI ticket's evidence:

- **measures** each value the guide states for the component in a real browser (Playwright):
  sizes, gaps, padding, insets, offsets from the trigger, radius, shadow, colour role, icon name
  and its drawn geometry against the installed Satori sprite;
- **compares** each one with the guide (and with the prototype where the guide defers to it),
  one named check per value;
- **is seen failing on purpose.** Run the checks once against a build without the change and
  confirm the ones for the change go red;
- **lists what still differs** and why, rather than leaving it out of the screenshot.

For a component used in an overlay or at a page edge (menus, the viewer's controls), stage it
where the application puts it. A menu opened from a bar at the left of a story page opens
rightwards, while the same menu in the header opens leftwards. The difference is the stage, not
the component.

## Where the values are used

- Layout, elevation, motion and stacking tokens: [design-tokens.md](design-tokens.md).
- Component styles: each `nxs-` component's `.scss`, with a comment naming the guide section it
  follows.
