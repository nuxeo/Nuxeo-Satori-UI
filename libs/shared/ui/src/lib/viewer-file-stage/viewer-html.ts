/** Attributes that make the browser fetch a URL as the frame's document loads. */
const FETCHING = ['src', 'poster', 'background', 'data', 'xlink:href'];
/**
 * Attributes holding a list of URLs, dropped whatever they hold: a `data:` URL may itself contain
 * commas, so the list cannot be split safely, and one remote candidate in it is a fetch. The
 * element's `src` still shows the image.
 */
const URL_LISTS = ['srcset', 'imagesrcset'];
/** Attributes that send the frame somewhere when they are followed or submitted. */
const NAVIGATING = ['href', 'action', 'formaction'];

/**
 * Whether a URL stays inside the markup. A resource may be a `data:` URL; a link only a place in
 * the page: a `data:text/html` link would load new markup into the frame that this never read.
 */
function local(url: string, navigating: boolean): boolean {
  const value = url.trim().toLowerCase();
  return navigating ? value.startsWith('#') : value.startsWith('data:');
}

/**
 * An HTML file's markup with nothing in it that reaches outside it: every `src`, `poster` or
 * `background` URL that is not a `data:` URL is dropped, and every `srcset`, so opening the file
 * fetches nothing (a remote image would tell its sender the file was opened, and when). Every link,
 * `action` or `formaction` that is not a place in the page is dropped too, so a click cannot load
 * another site into the frame inside the viewer. The text and the rest of the markup stay.
 *
 * Parsed by `DOMParser`, whose document is inert: nothing in it loads or runs while this reads it.
 * Angular sanitises the result again where the frame is given it (`[srcdoc]`).
 */
export function viewerHtmlWithoutRemoteReferences(markup: string): string {
  const parsed = new DOMParser().parseFromString(markup, 'text/html');
  for (const element of Array.from(parsed.querySelectorAll('*'))) {
    for (const name of URL_LISTS) element.removeAttribute(name);
    for (const name of FETCHING) {
      const value = element.getAttribute(name);
      if (value !== null && !local(value, false)) element.removeAttribute(name);
    }
    for (const name of NAVIGATING) {
      const value = element.getAttribute(name);
      if (value !== null && !local(value, true)) element.removeAttribute(name);
    }
  }
  return parsed.documentElement.outerHTML;
}
