/**
 * How Administration lays out at each window width (design guide, layout.md, "Administration across
 * widths", 16 Dec 2026). Pure, so every band is unit-tested without a browser.
 *
 * - Over 1100px: the main navigation as the user left it, the column (232px), the page.
 * - 901 to 1100px: the main navigation drops to its icon rail while Administration is open, so the
 *   column (208px) can stay. If the user expands the navigation there, the select replaces the
 *   column.
 * - 721 to 900px: the column (232px) stays beside the page. (The guide makes the main navigation an
 *   overlay drawer here; this app keeps its own 675px rule, decision D1.)
 * - 720px and under: the select replaces the column.
 */

/** The window-width bands the guide names. */
export type AdminWidthBand = 'wide' | 'mid' | 'medium' | 'narrow';

/** Media queries for the band edges; the shell listens to them rather than to every resize. */
export const ADMIN_WIDTH_QUERIES = [
  '(max-width: 720px)',
  '(max-width: 900px)',
  '(max-width: 1100px)',
] as const;

export function adminWidthBand(windowWidth: number): AdminWidthBand {
  if (windowWidth <= 720) return 'narrow';
  if (windowWidth <= 900) return 'medium';
  if (windowWidth <= 1100) return 'mid';
  return 'wide';
}

export interface AdminLayout {
  /** The column beside the page. */
  readonly column: boolean;
  /** The column at its 208px width (901 to 1100px). */
  readonly compactColumn: boolean;
  /** The "Administration page" select at the top of the page. */
  readonly select: boolean;
}

const NONE: AdminLayout = { column: false, compactColumn: false, select: false };

export function adminLayout(state: {
  readonly inAdministration: boolean;
  readonly pageCount: number;
  readonly band: AdminWidthBand;
  readonly navCollapsed: boolean;
}): AdminLayout {
  if (!state.inAdministration || state.pageCount === 0) return NONE;
  switch (state.band) {
    case 'wide':
    case 'medium':
      return { column: true, compactColumn: false, select: false };
    case 'mid':
      return state.navCollapsed
        ? { column: true, compactColumn: true, select: false }
        : { column: false, compactColumn: false, select: true };
    case 'narrow':
      return { column: false, compactColumn: false, select: true };
  }
}

/**
 * Whether the shell should collapse the main navigation to its rail for Administration, or give
 * back an expanded navigation it collapsed earlier.
 *
 * It acts on a change only: on *entering* the state that wants a rail (Administration open at 901
 * to 1100px) and on *leaving* it. While the state holds, the navigation is the user's: expanding
 * it there is how they ask for the select instead of the column, so it must not be collapsed
 * again.
 *
 * `autoCollapsed` is the shell's own record that the current collapse is its doing. The guide says
 * the automatic collapse is not remembered as the user's choice, so on leaving it is undone, and
 * only a collapse of the shell's own is.
 */
export function adminRailAction(state: {
  readonly inAdministration: boolean;
  readonly band: AdminWidthBand;
  readonly navCollapsed: boolean;
  readonly autoCollapsed: boolean;
  /** Whether the previous evaluation already wanted a rail. */
  readonly wantedRail: boolean;
}): 'collapse' | 'restore' | 'none' {
  const wantsRail = state.inAdministration && state.band === 'mid';
  if (wantsRail && !state.wantedRail) return state.navCollapsed ? 'none' : 'collapse';
  if (!wantsRail && state.wantedRail && state.autoCollapsed) return 'restore';
  return 'none';
}

/** Whether Administration wants the rail in this state; the shell keeps it for the next call. */
export function adminWantsRail(state: {
  readonly inAdministration: boolean;
  readonly band: AdminWidthBand;
}): boolean {
  return state.inAdministration && state.band === 'mid';
}
