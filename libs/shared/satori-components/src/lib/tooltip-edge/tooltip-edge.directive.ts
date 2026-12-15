import { DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { MatTooltip, type TooltipPosition } from '@angular/material/tooltip';

/** Room kept between a tooltip and the window's edge, as Material keeps (`8px`). */
const EDGE_MARGIN = 8;
/** Material's gap between a control and a tooltip beside it (`8px`). */
const ANCHOR_GAP = 8;
/** Material's narrowest tooltip surface (`min-width: 40px`). */
const MIN_WIDTH = 40;

/**
 * Material's tooltip surface, for measuring a message before it shows: the same padding, width
 * limits, wrapping and typography tokens. The class lets a test tell the probe from the control.
 */
const PROBE_STYLE: Readonly<Record<string, string>> = {
  position: 'fixed',
  top: '0',
  left: '0',
  visibility: 'hidden',
  'pointer-events': 'none',
  width: 'max-content',
  'min-width': `${MIN_WIDTH}px`,
  'max-width': '200px',
  padding: '4px 8px',
  'box-sizing': 'border-box',
  'word-break': 'normal',
  'overflow-wrap': 'anywhere',
  'font-family': 'var(--mat-tooltip-supporting-text-font, var(--mat-sys-body-small-font))',
  'font-size': 'var(--mat-tooltip-supporting-text-size, var(--mat-sys-body-small-size))',
  'font-weight': 'var(--mat-tooltip-supporting-text-weight, var(--mat-sys-body-small-weight))',
  'line-height':
    'var(--mat-tooltip-supporting-text-line-height, var(--mat-sys-body-small-line-height))',
  'letter-spacing':
    'var(--mat-tooltip-supporting-text-tracking, var(--mat-sys-body-small-tracking))',
};
export const TOOLTIP_EDGE_PROBE_CLASS = 'nxs-tooltip-edge-probe';

/**
 * The width the tooltip will draw `message` at, measured off screen in Material's own markup
 * (`.mat-mdc-tooltip` > `.mat-mdc-tooltip-surface`) with the tooltip's classes, so the app's
 * tooltip styles apply as they will. Until Material's stylesheet is in the page (no tooltip has
 * shown yet), the surface is given Material's surface style inline.
 */
function measureTooltip(
  message: string,
  classes: MatTooltip['tooltipClass'] | null | undefined,
): number {
  const wrapper = document.createElement('div');
  wrapper.className = `mdc-tooltip mat-mdc-tooltip ${tooltipClasses(classes)}`.trim();
  for (const name of ['position', 'top', 'left', 'visibility', 'pointer-events']) {
    wrapper.style.setProperty(name, PROBE_STYLE[name]);
  }
  const probe = document.createElement('div');
  probe.className = `mat-mdc-tooltip-surface mdc-tooltip__surface ${TOOLTIP_EDGE_PROBE_CLASS}`;
  probe.textContent = message;
  wrapper.appendChild(probe);
  document.body.appendChild(wrapper);
  if (getComputedStyle(probe).minWidth !== `${MIN_WIDTH}px`) {
    for (const [name, value] of Object.entries(PROBE_STYLE)) probe.style.setProperty(name, value);
  }
  const width = probe.getBoundingClientRect().width;
  wrapper.remove();
  // Nothing is laid out (a test without layout): a generous guess, as 12px text averages under 7px.
  return width > 0 ? width : Math.min(200, Math.max(MIN_WIDTH, message.length * 7 + 16));
}

/** `matTooltipClass` as a class list: it takes what `ngClass` takes. */
export function tooltipClasses(classes: MatTooltip['tooltipClass'] | null | undefined): string {
  if (!classes) return '';
  if (typeof classes === 'string') return classes;
  if (Array.isArray(classes) || classes instanceof Set) return [...classes].join(' ');
  return Object.entries(classes)
    .filter(([, on]) => Boolean(on))
    .map(([name]) => name)
    .join(' ');
}

/** Where a tooltip opens, and the width it is held to so it fits, when it has to be. */
export interface TooltipEdgePlacement {
  readonly position: TooltipPosition;
  readonly maxWidth: number | null;
}

/**
 * Where a tooltip `width` wide opens for a control spanning `left`..`right` in a window `viewport`
 * wide, when the template put it `declared` (above or below).
 *
 * Centred where it was declared when it fits there. Otherwise beside the control, on the side away
 * from the edge it would cross, else on the other side, when one has room for all of it. When
 * neither does (a narrow window, a control near the middle), it stays where it was declared and is
 * held to the width that fits centred on the control, so it wraps instead of running off screen.
 */
export function tooltipEdgePlacement(
  declared: 'above' | 'below',
  control: { readonly left: number; readonly right: number },
  width: number,
  viewport: number,
): TooltipEdgePlacement {
  const centre = (control.left + control.right) / 2;
  const half = width / 2;
  const crossesRight = centre + half > viewport - EDGE_MARGIN;
  const crossesLeft = centre - half < EDGE_MARGIN;
  if (!crossesRight && !crossesLeft) return { position: declared, maxWidth: null };
  const roomLeft = control.left - ANCHOR_GAP - EDGE_MARGIN;
  const roomRight = viewport - control.right - ANCHOR_GAP - EDGE_MARGIN;
  const sides: readonly TooltipPosition[] = crossesRight ? ['left', 'right'] : ['right', 'left'];
  for (const side of sides) {
    if ((side === 'left' ? roomLeft : roomRight) >= width)
      return { position: side, maxWidth: null };
  }
  const fits = 2 * Math.min(centre - EDGE_MARGIN, viewport - EDGE_MARGIN - centre);
  return { position: declared, maxWidth: Math.max(MIN_WIDTH, Math.floor(fits)) };
}

/**
 * Keeps a tooltip on screen at the window's left and right edges.
 *
 * Material centres a tooltip above or below its control and only ever flips it vertically, so a
 * control at the end of a row (More actions at the right of the app header) shows a tooltip cut
 * off by the window. Just before the tooltip opens — on pointer entry or focus — this measures the
 * control and the message (in Material's tooltip typography) and places it with
 * `tooltipEdgePlacement`: where the template put it when that fits, else beside the control on a
 * side with room, else where the template put it, held narrow enough to fit centred. A tooltip the
 * template already placed beside its control is left alone.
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
  /** The position this last set, to tell it from a new one the template binds; null when none. */
  private moved: TooltipPosition | null = null;
  /** Whether this last held the tooltip's width, so the next placement lets it go. */
  private narrowed = false;
  private sizing: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.sizing));
  }

  protected place(): void {
    const tooltip = this.tooltip;
    if (this.declared === null || tooltip.position !== this.moved) {
      this.declared = tooltip.position;
    }
    const declared = this.declared;
    if (declared !== 'below' && declared !== 'above') {
      // The template placed it beside the control: nothing to move, and nothing of ours to tell
      // apart from the next position it binds.
      this.moved = null;
      this.hold(null);
      return;
    }
    const rect = this.host.nativeElement.getBoundingClientRect();
    const placement = tooltipEdgePlacement(
      declared,
      rect,
      measureTooltip(tooltip.message, tooltip.tooltipClass),
      document.documentElement.clientWidth,
    );
    this.moved = placement.position;
    if (tooltip.position !== placement.position) tooltip.position = placement.position;
    this.hold(placement.maxWidth);
  }

  /**
   * Holds the tooltip's overlay to `maxWidth`, or lets it go. Material makes the overlay as it
   * shows, in its own listener for the same event, which runs after this one; so this waits a task,
   * before the tooltip becomes visible, then re-centres it at the new width.
   */
  private hold(maxWidth: number | null): void {
    if (maxWidth === null && !this.narrowed) return;
    this.narrowed = maxWidth !== null;
    clearTimeout(this.sizing);
    this.sizing = setTimeout(() => {
      const overlay = this.tooltip._overlayRef;
      if (!overlay) return;
      overlay.updateSize({ maxWidth: maxWidth ?? '' });
      overlay.updatePosition();
    });
  }
}
