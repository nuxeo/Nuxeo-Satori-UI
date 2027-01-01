import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Component,
  provideZonelessChangeDetection,
  signal,
  type WritableSignal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AiFeatureFlagService } from '@agentic-ui/shared/ai-client';

import { AnalyticsPageState } from './analytics-page-state';

/** A page that provides the state, as the Analytics page does. */
@Component({
  selector: 'lib-state-host',
  standalone: true,
  template: '',
  providers: [AnalyticsPageState],
})
class StateHostComponent {}

describe('AnalyticsPageState', () => {
  let harness: RouterTestingHarness;
  let aiEnabled: WritableSignal<boolean>;

  beforeEach(() => {
    // Noon local time on 31 December 2026, so today is the same day in every zone the suite runs in.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0));
    aiEnabled = signal(true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'analytics', component: StateHostComponent }]),
        { provide: AiFeatureFlagService, useValue: { aiEnabled } },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  async function open(url: string): Promise<AnalyticsPageState> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return harness.routeDebugElement!.injector.get(AnalyticsPageState);
  }

  function query(): Record<string, string> {
    const tree = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    return { ...tree.queryParams };
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
  }

  it('opens on Repository content and Last 30 days when the address names nothing', async () => {
    const state = await open('/analytics');

    expect(state.tabId()).toBe('repository');
    expect(state.choice()).toBe('30d');
    expect(state.range()).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('restores tab and preset from the address, as a reload or a shared link does (Q8)', async () => {
    const state = await open('/analytics?tab=workflow&range=12m');

    expect(state.tabId()).toBe('workflow');
    expect(state.tabIndex()).toBe(2);
    expect(state.range()).toEqual({ from: '2025-12-31', to: '2026-12-31' });
  });

  it('restores a custom range from the address', async () => {
    const state = await open('/analytics?tab=search&range=custom&from=2026-03-01&to=2026-03-31');

    expect(state.choice()).toBe('custom');
    expect(state.range()).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(state.rangeProblem()).toBeNull();
  });

  it('falls back to the defaults on values it does not know', async () => {
    const state = await open('/analytics?tab=nope&range=3m');

    expect(state.tabId()).toBe('repository');
    expect(state.choice()).toBe('30d');
  });

  it('does not open the AI tab from the address while AI is off', async () => {
    aiEnabled.set(false);
    const state = await open('/analytics?tab=ai-anomalies');

    expect(state.tabs().map((t) => t.id)).toEqual([
      'repository',
      'search',
      'workflow',
      'distribution',
    ]);
    expect(state.tabId()).toBe('repository');
  });

  it('lists the five tabs in the guide’s order with AI on', async () => {
    const state = await open('/analytics');

    expect(state.tabs().map((t) => t.id)).toEqual([
      'repository',
      'search',
      'workflow',
      'distribution',
      'ai-anomalies',
    ]);
  });

  it('writes a tab change to the address, with the range in full, replacing the history entry', async () => {
    const state = await open('/analytics?range=7d');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    state.selectTab('search');
    await settle();

    expect(query()).toEqual({ tab: 'search', range: '7d' });
    expect(navigate.mock.calls[0][1]).toMatchObject({ replaceUrl: true });
    expect(state.tabId()).toBe('search');
    // One range for every tab (Q7a).
    expect(state.range()).toEqual({ from: '2026-12-24', to: '2026-12-31' });
  });

  it('ignores a tab it does not have', async () => {
    const state = await open('/analytics?tab=search&range=7d');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    state.selectTab('nope');

    expect(navigate).not.toHaveBeenCalled();
  });

  it('switches to a preset and drops the custom days', async () => {
    const state = await open('/analytics?tab=search&range=custom&from=2026-03-01&to=2026-03-31');

    state.selectChoice('12m');
    await settle();

    expect(query()).toEqual({ tab: 'search', range: '12m' });
  });

  it('starts Custom from the range on screen, so it is usable at once', async () => {
    const state = await open('/analytics?range=7d');

    state.selectChoice('custom');
    await settle();

    expect(query()).toEqual({
      tab: 'repository',
      range: 'custom',
      from: '2026-12-24',
      to: '2026-12-31',
    });
    expect(state.range()).toEqual({ from: '2026-12-24', to: '2026-12-31' });
  });

  it('keeps other query parameters it does not own', async () => {
    const state = await open('/analytics?keep=1');

    state.selectTab('workflow');
    await settle();

    expect(query()).toMatchObject({ keep: '1', tab: 'workflow' });
  });

  describe('custom days', () => {
    it('writes From and To, and the range follows', async () => {
      const state = await open('/analytics?range=custom&from=2026-03-01&to=2026-03-31');

      state.setCustomTo('2026-04-15');
      await settle();
      state.setCustomFrom('2026-04-01');
      await settle();

      expect(query()).toMatchObject({ from: '2026-04-01', to: '2026-04-15' });
      expect(state.range()).toEqual({ from: '2026-04-01', to: '2026-04-15' });
    });

    it.each([
      ['a To after today', 'from=2026-12-01&to=2027-01-01', 'future'],
      ['From after To', 'from=2026-06-02&to=2026-06-01', 'order'],
      ['more than 12 months', 'from=2025-12-30&to=2026-12-31', 'too-long'],
      ['a missing To', 'from=2026-06-01', 'missing'],
      ['an unreal day', 'from=2026-02-30&to=2026-03-01', 'missing'],
    ])('has no range for %s, and says why', async (_name, days, problem) => {
      const state = await open(`/analytics?range=custom&${days}`);

      expect(state.rangeProblem()).toBe(problem);
      expect(state.range()).toBeNull();
    });

    it('clears a day with null', async () => {
      const state = await open('/analytics?range=custom&from=2026-03-01&to=2026-03-31');

      state.setCustomFrom(null);
      await settle();

      expect(query()).toEqual({ tab: 'repository', range: 'custom', to: '2026-03-31' });
      expect(state.rangeProblem()).toBe('missing');
    });

    it('does not navigate when nothing changes', async () => {
      const state = await open('/analytics?range=custom&from=2026-03-01&to=2026-03-31');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

      state.setCustomFrom('2026-03-01');

      expect(navigate).not.toHaveBeenCalled();
    });
  });

  it('moves the presets to the new today on the next choice after midnight', async () => {
    const state = await open('/analytics?range=7d');
    vi.setSystemTime(new Date(2027, 0, 1, 0, 30));

    state.selectChoice('30d');
    await settle();

    expect(state.today()).toBe('2027-01-01');
    expect(state.range()).toEqual({ from: '2026-12-02', to: '2027-01-01' });
  });

  it('moves to the new day at midnight on a page left open, with no change of address or range', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 30));
    const state = await open('/analytics?range=custom&from=2026-12-01&to=2026-12-31');
    const url = TestBed.inject(Router).url;
    expect(state.today()).toBe('2026-12-31');

    vi.advanceTimersByTime(60_000);

    expect(state.today()).toBe('2027-01-01');
    expect(TestBed.inject(Router).url).toBe(url);
    // And again the next night: the timer schedules itself on.
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(state.today()).toBe('2027-01-02');
  });

  it('stops its midnight timer when the page goes away', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    await open('/analytics');
    expect(vi.getTimerCount()).toBe(1);

    harness.fixture.destroy();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads today again when the address changes after midnight', async () => {
    const state = await open('/analytics?range=7d');
    expect(state.today()).toBe('2026-12-31'); // read once, as the page on screen has
    vi.setSystemTime(new Date(2027, 0, 1, 0, 30));

    await harness.navigateByUrl('/analytics?range=custom&from=2026-12-01&to=2027-01-01');

    expect(state.today()).toBe('2027-01-01');
    expect(state.rangeProblem()).toBeNull();
    expect(state.range()).toEqual({ from: '2026-12-01', to: '2027-01-01' });
  });
});
