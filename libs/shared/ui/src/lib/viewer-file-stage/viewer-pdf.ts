import { InjectionToken } from '@angular/core';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

type PdfJs = typeof import('pdfjs-dist');

/**
 * Where the app serves pdf.js's worker and data files, relative to the document's base URL: the
 * build copies `node_modules/pdfjs-dist` `build/pdf.worker.min.mjs`, `standard_fonts/`, `cmaps/`,
 * `iccs/` and `wasm/` there (`angular.json`, `pdfjs/`). Same origin, never a CDN. A host that serves
 * them elsewhere provides this token, with a trailing slash.
 */
export const VIEWER_PDF_ASSETS_URL = new InjectionToken<string>('VIEWER_PDF_ASSETS_URL', {
  providedIn: 'root',
  factory: () => 'pdfjs/',
});

/** A PDF the stage has opened, for the Pages column's thumbnails. Opaque: hand it on as it is. */
export interface ViewerFilePdf {
  /** How many pages it has. */
  readonly pageCount: number;
}

/** A page's size in CSS pixels at 100%, upright as the PDF itself turns it. */
export interface ViewerPdfPageSize {
  readonly width: number;
  readonly height: number;
}

/** One page being drawn: `done` settles when it is drawn, failed or cancelled. */
export interface ViewerPdfDrawing {
  readonly done: Promise<HTMLCanvasElement | null>;
  cancel(): void;
}

/**
 * One page's text being laid out over its canvas: `done` settles `true` once laid out, `false`
 * when cancelled, the page has no text layer or the document is closed. `update` follows a new
 * zoom or turn without laying the text out again.
 */
export interface ViewerPdfText {
  readonly done: Promise<boolean>;
  update(scale: number, rotation: number): void;
  cancel(): void;
}

const NOTHING = (): void => undefined;

/** CSS pixels per PDF point: a PDF point is 1/72 inch, a CSS pixel 1/96. */
export const VIEWER_PDF_CSS_SCALE = 96 / 72;

/**
 * The most pixels one page's canvas may hold, as pdf.js's own viewer caps it (2^24, about 4096
 * square, 64 MB of RGBA). Past it the page is drawn at a lower resolution rather than not at all:
 * a Letter page at 400% on a 2x screen would otherwise take 55 million pixels.
 */
export const VIEWER_PDF_MAX_CANVAS_PIXELS = 2 ** 24;

/**
 * The most pages the viewer opens a PDF with. Each page is read for its size before any is drawn,
 * and the stage and the Pages column hold a box for every one, so a file of a few kilobytes that
 * declares a million pages would hang the tab: past this it shows No preview, with Download.
 */
export const VIEWER_PDF_MAX_PAGES = 2000;

/** The pdf.js options that are not about where the data is: no XFA, no scripting, errors only. */
function documentOptions(data: Uint8Array, assets: string) {
  return {
    data,
    // XFA forms are rendered as HTML into the page; this stage draws canvases only.
    enableXfa: false,
    // pdf.js 6 has no `isEvalSupported` (it no longer compiles fonts with `eval`) and takes no
    // `enableScripting` here: scripting lives in the annotation layer, which this stage never uses.
    verbosity: 0,
    standardFontDataUrl: `${assets}standard_fonts/`,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    iccUrl: `${assets}iccs/`,
    wasmUrl: `${assets}wasm/`,
  };
}

let workerConfigured: string | null = null;

/**
 * A PDF opened with pdf.js, which is loaded on first use (`import('pdfjs-dist')`) so it is not in
 * the application's initial bundle. Parsing runs in pdf.js's worker; pages are drawn on demand.
 */
export class ViewerPdf implements ViewerFilePdf {
  private destroyed = false;

  private constructor(
    private readonly pdfjs: PdfJs,
    private readonly proxy: PDFDocumentProxy,
    private readonly pages: readonly PDFPageProxy[],
    /** Each page's size, by page from 1 at index 0. */
    readonly sizes: readonly ViewerPdfPageSize[],
  ) {}

  get pageCount(): number {
    return this.pages.length;
  }

  /**
   * Opens `data` (consumed: it is handed to the worker). Rejects for anything pdf.js cannot open:
   * a password-protected PDF (`PasswordException`), one that is not a PDF or is damaged beyond
   * repair (`InvalidPDFException`), or a worker that will not start. `signal` aborts the load.
   */
  static async open(
    data: ArrayBuffer,
    assetsUrl: string,
    signal?: AbortSignal,
  ): Promise<ViewerPdf> {
    const pdfjs = await import('pdfjs-dist');
    const assets = new URL(assetsUrl, document.baseURI).href;
    if (workerConfigured !== assets) {
      pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.min.mjs`;
      workerConfigured = assets;
    }
    signal?.throwIfAborted();
    const task = pdfjs.getDocument(documentOptions(new Uint8Array(data), assets));
    let cancelled = false;
    const abort = () => {
      cancelled = true;
      void task.destroy();
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      let proxy: PDFDocumentProxy;
      try {
        proxy = await task.promise;
      } catch (error) {
        // A PDF pdf.js could not open (password, damage) leaves its task, and the worker's copy of
        // the file, alive until destroyed: nothing else holds it to destroy it later.
        if (!cancelled) void task.destroy();
        throw error;
      }
      try {
        if (proxy.numPages > VIEWER_PDF_MAX_PAGES) {
          throw new RangeError(
            `The PDF has ${proxy.numPages} pages; the viewer opens up to ${VIEWER_PDF_MAX_PAGES}.`,
          );
        }
        const pages = await Promise.all(
          Array.from({ length: proxy.numPages }, (_, at) => proxy.getPage(at + 1)),
        );
        const sizes = pages.map((page) => {
          const { width, height } = page.getViewport({ scale: VIEWER_PDF_CSS_SCALE });
          return { width, height };
        });
        signal?.throwIfAborted();
        return new ViewerPdf(pdfjs, proxy, pages, sizes);
      } catch (error) {
        void proxy.loadingTask.destroy();
        throw error;
      }
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }

  /**
   * Draws `page` on a new canvas, `scale` times its 100% size, turned `rotation` degrees clockwise
   * on top of the PDF's own turn, at `outputScale` device pixels per CSS pixel (lowered so the
   * canvas stays under {@link VIEWER_PDF_MAX_CANVAS_PIXELS}). `done` is the canvas, or `null` when
   * cancelled, the page does not exist or the document is closed; it rejects when pdf.js could not
   * draw the page (a damaged page, say), so a caller can tell that from a cancel. `intent` is pdf.js's: `print`
   * draws what the PDF marks for printing (an annotation's print appearance, say), as pdf.js's own
   * viewer prints.
   */
  draw(
    page: number,
    scale: number,
    rotation: number,
    outputScale: number,
    intent: 'display' | 'print' = 'display',
  ): ViewerPdfDrawing {
    const proxy = this.pages[page - 1];
    if (!proxy || this.destroyed) return { done: Promise.resolve(null), cancel: () => undefined };
    const turn = turnOf(proxy, rotation);
    const css = proxy.getViewport({ scale: scale * VIEWER_PDF_CSS_SCALE, rotation: turn });
    const fit = Math.sqrt(VIEWER_PDF_MAX_CANVAS_PIXELS / Math.max(1, css.width * css.height));
    // The cap is the last word: a huge page at a high zoom is drawn below 0.1 device pixels per
    // CSS pixel rather than past it (a 14,400-point page at 400% would otherwise take 59 million).
    const pixels = Math.min(Math.max(0.1, outputScale), fit);
    const viewport = proxy.getViewport({
      scale: scale * VIEWER_PDF_CSS_SCALE * pixels,
      rotation: turn,
    });
    const canvas = document.createElement('canvas');
    // Floored, so the cap holds, past floating-point noise: 612 x 80/816 x 96/72 is 79.99999.
    canvas.width = Math.max(1, Math.floor(viewport.width + 1e-6));
    canvas.height = Math.max(1, Math.floor(viewport.height + 1e-6));
    const task = proxy.render({ canvas, viewport, intent });
    return {
      done: task.promise.then(
        () => canvas,
        (error: unknown) => (isRenderingCancelled(error) ? null : Promise.reject(error)),
      ),
      cancel: () => task.cancel(),
    };
  }

  /**
   * Lays out `page`'s text in `container`, transparent but selectable and read by screen readers,
   * over the canvas drawn at the same `scale` and `rotation`. The container is sized and turned
   * like the page (pdf.js's own layout: percentages of the page, sizes from
   * `--total-scale-factor`), so a zoom or turn only needs `update`.
   */
  text(page: number, container: HTMLElement, scale: number, rotation: number): ViewerPdfText {
    const proxy = this.pages[page - 1];
    if (!proxy || this.destroyed) {
      return { done: Promise.resolve(false), update: NOTHING, cancel: NOTHING };
    }
    const viewportOf = (at: number, turn: number) => {
      const viewport = proxy.getViewport({
        scale: at * VIEWER_PDF_CSS_SCALE,
        rotation: turnOf(proxy, turn),
      });
      scaleLayer(container, viewport);
      return viewport;
    };
    const layer = new this.pdfjs.TextLayer({
      textContentSource: proxy.streamTextContent({
        includeMarkedContent: true,
        disableNormalization: true,
      }),
      container,
      viewport: viewportOf(scale, rotation),
    });
    return {
      done: layer.render().then(
        () => true,
        () => false,
      ),
      update: (at, turn) => layer.update({ viewport: viewportOf(at, turn) }),
      cancel: () => layer.cancel(),
    };
  }

  /** Closes the document and stops its worker work. Safe to call twice. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    // pdf.js closes a document through the task that opened it.
    void this.proxy.loadingTask.destroy();
  }
}

/** A page's turn: the PDF's own, then `rotation` degrees clockwise, from 0 to 270. */
function turnOf(proxy: PDFPageProxy, rotation: number): number {
  return (((proxy.rotate + rotation) % 360) + 360) % 360;
}

/** What pdf.js's text layer sizes its text and itself from, as its own viewer sets it. */
function scaleLayer(
  container: HTMLElement,
  viewport: ReturnType<PDFPageProxy['getViewport']>,
): void {
  container.style.setProperty(
    '--total-scale-factor',
    String(viewport.scale * (viewport.userUnit || 1)),
  );
}

/** The opened PDF behind a layout's `pdf`, or `null` for anything else. */
export function viewerPdfOf(pdf: ViewerFilePdf | null | undefined): ViewerPdf | null {
  return pdf instanceof ViewerPdf ? pdf : null;
}

/** Whether pdf.js ended a drawing because it was cancelled, rather than because it failed. */
function isRenderingCancelled(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'RenderingCancelledException';
}
