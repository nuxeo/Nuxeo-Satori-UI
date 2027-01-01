import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';
import { NxsDateInputComponent } from '@nuxeo/satori-platform/components';

import { AnalyticsPageState } from '../analytics-page-state';
import {
  ANALYTICS_RANGE_CHOICES,
  analyticsDayOf,
  analyticsDayToDate,
  type AnalyticsRangeChoice,
} from '../analytics-range';

const CHOICE_KEYS: Readonly<Record<AnalyticsRangeChoice, string>> = {
  '7d': 'admin.analytics.range.last-7-days',
  '30d': 'admin.analytics.range.last-30-days',
  '12m': 'admin.analytics.range.last-12-months',
  custom: 'admin.analytics.range.custom',
};

/**
 * The Date range select, and From and To when Custom is chosen (design guide `layout.md:96`, the outlined Select of
 * `components.md:46`). It reads and writes the page's `AnalyticsPageState` only, so the range is one for every tab.
 */
@Component({
  selector: 'lib-analytics-range-filter',
  standalone: true,
  imports: [MatFormFieldModule, MatSelectModule, TranslatePipe, NxsDateInputComponent],
  templateUrl: './analytics-range-filter.component.html',
  styleUrl: './analytics-range-filter.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsRangeFilterComponent {
  protected readonly state = inject(AnalyticsPageState);

  protected readonly choices = ANALYTICS_RANGE_CHOICES.map((id) => ({
    id,
    labelKey: CHOICE_KEYS[id],
  }));
  protected readonly custom = computed(() => this.state.choice() === 'custom');
  /**
   * The fields' dates, following the address. The date a field reports is kept as it is: the address echoes it
   * back as a new `Date` of the same day, and handing that to the field would look like a change from outside,
   * which rewrites the input and erases what the user is still typing. So a new date of the same day is no change.
   */
  protected readonly fromDate = linkedSignal<Date | null>(
    () => analyticsDayToDate(this.state.customFrom()),
    { equal: sameDay },
  );
  protected readonly toDate = linkedSignal<Date | null>(
    () => analyticsDayToDate(this.state.customTo()),
    { equal: sameDay },
  );
  /** The calendars offer no day after today: To cannot pass it (Q7d), and From cannot pass To. */
  protected readonly todayDate = computed(() => analyticsDayToDate(this.state.today()));
  protected readonly problemKey = computed(() => {
    const problem = this.state.rangeProblem();
    return problem ? `admin.analytics.range.problem.${problem}` : '';
  });

  protected choose(choice: string): void {
    this.state.selectChoice(choice);
  }

  protected fromChanged(date: Date | null): void {
    this.fromDate.set(date);
    this.state.setCustomFrom(date ? analyticsDayOf(date) : null);
  }

  protected toChanged(date: Date | null): void {
    this.toDate.set(date);
    this.state.setCustomTo(date ? analyticsDayOf(date) : null);
  }
}

function sameDay(a: Date | null, b: Date | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return analyticsDayOf(a) === analyticsDayOf(b);
}
