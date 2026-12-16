import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import type { ViewerFileLayout } from './viewer-file-stage.component';
import { ViewerPdf } from './viewer-pdf';
import {
  VIEWER_PRINT_CLASS,
  VIEWER_PRINT_MAX_PAGES,
  VIEWER_PRINT_MAX_PIXELS,
  VIEWER_PRINT_CLEANUP_MS,
  ViewerPrint,
  viewerCanPrint,
  viewerPrintZoom,
} from './viewer-print';

function doc(overrides: Partial<NuxeoDocument> = {}): NuxeoDocument {
  return {
    uid: 'a',
    title: 'a.pdf',
    type: 'File',
    path: '/default-domain/workspaces/a',
    lastModified: '2026-12-01T00:00:00Z',
    properties: { 'file:content': { name: 'a.pdf', 'mime-type': 'application/pdf', length: 10 } },
    ...overrides,
  };
}

const picture = doc({
  uid: 'p',
  type: 'Picture',
  title: 'p.png',
  properties: {
    'file:content': { name: 'p.png', 'mime-type': 'image/png', length: 10 },
    'picture:views': [
      { title: 'Small', content: { name: 's.jpg' } },
      { title: 'FullHD', content: { name: 'f.jpg' } },
    ],
  },
});

/** An opened PDF of Letter pages, as the stage holds one: `draw` hands back a canvas per page. */
function openedPdf(pageCount: number) {
  const pdf = Object.create(ViewerPdf.prototype) as ViewerPdf;
  const draw = vi.fn<ViewerPdf['draw']>(() => ({
    done: Promise.resolve(document.createElement('canvas')),
    cancel: () => undefined,
  }));
  Object.defineProperties(pdf, {
    pageCount: { value: pageCount },
    // 612 x 792 points, in CSS pixels at 100%.
    sizes: { value: Array.from({ length: pageCount }, () => ({ width: 816, height: 1056 })) },
    draw: { value: draw },
  });
  return { pdf, draw };
}

const pdfLayout = (pdf: ViewerPdf): ViewerFileLayout => ({
  state: 'ready',
  paged: true,
  pageCount: pdf.pageCount,
  pdf,
});
const pictureLayout: ViewerFileLayout = { state: 'ready', paged: false, pageCount: 1, pdf: null };

describe('ViewerPrint', () => {
  let printer: ViewerPrint;
  let detail: { fetchBlob: ReturnType<typeof vi.fn>; fetchBlobByXpath: ReturnType<typeof vi.fn> };
  let created: string[];
  let revoked: string[];
  /** What was in the page each time the browser was asked to print. */
  let printed: { sheets: number; sources: string[]; styles: string }[];
  let natural = { width: 1600, height: 1200 };

  const sheetsLeft = () => document.querySelectorAll(`.${VIEWER_PRINT_CLASS}`).length;

  beforeEach(() => {
    created = [];
    revoked = [];
    printed = [];
    natural = { width: 1600, height: 1200 };
    let next = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:print-${(next += 1)}`;
      created.push(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => revoked.push(url));
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob(['png'], { type: 'image/png' }));
    });
    // jsdom decodes no image: report each as decoded, at the picture's size.
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockImplementation(
      () => natural.width,
    );
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockImplementation(
      () => natural.height,
    );
    vi.spyOn(window, 'print').mockImplementation(() => {
      const root = document.querySelector(`.${VIEWER_PRINT_CLASS}`);
      printed.push({
        sheets: root?.querySelectorAll(`.${VIEWER_PRINT_CLASS}__page`).length ?? 0,
        sources: [...(root?.querySelectorAll('img') ?? [])].map((image) => image.src),
        styles: root?.querySelector('style')?.textContent ?? '',
      });
    });

    detail = {
      fetchBlob: vi.fn(() => of(new Blob(['png'], { type: 'image/png' }))),
      fetchBlobByXpath: vi.fn(() => of(new Blob(['jpg'], { type: 'image/jpeg' }))),
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: DocumentDetailService, useValue: detail },
      ],
    });
    printer = TestBed.inject(ViewerPrint);
  });

  afterEach(() => {
    window.dispatchEvent(new Event('afterprint'));
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('prints each page of the opened PDF on its own sheet at the PDF’s page size, then lets go of it all', async () => {
    const { pdf, draw } = openedPdf(3);
    await firstValueFrom(printer.print(doc(), pdfLayout(pdf)));

    // Load-bearing: one sheet per page, drawn again at 150 dpi with the print intent.
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(printed[0].sheets).toBe(3);
    expect(printed[0].sources).toEqual(created);
    expect(draw).toHaveBeenCalledTimes(3);
    expect(draw.mock.calls.map((call) => call[0])).toEqual([1, 2, 3]);
    for (const call of draw.mock.calls) {
      expect(call.slice(2)).toEqual([0, 1, 'print']);
      // 150 dpi: the zoom times 96/72 is 150/72.
      expect((call[1] * 96) / 72).toBeCloseTo(150 / 72, 6);
    }
    // Only the sheets print, at the PDF's own page size, edge to edge.
    expect(printed[0].styles).toContain('@page { size: 612pt 792pt; margin: 0; }');
    expect(printed[0].styles).toContain(`body > :not(.${VIEWER_PRINT_CLASS}) { display: none`);
    expect(printed[0].styles).toContain(`@media screen { .${VIEWER_PRINT_CLASS} { display: none`);
    // The PDF is the stage's: nothing is fetched again.
    expect(detail.fetchBlob).not.toHaveBeenCalled();

    // Load-bearing: afterprint removes the sheets and revokes every URL made for them.
    expect(sheetsLeft()).toBe(1);
    window.dispatchEvent(new Event('afterprint'));
    expect(sheetsLeft()).toBe(0);
    expect(revoked.sort()).toEqual([...created].sort());
  });

  it('lets go of the sheets after a minute when the browser never says printing ended', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { pdf } = openedPdf(1);
    await firstValueFrom(printer.print(doc(), pdfLayout(pdf)));
    expect(sheetsLeft()).toBe(1);
    vi.advanceTimersByTime(VIEWER_PRINT_CLEANUP_MS - 1);
    expect(sheetsLeft()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(sheetsLeft()).toBe(0);
    expect(revoked).toEqual(created);
  });

  it('leaves a print handed to the browser alone until it is let go: a second Print meanwhile prints nothing', async () => {
    // A browser whose print() returns before its dialog closes, saying nothing yet (headless
    // WebKit 27.2 measured: print() returned, and no afterprint within 500 ms).
    const { pdf } = openedPdf(1);
    await firstValueFrom(printer.print(doc(), pdfLayout(pdf)));
    const first = [...created];
    expect(window.print).toHaveBeenCalledTimes(1);

    const emitted = vi.fn();
    await new Promise<void>((resolve, reject) =>
      printer.print(doc(), pdfLayout(openedPdf(1).pdf)).subscribe({
        next: emitted,
        complete: resolve,
        error: reject,
      }),
    );
    // Load-bearing: the first print's sheets and URLs are still there for its dialog, and the
    // second press did not ask the browser to print over it.
    expect(emitted).not.toHaveBeenCalled();
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(sheetsLeft()).toBe(1);
    expect(revoked).toEqual([]);
    expect(document.querySelector<HTMLImageElement>(`.${VIEWER_PRINT_CLASS} img`)?.src).toBe(
      first[0],
    );

    // Once the browser says it is done, Print prints again.
    window.dispatchEvent(new Event('afterprint'));
    expect(revoked).toEqual(first);
    await firstValueFrom(printer.print(doc(), pdfLayout(openedPdf(1).pdf)));
    expect(window.print).toHaveBeenCalledTimes(2);
  });

  it('replaces a print still being prepared when Print is pressed again', async () => {
    let finish: (canvas: HTMLCanvasElement) => void = () => undefined;
    const { pdf, draw } = openedPdf(1);
    draw.mockImplementationOnce(() => ({
      done: new Promise<HTMLCanvasElement>((resolve) => (finish = resolve)),
      cancel: () => undefined,
    }));
    const superseded = vi.fn();
    printer.print(doc(), pdfLayout(pdf)).subscribe({ next: superseded });
    await firstValueFrom(printer.print(doc(), pdfLayout(openedPdf(1).pdf)));
    finish(document.createElement('canvas'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(superseded).not.toHaveBeenCalled();
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(sheetsLeft()).toBe(1);
  });

  it('prints the picture alone, the view the stage shows, fitted on one sheet, landscape when wide', async () => {
    await firstValueFrom(printer.print(picture, pictureLayout));
    // FullHD before Small, through the authenticated client, as the stage fetches it.
    expect(detail.fetchBlobByXpath).toHaveBeenCalledWith('p', 'picture:views/1/content');
    expect(printed[0].sheets).toBe(1);
    expect(printed[0].sources).toEqual([created[0]]);
    expect(printed[0].styles).toContain('@page { size: landscape; margin: 12mm; }');
    expect(printed[0].styles).toContain('max-width: 100%; max-height: 100%; object-fit: contain;');
    expect(printed[0].styles).toContain(`body > :not(.${VIEWER_PRINT_CLASS}) { display: none`);
    window.dispatchEvent(new Event('afterprint'));
    expect(revoked).toEqual(created);

    natural = { width: 900, height: 1600 };
    await firstValueFrom(printer.print(picture, pictureLayout));
    expect(printed[1].styles).toContain('@page { margin: 12mm; }');
  });

  it('refuses what cannot be printed, leaving nothing behind', async () => {
    const video = doc({
      type: 'Video',
      properties: { 'file:content': { name: 'v.mp4', 'mime-type': 'video/mp4', length: 10 } },
    });
    await expect(firstValueFrom(printer.print(video, pictureLayout))).rejects.toThrow();
    // A picture served as something else is not printed either.
    detail.fetchBlobByXpath.mockReturnValue(of(new Blob(['<html>'], { type: 'text/html' })));
    await expect(firstValueFrom(printer.print(picture, pictureLayout))).rejects.toThrow();
    expect(window.print).not.toHaveBeenCalled();
    expect(sheetsLeft()).toBe(0);
    expect(revoked).toEqual(created);
  });

  it('cancels when unsubscribed before the print, revoking what it had made', async () => {
    let finish: (canvas: HTMLCanvasElement) => void = () => undefined;
    const { pdf, draw } = openedPdf(2);
    draw.mockImplementationOnce(() => ({
      done: new Promise<HTMLCanvasElement>((resolve) => (finish = resolve)),
      cancel: () => undefined,
    }));
    const subscription = printer.print(doc(), pdfLayout(pdf)).subscribe();
    subscription.unsubscribe();
    finish(document.createElement('canvas'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(window.print).not.toHaveBeenCalled();
    expect(sheetsLeft()).toBe(0);
    expect(revoked).toEqual(created);
  });

  it('prints nothing once no longer wanted, completing without emitting and leaving nothing', async () => {
    // Wanted while the PDF's pages are drawn, not by the time they are: the user stepped away.
    let wanted = true;
    const { pdf, draw } = openedPdf(2);
    const drawn = vi.fn();
    draw.mockImplementation(() => {
      drawn();
      if (drawn.mock.calls.length === 2) wanted = false;
      const canvas = document.createElement('canvas');
      canvas.width = 10;
      canvas.height = 10;
      return { done: Promise.resolve(canvas), cancel: () => undefined };
    });
    const emitted = vi.fn();
    await new Promise<void>((resolve, reject) =>
      printer
        .print(doc(), pdfLayout(pdf), () => wanted)
        .subscribe({
          next: emitted,
          complete: resolve,
          error: reject,
        }),
    );
    expect(emitted).not.toHaveBeenCalled();
    expect(window.print).not.toHaveBeenCalled();
    expect(sheetsLeft()).toBe(0);
    expect(revoked).toEqual(created);
  });

  it('aborts the picture’s request when the print is cancelled', () => {
    let aborted = false;
    detail.fetchBlobByXpath.mockReturnValue(
      new Observable<Blob>(() => () => {
        aborted = true;
      }),
    );
    const subscription = printer.print(picture, pictureLayout).subscribe();
    expect(aborted).toBe(false);
    subscription.unsubscribe();
    // Load-bearing: the request is unsubscribed, which aborts it.
    expect(aborted).toBe(true);
  });

  it('forgets a print cancelled while its picture is fetched, so the service keeps no viewer', () => {
    // The aborted request never settles, so only the cancel can let go of the job, and of the
    // `stillWanted` closure, which holds the viewer that asked.
    detail.fetchBlobByXpath.mockReturnValue(new Observable<Blob>(() => undefined));
    const subscription = printer.print(picture, pictureLayout, () => true).subscribe();
    const held = () => (printer as unknown as { preparing: unknown }).preparing;
    expect(held()).not.toBeNull();
    subscription.unsubscribe();
    expect(held()).toBeNull();
  });

  it('prints a picture served with no type, as the stage shows it', async () => {
    for (const type of ['', 'application/octet-stream', 'binary/octet-stream']) {
      detail.fetchBlobByXpath.mockReturnValue(of(new Blob(['jpg'], { type })));
      await firstValueFrom(printer.print(picture, pictureLayout));
      window.dispatchEvent(new Event('afterprint'));
    }
    expect(window.print).toHaveBeenCalledTimes(3);
    expect(printed.map((sheet) => sheet.sheets)).toEqual([1, 1, 1]);
  });

  it('cancels the page being drawn when the print is cancelled, and encodes nothing after', async () => {
    let finish: (canvas: HTMLCanvasElement) => void = () => undefined;
    const cancel = vi.fn();
    const { pdf, draw } = openedPdf(2);
    draw.mockImplementationOnce(() => ({
      done: new Promise<HTMLCanvasElement>((resolve) => (finish = resolve)),
      cancel,
    }));
    const encode = vi.mocked(HTMLCanvasElement.prototype.toBlob);
    const encoded = encode.mock.calls.length;
    const subscription = printer.print(doc(), pdfLayout(pdf)).subscribe();
    await Promise.resolve();
    subscription.unsubscribe();
    expect(cancel).toHaveBeenCalledTimes(1);
    // The drawing finishes anyway: its canvas is not encoded, and no next page is drawn.
    finish(document.createElement('canvas'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(encode.mock.calls.length).toBe(encoded);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(window.print).not.toHaveBeenCalled();
    expect(sheetsLeft()).toBe(0);
  });

  it('prints a long PDF at the resolution that keeps all its pages within the pixel budget', async () => {
    // 100 Letter pages at 150 dpi are 1275 × 1650 px each, 210 megapixels in all.
    const { pdf, draw } = openedPdf(100);
    await firstValueFrom(printer.print(doc(), pdfLayout(pdf)));
    const zoom = draw.mock.calls[0][1];
    for (const call of draw.mock.calls) expect(call[1]).toBe(zoom);
    const pixels = 100 * 816 * 1056 * zoom ** 2;
    expect(pixels).toBeLessThanOrEqual(VIEWER_PRINT_MAX_PIXELS + 1);
    expect(pixels).toBeGreaterThan(VIEWER_PRINT_MAX_PIXELS * 0.999);
    expect(viewerPrintZoom(openedPdf(3).pdf.sizes)).toBeCloseTo(150 / 96, 9);
  });

  it('does not offer Print for a PDF longer than it can hold', () => {
    const file = doc();
    expect(viewerCanPrint(file, pdfLayout(openedPdf(VIEWER_PRINT_MAX_PAGES).pdf))).toBe(true);
    expect(viewerCanPrint(file, pdfLayout(openedPdf(VIEWER_PRINT_MAX_PAGES + 1).pdf))).toBe(false);
  });

  it('says what is printable: a PDF or Office file with its pages open, a shown picture', () => {
    const { pdf } = openedPdf(1);
    const office = doc({
      properties: {
        'file:content': { name: 'o.odt', 'mime-type': 'application/vnd.oasis.opendocument.text' },
      },
    });
    expect(viewerCanPrint(doc(), pdfLayout(pdf))).toBe(true);
    expect(viewerCanPrint(office, pdfLayout(pdf))).toBe(true);
    expect(viewerCanPrint(picture, pictureLayout)).toBe(true);
    expect(viewerCanPrint(doc(), pictureLayout)).toBe(false);
    expect(viewerCanPrint(picture, { ...pictureLayout, state: 'loading' })).toBe(false);
    expect(viewerCanPrint(picture, { ...pictureLayout, state: 'fallback' })).toBe(false);
    expect(viewerCanPrint(doc({ type: 'Note', properties: {} }), pictureLayout)).toBe(false);
    expect(viewerCanPrint(null, pictureLayout)).toBe(false);
  });
});
