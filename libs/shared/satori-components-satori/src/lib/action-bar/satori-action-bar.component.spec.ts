import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import type { NxsToolbarAction } from '@nuxeo/satori-platform/components';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { NxsSatoriActionBarComponent } from './satori-action-bar.component';

const ACTIONS: readonly NxsToolbarAction[] = [
  { id: 'app.toolbar.edit', label: 'Edit', icon: 'edit' },
  {
    id: 'app.toolbar.unlock',
    label: 'Unlock',
    icon: 'lock',
    tooltip: 'Locked by Jane on 3 May',
    disabled: true,
    active: true,
  },
  { id: 'app.toolbar.lock', label: 'Lock', icon: 'lock_open', active: true },
  { id: 'acme.toolbar.archive', label: 'Archive', tooltip: 'Send to the archive' },
  { id: 'app.toolbar.share', label: 'Share', icon: 'share', overflow: true },
  { id: 'app.toolbar.export', label: 'Export', overflow: true, disabled: true },
];

describe('NxsSatoriActionBarComponent', () => {
  let fixture: ComponentFixture<NxsSatoriActionBarComponent>;
  let ran: string[];

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (id: string): HTMLButtonElement | null =>
    el().querySelector<HTMLButtonElement>(`button[data-action-id="${id}"]`);
  const more = (): HTMLButtonElement | null =>
    el().querySelector<HTMLButtonElement>('.nxs-satori-action-bar__more');
  const menuItem = (id: string): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>(`.mat-mdc-menu-panel [data-action-id="${id}"]`);

  async function render(actions: readonly NxsToolbarAction[] = ACTIONS): Promise<void> {
    fixture.componentRef.setInput('actions', actions);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NxsSatoriActionBarComponent, MatIconTestingModule],
      providers: [provideZonelessChangeDetection(), provideTranslateService()],
    }).compileComponents();
    TestBed.inject(TranslateService).setTranslation('en', {
      'satori-components': {
        'document-toolbar': {
          label: 'Document actions',
          'more-actions': 'More actions',
          'target-label': '{{ label }} “{{ name }}”',
        },
      },
    });
    TestBed.inject(TranslateService).use('en');
    fixture = TestBed.createComponent(NxsSatoriActionBarComponent);
    ran = [];
    fixture.componentRef.setInput('actionHandler', (action: NxsToolbarAction) =>
      ran.push(action.id),
    );
    fixture.componentInstance.selected.subscribe((action) => ran.push(`selected:${action.id}`));
    await render();
  });

  it("renders every inline entry as Satori's action-bar button, addressable by ID", () => {
    const inline = [
      ...el().querySelectorAll('.nxs-satori-action-bar__group > button[data-action-id]'),
    ];
    expect(inline.map((b) => b.getAttribute('data-action-id'))).toEqual([
      'app.toolbar.edit',
      'app.toolbar.unlock',
      'app.toolbar.lock',
      'acme.toolbar.archive',
    ]);
    expect(inline.every((b) => b.classList.contains('sat-action-bar-button'))).toBe(true);
  });

  it('names the group, falling back to the library name when the label is blank', async () => {
    const group = () => el().querySelector('[role="group"]');
    expect(group()?.getAttribute('aria-label')).toBe('Document actions');
    fixture.componentRef.setInput('label', 'Contract actions');
    await render();
    expect(group()?.getAttribute('aria-label')).toBe('Contract actions');
  });

  it('runs an entry on click, through both the handler and `selected`', () => {
    button('app.toolbar.edit')?.click();
    expect(ran).toEqual(['selected:app.toolbar.edit', 'app.toolbar.edit']);
  });

  // `sat-action-group` disables natively, which takes the entry out of the tab order.
  it('keeps a disabled entry focusable, so its tooltip can be read, and refuses to run it', () => {
    const unlock = button('app.toolbar.unlock');
    expect(unlock?.disabled).toBe(false);
    expect(unlock?.hasAttribute('disabled')).toBe(false);
    expect(unlock?.getAttribute('aria-disabled')).toBe('true');
    unlock?.focus();
    expect(document.activeElement).toBe(unlock);
    unlock?.click();
    expect(ran).toEqual([]);
  });

  it('names an icon button by its label and what its tooltip adds — who holds the lock', () => {
    expect(button('app.toolbar.unlock')?.getAttribute('aria-label')).toBe(
      'Unlock. Locked by Jane on 3 May',
    );
    expect(button('app.toolbar.edit')?.getAttribute('aria-label')).toBe('Edit');
    expect(button('app.toolbar.edit')?.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('shows the label of an entry with no icon, with what its tooltip adds for screen readers', () => {
    const archive = button('acme.toolbar.archive');
    expect(archive?.hasAttribute('aria-label')).toBe(false);
    expect(archive?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Archive . Send to the archive');
    expect(archive?.querySelector('.cdk-visually-hidden')?.textContent?.trim()).toBe(
      '. Send to the archive',
    );
  });

  describe('target name (NXSAT-879)', () => {
    const tooltipOf = (node: Element | null): string | undefined =>
      fixture.debugElement
        .queryAll(By.directive(MatTooltip))
        .find((debug) => debug.nativeElement === node)
        ?.injector.get(MatTooltip).message;

    beforeEach(async () => {
      fixture.componentRef.setInput('targetName', 'Product imagery');
      await render();
    });

    it("adds the target to each icon button's accessible name, before what the tooltip adds", () => {
      expect(button('app.toolbar.edit')?.getAttribute('aria-label')).toBe('Edit “Product imagery”');
      expect(button('app.toolbar.unlock')?.getAttribute('aria-label')).toBe(
        'Unlock “Product imagery”. Locked by Jane on 3 May',
      );
    });

    it('keeps a text entry showing its plain label, and names it with the target after it', () => {
      const archive = button('acme.toolbar.archive');
      expect(archive?.getAttribute('aria-label')).toBe(
        'Archive “Product imagery”. Send to the archive',
      );
      expect(archive?.textContent).toContain('Archive');
      expect(archive?.textContent).not.toContain('Product imagery');
    });

    it('leaves the tooltips plain', () => {
      expect(tooltipOf(button('app.toolbar.edit'))).toBe('Edit');
      expect(tooltipOf(button('app.toolbar.unlock'))).toBe('Locked by Jane on 3 May');
      expect(tooltipOf(more())).toBe('More actions');
    });

    it('leaves the More actions button and the menu items plain', async () => {
      expect(more()?.getAttribute('aria-label')).toBe('More actions');
      more()?.click();
      await render();
      expect(menuItem('app.toolbar.share')?.hasAttribute('aria-label')).toBe(false);
      expect(menuItem('app.toolbar.share')?.textContent?.trim()).toBe('Share');
      expect(menuItem('app.toolbar.export')?.textContent?.trim()).toBe('Export');
    });

    it('goes back to the plain names when the target is cleared', async () => {
      fixture.componentRef.setInput('targetName', '');
      await render();
      expect(button('app.toolbar.edit')?.getAttribute('aria-label')).toBe('Edit');
      expect(button('app.toolbar.unlock')?.getAttribute('aria-label')).toBe(
        'Unlock. Locked by Jane on 3 May',
      );
      expect(button('acme.toolbar.archive')?.hasAttribute('aria-label')).toBe(false);
    });
  });

  it('draws an active entry in its "on" colour, but never a disabled one', () => {
    expect(button('app.toolbar.lock')?.classList).toContain(
      'nxs-satori-action-bar__action--active',
    );
    expect(button('app.toolbar.unlock')?.classList).not.toContain(
      'nxs-satori-action-bar__action--active',
    );
  });

  it('keeps an overflow entry in the "More actions" menu whatever the width', () => {
    expect(button('app.toolbar.share')).toBeNull();
    expect(more()?.getAttribute('aria-label')).toBe('More actions');
  });

  it('names the menu button from moreLabel when one is given', async () => {
    fixture.componentRef.setInput('moreLabel', 'More document actions');
    await render();
    expect(more()?.getAttribute('aria-label')).toBe('More document actions');
  });

  it('runs an overflow entry from the menu and leaves a disabled one disabled there', async () => {
    more()?.click();
    await render();
    expect(menuItem('app.toolbar.export')?.disabled).toBe(true);
    menuItem('app.toolbar.share')?.click();
    expect(ran).toEqual(['selected:app.toolbar.share', 'app.toolbar.share']);
  });

  describe('toggles', () => {
    const TOGGLES: readonly NxsToolbarAction[] = [
      { id: 'app.toolbar.details', label: 'Show details', icon: 'side_panel', pressed: true },
      { id: 'app.toolbar.preview', label: 'Preview', pressed: false },
      { id: 'app.toolbar.edit', label: 'Edit', icon: 'edit' },
      {
        id: 'app.toolbar.filmstrip',
        label: 'Filmstrip',
        icon: 'filmstrip',
        pressed: true,
        disabled: true,
      },
      { id: 'app.toolbar.lock', label: 'Lock', icon: 'lock_open', active: true },
      { id: 'app.toolbar.subscribe', label: 'Notify Me', overflow: true, pressed: true },
      { id: 'app.toolbar.favorite', label: 'Favourite', overflow: true, pressed: false },
      { id: 'app.toolbar.share', label: 'Share', overflow: true },
    ];
    const PRESSED = 'nxs-satori-action-bar__action--pressed';

    beforeEach(() => render(TOGGLES));

    it('announces a toggle as aria-pressed true or false, and a plain button not at all', () => {
      expect(button('app.toolbar.details')?.getAttribute('aria-pressed')).toBe('true');
      expect(button('app.toolbar.preview')?.getAttribute('aria-pressed')).toBe('false');
      expect(button('app.toolbar.edit')?.hasAttribute('aria-pressed')).toBe(false);
    });

    it('draws only a toggle that is on as pressed', () => {
      expect(button('app.toolbar.details')?.classList).toContain(PRESSED);
      expect(button('app.toolbar.preview')?.classList).not.toContain(PRESSED);
      expect(button('app.toolbar.edit')?.classList).not.toContain(PRESSED);
    });

    it('still announces a disabled toggle as pressed, and refuses to run it', () => {
      const filmstrip = button('app.toolbar.filmstrip');
      expect(filmstrip?.getAttribute('aria-pressed')).toBe('true');
      expect(filmstrip?.getAttribute('aria-disabled')).toBe('true');
      expect(filmstrip?.classList).toContain(PRESSED);
      filmstrip?.click();
      expect(ran).toEqual([]);
    });

    it('runs the toggle as given, through both outputs, and leaves flipping it to the host', async () => {
      button('app.toolbar.details')?.click();
      await render(TOGGLES);
      expect(ran).toEqual(['selected:app.toolbar.details', 'app.toolbar.details']);
      expect(button('app.toolbar.details')?.getAttribute('aria-pressed')).toBe('true');
      await render(
        TOGGLES.map((a) => (a.id === 'app.toolbar.details' ? { ...a, pressed: false } : a)),
      );
      expect(button('app.toolbar.details')?.getAttribute('aria-pressed')).toBe('false');
    });

    it('keeps active a colour only: not announced, not drawn pressed', () => {
      const lock = button('app.toolbar.lock');
      expect(lock?.classList).toContain('nxs-satori-action-bar__action--active');
      expect(lock?.hasAttribute('aria-pressed')).toBe(false);
      expect(lock?.classList).not.toContain(PRESSED);
    });

    it('makes a toggle menu entry a checkbox item, checked by aria-checked and a check mark', async () => {
      more()?.click();
      await render(TOGGLES);
      const on = menuItem('app.toolbar.subscribe');
      const off = menuItem('app.toolbar.favorite');
      const plain = menuItem('app.toolbar.share');
      expect(on?.getAttribute('role')).toBe('menuitemcheckbox');
      expect(on?.getAttribute('aria-checked')).toBe('true');
      expect(on?.hasAttribute('aria-pressed')).toBe(false);
      expect(on?.querySelector('.nxs-satori-action-bar__check')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(off?.getAttribute('role')).toBe('menuitemcheckbox');
      expect(off?.getAttribute('aria-checked')).toBe('false');
      expect(off?.querySelector('.nxs-satori-action-bar__check')).toBeNull();
      expect(plain?.getAttribute('role')).toBe('menuitem');
      expect(plain?.hasAttribute('aria-checked')).toBe(false);
      on?.click();
      expect(ran).toEqual(['selected:app.toolbar.subscribe', 'app.toolbar.subscribe']);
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
      { id: 'app.toolbar.share', label: 'Share', icon: 'share', overflow: true, iconRotation: 90 },
      { id: 'app.toolbar.export', label: 'Export', icon: 'download', overflow: true },
    ];
    const iconOf = (control: Element | null): HTMLElement | null =>
      control?.querySelector<HTMLElement>('mat-icon:not(.nxs-satori-action-bar__check-icon)') ??
      null;

    it('turns an inline icon by its rotation, and leaves an unrotated one as drawn', async () => {
      await render(ROTATED);
      expect(iconOf(button('app.header.showDetails'))?.style.transform).toBe('rotate(270deg)');
      expect(iconOf(button('app.toolbar.edit'))?.style.transform).toBe('');
    });

    it('turns a menu icon by its rotation, and never the check mark', async () => {
      await render([{ ...ROTATED[0], overflow: true }, ...ROTATED.slice(2)]);
      more()?.click();
      await render([{ ...ROTATED[0], overflow: true }, ...ROTATED.slice(2)]);
      expect(iconOf(menuItem('app.header.showDetails'))?.style.transform).toBe('rotate(270deg)');
      expect(
        menuItem('app.header.showDetails')?.querySelector<HTMLElement>(
          '.nxs-satori-action-bar__check-icon',
        )?.style.transform,
      ).toBe('');
      expect(iconOf(menuItem('app.toolbar.share'))?.style.transform).toBe('rotate(90deg)');
      expect(iconOf(menuItem('app.toolbar.export'))?.style.transform).toBe('');
    });
  });

  it('draws a destructive menu label in the error colour, and leaves its icon and the others alone', async () => {
    const entries: readonly NxsToolbarAction[] = [
      { id: 'app.headerActions.restore', label: 'Restore', icon: 'restore' },
      {
        id: 'app.headerActions.deletePermanently',
        label: 'Delete permanently',
        icon: 'trash_x',
        overflow: true,
        destructive: true,
      },
      { id: 'app.toolbar.export', label: 'Export', icon: 'download', overflow: true },
    ];
    await render(entries);
    more()?.click();
    await render(entries);
    const label = (id: string): HTMLElement | null =>
      menuItem(id)?.querySelector<HTMLElement>('span:not(.mat-mdc-menu-item-text)') ?? null;
    expect(label('app.headerActions.deletePermanently')?.classList).toContain(
      'nxs-satori-action-bar__label--destructive',
    );
    expect(
      menuItem('app.headerActions.deletePermanently')?.querySelector('mat-icon')?.className,
    ).not.toContain('destructive');
    expect(label('app.toolbar.export')?.classList).not.toContain(
      'nxs-satori-action-bar__label--destructive',
    );
  });

  it('renders no menu button when nothing overflows', async () => {
    await render(ACTIONS.filter((action) => !action.overflow));
    expect(more()).toBeNull();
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
      Array.from(el().querySelectorAll('[role="group"] > *')).map((node) =>
        node.classList.contains('nxs-satori-action-bar__divider')
          ? '|'
          : (node.getAttribute('data-action-id') ?? 'more'),
      );
    const menuSequence = (): string[] =>
      Array.from(document.querySelectorAll('.mat-mdc-menu-content > *')).map((node) =>
        node.classList.contains('mat-divider') ? '|' : (node.getAttribute('data-action-id') ?? '?'),
      );

    afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((n) => n.remove()));

    it('draws one where the row changes group, and none before the menu', async () => {
      await render(GROUPED);
      expect(rowSequence()).toEqual(['copy', 'preview', '|', 'details', 'more']);
    });

    it('keeps the row divider out of the accessibility tree, a decoration', async () => {
      await render(GROUPED);
      const dividers = el().querySelectorAll('.nxs-satori-action-bar__divider');
      expect(dividers).toHaveLength(1);
      expect(dividers[0].getAttribute('aria-hidden')).toBe('true');
      expect(dividers[0].classList).toContain('mat-divider-vertical');
    });

    it('draws one where the menu changes group, as a separator, and none after the last', async () => {
      await render(GROUPED);
      more()?.click();
      await render(GROUPED);
      expect(menuSequence()).toEqual(['favourite', '|', 'clipboard', 'delete', '|', 'permissions']);
      expect(
        document.querySelector('.mat-mdc-menu-content .mat-divider')?.getAttribute('role'),
      ).toBe('separator');
    });

    it("keeps the divider between groups when a group's last entry is hidden", async () => {
      const actions = GROUPED.filter((action) => action.id !== 'delete' && action.id !== 'preview');
      await render(actions);
      expect(rowSequence()).toEqual(['copy', '|', 'details', 'more']);
      more()?.click();
      await render(actions);
      expect(menuSequence()).toEqual(['favourite', '|', 'clipboard', '|', 'permissions']);
    });

    it('leaves one divider between the neighbours of a hidden group', async () => {
      const actions = GROUPED.filter((action) => action.group !== 'clipboard');
      await render(actions);
      more()?.click();
      await render(actions);
      expect(menuSequence()).toEqual(['favourite', '|', 'permissions']);
    });

    it('draws none when no entry has a group', async () => {
      more()?.click();
      await render();
      expect(el().querySelectorAll('.mat-divider')).toHaveLength(0);
      expect(document.querySelectorAll('.mat-mdc-menu-content .mat-divider')).toHaveLength(0);
    });
  });

  describe('tooltips at the edge of the window', () => {
    const tooltipOf = (node: Element) =>
      fixture.debugElement
        .queryAll(By.directive(MatTooltip))
        .find((debug) => debug.nativeElement === node)!
        .injector.get(MatTooltip);
    /** Puts `node` at `left`..`left + 40` in a window `width` wide, and points at it. */
    const pointAt = (node: Element, left: number, width = 1280) => {
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        value: width,
      });
      node.getBoundingClientRect = () =>
        ({ left, right: left + 40, top: 0, bottom: 40, width: 40, height: 40 }) as DOMRect;
      node.dispatchEvent(new Event('mouseenter'));
    };

    afterEach(() => {
      delete (document.documentElement as { clientWidth?: number }).clientWidth;
    });

    it('opens More actions’ tooltip to its left when it would run off the right edge', async () => {
      await render();
      const button = more()!;
      pointAt(button, 1280 - 48);
      expect(tooltipOf(button).position).toBe('left');
    });

    it('keeps the tooltip below a button with room on both sides', async () => {
      await render();
      const button = more()!;
      pointAt(button, 600);
      expect(tooltipOf(button).position).toBe('below');
    });

    it('opens a tooltip to the right of a button against the left edge', async () => {
      await render();
      const edit = button('app.toolbar.edit')!;
      pointAt(edit, 4);
      expect(tooltipOf(edit).position).toBe('right');
    });

    it('goes back below once the button has room again', async () => {
      await render();
      const button = more()!;
      pointAt(button, 1280 - 48);
      pointAt(button, 600);
      expect(tooltipOf(button).position).toBe('below');
    });
  });
});
