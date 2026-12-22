import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';

import {
  CollectionDetailComponent,
  type CollectionDetailScreen,
} from '../collection-detail/collection-detail';
import {
  COLLECTION_SCREEN_FROM_CARD,
  CollectionScreenComponent,
  type CollectionScreenBack,
  type CollectionScreenKind,
} from '../collection-screen/collection-screen';
import {
  CollectionsGridComponent,
  type CollectionGridScreenRequest,
} from '../collections-grid/collections-grid';

/*
 * The only place in this library that knows about the router. The three components below it take
 * their settings as inputs and send what happened out as events, so each works on its own and does
 * not know which page uses it; these hosts read the route and turn the events into navigation.
 */

/** The route of the card grid. */
@Component({
  selector: 'lib-collections-grid-route',
  standalone: true,
  imports: [CollectionsGridComponent],
  templateUrl: './collections-grid-route.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionsGridRouteComponent {
  private readonly router = inject(Router);

  protected open(uid: string): void {
    void this.router.navigate(['/collections', uid]);
  }

  protected openScreen(request: CollectionGridScreenRequest): void {
    // `from=card` sends Back to the grid rather than to the collection.
    void this.router.navigate(['/collections', request.uid, request.screen], {
      queryParams: { from: COLLECTION_SCREEN_FROM_CARD },
    });
  }
}

/** The route of one collection. */
@Component({
  selector: 'lib-collection-detail-route',
  standalone: true,
  imports: [CollectionDetailComponent],
  templateUrl: './collection-detail-route.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionDetailRouteComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly uid = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('uid') ?? '')),
    { initialValue: '' },
  );

  protected toCollections(): void {
    void this.router.navigateByUrl('/collections');
  }

  protected openScreen(screen: CollectionDetailScreen): void {
    void this.router.navigateByUrl(`/collections/${this.uid()}/${screen}`);
  }

  protected openLocation(url: string): void {
    void this.router.navigateByUrl(url);
  }
}

/** The route of a collection's Permissions or History screen. */
@Component({
  selector: 'lib-collection-screen-route',
  standalone: true,
  imports: [CollectionScreenComponent],
  templateUrl: './collection-screen-route.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionScreenRouteComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly uid = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('uid') ?? '')),
    { initialValue: '' },
  );
  protected readonly screen = toSignal(
    this.route.data.pipe(map((data) => (data['screen'] as CollectionScreenKind) ?? 'permissions')),
    { initialValue: 'permissions' as CollectionScreenKind },
  );
  protected readonly fromCard = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => params.get('from') === COLLECTION_SCREEN_FROM_CARD),
    ),
    { initialValue: false },
  );

  protected back(back: CollectionScreenBack): void {
    void this.router.navigateByUrl(back.toGrid ? '/collections' : `/collections/${back.uid}`);
  }
}
