import { HttpErrorResponse } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject, type Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NxsViewerStage, NxsViewerRotation } from '@nuxeo/satori-platform/components';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import {
  VIEWER_MEDIA_MAX_BYTES,
  VIEWER_PDF_MAX_BYTES,
  VIEWER_TEXT_MAX_BYTES,
  viewerFileKind,
} from './viewer-file-kind';
import { type ViewerFileLayout, ViewerFileStageComponent } from './viewer-file-stage.component';
import { VIEWER_PDF_MAX_CANVAS_PIXELS, VIEWER_PDF_MAX_PAGES } from './viewer-pdf';
import { ViewerPageThumbnailComponent } from './viewer-page-thumbnail.component';

/**
 * pdf.js, replaced: a document of `pages` pages, Letter-sized unless `size` says otherwise, whose
 * loading can be made to fail or wait, whose page drawings are recorded and can be held so a
 * cancellation can be seen, and whose text layers are recorded.
 */
const pdfjs = vi.hoisted(() => {
  class PasswordException extends Error {}
  class InvalidPDFException extends Error {}
  interface Drawing {
    page: number;
    width: number;
    height: number;
    rotation: number;
    cancelled: boolean;
  }
  interface Text {
    page: number;
    container: HTMLElement;
    cancelled: boolean;
    updates: number;
  }
  const state = {
    pages: 3,
    size: [612, 792] as [number, number],
    texts: [] as Text[],
    pendingFail: null as null | ((error: Error) => void),
    fail: null as Error | null,
    hold: false,
    /** What a page drawing rejects with, as pdf.js's render task does; `null` draws it. */
    renderFail: null as Error | null,
    pendingOpen: null as null | ((doc: unknown) => void),
    drawings: [] as Drawing[],
    destroyedDocs: 0,
    destroyedTasks: 0,
    options: null as Record<string, unknown> | null,
  };
  const page = (n: number) => ({
    rotate: 0,
    pageNumber: n,
    getViewport: ({ scale, rotation = 0 }: { scale: number; rotation?: number }) => {
      const sideways = rotation % 180 !== 0;
      const [w, h] = state.size;
      return {
        width: (sideways ? h : w) * scale,
        height: (sideways ? w : h) * scale,
        scale,
        rotation,
        userUnit: 1,
      };
    },
    streamTextContent: () => ({ page: n }),
    render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
      const drawing: Drawing = {
        page: n,
        width: canvas.width,
        height: canvas.height,
        rotation: 0,
        cancelled: false,
      };
      state.drawings.push(drawing);
      return {
        promise: state.renderFail
          ? Promise.reject(state.renderFail)
          : state.hold
            ? new Promise<void>(() => undefined)
            : Promise.resolve(),
        cancel: () => (drawing.cancelled = true),
      };
    },
  });
  const doc = () => ({
    numPages: state.pages,
    getPage: (n: number) => Promise.resolve(page(n)),
    loadingTask: {
      destroy: () => {
        state.destroyedDocs += 1;
        return Promise.resolve();
      },
    },
  });
  const getDocument = (options: Record<string, unknown>) => {
    state.options = options;
    const promise = state.fail
      ? Promise.reject(state.fail)
      : state.pendingOpen === null && state.hold === false
        ? Promise.resolve(doc())
        : new Promise((resolve, reject) => {
            state.pendingOpen = () => resolve(doc());
            state.pendingFail = reject;
          });
    return {
      promise,
      destroy: () => {
        state.destroyedTasks += 1;
        return Promise.resolve();
      },
    };
  };
  /** Lays out the page's text as a span, as pdf.js does; `cancel` and `update` are recorded. */
  class TextLayer {
    private readonly text: Text;
    constructor({
      textContentSource,
      container,
    }: {
      textContentSource: { page: number };
      container: HTMLElement;
    }) {
      this.text = { page: textContentSource.page, container, cancelled: false, updates: 0 };
      state.texts.push(this.text);
    }
    render(): Promise<void> {
      const span = document.createElement('span');
      span.textContent = `Text of page ${this.text.page}`;
      this.text.container.append(span);
      return Promise.resolve();
    }
    update({ viewport }: { viewport: { rotation: number } }): void {
      this.text.updates += 1;
      this.text.container.dataset['mainRotation'] = String(viewport.rotation);
    }
    cancel(): void {
      this.text.cancelled = true;
    }
  }
  return {
    state,
    module: {
      getDocument,
      TextLayer,
      GlobalWorkerOptions: { workerSrc: '' },
      PasswordException,
      InvalidPDFException,
    },
  };
});
vi.mock('pdfjs-dist', () => pdfjs.module);

function doc(
  mime: string | null,
  overrides: Partial<NuxeoDocument> = {},
  file: Record<string, unknown> = {},
): NuxeoDocument {
  return {
    uid: 'doc-1',
    title: 'Quarterly report',
    type: 'File',
    path: '/default-domain/workspaces/q',
    lastModified: '2026-12-01T00:00:00Z',
    ...overrides,
    properties: {
      'file:content':
        mime === null
          ? null
          : { name: 'quarterly', 'mime-type': mime, length: 1024, digest: 'abc', ...file },
      ...overrides.properties,
    },
  };
}

const serverError = (status: number) =>
  throwError(() => new HttpErrorResponse({ status, statusText: 'Error' }));
const pdfBlob = () => of(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));

@Component({
  standalone: true,
  imports: [ViewerFileStageComponent, ViewerPageThumbnailComponent],
  template: `
    <div class="scroller" style="overflow: auto">
      <div>
        <lib-viewer-file-stage
          [document]="file()"
          [stage]="stage()"
          (layoutChange)="layouts.push($event); layout.set($event)"
          (download)="downloads.push($event)"
        />
      </div>
    </div>
    <div class="thumbs" style="overflow-y: auto">
      @for (page of [1, 2, 3]; track page) {
        <lib-viewer-page-thumbnail [layout]="layout()" [page]="page" />
      }
    </div>
  `,
})
class HostComponent {
  readonly file = signal<NuxeoDocument>(doc('application/pdf'));
  readonly stage = signal<NxsViewerStage>({ index: 0, page: 1, zoom: 100, rotations: new Map() });
  readonly layout = signal<ViewerFileLayout | null>(null);
  readonly layouts: ViewerFileLayout[] = [];
  readonly downloads: NuxeoDocument[] = [];
}

describe('ViewerFileStageComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let element: HTMLElement;
  let created: string[];
  let revoked: string[];
  const priorCreate = URL.createObjectURL;
  const priorRevoke = URL.revokeObjectURL;
  const priorRatio = globalThis.devicePixelRatio;
  const detail = {
    fetchPdfRendition: vi.fn<(uid: string, options?: { maxBytes?: number }) => Observable<Blob>>(),
    fetchBlob: vi.fn<(uid: string) => Observable<Blob>>(),
    fetchBlobByXpath: vi.fn<(uid: string, xpath: string) => Observable<Blob>>(),
  };

  beforeEach(() => {
    created = [];
    revoked = [];
    Object.assign(pdfjs.state, {
      pages: 3,
      size: [612, 792],
      texts: [],
      pendingFail: null,
      fail: null,
      hold: false,
      renderFail: null,
      pendingOpen: null,
      drawings: [],
      destroyedDocs: 0,
      destroyedTasks: 0,
      options: null,
    });
    // jsdom has no object URLs, so `vi.spyOn` has nothing to wrap.
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:http://localhost/${created.length + 1}`;
      created.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
    for (const fn of Object.values(detail)) fn.mockReset();
    detail.fetchBlob.mockReturnValue(pdfBlob());
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: DocumentDetailService, useValue: detail }],
    });
  });

  afterEach(() => {
    URL.createObjectURL = priorCreate;
    URL.revokeObjectURL = priorRevoke;
    Object.defineProperty(globalThis, 'devicePixelRatio', {
      value: priorRatio,
      configurable: true,
    });
    vi.unstubAllGlobals();
  });

  /** Lets the fetch, the dynamic import, the worker's answers and the drawings run their course. */
  async function settle(): Promise<void> {
    for (let round = 0; round < 6; round += 1) {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }
  }

  async function render(file: NuxeoDocument): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    host.file.set(file);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await settle();
  }

  function setStage(zoom: number, rotations: [number, NxsViewerRotation][] = []): void {
    host.stage.set({ index: 0, page: 1, zoom, rotations: new Map(rotations) });
    fixture.detectChanges();
  }

  const pages = () => [...element.querySelectorAll<HTMLElement>('[data-nxs-viewer-page]')];
  const fallback = () => element.querySelector('nxs-empty-state');
  const lastLayout = () => host.layouts[host.layouts.length - 1];
  const downloadButton = () =>
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Download');
  const drawingsOf = (page: number) => pdfjs.state.drawings.filter((d) => d.page === page);

  type Visibility = (entries: Array<{ isIntersecting: boolean }>) => void;
  interface Observed {
    readonly target: Element;
    readonly root: Element | Document | null | undefined;
    readonly rootMargin: string | undefined;
    readonly report: Visibility;
  }

  /** Replaces IntersectionObserver: nothing is on screen until a test says so. */
  function observeIntersections(): Observed[] {
    const observed: Observed[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(
          private readonly callback: Visibility,
          private readonly options: IntersectionObserverInit = {},
        ) {}
        observe(target: Element): void {
          observed.push({
            target,
            root: this.options.root,
            rootMargin: this.options.rootMargin,
            report: this.callback,
          });
        }
        disconnect(): void {
          observed.splice(0, observed.length);
        }
      },
    );
    return observed;
  }

  const observerOf = (observed: Observed[], selector: string) =>
    observed.find(({ target }) => target.closest(selector))!;

  describe('PDF', () => {
    it('opens the fetched file with pdf.js, without XFA, from same-origin assets', async () => {
      await render(doc('application/pdf'));

      expect(detail.fetchBlob).toHaveBeenCalledWith('doc-1');
      const options = pdfjs.state.options!;
      expect(options['data']).toBeInstanceOf(Uint8Array);
      expect(options['enableXfa']).toBe(false);
      expect(Object.keys(options)).not.toContain('enableScripting');
      expect(options['standardFontDataUrl']).toBe(`${location.origin}/pdfjs/standard_fonts/`);
      expect(pdfjs.module.GlobalWorkerOptions.workerSrc).toBe(
        `${location.origin}/pdfjs/pdf.worker.min.mjs`,
      );
    });

    it('marks every page for the viewer, draws each on a canvas, and reports them as paged', async () => {
      await render(doc('application/pdf'));

      expect(pages().map((page) => page.dataset['nxsViewerPage'])).toEqual(['1', '2', '3']);
      expect(pages()[1].getAttribute('aria-label')).toBe('Page 2 of 3');
      expect(pages().every((page) => page.querySelector('canvas'))).toBe(true);
      expect(host.layouts[0].state).toBe('loading');
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: true, pageCount: 3 });
      expect(lastLayout().pdf?.pageCount).toBe(3);
    });

    it('sizes each page box from the PDF at 100% (a Letter page is 816 x 1056 CSS pixels)', async () => {
      await render(doc('application/pdf'));

      expect(pages()[0].style.inlineSize).toBe('816px');
      expect(pages()[0].style.blockSize).toBe('1056px');
    });

    it('draws at the zoom, turning a rotated page and its box', async () => {
      await render(doc('application/pdf'));
      setStage(200, [[2, 90]]);
      await settle();

      const [first, second] = pages();
      expect(first.style.inlineSize).toBe('1632px');
      expect(second.style.inlineSize).toBe('2112px');
      expect(second.style.blockSize).toBe('1632px');
      const last = drawingsOf(2).at(-1)!;
      expect([last.width, last.height]).toEqual([2112, 1632]);
      expect(drawingsOf(1).at(-1)!.width).toBe(1632);
    });

    it('cancels a drawing under way when the zoom changes', async () => {
      pdfjs.state.hold = false;
      await render(doc('application/pdf'));
      pdfjs.state.hold = true;
      setStage(150);
      await settle();
      const held = drawingsOf(1).at(-1)!;
      setStage(200);
      await settle();

      expect(held.cancelled).toBe(true);
      expect(drawingsOf(1).at(-1)!.width).toBe(1632);
    });

    it('shows No preview for a PDF with more pages than the viewer opens, reading none', async () => {
      pdfjs.state.pages = VIEWER_PDF_MAX_PAGES + 1;
      await render(doc('application/pdf'));
      await settle();

      // Load-bearing: no page is read or laid out, and the opened document is let go.
      expect(fallback()?.textContent).toContain('No preview for this file type.');
      expect(lastLayout()).toMatchObject({ state: 'fallback', paged: false });
      expect(pdfjs.state.destroyedDocs).toBeGreaterThan(0);
      expect(element.querySelectorAll('[data-nxs-viewer-page]').length).toBe(0);
    });

    it('shows No preview when a page of an opened PDF cannot be drawn', async () => {
      pdfjs.state.renderFail = new Error('A damaged page.');
      await render(doc('application/pdf'));
      await settle();

      expect(fallback()?.textContent).toContain('No preview for this file type.');
      expect(lastLayout()).toMatchObject({ state: 'fallback', paged: false });
    });

    it('keeps the pages when a drawing is only cancelled', async () => {
      const cancelled = new Error('Rendering cancelled, page 1');
      cancelled.name = 'RenderingCancelledException';
      pdfjs.state.renderFail = cancelled;
      await render(doc('application/pdf'));
      await settle();

      expect(fallback()).toBeNull();
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: true });
    });

    it('keeps a page canvas under the pixel cap at 400% on a 3x screen', async () => {
      Object.defineProperty(globalThis, 'devicePixelRatio', { value: 3, configurable: true });
      await render(doc('application/pdf'));
      setStage(400);
      await settle();

      const last = drawingsOf(1).at(-1)!;
      expect(last.width * last.height).toBeLessThanOrEqual(VIEWER_PDF_MAX_CANVAS_PIXELS);
      expect(last.width).toBeGreaterThan(816 * 4);
    });

    it('keeps a huge page under the pixel cap at 400%, below 0.1 device pixels per CSS pixel', async () => {
      // 200 inches square, the largest page PDF allows: 76,800 CSS pixels across at 400%.
      pdfjs.state.size = [14400, 14400];
      pdfjs.state.pages = 1;
      Object.defineProperty(globalThis, 'devicePixelRatio', { value: 1, configurable: true });
      await render(doc('application/pdf'));
      setStage(400);
      await settle();

      const last = drawingsOf(1).at(-1)!;
      expect(last.width * last.height).toBeLessThanOrEqual(VIEWER_PDF_MAX_CANVAS_PIXELS);
      expect(last.width).toBe(4096);
    });

    it('measures “near” against the scrolling container, not the window', async () => {
      const observed = observeIntersections();
      await render(doc('application/pdf'));

      const page = observerOf(observed, '[data-nxs-viewer-page="2"]');
      expect(page.root).toBe(element.querySelector('.scroller'));
      expect(page.rootMargin).toBe('100% 0px');
      // A thumbnail's is the Pages column.
      expect(observerOf(observed, '.thumbs').root).toBe(element.querySelector('.thumbs'));
    });

    it('draws a page only while it is on or near the screen, and drops it when it leaves', async () => {
      const observed = observeIntersections();
      await render(doc('application/pdf'));
      expect(pdfjs.state.drawings).toEqual([]);
      const firstPage = observerOf(observed, '[data-nxs-viewer-page="1"]').report;

      firstPage([{ isIntersecting: true }]);
      await settle();
      expect(drawingsOf(1)).toHaveLength(1);
      expect(pages()[0].querySelector('canvas')).not.toBeNull();
      expect(pages()[1].querySelector('canvas')).toBeNull();

      firstPage([{ isIntersecting: false }]);
      await settle();
      expect(pages()[0].querySelector('canvas')).toBeNull();
    });

    it('draws the Pages column thumbnails from the same PDF, fetched and opened once', async () => {
      await render(doc('application/pdf'));

      const thumbs = [...element.querySelectorAll('.thumbs lib-viewer-page-thumbnail')];
      expect(thumbs.every((thumb) => thumb.querySelector('canvas'))).toBe(true);
      expect(thumbs.every((thumb) => thumb.getAttribute('aria-hidden') === 'true')).toBe(true);
      // Fitted into the 80 x 104 sheet: a Letter page at 80/816.
      expect(Math.round(drawingsOf(3).find((d) => d.width < 200)!.width)).toBe(80);
      expect(detail.fetchBlob).toHaveBeenCalledTimes(1);
    });

    it('names each page for assistive technology as a group that holds its text', async () => {
      await render(doc('application/pdf'));

      expect(pages().map((page) => page.getAttribute('role'))).toEqual(['group', 'group', 'group']);
      expect(pages()[2].getAttribute('aria-label')).toBe('Page 3 of 3');
      expect(pages()[2].textContent).toContain('Text of page 3');
      const layer = pages()[0].querySelector<HTMLElement>('.lib-viewer-pdf-canvas__text')!;
      expect(layer.style.getPropertyValue('--total-scale-factor')).toBe(String(96 / 72));
      // The Pages column's thumbnails are decorative: no text there.
      expect(pdfjs.state.texts.map((text) => text.page)).toEqual([1, 2, 3]);
    });

    it('moves the text with a zoom or turn, without laying it out again', async () => {
      await render(doc('application/pdf'));
      setStage(200, [[1, 90]]);
      await settle();

      const [first] = pdfjs.state.texts;
      expect(pdfjs.state.texts).toHaveLength(3);
      expect(first.updates).toBeGreaterThan(0);
      expect(first.container.style.getPropertyValue('--total-scale-factor')).toBe(
        String((2 * 96) / 72),
      );
      expect(first.container.dataset['mainRotation']).toBe('90');
    });

    it('lays the text out only near the screen, and drops it with the canvas', async () => {
      const observed = observeIntersections();
      await render(doc('application/pdf'));
      expect(pdfjs.state.texts).toEqual([]);
      const firstPage = observerOf(observed, '[data-nxs-viewer-page="1"]').report;

      firstPage([{ isIntersecting: true }]);
      await settle();
      expect(pages()[0].textContent).toContain('Text of page 1');
      expect(pdfjs.state.texts.map((text) => text.page)).toEqual([1]);

      firstPage([{ isIntersecting: false }]);
      await settle();
      expect(pdfjs.state.texts[0].cancelled).toBe(true);
      expect(pages()[0].querySelector('.lib-viewer-pdf-canvas__text')).toBeNull();
    });

    it.each([
      ['a password-protected PDF', () => new pdfjs.module.PasswordException('No password given')],
      ['a damaged PDF', () => new pdfjs.module.InvalidPDFException('Invalid PDF structure.')],
    ])('falls back on %s, with one message and Download', async (_name, error) => {
      pdfjs.state.fail = error();
      await render(doc('application/pdf'));

      expect(pages()).toEqual([]);
      expect(fallback()?.textContent).toContain('No preview for this file type.');
      expect(lastLayout()).toMatchObject({ state: 'fallback', paged: false, pageCount: 1 });
      downloadButton()!.click();
      expect(host.downloads).toEqual([host.file()]);
      // Nothing holds a PDF that did not open: its loading task is destroyed here, or never.
      expect(pdfjs.state.destroyedTasks).toBe(1);
    });

    it('destroys the loading task once when a PDF that was aborted then fails', async () => {
      pdfjs.state.pendingOpen = () => undefined;
      await render(doc('application/pdf'));
      const fail = pdfjs.state.pendingFail!;
      host.file.set(doc('application/zip', { uid: 'doc-2' }));
      fixture.detectChanges();
      await settle();
      fail(new pdfjs.module.PasswordException('No password given'));
      await settle();

      expect(pdfjs.state.destroyedTasks).toBe(1);
      expect(lastLayout().state).toBe('fallback');
    });

    it.each([500, 403, 404])('falls back on HTTP %i', async (status) => {
      detail.fetchBlob.mockReturnValue(serverError(status));
      await render(doc('application/pdf'));

      expect(fallback()?.textContent).toContain('No preview for this file type.');
      expect(pdfjs.state.options).toBeNull();
    });

    it('falls back without a request for a PDF over 100 MB', async () => {
      await render(doc('application/pdf', {}, { length: 101 * 1024 * 1024 }));

      expect(detail.fetchBlob).not.toHaveBeenCalled();
      expect(fallback()).not.toBeNull();
      expect(downloadButton()).toBeDefined();
      expect(viewerFileKind(doc('application/pdf', {}, { length: 99 * 1024 * 1024 }))).toBe('pdf');
    });
  });

  describe('Office documents', () => {
    const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    it('draws the PDF Nuxeo converted it to through pdf.js, paged', async () => {
      detail.fetchPdfRendition.mockReturnValue(pdfBlob());
      await render(doc(docx));

      // Load-bearing: the rendition's transfer is held to the PDF limit, not only checked once arrived.
      expect(detail.fetchPdfRendition).toHaveBeenCalledWith('doc-1', {
        maxBytes: VIEWER_PDF_MAX_BYTES,
      });
      expect(detail.fetchBlob).not.toHaveBeenCalled();
      expect(pages()).toHaveLength(3);
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: true, pageCount: 3 });
    });

    it('falls back when the conversion fails (no LibreOffice on the server)', async () => {
      detail.fetchPdfRendition.mockReturnValue(serverError(500));
      await render(doc(docx));

      expect(pages()).toEqual([]);
      expect(fallback()?.textContent).toContain('No preview for this file type.');
    });

    it('falls back without opening a converted PDF over 100 MB, or one that declared no length', async () => {
      // A Blob that says it is large, without allocating 101 MB in the test.
      const huge = () => {
        const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
        Object.defineProperty(blob, 'size', { value: 101 * 1024 * 1024 });
        const read = vi.spyOn(blob, 'arrayBuffer');
        return { blob, read };
      };
      const converted = huge();
      detail.fetchPdfRendition.mockReturnValue(of(converted.blob));
      await render(doc(docx));

      expect(converted.read).not.toHaveBeenCalled();
      expect(pdfjs.state.options).toBeNull();
      expect(fallback()?.textContent).toContain('No preview for this file type.');

      // A PDF whose `file:content` gives no length passes the check before the fetch.
      const undeclared = huge();
      detail.fetchBlob.mockReturnValue(of(undeclared.blob));
      await render(doc('application/pdf', {}, { length: undefined }));

      expect(detail.fetchBlob).toHaveBeenCalled();
      expect(undeclared.read).not.toHaveBeenCalled();
      expect(pdfjs.state.options).toBeNull();
      expect(fallback()).not.toBeNull();
    });

    it('falls back when what came back is not a PDF pdf.js can open', async () => {
      detail.fetchPdfRendition.mockReturnValue(of(new Blob(['<html>'], { type: 'text/html' })));
      pdfjs.state.fail = new pdfjs.module.InvalidPDFException('Invalid PDF structure.');
      await render(doc(docx));

      expect(fallback()).not.toBeNull();
    });

    it('recognises an Office file by its extension, and not one over 100 MB', () => {
      expect(viewerFileKind(doc('', {}, { name: 'budget.xlsx' }))).toBe('office');
      expect(viewerFileKind(doc('application/vnd.ms-powerpoint'))).toBe('office');
      expect(viewerFileKind(doc(docx, {}, { length: 101 * 1024 * 1024 }))).toBe('none');
    });
  });

  describe('pictures', () => {
    it('falls back without a request for a picture, video or audio original over 100 MB', async () => {
      const big = { length: VIEWER_MEDIA_MAX_BYTES + 1 };
      await render(doc('video/mp4', {}, big));
      expect(detail.fetchBlob).not.toHaveBeenCalled();
      expect(fallback()).not.toBeNull();
      expect(viewerFileKind(doc('audio/mpeg', {}, big))).toBe('none');
      expect(viewerFileKind(doc('image/png', {}, big))).toBe('none');
      expect(viewerFileKind(doc('image/tiff', { type: 'Picture' }, big))).toBe('none');
      expect(viewerFileKind(doc('video/quicktime', { type: 'Video' }, big))).toBe('none');
      // A view or a transcoding is fetched instead of the original: the original's size is moot.
      const views = { 'picture:views': [{ title: 'FullHD', content: { data: 'y' } }] };
      expect(viewerFileKind(doc('image/tiff', { type: 'Picture', properties: views }, big))).toBe(
        'picture',
      );
      const transcoded = {
        'vid:transcodedVideos': [{ content: { 'mime-type': 'video/mp4', data: 'v' } }],
      };
      expect(
        viewerFileKind(doc('video/quicktime', { type: 'Video', properties: transcoded }, big)),
      ).toBe('video');
      expect(viewerFileKind(doc('video/mp4', {}, { length: VIEWER_MEDIA_MAX_BYTES }))).toBe(
        'video',
      );
    });

    it('falls back for an original that declared no size and arrives over 100 MB', async () => {
      const big = new Blob(['x'], { type: 'video/mp4' });
      Object.defineProperty(big, 'size', { value: VIEWER_MEDIA_MAX_BYTES + 1 });
      detail.fetchBlob.mockReturnValue(of(big));
      await render(doc('video/mp4', {}, { length: undefined }));
      expect(detail.fetchBlob).toHaveBeenCalled();
      expect(created).toEqual([]);
      expect(element.querySelector('video')).toBeNull();
      expect(fallback()).not.toBeNull();
    });

    it('shows the FullHD view of a Picture, not paged', async () => {
      detail.fetchBlobByXpath.mockReturnValue(of(new Blob(['j'], { type: 'image/jpeg' })));
      await render(
        doc('image/tiff', {
          type: 'Picture',
          properties: {
            'picture:views': [
              { title: 'Thumbnail', content: { data: 'x' } },
              { title: 'FullHD', content: { data: 'y' } },
            ],
          },
        }),
      );

      expect(detail.fetchBlobByXpath).toHaveBeenCalledWith('doc-1', 'picture:views/1/content');
      const image = element.querySelector<HTMLImageElement>('img.lib-viewer-file-stage__picture');
      expect(image?.getAttribute('src')).toBe(created[0]);
      expect(image?.alt).toBe('Quarterly report');
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: false, pdf: null });
    });

    /** Decodes the picture on the stage as `width` x `height`, as the browser would. */
    function decode(width: number, height: number): HTMLImageElement {
      const image = element.querySelector<HTMLImageElement>('img.lib-viewer-file-stage__picture')!;
      Object.defineProperty(image, 'naturalWidth', { value: width, configurable: true });
      Object.defineProperty(image, 'naturalHeight', { value: height, configurable: true });
      image.dispatchEvent(new Event('load'));
      fixture.detectChanges();
      return image;
    }

    const pictureBox = () =>
      element.querySelector<HTMLElement>('.lib-viewer-file-stage__picture-box')!;

    it('fits a decoded picture at 100% and follows the stage’s zoom', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['p'], { type: 'image/png' })));
      await render(doc('image/png'));
      expect(pictureBox().classList).not.toContain('lib-viewer-file-stage__picture-box--sized');

      decode(1920, 1080);
      const box = pictureBox();
      expect(box.classList).toContain('lib-viewer-file-stage__picture-box--sized');
      expect(box.style.getPropertyValue('--lib-viewer-picture-width')).toBe('1920px');
      expect(Number(box.style.getPropertyValue('--lib-viewer-picture-ratio'))).toBeCloseTo(16 / 9);
      expect(box.style.getPropertyValue('--lib-viewer-picture-zoom')).toBe('1');
      expect(element.querySelector('lib-viewer-file-stage')!.classList).toContain(
        'lib-viewer-file-stage--picture',
      );

      setStage(250);
      expect(pictureBox().style.getPropertyValue('--lib-viewer-picture-zoom')).toBe('2.5');
    });

    it('turns a picture as the stage turns page 1, its box taking the turned footprint', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['p'], { type: 'image/png' })));
      await render(doc('image/png'));
      const image = decode(1920, 1080);
      setStage(100, [[1, 90]]);

      expect(image.style.getPropertyValue('--lib-viewer-picture-turn')).toBe('90deg');
      expect(image.classList).toContain('lib-viewer-file-stage__picture--sideways');
      expect(pictureBox().style.getPropertyValue('--lib-viewer-picture-width')).toBe('1080px');
      expect(Number(pictureBox().style.getPropertyValue('--lib-viewer-picture-ratio'))).toBeCloseTo(
        9 / 16,
      );

      setStage(100, [[1, 180]]);
      expect(image.classList).not.toContain('lib-viewer-file-stage__picture--sideways');
      expect(image.style.getPropertyValue('--lib-viewer-picture-turn')).toBe('180deg');
    });

    it('shows the main file of an image with no views', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['p'], { type: 'image/png' })));
      await render(doc('image/png'));

      expect(detail.fetchBlob).toHaveBeenCalledWith('doc-1');
      expect(element.querySelector('img.lib-viewer-file-stage__picture')).not.toBeNull();
    });

    it('shows a picture known by its extension that is served with no type', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['p'])));
      await render(doc('application/octet-stream', {}, { name: 'scan.png' }));

      expect(fallback()).toBeNull();
      expect(element.querySelector('img.lib-viewer-file-stage__picture')).not.toBeNull();
    });

    it('falls back when the picture is served as something else, or cannot be decoded', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['x'], { type: 'text/html' })));
      await render(doc('image/png'));
      expect(fallback()).not.toBeNull();

      detail.fetchBlob.mockReturnValue(of(new Blob(['p'], { type: 'image/tiff' })));
      await render(doc('image/tiff'));
      element.querySelector('img')!.dispatchEvent(new Event('error'));
      fixture.detectChanges();
      expect(fallback()).not.toBeNull();
      expect(revoked).toContain(created.at(-1));
    });
  });

  describe('video', () => {
    it('plays a video known by its extension that is served as octet-stream', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['v'], { type: 'application/octet-stream' })));
      await render(doc('', {}, { name: 'walkthrough.mp4' }));

      expect(fallback()).toBeNull();
      expect(element.querySelector('video')?.getAttribute('src')).toBe(created.at(-1));
    });

    it('plays the MP4 transcoding of a Video in the browser player', async () => {
      detail.fetchBlobByXpath.mockReturnValue(of(new Blob(['v'], { type: 'video/mp4' })));
      await render(
        doc('video/quicktime', {
          type: 'Video',
          properties: {
            'vid:transcodedVideos': [
              { name: 'WebM 480p', content: { 'mime-type': 'video/webm' } },
              { name: 'MP4 480p', content: { 'mime-type': 'video/mp4' } },
            ],
          },
        }),
      );

      expect(detail.fetchBlobByXpath).toHaveBeenCalledWith(
        'doc-1',
        'vid:transcodedVideos/1/content',
      );
      const video = element.querySelector('video');
      expect(video?.getAttribute('src')).toBe(created[0]);
      expect(video?.hasAttribute('controls')).toBe(true);
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: false });
    });

    it('plays the main file when there is no transcoding, and falls back on an error', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['v'], { type: 'video/webm' })));
      await render(doc('video/webm'));
      expect(detail.fetchBlob).toHaveBeenCalledWith('doc-1');
      expect(element.querySelector('video')).not.toBeNull();

      detail.fetchBlob.mockReturnValue(serverError(403));
      await render(doc('video/webm'));
      expect(element.querySelector('video')).toBeNull();
      expect(fallback()).not.toBeNull();
    });
  });

  describe('text', () => {
    const textBlob = (text: string, type = 'text/plain') => of(new Blob([text], { type }));
    const textOf = () => element.querySelector('.lib-viewer-file-stage__text');

    it('shows plain text as written, escaped, in a block, not paged', async () => {
      detail.fetchBlob.mockReturnValue(textBlob('Line one\n<b>not bold</b>'));
      await render(doc('text/plain'));

      expect(detail.fetchBlob).toHaveBeenCalledWith('doc-1');
      const block = textOf();
      expect(block?.tagName).toBe('PRE');
      expect(block?.textContent).toBe('Line one\n<b>not bold</b>');
      expect(block?.querySelector('b')).toBeNull();
      expect(fallback()).toBeNull();
      expect(created).toHaveLength(0);
      expect(lastLayout()).toEqual({ state: 'ready', paged: false, pageCount: 1, pdf: null });
    });

    it('shows any other text/* type, and a .txt or .csv recorded with no type, as text', () => {
      expect(viewerFileKind(doc('text/csv'))).toBe('text');
      expect(viewerFileKind(doc('', {}, { name: 'notes.txt' }))).toBe('text');
      expect(viewerFileKind(doc('application/octet-stream', {}, { name: 'rows.csv' }))).toBe(
        'text',
      );
      // RTF is text/* but converts to PDF, as it did before.
      expect(viewerFileKind(doc('text/rtf'))).toBe('office');
    });

    it('shows XML and JSON as written, in a block that keeps their lines', async () => {
      detail.fetchBlob.mockReturnValue(textBlob('{"a": 1}', 'application/json'));
      await render(doc('application/json'));
      expect(textOf()?.textContent).toBe('{"a": 1}');
      expect(textOf()?.classList).toContain('lib-viewer-file-stage__text--data');

      expect(viewerFileKind(doc('text/xml'))).toBe('data');
      expect(viewerFileKind(doc('application/xml'))).toBe('data');
      expect(viewerFileKind(doc('application/atom+xml'))).toBe('data');
      expect(viewerFileKind(doc('application/ld+json'))).toBe('data');
      expect(viewerFileKind(doc('', {}, { name: 'config.json' }))).toBe('data');
      expect(viewerFileKind(doc('', {}, { name: 'feed.xml' }))).toBe('data');
    });

    it('makes the text and Markdown sheets named tab stops, so a keyboard can scroll them', async () => {
      detail.fetchBlob.mockReturnValue(textBlob('plain'));
      await render(doc('text/plain'));
      expect(textOf()?.getAttribute('tabindex')).toBe('0');
      expect(textOf()?.getAttribute('role')).toBe('region');
      expect(textOf()?.getAttribute('aria-label')).toBe(doc('text/plain').title);

      detail.fetchBlob.mockReturnValue(textBlob('# Title'));
      await render(doc('text/markdown'));
      const sheet = element.querySelector('.lib-viewer-file-stage__markdown');
      expect(sheet?.getAttribute('tabindex')).toBe('0');
      expect(sheet?.getAttribute('role')).toBe('region');
      expect(sheet?.getAttribute('aria-label')).toBe(doc('text/markdown').title);
    });

    it('keeps Left and Right in a sheet that scrolls sideways, and lets them out of one that does not', async () => {
      detail.fetchBlob.mockReturnValue(textBlob('{"a": 1}', 'application/json'));
      await render(doc('application/json'));
      const sheet = textOf() as HTMLElement;
      const reached: string[] = [];
      element.addEventListener('keydown', (event) => reached.push(event.key));
      const press = (key: string, init: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          ...init,
        });
        sheet.dispatchEvent(event);
        return event;
      };

      // jsdom lays nothing out: the sheet's widths are what a long line would give it.
      Object.defineProperty(sheet, 'scrollWidth', { configurable: true, value: 2400 });
      Object.defineProperty(sheet, 'clientWidth', { configurable: true, value: 960 });
      const left = press('ArrowLeft');
      press('ArrowRight');
      // The browser still scrolls the sheet: nothing is prevented.
      expect(left.defaultPrevented).toBe(false);
      // Up and Down, and an arrow with a modifier, are not the sheet's to keep.
      press('ArrowDown');
      press('ArrowRight', { altKey: true });
      expect(reached).toEqual(['ArrowDown', 'ArrowRight']);

      Object.defineProperty(sheet, 'scrollWidth', { configurable: true, value: 960 });
      press('ArrowRight');
      expect(reached).toEqual(['ArrowDown', 'ArrowRight', 'ArrowRight']);
    });

    it('renders Markdown as sanitised HTML, without its scripts or handlers', async () => {
      detail.fetchBlob.mockReturnValue(
        textBlob('# Title\n\n**bold** <script>alert(1)</script> <img src=x onerror=alert(1)>'),
      );
      await render(doc('text/markdown'));

      const block = element.querySelector('.lib-viewer-file-stage__markdown');
      expect(block?.querySelector('h1')?.textContent).toBe('Title');
      expect(block?.querySelector('strong')?.textContent).toBe('bold');
      expect(block?.querySelector('script, img, [onerror]')).toBeNull();
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: false });

      expect(viewerFileKind(doc('text/x-web-markdown'))).toBe('markdown');
      expect(viewerFileKind(doc('', {}, { name: 'README.md' }))).toBe('markdown');
    });

    it('shows HTML in a frame that runs no script, its markup sanitised', async () => {
      detail.fetchBlob.mockReturnValue(
        textBlob(
          '<h1>Hello</h1><script>parent.alert(1)</script><p onclick="alert(1)">x</p>',
          'text/html',
        ),
      );
      await render(doc('text/html'));

      const frame = element.querySelector<HTMLIFrameElement>('iframe.lib-viewer-file-stage__html');
      expect(frame).not.toBeNull();
      expect(frame!.hasAttribute('sandbox')).toBe(true);
      expect(frame!.getAttribute('sandbox')).not.toContain('allow-scripts');
      expect(frame!.getAttribute('title')).toBe('Quarterly report');
      const srcdoc = frame!.getAttribute('srcdoc') ?? '';
      expect(srcdoc).toContain('<h1>Hello</h1>');
      expect(srcdoc).not.toContain('<script');
      expect(srcdoc).not.toContain('onclick');
      expect(frame!.hasAttribute('src')).toBe(false);
      expect(lastLayout()).toMatchObject({ state: 'ready', paged: false });

      expect(viewerFileKind(doc('', {}, { name: 'page.htm' }))).toBe('html');
    });

    it('gives the frame no remote URL to fetch or follow, keeping data images and page links', async () => {
      detail.fetchBlob.mockReturnValue(
        textBlob(
          '<p><img alt="beacon" src="https://tracker.example/open.png">' +
            '<img alt="inline" src="data:image/png;base64,AAAA">' +
            '<img alt="set" srcset="https://tracker.example/2x.png 2x">' +
            // A list whose first candidate is local: the remote one after it is still a fetch.
            '<img alt="mixed" src="data:image/png;base64,BBBB" ' +
            'srcset="data:image/png;base64,BBBB 1x, https://tracker.example/mixed.png 2x">' +
            '<a href="https://elsewhere.example/">away</a> <a href="#top">top</a></p>' +
            // A data: link would load markup this never filtered into the frame.
            '<a href="data:text/html,&lt;img src=https://tracker.example/x.png&gt;">inner</a>' +
            '<div style="background: url(https://tracker.example/bg.png)">styled</div>' +
            '<style>p { background: url(https://tracker.example/sheet.png) }</style>' +
            '<link rel="stylesheet" href="https://tracker.example/s.css">',
          'text/html',
        ),
      );
      await render(doc('text/html'));

      const frame = element.querySelector<HTMLIFrameElement>('iframe.lib-viewer-file-stage__html');
      const srcdoc = frame!.getAttribute('srcdoc') ?? '';
      // Load-bearing: opening the file fetches nothing, and no link leaves the page.
      expect(srcdoc).not.toContain('tracker.example');
      expect(srcdoc).not.toContain('elsewhere.example');
      // Negative: what stays inside the markup is kept, and so is the text.
      expect(srcdoc).toContain('data:image/png;base64,AAAA');
      expect(srcdoc).toContain('href="#top"');
      expect(srcdoc).not.toContain('href="data:');
      expect(srcdoc).toContain('away');
      expect(frame!.getAttribute('referrerpolicy')).toBe('no-referrer');
    });

    it('falls back without a request for text over 5 MB, and for text that arrives over it', async () => {
      await render(doc('text/plain', {}, { length: VIEWER_TEXT_MAX_BYTES + 1 }));
      expect(detail.fetchBlob).not.toHaveBeenCalled();
      expect(fallback()).not.toBeNull();

      const big = new Blob(['x']);
      Object.defineProperty(big, 'size', { value: VIEWER_TEXT_MAX_BYTES + 1 });
      const text = vi.spyOn(big, 'text');
      detail.fetchBlob.mockReturnValue(of(big));
      await render(doc('text/html', {}, { length: 0 }));
      expect(detail.fetchBlob).toHaveBeenCalled();
      expect(text).not.toHaveBeenCalled();
      expect(element.querySelector('iframe')).toBeNull();
      expect(fallback()).not.toBeNull();
    });

    it('falls back when the text cannot be fetched', async () => {
      detail.fetchBlob.mockReturnValue(serverError(403));
      await render(doc('text/plain'));

      expect(textOf()).toBeNull();
      expect(fallback()).not.toBeNull();
    });
  });

  describe('audio', () => {
    it('plays an audio file in the browser player, not paged', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['a'], { type: 'audio/mpeg' })));
      await render(doc('audio/mpeg'));

      const audio = element.querySelector('audio');
      expect(audio?.getAttribute('src')).toBe(created[0]);
      expect(audio?.hasAttribute('controls')).toBe(true);
      expect(audio?.getAttribute('aria-label')).toBe('Quarterly report');
      expect(lastLayout()).toEqual({ state: 'ready', paged: false, pageCount: 1, pdf: null });
    });

    it('recognises .mp3 and .wav by extension, and plays one served with no type', async () => {
      expect(viewerFileKind(doc('', {}, { name: 'take.mp3' }))).toBe('audio');
      expect(viewerFileKind(doc('application/octet-stream', {}, { name: 'take.wav' }))).toBe(
        'audio',
      );
      detail.fetchBlob.mockReturnValue(of(new Blob(['a'], { type: 'application/octet-stream' })));
      await render(doc('', {}, { name: 'take.wav' }));
      expect(element.querySelector('audio')).not.toBeNull();
    });

    it('falls back when the audio is served as something else, or cannot be decoded', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['<p>'], { type: 'text/html' })));
      await render(doc('audio/mpeg'));
      expect(element.querySelector('audio')).toBeNull();
      expect(fallback()).not.toBeNull();
      expect(created).toHaveLength(0);

      detail.fetchBlob.mockReturnValue(of(new Blob(['a'], { type: 'audio/wav' })));
      await render(doc('audio/wav'));
      element.querySelector('audio')!.dispatchEvent(new Event('error'));
      fixture.detectChanges();
      expect(fallback()).not.toBeNull();
      expect(revoked).toContain(created.at(-1));
    });

    it('revokes the audio’s object URL when the file changes', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['a'], { type: 'audio/mpeg' })));
      await render(doc('audio/mpeg'));
      host.file.set(doc('application/zip', { uid: 'doc-2' }));
      fixture.detectChanges();
      await settle();

      expect(created).toHaveLength(1);
      expect(revoked).toEqual(created);
    });
  });

  describe('fallback and loading', () => {
    it('falls back without a request for a type it does not preview', async () => {
      await render(doc('application/zip'));

      expect(Object.values(detail).every((fn) => fn.mock.calls.length === 0)).toBe(true);
      expect(fallback()?.textContent).toContain('No preview for this file type.');
      expect(downloadButton()).toBeDefined();
    });

    it('offers no Download when the document has no file', async () => {
      await render(doc(null));

      expect(fallback()).not.toBeNull();
      expect(downloadButton()).toBeUndefined();
    });

    it('shows a spinner while the file is fetched', async () => {
      const pending = new Subject<Blob>();
      detail.fetchBlob.mockReturnValue(pending);
      await render(doc('application/pdf'));

      expect(element.querySelector('nxs-spinner')).not.toBeNull();
      expect(lastLayout()).toEqual({ state: 'loading', paged: false, pageCount: 1, pdf: null });

      pending.next(new Blob(['%PDF'], { type: 'application/pdf' }));
      await settle();
      expect(element.querySelector('nxs-spinner')).toBeNull();
      expect(pages()).toHaveLength(3);
    });
  });

  describe('releasing', () => {
    it('closes the previous PDF when the file changes, after reporting the new layout', async () => {
      await render(doc('application/pdf'));
      host.file.set(doc('application/zip', { uid: 'doc-2' }));
      fixture.detectChanges();
      await settle();

      expect(pdfjs.state.destroyedDocs).toBe(1);
      expect(lastLayout().state).toBe('fallback');
    });

    it('closes the PDF when it is destroyed', async () => {
      await render(doc('application/pdf'));
      fixture.destroy();

      expect(pdfjs.state.destroyedDocs).toBe(1);
    });

    it('aborts a PDF still opening when the file changes, and closes it if it opens anyway', async () => {
      pdfjs.state.pendingOpen = () => undefined;
      await render(doc('application/pdf'));
      const open = pdfjs.state.pendingOpen!;
      host.file.set(doc('application/zip', { uid: 'doc-2' }));
      fixture.detectChanges();
      await settle();

      expect(pdfjs.state.destroyedTasks).toBe(1);
      open(undefined);
      await settle();
      expect(pdfjs.state.destroyedDocs).toBe(1);
      expect(lastLayout().state).toBe('fallback');
    });

    it('revokes a picture’s object URL when the file changes', async () => {
      detail.fetchBlob.mockReturnValue(of(new Blob(['p'], { type: 'image/png' })));
      await render(doc('image/png'));
      host.file.set(doc('application/zip', { uid: 'doc-2' }));
      fixture.detectChanges();
      await settle();

      expect(revoked).toEqual(created);
    });
  });
});
