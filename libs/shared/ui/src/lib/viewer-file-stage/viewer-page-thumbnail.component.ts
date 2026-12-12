import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  numberAttribute,
} from '@angular/core';

import type { ViewerFileLayout } from './viewer-file-stage.component';
import { viewerPdfOf } from './viewer-pdf';
import { ViewerPdfCanvasComponent } from './viewer-pdf-canvas.component';

/** The Pages column's sheet, in CSS pixels (`nxs-viewer-pages`). */
const SHEET = { width: 80, height: 104 } as const;

/**
 * A page's thumbnail for `nxs-viewer`'s Pages column, drawn from the PDF the stage already opened,
 * so nothing is fetched again:
 * `<ng-template nxsViewerPageThumbnail let-page><lib-viewer-page-thumbnail [layout]="layout()" [page]="page" /></ng-template>`,
 * where `layout()` is the stage's last `layoutChange`.
 *
 * Empty until the stage has the PDF: the column draws the blank sheet. Drawn only while on or near
 * the screen. Decorative, as the thumbnail's button is already named for its page. The column
 * turns the sheet for the page's rotation, so the page is drawn upright.
 */
@Component({
  selector: 'lib-viewer-page-thumbnail',
  standalone: true,
  imports: [ViewerPdfCanvasComponent],
  templateUrl: './viewer-page-thumbnail.component.html',
  styleUrl: './viewer-page-thumbnail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lib-viewer-page-thumbnail', 'aria-hidden': 'true' },
})
export class ViewerPageThumbnailComponent {
  /** The stage's last `layoutChange`, or `null` before the first. */
  readonly layout = input<ViewerFileLayout | null>(null);
  /** The page, from 1: the thumbnail template's `let-page`. */
  readonly page = input.required({ transform: numberAttribute });

  protected readonly pdf = computed(() => viewerPdfOf(this.layout()?.pdf));

  /** The page fitted into the sheet. */
  protected readonly scale = computed(() => {
    const size = this.pdf()?.sizes[this.page() - 1];
    if (!size) return 0;
    return Math.min(SHEET.width / size.width, SHEET.height / size.height);
  });
}
