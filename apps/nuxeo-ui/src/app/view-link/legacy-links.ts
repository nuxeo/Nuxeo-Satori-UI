import { Location } from '@angular/common';
import { inject } from '@angular/core';
import {
  PRIMARY_OUTLET,
  Router,
  type CanActivateFn,
  type Navigation,
  type Route,
} from '@angular/router';

import { viewLinkUrl } from '@nuxeo/satori-platform/ui';

/**
 * Whether a navigation brings in an address from outside the app: a link opened in a new tab, from
 * an email or a chat, or pasted in the address bar. Not one the app made: a click, a redirect, Back
 * or Forward to a page it opened, or a reload of one (Angular marks the history entries it writes
 * with a `navigationId`, which a reload and Back keep).
 */
export function enteredFromOutside(navigation: Navigation | null, historyState: unknown): boolean {
  if (!navigation) return false;
  const appEntry =
    !!historyState && typeof historyState === 'object' && 'navigationId' in historyState;
  if (appEntry) return false;
  // The first navigation is the address the tab was opened at; later ones are the app's own unless
  // the browser started them (an address typed or pasted over this one).
  return !navigation.previousNavigation || navigation.trigger !== 'imperative';
}

/**
 * `/doc/<uid>` from outside the app, the link every earlier copy and Web UI gave, opens where a
 * copied link opens: `/view/<uid>`. That shows a file in the full-screen viewer, over its folder or
 * alone; a version or a file in the trash the viewer can show alone, read-only, under a banner; and
 * sends anything else where every list opens it (`documentNavigationUrl`): a folder to Browse, a
 * Note or a file the viewer cannot show to its document page.
 *
 * Only the bare link: the app still opens the document page itself, at a tab (`?open=`, `?p=`) or
 * not, until that page is retired after the Beta.
 *
 * `canActivate`, not `canMatch`: a `canMatch` redirect on a navigation the browser started (an
 * address pasted over the app) reaches the application's error handler, and is logged as an error.
 */
export const legacyDocLink: CanActivateFn = (route) => {
  const router = inject(Router);
  const uid = route.firstChild?.paramMap.get('uid');
  if (!uid || route.firstChild?.firstChild) return true;
  if (Object.keys(route.queryParams).length) return true;
  if (!enteredFromOutside(router.currentNavigation(), inject(Location).getState())) return true;
  return router.parseUrl(viewLinkUrl(uid));
};

/**
 * The address to save for sign-in to open, for `url` asked for while signed out. A bare
 * `/doc/<uid>` from outside the app is saved as its copied link, `/view/<uid>`: the shell's
 * `authGuard` saves the address before `legacyDocLink` runs, and the return after sign-in is the
 * app's own navigation, which `legacyDocLink` leaves on the document page (review of PR 892).
 * Anything else, a tab of the document page included, is saved as it is.
 */
export function signInReturnAddress(router: Router, url: string, historyState: unknown): string {
  if (!enteredFromOutside(router.currentNavigation(), historyState)) return url;
  const tree = router.parseUrl(url);
  const outlets = Object.keys(tree.root.children);
  const primary = tree.root.children[PRIMARY_OUTLET];
  if (outlets.length !== 1 || !primary || Object.keys(primary.children).length) return url;
  const [doc, uid, ...rest] = primary.segments;
  if (doc?.path !== 'doc' || !uid?.path || rest.length) return url;
  if (Object.keys(doc.parameters).length || Object.keys(uid.parameters).length) return url;
  if (Object.keys(tree.queryParams).length || tree.fragment !== null) return url;
  return viewLinkUrl(uid.path);
}

/**
 * Web UI's addresses for a document, which Nuxeo writes in its notification emails:
 * `#!/doc/<repository>/<uid>`, and `#!/doc/<uid>`. They open the document's copied link. The
 * repository is not used: Satori reads one.
 *
 * The query and fragment go with it, as `retired-routes.ts` keeps them: a share token in the address
 * (`?token=`) has to reach `authGuard`, which loads the page again for a recipient other than the
 * one signed in. Dropped, a later share link opened in a tab already signed in opened under the
 * earlier session (review of PR 892).
 */
const toViewLink: Route['redirectTo'] = ({ params, queryParams, fragment }) => {
  const target = inject(Router).parseUrl(viewLinkUrl(params['uid']));
  target.queryParams = { ...queryParams };
  target.fragment = fragment;
  return target;
};

export const WEB_UI_DOCUMENT_ROUTES: Route[] = [
  { path: '!/doc/:repository/:uid', redirectTo: toViewLink },
  { path: '!/doc/:uid', redirectTo: toViewLink },
];
