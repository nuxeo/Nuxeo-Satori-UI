import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map, merge } from 'rxjs';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import {
  NxsBarChartComponent,
  NxsDonutChartComponent,
  NxsRankedListComponent,
  NxsWidgetCardComponent,
  nxsRankedListItems,
  type NxsWidgetCardState,
} from '@nuxeo/satori-platform/components';

import { AnalyticsDataService } from '../../analytics-data/analytics-data.service';
import {
  type AnalyticsWidget,
  type AnalyticsWidgetState,
  analyticsCardInputs,
  analyticsEmpty,
  analyticsWidget,
} from '../../analytics-data/analytics-widget';
import { AnalyticsPageState } from '../analytics-page-state';
import {
  PAGE_RANGE_LABEL_KEYS,
  RESULT_RANGE_LABEL_KEYS,
  type SearchLabelLookup,
  type SearchWidgetRow,
  filterRows,
  hiddenFilterPatterns,
  hourRows,
  rangeRows,
  searchTypeRows,
  termRows,
} from './search-widgets';

/** What one card is given: its state and, when it is not the card's default, its empty message (a key). */
interface SearchCard {
  readonly state: NxsWidgetCardState;
  readonly emptyMessageKey: string;
  readonly rows: readonly SearchWidgetRow[];
}

const NONE: readonly SearchWidgetRow[] = [];

/**
 * Administration > Analytics > Search (NXSAT-949): six cards, each one of 946's requests for the page's range, drawn
 * the way Web UI counts them.
 *
 * - Searches by type (S1): a donut; searches logged with no page provider are "Other searches" (Q24).
 * - Searches by hour of the day (S2): 24 columns in the browser's time zone.
 * - Most popular search terms (S3) and Number of results (S4): ranked lists.
 * - Pages viewed (S5) and Most used filters (S6): bar lists. Filters get readable names, and the ones a
 *   configuration package lists as hidden (by default the saved search's own fields and the trashed flag) are left
 *   out before the first five are taken (Q25). The list is the manifest's `presets["analytics.search"].hiddenFilters`
 *   (Layer 0, `docs/extension-reference.md`).
 *
 * Reads the range only; nothing is asked while the range is refused (`range()` is `null`).
 */
@Component({
  selector: 'lib-analytics-search-tab',
  standalone: true,
  imports: [
    TranslatePipe,
    NxsWidgetCardComponent,
    NxsDonutChartComponent,
    NxsBarChartComponent,
    NxsRankedListComponent,
  ],
  templateUrl: './analytics-search-tab.component.html',
  styleUrl: './analytics-search-tab.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsSearchTabComponent {
  private readonly data = inject(AnalyticsDataService);
  private readonly page = inject(AnalyticsPageState);
  private readonly appConfig = inject(AppConfigService);
  private readonly translate = inject(TranslateService);

  /** Ticks when the language or its catalogue changes, so the labels below are read again. */
  private readonly translationTick = toSignal(
    merge(this.translate.onLangChange, this.translate.onTranslationChange).pipe(
      map((_, index) => index),
    ),
    { initialValue: -1 },
  );

  private readonly lookup = computed<SearchLabelLookup>(() => {
    this.translationTick();
    return (key) => {
      const text: unknown = this.translate.instant(key);
      return typeof text === 'string' && text !== key ? text : null;
    };
  });

  /** The Layer 0 list, read on every change of the manifest. */
  protected readonly hiddenFilters = computed(() =>
    hiddenFilterPatterns(this.appConfig.manifest().presets),
  );

  protected readonly byType = analyticsWidget(
    this.page.range,
    (r) => this.data.searchesByProvider(r),
    analyticsEmpty.groups,
  );
  protected readonly byHour = analyticsWidget(
    this.page.range,
    (r) => this.data.searchesPerHour(r),
    analyticsEmpty.groups,
  );
  protected readonly terms = analyticsWidget(
    this.page.range,
    (r) => this.data.topSearchTerms(r),
    analyticsEmpty.groups,
  );
  protected readonly results = analyticsWidget(
    this.page.range,
    (r) => this.data.searchesByResultCount(r),
    analyticsEmpty.groups,
  );
  protected readonly pages = analyticsWidget(
    this.page.range,
    (r) => this.data.searchesByPage(r),
    analyticsEmpty.groups,
  );
  protected readonly filters = analyticsWidget(
    this.page.range,
    (r) => this.data.topFilters(r),
    analyticsEmpty.groups,
  );

  protected readonly byTypeCard = this.card(this.byType, (d) =>
    searchTypeRows(d.groups, this.lookup()),
  );
  protected readonly byHourCard = this.card(this.byHour, (d) => hourRows(d.counts));
  protected readonly termsCard = this.card(this.terms, (d) => termRows(d.groups), listRows);
  protected readonly resultsCard = this.card(this.results, (d) =>
    rangeRows(d.groups, RESULT_RANGE_LABEL_KEYS, this.lookup()),
  );
  protected readonly pagesCard = this.card(this.pages, (d) =>
    rangeRows(d.groups, PAGE_RANGE_LABEL_KEYS, this.lookup()),
  );
  // Every filter the server returned may be hidden: then there is nothing to show, and the card says so.
  protected readonly filtersCard = this.card(this.filters, (d) =>
    filterRows(d.groups, this.hiddenFilters(), this.lookup()),
  );

  /**
   * One card's inputs and rows from its widget. `rowsOf` runs only on an answer with numbers; `keep` drops the rows
   * its component would not draw, and a ready answer left with none is shown as empty.
   */
  private card<T>(
    widget: AnalyticsWidget<T>,
    rowsOf: (data: T) => readonly SearchWidgetRow[],
    keep: (rows: readonly SearchWidgetRow[]) => readonly SearchWidgetRow[] = (rows) => rows,
  ): Signal<SearchCard> {
    return computed(() => {
      const state: AnalyticsWidgetState<T> = widget.state();
      const inputs = analyticsCardInputs(state);
      if (state.status !== 'ready') {
        return { state: inputs.state, emptyMessageKey: inputs.emptyMessageKey ?? '', rows: NONE };
      }
      const rows = keep(rowsOf(state.data));
      return rows.length === 0
        ? { state: 'empty', emptyMessageKey: '', rows: NONE }
        : { state: 'ready', emptyMessageKey: '', rows };
    });
  }
}

/** The rows a ranked list draws (its own filter: a label with visible text and a number). */
function listRows(rows: readonly SearchWidgetRow[]): readonly SearchWidgetRow[] {
  return nxsRankedListItems(rows);
}
