# Design tokens (`--nxs-*`)

The layout, elevation, motion and stacking values from the Nuxeo UX design guide
(<https://github.com/ShaneMaciakHyland/Hyland-Nuxeo-Product-UX-Design>, taken from draft v0.2; its
`tokens.css` and `foundations.md` are unchanged in v0.3) live in one file:
`libs/shared/satori-components/src/styles/_tokens.scss`. It is `@use`d once from
`apps/nuxeo-ui/src/styles.scss` and from both Storybook themes.

## Colour is not here, with two exceptions

Satori already emits the guide's colour roles (`--mat-sys-*`, `--sat-sys-*`) with identical light and dark
values, so use those. Two guide names map to existing tokens:

| Guide name                          | Use                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| `--search-hit`, `--search-hit-text` | `--nxs-search-hit`, `--nxs-search-hit-text` (`apps/nuxeo-ui/src/styles.scss`) |
| `--sat-sys-surface-loud`            | `--sat-sys-inverse-surface-loud`                                              |

Do not copy the guide's `tokens.css`. Its `:root` rules lose to Satori's `html[data-app-theme]` selectors and
would add a second dark-mode mechanism.

### Except where Satori emits nothing

Two kinds of guide colour role need a token of ours, so `_tokens.scss` declares them:

- `--nxs-on-cat-icon`, the guide's `--sat-sys-on-cat-icon`: white in both schemes.
- `--nxs-chart-purple`, `-blue`, `-pink`, `-teal`, `-yellow`, `-green` and `-red`, the charts'
  colours (NXSAT-944). The guide draws charts in `--sat-sys-cat-<colour>-icon`, which the Satori theme
  emits; the library also renders without Satori (Material only), where no `--sat-sys-*` exists. Each
  reads Satori's `-icon` token first, so the Satori theme's value wins, and otherwise is the guide's
  light and dark value inside `light-dark()`. That follows the `color-scheme` each
  `html[data-app-theme]` already sets, so it adds no second dark-mode mechanism.

## Rules

1. New tokens are added to `_tokens.scss`. Existing names are never renamed.
2. Declare on `:root` only. A customer's `themes[].tokens` are inline on `<html>`; a redeclaration on `:host`
   would beat them through inheritance.
3. Never `@use` Satori in `satori-components` (`checkSatoriComponentsDependencies`).
4. Components consume with `var(--nxs-...)`. No colour literal on an added line outside a `--*` declaration
   (`checkThemeTokens`).
5. Where a token names a side, use logical properties (`inline`/`block`) for RTL.
6. A feature migrates its own literals to tokens in its own PR. Do not mass-replace across features.

## Not tokens (decided elsewhere)

- Density: Satori density is compile-time. The 36px filter set needs a per-component mechanism.
- Breakpoints: CSS cannot use `var()` in a media query, so widths stay literal. Prefer container queries.
- Dark toggle: a product decision. Theme choice is local-dev only today.
