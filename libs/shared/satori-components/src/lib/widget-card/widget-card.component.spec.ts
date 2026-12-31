import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import type { NxsHeadingLevel } from '../heading-level';
import { NxsWidgetCardComponent, type NxsWidgetCardState } from './widget-card.component';

@Component({
  standalone: true,
  imports: [NxsWidgetCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <ng-template #chart><span class="from-template">Chart</span></ng-template>
    <ng-template #menu><button type="button" class="more">More</button></ng-template>
    <nxs-widget-card
      [heading]="heading()"
      [headingLevel]="level()"
      [summary]="summary()"
      [state]="state()"
      [emptyMessage]="emptyMessage()"
      [errorMessage]="errorMessage()"
      [retryHandler]="handler()"
      [content]="useTemplate() ? chart : null"
      [headerAction]="useMenu() ? menu : null"
      (retry)="retries = retries + 1"
    >
      @if (projected()) {
        <span class="projected">Projected</span>
      }
    </nxs-widget-card>
  `,
})
class HostComponent {
  readonly heading = signal('Top downloads');
  readonly level = signal<NxsHeadingLevel>(3);
  readonly summary = signal('5 documents');
  readonly state = signal<NxsWidgetCardState>('ready');
  readonly emptyMessage = signal('');
  readonly errorMessage = signal('');
  readonly handler = signal<(() => void) | null>(null);
  readonly useTemplate = signal(false);
  readonly useMenu = signal(false);
  readonly projected = signal(true);
  retries = 0;
}

@Component({
  standalone: true,
  imports: [NxsWidgetCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-widget-card heading="One" />
    <nxs-widget-card heading="Two" />
  `,
})
class TwoCardsHostComponent {}

describe('NxsWidgetCardComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const card = (): HTMLElement =>
    (fixture.nativeElement as HTMLElement).querySelector('nxs-widget-card') as HTMLElement;
  const find = (selector: string): HTMLElement | null => card().querySelector(selector);
  const text = (selector: string): string | undefined => find(selector)?.textContent?.trim();
  const status = (): HTMLElement => find('[role="status"]') as HTMLElement;
  const tryAgain = (): HTMLButtonElement | undefined =>
    Array.from(card().querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Try again',
    );

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function show(state: NxsWidgetCardState): Promise<void> {
    host.state.set(state);
    await render();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, TwoCardsHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  describe('heading', () => {
    it('renders the heading as an h3 by default, the level under a tab panel', () => {
      const heading = find('.nxs-widget-card__heading');
      expect(heading?.tagName).toBe('H3');
      expect(heading?.textContent?.trim()).toBe('Top downloads');
    });

    it.each([1, 2, 3, 4, 5, 6] as const)(
      'renders level %i as the native heading',
      async (level) => {
        host.level.set(level);
        await render();
        expect(find('.nxs-widget-card__heading')?.tagName).toBe(`H${level}`);
      },
    );

    it.each([
      ['2', 'H2'],
      ['9', 'H3'],
      ['two', 'H3'],
      [null, 'H3'],
    ])('reads a headingLevel of %j from untyped input as %s', async (level, tag) => {
      host.level.set(level as unknown as NxsHeadingLevel);
      await render();
      expect(find('.nxs-widget-card__heading')?.tagName).toBe(tag);
    });

    it('keeps the heading out of the Tab order: only the card can focus it, with tabindex -1', () => {
      expect(find('.nxs-widget-card__heading')?.getAttribute('tabindex')).toBe('-1');
      expect(card().hasAttribute('tabindex')).toBe(false);
    });

    it('names the body after the heading, so its content is announced with the widget it is in', () => {
      const heading = find('.nxs-widget-card__heading') as HTMLElement;
      const body = find('.nxs-widget-card__body') as HTMLElement;
      expect(body.getAttribute('role')).toBe('group');
      expect(body.getAttribute('aria-labelledby')).toBe(heading.id);
    });

    it('gives every card its own heading id', () => {
      const two = TestBed.createComponent(TwoCardsHostComponent);
      two.detectChanges();
      const ids = Array.from(
        (two.nativeElement as HTMLElement).querySelectorAll('.nxs-widget-card__heading'),
      ).map((h) => h.id);
      expect(ids).toHaveLength(2);
      expect(ids[0]).not.toBe('');
      expect(ids[0]).not.toBe(ids[1]);
    });

    it('renders a heading action template at the end of the header row', async () => {
      expect(find('.nxs-widget-card__header-action')).toBeNull();
      host.useMenu.set(true);
      await render();
      expect(find('.nxs-widget-card__header-action button.more')).not.toBeNull();
    });
  });

  describe('summary', () => {
    it('shows the summary with the content', () => {
      expect(text('.nxs-widget-card__summary')).toBe('5 documents');
    });

    it.each(['loading', 'empty', 'error'] as const)(
      'hides the summary in the %s state, so a stale summary never sits beside a state',
      async (state) => {
        await show(state);
        expect(find('.nxs-widget-card__summary')).toBeNull();
      },
    );

    it.each(['', '   ', '\u200b'])('shows no summary for a blank one (%j)', async (summary) => {
      host.summary.set(summary);
      await render();
      expect(find('.nxs-widget-card__summary')).toBeNull();
    });
  });

  describe('ready', () => {
    it('shows projected content and leaves the status region empty', () => {
      expect(find('.projected')).not.toBeNull();
      expect(status().textContent?.trim()).toBe('');
      expect(card().getAttribute('data-state')).toBe('ready');
    });

    it('shows the content template, for a host rendering the card by ID', async () => {
      host.useTemplate.set(true);
      host.projected.set(false);
      await render();
      expect(text('.from-template')).toBe('Chart');
    });

    it.each(['loading', 'empty', 'error'] as const)(
      'removes the content in the %s state',
      async (state) => {
        host.useTemplate.set(true);
        await show(state);
        expect(find('.projected')).toBeNull();
        expect(find('.from-template')).toBeNull();
      },
    );
  });

  describe('loading', () => {
    beforeEach(() => show('loading'));

    it('says "Loading…" in the status region, beside a decorative spinner', () => {
      expect(status().textContent?.trim()).toBe('Loading…');
      const spinner = status().querySelector('nxs-spinner');
      expect(spinner).not.toBeNull();
      // Decorative: the text beside it already says what is happening, so it is read once.
      expect(card().querySelector('[role="progressbar"]')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
    });

    it('marks nothing busy, so the status region is not held back from a screen reader', () => {
      expect(card().querySelector('[aria-busy]')).toBeNull();
    });
  });

  describe('empty', () => {
    beforeEach(() => show('empty'));

    it('says "No data in this period" by default', () => {
      expect(status().textContent?.trim()).toBe('No data in this period');
    });

    it("shows the host's own message instead", async () => {
      host.emptyMessage.set("You don't have access to this data");
      await render();
      expect(status().textContent?.trim()).toBe("You don't have access to this data");
    });

    it.each(['  ', '\u200b'])('keeps the default for a blank message (%j)', async (message) => {
      host.emptyMessage.set(message);
      await render();
      expect(status().textContent?.trim()).toBe('No data in this period');
    });

    it('offers no retry', () => {
      expect(tryAgain()).toBeUndefined();
    });
  });

  describe('error', () => {
    beforeEach(() => show('error'));

    it('shows an error banner announced as an alert, with the default text', () => {
      const banner = find('nxs-banner') as HTMLElement;
      expect(banner.getAttribute('role')).toBe('alert');
      expect(banner.getAttribute('data-tone')).toBe('error');
      expect(text('.nxs-banner__message')).toBe("Couldn't load this data.");
      expect(status().textContent?.trim()).toBe('');
    });

    it("shows the host's own message instead, and the default again when it is blank", async () => {
      host.errorMessage.set("Couldn't load the downloads.");
      await render();
      expect(text('.nxs-banner__message')).toBe("Couldn't load the downloads.");
      host.errorMessage.set(' ');
      await render();
      expect(text('.nxs-banner__message')).toBe("Couldn't load this data.");
    });

    it('calls the retry handler and then emits retry when Try again is pressed', () => {
      const calls: string[] = [];
      host.handler.set(() => calls.push(`handler:${host.retries}`));
      fixture.detectChanges();
      tryAgain()?.click();
      expect(calls).toEqual(['handler:0']);
      expect(host.retries).toBe(1);
    });

    it('emits retry with no handler', () => {
      tryAgain()?.click();
      expect(host.retries).toBe(1);
    });

    it('moves focus to the heading when the host moves on after Try again, not to the page', async () => {
      document.body.appendChild(fixture.nativeElement);
      host.handler.set(() => host.state.set('loading'));
      await render();
      const button = tryAgain() as HTMLButtonElement;
      button.focus();
      expect(document.activeElement).toBe(button);
      button.click();
      await render();
      expect(document.activeElement).toBe(find('.nxs-widget-card__heading'));
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('moves focus once, when an answer arriving later moves the card on', async () => {
      document.body.appendChild(fixture.nativeElement);
      const button = tryAgain() as HTMLButtonElement;
      button.focus();
      button.click();
      await render();
      // The host has not answered yet: the banner and its focused button are still there.
      expect(document.activeElement).toBe(button);
      await show('loading');
      const heading = find('.nxs-widget-card__heading') as HTMLElement;
      expect(document.activeElement).toBe(heading);
      heading.blur();
      await show('ready');
      expect(document.activeElement).toBe(document.body);
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('leaves focus where the user moved it while the retry was pending', async () => {
      document.body.appendChild(fixture.nativeElement);
      const elsewhere = document.createElement('button');
      document.body.appendChild(elsewhere);
      tryAgain()?.click();
      elsewhere.focus();
      await show('loading');
      expect(document.activeElement).toBe(elsewhere);
      elsewhere.remove();
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('leaves focus alone when the user clicked the page after Try again', async () => {
      document.body.appendChild(fixture.nativeElement);
      const button = tryAgain() as HTMLButtonElement;
      button.focus();
      button.click();
      button.blur();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(document.activeElement).toBe(document.body);
      await show('loading');
      expect(document.activeElement).toBe(document.body);
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('does not move focus later for a retry that failed again and the user left', async () => {
      document.body.appendChild(fixture.nativeElement);
      const button = tryAgain() as HTMLButtonElement;
      button.focus();
      button.click();
      host.errorMessage.set('Still failing.');
      await render();
      button.blur();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await show('ready');
      expect(document.activeElement).toBe(document.body);
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('still emits retry when the retry handler throws', () => {
      host.handler.set(() => {
        throw new Error('boom');
      });
      fixture.detectChanges();
      const component = fixture.debugElement.query(By.directive(NxsWidgetCardComponent))
        .componentInstance as NxsWidgetCardComponent;
      // Called as the banner calls it; the handler's own error still reaches the caller.
      expect(() => component['pressRetry']()).toThrow('boom');
      expect(host.retries).toBe(1);
    });

    it('stops listening to the page once the focus move is settled or the card is gone', async () => {
      const remove = vi.spyOn(document, 'removeEventListener');
      tryAgain()?.click();
      await show('loading');
      expect(remove).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
      expect(remove).toHaveBeenCalledWith('focusin', expect.any(Function), true);
      remove.mockClear();
      await show('error');
      tryAgain()?.click();
      fixture.destroy();
      expect(remove).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
      remove.mockRestore();
    });

    it('does not take focus when the state moves on without Try again', async () => {
      document.body.appendChild(fixture.nativeElement);
      await show('loading');
      expect(document.activeElement).toBe(document.body);
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('removes the banner when the retry starts loading', async () => {
      tryAgain()?.click();
      await show('loading');
      expect(find('nxs-banner')).toBeNull();
      expect(status().textContent?.trim()).toBe('Loading…');
    });
  });

  it.each(['failed', null, undefined, 42])(
    'shows the error state, with Try again, for a state that is none of the four (%j)',
    async (state) => {
      await show(state as unknown as NxsWidgetCardState);
      expect(card().getAttribute('data-state')).toBe('error');
      expect(find('[role="alert"]')).not.toBeNull();
      expect(tryAgain()).toBeDefined();
      expect(find('.projected')).toBeNull();
    },
  );

  it('keeps one status region for the life of the card, so each change of text is announced', async () => {
    const region = status();
    for (const state of ['loading', 'empty', 'error', 'ready', 'loading'] as const) {
      await show(state);
      expect(status()).toBe(region);
      expect(card().getAttribute('data-state')).toBe(state);
    }
  });
});
