import { Route } from '@angular/router';
import { CollectionDetailComponent } from './collection-detail/collection-detail';
import { CollectionsGridComponent } from './collections-grid/collections-grid';

export const collectionsRoutes: Route[] = [
  { path: '', pathMatch: 'full', component: CollectionsGridComponent },
  { path: ':uid', component: CollectionDetailComponent },
];
