import { InjectionToken, computed, inject, type Signal } from '@angular/core';

import { AppExtensionsService } from './app-extensions.service';
import { ExtensionRuleContextService } from './extension-rule-context.service';
import { ExtensionSlotRegistry } from './extension-slot-registry.service';
import type { ExtensionRule } from './extension-rules';
import { EXTENSION_SLOTS, type ExtensionElement } from './extension-slots';

/**
 * One page of Administration: an entry in the admin column and in the "Administration page"
 * select, and the description the page header shows as its subtitle.
 *
 * The admin column, the select and the header all read the resolved `adminPages` slot, so a page
 * is added, hidden, reordered or relabelled in one place, and a manifest can do the same through
 * `extensions.overrides[id]` with no code. **Hiding a page here is not a security control**: the
 * page's route keeps its own guard, and the server checks every call.
 */
export interface AdminPageDescriptor extends ExtensionElement {
  /** The page's name, as a literal. The fallback when `labelKey` does not resolve. Same contract as `NavItemDescriptor.label`. */
  readonly label: string;
  /** Translation key for the page's name, preferred over `label` when it resolves. */
  readonly labelKey?: string;
  /** Translation key for the page's one-line description, shown as the header subtitle. */
  readonly descriptionKey?: string;
  /** Router path of the page, e.g. `/administration/analytics`. Must start with `/administration/`. */
  readonly path: string;
  /** Registered rule id gating who sees the page in the column and the select. */
  readonly rule?: ExtensionRule;
}

/** The path every admin page lives under. */
export const ADMIN_PAGES_ROOT = '/administration';

/**
 * The six pages Administration ships with, in the design guide's order (Layout, "Administration").
 *
 * Analytics, Cloud Services and NXQL Search are for full administrators. Users & Groups,
 * Vocabularies and Audit are also open to power users. The rules mirror the route guards in
 * `libs/features/administration/src/lib/lib.routes.ts`; they decide what is listed, the guards
 * decide what opens.
 *
 * `order` is spaced by ten so a customer can insert a page between two packaged ones.
 */
export const PACKAGED_ADMIN_PAGES: readonly AdminPageDescriptor[] = [
  {
    id: 'app.admin.analytics',
    labelKey: 'drawer.administration-analytics',
    label: 'Analytics',
    descriptionKey: 'admin.pages.analytics.description',
    path: '/administration/analytics',
    order: 10,
    rule: 'app.rules.isAdministrator',
  },
  {
    id: 'app.admin.usersGroups',
    labelKey: 'drawer.administration-users-groups',
    label: 'Users & Groups',
    descriptionKey: 'admin.pages.users-groups.description',
    path: '/administration/users-groups',
    order: 20,
    rule: 'app.rules.hasAdministrationAccess',
  },
  {
    id: 'app.admin.vocabularies',
    labelKey: 'drawer.administration-vocabularies',
    label: 'Vocabularies',
    descriptionKey: 'admin.pages.vocabularies.description',
    path: '/administration/vocabularies',
    order: 30,
    rule: 'app.rules.hasAdministrationAccess',
  },
  {
    id: 'app.admin.audit',
    labelKey: 'drawer.administration-audit',
    label: 'Audit',
    descriptionKey: 'admin.pages.audit.description',
    path: '/administration/audit',
    order: 40,
    rule: 'app.rules.hasAdministrationAccess',
  },
  {
    id: 'app.admin.cloudServices',
    labelKey: 'drawer.administration-cloud-services',
    label: 'Cloud Services',
    descriptionKey: 'admin.pages.cloud-services.description',
    path: '/administration/cloud-services',
    order: 50,
    rule: 'app.rules.isAdministrator',
  },
  {
    id: 'app.admin.nxqlSearch',
    labelKey: 'drawer.administration-nxql-search',
    label: 'NXQL Search',
    descriptionKey: 'admin.pages.nxql-search.description',
    path: '/administration/nxql-search',
    order: 60,
    rule: 'app.rules.isAdministrator',
  },
];

/**
 * Whether `path` can be an admin page: one or more plain segments under `/administration/`, each
 * made of ASCII letters, digits and `- . _ ~` (the characters the router writes back unchanged).
 *
 * The landing guard navigates to the first page and the shell compares paths to the URL, so a path
 * the router would read differently from the string is refused rather than listed:
 * `/administration` itself, `/administration/` and `/administration//` (all the root, so the landing
 * would redirect to itself or to "not found"), a query or fragment (never equal to the current
 * path, so never highlighted), matrix parameters and parentheses (`;a=1`, `x(y)`: router syntax),
 * characters the router re-encodes (a space, `é`, `+`), `%` escapes (`%zz` cannot be parsed) and `.`
 * or `..` segments. Anything that is not a string is refused too: a manifest entry is unchecked JSON.
 */
export function isAdminPagePath(path: unknown): path is string {
  return typeof path === 'string' && ADMIN_PAGE_PATH.test(path);
}

const ADMIN_PAGE_PATH = new RegExp(
  `^${ADMIN_PAGES_ROOT}(?:/(?!\\.{1,2}(?:/|$))[A-Za-z0-9._~-]+)+$`,
);

/**
 * Whether `url` is inside Administration.
 *
 * Matches `/administration` itself and anything under it, and nothing that merely starts with the
 * same letters (`/administrationx`). Query strings and fragments are ignored.
 */
export function isAdministrationUrl(url: string): boolean {
  const path = url.split(/[?#]/, 1)[0];
  return path === ADMIN_PAGES_ROOT || path.startsWith(`${ADMIN_PAGES_ROOT}/`);
}

/**
 * The page that owns `url`: the entry whose path is `url`, or the longest path `url` is under, so
 * `/administration/users-groups/user/jdoe` belongs to Users & Groups. `null` when none does.
 */
export function adminPageForUrl(
  pages: readonly AdminPageDescriptor[],
  url: string,
): AdminPageDescriptor | null {
  const path = url.split(/[?#]/, 1)[0];
  let best: AdminPageDescriptor | null = null;
  for (const page of pages) {
    if (path === page.path || path.startsWith(`${page.path}/`)) {
      if (!best || page.path.length > best.path.length) best = page;
    }
  }
  return best;
}

/**
 * The admin pages to show: packaged pages merged with the manifest's, with overrides applied,
 * rules evaluated against the signed-in user and order honoured. A signal, because the manifest
 * arrives after start-up and the rules change at sign-in (same reasons as `APP_NAV_ITEMS`).
 */
export const APP_ADMIN_PAGES = new InjectionToken<Signal<readonly AdminPageDescriptor[]>>(
  'APP_ADMIN_PAGES',
  {
    providedIn: 'root',
    factory: () => {
      const extensions = inject(AppExtensionsService);
      const ruleContext = inject(ExtensionRuleContextService);
      // Defaults, not `register`: this runs on first read, after the `provideSatoriExtensions`
      // layers, so a customer's replacement of a packaged page id must survive it.
      inject(ExtensionSlotRegistry).registerDefaults(
        EXTENSION_SLOTS.adminPages,
        PACKAGED_ADMIN_PAGES,
      );
      return computed(() =>
        extensions
          .resolve<AdminPageDescriptor>(EXTENSION_SLOTS.adminPages, ruleContext.context())
          // A manifest entry is unchecked JSON: one without a string `path` is dropped rather than
          // allowed to throw here, because the shell reads this list on every route.
          .filter((page) => isAdminPagePath(page.path)),
      );
    },
  },
);

/**
 * Every admin page this user may see, packaged, a customer layer's replacement or added by the
 * manifest, with the manifest's patches and relabels applied, including the ones the manifest
 * hides. Rule-denied and disabled pages are left out, as they are from {@link APP_ADMIN_PAGES}, so
 * the header never names a page this user is not allowed, whether or not a route serves it. The header reads it to
 * name a page whose entry is hidden but whose route still opens; the column and the select read
 * {@link APP_ADMIN_PAGES} only.
 *
 * It follows the manifest through the overrides signal; it follows {@link APP_ADMIN_PAGES} so the
 * packaged pages are registered (see `registerDefaults`) before it first reads the slot.
 */
export const APP_REGISTERED_ADMIN_PAGES = new InjectionToken<
  Signal<readonly AdminPageDescriptor[]>
>('APP_REGISTERED_ADMIN_PAGES', {
  providedIn: 'root',
  factory: () => {
    const listed = inject(APP_ADMIN_PAGES);
    const extensions = inject(AppExtensionsService);
    const ruleContext = inject(ExtensionRuleContextService);
    return computed(() => {
      listed();
      return extensions
        .resolveIncludingHidden<AdminPageDescriptor>(
          EXTENSION_SLOTS.adminPages,
          ruleContext.context(),
        )
        .filter((page) => isAdminPagePath(page.path));
    });
  },
});
