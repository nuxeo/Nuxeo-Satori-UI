import { Route } from '@angular/router';
import {
  CollectionDetailRouteComponent,
  CollectionScreenRouteComponent,
  CollectionsGridRouteComponent,
} from './route-hosts/collections-route-hosts';

export const collectionsRoutes: Route[] = [
  { path: '', pathMatch: 'full', component: CollectionsGridRouteComponent },
  { path: ':uid', component: CollectionDetailRouteComponent },
  // Full screens of one collection, not dialogs; `from=card` (from a card's menu) sends Back to the grid.
  {
    path: ':uid/permissions',
    component: CollectionScreenRouteComponent,
    data: { screen: 'permissions' },
  },
  { path: ':uid/history', component: CollectionScreenRouteComponent, data: { screen: 'history' } },
];
