/**
 * The full-screen viewer's rules that do not need a DOM: which files it steps through, where
 * Previous and Next file go, what a key press does, and where focus goes back on close.
 */

/** The files the viewer steps through, and the opened file's place among them. */
export interface NxsViewerFileList<T> {
  readonly files: readonly T[];
  readonly index: number;
}

/**
 * The files the viewer steps through: the visible files of the page it was opened from, in order,
 * without folders and without repeats, plus the opened file at the end when it is not among them
 * (a file opened from a citation, say).
 *
 * `sameFile` decides when two entries are one file; by default they must be the same object.
 */
export function nxsViewerFileList<T>(
  visibleFiles: readonly T[],
  opened: T,
  options: {
    readonly isFolder?: (file: T) => boolean;
    readonly sameFile?: (a: T, b: T) => boolean;
  } = {},
): NxsViewerFileList<T> {
  const isFolder = options.isFolder ?? (() => false);
  const sameFile = options.sameFile ?? Object.is;
  const files: T[] = [];
  for (const file of visibleFiles) {
    if (!isFolder(file) && !files.some((kept) => sameFile(kept, file))) files.push(file);
  }
  let index = files.findIndex((file) => sameFile(file, opened));
  if (index < 0) {
    files.push(opened);
    index = files.length - 1;
  }
  return { files, index };
}

/**
 * The file `offset` steps from `index` among `count` files, or `null` past either end, and always
 * `null` while `count` is not a positive integer: the viewer does not wrap around (the preview
 * pane does).
 */
export function nxsViewerStepFile(index: number, count: number, offset: number): number | null {
  // A count still loading (NaN), zero, a fraction or a negative: there is nothing to step to.
  if (!Number.isInteger(count) || count < 1) return null;
  const next = index + offset;
  if (!Number.isInteger(next) || next < 0 || next >= count) return null;
  return next;
}

/** What a key press inside the viewer does. */
export type NxsViewerKeyAction = 'close' | 'previous' | 'next';

/** The parts of a `KeyboardEvent` the viewer reads. */
export interface NxsViewerKey {
  readonly key: string;
  readonly defaultPrevented: boolean;
  readonly target: EventTarget | null;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}

/**
 * What a key press inside the viewer does, or `null` for nothing.
 *
 * Escape closes the viewer unless something inside handled it first and called
 * `preventDefault()`: the More menu closes itself (its panel sits outside the viewer, so its
 * Escape never reaches here), and a property editor cancels its edit. In browser full screen
 * Escape belongs to the browser, which leaves full screen.
 *
 * Left and Right arrows step to the previous and next file (Right to the next one; in a right-to-left
 * layout, `rtl`, Left to the next one, as the title bar's Previous and Next icons turn), unless focus is in a field, a video
 * or editable text, a modifier is held, or a property edit is open. Overlays and composite widgets
 * keep their own arrows too: in browser full screen the overlay container moves inside the viewer
 * (`provideNxsViewerFullscreenOverlays`), so Left or Right in the More menu or a select panel would
 * otherwise bubble here and change the file under it. They are also left to the
 * browser when focus is in the file area and it scrolls sideways (`pansSideways`, a zoomed page
 * wider than the screen): there they are the keyboard's only way to pan.
 */
export function nxsViewerKeyAction(
  event: NxsViewerKey,
  state: {
    readonly editing: boolean;
    readonly fullscreen: boolean;
    readonly pansSideways?: boolean;
    /** The viewer is laid out right to left: the files run leftwards, so Left is Next. */
    readonly rtl?: boolean;
  },
): NxsViewerKeyAction | null {
  if (event.defaultPrevented) return null;
  if (event.key === 'Escape') return state.fullscreen ? null : 'close';
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return null;
  if (state.editing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  if (state.pansSideways) return null;
  if (nxsViewerTakesArrows(event.target)) return null;
  const forward = state.rtl ? 'ArrowLeft' : 'ArrowRight';
  return event.key === forward ? 'next' : 'previous';
}

/**
 * Whether arrows typed at `target` move inside it: a caret, a slider, a video's time, or a widget
 * whose items the arrows walk (a menu, a listbox, a tree, a grid, radio buttons, tabs), and
 * anything in an overlay.
 */
function nxsViewerTakesArrows(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      'input, textarea, select, video, audio, [contenteditable=""], [contenteditable="true"], ' +
        '.cdk-overlay-container, [role="menu"], [role="menubar"], [role="listbox"], ' +
        '[role="tree"], [role="grid"], [role="treegrid"], [role="radiogroup"], [role="tablist"]',
    )
  ) {
    return true;
  }
  const role = target.getAttribute('role');
  return role === 'slider' || role === 'spinbutton' || role === 'textbox';
}

/**
 * Puts focus back when the viewer closes, on the first of `candidates` that takes it. The host
 * lists them in order: the pane's eye button if it opened the viewer, the file's list row, then
 * whatever had focus when the viewer opened. Being on the page is not enough: a hidden or disabled
 * eye button ignores `focus()`, so each is tried until focus really moves. Returns the element that
 * took focus, or `null`.
 */
export function nxsViewerReturnFocus(
  candidates: readonly (HTMLElement | null | undefined)[],
): HTMLElement | null {
  for (const element of candidates) {
    if (!element?.isConnected) continue;
    element.focus();
    if (element.ownerDocument.activeElement === element) return element;
  }
  return null;
}

/** The edges `nxsViewerCovers` compares: a `DOMRect` or anything with the same four. */
export interface NxsViewerEdges {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Whether `cover` (the Properties panel lying over the page) hides all of `element`. Half a pixel
 * of slack absorbs sub-pixel layout. An element with no size is never covered: there is nothing of
 * it to hide.
 */
export function nxsViewerCovers(cover: NxsViewerEdges, element: NxsViewerEdges): boolean {
  const slack = 0.5;
  return (
    cover.right - cover.left > 0 &&
    element.right - element.left > 0 &&
    cover.left <= element.left + slack &&
    cover.right >= element.right - slack &&
    cover.top <= element.top + slack &&
    cover.bottom >= element.bottom - slack
  );
}

/**
 * Whether `cover` hides everything of `container` a user could reach: all of it, or, when it has
 * focusable parts (`parts`, their edges), every one of them. The Properties panel spans the
 * viewer's body from top to bottom, so a part counts as hidden when the panel covers it from left
 * to right, wherever it has scrolled to vertically: scrolling the Pages column never brings a
 * thumbnail out from under the panel. A part with no size is passed over; a part outside the
 * container to the left or right (a page scrolled sideways) may be scrolled into view, so it keeps
 * the container reachable. With no part, only `nxsViewerCovers` decides.
 *
 * At 375px the panel leaves a 7px strip of the Pages column showing but every thumbnail button
 * under it: the column is hidden, though the panel does not cover all of it.
 */
export function nxsViewerHidesReachable(
  cover: NxsViewerEdges,
  container: NxsViewerEdges,
  parts: readonly NxsViewerEdges[],
): boolean {
  if (nxsViewerCovers(cover, container)) return true;
  const verdicts = parts
    .map((part) => nxsViewerHidesPart(cover, container, part))
    .filter((hidden): hidden is boolean => hidden !== null);
  return verdicts.length > 0 && verdicts.every(Boolean);
}

/**
 * Whether `cover` hides one focusable `part` of `container`, by the rule `nxsViewerHidesReachable`
 * describes: covered from left to right by a panel that spans the container's height. `null` for
 * a part with no size, which is passed over.
 */
export function nxsViewerHidesPart(
  cover: NxsViewerEdges,
  container: NxsViewerEdges,
  part: NxsViewerEdges,
): boolean | null {
  if (part.right - part.left <= 0 || part.bottom - part.top <= 0) return null;
  const slack = 0.5;
  const spansHeight =
    cover.right - cover.left > 0 &&
    cover.top <= container.top + slack &&
    cover.bottom >= container.bottom - slack;
  if (!spansHeight) return false;
  const left = Math.max(part.left, container.left);
  const right = Math.min(part.right, container.right);
  if (right - left <= 0) return false;
  return cover.left <= left + slack && cover.right >= right - slack;
}

/** What hiding the page behind the viewer must leave alone. */
function nxsViewerKeepsVisible(element: Element): boolean {
  return (
    ['SCRIPT', 'STYLE', 'TEMPLATE', 'LINK', 'NOSCRIPT'].includes(element.tagName) ||
    element.classList.contains('cdk-overlay-container') ||
    element.hasAttribute('aria-live')
  );
}

/**
 * Hides the page behind the viewer from assistive technology and makes it inert, and returns what
 * puts it back as it was.
 *
 * The viewer does not use `aria-modal`: Material and the CDK open a menu or a select panel in the
 * overlay container at the end of `<body>`, outside the viewer, and a screen reader treats what is
 * outside an `aria-modal` dialog as unavailable even while it shows. Instead, as the CDK dialog
 * does, every sibling along the viewer's path up to `<body>` gets `aria-hidden="true"`, and `inert`
 * as well: `aria-hidden` alone leaves a control focusable from script, and focus would land on
 * something a screen reader cannot see (AGENTS/08-bug-patterns.md, `aria_hidden_focus_misuse`).
 * The overlay container, live regions (the CDK's announcer), scripts and styles are left alone.
 * Inside the overlay container nothing is hidden: the siblings there are other overlays. A sibling
 * added while the viewer is open is hidden as it arrives, until the viewer closes. What a sibling
 * had before (its own `aria-hidden`, its own `inert`) is what it gets back.
 */
export function nxsViewerHideBackground(element: Element): () => void {
  const hidden: { sibling: Element; ariaHidden: string | null; inert: boolean }[] = [];
  const hide = (sibling: Element) => {
    if (nxsViewerKeepsVisible(sibling) || hidden.some((entry) => entry.sibling === sibling)) return;
    hidden.push({
      sibling,
      ariaHidden: sibling.getAttribute('aria-hidden'),
      inert: sibling.hasAttribute('inert'),
    });
    sibling.setAttribute('aria-hidden', 'true');
    sibling.setAttribute('inert', '');
  };
  // Each parent along the path, with the child on the path that stays shown.
  const path = new Map<Element, Element>();
  const body = element.ownerDocument.body;
  for (let node: Element | null = element; node && node !== body; node = node.parentElement) {
    const parent: Element | null = node.parentElement;
    if (!parent || parent.closest('.cdk-overlay-container')) continue;
    path.set(parent, node);
    for (const sibling of Array.from(parent.children)) if (sibling !== node) hide(sibling);
  }
  // A sibling rendered after the viewer opened (a selection bar behind an `@if`) is hidden too,
  // with the same exemptions, until the viewer closes.
  const MutationObserverOf = element.ownerDocument.defaultView?.MutationObserver;
  const added = MutationObserverOf
    ? new MutationObserverOf((records) => {
        for (const record of records) {
          const kept = path.get(record.target as Element);
          for (const node of Array.from(record.addedNodes)) {
            if (node instanceof Element && node !== kept && node.parentElement === record.target) {
              hide(node);
            }
          }
        }
      })
    : null;
  for (const parent of path.keys()) added?.observe(parent, { childList: true });
  return () => {
    added?.disconnect();
    for (const { sibling, ariaHidden, inert } of hidden) {
      if (ariaHidden === null) sibling.removeAttribute('aria-hidden');
      else sibling.setAttribute('aria-hidden', ariaHidden);
      if (!inert) sibling.removeAttribute('inert');
    }
  };
}
