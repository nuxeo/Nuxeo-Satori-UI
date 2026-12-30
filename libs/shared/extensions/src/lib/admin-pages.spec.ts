import { TestBed } from '@angular/core/testing';
import { DefaultUrlSerializer } from '@angular/router';
import { signal } from '@angular/core';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';

import {
  APP_ADMIN_PAGES,
  APP_REGISTERED_ADMIN_PAGES,
  type AdminPageDescriptor,
  PACKAGED_ADMIN_PAGES,
  adminPageForUrl,
  isAdminPagePath,
  isAdministrationUrl,
} from './admin-pages';
import { AppExtensionsService } from './app-extensions.service';
import { ExtensionRuleContextService } from './extension-rule-context.service';
import { ExtensionRuleRegistry } from './extension-rules';
import { EXTENSION_SLOTS } from './extension-slots';
import { provideSatoriExtensions } from './provide-satori-extensions';

/** A customer layer's descriptor, typed as one, since `slots` takes the base element type. */
const page = (descriptor: AdminPageDescriptor): AdminPageDescriptor => descriptor;

describe('APP_ADMIN_PAGES', () => {
  const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });
  const hasAccess = signal(false);

  const setAdmin = (value: boolean) =>
    TestBed.inject(ExtensionRuleContextService).isAdministrator.set(value);
  const ids = () => TestBed.inject(APP_ADMIN_PAGES)().map((page) => page.id);

  beforeEach(() => {
    manifest.set({ extensionLayers: [] });
    hasAccess.set(false);
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
    // `app.rules.isAdministrator` is packaged and reads the rule context; the other rule is
    // registered by the app shell, so the test registers it the same way.
    TestBed.inject(ExtensionRuleRegistry).registerRules({
      'app.rules.hasAdministrationAccess': () => hasAccess(),
    });
  });

  it('lists all six pages, in order, for a full administrator', () => {
    setAdmin(true);
    hasAccess.set(true);
    expect(ids()).toEqual([
      'app.admin.analytics',
      'app.admin.usersGroups',
      'app.admin.vocabularies',
      'app.admin.audit',
      'app.admin.cloudServices',
      'app.admin.nxqlSearch',
    ]);
  });

  it('lists only the three power-user pages for a power user', () => {
    hasAccess.set(true);
    expect(ids()).toEqual(['app.admin.usersGroups', 'app.admin.vocabularies', 'app.admin.audit']);
  });

  it('lists nothing for a user with no administration access', () => {
    expect(ids()).toEqual([]);
  });

  it('fails closed when the access rules are not registered', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
    // The registry seeds these ids as security-relevant, so missing means deny.
    expect(TestBed.inject(ExtensionRuleRegistry).has('app.rules.hasAdministrationAccess')).toBe(
      false,
    );
    expect(ids()).not.toContain('app.admin.usersGroups');
  });

  it('follows the sign-in state, because the result is a signal', () => {
    const pages = TestBed.inject(APP_ADMIN_PAGES);
    expect(pages()).toHaveLength(0);
    hasAccess.set(true);
    expect(pages()).toHaveLength(3);
    setAdmin(true);
    expect(pages()).toHaveLength(6);
  });

  it('lets a manifest hide, reorder and relabel a page by id', () => {
    setAdmin(true);
    hasAccess.set(true);
    manifest.set({
      extensionLayers: [
        {
          overrides: {
            'app.admin.cloudServices': { visible: false },
            'app.admin.audit': { order: 1, label: 'Activity log' },
          },
        },
      ],
    });
    const pages = TestBed.inject(APP_ADMIN_PAGES)();
    expect(pages.map((page) => page.id)).not.toContain('app.admin.cloudServices');
    expect(pages[0]).toEqual(
      expect.objectContaining({ id: 'app.admin.audit', label: 'Activity log' }),
    );
  });

  // A customer layer runs in an environment initializer, before anything reads the page list, and
  // the packaged pages are registered on that first read. They must not replace the customer's.
  it("keeps a customer layer's replacement of a packaged page", () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AppConfigService, useValue: { manifest } },
        provideSatoriExtensions({
          slots: {
            adminPages: [
              page({
                id: 'app.admin.audit',
                label: 'Activity log',
                path: '/administration/activity',
                order: 40,
                rule: 'app.rules.hasAdministrationAccess',
              }),
            ],
          },
        }),
      ],
    });
    TestBed.inject(ExtensionRuleRegistry).registerRules({
      'app.rules.hasAdministrationAccess': () => hasAccess(),
    });
    hasAccess.set(true);
    const audit = TestBed.inject(APP_ADMIN_PAGES)().find((page) => page.id === 'app.admin.audit');
    expect(audit).toEqual(
      expect.objectContaining({ label: 'Activity log', path: '/administration/activity' }),
    );
    // The other packaged pages are still there.
    expect(ids()).toEqual(['app.admin.usersGroups', 'app.admin.vocabularies', 'app.admin.audit']);
  });

  // The header names a page whose entry the manifest hides but whose route still opens, from the
  // registered pages. A customer's replacement must be the one it finds there.
  it("lists a customer layer's replacement among the registered pages, even when hidden", () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AppConfigService, useValue: { manifest } },
        provideSatoriExtensions({
          slots: {
            adminPages: [
              page({ id: 'app.admin.audit', label: 'Activity log', path: '/administration/audit' }),
            ],
          },
        }),
      ],
    });
    manifest.set({
      extensionLayers: [{ overrides: { 'app.admin.audit': { visible: false } } }],
    });
    expect(ids()).not.toContain('app.admin.audit');
    TestBed.inject(ExtensionRuleRegistry).registerRules({
      'app.rules.hasAdministrationAccess': () => hasAccess(),
    });
    setAdmin(true);
    hasAccess.set(true);
    const registered = TestBed.inject(APP_REGISTERED_ADMIN_PAGES)();
    expect(registered).toHaveLength(6);
    expect(adminPageForUrl(registered, '/administration/audit')?.label).toBe('Activity log');
  });

  // The header must never name a page this user is not allowed, even on a URL no route serves.
  it('leaves rule-denied pages out of the registered pages, hidden or not', () => {
    manifest.set({
      extensionLayers: [
        {
          slots: {
            adminPages: [
              {
                id: 'acme.admin.retention',
                label: 'Retention',
                path: '/administration/retention',
                rule: 'app.rules.hasAdministrationAccess',
              },
            ],
          },
          overrides: { 'acme.admin.retention': { visible: false } },
        },
      ],
    });
    const registered = TestBed.inject(APP_REGISTERED_ADMIN_PAGES);
    expect(adminPageForUrl(registered(), '/administration/retention')).toBeNull();
    expect(adminPageForUrl(registered(), '/administration/analytics')).toBeNull();
    hasAccess.set(true);
    expect(adminPageForUrl(registered(), '/administration/retention')?.label).toBe('Retention');
  });

  it('keeps a hidden manifest-only page, and a relabel of a hidden page, among the registered pages', () => {
    hasAccess.set(true);
    manifest.set({
      extensionLayers: [
        {
          slots: {
            adminPages: [
              { id: 'acme.admin.retention', label: 'Retention', path: '/administration/retention' },
            ],
          },
          overrides: {
            'acme.admin.retention': { visible: false },
            'app.admin.audit': { visible: false, label: 'Activity log' },
          },
        },
      ],
    });
    expect(ids()).not.toContain('acme.admin.retention');
    expect(ids()).not.toContain('app.admin.audit');
    const registered = TestBed.inject(APP_REGISTERED_ADMIN_PAGES)();
    expect(adminPageForUrl(registered, '/administration/retention')?.label).toBe('Retention');
    expect(adminPageForUrl(registered, '/administration/audit')?.label).toBe('Activity log');
  });

  it('adds a customer page contributed through the manifest', () => {
    hasAccess.set(true);
    manifest.set({
      extensionLayers: [
        {
          slots: {
            adminPages: [
              {
                id: 'acme.admin.retention',
                label: 'Retention',
                path: '/administration/retention',
                order: 45,
                rule: 'app.rules.hasAdministrationAccess',
              },
            ],
          },
        },
      ],
    });
    expect(ids()).toEqual([
      'app.admin.usersGroups',
      'app.admin.vocabularies',
      'app.admin.audit',
      'acme.admin.retention',
    ]);
  });

  it('drops a contributed page whose path is outside Administration', () => {
    TestBed.inject(AppExtensionsService).register(EXTENSION_SLOTS.adminPages, [
      { id: 'acme.admin.elsewhere', label: 'Elsewhere', path: '/browse' },
      { id: 'acme.admin.root', label: 'Root', path: '/administration' },
      // The root with a query or fragment is still the root, not a page of its own.
      { id: 'acme.admin.rootQuery', label: 'Root query', path: '/administration?tab=1' },
      { id: 'acme.admin.rootFragment', label: 'Root fragment', path: '/administration#top' },
      // Paths the router reads as the root, cannot parse, or that never equal the current URL.
      { id: 'acme.admin.rootSlash', label: 'Root slash', path: '/administration/' },
      { id: 'acme.admin.rootSlashQuery', label: 'Root slash query', path: '/administration/?x' },
      { id: 'acme.admin.rootDoubleSlash', label: 'Root double slash', path: '/administration//' },
      { id: 'acme.admin.emptySegment', label: 'Empty segment', path: '/administration/a//b' },
      { id: 'acme.admin.matrix', label: 'Matrix', path: '/administration/;a=1' },
      { id: 'acme.admin.matrixPage', label: 'Matrix page', path: '/administration/audit;a=1' },
      { id: 'acme.admin.pageQuery', label: 'Page query', path: '/administration/audit?tab=1' },
      { id: 'acme.admin.dotDot', label: 'Dot dot', path: '/administration/..' },
      { id: 'acme.admin.dot', label: 'Dot', path: '/administration/./audit' },
      { id: 'acme.admin.aux', label: 'Aux', path: '/administration/x(y)' },
      { id: 'acme.admin.auxOutlet', label: 'Aux outlet', path: '/administration/(aux:x)' },
      { id: 'acme.admin.space', label: 'Space', path: '/administration/a b' },
      { id: 'acme.admin.accent', label: 'Accent', path: '/administration/\u00e9' },
      { id: 'acme.admin.plus', label: 'Plus', path: '/administration/a+b' },
      { id: 'acme.admin.percent', label: 'Percent', path: '/administration/%zz' },
      { id: 'acme.admin.escaped', label: 'Escaped', path: '/administration/a%20b' },
      { id: 'acme.admin.lookalike', label: 'Lookalike', path: '/administrationx' },
    ]);
    expect(ids()).toEqual([]);
  });

  // The shell compares a page's path to the router's URL as strings, and the landing guard navigates
  // to it, so every path the check accepts must come back from the router exactly as written.
  it('accepts only characters the router writes back unchanged', () => {
    const serializer = new DefaultUrlSerializer();
    const rewritten: string[] = [];
    let accepted = 0;
    for (let code = 32; code < 127; code++) {
      const path = `/administration/a${String.fromCharCode(code)}b`;
      if (!isAdminPagePath(path)) continue;
      accepted++;
      let out: string;
      try {
        out = serializer.serialize(serializer.parse(path));
      } catch {
        out = 'unparseable';
      }
      if (out !== path) rewritten.push(`${path} -> ${out}`);
    }
    expect(rewritten).toEqual([]);
    expect(accepted).toBe(67); // letters, digits, - . _ ~, and / for a nested path
  });

  it('keeps a plain nested path under Administration', () => {
    TestBed.inject(AppExtensionsService).register(EXTENSION_SLOTS.adminPages, [
      { id: 'acme.admin.nested', label: 'Nested', path: '/administration/acme/retention-1.2' },
    ]);
    expect(ids()).toEqual(['acme.admin.nested']);
  });

  it('drops a manifest entry whose path is missing or not a string, without throwing', () => {
    hasAccess.set(true);
    manifest.set({
      extensionLayers: [
        {
          slots: {
            adminPages: [
              { id: 'acme.admin.noPath', label: 'No path' },
              { id: 'acme.admin.numberPath', label: 'Number path', path: 42 },
            ],
          },
        },
      ],
    });
    expect(() => ids()).not.toThrow();
    expect(ids()).toEqual(['app.admin.usersGroups', 'app.admin.vocabularies', 'app.admin.audit']);
  });

  it('every packaged page lives under /administration and carries a rule', () => {
    for (const page of PACKAGED_ADMIN_PAGES) {
      expect(page.path.startsWith('/administration/')).toBe(true);
      expect(page.rule).toBeDefined();
      expect(page.labelKey).toMatch(/^drawer\.administration-/);
      expect(page.descriptionKey).toMatch(/^admin\.pages\..+\.description$/);
    }
  });
});

describe('isAdministrationUrl', () => {
  it.each([
    ['/administration', true],
    ['/administration/analytics', true],
    ['/administration/users-groups/user/jdoe?tab=groups', true],
    ['/administration#x', true],
    ['/administrationx', false],
    ['/settings', false],
    ['/', false],
  ])('%s → %s', (url, expected) => {
    expect(isAdministrationUrl(url)).toBe(expected);
  });
});

describe('adminPageForUrl', () => {
  const pages = PACKAGED_ADMIN_PAGES;

  it('matches the page itself', () => {
    expect(adminPageForUrl(pages, '/administration/audit')?.id).toBe('app.admin.audit');
  });

  it('keeps Users & Groups current on a user or group detail page', () => {
    expect(adminPageForUrl(pages, '/administration/users-groups/user/jdoe')?.id).toBe(
      'app.admin.usersGroups',
    );
    expect(adminPageForUrl(pages, '/administration/users-groups/group/members?x=1')?.id).toBe(
      'app.admin.usersGroups',
    );
  });

  it('prefers the longest matching path', () => {
    const nested = [
      ...pages,
      { id: 'acme.admin.auditExport', label: 'Export', path: '/administration/audit/export' },
    ];
    expect(adminPageForUrl(nested, '/administration/audit/export/1')?.id).toBe(
      'acme.admin.auditExport',
    );
  });

  it('returns null for the landing path and for look-alike prefixes', () => {
    expect(adminPageForUrl(pages, '/administration')).toBeNull();
    expect(adminPageForUrl(pages, '/administration/auditx')).toBeNull();
  });
});
