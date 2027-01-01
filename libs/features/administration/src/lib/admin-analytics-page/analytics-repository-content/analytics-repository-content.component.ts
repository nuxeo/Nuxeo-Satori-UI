import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map, merge } from 'rxjs';
import {
  NxsBarChartComponent,
  NxsDonutChartComponent,
  NxsLineChartComponent,
  NxsRankedListComponent,
  NxsWidgetCardComponent,
  type NxsChartDatum,
  type NxsChartSeries,
} from '@nuxeo/satori-platform/components';

import type { AnalyticsGroups, AnalyticsSeries } from '../../analytics-data/analytics-answers';
import { AnalyticsDataService } from '../../analytics-data/analytics-data.service';
import { analyticsInterval, type AnalyticsInterval } from '../../analytics-data/analytics-queries';
import {
  type AnalyticsWidgetState,
  analyticsCardInputs,
  analyticsEmpty,
  analyticsWidget,
} from '../../analytics-data/analytics-widget';
import { AnalyticsPageState } from '../analytics-page-state';
import {
  TOP_CREATORS_SHOWN,
  bucketLabel,
  documentsCardState,
  downloadRows,
  mimeTypeLabel,
} from './analytics-repository-view';

/** What a card is given: its `state`, and the message for its empty state when it is not the card's own. */
interface CardInputs {
  readonly state: 'loading' | 'ready' | 'empty' | 'error';
  readonly emptyMessage: string;
}

const seriesEmpty = (s: AnalyticsSeries) => s.total === 0;

/**
 * Administration > Analytics > Repository content (NXSAT-948): Web UI's Repository analytics, one card per widget,
 * for the page's Date range.
 *
 * - Documents: every document in the repository (R0, not a Web UI number) and, under it, how many were created in
 *   the period (R1, Web UI's Documents number).
 * - Document types (R2) and Files by type (R3, labelled as Web UI labels them): donuts of Web UI's 10 groups, with no
 *   "Other" slice (Q6).
 * - Top downloads (R4): the first 5 documents that still resolve, each opening the document (Q5, Q23).
 * - Top 5 creators (R5).
 * - Documents created (R6) and modified (R7) per day, week or month, by the range's length (Q18a).
 *
 * Each card has its own request, state and Try again; a range change drops the answers still on their way for the
 * old range (`analyticsWidget`). While a custom range is refused the page gives no range, and nothing is asked.
 */
@Component({
  selector: 'lib-analytics-repository-content',
  standalone: true,
  imports: [
    TranslatePipe,
    NxsWidgetCardComponent,
    NxsDonutChartComponent,
    NxsBarChartComponent,
    NxsLineChartComponent,
    NxsRankedListComponent,
  ],
  templateUrl: './analytics-repository-content.component.html',
  styleUrl: './analytics-repository-content.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsRepositoryContentComponent {
  private readonly data = inject(AnalyticsDataService);
  private readonly translate = inject(TranslateService);
  private readonly range = inject(AnalyticsPageState).range;

  /** Ticks when the language or its catalogue changes, so the `instant` labels below re-run. */
  private readonly translationTick = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange).pipe(
      map((_, index) => index),
    ),
    { initialValue: -1 },
  );

  private readonly language = computed(() => {
    this.translationTick();
    return this.translate.getCurrentLang() ?? 'en';
  });

  // R0 does not follow the range: asked once, and again on Try again.
  private readonly total = analyticsWidget(
    signal(true),
    () => this.data.documentTotal(),
    () => false,
  );
  private readonly added = analyticsWidget(
    this.range,
    (r) => this.data.documentCount(r),
    () => false,
  );
  private readonly types = analyticsWidget(
    this.range,
    (r) => this.data.documentTypes(r),
    analyticsEmpty.groups,
  );
  private readonly mimeTypes = analyticsWidget(
    this.range,
    (r) => this.data.mimeTypes(r),
    analyticsEmpty.groups,
  );
  private readonly downloads = analyticsWidget(
    this.range,
    (r) => this.data.topDownloads(r),
    analyticsEmpty.list,
  );
  private readonly creators = analyticsWidget(
    this.range,
    (r) => this.data.topCreators(r),
    analyticsEmpty.groups,
  );
  private readonly created = analyticsWidget(
    this.range,
    (r) => this.data.createdOverTime(r),
    seriesEmpty,
  );
  private readonly modified = analyticsWidget(
    this.range,
    (r) => this.data.modifiedOverTime(r),
    seriesEmpty,
  );

  /** The line charts' bucket size, for their titles: from the range on screen (Q18a). */
  protected readonly interval = computed<AnalyticsInterval>(() => {
    const range = this.range();
    return range ? analyticsInterval(range) : 'day';
  });

  protected readonly documents = computed(() =>
    documentsCardState(this.total.state(), this.added.state()),
  );
  protected readonly documentsCard = computed(() => this.cardInputs(this.documents()));
  protected readonly typesCard = computed(() => this.cardInputs(this.types.state()));
  protected readonly mimeTypesCard = computed(() => this.cardInputs(this.mimeTypes.state()));
  protected readonly downloadsCard = computed(() => this.cardInputs(this.downloads.state()));
  protected readonly creatorsCard = computed(() => this.cardInputs(this.creators.state()));
  protected readonly createdCard = computed(() => this.cardInputs(this.created.state()));
  protected readonly modifiedCard = computed(() => this.cardInputs(this.modified.state()));

  protected readonly typeData = computed(() => groupData(this.types.state(), (key) => key));
  protected readonly mimeTypeData = computed(() => {
    this.translationTick();
    return groupData(this.mimeTypes.state(), (key) =>
      mimeTypeLabel(key, (k) => this.translate.instant(k)),
    );
  });
  protected readonly creatorData = computed(() =>
    groupData(this.creators.state(), (key) => key).slice(0, TOP_CREATORS_SHOWN),
  );
  protected readonly downloadRows = computed(() => {
    const state = this.downloads.state();
    return state.status === 'ready' ? downloadRows(state.data) : [];
  });
  protected readonly createdChart = computed(() =>
    this.lineData(this.created.state(), 'admin.analytics.repository.created.series'),
  );
  protected readonly modifiedChart = computed(() =>
    this.lineData(this.modified.state(), 'admin.analytics.repository.modified.series'),
  );

  protected readonly retryDocuments = (): void => {
    if (this.total.state().status === 'error') this.total.reload();
    if (this.added.state().status === 'error') this.added.reload();
  };
  protected readonly retryTypes = (): void => this.types.reload();
  protected readonly retryMimeTypes = (): void => this.mimeTypes.reload();
  protected readonly retryDownloads = (): void => this.downloads.reload();
  protected readonly retryCreators = (): void => this.creators.reload();
  protected readonly retryCreated = (): void => this.created.reload();
  protected readonly retryModified = (): void => this.modified.reload();

  protected formatNumber(value: number): string {
    return numberFormat(this.language()).format(value);
  }

  private cardInputs(state: AnalyticsWidgetState<unknown>): CardInputs {
    this.translationTick();
    const inputs = analyticsCardInputs(state);
    return {
      state: inputs.state,
      emptyMessage: inputs.emptyMessageKey ? this.translate.instant(inputs.emptyMessageKey) : '',
    };
  }

  private lineData(
    state: AnalyticsWidgetState<AnalyticsSeries>,
    seriesKey: string,
  ): { readonly categories: readonly string[]; readonly series: readonly NxsChartSeries[] } {
    this.translationTick();
    if (state.status !== 'ready') return { categories: [], series: [] };
    const { interval, points } = state.data;
    const language = this.language();
    return {
      categories: points.map((p) => bucketLabel(p.start, interval, language)),
      series: [{ label: this.translate.instant(seriesKey), values: points.map((p) => p.count) }],
    };
  }
}

function groupData(
  state: AnalyticsWidgetState<AnalyticsGroups>,
  label: (key: string) => string,
): readonly NxsChartDatum[] {
  if (state.status !== 'ready') return [];
  return state.data.groups.map((g) => ({ label: label(g.key), value: g.count }));
}

function numberFormat(language: string): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(language || undefined);
  } catch {
    return new Intl.NumberFormat();
  }
}
