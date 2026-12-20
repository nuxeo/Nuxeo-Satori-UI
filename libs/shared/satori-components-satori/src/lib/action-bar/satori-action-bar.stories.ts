import { signal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular';
import type { NxsToolbarAction } from '@nuxeo/satori-platform/components';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';

import {
  BROWSE_ONE_TARGET,
  BROWSE_SEVERAL_TARGETS,
  HEADER_FILE,
  HEADER_TRASHED_FILE,
  TRASH_ONE_TARGET,
  headerEntries,
} from '../../../.storybook/header-action-sets';
import { NxsSatoriActionBarComponent } from './satori-action-bar.component';

/**
 * `nxs.primitives.actionBar` on Satori's action-bar buttons, with the page header's action sets:
 * the packaged `headerActions` slot, resolved by the real rule and slot registries for each target
 * and mapped as Browse and the Trash map it (`.storybook/header-action-sets.ts`). This is the bar
 * the application draws, since it registers Satori's components. Each play function pins the order,
 * the dividers, the toggles and the names it shows — the same as the built-in toolbar's stories of
 * the same names, in `satori-components`' Storybook.
 */
const meta: Meta<NxsSatoriActionBarComponent> = {
  title: 'Documents/Satori action bar',
  component: NxsSatoriActionBarComponent,
  args: {
    label: 'Selected item actions',
    moreLabel: 'More actions',
    targetName: '',
    actionHandler: fn(),
    selected: fn(),
  },
};

export default meta;

type Story = StoryObj<NxsSatoriActionBarComponent>;

const ID = 'app.headerActions.';
/** Where a divider is drawn, in the row or the menu. */
const DIVIDER = '|';
/** The row's More actions button, which carries no action ID. */
const MORE = 'more';

/** The row's children in order: an entry's ID without the prefix, `|` or `more`. */
function rowSequence(canvasElement: HTMLElement): string[] {
  const row = canvasElement.querySelector('[role="group"]');
  return [...(row?.children ?? [])].map((node) =>
    node.classList.contains('mat-divider')
      ? DIVIDER
      : (node.getAttribute('data-action-id')?.replace(ID, '') ?? MORE),
  );
}

/** The open menu's children in order, as {@link rowSequence} names them. */
function menuSequence(menu: HTMLElement): string[] {
  const content = menu.querySelector('.mat-mdc-menu-content');
  return [...(content?.children ?? [])].map((node) =>
    node.classList.contains('mat-divider')
      ? DIVIDER
      : (node.getAttribute('data-action-id')?.replace(ID, '') ?? '?'),
  );
}

/** Opens More actions from the keyboard and waits for focus on the first entry. */
async function openMoreFromKeyboard(canvasElement: HTMLElement): Promise<HTMLElement> {
  const more = within(canvasElement).getByRole('button', { name: 'More actions' });
  more.focus();
  await userEvent.keyboard('{Enter}');
  const menu = await within(canvasElement.ownerDocument.body).findByRole('menu');
  // Until its opening animation ends the panel takes no pointer and refocuses its first entry, so a
  // key pressed sooner can be undone.
  await waitFor(() => expect(menu).not.toHaveClass('mat-menu-panel-animating'));
  await waitFor(() =>
    expect(
      // The first entry that can be pressed: Material's keyboard focus skips a disabled one, such as
      // Copy link moved here for several targets (NXSAT-906).
      menu.querySelector(
        '.mat-mdc-menu-content > [data-action-id]:not([disabled]):not([aria-disabled="true"])',
      ),
    ).toHaveFocus(),
  );
  return menu;
}

/**
 * Escape closes the menu and gives focus back to More actions. Material's menu reads `keyCode`, which
 * user-event's keys do not carry, so Escape and the arrows are sent as the browser sends them, as
 * the action menu's keyboard story sends them.
 */
async function closeMoreWithEscape(canvasElement: HTMLElement): Promise<void> {
  const focused = canvasElement.ownerDocument.activeElement;
  await expect(focused?.closest('[role="menu"]')).not.toBeNull();
  fireEvent.keyDown(focused as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await waitFor(() =>
    expect(within(canvasElement.ownerDocument.body).queryByRole('menu')).not.toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(within(canvasElement).getByRole('button', { name: 'More actions' })).toHaveFocus(),
  );
}

/** How long a play waits for Satori's translation loader to deliver the catalogues. */
const CATALOGUE = { timeout: 10000 };

/** The space between each pair of neighbours in the row, in whole pixels. */
function rowGaps(canvasElement: HTMLElement): number[] {
  const row = [...(canvasElement.querySelector('[role="group"]')?.children ?? [])];
  return row
    .slice(1)
    .map((node, index) =>
      Math.round(node.getBoundingClientRect().left - row[index].getBoundingClientRect().right),
    );
}

const ONE_TARGET_ROW = ['copyLink', 'addToCollection', 'preview', DIVIDER, 'showDetails', MORE];
const ONE_TARGET_MENU = [
  'download',
  DIVIDER,
  'startProcess',
  'favorite',
  'edit',
  'rename',
  'lock',
  DIVIDER,
  'addToClipboard',
  'move',
  'copy',
  'export',
  'delete',
  DIVIDER,
  'information',
  'manageVersions',
  'permissions',
  'history',
  'share',
  'subscribe',
];

/**
 * The focused control shows a visible 2px ring. Satori's action-bar button draws it as its own
 * border, transparent until keyboard focus turns it the primary colour; a menu entry, as Material's
 * strong focus indicator on `::before`. A transparent or faded ring is no ring.
 */
function showsFocusRing(element: Element | null): boolean {
  if (!element) return false;
  const own = getComputedStyle(element);
  if (own.visibility === 'hidden' || parseFloat(own.opacity) === 0) return false;
  const visibleLine = (style: string, width: string, colour: string) =>
    style !== 'none' && parseFloat(width) >= 2 && colourAlpha(colour) > 0;
  if (visibleLine(own.outlineStyle, own.outlineWidth, own.outlineColor)) return true;
  if (visibleLine(own.borderTopStyle, own.borderTopWidth, own.borderTopColor)) return true;
  const indicator = element.querySelector(':scope > .mat-focus-indicator') ?? element;
  // A hidden or faded indicator hides its ring, though its `::before` still computes as visible.
  if (indicator !== element) {
    const box = getComputedStyle(indicator);
    if (box.display === 'none' || box.visibility === 'hidden' || parseFloat(box.opacity) === 0) {
      return false;
    }
  }
  const before = getComputedStyle(indicator, '::before');
  return (
    before.content !== 'none' &&
    before.display !== 'none' &&
    before.visibility !== 'hidden' &&
    parseFloat(before.opacity) > 0 &&
    visibleLine(before.borderTopStyle, before.borderTopWidth, before.borderTopColor)
  );
}

/**
 * Keyboard focus is on `focused`, and the ring with it: `focused` shows one and no other button in
 * the row does — the stops already left and the ones still ahead.
 */
async function ringOnlyOn(canvasElement: HTMLElement, focused: HTMLElement): Promise<void> {
  await expect(focused).toHaveFocus();
  const stops = [...canvasElement.querySelectorAll<HTMLElement>('[role="group"] button')];
  await expect(stops).toContain(focused);
  for (const stop of stops) {
    await expect({
      stop: stop.getAttribute('aria-label') ?? stop.textContent?.trim(),
      ring: showsFocusRing(stop),
    }).toEqual({
      stop: stop.getAttribute('aria-label') ?? stop.textContent?.trim(),
      ring: stop === focused,
    });
  }
}

/**
 * A computed colour's alpha, 0 to 1: `transparent`, `rgba(…, a)`, and the slash form of the newer
 * notations; 1 when it carries none. The same reading as the built-in toolbar's stories.
 */
function colourAlpha(colour: string): number {
  if (colour === 'transparent') return 0;
  const args = /\(([^)]*)\)/.exec(colour)?.[1] ?? '';
  const slash = args.split('/');
  const commas = args.split(',');
  const raw = slash.length > 1 ? slash[1] : commas.length === 4 ? commas[3] : undefined;
  if (raw === undefined) return 1;
  const value = parseFloat(raw);
  return raw.trim().endsWith('%') ? value / 100 : value;
}

/**
 * The check's own negative controls: a transparent border — what every unfocused Satori button
 * has — and a faded `::before` ring must both be refused, and their visible versions accepted.
 */
async function focusRingCheckRefusesInvisibleRings(canvasElement: HTMLElement): Promise<void> {
  const doc = canvasElement.ownerDocument;
  const style = doc.createElement('style');
  style.textContent =
    // Doubled to outrank Material's own `.mat-focus-indicator::before`, which hides it.
    '.nxs-ring-probe.nxs-ring-probe::before { content: ""; display: block; position: absolute;' +
    ' inset: 0; border: 2px solid rgb(0, 0, 0); opacity: 1; }' +
    '.nxs-ring-probe.nxs-ring-probe--faded::before { opacity: 0; }';
  const make = (css: string, className = '') => {
    const probe = doc.createElement('button');
    probe.style.cssText = css;
    probe.className = className;
    return probe;
  };
  const clearBorder = make('border: 2px solid rgba(0, 0, 0, 0); outline: none');
  const visibleBorder = make('border: 2px solid rgb(0, 0, 0); outline: none');
  const fadedBefore = make('border: none; outline: none', 'nxs-ring-probe nxs-ring-probe--faded');
  const visibleBefore = make('border: none; outline: none', 'nxs-ring-probe');
  const probes = [clearBorder, visibleBorder, fadedBefore, visibleBefore];
  // Material draws its ring on a child `.mat-focus-indicator`: fading that element hides the ring
  // even though its `::before` still computes to opacity 1.
  const indicatorProbe = (faded: boolean) => {
    const button = doc.createElement('button');
    button.style.cssText = 'border: none; outline: none';
    const indicator = doc.createElement('span');
    indicator.className = 'mat-focus-indicator nxs-ring-probe';
    if (faded) indicator.style.opacity = '0';
    button.append(indicator);
    return button;
  };
  const fadedIndicator = indicatorProbe(true);
  const visibleIndicator = indicatorProbe(false);
  probes.push(fadedIndicator, visibleIndicator);
  doc.head.append(style);
  canvasElement.append(...probes);
  try {
    await expect(showsFocusRing(clearBorder)).toBe(false);
    await expect(showsFocusRing(fadedBefore)).toBe(false);
    await expect(showsFocusRing(visibleBorder)).toBe(true);
    await expect(showsFocusRing(visibleBefore)).toBe(true);
    await expect(showsFocusRing(fadedIndicator)).toBe(false);
    await expect(showsFocusRing(visibleIndicator)).toBe(true);
  } finally {
    for (const probe of probes) probe.remove();
    style.remove();
  }
}

/**
 * What the host was given on `selected`. This Storybook has no Actions panel and hands a render
 * function no `fn()` from `args`, so the host records into its own.
 */
const ran = fn<(entry: NxsToolbarAction) => void>();

/**
 * A host that flips a toggle's `pressed` on `selected`, as Browse does when Show details opens or
 * closes its panel, and records the press in `ran`.
 */
function toggleHost(args: Record<string, unknown>) {
  const actions = signal<readonly NxsToolbarAction[]>(args['actions'] as NxsToolbarAction[]);
  return {
    props: {
      ...args,
      actions,
      run: (entry: NxsToolbarAction) => {
        ran(entry);
        if (entry.pressed === undefined) return;
        actions.update((list) =>
          list.map((action) =>
            action.id === entry.id ? { ...action, pressed: !action.pressed } : action,
          ),
        );
      },
    },
    template: `<nxs-satori-action-bar [actions]="actions()" [label]="label" [moreLabel]="moreLabel" [targetName]="targetName" (selected)="run($event)" />`,
  };
}

/**
 * The page header with an active row, a File: Copy link, Add to collection, Preview, a divider,
 * Show details — a toggle, its icon on its side — then More actions, whose menu has four groups and
 * two toggles. Each inline button's accessible name ends with the row's name; More actions and the
 * menu entries stay plain. The play walks it from the keyboard. Leaves Show details pressed.
 */
export const PageHeaderActiveRow: Story = {
  args: { actions: headerEntries('browse', BROWSE_ONE_TARGET), targetName: HEADER_FILE.title },
  render: (args) => toggleHost(args),
  play: async ({ canvasElement }) => {
    ran.mockClear();
    const canvas = within(canvasElement);
    await expect(rowSequence(canvasElement)).toEqual(ONE_TARGET_ROW);
    // This Storybook fetches the catalogue that words the name after the first render.
    await canvas.findByRole('button', { name: 'Copy link “Product imagery”' }, CATALOGUE);
    const named = (label: string) =>
      canvas.getByRole('button', { name: `${label} “Product imagery”` });
    const copyLink = named('Copy link');
    const details = named('Show details');
    for (const label of ['Copy link', 'Add to collection', 'Preview']) {
      await expect(named(label)).not.toHaveAttribute('aria-pressed');
    }
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    // Satori's `thumbnails` turned a quarter anticlockwise, as the UX guide's icon audit says.
    await expect(details.querySelector<HTMLElement>('mat-icon')?.style.transform).toBe(
      'rotate(270deg)',
    );
    await expect(canvas.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    await expect(canvas.getByRole('group', { name: 'Selected item actions' })).toBeInTheDocument();

    // Tab walks the row in order, each stop with its ring and its neighbours without; the divider
    // is no stop.
    await focusRingCheckRefusesInvisibleRings(canvasElement);
    const more = canvas.getByRole('button', { name: 'More actions' });
    copyLink.focus();
    await userEvent.tab();
    await ringOnlyOn(canvasElement, named('Add to collection'));
    // Back to the first stop from the keyboard, so its ring is a keyboard ring, then on again.
    await userEvent.tab({ shift: true });
    await ringOnlyOn(canvasElement, copyLink);
    await userEvent.tab();
    await ringOnlyOn(canvasElement, named('Add to collection'));
    await userEvent.tab();
    await ringOnlyOn(canvasElement, named('Preview'));
    await userEvent.tab();
    await ringOnlyOn(canvasElement, details);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'true'));
    await expect(details).toHaveFocus();
    await expect(ran).toHaveBeenCalledWith(
      expect.objectContaining({ id: `${ID}showDetails`, pressed: false }),
    );
    await userEvent.tab();
    await ringOnlyOn(canvasElement, more);

    const menu = await openMoreFromKeyboard(canvasElement);
    await expect(menuSequence(menu)).toEqual(ONE_TARGET_MENU);
    await expect(within(menu).getAllByRole('separator')).toHaveLength(3);
    const items = within(menu);
    await expect(items.getByRole('menuitem', { name: 'Download' })).toHaveFocus();
    await expect(showsFocusRing(items.getByRole('menuitem', { name: 'Download' }))).toBe(true);
    await expect(items.getByRole('menuitemcheckbox', { name: 'Notify Me' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(items.getByRole('menuitemcheckbox', { name: 'Favourite' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(items.getAllByRole('menuitemcheckbox')).toHaveLength(2);
    for (const item of [
      ...items.getAllByRole('menuitem'),
      ...items.getAllByRole('menuitemcheckbox'),
    ]) {
      await expect(item.textContent).not.toContain('Product imagery');
      await expect(item).not.toHaveAttribute('aria-label');
    }
    // Down and Up move through the menu; sent with `keyCode`, as Escape is.
    const download = items.getByRole('menuitem', { name: 'Download' });
    fireEvent.keyDown(download, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    const startProcess = items.getByRole('menuitem', { name: 'Start Process' });
    await waitFor(() => expect(startProcess).toHaveFocus());
    fireEvent.keyDown(startProcess, { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 });
    await waitFor(() => expect(download).toHaveFocus());
    await closeMoreWithEscape(canvasElement);
  },
};

/** The same target checked rather than active: the same set, every name plain, and the row's spacing. */
export const PageHeaderOneCheckedRow: Story = {
  args: { actions: headerEntries('browse', BROWSE_ONE_TARGET) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(rowSequence(canvasElement)).toEqual(ONE_TARGET_ROW);
    // UX guide, Foundations, "Spacing": 4px between icon buttons, the divider 8px clear each side.
    await expect(rowGaps(canvasElement)).toEqual([4, 4, 8, 8, 4]);
    for (const label of ['Copy link', 'Add to collection', 'Preview', 'Show details']) {
      await expect(canvas.getByRole('button', { name: label })).toBeInTheDocument();
    }
    for (const button of canvas.getAllByRole('button')) {
      await expect(button.getAttribute('aria-label') ?? '').not.toMatch(/[“”]/);
    }
  },
};

/**
 * Two rows checked: no focused document. Copy link and Preview are for one target, so they sit
 * disabled at the top of the menu, and Download zip and Add to Clipboard fill their slots beside
 * Add to collection. No toggles, no target name.
 */
export const PageHeaderSeveralChecked: Story = {
  args: { actions: headerEntries('browse', BROWSE_SEVERAL_TARGETS) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Three actions stay in the row: Add to collection applies, and the menu's first two entries
    // take the slots Copy link and Preview leave (NXSAT-906).
    await expect(rowSequence(canvasElement)).toEqual([
      'addToCollection',
      'downloadZip',
      'addToClipboard',
      MORE,
    ]);
    await expect(canvas.getByRole('button', { name: 'Add to collection' })).not.toHaveAttribute(
      'aria-pressed',
    );
    const menu = await openMoreFromKeyboard(canvasElement);
    // The refused pair lead the menu, disabled, in their own order.
    await expect(menuSequence(menu)).toEqual([
      'copyLink',
      'preview',
      DIVIDER,
      'move',
      'copy',
      'export',
      'delete',
      'compare',
    ]);
    await expect(within(menu).queryAllByRole('menuitemcheckbox')).toHaveLength(0);
    await closeMoreWithEscape(canvasElement);
  },
};

/**
 * The Trash with an active row: Restore first and alone in the row, named after the row, and
 * Delete permanently behind More actions, its label in the error colour and its icon not.
 */
export const TrashHeaderActiveRow: Story = {
  args: {
    actions: headerEntries('trash', TRASH_ONE_TARGET),
    targetName: HEADER_TRASHED_FILE.title,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(rowSequence(canvasElement)).toEqual(['restore', MORE]);
    // This Storybook fetches the catalogue that words the name after the first render.
    await canvas.findByRole('button', { name: 'Restore “Q3 report”' }, CATALOGUE);
    const menu = await openMoreFromKeyboard(canvasElement);
    await expect(menuSequence(menu)).toEqual(['deletePermanently']);
    const item = within(menu).getByRole('menuitem', { name: 'Delete permanently' });
    await expect(item).toHaveFocus();
    const label = item.querySelector('.nxs-satori-action-bar__label--destructive');
    const icon = item.querySelector('mat-icon');
    // The theme's error colour, read from an element that only sets it.
    const probe = item.ownerDocument.createElement('span');
    probe.style.color = 'var(--mat-sys-error)';
    menu.append(probe);
    const error = getComputedStyle(probe).color;
    probe.remove();
    await expect(label).not.toBeNull();
    await expect(getComputedStyle(label as Element).color).toBe(error);
    await expect(getComputedStyle(icon as Element).color).not.toBe(error);
    await closeMoreWithEscape(canvasElement);
  },
};
