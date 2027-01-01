import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type Params } from '@angular/router';
import { AiFeatureFlagService } from '@agentic-ui/shared/ai-client';

import {
  DEFAULT_ANALYTICS_RANGE_CHOICE,
  analyticsToday,
  customRangeProblem,
  isAnalyticsRangeChoice,
  parseAnalyticsDay,
  presetAnalyticsRange,
  type AnalyticsDay,
  type AnalyticsRange,
  type AnalyticsRangeChoice,
  type AnalyticsRangeProblem,
} from './analytics-range';

/** The Analytics tabs, by the id the address carries (`?tab=`). */
export type AnalyticsTabId = 'repository' | 'search' | 'workflow' | 'distribution' | 'ai-anomalies';

export interface AnalyticsTabDefinition {
  readonly id: AnalyticsTabId;
  /** Catalogue key of the tab's label. */
  readonly labelKey: string;
  /** Whether the tab's numbers follow the Date range, so the page shows the select on it. */
  readonly ranged: boolean;
  /** A Satori icon before the label. Decorative. */
  readonly icon?: string;
}

/**
 * The tabs in the order the design guide lists them (`layout.md:96`), then the AI audit anomalies tab the user kept
 * (Q4). Document distribution has no dates in Web UI, and the AI scan keeps its own window (Q4), so neither shows the
 * Date range; the range stays in the address while they are open.
 */
export const ANALYTICS_TABS: readonly AnalyticsTabDefinition[] = [
  { id: 'repository', labelKey: 'admin.analytics.tab.repository-content', ranged: true },
  { id: 'search', labelKey: 'admin.analytics.tab.search', ranged: true },
  { id: 'workflow', labelKey: 'admin.analytics.tab.workflow', ranged: true },
  { id: 'distribution', labelKey: 'admin.analytics.tab.document-distribution', ranged: false },
  {
    id: 'ai-anomalies',
    labelKey: 'admin.admin-analytics-page.ai-audit-anomalies',
    ranged: false,
    icon: 'ai',
  },
];

/** The address's query parameters, one per piece of page state. */
export const ANALYTICS_QUERY = { tab: 'tab', range: 'range', from: 'from', to: 'to' } as const;

/**
 * The Analytics page's state: the selected tab and the date range. Provided by the page, so everything rendered inside
 * it (the tab bodies of NXSAT-948 to 951, and the data service of NXSAT-946 they call) reads one instance with
 * `inject(AnalyticsPageState)`.
 *
 * The address is the only source of truth (Q8): every signal here is derived from the query parameters, and every
 * change is a navigation. So a reload, a shared link and Back all restore the same tab and range. Changes replace the
 * history entry rather than add one, so Back leaves Analytics instead of stepping through tabs.
 *
 * Read `range()` to fetch: it is `null` while Custom is chosen and its From / To cannot be used (missing, reversed,
 * past today, or more than 12 months), so nothing is fetched for a range the page shows as wrong.
 */
@Injectable()
export class AnalyticsPageState {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly ai = inject(AiFeatureFlagService);

  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /**
   * Bumped by the range setters, so they re-read the clock even before the address changes, and at each local
   * midnight, so a page left open overnight moves on to the new day by itself.
   */
  private readonly clockTick = signal(0);

  /**
   * Today in the browser's time zone. Read when the page opens, at each local midnight (a page left open, whose
   * calendars would otherwise stop at yesterday), on every change of the address (a link followed after midnight)
   * and on every change of range.
   */
  readonly today = computed(() => {
    this.params();
    this.clockTick();
    return analyticsToday();
  });

  constructor() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const untilMidnight = (): void => {
      const now = new Date();
      // The next local midnight, built from the calendar so a clock change does not shift it; a few
      // milliseconds past it, so the clock is read on the new day.
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(
        () => {
          this.clockTick.update((tick) => tick + 1);
          untilMidnight();
        },
        next.getTime() - now.getTime() + 50,
      );
    };
    untilMidnight();
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }

  /** The tabs this user has: the AI tab only while AI is enabled. */
  readonly tabs = computed(() =>
    ANALYTICS_TABS.filter((tab) => tab.id !== 'ai-anomalies' || this.ai.aiEnabled()),
  );

  /** The selected tab; the first one when the address names none, or one this user does not have. */
  readonly tab = computed<AnalyticsTabDefinition>(() => {
    const id = this.params().get(ANALYTICS_QUERY.tab);
    const tabs = this.tabs();
    return tabs.find((tab) => tab.id === id) ?? tabs[0];
  });
  readonly tabId = computed(() => this.tab().id);
  readonly tabIndex = computed(() => Math.max(0, this.tabs().indexOf(this.tab())));

  /** What the Date range select shows; Last 30 days when the address names none it knows. */
  readonly choice = computed<AnalyticsRangeChoice>(() => {
    const value = this.params().get(ANALYTICS_QUERY.range);
    return isAnalyticsRangeChoice(value) ? value : DEFAULT_ANALYTICS_RANGE_CHOICE;
  });

  /** The custom From and To in the address, when they are real days; `null` otherwise. */
  readonly customFrom = computed(() => this.day(ANALYTICS_QUERY.from));
  readonly customTo = computed(() => this.day(ANALYTICS_QUERY.to));

  /** Why the custom range cannot be used; always `null` for a preset. */
  readonly rangeProblem = computed<AnalyticsRangeProblem | null>(() =>
    this.choice() === 'custom'
      ? customRangeProblem(this.customFrom(), this.customTo(), this.today())
      : null,
  );

  /** The range every tab shows, or `null` while the custom range cannot be used. */
  readonly range = computed<AnalyticsRange | null>(() => {
    const choice = this.choice();
    if (choice !== 'custom') return presetAnalyticsRange(choice, this.today());
    if (this.rangeProblem()) return null;
    return { from: this.customFrom() as AnalyticsDay, to: this.customTo() as AnalyticsDay };
  });

  /** The range currently on screen, whether usable or not, for pre-filling Custom. */
  private readonly shownRange = computed<{ from: AnalyticsDay | null; to: AnalyticsDay | null }>(
    () => {
      const choice = this.choice();
      return choice === 'custom'
        ? { from: this.customFrom(), to: this.customTo() }
        : presetAnalyticsRange(choice, this.today());
    },
  );

  selectTab(id: string): void {
    const tab = this.tabs().find((candidate) => candidate.id === id);
    if (!tab || tab.id === this.tabId()) return;
    this.write({ tab: tab.id });
  }

  /** A preset, or Custom, which starts from the range on screen so it is usable at once. */
  selectChoice(choice: string): void {
    if (!isAnalyticsRangeChoice(choice)) return;
    this.clockTick.update((tick) => tick + 1);
    if (choice === 'custom') {
      const shown = this.shownRange();
      this.write({ range: 'custom', from: shown.from, to: shown.to });
      return;
    }
    this.write({ range: choice, from: null, to: null });
  }

  /** The custom From, or `null` to clear it. Only meaningful while Custom is chosen. */
  setCustomFrom(day: AnalyticsDay | null): void {
    this.setCustom({ from: parseAnalyticsDay(day) ? day : null, to: this.customTo() });
  }

  /** The custom To, or `null` to clear it. Only meaningful while Custom is chosen. */
  setCustomTo(day: AnalyticsDay | null): void {
    this.setCustom({ from: this.customFrom(), to: parseAnalyticsDay(day) ? day : null });
  }

  private setCustom(days: { from: AnalyticsDay | null; to: AnalyticsDay | null }): void {
    this.clockTick.update((tick) => tick + 1);
    if (
      this.choice() === 'custom' &&
      days.from === this.customFrom() &&
      days.to === this.customTo()
    ) {
      return;
    }
    this.write({ range: 'custom', ...days });
  }

  private day(name: string): AnalyticsDay | null {
    const value = this.params().get(name);
    return parseAnalyticsDay(value) ? value : null;
  }

  /**
   * Writes the whole state, so a link copied at any moment names its tab and range in full. Parameters this page
   * does not own are kept.
   */
  private write(change: {
    tab?: AnalyticsTabId;
    range?: AnalyticsRangeChoice;
    from?: AnalyticsDay | null;
    to?: AnalyticsDay | null;
  }): void {
    const range = change.range ?? this.choice();
    const custom = range === 'custom';
    const queryParams: Params = {
      [ANALYTICS_QUERY.tab]: change.tab ?? this.tabId(),
      [ANALYTICS_QUERY.range]: range,
      [ANALYTICS_QUERY.from]: custom ? ('from' in change ? change.from : this.customFrom()) : null,
      [ANALYTICS_QUERY.to]: custom ? ('to' in change ? change.to : this.customTo()) : null,
    };
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
