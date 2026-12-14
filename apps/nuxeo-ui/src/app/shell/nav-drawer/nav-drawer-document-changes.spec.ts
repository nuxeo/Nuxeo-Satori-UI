/**
 * NXSAT-867 — the full-screen viewer opened from a drawer panel runs the header's actions on the
 * file. Each reports what it changed through `DocumentChanges`, and the panels read from the server
 * that have been read are read again, so a rename or a file moved to the trash shows at once.
 */
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';
import {
  DocumentChanges,
  type NuxeoDocument,
  type NuxeoDocumentList,
} from '@nuxeo/satori-platform/nuxeo-client';
import { Subject } from 'rxjs';

import { testTranslateModule } from '../../i18n/translate-testing';
import type { AppNavItem } from '../../platform-nav-items';
import { NavDrawerComponent } from './nav-drawer.component';

describe('NavDrawer after a document changed elsewhere (NXSAT-867)', () => {
  let fixture: ComponentFixture<NavDrawerComponent>;
  let drawer: NavDrawerComponent;
  let favorites: jasmine.Spy;
  let recentlyViewed: jasmine.Spy;
  let expired: jasmine.Spy;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NavDrawerComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNxsViewerLauncher(),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NavDrawerComponent);
    drawer = fixture.componentInstance;
    favorites = spyOn(drawer, 'loadFavorites');
    recentlyViewed = spyOn(drawer, 'refreshRecentlyViewed');
    expired = spyOn(drawer, 'refreshExpired');
  });

  function show(id: string): void {
    fixture.componentRef.setInput('activeItem', { id } as AppNavItem);
  }

  it('reads Favorites again while it is the panel shown', () => {
    show('app.navbar.favorites');
    favorites.calls.reset();
    TestBed.inject(DocumentChanges).updated('a');
    expect(favorites).toHaveBeenCalledTimes(1);
  });

  it('reads Recently viewed and Expired again once they have been read', () => {
    const changes = TestBed.inject(DocumentChanges);
    changes.removed('a');
    // Never read: nothing to catch up with, and no request for a panel nobody opened.
    expect(recentlyViewed).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
    expect(favorites).not.toHaveBeenCalled();

    drawer['recentlyViewedLoaded'] = true;
    drawer['expiredLoaded'] = true;
    changes.removed('a');
    expect(recentlyViewed).toHaveBeenCalledTimes(1);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('drops an answer a later read of the same panel overtook', () => {
    const first = new Subject<NuxeoDocumentList>();
    const second = new Subject<NuxeoDocumentList>();
    const docs = drawer['docService'];
    spyOn(docs, 'getRecentlyViewed').and.returnValues(first, second);
    spyOn(docs, 'getExpiredDocuments').and.returnValues(new Subject(), new Subject());
    recentlyViewed.and.callThrough();
    expired.and.callThrough();
    drawer['recentlyViewedLoaded'] = true;
    drawer['expiredLoaded'] = true;
    const changes = TestBed.inject(DocumentChanges);
    const list = (title: string) =>
      ({
        entries: [{ uid: 'a', title, type: 'Folder' } as NuxeoDocument],
        totalSize: 1,
      }) as unknown as NuxeoDocumentList;

    changes.updated('a');
    changes.updated('a');
    second.next(list('Second'));
    first.next(list('First'));

    expect(drawer.recentlyViewed().map((doc) => doc.title)).toEqual(['Second']);
    expect(first.observed).toBeFalse();
  });
});
