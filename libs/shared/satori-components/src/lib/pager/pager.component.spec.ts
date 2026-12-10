import {
  Component,
  provideZonelessChangeDetection,
  linkedSignal,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NxsPagerComponent } from './pager.component';

@Component({
  standalone: true,
  imports: [NxsPagerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-pager
      [(pageIndex)]="pageIndex"
      [(pageSize)]="pageSize"
      [itemCount]="itemCount()"
      [totalSize]="totalSize()"
      [hasNextPage]="hasNextPage()"
      [disabled]="disabled()"
      [loading]="loading()"
      [showEdges]="showEdges()"
      [preserveFocus]="preserveFocus()"
      [label]="label()"
      [pageSizeOptions]="pageSizeOptions()"
      (pageChange)="asked.push($event)"
      (pageSizeChange)="sizes.push($event)"
    />
  `,
})
class HostComponent {
  readonly pageIndex = signal(0);
  readonly pageSize = signal(50);
  readonly itemCount = signal(50);
  readonly totalSize = signal(-2);
  readonly hasNextPage = signal(true);
  readonly disabled = signal(false);
  readonly loading = signal(false);
  readonly showEdges = signal(true);
  readonly preserveFocus = signal(false);
  readonly label = signal('');
  readonly pageSizeOptions = signal<readonly number[]>([]);
  readonly asked: number[] = [];
  readonly sizes: number[] = [];
}

/** Attributes, as a template writes them: strings that the pager must read as numbers. */
@Component({
  standalone: true,
  imports: [NxsPagerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-pager
      pageIndex="1"
      pageSize="25"
      itemCount="25"
      hasNextPage="true"
      (pageChange)="asked.push($event)"
    />
  `,
})
class AttributeHostComponent {
  readonly asked: number[] = [];
}

/**
 * A page that, like Search, shows the pager the page of the last answer: the move the user made is
 * kept until an answer arrives, even an answer for the page the pager was already on.
 */
@Component({
  standalone: true,
  imports: [NxsPagerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-pager
      [(pageIndex)]="shown"
      [itemCount]="50"
      [totalSize]="121"
      [hasNextPage]="true"
      (pageChange)="asked.push($event)"
    />
  `,
})
class AnswerHostComponent {
  readonly answer = signal({ pageIndex: 0 });
  readonly shown = linkedSignal(() => this.answer().pageIndex);
  readonly asked: number[] = [];
}

describe('NxsPagerComponent with attributes and answers', () => {
  it('reads pageIndex="1" and pageSize="25" as numbers, so Next asks for page 2, not "11"', async () => {
    await TestBed.configureTestingModule({
      imports: [AttributeHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(AttributeHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.nxs-pager__range')?.textContent?.trim()).toBe('Showing 26–50');
    el.querySelector<HTMLButtonElement>('.nxs-pager__next')?.click();
    expect(fixture.componentInstance.asked).toEqual([2]);
  });

  it('goes back to the page of the last answer when a superseded move leaves no new page', async () => {
    await TestBed.configureTestingModule({
      imports: [AnswerHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(AnswerHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const range = (): string | undefined =>
      el.querySelector('.nxs-pager__range')?.textContent?.trim();

    // Next from page 0: the user is on page 1 as far as the pager knows.
    el.querySelector<HTMLButtonElement>('.nxs-pager__next')?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.asked).toEqual([1]);
    expect(range()).toContain('51');

    // A new filter supersedes it, and the answer is for page 0 again, as before.
    fixture.componentInstance.answer.set({ pageIndex: 0 });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(range()).toContain('1–50');

    // So the next click asks for page 1, not page 2.
    el.querySelector<HTMLButtonElement>('.nxs-pager__next')?.click();
    expect(fixture.componentInstance.asked).toEqual([1, 1]);
  });
});

describe('NxsPagerComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const range = (): string => el().querySelector('.nxs-pager__range')?.textContent?.trim() ?? '';
  const first = (): HTMLButtonElement | null => el().querySelector('.nxs-pager__first');
  const previous = (): HTMLButtonElement | null => el().querySelector('.nxs-pager__previous');
  const next = (): HTMLButtonElement | null => el().querySelector('.nxs-pager__next');
  const last = (): HTMLButtonElement | null => el().querySelector('.nxs-pager__last');
  const buttons = (): (string | null)[] =>
    Array.from(el().querySelectorAll('.nxs-pager__buttons button')).map((b) =>
      b.getAttribute('aria-label'),
    );

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  it('keeps its own hasNextPage when the page says how many items it holds, whatever the total says', async () => {
    // Browse can hold 51 rows on its only page after an optimistic paste, with a total of 51: the
    // total would put another page after it, and the host said there is none.
    host.itemCount.set(51);
    host.totalSize.set(51);
    host.hasNextPage.set(false);
    await render();

    expect(next()?.disabled).toBe(true);
  });

  it('shows for a list with items even when everything fits on one page, every button off', async () => {
    host.hasNextPage.set(false);
    await render();

    expect(el().querySelector('nav')).not.toBeNull();
    expect(
      [...el().querySelectorAll<HTMLButtonElement>('.nxs-pager__buttons button')].every(
        (button) => button.disabled,
      ),
    ).toBe(true);
  });

  it('renders nothing for a list with no items on its first page', async () => {
    host.hasNextPage.set(false);
    host.itemCount.set(0);
    await render();

    expect(el().querySelector('nav')).toBeNull();
  });

  it('works out how many items the page holds, and whether a page follows, from the total', async () => {
    host.itemCount.set(-1);
    host.hasNextPage.set(false);
    host.totalSize.set(124);
    host.pageSize.set(50);
    host.pageIndex.set(2);
    await render();

    expect(range()).toBe('Showing 101–124 of 124');
    expect(next()?.disabled).toBe(true);

    host.pageIndex.set(0);
    await render();
    expect(range()).toBe('Showing 1–50 of 124');
    expect(next()?.disabled).toBe(false);
  });

  it('shows the range without a total when the server did not count', () => {
    expect(range()).toBe('Showing 1–50');
    expect(el().querySelector('nav')?.getAttribute('aria-label')).toBe('Pages');
  });

  it('optionally keeps disabled navigation buttons focusable without emitting page changes', async () => {
    host.preserveFocus.set(true);
    host.pageSizeOptions.set([50]);
    host.totalSize.set(121);
    host.pageIndex.set(1);
    host.disabled.set(true);
    await render();
    const buttons = el().querySelectorAll<HTMLButtonElement>('button');
    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
    }
    expect(host.asked).toEqual([]);

    host.disabled.set(false);
    host.pageIndex.set(0);
    host.totalSize.set(50);
    host.hasNextPage.set(false);
    await render();
    for (const button of buttons) {
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      button.click();
    }
    expect(host.asked).toEqual([]);
  });

  it('shows "of N" only for a real total', async () => {
    host.pageIndex.set(1);
    host.itemCount.set(10);
    host.totalSize.set(60);
    host.hasNextPage.set(false);
    await render();
    expect(range()).toBe('Showing 51–60 of 60');
  });

  it('enables Previous from the page index and Next from hasNextPage, independently', async () => {
    expect(previous()?.disabled).toBe(true);
    expect(next()?.disabled).toBe(false);

    host.pageIndex.set(2);
    host.hasNextPage.set(false);
    await render();
    expect(previous()?.disabled).toBe(false);
    expect(next()?.disabled).toBe(true);
  });

  it('asks for the neighbouring page', async () => {
    host.pageIndex.set(1);
    await render();
    next()?.click();
    previous()?.click();
    // The pager moved from page 1 to 2 and back to 1 itself, and said so each time.
    expect(host.asked).toEqual([2, 1]);
    expect(host.pageIndex()).toBe(1);
  });

  it('remembers the page before it asks, so the host can load what the pager holds', async () => {
    host.pageIndex.set(1);
    await render();
    let heldWhenAsked = -1;
    const pager = fixture.debugElement.children[0].componentInstance as NxsPagerComponent;
    pager.pageChange.subscribe(() => (heldWhenAsked = host.pageIndex()));
    next()?.click();
    expect(heldWhenAsked).toBe(2);
  });

  it('says nothing when the page sets its own index, as it does for a new folder or order', async () => {
    host.pageIndex.set(3);
    await render();
    host.pageIndex.set(0);
    await render();
    expect(host.asked).toEqual([]);
  });

  it('asks for nothing while disabled', async () => {
    host.pageIndex.set(1);
    host.disabled.set(true);
    await render();
    expect(first()?.disabled).toBe(true);
    expect(previous()?.disabled).toBe(true);
    expect(next()?.disabled).toBe(true);
    const pager = fixture.debugElement.children[0].componentInstance as NxsPagerComponent;
    pager.next();
    pager.goFirst();
    expect(host.asked).toEqual([]);
  });

  it('does not move while a page loads, so it cannot stand on a page the host will not load', async () => {
    host.pageIndex.set(1);
    host.loading.set(true);
    await render();
    const pager = fixture.debugElement.children[0].componentInstance as NxsPagerComponent;
    pager.next();
    pager.previous();
    pager.goFirst();
    expect(host.asked).toEqual([]);
    expect(host.pageIndex()).toBe(1);

    host.loading.set(false);
    await render();
    pager.next();
    expect(host.asked).toEqual([2]);
  });

  it('still lets the size change while a page loads, so a new size can supersede it', async () => {
    host.pageSizeOptions.set([25, 50, 100]);
    host.loading.set(true);
    await render();
    el().querySelector<HTMLElement>('.mat-mdc-select-trigger')?.click();
    await render();
    (document.querySelectorAll('mat-option')[0] as HTMLElement).click();
    await render();

    expect(host.sizes).toEqual([25]);
    expect(host.asked).toEqual([0]);
  });

  it('leaves out First and Last when showEdges is false, and keeps Previous and Next', async () => {
    host.totalSize.set(121);
    host.pageIndex.set(1);
    host.showEdges.set(false);
    await render();

    expect(first()).toBeNull();
    expect(last()).toBeNull();
    expect(previous()).not.toBeNull();
    expect(next()).not.toBeNull();

    host.showEdges.set(true);
    await render();
    expect(first()).not.toBeNull();
    expect(last()).not.toBeNull();
  });

  it('names every button, which show only an icon', () => {
    expect(first()?.getAttribute('aria-label')).toBe('First page');
    expect(previous()?.getAttribute('aria-label')).toBe('Previous page');
    expect(next()?.getAttribute('aria-label')).toBe('Next page');
  });

  it('takes the landmark name it is given, and ignores one that shows nothing', async () => {
    host.label.set('Pages of Invoices');
    await render();
    expect(el().querySelector('nav')?.getAttribute('aria-label')).toBe('Pages of Invoices');

    for (const blank of ['   ', '​', ' ⁠ ']) {
      host.label.set(blank);
      await render();
      expect(el().querySelector('nav')?.getAttribute('aria-label')).toBe('Pages');
    }
  });

  it('announces the range politely when it changes', () => {
    const status = el().querySelector('.nxs-pager__range');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.getAttribute('aria-atomic')).toBe('true');
  });

  it('says there is nothing more on an empty page past the end, and still offers Previous', async () => {
    host.pageIndex.set(1);
    host.itemCount.set(0);
    host.hasNextPage.set(false);
    await render();
    expect(range()).toBe('No more items');
    expect(previous()?.disabled).toBe(false);
  });

  describe('First and Last', () => {
    it('shows First, Previous and Next in that order when the total is not known, and no Last', () => {
      expect(buttons()).toEqual(['First page', 'Previous page', 'Next page']);
      expect(last()).toBeNull();
    });

    it('goes back to the first page, enabled only past the first', async () => {
      expect(first()?.disabled).toBe(true);

      host.pageIndex.set(3);
      await render();
      expect(first()?.disabled).toBe(false);
      first()?.click();
      expect(host.asked).toEqual([0]);
    });

    it('shows Last, after Next, once the total is known, and goes to the last page', async () => {
      host.totalSize.set(172); // 4 pages of 50: the last is index 3
      await render();
      expect(buttons()).toEqual(['First page', 'Previous page', 'Next page', 'Last page']);
      expect(last()?.disabled).toBe(false);

      last()?.click();
      expect(host.asked).toEqual([3]);
    });

    it('disables Last on the last page, and counts a partly filled page as a page', async () => {
      host.totalSize.set(172);
      host.pageIndex.set(3);
      host.itemCount.set(22);
      host.hasNextPage.set(false);
      await render();
      expect(last()?.disabled).toBe(true);
      expect(next()?.disabled).toBe(true);
      expect(range()).toBe('Showing 151–172 of 172');
    });

    it('treats a total that fits on one page as a single page whose Last is the first', async () => {
      host.totalSize.set(30);
      host.itemCount.set(30);
      host.hasNextPage.set(false);
      host.pageSizeOptions.set([25, 50, 100]);
      await render();
      expect(last()?.disabled).toBe(true);
    });
  });

  describe('Items per page', () => {
    const trigger = (): HTMLElement | null => el().querySelector('.mat-mdc-select-trigger');
    const options = (): string[] =>
      Array.from(document.querySelectorAll('mat-option')).map((o) => o.textContent?.trim() ?? '');

    it('shows no select unless the page passes options, because it would do nothing', () => {
      expect(el().querySelector('mat-select')).toBeNull();
      expect(el().querySelector('.nxs-pager__size-label')).toBeNull();
    });

    it('offers the options with the current size selected, named by its label', async () => {
      host.pageSizeOptions.set([25, 50, 100]);
      await render();

      expect(el().querySelector('.nxs-pager__size-label')?.textContent?.trim()).toBe(
        'Items per page',
      );
      const select = el().querySelector('mat-select') as HTMLElement;
      expect(select.getAttribute('aria-label')).toBe('Items per page');
      trigger()?.click();
      await render();
      expect(options()).toEqual(['25', '50', '100']);
      expect(
        document.querySelector('mat-option.mdc-list-item--selected')?.textContent?.trim(),
      ).toBe('50');
    });

    it('reports the size chosen, and not a size that is already current', async () => {
      host.pageSizeOptions.set([25, 50, 100]);
      await render();
      trigger()?.click();
      await render();

      (document.querySelectorAll('mat-option')[0] as HTMLElement).click();
      await render();
      expect(host.sizes).toEqual([25]);
      // The pager keeps the size, starts again from page 0 and asks the page to load it.
      expect(host.pageSize()).toBe(25);
      expect(host.pageIndex()).toBe(0);
      expect(host.asked).toEqual([0]);

      trigger()?.click();
      await render();
      (document.querySelector('mat-option.mdc-list-item--selected') as HTMLElement).click();
      await render();
      expect(host.sizes).toEqual([25]);
    });

    it('keeps the current size in the list even when the page did not offer it', async () => {
      host.pageSize.set(75);
      host.pageSizeOptions.set([25, 50, 100]);
      await render();
      trigger()?.click();
      await render();
      expect(options()).toEqual(['25', '50', '75', '100']);
    });

    it('stays on screen for a single page, so the size can be changed back', async () => {
      host.hasNextPage.set(false);
      await render();
      expect(el().querySelector('mat-select')).toBeNull();

      host.pageSizeOptions.set([25, 50, 100]);
      await render();
      expect(el().querySelector('nav')).not.toBeNull();
      expect(el().querySelector('mat-select')).not.toBeNull();
    });

    it('is disabled while a page loads', async () => {
      host.pageSizeOptions.set([25, 50, 100]);
      host.disabled.set(true);
      await render();
      expect(el().querySelector('mat-select')?.classList.contains('mat-mdc-select-disabled')).toBe(
        true,
      );
    });
  });
});
