import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Observable, take } from 'rxjs';

import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { viewerFileKind, viewerPictureXpath, viewerServedAs } from './viewer-file-kind';
import type { ViewerFileLayout } from './viewer-file-stage.component';
import { VIEWER_PDF_CSS_SCALE, type ViewerPdf, viewerPdfOf } from './viewer-pdf';

/**
 * The resolution a PDF page is printed at: 150 dots per inch, as pdf.js's own viewer prints
 * (`PRINT_UNITS`). Passed to `ViewerPdf.draw` as a zoom, which multiplies it by 96/72 itself.
 */
const PRINT_ZOOM = 150 / 72 / VIEWER_PDF_CSS_SCALE;

/**
 * How long the print sheets stay in the page when the browser never says printing ended: 60 s.
 * Chromium's `print()` blocks until its dialog closes and fires `afterprint` at once; this is the
 * fallback for a browser that fires neither in time. Each browser takes what it prints when
 * `print()` is called, so removing the sheets afterwards cannot change what is printed.
 */
export const VIEWER_PRINT_CLEANUP_MS = 60_000;

/**
 * The most pages a PDF can have to be printed from the viewer. Every page is drawn, encoded and
 * decoded before `print()`, since the browser prints the page as it is then, so a longer one
 * would hold more than a tab can: Print is not offered for it (Download is).
 */
export const VIEWER_PRINT_MAX_PAGES = 200;

/**
 * The most pixels a print draws across all its pages: about 75 Letter pages at 150 dpi. A longer
 * PDF is printed at the resolution that keeps it under, so its memory is bounded as well as its
 * page count.
 */
export const VIEWER_PRINT_MAX_PIXELS = 160_000_000;

/** The zoom a PDF's pages are printed at: 150 dpi, lowered so all of them fit the pixel budget. */
export function viewerPrintZoom(sizes: readonly { width: number; height: number }[]): number {
  const pixels = sizes.reduce((sum, size) => sum + size.width * size.height, 0) * PRINT_ZOOM ** 2;
  return pixels > VIEWER_PRINT_MAX_PIXELS
    ? PRINT_ZOOM * Math.sqrt(VIEWER_PRINT_MAX_PIXELS / pixels)
    : PRINT_ZOOM;
}

/** The class of the element holding the print sheets, the only thing a print shows. */
export const VIEWER_PRINT_CLASS = 'lib-viewer-print';

/** The margin round a printed picture. A PDF is printed edge to edge at its own page size. */
const PICTURE_MARGIN = '12mm';

/**
 * Whether the stage's file can be printed now: a PDF, or an Office file shown as its PDF, once its
 * pages are open; a picture once it shows. Not a video, nor a file the stage could not show, nor
 * anything still loading.
 */
export function viewerCanPrint(
  doc: NuxeoDocument | null,
  layout: ViewerFileLayout | null,
): boolean {
  if (!doc || !layout || layout.state !== 'ready') return false;
  const kind = viewerFileKind(doc);
  if (kind === 'pdf' || kind === 'office') {
    const pdf = viewerPdfOf(layout.pdf);
    return pdf !== null && pdf.pageCount <= VIEWER_PRINT_MAX_PAGES;
  }
  return kind === 'picture';
}

/**
 * The stylesheet a print uses: nothing but the sheets is printed, each sheet is one page, and what
 * is on it is fitted to the page. On screen the sheets are not shown. pdf.js's viewer prints the
 * same way (its `#printContainer` and `.printedPage`).
 */
function printStyles(pageRule: string): string {
  const sheet = `.${VIEWER_PRINT_CLASS}__page`;
  return [
    `@page { ${pageRule} }`,
    `@media screen { .${VIEWER_PRINT_CLASS} { display: none !important; } }`,
    '@media print {',
    '  html, body { height: 100% !important; width: 100% !important; margin: 0 !important;',
    '    padding: 0 !important; overflow: visible !important; }',
    `  body > :not(.${VIEWER_PRINT_CLASS}) { display: none !important; }`,
    `  .${VIEWER_PRINT_CLASS} { display: block !important; height: 100%; width: 100%; }`,
    `  ${sheet} { box-sizing: border-box; height: 100%; width: 100%; display: flex;`,
    '    align-items: center; justify-content: center; overflow: hidden;',
    '    break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always; }',
    `  ${sheet}:last-child { break-after: auto; page-break-after: auto; }`,
    `  ${sheet} img { display: block; max-width: 100%; max-height: 100%; object-fit: contain; }`,
    '}',
  ].join('\n');
}

/** One print: the object URLs it made and the sheets it put in the page, all let go by `dispose`. */
class ViewerPrintJob {
  private readonly urls: string[] = [];
  private readonly teardowns = new Set<() => void>();
  private root: HTMLElement | null = null;
  disposed = false;

  /**
   * Runs `teardown` when the job is disposed — at once if it is already — so cancelling a print
   * also stops the request or drawing under way for it. Returns a function that forgets it, for
   * when that work has finished on its own.
   */
  onDispose(teardown: () => void): () => void {
    if (this.disposed) {
      teardown();
      return () => undefined;
    }
    this.teardowns.add(teardown);
    return () => this.teardowns.delete(teardown);
  }

  constructor(
    private readonly document: Document,
    private readonly stillWanted: () => boolean = () => true,
  ) {}

  /**
   * Whether the print is over: cancelled, or no longer wanted, in which case it is disposed now.
   * Asked between the steps of preparing it and just before the browser is asked to print.
   */
  abandoned(): boolean {
    if (!this.disposed && !this.stillWanted()) this.dispose();
    return this.disposed;
  }

  /** An object URL for `blob`, revoked with the job; revoked at once if the job is over. */
  url(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    if (this.disposed) URL.revokeObjectURL(url);
    else this.urls.push(url);
    return url;
  }

  /**
   * Puts one sheet per image in the page, waits for each image to decode, then sets the page rule
   * `pageRule` gives for them.
   */
  async show(
    urls: readonly string[],
    pageRule: (images: readonly HTMLImageElement[]) => string,
  ): Promise<void> {
    const root = this.document.createElement('div');
    root.className = VIEWER_PRINT_CLASS;
    // For the printer only: nothing in it is for a screen reader, and it is never shown on screen.
    root.setAttribute('aria-hidden', 'true');
    const style = this.document.createElement('style');
    root.append(style);
    const images = urls.map((url) => {
      const sheet = this.document.createElement('div');
      sheet.className = `${VIEWER_PRINT_CLASS}__page`;
      const image = this.document.createElement('img');
      image.alt = '';
      image.src = url;
      sheet.append(image);
      root.append(sheet);
      return image;
    });
    this.root = root;
    this.document.body.append(root);
    await Promise.all(images.map(loaded));
    style.textContent = printStyles(pageRule(images));
  }

  /** Removes the sheets and revokes every object URL. Safe to call twice. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const teardown of [...this.teardowns]) teardown();
    this.teardowns.clear();
    this.root?.remove();
    this.root = null;
    for (const url of this.urls.splice(0)) URL.revokeObjectURL(url);
  }
}

/**
 * The first value of `source`, as `firstValueFrom` gives it, but with the subscription the job's:
 * disposing the job (cancelling the print) unsubscribes, which aborts the request. The promise is
 * then left unsettled, as nothing waits on a disposed job.
 */
function firstOf<T>(job: ViewerPrintJob, source: Observable<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let received = false;
    const subscription = source.pipe(take(1)).subscribe({
      next: (value) => {
        received = true;
        resolve(value);
      },
      error: (error: unknown) => reject(error),
      complete: () => {
        if (!received) reject(new Error('The request completed without a value.'));
      },
    });
    // Forgotten once the request is over, so a later dispose has nothing left to stop.
    if (!subscription.closed) subscription.add(job.onDispose(() => subscription.unsubscribe()));
  });
}

/** Settles once the image has decoded; rejects when it cannot be. */
function loaded(image: HTMLImageElement): Promise<void> {
  if (image.complete && image.naturalWidth > 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    image.addEventListener('load', () => resolve(), { once: true });
    image.addEventListener('error', () => reject(new Error('A print sheet did not decode.')), {
      once: true,
    });
  });
}

/** The canvas as a PNG. */
function pngOf(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error('A page could not be encoded.')),
    ),
  );
}

/**
 * Prints the file on the viewer's stage, and only the file (NXSAT-872).
 *
 * - **PDF, and Office as its PDF**: each page of the PDF the stage has open is drawn again at 150
 *   dpi with pdf.js's print intent, made a PNG and put on its own sheet, and the page size is the
 *   PDF's first page with no margin — what pdf.js's own viewer does to print. The PDF is not
 *   fetched again: the stage's copy, read through the authenticated client, is drawn from.
 * - **Picture**: the view the stage shows (FullHD, else Medium, else Small, else the file), fetched
 *   through the authenticated client, alone on one sheet, fitted inside a 12 mm margin; landscape
 *   when it is wider than tall.
 *
 * The sheets go at the end of `<body>` with a print stylesheet that hides everything else, so the
 * application around the file is not printed, then `window.print()` is called. A PDF loaded into a
 * hidden iframe from a blob URL was tried first and not used, because what happens depends on the
 * browser's PDF plugin: measured with Playwright, Chromium without its PDF viewer
 * (`navigator.pdfViewerEnabled` false, as in a headless or policy-restricted Chrome) never loads
 * the iframe and saves the file as a download instead, while WebKit loads it into its own plugin
 * `<embed>`. Drawing the pages ourselves behaves the same in both, and is what pdf.js does for
 * every browser.
 *
 * Afterwards, on `afterprint` or after {@link VIEWER_PRINT_CLEANUP_MS}, the sheets are removed and
 * every object URL made for them revoked. They are also let go when the print is cancelled
 * (unsubscribed) or fails before the print dialog, and when another print starts while it is still
 * being prepared. Once the browser has been asked to print, the sheets are its dialog's until then:
 * a Print pressed meanwhile prints nothing (see {@link ViewerPrint.print}).
 */
@Injectable({ providedIn: 'root' })
export class ViewerPrint {
  private readonly document = inject(DOCUMENT);
  private readonly detail = inject(DocumentDetailService);
  /** The print being prepared, if any: another print replaces it. */
  private preparing: ViewerPrintJob | null = null;
  /**
   * The print the browser has been asked for and not let go yet, if any: its dialog may still be
   * open and reading its sheets. A browser whose `print()` returns before its dialog closes keeps
   * it here until `afterprint` or the timeout — measured, headless WebKit 27.2 returns at once and
   * fires no `afterprint` — while Chromium's blocking `print()` has let it go before returning.
   */
  private submitted: ViewerPrintJob | null = null;

  /**
   * Prints `doc` as the stage shows it (`layout`, its last `layoutChange`). Emits once the browser
   * has been asked to print, and completes; errors when the file cannot be prepared, and when it is
   * not printable ({@link viewerCanPrint}). Unsubscribing before then cancels it.
   *
   * `stillWanted` is asked between the steps of preparing the print, and last just before the
   * browser would be asked to print: when it says no (the user has moved on, and the caller has not
   * unsubscribed yet), nothing is printed, the sheets are let go and the print completes without
   * emitting.
   *
   * While an earlier print is with the browser ({@link submitted}), this one prints nothing and
   * completes without emitting: tearing that print's sheets down, or adding a second set beside
   * them, could change what its dialog prints. Ignored rather than queued, because a queued print
   * would open its dialog whenever the first is let go — up to a minute later, after the user may
   * have moved to another file — and the user who wants it can press Print again then.
   */
  print(
    doc: NuxeoDocument,
    layout: ViewerFileLayout,
    stillWanted: () => boolean = () => true,
  ): Observable<void> {
    return new Observable<void>((subscriber) => {
      if (this.submitted) {
        subscriber.complete();
        return;
      }
      this.preparing?.dispose();
      const job = new ViewerPrintJob(this.document, stillWanted);
      this.preparing = job;
      let printing = false;
      this.prepare(job, doc, layout).then(
        () => {
          if (this.preparing === job) this.preparing = null;
          if (job.abandoned()) {
            subscriber.complete();
            return;
          }
          printing = true;
          this.printAndRelease(job);
          subscriber.next();
          subscriber.complete();
        },
        (error: unknown) => {
          if (this.preparing === job) this.preparing = null;
          job.dispose();
          subscriber.error(error);
        },
      );
      return () => {
        if (!printing) job.dispose();
        // A cancelled fetch never settles `prepare`, so its callbacks cannot forget the job: this
        // does, or the service would keep the job, and the viewer its `stillWanted` captures.
        if (this.preparing === job) this.preparing = null;
      };
    });
  }

  private async prepare(
    job: ViewerPrintJob,
    doc: NuxeoDocument,
    layout: ViewerFileLayout,
  ): Promise<void> {
    if (!viewerCanPrint(doc, layout)) throw new Error('This file cannot be printed.');
    const pdf = viewerPdfOf(layout.pdf);
    if (pdf) {
      await this.preparePdf(job, pdf);
      return;
    }
    const xpath = viewerPictureXpath(doc);
    const blob = await firstOf(
      job,
      xpath ? this.detail.fetchBlobByXpath(doc.uid, xpath) : this.detail.fetchBlob(doc.uid),
    );
    if (job.abandoned()) return;
    // As the stage shows it: served as an image, or with no type; the sheet's decode checks the bytes.
    if (!viewerServedAs(blob.type, 'picture')) {
      throw new Error('The picture was not served as an image.');
    }
    if (job.abandoned()) return;
    await job.show([job.url(blob)], ([image]) =>
      image && image.naturalWidth > image.naturalHeight
        ? `size: landscape; margin: ${PICTURE_MARGIN};`
        : `margin: ${PICTURE_MARGIN};`,
    );
  }

  private async preparePdf(job: ViewerPrintJob, pdf: ViewerPdf): Promise<void> {
    const urls: string[] = [];
    const zoom = viewerPrintZoom(pdf.sizes);
    for (let page = 1; page <= pdf.pageCount; page += 1) {
      if (job.abandoned()) return;
      // Cancelling the print cancels the page being drawn, and nothing drawn after it is encoded.
      const drawing = pdf.draw(page, zoom, 0, 1, 'print');
      const forget = job.onDispose(() => drawing.cancel());
      const canvas = await drawing.done;
      forget();
      if (job.abandoned()) return;
      if (!canvas) throw new Error(`Page ${page} could not be drawn.`);
      const png = await pngOf(canvas);
      // The bitmap is in the PNG now; give its memory back before drawing the next page.
      canvas.width = 0;
      canvas.height = 0;
      urls.push(job.url(png));
    }
    if (job.abandoned()) return;
    const first = pdf.sizes[0];
    // CSS pixels at 100% back to PDF points, the unit `@page` is given in, as pdf.js does.
    const toPoints = (px: number) => Math.round((px / VIEWER_PDF_CSS_SCALE) * 100) / 100;
    await job.show(urls, () =>
      first
        ? `size: ${toPoints(first.width)}pt ${toPoints(first.height)}pt; margin: 0;`
        : 'margin: 0;',
    );
  }

  /** Asks the browser to print, and lets the sheets go once it says it is done, or in a minute. */
  private printAndRelease(job: ViewerPrintJob): void {
    const view = this.document.defaultView;
    if (!view) {
      job.dispose();
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      view.removeEventListener('afterprint', release);
      if (timer !== undefined) clearTimeout(timer);
      job.dispose();
      if (this.submitted === job) this.submitted = null;
    };
    this.submitted = job;
    view.addEventListener('afterprint', release);
    try {
      view.print();
    } finally {
      // Chromium's `print()` returns after its dialog closed and `afterprint` fired: nothing left.
      if (!job.disposed) timer = setTimeout(release, VIEWER_PRINT_CLEANUP_MS);
    }
  }
}
