import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, within } from 'storybook/test';

import { NxsPagerComponent } from './pager.component';

/**
 * The pager under a list the server pages: First, Previous, Next and, once the total is known, Last,
 * with the range and an optional "Items per page" select. Nuxeo counts a folder's children only when
 * they fit on one page, so the pager shows "of N" and Last only for a real total and follows
 * `hasNextPage` for Next.
 */
const meta: Meta<NxsPagerComponent> = {
  title: 'Tables/Pager',
  component: NxsPagerComponent,
  tags: ['autodocs'],
  args: {
    pageIndex: 1,
    pageSize: 50,
    itemCount: 50,
    totalSize: -2,
    hasNextPage: true,
    disabled: false,
    label: '',
    pageSizeOptions: [],
    pageChange: fn(),
    pageSizeChange: fn(),
  },
  argTypes: {
    pageIndex: {
      control: { type: 'number', min: 0 },
      description: 'The page on screen, from zero.',
    },
    pageSize: {
      control: { type: 'number', min: 1 },
      description: 'How many items a full page holds.',
    },
    itemCount: {
      control: { type: 'number', min: 0 },
      description: 'How many items the page on screen holds.',
    },
    totalSize: {
      control: 'number',
      description: 'Every item across every page; negative when the server did not count them.',
    },
    hasNextPage: { control: 'boolean', description: 'Whether the server has another page.' },
    disabled: { control: 'boolean', description: 'Disables both buttons while a page loads.' },
    label: {
      control: 'text',
      description:
        'The landmark’s accessible name, already translated. Blank, or only whitespace or zero-width characters, names it “Pages”.',
    },
    pageSizeOptions: {
      control: 'object',
      description:
        'The sizes the “Items per page” select offers, such as [25, 50, 100]. None shows no select.',
    },
    pageChange: { control: false, description: 'The page index to load.' },
    pageSizeChange: { control: false, description: 'The page size chosen in the select.' },
  },
};

export default meta;

type Story = StoryObj<NxsPagerComponent>;

/** The second page of a folder Nuxeo did not count: the range, with no total. */
export const UncountedFolder: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Showing 51–100')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Next page' }));
    await expect(args.pageChange).toHaveBeenCalledWith(2);
  },
};

/** The last page of a collection, which Nuxeo counts: "of N" appears and Next is disabled. */
export const LastPageOfACountedList: Story = {
  args: { itemCount: 10, totalSize: 60, hasNextPage: false },
};

/**
 * A list Nuxeo counted, with room for more pages: "of N" appears and so does Last, which goes to the
 * last page. First is always there, and is disabled on the first page.
 */
export const KnownTotal: Story = {
  args: { itemCount: 50, totalSize: 172, hasNextPage: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Showing 51–100 of 172')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Last page' }));
    await expect(args.pageChange).toHaveBeenCalledWith(3);
    await userEvent.click(canvas.getByRole('button', { name: 'First page' }));
    await expect(args.pageChange).toHaveBeenCalledWith(0);
  },
};

/**
 * A page that offers sizes and handles the choice shows the "Items per page" select. A page that
 * passes none shows no select, because a choice nothing handled would do nothing.
 */
export const WithPageSize: Story = {
  args: { itemCount: 50, totalSize: 172, hasNextPage: true, pageSizeOptions: [25, 50, 100] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('combobox', { name: 'Items per page' })).toBeVisible();
  },
};

/** The server offered a next page that was empty: the range gives way to "No more items". */
export const PastTheEnd: Story = {
  args: { pageIndex: 2, itemCount: 0, hasNextPage: false },
};

/** While the next page loads, neither button can be pressed twice. */
export const Loading: Story = {
  args: { disabled: true },
};

export const KeyboardContract: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const previous = canvas.getByRole('button', { name: 'Previous page' });
    const next = canvas.getByRole('button', { name: 'Next page' });
    previous.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.pageChange).toHaveBeenLastCalledWith(0);
    await userEvent.tab();
    await expect(next).toHaveFocus();
    await userEvent.keyboard(' ');
    // The pager remembers the page Previous moved to (0), so Next asks for 1, not 2.
    await expect(args.pageChange).toHaveBeenLastCalledWith(1);
    await userEvent.tab({ shift: true });
    await expect(previous).toHaveFocus();
  },
};
