import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, merge } from 'rxjs';
import {
  NxsTabBodyDirective,
  NxsTabsComponent,
  type NxsTab,
} from '@nuxeo/satori-platform/components';

import { AnalyticsAiAnomaliesComponent } from './analytics-ai-anomalies/analytics-ai-anomalies.component';
import { AnalyticsPageState } from './analytics-page-state';
import { AnalyticsRangeFilterComponent } from './analytics-range-filter/analytics-range-filter.component';

/**
 * Administration > Analytics: the frame (NXSAT-947). The tabs, the Date range and the page state, which lives in the
 * address. Each tab's body is a slot: Repository content, Search, Workflow and Document distribution are filled by
 * NXSAT-948 to 951, which read the range from `AnalyticsPageState`. The AI audit anomalies tab is the scan this page
 * had before (Q4).
 *
 * Who can open it is the route's `fullAdministratorGuard` and the `app.admin.analytics` rule (Q9); this component
 * adds no check of its own.
 */
@Component({
  selector: 'lib-admin-analytics-page',
  standalone: true,
  imports: [
    TranslatePipe,
    NxsTabsComponent,
    NxsTabBodyDirective,
    AnalyticsRangeFilterComponent,
    AnalyticsAiAnomaliesComponent,
  ],
  providers: [AnalyticsPageState],
  templateUrl: './admin-analytics-page.component.html',
  styleUrl: './admin-analytics-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAnalyticsPageComponent {
  protected readonly state = inject(AnalyticsPageState);
  private readonly translate = inject(TranslateService);

  /** Ticks when the language or its catalogue changes, so the `instant` labels below re-run. */
  private readonly translationTick = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange).pipe(
      map((_, index) => index),
    ),
    { initialValue: -1 },
  );

  protected readonly tabs = computed<readonly NxsTab[]>(() => {
    this.translationTick();
    return this.state.tabs().map((tab) => ({
      id: tab.id,
      label: this.translate.instant(tab.labelKey),
      ...(tab.icon ? { icon: tab.icon } : {}),
    }));
  });

  protected ranged(id: string): boolean {
    return this.state.tabs().some((tab) => tab.id === id && tab.ranged);
  }
}
