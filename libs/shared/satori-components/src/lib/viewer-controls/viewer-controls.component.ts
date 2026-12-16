import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  numberAttribute,
  output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';

import { nxsVisibleText } from '../visible-text';
import {
  NXS_VIEWER_ZOOM_DEFAULT,
  nxsClampViewerPage,
  nxsClampViewerZoom,
  nxsViewerControlsAvailability,
  nxsViewerPageCount,
  nxsViewerPageFromInput,
  nxsViewerRotateTargets,
  nxsViewerZoomFromInput,
  nxsViewerZoomIn,
  nxsViewerZoomOut,
} from './viewer-controls-math';

/**
 * The full-screen viewer's controls bar: page thumbnails, page number, zoom, rotate and full
 * screen.
 *
 * It holds no viewer state. The host owns the page, the zoom, each page's rotation and whether the
 * viewer is in full screen, passes them in, and applies what the bar asks for. That keeps the bar
 * usable under any stage (a paged document, a picture) and leaves the Fullscreen API, and the
 * "Full screen is not available here." note when the browser refuses it, to the host.
 *
 * A typed page or zoom is applied on Enter and the field goes back to the value in force on blur,
 * so a half-typed number never moves the stage.
 */
@Component({
  selector: 'nxs-viewer-controls',
  standalone: true,
  templateUrl: './viewer-controls.component.html',
  styleUrl: './viewer-controls.component.scss',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-viewer-controls' },
})
export class NxsViewerControlsComponent {
  /** The page on screen, from 1. Limited to 1 to `pageCount`. */
  readonly page = input(1, { transform: numberAttribute });
  /** How many pages the file has. A missing or broken count is one page. */
  readonly pageCount = input(1, { transform: numberAttribute });
  /** The zoom in percent, 25 to 400. */
  readonly zoom = input(NXS_VIEWER_ZOOM_DEFAULT, { transform: numberAttribute });
  /**
   * Whether the file has pages to move through. `false` (a picture) hides the thumbnails toggle
   * and the page controls, and Rotate turns the one image.
   */
  readonly paged = input(true, { transform: booleanAttribute });
  /** Whether the host's page thumbnails column is open. Shown as the toggle's pressed state. */
  readonly thumbnailsOpen = input(false, { transform: booleanAttribute });
  /**
   * The pages selected in the thumbnails column. Rotate turns them while the column is open;
   * otherwise it turns the page on screen.
   */
  readonly selectedPages = input<readonly number[]>([]);
  /** Whether the viewer is in full screen. Shown as the button's pressed state and label. */
  readonly fullscreen = input(false, { transform: booleanAttribute });
  /**
   * The group's accessible name, already translated. Blank, or only whitespace or zero-width
   * characters, names it "Viewer controls".
   */
  readonly label = input('');

  /** The page to show, from Previous, Next or the page field. Never the page already on screen. */
  readonly pageChange = output<number>();
  /** The zoom to apply, in percent, from Zoom in, Zoom out or the zoom field. */
  readonly zoomChange = output<number>();
  /** The pages to turn a further 90 degrees clockwise, in page order. */
  readonly rotate = output<readonly number[]>();
  /** Asks the host to open or close the page thumbnails column. */
  readonly thumbnailsToggle = output<void>();
  /** Asks the host to enter or leave full screen. */
  readonly fullscreenToggle = output<void>();

  protected readonly count = computed(() => nxsViewerPageCount(this.pageCount()));
  protected readonly currentPage = computed(() => nxsClampViewerPage(this.page(), this.count()));
  protected readonly currentZoom = computed(() => nxsClampViewerZoom(this.zoom()));
  protected readonly available = computed(() =>
    nxsViewerControlsAvailability(this.currentPage(), this.count(), this.currentZoom()),
  );
  protected readonly rotateTargets = computed(() =>
    this.paged()
      ? nxsViewerRotateTargets(
          this.currentPage(),
          this.count(),
          this.thumbnailsOpen(),
          this.selectedPages(),
        )
      : [1],
  );
  /**
   * Which Rotate name fits what it turns: several pages, one selected page that is not the page on
   * screen (so "Rotate this page" would name the wrong one), the page on screen, or a file that has
   * no pages (a picture), which "this page" would misname.
   */
  protected readonly rotateKind = computed(
    (): 'pages' | 'selected-page' | 'this-page' | 'image' => {
      if (!this.paged()) return 'image';
      const targets = this.rotateTargets();
      if (targets.length > 1) return 'pages';
      return this.paged() && targets[0] !== this.currentPage() ? 'selected-page' : 'this-page';
    },
  );
  protected readonly ownLabel = computed(() => nxsVisibleText(this.label()));

  /** What the zoom field shows for the zoom in force. */
  protected readonly zoomText = computed(() => `${this.currentZoom()}%`);

  previousPage(): void {
    if (this.available().previousPage) this.pageChange.emit(this.currentPage() - 1);
  }

  nextPage(): void {
    if (this.available().nextPage) this.pageChange.emit(this.currentPage() + 1);
  }

  zoomIn(): void {
    if (this.available().zoomIn) this.zoomChange.emit(nxsViewerZoomIn(this.currentZoom()));
  }

  zoomOut(): void {
    if (this.available().zoomOut) this.zoomChange.emit(nxsViewerZoomOut(this.currentZoom()));
  }

  rotatePages(): void {
    this.rotate.emit(this.rotateTargets());
  }

  /**
   * Applies the page typed in `field`. The field is written directly, not through its binding:
   * when the typed text lands on the page in force the bound value does not change, so the binding
   * would leave "abc" or "99" in the field.
   */
  protected commitPage(field: HTMLInputElement): void {
    const target = nxsViewerPageFromInput(field.value, this.currentPage(), this.count());
    field.value = String(target);
    if (target !== this.currentPage()) this.pageChange.emit(target);
  }

  /** Applies the zoom typed in `field`, written directly for the same reason as the page field. */
  protected commitZoom(field: HTMLInputElement): void {
    const target = nxsViewerZoomFromInput(field.value, this.currentZoom());
    field.value = `${target}%`;
    if (target !== this.currentZoom()) this.zoomChange.emit(target);
  }

  /** Puts the page in force back in the field: text typed without Enter is not applied. */
  protected resetPage(field: HTMLInputElement): void {
    field.value = String(this.currentPage());
  }

  protected resetZoom(field: HTMLInputElement): void {
    field.value = this.zoomText();
  }

  /**
   * In a bar too narrow for its controls, which scrolls sideways, scrolls the focused control's
   * ring into view. The browser scrolls only when the control's own box is out of view, so a button
   * that ends exactly at the bar's edge stayed put with its ring cut off, and a scroll margin is
   * applied only when it does scroll.
   */
  protected keepRingInView(event: FocusEvent): void {
    const bar = event.currentTarget;
    const control = event.target;
    if (!(bar instanceof HTMLElement) || !(control instanceof HTMLElement) || control === bar)
      return;
    if (bar.scrollWidth <= bar.clientWidth) return;
    const style = getComputedStyle(control);
    const ring =
      (parseFloat(style.outlineWidth) || 0) + Math.max(0, parseFloat(style.outlineOffset) || 0);
    if (ring <= 0) return;
    const start = bar.getBoundingClientRect().left + bar.clientLeft;
    const end = start + bar.clientWidth;
    const box = control.getBoundingClientRect();
    const shift =
      box.left - ring < start
        ? box.left - ring - start
        : box.right + ring > end
          ? box.right + ring - end
          : 0;
    // `scrollLeft` grows towards the right in a right-to-left bar too (from a negative start).
    if (shift !== 0) bar.scrollLeft += shift;
  }
}
