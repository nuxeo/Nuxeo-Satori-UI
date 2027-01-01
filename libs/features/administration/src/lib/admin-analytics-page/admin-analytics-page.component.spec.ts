import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AiFeatureFlagService, AiGatewayService } from '@agentic-ui/shared/ai-client';
import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { provideNxsComponents } from '@nuxeo/satori-platform/components';
import { provideNxsSatoriComponents } from '@nuxeo/satori-platform/components-satori';
import { provideSatori } from '@hylandsoftware/satori-ui/providers';

import { AdminAnalyticsPageComponent } from './admin-analytics-page.component';
import { AnalyticsPageState } from './analytics-page-state';

describe('AdminAnalyticsPageComponent', () => {
  let harness: RouterTestingHarness;
  let aiEnabled: WritableSignal<boolean>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 12, 0));
    aiEnabled = signal(true);
    TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, testTranslateModule()],
      providers: [
        provideZonelessChangeDetection(),
        // A tab body asks for its numbers (NXSAT-949's Search): nothing leaves the test.
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'analytics', component: AdminAnalyticsPageComponent }]),
        { provide: AiFeatureFlagService, useValue: { aiEnabled } },
        { provide: AiGatewayService, useValue: { detectAnomalies: vi.fn() } },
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
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
  }

  function query(): Record<string, string> {
    const router = TestBed.inject(Router);
    return { ...router.parseUrl(router.url).queryParams };
  }

  function tabs(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>('[role="tab"]')];
  }

  /** The selected tab's panel: the other bodies are kept, hidden, once shown. */
  function panel(root: HTMLElement): HTMLElement {
    const selected = tabs(root).find((t) => t.getAttribute('aria-selected') === 'true');
    const id = selected?.getAttribute('aria-controls');
    return root.querySelector<HTMLElement>(`#${id}`) as HTMLElement;
  }

  it('shows the five tabs in the guide’s order, labelled as the ticket writes them', async () => {
    const root = await open('/analytics');

    expect(tabs(root).map((t) => t.textContent?.trim())).toEqual([
      'Repository content',
      'Search',
      'Workflow',
      'Document distribution',
      'AI Audit Anomalies',
    ]);
    expect(root.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Analytics');
  });

  it('has no AI tab while AI is off', async () => {
    aiEnabled.set(false);
    const root = await open('/analytics');

    expect(tabs(root)).toHaveLength(4);
    expect(root.querySelector('[data-tab-id="ai-anomalies"]')).toBeNull();
  });

  it('opens the tab the address names, with an empty slot for its widgets', async () => {
    const root = await open('/analytics?tab=workflow&range=7d');

    expect(tabs(root)[2].getAttribute('aria-selected')).toBe('true');
    const slot = panel(root).querySelector<HTMLElement>('[data-analytics-slot]');
    expect(slot?.dataset['analyticsSlot']).toBe('workflow');
    // A placeholder, not made-up numbers: nothing but the note.
    expect(slot?.textContent?.trim()).toBe('Not built yet.');
    expect(slot?.querySelector('nxs-widget-card, svg, table')).toBeNull();
  });

  it('fills the Search slot with the Search tab’s cards (NXSAT-949)', async () => {
    const root = await open('/analytics?tab=search&range=7d');

    const slot = panel(root).querySelector<HTMLElement>('[data-analytics-slot]');
    expect(slot?.dataset['analyticsSlot']).toBe('search');
    expect(slot?.closest('lib-analytics-search-tab')).toBeTruthy();
    expect(slot?.querySelectorAll('nxs-widget-card')).toHaveLength(6);
  });

  it.each([
    ['repository', true],
    ['search', true],
    ['workflow', true],
    ['distribution', false],
    ['ai-anomalies', false],
  ])('on %s the Date range is shown: %s', async (tab, shown) => {
    const root = await open(`/analytics?tab=${tab}`);

    expect(!!panel(root).querySelector('lib-analytics-range-filter')).toBe(shown);
  });

  it('renders the AI scan in the AI tab', async () => {
    const root = await open('/analytics?tab=ai-anomalies');

    expect(panel(root).querySelector('lib-analytics-ai-anomalies')).not.toBeNull();
  });

  it('a click on a tab writes it to the address and keeps the range', async () => {
    const root = await open('/analytics?range=12m');

    tabs(root)[1].click();
    await settle();

    expect(query()).toEqual({ tab: 'search', range: '12m' });
    expect(tabs(root)[1].getAttribute('aria-selected')).toBe('true');
  });

  it('the arrow keys select the next tab at once (automatic activation, components.md:87)', async () => {
    const root = await open('/analytics?tab=search&range=7d');
    tabs(root)[1].focus();

    // Material reads `keyCode`; the event bubbles from the focused tab to its key handler.
    tabs(root)[1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true }),
    );
    await settle();

    expect(query()).toMatchObject({ tab: 'workflow' });
    expect(document.activeElement).toBe(tabs(root)[2]);
  });

  it('follows the address when it changes under the page (Back, a shared link)', async () => {
    const root = await open('/analytics?tab=search');

    await harness.navigateByUrl('/analytics?tab=distribution&range=30d');
    await settle();

    expect(tabs(root)[3].getAttribute('aria-selected')).toBe('true');
  });

  describe('the Date range', () => {
    function filter(root: HTMLElement): HTMLElement {
      return panel(root).querySelector<HTMLElement>('lib-analytics-range-filter') as HTMLElement;
    }

    it('shows the chosen preset and no date fields', async () => {
      const root = await open('/analytics?range=12m');

      expect(filter(root).querySelector('.mat-mdc-select-value')?.textContent?.trim()).toBe(
        'Last 12 months',
      );
      expect(filter(root).querySelectorAll('nxs-date-input')).toHaveLength(0);
      expect(filter(root).querySelector('[data-range-problem]')?.textContent?.trim()).toBe('');
    });

    it('offers the four choices, and a choice goes to the address', async () => {
      const root = await open('/analytics?range=30d');
      filter(root).querySelector<HTMLElement>('.mat-mdc-select-trigger')?.click();
      await settle();

      const options = [...document.querySelectorAll<HTMLElement>('mat-option')];
      expect(options.map((o) => o.textContent?.trim())).toEqual([
        'Last 7 days',
        'Last 30 days',
        'Last 12 months',
        'Custom',
      ]);
      options[0].click();
      await settle();

      expect(query()).toEqual({ tab: 'repository', range: '7d' });
    });

    it('shows From and To with the custom days, To capped at today', async () => {
      const root = await open('/analytics?range=custom&from=2026-03-01&to=2026-03-31');

      const fields = filter(root).querySelectorAll('nxs-date-input');
      expect(fields).toHaveLength(2);
      expect(fields[0].querySelector('mat-label')?.textContent?.trim()).toBe('From');
      expect(fields[1].querySelector('mat-label')?.textContent?.trim()).toBe('To');
      expect(fields[0].querySelector('input')?.value).not.toBe('');
      const state = harness.routeDebugElement!.injector.get(AnalyticsPageState);
      expect(state.range()).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    });

    it('keeps what the user types in From while the address follows it', async () => {
      const root = await open('/analytics?range=custom&from=2026-03-01&to=2026-03-31');
      const input = filter(root).querySelector<HTMLInputElement>(
        '[data-range-day="from"] input',
      ) as HTMLInputElement;
      // Written the way the field writes dates, so the test follows the adapter's locale.
      const typed = (input.placeholder || 'mm/dd/yyyy')
        .replace(/y+/i, '2026')
        .replace(/m+/i, '03')
        .replace(/d+/i, '12');

      // One key at a time: each partial text the field parses is written to the address, which echoes it back.
      for (let i = 1; i <= typed.length; i++) {
        input.value = typed.slice(0, i);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await settle();
      }

      expect(input.value).toBe(typed);
      expect(query()).toMatchObject({ range: 'custom', from: '2026-03-12', to: '2026-03-31' });
    });

    it.each([
      ['from=2026-12-01&to=2027-01-01', "To can't be after today."],
      ['from=2026-06-02&to=2026-06-01', 'From must be on or before To.'],
      ['from=2025-12-30&to=2026-12-31', 'The range can be at most 12 months.'],
      ['from=2026-06-01', 'Enter a From and a To date.'],
    ])('says why %s cannot be used, in a live region', async (days, message) => {
      const root = await open(`/analytics?range=custom&${days}`);

      const problem = filter(root).querySelector('[data-range-problem]');
      expect(problem?.getAttribute('role')).toBe('status');
      expect(problem?.textContent?.trim()).toBe(message);
    });
  });

  /**
   * The strip is rendered by ID, `nxs.primitives.tabs` (AGENTS/00-architecture.md, rule 9): Satori's in the app, a
   * customer's if one re-registers it, and `nxs-tabs` only when nothing is registered. Each test fails if the page
   * goes back to `<nxs-tabs>` written into its template.
   */
  describe('the tab strip, by registered ID', () => {
    const outlet = (root: HTMLElement): HTMLElement =>
      root.querySelector('lib-extension-outlet.analytics-tabs') as HTMLElement;
    const satoriTabs = (root: HTMLElement): HTMLElement[] => [
      ...outlet(root).querySelectorAll<HTMLElement>('a[satNavigationTab]'),
    ];

    function withSatori(): void {
      TestBed.configureTestingModule({
        providers: [provideSatori(), provideNxsComponents(), provideNxsSatoriComponents()],
      });
    }

    it('falls back to nxs-tabs when nothing registers the ID', async () => {
      const root = await open('/analytics');

      expect(outlet(root).children).toHaveLength(0);
      expect(root.querySelector('nxs-tabs.analytics-tabs')).toBeTruthy();
    });

    it('renders Satori in place of Material once provideNxsSatoriComponents() registers it', async () => {
      withSatori();
      const root = await open('/analytics');

      expect(outlet(root).querySelector('nxs-satori-tabs sat-navigation-tabs')).toBeTruthy();
      expect(root.querySelector('nxs-tabs')).toBeNull();
      expect(satoriTabs(root).map((t) => t.textContent?.trim())).toEqual([
        'Repository content',
        'Search',
        'Workflow',
        'Document distribution',
        'AI Audit Anomalies',
      ]);
      expect(root.querySelector('[data-analytics-slot="repository"]')).toBeTruthy();
    });

    it('selects the Satori tab focus moves to, and writes it to the address', async () => {
      withSatori();
      const root = await open('/analytics');

      satoriTabs(root)[1].focus(); // where ArrowRight moves focus
      await settle();

      expect(query()['tab']).toBe('search');
      expect(satoriTabs(root)[1].getAttribute('aria-selected')).toBe('true');
    });

    it('moves the Satori strip when the address changes', async () => {
      withSatori();
      const root = await open('/analytics');

      await harness.navigateByUrl('/analytics?tab=workflow');
      await settle();

      expect(satoriTabs(root)[2].getAttribute('aria-selected')).toBe('true');
      expect(root.querySelector('[data-analytics-tab="workflow"]')).toBeTruthy();
    });
  });
});
