import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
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

/** Stands in for a page: the host's job is the wiring, which the pages' own specs do not cover. */
@Component({ selector: 'lib-collections-grid', standalone: true, template: '' })
class GridStub {}
@Component({ selector: 'lib-collection-detail', standalone: true, template: '' })
class DetailStub {}
@Component({ selector: 'lib-collection-screen', standalone: true, template: '' })
class ScreenStub {}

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

  it('opens a collection, and a card’s screen with Back returning to the grid', () => {
    TestBed.overrideComponent(CollectionsGridRouteComponent, {
      remove: { imports: [CollectionsGridComponent] },
      add: { imports: [GridStub] },
    });
    const host = TestBed.createComponent(CollectionsGridRouteComponent)
      .componentInstance as never as {
      open(uid: string): void;
      openScreen(request: { uid: string; screen: string }): void;
    };

    host.open('c-1');
    expect(navigate).toHaveBeenCalledWith(['/collections', 'c-1']);

    host.openScreen({ uid: 'c-1', screen: 'permissions' });
    expect(navigate).toHaveBeenCalledWith(['/collections', 'c-1', 'permissions'], {
      queryParams: { from: 'card' },
    });
  });

  it('gives the collection page the id in the address, and turns its events into navigation', () => {
    TestBed.overrideComponent(CollectionDetailRouteComponent, {
      remove: { imports: [CollectionDetailComponent] },
      add: { imports: [DetailStub] },
    });
    const host = TestBed.createComponent(CollectionDetailRouteComponent)
      .componentInstance as never as {
      uid(): string;
      toCollections(): void;
      openScreen(screen: string): void;
      openLocation(url: string): void;
    };

    expect(host.uid()).toBe('c-1');
    host.toCollections();
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections');
    host.openScreen('history');
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections/c-1/history');
    host.openLocation('/browse/default-domain/workspaces/Marketing');
    expect(navigateByUrl).toHaveBeenLastCalledWith('/browse/default-domain/workspaces/Marketing');

    params.next(convertToParamMap({ uid: 'c-2' }));
    expect(host.uid()).toBe('c-2');
  });

  it('gives the screen its id, kind and origin, and sends Back to the grid or the collection', () => {
    TestBed.overrideComponent(CollectionScreenRouteComponent, {
      remove: { imports: [CollectionScreenComponent] },
      add: { imports: [ScreenStub] },
    });
    query.next(convertToParamMap({ from: 'card' }));
    const host = TestBed.createComponent(CollectionScreenRouteComponent)
      .componentInstance as never as {
      uid(): string;
      screen(): string;
      fromCard(): boolean;
      back(back: { toGrid: boolean; uid: string }): void;
    };

    expect([host.uid(), host.screen(), host.fromCard()]).toEqual(['c-1', 'history', true]);
    host.back({ toGrid: true, uid: 'c-1' });
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections');
    host.back({ toGrid: false, uid: 'c-1' });
    expect(navigateByUrl).toHaveBeenLastCalledWith('/collections/c-1');
  });
});
