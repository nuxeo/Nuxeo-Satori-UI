import { Directive, inject, TemplateRef } from '@angular/core';

/** What a projected `[nxsViewerPageThumbnail]` template receives. */
export interface NxsViewerPageThumbnailContext {
  /** The page, from 1. */
  readonly $implicit: number;
  /** The page, from 1; the same as `$implicit`, for `let-page="page"`. */
  readonly page: number;
}

/**
 * What a page thumbnail shows inside its sheet: a rendition of that page, fetched by the host (as
 * a blob URL, never a raw Nuxeo URL in an `img`):
 * `<ng-template nxsViewerPageThumbnail let-page>…</ng-template>`.
 *
 * The column turns the sheet for the page's rotation, so the template draws the page upright.
 * Without a template each sheet is left empty: where page images come from is the host's choice.
 */
@Directive({ selector: 'ng-template[nxsViewerPageThumbnail]', standalone: true })
export class NxsViewerPageThumbnailDirective {
  readonly template = inject<TemplateRef<NxsViewerPageThumbnailContext>>(TemplateRef);

  static ngTemplateContextGuard(
    _directive: NxsViewerPageThumbnailDirective,
    _context: unknown,
  ): _context is NxsViewerPageThumbnailContext {
    return true;
  }
}
