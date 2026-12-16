import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  input,
  numberAttribute,
  output,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';

import { nxsVisibleText } from '../visible-text';
import { NxsViewerPageThumbnailDirective } from './viewer-page-thumbnail.directive';
import {
  nxsViewerSelectPages,
  nxsViewerSelectionMode,
  type NxsViewerSelectionMode,
} from './viewer-pages-math';

/**
 * The full-screen viewer's page thumbnails column, labelled "Pages": one thumbnail per page of a
 * paged document, the page on screen marked, the selected pages highlighted, each sheet turned by
 * its page's rotation.
 *
 * It holds no viewer state. The host owns the page on screen, the selection and the rotations,
 * passes them in, and applies what the column asks for. A plain click selects one page and asks
 * to go to it; Ctrl or Cmd toggles a page (the last selected page stays); Shift selects the range
 * from the page on screen to the clicked one.
 *
 * Page images come from a projected `[nxsViewerPageThumbnail]` template, so the host decides how
 * a page is rendered; without one each sheet is empty.
 */
@Component({
  selector: 'nxs-viewer-pages',
  standalone: true,
  templateUrl: './viewer-pages.component.html',
  styleUrl: './viewer-pages.component.scss',
  imports: [NgTemplateOutlet, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-viewer-pages' },
})
export class NxsViewerPagesComponent {
  /** How many pages the file has. A missing or broken count is one page. */
  readonly pageCount = input(1, { transform: numberAttribute });
  /** The page on screen, from 1. Its thumbnail is marked as current. */
  readonly page = input(1, { transform: numberAttribute });
  /** The selected pages. Pages outside the file are ignored. */
  readonly selectedPages = input<readonly number[]>([]);
  /** Each page's clockwise turn in degrees, by page number. A page not in the map is upright. */
  readonly rotations = input<ReadonlyMap<number, number>>(new Map());
  /**
   * The column's accessible name, already translated. Blank, or only whitespace or zero-width
   * characters, names it "Pages".
   */
  readonly label = input('');

  /** The pages selected after a click, in page order. */
  readonly selectionChange = output<readonly number[]>();
  /** The page to show, after a plain click on its thumbnail. */
  readonly pageChange = output<number>();

  protected readonly thumbnail = contentChild(NxsViewerPageThumbnailDirective);
  protected readonly pages = computed(() => {
    const count = this.pageCount();
    const last = Number.isFinite(count) && count >= 1 ? Math.floor(count) : 1;
    return Array.from({ length: last }, (_, at) => at + 1);
  });
  protected readonly selected = computed(() => new Set(this.selectedPages()));
  protected readonly ownLabel = computed(() => nxsVisibleText(this.label()));

  protected rotationOf(page: number): number {
    return this.rotations().get(page) ?? 0;
  }

  /** Applies a click on page `page`'s thumbnail, read with the modifier keys held. */
  protected choose(page: number, event: MouseEvent): void {
    this.select(page, nxsViewerSelectionMode(event));
  }

  /**
   * Ctrl+Enter or Ctrl+Space (Cmd+Enter on a Mac) toggles a page from the keyboard, as Ctrl or
   * Cmd click does. Browsers do not press a button on those keys the same way (Chromium does
   * nothing on Ctrl+Enter), so the column handles them itself and cancels the default, which keeps
   * a browser that would also press the button from selecting twice. A held key's repeats are
   * ignored, so holding it does not flip the page on and off.
   */
  protected toggleFromKeyboard(page: number, event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    if (event.repeat) return;
    this.select(page, 'toggle');
  }

  /** Selects as a click with `mode` would. Public so a host can drive it without a pointer. */
  select(page: number, mode: NxsViewerSelectionMode = 'single'): void {
    const next = nxsViewerSelectPages(
      this.selectedPages(),
      page,
      this.page(),
      this.pageCount(),
      mode,
    );
    this.selectionChange.emit(next);
    if (mode === 'single' && next.length === 1 && next[0] === page) this.pageChange.emit(page);
  }
}
