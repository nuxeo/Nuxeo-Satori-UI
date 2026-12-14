import { ChangeDetectionStrategy, Component, effect, input, output } from '@angular/core';
import { type SafeResourceUrl } from '@angular/platform-browser';
import { TranslatePipe } from '@ngx-translate/core';

import { type ViewerFileLayout } from '../viewer-file-stage/viewer-file-stage.component';

/**
 * What the ARender stage reports to the viewer: one unpaged page with no zoom, so `nxs-viewer`
 * hides its controls bar and Pages column. ARender has its own page, zoom, rotate and print tools.
 */
export const VIEWER_ARENDER_LAYOUT: ViewerFileLayout = {
  state: 'ready',
  paged: false,
  pageCount: 1,
  pdf: null,
};

/**
 * The full-screen viewer's document area for a file shown in ARender: the previewer in an iframe
 * filling the area. The frame is made again for each file (`fileKey`), so the previewer never keeps
 * the last file's session.
 *
 * The URL must already be checked and trusted (`ViewerARender.frame`); this component frames what
 * it is given.
 */
@Component({
  selector: 'lib-viewer-arender-stage',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './viewer-arender-stage.component.html',
  styleUrl: './viewer-arender-stage.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ViewerARenderStageComponent {
  /** The previewer URL, trusted by `ViewerARender`. */
  readonly url = input.required<SafeResourceUrl>();
  /** The file on screen, by id: a new one makes a new frame. */
  readonly fileKey = input.required<string>();
  /** The file's name, for the frame's accessible title. */
  readonly name = input('');
  /** The layout the viewer lays itself out by: {@link VIEWER_ARENDER_LAYOUT}. */
  readonly layoutChange = output<ViewerFileLayout>();

  constructor() {
    effect(() => {
      this.fileKey();
      this.layoutChange.emit(VIEWER_ARENDER_LAYOUT);
    });
  }
}
