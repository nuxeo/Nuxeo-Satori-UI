import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { AuthService } from './auth.service';
import { withoutShareToken } from './share-token-route';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  // For this URL: a share token in it that this page load has not exchanged is exchanged first.
  return auth
    .ensureHydratedFor(state.url)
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
