import { RedirectCommand, type Router, type RouterStateSnapshot } from '@angular/router';

import { SHARE_TOKEN_PARAM } from './share-token.util';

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
 * `null` when there is no token to remove.
 */
export function withoutShareToken(
  router: Router,
  state: RouterStateSnapshot,
): RedirectCommand | null {
  const tree = router.parseUrl(state.url);
  if (!(SHARE_TOKEN_PARAM in tree.queryParams)) return null;
  const rest = { ...tree.queryParams };
  delete rest[SHARE_TOKEN_PARAM];
  tree.queryParams = rest;
  return new RedirectCommand(tree);
}
