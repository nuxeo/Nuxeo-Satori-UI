/**
 * NXSAT-872 — the clipboard drawer's remove (x) and Clear must not show a change the browser's
 * storage refused (full, or blocked by privacy settings). Before, the drawer dropped the entry from
 * view and told every other clipboard view of a change while storage still held it, so it came
 * back on the next reload with nothing said.
 */
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import {
  BrowseService,
  CLIPBOARD_STORAGE_KEY,
  ClipboardTargetService,
  type ClipboardDoc,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { of } from 'rxjs';

import { testTranslateModule } from '../../i18n/translate-testing';
import { NavDrawerComponent } from './nav-drawer.component';

/** Jasmine lifts its spies only after `afterEach`, so the developer's clipboard goes back with this. */
const realSetItem = Storage.prototype.setItem;

const DOCS: ClipboardDoc[] = [
  { uid: 'doc-1', title: 'QA753 plain note', type: 'Note' },
  { uid: 'doc-2', title: 'Test File', type: 'File' },
];

describe('NavDrawer clipboard when storage refuses the write (NXSAT-872)', () => {
  let fixture: ComponentFixture<NavDrawerComponent>;
  let drawer: NavDrawerComponent;
  let snackBar: jasmine.SpyObj<MatSnackBar>;
  let changed: jasmine.Spy;
  let before: string | null;

  beforeEach(async () => {
    before = localStorage.getItem(CLIPBOARD_STORAGE_KEY);
    localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(DOCS));
    snackBar = jasmine.createSpyObj<MatSnackBar>('MatSnackBar', ['open']);
    await TestBed.configureTestingModule({
      imports: [NavDrawerComponent, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    })
      .overrideProvider(MatSnackBar, { useValue: snackBar })
      .compileComponents();
    fixture = TestBed.createComponent(NavDrawerComponent);
    drawer = fixture.componentInstance;
    drawer.clipboardDocs.set([...DOCS]);
    changed = jasmine.createSpy('clipboard-changed');
    window.addEventListener('clipboard-changed', changed);
  });

  afterEach(() => {
    window.removeEventListener('clipboard-changed', changed);
    if (before === null) localStorage.removeItem(CLIPBOARD_STORAGE_KEY);
    else realSetItem.call(localStorage, CLIPBOARD_STORAGE_KEY, before);
  });

  function refuse(): void {
    spyOn(Storage.prototype, 'setItem').and.throwError(
      new DOMException('The quota has been exceeded.', 'QuotaExceededError'),
    );
  }

  it('keeps a removed entry on screen and says it could not be removed', () => {
    refuse();

    drawer.removeFromClipboard(DOCS[0] as ClipboardDoc);

    // Load-bearing: the drawer still shows what storage still holds.
    expect(drawer.clipboardDocs()).toEqual(DOCS);
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      'app.message.failed-to-remove-clipboard-items',
    );
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps every entry on screen when Clear is refused, and says so', () => {
    refuse();

    drawer.clearClipboard();

    expect(drawer.clipboardDocs()).toEqual(DOCS);
    expect(snackBar.open.calls.mostRecent().args[0]).toBe(
      'app.message.failed-to-remove-clipboard-items',
    );
    expect(changed).not.toHaveBeenCalled();
  });

  it('removes an entry, says nothing, and tells the other views when storage keeps it', () => {
    // Negative control for the two above: the same calls with a working storage.
    drawer.removeFromClipboard(DOCS[0] as ClipboardDoc);

    expect(drawer.clipboardDocs()).toEqual([DOCS[1] as ClipboardDoc]);
    expect(JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]')).toEqual([DOCS[1]]);
    expect(snackBar.open).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  describe('after Copy pastes the clipboard', () => {
    const folder = {
      uid: 'folder-1',
      title: 'Reports',
      type: 'Folder',
      facets: ['Folderish'],
    } as NuxeoDocument;

    beforeEach(() => {
      TestBed.inject(ClipboardTargetService).setTarget(folder);
      spyOn(TestBed.inject(BrowseService), 'copyDocuments').and.returnValue(
        of(DOCS.map((doc) => ({ ...doc, uid: `${doc.uid}-copy` }) as NuxeoDocument)),
      );
    });

    it('says both that it copied and that the clipboard could not be cleared, in one note', () => {
      refuse();

      drawer.copyClipboard();

      // Load-bearing: one note, so the clear's failure is not replaced by the copy's success.
      expect(snackBar.open).toHaveBeenCalledTimes(1);
      expect(snackBar.open.calls.mostRecent().args[0]).toBe(
        'Copied 2 items to Reports. app.message.clipboard-not-cleared-after-paste',
      );
      expect(drawer.clipboardDocs()).toEqual(DOCS);
      expect(changed).not.toHaveBeenCalled();
    });

    it('says only that it copied, and empties the clipboard, when storage keeps the clear', () => {
      // Negative control for the one above.
      drawer.copyClipboard();

      expect(snackBar.open).toHaveBeenCalledTimes(1);
      expect(snackBar.open.calls.mostRecent().args[0]).toBe('Copied 2 items to Reports.');
      expect(drawer.clipboardDocs()).toEqual([]);
      expect(changed).toHaveBeenCalledTimes(1);
    });
  });
});
