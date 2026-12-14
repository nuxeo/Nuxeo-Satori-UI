import type { Route } from '@angular/router';

import { ClipboardComponent } from './clipboard/clipboard.component';
import { FavoritesComponent } from './favorites/favorites.component';
import { RecentlyViewedComponent } from './recently-viewed/recently-viewed.component';

export const recentlyViewedRoutes: Route[] = [{ path: '', component: RecentlyViewedComponent }];
export const favoritesRoutes: Route[] = [{ path: '', component: FavoritesComponent }];
export const clipboardRoutes: Route[] = [{ path: '', component: ClipboardComponent }];
