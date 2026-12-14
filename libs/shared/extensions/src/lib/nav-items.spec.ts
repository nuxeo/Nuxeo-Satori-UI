import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';

import { AppExtensionsService } from './app-extensions.service';
import { ExtensionRuleContextService } from './extension-rule-context.service';
import { ExtensionRuleRegistry } from './extension-rules';
import { EXTENSION_SLOTS } from './extension-slots';
import { APP_NAV_ITEMS, APP_SEARCH_QUEUE_ITEM, PACKAGED_NAV_ITEMS } from './nav-items';

describe('APP_SEARCH_QUEUE_ITEM — independently resolved queue', () => {
  const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });

  beforeEach(() => {
    manifest.set({ extensionLayers: [] });
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
  });

  it('registers the queue without exposing a Search sidebar entry', () => {
    const nav = TestBed.inject(APP_NAV_ITEMS);
    expect(nav().some((item) => item.id === 'app.navbar.search')).toBe(false);
    expect(TestBed.inject(APP_SEARCH_QUEUE_ITEM)()?.path).toBe('/search');
    expect(nav().some((item) => item.id === 'app.navbar.search')).toBe(false);
  });

  it('resolves queue labels and paths by stable ID through manifest contributions', () => {
    manifest.set({
      extensionLayers: [
        {
          slots: { navbar: [{ id: 'app.navbar.search', path: '/custom-search' }] },
          overrides: { 'app.navbar.search': { label: 'Review queue' } },
        },
      ],
    });
    expect(TestBed.inject(APP_SEARCH_QUEUE_ITEM)()).toEqual(
      expect.objectContaining({
        id: 'app.navbar.search',
        path: '/custom-search',
        label: 'Review queue',
      }),
    );
    expect(TestBed.inject(APP_SEARCH_QUEUE_ITEM)()?.labelKey).toBeUndefined();
    expect(TestBed.inject(APP_NAV_ITEMS)().some((item) => item.id === 'app.navbar.search')).toBe(
      false,
    );
  });

  it('honors manifest hiding and unresolved fail-closed queue rules without a fallback', () => {
    const queue = TestBed.inject(APP_SEARCH_QUEUE_ITEM);
    manifest.set({ extensionLayers: [{ overrides: { 'app.navbar.search': { visible: false } } }] });
    expect(queue()).toBeNull();
    manifest.set({
      extensionLayers: [
        { overrides: { 'app.navbar.search': { rule: 'app.rules.hasAdministrationAccess' } } },
      ],
    });
    expect(queue()).toBeNull();
  });

  it('preserves a queue descriptor already registered by a customer library', () => {
    TestBed.inject(AppExtensionsService).register(EXTENSION_SLOTS.navbar, [
      {
        id: 'app.navbar.search',
        label: 'Customer queue',
        path: '/review',
        icon: 'folder',
        hasDrawer: true,
      },
    ]);
    const queue = TestBed.inject(APP_SEARCH_QUEUE_ITEM);
    expect(queue()?.label).toBe('Customer queue');
    expect(queue()?.path).toBe('/review');
    expect(TestBed.inject(APP_NAV_ITEMS)().some((item) => item.id === 'app.navbar.search')).toBe(
      false,
    );
  });

  it('re-evaluates a queue rule when its context changes', () => {
    TestBed.inject(AppExtensionsService).registerRules({
      'customer.queue.administrator': (context) => context.user.isAdministrator,
    });
    manifest.set({
      extensionLayers: [
        { overrides: { 'app.navbar.search': { rule: 'customer.queue.administrator' } } },
      ],
    });
    const queue = TestBed.inject(APP_SEARCH_QUEUE_ITEM);
    const context = TestBed.inject(ExtensionRuleContextService);
    expect(queue()).toBeNull();
    context.isAdministrator.set(true);
    expect(queue()?.id).toBe('app.navbar.search');
    context.isAdministrator.set(false);
    expect(queue()).toBeNull();
  });
});

/**
 * Administration visibility, which Phase 2 moved from a hardcoded
 * `path === '/administration' && !auth.hasAdministrationAccess()` filter in the
 * shell to `rule: 'app.rules.hasAdministrationAccess'` on the descriptor.
 *
 * Phase 2's evidence ran solely as Administrator, so the negative case — the
 * one that matters — was never exercised anywhere. These specs are that case.
 */
describe('APP_NAV_ITEMS — Administration gating', () => {
  /** The manifest signal `AppExtensionsService` reads; `{}` is the packaged default. */
  const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });

  function setUp() {
    manifest.set({ extensionLayers: [] });
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
  }

  function navIds(): readonly string[] {
    return TestBed.inject(APP_NAV_ITEMS)().map((item) => item.id);
  }

  /** Packaged ids the registry is expected to render: `disabled` entries never are. */
  function enabledPackagedIds(): readonly string[] {
    return PACKAGED_NAV_ITEMS.filter((item) => !item.disabled).map((item) => item.id);
  }

  beforeEach(setUp);

  it('shows Administration to a user with administration access', () => {
    TestBed.inject(AppExtensionsService).registerRules({
      'app.rules.hasAdministrationAccess': () => true,
    });
    expect(navIds()).toContain('app.navbar.administration');
  });

  it('hides Administration from a user without administration access', () => {
    TestBed.inject(AppExtensionsService).registerRules({
      'app.rules.hasAdministrationAccess': () => false,
    });
    const ids = navIds();
    expect(ids).not.toContain('app.navbar.administration');
    // Nothing else may disappear with it — a filter that removed too much would
    // otherwise pass the assertion above.
    expect(ids).toEqual(enabledPackagedIds().filter((id) => id !== 'app.navbar.administration'));
  });

  it('hides Administration when the gating rule has not been registered at all', () => {
    // The registration-order hazard: the rule is contributed by the shell's
    // APP_INITIALIZER, so a consumer that resolves the navbar earlier sees an
    // unknown id. Fail-open would expose Administration to everyone.
    expect(TestBed.inject(ExtensionRuleRegistry).has('app.rules.hasAdministrationAccess')).toBe(
      false,
    );
    expect(navIds()).not.toContain('app.navbar.administration');
  });

  it('still lets a manifest ungate Administration deliberately, with rule: null', () => {
    // Fail-closed must not become un-overridable, or a customer who genuinely
    // wants the entry visible has no Layer 1 route to it.
    manifest.set({
      extensionLayers: [{ overrides: { 'app.navbar.administration': { rule: null } } }],
    });
    expect(navIds()).toContain('app.navbar.administration');
  });

  it('renders every enabled packaged entry, in order, for an administrator', () => {
    TestBed.inject(AppExtensionsService).registerRules({
      'app.rules.hasAdministrationAccess': () => true,
    });
    TestBed.inject(ExtensionRuleContextService).isAdministrator.set(true);
    expect(navIds()).toEqual(enabledPackagedIds());
  });

  it('renders Browse exactly once, at /browse', () => {
    // Two entries reading "Browse" — one disabled, one on the adf-hx route — was the shape
    // until the adf-hx route was retired. Matched by label and by path, so an entry that
    // reads "Browse" anywhere else, or reaches any `/browse-*` route, also fails this.
    const browse = TestBed.inject(APP_NAV_ITEMS)().filter(
      (item) => item.label === 'Browse' || item.path.startsWith('/browse'),
    );
    expect(browse.map((item) => [item.id, item.path, item.labelKey])).toEqual([
      ['app.navbar.browse', '/browse', 'nav.item.browse'],
    ]);
  });

  it('registers no entry for the retired adf-hx route', () => {
    const ids = PACKAGED_NAV_ITEMS.map((item) => item.id);
    expect(ids).not.toContain('app.navbar.browseAdfHx');
    expect(PACKAGED_NAV_ITEMS.filter((item) => item.path.startsWith('/browse-'))).toEqual([]);
    expect(PACKAGED_NAV_ITEMS.find((item) => item.id === 'app.navbar.browse')?.disabled).toBe(
      undefined,
    );
  });

  it('ignores an override still written against the retired app.navbar.browseAdfHx', () => {
    // `docs/extension-reference.md` used this exact override as its worked example, so
    // manifests carrying it exist. It must address nothing — least of all Browse.
    manifest.set({
      extensionLayers: [{ overrides: { 'app.navbar.browseAdfHx': { visible: false } } }],
    });
    expect(navIds()).toEqual(
      enabledPackagedIds().filter((id) => id !== 'app.navbar.administration'),
    );
    expect(navIds()).toContain('app.navbar.browse');
  });

  it('adds a navbar slot entry naming the retired ID as an entry of its own', () => {
    // With no packaged descriptor left to patch, a manifest's `{ id, order }` is an addition.
    // The CHANGELOG tells a customer to delete such an entry for exactly this reason, rather
    // than calling it inert as it does an `overrides` key.
    manifest.set({
      extensionLayers: [{ slots: { navbar: [{ id: 'app.navbar.browseAdfHx', order: 5 }] } }],
    });
    const added = TestBed.inject(APP_NAV_ITEMS)().find(
      (item) => item.id === 'app.navbar.browseAdfHx',
    );
    expect(added).toEqual({ id: 'app.navbar.browseAdfHx', order: 5 });
  });
});

/**
 * Recently viewed and Favorites are whole list pages, as the design draws them, so neither opens a
 * side panel beside the page. The others that keep a panel are named here so one cannot lose its
 * panel, or gain one, by accident.
 */
describe('PACKAGED_NAV_ITEMS — which entries open a side panel', () => {
  const drawerOf = (id: string): boolean | undefined =>
    PACKAGED_NAV_ITEMS.find((item) => item.id === id)?.hasDrawer;

  it('opens none for Recently viewed or Favorites, which are the whole list', () => {
    expect(drawerOf('app.navbar.recentlyViewed')).toBe(false);
    expect(drawerOf('app.navbar.favorites')).toBe(false);
  });

  it('still opens one for the Clipboard, Tasks and Expired queue', () => {
    expect(drawerOf('app.navbar.clipboard')).toBe(true);
    expect(drawerOf('app.navbar.tasks')).toBe(true);
    expect(drawerOf('app.navbar.expiredQueue')).toBe(true);
  });
});

/**
 * The rail for an external share recipient (NXSAT-211). They can open none of Browse, Favorites,
 * Collections or Trash, so those four entries are hidden for a `transient/` principal, and nothing
 * else goes with them. Presentation only: the server still refuses those paths.
 */
describe('APP_NAV_ITEMS — external share recipients', () => {
  const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });
  const hiddenFromRecipients = [
    'app.navbar.browse',
    'app.navbar.favorites',
    'app.navbar.collections',
    'app.navbar.trash',
  ];

  beforeEach(() => {
    manifest.set({ extensionLayers: [] });
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
  });

  function navIds(): readonly string[] {
    return TestBed.inject(APP_NAV_ITEMS)().map((item) => item.id);
  }

  it('hides the four entries a recipient cannot use, and nothing else', () => {
    TestBed.inject(ExtensionRuleContextService).username.set('transient/recipient@example.invalid');
    const ids = navIds();
    for (const id of hiddenFromRecipients) expect(ids).not.toContain(id);
    expect(ids).toEqual(
      // Administration is gated on access this user does not have, so it is absent too.
      PACKAGED_NAV_ITEMS.filter(
        (item) =>
          !item.disabled &&
          item.id !== 'app.navbar.administration' &&
          !hiddenFromRecipients.includes(item.id),
      ).map((item) => item.id),
    );
  });

  it('shows the same four entries to a signed-in user who is not external', () => {
    TestBed.inject(ExtensionRuleContextService).username.set('jdoe');
    const ids = navIds();
    for (const id of hiddenFromRecipients) expect(ids).toContain(id);
  });
});
