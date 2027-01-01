import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { TranslatePipe } from '@ngx-translate/core';

import { NxsDateInputComponent } from '../date-input/date-input.component';
import {
  type NxsColumnFilterDefinition,
  type NxsColumnFilterOption,
  type NxsColumnFilterValue,
  type NxsDateRangeFilterValue,
} from './column-filter.model';

/** A date as the ISO calendar day of its local midnight, which is what a filter keeps. */
function isoDay(date: Date | null): string | null {
  if (!date) return null;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dayFromIso(iso: string | null): Date | null {
  const match = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/**
 * The box a column's filter icon opens: a title, the filter's control, and Clear and Apply.
 *
 * Presentational, and endpoint-free. It is handed the filter's definition, its applied value and
 * the options a checkbox list offers, and says what the user chose. Nothing here knows how a host
 * fetches or filters its rows. Changes are held until Apply, so Escape and a click outside discard
 * them; Clear asks the host to drop the filter.
 *
 * The host places it (the table opens it in an overlay under the icon). It takes focus on its
 * first control, keeps Tab inside itself, and the host hands focus back to the icon when it closes.
 */
@Component({
  selector: 'nxs-column-filter',
  standalone: true,
  templateUrl: './column-filter.component.html',
  styleUrl: './column-filter.component.scss',
  imports: [
    CdkTrapFocus,
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    NxsDateInputComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-column-filter',
    '(keydown.escape)': 'onEscape($event)',
  },
})
export class NxsColumnFilterComponent implements AfterViewInit {
  /** What the box edits: its kind, title and label. */
  readonly definition = input.required<NxsColumnFilterDefinition>();
  /** The filter as it is applied now, or `null`. The box starts from it. */
  readonly value = input<NxsColumnFilterValue | null>(null);
  /** The choices of a checkbox list, in the order they show. */
  readonly options = input<readonly NxsColumnFilterOption[]>([]);
  /** The options are still being fetched. */
  readonly loading = input(false);
  /** The options could not be fetched. */
  readonly failed = input(false);

  /** Apply: the new value, or `null` when nothing is left to filter by. */
  readonly apply = output<NxsColumnFilterValue | null>();
  /** Clear: the host drops this filter. */
  readonly clear = output<void>();
  /** Escape, the close button or a click outside: nothing changes. */
  readonly dismiss = output<void>();

  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  protected readonly titleId = `nxs-column-filter-${Math.random().toString(36).slice(2, 9)}`;

  protected readonly text = linkedSignal(() => {
    const value = this.value();
    return typeof value === 'string' ? value : '';
  });
  protected readonly picked = linkedSignal<readonly string[]>(() => {
    const value = this.value();
    return Array.isArray(value) ? (value as readonly string[]) : [];
  });
  /** Whether each date field holds text that is not a date (or one it refuses). */
  protected readonly fromInvalid = signal(false);
  protected readonly toInvalid = signal(false);
  protected readonly from = linkedSignal<Date | null>(() => {
    const value = this.value();
    return dayFromIso(this.isRange(value) ? value.from : null);
  });
  protected readonly to = linkedSignal<Date | null>(() => {
    const value = this.value();
    return dayFromIso(this.isRange(value) ? value.to : null);
  });
  protected readonly search = signal('');

  protected readonly shownOptions = computed(() => {
    const term = this.search().trim().toLowerCase();
    const all = this.options();
    return term ? all.filter((option) => option.label.toLowerCase().includes(term)) : all;
  });

  ngAfterViewInit(): void {
    const root = this.panel().nativeElement;
    const first = root.querySelector<HTMLElement>('input:not([disabled]), button.mdc-checkbox');
    (first ?? root).focus();
  }

  protected isPicked(value: string): boolean {
    return this.picked().includes(value);
  }

  protected toggle(value: string): void {
    const current = this.picked();
    this.picked.set(
      current.includes(value) ? current.filter((v) => v !== value) : [...current, value],
    );
  }

  protected commit(): void {
    const kind = this.definition().kind;
    if (kind === 'text') {
      const text = this.text().trim();
      this.apply.emit(text === '' ? null : text);
    } else if (kind === 'options') {
      const picked = this.picked();
      this.apply.emit(picked.length === 0 ? null : picked);
    } else {
      // Text that is not a date reads as no date, so Apply would drop that bound, or the whole
      // filter. Keep the box open, with the field showing its error, until both are right.
      if (this.fromInvalid() || this.toInvalid()) return;
      const from = isoDay(this.from());
      let to = isoDay(this.to());
      // A range that ends before it starts is read as a single day, as the design does.
      if (from && to && to < from) to = from;
      this.apply.emit(from || to ? ({ from, to } satisfies NxsDateRangeFilterValue) : null);
    }
  }

  protected onEnter(event: Event): void {
    // Enter confirms an input-method candidate (Japanese, Chinese, Korean) while one is being
    // composed; the filter is applied by the Enter that follows, not by that one.
    if (event instanceof KeyboardEvent && event.isComposing) return;
    event.preventDefault();
    this.commit();
  }

  protected onEscape(event: Event): void {
    // A calendar open inside the box closes on its own Escape first, and Escape cancels an
    // input-method candidate before it closes anything.
    if (event.defaultPrevented || (event instanceof KeyboardEvent && event.isComposing)) return;
    event.preventDefault();
    event.stopPropagation();
    this.dismiss.emit();
  }

  private isRange(value: NxsColumnFilterValue | null): value is NxsDateRangeFilterValue {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
}
