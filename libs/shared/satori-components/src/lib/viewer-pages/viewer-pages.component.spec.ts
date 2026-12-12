import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NxsViewerPageThumbnailDirective } from './viewer-page-thumbnail.directive';
import { NxsViewerPagesComponent } from './viewer-pages.component';

@Component({
  standalone: true,
  imports: [NxsViewerPagesComponent, NxsViewerPageThumbnailDirective],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-viewer-pages
      [pageCount]="pageCount()"
      [page]="page()"
      [selectedPages]="selected()"
      [rotations]="rotations()"
      [label]="label()"
      (selectionChange)="selections.push($event)"
      (pageChange)="pages.push($event)"
    >
      @if (withTemplate()) {
        <ng-template nxsViewerPageThumbnail let-page>
          <span class="host-thumb">p{{ page }}</span>
        </ng-template>
      }
    </nxs-viewer-pages>
  `,
})
class HostComponent {
  readonly pageCount = signal(6);
  readonly page = signal(3);
  readonly selected = signal<readonly number[]>([3]);
  readonly rotations = signal<ReadonlyMap<number, number>>(new Map());
  readonly label = signal('');
  readonly withTemplate = signal(false);
  readonly selections: (readonly number[])[] = [];
  readonly pages: number[] = [];
}

describe('NxsViewerPagesComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const thumbs = (): HTMLButtonElement[] => [
    ...el().querySelectorAll<HTMLButtonElement>('.nxs-viewer-pages__thumb'),
  ];
  const thumb = (n: number): HTMLButtonElement => thumbs()[n - 1];
  const click = (n: number, init: MouseEventInit = {}): void => {
    thumb(n).dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
  };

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

  it('is a column named "Pages", and takes the name it is given unless it shows nothing', async () => {
    const column = el().querySelector('aside');
    expect(column?.getAttribute('aria-label')).toBe('Pages');

    host.label.set('Pages of Invoice.pdf');
    await render();
    expect(column?.getAttribute('aria-label')).toBe('Pages of Invoice.pdf');

    host.label.set(' ​ ');
    await render();
    expect(column?.getAttribute('aria-label')).toBe('Pages');
  });

  it('shows one thumbnail per page, each named "Go to page N" and numbered', () => {
    expect(thumbs().map((node) => node.getAttribute('aria-label'))).toEqual([
      'Go to page 1',
      'Go to page 2',
      'Go to page 3',
      'Go to page 4',
      'Go to page 5',
      'Go to page 6',
    ]);
    expect(thumbs().map((node) => node.textContent?.trim())).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
  });

  it('treats a broken page count as one page', async () => {
    host.pageCount.set(Number.NaN);
    await render();
    expect(thumbs()).toHaveLength(1);
  });

  it('marks the page on screen as current', async () => {
    expect(thumbs().map((node) => node.getAttribute('aria-current'))).toEqual([
      null,
      null,
      'true',
      null,
      null,
      null,
    ]);
    host.page.set(5);
    await render();
    expect(thumb(5).getAttribute('aria-current')).toBe('true');
    expect(thumb(3).getAttribute('aria-current')).toBeNull();
  });

  it('shows the selected pages as pressed', async () => {
    host.selected.set([2, 5]);
    await render();
    expect(thumbs().map((node) => node.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'true',
      'false',
    ]);
    expect(thumb(2).classList).toContain('nxs-viewer-pages__thumb--selected');
    expect(thumb(1).classList).not.toContain('nxs-viewer-pages__thumb--selected');
  });

  it('selects one page and asks to go to it on a plain click', () => {
    click(5);
    expect(host.selections).toEqual([[5]]);
    expect(host.pages).toEqual([5]);
  });

  it('toggles a page with Ctrl or Cmd, without moving', () => {
    click(5, { ctrlKey: true });
    click(1, { metaKey: true });
    expect(host.selections).toEqual([
      [3, 5],
      [1, 3],
    ]);
    expect(host.pages).toEqual([]);
  });

  it('toggles a page from the keyboard with Ctrl or Cmd plus Enter or Space, without moving', () => {
    const press = (n: number, init: KeyboardEventInit): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      thumb(n).dispatchEvent(event);
      return event;
    };
    const pressed = [
      press(5, { key: 'Enter', ctrlKey: true }),
      press(1, { key: ' ', ctrlKey: true }),
      press(6, { key: 'Enter', metaKey: true }),
    ];
    expect(host.selections).toEqual([
      [3, 5],
      [1, 3],
      [3, 6],
    ]);
    expect(host.pages).toEqual([]);
    // The default is cancelled, so a browser that would also press the button cannot select twice.
    expect(pressed.map((event) => event.defaultPrevented)).toEqual([true, true, true]);
  });

  it('leaves other keys to the button, and ignores a held key repeating', () => {
    const press = (init: KeyboardEventInit): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      thumb(5).dispatchEvent(event);
      return event;
    };
    const plain = [
      press({ key: 'Enter' }),
      press({ key: ' ' }),
      press({ key: 'a', ctrlKey: true }),
    ];
    expect(plain.map((event) => event.defaultPrevented)).toEqual([false, false, false]);
    expect(host.selections).toEqual([]);

    const held = press({ key: 'Enter', ctrlKey: true, repeat: true });
    expect(held.defaultPrevented).toBe(true);
    expect(host.selections).toEqual([]);
  });

  it('keeps the last selected page on Ctrl click', () => {
    click(3, { ctrlKey: true });
    expect(host.selections).toEqual([[3]]);
  });

  it('selects the range from the page on screen with Shift, without moving', () => {
    click(6, { shiftKey: true });
    click(1, { shiftKey: true });
    expect(host.selections).toEqual([
      [3, 4, 5, 6],
      [1, 2, 3],
    ]);
    expect(host.pages).toEqual([]);
  });

  it('turns each sheet by its own page rotation', async () => {
    host.rotations.set(
      new Map([
        [2, 90],
        [4, 270],
      ]),
    );
    await render();
    const turns = thumbs().map(
      (node) => (node.querySelector('.nxs-viewer-pages__sheet') as HTMLElement).style.rotate,
    );
    expect(turns).toEqual(['0deg', '90deg', '0deg', '270deg', '0deg', '0deg']);
  });

  it('leaves each sheet empty without a thumbnail template', () => {
    const sheet = thumb(1).querySelector('.nxs-viewer-pages__sheet');
    expect(sheet?.children).toHaveLength(0);
  });

  it('renders the host template in each sheet, with its page', async () => {
    host.withTemplate.set(true);
    await render();
    expect([...el().querySelectorAll('.host-thumb')].map((node) => node.textContent)).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
      'p6',
    ]);
  });

  it('can be driven without a pointer', () => {
    const column = fixture.debugElement.children[0].componentInstance as NxsViewerPagesComponent;
    column.select(2);
    column.select(4, 'toggle');
    expect(host.selections).toEqual([[2], [3, 4]]);
    expect(host.pages).toEqual([2]);
  });
});
