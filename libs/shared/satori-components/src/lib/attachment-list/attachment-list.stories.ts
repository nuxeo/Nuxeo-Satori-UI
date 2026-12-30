import type { Meta, StoryObj } from '@storybook/angular';
import { action } from 'storybook/actions';
import { expect, within } from 'storybook/test';

import { NxsAttachmentListComponent } from './attachment-list.component';

const ITEMS = [
  { id: '1', name: 'Signed copy.pdf', size: 842 * 1024 },
  { id: '2', name: 'Redline draft v3.docx', size: 318 * 1024 },
  { id: '3', name: 'Site photo.jpg', size: 2.4 * 1024 * 1024 },
];

/**
 * The files attached to a document beside its main file, with Download and Remove, and a zone that
 * takes more by picker or drop. The Properties panel's Attachments section.
 */
const meta: Meta<NxsAttachmentListComponent> = {
  title: 'Documents/Attachment list',
  component: NxsAttachmentListComponent,
  tags: ['autodocs'],
  render: (args) => ({
    props: {
      ...args,
      onDownload: action('download'),
      onRemove: action('remove'),
      onFilesAdded: action('filesAdded'),
    },
    template: `
      <div style="inline-size: 304px; padding: 16px; background: var(--mat-sys-surface-container-lowest)">
        <nxs-attachment-list
          [items]="items"
          [readOnly]="readOnly"
          [busy]="busy"
          [error]="error"
          [fresh]="fresh"
          (download)="onDownload($event)"
          (remove)="onRemove($event)"
          (filesAdded)="onFilesAdded($event)"
        />
      </div>
    `,
  }),
  args: { items: ITEMS, readOnly: false, busy: false, error: '', fresh: [] },
  argTypes: {
    items: {
      control: 'object',
      description: 'The attachments, each `{ id, name, size }`, size in bytes or `null`.',
    },
    readOnly: { control: 'boolean', description: 'Hides the zone and every Remove.' },
    busy: {
      control: 'boolean',
      description: 'While a change is on its way: Remove and the zone wait.',
    },
    error: {
      control: 'text',
      description: 'Why the last files were not attached, shown on the zone.',
    },
    fresh: {
      control: 'object',
      description: 'Ids of attachments just added, tinted for a moment.',
    },
  },
};

export default meta;

type Story = StoryObj<NxsAttachmentListComponent>;

/** Three attachments, each with Download and Remove, and the zone. */
export const Attached: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findAllByRole('listitem')).toHaveLength(3);
    await expect(canvas.getByRole('button', { name: 'Download Signed copy.pdf' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Remove Signed copy.pdf' })).toBeVisible();
    await expect(canvas.getByText('842 KB')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Upload attachment or drop files here' }),
    ).toBeVisible();
  },
};

/** Nothing attached: the empty line, and the zone to add the first file. */
export const Empty: Story = {
  args: { items: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('There are no attachments')).toBeVisible();
    await expect(canvas.queryByRole('list')).toBeNull();
    await expect(
      canvas.getByRole('button', { name: 'Upload attachment or drop files here' }),
    ).toBeEnabled();
  },
};

/** For a reader who may not change the document: Download only. */
export const ReadOnly: Story = {
  args: { readOnly: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Download Signed copy.pdf' }),
    ).toBeVisible();
    await expect(canvas.queryByRole('button', { name: /Remove/ })).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Upload attachment/ })).toBeNull();
  },
};

/** A file that was not attached: the reason on the zone, announced. */
export const NotAttached: Story = {
  args: { error: 'Signed copy.pdf: Already attached. Rename the file or remove the old one.' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('Already attached');
    const zone = canvas.getByRole('button', { name: 'Upload attachment or drop files here' });
    await expect(zone).toHaveAccessibleDescription(/Already attached/);
  },
};

/** A file just attached, tinted so the confirmation is in the list itself. */
export const JustAdded: Story = { args: { fresh: ['3'] } };
