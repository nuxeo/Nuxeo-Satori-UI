import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  linkedSignal,
  numberAttribute,
  output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';

import { nxsVisibleText } from '../visible-text';

/**
 * The pager every list shares (design guide, Pager): the range on screen and an optional "Items per
 * page" select at the start, and First, Previous, Next and Last page at the end.
 *
 * Next and Previous rather than only numbered pages, because Nuxeo knows a listing's total only
 * when it fits on one page: `@children` reports a negative count otherwise, and `isNextPageAvailable`
 * is the only reliable fact. So Next follows `hasNextPage`, Previous and First follow the page
 * index, and "of N" and the Last button appear only when `totalSize` is a real, non-negative total.
 *
 * The "Items per page" select appears only when the page passes `pageSizeOptions`: a select whose
 * choice nothing handled would be a control that does nothing. The page then keeps the pager on
 * screen even for a single page, so the size can be changed back.
 *
 * Without options it renders nothing while everything fits on one page — a first page with no next
 * page.
 */
@Component({
  selector: 'nxs-pager',
  standalone: true,
  templateUrl: './pager.component.html',
  styleUrl: './pager.component.scss',
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-pager' },
})
export class NxsPagerComponent {
  /**
   * The page on screen, from zero. Two-way: `[(pageIndex)]`, with `pageIndexChange` firing when the
   * user moves. A page that binds it one way and handles `pageChange` works too. Coerced to a
   * number, so `pageIndex="1"` is a number, not the string "1".
   */
  readonly pageIndex = input(0, { transform: numberAttribute });
  /**
   * How many items a full page holds. Two-way: `[(pageSize)]`, with `pageSizeChange` firing when
   * the user picks another size. Coerced to a number.
   */
  readonly pageSize = input(50, { transform: numberAttribute });
  /** The user moved to this page. Half of `[(pageIndex)]`. */
  readonly pageIndexChange = output<number>();
  /** The user chose this page size. Half of `[(pageSize)]`. */
  readonly pageSizeChange = output<number>();
  /**
   * What the pager shows: the host's value until the user moves, then where they moved to, until the
   * host sets another value. The host's value stays the source of truth: a host that does not
   * accept a move sets the old value again, or ignores it by binding `loading`.
   */
  protected readonly page = linkedSignal(() => this.pageIndex());
  protected readonly size = linkedSignal(() => this.pageSize());
  /** How many items the page on screen holds. */
  readonly itemCount = input(-1, { transform: numberAttribute });
  /** Every item across every page; negative when the server did not count them. */
  readonly totalSize = input(-1, { transform: numberAttribute });
  /** Whether the server has another page. */
  readonly hasNextPage = input(false, { transform: booleanAttribute });
  /** Disables every control while a page loads. */
  readonly disabled = input(false, { transform: booleanAttribute });
  /**
   * A page is loading. First, Previous, Next and Last do nothing, so the pager cannot move to a page
   * the host will not load, and the page-size select still works, so a new size can supersede the
   * load. Unlike `disabled`, which stops everything.
   */
  readonly loading = input(false, { transform: booleanAttribute });
  /**
   * Shows First and, once the total is known, Last. On by default, as the design has them;
   * `[showEdges]="false"` leaves only Previous and Next.
   */
  readonly showEdges = input(true, { transform: booleanAttribute });
  /** Keeps disabled navigation buttons focusable; does not prevent the pager itself being hidden. */
  readonly preserveFocus = input(false, { transform: booleanAttribute });
  /**
   * The navigation landmark's accessible name, already translated. Blank, or only whitespace or
   * zero-width characters, names it "Pages".
   */
  readonly label = input('');
  /**
   * The page sizes the "Items per page" select offers, such as `[25, 50, 100]`. None, the default,
   * shows no select. The page handles `pageSizeChange`.
   */
  readonly pageSizeOptions = input<readonly number[]>([]);

  /**
   * The user asked for another page, or picked another size, which starts again at page 0.
   * `pageIndex` and `pageSize` already hold the new values: the page only loads them. It fires for
   * the user's choices alone, never when the page sets `pageIndex` itself.
   */
  readonly pageChange = output<number>();

  protected readonly hasSizeSelect = computed(() => this.pageSizeOptions().length > 0);
  protected readonly knownTotal = computed((): number | null => {
    const total = this.totalSize();
    return Number.isFinite(total) && total >= 0 ? total : null;
  });
  /**
   * How many items the page on screen holds: what the page said, or, when it said nothing and the
   * total is known, what the total leaves for this page.
   */
  protected readonly count = computed(() => {
    const given = this.itemCount();
    if (given >= 0) return given;
    const total = this.knownTotal();
    return total === null
      ? 0
      : Math.max(0, Math.min(this.size(), total - this.page() * this.size()));
  });
  /**
   * Whether a page follows: the server says so, or, when the host did not say how many items the
   * page holds, the total leaves items past this page. A host that gives `itemCount` has told us
   * what is on screen (a page can hold more rows than the total accounts for, after an optimistic
   * paste), so its `hasNextPage` is the answer and the total does not override it.
   */
  private readonly moreAfter = computed(() => {
    if (this.hasNextPage()) return true;
    if (this.itemCount() >= 0) return false;
    const total = this.knownTotal();
    return total !== null && (this.page() + 1) * this.size() < total;
  });
  /** Shown for any list that has items, even one page of them (every button then off). */
  protected readonly visible = computed(
    () => this.count() > 0 || this.page() > 0 || this.moreAfter(),
  );
  protected readonly first = computed(() => (this.count() > 0 ? this.page() * this.size() + 1 : 0));
  protected readonly last = computed(() => this.page() * this.size() + this.count());
  /** The last page's index, or `null` when the server did not count the items. */
  protected readonly lastPage = computed((): number | null => {
    const total = this.knownTotal();
    return total === null ? null : Math.max(1, Math.ceil(total / this.size())) - 1;
  });
  private readonly navigable = computed(() => !this.disabled() && !this.loading());
  protected readonly canPrevious = computed(() => this.navigable() && this.page() > 0);
  protected readonly canNext = computed(() => this.navigable() && this.moreAfter());
  protected readonly canLast = computed(() => {
    const last = this.lastPage();
    return this.navigable() && last !== null && this.page() < last;
  });
  protected readonly ownLabel = computed(() => nxsVisibleText(this.label()));
  /** The sizes offered, with the current one included so the select never shows a blank. */
  protected readonly sizes = computed(() => {
    const options = this.pageSizeOptions();
    return options.includes(this.size())
      ? options
      : [...options, this.size()].sort((a, b) => a - b);
  });

  goFirst(): void {
    if (this.canPrevious()) this.moveTo(0);
  }

  previous(): void {
    if (this.canPrevious()) this.moveTo(this.page() - 1);
  }

  next(): void {
    if (this.canNext()) this.moveTo(this.page() + 1);
  }

  goLast(): void {
    const last = this.lastPage();
    if (this.canLast() && last !== null) this.moveTo(last);
  }

  protected onSizeChange(size: number): void {
    if (this.disabled() || !(size > 0) || size === this.size()) return;
    this.size.set(size);
    this.pageSizeChange.emit(size);
    // Page three of 25 is not page three of 100.
    this.moveTo(0);
  }

  /** Remembers the page, then tells the host to load it. */
  private moveTo(index: number): void {
    this.page.set(index);
    this.pageIndexChange.emit(index);
    this.pageChange.emit(index);
  }
}
