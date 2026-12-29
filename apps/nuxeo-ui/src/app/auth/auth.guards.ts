import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { AuthService } from './auth.service';
import { PostLoginReturnService } from './post-login-return';
import { SHARE_LINK_LOADER, shareTokenIn, withoutShareToken } from './share-token-route';

/**
 * A share link arriving after this page load signed someone in, other than the one it signed in
 * with: loaded again, so its recipient is signed in afresh (NXSAT-931, `SHARE_LINK_LOADER`).
 *
 * Signed out: remembers the address that was asked for, then sends the user to sign in, so sign-in
 * can open it (NXSAT-932). When start-up dropped a stored session, the address is tied to that
 * session's user, as after a session expiry.
 *
 * Signed in: takes a share token off the address first (NXSAT-931), so it stays out of the history.
 * Otherwise opens an address remembered before a sign-in that did not pass through the login page's
 * own redirect — an SSO sign-in, which returns from Nuxeo to `sso.postLoginPath`.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const returns = inject(PostLoginReturnService);
  const token = shareTokenIn(router, state.url);
  if (token && auth.hydrationStarted() && token !== auth.sessionShareToken()) {
    inject(SHARE_LINK_LOADER)(state.url);
    return false;
  }
  return auth.ensureHydrated().pipe(
    map(() => {
      if (!auth.isAuthenticated()) {
        returns.remember(state.url, auth.droppedSessionUsername());
        return router.createUrlTree(['/login']);
      }
      const withoutToken = withoutShareToken(router, state);
      if (withoutToken) return withoutToken;
      const pending = returns.take(auth.username());
      return pending !== null && pending !== state.url ? router.parseUrl(pending) : true;
    }),
  );
};

export const loginGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const returns = inject(PostLoginReturnService);
  return auth
    .ensureHydrated()
    .pipe(
      map(() =>
        !auth.isAuthenticated() ? true : router.parseUrl(returns.destination(auth.username())),
      ),
    );
};
