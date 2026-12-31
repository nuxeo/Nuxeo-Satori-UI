import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  type InputSignal,
  type TemplateRef,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { NxsBannerComponent } from '../banner/banner.component';
import type { NxsHeadingLevel } from '../heading-level';
import { NxsSpinnerComponent } from '../spinner/spinner.component';
import { nxsVisibleText } from '../visible-text';

/**
 * What a widget card's body shows: its content, or one of the three states that stand in for it.
 *
 * Named so the published declarations print it by name rather than as a literal union, whose order
 * moves with unrelated code (see `NxsHeadingLevel`).
 */
export type NxsWidgetCardState = 'ready' | 'loading' | 'empty' | 'error';

const STATES: ReadonlySet<NxsWidgetCardState> = new Set(['ready', 'loading', 'empty', 'error']);

/** Gives each card's heading an id its body can point at, so two cards on a page never share one. */
let nextId = 0;

/**
 * The card one widget of a dashboard-like page sits in: a heading, a one-line summary, and a body
 * that holds the widget's content — a chart, a ranked list, a number — or the state standing in for
 * it while it loads, when it has nothing to show, or when it failed.
 *
 * `state` is the one switch: `ready` shows the content, `loading` a spinner and "Loading…", `empty`
 * "No data in this period", and `error` an error banner with "Try again", which calls
 * `retryHandler` and emits `retry`. The host fetches, so the host retries; the card only asks.
 * `emptyMessage` and `errorMessage` replace the two default texts for a widget that knows better,
 * such as "You don't have access to this data".
 *
 * The summary describes the content, so it shows only while the content does: a summary computed
 * from the previous answer is not left beside a spinner or an error.
 *
 * "Try again" disappears with the error banner as the host moves the card on, and focus would go
 * with it to the top of the page. So once the state has moved on from `error` after a press, the
 * card moves focus to its own heading. It does so only while the user has done nothing since the
 * press: a click anywhere, or focus moving anywhere, cancels it, so a user who has moved on keeps
 * focus where they put it.
 *
 * Everything is an input, the content and the header action included as templates, so the card
 * renders the same when a page places it and when an ID outlet does, which projects no content. A
 * page using the element may project its content instead; both render in the same place.
 *
 * It knows nothing about where its data comes from, so any page can use it.
 */
@Component({
  selector: 'nxs-widget-card',
  standalone: true,
  templateUrl: './widget-card.component.html',
  styleUrl: './widget-card.component.scss',
  imports: [NgTemplateOutlet, NxsBannerComponent, NxsSpinnerComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-widget-card', '[attr.data-state]': 'shownState()' },
})
export class NxsWidgetCardComponent {
  /** The widget's title, already translated, such as "Top downloads". */
  readonly heading = input.required<string>();
  /**
   * The heading's level in the page outline, rendered as the native `<h1>`–`<h6>`: one below the
   * heading of the section the cards sit in. 3 by default, for cards under a page's tab panel.
   */
  // Annotated rather than inferred, so the published API prints the alias (see NxsHeadingLevel).
  readonly headingLevel: InputSignal<NxsHeadingLevel> = input<NxsHeadingLevel>(3);
  /**
   * One line under the heading, already translated, such as "Busiest hour 12:00 with 100." Shown
   * only in the `ready` state. Blank, or only whitespace, shows none.
   */
  readonly summary = input('');
  /**
   * What the body shows. `ready` by default. A value that is none of the four, which only untyped
   * input can pass, shows the `error` state: something is wrong, and Try again is offered.
   */
  readonly state = input<NxsWidgetCardState>('ready');
  /** Replaces "No data in this period" in the `empty` state, already translated. Blank keeps it. */
  readonly emptyMessage = input('');
  /** Replaces "Couldn't load this data." in the `error` state, already translated. Blank keeps it. */
  readonly errorMessage = input('');
  /**
   * Called when "Try again" is pressed, before `retry` is emitted — for a host that renders the card
   * by ID, where no output can be bound.
   */
  readonly retryHandler = input<(() => void) | null>(null);
  /** Rendered at the end of the header row, beside the heading: usually a More menu button. */
  readonly headerAction = input<TemplateRef<unknown> | null>(null);
  /**
   * The widget's content in the `ready` state — the alternative to projecting it, and the only way
   * a host rendering the card by ID can pass it.
   */
  readonly content = input<TemplateRef<unknown> | null>(null);

  /** "Try again" was pressed in the `error` state. */
  readonly retry = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /**
   * Try again was pressed and the user has done nothing since: the card may move focus to its
   * heading when the state moves on. Not a signal: no view reads it.
   */
  private isRetryPending = false;
  /** Cancels a pending focus move when the user clicks, or focus moves, anywhere after the press. */
  private readonly cancelRetryFocus = (): void => this.setRetryPending(false);

  protected readonly headingId = `nxs-widget-card-heading-${nextId++}`;
  /** `state`, with anything that is not one of the four shown as `error`. */
  protected readonly shownState = computed<NxsWidgetCardState>(() => {
    const state: unknown = this.state();
    return STATES.has(state as NxsWidgetCardState) ? (state as NxsWidgetCardState) : 'error';
  });
  /** `headingLevel` as a number from 1 to 6: "2" from an attribute or untyped input is 2, junk is 3. */
  protected readonly level = computed<NxsHeadingLevel>(() => {
    const level = Number(this.headingLevel());
    return Number.isInteger(level) && level >= 1 && level <= 6 ? (level as NxsHeadingLevel) : 3;
  });
  protected readonly ownSummary = computed(() => nxsVisibleText(this.summary()));
  protected readonly ownEmptyMessage = computed(() => nxsVisibleText(this.emptyMessage()));
  protected readonly ownErrorMessage = computed(() => nxsVisibleText(this.errorMessage()));

  /** An arrow function, so the banner can call it as an action's `press` with no `this` of its own. */
  protected readonly pressRetry = (): void => {
    this.setRetryPending(true);
    // A handler that throws still lets a host listening to the output hear the press.
    try {
      this.retryHandler()?.();
    } finally {
      this.retry.emit();
    }
  };

  constructor() {
    afterRenderEffect(() => {
      if (this.shownState() === 'error' || !this.isRetryPending) return;
      this.setRetryPending(false);
      const doc = this.host.nativeElement.ownerDocument;
      const active = doc.activeElement;
      // Only where focus went down with the button. The listeners cancel every other case.
      if (active !== null && active !== doc.body) return;
      this.host.nativeElement.querySelector<HTMLElement>('.nxs-widget-card__heading')?.focus();
    });
    inject(DestroyRef).onDestroy(() => this.setRetryPending(false));
  }

  private setRetryPending(isPending: boolean): void {
    if (isPending === this.isRetryPending) return;
    this.isRetryPending = isPending;
    const doc = this.host.nativeElement.ownerDocument;
    for (const type of ['pointerdown', 'focusin'] as const) {
      if (isPending) doc.addEventListener(type, this.cancelRetryFocus, true);
      else doc.removeEventListener(type, this.cancelRetryFocus, true);
    }
  }
}
