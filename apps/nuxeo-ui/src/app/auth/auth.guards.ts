import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { AuthService } from './auth.service';
import { SHARE_LINK_LOADER, shareTokenIn, withoutShareToken } from './share-token-route';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  // A share link arriving after this page load signed someone in, other than the one it signed in
  // with: loaded again, so its recipient is signed in afresh (NXSAT-931, `SHARE_LINK_LOADER`).
  const token = shareTokenIn(router, state.url);
  if (token && auth.hydrationStarted() && token !== auth.sessionShareToken()) {
    inject(SHARE_LINK_LOADER)(state.url);
    return false;
  }
  return auth
    .ensureHydrated()
    .pipe(
      map(() =>
        auth.isAuthenticated()
          ? (withoutShareToken(router, state) ?? true)
          : router.createUrlTree(['/login']),
      ),
    );
};

export const loginGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth
    .ensureHydrated()
    .pipe(map(() => (!auth.isAuthenticated() ? true : router.createUrlTree(['/dashboard']))));
};
