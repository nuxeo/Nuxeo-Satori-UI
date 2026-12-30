/**
 * A comment's text as a person reads it, from `comment:text` as Nuxeo stores it.
 *
 * Nuxeo runs every comment through its HTML sanitizer before storing it, so what comes back is
 * HTML even when plain text was posted: `Please check @QA & R&D` is stored as
 * `Please check &#64;QA &amp; R&amp;D`, and `<b>x</b>` keeps its tags (NXSAT-939 F3). Shown as it
 * is, the panel printed those codes. This turns the stored HTML back into text: entities decoded,
 * tags dropped, a line break or a paragraph kept as a new line.
 *
 * It is never rendered as HTML, so nothing in it can run or style the page: `DOMParser` builds an
 * inert document (no scripts, no loads), and only its text is read. What the sanitizer already
 * changed cannot be undone here: a bare `a<b` is stored as `a<b></b>` and reads as `a`.
 */
export function nxsCommentText(stored: string): string {
  if (!/[<&]/.test(stored)) return stored;
  const body = new DOMParser().parseFromString(stored, 'text/html').body;
  for (const br of Array.from(body.querySelectorAll('br'))) br.replaceWith('\n');
  for (const block of Array.from(body.querySelectorAll('p, div, li'))) {
    if (block.nextSibling) block.append('\n');
  }
  return body.textContent ?? '';
}
