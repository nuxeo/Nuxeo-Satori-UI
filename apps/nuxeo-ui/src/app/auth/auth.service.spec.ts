import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

import {
  NUXEO_API_ORIGIN,
  SelectionService,
  BrowseContextService,
  ClipboardTargetService,
} from '@nuxeo/satori-platform/nuxeo-client';
import { NxsViewerLauncher, provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';
import { AuthService } from './auth.service';
import { POST_LOGIN_RETURN_STORAGE_KEY, PostLoginReturnService } from './post-login-return';
import { testTranslateModule } from '../i18n/translate-testing';

describe('AuthService poweruser access', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    // The "/nuxeo/logout is absent" memo is static, so without this a test that flushes a 404
    // would silently suppress the probe in every test after it.
    AuthService.resetNuxeoLogoutProbe();
    TestBed.configureTestingModule({
      imports: [testTranslateModule(), HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  /**
   * A Nuxeo with no JSF web module 404s `/nuxeo/logout`. Measured on the local Docker stack, where
   * `/nuxeo/logout`, `/nuxeo/logout.faces` and `/nuxeo/nxstartup.faces?nxo=logout` all 404. Login
   * still has to work, and the probe must not re-fire on every subsequent sign-in and hydration —
   * each failed attempt logged a console error that looked like a defect in whatever was being
   * debugged at the time.
   */
  it('still signs in when /nuxeo/logout is absent, and stops probing it', () => {
    service.login('member01', 'secret', false).subscribe();

    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/logout'))
      .flush('not found', { status: 404, statusText: 'Not Found' });
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && !r.withCredentials)
      .flush({ id: 'member01', properties: { username: 'member01', groups: ['members'] } });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'member01' });

    expect(service.isAuthenticated()).toBe(true);
    expect(service.username()).toBe('member01');

    // Second sign-in: no logout request at all this time.
    service.login('member01', 'secret', false).subscribe();
    httpMock.expectNone((r) => r.url.includes('/nuxeo/logout'));
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && !r.withCredentials)
      .flush({ id: 'member01', properties: { username: 'member01', groups: ['members'] } });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'member01' });

    expect(service.isAuthenticated()).toBe(true);
  });

  it('keeps probing /nuxeo/logout when it answers normally', () => {
    service.login('member01', 'secret', false).subscribe();
    httpMock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && !r.withCredentials)
      .flush({ id: 'member01', properties: { username: 'member01', groups: ['members'] } });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'member01' });

    // A 200 is not a reason to stop clearing a stale cookie session.
    service.login('member01', 'secret', false).subscribe();
    httpMock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && !r.withCredentials)
      .flush({ id: 'member01', properties: { username: 'member01', groups: ['members'] } });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'member01' });

    expect(service.isAuthenticated()).toBe(true);
  });

  for (const response of [{ id: 'other-user' }, '<html>Login</html>']) {
    it(`does not accept a password login with an unverified /me response: ${JSON.stringify(response)}`, () => {
      const rejected = jasmine.createSpy('rejected');
      service.login('member01', 'secret', false).subscribe({ error: rejected });
      const logout = httpMock.expectOne('/nuxeo/logout');
      expect(logout.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
      logout.flush('');
      httpMock.expectOne('/nuxeo/api/v1/me').flush(response);
      expect(rejected).toHaveBeenCalled();
      expect(service.isAuthenticated()).toBeFalse();
      httpMock.expectNone('/nuxeo/login.jsp');
    });
  }

  it('sets isPowerUser and hasAdministrationAccess after login', () => {
    service.login('poweruser01', 'secret', false).subscribe();

    httpMock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush({
        id: 'poweruser01',
        properties: {
          username: 'poweruser01',
          groups: ['members', 'powerusers'],
        },
        isAdministrator: false,
      });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'poweruser01' });

    expect(service.isPowerUser()).toBe(true);
    expect(service.isAdministrator()).toBe(false);
    expect(service.hasAdministrationAccess()).toBe(true);
  });

  it('does not grant administration access to regular members', () => {
    service.login('member01', 'secret', false).subscribe();

    httpMock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    const req = httpMock.expectOne((r) => r.url.includes('/nuxeo/api/v1/me'));
    expect(req.request.withCredentials).toBeFalse();
    req.flush({
      id: 'member01',
      properties: {
        username: 'member01',
        groups: ['members'],
      },
      isAdministrator: false,
    });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'member01' });

    expect(service.isPowerUser()).toBe(false);
    expect(service.hasAdministrationAccess()).toBe(false);
  });

  it('restores poweruser groups from persisted session', () => {
    sessionStorage.setItem(
      'agentic_ui_nuxeo_session',
      JSON.stringify({
        kind: 'basic',
        username: 'poweruser01',
        basic: btoa('poweruser01:secret'),
        isAdministrator: false,
        groups: ['members', 'powerusers'],
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    const restored = TestBed.inject(AuthService);
    expect(restored.isPowerUser()).toBe(true);
    expect(restored.hasAdministrationAccess()).toBe(true);
  });

  it('preserves basic-auth username on hydration when /me matches stored user', () => {
    sessionStorage.setItem(
      'agentic_ui_nuxeo_session',
      JSON.stringify({
        kind: 'basic',
        username: 'test-user',
        basic: btoa('test-user:test-pass'),
        isAdministrator: true,
        groups: ['administrators'],
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    const hydrated = TestBed.inject(AuthService);
    const mock = TestBed.inject(HttpTestingController);

    hydrated.ensureHydrated().subscribe();
    mock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush({
        id: 'test-user',
        properties: {
          username: 'test-user',
          email: 'test.user@gmail.com',
          groups: ['administrators'],
        },
        isAdministrator: true,
      });
    mock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'test-user' });

    expect(hydrated.username()).toBe('test-user');
    mock.verify();
  });

  it('clears basic-auth session when /me returns 403 during hydration', () => {
    sessionStorage.setItem(
      'agentic_ui_nuxeo_session',
      JSON.stringify({
        kind: 'basic',
        username: 'test-user',
        basic: btoa('test-user:test-pass'),
        isAdministrator: false,
        groups: ['members'],
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    const hydrated = TestBed.inject(AuthService);
    const mock = TestBed.inject(HttpTestingController);

    hydrated.ensureHydrated().subscribe();
    mock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush('Forbidden', { status: 403, statusText: 'Forbidden' });

    expect(hydrated.isAuthenticated()).toBe(false);
    mock.verify();
  });

  it('rejects hydration when a stale cookie returns a different principal', () => {
    sessionStorage.setItem(
      'agentic_ui_nuxeo_session',
      JSON.stringify({
        kind: 'basic',
        username: 'test-user',
        basic: btoa('test-user:test-pass'),
        isAdministrator: true,
        groups: ['administrators'],
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    const hydrated = TestBed.inject(AuthService);
    const mock = TestBed.inject(HttpTestingController);

    hydrated.ensureHydrated().subscribe();
    mock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush({
        id: 'test.user@gmail.com',
        properties: { username: 'test.user@gmail.com', groups: ['members'] },
        isAdministrator: false,
      });
    mock.expectNone('/nuxeo/login.jsp');
    expect(hydrated.isAuthenticated()).toBe(false);
    mock.verify();
  });

  it('logout clears browse selection and navigation context', () => {
    const selection = TestBed.inject(SelectionService);
    const browseContext = TestBed.inject(BrowseContextService);
    const clipboardTarget = TestBed.inject(ClipboardTargetService);

    selection.toggle('doc-1', 'Doc 1');
    selection.setClearOnlyMode(true);
    browseContext.setFromNuxeoPath('/default-domain/workspaces/demo');
    clipboardTarget.setTarget({
      uid: 'folder-1',
      title: 'Demo',
      type: 'Folder',
      path: '/default-domain/workspaces/demo',
      lastModified: '',
      properties: {},
    });

    service.login('member01', 'secret', false).subscribe();
    httpMock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush({
        id: 'member01',
        properties: { username: 'member01', groups: ['members'] },
        isAdministrator: false,
      });
    httpMock.expectOne('/nuxeo/login.jsp').flush('<html></html>');
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me') && r.withCredentials)
      .flush({ id: 'member01' });

    service.logout();

    expect(selection.selectedCount()).toBe(0);
    expect(selection.clearOnlyMode()).toBe(false);
    expect(browseContext.contextPath()).toBe('/');
    expect(clipboardTarget.target()).toBeNull();
  });

  it('logout closes the viewer, so the next user never sees the last one’s file', () => {
    // The launcher is the app's, so it outlives the shell a session expiry tears down; the
    // session timeout signs out through `logout()` too.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [testTranslateModule(), HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }, provideNxsViewerLauncher()],
    });
    const auth = TestBed.inject(AuthService);
    const launcher = TestBed.inject(NxsViewerLauncher);
    const file = { uid: 'doc-1', title: 'Payroll 2026.pdf' };
    launcher.open({ visibleFiles: [file], file });
    expect(launcher.session()).not.toBeNull();

    auth.logout();

    expect(launcher.session()).toBeNull();
  });

  it('authenticates external share links via token', () => {
    service.authenticateWithShareToken('share-token-abc').subscribe();

    const req = httpMock.expectOne((r) => r.url.includes('/nuxeo/api/v1/me'));
    expect(req.request.url).not.toContain('token=');
    expect(req.request.headers.get('X-Authentication-Token')).toBe('share-token-abc');
    expect(req.request.withCredentials).toBeTrue();
    req.flush({
      id: 'transient/guest@example.com',
      properties: { username: 'transient/guest@example.com', groups: [] },
      isAdministrator: false,
    });

    expect(service.isAuthenticated()).toBeTrue();
    expect(service.username()).toBe('transient/guest@example.com');
    expect(service.shareAuthToken()).toBeNull();
  });

  it('clears share token when token authentication fails', () => {
    service.authenticateWithShareToken('bad-token').subscribe();

    const req = httpMock.expectOne((r) => r.url.includes('/nuxeo/api/v1/me'));
    expect(req.request.url).not.toContain('token=');
    req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(service.isAuthenticated()).toBeFalse();
    expect(service.shareAuthToken()).toBeNull();
  });
});

describe('AuthService share landing', () => {
  const KEY = 'nxs.sharedDocumentPath';
  const RECIPIENT = 'transient/recipient@example.invalid';
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    AuthService.resetNuxeoLogoutProbe();
    TestBed.configureTestingModule({
      imports: [testTranslateModule(), HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Anything the test left in flight is not what it is checking.
    httpMock.match(() => true);
    httpMock.verify();
    history.replaceState(null, '', '/');
    sessionStorage.clear();
    localStorage.clear();
  });

  it('remembers the route a token-bearing link opened, for the principal it signed in, and strips the token', () => {
    history.replaceState(null, '', '/#/browse/default-domain/workspaces/ws-1/doc?token=share-abc');

    service.ensureHydrated().subscribe();

    const req = httpMock.expectOne((r) => r.url.includes('/nuxeo/api/v1/me'));
    expect(req.request.headers.get('X-Authentication-Token')).toBe('share-abc');
    req.flush({ id: RECIPIENT, properties: { username: RECIPIENT, groups: [] } });

    expect(service.username()).toBe(RECIPIENT);
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({
      user: RECIPIENT,
      path: '/browse/default-domain/workspaces/ws-1/doc',
    });
    expect(location.hash).not.toContain('token=');
  });

  it('forgets an address saved before a share link signs its recipient in (NXSAT-932)', () => {
    // An ordinary link opened signed out earlier in this tab saved an address for whoever signs
    // in next. The share link that follows is where its recipient is going: the saved address must
    // not take them somewhere else on the first guarded navigation (review of PR 888).
    TestBed.inject(PostLoginReturnService).remember('/browse/default-domain/elsewhere', null);
    history.replaceState(null, '', '/#/browse/default-domain/workspaces/ws-1/doc?token=share-abc');

    service.ensureHydrated().subscribe();
    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush({ id: RECIPIENT, properties: { username: RECIPIENT, groups: [] } });

    expect(service.username()).toBe(RECIPIENT);
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY)).toBeNull();
    expect(TestBed.inject(PostLoginReturnService).take(RECIPIENT)).toBeNull();
  });

  it('remembers nothing when the token exchange fails, and forgets a previous landing', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ user: RECIPIENT, path: '/browse/old' }));
    history.replaceState(null, '', '/#/browse/default-domain/workspaces/ws-1/doc?token=bad');

    service.ensureHydrated().subscribe();

    httpMock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  describe('a share link that has ended (NXSAT-931)', () => {
    const ENDED = 'nxs.sharedLinkEnded';
    const ANONYMOUS = {
      id: 'Anonymous',
      isAnonymous: true,
      properties: { username: 'Anonymous', groups: [] },
    };

    it('does not take Anonymous for the recipient when the server no longer knows the token', () => {
      history.replaceState(null, '', '/#/doc/doc-1?token=revoked');

      service.ensureHydrated().subscribe();

      // As a Nuxeo with anonymous access answers a revoked token: 200, Anonymous.
      httpMock
        .match((r) => r.url.includes('/nuxeo/api/v1/me'))
        .forEach((req) => req.flush(ANONYMOUS));

      // Load-bearing: the old code stored Anonymous as the share's principal.
      expect(sessionStorage.getItem(KEY)).toBeNull();
      expect(service.shareLinkEnded()).toBe(true);
      expect(sessionStorage.getItem(ENDED)).toBe('1');
    });

    it('says the link ended when the exchange is refused', () => {
      history.replaceState(null, '', '/#/doc/doc-1?token=revoked');

      service.ensureHydrated().subscribe();

      httpMock
        .match((r) => r.url.includes('/nuxeo/api/v1/me'))
        .forEach((req) => req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' }));

      expect(service.shareLinkEnded()).toBe(true);
    });

    it('says the link ended when the exchange is refused with 403', () => {
      history.replaceState(null, '', '/#/doc/doc-1?token=revoked');
      service.ensureHydrated().subscribe();
      httpMock
        .match((r) => r.url.includes('/nuxeo/api/v1/me'))
        .forEach((req) => req.flush('Forbidden', { status: 403, statusText: 'Forbidden' }));
      expect(service.shareLinkEnded()).toBe(true);
    });

    it('says nothing ended when the server or the network fails: the link may still work', () => {
      for (const failure of [
        { status: 503, statusText: 'Service Unavailable' },
        { status: 500, statusText: 'Server Error' },
      ]) {
        sessionStorage.clear();
        (service as unknown as { hydration$: unknown }).hydration$ = null;
        history.replaceState(null, '', '/#/doc/doc-1?token=share-abc');
        service.ensureHydrated().subscribe();
        // Load-bearing: the old code flagged every failed exchange as an ended share.
        httpMock
          .match((r) => r.url.includes('/nuxeo/api/v1/me'))
          .forEach((req) => req.flush('down', failure));
        expect(service.shareLinkEnded()).withContext(String(failure.status)).toBe(false);
      }

      sessionStorage.clear();
      (service as unknown as { hydration$: unknown }).hydration$ = null;
      history.replaceState(null, '', '/#/doc/doc-1?token=share-abc');
      service.ensureHydrated().subscribe();
      httpMock
        .match((r) => r.url.includes('/nuxeo/api/v1/me'))
        .forEach((req) => req.error(new ProgressEvent('error')));
      expect(service.shareLinkEnded()).withContext('network').toBe(false);
    });

    it('forgets an ended link once a session is established some other way, as after SSO', () => {
      sessionStorage.setItem(ENDED, '1');
      service.ensureHydrated().subscribe();
      // No token in the address: the Nuxeo cookie an SSO sign-in left signs a user in.
      httpMock
        .match((r) => r.url.includes('/nuxeo/api/v1/me'))
        .forEach((req) => req.flush({ id: 'jdoe', properties: { username: 'jdoe', groups: [] } }));
      expect(service.username()).toBe('jdoe');
      // Load-bearing: the old code kept the flag, so jdoe's next refused document said a share ended.
      expect(service.shareLinkEnded()).toBe(false);
    });

    it('keeps an ended link when the cookie signs in only Anonymous (control)', () => {
      sessionStorage.setItem(ENDED, '1');
      service.ensureHydrated().subscribe();
      httpMock
        .match((r) => r.url.includes('/nuxeo/api/v1/me'))
        .forEach((req) => req.flush(ANONYMOUS));
      expect(service.shareLinkEnded()).toBe(true);
    });

    it('says nothing ended when the token signs the recipient in (control)', () => {
      history.replaceState(null, '', '/#/doc/doc-1?token=share-abc');

      service.ensureHydrated().subscribe();

      httpMock
        .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
        .flush({ id: RECIPIENT, properties: { username: RECIPIENT, groups: [] } });

      expect(service.username()).toBe(RECIPIENT);
      expect(service.shareLinkEnded()).toBe(false);
    });

    it('forgets an ended link on sign-in and on sign-out', () => {
      sessionStorage.setItem(ENDED, '1');
      service.login('member01', 'secret', false).subscribe({ error: () => undefined });
      expect(service.shareLinkEnded()).toBe(false);

      sessionStorage.setItem(ENDED, '1');
      service.logout();
      expect(service.shareLinkEnded()).toBe(false);
    });
  });

  it('forgets the remembered landing on sign-in', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ user: RECIPIENT, path: '/browse/old' }));

    service.login('member01', 'secret', false).subscribe({ error: () => undefined });

    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('forgets the remembered landing on sign-out', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ user: RECIPIENT, path: '/browse/old' }));

    service.logout();

    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe('AuthService and the post-login return address (NXSAT-932)', () => {
  function hydrateWith(stored: object): { auth: AuthService; mock: HttpTestingController } {
    sessionStorage.setItem('agentic_ui_nuxeo_session', JSON.stringify(stored));
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: NUXEO_API_ORIGIN, useValue: '' }],
    });
    AuthService.resetNuxeoLogoutProbe();
    return {
      auth: TestBed.inject(AuthService),
      mock: TestBed.inject(HttpTestingController),
    };
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('names the user whose cookie session expired between page loads', () => {
    const { auth, mock } = hydrateWith({
      kind: 'cookie',
      username: 'alice',
      isAdministrator: false,
      groups: [],
    });
    auth.ensureHydrated().subscribe();
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.droppedSessionUsername()).toBe('alice');
    mock.verify();
  });

  it('names the user whose stored basic session the server rejected', () => {
    const { auth, mock } = hydrateWith({
      kind: 'basic',
      username: 'alice',
      basic: btoa('alice:spec-only'),
      isAdministrator: false,
      groups: [],
    });
    auth.ensureHydrated().subscribe();
    mock.expectOne((r) => r.url.includes('/nuxeo/logout')).flush('');
    mock
      .expectOne((r) => r.url.includes('/nuxeo/api/v1/me'))
      .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(auth.droppedSessionUsername()).toBe('alice');
    mock.verify();
  });

  it('names nobody after an explicit sign-out, and forgets the saved address', () => {
    const { auth } = hydrateWith({ kind: 'cookie', username: 'alice', groups: [] });
    const returns = TestBed.inject(PostLoginReturnService);
    returns.remember('/view/uid-1', null);

    auth.logout();

    expect(auth.droppedSessionUsername()).toBeNull();
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY)).toBeNull();
  });
});
