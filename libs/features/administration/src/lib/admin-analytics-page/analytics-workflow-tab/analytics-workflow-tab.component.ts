import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map, merge } from 'rxjs';
import {
  NxsBarChartComponent,
  NxsDonutChartComponent,
  NxsWidgetCardComponent,
} from '@nuxeo/satori-platform/components';

import { AnalyticsDataService } from '../../analytics-data/analytics-data.service';
import type { AnalyticsRange } from '../../analytics-data/analytics-queries';
import {
  analyticsCardInputs,
  analyticsEmpty,
  analyticsWidget,
  type AnalyticsWidgetState,
} from '../../analytics-data/analytics-widget';
import { AnalyticsPageState } from '../analytics-page-state';
import {
  UNDER_A_MINUTE_KEY,
  actionsData,
  formatAnalyticsDuration,
  initiatorsData,
  taskDurationData,
  workflowModelLabel,
} from './workflow-widgets';

/** The address's query parameter for the chosen workflow model (`?workflow=SerialDocumentReview`). */
export const ANALYTICS_WORKFLOW_QUERY = 'workflow';

/** The tab this component is the body of (`AnalyticsPageState`'s id). */
const ANALYTICS_WORKFLOW_TAB = 'workflow';

/** What every workflow widget is asked with: the page's range and one model. */
interface WorkflowParams extends AnalyticsRange {
  readonly model: string;
}

const sameParams = (a: WorkflowParams | null, b: WorkflowParams | null): boolean =>
  a === b || (!!a && !!b && a.from === b.from && a.to === b.to && a.model === b.model);

/** A card's inputs: its state, and the empty text when it is not the card's default. */
interface CardView {
  readonly state: 'loading' | 'ready' | 'empty' | 'error';
  readonly emptyMessageKey: string;
}

/**
 * Administration > Analytics > Workflow (NXSAT-950): a Workflow select and four cards, Web UI's Workflow analytics on
 * 946's queries (W1 to W5) for the page's range and the chosen model.
 *
 * - The select lists the server's models; the first is the default, as in Web UI. The chosen one is in the address
 *   (`?workflow=`), written the way the page writes its tab and range (merged, replacing the history entry), so a
 *   reload and a shared link keep it. A name the server does not have shows the first model.
 * - Nothing is fetched before the tab is first opened, while the page's range is `null` (a custom range it refuses),
 *   or before the models are known.
 * - Each card shows loading, empty, no access, or an error with Try again (946's widget states on 945's card).
 */
@Component({
  selector: 'lib-analytics-workflow-tab',
  standalone: true,
  imports: [
    MatFormFieldModule,
    MatSelectModule,
    TranslatePipe,
    NxsWidgetCardComponent,
    NxsDonutChartComponent,
    NxsBarChartComponent,
  ],
  templateUrl: './analytics-workflow-tab.component.html',
  styleUrl: './analytics-workflow-tab.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalyticsWorkflowTabComponent {
  private readonly page = inject(AnalyticsPageState);
  private readonly data = inject(AnalyticsDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);

  /** Ticks when the language or its catalogue changes, so the translated names and numbers below re-run. */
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
  private readonly t = (key: string, params?: Record<string, unknown>): unknown =>
    this.translate.instant(key, params);

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /**
   * Whether the Workflow tab has been open. The tab strip (Material tabs) creates every tab's body when the page
   * opens, shown or not, so without this the Workflow requests would go out on every tab. Once the tab has been
   * open, its answers are kept while another tab is shown, and the range is followed as usual.
   */
  private wasOpen = false;
  private readonly opened = computed(
    () => (this.wasOpen ||= this.page.tabId() === ANALYTICS_WORKFLOW_TAB),
  );

  /** W1: the models, asked once the tab opens; Try again asks again. */
  protected readonly models = analyticsWidget(
    computed(() => (this.opened() ? true : null)),
    () => this.data.workflowModels(),
    analyticsEmpty.list,
  );
  /** The models, each name once: the answer is unchecked JSON, and the select keys its options by name. */
  private readonly modelList = computed(() => {
    const state = this.models.state();
    if (state.status !== 'ready') return [];
    const seen = new Set<string>();
    return state.data.filter((m) => !seen.has(m.name) && !!seen.add(m.name));
  });
  protected readonly modelOptions = computed(() => {
    this.translationTick();
    return this.modelList().map((model) => ({
      name: model.name,
      label: workflowModelLabel(model, this.t),
    }));
  });
  /** The chosen model: the address's, when the server has it, else the first (Web UI's default). */
  protected readonly model = computed(() => {
    const asked = this.query().get(ANALYTICS_WORKFLOW_QUERY);
    const list = this.modelList();
    return list.find((m) => m.name === asked) ?? list[0] ?? null;
  });
  /** The models' own card, shown in place of the select and the widgets while there are none to choose. */
  protected readonly modelsCard = computed<CardView | null>(() =>
    this.models.state().status === 'ready'
      ? null
      : this.card(this.models.state(), 'admin.analytics.workflow.no-models'),
  );

  private readonly params = computed<WorkflowParams | null>(
    () => {
      const range = this.page.range();
      const model = this.opened() ? this.model() : null;
      return range && model ? { from: range.from, to: range.to, model: model.name } : null;
    },
    { equal: sameParams },
  );

  /** W2: the average duration of the finished workflows. */
  protected readonly duration = analyticsWidget(
    this.params,
    (p) => this.data.workflowDuration({ from: p.from, to: p.to }, p.model),
    analyticsEmpty.average,
  );
  /** W3: who started workflows. */
  protected readonly initiators = analyticsWidget(
    this.params,
    (p) => this.data.workflowInitiators({ from: p.from, to: p.to }, p.model),
    analyticsEmpty.groups,
  );
  /** W4: tasks ended per user and task. */
  protected readonly actions = analyticsWidget(
    this.params,
    (p) => this.data.workflowActions({ from: p.from, to: p.to }, p.model),
    (d) => d.actors.every((a) => a.tasks.length === 0),
  );
  /** W5: the average task duration per user. */
  protected readonly taskDuration = analyticsWidget(
    this.params,
    (p) => this.data.workflowTaskDuration({ from: p.from, to: p.to }, p.model),
    (d) => taskDurationData(d.actors).length === 0,
  );

  protected readonly durationCard = computed(() =>
    this.card(this.duration.state(), 'admin.analytics.workflow.duration.empty'),
  );
  protected readonly initiatorsCard = computed(() => this.card(this.initiators.state()));
  protected readonly actionsCard = computed(() => this.card(this.actions.state()));
  protected readonly taskDurationCard = computed(() => this.card(this.taskDuration.state()));

  /** W2's number: the average as days, hours and minutes. */
  protected readonly durationText = computed(() => {
    const state = this.duration.state();
    const ms = state.status === 'ready' ? state.data.averageMs : null;
    return ms === null ? '' : this.formatDuration(ms);
  });

  protected readonly initiatorsData = computed(() => {
    const state = this.initiators.state();
    return state.status === 'ready' ? initiatorsData(state.data) : [];
  });
  protected readonly initiatorsSummary = computed(() => {
    const state = this.initiators.state();
    return state.status === 'ready'
      ? this.countText('admin.analytics.workflow.initiators.summary', state.data.total)
      : '';
  });

  protected readonly actionsData = computed(() => {
    this.translationTick();
    const state = this.actions.state();
    return state.status === 'ready' ? actionsData(state.data.actors, this.t) : [];
  });
  protected readonly actionsSummary = computed(() => {
    const state = this.actions.state();
    return state.status === 'ready'
      ? this.countText('admin.analytics.workflow.actions.summary', state.data.total)
      : '';
  });

  protected readonly taskDurationData = computed(() => {
    const state = this.taskDuration.state();
    return state.status === 'ready' ? taskDurationData(state.data.actors) : [];
  });

  /** The bar list's value text for W5: each user's average as a duration. */
  protected readonly durationFormatter = (ms: number): string => this.formatDuration(ms);

  protected readonly retryModels = (): void => this.models.reload();
  protected readonly retryDuration = (): void => this.duration.reload();
  protected readonly retryInitiators = (): void => this.initiators.reload();
  protected readonly retryActions = (): void => this.actions.reload();
  protected readonly retryTaskDuration = (): void => this.taskDuration.reload();

  /** The select's choice, written to the address like the page's tab and range. */
  protected choose(name: string): void {
    if (!this.modelList().some((m) => m.name === name) || name === this.model()?.name) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [ANALYTICS_WORKFLOW_QUERY]: name },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private card(state: AnalyticsWidgetState<unknown>, emptyKey = ''): CardView {
    const inputs = analyticsCardInputs(state);
    return { state: inputs.state, emptyMessageKey: inputs.emptyMessageKey ?? emptyKey };
  }

  private formatDuration(ms: number): string {
    const language = this.language();
    return formatAnalyticsDuration(ms, language, String(this.t(UNDER_A_MINUTE_KEY)));
  }

  /** "12 workflows started": the count in the app's language, with the one/many form. */
  private countText(key: string, count: number): string {
    const language = this.language();
    return String(
      this.t(`${key}.${count === 1 ? 'one' : 'many'}`, {
        count: new Intl.NumberFormat(language).format(count),
      }),
    );
  }
}
