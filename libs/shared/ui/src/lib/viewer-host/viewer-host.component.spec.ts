import { Clipboard } from '@angular/cdk/clipboard';
import {
  Component,
  Injector,
  input,
  output,
  provideZonelessChangeDetection,
  signal,
  type DebugElement,
} from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MatDialog, MatDialogState } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Subject, finalize, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  NxsViewerComponent,
  NxsViewerLauncher,
  NxsViewerTitleBarComponent,
  provideNxsViewerLauncher,
  type NxsToolbarAction,
  type NxsViewerStage,
} from '@nuxeo/satori-platform/components';
import {
  EXTENSION_SLOTS,
  ExtensionActionRegistry,
  ExtensionComponentRegistry,
  ExtensionRuleContextService,
  ExtensionSlotRegistry,
  PACKAGED_HEADER_ACTIONS,
  provideSatoriExtensions,
  type ExtensionActionHandler,
  type ExtensionActionRegistration,
  type ExtensionRuleContext,
} from '@nuxeo/satori-platform/extensions';
import {
  CLIPBOARD_STORAGE_KEY,
  DocumentChanges,
  DocumentDetailService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  ViewerFileStageComponent,
  type ViewerFileLayout,
} from '../viewer-file-stage/viewer-file-stage.component';
import { ViewerPrint } from '../viewer-file-stage/viewer-print';
import { isViewerDocument, viewerLocation, viewerNeedsFullDocument } from './viewer-document';
import {
  VIEWER_ADD_TO_COLLECTION_DIALOG_ID,
  ViewerDocumentActions,
} from './viewer-document-actions.service';
import { VIEWER_MENU_EXCLUDED_ACTIONS, ViewerHostComponent } from './viewer-host.component';
import { ViewerOpenLink } from './viewer-open-link';
import { ViewerPermissionsScreenComponent } from './viewer-permissions-screen.component';

/** The stage, replaced: what it was given, and its two outputs to emit from the test. */
@Component({ selector: 'lib-viewer-file-stage', standalone: true, template: '' })
class StubStageComponent {
  readonly document = input.required<NuxeoDocument>();
  readonly stage = input.required<NxsViewerStage>();
  readonly layoutChange = output<ViewerFileLayout>();
  readonly download = output<NuxeoDocument>();
}

/** Any page the router lands on. */
@Component({ selector: 'lib-blank-page', standalone: true, template: '' })
class BlankPageComponent {}

function file(uid: string, overrides: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return {
    uid,
    title: `${uid}.pdf`,
    type: 'File',
    path: `/default-domain/workspaces/Claims/${uid}`,
    lastModified: '2026-12-01T00:00:00Z',
    properties: {
      'dc:title': `${uid}.pdf`,
      'file:content': { name: `${uid}.pdf`, 'mime-type': 'application/pdf', length: 10 },
    },
    ...overrides,
  };
}

const ready = (paged: boolean, pageCount = 1): ViewerFileLayout => ({
  state: 'ready',
  paged,
  pageCount,
  pdf: null,
});

/** The rights a Nuxeo `permissions` enricher lists for a user who may change the document. */
const WRITE = ['Read', 'Write', 'ReadWrite', 'Remove', 'Everything'];

/** `file` as `getFullDocument` reads it: its permissions, favourite and lock state. */
function full(uid: string, overrides: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return file(uid, {
    facets: ['Versionable', 'Commentable'],
    contextParameters: { permissions: WRITE, favorites: { isFavorite: false } },
    ...overrides,
  });
}

/** Stands in for the application's Add to collection picker. */
@Component({ standalone: true, template: '' })
class StubCollectionPickerComponent {}

/** Every header action ID with a packaged descriptor: what Browse registers handlers for. */
const HEADER_IDS = PACKAGED_HEADER_ACTIONS.map((action) => action.action ?? action.id);

describe('ViewerHostComponent', () => {
  let fixture: ComponentFixture<ViewerHostComponent>;
  let launcher: NxsViewerLauncher;
  let detail: {
    getFullDocument: ReturnType<typeof vi.fn>;
    fetchBlob: ReturnType<typeof vi.fn>;
    getPublishedSource: ReturnType<typeof vi.fn>;
    restoreFromTrash: ReturnType<typeof vi.fn>;
  };
  let printer: { print: ReturnType<typeof vi.fn> };

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const viewer = (): DebugElement | null =>
    fixture.debugElement.query(By.directive(NxsViewerComponent));
  const viewerOf = (): NxsViewerComponent => viewer()?.componentInstance as NxsViewerComponent;
  const stage = (): StubStageComponent | null =>
    (fixture.debugElement.query(By.directive(StubStageComponent))?.componentInstance as
      StubStageComponent | undefined) ?? null;
  const button = (name: string): HTMLButtonElement =>
    el().querySelector(`nxs-viewer-title-bar button[aria-label^="${name}"]`) as HTMLButtonElement;
  const action = (id: string): HTMLButtonElement =>
    el().querySelector(`nxs-viewer-title-bar [data-action-id="${id}"]`) as HTMLButtonElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Opens the viewer on `at`, by default the first of `files`. */
  async function open(files: readonly unknown[], at: unknown = files[0]): Promise<void> {
    launcher.open({ visibleFiles: files, file: at });
    await settle();
  }

  beforeEach(async () => {
    detail = {
      // Never answers unless a test says otherwise: the listed document is what shows.
      getFullDocument: vi.fn(() => NEVER),
      fetchBlob: vi.fn(() => of(new Blob(['%PDF'], { type: 'application/pdf' }))),
      getPublishedSource: vi.fn(() => of(null)),
      restoreFromTrash: vi.fn(() => of(null)),
    };
    printer = { print: vi.fn(() => of(undefined)) };
    Element.prototype.scrollIntoView = () => undefined;
    await TestBed.configureTestingModule({
      imports: [ViewerHostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: '**', component: BlankPageComponent }]),
        provideNxsViewerLauncher(),
        { provide: DocumentDetailService, useValue: detail },
        { provide: ViewerPrint, useValue: printer },
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
        provideSatoriExtensions({
          slots: { [EXTENSION_SLOTS.headerActions]: PACKAGED_HEADER_ACTIONS },
        }),
      ],
    })
      .overrideComponent(ViewerHostComponent, {
        remove: { imports: [ViewerFileStageComponent] },
        add: { imports: [StubStageComponent] },
      })
      .compileComponents();
    launcher = TestBed.inject(NxsViewerLauncher);
    fixture = TestBed.createComponent(ViewerHostComponent);
    await settle();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('renders the viewer only while the launcher has a session', async () => {
    expect(viewer()).toBeNull();
    await open([file('a'), file('b')], file('a'));
    expect(viewer()).not.toBeNull();
    expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe('a.pdf');

    launcher.close();
    await settle();
    expect(viewer()).toBeNull();
  });

  describe('dialogs opened from the viewer', () => {
    /** Opens a dialog as the viewer's actions do, through the host's own MatDialog. */
    const openFromViewer = () =>
      fixture.debugElement.injector.get(MatDialog).open(StubCollectionPickerComponent);

    it('use the viewer’s own MatDialog, not the app’s', () => {
      expect(fixture.debugElement.injector.get(MatDialog)).not.toBe(TestBed.inject(MatDialog));
    });

    it('close when the session ends, as on sign-out, and leave the app’s own dialogs open', async () => {
      await open([file('a')]);
      const viewers = openFromViewer();
      const apps = TestBed.inject(MatDialog).open(StubCollectionPickerComponent);

      launcher.close();
      await settle();
      // Load-bearing: the screen would otherwise stay over the next page with this file.
      expect(viewers.getState()).not.toBe(MatDialogState.OPEN);
      expect(apps.getState()).toBe(MatDialogState.OPEN);
      apps.close();
    });

    it('close a dialog opened from inside one, as Permissions opens New or Delete', async () => {
      await open([file('a')]);
      const outer = openFromViewer();
      // What the screen's own content injects to open its dialogs.
      const nested = outer.componentRef?.injector.get(MatDialog);
      expect(nested).toBe(fixture.debugElement.injector.get(MatDialog));
      const inner = nested?.open(StubCollectionPickerComponent);

      launcher.close();
      await settle();
      // Load-bearing: through the app's MatDialog it would stay over the next page.
      expect(inner?.getState()).not.toBe(MatDialogState.OPEN);
      expect(outer.getState()).not.toBe(MatDialogState.OPEN);
    });

    it('keep an injector the caller names', async () => {
      await open([file('a')]);
      const injector = Injector.create({ providers: [], parent: TestBed.inject(Injector) });
      const ref = fixture.debugElement.injector
        .get(MatDialog)
        .open(StubCollectionPickerComponent, { injector });
      expect(ref.componentRef?.injector.get(MatDialog)).toBe(TestBed.inject(MatDialog));
      ref.close();
    });

    it('close when the viewer itself goes away', async () => {
      await open([file('a')]);
      const viewers = openFromViewer();

      fixture.destroy();
      expect(viewers.getState()).not.toBe(MatDialogState.OPEN);
    });

    it('stay open while the session goes on', async () => {
      await open([file('a'), file('b')]);
      const viewers = openFromViewer();
      await settle();
      expect(viewers.getState()).toBe(MatDialogState.OPEN);
      viewers.close();
    });
  });

  it('draws Previous file and Next file only when there is more than one file to step through', async () => {
    const steps = (): number =>
      el().querySelectorAll('.nxs-viewer-title-bar__previous, .nxs-viewer-title-bar__next').length;
    await open([file('a')]);
    // A file opened on its own, as a link to a file in a folder the user cannot read is.
    expect(steps()).toBe(0);
    expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe('a.pdf');

    launcher.close();
    await settle();
    await open([file('a'), file('b')]);
    expect(steps()).toBe(2);
  });

  it('narrows the launcher’s files to documents, without casting what is not one', async () => {
    const a = file('a');
    const b = file('b');
    await open([a, { uid: 'x' }, 'not a file', null, b], b);
    expect(viewerOf().count()).toBe(2);
    expect(viewerOf().index()).toBe(1);
    expect(stage()?.document()).toBe(b);

    expect(isViewerDocument(a)).toBe(true);
    expect(isViewerDocument({ uid: 'x', type: 'File', path: '/x' })).toBe(false);
    expect(isViewerDocument({ uid: '', type: 'File', path: '/x', properties: {} })).toBe(false);
    expect(isViewerDocument(null)).toBe(false);
  });

  it('shows nothing when the file the launcher opened on is not a document', async () => {
    await open([file('a')], { uid: 'x' });
    expect(viewer()).toBeNull();
  });

  it('starts each new session at its own file, after stepping in the one before', async () => {
    const files = [file('a'), file('b'), file('c')];
    await open(files, files[0]);
    button('Next file').click();
    await settle();
    expect(viewerOf().index()).toBe(1);
    expect(stage()?.document()).toBe(files[1]);

    // Same file, same index as the first opening: only the new session id says it is new.
    await open(files, files[0]);
    expect(viewerOf().index()).toBe(0);
    expect(viewerOf().sessionId()).toBe(launcher.session()?.id);
    expect(stage()?.document()).toBe(files[0]);
  });

  it('passes the page count on, and back to one unpaged page on the next file', async () => {
    const files = [file('a'), file('b')];
    await open(files, files[0]);
    stage()?.layoutChange.emit(ready(true, 7));
    await settle();
    expect(viewerOf().paged()).toBe(true);
    expect(viewerOf().pageCount()).toBe(7);

    button('Next file').click();
    await settle();
    expect(viewerOf().paged()).toBe(false);
    expect(viewerOf().pageCount()).toBe(1);
  });

  it('marks a shown picture zoomable, and neither a video nor a picture still loading', async () => {
    const picture = file('p', {
      type: 'Picture',
      properties: {
        'file:content': { name: 'p.jpg', 'mime-type': 'image/jpeg' },
        'picture:views': [],
      },
    });
    const video = file('v', {
      type: 'Video',
      properties: {
        'file:content': { name: 'v.mp4', 'mime-type': 'video/mp4' },
        'vid:transcodedVideos': [],
      },
    });
    await open([picture, video], picture);
    expect(viewerOf().zoomable()).toBe(false);
    stage()?.layoutChange.emit(ready(false));
    await settle();
    expect(viewerOf().zoomable()).toBe(true);

    button('Next file').click();
    await settle();
    stage()?.layoutChange.emit(ready(false));
    await settle();
    expect(viewerOf().zoomable()).toBe(false);
  });

  it('closes through the launcher from Close preview and from Escape', async () => {
    const close = vi.spyOn(launcher, 'close');
    await open([file('a')], file('a'));
    const opened = launcher.session()?.id;
    button('Close preview').click();
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
    // The close names the session it was asked in, so a stale one cannot close a newer session.
    expect(close).toHaveBeenCalledWith(opened);
    expect(viewer()).toBeNull();

    await open([file('a')], file('a'));
    const screen = el().querySelector('[role="dialog"]') as HTMLElement;
    screen.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(close).toHaveBeenCalledTimes(2);
    expect(viewer()).toBeNull();
  });

  it('downloads the file on screen through the authenticated client, from the bar and the stage', async () => {
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicked = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const a = file('a');
    await open([a], a);

    action('viewer.download').click();
    await settle();
    expect(detail.fetchBlob).toHaveBeenCalledWith('a', { clientReason: 'download' });
    expect(created).toHaveBeenCalledTimes(1);
    const anchor = clicked.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('a.pdf');

    stage()?.download.emit(a);
    await settle();
    expect(detail.fetchBlob).toHaveBeenCalledTimes(2);
  });

  it('says a failed download in the viewer’s note', async () => {
    detail.fetchBlob.mockReturnValue(throwError(() => new Error('offline')));
    await open([file('a')], file('a'));
    action('viewer.download').click();
    await settle();
    expect(el().querySelector('[role="status"]')?.textContent).toContain(
      'The file could not be downloaded.',
    );
  });

  it('says nothing of a download that fails after the viewer moved to another file or session', async () => {
    const failures: Subject<Blob>[] = [];
    detail.fetchBlob.mockImplementation(() => {
      const failure = new Subject<Blob>();
      failures.push(failure);
      return failure;
    });
    const status = () => el().querySelector('[role="status"]')?.textContent ?? '';
    const files = [file('a'), file('b')];

    // Started on a, failing once Next shows b.
    await open(files, files[0]);
    action('viewer.download').click();
    await settle();
    button('Next file').click();
    await settle();
    failures[0].error(new Error('offline'));
    await settle();
    expect(status()).not.toContain('The file could not be downloaded.');

    // Started on b, failing once a new session has opened on b.
    action('viewer.download').click();
    await settle();
    await open(files, files[1]);
    failures[1].error(new Error('offline'));
    await settle();
    expect(status()).not.toContain('The file could not be downloaded.');

    // The file and session it started in are still on screen: the failure is said.
    action('viewer.download').click();
    await settle();
    failures[2].error(new Error('offline'));
    await settle();
    expect(status()).toContain('The file could not be downloaded.');
  });

  it('offers no download for a document without a main file', async () => {
    const note = file('n', { type: 'Note', properties: { 'file:content': null } });
    await open([note], note);
    expect(action('viewer.download').getAttribute('aria-disabled')).toBe('true');
    action('viewer.download').click();
    await settle();
    expect(detail.fetchBlob).not.toHaveBeenCalled();
  });

  it('copies the file’s own address, as Browse does, and says so', async () => {
    const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);
    await open([file('a'), file('b')], file('b'));
    action('viewer.copyLink').click();
    await settle();
    expect(copy).toHaveBeenCalledTimes(1);
    // The file on screen, by its id: the link finds its folder when it is opened.
    const url = new URL(copy.mock.calls[0][0] as string);
    expect(url.pathname).toMatch(/\/view\/b$/);
    expect(el().querySelector('[role="status"]')?.textContent).toContain('Link copied');
  });

  describe('Copy link names the page on screen (NXSAT-936)', () => {
    const copied = (copy: ReturnType<typeof vi.spyOn>): URL =>
      new URL(copy.mock.calls.at(-1)?.[0] as string);

    it('adds the page of a file with pages, and nothing on page 1', async () => {
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);
      await open([file('a'), file('b')], file('b'));
      stage()?.layoutChange.emit(ready(true, 7));
      await settle();

      // Page 1, as opened: the link is the plain one.
      action('viewer.copyLink').click();
      await settle();
      expect(copied(copy).pathname).toMatch(/\/view\/b$/);
      expect(copied(copy).search).toBe('');

      // Load-bearing: the old code copied `/view/b` whatever page was on screen.
      viewerOf().goToPage(5);
      await settle();
      action('viewer.copyLink').click();
      await settle();
      expect(copied(copy).pathname).toMatch(/\/view\/b$/);
      expect(copied(copy).searchParams.get('page')).toBe('5');
      // The page only: not the zoom, a rotation or the Properties panel.
      expect([...copied(copy).searchParams.keys()]).toEqual(['page']);
    });

    it('adds no page for a file without pages', async () => {
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);
      await open([file('a')], file('a'));
      stage()?.layoutChange.emit(ready(false));
      await settle();
      action('viewer.copyLink').click();
      await settle();
      expect(copied(copy).search).toBe('');
    });
  });

  describe('the open file’s link, for a session expiry to keep (NXSAT-932)', () => {
    const link = () => TestBed.inject(ViewerOpenLink).address();

    it('names the file on screen and its page, and nothing once closed', async () => {
      const files = [file('a'), file('b')];
      await open(files, files[0]);
      // Load-bearing: Browse takes `preview` off its address, so expiry saved only the folder.
      expect(link()).toBe('/view/a');

      button('Next file').click();
      await settle();
      expect(link()).toBe('/view/b');

      stage()?.layoutChange.emit(ready(true, 7));
      await settle();
      viewerOf().goToPage(5);
      await settle();
      expect(link()).toBe('/view/b?page=5');

      launcher.close();
      await settle();
      expect(link()).toBeNull();
    });

    it('keeps a link’s page while the file is still loading, before the viewer has gone there', async () => {
      const files = [file('a')];
      launcher.open({ visibleFiles: files, file: files[0], page: 5 });
      await settle();
      // Load-bearing: the page count is not known yet, so the link was saved at page 1.
      expect(link()).toBe('/view/a?page=5');
      stage()?.layoutChange.emit(ready(true, 7));
      await settle();
      expect(link()).toBe('/view/a?page=5');
    });

    it('names none for an external share recipient, whose sign-in is the link’s own', async () => {
      TestBed.inject(ExtensionRuleContextService).username.set('transient/guest@example.com');
      await open([file('a')], file('a'));
      expect(link()).toBeNull();
    });
  });

  describe('a link’s page (NXSAT-936)', () => {
    const pageOnScreen = (): number | undefined => stage()?.stage().page;

    async function openAt(files: readonly NuxeoDocument[], at: NuxeoDocument, page: number) {
      launcher.open({ visibleFiles: files, file: at, page });
      await settle();
    }

    it('opens the file at that page once its page count is known', async () => {
      await openAt([file('a'), file('b')], file('b'), 4);
      // Still loading: the page waits rather than being clamped to the one page known so far.
      stage()?.layoutChange.emit({ state: 'loading', paged: false, pageCount: 1, pdf: null });
      await settle();
      expect(pageOnScreen()).toBe(1);

      stage()?.layoutChange.emit(ready(true, 7));
      await settle();
      await settle();
      // Load-bearing: the old host never asked the viewer for any page but 1.
      expect(pageOnScreen()).toBe(4);
    });

    it('opens at page 1 when the file has fewer pages', async () => {
      await openAt([file('a')], file('a'), 9);
      stage()?.layoutChange.emit(ready(true, 7));
      await settle();
      await settle();
      expect(pageOnScreen()).toBe(1);
    });

    it('ignores the page for a file without pages', async () => {
      await openAt([file('a')], file('a'), 3);
      stage()?.layoutChange.emit(ready(false));
      await settle();
      await settle();
      expect(pageOnScreen()).toBe(1);
    });

    it('is for the file the link names only: the next file starts at page 1', async () => {
      const files = [file('a'), file('b')];
      await openAt(files, files[0], 3);
      // Stepped past before its page count was known: the page is dropped, not given to b.
      button('Next file').click();
      await settle();
      stage()?.layoutChange.emit(ready(true, 7));
      await settle();
      await settle();
      expect(pageOnScreen()).toBe(1);
    });
  });

  it('reads a document listed without the stage’s schemas in full, and drops an answer for a file stepped past', async () => {
    const answers = new Map<string, Subject<NuxeoDocument>>();
    detail.getFullDocument.mockImplementation((uid: string) => {
      const answer = new Subject<NuxeoDocument>();
      answers.set(uid, answer);
      return answer;
    });
    const bare = (uid: string) => file(uid, { properties: { 'dc:title': `${uid}.pdf` } });
    const listed = [bare('a'), bare('b')];
    await open(listed, listed[0]);
    // With the breadcrumb enricher: the title bar names the folders by their titles.
    expect(detail.getFullDocument).toHaveBeenCalledWith('a', { breadcrumb: true });
    expect(stage()).toBeNull();
    expect(el().querySelector('nxs-spinner')).not.toBeNull();

    button('Next file').click();
    await settle();
    expect(detail.getFullDocument).toHaveBeenCalledWith('b', { breadcrumb: true });

    const full = file('b');
    answers.get('b')?.next(full);
    await settle();
    expect(stage()?.document()).toBe(full);

    // The first file's answer arrives last, after the user moved on: it must not replace the
    // file on screen, nor put the spinner back.
    answers.get('a')?.next(file('a'));
    await settle();
    expect(stage()?.document()).toBe(full);
    expect(el().querySelector('nxs-spinner')).toBeNull();
  });

  it('shows the listed document when reading it in full fails', async () => {
    detail.getFullDocument.mockReturnValue(throwError(() => new Error('500')));
    const bare = file('a', { properties: { 'dc:title': 'a.pdf' } });
    await open([bare], bare);
    expect(stage()?.document()).toBe(bare);
  });

  it('shows the file read in full once a read again succeeds, after the first failed for a listing without the stage’s schemas', async () => {
    const changes = TestBed.inject(DocumentChanges);
    detail.getFullDocument.mockReturnValue(throwError(() => new Error('500')));
    const bare = file('a', { properties: { 'dc:title': 'a.pdf' } });
    await open([bare], bare);
    expect(stage()?.document()).toBe(bare);

    const read = full('a');
    detail.getFullDocument.mockReturnValue(of(read));
    changes.updated('a');
    await settle();
    // Load-bearing: the stage gets the document with its file, not the listing it fell back to,
    // which it can only say "No preview" of and which Print is never offered for.
    expect(stage()?.document()).toBe(read);

    // Once it has what it needs, a read again keeps it: the stage is not reloaded.
    detail.getFullDocument.mockReturnValue(of(full('a', { title: 'Renamed.pdf' })));
    changes.updated('a');
    await settle();
    expect(stage()?.document()).toBe(read);
  });

  it('neither reads the file again nor steps past it when a document is created from it', async () => {
    const changes = TestBed.inject(DocumentChanges);
    const listed = file('a');
    await open([listed], listed);
    const reads = detail.getFullDocument.mock.calls.length;
    changes.created('a');
    await settle();
    expect(detail.getFullDocument.mock.calls.length).toBe(reads);
    expect(stage()?.document()?.uid).toBe('a');
  });

  it('keeps a listing that has the stage’s schemas on the stage when a read again succeeds after a failed one', async () => {
    const changes = TestBed.inject(DocumentChanges);
    detail.getFullDocument.mockReturnValue(throwError(() => new Error('500')));
    const listed = file('a');
    await open([listed], listed);
    expect(stage()?.document()).toBe(listed);

    detail.getFullDocument.mockReturnValue(of(full('a')));
    changes.updated('a');
    await settle();
    expect(stage()?.document()).toBe(listed);
  });

  describe('for an external share recipient (NXSAT-931)', () => {
    const crumbs = () => el().querySelector('nxs-viewer-title-bar nxs-breadcrumbs');

    it('offers Copy link, the file’s location and Previous and Next to a signed-in user', async () => {
      TestBed.inject(ExtensionRuleContextService).username.set('jdoe');
      await open([file('a'), file('b')], file('a'));
      // The control: the same files, the same viewer, only the user differs.
      expect(action('viewer.copyLink')).not.toBeNull();
      expect(crumbs()).not.toBeNull();
      expect(button('Previous file')).not.toBeNull();
      expect(button('Next file')).not.toBeNull();
    });

    it('hides Copy link, the file’s location and Previous and Next, and keeps Download and Properties', async () => {
      TestBed.inject(ExtensionRuleContextService).username.set('transient/guest@example.com');
      await open([file('a'), file('b')], file('a'));

      // Load-bearing: the address carries no token, so it would open for no one else.
      expect(action('viewer.copyLink')).toBeNull();
      // Load-bearing: the folders are ones the recipient cannot open, and the share is one file.
      expect(crumbs()).toBeNull();
      expect(button('Previous file')).toBeNull();
      expect(button('Next file')).toBeNull();
      // What the recipient still has: the file, its download and its properties.
      expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe('a.pdf');
      expect(action('viewer.download')).not.toBeNull();
      expect(action('viewer.properties')).not.toBeNull();
    });

    it('stays open: no Close preview, and Escape does not close it (NXSAT-931)', async () => {
      TestBed.inject(ExtensionRuleContextService).username.set('transient/guest@example.com');
      const close = vi.spyOn(launcher, 'close');
      await open([file('a')], file('a'));
      // Load-bearing: closing left the recipient on the document page behind, with its tabs,
      // location and inline preview, none of which is theirs to use.
      expect(button('Close preview')).toBeNull();
      const screen = el().querySelector('[role="dialog"]') as HTMLElement;
      screen.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(close).not.toHaveBeenCalled();
      expect(viewer()).not.toBeNull();
    });

    it('still closes for a signed-in user, from Close preview and from Escape', async () => {
      // The control for the test above: the same viewer, only the user differs.
      TestBed.inject(ExtensionRuleContextService).username.set('jdoe');
      await open([file('a')], file('a'));
      expect(button('Close preview')).not.toBeNull();
      const screen = el().querySelector('[role="dialog"]') as HTMLElement;
      screen.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(viewer()).toBeNull();
    });

    it('shows the Properties panel read-only: no field, editor or collection action in it', async () => {
      TestBed.inject(ExtensionRuleContextService).username.set('transient/guest@example.com');
      await open([file('a')], file('a'));
      const panel = el().querySelector('nxs-properties-panel') as HTMLElement | null;
      expect(panel).not.toBeNull();
      // Not a change: the viewer's panel projects no editor for anyone. Asserted so it stays so.
      expect(panel?.querySelector('input, textarea, select, [contenteditable="true"]')).toBeNull();
      expect(panel?.querySelector('button')).toBeNull();
    });
  });

  it('names no folder while nothing says which the user can read', () => {
    // Load-bearing: a listing or a search result has no trail, and its path names folders the user
    // may not be allowed to see.
    expect(viewerLocation(file('a'))).toEqual([{ label: '…' }, { label: '…' }, { label: '…' }]);
  });

  it('links each folder the breadcrumb names, under its title, and hides the name of each it leaves out', () => {
    const trail = (...entries: { path: string; title?: string }[]) =>
      file('a', { contextParameters: { breadcrumb: { entries } } } as Partial<NuxeoDocument>);
    // Every ancestor readable: links to Browse, under their titles; a blank title keeps the name.
    expect(
      viewerLocation(
        trail(
          { path: '/default-domain', title: 'Domain' },
          { path: '/default-domain/workspaces', title: ' ' },
          { path: '/default-domain/workspaces/Claims', title: 'Claims' },
          { path: '/default-domain/workspaces/Claims/a', title: 'a' },
        ),
      ),
    ).toEqual([
      { label: 'Domain', routerLink: ['/browse', 'default-domain'] },
      { label: 'workspaces', routerLink: ['/browse', 'default-domain', 'workspaces'] },
      { label: 'Claims', routerLink: ['/browse', 'default-domain', 'workspaces', 'Claims'] },
    ]);
    // The file's folder unreadable: Nuxeo's trail is the file alone, and no folder is named.
    expect(
      viewerLocation(trail({ path: '/default-domain/workspaces/Claims/a', title: 'a' })),
    ).toEqual([{ label: '…' }, { label: '…' }, { label: '…' }]);
  });

  it('opens a folder of the location in Browse, closing the viewer even over that folder', async () => {
    // The viewer over the file's own folder: following its link is no navigation, so only the
    // title bar's word closes the viewer.
    await TestBed.inject(Router).navigateByUrl('/browse/default-domain/workspaces/Claims');
    const opened = full('a', {
      contextParameters: {
        breadcrumb: {
          entries: [
            { path: '/default-domain', title: 'Domain' },
            { path: '/default-domain/workspaces', title: 'Workspaces' },
            { path: '/default-domain/workspaces/Claims', title: 'Claims' },
          ],
        },
      },
    } as Partial<NuxeoDocument>);
    detail.getFullDocument.mockReturnValue(of(opened));
    await open([file('a')], file('a'));
    const link = [
      ...document.querySelectorAll<HTMLAnchorElement>('nxs-viewer-title-bar nav a'),
    ].find((anchor) => anchor.textContent?.trim() === 'Claims');
    expect(link?.getAttribute('href')).toBe('/browse/default-domain/workspaces/Claims');
    link!.click();
    await settle();
    expect(launcher.session()).toBeNull();
  });

  it('reads whether a file needs a full read from the stage’s schemas', () => {
    expect(viewerNeedsFullDocument(file('a'))).toBe(false);
    expect(viewerNeedsFullDocument(file('a', { properties: {} }))).toBe(true);
  });

  describe('Print', () => {
    const picture = (uid: string) =>
      file(uid, {
        type: 'Picture',
        title: `${uid}.jpg`,
        properties: {
          'file:content': { name: `${uid}.jpg`, 'mime-type': 'image/jpeg', length: 10 },
          'picture:views': [],
        },
      });
    const video = file('v', {
      type: 'Video',
      properties: {
        'file:content': { name: 'v.mp4', 'mime-type': 'video/mp4', length: 10 },
        'vid:transcodedVideos': [],
      },
    });
    const office = file('o', {
      properties: {
        'file:content': {
          name: 'o.docx',
          'mime-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          length: 10,
        },
      },
    });
    /** A stage layout holding an opened PDF, as `viewerPdfOf` recognises one. */
    async function pdfLayout(pageCount: number): Promise<ViewerFileLayout> {
      const { ViewerPdf } = await import('../viewer-file-stage/viewer-pdf');
      const pdf = Object.create(ViewerPdf.prototype) as ViewerFileLayout['pdf'];
      Object.defineProperty(pdf, 'pageCount', { value: pageCount });
      return { state: 'ready', paged: true, pageCount, pdf };
    }
    const disabled = (id: string) => action(id).getAttribute('aria-disabled') === 'true';

    it('is offered, after Download, for a PDF and an Office file once their pages are open, and a picture once it shows', async () => {
      const files = [file('a'), office, picture('p')];
      await open(files, files[0]);
      const ids = [...el().querySelectorAll('nxs-viewer-title-bar [data-action-id]')].map((node) =>
        node.getAttribute('data-action-id'),
      );
      expect(ids.slice(0, 5)).toEqual([
        'viewer.fullscreen',
        'viewer.copyLink',
        'viewer.download',
        'viewer.print',
        'viewer.properties',
      ]);
      expect(disabled('viewer.print')).toBe(true);
      stage()?.layoutChange.emit(await pdfLayout(3));
      await settle();
      expect(disabled('viewer.print')).toBe(false);

      button('Next file').click();
      await settle();
      expect(disabled('viewer.print')).toBe(true);
      stage()?.layoutChange.emit(await pdfLayout(2));
      await settle();
      expect(disabled('viewer.print')).toBe(false);

      button('Next file').click();
      await settle();
      expect(disabled('viewer.print')).toBe(true);
      stage()?.layoutChange.emit(ready(false));
      await settle();
      expect(disabled('viewer.print')).toBe(false);
    });

    it('is disabled, as Download is without a file, for a video, a file with no preview and a failed one', async () => {
      const note = file('n', { type: 'Note', properties: { 'file:content': null } });
      await open([video, note, file('a')], video);
      stage()?.layoutChange.emit(ready(false));
      await settle();
      expect(disabled('viewer.print')).toBe(true);

      button('Next file').click();
      await settle();
      stage()?.layoutChange.emit({ state: 'fallback', paged: false, pageCount: 1, pdf: null });
      await settle();
      expect(disabled('viewer.print')).toBe(true);
      expect(disabled('viewer.download')).toBe(true);

      // A PDF the stage could not open (damaged, say) is not printable either.
      button('Next file').click();
      await settle();
      stage()?.layoutChange.emit({ state: 'fallback', paged: false, pageCount: 1, pdf: null });
      await settle();
      expect(disabled('viewer.print')).toBe(true);
      action('viewer.print').click();
      await settle();
      expect(printer.print).not.toHaveBeenCalled();
    });

    it('prints the file on screen as the stage shows it, and says a failure', async () => {
      const a = file('a');
      await open([a], a);
      const layout = await pdfLayout(3);
      stage()?.layoutChange.emit(layout);
      await settle();
      action('viewer.print').click();
      await settle();
      expect(printer.print).toHaveBeenCalledWith(a, layout, expect.any(Function));
      // Still wanted while a is on screen in this session.
      const stillWanted = printer.print.mock.calls[0][2] as () => boolean;
      expect(stillWanted()).toBe(true);

      printer.print.mockReturnValue(throwError(() => new Error('decode')));
      action('viewer.print').click();
      await settle();
      expect(el().querySelector('[role="status"]')?.textContent).toContain(
        'The file could not be printed.',
      );
    });

    it('cancels a print still being prepared when the user steps to another file or closes', async () => {
      // The real print service, its picture fetched through a Subject the test answers late.
      const real = TestBed.runInInjectionContext(() => new ViewerPrint());
      printer.print.mockImplementation(
        (doc: NuxeoDocument, layout: ViewerFileLayout, stillWanted?: () => boolean) =>
          real.print(doc, layout, stillWanted),
      );
      const fetches: Subject<Blob>[] = [];
      detail.fetchBlob.mockImplementation(() => {
        const fetch = new Subject<Blob>();
        fetches.push(fetch);
        return fetch;
      });
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:print');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(800);
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(600);
      const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
      const note = () => el().querySelector('[role="status"]')?.textContent ?? '';
      const settled = async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await settle();
      };

      const files = [picture('a'), picture('b')];
      await open(files, files[0]);
      stage()?.layoutChange.emit(ready(false));
      await settle();
      action('viewer.print').click();
      await settle();
      expect(fetches).toHaveLength(1);

      // Stepped to b while a's picture is fetched: a's fetch then fails, which says nothing on b.
      button('Next file').click();
      await settle();
      fetches[0].error(new Error('slow link gave up'));
      await settled();
      expect(note()).not.toContain('could not be printed');

      // Print b, close the viewer while b's picture is fetched, then let it arrive: nothing prints.
      stage()?.layoutChange.emit(ready(false));
      await settle();
      action('viewer.print').click();
      await settle();
      expect(fetches).toHaveLength(2);
      button('Close preview').click();
      await settle();
      fetches[1].next(new Blob(['jpg'], { type: 'image/jpeg' }));
      fetches[1].complete();
      await settled();
      // Load-bearing: the browser is never asked to print, and no sheet is left in the page.
      expect(print).not.toHaveBeenCalled();
      expect(document.querySelector('.lib-viewer-print')).toBeNull();
    });

    it('prints nothing for a file stepped away from before change detection has run', async () => {
      const real = TestBed.runInInjectionContext(() => new ViewerPrint());
      // Records when the print has finished — printed, or given up — so the spec knows the race
      // was run to its end within the task, not left for a later one.
      let finished = false;
      printer.print.mockImplementation(
        (doc: NuxeoDocument, layout: ViewerFileLayout, stillWanted?: () => boolean) =>
          real.print(doc, layout, stillWanted).pipe(finalize(() => (finished = true))),
      );
      const fetch = new Subject<Blob>();
      detail.fetchBlob.mockImplementation(() => fetch);
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:print');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(800);
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(600);
      const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);

      const files = [picture('a'), picture('b')];
      await open(files, files[0]);
      stage()?.layoutChange.emit(ready(false));
      await settle();
      action('viewer.print').click();
      await settle();

      // The race, made deterministic: the step and the picture's arrival in one task, and the
      // print's remaining steps (microtasks) run before any change detection could cancel it.
      button('Next file').click();
      fetch.next(new Blob(['jpg'], { type: 'image/jpeg' }));
      fetch.complete();
      for (let turn = 0; turn < 200 && !finished; turn += 1) await Promise.resolve();
      expect(finished, 'the print should finish within the task').toBe(true);
      // Load-bearing: a's picture is not printed with b on screen, and no sheet is left behind.
      expect(print).not.toHaveBeenCalled();
      expect(document.querySelector('.lib-viewer-print')).toBeNull();
    });

    it('cancels the print being prepared when Print is pressed again', async () => {
      const subscribed: Subject<void>[] = [];
      printer.print.mockImplementation(() => {
        const job = new Subject<void>();
        subscribed.push(job);
        return job;
      });
      await open([picture('a')]);
      stage()?.layoutChange.emit(ready(false));
      await settle();
      action('viewer.print').click();
      action('viewer.print').click();
      await settle();
      expect(subscribed).toHaveLength(2);
      expect(subscribed[0].observed).toBe(false);
      expect(subscribed[1].observed).toBe(true);
    });

    it('moves into More actions at 720px or narrower, with Full screen and Copy link', async () => {
      await open([file('a')]);
      const bar = fixture.debugElement.query(By.directive(NxsViewerTitleBarComponent))
        .componentInstance as NxsViewerTitleBarComponent;
      expect(bar.overflowWhenNarrow()).toEqual([
        'viewer.fullscreen',
        'viewer.copyLink',
        'viewer.print',
      ]);
    });
  });

  describe('More actions', () => {
    let registry: ExtensionActionRegistry;
    let registration: ExtensionActionRegistration | null;
    let runs: { id: string; context: ExtensionRuleContext }[];

    /** Registers a handler for each ID, as Browse does while mounted; `run` is what they do. */
    function register(
      ids: readonly string[] = HEADER_IDS,
      run: (id: string, context: ExtensionRuleContext) => void = () => undefined,
    ): void {
      const handlers: Record<string, ExtensionActionHandler> = {};
      for (const id of ids) {
        handlers[id] = {
          execute: (context) => {
            runs.push({ id, context });
            run(id, context);
          },
        };
      }
      registration = registry.registerPackaged(handlers);
    }

    /** The entries the title bar puts in More actions, in order. */
    function menu(): readonly NxsToolbarAction[] {
      const bar = fixture.debugElement.query(By.directive(NxsViewerTitleBarComponent))
        .componentInstance as NxsViewerTitleBarComponent;
      return bar.actions().filter((entry) => entry.overflow);
    }
    const menuIds = () => menu().map((entry) => entry.id);

    /** Opens More actions and chooses the entry, as a user does. */
    async function choose(id: string): Promise<void> {
      (
        el().querySelector('nxs-viewer-title-bar .nxs-document-toolbar__more') as HTMLElement
      ).click();
      await settle();
      const item = document.querySelector(`.mat-mdc-menu-panel [data-action-id="${id}"]`);
      expect(item, `${id} should be in the open menu`).not.toBeNull();
      (item as HTMLElement).click();
      await settle();
    }

    beforeEach(() => {
      registry = TestBed.inject(ExtensionActionRegistry);
      registration = null;
      runs = [];
    });

    afterEach(() => registration?.unregister());

    it('is the header menu for the file, in its order and groups, less what the viewer leaves out', async () => {
      register();
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      await open([file('a')]);

      expect(menuIds()).toEqual([
        'app.headerActions.startProcess',
        'app.headerActions.favorite',
        'app.headerActions.edit',
        'app.headerActions.rename',
        'app.headerActions.lock',
        'app.headerActions.addToClipboard',
        'app.headerActions.move',
        'app.headerActions.copy',
        'app.headerActions.export',
        'app.headerActions.delete',
        'app.headerActions.information',
        'app.headerActions.manageVersions',
        'app.headerActions.permissions',
        'app.headerActions.history',
        'app.headerActions.share',
        'app.headerActions.subscribe',
      ]);
      // Load-bearing negative: each exclusion is absent.
      for (const id of VIEWER_MENU_EXCLUDED_ACTIONS) {
        expect(menuIds()).not.toContain(id);
      }
      // Add to Clipboard sits with Move, Copy and Delete, as in the header.
      const groupOf = (id: string) => menu().find((entry) => entry.id === id)?.group;
      expect(groupOf('app.headerActions.addToClipboard')).toBe('header.organise');
      expect(groupOf('app.headerActions.move')).toBe('header.organise');
      // Export moved to the organise group with the header (#857).
      expect(groupOf('app.headerActions.export')).toBe('header.organise');
      // Information is the first of the manage group, as in the header.
      expect(groupOf('app.headerActions.information')).toBe('header.manage');
      // The header's groups draw the dividers: work | organise | manage.
      expect(new Set(menu().map((entry) => entry.group))).toEqual(
        new Set(['header.work', 'header.organise', 'header.manage']),
      );
      // Favourite is a toggle, unpressed for a document that is not a favourite.
      expect(menu().find((entry) => entry.id === 'app.headerActions.favorite')?.pressed).toBe(
        false,
      );
    });

    it('hides what the user may not do, as the header does', async () => {
      register();
      detail.getFullDocument.mockImplementation((uid: string) =>
        of(full(uid, { contextParameters: { permissions: ['Read'] } })),
      );
      await open([file('a')]);
      expect(menuIds()).toContain('app.headerActions.favorite');
      for (const id of [
        'app.headerActions.edit',
        'app.headerActions.rename',
        'app.headerActions.lock',
        'app.headerActions.move',
        'app.headerActions.delete',
      ]) {
        expect(menuIds(), `${id} needs a right the user lacks`).not.toContain(id);
      }
    });

    /** The viewer's own document actions, with what each run is given recorded instead. */
    function ownActions(): { id: string; context: ExtensionRuleContext }[] {
      const own = fixture.debugElement.injector.get(ViewerDocumentActions);
      const ran: { id: string; context: ExtensionRuleContext }[] = [];
      const real = own.handler.bind(own);
      vi.spyOn(own, 'handler').mockImplementation((id) =>
        real(id) ? { execute: (context) => ran.push({ id, context }) } : undefined,
      );
      return ran;
    }

    describe('a file in the trash or a version (NXSAT-933, NXSAT-934)', () => {
      const notice = (): HTMLElement | null => el().querySelector('.lib-viewer-host__notice');
      const restore = (): HTMLButtonElement | null =>
        el().querySelector('.lib-viewer-host__notice .lib-viewer-host__restore');

      it('shows a file that is not in the trash with no banner and its More actions (control)', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);
        expect(notice()).toBeNull();
        expect(menuIds().length).toBeGreaterThan(0);
      });

      it('says a file is in the trash, offers Restore to a user who may change it, and no More actions', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: true })),
        );
        await open([file('a', { isTrashed: true })]);
        // Load-bearing: the trashed file opened with nothing to say so, and its actions on offer.
        expect(notice()?.textContent).toContain('This file is in the trash.');
        // Its text after the icon's ligature.
        expect(restore()?.textContent?.trim()).toMatch(/\bRestore$/);
        expect(menuIds()).toEqual([]);
        // What it keeps: the viewer's own actions, which only read the file.
        expect(action('viewer.download')).not.toBeNull();
        expect(action('viewer.properties')).not.toBeNull();
      });

      it('offers no Restore to a user who may only read the file', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: true, contextParameters: { permissions: ['Read'] } })),
        );
        await open([file('a', { isTrashed: true })]);
        expect(notice()?.textContent).toContain('This file is in the trash.');
        expect(restore()).toBeNull();
      });

      it('restores the file, reads it again and drops the banner once it is back', async () => {
        register();
        let trashed = true;
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: trashed })),
        );
        detail.restoreFromTrash.mockImplementation(() => {
          trashed = false;
          return of(full('a'));
        });
        await open([file('a', { isTrashed: true })]);
        restore()?.click();
        await settle();
        expect(detail.restoreFromTrash).toHaveBeenCalledWith('a');
        expect(notice()).toBeNull();
        expect(menuIds().length).toBeGreaterThan(0);
        expect(el().textContent).toContain('Restored “a.pdf” from the trash.');
      });

      it('says so when the restore fails, and keeps the banner', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: true })),
        );
        detail.restoreFromTrash.mockReturnValue(throwError(() => new Error('refused')));
        await open([file('a', { isTrashed: true })]);
        restore()?.click();
        await settle();
        expect(el().textContent).toContain('“a.pdf” could not be restored.');
        expect(notice()?.textContent).toContain('This file is in the trash.');
        expect(restore()?.disabled).toBe(false);
      });

      it('offers no Restore that would do nothing while another file’s restore is still running', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: true })),
        );
        const pending = new Subject<unknown>();
        detail.restoreFromTrash.mockReturnValue(pending);
        await open([file('a', { isTrashed: true })]);
        restore()?.click();
        await settle();
        launcher.close();
        await settle();
        await open([file('b', { isTrashed: true })]);
        // Load-bearing: B's Restore was enabled, and pressing it did nothing while A's ran.
        expect(restore()?.disabled).toBe(true);
        pending.next(full('a'));
        pending.complete();
        await settle();
        expect(restore()?.disabled).toBe(false);
      });

      it('says how a restore went only over the file it was for', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: true })),
        );
        for (const answer of ['restored', 'failed'] as const) {
          const pending = new Subject<unknown>();
          detail.restoreFromTrash.mockReturnValue(pending);
          await open([file('a', { isTrashed: true })]);
          restore()?.click();
          await settle();
          launcher.close();
          await settle();
          await open([file('b')]);
          if (answer === 'restored') pending.next(full('a'));
          else pending.error(new Error('refused'));
          await settle();
          // Load-bearing: A's result was said over B.
          expect(el().textContent, answer).not.toContain('a.pdf” from the trash');
          expect(el().textContent, answer).not.toContain('“a.pdf” could not be restored');
          launcher.close();
          await settle();
        }
      });

      it('names the version on screen, read-only, with no More actions', async () => {
        register();
        const version = {
          isVersion: true,
          properties: { ...file('a').properties, 'uid:major_version': 1, 'uid:minor_version': 2 },
        };
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid, version)));
        await open([file('a', version)]);
        expect(notice()?.textContent).toContain('You are viewing version 1.2. It is read-only.');
        expect(el().querySelector('.lib-viewer-host__restore')).toBeNull();
        expect(menuIds()).toEqual([]);
      });
    });

    /** Browse's More actions for a file the user may change: what every page offers now. */
    const BROWSE_MENU = [
      'app.headerActions.startProcess',
      'app.headerActions.favorite',
      'app.headerActions.edit',
      'app.headerActions.rename',
      'app.headerActions.lock',
      'app.headerActions.addToClipboard',
      'app.headerActions.move',
      'app.headerActions.copy',
      'app.headerActions.export',
      'app.headerActions.delete',
      'app.headerActions.information',
      'app.headerActions.manageVersions',
      'app.headerActions.permissions',
      'app.headerActions.history',
      'app.headerActions.share',
      'app.headerActions.subscribe',
    ];

    it('is Browse’s menu on a page that registers no handler: the dashboard, Search, a drawer', async () => {
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      await open([file('a')]);
      expect(menuIds()).toEqual(BROWSE_MENU);

      // The same entries while Browse's handlers are registered, and after they are withdrawn.
      register();
      await settle();
      expect(menuIds()).toEqual(BROWSE_MENU);
      registration?.unregister();
      registration = null;
      await settle();
      expect(menuIds()).toEqual(BROWSE_MENU);
    });

    it('still hides what the user may not do on such a page, by the header’s rules', async () => {
      detail.getFullDocument.mockImplementation((uid: string) =>
        of(full(uid, { contextParameters: { permissions: ['Read'] } })),
      );
      await open([file('a')]);
      for (const id of [
        'app.headerActions.edit',
        'app.headerActions.rename',
        'app.headerActions.lock',
        'app.headerActions.move',
        'app.headerActions.delete',
      ]) {
        expect(menuIds(), `${id} needs a right the user lacks`).not.toContain(id);
      }
      expect(menuIds()).toContain('app.headerActions.favorite');
    });

    it('runs its own action on the file on screen when no handler is registered', async () => {
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      const files = [file('a'), file('b')];
      await open(files, files[0]);
      const ran = ownActions();
      button('Next file').click();
      await settle();

      await choose('app.headerActions.rename');
      expect(ran).toHaveLength(1);
      expect(ran[0].id).toBe('app.headerActions.rename');
      expect(ran[0].context.document?.uid).toBe('b');
      expect(ran[0].context.selectionCount).toBe(1);
    });

    it('tells its own action whether the file it was asked for is still on screen', async () => {
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      const files = [file('a'), file('b')];
      await open(files, files[0]);
      const own = fixture.debugElement.injector.get(ViewerDocumentActions);
      const asked: (() => boolean)[] = [];
      vi.spyOn(own, 'handler').mockImplementation((_id, onScreen) => {
        if (onScreen) asked.push(onScreen);
        return { execute: () => undefined };
      });

      await choose('app.headerActions.rename');
      expect(asked).toHaveLength(1);
      const [stillOnScreen] = asked;
      expect(stillOnScreen()).toBe(true);
      // Stepped to another file: the host is the same, the file is not.
      button('Next file').click();
      await settle();
      expect(stillOnScreen()).toBe(false);

      // Asked for again, then the viewer closed: the host stays mounted in the shell.
      await choose('app.headerActions.rename');
      const onB = asked[1];
      expect(onB()).toBe(true);
      launcher.close();
      await settle();
      expect(onB()).toBe(false);
      // Opened again on the same file: another session, not the one the action was asked in.
      await open(files, files[1]);
      expect(onB()).toBe(false);
    });

    it('runs a registered handler first — the page’s or a customer’s — and not its own', async () => {
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      await open([file('a')]);
      const ran = ownActions();
      register(['app.headerActions.rename']);
      await settle();

      await choose('app.headerActions.rename');
      expect(runs.map((run) => run.id)).toEqual(['app.headerActions.rename']);
      expect(ran).toEqual([]);

      // Withdrawn (the page destroyed): its own answers again.
      registration?.unregister();
      registration = null;
      await settle();
      await choose('app.headerActions.rename');
      expect(ran.map((run) => run.id)).toEqual(['app.headerActions.rename']);
    });

    it('offers a customer entry only while a handler for it is registered', async () => {
      TestBed.inject(ExtensionSlotRegistry).register(EXTENSION_SLOTS.headerActions, [
        { id: 'acme.headerActions.stamp', label: 'Stamp', icon: 'pin', order: 455, overflow: true },
      ]);
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      await open([file('a')]);
      expect(menuIds()).not.toContain('acme.headerActions.stamp');

      register(['acme.headerActions.stamp']);
      await settle();
      expect(menuIds()).toContain('acme.headerActions.stamp');
    });

    it('runs the chosen entry’s handler on the file on screen, with its state', async () => {
      register();
      detail.getFullDocument.mockImplementation((uid: string) =>
        of(
          full(uid, {
            contextParameters: { permissions: WRITE, favorites: { isFavorite: uid === 'b' } },
          }),
        ),
      );
      const files = [file('a'), file('b')];
      await open(files, files[0]);
      button('Next file').click();
      await settle();
      expect(menu().find((entry) => entry.id === 'app.headerActions.favorite')?.pressed).toBe(true);

      await choose('app.headerActions.favorite');
      expect(runs).toHaveLength(1);
      expect(runs[0].id).toBe('app.headerActions.favorite');
      expect(runs[0].context.document?.uid).toBe('b');
      expect(runs[0].context.selectionCount).toBe(1);
      expect(runs[0].context.flags['favorite']).toBe(true);
    });

    describe('Permissions', () => {
      let opened: unknown[];

      beforeEach(() => {
        opened = [];
        vi.spyOn(MatDialog.prototype, 'open').mockImplementation(((component: unknown) => {
          opened.push(component);
          return { afterClosed: () => of(false) };
        }) as never);
      });

      it('opens the Permissions screen over the viewer though Browse’s handler is registered', async () => {
        // Browse registers its packaged handlers while mounted; its Permissions opens the document
        // page, which would close the viewer.
        register();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);

        await choose('app.headerActions.permissions');

        // Load-bearing: the viewer's screen opens, Browse's handler does not run, no navigation.
        expect(opened).toEqual([ViewerPermissionsScreenComponent]);
        expect(runs.map((run) => run.id)).not.toContain('app.headerActions.permissions');
        expect(navigate).not.toHaveBeenCalled();
      });

      it('opens the History screen over the viewer though Browse’s handler is registered', async () => {
        register();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);

        await choose('app.headerActions.history');

        expect(opened).toEqual([ViewerPermissionsScreenComponent]);
        expect(runs.map((run) => run.id)).not.toContain('app.headerActions.history');
        expect(navigate).not.toHaveBeenCalled();
      });

      it('runs a customer’s Permissions handler instead of the viewer’s screen', async () => {
        register();
        const customer: ExtensionRuleContext[] = [];
        const override = registry.register({
          'app.headerActions.permissions': { execute: (context) => customer.push(context) },
        });
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);

        await choose('app.headerActions.permissions');
        override.unregister();

        expect(customer.map((context) => context.document?.uid)).toEqual(['a']);
        expect(opened).toEqual([]);
      });
    });

    describe('Add to collection', () => {
      let opened: { component: unknown; data: unknown }[];
      let closeWith: boolean | undefined;

      beforeEach(() => {
        opened = [];
        closeWith = true;
        TestBed.inject(ExtensionComponentRegistry).register({
          [VIEWER_ADD_TO_COLLECTION_DIALOG_ID]: StubCollectionPickerComponent,
        });
        vi.spyOn(MatDialog.prototype, 'open').mockImplementation(((
          component: unknown,
          config?: { data?: unknown },
        ) => {
          opened.push({ component, data: config?.data });
          return { afterClosed: () => of(closeWith) };
        }) as never);
      });

      it('offers an external share recipient no More actions, picker registered (NXSAT-931)', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        const rules = TestBed.inject(ExtensionRuleContextService);
        rules.username.set('jdoe');
        await open([file('a')], file('a'));
        // The control: the same viewer, picker and handlers offer it to a signed-in user.
        expect(menuIds()).toContain('app.headerActions.addToCollection');

        rules.username.set('transient/guest@example.com');
        await settle();
        // Load-bearing: the recipient was offered Add to collection, Start Process, Share and the
        // rest, which a read-only recipient cannot use.
        expect(menuIds()).toEqual([]);
        expect(el().querySelector('nxs-viewer-title-bar .nxs-document-toolbar__more')).toBeNull();
        // What the recipient keeps: the viewer's own actions.
        expect(action('viewer.download')).not.toBeNull();
        expect(action('viewer.properties')).not.toBeNull();
      });

      it('opens the picker for the file on screen, not the page’s selection', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        const files = [file('a'), file('b')];
        await open(files, files[0]);
        button('Next file').click();
        await settle();
        const updated = vi.spyOn(TestBed.inject(DocumentChanges), 'updated');

        expect(menuIds()).toContain('app.headerActions.addToCollection');
        await choose('app.headerActions.addToCollection');

        // Load-bearing: b, on screen, goes to the picker; not a, Browse's active row.
        expect(opened).toEqual([
          {
            component: StubCollectionPickerComponent,
            data: { documents: [{ id: 'b', title: 'b.pdf' }] },
          },
        ]);
        // Negative: the selection bar's handler, which takes the page's targets, does not run.
        expect(runs.map((run) => run.id)).not.toContain('app.bulkActions.addToCollection');
        // The picker changed something: the viewer reads b again, so its Collections show it.
        expect(updated).toHaveBeenCalledWith('b');
      });

      it('reads the file again when the picker is dismissed with Escape after a change', async () => {
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);
        // Escape or a click outside closes the picker with nothing, after its changes are made.
        closeWith = undefined;
        const updated = vi.spyOn(TestBed.inject(DocumentChanges), 'updated');

        await choose('app.headerActions.addToCollection');
        expect(updated).toHaveBeenCalledWith('a');
      });

      it('reads nothing again when the picker closes having changed nothing', async () => {
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);
        closeWith = false;
        const updated = vi.spyOn(TestBed.inject(DocumentChanges), 'updated');

        await choose('app.headerActions.addToCollection');

        expect(opened.length).toBe(1);
        expect(updated).not.toHaveBeenCalled();
      });

      it('opens no picker for a document Nuxeo refuses as a member', async () => {
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { facets: ['NotCollectionMember'] })),
        );
        await open([file('a')]);

        await choose('app.headerActions.addToCollection');

        expect(opened).toEqual([]);
      });
    });

    describe('Add to Clipboard', () => {
      const stored = (): unknown =>
        JSON.parse(localStorage.getItem(CLIPBOARD_STORAGE_KEY) ?? '[]') as unknown;
      const note = () => el().querySelector('[role="status"]')?.textContent ?? '';

      beforeEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));
      afterEach(() => localStorage.removeItem(CLIPBOARD_STORAGE_KEY));

      it('adds the file on screen, not the page’s selection, and names it in the note', async () => {
        register();
        // A title that looks like markup: the note must show it as text.
        const title = (uid: string) => (uid === 'b' ? '<i>Claim</i> b.pdf' : `${uid}.pdf`);
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { title: title(uid) })),
        );
        const files = [file('a'), file('b')];
        await open(files, files[0]);
        button('Next file').click();
        await settle();

        await choose('app.headerActions.addToClipboard');
        // b, on screen; not a, which opened the viewer and is Browse's active row.
        expect(stored()).toEqual([{ uid: 'b', title: '<i>Claim</i> b.pdf', type: 'File' }]);
        // Load-bearing negative: the selection bar's handler, which adds the page's targets, is
        // not run.
        expect(runs.map((run) => run.id)).not.toContain('app.bulkActions.addToClipboard');
        // NXSAT-868's wording, with the file's title, as text and not as markup.
        expect(note()).toBe('Added “<i>Claim</i> b.pdf” to the clipboard.');
        expect(el().querySelector('[role="status"] i')).toBeNull();
      });

      describe('Undo', () => {
        const undo = () => el().querySelector<HTMLButtonElement>('.nxs-viewer__note-action');

        it('offers Undo after an add, named for the file, and Undo takes off only that file', async () => {
          register();
          // Another file the user put on the clipboard earlier: Undo must leave it there.
          localStorage.setItem(
            CLIPBOARD_STORAGE_KEY,
            JSON.stringify([{ uid: 'x', title: 'x.pdf', type: 'File' }]),
          );
          detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
          await open([file('a')]);
          await choose('app.headerActions.addToClipboard');
          expect(stored()).toEqual([
            { uid: 'x', title: 'x.pdf', type: 'File' },
            { uid: 'a', title: 'a.pdf', type: 'File' },
          ]);
          expect(undo()?.textContent?.trim()).toBe('Undo');
          expect(undo()?.getAttribute('aria-label')).toBe('Undo adding “a.pdf” to the clipboard');

          const changed = vi.fn();
          window.addEventListener('clipboard-changed', changed);
          try {
            undo()?.click();
            await settle();
          } finally {
            window.removeEventListener('clipboard-changed', changed);
          }
          // Load-bearing: only a is removed, x stays, and the Clipboard drawer is told.
          expect(stored()).toEqual([{ uid: 'x', title: 'x.pdf', type: 'File' }]);
          expect(changed).toHaveBeenCalledTimes(1);
          expect(note()).toBe('Removed “a.pdf” from the clipboard.');
          expect(undo()).toBeNull();
          // Focus is back inside the viewer, not lost to the page behind.
          expect(el().querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(
            true,
          );
        });

        it('offers no Undo when storage refused the add', async () => {
          register();
          detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
          await open([file('a')]);
          vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          });
          try {
            await choose('app.headerActions.addToClipboard');
          } finally {
            vi.mocked(Storage.prototype.setItem).mockRestore();
          }
          expect(undo()).toBeNull();
        });

        it('says so when storage refuses the removal, and claims nothing removed', async () => {
          register();
          detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
          await open([file('a')]);
          await choose('app.headerActions.addToClipboard');
          vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          });
          try {
            undo()?.click();
            await settle();
          } finally {
            vi.mocked(Storage.prototype.setItem).mockRestore();
          }
          expect(note()).toBe('“a.pdf” could not be removed from the clipboard.');
          expect(stored()).toEqual([{ uid: 'a', title: 'a.pdf', type: 'File' }]);
        });
      });

      describe('Remove from Clipboard', () => {
        const entry = (id: string) => menu().find((candidate) => candidate.id === id);

        it('takes Add’s place while the file is on the clipboard, and removes only that file', async () => {
          register();
          localStorage.setItem(
            CLIPBOARD_STORAGE_KEY,
            JSON.stringify([
              { uid: 'x', title: 'x.pdf', type: 'File' },
              { uid: 'a', title: 'a.pdf', type: 'File' },
            ]),
          );
          detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
          await open([file('a')]);
          const ids = menuIds();
          // Load-bearing: Remove where Add is (before Move), and no Add beside it.
          expect(ids).not.toContain('app.headerActions.addToClipboard');
          expect(ids.indexOf('viewer.removeFromClipboard')).toBe(
            ids.indexOf('app.headerActions.move') - 1,
          );
          expect(entry('viewer.removeFromClipboard')).toMatchObject({
            label: 'Remove from Clipboard',
            icon: 'content_paste_off',
            group: entry('app.headerActions.move')?.group,
          });

          const changed = vi.fn();
          window.addEventListener('clipboard-changed', changed);
          try {
            await choose('viewer.removeFromClipboard');
          } finally {
            window.removeEventListener('clipboard-changed', changed);
          }
          expect(stored()).toEqual([{ uid: 'x', title: 'x.pdf', type: 'File' }]);
          expect(changed).toHaveBeenCalledTimes(1);
          expect(note()).toBe('Removed “a.pdf” from the clipboard.');
          // The menu follows the clipboard: Add again.
          expect(menuIds()).toContain('app.headerActions.addToClipboard');
          expect(menuIds()).not.toContain('viewer.removeFromClipboard');
          // Negative: the selection bar's handler is not run.
          expect(runs.map((run) => run.id)).toEqual([]);
        });

        it('becomes Remove once the file is added, and follows a change made elsewhere', async () => {
          register();
          detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
          await open([file('a')]);
          await choose('app.headerActions.addToClipboard');
          expect(menuIds()).toContain('viewer.removeFromClipboard');
          expect(menuIds()).not.toContain('app.headerActions.addToClipboard');

          // The Clipboard drawer empties it: this view is told, and offers Add again.
          localStorage.setItem(CLIPBOARD_STORAGE_KEY, '[]');
          window.dispatchEvent(new Event('clipboard-changed'));
          await settle();
          expect(menuIds()).toContain('app.headerActions.addToClipboard');

          // Another tab adds it: the browser's storage event.
          localStorage.setItem(
            CLIPBOARD_STORAGE_KEY,
            JSON.stringify([{ uid: 'a', title: 'a.pdf', type: 'File' }]),
          );
          window.dispatchEvent(new StorageEvent('storage', { key: CLIPBOARD_STORAGE_KEY }));
          await settle();
          expect(menuIds()).toContain('viewer.removeFromClipboard');

          // Negative: another key's change reads nothing.
          localStorage.setItem(CLIPBOARD_STORAGE_KEY, '[]');
          window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
          await settle();
          expect(menuIds()).toContain('viewer.removeFromClipboard');
        });

        it('says so when storage refuses the removal, and keeps Remove', async () => {
          register();
          localStorage.setItem(
            CLIPBOARD_STORAGE_KEY,
            JSON.stringify([{ uid: 'a', title: 'a.pdf', type: 'File' }]),
          );
          detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
          await open([file('a')]);
          vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          });
          try {
            await choose('viewer.removeFromClipboard');
          } finally {
            vi.mocked(Storage.prototype.setItem).mockRestore();
          }
          expect(note()).toBe('“a.pdf” could not be removed from the clipboard.');
          expect(stored()).toEqual([{ uid: 'a', title: 'a.pdf', type: 'File' }]);
          expect(menuIds()).toContain('viewer.removeFromClipboard');
        });

        it('is hidden for a trashed file on the clipboard, as Add is', async () => {
          register();
          localStorage.setItem(
            CLIPBOARD_STORAGE_KEY,
            JSON.stringify([{ uid: 'a', title: 'a.pdf', type: 'File' }]),
          );
          detail.getFullDocument.mockImplementation((uid: string) =>
            of(full(uid, { isTrashed: true })),
          );
          await open([file('a', { isTrashed: true })]);
          expect(menuIds()).not.toContain('viewer.removeFromClipboard');
          expect(menuIds()).not.toContain('app.headerActions.addToClipboard');
        });
      });

      it('says the file could not be added when storage refuses it, and claims no addition', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
        await open([file('a')]);
        const changed = vi.fn();
        window.addEventListener('clipboard-changed', changed);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        });
        try {
          await choose('app.headerActions.addToClipboard');
        } finally {
          vi.mocked(Storage.prototype.setItem).mockRestore();
          window.removeEventListener('clipboard-changed', changed);
        }
        // Load-bearing: the failure is said, and no "Added" note or clipboard change claims otherwise.
        expect(note()).toBe('“a.pdf” could not be added to the clipboard.');
        expect(changed).not.toHaveBeenCalled();
        expect(stored()).toEqual([]);
      });

      it('is hidden for a trashed file, as in the Trash’s header', async () => {
        register();
        detail.getFullDocument.mockImplementation((uid: string) =>
          of(full(uid, { isTrashed: true })),
        );
        await open([file('a', { isTrashed: true })]);
        expect(menuIds()).not.toContain('app.headerActions.addToClipboard');
      });
    });

    it('opens the viewer’s Properties from Information, and never runs Browse’s handler', async () => {
      register();
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      await open([file('a')]);
      const propertiesOpen = () => action('viewer.properties').getAttribute('aria-pressed');
      // Properties opens with each session; the user closes it.
      action('viewer.properties').click();
      await settle();
      expect(propertiesOpen()).toBe('false');

      await choose('app.headerActions.information');
      expect(propertiesOpen()).toBe('true');
      // Load-bearing negative: Browse's handler would open its details panel behind the viewer.
      expect(runs.map((run) => run.id)).not.toContain('app.headerActions.information');

      // A command, not a toggle: chosen again, it leaves the panel open.
      await choose('app.headerActions.information');
      expect(propertiesOpen()).toBe('true');
    });

    it('hides Information for a trashed file, as the header’s rule does', async () => {
      register();
      detail.getFullDocument.mockImplementation((uid: string) =>
        of(full(uid, { isTrashed: true })),
      );
      await open([file('t', { isTrashed: true })]);
      expect(menuIds()).not.toContain('app.headerActions.information');
    });

    /** The built-in toggles whose state only the full read gives. */
    const READ_STATE = [
      'app.headerActions.favorite',
      'app.headerActions.subscribe',
      'app.headerActions.lock',
      'app.headerActions.unlock',
    ];

    it('leaves out the toggles whose state a failed read left unknown, and enables the rest', async () => {
      register();
      let fail = true;
      detail.getFullDocument.mockImplementation((uid: string) =>
        fail ? throwError(() => new Error('read failed')) : of(full(uid)),
      );
      // As a real listing has it: the permissions enricher, and no lock fields (a listing does not
      // ask for `fetch-document: lock`), so the file looks unlocked whoever holds its lock.
      const listed = file('a', { contextParameters: { permissions: WRITE } });
      await open([listed]);
      const entry = (id: string) => menu().find((candidate) => candidate.id === id);

      // Load-bearing: the file is no longer marked as being read, so nothing is held busy …
      await choose('app.headerActions.share');
      expect(runs.at(-1)?.context.flags['busy.target']).toBe(false);
      // … what the listing's permissions allow is offered (Rename needs Write) …
      expect(entry('app.headerActions.rename')?.disabled).toBe(false);
      // … and Favourite, Notify Me, Lock and Unlock, whose state is not known, are not offered
      // with a guess: an enabled Lock on a file someone else has locked would be wrong.
      for (const id of READ_STATE) expect(menuIds(), id).not.toContain(id);

      // The read succeeds on the next try (an action changed the file): the toggles come back.
      fail = false;
      TestBed.inject(DocumentChanges).updated('a');
      await settle();
      expect(entry('app.headerActions.favorite')?.disabled).toBe(false);
      expect(entry('app.headerActions.favorite')?.pressed).toBe(false);
      expect(entry('app.headerActions.lock')?.disabled).toBe(false);
    });

    it('does not show the state from before an action when reading it again fails', async () => {
      register();
      let fail = false;
      detail.getFullDocument.mockImplementation((uid: string) =>
        fail
          ? throwError(() => new Error('read failed'))
          : of(
              full(uid, {
                contextParameters: { permissions: WRITE, favorites: { isFavorite: false } },
              }),
            ),
      );
      await open([file('a')]);
      expect(menu().find((entry) => entry.id === 'app.headerActions.favorite')?.pressed).toBe(
        false,
      );

      // Favourite succeeded (the file is a favourite now), and reading it again fails: the held
      // read says "not a favourite", which is from before the action.
      fail = true;
      TestBed.inject(DocumentChanges).updated('a');
      await settle();
      for (const id of READ_STATE) expect(menuIds(), id).not.toContain(id);
      // The name and location still come from the last read.
      expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe('a.pdf');
    });

    it('keeps a customer toggle whose state does not come from the read', async () => {
      TestBed.inject(ExtensionSlotRegistry).register(EXTENSION_SLOTS.headerActions, [
        {
          id: 'acme.headerActions.pin',
          label: 'Pin',
          icon: 'pin',
          order: 455,
          overflow: true,
          pressedRule: 'app.rules.isNotTrashed',
        },
      ]);
      register([...HEADER_IDS, 'acme.headerActions.pin']);
      detail.getFullDocument.mockImplementation(() => throwError(() => new Error('read failed')));
      await open([file('a', { contextParameters: { permissions: WRITE } })]);
      const pin = menu().find((entry) => entry.id === 'acme.headerActions.pin');
      expect(pin?.pressed).toBe(true);
      expect(menuIds()).not.toContain('app.headerActions.favorite');
    });

    it('disables the toggles while a favourite, lock or subscription change is in flight', async () => {
      register();
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      await open([file('a')]);
      const changes = TestBed.inject(DocumentChanges);
      const entry = (id: string) => menu().find((candidate) => candidate.id === id);
      expect(entry('app.headerActions.favorite')?.disabled).toBe(false);

      // Browse refuses a second toggle until the first has finished: the viewer says so by
      // disabling them, whichever document the change is for.
      changes.begin('elsewhere');
      await settle();
      expect(entry('app.headerActions.favorite')?.disabled).toBe(true);
      expect(entry('app.headerActions.lock')?.disabled).toBe(true);
      expect(entry('app.headerActions.subscribe')?.disabled).toBe(true);

      changes.end('elsewhere');
      await settle();
      expect(entry('app.headerActions.favorite')?.disabled).toBe(false);
      expect(entry('app.headerActions.lock')?.disabled).toBe(false);
    });

    it('reads the file again after an action changed it: a rename shows in the title', async () => {
      const changes = TestBed.inject(DocumentChanges);
      let title = 'a.pdf';
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid, { title })));
      register(HEADER_IDS, (id, context) => {
        if (id !== 'app.headerActions.rename' || !context.document) return;
        title = 'Renamed.pdf';
        changes.updated(context.document.uid);
      });
      await open([file('a')]);
      const reads = detail.getFullDocument.mock.calls.length;
      const shownDoc = stage()?.document();

      await choose('app.headerActions.rename');
      expect(detail.getFullDocument.mock.calls.length).toBe(reads + 1);
      expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe(
        'Renamed.pdf',
      );
      // The stage is not reloaded for a change of name.
      expect(stage()?.document()).toBe(shownDoc);
    });

    it('steps to the next file when the one on screen is trashed, the previous at the end, and closes on the last', async () => {
      const changes = TestBed.inject(DocumentChanges);
      register(HEADER_IDS, (id, context) => {
        if (id === 'app.headerActions.delete' && context.document) {
          changes.removed(context.document.uid);
        }
      });
      detail.getFullDocument.mockImplementation((uid: string) => of(full(uid)));
      const files = [file('a'), file('b'), file('c')];
      await open(files, files[1]);
      const close = vi.spyOn(launcher, 'close');

      await choose('app.headerActions.delete');
      // b is gone: c, which followed it, is on screen, and the viewer counts two files.
      expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe('c.pdf');
      expect(viewerOf().count()).toBe(2);
      expect(stage()?.document().uid).toBe('c');
      // At the same index as b: only the key tells the viewer it is a new file, to start again.
      expect(viewerOf().index()).toBe(1);
      expect(viewerOf().fileKey()).toBe('c');

      await choose('app.headerActions.delete');
      // c was the last: a, before it, is on screen.
      expect(el().querySelector('nxs-viewer-title-bar h2')?.textContent?.trim()).toBe('a.pdf');
      expect(viewerOf().count()).toBe(1);
      expect(viewerOf().fileKey()).toBe('a');

      await choose('app.headerActions.delete');
      expect(close).toHaveBeenCalledWith(launcher.session()?.id ?? expect.anything());
      await settle();
      expect(viewer()).toBeNull();
    });

    it('keeps the file on screen, and its key, when a file before it is removed', async () => {
      const changes = TestBed.inject(DocumentChanges);
      const files = [file('a'), file('b'), file('c')];
      await open(files, files[1]);
      expect(viewerOf().fileKey()).toBe('b');
      changes.removed('a');
      await settle();
      // b moves down to index 0; the same key tells the viewer to keep its zoom and rotations.
      expect(viewerOf().index()).toBe(0);
      expect(viewerOf().fileKey()).toBe('b');
      expect(stage()?.document().uid).toBe('b');
    });

    it('ignores the removal of a file it is not showing among its own', async () => {
      const changes = TestBed.inject(DocumentChanges);
      const files = [file('a'), file('b')];
      await open(files, files[0]);
      changes.removed('elsewhere');
      await settle();
      expect(viewerOf().count()).toBe(2);
    });

    it('closes when an action takes the user to another page', async () => {
      await open([file('a')]);
      await TestBed.inject(Router).navigateByUrl('/doc/a?open=versions');
      await settle();
      expect(viewer()).toBeNull();
    });
  });

  describe('Source document of a published copy', () => {
    /** A published copy in a section, as Nuxeo lists it: a proxy naming its live source. */
    const published = (uid: string, source = 'live-1'): NuxeoDocument =>
      file(uid, {
        path: `/default-domain/sections/Board/${uid}`,
        isProxy: true,
        proxyTargetId: `${source}-version`,
        versionableId: source,
      });
    const source = (uid = 'live-1'): NuxeoDocument =>
      file(uid, { title: 'Board pack (working copy)' });
    /** The value of the Properties panel's Source document row, or `null` when there is none. */
    const sourceRow = (): HTMLElement | null => {
      const row = [...el().querySelectorAll<HTMLElement>('.nxs-properties-panel__row')].find(
        (node) =>
          node.querySelector('.nxs-properties-panel__label')?.textContent?.trim() ===
          'Source document',
      );
      return (row?.querySelector('dd') as HTMLElement | null) ?? null;
    };

    it('links a published copy to its source when the user can read it', async () => {
      detail.getPublishedSource.mockReturnValue(of(source()));
      await open([published('p')]);
      expect(detail.getPublishedSource).toHaveBeenCalledWith('live-1');
      expect(sourceRow()?.querySelector('button')?.textContent?.trim()).toBe(
        'Board pack (working copy)',
      );
    });

    it('opens the source on its document page, as Browse opens a document, and closes', async () => {
      detail.getPublishedSource.mockReturnValue(of(source()));
      await open([published('p')]);
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate');
      sourceRow()?.querySelector('button')?.click();
      await settle();
      expect(navigate).toHaveBeenCalledWith(['/doc', 'live-1']);
      await fixture.whenStable();
      await settle();
      expect(router.url).toBe('/doc/live-1');
      expect(viewer()).toBeNull();
    });

    it('closes when the source’s page is already the page behind the viewer', async () => {
      // A published copy previewed from the Clipboard drawer while on its source's page: the
      // navigation changes no path, so the route listener alone would leave the copy covering it.
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/doc/live-1');
      detail.getPublishedSource.mockReturnValue(of(source()));
      await open([published('p')]);
      expect(viewer()).not.toBeNull();
      sourceRow()?.querySelector('button')?.click();
      await fixture.whenStable();
      await settle();
      expect(router.url).toBe('/doc/live-1');
      expect(viewer()).toBeNull();
    });

    it('shows no link, and not the source’s name, when the user cannot read the source', async () => {
      // `getPublishedSource` answers null for Nuxeo's 403, a deleted source and one in the trash.
      detail.getPublishedSource.mockReturnValue(of(null));
      await open([published('p')]);
      expect(detail.getPublishedSource).toHaveBeenCalledWith('live-1');
      expect(sourceRow()).toBeNull();
      expect(el().textContent).not.toContain('Board pack (working copy)');
    });

    it('asks nothing for a document that is not a published copy, nor a version', async () => {
      await open([file('a'), file('v', { isVersion: true, versionableId: 'live-1' })]);
      viewerOf().index.set(1);
      await settle();
      expect(detail.getPublishedSource).not.toHaveBeenCalled();
      expect(sourceRow()).toBeNull();
    });

    it('drops a source that answers after the user stepped to another file', async () => {
      const late = new Subject<NuxeoDocument | null>();
      detail.getPublishedSource.mockReturnValueOnce(late);
      await open([published('p'), file('b')]);
      viewerOf().index.set(1);
      await settle();
      late.next(source());
      await settle();
      expect(sourceRow()).toBeNull();
    });

    it('follows the file on screen: each published copy shows its own source', async () => {
      detail.getPublishedSource.mockImplementation((uid: string) =>
        of(file(uid, { title: `Source ${uid}` })),
      );
      await open([published('p', 'live-1'), published('q', 'live-2')]);
      expect(sourceRow()?.textContent?.trim()).toBe('Source live-1');
      viewerOf().index.set(1);
      await settle();
      expect(sourceRow()?.textContent?.trim()).toBe('Source live-2');
    });
  });
});
