import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { NxsColumnFilterComponent } from './column-filter.component';
import type { NxsColumnFilterOption } from './column-filter.model';

const types: readonly NxsColumnFilterOption[] = ['Collection', 'File', 'Folder', 'Note'].map(
  (type) => ({ value: type, label: type }),
);

const meta: Meta<NxsColumnFilterComponent> = {
  title: 'Tables/Column filter',
  component: NxsColumnFilterComponent,
  tags: ['autodocs'],
  args: {
    definition: { key: 'title', kind: 'text', title: 'Name', fieldLabel: 'Enter the name' },
    value: null,
    options: [],
    loading: false,
    failed: false,
    apply: fn(),
    clear: fn(),
    dismiss: fn(),
  },
  render: (args) => ({
    props: args,
    // The host places the box, as the table does with an overlay under its funnel.
    template: `<nxs-column-filter
  [definition]="definition"
  [value]="value"
  [options]="options"
  [loading]="loading"
  [failed]="failed"
  (apply)="apply($event)"
  (clear)="clear()"
  (dismiss)="dismiss()"
/>`,
  }),
};

export default meta;

type Story = StoryObj<NxsColumnFilterComponent>;

/** A text filter: the name's. Apply, or Enter, returns what was typed. */
export const Text: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('textbox', { name: 'Enter the name' });
    await expect(field).toHaveFocus();
    await userEvent.type(field, '  invoice ');
    await userEvent.click(canvas.getByRole('button', { name: 'Apply' }));
    await expect(args.apply).toHaveBeenCalledWith('invoice');
  },
};

/** A checkbox list: the types a folder holds. Nothing ticked applies nothing. */
export const Options: Story = {
  args: {
    definition: { key: 'type', kind: 'options', title: 'Type' },
    options: types,
    value: ['Note'],
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('checkbox', { name: 'Note' })).toBeChecked();
    await userEvent.click(canvas.getByRole('checkbox', { name: 'File' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Apply' }));
    await expect(args.apply).toHaveBeenCalledWith(['Note', 'File']);
  },
};

/** A long list gets a Search field: a vocabulary, say. */
export const SearchableOptions: Story = {
  args: {
    definition: { key: 'nature', kind: 'options', title: 'Nature', searchable: true },
    options: ['Article', 'Acknowledgement', 'Memo', 'Notification', 'Report'].map((label) => ({
      value: label.toLowerCase(),
      label,
    })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox', { name: 'Search' }), 'not');
    await waitFor(() => expect(canvas.getAllByRole('checkbox')).toHaveLength(1));
    await expect(canvas.getByRole('checkbox', { name: 'Notification' })).toBeVisible();
  },
};

/** A date range: From and To, either of which may be left open. */
export const DateRange: Story = {
  args: { definition: { key: 'created', kind: 'date-range', title: 'Created' } },
};

/** The options are still being fetched. */
export const Loading: Story = {
  args: { definition: { key: 'type', kind: 'options', title: 'Type' }, loading: true },
};

/** The options could not be fetched. */
export const Failed: Story = {
  args: { definition: { key: 'type', kind: 'options', title: 'Type' }, failed: true },
};

/** Escape closes the box without applying. */
export const Dismissal: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox', { name: 'Enter the name' }), 'draft');
    await userEvent.keyboard('{Escape}');
    await expect(args.dismiss).toHaveBeenCalledTimes(1);
    await expect(args.apply).not.toHaveBeenCalled();
  },
};
