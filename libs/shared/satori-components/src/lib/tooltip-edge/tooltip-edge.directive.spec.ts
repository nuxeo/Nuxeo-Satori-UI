import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MatTooltip, type TooltipPosition } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';

import {
  NxsTooltipEdgeDirective,
  TOOLTIP_EDGE_PROBE_CLASS,
  tooltipClasses,
  tooltipEdgePlacement,
} from './tooltip-edge.directive';

@Component({
  standalone: true,
  imports: [MatTooltip, NxsTooltipEdgeDirective],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<button
    type="button"
    nxsTooltipEdge
    [matTooltip]="message()"
    [matTooltipPosition]="position()"
  >
    x
  </button>`,
})
class HostComponent {
  readonly message = signal('Go');
  readonly position = signal<TooltipPosition>('below');
}

describe('NxsTooltipEdgeDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  /** What the off-screen probe measures; 0 leaves the directive to its guess. */
  let probeWidth = 0;
  // The probe as it was measured: its wrapper's classes, and whether it was styled inline.
  let measured: { classes: string; inline: boolean } | null = null;
  const original = HTMLElement.prototype.getBoundingClientRect;

  const button = () => fixture.nativeElement.querySelector('button') as HTMLButtonElement;
  const tooltip = () =>
    fixture.debugElement.query(By.directive(MatTooltip)).injector.get(MatTooltip);
  /** Puts the button at `left`..`left + 40` in a window `width` wide, and points at it. */
  const pointAt = (left: number, width = 1280) => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: width,
    });
    button().getBoundingClientRect = () =>
      ({ left, right: left + 40, top: 0, bottom: 40, width: 40, height: 40 }) as DOMRect;
    button().dispatchEvent(new Event('mouseenter'));
  };

  beforeEach(async () => {
    probeWidth = 0;
    measured = null;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains(TOOLTIP_EDGE_PROBE_CLASS)) {
        measured = {
          classes: this.parentElement?.className ?? '',
          inline: this.style.getPropertyValue('max-width') !== '',
        };
        return {
          left: 0,
          right: probeWidth,
          top: 0,
          bottom: 24,
          width: probeWidth,
          height: 24,
        } as DOMRect;
      }
      return original.call(this);
    };
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = original;
    delete (document.documentElement as { clientWidth?: number }).clientWidth;
    tooltip().hide(0);
  });

  it("measures with the tooltip's own classes, in Material's stylesheet once it is in the page", () => {
    tooltip().tooltipClass = 'nxs-wide';
    pointAt(600);
    expect(measured?.classes).toBe('mdc-tooltip mat-mdc-tooltip nxs-wide');
    // jsdom has no Material stylesheet, so the surface is styled inline.
    expect(measured?.inline).toBe(true);
    const computed = window.getComputedStyle;
    const spy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation((element) =>
        (element as HTMLElement).classList.contains(TOOLTIP_EDGE_PROBE_CLASS)
          ? ({ minWidth: '40px' } as CSSStyleDeclaration)
          : computed(element),
      );
    pointAt(600);
    spy.mockRestore();
    expect(measured?.inline).toBe(false);
  });

  it('places by the tooltip as drawn, not by how many characters its message has', () => {
    // "Go" guesses at 40px, which fits centred under a button 60px from the edge; drawn, it is 180.
    probeWidth = 180;
    pointAt(1280 - 80);
    expect(tooltip().position).toBe('left');
    expect(document.querySelector(`.${TOOLTIP_EDGE_PROBE_CLASS}`)).toBeNull();
  });

  it('moves a tooltip again after the template has bound it beside the control and back', () => {
    probeWidth = 100;
    pointAt(600);
    expect(tooltip().position).toBe('below');
    fixture.componentInstance.position.set('left');
    fixture.detectChanges();
    pointAt(600);
    expect(tooltip().position).toBe('left');
    fixture.componentInstance.position.set('below');
    fixture.detectChanges();
    pointAt(1280 - 48);
    expect(tooltip().position).toBe('left');
  });

  it('keeps a tooltip below and narrower when neither side has room for it', async () => {
    probeWidth = 200;
    // A 320px window, a button at 198..238: 190px to its left, 74px to its right, 200px wanted.
    pointAt(198, 320);
    expect(tooltip().position).toBe('below');
    await new Promise((resolve) => setTimeout(resolve));
    // Centred on 218, it can be 2 × (320 − 8 − 218) = 188px wide.
    expect(tooltip()._overlayRef?.getConfig().maxWidth).toBe(188);
  });

  it('holds nothing when Material made no overlay, as for a tooltip with no message', async () => {
    fixture.componentInstance.message.set('');
    fixture.detectChanges();
    probeWidth = 200;
    pointAt(198, 320);
    await new Promise((resolve) => setTimeout(resolve));
    expect(tooltip()._overlayRef).toBeNull();
  });

  it('lets the width go once the tooltip has room again', async () => {
    probeWidth = 200;
    pointAt(198, 320);
    await new Promise((resolve) => setTimeout(resolve));
    tooltip().hide(0);
    pointAt(600, 1280);
    await new Promise((resolve) => setTimeout(resolve));
    expect(tooltip()._overlayRef?.getConfig().maxWidth).toBe('');
  });
});

describe('tooltipEdgePlacement', () => {
  it('prefers the side away from the edge it would cross, else the other side', () => {
    expect(tooltipEdgePlacement('below', { left: 1240, right: 1280 }, 100, 1280).position).toBe(
      'left',
    );
    expect(tooltipEdgePlacement('above', { left: 0, right: 40 }, 100, 1280).position).toBe('right');
    // At the right edge of a window too narrow for the left side: the right side cannot hold it
    // either, so it stays below, held to what fits centred, never under the 40px minimum.
    expect(tooltipEdgePlacement('below', { left: 76, right: 116 }, 120, 120)).toEqual({
      position: 'below',
      maxWidth: 40,
    });
  });
});

describe('tooltipClasses', () => {
  it('reads every form matTooltipClass takes', () => {
    expect(tooltipClasses(undefined)).toBe('');
    expect(tooltipClasses('a b')).toBe('a b');
    expect(tooltipClasses(['a', 'b'])).toBe('a b');
    expect(tooltipClasses(new Set(['a', 'b']))).toBe('a b');
    expect(tooltipClasses({ a: true, b: false, c: 1 })).toBe('a c');
  });
});
