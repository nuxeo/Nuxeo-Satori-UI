import { Component, input, output, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CollectionDetailComponent } from '../collection-detail/collection-detail';
import { CollectionScreenComponent } from '../collection-screen/collection-screen';
import { CollectionsGridComponent } from '../collections-grid/collections-grid';
import {
  CollectionDetailRouteComponent,
  CollectionScreenRouteComponent,
  CollectionsGridRouteComponent,
} from './collections-route-hosts';

/*
 * Stand in for the pages with the same inputs and outputs, so the host's TEMPLATE is what runs:
 * dropping a binding from a host template makes these fail, which calling the host's methods
 * directly would not.
 */
@Component({ selector: 'lib-collections-grid', standalone: true, template: '' })
class GridStub {
  readonly collectionOpened = output<string>();
  readonly screenRequested = output<{ uid: string; screen: string }>();
}
@Component({ selector: 'lib-collection-detail', standalone: true, template: '' })
class DetailStub {
  readonly collectionId = input<string>('');
  readonly backToCollections = output<void>();
  readonly screenRequested = output<string>();
  readonly locationRequested = output<string>();
  readonly deleted = output<void>();
}
@Component({ selector: 'lib-collection-screen', standalone: true, template: '' })
class ScreenStub {
  readonly collectionId = input<string>('');
  readonly screen = input<string>('permissions');
  readonly fromCard = input<boolean>(false);
  readonly back = output<{ toGrid: boolean; uid: string }>();
}

describe('collections route hosts — the only place that reads the route', () => {
  let navigate: ReturnType<typeof vi.fn>;
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    navigate = vi.fn().mockResolvedValue(true);
    navigateByUrl = vi.fn().mockResolvedValue(true);
    params = new BehaviorSubject(convertToParamMap({ uid: 'c-1' }));
    query = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: { navigate, navigateByUrl } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: params, queryParamMap: query, data: of({ screen: 'history' }) },
        },
      ],
    });
  });

  it('opens a collection, and a card’s screen with Back returning to the grid', async () => {
    TestBed.overrideComponent(CollectionsGridRouteComponent, {
      remove: { imports: [CollectionsGridComponent] },
      add: { imports: [GridStub] },
    });
    const fixture = TestBed.createComponent(CollectionsGridRouteComponent);
    await fixture.whenStable();
    const grid = fixture.debugElement.query(By.directive(GridStub)).componentInstance as GridStub;

    grid.collectionOpened.emit('c-1');
    expect(navigate).toHaveBeenCalledWith(['/collections', 'c-1']);

    grid.screenRequested.emit({ uid: 'c-1', screen: 'permissions' });
    expect(navigate).toHaveBeenCalledWith(['/collections', 'c-1', 'permissions'], {
      queryParams: { from: 'card' },
    });
  });

  it('gives the collection page the id in the address, and turns its events into navigation', async () => {
    TestBed.overrideComponent(CollectionDetailRouteComponent, {
      remove: { imports: [CollectionDetailComponent] },
      add: { imports: [DetailStub] },
    });
    const fixture = TestBed.createComponent(CollectionDetailRouteComponent);
    await fixture.whenStable();
    const detail = fixture.debugElement.query(By.directive(DetailStub))
      .componentInstance as DetailStub;

    expect(detail.collectionId()).toBe('c-1');

    detail.backToCollections.emit();
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections');
    detail.screenRequested.emit('history');
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections/c-1/history');
    detail.locationRequested.emit('/browse/default-domain/workspaces/Marketing');
    expect(navigateByUrl).toHaveBeenLastCalledWith('/browse/default-domain/workspaces/Marketing');
    // Deleting the collection returns to the grid, like Back.
    navigateByUrl.mockClear();
    detail.deleted.emit();
    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/collections');

    params.next(convertToParamMap({ uid: 'c-2' }));
    await fixture.whenStable();
    expect(detail.collectionId()).toBe('c-2');
  });

  it('gives the screen its id, kind and origin, and sends Back to the grid or the collection', async () => {
    TestBed.overrideComponent(CollectionScreenRouteComponent, {
      remove: { imports: [CollectionScreenComponent] },
      add: { imports: [ScreenStub] },
    });
    query.next(convertToParamMap({ from: 'card' }));
    const fixture = TestBed.createComponent(CollectionScreenRouteComponent);
    await fixture.whenStable();
    const screen = fixture.debugElement.query(By.directive(ScreenStub))
      .componentInstance as ScreenStub;

    expect([screen.collectionId(), screen.screen(), screen.fromCard()]).toEqual([
      'c-1',
      'history',
      true,
    ]);
    screen.back.emit({ toGrid: true, uid: 'c-1' });
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections');
    screen.back.emit({ toGrid: false, uid: 'c-1' });
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections/c-1');
  });
});
