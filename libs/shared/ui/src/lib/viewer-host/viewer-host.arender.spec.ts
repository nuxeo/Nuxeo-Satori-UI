import { Component, input, output, provideZonelessChangeDetection, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { NEVER, type Observable, Subject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  NxsViewerLauncher,
  type NxsViewerStage,
  provideNxsViewerLauncher,
} from '@nuxeo/satori-platform/components';
import { EXTENSION_SLOTS, provideSatoriExtensions } from '@nuxeo/satori-platform/extensions';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import {
  ViewerFileStageComponent,
  type ViewerFileLayout,
} from '../viewer-file-stage/viewer-file-stage.component';
import { ViewerPrint } from '../viewer-file-stage/viewer-print';
import { ViewerARender, type ViewerARenderFrame } from './viewer-arender';
import { ViewerHostComponent } from './viewer-host.component';

/**
 * NXSAT-909 — the full-screen viewer shows a file opted into ARender (the View tab's
 * `preferARender`) in ARender, inside its document area, and its own stage when ARender does not
 * answer, with a note and Try again.
 */

@Component({ selector: 'lib-viewer-file-stage', standalone: true, template: '' })
class StubStageComponent {
  readonly document = input.required<NuxeoDocument>();
  readonly stage = input.required<NxsViewerStage>();
  readonly layoutChange = output<ViewerFileLayout>();
  readonly download = output<NuxeoDocument>();
}

function file(uid: string, mime = 'application/pdf'): NuxeoDocument {
  return {
    uid,
    title: `${uid}.pdf`,
    type: 'File',
    path: `/default-domain/workspaces/Claims/${uid}`,
    lastModified: '2026-12-01T00:00:00Z',
    properties: {
      'dc:title': `${uid}.pdf`,
      'file:content': { name: `${uid}.pdf`, 'mime-type': mime, length: 10, digest: `d-${uid}` },
    },
  };
}

const VIEW_TAB = { id: 'app.tabs.view', label: 'View', order: 10 };

describe('ViewerHostComponent with ARender (NXSAT-909)', () => {
  let fixture: ComponentFixture<ViewerHostComponent>;
  let frames: Record<string, () => Observable<ViewerARenderFrame>>;
  let frame: ReturnType<typeof vi.fn>;
  let configured: boolean;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const arenderFrame = () => el().querySelector('lib-viewer-arender-stage iframe');
  const builtIn = () => el().querySelector('lib-viewer-file-stage');
  const note = () => el().querySelector('nxs-banner.lib-viewer-host__arender-note');
  const print = () =>
    el().querySelector('nxs-viewer-title-bar [data-action-id="viewer.print"]') as HTMLButtonElement;

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i += 1) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  async function setup(preferARender: unknown): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [ViewerHostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideNxsViewerLauncher(),
        { provide: DocumentDetailService, useValue: { getFullDocument: vi.fn(() => NEVER) } },
        { provide: ViewerPrint, useValue: { print: vi.fn(() => of(undefined)) } },
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
        { provide: ViewerARender, useValue: { configured: () => configured, frame } },
        provideSatoriExtensions({
          slots: {
            [EXTENSION_SLOTS.tabs]: [
              preferARender === undefined ? VIEW_TAB : { ...VIEW_TAB, preferARender },
            ] as never,
          },
        }),
      ],
    })
      .overrideComponent(ViewerHostComponent, {
        remove: { imports: [ViewerFileStageComponent] },
        add: { imports: [StubStageComponent] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(ViewerHostComponent);
    await settle();
  }

  async function open(files: NuxeoDocument[], at = files[0]): Promise<void> {
    TestBed.inject(NxsViewerLauncher).open({ visibleFiles: files, file: at });
    await settle();
  }

  const ready = (): ViewerARenderFrame => ({
    state: 'ready',
    url: TestBed.inject(DomSanitizer).bypassSecurityTrustResourceUrl(
      'https://arender.example/arendergwt/?documentId=x',
    ),
  });

  beforeEach(() => {
    configured = true;
    frames = {};
    frame = vi.fn((doc: NuxeoDocument) => (frames[doc.uid] ?? (() => NEVER))());
  });

  afterEach(() => fixture?.destroy());

  it('shows an opted-in file in ARender, with no controls bar and no Print of its own', async () => {
    await setup({ type: 'core.true' });
    frames['a'] = () => of(ready());

    await open([file('a')]);

    expect(frame).toHaveBeenCalledWith(expect.objectContaining({ uid: 'a' }));
    expect(arenderFrame()?.getAttribute('src')).toBe(
      'https://arender.example/arendergwt/?documentId=x',
    );
    expect(arenderFrame()?.getAttribute('title')).toContain('a.pdf');
    expect(builtIn()).toBeNull();
    expect(el().querySelector('nxs-viewer-controls')).toBeNull();
    expect(print().getAttribute('aria-disabled')).toBe('true');
    // The rest of the title bar is the viewer's as ever.
    expect(
      el().querySelector('nxs-viewer-title-bar [data-action-id="viewer.download"]'),
    ).not.toBeNull();
  });

  it('shows the connecting spinner while ARender is asked', async () => {
    await setup({ type: 'core.true' });

    await open([file('a')]);

    expect(el().querySelector('.lib-viewer-host__loading nxs-spinner')).not.toBeNull();
    expect(arenderFrame()).toBeNull();
    expect(builtIn()).toBeNull();
  });

  it('keeps its own stage, and asks nothing, without the opt-in', async () => {
    await setup(undefined);

    await open([file('a')]);

    expect(builtIn()).not.toBeNull();
    expect(frame).not.toHaveBeenCalled();
    expect(note()).toBeNull();
  });

  it('keeps its own stage, and asks nothing, when ARender is not configured', async () => {
    configured = false;
    await setup({ type: 'core.true' });

    await open([file('a')]);

    expect(builtIn()).not.toBeNull();
    expect(frame).not.toHaveBeenCalled();
  });

  it('does not opt in on an unknown rule', async () => {
    await setup({ type: 'no.such.rule' });

    await open([file('a')]);

    expect(builtIn()).not.toBeNull();
    expect(frame).not.toHaveBeenCalled();
  });

  it('falls back to its own stage with a note when ARender does not answer, and Try again asks again', async () => {
    await setup({ type: 'core.true' });
    frames['a'] = () => of({ state: 'unavailable' });

    await open([file('a')]);

    expect(builtIn()).not.toBeNull();
    expect(arenderFrame()).toBeNull();
    expect(note()?.textContent).toContain('We couldn’t open the enhanced viewer.');
    expect(frame).toHaveBeenCalledTimes(1);

    frames['a'] = () => of(ready());
    (note()?.querySelector('.lib-viewer-host__arender-retry') as HTMLButtonElement).click();
    await settle();

    expect(frame).toHaveBeenCalledTimes(2);
    expect(arenderFrame()).not.toBeNull();
    expect(note()).toBeNull();
  });

  it('decides each file on its own: ARender for one, its own stage for the next', async () => {
    await setup({ type: 'core.true' });
    frames['a'] = () => of(ready());
    frames['b'] = () => of({ state: 'unavailable' });

    await open([file('a'), file('b')]);
    expect(arenderFrame()).not.toBeNull();

    (
      el().querySelector('nxs-viewer-title-bar button[aria-label^="Next file"]') as HTMLElement
    ).click();
    await settle();

    expect(arenderFrame()).toBeNull();
    expect(builtIn()).not.toBeNull();
    expect(frame).toHaveBeenLastCalledWith(expect.objectContaining({ uid: 'b' }));
  });

  it('never shows an answer that arrives for the file the viewer has left', async () => {
    await setup({ type: 'core.true' });
    const late = new Subject<ViewerARenderFrame>();
    frames['a'] = () => late;
    frames['b'] = () => of({ state: 'unavailable' });

    await open([file('a'), file('b')]);
    (
      el().querySelector('nxs-viewer-title-bar button[aria-label^="Next file"]') as HTMLElement
    ).click();
    await settle();
    late.next(ready());
    await settle();

    expect(arenderFrame()).toBeNull();
    expect(builtIn()).not.toBeNull();
  });
});
