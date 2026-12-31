import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

import {
  NxsRankedListComponent,
  nxsRankedListItems,
  type NxsRankedListItem,
} from './ranked-list.component';

@Component({
  standalone: true,
  imports: [NxsRankedListComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-ranked-list
      [items]="items()"
      labelHeader="Document"
      valueHeader="Downloads"
      [label]="label()"
      [maxRows]="maxRows()"
    />
  `,
})
class HostComponent {
  readonly items = signal<readonly NxsRankedListItem[]>([]);
  readonly label = signal('Top downloads');
  readonly maxRows = signal(5);
}

@Component({
  standalone: true,
  imports: [NxsRankedListComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-ranked-list
    [items]="items"
    labelHeader="Search"
    valueHeader="Calls"
    maxRows="2"
  />`,
})
class StaticAttributeHostComponent {
  readonly items: readonly NxsRankedListItem[] = [
    { label: 'a', value: 3 },
    { label: 'b', value: 2 },
    { label: 'c', value: 1 },
  ];
}

const items = (count: number): NxsRankedListItem[] =>
  Array.from({ length: count }, (_, i) => ({ label: `Doc ${i + 1}`, value: 100 - i }));

describe('NxsRankedListComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const table = (): HTMLTableElement | null => root().querySelector('table');
  const bodyRows = (): HTMLTableRowElement[] => Array.from(root().querySelectorAll('tbody tr'));
  const cells = (): string[][] =>
    bodyRows().map((row) =>
      Array.from(row.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim() ?? ''),
    );

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function show(list: readonly NxsRankedListItem[]): Promise<void> {
    host.items.set(list);
    await render();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, StaticAttributeHostComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  it('renders nothing for no rows, so the card around it shows its empty state', () => {
    expect(table()).toBeNull();
  });

  it('renders a table with column headers and a row header per item, in the order given', async () => {
    await show([
      { label: 'Contract.pdf', value: 12 },
      { label: 'Invoice.pdf', value: 30 },
    ]);
    const headers = Array.from(root().querySelectorAll('thead th')).map((th) => ({
      text: th.textContent?.trim(),
      scope: th.getAttribute('scope'),
    }));
    expect(headers).toEqual([
      { text: 'Document', scope: 'col' },
      { text: 'Downloads', scope: 'col' },
    ]);
    expect(cells()).toEqual([
      ['Contract.pdf', '12'],
      ['Invoice.pdf', '30'],
    ]);
    expect(bodyRows()[0].querySelector('th')?.getAttribute('scope')).toBe('row');
  });

  it('names the table with its label, and leaves it unnamed when the label is blank', async () => {
    await show(items(1));
    expect(table()?.getAttribute('aria-label')).toBe('Top downloads');
    host.label.set(' \u200b ');
    await render();
    expect(table()?.hasAttribute('aria-label')).toBe(false);
  });

  describe('maxRows', () => {
    it('shows 5 rows by default', async () => {
      await show(items(8));
      expect(bodyRows()).toHaveLength(5);
      expect(cells()[4][0]).toBe('Doc 5');
    });

    it('shows as many as asked', async () => {
      host.maxRows.set(10);
      await show(items(12));
      expect(bodyRows()).toHaveLength(10);
    });

    it('rounds a fraction down', async () => {
      host.maxRows.set(2.9);
      await show(items(5));
      expect(bodyRows()).toHaveLength(2);
    });

    it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY])(
      'falls back to 5 for %s',
      async (value) => {
        host.maxRows.set(value);
        await show(items(8));
        expect(bodyRows()).toHaveLength(5);
      },
    );

    it('accepts a static attribute', () => {
      const other = TestBed.createComponent(StaticAttributeHostComponent);
      other.detectChanges();
      expect((other.nativeElement as HTMLElement).querySelectorAll('tbody tr')).toHaveLength(2);
    });

    it('fills the limit from the rows that remain once bad rows are left out', async () => {
      host.maxRows.set(2);
      await show([{ label: '', value: 9 }, ...items(3)]);
      expect(cells().map((row) => row[0])).toEqual(['Doc 1', 'Doc 2']);
    });
  });

  describe('rows from a server response', () => {
    it('leaves out a row with a blank label, rather than drawing an empty row header', async () => {
      await show([
        { label: '', value: 1 },
        { label: '   ', value: 2 },
        { label: '\u200b', value: 3 },
        { label: 'Kept', value: 4 },
      ]);
      expect(cells()).toEqual([['Kept', '4']]);
    });

    it('leaves out a row whose value is not a finite number', async () => {
      await show([
        { label: 'NaN', value: Number.NaN },
        { label: 'Infinite', value: Number.POSITIVE_INFINITY },
        { label: 'String', value: '7' as unknown as number },
        { label: 'Null', value: null as unknown as number },
        { label: 'Missing' } as unknown as NxsRankedListItem,
        { label: 'Zero', value: 0 },
      ]);
      expect(cells()).toEqual([['Zero', '0']]);
    });

    it('leaves out an entry that is not an object, and a label that is not a string', async () => {
      await show([
        null as unknown as NxsRankedListItem,
        'Doc' as unknown as NxsRankedListItem,
        { label: 42, value: 1 } as unknown as NxsRankedListItem,
        { label: 'Kept', value: 1 },
      ]);
      expect(cells()).toEqual([['Kept', '1']]);
    });

    it('treats a null list as no rows', async () => {
      await show(null as unknown as NxsRankedListItem[]);
      expect(table()).toBeNull();
    });

    it.each([{}, 42, 'Doc', { length: 2, 0: { label: 'a', value: 1 } }])(
      'treats items that are not an array (%j) as no rows, rather than throwing',
      async (value) => {
        await show(value as unknown as NxsRankedListItem[]);
        expect(table()).toBeNull();
      },
    );

    it('renders labels as text, never as markup, and keeps duplicates as separate rows', async () => {
      await show([
        { label: '<img src=x onerror=alert(1)>', value: 2 },
        { label: '__proto__', value: 1 },
        { label: '__proto__', value: 1 },
      ]);
      expect(root().querySelector('tbody img')).toBeNull();
      expect(cells()).toEqual([
        ['<img src=x onerror=alert(1)>', '2'],
        ['__proto__', '1'],
        ['__proto__', '1'],
      ]);
    });

    it('trims the label it shows, and puts the full label in the cell title', async () => {
      const long = 'A very long document title that will not fit in a narrow card';
      await show([{ label: `  ${long}  `, value: 1 }]);
      const th = bodyRows()[0].querySelector('th') as HTMLElement;
      expect(th.textContent?.trim()).toBe(long);
      expect(th.getAttribute('title')).toBe(long);
    });
  });

  describe('links', () => {
    it('renders a router link for a row with routerLink, and navigates in the app', async () => {
      await show([
        { label: 'Contract.pdf', value: 3, routerLink: ['/doc', 'abc'], queryParams: { tab: 'v' } },
      ]);
      const link = root().querySelector('tbody a') as HTMLAnchorElement;
      expect(link.textContent?.trim()).toBe('Contract.pdf');
      expect(link.getAttribute('href')).toBe('/doc/abc?tab=v');
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      link.click();
      expect(navigate).toHaveBeenCalled();
    });

    it('renders a plain link for a row with href', async () => {
      await show([{ label: 'Nuxeo', value: 1, href: 'https://www.nuxeo.com/' }]);
      const link = root().querySelector('tbody a') as HTMLAnchorElement;
      expect(link.getAttribute('href')).toBe('https://www.nuxeo.com/');
    });

    it('prefers routerLink when a row has both', async () => {
      await show([{ label: 'Both', value: 1, routerLink: '/doc/1', href: 'https://x.test/' }]);
      expect(root().querySelector('tbody a')?.getAttribute('href')).toBe('/doc/1');
    });

    it('does not let a javascript: href run', async () => {
      await show([{ label: 'Bad', value: 1, href: 'javascript:alert(1)' }]);
      expect(root().querySelector('tbody a')?.getAttribute('href')).not.toMatch(/^javascript:/);
    });

    it.each(['', [], null, [''], ['   '], ['/browse', ' \u200b ']])(
      'renders text for an empty routerLink (%j), which would link to the current page',
      async (routerLink) => {
        await show([
          { label: 'No id', value: 1, routerLink: routerLink as unknown as string },
          {
            label: 'Falls to href',
            value: 1,
            routerLink: routerLink as unknown as string,
            href: 'https://x.test/',
          },
        ]);
        const links = Array.from(root().querySelectorAll('tbody a'));
        expect(links.map((a) => a.textContent?.trim())).toEqual(['Falls to href']);
      },
    );

    it.each([
      ['an object segment', [{ x: 1 }]],
      ['a null segment', ['/browse', null]],
      ['an undefined segment', ['/browse', undefined]],
      ['a NaN segment', ['/doc', Number.NaN]],
      ['a number', 42],
    ])('renders text, not a broken link, for a routerLink with %s', async (_, routerLink) => {
      await show([
        { label: 'Good', value: 2, routerLink: ['/doc', 'a'] },
        { label: 'Bad', value: 1, routerLink: routerLink as unknown as string },
      ]);
      const links = Array.from(root().querySelectorAll('tbody a'));
      expect(links.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
        ['Good', '/doc/a'],
      ]);
      expect(cells().map((row) => row[0])).toEqual(['Good', 'Bad']);
    });

    it.each([
      ['a string', 'x'],
      ['an array', ['a']],
      ['a nested object', { a: { b: 1 } }],
    ])('keeps the link and drops queryParams that are %s', async (_, queryParams) => {
      await show([
        {
          label: 'Doc',
          value: 1,
          routerLink: '/doc/1',
          queryParams: queryParams as unknown as Record<string, string>,
        },
      ]);
      expect(root().querySelector('tbody a')?.getAttribute('href')).toBe('/doc/1');
    });

    it('renders text for a blank routerLink or href, which would link nowhere', async () => {
      await show([
        { label: 'Blank route', value: 1, routerLink: '   ' },
        { label: 'Blank href', value: 1, href: ' \u200b ' },
      ]);
      expect(root().querySelector('tbody a')).toBeNull();
    });

    it('renders text for a row with neither, or with an empty href', async () => {
      await show([
        { label: 'Plain', value: 1 },
        { label: 'Empty href', value: 1, href: '' },
      ]);
      expect(root().querySelector('tbody a')).toBeNull();
      expect(cells().map((row) => row[0])).toEqual(['Plain', 'Empty href']);
    });
  });

  describe('number format', () => {
    it('groups thousands in the current language', async () => {
      await show([{ label: 'Doc', value: 1234567 }]);
      expect(cells()[0][1]).toBe('1,234,567');
    });

    it('follows a change of language', async () => {
      await show([{ label: 'Doc', value: 1234567 }]);
      const translate = TestBed.inject(TranslateService);
      await firstValueFrom(translate.use('de'));
      await render();
      expect(cells()[0][1]).toBe('1.234.567');
    });

    it("falls back to the runtime's format for a language tag Intl refuses", async () => {
      await show([{ label: 'Doc', value: 1000 }]);
      const translate = TestBed.inject(TranslateService);
      await firstValueFrom(translate.use('not a tag!'));
      await render();
      expect(cells()[0][1]).toBe(new Intl.NumberFormat().format(1000));
    });
  });

  describe('nxsRankedListItems, the filter a host decides the card state with', () => {
    it('returns the rows the list shows, trimmed, in order, uncut by maxRows', () => {
      expect(
        nxsRankedListItems([{ label: '  A ', value: 3 }, { label: '', value: 9 }, ...items(6)]).map(
          (item) => item.label,
        ),
      ).toEqual(['A', 'Doc 1', 'Doc 2', 'Doc 3', 'Doc 4', 'Doc 5', 'Doc 6']);
    });

    it('returns no rows when the server sent only rows the list leaves out', () => {
      expect(
        nxsRankedListItems([
          { label: '', value: 42 },
          { label: 'x', value: Number.NaN },
        ]),
      ).toEqual([]);
    });

    it.each([null, undefined, {}, 'rows', 3])('returns no rows for %j', (value) => {
      expect(nxsRankedListItems(value)).toEqual([]);
    });

    it('keeps only the fields it checked, so nothing else from the server reaches the list', () => {
      expect(
        nxsRankedListItems([
          {
            label: 'Doc',
            value: 1,
            routerLink: ['/doc', 7],
            queryParams: { tab: 'v' },
            extra: 'x',
          },
          { label: 'Bad link', value: 1, routerLink: [null], queryParams: { tab: 'v' } },
        ]),
      ).toEqual([
        { label: 'Doc', value: 1, routerLink: ['/doc', 7], queryParams: { tab: 'v' } },
        { label: 'Bad link', value: 1 },
      ]);
    });
  });
});
