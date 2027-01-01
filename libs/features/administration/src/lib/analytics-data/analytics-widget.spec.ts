import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { type AnalyticsAnswer, AnalyticsDataService } from './analytics-data.service';
import { type AnalyticsRange, UTC_ANALYTICS_ZONE } from './analytics-queries';
import {
  ANALYTICS_NO_ACCESS_KEY,
  analyticsCardInputs,
  analyticsEmpty,
  analyticsWidget,
  widgetState,
} from './analytics-widget';
import { analyticsFixture } from '@agentic-ui/shared/testing';

/** A fixture response as `TestRequest.flush` takes it: it is JSON, and the code under test checks it. */
const json = (value: unknown) => value as string | number | boolean | object | null;

const TWELVE_MONTHS: AnalyticsRange = { from: '2025-12-30', to: '2026-12-30' };
const THIRTY_DAYS: AnalyticsRange = { from: '2026-12-01', to: '2026-12-30' };

describe('analyticsWidget', () => {
  let injector: Injector;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    injector = TestBed.inject(Injector);
  });

  const make = <P, T>(...args: Parameters<typeof analyticsWidget<P, T>>) =>
    runInInjectionContext(injector, () => analyticsWidget(...args));

  it('drops the answer to an older range: a slow first answer never replaces the newer one (D5)', () => {
    const answers = new Map<string, Subject<AnalyticsAnswer<number>>>();
    const range = signal<AnalyticsRange | null>(TWELVE_MONTHS);
    const widget = make(
      range,
      (r) => {
        const s = new Subject<AnalyticsAnswer<number>>();
        answers.set(r.from, s);
        return s;
      },
      analyticsEmpty.count,
    );
    TestBed.tick();
    expect(widget.state()).toEqual({ status: 'loading' });

    range.set(THIRTY_DAYS);
    TestBed.tick();
    answers.get(THIRTY_DAYS.from)?.next({ kind: 'ready', data: 30 });
    expect(widget.state()).toEqual({ status: 'ready', data: 30 });

    // The 12-month answer arrives late: it must change nothing.
    answers.get(TWELVE_MONTHS.from)?.next({ kind: 'ready', data: 365 });
    expect(widget.state()).toEqual({ status: 'ready', data: 30 });
    expect(answers.get(TWELVE_MONTHS.from)?.observed).toBe(false);
  });

  it('cancels the older HTTP request when the range changes, through the real service', async () => {
    const http = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(AnalyticsDataService);
    service.zone = UTC_ANALYTICS_ZONE;
    const range = signal<AnalyticsRange | null>(TWELVE_MONTHS);
    const widget = make(range, (r) => service.documentCount(r), analyticsEmpty.count);
    TestBed.tick();
    const first = http.expectOne('/nuxeo/site/es/_all/_search');

    range.set(THIRTY_DAYS);
    TestBed.tick();
    expect(first.cancelled).toBe(true);
    const second = http.expectOne('/nuxeo/site/es/_all/_search');
    expect(second.request.body.query.bool.must[0].range['dc:created'].gte).toMatch(/^2026-12-01/);
    second.flush(json(analyticsFixture('typical-12m', 'R1-total').response));
    expect(widget.state()).toEqual({ status: 'ready', data: 1158 });
    http.verify();
  });

  it('shows loading again while a new range is asked, and sends nothing for null parameters', () => {
    const asked: AnalyticsRange[] = [];
    const answer = new Subject<AnalyticsAnswer<number>>();
    const range = signal<AnalyticsRange | null>(null);
    const widget = make(
      range,
      (r) => {
        asked.push(r);
        return answer;
      },
      analyticsEmpty.count,
    );
    TestBed.tick();
    expect(asked).toEqual([]);
    expect(widget.state()).toEqual({ status: 'loading' });

    range.set(THIRTY_DAYS);
    TestBed.tick();
    answer.next({ kind: 'ready', data: 0 });
    expect(widget.state()).toEqual({ status: 'empty', data: 0 });

    range.set(TWELVE_MONTHS);
    TestBed.tick();
    expect(widget.state()).toEqual({ status: 'loading' });
  });

  it('reload asks again with the current parameters (Try again)', () => {
    let calls = 0;
    const range = signal<AnalyticsRange | null>(THIRTY_DAYS);
    const results = [
      new Subject<AnalyticsAnswer<number>>(),
      new Subject<AnalyticsAnswer<number>>(),
    ];
    const widget = make(range, () => results[calls++], analyticsEmpty.count);
    TestBed.tick();
    results[0].next({ kind: 'error' });
    expect(widget.state()).toEqual({ status: 'error' });

    widget.reload();
    expect(calls).toBe(2);
    expect(widget.state()).toEqual({ status: 'loading' });
    results[1].next({ kind: 'ready', data: 4 });
    expect(widget.state()).toEqual({ status: 'ready', data: 4 });
  });

  it('a refusal becomes the forbidden state', () => {
    const range = signal<AnalyticsRange | null>(THIRTY_DAYS);
    const answer = new Subject<AnalyticsAnswer<number>>();
    const widget = make(range, () => answer, analyticsEmpty.count);
    TestBed.tick();
    answer.next({ kind: 'forbidden' });
    expect(widget.state()).toEqual({ status: 'forbidden' });
  });
});

describe('widgetState and analyticsEmpty', () => {
  it('maps answers, using the widget emptiness rule', () => {
    expect(widgetState({ kind: 'ready', data: { total: 0 } }, analyticsEmpty.groups)).toEqual({
      status: 'empty',
      data: { total: 0 },
    });
    expect(widgetState({ kind: 'ready', data: { total: 3 } }, analyticsEmpty.groups).status).toBe(
      'ready',
    );
    expect(widgetState({ kind: 'ready', data: [] }, analyticsEmpty.list).status).toBe('empty');
    expect(
      widgetState({ kind: 'ready', data: { averageMs: null } }, analyticsEmpty.average).status,
    ).toBe('empty');
    expect(
      widgetState({ kind: 'ready', data: { averageMs: 0 } }, analyticsEmpty.average).status,
    ).toBe('ready');
    expect(widgetState({ kind: 'ready', data: { actors: [] } }, analyticsEmpty.actors).status).toBe(
      'empty',
    );
    expect(
      widgetState({ kind: 'ready', data: { actors: [1] } }, analyticsEmpty.actors).status,
    ).toBe('ready');
    expect(widgetState({ kind: 'forbidden' }, analyticsEmpty.count)).toEqual({
      status: 'forbidden',
    });
    expect(widgetState({ kind: 'error' }, analyticsEmpty.count)).toEqual({ status: 'error' });
  });
});

describe('analyticsCardInputs', () => {
  it('shows a refusal as the empty state with the no-access message, not as an error with Try again (D6)', () => {
    expect(analyticsCardInputs({ status: 'forbidden' })).toEqual({
      state: 'empty',
      emptyMessageKey: ANALYTICS_NO_ACCESS_KEY,
    });
  });

  it('passes the other states through with the card default messages', () => {
    expect(analyticsCardInputs({ status: 'loading' })).toEqual({ state: 'loading' });
    expect(analyticsCardInputs({ status: 'ready', data: 1 })).toEqual({ state: 'ready' });
    expect(analyticsCardInputs({ status: 'empty', data: 0 })).toEqual({ state: 'empty' });
    expect(analyticsCardInputs({ status: 'error' })).toEqual({ state: 'error' });
  });

  it('the no-access key exists in the English catalogue with the ticket text', async () => {
    const { readFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
    const en = JSON.parse(
      readFileSync(join(root, 'apps/nuxeo-ui/public/i18n/en.json'), 'utf8'),
    ) as { admin: { analytics: Record<string, unknown> } };
    expect(en.admin.analytics['no-access']).toBe("You don't have access to this data");
  });
});
