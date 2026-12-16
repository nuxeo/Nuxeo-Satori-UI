/**
 * NXSAT-867 — a file chosen in the nav drawer (Recently viewed, Favorites, Clipboard, Expired)
 * opens in the full-screen viewer, among that list's files, as a Browse row does. Before, every
 * entry went to its document page, the old viewer. A folder or a collection still opens there with
 * the drawer kept open, and a Note on its page.
 */
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { NxsViewerLauncher, provideNxsViewerLauncher } from '@nuxeo/satori-platform/components';
import { type ClipboardDoc, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { testTranslateModule } from '../../i18n/translate-testing';
import { NavDrawerComponent } from './nav-drawer.component';

function doc(uid: string, type: string, properties: Record<string, unknown> = {}): NuxeoDocument {
  return { uid, type, title: uid, path: `/ws/${uid}`, lastModified: '', properties };
}
const pdf = (uid: string) =>
  doc(uid, 'File', { 'file:content': { name: `${uid}.pdf`, 'mime-type': 'application/pdf' } });

describe('NavDrawer opens files in the full-screen viewer (NXSAT-867)', () => {
  let drawer: NavDrawerComponent;
  let open: jasmine.Spy;
  let went: string[];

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
    drawer = TestBed.createComponent(NavDrawerComponent).componentInstance;
    open = spyOn(TestBed.inject(NxsViewerLauncher), 'open').and.callThrough();
    went = [];
    drawer.navigateKeepDrawer.subscribe((url) => went.push(url));
  });

  /** The files the viewer was opened with, and the one it opened on, by id. */
  function opened(): { files: string[]; file: string } {
    const [request] = open.calls.mostRecent().args as [
      { visibleFiles: NuxeoDocument[]; file: NuxeoDocument },
    ];
    return { files: request.visibleFiles.map((f) => f.uid), file: request.file.uid };
  }

  it('opens a recently viewed file in the viewer, among the list less its folders', () => {
    const list = [pdf('a'), doc('f', 'Folder'), pdf('b')];
    drawer.recentlyViewed.set(list);

    drawer.openRecentlyViewedDoc(list[2]);

    expect(opened()).toEqual({ files: ['a', 'b'], file: 'b' });
    expect(went).toEqual([]);
  });

  it('opens a favorite file in the viewer', () => {
    const list = [pdf('a'), pdf('b')];
    drawer.favorites.set(list);

    drawer.openFavoriteDoc(list[0]);

    expect(opened()).toEqual({ files: ['a', 'b'], file: 'a' });
  });

  it('opens an expired file in the viewer', () => {
    const list = [pdf('x')];
    drawer.expiredDocs.set(list);

    drawer.openExpiredDoc(list[0]);

    expect(opened()).toEqual({ files: ['x'], file: 'x' });
  });

  it('opens a clipboard file in the viewer, and a clipboard Note on its page', () => {
    const list: ClipboardDoc[] = [
      { uid: 'n', title: 'Plain note', type: 'Note' },
      { uid: 'c', title: 'Contract.pdf', type: 'File' },
    ];
    drawer.clipboardDocs.set(list);

    drawer.openClipboardDoc(list[1]);
    expect(opened()).toEqual({ files: ['c'], file: 'c' });

    drawer.openClipboardDoc(list[0]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(went).toEqual(['/doc/n']);
  });

  it('still goes to a folder or a collection with the drawer kept open', () => {
    drawer.openRecentlyViewedDoc(doc('f', 'Folder'));
    drawer.openFavoriteDoc(doc('c', 'Collection'));

    expect(went).toEqual(['/browse/ws/f', '/collections/c']);
    expect(open).not.toHaveBeenCalled();
  });
});
