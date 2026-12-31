import {
  PACKAGED_ADMIN_PAGES,
  adminPageForUrl,
  type AdminPageDescriptor,
} from '@nuxeo/satori-platform/extensions';

/**
 * How Administration lays out at each window width (design guide, layout.md, "Administration across
 * widths", 16 Dec 2026). Pure, so every band is unit-tested without a browser.
 *
 * - Over 1100px: the main navigation as the user left it, the column (232px), the page.
 * - 901 to 1100px: the main navigation drops to its icon rail while Administration is open, so the
 *   column (208px) can stay. If the user expands the navigation there, the select replaces the
 *   column.
 * - 721 to 900px: the column (232px) stays beside the page. The guide makes the main navigation an
 *   overlay drawer here, so the column never shares the width with it. This app keeps its own 675px
 *   rule (decision D1), so the navigation docks here and can be expanded; when it is, the select
 *   replaces the column as it does at 901 to 1100px, or the page would be left about 280px.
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
      return { column: true, compactColumn: false, select: false };
    case 'medium':
      return state.navCollapsed
        ? { column: true, compactColumn: false, select: false }
        : { column: false, compactColumn: false, select: true };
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
 * the automatic collapse is not remembered as the user's choice, so it is undone when the user
 * leaves Administration or widens the window, and only a collapse of the shell's own is.
 *
 * Narrowing is not widening: it never gives the navigation back. Between 721 and 900px it would
 * dock expanded beside the column, and at 720px and under the same state opens the mobile overlay
 * over the page. The shell keeps its claim instead, and gives the navigation back once the window
 * is wide enough again (or, between 721 and 900px, once the user has left Administration).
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
  const roomForExpandedNav =
    state.band === 'wide' ||
    state.band === 'mid' ||
    (state.band === 'medium' && !state.inAdministration);
  if (!wantsRail && state.autoCollapsed && roomForExpandedNav) return 'restore';
  return 'none';
}

/**
 * Whether the current collapse is still the shell's own. It stops being so the moment the nav is
 * expanded by anyone, so a collapse that follows is the user's and is left alone.
 */
export function adminRailOwnership(autoCollapsed: boolean, navCollapsed: boolean): boolean {
  return autoCollapsed && navCollapsed;
}

/** Whether Administration wants the rail in this state; the shell keeps it for the next call. */
export function adminWantsRail(state: {
  readonly inAdministration: boolean;
  readonly band: AdminWidthBand;
}): boolean {
  return state.inAdministration && state.band === 'mid';
}

/**
 * The page the header names: the listed page that owns the URL, or, when a manifest hides that
 * page but its route still opens, the registered page that owns it (packaged, or a customer
 * layer's replacement), or, last, the packaged page whose route it is. Hiding an entry hides it from the
 * column and the select only; the page itself has no heading of its own any more, so without this
 * a hidden page that is still reachable (Audit, say) is named by nothing but "Administration".
 * The column and the select keep using the listed pages alone, so the hidden page is never shown
 * as current there.
 */
export function adminHeaderPage(
  listed: readonly AdminPageDescriptor[],
  registered: readonly AdminPageDescriptor[],
  url: string,
): AdminPageDescriptor | null {
  // The longest path that owns the URL wins across all three, so a hidden page nested under a
  // listed one (`/administration/audit/export` under Audit) is named itself, not its parent. On an
  // equal path the order breaks the tie, because `adminPageForUrl` keeps the first of equal
  // length: the listed page (with the manifest's relabel and the user's rules), then the
  // registered one, then the packaged page whose route a customer's replacement moved away from.
  return adminPageForUrl([...listed, ...registered, ...PACKAGED_ADMIN_PAGES], url);
}

/**
 * Whether `url` is `page`'s own address rather than a page beneath it (a user's detail page under
 * Users & Groups), so the header shows the page's one-line description only on the page itself.
 * The query and fragment are ignored: `/administration/audit#top` is still Audit itself.
 */
export function adminUrlIsPageItself(page: AdminPageDescriptor | null, url: string): boolean {
  return page !== null && page.path === url.split(/[?#]/, 1)[0];
}
