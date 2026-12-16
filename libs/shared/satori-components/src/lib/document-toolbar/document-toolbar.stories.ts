import { signal } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import {
  componentWrapperDecorator,
  moduleMetadata,
  type Meta,
  type StoryObj,
} from '@storybook/angular';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';

import {
  BROWSE_ONE_TARGET,
  BROWSE_SEVERAL_TARGETS,
  HEADER_FILE,
  HEADER_TRASHED_FILE,
  TRASH_ONE_TARGET,
  headerEntries,
} from '../../../.storybook/header-action-sets';
import { NxsDocumentToolbarComponent, type NxsToolbarAction } from './document-toolbar.component';

/** The packaged `toolbar` slot for a File the user can edit, locked by someone else. */
const FILE_TOOLBAR: readonly NxsToolbarAction[] = [
  { id: 'app.toolbar.edit', label: 'Edit', icon: 'pencil' },
  { id: 'app.toolbar.addToCollection', label: 'Add to collection', icon: 'bookmark' },
  {
    id: 'app.toolbar.unlock',
    label: 'Unlock',
    icon: 'lock',
    tooltip: 'Locked by Jane Doe on May 3, 2026',
    active: true,
  },
  { id: 'app.toolbar.addToFavorites', label: 'Add to Favorites', icon: 'star' },
  { id: 'app.toolbar.share', label: 'Share', icon: 'share' },
  { id: 'app.toolbar.delete', label: 'Delete', icon: 'trash' },
  { id: 'app.toolbar.publish', label: 'Publish document', icon: 'publish', overflow: true },
  { id: 'app.toolbar.subscribe', label: 'Notify Me', icon: 'bell', overflow: true },
  {
    id: 'app.toolbar.addToClipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    overflow: true,
  },
  { id: 'app.toolbar.export', label: 'Export', icon: 'import_export', overflow: true },
  { id: 'app.toolbar.startProcess', label: 'Start Process', icon: 'processes', overflow: true },
];

/**
 * The action row of a document page. The host resolves its `toolbar` slot into entries — labels
 * translated, rules and enabled rules evaluated, tooltips chosen — and runs the one `selected`
 * names; the toolbar runs nothing itself.
 */
const meta: Meta<NxsDocumentToolbarComponent> = {
  title: 'Documents/Document toolbar',
  component: NxsDocumentToolbarComponent,
  tags: ['autodocs'],
  args: {
    actions: FILE_TOOLBAR,
    label: '',
    moreLabel: '',
    targetName: '',
    actionHandler: fn(),
    selected: fn(),
  },
  argTypes: {
    actions: {
      description:
        'Every entry in display order, already translated; `overflow` puts one behind the menu.',
    },
    label: {
      control: 'text',
      description: 'The group’s accessible name. Blank falls back to “Document actions”.',
    },
    moreLabel: {
      control: 'text',
      description: 'The menu button’s name and tooltip. Blank falls back to “More actions”.',
    },
    targetName: {
      control: 'text',
      description:
        'The one item the entries act on, such as the active row’s title. Each inline entry’s accessible name ends with it; blank, every name is plain.',
    },
    actionHandler: {
      control: false,
      description:
        'Called with the entry the user ran, as `selected` emits it. What a host rendering the ID through an outlet passes.',
    },
    selected: { control: false, description: 'The entry the user ran. Never a disabled one.' },
  },
};

export default meta;

type Story = StoryObj<NxsDocumentToolbarComponent>;

/** Six inline actions and five behind "More actions"; the padlock is drawn as on. */
export const FileLockedByAnotherUser: Story = {};

export const KeyboardContract: Story = {
  args: {
    actions: FILE_TOOLBAR.map((action) =>
      action.id === 'app.toolbar.edit' ? { ...action, disabled: true } : action,
    ),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const edit = canvas.getByRole('button', { name: 'Edit' });
    edit.focus();
    await expect(edit).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    await expect(args.selected).not.toHaveBeenCalled();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Add to collection' })).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(args.selected).toHaveBeenCalledWith(FILE_TOOLBAR[1]);
    await expect(args.actionHandler).toHaveBeenCalledWith(FILE_TOOLBAR[1]);
  },
};

/** A user with Read only: the edit actions' enabled rules say no, so they stay visible and inert. */
export const ReadOnlyUser: Story = {
  args: {
    actions: FILE_TOOLBAR.map((action) =>
      ['app.toolbar.edit', 'app.toolbar.unlock', 'app.toolbar.delete'].includes(action.id)
        ? { ...action, disabled: true, active: false }
        : action,
    ),
  },
};

/**
 * A disabled action is drawn in the UX guide's disabled colour, on-surface at 38%, not the icon grey
 * of the enabled ones beside it. The toolbar's colour rule and Material's disabled rule are equally
 * specific, so the later stylesheet wins. In the app the header's icon buttons put Material's first
 * and the toolbar's grey won, so every disabled action looked enabled. The hidden icon button here
 * gives the story the app's order; without it the story passed while the app was wrong.
 */
export const DisabledLooksDisabled: Story = {
  args: ReadOnlyUser.args,
  decorators: [
    moduleMetadata({ imports: [MatIconButton] }),
    componentWrapperDecorator(
      (story) =>
        `<button mat-icon-button type="button" hidden aria-hidden="true"></button>${story}`,
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const edit = canvas.getByRole('button', { name: 'Edit' });
    const share = canvas.getByRole('button', { name: 'Share' });
    await expect(edit).toHaveAttribute('aria-disabled', 'true');
    await expect(share).not.toHaveAttribute('aria-disabled');
    // The guide's disabled colour, resolved by this browser in this theme.
    const probe = canvasElement.ownerDocument.createElement('span');
    probe.style.color = 'color-mix(in srgb, var(--mat-sys-on-surface) 38%, transparent)';
    canvasElement.append(probe);
    const disabledColour = getComputedStyle(probe).color;
    probe.remove();
    // A theme without the token would leave the probe inheriting, and the comparison meaningless.
    await expect(disabledColour).toMatch(/\b0?\.38\b/);
    const colourOf = (button: HTMLElement): string => getComputedStyle(button).color;
    await expect(colourOf(edit)).not.toBe(colourOf(share));
    await expect(colourOf(edit)).toBe(disabledColour);
  },
};

/** Opened with Enter from the focused menu button, so the first overflow entry has focus. */
export const MoreActionsOpen: Story = {
  // Leaves the menu open: the with-and-without-Satori capture screenshots this story.
  play: async ({ args, canvasElement }) => {
    (await within(canvasElement).findByRole('button', { name: 'More actions' })).focus();
    await userEvent.keyboard('{Enter}');
    const menu = within(await within(canvasElement.ownerDocument.body).findByRole('menu'));
    await waitFor(() =>
      expect(menu.getByRole('menuitem', { name: 'Publish document' })).toHaveFocus(),
    );
    await expect(args.selected).not.toHaveBeenCalled();
  },
};

/** Nothing overflows: no menu button renders, rather than one that opens an empty menu. */
export const NothingOverflows: Story = {
  args: { actions: FILE_TOOLBAR.filter((action) => !action.overflow) },
};

/** The design's header bar, each entry in its group: two in the row, three in the menu. */
const GROUPED_TOOLBAR: readonly NxsToolbarAction[] = [
  { id: 'acme.toolbar.copyLink', label: 'Copy link', icon: 'share', group: 'share' },
  {
    id: 'app.toolbar.addToCollection',
    label: 'Add to collection',
    icon: 'add_list',
    group: 'share',
  },
  { id: 'acme.toolbar.preview', label: 'Preview', icon: 'publish', group: 'share' },
  {
    id: 'acme.toolbar.showDetails',
    label: 'Show details',
    icon: 'star',
    active: true,
    group: 'view',
  },
  {
    id: 'acme.toolbar.download',
    label: 'Download',
    icon: 'import_export',
    overflow: true,
    group: 'actions',
  },
  {
    id: 'app.toolbar.startProcess',
    label: 'Start Process',
    icon: 'processes',
    overflow: true,
    group: 'actions',
  },
  {
    id: 'app.toolbar.addToFavorites',
    label: 'Favourite',
    icon: 'star',
    overflow: true,
    group: 'actions',
  },
  {
    id: 'app.toolbar.addToClipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    overflow: true,
    group: 'clipboard',
  },
  { id: 'app.toolbar.delete', label: 'Delete', icon: 'trash', overflow: true, group: 'clipboard' },
  {
    id: 'acme.toolbar.permissions',
    label: 'Permissions',
    icon: 'lock',
    overflow: true,
    group: 'admin',
  },
  { id: 'app.toolbar.subscribe', label: 'Notify Me', icon: 'bell', overflow: true, group: 'admin' },
];

/**
 * The design's header bar, grouped. `group` draws a divider wherever two neighbours' groups differ:
 * one in the row, between Preview and Show details, and one between each pair of groups in the
 * menu. None before "More actions" nor after the menu's last entry. Leaves the menu open, so both
 * kinds of divider show.
 */
export const GroupedWithDividers: Story = {
  args: { actions: GROUPED_TOOLBAR },
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('[role="group"]');
    const sequence = [...(row?.children ?? [])].map((node) =>
      node.classList.contains('mat-divider') ? '|' : node.getAttribute('data-action-id'),
    );
    await expect(sequence).toEqual([
      'acme.toolbar.copyLink',
      'app.toolbar.addToCollection',
      'acme.toolbar.preview',
      '|',
      'acme.toolbar.showDetails',
      null,
    ]);
    (await within(canvasElement).findByRole('button', { name: 'More actions' })).focus();
    await userEvent.keyboard('{Enter}');
    const menu = await within(canvasElement.ownerDocument.body).findByRole('menu');
    await waitFor(() => expect(within(menu).getAllByRole('separator')).toHaveLength(2));
    await expect(menu.querySelector('.mat-mdc-menu-content > :last-child')).toHaveAttribute(
      'data-action-id',
      'app.toolbar.subscribe',
    );
  },
};

/**
 * The same bar with Preview and Delete, each the last entry of its group, hidden, as a page hides an
 * entry its rules reject: the dividers between the groups stay.
 */
export const GroupedWithLastEntriesHidden: Story = {
  args: {
    actions: GROUPED_TOOLBAR.filter(
      (action) => !['acme.toolbar.preview', 'app.toolbar.delete'].includes(action.id),
    ),
  },
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('[role="group"]');
    const sequence = [...(row?.children ?? [])].map((node) =>
      node.classList.contains('mat-divider') ? '|' : node.getAttribute('data-action-id'),
    );
    await expect(sequence).toEqual([
      'acme.toolbar.copyLink',
      'app.toolbar.addToCollection',
      '|',
      'acme.toolbar.showDetails',
      null,
    ]);
  },
};

/** The header bar with a selected document: Show details is a toggle, and so is Notify Me. */
const TOGGLE_TOOLBAR: readonly NxsToolbarAction[] = [
  { id: 'acme.toolbar.copyLink', label: 'Copy link', icon: 'copy' },
  { id: 'app.toolbar.addToCollection', label: 'Add to collection', icon: 'add_list' },
  { id: 'acme.toolbar.preview', label: 'Preview', icon: 'view' },
  { id: 'acme.toolbar.details', label: 'Show details', icon: 'panel_open', pressed: false },
  { id: 'acme.toolbar.download', label: 'Download', icon: 'download', overflow: true },
  {
    id: 'app.toolbar.subscribe',
    label: 'Notify Me',
    icon: 'bell',
    overflow: true,
    pressed: true,
  },
];

/**
 * Show details is a toggle: `pressed` defined makes it `aria-pressed`, drawn pressed while on. The
 * toolbar only reports the press; this story's host flips `pressed` on `selected`, as a page does
 * when it opens or closes its details panel. Notify Me, in the menu, is a checkbox item.
 */
export const Toggle: Story = {
  args: { actions: TOGGLE_TOOLBAR },
  render: (args) => {
    const actions = signal<readonly NxsToolbarAction[]>(args.actions);
    // `fn()` in `args` stands in for the output, so the Actions panel still records the press.
    const record = args.selected as unknown as (entry: NxsToolbarAction) => void;
    return {
      props: {
        ...args,
        actions,
        run: (entry: NxsToolbarAction) => {
          record(entry);
          if (entry.pressed === undefined) return;
          actions.update((list) =>
            list.map((action) =>
              action.id === entry.id ? { ...action, pressed: !action.pressed } : action,
            ),
          );
        },
      },
      template: `<nxs-document-toolbar [actions]="actions()" [label]="label" [moreLabel]="moreLabel" (selected)="run($event)" />`,
    };
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const details = canvas.getByRole('button', { name: 'Show details' });
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas.getByRole('button', { name: 'Preview' })).not.toHaveAttribute(
      'aria-pressed',
    );
    await userEvent.click(details);
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'true'));
    await expect(args.selected).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acme.toolbar.details', pressed: false }),
    );
    details.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'false'));
    await userEvent.keyboard(' ');
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'true'));
  },
};

// ── The page header's action sets (NXSAT-881) ──────────────────────────────────────────────────
// The packaged `headerActions` slot, resolved by the real rule and slot registries for each target
// and mapped as Browse and the Trash map it (`.storybook/header-action-sets.ts`). Each play function
// pins the order, the dividers, the toggles and the names it shows.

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

/** Opens More actions from the keyboard and waits for focus on the first entry that can be pressed. */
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
      // The first entry that can be pressed: a disabled one, such as Copy link moved here for several
      // targets (NXSAT-906), is skipped by the menu's keyboard focus.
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

/**
 * The focused control shows a 2px ring: the toolbar's own outline, or, where the theme turns on
 * Material's strong focus indicators and the outline steps aside, Material's ring.
 */
function showsFocusRing(element: Element | null): boolean {
  if (!element) return false;
  const own = getComputedStyle(element);
  if (own.visibility === 'hidden' || parseFloat(own.opacity) === 0) return false;
  if (
    own.outlineStyle !== 'none' &&
    parseFloat(own.outlineWidth) >= 2 &&
    colourAlpha(own.outlineColor) > 0
  ) {
    return true;
  }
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
    before.borderTopStyle !== 'none' &&
    parseFloat(before.borderTopWidth) >= 2 &&
    colourAlpha(before.borderTopColor) > 0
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
 * notations (`rgb(r g b / a)`, `color(srgb … / a)`, `oklch(… / a)`); 1 when it carries none.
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
 * The check's own negative controls: an outline in a transparent colour and a `::before` ring at
 * zero opacity are both drawn and both invisible, so {@link showsFocusRing} must refuse each, and
 * accept the same ring made visible — or a green ring assertion would prove nothing.
 */
async function focusRingCheckRefusesInvisibleRings(canvasElement: HTMLElement): Promise<void> {
  const doc = canvasElement.ownerDocument;
  const style = doc.createElement('style');
  style.textContent =
    // Doubled to outrank Material's own `.mat-focus-indicator::before`, which hides it.
    '.nxs-ring-probe.nxs-ring-probe::before { content: ""; display: block; position: absolute;' +
    ' inset: 0; border: 2px solid rgb(0, 0, 0); opacity: 1; }' +
    '.nxs-ring-probe.nxs-ring-probe--faded::before { opacity: 0; }';
  const transparentOutline = doc.createElement('button');
  transparentOutline.style.outline = '2px solid transparent';
  const clearOutline = doc.createElement('button');
  clearOutline.style.outline = '2px solid rgba(0, 0, 0, 0)';
  const visibleOutline = doc.createElement('button');
  visibleOutline.style.outline = '2px solid rgb(0, 0, 0)';
  const fadedBefore = doc.createElement('button');
  fadedBefore.className = 'nxs-ring-probe nxs-ring-probe--faded';
  const visibleBefore = doc.createElement('button');
  visibleBefore.className = 'nxs-ring-probe';
  const probes = [transparentOutline, clearOutline, visibleOutline, fadedBefore, visibleBefore];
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
    await expect(showsFocusRing(transparentOutline)).toBe(false);
    await expect(showsFocusRing(clearOutline)).toBe(false);
    await expect(showsFocusRing(fadedBefore)).toBe(false);
    await expect(showsFocusRing(visibleOutline)).toBe(true);
    await expect(showsFocusRing(visibleBefore)).toBe(true);
    await expect(showsFocusRing(fadedIndicator)).toBe(false);
    await expect(showsFocusRing(visibleIndicator)).toBe(true);
  } finally {
    for (const probe of probes) probe.remove();
    style.remove();
  }
}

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
 * A host that flips a toggle's `pressed` on `selected`, as Browse does when Show details opens or
 * closes its panel, and records the press in the Actions panel.
 */
function toggleHost(args: Record<string, unknown>) {
  const actions = signal<readonly NxsToolbarAction[]>(args['actions'] as NxsToolbarAction[]);
  const record = args['selected'] as unknown as (entry: NxsToolbarAction) => void;
  return {
    props: {
      ...args,
      actions,
      run: (entry: NxsToolbarAction) => {
        record(entry);
        if (entry.pressed === undefined) return;
        actions.update((list) =>
          list.map((action) =>
            action.id === entry.id ? { ...action, pressed: !action.pressed } : action,
          ),
        );
      },
    },
    template: `<nxs-document-toolbar [actions]="actions()" [label]="label" [moreLabel]="moreLabel" [targetName]="targetName" (selected)="run($event)" />`,
  };
}

/**
 * The page header with an active row, a File: the packaged set for one target, named after it.
 * Copy link, Add to collection, Preview, a divider, Show details — a toggle, its icon on its side —
 * then More actions, whose menu has four groups and two toggles, Favourite and Notify Me.
 *
 * Each inline button's accessible name ends with the row's name, `Copy link “Product imagery”`; the
 * More actions button and the menu entries stay plain. The play walks it from the keyboard: Tab
 * along the row, Enter on Show details, Enter on More actions, Down, and Escape back to the button.
 * Leaves Show details pressed and the menu closed.
 */
export const PageHeaderActiveRow: Story = {
  args: {
    actions: headerEntries('browse', BROWSE_ONE_TARGET),
    label: 'Selected item actions',
    moreLabel: 'More actions',
    targetName: HEADER_FILE.title,
  },
  render: (args) => toggleHost(args),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(rowSequence(canvasElement)).toEqual(ONE_TARGET_ROW);
    const named = (label: string) =>
      canvas.getByRole('button', { name: `${label} “Product imagery”` });
    const copyLink = named('Copy link');
    const details = named('Show details');
    for (const label of ['Add to collection', 'Preview']) {
      await expect(named(label)).not.toHaveAttribute('aria-pressed');
    }
    await expect(copyLink).not.toHaveAttribute('aria-pressed');
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    // Satori's `thumbnails` turned a quarter anticlockwise, as the UX guide's icon audit says.
    await expect(details.querySelector<HTMLElement>('mat-icon')?.style.transform).toBe(
      'rotate(270deg)',
    );
    await expect(canvas.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    await expect(canvas.getByRole('group', { name: 'Selected item actions' })).toBeInTheDocument();

    // Tab walks the row in order, each stop with its ring; the divider is no stop.
    await focusRingCheckRefusesInvisibleRings(canvasElement);
    const more = canvas.getByRole('button', { name: 'More actions' });
    copyLink.focus();
    await ringOnlyOn(canvasElement, copyLink);
    await userEvent.tab();
    await ringOnlyOn(canvasElement, named('Add to collection'));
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
    await expect(args.selected).toHaveBeenCalledWith(
      expect.objectContaining({ id: `${ID}showDetails`, pressed: false }),
    );
    await userEvent.tab();
    await ringOnlyOn(canvasElement, more);

    const menu = await openMoreFromKeyboard(canvasElement);
    await expect(menuSequence(menu)).toEqual(ONE_TARGET_MENU);
    await expect(showsFocusRing(canvasElement.ownerDocument.activeElement)).toBe(true);
    await expect(within(menu).getAllByRole('separator')).toHaveLength(3);
    const items = within(menu);
    await expect(items.getByRole('menuitem', { name: 'Download' })).toHaveFocus();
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
  args: {
    actions: headerEntries('browse', BROWSE_ONE_TARGET),
    label: 'Selected item actions',
    moreLabel: 'More actions',
    targetName: '',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(rowSequence(canvasElement)).toEqual(ONE_TARGET_ROW);
    // UX guide, Foundations, "Spacing": 4px between icon buttons, the divider 8px clear each side.
    await expect(rowGaps(canvasElement)).toEqual([4, 4, 8, 8, 4]);
    for (const label of ['Copy link', 'Add to collection', 'Preview', 'Show details']) {
      await expect(canvas.getByRole('button', { name: label })).toBeInTheDocument();
    }
    for (const button of canvas.getAllByRole('button')) {
      await expect(button.textContent).not.toMatch(/[“”]/);
    }
  },
};

/**
 * Two rows checked: no focused document. Copy link and Preview are for one target, so they sit
 * disabled at the top of the menu, and Download zip and Add to Clipboard fill their slots beside
 * Add to collection. No toggles, no target name.
 */
export const PageHeaderSeveralChecked: Story = {
  args: {
    actions: headerEntries('browse', BROWSE_SEVERAL_TARGETS),
    label: 'Selected item actions',
    moreLabel: 'More actions',
    targetName: '',
  },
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
    label: 'Selected item actions',
    moreLabel: 'More actions',
    targetName: HEADER_TRASHED_FILE.title,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(rowSequence(canvasElement)).toEqual(['restore', MORE]);
    await expect(canvas.getByRole('button', { name: 'Restore “Q3 report”' })).toBeInTheDocument();
    const menu = await openMoreFromKeyboard(canvasElement);
    await expect(menuSequence(menu)).toEqual(['deletePermanently']);
    const item = within(menu).getByRole('menuitem', { name: 'Delete permanently' });
    await expect(item).toHaveFocus();
    const label = item.querySelector('.nxs-document-toolbar__label--destructive');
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
