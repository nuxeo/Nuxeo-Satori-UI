import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';

import type { ViewerPdf, ViewerPdfDrawing } from './viewer-pdf';
import { scrollContainerOf } from './viewer-scroll-container';

/** How far outside the scrollport a page is drawn ahead of being scrolled to: one screen each way. */
const AHEAD = '100% 0px';

/**
 * One PDF page drawn on a canvas that fills this element, only while the element is on or near the
 * screen. Each change of document, page, scale or rotation cancels the drawing under way and
 * draws again on a new canvas, which replaces the old one only once drawn, so a zoom never shows
 * a blank page. Off screen the canvas is dropped, which frees its memory.
 *
 * "Near" is measured against the element's scrolling container (the viewer's file area, or the
 * Pages column), found once it is in the page: against the browser window, the margin would end
 * at the container's clipping edge, and a page would be drawn only once visible.
 *
 * Internal to the file stage: the stage draws its pages with it, the thumbnail its sheet.
 */
@Component({
  selector: 'lib-viewer-pdf-canvas',
  standalone: true,
  templateUrl: './viewer-pdf-canvas.component.html',
  styleUrl: './viewer-pdf-canvas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lib-viewer-pdf-canvas' },
})
export class ViewerPdfCanvasComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The opened PDF. */
  readonly pdf = input.required<ViewerPdf>();
  /** The page, from 1. */
  readonly page = input.required<number>();
  /** The size, as a multiple of the page's 100% size. */
  readonly scale = input.required<number>();
  /** The clockwise turn on top of the PDF's own, in degrees. */
  readonly rotation = input(0);

  /** Whether the element is on or near the screen. Without IntersectionObserver, always. */
  private readonly near = signal(typeof IntersectionObserver === 'undefined');
  private drawing: ViewerPdfDrawing | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    if (typeof IntersectionObserver !== 'undefined') {
      // After the first render, when the element is in the page and its container can be found.
      afterNextRender(() => {
        const observer = new IntersectionObserver(
          (entries) => this.near.set(entries.some((entry) => entry.isIntersecting)),
          { root: scrollContainerOf(this.host), rootMargin: AHEAD },
        );
        observer.observe(this.host);
        destroyRef.onDestroy(() => observer.disconnect());
      });
    }
    destroyRef.onDestroy(() => this.drawing?.cancel());

    effect(() => {
      const pdf = this.pdf();
      const page = this.page();
      const scale = this.scale();
      const rotation = this.rotation();
      this.drawing?.cancel();
      this.drawing = null;
      if (!this.near()) {
        this.host.replaceChildren();
        return;
      }
      const drawing = pdf.draw(page, scale, rotation, globalThis.devicePixelRatio || 1);
      this.drawing = drawing;
      void drawing.done.then((canvas) => {
        if (!canvas || this.drawing !== drawing) return;
        // Created here, so the component's styles do not reach it: drawn at device resolution,
        // shown at this element's CSS size.
        canvas.style.display = 'block';
        canvas.style.inlineSize = '100%';
        canvas.style.blockSize = '100%';
        canvas.style.objectFit = 'contain';
        this.host.replaceChildren(canvas);
      });
    });
  }
}
