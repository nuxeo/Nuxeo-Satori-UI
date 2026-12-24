import type { Meta, StoryObj } from '@storybook/angular';
import { expect, within } from 'storybook/test';

import { NxsProcessListComponent } from './process-list.component';

/**
 * The processes a document takes part in, running or finished. The Properties panel's Linked
 * processes section.
 */
const meta: Meta<NxsProcessListComponent> = {
  title: 'Documents/Process list',
  component: NxsProcessListComponent,
  tags: ['autodocs'],
  render: (args) => ({
    props: args,
    template: `
      <div style="inline-size: 304px; padding: 16px; background: var(--mat-sys-surface-container-lowest)">
        <nxs-process-list [processes]="processes" />
      </div>
    `,
  }),
  args: {
    processes: [
      { id: '1', name: 'Serial Document Review', status: 'running' },
      { id: '2', name: 'Parallel Document Review', status: 'done' },
      { id: '3', name: 'Claim review', status: 'canceled' },
    ],
  },
  argTypes: {
    processes: {
      control: 'object',
      description:
        'The processes, each `{ id, name, status }` with status `running`, `done` or `canceled`.',
    },
  },
};

export default meta;

type Story = StoryObj<NxsProcessListComponent>;

/** Running and finished processes. */
export const Linked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const items = await canvas.findAllByRole('listitem');
    await expect(items).toHaveLength(3);
    await expect(items[0]).toHaveTextContent('Serial Document Review');
    await expect(items[0]).toHaveTextContent('In progress');
    await expect(items[1]).toHaveTextContent('Completed');
    // The comma between name and status is for a screen reader only: it takes no space on screen.
    const pause = items[0].querySelector('.nxs-process-list__pause') as HTMLElement;
    await expect(pause).toHaveTextContent(',');
    await expect(getComputedStyle(pause).position).toBe('absolute');
    await expect(pause.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  },
};

/** No process is linked to the document. */
export const Empty: Story = {
  args: { processes: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No processes are linked to this file')).toBeVisible();
    await expect(canvas.queryByRole('list')).toBeNull();
  },
};
