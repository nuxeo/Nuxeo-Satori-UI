import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { Router, type CanActivateFn, type Navigation, type Route } from '@angular/router';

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
 * copied link opens: `/view/<uid>`, which shows a file in the full-screen viewer and sends anything
 * the viewer does not take (a folder, a Note, a version, a trashed file) back to the document page.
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
 * Web UI's addresses for a document, which Nuxeo writes in its notification emails:
 * `#!/doc/<repository>/<uid>`, and `#!/doc/<uid>`. They open the document's copied link. The
 * repository is not used: Satori reads one.
 */
export const WEB_UI_DOCUMENT_ROUTES: Route[] = [
  {
    path: '!/doc/:repository/:uid',
    redirectTo: ({ params }) => viewLinkUrl(params['uid']),
  },
  { path: '!/doc/:uid', redirectTo: ({ params }) => viewLinkUrl(params['uid']) },
];
