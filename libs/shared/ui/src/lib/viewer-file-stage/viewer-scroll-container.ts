/**
 * The nearest ancestor of `element` that scrolls (`overflow` `auto` or `scroll` on either axis),
 * or `null` for the browser window. An ancestor that only clips (`hidden`, `clip`) is passed over:
 * it is not where the user scrolls.
 */
export function scrollContainerOf(element: Element): HTMLElement | null {
  for (let at = element.parentElement; at; at = at.parentElement) {
    // The longhands, and the shorthand too, which is all some engines (jsdom) compute.
    const { overflow, overflowX, overflowY } = getComputedStyle(at);
    const values = `${overflow} ${overflowX} ${overflowY}`.split(/\s+/);
    if (values.some((value) => SCROLLS.test(value))) return at;
  }
  return null;
}

const SCROLLS = /^(auto|scroll|overlay)$/;
