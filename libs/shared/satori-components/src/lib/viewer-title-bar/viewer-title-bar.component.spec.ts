import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { NxsBreadcrumbsComponent } from '../breadcrumbs/breadcrumbs.component';
import { NxsDocTypeIconComponent } from '../doc-type-icon/doc-type-icon.component';
import type { NxsToolbarAction } from '../document-toolbar/document-toolbar.component';
import type { NxsBreadcrumbItem } from '../primitives';
import { NxsViewerTitleBarComponent } from './viewer-title-bar.component';

/** The viewer's actions as the host passes them: the order and groups of the prototype's bar. */
const ACTIONS: readonly NxsToolbarAction[] = [
  { id: 'viewer.fullscreen', label: 'Full screen', icon: 'fullscreen', group: 'screen' },
  { id: 'viewer.copy-link', label: 'Copy link', icon: 'url', group: 'file' },
  { id: 'viewer.download', label: 'Download', icon: 'download', group: 'file' },
  { id: 'viewer.print', label: 'Print', icon: 'printer', group: 'file' },
  {
    id: 'viewer.properties',
    label: 'Properties',
    icon: 'thumbnails',
    iconRotation: 270,
    group: 'panel',
    pressed: false,
  },
  { id: 'viewer.move', label: 'Move', icon: 'drive_file_move', overflow: true, group: 'edit' },
  { id: 'viewer.delete', label: 'Delete', icon: 'delete', overflow: true, group: 'remove' },
];

const NARROW_OVERFLOW = ['viewer.fullscreen', 'viewer.copy-link', 'viewer.print'];

@Component({
  standalone: true,
  imports: [NxsViewerTitleBarComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (shown()) {
      <nxs-viewer-title-bar
        [location]="location()"
        [name]="name()"
        [docType]="docType()"
        [canPrevious]="canPrevious()"
        [canNext]="canNext()"
        [fileSteps]="fileSteps()"
        [closable]="closable()"
        [actions]="actions()"
        [overflowWhenNarrow]="overflowWhenNarrow()"
        [label]="label()"
        (previousFile)="previous = previous + 1"
        (nextFile)="next = next + 1"
        (selected)="chosen.push($event)"
        (closePreview)="closed = closed + 1"
        (locationFollowed)="followed = followed + 1"
      />
    }
  `,
})
class HostComponent {
  readonly shown = signal(true);
  readonly location = signal<readonly (string | NxsBreadcrumbItem)[]>([
    'Domain',
    'Workspaces',
    'Marketing',
  ]);
  readonly name = signal('Q3 report.pdf');
  readonly docType = signal('File');
  readonly canPrevious = signal(true);
  readonly canNext = signal(true);
  readonly fileSteps = signal(true);
  readonly closable = signal(true);
  readonly actions = signal<readonly NxsToolbarAction[]>(ACTIONS);
  readonly overflowWhenNarrow = signal<readonly string[]>(NARROW_OVERFLOW);
  readonly label = signal('');
  readonly chosen: NxsToolbarAction[] = [];
  previous = 0;
  next = 0;
  closed = 0;
  followed = 0;
}

describe('NxsViewerTitleBarComponent', () => {
  const OriginalResizeObserver = globalThis.ResizeObserver;
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  /** Reports the bar's width to its observer, as a browser does on a resize. */
  let resize: ((width: number) => void) | null;
  let observing: boolean;
  /** What `getBoundingClientRect` reports for the bar before the first resize. */
  let initialWidth: number;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const bar = (): HTMLElement => el().querySelector('nxs-viewer-title-bar') as HTMLElement;
  const q = <T extends HTMLElement>(selector: string): T | null => el().querySelector<T>(selector);
  const button = (name: string): HTMLButtonElement =>
    q<HTMLButtonElement>(`.nxs-viewer-title-bar__${name}`)!;
  const action = (id: string): HTMLButtonElement | null =>
    q<HTMLButtonElement>(`.nxs-document-toolbar__action[data-action-id="${id}"]`);
  /** The name a button's content or aria-label gives it, minus what is hidden from readers. */
  const nameOf = (node: Element): string => {
    const label = node.getAttribute('aria-label');
    if (label) return label;
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
    return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  };
  /** The actions area, control by control, `|` for a divider. */
  const actionsRow = (): string[] => {
    const row: string[] = [];
    const area = q('.nxs-viewer-title-bar__actions')!;
    for (const node of area.querySelectorAll(
      '.nxs-document-toolbar__group > button, .nxs-document-toolbar__group > mat-divider, .nxs-viewer-title-bar__close',
    )) {
      row.push(node.tagName === 'MAT-DIVIDER' ? '|' : nameOf(node));
    }
    return row;
  };
  const tooltipOf = (node: Element): string => {
    const match = fixture.debugElement
      .queryAll(By.directive(MatTooltip))
      .find((debug) => debug.nativeElement === node);
    if (!match) throw new Error('no tooltip on that element');
    return match.injector.get(MatTooltip).message;
  };
  const iconOf = (node: Element): string | undefined =>
    fixture.debugElement
      .queryAll(By.directive(MatIcon))
      .find((debug) => node.contains(debug.nativeElement))
      ?.injector.get(MatIcon).svgIcon;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function widthIs(width: number): Promise<void> {
    resize?.(width);
    await render();
  }

  beforeEach(async () => {
    resize = null;
    observing = false;
    initialWidth = 1280;
    // Only the bar's own observer is driven; the location's breadcrumbs observe themselves too.
    globalThis.ResizeObserver = class implements ResizeObserver {
      private watchesBar = false;
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element): void {
        if (target.tagName !== 'NXS-VIEWER-TITLE-BAR') return;
        this.watchesBar = true;
        observing = true;
        resize = (width) =>
          this.callback(
            [{ contentRect: { width } as DOMRectReadOnly } as ResizeObserverEntry],
            this,
          );
      }
      unobserve(): void {
        /* nothing to stop */
      }
      disconnect(): void {
        if (!this.watchesBar) return;
        observing = false;
        resize = null;
      }
    };
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.tagName === 'NXS-VIEWER-TITLE-BAR'
        ? ({ width: initialWidth } as DOMRect)
        : rect.call(this);
    });
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  afterEach(() => {
    globalThis.ResizeObserver = OriginalResizeObserver;
    vi.restoreAllMocks();
  });

  describe('file location', () => {
    it('is a navigation landmark named "File location"', () => {
      expect(q('nav')?.getAttribute('aria-label')).toBe('File location');
    });

    it('shows folders given as text as plain text, outermost first, not as links', () => {
      const nav = q('nav')!;
      expect(nav.querySelectorAll('a')).toHaveLength(0);
      expect(
        [...nav.querySelectorAll('.nxs-breadcrumbs__text')].map((node) => node.textContent?.trim()),
      ).toEqual(['Domain', 'Workspaces', 'Marketing']);
    });

    it('links a folder given with a router link, and says when that link is followed', async () => {
      host.location.set([
        { label: '…' },
        { label: 'Claims', routerLink: '/browse/default-domain/Claims' },
      ]);
      await render();
      const nav = q('nav')!;
      const links = [...nav.querySelectorAll('a')];
      expect(links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
        ['Claims', '/browse/default-domain/Claims'],
      ]);
      expect(
        [...nav.querySelectorAll('.nxs-breadcrumbs__text')].map((node) => node.textContent?.trim()),
      ).toContain('…');

      nav.querySelector<HTMLElement>('.nxs-breadcrumbs__text')!.click();
      expect(host.followed).toBe(0);
      // Opened in another tab: the viewer here stays open.
      links[0].dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }),
      );
      expect(host.followed).toBe(0);
      links[0].click();
      expect(host.followed).toBe(1);
    });

    it('names the "…" of a folded path "Show hidden levels"', () => {
      const crumbs = fixture.debugElement
        .query(By.directive(NxsBreadcrumbsComponent))
        .injector.get(NxsBreadcrumbsComponent);
      expect(crumbs.moreLabel()).toBe('Show hidden levels');
    });

    it('drops blank folder names, and draws no landmark for a file with no location', async () => {
      host.location.set(['Domain', '  ', '​', 'Marketing']);
      await render();
      expect(
        [...q('nav')!.querySelectorAll('.nxs-breadcrumbs__text')].map((node) =>
          node.textContent?.trim(),
        ),
      ).toEqual(['Domain', 'Marketing']);

      host.location.set([]);
      await render();
      expect(q('nav')).toBeNull();
      // The column stays, so the title stays centred.
      expect(q('.nxs-viewer-title-bar__location')).not.toBeNull();
    });
  });

  describe('title', () => {
    it('is Previous file, the type icon, the name as a heading and Next file, in that order', () => {
      const title = q('.nxs-viewer-title-bar__title')!;
      expect(
        [...title.children].map((node) => {
          if (node.tagName === 'NXS-DOC-TYPE-ICON') return 'icon';
          if (node.tagName === 'H2') return `h2 ${node.textContent?.trim()}`;
          return nameOf(node);
        }),
      ).toEqual(['Previous file', 'icon', 'h2 Q3 report.pdf', 'Next file']);
      expect(tooltipOf(button('previous'))).toBe('Previous file');
      expect(tooltipOf(button('next'))).toBe('Next file');
      expect(iconOf(button('previous'))).toBe('chevron_left');
      expect(iconOf(button('next'))).toBe('chevron_right');
    });

    it("shows the icon of the file's type, decorative beside the name", async () => {
      const icon = (): NxsDocTypeIconComponent =>
        fixture.debugElement
          .query(By.directive(NxsDocTypeIconComponent))
          .injector.get(NxsDocTypeIconComponent);
      expect(icon().type()).toBe('File');
      expect(icon().label()).toBe('');
      host.docType.set('Picture');
      await render();
      expect(icon().type()).toBe('Picture');
    });

    it('gives the full name in a title, since a long one is cut short', () => {
      expect(q('h2')?.getAttribute('title')).toBe('Q3 report.pdf');
    });

    it('heads a file with no name "Document preview" rather than an empty heading', async () => {
      for (const blank of ['', '   ', '​']) {
        host.name.set(blank);
        await render();
        expect(q('h2')?.textContent?.trim()).toBe('Document preview');
        expect(q('h2')?.hasAttribute('title')).toBe(false);
      }
    });

    it('asks for the previous and next file', () => {
      button('previous').click();
      button('next').click();
      expect([host.previous, host.next]).toEqual([1, 1]);
    });

    it('disables Previous at the first file and Next at the last, and emits nothing then', async () => {
      host.canPrevious.set(false);
      await render();
      expect(button('previous').disabled).toBe(true);
      expect(button('next').disabled).toBe(false);
      button('previous').click();
      expect(host.previous).toBe(0);

      host.canPrevious.set(true);
      host.canNext.set(false);
      await render();
      expect(button('previous').disabled).toBe(false);
      expect(button('next').disabled).toBe(true);
      button('next').click();
      expect(host.next).toBe(0);
    });

    it('draws no Close preview for a viewer that does not close, and keeps the actions (NXSAT-931)', async () => {
      host.closable.set(false);
      await render();
      // Load-bearing: before this the bar always drew it.
      expect(q('.nxs-viewer-title-bar__close')).toBeNull();
      expect(q('nxs-document-toolbar')).not.toBeNull();

      host.closable.set(true);
      await render();
      expect(q('.nxs-viewer-title-bar__close')).not.toBeNull();
    });

    it('draws no Previous or Next file for a viewer of one file, and keeps the name (NXSAT-931)', async () => {
      host.fileSteps.set(false);
      await render();
      // Load-bearing: before NXSAT-931 the bar always drew both, disabled at best.
      expect(q('.nxs-viewer-title-bar__previous')).toBeNull();
      expect(q('.nxs-viewer-title-bar__next')).toBeNull();
      expect(q('h2')?.textContent?.trim()).toBe('Q3 report.pdf');

      host.fileSteps.set(true);
      await render();
      expect(q('.nxs-viewer-title-bar__previous')).not.toBeNull();
      expect(q('.nxs-viewer-title-bar__next')).not.toBeNull();
    });

    it('disables both while the host says so, as it does while properties are edited', async () => {
      host.canPrevious.set(false);
      host.canNext.set(false);
      await render();
      expect([button('previous').disabled, button('next').disabled]).toEqual([true, true]);
    });

    it('draws neither Previous nor Next for a file on its own, and draws them again for several', async () => {
      host.stepping.set(false);
      await render();
      expect(q('.nxs-viewer-title-bar__previous')).toBeNull();
      expect(q('.nxs-viewer-title-bar__next')).toBeNull();
      // The name is still the heading, with its type icon before it.
      expect(q('h2')?.textContent?.trim()).toBe('Q3 report.pdf');
      expect(q('.nxs-viewer-title-bar__type')).not.toBeNull();

      host.stepping.set(true);
      await render();
      expect([button('previous').disabled, button('next').disabled]).toEqual([false, false]);
    });

    it('handles no arrow keys: Left and Right are the viewer shell’s', () => {
      for (const target of [bar(), button('previous'), button('next'), q('h2')!]) {
        for (const key of ['ArrowLeft', 'ArrowRight']) {
          target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        }
      }
      expect([host.previous, host.next]).toEqual([0, 0]);
    });
  });

  describe('actions', () => {
    it('draws the host’s actions in order, with a divider where the group changes, then Close preview', () => {
      expect(actionsRow()).toEqual([
        'Full screen',
        '|',
        'Copy link',
        'Download',
        'Print',
        '|',
        'Properties',
        'More actions',
        'Close preview',
      ]);
    });

    it('puts Close preview after the toolbar, outside its group', () => {
      const close = button('close');
      expect(close.closest('[role="group"]')).toBeNull();
      expect(
        q('nxs-document-toolbar')!.compareDocumentPosition(close) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(iconOf(close)).toBe('x_large');
      expect(tooltipOf(close)).toBe('Close preview');
    });

    it('names the actions group "Viewer actions" unless it is given a name', async () => {
      const group = (): Element => q('nxs-document-toolbar [role="group"]')!;
      expect(group().getAttribute('aria-label')).toBe('Viewer actions');
      host.label.set('Actions for Q3 report.pdf');
      await render();
      expect(group().getAttribute('aria-label')).toBe('Actions for Q3 report.pdf');
      host.label.set('​');
      await render();
      expect(group().getAttribute('aria-label')).toBe('Viewer actions');
    });

    it('shows Properties as a pressed toggle with its turned icon, as the host says', async () => {
      const properties = (): HTMLButtonElement => action('viewer.properties')!;
      expect(properties().getAttribute('aria-pressed')).toBe('false');
      expect(iconOf(properties())).toBe('thumbnails');
      expect(properties().querySelector('mat-icon')?.getAttribute('style')).toContain(
        'rotate(270deg)',
      );
      host.actions.set(
        ACTIONS.map((entry) =>
          entry.id === 'viewer.properties' ? { ...entry, pressed: true } : entry,
        ),
      );
      await render();
      expect(properties().getAttribute('aria-pressed')).toBe('true');
    });

    it('emits the action the user ran, as the host gave it, and Close preview on its own', () => {
      action('viewer.copy-link')!.click();
      action('viewer.properties')!.click();
      expect(host.chosen).toEqual([ACTIONS[1], ACTIONS[4]]);
      button('close').click();
      expect(host.closed).toBe(1);
      expect(host.chosen).toHaveLength(2);
    });

    it('puts the overflow actions in the More actions menu, with their own dividers', async () => {
      q<HTMLButtonElement>('.nxs-document-toolbar__more')!.click();
      await render();
      const items = [...document.querySelectorAll('.nxs-document-toolbar__menu [role="menuitem"]')];
      expect(items.map((item) => item.getAttribute('data-action-id'))).toEqual([
        'viewer.move',
        'viewer.delete',
      ]);
      expect(document.querySelectorAll('.nxs-document-toolbar__menu-divider')).toHaveLength(1);
      (items[1] as HTMLButtonElement).click();
      expect(host.chosen.at(-1)).toBe(ACTIONS[6]);
    });

    it('draws only the bar’s own Close preview when the host gives no actions', async () => {
      host.actions.set([]);
      await render();
      expect(actionsRow()).toEqual(['Close preview']);
    });
  });

  describe('narrow', () => {
    it('stays wide above 720px and turns narrow at 720px or less', async () => {
      expect(bar().classList).not.toContain('nxs-viewer-title-bar--narrow');
      await widthIs(721);
      expect(bar().classList).not.toContain('nxs-viewer-title-bar--narrow');
      await widthIs(720);
      expect(bar().classList).toContain('nxs-viewer-title-bar--narrow');
      await widthIs(375);
      expect(bar().classList).toContain('nxs-viewer-title-bar--narrow');
    });

    it('starts narrow when the bar is first drawn narrow, before any resize', async () => {
      initialWidth = 375;
      host.shown.set(false);
      await render();
      host.shown.set(true);
      await render();
      expect(bar().classList).toContain('nxs-viewer-title-bar--narrow');
    });

    it('is not narrow while the bar has no width yet', async () => {
      await widthIs(0);
      expect(bar().classList).not.toContain('nxs-viewer-title-bar--narrow');
    });

    it('hides the file location', async () => {
      await widthIs(375);
      expect(q('nav')).toBeNull();
    });

    it('moves the listed actions from the row into the menu, and draws no divider in the row', async () => {
      await widthIs(375);
      expect(actionsRow()).toEqual(['Download', 'Properties', 'More actions', 'Close preview']);
      expect(action('viewer.fullscreen')).toBeNull();
      expect(action('viewer.copy-link')).toBeNull();
      expect(action('viewer.print')).toBeNull();
    });

    it('keeps every moved action reachable from More actions, first, with the menu’s dividers', async () => {
      await widthIs(375);
      q<HTMLButtonElement>('.nxs-document-toolbar__more')!.click();
      await render();
      const items = [...document.querySelectorAll('.nxs-document-toolbar__menu [role="menuitem"]')];
      expect(items.map((item) => item.getAttribute('data-action-id'))).toEqual([
        'viewer.fullscreen',
        'viewer.copy-link',
        'viewer.print',
        'viewer.move',
        'viewer.delete',
      ]);
      // screen | file | edit | remove: the moved entries keep their groups in the menu.
      expect(document.querySelectorAll('.nxs-document-toolbar__menu-divider')).toHaveLength(3);
      (items[1] as HTMLButtonElement).click();
      expect(host.chosen.at(-1)?.id).toBe('viewer.copy-link');
    });

    it('emits the host’s own action objects while narrow, moved or left in the row', async () => {
      await widthIs(375);
      action('viewer.download')!.click();
      expect(host.chosen.at(-1)).toBe(ACTIONS[2]);
      q<HTMLButtonElement>('.nxs-document-toolbar__more')!.click();
      await render();
      document
        .querySelector<HTMLButtonElement>(
          '.nxs-document-toolbar__menu [data-action-id="viewer.copy-link"]',
        )!
        .click();
      expect(host.chosen.at(-1)).toBe(ACTIONS[1]);
    });

    it('moves only what the host lists', async () => {
      host.overflowWhenNarrow.set([]);
      await widthIs(375);
      expect(action('viewer.fullscreen')).not.toBeNull();
      expect(action('viewer.print')).not.toBeNull();
      host.overflowWhenNarrow.set(['viewer.unknown']);
      await render();
      expect(actionsRow()).toEqual([
        'Full screen',
        'Copy link',
        'Download',
        'Print',
        'Properties',
        'More actions',
        'Close preview',
      ]);
    });

    it('gives the file-type icon’s room to the name at 360px or narrower', async () => {
      await widthIs(375);
      expect(q('nxs-doc-type-icon')).not.toBeNull();
      await widthIs(360);
      expect(bar().classList).toContain('nxs-viewer-title-bar--compact');
      expect(q('nxs-doc-type-icon')).toBeNull();
      await widthIs(720);
      expect(q('nxs-doc-type-icon')).not.toBeNull();
    });

    it('keeps the title, Previous, Next and Close preview', async () => {
      await widthIs(375);
      expect(q('h2')?.textContent?.trim()).toBe('Q3 report.pdf');
      expect([button('previous'), button('next'), button('close')].every(Boolean)).toBe(true);
    });

    it('brings everything back when the bar grows wide again', async () => {
      await widthIs(375);
      await widthIs(1280);
      expect(q('nav')).not.toBeNull();
      expect(actionsRow()).toHaveLength(9);
    });

    it('stops watching its width when destroyed', async () => {
      expect(observing).toBe(true);
      host.shown.set(false);
      await render();
      expect(observing).toBe(false);
    });
  });
});
