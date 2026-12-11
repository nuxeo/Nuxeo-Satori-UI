import { Route } from '@angular/router';
import { CollectionDetailComponent } from './collection-detail/collection-detail';
import { CollectionScreenComponent } from './collection-screen/collection-screen';
import { CollectionsGridComponent } from './collections-grid/collections-grid';

export const collectionsRoutes: Route[] = [
  { path: '', pathMatch: 'full', component: CollectionsGridComponent },
  { path: ':uid', component: CollectionDetailComponent },
  // Full screens of one collection, not dialogs; `from=card` (from a card's menu) sends Back to the grid.
  {
    path: ':uid/permissions',
    component: CollectionScreenComponent,
    data: { screen: 'permissions' },
  },
  { path: ':uid/history', component: CollectionScreenComponent, data: { screen: 'history' } },
];
