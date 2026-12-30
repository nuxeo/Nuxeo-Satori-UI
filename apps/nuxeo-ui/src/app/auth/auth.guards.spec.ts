import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { NUXEO_SSO_POST_LOGIN_PATH } from '@nuxeo/satori-platform/nuxeo-client';

import { authGuard, loginGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { POST_LOGIN_RETURN_STORAGE_KEY, PostLoginReturnService } from './post-login-return';

@Component({ selector: 'app-guard-spec-page', template: '' })
class PageComponent {}

const UID = '5f1c2b3a-0000-4000-8000-000000000001';

describe('auth guards return to the requested address (NXSAT-932)', () => {
  const username = signal<string | null>(null);
  const droppedUser = signal<string | null>(null);
  let router: Router;

  beforeEach(() => {
    sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY);
    username.set(null);
    droppedUser.set(null);
    // The members the guards read, and nothing else.
    const auth = {
      ensureHydrated: () => of(undefined),
      // Each navigation here is the page load's first, which no share link signed in (NXSAT-931).
      hydrationStarted: () => false,
      sessionShareToken: () => null,
      isAuthenticated: () => username() !== null,
      username: username.asReadonly(),
      droppedSessionUsername: () => droppedUser(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: NUXEO_SSO_POST_LOGIN_PATH, useValue: '/tasks' },
        provideRouter([
          { path: 'login', component: PageComponent, canActivate: [loginGuard] },
          {
            path: '',
            canActivate: [authGuard],
            children: [
              { path: 'tasks', component: PageComponent },
              { path: 'view/:uid', component: PageComponent },
              { path: 'browse', component: PageComponent },
            ],
          },
        ]),
      ],
    });
    router = TestBed.inject(Router);
  });

  afterEach(() => sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY));

  it('saves the link a signed-out user opened, then sends them to sign in', async () => {
    await router.navigateByUrl(`/view/${UID}`);
    expect(router.url).toBe('/login');
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe(`/view/${UID}`);
  });

  it('keeps the Browse preview query', async () => {
    await router.navigateByUrl(`/browse?preview=${UID}`);
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe(
      `/browse?preview=${UID}`,
    );
  });

  it('does not save the share token from a link whose exchange failed', async () => {
    // A failed Instant Share exchange leaves the user signed out; the token has been stripped from
    // the address bar, but not from the URL the router is still navigating to.
    await router.navigateByUrl(`/view/${UID}?token=secret-share-token&preview=${UID}`);
    expect(router.url).toBe('/login');
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY) ?? '').not.toContain('secret');
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe(
      `/view/${UID}?preview=${UID}`,
    );
  });

  it('does not save a share token carried in the fragment either', async () => {
    await router.navigateByUrl(`/view/${UID}?preview=${UID}#?token=secret-share-token`);
    expect(router.url).toBe('/login');
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY) ?? '').not.toContain('secret');
    expect(TestBed.inject(PostLoginReturnService).destination('alice')).toBe(
      `/view/${UID}?preview=${UID}`,
    );
  });

  it('ties the saved link to the user whose stored session was dropped at start-up', async () => {
    droppedUser.set('alice');
    await router.navigateByUrl(`/view/${UID}`);
    expect(TestBed.inject(PostLoginReturnService).destination('bob')).toBe('/tasks');
  });

  it('opens the saved link at the first guarded navigation after an SSO sign-in', async () => {
    TestBed.inject(PostLoginReturnService).remember(`/view/${UID}`, null);
    username.set('alice');
    await router.navigateByUrl('/tasks');
    expect(router.url).toBe(`/view/${UID}`);
    await router.navigateByUrl('/tasks');
    expect(router.url).toBe('/tasks');
  });

  it('does not open another user’s saved link after an SSO sign-in', async () => {
    TestBed.inject(PostLoginReturnService).remember(`/view/${UID}`, 'alice');
    username.set('bob');
    await router.navigateByUrl('/tasks');
    expect(router.url).toBe('/tasks');
  });

  it('sends a signed-in user away from /login to the saved link, else sso.postLoginPath', async () => {
    username.set('alice');
    TestBed.inject(PostLoginReturnService).remember(`/view/${UID}`, null);
    await router.navigateByUrl('/login');
    expect(router.url).toBe(`/view/${UID}`);
    await router.navigateByUrl('/login');
    expect(router.url).toBe('/tasks');
  });
});
