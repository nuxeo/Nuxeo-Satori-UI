import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  booleanAttribute,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import type { ViewerPdf, ViewerPdfDrawing, ViewerPdfText } from './viewer-pdf';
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
 * With `text`, the page's text is laid over the canvas, as long as the canvas is: transparent,
 * selectable, and what a screen reader reads.
 *
 * Internal to the file stage: the stage draws its pages with it, the thumbnail its sheet. Its
 * styles are global, under its own class: pdf.js creates the canvas and the text's elements, so
 * emulated encapsulation would not reach them.
 */
@Component({
  selector: 'lib-viewer-pdf-canvas',
  standalone: true,
  templateUrl: './viewer-pdf-canvas.component.html',
  styleUrl: './viewer-pdf-canvas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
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
  /** Whether to lay the page's text over it, for selection and screen readers. */
  readonly text = input(false, { transform: booleanAttribute });
  /**
   * The page on screen could not be drawn (pdf.js failed on it, not a cancel): the stage shows its
   * fallback rather than a blank sheet, or an old drawing after a zoom.
   */
  readonly failed = output<void>();

  /** Whether the element is on or near the screen. Without IntersectionObserver, always. */
  private readonly near = signal(typeof IntersectionObserver === 'undefined');
  private drawing: ViewerPdfDrawing | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private layer: { readonly element: HTMLElement; readonly text: ViewerPdfText } | null = null;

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
    destroyRef.onDestroy(() => {
      this.drawing?.cancel();
      this.layer?.text.cancel();
    });

    effect(() => {
      const pdf = this.pdf();
      const page = this.page();
      const scale = this.scale();
      const rotation = this.rotation();
      this.drawing?.cancel();
      this.drawing = null;
      if (!this.near()) {
        this.canvas?.remove();
        this.canvas = null;
        return;
      }
      const drawing = pdf.draw(page, scale, rotation, globalThis.devicePixelRatio || 1);
      this.drawing = drawing;
      void drawing.done.then(
        (canvas) => {
          if (!canvas || this.drawing !== drawing) return;
          canvas.className = 'lib-viewer-pdf-canvas__sheet';
          if (this.canvas) this.canvas.replaceWith(canvas);
          else this.host.prepend(canvas);
          this.canvas = canvas;
        },
        () => {
          // Only the drawing still wanted: one replaced by a newer zoom or turn says nothing.
          if (this.drawing === drawing) this.failed.emit();
        },
      );
    });

    // The text is laid out once per page while near; a zoom or turn only moves it.
    effect(() => {
      const pdf = this.pdf();
      const page = this.page();
      const wanted = this.text() && this.near();
      untracked(() => {
        this.dropText();
        if (!wanted) return;
        const element = document.createElement('div');
        element.className = 'lib-viewer-pdf-canvas__text';
        this.host.append(element);
        this.layer = { element, text: pdf.text(page, element, this.scale(), this.rotation()) };
      });
    });
    effect(() => {
      const scale = this.scale();
      const rotation = this.rotation();
      untracked(() => this.layer?.text.update(scale, rotation));
    });
  }

  private dropText(): void {
    this.layer?.text.cancel();
    this.layer?.element.remove();
    this.layer = null;
  }
}
