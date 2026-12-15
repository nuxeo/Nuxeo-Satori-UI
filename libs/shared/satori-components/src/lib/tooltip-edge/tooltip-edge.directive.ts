import { Directive, ElementRef, inject, input } from '@angular/core';
import { type OverlayRef } from '@angular/cdk/overlay';
import { MatTooltip, type TooltipPosition } from '@angular/material/tooltip';

/** Room kept between a tooltip and the window's edge, as Material keeps (`8px`). */
const EDGE_MARGIN = 8;
/** Material's gap between a control and a tooltip beside it (`8px`). */
const ANCHOR_GAP = 8;
/** Material's narrowest tooltip surface (`min-width: 40px`). */
const MIN_WIDTH = 40;

/** Where the probe sits: out of sight, out of the way, and unscaled. */
const PROBE_PLACE: Readonly<Record<string, string>> = {
  position: 'fixed',
  top: '0',
  left: '0',
  visibility: 'hidden',
  'pointer-events': 'none',
  // Material's `.mat-mdc-tooltip` is `scale(0)` until it shows, which a measured box includes.
  transform: 'none',
};

/** Material's surface typography; inherited, so a class on the surface still wins. */
const SURFACE_TYPE: Readonly<Record<string, string>> = {
  'font-family': 'var(--mat-tooltip-supporting-text-font, var(--mat-sys-body-small-font))',
  'font-size': 'var(--mat-tooltip-supporting-text-size, var(--mat-sys-body-small-size))',
  'font-weight': 'var(--mat-tooltip-supporting-text-weight, var(--mat-sys-body-small-weight))',
  'line-height':
    'var(--mat-tooltip-supporting-text-line-height, var(--mat-sys-body-small-line-height))',
  'letter-spacing':
    'var(--mat-tooltip-supporting-text-tracking, var(--mat-sys-body-small-tracking))',
  'word-break': 'normal',
  'overflow-wrap': 'anywhere',
};

/**
 * Material's surface box, with each property's initial computed values: a property is given
 * Material's value only while it still has one of those, so a class that sets it keeps its own.
 */
const SURFACE_BOX: readonly (readonly [string, string, readonly string[]])[] = [
  ['min-width', `${MIN_WIDTH}px`, ['', 'auto', '0px']],
  ['max-width', '200px', ['', 'none']],
  ['padding-top', '4px', ['', '0px']],
  ['padding-bottom', '4px', ['', '0px']],
  ['padding-left', '8px', ['', '0px']],
  ['padding-right', '8px', ['', '0px']],
  ['box-sizing', 'border-box', ['', 'content-box']],
];

export const TOOLTIP_EDGE_PROBE_CLASS = 'nxs-tooltip-edge-probe';

/** Whether Material's tooltip stylesheet is in the page: it is added when a tooltip first shows. */
function materialTooltipStyles(): boolean {
  const bare = document.createElement('div');
  bare.className = 'mat-mdc-tooltip-surface';
  bare.style.setProperty('position', 'fixed');
  bare.style.setProperty('visibility', 'hidden');
  document.body.appendChild(bare);
  const loaded = getComputedStyle(bare).minWidth === `${MIN_WIDTH}px`;
  bare.remove();
  return loaded;
}

/**
 * The width the tooltip will draw `message` at, measured off screen in Material's own markup
 * (`.mat-mdc-tooltip` > `.mat-mdc-tooltip-surface`) with the tooltip's classes, so the app's
 * tooltip styles apply as they will. Until Material's stylesheet is in the page (no tooltip has
 * shown yet), the probe is given Material's surface style, short of what a class already sets.
 */
function measureTooltip(
  message: string,
  classes: MatTooltip['tooltipClass'] | null | undefined,
): number {
  const wrapper = document.createElement('div');
  wrapper.className = `mdc-tooltip mat-mdc-tooltip ${tooltipClasses(classes)}`.trim();
  for (const [name, value] of Object.entries(PROBE_PLACE)) wrapper.style.setProperty(name, value);
  const probe = document.createElement('div');
  probe.className = `mat-mdc-tooltip-surface mdc-tooltip__surface ${TOOLTIP_EDGE_PROBE_CLASS}`;
  probe.style.setProperty('width', 'max-content');
  probe.textContent = message;
  wrapper.appendChild(probe);
  document.body.appendChild(wrapper);
  if (!materialTooltipStyles()) {
    for (const [name, value] of Object.entries(SURFACE_TYPE)) {
      wrapper.style.setProperty(name, value);
    }
    const computed = getComputedStyle(probe);
    for (const [name, value, initial] of SURFACE_BOX) {
      if (initial.includes(computed.getPropertyValue(name))) probe.style.setProperty(name, value);
    }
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
  /**
   * The template's `matTooltipPosition`, which Angular gives this as well as Material: Material's own `position` is the
   * one this moves, so it cannot tell the template's choice from this directive's.
   */
  readonly matTooltipPosition = input<
    'above' | 'below' | 'left' | 'right' | 'before' | 'after' | undefined
  >(undefined);
  /** Material's position before this first moved it, for a template that binds none. */
  private initial: TooltipPosition | null = null;
  /** The width the tooltip is held to: a number, `''` to let it go, `null` when nothing is due. */
  private pendingWidth: number | '' | null = null;
  /** Whether this last held the tooltip's width, so the next placement lets it go. */
  private narrowed = false;

  protected place(): void {
    const tooltip = this.tooltip;
    if (this.initial === null) {
      this.initial = tooltip.position;
      this.watchOverlay();
    }
    const declared = this.matTooltipPosition() ?? this.initial;
    if (declared !== 'below' && declared !== 'above') {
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
    if (tooltip.position !== placement.position) tooltip.position = placement.position;
    this.hold(placement.maxWidth);
  }

  /**
   * Holds the tooltip's overlay to `maxWidth`, or lets it go: now, when Material has made the
   * overlay, else the moment it does (in its own listener for this event, or after a touch's long
   * press), before the tooltip is attached.
   */
  private hold(maxWidth: number | null): void {
    if (maxWidth === null && !this.narrowed) return;
    this.narrowed = maxWidth !== null;
    this.pendingWidth = maxWidth ?? '';
    const overlay = this.tooltip._overlayRef;
    if (overlay) this.size(overlay);
  }

  private size(overlay: OverlayRef): void {
    if (this.pendingWidth === null) return;
    overlay.updateSize({ maxWidth: this.pendingWidth });
    this.pendingWidth = null;
    if (overlay.hasAttached()) overlay.updatePosition();
  }

  /**
   * Material makes the tooltip's overlay as it shows and keeps it in `_overlayRef`; this is told
   * when it does, so a width due is applied before the tooltip is attached and positioned.
   */
  private watchOverlay(): void {
    const tooltip = this.tooltip;
    let current = tooltip._overlayRef;
    Object.defineProperty(tooltip, '_overlayRef', {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (next: OverlayRef | null) => {
        current = next;
        if (next) this.size(next);
      },
    });
  }
}
