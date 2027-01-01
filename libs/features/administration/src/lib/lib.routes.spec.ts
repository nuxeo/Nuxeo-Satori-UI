import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ExtensionRuleRegistry } from '@nuxeo/satori-platform/extensions';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  ADMIN_ACCESS_CHECKS,
  CURRENT_USERNAME,
  fullAdministratorGuard,
} from '@nuxeo/satori-platform/nuxeo-client';
import { adminPagesLandingGuard, administrationRoutes } from './lib.routes';
import { AdministrationShellComponent } from './administration-shell/administration-shell.component';
import { AdminAnalyticsPageComponent } from './admin-analytics-page/admin-analytics-page.component';
import { AdminUsersGroupsPageComponent } from './admin-users-groups-page/admin-users-groups-page.component';
import { AdminUserDetailsPageComponent } from './admin-user-details-page/admin-user-details-page.component';
import { AdminGroupDetailsPageComponent } from './admin-group-details-page/admin-group-details-page.component';
import { AdminVocabulariesPageComponent } from './admin-vocabularies-page/admin-vocabularies-page.component';
import { AdminAuditPageComponent } from './admin-audit-page/admin-audit-page.component';
import { AdminCloudServicesPageComponent } from './admin-cloud-services-page/admin-cloud-services-page.component';
import { AdminNxqlSearchPageComponent } from './admin-nxql-search-page/admin-nxql-search-page.component';

describe('administrationRoutes', () => {
  it('should define administration routes array', () => {
    expect(administrationRoutes).toBeDefined();
    expect(Array.isArray(administrationRoutes)).toBe(true);
    expect(administrationRoutes.length).toBe(1);
  });

  it('should use AdministrationShellComponent as parent route', () => {
    const parentRoute = administrationRoutes[0];
    expect(parentRoute.path).toBe('');
    expect(parentRoute.component).toBe(AdministrationShellComponent);
    expect(parentRoute.children).toBeDefined();
  });

  it('should have 9 child routes', () => {
    const parentRoute = administrationRoutes[0];
    expect(parentRoute.children).toBeDefined();
    expect(parentRoute.children?.length).toBe(9);
  });

  it('lands on the first listed page through a guard, so the session is loaded first', () => {
    const landingRoute = administrationRoutes[0].children?.[0];
    expect(landingRoute?.path).toBe('');
    expect(landingRoute?.pathMatch).toBe('full');
    expect(landingRoute?.redirectTo).toBeUndefined();
    expect(landingRoute?.canActivate).toEqual([adminPagesLandingGuard]);
  });

  // Router-level: the parent guard loads the session asynchronously, as `adminGuard` does with
  // `ensureHydrated()`, and nothing syncs the rule context the way the app's effect does. A landing
  // page chosen during route matching would be chosen for nobody.
  describe('landing on /administration after a reload', () => {
    const manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });
    const isAdmin = signal(false);
    const hasAccess = signal(false);
    const username = signal<string | null>(null);
    let signedInAsAdmin = true;
    let signedInAs = 'Administrator';

    const land = async () => {
      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          { provide: AppConfigService, useValue: { manifest } },
          { provide: CURRENT_USERNAME, useValue: () => username() },
          {
            provide: ADMIN_ACCESS_CHECKS,
            useValue: {
              isAdministrator: () => isAdmin(),
              isPowerUser: () => hasAccess() && !isAdmin(),
              hasAdministrationAccess: () => hasAccess(),
            },
          },
          provideRouter([
            { path: 'dashboard', children: [] },
            {
              path: 'administration',
              canActivate: [
                async () => {
                  await new Promise((resolve) => setTimeout(resolve));
                  isAdmin.set(signedInAsAdmin);
                  username.set(signedInAs);
                  hasAccess.set(true);
                  return true;
                },
              ],
              children: administrationRoutes,
            },
          ]),
        ],
      });
      TestBed.inject(ExtensionRuleRegistry).registerRules({
        'app.rules.hasAdministrationAccess': () => hasAccess(),
        'acme.rules.isPilot': (context) => context.user.username === 'pilot',
      });
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/administration');
      return router.url;
    };

    beforeEach(() => {
      TestBed.resetTestingModule();
      isAdmin.set(false);
      hasAccess.set(false);
      username.set(null);
      manifest.set({ extensionLayers: [] });
      signedInAsAdmin = true;
      signedInAs = 'Administrator';
    });

    it('opens the first page the manifest leaves listed, not a hidden one', async () => {
      manifest.set({
        extensionLayers: [{ overrides: { 'app.admin.analytics': { visible: false } } }],
      });
      expect(await land()).toBe('/administration/users-groups');
    });

    it('opens the page a manifest moves to the top', async () => {
      manifest.set({ extensionLayers: [{ overrides: { 'app.admin.audit': { order: 1 } } }] });
      expect(await land()).toBe('/administration/audit');
    });

    it('judges a rule that reads the username for the signed-in user', async () => {
      manifest.set({
        extensionLayers: [
          {
            slots: {
              adminPages: [
                {
                  id: 'acme.admin.pilot',
                  label: 'Pilot',
                  path: '/administration/vocabularies',
                  order: 1,
                  rule: 'acme.rules.isPilot',
                },
              ],
            },
          },
        ],
      });
      signedInAs = 'pilot';
      expect(await land()).toBe('/administration/vocabularies');
    });

    it('opens Analytics for an administrator and Users & Groups for a power user', async () => {
      expect(await land()).toBe('/administration/analytics');
      TestBed.resetTestingModule();
      isAdmin.set(false);
      hasAccess.set(false);
      signedInAsAdmin = false;
      expect(await land()).toBe('/administration/users-groups');
    });
  });

  // The three administrator-only routes below compare `canActivate` to `[fullAdministratorGuard]`
  // by identity, not to "some guard of length 1". A length check stays green when the guard is
  // swapped for any other function, which on a security-sensitive route is the one regression these
  // tests exist to catch.
  it('should configure analytics route with fullAdministratorGuard', () => {
    const parentRoute = administrationRoutes[0];
    const analyticsRoute = parentRoute.children?.find((r) => r.path === 'analytics');
    expect(analyticsRoute).toBeDefined();
    expect(analyticsRoute?.component).toBe(AdminAnalyticsPageComponent);
    expect(analyticsRoute?.canActivate).toEqual([fullAdministratorGuard]);
  });

  it('should configure users-groups route', () => {
    const parentRoute = administrationRoutes[0];
    const usersGroupsRoute = parentRoute.children?.find((r) => r.path === 'users-groups');
    expect(usersGroupsRoute).toBeDefined();
    expect(usersGroupsRoute?.component).toBe(AdminUsersGroupsPageComponent);
    expect(usersGroupsRoute?.canActivate).toBeUndefined();
  });

  it('should configure user details route with userId parameter', () => {
    const parentRoute = administrationRoutes[0];
    const userDetailsRoute = parentRoute.children?.find(
      (r) => r.path === 'users-groups/user/:userId',
    );
    expect(userDetailsRoute).toBeDefined();
    expect(userDetailsRoute?.component).toBe(AdminUserDetailsPageComponent);
    expect(userDetailsRoute?.path).toContain(':userId');
  });

  it('should configure group details route with groupId parameter', () => {
    const parentRoute = administrationRoutes[0];
    const groupDetailsRoute = parentRoute.children?.find(
      (r) => r.path === 'users-groups/group/:groupId',
    );
    expect(groupDetailsRoute).toBeDefined();
    expect(groupDetailsRoute?.component).toBe(AdminGroupDetailsPageComponent);
    expect(groupDetailsRoute?.path).toContain(':groupId');
  });

  it('should configure vocabularies route', () => {
    const parentRoute = administrationRoutes[0];
    const vocabulariesRoute = parentRoute.children?.find((r) => r.path === 'vocabularies');
    expect(vocabulariesRoute).toBeDefined();
    expect(vocabulariesRoute?.component).toBe(AdminVocabulariesPageComponent);
    expect(vocabulariesRoute?.canActivate).toBeUndefined();
  });

  it('should configure audit route', () => {
    const parentRoute = administrationRoutes[0];
    const auditRoute = parentRoute.children?.find((r) => r.path === 'audit');
    expect(auditRoute).toBeDefined();
    expect(auditRoute?.component).toBe(AdminAuditPageComponent);
    expect(auditRoute?.canActivate).toBeUndefined();
  });

  it('should configure cloud-services route with fullAdministratorGuard', () => {
    const parentRoute = administrationRoutes[0];
    const cloudServicesRoute = parentRoute.children?.find((r) => r.path === 'cloud-services');
    expect(cloudServicesRoute).toBeDefined();
    expect(cloudServicesRoute?.component).toBe(AdminCloudServicesPageComponent);
    expect(cloudServicesRoute?.canActivate).toEqual([fullAdministratorGuard]);
  });

  it('should configure nxql-search route with fullAdministratorGuard', () => {
    const parentRoute = administrationRoutes[0];
    const nxqlSearchRoute = parentRoute.children?.find((r) => r.path === 'nxql-search');
    expect(nxqlSearchRoute).toBeDefined();
    expect(nxqlSearchRoute?.component).toBe(AdminNxqlSearchPageComponent);
    expect(nxqlSearchRoute?.canActivate).toEqual([fullAdministratorGuard]);
  });
});

describe('administrationRoutes navigation', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          {
            path: 'admin',
            children: administrationRoutes,
          },
        ]),
      ],
    });

    router = TestBed.inject(Router);
  });

  it('should navigate to users-groups route', async () => {
    await router.navigate(['/admin/users-groups']);
    expect(router.url).toBe('/admin/users-groups');
  });

  it('should navigate to user details with userId parameter', async () => {
    await router.navigate(['/admin/users-groups/user/test-user-123']);
    expect(router.url).toBe('/admin/users-groups/user/test-user-123');
  });

  it('should navigate to group details with groupId parameter', async () => {
    await router.navigate(['/admin/users-groups/group/test-group-456']);
    expect(router.url).toBe('/admin/users-groups/group/test-group-456');
  });

  it('should navigate to vocabularies route', async () => {
    await router.navigate(['/admin/vocabularies']);
    expect(router.url).toBe('/admin/vocabularies');
  });

  it('should navigate to audit route', async () => {
    await router.navigate(['/admin/audit']);
    expect(router.url).toBe('/admin/audit');
  });
});
