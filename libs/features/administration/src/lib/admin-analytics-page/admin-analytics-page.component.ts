import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, merge } from 'rxjs';
import {
  NXS_PRIMITIVE_IDS,
  NxsTabsComponent,
  type NxsTab,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';

import { AnalyticsAiAnomaliesComponent } from './analytics-ai-anomalies/analytics-ai-anomalies.component';
import { AnalyticsPageState } from './analytics-page-state';
import { AnalyticsRangeFilterComponent } from './analytics-range-filter/analytics-range-filter.component';
import { AnalyticsRepositoryContentComponent } from './analytics-repository-content/analytics-repository-content.component';

/**
 * Administration > Analytics: the frame (NXSAT-947). The tabs, the Date range and the page state, which lives in the
 * address. Each tab's body is a slot: Repository content (NXSAT-948), Search, Workflow and Document distribution are
 * filled by NXSAT-948 to 951, which read the range from `AnalyticsPageState`. The AI audit anomalies tab is the scan this page
 * had before (Q4).
 *
 * The tab strip is the registered `nxs.primitives.tabs` (AGENTS/00-architecture.md, rule 9), with `nxs-tabs` as the
 * fallback when nothing is registered.
 *
 * Who can open it is the route's `fullAdministratorGuard` and the `app.admin.analytics` rule (Q9); this component
 * adds no check of its own.
 */
@Component({
  selector: 'lib-admin-analytics-page',
  standalone: true,
  imports: [
    TranslatePipe,
    ExtensionOutletComponent,
    NxsTabsComponent,
    AnalyticsRangeFilterComponent,
    AnalyticsAiAnomaliesComponent,
    AnalyticsRepositoryContentComponent,
  ],
  providers: [AnalyticsPageState],
  templateUrl: './admin-analytics-page.component.html',
  styleUrl: './admin-analytics-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAnalyticsPageComponent {
  protected readonly state = inject(AnalyticsPageState);

  /** The tabs primitive's ID: the registered implementation renders the strip, `nxs-tabs` when none is. */
  protected readonly tabsId = NXS_PRIMITIVE_IDS.tabs;
  /** The outlet binds no outputs, so the selection comes back through this callback. */
  protected readonly tabSelectHandler = (tab: NxsTab): void => this.state.selectTab(tab.id);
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
