/**
 * The rules behind the full-screen viewer's controls bar (NXSAT-873): which page a typed value goes
 * to, which zoom a typed value or a step lands on, and which pages a Rotate turns.
 *
 * Kept free of Angular and the DOM so each rule is tested on its own and the bar, the viewer shell
 * and the pages column all apply the same one.
 */

/** The zoom levels Zoom in and Zoom out step through, in percent. */
export const NXS_VIEWER_ZOOM_STEPS: readonly number[] = [25, 50, 75, 100, 125, 150, 200, 300, 400];

/** The narrowest zoom, in percent. A typed value below it is raised to it. */
export const NXS_VIEWER_ZOOM_MIN = NXS_VIEWER_ZOOM_STEPS[0];

/** The widest zoom, in percent. A typed value above it is lowered to it. */
export const NXS_VIEWER_ZOOM_MAX = NXS_VIEWER_ZOOM_STEPS[NXS_VIEWER_ZOOM_STEPS.length - 1];

/** The zoom a file opens at, and returns to each time the viewer moves to another file. */
export const NXS_VIEWER_ZOOM_DEFAULT = 100;

/** A page's clockwise turn, in degrees. */
export type NxsViewerRotation = 0 | 90 | 180 | 270;

/** Each page's turn, by page number. A page that is not in the map is not turned. */
export type NxsViewerRotations = ReadonlyMap<number, NxsViewerRotation>;

/**
 * The page count as the bar treats it: a whole number, at least 1. A file that is not a paged
 * document has one page, and a count that is missing or broken must not leave the bar with no
 * page to show.
 */
export function nxsViewerPageCount(pageCount: number): number {
  return Number.isFinite(pageCount) && pageCount >= 1 ? Math.floor(pageCount) : 1;
}

/** `page` limited to 1 to `pageCount`. */
export function nxsClampViewerPage(page: number, pageCount: number): number {
  const last = nxsViewerPageCount(pageCount);
  if (!Number.isFinite(page)) return 1;
  return Math.min(last, Math.max(1, Math.trunc(page)));
}

/**
 * The page a value typed in the page field goes to when the user presses Enter.
 *
 * A number is limited to 1 to N, so 99 in a 6-page file goes to page 6 and 0 goes to page 1.
 * Anything that does not start with a number keeps the current page. The number is read the way
 * the prototype reads it (`parseInt`): leading spaces and a sign are allowed and anything after the
 * digits is ignored, so "4 " and "4." both go to page 4.
 *
 * Deviation from the prototype, on purpose: the prototype's `parseInt(value) || current` keeps the
 * current page for "0". The acceptance criteria say 0 becomes 1, and they win.
 */
export function nxsViewerPageFromInput(
  text: string,
  currentPage: number,
  pageCount: number,
): number {
  const typed = Number.parseInt(text, 10);
  if (Number.isNaN(typed)) return nxsClampViewerPage(currentPage, pageCount);
  return nxsClampViewerPage(typed, pageCount);
}

/** `zoom` rounded to a whole percent and limited to the zoom range. */
export function nxsClampViewerZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return NXS_VIEWER_ZOOM_DEFAULT;
  return Math.min(NXS_VIEWER_ZOOM_MAX, Math.max(NXS_VIEWER_ZOOM_MIN, Math.round(zoom)));
}

/**
 * The zoom a value typed in the zoom field lands on when the user presses Enter.
 *
 * The field shows "100%", so a trailing percent sign is accepted, and so is a decimal, with a point
 * or a comma: the field's decimal keyboard gives a comma in locales such as French or German, and
 * `parseFloat` would stop at it ("150,6" read as 150). No zoom reaches a thousand, so a comma is
 * never a thousands separator here. The value is rounded to a whole percent and limited to 25 to
 * 400. Anything that does not start with a number keeps the current zoom, including the word
 * "Infinity", which `parseFloat` would otherwise read as one; a number too large to hold ("1e999")
 * is limited like any other. A typed value does not snap to a step: 110 stays 110, and the next
 * Zoom in goes to 125.
 *
 * Deviations from the prototype, on purpose: the prototype reads the field with `parseInt`, so it
 * truncates (150.6 stays 150) where the acceptance criteria say rounded (151), and its
 * `|| current` keeps the current zoom for "0" where the criteria limit it to 25.
 */
export function nxsViewerZoomFromInput(text: string, currentZoom: number): number {
  const typed = Number.parseFloat(text.replace(/,/g, '.'));
  if (Number.isNaN(typed) || !/^\s*[+-]?[\d.,]/.test(text)) return nxsClampViewerZoom(currentZoom);
  // nxsClampViewerZoom treats a non-finite zoom as unknown; an overflowing typed number is not.
  return nxsClampViewerZoom(Number.isFinite(typed) ? typed : Math.sign(typed) * Number.MAX_VALUE);
}

/** The next step above `zoom`, or `zoom` itself, limited, when there is none. */
export function nxsViewerZoomIn(zoom: number): number {
  const current = nxsClampViewerZoom(zoom);
  return NXS_VIEWER_ZOOM_STEPS.find((step) => step > current) ?? current;
}

/** The next step below `zoom`, or `zoom` itself, limited, when there is none. */
export function nxsViewerZoomOut(zoom: number): number {
  const current = nxsClampViewerZoom(zoom);
  for (let at = NXS_VIEWER_ZOOM_STEPS.length - 1; at >= 0; at -= 1) {
    if (NXS_VIEWER_ZOOM_STEPS[at] < current) return NXS_VIEWER_ZOOM_STEPS[at];
  }
  return current;
}

/** What the bar's buttons may do right now. Each `false` is a disabled button, not a hidden one. */
export interface NxsViewerControlsAvailability {
  readonly previousPage: boolean;
  readonly nextPage: boolean;
  readonly zoomIn: boolean;
  readonly zoomOut: boolean;
}

export function nxsViewerControlsAvailability(
  page: number,
  pageCount: number,
  zoom: number,
): NxsViewerControlsAvailability {
  const last = nxsViewerPageCount(pageCount);
  const current = nxsClampViewerPage(page, last);
  const level = nxsClampViewerZoom(zoom);
  return {
    previousPage: current > 1,
    nextPage: current < last,
    zoomIn: level < NXS_VIEWER_ZOOM_MAX,
    zoomOut: level > NXS_VIEWER_ZOOM_MIN,
  };
}

/**
 * The pages a Rotate turns: the pages selected in the thumbnails column while it is open, in page
 * order, or else only the current page. The count is what the button's label reports ("Rotate this
 * page" for one, "Rotate N selected pages" for more).
 *
 * Selected numbers outside 1 to N, and repeats, are dropped: a selection kept from a longer file
 * must not turn pages that do not exist. If nothing valid is left, the current page is turned.
 */
export function nxsViewerRotateTargets(
  currentPage: number,
  pageCount: number,
  thumbnailsOpen: boolean,
  selectedPages: Iterable<number>,
): readonly number[] {
  const last = nxsViewerPageCount(pageCount);
  const current = nxsClampViewerPage(currentPage, last);
  if (!thumbnailsOpen) return [current];
  const valid = new Set<number>();
  for (const page of selectedPages) {
    if (Number.isInteger(page) && page >= 1 && page <= last) valid.add(page);
  }
  return valid.size > 0 ? [...valid].sort((a, b) => a - b) : [current];
}

/** `rotations` with each of `pages` turned a further 90 degrees clockwise. The input is not changed. */
export function nxsRotateViewerPages(
  rotations: NxsViewerRotations,
  pages: readonly number[],
): NxsViewerRotations {
  const next = new Map(rotations);
  for (const page of pages) {
    const turned = (((next.get(page) ?? 0) + 90) % 360) as NxsViewerRotation;
    if (turned === 0) next.delete(page);
    else next.set(page, turned);
  }
  return next;
}
