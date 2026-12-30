import { DOCUMENT, LocationStrategy } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';
import { RedirectCommand, type Router, type RouterStateSnapshot } from '@angular/router';

import { withoutShareToken as withoutShareTokenInPath } from './post-login-return';
import { SHARE_TOKEN_PARAM, readShareTokenFromBrowserUrl } from './share-token.util';

/** Where a router URL is put to be read as the address bar would be: `https://…/#<url>`. */
const ADDRESS_BAR_ORIGIN = 'https://share-token.invalid/#';

/** The share token start-up would read from `url` in the address bar, in any form it accepts. */
function tokenReadFrom(url: string): string | null {
  const token = readShareTokenFromBrowserUrl(`${ADDRESS_BAR_ORIGIN}${url}`);
  return token && token.trim() ? token.trim() : null;
}

/**
 * The same page without the share token, when the route being activated still carries one (NXSAT-931).
 *
 * `stripShareTokenFromBrowserUrl` takes the token off the browser's address while the token is
 * exchanged, but the router parsed the address before that and, finishing the navigation, writes its
 * own URL back, token included. A recipient copying the address bar would then hand their access to
 * anyone they sent it to. Redirecting the router itself leaves the token nowhere: not in the router's
 * URL, the address bar or Back. The redirect is not forced to replace the history entry: the router
 * has not written the token's address yet, so replacing would drop the page before it instead.
 * Every other parameter stays.
 *
 * Every form start-up exchanges is taken out, not only the query's: a token after the fragment
 * (`/view/<uid>#?token=…`, `?preview=…#&token=…`) is read by `readShareTokenFromBrowserUrl` too,
 * and the router would otherwise write it back (review of PR 892). A fragment the stripping cannot
 * clean is dropped whole rather than kept with the token in it.
 *
 * `null` when there is no token to remove.
 */
export function withoutShareToken(
  router: Router,
  state: RouterStateSnapshot,
): RedirectCommand | null {
  const tree = router.parseUrl(withoutShareTokenInPath(state.url));
  if (SHARE_TOKEN_PARAM in tree.queryParams) {
    const rest = { ...tree.queryParams };
    delete rest[SHARE_TOKEN_PARAM];
    tree.queryParams = rest;
  }
  if (tokenReadFrom(router.serializeUrl(tree)) !== null) tree.fragment = null;
  return router.serializeUrl(tree) === state.url ? null : new RedirectCommand(tree);
}

/** The share token in a router URL, if it carries one: in its query, or after its fragment. */
export function shareTokenIn(router: Router, url: string): string | null {
  const token: unknown = router.parseUrl(url).queryParams[SHARE_TOKEN_PARAM];
  if (typeof token === 'string' && token.trim()) return token.trim();
  return tokenReadFrom(url);
}

/**
 * Loads the page again at a router URL, its share token still in it (NXSAT-931). `authGuard` does
 * this for a share link that arrives in a page that has already signed someone in: the link's
 * recipient is then signed in by the start-up exchange, the one path that handles a token, and
 * nothing the previous user had in memory (an open document, the viewer, a pending request)
 * survives into the new session. Exchanging it in place kept all of that, and let an earlier
 * exchange still in flight overwrite the later one.
 */
export const SHARE_LINK_LOADER = new InjectionToken<(url: string) => void>('SHARE_LINK_LOADER', {
  providedIn: 'root',
  factory: () => {
    const strategy = inject(LocationStrategy);
    const win = inject(DOCUMENT).defaultView;
    return (url: string) => {
      if (!win) return;
      const href = new URL(strategy.prepareExternalUrl(url), win.location.href).href;
      // A navigation the router started has not written the address yet; one the address bar
      // started already shows it.
      if (win.location.href !== href) win.history.pushState(win.history.state, '', href);
      win.location.reload();
    };
  },
});
