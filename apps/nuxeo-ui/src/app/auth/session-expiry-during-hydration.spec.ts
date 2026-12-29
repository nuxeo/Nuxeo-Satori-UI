import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { defer, of } from 'rxjs';

import { NUXEO_SSO_POST_LOGIN_PATH } from '@nuxeo/satori-platform/nuxeo-client';

import { authGuard, loginGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { POST_LOGIN_RETURN_STORAGE_KEY, PostLoginReturnService } from './post-login-return';
import { SESSION_TIMEOUT_CONFIG } from './session-timeout.config';
import { SessionTimeoutService } from './session-timeout.service';

@Component({ selector: 'app-hydration-expiry-spec-page', template: '' })
class PageComponent {}

const UID = '5f1c2b3a-0000-4000-8000-000000000001';

/**
 * Reloading a deep link whose stored session has expired (review of PR 888). Hydration's `/me`
 * answers 401 inside `authGuard`, and the auth interceptor reports that as a session expiry while
 * the first navigation is still in flight: `router.url` is then `/`, and the expiry's own redirect
 * to `/login` cancels the guard before it can save anything. The real router, guards, expiry
 * service and return store are used; only the HTTP side of `AuthService` is stood in for, by an
 * `ensureHydrated` that does what the interceptor does on that 401.
 */
describe('session expiry reported during start-up hydration (NXSAT-932)', () => {
  const username = signal<string | null>('alice');
  let router: Router;

  beforeEach(() => {
    sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY);
    username.set('alice');
    let expiry: SessionTimeoutService | null = null;
    let hydrated = false;
    const auth = {
      ensureHydrated: () =>
        defer(() => {
          if (!hydrated) {
            hydrated = true;
            // What `nuxeoAuthInterceptor` does when `/me` answers 401 for a stored session.
            expiry?.expireDueToServer();
          }
          return of(undefined);
        }),
      isAuthenticated: () => username() !== null,
      username: username.asReadonly(),
      droppedSessionUsername: () => null,
      logout: () => username.set(null),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: MatDialog, useValue: { open: () => null } },
        {
          provide: SESSION_TIMEOUT_CONFIG,
          useValue: { idleTimeoutMs: 60_000, warningBeforeMs: 1_000 },
        },
        { provide: NUXEO_SSO_POST_LOGIN_PATH, useValue: '/dashboard' },
        provideRouter([
          { path: 'login', component: PageComponent, canActivate: [loginGuard] },
          {
            path: '',
            canActivate: [authGuard],
            children: [
              { path: 'dashboard', component: PageComponent },
              { path: 'view/:uid', component: PageComponent },
            ],
          },
        ]),
      ],
    });
    router = TestBed.inject(Router);
    expiry = TestBed.inject(SessionTimeoutService);
  });

  afterEach(() => sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY));

  it('keeps the deep link that was being opened, for the same user', async () => {
    await router.navigateByUrl(`/view/${UID}?preview=${UID}`);
    // Let the expiry's own redirect settle.
    await new Promise((resolve) => setTimeout(resolve));

    expect(router.url).toBe('/login?reason=session-expired');
    const returns = TestBed.inject(PostLoginReturnService);
    expect(returns.destination('alice')).toBe(`/view/${UID}?preview=${UID}`);
  });

  it('still sends a different user to the default page', async () => {
    await router.navigateByUrl(`/view/${UID}`);
    await new Promise((resolve) => setTimeout(resolve));

    expect(TestBed.inject(PostLoginReturnService).destination('bob')).toBe('/dashboard');
  });
});
