import { Directive, ElementRef, inject } from '@angular/core';
import { MatTooltip, type TooltipPosition } from '@angular/material/tooltip';

/** Room kept between a tooltip and the window's edge, as Material keeps (`8px`). */
const EDGE_MARGIN = 8;
/** A tooltip's width for its text, generously: 12px text averages under 7px a character. */
const tooltipWidth = (message: string): number => message.length * 7 + 24;

/**
 * Keeps a tooltip on screen at the window's left and right edges.
 *
 * Material centres a tooltip above or below its control and only ever flips it vertically, so a
 * control at the end of a row (More actions at the right of the app header) shows a tooltip cut
 * off by the window. Just before the tooltip opens — on pointer entry or focus — this measures the
 * control: when a centred tooltip would cross an edge, it opens to the control's side with room
 * (`left` at the right edge, `right` at the left edge), and otherwise where the template put it.
 * A tooltip the template already placed beside its control is left alone.
 *
 * Put `nxsTooltipEdge` beside `matTooltip` on a control that can sit at either edge: the action
 * bars' buttons, whose row ends at the window's edge in the app header.
 */
@Directive({
  selector: '[matTooltip][nxsTooltipEdge]',
  standalone: true,
  host: {
    '(mouseenter)': 'place()',
    '(focusin)': 'place()',
    '(touchstart)': 'place()',
  },
})
export class NxsTooltipEdgeDirective {
  private readonly tooltip = inject(MatTooltip, { self: true });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Where the template put the tooltip, before this moved it. */
  private declared: TooltipPosition | null = null;
  /** The position this last set, to tell it from a new one the template binds. */
  private moved: TooltipPosition | null = null;

  protected place(): void {
    const tooltip = this.tooltip;
    if (this.declared === null || tooltip.position !== this.moved) {
      this.declared = tooltip.position;
    }
    const declared = this.declared;
    if (declared !== 'below' && declared !== 'above') return;
    const rect = this.host.nativeElement.getBoundingClientRect();
    const half = tooltipWidth(String(tooltip.message ?? '')) / 2;
    const centre = rect.left + rect.width / 2;
    const width = document.documentElement.clientWidth;
    let position: TooltipPosition = declared;
    if (centre + half > width - EDGE_MARGIN) position = 'left';
    else if (centre - half < EDGE_MARGIN) position = 'right';
    this.moved = position;
    if (tooltip.position !== position) tooltip.position = position;
  }
}
