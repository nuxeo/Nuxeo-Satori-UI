/**
 * NXSAT-937 and NXSAT-938: addresses earlier links gave open where a copied link opens.
 * Load-bearing: Web UI's `#!/doc/<repository>/<uid>` from Nuxeo's emails and a bare `/doc/<uid>`
 * brought in from outside reach `/view/<uid>`; the app's own way to the document page (a click,
 * `?open=`, Back to it, a reload of it) still reaches the document page.
 *
 * Drives the application's own routes: the Web UI routes as declared, and the shell's real `doc`
 * route with its `canActivate`, only its loaded feature swapped for a stub page.
 */
import { Location } from '@angular/common';
import { SpyLocation, provideLocationMocks } from '@angular/common/testing';
import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Navigation, type Route } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';

import { routes } from '../app.routes';
import { authGuard } from '../auth/auth.guards';
import { AuthService } from '../auth/auth.service';
import { POST_LOGIN_RETURN_STORAGE_KEY } from '../auth/post-login-return';
import { enteredFromOutside, legacyDocLink } from './legacy-links';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-document-page-stub',
  templateUrl: './legacy-links.stub.html',
})
class DocumentPageStub {}

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-view-link-stub',
  templateUrl: './legacy-links.stub.html',
})
class ViewLinkStub {}

const shell = routes.find((route) => route.path === '' && route.children);
const webUiRoutes = routes.filter((route) => route.path?.startsWith('!'));
const docRoute = shell?.children?.find((route) => route.path === 'doc' && route.loadChildren);

/** The router takes an address the browser brought in on its next task. */
async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
  await new Promise((resolve) => setTimeout(resolve));
}

describe('earlier document links', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let location: SpyLocation;

  beforeEach(async () => {
    const realDoc: Route = {
      ...docRoute,
      children: [{ path: ':uid', component: DocumentPageStub }],
    };
    delete realDoc.loadChildren;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideLocationMocks(),
        provideRouter([
          ...webUiRoutes,
          {
            path: '',
            children: [
              realDoc,
              { path: 'view/:uid', component: ViewLinkStub },
              { path: '**', component: DocumentPageStub },
            ],
          },
        ]),
      ],
    });
    harness = await RouterTestingHarness.create();
    router = TestBed.inject(Router);
    location = TestBed.inject(Location) as SpyLocation;
    // The app's first navigation, to the address it was opened at, which also starts listening to
    // the addresses the browser brings in.
    location.go('/dashboard');
    router.initialNavigation();
    await harness.fixture.whenStable();
  });

  it('declares the Web UI routes before the shell, whose catch-all would take them', () => {
    expect(webUiRoutes.length).toBe(2);
    expect(routes.indexOf(webUiRoutes[1])).toBeLessThan(routes.indexOf(shell!));
    expect(docRoute?.canActivate).toEqual([legacyDocLink]);
    expect(docRoute?.runGuardsAndResolvers).toBe('always');
  });

  it("opens Web UI's address from a notification email as the copied link", async () => {
    location.simulateHashChange('/!/doc/default/39ad1c9b-d257');
    await settled();
    expect(router.url).toBe('/view/39ad1c9b-d257');
    await harness.navigateByUrl('/!/doc/39ad1c9b-d257');
    expect(router.url).toBe('/view/39ad1c9b-d257');
  });

  it("keeps the query and fragment of Web UI's address, a share token included", async () => {
    // Load-bearing: both redirects dropped the query, so a later share link opened in a tab already
    // signed in reached `authGuard` without its token and opened under the previous session.
    await harness.navigateByUrl('/!/doc/default/abc?token=share-b#top');
    expect(router.url).toBe('/view/abc?token=share-b#top');
    await harness.navigateByUrl('/!/doc/abc?token=share-c');
    expect(router.url).toBe('/view/abc?token=share-c');
  });

  it('opens a bare /doc link pasted in the address bar as the copied link', async () => {
    location.simulateHashChange('/doc/abc');
    await settled();
    expect(router.url).toBe('/view/abc');
  });

  it('opens a second /doc link pasted over a document page as the copied link', async () => {
    await harness.navigateByUrl('/doc/abc', DocumentPageStub);
    // The `doc` parent is reused from `/doc/abc` to `/doc/def`: its guard has to run again.
    location.simulateHashChange('/doc/def');
    await settled();
    expect(router.url).toBe('/view/def');
  });

  it("keeps the app's own way to the document page", async () => {
    // A click in the app.
    await harness.navigateByUrl('/doc/abc', DocumentPageStub);
    expect(router.url).toBe('/doc/abc');
    // A tab of it, even from outside.
    location.simulateHashChange('/doc/abc?open=permissions');
    await settled();
    expect(router.url).toBe('/doc/abc?open=permissions');
  });
});

/**
 * Signed out, the shell's `authGuard` saves the address and sends the user to sign in before the
 * `doc` route's own guard runs. The return after sign-in is the app's own navigation, so a bare
 * `/doc/<uid>` from outside has to be saved as the copied link it stands for (review of PR 892).
 */
describe('a bare /doc link opened while signed out', () => {
  let router: Router;
  let location: SpyLocation;

  const saved = (): string | undefined =>
    (
      JSON.parse(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY) ?? 'null') as {
        path?: string;
      } | null
    )?.path;

  beforeEach(async () => {
    sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY);
    const realDoc: Route = {
      ...docRoute,
      children: [{ path: ':uid', component: DocumentPageStub }],
    };
    delete realDoc.loadChildren;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideLocationMocks(),
        {
          provide: AuthService,
          useValue: {
            ensureHydrated: () => of(undefined),
            hydrationStarted: () => true,
            sessionShareToken: () => null,
            isAuthenticated: () => false,
            username: () => null,
            droppedSessionUsername: () => null,
          },
        },
        provideRouter([
          { path: 'login', component: ViewLinkStub },
          {
            path: '',
            canActivate: [authGuard],
            runGuardsAndResolvers: 'always',
            children: [
              realDoc,
              { path: 'view/:uid', component: ViewLinkStub },
              { path: '**', component: DocumentPageStub },
            ],
          },
        ]),
      ],
    });
    await RouterTestingHarness.create();
    router = TestBed.inject(Router);
    location = TestBed.inject(Location) as SpyLocation;
  });

  afterEach(() => sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY));

  it('saves the link a tab was opened at as the copied link, for sign-in to open', async () => {
    location.go('/doc/abc');
    router.initialNavigation();
    await settled();
    expect(router.url).toBe('/login');
    // Load-bearing: `/doc/abc` was saved, and sign-in opened the document page.
    expect(saved()).toBe('/view/abc');
  });

  it('saves one pasted over the sign-in page the same way', async () => {
    location.go('/login');
    router.initialNavigation();
    await settled();
    location.simulateHashChange('/doc/def');
    await settled();
    expect(saved()).toBe('/view/def');
  });

  it('saves a document page tab as it is (control)', async () => {
    location.go('/doc/abc?open=permissions');
    router.initialNavigation();
    await settled();
    expect(saved()).toBe('/doc/abc?open=permissions');
  });
});

describe('enteredFromOutside', () => {
  const nav = (overrides: Partial<Navigation>): Navigation =>
    ({ trigger: 'imperative', previousNavigation: null, ...overrides }) as Navigation;
  const earlier = nav({});

  it('is the address a tab was opened at, or one the browser brought in over the app', () => {
    expect(enteredFromOutside(nav({}), null)).toBeTrue();
    expect(
      enteredFromOutside(nav({ trigger: 'popstate', previousNavigation: earlier }), null),
    ).toBeTrue();
    expect(
      enteredFromOutside(nav({ trigger: 'hashchange', previousNavigation: earlier }), {}),
    ).toBeTrue();
  });

  it("is not the app's own navigation, Back to a page it opened, or a reload of one", () => {
    expect(enteredFromOutside(nav({ previousNavigation: earlier }), null)).toBeFalse();
    expect(
      enteredFromOutside(nav({ trigger: 'popstate', previousNavigation: earlier }), {
        navigationId: 3,
      }),
    ).toBeFalse();
    expect(enteredFromOutside(nav({}), { navigationId: 3 })).toBeFalse();
    expect(enteredFromOutside(null, null)).toBeFalse();
  });
});
