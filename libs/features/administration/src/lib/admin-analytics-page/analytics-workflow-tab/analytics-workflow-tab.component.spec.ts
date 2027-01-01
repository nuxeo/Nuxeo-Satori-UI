import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of } from 'rxjs';
import { AiFeatureFlagService, AiGatewayService } from '@agentic-ui/shared/ai-client';
import { analyticsFixture, type AnalyticsFixtureScenario } from '@agentic-ui/shared/testing';
import { testTranslateModule } from '@agentic-ui/testing/i18n';

import {
  readActorDurations,
  readActorTasks,
  readGroups,
  readWorkflowDuration,
  readWorkflowModels,
} from '../../analytics-data/analytics-answers';
import {
  AnalyticsDataService,
  type AnalyticsAnswer,
} from '../../analytics-data/analytics-data.service';
import { AdminAnalyticsPageComponent } from '../admin-analytics-page.component';

type Method =
  | 'workflowModels'
  | 'workflowDuration'
  | 'workflowInitiators'
  | 'workflowActions'
  | 'workflowTaskDuration';

const ready = <T>(data: T | null): AnalyticsAnswer<T> =>
  data === null ? { kind: 'error' } : { kind: 'ready', data };

/** Each method's answer from 943's samples, read by 946's readers: what the real service would give. */
function sampleAnswers(scenario: Exclude<AnalyticsFixtureScenario, 'errors'>) {
  const res = (name: Parameters<typeof analyticsFixture>[1]) =>
    analyticsFixture(scenario, name).response;
  return {
    // The empty sample is for a month with no history; the models are the server's either way.
    workflowModels: ready(
      readWorkflowModels(analyticsFixture('typical-12m', 'W1-workflow-models').response),
    ),
    workflowDuration: ready(readWorkflowDuration(res('W2-avg-workflow-length'))),
    workflowInitiators: ready(readGroups(res('W3-initiators'))),
    workflowActions: ready(readActorTasks(res('W4-actions-per-user'))),
    workflowTaskDuration: ready(readActorDurations(res('W5-avg-task-duration'))),
  } satisfies Record<Method, AnalyticsAnswer<unknown>>;
}

describe('AnalyticsWorkflowTabComponent', () => {
  let harness: RouterTestingHarness;
  let answers: Record<Method, AnalyticsAnswer<unknown> | Observable<AnalyticsAnswer<unknown>>>;
  let service: Record<Method, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0));
    answers = sampleAnswers('typical-12m');
    const method = (name: Method) =>
      vi.fn(() => {
        const answer = answers[name];
        return answer instanceof Observable ? answer : of(answer);
      });
    service = {
      workflowModels: method('workflowModels'),
      workflowDuration: method('workflowDuration'),
      workflowInitiators: method('workflowInitiators'),
      workflowActions: method('workflowActions'),
      workflowTaskDuration: method('workflowTaskDuration'),
    };
    TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'analytics', component: AdminAnalyticsPageComponent }]),
        { provide: AiFeatureFlagService, useValue: { aiEnabled: signal(false) } },
        { provide: AiGatewayService, useValue: { detectAnomalies: vi.fn() } },
        { provide: AnalyticsDataService, useValue: service },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  async function open(url: string): Promise<HTMLElement> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await settle();
    return harness.routeNativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      harness.fixture.detectChanges();
      await harness.fixture.whenStable();
    }
  }

  function query(): Record<string, string> {
    const router = TestBed.inject(Router);
    return { ...router.parseUrl(router.url).queryParams };
  }

  const tab = (root: HTMLElement) => root.querySelector<HTMLElement>('lib-analytics-workflow-tab');
  const card = (root: HTMLElement, id: string) =>
    root.querySelector<HTMLElement>(`[data-workflow-widget="${id}"]`) as HTMLElement;
  const text = (el: Element | null | undefined) =>
    el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const summary = (root: HTMLElement, id: string) =>
    text(card(root, id).querySelector('.nxs-widget-card__summary'));
  const barLabel = (root: HTMLElement, id: string) =>
    card(root, id).querySelector('[role="img"]')?.getAttribute('aria-label') ?? '';

  async function openSelect(root: HTMLElement): Promise<HTMLElement[]> {
    root.querySelector<HTMLElement>('[data-workflow-select] .mat-mdc-select-trigger')?.click();
    await settle();
    return [...document.querySelectorAll<HTMLElement>('mat-option')];
  }

  it('fills the Workflow slot, and only that one', async () => {
    const root = await open('/analytics?tab=workflow&range=12m');

    const slot = root.querySelector('[data-analytics-slot="workflow"]');
    expect(slot?.querySelector('lib-analytics-workflow-tab')).toBeTruthy();
    expect(text(slot)).not.toContain('Not built yet.');
    expect(
      [...root.querySelectorAll('[data-workflow-widget]')].map((c) =>
        c.getAttribute('data-workflow-widget'),
      ),
    ).toEqual(['duration', 'initiators', 'actions', 'task-duration']);
    expect([...root.querySelectorAll('[data-workflow-widget] h3')].map((h) => text(h))).toEqual([
      'Average workflow duration',
      'Workflow initiators',
      'Actions per user',
      'Average task duration per user',
    ]);
  });

  it('asks every widget for the page’s range and the first model, as Web UI', async () => {
    await open('/analytics?tab=workflow&range=30d');

    const range = { from: '2026-12-01', to: '2026-12-31' };
    for (const m of [
      'workflowDuration',
      'workflowInitiators',
      'workflowActions',
      'workflowTaskDuration',
    ] as const) {
      expect(service[m]).toHaveBeenCalledTimes(1);
      expect(service[m]).toHaveBeenCalledWith(range, 'ParallelDocumentReview');
    }
    expect(service.workflowModels).toHaveBeenCalledTimes(1);
  });

  it('shows the sample’s numbers: durations in days, hours and minutes, totals with the groups past the tenth', async () => {
    const root = await open('/analytics?tab=workflow&range=12m');

    // W2: 118,859 ms, finished workflows only.
    expect(text(card(root, 'duration').querySelector('[data-workflow-duration]'))).toBe('1 minute');
    expect(summary(root, 'duration')).toBe('Finished workflows only.');
    // W3: 21 starts in the ten groups plus 6 past them.
    expect(summary(root, 'initiators')).toBe('27 workflows started');
    expect(barLabel(root, 'initiators')).toContain('user-01');
    // W4: every user's tasks, task names translated where the catalogue has them.
    expect(summary(root, 'actions')).toMatch(/^\d+ tasks ended$/);
    expect(barLabel(root, 'actions')).toContain('user-01: Choose Participants');
    expect(barLabel(root, 'actions')).toContain('user-01: Consolidate Review');
    // W5: user-01's 1,936,996 ms average is 32 minutes.
    expect(barLabel(root, 'task-duration')).toContain('user-01');
    expect(barLabel(root, 'task-duration')).toContain('32 minutes');
    expect(text(card(root, 'task-duration'))).toContain('32 minutes');
  });

  it('lists the models in the select, translated, or by their name when the catalogue has none', async () => {
    const serial = {
      name: 'SerialDocumentReview',
      title: 'wf.serialDocumentReview.SerialDocumentReview',
    };
    const custom = { name: 'CustomFlow', title: 'wf.customFlow.title' };
    answers.workflowModels = ready([custom, serial]);
    const root = await open('/analytics?tab=workflow');

    expect(text(root.querySelector('[data-workflow-select]'))).toBe('CustomFlow');
    const options = await openSelect(root);
    expect(options.map((o) => text(o))).toEqual(['CustomFlow', 'Serial Document Review']);
  });

  it('lists a model the server sends twice once', async () => {
    const serial = {
      name: 'SerialDocumentReview',
      title: 'wf.serialDocumentReview.SerialDocumentReview',
    };
    answers.workflowModels = ready([serial, { ...serial, title: 'other' }]);
    const root = await open('/analytics?tab=workflow');

    const options = await openSelect(root);
    expect(options.map((o) => text(o))).toEqual(['Serial Document Review']);
  });

  it('a choice goes to the address and every widget asks again for that model', async () => {
    const root = await open('/analytics?tab=workflow&range=7d');
    service.workflowDuration.mockClear();

    const options = await openSelect(root);
    options[1].click();
    await settle();

    expect(query()).toMatchObject({
      tab: 'workflow',
      range: '7d',
      workflow: 'SerialDocumentReview',
    });
    expect(service.workflowDuration).toHaveBeenCalledTimes(1);
    expect(service.workflowDuration).toHaveBeenLastCalledWith(
      { from: '2026-12-24', to: '2026-12-31' },
      'SerialDocumentReview',
    );
    expect(text(root.querySelector('[data-workflow-select]'))).toBe('SerialDocumentReview');
  });

  it('opens on the workflow the address names (a reload or a shared link)', async () => {
    await open('/analytics?tab=workflow&workflow=SerialDocumentReview');

    expect(service.workflowInitiators).toHaveBeenCalledWith(
      expect.anything(),
      'SerialDocumentReview',
    );
    expect(service.workflowInitiators).not.toHaveBeenCalledWith(
      expect.anything(),
      'ParallelDocumentReview',
    );
  });

  it('shows the first model for a name the server does not have, and leaves the address alone', async () => {
    const root = await open('/analytics?tab=workflow&workflow=Gone');

    expect(service.workflowDuration).toHaveBeenCalledWith(
      expect.anything(),
      'ParallelDocumentReview',
    );
    expect(text(root.querySelector('[data-workflow-select]'))).toBe('ParallelDocumentReview');
    expect(query()['workflow']).toBe('Gone');
  });

  it('keeps the workflow when the range changes, and asks once for the new range', async () => {
    await open('/analytics?tab=workflow&range=7d&workflow=SerialDocumentReview');
    service.workflowActions.mockClear();

    await harness.navigateByUrl('/analytics?tab=workflow&range=30d&workflow=SerialDocumentReview');
    await settle();

    expect(service.workflowActions).toHaveBeenCalledTimes(1);
    expect(service.workflowActions).toHaveBeenCalledWith(
      { from: '2026-12-01', to: '2026-12-31' },
      'SerialDocumentReview',
    );
  });

  it('asks nothing again for an address change that moves neither the range nor the model', async () => {
    await open('/analytics?tab=workflow&range=7d');
    service.workflowDuration.mockClear();

    await harness.navigateByUrl('/analytics?tab=workflow&range=7d&other=1');
    await settle();

    expect(service.workflowDuration).not.toHaveBeenCalled();
  });

  it('asks nothing while the page refuses the custom range', async () => {
    const root = await open('/analytics?tab=workflow&range=custom&from=2026-12-20&to=2026-12-10');

    expect(service.workflowDuration).not.toHaveBeenCalled();
    expect(service.workflowTaskDuration).not.toHaveBeenCalled();
    expect(card(root, 'duration').getAttribute('data-state')).toBe('loading');
  });

  it('shows each card’s empty state on the empty sample, with its own text for the duration', async () => {
    answers = sampleAnswers('empty-30d');
    const root = await open('/analytics?tab=workflow');

    for (const id of ['duration', 'initiators', 'actions', 'task-duration']) {
      expect(card(root, id).getAttribute('data-state')).toBe('empty');
    }
    expect(text(card(root, 'duration'))).toContain('No workflow finished in this period');
    expect(text(card(root, 'initiators'))).toContain('No data in this period');
  });

  it('says “You don’t have access to this data” when the server refuses the history', async () => {
    answers.workflowInitiators = { kind: 'forbidden' };
    answers.workflowDuration = { kind: 'forbidden' };
    const root = await open('/analytics?tab=workflow');

    expect(card(root, 'initiators').getAttribute('data-state')).toBe('empty');
    expect(text(card(root, 'initiators'))).toContain("You don't have access to this data");
    expect(text(card(root, 'duration'))).toContain("You don't have access to this data");
    expect(card(root, 'actions').getAttribute('data-state')).toBe('ready');
  });

  it('shows an error with Try again, which asks that widget again', async () => {
    answers.workflowActions = { kind: 'error' };
    const root = await open('/analytics?tab=workflow');
    expect(card(root, 'actions').getAttribute('data-state')).toBe('error');
    service.workflowActions.mockClear();
    service.workflowDuration.mockClear();

    answers.workflowActions = sampleAnswers('typical-12m').workflowActions;
    [...card(root, 'actions').querySelectorAll('button')]
      .find((b) => text(b) === 'Try again')
      ?.click();
    await settle();

    expect(service.workflowActions).toHaveBeenCalledTimes(1);
    expect(service.workflowDuration).not.toHaveBeenCalled();
    expect(card(root, 'actions').getAttribute('data-state')).toBe('ready');
  });

  it('shows the cards loading while the answers are on their way', async () => {
    const pending = new Subject<AnalyticsAnswer<unknown>>();
    answers.workflowTaskDuration = pending;
    const root = await open('/analytics?tab=workflow');

    expect(card(root, 'task-duration').getAttribute('data-state')).toBe('loading');
    pending.next(sampleAnswers('typical-12m').workflowTaskDuration);
    await settle();
    expect(card(root, 'task-duration').getAttribute('data-state')).toBe('ready');
  });

  describe('the models list', () => {
    it('failing, shows one card with Try again in place of the select and the widgets', async () => {
      answers.workflowModels = { kind: 'error' };
      const root = await open('/analytics?tab=workflow');

      expect(root.querySelector('[data-workflow-select]')).toBeNull();
      expect(card(root, 'duration')).toBeNull();
      expect(card(root, 'models').getAttribute('data-state')).toBe('error');
      expect(service.workflowDuration).not.toHaveBeenCalled();

      answers.workflowModels = sampleAnswers('typical-12m').workflowModels;
      [...card(root, 'models').querySelectorAll('button')]
        .find((b) => text(b) === 'Try again')
        ?.click();
      await settle();

      expect(service.workflowModels).toHaveBeenCalledTimes(2);
      expect(root.querySelector('[data-workflow-select]')).toBeTruthy();
      expect(service.workflowDuration).toHaveBeenCalledTimes(1);
    });

    it('empty, says there are no workflows', async () => {
      answers.workflowModels = ready([]);
      const root = await open('/analytics?tab=workflow');

      expect(text(card(root, 'models'))).toContain('There are no workflows on this server.');
      expect(service.workflowInitiators).not.toHaveBeenCalled();
    });

    it('refused, says so', async () => {
      answers.workflowModels = { kind: 'forbidden' };
      const root = await open('/analytics?tab=workflow');

      expect(text(card(root, 'models'))).toContain("You don't have access to this data");
    });
  });

  it.each(['repository', 'search', 'distribution'])(
    'asks nothing on the %s tab: the strip creates every body, but the tab has not been open',
    async (other) => {
      const root = await open(`/analytics?tab=${other}`);

      expect(tab(root)).toBeNull();
      for (const m of Object.values(service)) expect(m).not.toHaveBeenCalled();
    },
  );

  it('asks when the tab is first opened, and keeps its answers while another tab is shown', async () => {
    await open('/analytics?tab=repository&range=7d');

    await harness.navigateByUrl('/analytics?tab=workflow&range=7d');
    await settle();
    expect(service.workflowModels).toHaveBeenCalledTimes(1);
    expect(service.workflowDuration).toHaveBeenCalledTimes(1);

    await harness.navigateByUrl('/analytics?tab=search&range=7d');
    await settle();
    await harness.navigateByUrl('/analytics?tab=workflow&range=7d');
    await settle();
    expect(service.workflowModels).toHaveBeenCalledTimes(1);
    expect(service.workflowDuration).toHaveBeenCalledTimes(1);
  });
});
