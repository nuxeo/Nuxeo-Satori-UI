import { computed, signal, type Signal } from '@angular/core';

/**
 * Which mark of a chart its tooltip is showing, and how it got there: the pointer over a mark, or
 * the keyboard on the chart (design guide, `components.md`, Charts: "tooltip on hover and keyboard
 * focus").
 *
 * A chart is one focus stop, not one per mark: a column chart of 24 hours or a line of 52 weeks
 * would otherwise be 24 or 52 Tab presses to get past. On focus the tooltip shows the first mark
 * (or the one shown last); the arrow keys move it, Home and End go to the ends, and Escape hides it
 * until a key moves the mark or the pointer reaches another one (WCAG 1.4.13, dismissible). Escape
 * works with focus anywhere on the page, since a hovered tooltip can cover content while focus is
 * elsewhere; the charts listen on the document for it. The pointer wins while it is over
 * a mark; a key press takes over from it. Focus from a click shows the keyboard's mark only once a
 * key is pressed.
 *
 * The count is read on every use, so data that shrinks under an open tooltip never leaves it on a
 * mark that no longer exists.
 */
export class NxsChartPointer {
  private readonly hovered = signal<number | null>(null);
  /** The mark the keyboard is on; kept across blur, so focusing again returns to it. */
  private readonly keyboardIndex = signal(0);
  private readonly hasFocus = signal(false);
  /**
   * Whether the keyboard's mark is shown while focused: from keyboard focus or a key press, not
   * from a click, so a click never leaves the tooltip on a mark the pointer has left.
   */
  private readonly keyboardShown = signal(false);
  /** Set by a key that moved the mark; only then is the mark announced. */
  private readonly moved = signal(false);
  private readonly dismissed = signal(false);

  /** @param count How many marks the chart has now. */
  constructor(private readonly count: () => number) {}

  /** The mark the tooltip shows, or `null` when it is hidden. */
  readonly active: Signal<number | null> = computed(() => {
    if (this.dismissed()) return null;
    const keyboard = this.hasFocus() && this.keyboardShown() ? this.keyboardIndex() : null;
    const index = this.hovered() ?? keyboard;
    return index !== null && index < this.count() ? index : null;
  });

  /**
   * Whether a key press chose the shown mark: only then is it announced. Focus alone is not, since
   * the chart's own description is read on focus; nor is the pointer, which a screen reader does not
   * follow.
   */
  readonly isFromKeyboard: Signal<boolean> = computed(
    () => this.active() !== null && this.hovered() === null && this.moved(),
  );

  /** The pointer is over mark `index`. After Escape it shows again only on another mark. */
  hover(index: number): void {
    if (this.dismissed() && this.hovered() === index) return;
    this.hovered.set(index);
    this.moved.set(false);
    this.dismissed.set(false);
  }

  /**
   * Escape, from anywhere on the page: hides the tooltip if one shows. Returns whether it did, so
   * the chart's own key handler can claim the key; a document listener leaves it to others.
   */
  escape(): boolean {
    if (this.active() === null) return false;
    this.dismissed.set(true);
    return true;
  }

  /**
   * Escape heard on the document. Returns nothing on purpose: a listener that returns `false`
   * makes Angular cancel the event, and this one must never take Escape from the rest of the page.
   */
  dismissFromPage(): void {
    this.escape();
  }

  /** The pointer left the chart. */
  leave(): void {
    this.hovered.set(null);
  }

  /**
   * The chart took focus. From the keyboard, it shows the mark shown last, or the first. From a
   * click (not `:focus-visible`) it changes nothing the pointer shows, and the keyboard's mark waits
   * for a key.
   */
  focus(target?: EventTarget | null): void {
    this.hasFocus.set(true);
    this.keyboardIndex.update((index) => Math.max(0, Math.min(index, this.count() - 1)));
    this.keyboardShown.set(isFocusVisible(target));
    this.moved.set(false);
  }

  /** The chart lost keyboard focus. */
  blur(): void {
    this.hasFocus.set(false);
    this.keyboardShown.set(false);
    this.moved.set(false);
    this.dismissed.set(false);
  }

  /** Arrow keys, Home and End move between marks; Escape hides the tooltip. Others pass through. */
  keydown(event: KeyboardEvent): void {
    const count = this.count();
    if (count === 0) return;
    if (event.key === 'Escape') {
      if (this.escape()) event.preventDefault();
      return;
    }
    const current = Math.min(this.keyboardIndex(), count - 1);
    const next = nextIndex(event.key, current, count);
    if (next === null) return;
    event.preventDefault();
    this.hovered.set(null);
    this.dismissed.set(false);
    this.keyboardShown.set(true);
    this.moved.set(true);
    this.keyboardIndex.set(next);
  }
}

function nextIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return Math.min(count - 1, current + 1);
    case 'ArrowLeft':
    case 'ArrowUp':
      return Math.max(0, current - 1);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Whether focus on `target` came from the keyboard. Without a way to tell, it is shown. */
function isFocusVisible(target: EventTarget | null | undefined): boolean {
  if (!(target instanceof Element)) return true;
  try {
    return target.matches(':focus-visible');
  } catch {
    return true;
  }
}
