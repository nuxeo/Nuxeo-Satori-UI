import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Router, provideRouter } from '@angular/router';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { NUXEO_API_ORIGIN } from '@nuxeo/satori-platform/nuxeo-client';
import { of } from 'rxjs';

import { testTranslateModule } from '../i18n/translate-testing';

import { routes } from '../app.routes';
import { authGuard } from './auth.guards';
import { POST_LOGIN_RETURN_STORAGE_KEY } from './post-login-return';
import { AuthService } from './auth.service';
import { SHARE_LINK_LOADER } from './share-token-route';

@Component({ standalone: true, template: '' })
class PageComponent {}

/**
 * NXSAT-931: the share token must not stay in the address once it has signed the recipient in.
 * `stripShareTokenFromBrowserUrl` takes it off the browser's address during hydration, but the
 * router parsed the address first and, finishing the navigation, wrote its own URL — token included
 * — back. The guard now sends the router to the same page without it.
 */
describe('authGuard and a share token in the address (NXSAT-931)', () => {
  let router: Router;
  let location: Location;
  let authenticated: boolean;

  // A signed-out test saves the address it was asked for (NXSAT-932); a later signed-in one must
  // not be sent back to it.
  afterEach(() => sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY));

  beforeEach(() => {
    authenticated = true;
    TestBed.configureTestingModule({
      providers: [
        provideLocationMocks(),
        provideRouter([
          { path: 'login', component: PageComponent },
          { path: '**', component: PageComponent, canActivate: [authGuard] },
        ]),
        {
          provide: AuthService,
          useValue: {
            ensureHydrated: () => of(undefined),
            hydrationStarted: () => false,
            sessionShareToken: () => null,
            isAuthenticated: () => authenticated,
            // Read by the sign-in return (NXSAT-932): no address is waiting for this user.
            username: () => (authenticated ? 'jdoe' : null),
            droppedSessionUsername: () => null,
          },
        },
      ],
    });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
  });

  it('lands on the shared page without the token, keeping the other parameters', async () => {
    await router.navigateByUrl('/doc/doc-1?token=share-abc&preview=f-1');

    // Load-bearing: before, both the router and the address still carried `token=share-abc`.
    expect(router.url).toBe('/doc/doc-1?preview=f-1');
    expect(location.path()).toBe('/doc/doc-1?preview=f-1');
  });

  it('leaves no history entry with the token to go Back to', async () => {
    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/doc/doc-1?token=share-abc');
    expect(location.path()).toBe('/doc/doc-1');

    location.back();
    await TestBed.inject(Router).navigateByUrl(location.path());
    expect(location.path()).toBe('/dashboard');
  });

  it('leaves an address without a token as it is (control)', async () => {
    await router.navigateByUrl('/doc/doc-1?preview=f-1');
    expect(router.url).toBe('/doc/doc-1?preview=f-1');
  });

  it('takes out a token after the fragment, which start-up reads as one too', async () => {
    // Load-bearing: start-up exchanges `#?token=` and `#&token=`; the guard looked at the query alone,
    // and the router wrote the token back to the address.
    await router.navigateByUrl('/view/a#?token=share-abc');
    expect(location.path()).toBe('/view/a');

    await router.navigateByUrl('/view/b?preview=f-1#&token=share-abc');
    expect(location.path()).toBe('/view/b?preview=f-1');
  });

  it('keeps a fragment that carries no token (control)', async () => {
    await router.navigateByUrl('/view/a#?page=2');
    expect(location.path()).toBe('/view/a#?page=2');
  });

  it('sends a link whose token signed no one in to the sign-in page, without the token', async () => {
    authenticated = false;
    await router.navigateByUrl('/doc/doc-1?token=revoked');
    expect(router.url).toBe('/login');
  });
});

/**
 * The same, in the production route shape: `authGuard` sits on the empty-path shell, which the
 * router reuses between its children and when only the query changes, so by default the guard
 * ran once, at the first navigation. A token arriving later, in the address of a tab already
 * open, stayed there. The shell's own guard settings are taken from `app.routes.ts`, its
 * children stubbed.
 */
describe('authGuard on the reused shell route (NXSAT-931)', () => {
  let router: Router;
  let location: Location;

  beforeEach(() => {
    const shell = routes.find((route) => route.path === '' && route.canActivate);
    if (!shell) throw new Error('app.routes.ts has no guarded empty-path shell');
    TestBed.configureTestingModule({
      providers: [
        provideLocationMocks(),
        provideRouter([
          { path: 'login', component: PageComponent },
          {
            path: '',
            component: PageComponent,
            canActivate: shell.canActivate,
            runGuardsAndResolvers: shell.runGuardsAndResolvers,
            children: [
              { path: 'dashboard', component: PageComponent },
              { path: 'doc/:id', component: PageComponent },
            ],
          },
        ]),
        {
          provide: AuthService,
          useValue: {
            ensureHydrated: () => of(undefined),
            hydrationStarted: () => false,
            sessionShareToken: () => null,
            isAuthenticated: () => true,
            // Read by the sign-in return (NXSAT-932): no address is waiting for this user.
            username: () => 'jdoe',
            droppedSessionUsername: () => null,
          },
        },
      ],
    });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
  });

  it('takes the token out when it arrives on another child of an open shell', async () => {
    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/doc/doc-1?token=share-abc&preview=f-1');
    // Load-bearing: the shell was reused, its guard did not run and the token stayed.
    expect(location.path()).toBe('/doc/doc-1?preview=f-1');
  });

  it('takes the token out when only the query changes', async () => {
    await router.navigateByUrl('/doc/doc-1');
    await router.navigateByUrl('/doc/doc-1?token=share-abc');
    expect(location.path()).toBe('/doc/doc-1');
  });

  it('leaves in-app navigation without a token as it is (control)', async () => {
    await router.navigateByUrl('/dashboard');
    await router.navigateByUrl('/doc/doc-1?preview=f-1');
    expect(location.path()).toBe('/doc/doc-1?preview=f-1');
  });
});

/**
 * With the real AuthService and its hydration cache: a share link that arrives after the page has
 * signed someone in is loaded again, so the start-up exchange signs its recipient in and nothing of
 * the previous session survives. Before, the guard took the token out unexchanged (the previous
 * principal stayed, and a reload had no token left); exchanging it in place instead kept the
 * previous recipient's open document and let an earlier exchange overwrite a later one.
 */
describe('authGuard and a later share link, with the real AuthService (NXSAT-931)', () => {
  const ME = (r: { url: string }) => r.url.includes('/nuxeo/api/v1/me');
  const person = (id: string) => ({ id, properties: { username: id, groups: [] } });
  let router: Router;
  let location: Location;
  let http: HttpTestingController;
  let auth: AuthService;
  let loaded: string[];

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    AuthService.resetNuxeoLogoutProbe();
    loaded = [];
    TestBed.configureTestingModule({
      imports: [testTranslateModule(), HttpClientTestingModule],
      providers: [
        { provide: NUXEO_API_ORIGIN, useValue: '' },
        { provide: SHARE_LINK_LOADER, useValue: (url: string) => loaded.push(url) },
        provideLocationMocks(),
        provideRouter([
          { path: 'login', component: PageComponent },
          {
            path: '',
            component: PageComponent,
            canActivate: [authGuard],
            runGuardsAndResolvers: 'always',
            children: [{ path: 'doc/:id', component: PageComponent }],
          },
        ]),
      ],
    });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    http.match(() => true);
    history.replaceState(null, '', '/');
    sessionStorage.clear();
    localStorage.clear();
  });

  const tick = () => new Promise((resolve) => setTimeout(resolve));

  /** The first address the tab loaded: a share link for A, exchanged at start-up. */
  async function openFirstLink(): Promise<void> {
    history.replaceState(null, '', '/#/doc/doc-1?token=share-a');
    const done = router.navigateByUrl('/doc/doc-1?token=share-a');
    await tick();
    const exchange = http.expectOne(ME);
    expect(exchange.request.headers.get('X-Authentication-Token')).toBe('share-a');
    exchange.flush(person('transient/a@example.invalid'));
    await done;
    expect(auth.username()).toBe('transient/a@example.invalid');
    expect(location.path()).toBe('/doc/doc-1');
  }

  it('loads a new link’s page again, token and all, instead of dropping the token', async () => {
    await openFirstLink();

    const went = await router.navigateByUrl('/doc/doc-2?token=share-b');

    // Load-bearing: before, the guard took share-b out unexchanged and A stayed signed in.
    expect(loaded).toEqual(['/doc/doc-2?token=share-b']);
    expect(went).toBe(false);
    // Nothing exchanged in place: the page load that follows does it, with nothing of A left.
    http.expectNone(ME);
    expect(auth.username()).toBe('transient/a@example.invalid');
    expect(location.path()).toBe('/doc/doc-1');
  });

  it('loads it again for a new token that comes after the fragment', async () => {
    await openFirstLink();
    await router.navigateByUrl('/doc/doc-2#?token=share-b');
    // Load-bearing: the guard did not see this form, and B's link opened as A.
    expect(loaded).toEqual(['/doc/doc-2#?token=share-b']);
    http.expectNone(ME);
  });

  it('loads it again for a new token on the same document, whose page would keep A’s file', async () => {
    await openFirstLink();
    await router.navigateByUrl('/doc/doc-1?token=share-b');
    expect(loaded).toEqual(['/doc/doc-1?token=share-b']);
    http.expectNone(ME);
  });

  it('loads it again for A’s link after B’s, A → B → A', async () => {
    await openFirstLink();
    // As B's page load leaves the service: B's link exchanged at start-up.
    auth.authenticateWithShareToken('share-b').subscribe();
    http.expectOne(ME).flush(person('transient/b@example.invalid'));

    await router.navigateByUrl('/doc/doc-1?token=share-a');

    // Load-bearing: A's token is not the session's, though this tab exchanged it once.
    expect(loaded).toEqual(['/doc/doc-1?token=share-a']);
  });

  it('runs no second exchange while the first is still in flight', async () => {
    history.replaceState(null, '', '/#/doc/doc-1?token=share-a');
    const first = router.navigateByUrl('/doc/doc-1?token=share-a');
    await tick();
    const exchangeA = http.expectOne(ME);

    // B arrives before A's answer: loaded again, not exchanged beside A, so no answer can come back
    // out of order and overwrite the other.
    const second = router.navigateByUrl('/doc/doc-2?token=share-b');
    await tick();
    http.expectNone(ME);
    expect(loaded).toEqual(['/doc/doc-2?token=share-b']);

    exchangeA.flush(person('transient/a@example.invalid'));
    await Promise.all([first, second]);
    http.expectNone(ME);
  });

  it('takes out the token the session came from without loading again (control)', async () => {
    await openFirstLink();
    await router.navigateByUrl('/doc/doc-1?token=share-a');
    expect(loaded).toEqual([]);
    http.expectNone(ME);
    expect(location.path()).toBe('/doc/doc-1');
  });
});
