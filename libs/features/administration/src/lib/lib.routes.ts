import { inject } from '@angular/core';
import { CanActivateFn, Route, Router } from '@angular/router';
import { APP_ADMIN_PAGES, ExtensionRuleContextService } from '@nuxeo/satori-platform/extensions';
import {
  ADMIN_ACCESS_CHECKS,
  CURRENT_USERNAME,
  fullAdministratorGuard,
} from '@nuxeo/satori-platform/nuxeo-client';
import { AdministrationShellComponent } from './administration-shell/administration-shell.component';
import { AdminAnalyticsPageComponent } from './admin-analytics-page/admin-analytics-page.component';
import { AdminUsersGroupsPageComponent } from './admin-users-groups-page/admin-users-groups-page.component';
import { AdminUserDetailsPageComponent } from './admin-user-details-page/admin-user-details-page.component';
import { AdminGroupDetailsPageComponent } from './admin-group-details-page/admin-group-details-page.component';
import { AdminVocabulariesPageComponent } from './admin-vocabularies-page/admin-vocabularies-page.component';
import { AdminAuditPageComponent } from './admin-audit-page/admin-audit-page.component';
import { AdminCloudServicesPageComponent } from './admin-cloud-services-page/admin-cloud-services-page.component';
import { AdminNxqlSearchPageComponent } from './admin-nxql-search-page/admin-nxql-search-page.component';

/**
 * Sends `/administration` to the first page this user may see, in the `adminPages` order, so a
 * reload, a bookmark or a typed `/administration` lands where the nav entry does. A manifest that
 * hides or reorders pages moves both. The page's own guard still decides whether it opens.
 *
 * A guard, not a `redirectTo` function: redirects run while the router matches routes, before the
 * parent `adminGuard` has loaded the session, so on the first navigation after a reload the list
 * would be read for nobody. Child guards run after the parent's. The rule context follows the
 * session through an effect that may not have run yet either, so its user half (name and
 * administrator) is brought up to date here from the sources that effect reads.
 */
export const adminPagesLandingGuard: CanActivateFn = () => {
  const access = inject(ADMIN_ACCESS_CHECKS);
  const ruleContext = inject(ExtensionRuleContextService);
  ruleContext.username.set(inject(CURRENT_USERNAME)());
  ruleContext.isAdministrator.set(access.isAdministrator());
  const first = inject(APP_ADMIN_PAGES)()[0];
  return inject(Router).parseUrl(first?.path ?? '/administration/analytics');
};

export const administrationRoutes: Route[] = [
  {
    path: '',
    component: AdministrationShellComponent,
    children: [
      // `children: []` gives the guard a route to run on; it always redirects.
      { path: '', pathMatch: 'full', canActivate: [adminPagesLandingGuard], children: [] },
      {
        path: 'analytics',
        component: AdminAnalyticsPageComponent,
        canActivate: [fullAdministratorGuard],
      },
      { path: 'users-groups', component: AdminUsersGroupsPageComponent },
      { path: 'users-groups/user/:userId', component: AdminUserDetailsPageComponent },
      { path: 'users-groups/group/:groupId', component: AdminGroupDetailsPageComponent },
      { path: 'vocabularies', component: AdminVocabulariesPageComponent },
      { path: 'audit', component: AdminAuditPageComponent },
      {
        path: 'cloud-services',
        component: AdminCloudServicesPageComponent,
        canActivate: [fullAdministratorGuard],
      },
      {
        path: 'nxql-search',
        component: AdminNxqlSearchPageComponent,
        canActivate: [fullAdministratorGuard],
      },
    ],
  },
];
