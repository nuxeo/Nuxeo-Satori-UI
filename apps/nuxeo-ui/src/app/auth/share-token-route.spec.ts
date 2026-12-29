import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { routes } from '../app.routes';
import { authGuard } from './auth.guards';
import { AuthService } from './auth.service';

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
            isAuthenticated: () => authenticated,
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
          useValue: { ensureHydrated: () => of(undefined), isAuthenticated: () => true },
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
