import {
  Component,
  provideZonelessChangeDetection,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';

import { NxsDocumentToolbarComponent, type NxsToolbarAction } from './document-toolbar.component';

const ACTIONS: readonly NxsToolbarAction[] = [
  { id: 'app.toolbar.edit', label: 'Edit', icon: 'edit' },
  {
    id: 'app.toolbar.unlock',
    label: 'Unlock',
    icon: 'lock',
    tooltip: 'Locked by Jane on May 3, 2026',
    active: true,
  },
  { id: 'app.toolbar.delete', label: 'Delete', icon: 'delete', disabled: true },
  { id: 'app.toolbar.export', label: 'Export', icon: 'download', overflow: true },
  {
    id: 'app.toolbar.publish',
    label: 'Publish document',
    overflow: true,
    disabled: true,
    tooltip: 'Create a version first',
  },
];

@Component({
  standalone: true,
  imports: [NxsDocumentToolbarComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-document-toolbar
      [actions]="actions()"
      [label]="label()"
      [moreLabel]="moreLabel()"
      [targetName]="targetName()"
      (selected)="chosen.push($event.id)"
    >
      <button type="button" class="projected">Classify</button>
    </nxs-document-toolbar>
  `,
})
class HostComponent {
  readonly actions = signal<readonly NxsToolbarAction[]>(ACTIONS);
  readonly label = signal('');
  readonly moreLabel = signal('');
  readonly targetName = signal('');
  readonly chosen: string[] = [];
}

describe('NxsDocumentToolbarComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const inline = (id: string): HTMLButtonElement | null =>
    el().querySelector(`.nxs-document-toolbar__action[data-action-id="${id}"]`);
  const more = (): HTMLButtonElement | null => el().querySelector('.nxs-document-toolbar__more');
  /** The name a button's content gives it, minus what is hidden from assistive technology. */
  const nameOf = (button: Element | null): string => {
    if (!button) throw new Error('no such button');
    const copy = button.cloneNode(true) as Element;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
    return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  };
  const menuItem = (id: string): HTMLButtonElement | null =>
    document.querySelector(`[role="menuitem"][data-action-id="${id}"]`);
  const tooltipOf = (node: Element | null): MatTooltip => {
    const match = fixture.debugElement
      .queryAll(By.directive(MatTooltip))
      .find((debug) => debug.nativeElement === node);
    if (!match) throw new Error('no tooltip on that element');
    return match.injector.get(MatTooltip);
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

  afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((n) => n.remove()));

  it('puts inline entries in the row and overflow entries only behind the menu', () => {
    expect(inline('app.toolbar.edit')).not.toBeNull();
    expect(inline('app.toolbar.unlock')).not.toBeNull();
    expect(inline('app.toolbar.export')).toBeNull();
    expect(more()).not.toBeNull();
  });

  it('names each icon button by its label and shows the tooltip it was given, else the label', () => {
    expect(nameOf(inline('app.toolbar.edit'))).toBe('Edit');
    expect(tooltipOf(inline('app.toolbar.edit')).message).toBe('Edit');
    expect(tooltipOf(inline('app.toolbar.unlock')).message).toBe('Locked by Jane on May 3, 2026');
  });

  it('carries what the tooltip adds into the name, so the keyboard hears the lock owner', () => {
    expect(nameOf(inline('app.toolbar.unlock'))).toBe('Unlock. Locked by Jane on May 3, 2026');
  });

  it('names icon buttons with text rather than aria-label, and hides the icon ligature (WCAG 2.5.3)', () => {
    for (const button of Array.from(el().querySelectorAll('.nxs-document-toolbar__action'))) {
      expect(button.hasAttribute('aria-label')).toBe(false);
      expect(button.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
    }
    expect(more()?.hasAttribute('aria-label')).toBe(false);
    expect(more()?.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('does not repeat a tooltip that only restates the label', async () => {
    host.actions.set([{ id: 'x', label: 'Share', icon: 'share', tooltip: 'Share' }]);
    await render();
    expect(nameOf(inline('x'))).toBe('Share');
  });

  it('treats a blank tooltip as absent rather than rendering an empty bubble', async () => {
    host.actions.set([{ id: 'x', label: 'Share', icon: 'share', tooltip: '   ' }]);
    await render();
    expect(tooltipOf(inline('x')).message).toBe('Share');
  });

  it('highlights an active entry', () => {
    expect(inline('app.toolbar.unlock')?.classList).toContain(
      'nxs-document-toolbar__action--active',
    );
    expect(inline('app.toolbar.edit')?.classList).not.toContain(
      'nxs-document-toolbar__action--active',
    );
  });

  it('emits the entry the user ran', () => {
    inline('app.toolbar.edit')?.click();
    expect(host.chosen).toEqual(['app.toolbar.edit']);
  });

  it('keeps a disabled inline entry focusable for its tooltip but refuses its click', () => {
    const button = inline('app.toolbar.delete');
    expect(button?.disabled).toBe(false);
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    button?.click();
    expect(host.chosen).toEqual([]);
  });

  it('lists overflow entries in the menu, with their tooltip only when they carry one', async () => {
    more()?.click();
    await render();
    expect(menuItem('app.toolbar.export')?.textContent).toContain('Export');
    expect(menuItem('app.toolbar.publish')?.disabled).toBe(true);
    const tips = fixture.debugElement.queryAll(By.directive(MatTooltip));
    expect(tips.length).toBeGreaterThan(0);
    menuItem('app.toolbar.export')?.click();
    expect(host.chosen).toEqual(['app.toolbar.export']);
  });

  it('labels the group and the menu button with its own English when the host passes none', () => {
    const group = el().querySelector('[role="group"]');
    expect(group?.getAttribute('aria-label')).toBe('Document actions');
    expect(nameOf(more())).toBe('More actions');
    expect(tooltipOf(more()).message).toBe('More actions');
  });

  it('uses the labels the host passes, trimmed', async () => {
    host.label.set('  File actions ');
    host.moreLabel.set(' More ');
    await render();
    expect(el().querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('File actions');
    expect(nameOf(more())).toBe('More');
  });

  it('drops the menu button when nothing overflows, rather than opening an empty menu', async () => {
    host.actions.set(ACTIONS.filter((action) => !action.overflow));
    await render();
    expect(more()).toBeNull();
  });

  it('shows the label as text when an inline entry has no icon', async () => {
    host.actions.set([{ id: 'x', label: 'Share' }]);
    await render();
    expect(inline('x')?.textContent?.trim()).toBe('Share');
  });

  it('keeps a text entry named by its visible label, followed by what the tooltip adds', async () => {
    host.actions.set([{ id: 'x', label: 'Share', tooltip: 'Shared with 3 people' }]);
    await render();
    expect(nameOf(inline('x'))).toBe('Share. Shared with 3 people');
    expect(nameOf(inline('x')).startsWith('Share')).toBe(true);
  });

  describe('toggles', () => {
    const TOGGLES: readonly NxsToolbarAction[] = [
      { id: 'app.toolbar.details', label: 'Show details', icon: 'side_panel', pressed: true },
      { id: 'app.toolbar.preview', label: 'Preview', icon: 'eye', pressed: false },
      { id: 'app.toolbar.edit', label: 'Edit', icon: 'edit' },
      {
        id: 'app.toolbar.filmstrip',
        label: 'Filmstrip',
        icon: 'filmstrip',
        pressed: true,
        disabled: true,
      },
      { id: 'app.toolbar.unlock', label: 'Unlock', icon: 'lock', active: true },
      { id: 'app.toolbar.subscribe', label: 'Notify Me', overflow: true, pressed: true },
      { id: 'app.toolbar.favorite', label: 'Favourite', overflow: true, pressed: false },
      { id: 'app.toolbar.export', label: 'Export', overflow: true },
    ];
    const PRESSED = 'nxs-document-toolbar__action--pressed';
    const menuEntry = (id: string): HTMLButtonElement | null =>
      document.querySelector(`.mat-mdc-menu-panel [data-action-id="${id}"]`);

    beforeEach(async () => {
      host.actions.set(TOGGLES);
      await render();
    });

    it('announces a toggle as aria-pressed true or false, and a plain button not at all', () => {
      expect(inline('app.toolbar.details')?.getAttribute('aria-pressed')).toBe('true');
      expect(inline('app.toolbar.preview')?.getAttribute('aria-pressed')).toBe('false');
      expect(inline('app.toolbar.edit')?.hasAttribute('aria-pressed')).toBe(false);
    });

    it('draws only a toggle that is on as pressed', () => {
      expect(inline('app.toolbar.details')?.classList).toContain(PRESSED);
      expect(inline('app.toolbar.preview')?.classList).not.toContain(PRESSED);
      expect(inline('app.toolbar.edit')?.classList).not.toContain(PRESSED);
    });

    it('still announces a disabled toggle as pressed, and refuses its click', () => {
      const filmstrip = inline('app.toolbar.filmstrip');
      expect(filmstrip?.getAttribute('aria-pressed')).toBe('true');
      expect(filmstrip?.getAttribute('aria-disabled')).toBe('true');
      expect(filmstrip?.classList).toContain(PRESSED);
      filmstrip?.click();
      expect(host.chosen).toEqual([]);
    });

    it('emits the toggle as given and leaves flipping it to the host', async () => {
      inline('app.toolbar.details')?.click();
      await render();
      expect(host.chosen).toEqual(['app.toolbar.details']);
      expect(inline('app.toolbar.details')?.getAttribute('aria-pressed')).toBe('true');
      host.actions.set(
        TOGGLES.map((a) => (a.id === 'app.toolbar.details' ? { ...a, pressed: false } : a)),
      );
      await render();
      expect(inline('app.toolbar.details')?.getAttribute('aria-pressed')).toBe('false');
      expect(inline('app.toolbar.details')?.classList).not.toContain(PRESSED);
    });

    it('keeps active a colour only: not announced, not drawn pressed', () => {
      const unlock = inline('app.toolbar.unlock');
      expect(unlock?.classList).toContain('nxs-document-toolbar__action--active');
      expect(unlock?.hasAttribute('aria-pressed')).toBe(false);
      expect(unlock?.classList).not.toContain(PRESSED);
    });

    it('makes a toggle menu entry a checkbox item, checked by aria-checked and a check mark', async () => {
      more()?.click();
      await render();
      const on = menuEntry('app.toolbar.subscribe');
      const off = menuEntry('app.toolbar.favorite');
      const plain = menuEntry('app.toolbar.export');
      expect(on?.getAttribute('role')).toBe('menuitemcheckbox');
      expect(on?.getAttribute('aria-checked')).toBe('true');
      expect(on?.hasAttribute('aria-pressed')).toBe(false);
      expect(on?.querySelector('.nxs-document-toolbar__check')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(nameOf(on)).toBe('Notify Me');
      expect(off?.getAttribute('role')).toBe('menuitemcheckbox');
      expect(off?.getAttribute('aria-checked')).toBe('false');
      expect(off?.querySelector('.nxs-document-toolbar__check')).toBeNull();
      expect(plain?.getAttribute('role')).toBe('menuitem');
      expect(plain?.hasAttribute('aria-checked')).toBe(false);
      on?.click();
      expect(host.chosen).toEqual(['app.toolbar.subscribe']);
    });
  });

  describe('icon rotation', () => {
    const ROTATED: readonly NxsToolbarAction[] = [
      {
        id: 'app.header.showDetails',
        label: 'Show details',
        icon: 'thumbnails',
        iconRotation: 270,
        pressed: true,
      },
      { id: 'app.toolbar.edit', label: 'Edit', icon: 'edit', iconRotation: 0 },
      {
        id: 'app.header.details',
        label: 'Details',
        icon: 'thumbnails',
        iconRotation: 270,
        overflow: true,
        pressed: true,
      },
      { id: 'app.toolbar.share', label: 'Share', icon: 'share', overflow: true, iconRotation: 90 },
      { id: 'app.toolbar.export', label: 'Export', icon: 'download', overflow: true },
    ];
    const iconOf = (control: Element | null): HTMLElement | null =>
      control?.querySelector<HTMLElement>('mat-icon:not(.nxs-document-toolbar__check-icon)') ??
      null;
    const menuEntry = (id: string): HTMLButtonElement | null =>
      document.querySelector(`.mat-mdc-menu-panel [data-action-id="${id}"]`);

    beforeEach(async () => {
      host.actions.set(ROTATED);
      await render();
    });

    it('turns an inline icon by its rotation, and leaves an unrotated one as drawn', () => {
      expect(iconOf(inline('app.header.showDetails'))?.style.transform).toBe('rotate(270deg)');
      expect(iconOf(inline('app.toolbar.edit'))?.style.transform).toBe('');
    });

    it('turns a menu icon by its rotation, and never the check mark', async () => {
      more()?.click();
      await render();
      const details = menuEntry('app.header.details');
      expect(iconOf(details)?.style.transform).toBe('rotate(270deg)');
      expect(
        details?.querySelector<HTMLElement>('.nxs-document-toolbar__check-icon')?.style.transform,
      ).toBe('');
      expect(iconOf(menuEntry('app.toolbar.share'))?.style.transform).toBe('rotate(90deg)');
      expect(iconOf(menuEntry('app.toolbar.export'))?.style.transform).toBe('');
    });
  });

  describe('destructive', () => {
    const DESTRUCTIVE: readonly NxsToolbarAction[] = [
      { id: 'app.headerActions.restore', label: 'Restore', icon: 'restore', destructive: true },
      {
        id: 'app.headerActions.deletePermanently',
        label: 'Delete permanently',
        icon: 'trash_x',
        overflow: true,
        destructive: true,
      },
      { id: 'app.toolbar.export', label: 'Export', icon: 'download', overflow: true },
    ];
    const labelOf = (id: string): HTMLElement | null =>
      document.querySelector(
        `.mat-mdc-menu-panel [data-action-id="${id}"] span:not(.mat-mdc-menu-item-text)`,
      );

    it('draws a destructive menu label in the error colour, and leaves its icon and the others alone', async () => {
      host.actions.set(DESTRUCTIVE);
      await render();
      more()?.click();
      await render();
      const label = labelOf('app.headerActions.deletePermanently');
      expect(label?.textContent?.trim()).toBe('Delete permanently');
      expect(label?.classList).toContain('nxs-document-toolbar__label--destructive');
      // The colour itself is the component's stylesheet, which the unit run does not load; the live
      // e2e asserts the computed rgb(176, 43, 54).
      const icon = document.querySelector(
        '.mat-mdc-menu-panel [data-action-id="app.headerActions.deletePermanently"] mat-icon',
      );
      expect(icon?.className).not.toContain('destructive');
      expect(labelOf('app.toolbar.export')?.classList).not.toContain(
        'nxs-document-toolbar__label--destructive',
      );
      // Inline entries are drawn as usual.
      expect(
        inline('app.headerActions.restore')?.querySelector('[class*="destructive"]'),
      ).toBeNull();
    });
  });

  describe('target name (NXSAT-879)', () => {
    const NAME = 'Product imagery';

    it('adds the target to each inline name, in curly quotes, before what the tooltip adds', async () => {
      host.targetName.set(NAME);
      await render();
      expect(nameOf(inline('app.toolbar.edit'))).toBe('Edit “Product imagery”');
      expect(nameOf(inline('app.toolbar.unlock'))).toBe(
        'Unlock “Product imagery”. Locked by Jane on May 3, 2026',
      );
      expect(nameOf(inline('app.toolbar.delete'))).toBe('Delete “Product imagery”');
    });

    it('keeps icon buttons named by text, never aria-label, with a target too (WCAG 2.5.3)', async () => {
      host.targetName.set(NAME);
      await render();
      for (const button of Array.from(el().querySelectorAll('.nxs-document-toolbar__action'))) {
        expect(button.hasAttribute('aria-label')).toBe(false);
      }
    });

    it('leaves the tooltips plain: the label, or the tooltip the entry was given', async () => {
      host.targetName.set(NAME);
      await render();
      expect(tooltipOf(inline('app.toolbar.edit')).message).toBe('Edit');
      expect(tooltipOf(inline('app.toolbar.unlock')).message).toBe('Locked by Jane on May 3, 2026');
    });

    it('leaves the More actions button and the menu items plain', async () => {
      host.targetName.set(NAME);
      await render();
      expect(nameOf(more())).toBe('More actions');
      expect(tooltipOf(more()).message).toBe('More actions');
      more()?.click();
      await render();
      expect(menuItem('app.toolbar.export')?.hasAttribute('aria-label')).toBe(false);
      expect(nameOf(menuItem('app.toolbar.export'))).toBe('Export');
      expect(nameOf(menuItem('app.toolbar.publish'))).toBe('Publish document');
    });

    it('keeps a text entry showing its plain label, and names it with the target after it', async () => {
      host.actions.set([{ id: 'x', label: 'Share', tooltip: 'Shared with 3 people' }]);
      host.targetName.set(NAME);
      await render();
      expect(inline('x')?.querySelector('.nxs-document-toolbar__text')?.textContent?.trim()).toBe(
        'Share',
      );
      expect(inline('x')?.hasAttribute('aria-label')).toBe(false);
      expect(nameOf(inline('x'))).toBe('Share “Product imagery”. Shared with 3 people');
    });

    it('goes back to the plain names when the target is cleared, or blank', async () => {
      host.targetName.set(NAME);
      await render();
      host.targetName.set('');
      await render();
      expect(nameOf(inline('app.toolbar.edit'))).toBe('Edit');
      host.targetName.set(' \u200b ');
      await render();
      expect(nameOf(inline('app.toolbar.edit'))).toBe('Edit');
      host.actions.set([{ id: 'x', label: 'Share', tooltip: 'Shared with 3 people' }]);
      await render();
      expect(nameOf(inline('x'))).toBe('Share. Shared with 3 people');
    });

    it('words the name from the translation, and follows a change of language', async () => {
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation(
        'fr',
        {
          'satori-components': {
            'document-toolbar': { 'target-label': '{{ label }} « {{ name }} »' },
          },
        },
        true,
      );
      host.targetName.set(NAME);
      await render();
      translate.use('fr');
      await render();
      expect(nameOf(inline('app.toolbar.edit'))).toBe('Edit « Product imagery »');
      translate.use('en');
      await render();
    });
  });

  it('renders projected controls inside the group, before the actions', () => {
    const group = el().querySelector('[role="group"]');
    expect(group?.firstElementChild?.classList).toContain('projected');
  });

  describe('dividers', () => {
    /** The design's header: Copy link, Preview | Show details, and a menu in two groups. */
    const GROUPED: readonly NxsToolbarAction[] = [
      { id: 'copy', label: 'Copy link', icon: 'link', group: 'share' },
      { id: 'preview', label: 'Preview', icon: 'eye', group: 'share' },
      { id: 'favourite', label: 'Favourite', overflow: true, group: 'actions' },
      { id: 'details', label: 'Show details', icon: 'panel', group: 'view' },
      { id: 'clipboard', label: 'Add to Clipboard', overflow: true, group: 'clipboard' },
      { id: 'delete', label: 'Delete', overflow: true, group: 'clipboard' },
      { id: 'permissions', label: 'Permissions', overflow: true, group: 'admin' },
    ];
    /** The row's buttons and dividers, in order, as `id` and `|`. */
    const rowSequence = (): string[] =>
      Array.from(el().querySelectorAll('[role="group"] > *'))
        .filter((node) => !node.classList.contains('projected'))
        .map((node) =>
          node.classList.contains('nxs-document-toolbar__divider')
            ? '|'
            : (node.getAttribute('data-action-id') ?? 'more'),
        );
    const menuSequence = (): string[] =>
      Array.from(document.querySelectorAll('.mat-mdc-menu-content > *')).map((node) =>
        node.classList.contains('mat-divider') ? '|' : (node.getAttribute('data-action-id') ?? '?'),
      );

    it('draws one where the row changes group, and none before the menu', async () => {
      host.actions.set(GROUPED);
      await render();
      expect(rowSequence()).toEqual(['copy', 'preview', '|', 'details', 'more']);
    });

    it('keeps the row divider out of the accessibility tree, a decoration', async () => {
      host.actions.set(GROUPED);
      await render();
      const dividers = el().querySelectorAll('.nxs-document-toolbar__divider');
      expect(dividers).toHaveLength(1);
      expect(dividers[0].getAttribute('aria-hidden')).toBe('true');
      expect(dividers[0].classList).toContain('mat-divider-vertical');
    });

    it('draws one where the menu changes group, as a separator, and none after the last', async () => {
      host.actions.set(GROUPED);
      await render();
      more()?.click();
      await render();
      expect(menuSequence()).toEqual(['favourite', '|', 'clipboard', 'delete', '|', 'permissions']);
      expect(
        document.querySelector('.mat-mdc-menu-content .mat-divider')?.getAttribute('role'),
      ).toBe('separator');
    });

    it("keeps the divider between groups when a group's last entry is hidden", async () => {
      const actions = GROUPED.filter((action) => action.id !== 'delete' && action.id !== 'preview');
      host.actions.set(actions);
      await render();
      expect(rowSequence()).toEqual(['copy', '|', 'details', 'more']);
      more()?.click();
      host.actions.set(actions);
      await render();
      expect(menuSequence()).toEqual(['favourite', '|', 'clipboard', '|', 'permissions']);
    });

    it('leaves one divider between the neighbours of a hidden group', async () => {
      const actions = GROUPED.filter((action) => action.group !== 'clipboard');
      host.actions.set(actions);
      await render();
      more()?.click();
      host.actions.set(actions);
      await render();
      expect(menuSequence()).toEqual(['favourite', '|', 'permissions']);
    });

    it('draws none when no entry has a group', async () => {
      more()?.click();
      await render();
      expect(el().querySelectorAll('.mat-divider')).toHaveLength(0);
      expect(document.querySelectorAll('.mat-mdc-menu-content .mat-divider')).toHaveLength(0);
    });
  });

  it('opens More actions’ tooltip to its left at the right edge of the window, else below', async () => {
    await render();
    const button = more()!;
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 1280,
    });
    const at = (left: number) => {
      button.getBoundingClientRect = () =>
        ({ left, right: left + 40, top: 0, bottom: 40, width: 40, height: 40 }) as DOMRect;
      button.dispatchEvent(new Event('mouseenter'));
    };
    at(1280 - 48);
    expect(tooltipOf(button).position).toBe('left');
    at(600);
    expect(tooltipOf(button).position).toBe('below');
    delete (document.documentElement as { clientWidth?: number }).clientWidth;
  });
});
