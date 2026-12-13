import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import {
  NxsEmptyStateComponent,
  NxsSpinnerComponent,
  type NxsViewerStage,
} from '@nuxeo/satori-platform/components';
import {
  DocumentDetailService,
  mediaTypeEssence,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  type ViewerFileKind,
  VIEWER_PDF_MAX_BYTES,
  viewerFileKind,
  viewerMainFile,
  viewerPictureXpath,
  viewerVideoXpath,
} from './viewer-file-kind';
import { VIEWER_PDF_ASSETS_URL, ViewerPdf, type ViewerFilePdf } from './viewer-pdf';
import { ViewerPdfCanvasComponent } from './viewer-pdf-canvas.component';

/**
 * What the stage has made of the file, for the host: what it passes to `nxs-viewer` as `paged` and
 * `pageCount`, and the opened PDF the Pages column's thumbnails draw from.
 */
export interface ViewerFileLayout {
  /** `loading` while the file is fetched, `ready` once it shows, `fallback` when it cannot. */
  readonly state: 'loading' | 'ready' | 'fallback';
  /** Whether the file shows as pages: the viewer's `paged`. A PDF, or an Office file as PDF. */
  readonly paged: boolean;
  /** How many pages it has: the viewer's `pageCount`. 1 unless `paged`. */
  readonly pageCount: number;
  /**
   * The opened PDF, for `lib-viewer-page-thumbnail`; `null` unless `paged`. The stage closes it
   * when the file changes and when it is destroyed, after it has reported the layout that
   * replaces it.
   */
  readonly pdf: ViewerFilePdf | null;
}

/** What is on the stage. `picture` and `video` hold object URLs, `pages` an open PDF, this made. */
type StageView =
  | { readonly kind: 'loading' }
  | { readonly kind: 'pages'; readonly pdf: ViewerPdf }
  | { readonly kind: 'picture'; readonly url: string }
  | { readonly kind: 'video'; readonly url: string }
  | { readonly kind: 'fallback' };

const LOADING: StageView = { kind: 'loading' };
const FALLBACK: StageView = { kind: 'fallback' };

/** One page as the template draws it: the box it takes in the column, its turned footprint. */
interface PageBox {
  readonly page: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

/** Lets go of what a view holds: its object URL, or its PDF. */
function release(view: StageView): void {
  if (view.kind === 'picture' || view.kind === 'video') URL.revokeObjectURL(view.url);
  if (view.kind === 'pages') view.pdf.destroy();
}

/**
 * The file in the full-screen viewer: projected into `nxs-viewer`'s `[nxsViewerStage]` template,
 * given the document and the template's `let-stage`.
 *
 * - **PDF**: drawn in the browser with pdf.js (loaded on first use), one canvas per page inside an
 *   element marked `data-nxs-viewer-page="N"`, at the stage's zoom and with its page rotations.
 *   Every page's box is sized from the PDF before any is drawn, so the viewer scrolls to a page
 *   and tracks the page on screen at once; a page is drawn only on or near the screen. Paged.
 * - **Office** (Word, Excel, PowerPoint, OpenDocument, RTF): the PDF Nuxeo converts it to (the
 *   `pdf` rendition), drawn the same way. Paged.
 * - **Picture**: its FullHD view (else Medium, else Small, else the file), at the stage's zoom and
 *   turned as its page 1. At 100% it fits the file area, no larger than its own size, as it showed
 *   before it could zoom. **Video**: its MP4 transcoding (else another, else the file), in the
 *   browser's player. Neither is paged.
 * - **Anything else**, and any of those that cannot be shown (no file, a type it does not
 *   preview, a file over 100 MB, a request that fails, a conversion that fails, a password-
 *   protected or damaged PDF, an image or video the browser cannot decode), shows "No preview for
 *   this file type." with Download. Product asked for one message for all of them.
 *
 * Every byte is fetched through `DocumentDetailService` (the authenticated client). Object URLs
 * are revoked and the PDF closed when the file changes and on destroy. `layoutChange` reports
 * what the host passes to `nxs-viewer`; `download` asks the host to download the file.
 */
@Component({
  selector: 'lib-viewer-file-stage',
  standalone: true,
  imports: [
    MatButtonModule,
    NxsEmptyStateComponent,
    NxsSpinnerComponent,
    TranslatePipe,
    ViewerPdfCanvasComponent,
  ],
  templateUrl: './viewer-file-stage.component.html',
  styleUrl: './viewer-file-stage.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'lib-viewer-file-stage',
    '[class.lib-viewer-file-stage--picture]': "view().kind === 'picture'",
  },
})
export class ViewerFileStageComponent {
  private readonly detail = inject(DocumentDetailService);
  private readonly assetsUrl = inject(VIEWER_PDF_ASSETS_URL);

  /** The file on screen. Its `file:content`, and `picture:views` or `vid:transcodedVideos`, decide how it shows. */
  readonly document = input.required<NuxeoDocument>();
  /** The `nxsViewerStage` template's `let-stage`: its zoom and page rotations apply to the pages. */
  readonly stage = input.required<NxsViewerStage>();

  /** What the stage has made of the file: the host's `paged`, `pageCount` and thumbnails. */
  readonly layoutChange = output<ViewerFileLayout>();
  /** Download was pressed on the fallback: the host downloads the document's file. */
  readonly download = output<NuxeoDocument>();

  protected readonly view = signal<StageView>(LOADING);

  /** Whether there is a file to download: not when the document has none. */
  protected readonly canDownload = computed(() => viewerMainFile(this.document()) !== null);

  /** The PDF on the stage, for the page canvases. */
  protected readonly pdf = computed(() => {
    const view = this.view();
    return view.kind === 'pages' ? view.pdf : null;
  });

  protected readonly pages = computed<readonly PageBox[]>(() => {
    const pdf = this.pdf();
    if (!pdf) return [];
    const { zoom, rotations } = this.stage();
    return pdf.sizes.map((size, index) => {
      const page = index + 1;
      const rotation = rotations.get(page) ?? 0;
      const sideways = rotation === 90 || rotation === 270;
      const width = (size.width * zoom) / 100;
      const height = (size.height * zoom) / 100;
      return {
        page,
        rotation,
        width: sideways ? height : width,
        height: sideways ? width : height,
      };
    });
  });

  /** The picture's own size, once the browser has decoded it; `null` before, and for anything else. */
  private readonly natural = signal<{ readonly width: number; readonly height: number } | null>(
    null,
  );

  /** The picture's clockwise turn: the stage's page 1. */
  protected readonly pictureTurn = computed(() => this.stage().rotations.get(1) ?? 0);

  /** The picture's turned footprint at its own size, for the box the template sizes from it. */
  protected readonly picture = computed(() => {
    const size = this.natural();
    if (!size) return null;
    const turn = this.pictureTurn();
    const sideways = turn === 90 || turn === 270;
    const width = sideways ? size.height : size.width;
    const height = sideways ? size.width : size.height;
    return { width: `${width}px`, ratio: width / height, sideways };
  });

  constructor() {
    toObservable(this.document)
      .pipe(
        switchMap((doc) => this.load(doc).pipe(startWith(LOADING))),
        takeUntilDestroyed(),
      )
      .subscribe((next) => this.show(next));
    inject(DestroyRef).onDestroy(() => release(this.view()));
  }

  /** The browser could not decode what was fetched: show the fallback instead. */
  protected failed(): void {
    this.show(FALLBACK);
  }

  /** The picture is decoded: its size is known, so it can be fitted, zoomed and turned. */
  protected measured(event: Event): void {
    const image = event.target as HTMLImageElement;
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      this.natural.set({ width: image.naturalWidth, height: image.naturalHeight });
    }
  }

  private show(next: StageView): void {
    const previous = this.view();
    if (previous !== next) this.natural.set(null);
    this.view.set(next);
    this.layoutChange.emit(layoutOf(next));
    // After the new layout is out, so a thumbnail never holds a closed PDF it was not told about.
    if (previous !== next) release(previous);
  }

  private load(doc: NuxeoDocument): Observable<StageView> {
    const kind: ViewerFileKind = viewerFileKind(doc);
    let request: Observable<StageView>;
    switch (kind) {
      case 'pdf':
        request = this.detail.fetchBlob(doc.uid).pipe(switchMap((blob) => this.openPdf(blob)));
        break;
      case 'office':
        request = this.detail
          .fetchPdfRendition(doc.uid)
          .pipe(switchMap((blob) => this.openPdf(blob)));
        break;
      case 'picture': {
        const xpath = viewerPictureXpath(doc);
        request = (
          xpath ? this.detail.fetchBlobByXpath(doc.uid, xpath) : this.detail.fetchBlob(doc.uid)
        ).pipe(map((blob) => media(blob, 'picture')));
        break;
      }
      case 'video': {
        const xpath = viewerVideoXpath(doc);
        request = (
          xpath ? this.detail.fetchBlobByXpath(doc.uid, xpath) : this.detail.fetchBlob(doc.uid)
        ).pipe(map((blob) => media(blob, 'video')));
        break;
      }
      default:
        return of(FALLBACK);
    }
    return request.pipe(catchError(() => of(FALLBACK)));
  }

  /**
   * Opens a PDF blob with pdf.js. Unsubscribing before it opens aborts the load, and closes the
   * PDF if it opens anyway, so a file stepped past never keeps a document in the worker.
   */
  private openPdf(blob: Blob): Observable<StageView> {
    // The size the document declares is checked before any fetch, but an Office file's PDF
    // rendition, or a PDF that declares no length, is only known once it has arrived: neither is
    // copied into a buffer or handed to the worker when it is over the limit.
    if (blob.size > VIEWER_PDF_MAX_BYTES) return of(FALLBACK);
    return new Observable<StageView>((subscriber) => {
      const abort = new AbortController();
      let taken = false;
      blob
        .arrayBuffer()
        .then((data) => ViewerPdf.open(data, this.assetsUrl, abort.signal))
        .then(
          (pdf) => {
            if (abort.signal.aborted) {
              pdf.destroy();
              return;
            }
            taken = true;
            subscriber.next({ kind: 'pages', pdf });
            subscriber.complete();
          },
          (error: unknown) => subscriber.error(error),
        );
      return () => {
        if (!taken) abort.abort();
      };
    });
  }
}

function layoutOf(view: StageView): ViewerFileLayout {
  switch (view.kind) {
    case 'loading':
      return { state: 'loading', paged: false, pageCount: 1, pdf: null };
    case 'fallback':
      return { state: 'fallback', paged: false, pageCount: 1, pdf: null };
    case 'pages':
      return { state: 'ready', paged: true, pageCount: view.pdf.pageCount, pdf: view.pdf };
    default:
      return { state: 'ready', paged: false, pageCount: 1, pdf: null };
  }
}

/** What a server sends for bytes it gives no type: they say nothing against the file's kind. */
const UNTYPED_MEDIA = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

/**
 * A picture or video, shown only when the server served that kind of file, or served it with no
 * type: the `img` and the player decode by the bytes, and a file already known as a picture or
 * video (by its recorded type or its extension) may come back untyped. A file recorded as a
 * picture and served as a different explicit type is not one to show. Bytes that do not decode
 * end in `failed()`.
 */
function media(blob: Blob, kind: 'picture' | 'video'): StageView {
  const type = mediaTypeEssence(blob.type);
  const expected = kind === 'picture' ? 'image/' : 'video/';
  if (!type.startsWith(expected) && !UNTYPED_MEDIA.has(type)) return FALLBACK;
  return { kind, url: URL.createObjectURL(blob) };
}
