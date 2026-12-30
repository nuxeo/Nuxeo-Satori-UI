import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import type { NxsToolbarAction } from '../document-toolbar/document-toolbar.component';
import { NxsViewerTitleBarComponent } from './viewer-title-bar.component';

/** The header menu's entries in the viewer, as `lib-viewer-host` passes them (NXSAT-872). */
const MORE_ACTIONS: readonly NxsToolbarAction[] = [
  ['startProcess', 'Start Process', 'processes', 'work'],
  ['favorite', 'Favourite', 'star', 'work'],
  ['edit', 'Edit', 'pencil', 'work'],
  ['rename', 'Rename', 'note_edit', 'work'],
  ['lock', 'Lock', 'unlocked', 'work'],
  ['addToClipboard', 'Add to Clipboard', 'content_paste', 'organise'],
  ['move', 'Move', 'folder_shortcut', 'organise'],
  ['copy', 'Copy', 'copy', 'organise'],
  ['delete', 'Delete', 'trash', 'organise'],
  ['information', 'Information', 'info', 'manage'],
  ['manageVersions', 'Manage Versions', 'restore', 'manage'],
  ['permissions', 'Permissions', 'users', 'manage'],
  ['share', 'Share', 'share', 'manage'],
  ['export', 'Export', 'file_export', 'manage'],
  ['subscribe', 'Notify Me', 'bell', 'manage'],
].map(([id, label, icon, group]) => ({
  id: `app.headerActions.${id}`,
  label,
  icon,
  overflow: true,
  group: `header.${group}`,
  ...(id === 'favorite' || id === 'subscribe' ? { pressed: id === 'favorite' } : {}),
}));

/**
 * The viewer's actions as a host resolves them, in the prototype's order: Full screen, Copy link,
 * Download and Print, Properties, then the More actions menu. The groups draw the two dividers.
 */
function viewerActions({
  propertiesOpen = false,
  fullscreen = false,
}: {
  readonly propertiesOpen?: boolean;
  readonly fullscreen?: boolean;
} = {}): readonly NxsToolbarAction[] {
  return [
    {
      id: 'viewer.fullscreen',
      label: fullscreen ? 'Exit full screen' : 'Full screen',
      icon: fullscreen ? 'exit_fullscreen' : 'fullscreen',
      group: 'screen',
      pressed: fullscreen,
    },
    { id: 'viewer.copyLink', label: 'Copy link', icon: 'url', group: 'file' },
    { id: 'viewer.download', label: 'Download', icon: 'download', group: 'file' },
    { id: 'viewer.print', label: 'Print', icon: 'printer', group: 'file' },
    {
      id: 'viewer.properties',
      label: 'Properties',
      icon: 'thumbnails',
      iconRotation: 270,
      group: 'panel',
      pressed: propertiesOpen,
    },
    // The More actions menu: the page header's menu for the file (NXSAT-868) without Download,
    // Copy link, Preview and Add to collection, in its order and groups, as the viewer host
    // resolves it from the `headerActions` slot.
    ...MORE_ACTIONS,
  ];
}

/** What moves into More actions at 720px or narrower: Full screen, Copy link and Print. */
const OVERFLOW_WHEN_NARROW = ['viewer.fullscreen', 'viewer.copyLink', 'viewer.print'];

/** Asserts the name is drawn at least `min` pixels wide and nothing in the bar overlaps it. */
async function expectNameRoom(canvasElement: HTMLElement, min: number): Promise<void> {
  const name = canvasElement.querySelector('.nxs-viewer-title-bar__name') as HTMLElement;
  await waitFor(() => expect(name.getBoundingClientRect().width).toBeGreaterThanOrEqual(min));
  const box = name.getBoundingClientRect();
  const next = canvasElement.querySelector('.nxs-viewer-title-bar__next') as HTMLElement;
  // The first control drawn in the actions area, not the area's box: a squeezed area keeps its
  // controls at their size and lets them spill out of it, over the title.
  const firstAction = canvasElement.querySelector(
    '.nxs-viewer-title-bar__actions button',
  ) as HTMLElement;
  const bar = canvasElement.querySelector('.nxs-viewer-title-bar__bar') as HTMLElement;
  const barBox = bar.getBoundingClientRect();
  const lastAction = canvasElement.querySelector('.nxs-viewer-title-bar__close') as HTMLElement;
  await expect(box.right).toBeLessThanOrEqual(next.getBoundingClientRect().left);
  await expect(next.getBoundingClientRect().right).toBeLessThanOrEqual(
    firstAction.getBoundingClientRect().left,
  );
  await expect(lastAction.getBoundingClientRect().right).toBeLessThanOrEqual(barBox.right);
}

/** A bar in a box of the given width, for the layouts that follow the bar's own width. */
function inBox(width: number): Story['render'] {
  return (args) => ({
    props: args,
    template: `<div style="width: ${width}px">
      <nxs-viewer-title-bar
        [location]="location" [name]="name" [docType]="docType"
        [canPrevious]="canPrevious" [canNext]="canNext" [fileSteps]="fileSteps"
        [actions]="actions" [overflowWhenNarrow]="overflowWhenNarrow" [label]="label"
        (previousFile)="previousFile()" (nextFile)="nextFile()"
        (selected)="selected($event)" (closePreview)="closePreview()"
      />
    </div>`,
  });
}

/** The names of the buttons in the bar, in reading order. */
function buttonNames(canvasElement: HTMLElement): string[] {
  return within(canvasElement)
    .getAllByRole('button')
    .map((node) => node.getAttribute('aria-label') ?? node.textContent?.trim() ?? '');
}

/**
 * The full-screen viewer's title bar. It holds no file data: each story passes the location, the
 * name, the type and the actions in, and the actions panel shows what the bar asks the host to do.
 */
const meta: Meta<NxsViewerTitleBarComponent> = {
  title: 'Media/Viewer title bar',
  component: NxsViewerTitleBarComponent,
  tags: ['autodocs'],
  args: {
    location: ['Domain', 'Workspaces', 'Marketing'],
    name: 'Q3 report.pdf',
    docType: 'File',
    canPrevious: true,
    canNext: true,
    fileSteps: true,
    actions: viewerActions(),
    overflowWhenNarrow: OVERFLOW_WHEN_NARROW,
    label: '',
    previousFile: fn(),
    nextFile: fn(),
    selected: fn(),
    closePreview: fn(),
  },
  argTypes: {
    location: {
      control: 'object',
      description: 'The folders the file is in, outermost first. Shown as plain text.',
    },
    name: { control: 'text', description: 'The file’s name. Blank shows “Document preview”.' },
    docType: { control: 'text', description: 'The Nuxeo document type, for the file’s icon.' },
    canPrevious: { control: 'boolean', description: 'Whether there is a file before this one.' },
    canNext: { control: 'boolean', description: 'Whether there is a file after this one.' },
    fileSteps: {
      control: 'boolean',
      description:
        'Whether the file is one of several. `false` draws no Previous file or Next file.',
    },
    actions: {
      control: 'object',
      description:
        'The viewer’s actions, resolved by the host: `group` draws dividers, `pressed` a toggle, `overflow` the More actions menu.',
    },
    overflowWhenNarrow: {
      control: 'object',
      description:
        'The IDs of the actions that move from the row into More actions at 720px wide or narrower.',
    },
    label: {
      control: 'text',
      description: 'The actions group’s accessible name. Blank names it “Viewer actions”.',
    },
    previousFile: { control: false, description: 'Show the file before this one.' },
    nextFile: { control: false, description: 'Show the file after this one.' },
    selected: { control: false, description: 'The action the user ran.' },
    closePreview: { control: false, description: 'Close the viewer.' },
  },
};

export default meta;

type Story = StoryObj<NxsViewerTitleBarComponent>;

/** A file in the middle of the list: location, title with Previous and Next, and the actions. */
export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'File location' })).toBeVisible();
    await expect(canvas.queryAllByRole('link')).toHaveLength(0);
    await expect(canvas.getByRole('heading', { level: 2, name: 'Q3 report.pdf' })).toBeVisible();
    await expect(buttonNames(canvasElement)).toEqual([
      'Previous file',
      'Next file',
      'Full screen',
      'Copy link',
      'Download',
      'Print',
      'Properties',
      'More actions',
      'Close preview',
    ]);
    await userEvent.click(canvas.getByRole('button', { name: 'Next file' }));
    await expect(args.nextFile).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Copy link' }));
    await expect(args.selected).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'viewer.copyLink' }),
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Close preview' }));
    await expect(args.closePreview).toHaveBeenCalledTimes(1);
  },
};

/** A deep path folds into “…”, named “Show hidden levels”, whose menu lists the folders it hides. */
export const LongPathFolded: Story = {
  args: {
    location: [
      'Default domain',
      'Workspaces',
      'Marketing and communications',
      'Campaigns 2026',
      'Quarterly reporting',
      'Board presentations',
      'Final versions',
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const more = await canvas.findByRole('button', { name: 'Show hidden levels' });
    const location = canvas.getByRole('navigation', { name: 'File location' });
    await expect(within(location).getByText('Default domain')).toBeVisible();
    await expect(within(location).getByText('Final versions')).toBeVisible();
    await userEvent.click(more);
    const menu = within(canvasElement.ownerDocument.body);
    const hidden = await menu.findByRole('menuitem', { name: 'Workspaces' });
    await waitFor(() => expect(hidden).toBeVisible());
  },
};

/** The first file of the list: Previous file is disabled. */
export const FirstFile: Story = {
  args: { canPrevious: false },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Previous file' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Next file' })).toBeEnabled();
    await expect(args.previousFile).not.toHaveBeenCalled();
  },
};

/** A file shown on its own, with nothing before or after it: no Previous file or Next file. */
export const OnItsOwn: Story = {
  args: { fileSteps: false, canPrevious: false, canNext: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Previous file' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Next file' })).toBeNull();
  },
};

/** While the file’s properties are being edited the host disables both Previous and Next file. */
export const WhileEditing: Story = {
  args: { canPrevious: false, canNext: false, actions: viewerActions({ propertiesOpen: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Previous file' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Next file' })).toBeDisabled();
  },
};

/** The Properties panel is open: its toggle shows as pressed. */
export const PropertiesOpen: Story = {
  args: { actions: viewerActions({ propertiesOpen: true }) },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const properties = canvas.getByRole('button', { name: 'Properties' });
    await expect(properties).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(properties);
    await expect(args.selected).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'viewer.properties', pressed: true }),
    );
  },
};

/**
 * More actions: the page header's menu for the file, without what the bar has its own button for.
 * Favourite and Notify Me are toggles, so they are checkbox items; the groups draw the dividers.
 */
export const MoreActionsMenu: Story = {
  name: 'More actions menu',
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'More actions' }));
    const menu = await within(document.body).findByRole('menu');
    await waitFor(() =>
      expect(within(menu).getByRole('menuitem', { name: 'Rename' })).toBeVisible(),
    );
    const items = [...menu.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].map(
      (item) => item.getAttribute('data-action-id'),
    );
    await expect(items).toEqual(MORE_ACTIONS.map((action) => action.id));
    await expect(items).not.toContain('viewer.download');
    await expect(within(menu).getByRole('menuitemcheckbox', { name: /Favourite/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // work | organise | manage: two dividers.
    await expect(menu.querySelectorAll('mat-divider')).toHaveLength(2);
    // The menu animates open and takes no pointer until it has.
    const rename = within(menu).getByRole('menuitem', { name: 'Rename' });
    await waitFor(() => expect(getComputedStyle(rename).pointerEvents).not.toBe('none'));
    await userEvent.click(rename);
    await expect(args.selected).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'app.headerActions.rename' }),
    );
  },
};

/**
 * A long name at 800px, where the bar is wide but tight: the actions keep their width and the name
 * is cut short before Next file, never under the actions.
 */
export const LongNameAt800px: Story = {
  name: 'Long name at 800px',
  args: {
    name: 'Quarterly business review for the marketing and communications department, final.pdf',
  },
  render: inBox(800),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('navigation', { name: 'File location' }),
    ).toBeVisible();
    await expectNameRoom(canvasElement, 40);
  },
};

/**
 * In a 375px box: one row, no location, the title on the left. Full screen, Copy link and Print
 * move into More actions, so the row is Download, Properties, More actions and Close preview, with
 * no divider, and the name keeps room.
 */
export const Narrow375px: Story = {
  name: 'Narrow 375px',
  render: inBox(375),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.queryByRole('navigation', { name: 'File location' })).toBeNull(),
    );
    await expect(buttonNames(canvasElement)).toEqual([
      'Previous file',
      'Next file',
      'Download',
      'Properties',
      'More actions',
      'Close preview',
    ]);
    await expect(canvasElement.querySelectorAll('.nxs-document-toolbar__divider')).toHaveLength(0);
    await expectNameRoom(canvasElement, 40);
    await userEvent.click(canvas.getByRole('button', { name: 'More actions' }));
    const menu = await within(document.body).findByRole('menu');
    // Full screen is a toggle, so in the menu it is a checkbox item. The menu animates open.
    await waitFor(() =>
      expect(within(menu).getByRole('menuitemcheckbox', { name: /Full screen/ })).toBeVisible(),
    );
    const items = [...menu.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].map(
      (item) => item.getAttribute('data-action-id'),
    );
    await expect(items.slice(0, 3)).toEqual([
      'viewer.fullscreen',
      'viewer.copyLink',
      'viewer.print',
    ]);
    await userEvent.keyboard('{Escape}');
  },
};

/** In a 320px box: as at 375px, and the file-type icon gives its room to the name. */
export const Narrow320px: Story = {
  name: 'Narrow 320px',
  render: inBox(320),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('.nxs-viewer-title-bar--compact')).not.toBeNull(),
    );
    await expect(canvasElement.querySelector('nxs-doc-type-icon')).toBeNull();
    await expectNameRoom(canvasElement, 40);
  },
};

/** Every control is a Tab stop in reading order; Enter or Space presses a button. */
export const KeyboardContract: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('button', { name: 'Previous file' }).focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.previousFile).toHaveBeenCalledTimes(1);
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Next file' })).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(args.nextFile).toHaveBeenCalledTimes(1);
    for (const name of ['Full screen', 'Copy link', 'Download', 'Print', 'Properties']) {
      await userEvent.tab();
      await expect(canvas.getByRole('button', { name })).toHaveFocus();
    }
    await userEvent.keyboard('{Enter}');
    await expect(args.selected).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'viewer.properties' }),
    );
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'More actions' })).toHaveFocus();
    await userEvent.tab();
    const close = canvas.getByRole('button', { name: 'Close preview' });
    await expect(close).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.closePreview).toHaveBeenCalledTimes(1);
  },
};
