import { TestBed } from '@angular/core/testing';
import { DefaultUrlSerializer, PRIMARY_OUTLET } from '@angular/router';

import { NUXEO_SSO_POST_LOGIN_PATH } from '@nuxeo/satori-platform/nuxeo-client';

import {
  POST_LOGIN_RETURN_STORAGE_KEY,
  PostLoginReturnService,
  toSafeInAppPath,
} from './post-login-return';
import { readShareTokenFromBrowserUrl } from './share-token.util';

describe('toSafeInAppPath (NXSAT-932)', () => {
  it('accepts router addresses inside the application', () => {
    for (const path of [
      '/dashboard',
      '/view/5f1c2b3a-0000-4000-8000-000000000001',
      '/browse/default-domain/workspaces?preview=5f1c2b3a-0000-4000-8000-000000000001',
      '/search?q=annual%20report',
      '/browse/a%2Fb',
      '/documents/abc#comments',
      // Folder names may contain `%` (browse.ts encodes it): one decode leaves a literal `%`
      // that is not an escape, which must not read as malformed (review of PR 888).
      '/browse/default-domain/workspaces/100%25',
      '/browse/default-domain/workspaces/100%25%20done?preview=uid',
      '/browse/a%2525b',
    ]) {
      expect(toSafeInAppPath(path)).withContext(path).toBe(path);
    }
  });

  it('refuses addresses that leave the application or are not paths', () => {
    for (const path of [
      'https://evil.example/',
      'http://evil.example',
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '//evil.example',
      '///evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '\\/evil.example',
      '/browse\\..\\evil',
      '/\t/evil.example',
      '/\n/evil.example',
      ' //evil.example',
      'dashboard',
      '',
    ]) {
      expect(toSafeInAppPath(path)).withContext(JSON.stringify(path)).toBeNull();
    }
  });

  it('refuses encoded and double-encoded authority tricks', () => {
    for (const path of [
      '/%2Fevil.example',
      '/%2F%2Fevil.example',
      '/%5Cevil.example',
      '/%252F%252Fevil.example',
      '/%25252Fevil.example',
      '/%09/evil.example',
      // A trailing literal `%` after one decode must not end the check early.
      '/%252F%252Fevil.example%25',
      '/%255C%255Cevil.example%2525',
      '/%E0%A4%A', // malformed escape: does not decode
    ]) {
      expect(toSafeInAppPath(path)).withContext(path).toBeNull();
    }
  });

  it('keeps a deep Browse address with encoded non-Latin folder names (review of PR 888)', () => {
    // Browse encodes each folder name, and a non-Latin character becomes nine characters
    // (`%E5%B9%B4`), so twelve levels of 40-character names pass 4,000 characters.
    const folder = encodeURIComponent('年度報告書と契約書の保管庫'.repeat(3) + '2026');
    const path = `/browse/default-domain/workspaces/${Array(12).fill(folder).join('/')}?preview=5f1c2b3a-0000-4000-8000-000000000001`;
    expect(path.length).toBeGreaterThan(4000);
    expect(toSafeInAppPath(path)).toBe(path);
    const returns = TestBed.inject(PostLoginReturnService);
    returns.remember(path, 'alice');
    expect(returns.take('alice')).toBe(path);
  });

  it('refuses the sign-in page, non-strings and absurdly long values', () => {
    expect(toSafeInAppPath('/login')).toBeNull();
    expect(toSafeInAppPath('/login?reason=session-expired')).toBeNull();
    // Forms the router still reads as the sign-in page (review of PR 888): matrix parameters and
    // an encoded first segment.
    for (const path of ['/login;x=1', '/login;a=b?c=d', '/%6Cogin', '/%6cogin?x=1', '/l%6Fgin/']) {
      expect(toSafeInAppPath(path)).withContext(path).toBeNull();
    }
    // Other routes whose name only starts with "login" are fine.
    expect(toSafeInAppPath('/logins')).toBe('/logins');
    expect(toSafeInAppPath(undefined)).toBeNull();
    expect(toSafeInAppPath(42)).toBeNull();
    expect(toSafeInAppPath(`/${'a'.repeat(40_000)}`)).toBeNull();
  });

  it('refuses exactly the addresses the installed router reads as the sign-in page', () => {
    // Ties the check to the pinned @angular/router, not to an assumption about how it parses.
    const serializer = new DefaultUrlSerializer();
    const firstSegment = (path: string) =>
      serializer.parse(path).root.children[PRIMARY_OUTLET]?.segments[0]?.path;
    for (const path of ['/login', '/login;x=1', '/login;a=b?c=d', '/%6Cogin', '/l%6Fgin/']) {
      expect(firstSegment(path)).withContext(`router reads ${path}`).toBe('login');
      expect(toSafeInAppPath(path)).withContext(path).toBeNull();
    }
    // Outlet syntax: the router still opens the sign-in page for these (review of PR 888).
    for (const path of [
      '/(login)',
      '/(primary:login)',
      '/(primary:%6Cogin)',
      '/login(aux:x)',
      '/(login//aux:x)',
      '/(aux:x//primary:login)',
    ]) {
      expect(firstSegment(path)).withContext(`router reads ${path}`).toBe('login');
      expect(toSafeInAppPath(path)).withContext(path).toBeNull();
    }
    for (const path of ['/logins', '/dashboard', '/browse/login', '/browse/a/My%20%28copy%29']) {
      expect(firstSegment(path)).withContext(`router reads ${path}`).not.toBe('login');
      expect(toSafeInAppPath(path)).withContext(path).toBe(path);
    }
  });

  it('refuses addresses the router cannot navigate to', () => {
    // `router.parseUrl` throws on this, which would break the guard that hands it back.
    expect(() => new DefaultUrlSerializer().parse('/;a=b/login')).toThrow();
    expect(toSafeInAppPath('/;a=b/login')).toBeNull();
    // The application has no named outlets, so an address that opens one is not a page of it.
    // At any depth, not only the root (review of PR 888).
    for (const path of [
      '/(aux:x)',
      '/dashboard(aux:x)',
      '/()',
      '/browse/(aux:x)',
      '/browse/default-domain/(workspaces//aux:x)',
      '/browse/a/b(aux:x)',
      '/browse/(a/(b//aux:x))',
      '/browse/(a/(b/(c//aux:x)))',
    ]) {
      expect(() => new DefaultUrlSerializer().parse(path))
        .withContext(`router parses ${path}`)
        .not.toThrow();
      expect(toSafeInAppPath(path)).withContext(path).toBeNull();
    }
  });
});

describe('PostLoginReturnService (NXSAT-932)', () => {
  function create(postLoginPath = '/dashboard'): PostLoginReturnService {
    TestBed.configureTestingModule({
      providers: [{ provide: NUXEO_SSO_POST_LOGIN_PATH, useValue: postLoginPath }],
    });
    return TestBed.inject(PostLoginReturnService);
  }

  beforeEach(() => sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY));
  afterEach(() => sessionStorage.removeItem(POST_LOGIN_RETURN_STORAGE_KEY));

  it('returns a link opened while signed out to whoever signs in, once', () => {
    const service = create();
    service.remember('/view/uid-1', null);
    expect(service.destination('alice')).toBe('/view/uid-1');
    expect(service.destination('alice')).toBe('/dashboard');
  });

  it('returns the page open at session expiry to the same user', () => {
    const service = create();
    service.remember('/browse/ws?preview=uid-2', 'alice');
    expect(service.destination('alice')).toBe('/browse/ws?preview=uid-2');
  });

  it('sends a different user to the default page and forgets the address', () => {
    const service = create();
    service.remember('/view/uid-3', 'alice');
    expect(service.destination('bob')).toBe('/dashboard');
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY)).toBeNull();
    expect(service.destination('alice')).toBe('/dashboard');
  });

  it('does not store an unsafe address, and clears whatever was saved before', () => {
    const service = create();
    service.remember('/view/uid-4', null);
    service.remember('//evil.example', null);
    expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY)).toBeNull();
    expect(service.destination('alice')).toBe('/dashboard');
  });

  it('re-checks a value written to storage by something else', () => {
    const service = create();
    sessionStorage.setItem(
      POST_LOGIN_RETURN_STORAGE_KEY,
      JSON.stringify({ path: 'https://evil.example/', user: null }),
    );
    expect(service.destination('alice')).toBe('/dashboard');
    sessionStorage.setItem(POST_LOGIN_RETURN_STORAGE_KEY, '{not json');
    expect(service.destination('alice')).toBe('/dashboard');
  });

  it('never keeps an Instant Share token in a saved address (third review of PR 888)', () => {
    const service = create();
    for (const [given, kept] of [
      ['/view/uid-1?token=secret-share-token', '/view/uid-1'],
      ['/view/uid-1?token=secret&preview=uid-1', '/view/uid-1?preview=uid-1'],
      ['/browse/ws?preview=uid-1&token=secret#comments', '/browse/ws?preview=uid-1#comments'],
      ['/browse/ws?a=1&%74oken=secret&b=2', '/browse/ws?a=1&b=2'],
      ['/browse/ws?q=a%20b&token=x&token=y', '/browse/ws?q=a%20b'],
      // A query inside the fragment, which readShareTokenFromBrowserUrl also reads (fourth review).
      ['/view/uid-1#?token=secret', '/view/uid-1'],
      ['/view/uid-1#comments?token=secret&tab=2', '/view/uid-1#comments?tab=2'],
      ['/view/uid-1?preview=uid-1#?%74oken=secret', '/view/uid-1?preview=uid-1'],
      ['/view/uid-1?token=secret#?token=secret', '/view/uid-1'],
      // The reader parses everything after the first `?` as one list, `#` and all (fifth review).
      ['/view/uid-1?preview=uid-1#&token=secret', '/view/uid-1?preview=uid-1'],
      ['/view/uid-1?preview=uid-1#comments&token=secret', '/view/uid-1?preview=uid-1#comments'],
      ['/view/uid-1?a=1#b=2&%74oken=secret&c=3', '/view/uid-1?a=1#b=2&c=3'],
    ]) {
      service.remember(given, null);
      expect(sessionStorage.getItem(POST_LOGIN_RETURN_STORAGE_KEY) ?? '')
        .withContext(given)
        .not.toContain('secret');
      expect(service.destination('alice')).withContext(given).toBe(kept);
      // Judged by the app's own reader, on the address bar the hash router would show.
      expect(readShareTokenFromBrowserUrl(`https://app.invalid/#${kept}`))
        .withContext(given)
        .toBeNull();
    }
  });

  it('strips a token written to storage by something else, too', () => {
    const service = create();
    sessionStorage.setItem(
      POST_LOGIN_RETURN_STORAGE_KEY,
      JSON.stringify({ path: '/view/uid-1?token=secret&preview=uid-1', user: null }),
    );
    expect(service.destination('alice')).toBe('/view/uid-1?preview=uid-1');
  });

  it('falls back to sso.postLoginPath, and to /dashboard when that is not an in-app path', () => {
    expect(create('/tasks').destination('alice')).toBe('/tasks');
    TestBed.resetTestingModule();
    expect(create('favorites').destination('alice')).toBe('/favorites');
    TestBed.resetTestingModule();
    expect(create('https://evil.example/').destination('alice')).toBe('/dashboard');
  });

  it('never uses a sign-in page variant as sso.postLoginPath, which would loop', () => {
    for (const configured of ['/login;x=1', '/%6Cogin', '/nuxeo/agentic-ui/#/login;x=1']) {
      expect(create(configured).destination('alice')).withContext(configured).toBe('/dashboard');
      TestBed.resetTestingModule();
    }
  });

  it('reads the route out of a hash-form sso.postLoginPath (second review of PR 888)', () => {
    // A hash-routed deployment's SSO return is a browser path with the route in the fragment.
    expect(create('/nuxeo/agentic-ui/#/tasks').destination('alice')).toBe('/tasks');
    TestBed.resetTestingModule();
    expect(create('#/favorites?tab=mine').destination('alice')).toBe('/favorites?tab=mine');
    TestBed.resetTestingModule();
    expect(create('/nuxeo/agentic-ui/#//evil.example').destination('alice')).toBe('/dashboard');
    TestBed.resetTestingModule();
    expect(create('/nuxeo/agentic-ui/#/login').destination('alice')).toBe('/dashboard');
  });
});
