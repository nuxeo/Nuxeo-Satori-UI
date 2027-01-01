import type { AppNavItem } from '../platform-nav-items';
import {
  drawerItemForPath,
  drawerToOpenForRoute,
  routeOpenedDrawerShouldClose,
} from './drawer-route-match';

function item(path: string, hasDrawer: boolean): AppNavItem {
  return { id: `app.navbar.${path.slice(1)}`, label: path, icon: 'folder', path, hasDrawer };
}

const NAV_ITEMS: readonly AppNavItem[] = [
  item('/browse', true),
  item('/browse-archive', true),
  item('/search', false),
];

describe('drawerItemForPath', () => {
  it('matches the item that owns the path exactly', () => {
    expect(drawerItemForPath(NAV_ITEMS, '/browse')?.path).toBe('/browse');
  });

  it('matches a child route to its owning item, so a deep link opens the tree', () => {
    expect(drawerItemForPath(NAV_ITEMS, '/browse/default-domain/workspaces')?.path).toBe('/browse');
  });

  it('does not match a sibling route that merely shares a prefix', () => {
    // The regression this guards: a bare `startsWith` gave the retired `/browse-adf-hx` the
    // `/browse` drawer, because the two routes differed only by suffix.
    expect(drawerItemForPath(NAV_ITEMS, '/browse-archive')?.path).toBe('/browse-archive');
    expect(drawerItemForPath(NAV_ITEMS, '/browse-archive/some-folder')?.path).toBe(
      '/browse-archive',
    );
  });

  it('returns null for a route whose nav item has no drawer', () => {
    expect(drawerItemForPath(NAV_ITEMS, '/search')).toBeNull();
  });

  it('returns null for a route with no nav item at all', () => {
    expect(drawerItemForPath(NAV_ITEMS, '/tasks')).toBeNull();
  });
});

/**
 * NXSAT-811 — the route opens a drawer only when none is open. A document opened from Favorites,
 * Clipboard, Recently viewed, Collections, Search, Assets or Tasks, followed by its breadcrumb,
 * leads into `/browse/...`, and it used to swap the open drawer for the Browse tree. The Personal
 * Space drawer is the same case: its route redirects into `/browse/...`.
 */
describe('drawerToOpenForRoute', () => {
  const FAVORITES = item('/favorites', true);
  const PERSONAL_SPACE = item('/personal-space', true);
  const BROWSE = item('/browse', true);
  const ITEMS: readonly AppNavItem[] = [BROWSE, FAVORITES, PERSONAL_SPACE, item('/search', false)];

  describe('with no drawer open: a deep link, a reload or a browser back', () => {
    it('opens the drawer that owns the route', () => {
      expect(drawerToOpenForRoute(ITEMS, '/browse/default-domain/workspaces', null, false)).toBe(
        BROWSE,
      );
      expect(drawerToOpenForRoute(ITEMS, '/favorites', null, false)).toBe(FAVORITES);
    });

    it('opens nothing for a route no drawer owns', () => {
      expect(drawerToOpenForRoute(ITEMS, '/doc/abc', null, false)).toBeNull();
      expect(drawerToOpenForRoute(ITEMS, '/search', null, false)).toBeNull();
    });
  });

  describe('with a drawer open', () => {
    it('keeps Favorites open when a breadcrumb leads into Browse', () => {
      expect(
        drawerToOpenForRoute(ITEMS, '/browse/default-domain/workspaces/QA', FAVORITES, true),
      ).toBeNull();
    });

    it('keeps Personal Space open when its route redirects into Browse', () => {
      expect(
        drawerToOpenForRoute(
          ITEMS,
          '/browse/default-domain/UserWorkspaces/me',
          PERSONAL_SPACE,
          true,
        ),
      ).toBeNull();
    });

    it('never replaces an open drawer with another that owns the route', () => {
      expect(drawerToOpenForRoute(ITEMS, '/favorites', BROWSE, true)).toBeNull();
      expect(drawerToOpenForRoute(ITEMS, '/browse', FAVORITES, true)).toBeNull();
    });

    it('leaves the drawer alone for a route no drawer owns', () => {
      expect(drawerToOpenForRoute(ITEMS, '/doc/abc', FAVORITES, true)).toBeNull();
    });
  });

  // The shell clears the chosen drawer when it closes one, so this state is not produced today;
  // these keep the older rule for it.
  describe('with a drawer chosen but not open', () => {
    it('does not set again a drawer that is already chosen for this route', () => {
      expect(drawerToOpenForRoute(ITEMS, '/browse/some/folder', BROWSE, false)).toBeNull();
    });

    it('opens the drawer a route belongs to when another drawer was the one chosen', () => {
      expect(drawerToOpenForRoute(ITEMS, '/browse/some/folder', FAVORITES, false)).toBe(BROWSE);
    });
  });
});

describe('routeOpenedDrawerShouldClose (NXSAT-920 item 9)', () => {
  const items = [{ path: '/browse' }, { path: '/collections' }, { path: '/favorites' }];

  it('closes a route-opened Browse when the route moves to another nav section', () => {
    expect(routeOpenedDrawerShouldClose(items, '/collections/abc', '/browse')).toBe(true);
    expect(routeOpenedDrawerShouldClose(items, '/favorites', '/browse')).toBe(true);
  });

  it('keeps it inside its own section and on routes in no section (a document opened from the tree)', () => {
    expect(routeOpenedDrawerShouldClose(items, '/browse/some/folder', '/browse')).toBe(false);
    expect(routeOpenedDrawerShouldClose(items, '/documents/uid-1', '/browse')).toBe(false);
  });

  it('keeps Personal Space when its route redirects into Browse', () => {
    expect(
      routeOpenedDrawerShouldClose(items, '/browse/UserWorkspaces/me', '/personal-space'),
    ).toBe(false);
    expect(routeOpenedDrawerShouldClose(items, '/collections/abc', '/personal-space')).toBe(true);
  });

  it('picks the longest matching section, whatever order the items are in', () => {
    const overlapping = [{ path: '/browse' }, { path: '/browse/shared' }];
    const reversed = [...overlapping].reverse();
    for (const list of [overlapping, reversed]) {
      expect(routeOpenedDrawerShouldClose(list, '/browse/shared/x', '/browse')).toBe(true);
      expect(routeOpenedDrawerShouldClose(list, '/browse/other', '/browse')).toBe(false);
    }
  });

  it('agrees with drawerItemForPath on a nested section: the longest one, then its drawer', () => {
    const nested: AppNavItem[] = [
      item('/browse', true),
      item('/browse/default-domain/contracts', true),
    ];
    for (const list of [nested, [...nested].reverse()]) {
      expect(drawerItemForPath(list, '/browse/default-domain/contracts/2026')?.path).toBe(
        '/browse/default-domain/contracts',
      );
      expect(drawerItemForPath(list, '/browse/default-domain/other')?.path).toBe('/browse');
    }
    // A nested section with no drawer owns its routes, so no drawer opens for them.
    expect(
      drawerItemForPath([item('/browse', true), item('/browse/plain', false)], '/browse/plain/x'),
    ).toBeNull();
  });

  it('keeps Personal Space when its workspace redirect lands under a nested section', () => {
    const nested = [...items, { path: '/browse/default-domain/UserWorkspaces' }];
    expect(
      routeOpenedDrawerShouldClose(
        nested,
        '/browse/default-domain/UserWorkspaces/Administrator',
        '/personal-space',
      ),
    ).toBe(false);
  });

  it('never closes a drawer the route did not open', () => {
    expect(routeOpenedDrawerShouldClose(items, '/collections/abc', null)).toBe(false);
  });

  it('does not match a sibling that only shares a prefix', () => {
    expect(routeOpenedDrawerShouldClose(items, '/browse-adf-hx', '/browse')).toBe(false);
  });
});
