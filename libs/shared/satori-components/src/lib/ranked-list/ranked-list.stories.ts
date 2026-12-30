import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular';
import { expect, spyOn, userEvent, waitFor, within } from 'storybook/test';

import { provideStoryRouter } from '../../../.storybook/story-router';
import { NxsRankedListComponent, type NxsRankedListItem } from './ranked-list.component';

const SEARCHES: readonly NxsRankedListItem[] = [
  { label: 'invoice 2026', value: 4210 },
  { label: 'contract renewal', value: 1876 },
  { label: 'brand guidelines', value: 954 },
  { label: 'onboarding', value: 312 },
  { label: 'holiday policy', value: 47 },
  { label: 'expenses', value: 12 },
];

const DOWNLOADS: readonly NxsRankedListItem[] = [
  {
    label: 'Contract 2026-114.pdf',
    value: 1284,
    routerLink: '/browse',
    queryParams: { doc: 'contract' },
  },
  {
    label: 'Invoice approval guide.docx',
    value: 932,
    routerLink: '/browse',
    queryParams: { doc: 'guide' },
  },
  { label: 'Brand assets.zip', value: 517, routerLink: '/browse', queryParams: { doc: 'brand' } },
  {
    label: 'Quarterly report Q3.xlsx',
    value: 260,
    routerLink: '/browse',
    queryParams: { doc: 'q3' },
  },
  {
    label: 'Onboarding checklist.pdf',
    value: 88,
    routerLink: '/browse',
    queryParams: { doc: 'onboarding' },
  },
];

/**
 * A short ranked table: a label and a count on each row, the label optionally a link. Rows show in
 * the order given, at most five by default.
 */
const meta: Meta<NxsRankedListComponent> = {
  title: 'Tables/Ranked list',
  component: NxsRankedListComponent,
  tags: ['autodocs'],
  decorators: [applicationConfig({ providers: [provideStoryRouter()] })],
  args: {
    items: SEARCHES,
    labelHeader: 'Search',
    valueHeader: 'Calls',
    label: 'Most popular searches',
    maxRows: 5,
  },
  argTypes: {
    maxRows: { control: { type: 'number', min: 1, max: 20 } },
  },
  render: (args) => ({
    props: args,
    template: `<div style="width: min(388px, 100vw - 32px)">
  <nxs-ranked-list [items]="items" [labelHeader]="labelHeader" [valueHeader]="valueHeader" [label]="label" [maxRows]="maxRows" />
</div>`,
  }),
};

export default meta;

type Story = StoryObj<NxsRankedListComponent>;

/** Plain rows. Six items arrive and five show, the default. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', { name: 'Most popular searches' });
    const rows = within(table).getAllByRole('row');
    await expect(rows).toHaveLength(6);
    await expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('invoice 2026');
    await expect(within(rows[1]).getByRole('cell')).toHaveTextContent('4,210');
  },
};

/**
 * Top downloads: each document's title links to the document. Following one navigates the story's
 * own router: the iframe's hash changes, the list stays on screen, and nothing is logged.
 */
export const WithLinks: Story = {
  args: {
    items: DOWNLOADS,
    labelHeader: 'Document',
    valueHeader: 'Downloads',
    label: 'Top downloads',
  },
  play: async ({ canvasElement }) => {
    window.history.replaceState(null, '', `${location.pathname}${location.search}`);
    const link = within(canvasElement).getByRole('link', { name: 'Contract 2026-114.pdf' });
    await expect(link).toHaveAttribute('href', '#/browse?doc=contract');
    const errors = spyOn(console, 'error');
    try {
      link.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(location.hash).toBe('#/browse?doc=contract'));
      await expect(location.pathname).toMatch(/\/iframe\.html$/);
      await expect(
        within(canvasElement).getByRole('link', { name: 'Brand assets.zip' }),
      ).toBeVisible();
      await expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  },
};

/** Titles too long for the card end in an ellipsis; the whole title is in the cell's tooltip. */
export const LongLabels: Story = {
  args: {
    items: [
      {
        label:
          'Master services agreement, signed copy with every annex and the schedule of rates.pdf',
        value: 1284,
        routerLink: '/browse',
        queryParams: { doc: 'msa' },
      },
      { label: 'Short.pdf', value: 1234567 },
    ],
    labelHeader: 'Document',
    valueHeader: 'Downloads',
    label: 'Top downloads',
  },
};

/**
 * No rows to show: the list renders nothing, so the widget card around it shows its own empty state.
 * Set the card's `state` to `empty` when this happens.
 */
export const NoRows: Story = {
  args: { items: [] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('table')).toBeNull();
  },
};

/** `maxRows` raised to show every row. */
export const MoreRows: Story = {
  args: { maxRows: 10 },
};
