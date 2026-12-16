/**
 * The rules behind the full-screen viewer's page thumbnails column (NXSAT-874): which pages a
 * click selects, which page scrolling has brought to the reading line, and when the selection
 * follows that page.
 *
 * Kept free of Angular and the DOM so each rule is tested on its own, and the column and the viewer
 * stage apply the same one.
 */

/** How a click on a thumbnail changes the selection. */
export type NxsViewerSelectionMode = 'single' | 'toggle' | 'range';

/**
 * The selection mode a click asks for. Ctrl or Cmd toggles; Shift selects a range; a plain click
 * selects one page. Ctrl or Cmd wins over Shift, as in the prototype.
 */
export function nxsViewerSelectionMode(event: {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}): NxsViewerSelectionMode {
  if (event.ctrlKey || event.metaKey) return 'toggle';
  if (event.shiftKey) return 'range';
  return 'single';
}

function pageCountOf(pageCount: number): number {
  return Number.isFinite(pageCount) && pageCount >= 1 ? Math.floor(pageCount) : 1;
}

function isPage(page: number, last: number): boolean {
  return Number.isInteger(page) && page >= 1 && page <= last;
}

/** `pages` limited to real pages of the file, without repeats, in page order. */
function normalise(pages: Iterable<number>, last: number): number[] {
  const valid = new Set<number>();
  for (const page of pages) if (isPage(page, last)) valid.add(page);
  return [...valid].sort((a, b) => a - b);
}

/**
 * The selection after a click on page `clicked`.
 *
 * - `single`: only the clicked page.
 * - `toggle`: the clicked page is added, or removed if it was selected, except that the last
 *   selected page cannot be removed.
 * - `range`: every page from the current page to the clicked one, in either direction.
 *
 * A click on a page outside the file changes nothing. Pages outside the file in `selected` (left
 * over from a longer file) are dropped.
 */
export function nxsViewerSelectPages(
  selected: Iterable<number>,
  clicked: number,
  currentPage: number,
  pageCount: number,
  mode: NxsViewerSelectionMode,
): readonly number[] {
  const last = pageCountOf(pageCount);
  const before = normalise(selected, last);
  if (!isPage(clicked, last)) return before;
  if (mode === 'single') return [clicked];
  if (mode === 'toggle') {
    if (!before.includes(clicked)) return normalise([...before, clicked], last);
    return before.length > 1 ? before.filter((page) => page !== clicked) : before;
  }
  const current = isPage(currentPage, last) ? currentPage : clicked;
  const from = Math.min(current, clicked);
  const to = Math.max(current, clicked);
  return Array.from({ length: to - from + 1 }, (_, at) => from + at);
}

/**
 * The selection once the page on screen has changed by scrolling or paging: a single selection
 * follows the page, a selection of several pages is kept. This is the prototype's rule, so a user
 * who picked pages to rotate does not lose them by scrolling.
 */
export function nxsViewerSelectionForPage(
  selected: Iterable<number>,
  currentPage: number,
  pageCount: number,
): readonly number[] {
  const last = pageCountOf(pageCount);
  const kept = normalise(selected, last);
  if (kept.length > 1) return kept;
  return isPage(currentPage, last) ? [currentPage] : kept.length ? kept : [1];
}

/**
 * The share of the visible document area, from its top, at which the page on screen is read.
 * A page counts as current once its top has scrolled above this line.
 */
export const NXS_VIEWER_READING_LINE = 0.35;

/**
 * The page on screen: the last page whose top is at or above the reading line, from 1.
 *
 * `pageTops` are the top edges of the pages in order, and `areaTop` and `areaHeight` describe the
 * visible document area, all in the same coordinates (for example from `getBoundingClientRect`).
 * Before the first page reaches the line, page 1 is on screen.
 */
export function nxsViewerPageAtReadingLine(
  pageTops: readonly number[],
  areaTop: number,
  areaHeight: number,
): number {
  const line = areaTop + Math.max(0, areaHeight) * NXS_VIEWER_READING_LINE;
  let current = 1;
  pageTops.forEach((top, at) => {
    if (top <= line) current = at + 1;
  });
  return current;
}
