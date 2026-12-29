import {
  Component,
  provideZonelessChangeDetection,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ScrollDispatcher } from '@angular/cdk/scrolling';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NxsDetailsPanelComponent, type NxsDetailsPanelTab } from './details-panel.component';

const TABS: readonly NxsDetailsPanelTab[] = [
  { id: 'properties', label: 'Properties' },
  { id: 'comments', label: 'Comments' },
  { id: 'activity', label: 'Activity' },
];

@Component({
  standalone: true,
  imports: [NxsDetailsPanelComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-details-panel
      [heading]="heading()"
      [titleLines]="titleLines()"
      [label]="label()"
      [tabs]="tabs()"
      [closeLabel]="closeLabel()"
      [closable]="closable()"
      [tabsDisabled]="tabsDisabled()"
      [(selected)]="selected"
      (closed)="closes = closes + 1"
    >
      @if (withSlots()) {
        <span nxsDetailsPanelIcon class="icon">icon</span>
      }
      @if (withSlots()) {
        <button nxsDetailsPanelActions class="edit" type="button">Edit</button>
      }
      <p class="body">{{ selected() }} body</p>
    </nxs-details-panel>
  `,
})
class HostComponent {
  readonly heading = signal('Quarterly report.pdf');
  readonly titleLines = signal<number | null>(null);
  readonly label = signal('');
  readonly tabs = signal<readonly NxsDetailsPanelTab[]>(TABS);
  readonly closeLabel = signal('');
  readonly selected = signal('properties');
  readonly closable = signal(true);
  readonly tabsDisabled = signal(false);
  readonly withSlots = signal(false);
  closes = 0;
}

describe('NxsDetailsPanelComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const panel = (): HTMLElement => el().querySelector('nxs-details-panel') as HTMLElement;
  const tabs = (): HTMLButtonElement[] => [
    ...el().querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  const tabpanel = (): HTMLElement => el().querySelector('[role="tabpanel"]') as HTMLElement;
  const close = (): HTMLButtonElement =>
    el().querySelector('.nxs-details-panel__close') as HTMLButtonElement;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function press(target: HTMLElement, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    await render();
  });

  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('is a complementary region named by its heading unless given a label', async () => {
    expect(panel().getAttribute('role')).toBe('complementary');
    expect(panel().getAttribute('aria-label')).toBe('Quarterly report.pdf');
    host.label.set('Document properties');
    await render();
    expect(panel().getAttribute('aria-label')).toBe('Document properties');
  });

  it('registers its scrolling body with the CDK, so an overlay opened inside follows its scroll', () => {
    // A suggestion list or menu opened in a section repositions only on scrolls the CDK hears.
    const containers = [...TestBed.inject(ScrollDispatcher).scrollContainers.keys()].map(
      (scrollable) => scrollable.getElementRef().nativeElement,
    );
    expect(containers).toContain(tabpanel());
  });

  it('stops a wrapping heading at titleLines, with the full name as its tooltip (NXSAT-939 F2)', async () => {
    fixture.componentInstance.titleLines.set(2);
    await render();
    const title = el().querySelector<HTMLElement>('.nxs-details-panel__title')!;
    expect(title.classList).toContain('nxs-details-panel__title--clamped');
    expect(title.style.getPropertyValue('--_title-lines')).toBe('2');
    expect(title.getAttribute('title')).toBe('Quarterly report.pdf');
  });

  it('shows the heading and projects the body into the tab panel', () => {
    expect(el().querySelector('.nxs-details-panel__title')?.textContent?.trim()).toBe(
      'Quarterly report.pdf',
    );
    // The full name on hover, for a name cut short by the line limit (NXSAT-939, F2).
    expect(el().querySelector('.nxs-details-panel__title')?.getAttribute('title')).toBe(
      'Quarterly report.pdf',
    );
    // No line limit unless the host asks: the one-line title keeps its ellipsis.
    expect(el().querySelector('.nxs-details-panel__title--clamped')).toBeNull();
    expect(tabpanel().querySelector('.body')?.textContent).toContain('properties body');
  });

  it('marks the selected view as the selected tab and labels the panel by it', () => {
    const [properties, comments] = tabs();
    expect(properties.getAttribute('aria-selected')).toBe('true');
    expect(properties.tabIndex).toBe(0);
    expect(comments.getAttribute('aria-selected')).toBe('false');
    expect(comments.tabIndex).toBe(-1);
    expect(tabpanel().getAttribute('aria-labelledby')).toBe(properties.id);
    expect(properties.getAttribute('aria-controls')).toBe(tabpanel().id);
  });

  it('selects a view on click and writes it back', async () => {
    tabs()[1].click();
    await render();
    expect(host.selected()).toBe('comments');
    expect(tabs()[1].classList).toContain('nxs-details-panel__tab--active');
  });

  it('moves and selects with the arrow keys, wrapping, and jumps with Home and End', async () => {
    tabs()[0].focus();
    press(tabs()[0], 'ArrowRight');
    await render();
    expect(host.selected()).toBe('comments');
    expect(document.activeElement).toBe(tabs()[1]);
    press(tabs()[1], 'End');
    await render();
    expect(host.selected()).toBe('activity');
    press(tabs()[2], 'ArrowRight');
    await render();
    expect(host.selected()).toBe('properties');
    press(tabs()[0], 'ArrowLeft');
    await render();
    expect(host.selected()).toBe('activity');
    press(tabs()[2], 'Home');
    await render();
    expect(host.selected()).toBe('properties');
  });

  it('reverses the arrow keys right to left', async () => {
    panel().style.direction = 'rtl';
    press(tabs()[0], 'ArrowLeft');
    await render();
    expect(host.selected()).toBe('comments');
  });

  it('ignores other keys', async () => {
    press(tabs()[0], 'a');
    await render();
    expect(host.selected()).toBe('properties');
  });

  it('selects the first view when the selected one is not offered', async () => {
    host.tabs.set(TABS.filter((tab) => tab.id !== 'properties'));
    await render();
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs()[0].textContent?.trim()).toBe('Comments');
  });

  it('names the close button and reports it, leaving closing to the host', async () => {
    expect(close().getAttribute('aria-label')).toBe('Close details');
    close().click();
    expect(host.closes).toBe(1);
    host.closeLabel.set('Close panel');
    await render();
    expect(close().getAttribute('aria-label')).toBe('Close panel');
  });

  it('has no close button when the host has its own toggle', async () => {
    host.closable.set(false);
    await render();
    expect(close()).toBeNull();
  });

  it('pins the icon before the heading and the actions above the tab panel', async () => {
    const icon = (): HTMLElement => el().querySelector('.nxs-details-panel__icon') as HTMLElement;
    const actions = (): HTMLElement =>
      el().querySelector('.nxs-details-panel__actions') as HTMLElement;
    expect(icon().children.length).toBe(0);
    expect(actions().children.length).toBe(0);
    host.withSlots.set(true);
    await render();
    expect(icon().querySelector('.icon')).not.toBeNull();
    expect(actions().querySelector('.edit')).not.toBeNull();
    expect(tabpanel().querySelector('.edit')).toBeNull();
    expect(
      icon().compareDocumentPosition(el().querySelector('.nxs-details-panel__title') as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('disables every tab, keeping the selection, and ignores clicks and keys meanwhile', async () => {
    host.tabsDisabled.set(true);
    await render();
    expect(tabs().every((tab) => tab.disabled)).toBe(true);
    tabs()[1].click();
    press(tabs()[0], 'ArrowRight');
    await render();
    expect(host.selected()).toBe('properties');
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    host.tabsDisabled.set(false);
    await render();
    tabs()[1].click();
    await render();
    expect(host.selected()).toBe('comments');
  });

  it('marks itself scrolled while the body is scrolled, and reads it again on a view change', async () => {
    expect(panel().classList).not.toContain('nxs-details-panel--scrolled');
    tabpanel().scrollTop = 40;
    // jsdom has no layout, so the scroll position is set by hand and stays set.
    Object.defineProperty(tabpanel(), 'scrollTop', { configurable: true, get: () => 40 });
    tabpanel().dispatchEvent(new Event('scroll'));
    await render();
    expect(panel().classList).toContain('nxs-details-panel--scrolled');
    Object.defineProperty(tabpanel(), 'scrollTop', { configurable: true, get: () => 0 });
    tabs()[1].click();
    await render();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await render();
    expect(panel().classList).not.toContain('nxs-details-panel--scrolled');
  });
});
