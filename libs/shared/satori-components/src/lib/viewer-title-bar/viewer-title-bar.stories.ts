import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import type { NxsToolbarAction } from '../document-toolbar/document-toolbar.component';
import { NxsViewerTitleBarComponent } from './viewer-title-bar.component';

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
    {
      id: 'app.toolbar.addToFavorites',
      label: 'Add to Favorites',
      icon: 'star',
      overflow: true,
      group: 'follow',
    },
    {
      id: 'app.toolbar.subscribe',
      label: 'Notify Me',
      icon: 'bell',
      overflow: true,
      group: 'follow',
    },
    { id: 'app.toolbar.share', label: 'Share', icon: 'share', overflow: true, group: 'share' },
    { id: 'app.toolbar.lock', label: 'Lock', icon: 'unlocked', overflow: true, group: 'edit' },
    { id: 'app.toolbar.delete', label: 'Delete', icon: 'trash', overflow: true, group: 'remove' },
  ];
}

/** What the prototype hides at 720px or narrower: Full screen and Print. */
const HIDDEN_WHEN_NARROW = ['viewer.fullscreen', 'viewer.print'];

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
    actions: viewerActions(),
    hiddenWhenNarrow: HIDDEN_WHEN_NARROW,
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
    actions: {
      control: 'object',
      description:
        'The viewer’s actions, resolved by the host: `group` draws dividers, `pressed` a toggle, `overflow` the More actions menu.',
    },
    hiddenWhenNarrow: {
      control: 'object',
      description: 'The IDs of the actions that leave the row at 720px wide or narrower.',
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
 * In a 375px box: one row, no location, the title on the left. Full screen and Print leave the
 * row; Copy link stays, since the More actions menu does not hold it. One divider is left, between
 * Download and Properties.
 */
export const Narrow375px: Story = {
  name: 'Narrow 375px',
  render: (args) => ({
    props: args,
    template: `<div style="width: 375px">
      <nxs-viewer-title-bar
        [location]="location" [name]="name" [docType]="docType"
        [canPrevious]="canPrevious" [canNext]="canNext"
        [actions]="actions" [hiddenWhenNarrow]="hiddenWhenNarrow" [label]="label"
        (previousFile)="previousFile()" (nextFile)="nextFile()"
        (selected)="selected($event)" (closePreview)="closePreview()"
      />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.queryByRole('navigation', { name: 'File location' })).toBeNull(),
    );
    await expect(buttonNames(canvasElement)).toEqual([
      'Previous file',
      'Next file',
      'Copy link',
      'Download',
      'Properties',
      'More actions',
      'Close preview',
    ]);
    await expect(canvasElement.querySelectorAll('.nxs-document-toolbar__divider')).toHaveLength(1);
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
