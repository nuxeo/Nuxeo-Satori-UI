import { Clipboard } from '@angular/cdk/clipboard';
import {
  Component,
  input,
  output,
  provideZonelessChangeDetection,
  type DebugElement,
} from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NxsViewerComponent,
  NxsViewerLauncher,
  provideNxsViewerLauncher,
  type NxsViewerStage,
} from '@nuxeo/satori-platform/components';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import {
  ViewerFileStageComponent,
  type ViewerFileLayout,
} from '../viewer-file-stage/viewer-file-stage.component';
import { isViewerDocument, viewerLocation, viewerNeedsFullDocument } from './viewer-document';
import { ViewerHostComponent } from './viewer-host.component';

/** The stage, replaced: what it was given, and its two outputs to emit from the test. */
@Component({ selector: 'lib-viewer-file-stage', standalone: true, template: '' })
class StubStageComponent {
  readonly document = input.required<NuxeoDocument>();
  readonly stage = input.required<NxsViewerStage>();
  readonly layoutChange = output<ViewerFileLayout>();
  readonly download = output<NuxeoDocument>();
}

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

describe('ViewerHostComponent', () => {
  let fixture: ComponentFixture<ViewerHostComponent>;
  let launcher: NxsViewerLauncher;
  let detail: {
    getFullDocument: ReturnType<typeof vi.fn>;
    fetchBlob: ReturnType<typeof vi.fn>;
  };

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

  async function open(files: readonly unknown[], at: unknown): Promise<void> {
    launcher.open({ visibleFiles: files, file: at });
    await settle();
  }

  beforeEach(async () => {
    detail = {
      getFullDocument: vi.fn(),
      fetchBlob: vi.fn(() => of(new Blob(['%PDF'], { type: 'application/pdf' }))),
    };
    Element.prototype.scrollIntoView = () => undefined;
    await TestBed.configureTestingModule({
      imports: [ViewerHostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideNxsViewerLauncher(),
        { provide: DocumentDetailService, useValue: detail },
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
    expect(new URL(copy.mock.calls[0][0] as string).pathname).toMatch(/\/doc\/b$/);
    expect(el().querySelector('[role="status"]')?.textContent).toContain('Link copied');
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
    expect(detail.getFullDocument).toHaveBeenCalledWith('a');
    expect(stage()).toBeNull();
    expect(el().querySelector('nxs-spinner')).not.toBeNull();

    button('Next file').click();
    await settle();
    expect(detail.getFullDocument).toHaveBeenCalledWith('b');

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

  it('names the file’s location from the breadcrumb titles, else the path', () => {
    expect(viewerLocation(file('a'))).toEqual(['default-domain', 'workspaces', 'Claims']);
    expect(
      viewerLocation(
        file('a', {
          contextParameters: {
            breadcrumb: {
              entries: [
                { path: '/default-domain', title: 'Domain' },
                { path: '/default-domain/workspaces', title: 'Workspaces' },
              ],
            },
          },
        } as Partial<NuxeoDocument>),
      ),
    ).toEqual(['Domain', 'Workspaces', 'Claims']);
    expect(viewerNeedsFullDocument(file('a'))).toBe(false);
    expect(viewerNeedsFullDocument(file('a', { properties: {} }))).toBe(true);
  });
});
