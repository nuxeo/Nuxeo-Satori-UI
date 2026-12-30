import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { applicationConfig, moduleMetadata, type Meta, type StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { provideStoryRouter } from '../../../.storybook/story-router';
import {
  NxsRankedListComponent,
  type NxsRankedListItem,
} from '../ranked-list/ranked-list.component';
import { NxsWidgetCardComponent } from './widget-card.component';

const TOP_DOWNLOADS: readonly NxsRankedListItem[] = [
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
 * The card one Analytics or dashboard widget sits in. The body follows `state`: the widget's content
 * when `ready`, or the state standing in for it. The texts are proposed and still to be confirmed
 * with design.
 */
const meta: Meta<NxsWidgetCardComponent> = {
  title: 'Primitives/Widget card',
  component: NxsWidgetCardComponent,
  tags: ['autodocs'],
  decorators: [
    applicationConfig({ providers: [provideStoryRouter()] }),
    moduleMetadata({ imports: [NxsRankedListComponent] }),
  ],
  args: {
    heading: 'Top downloads',
    headingLevel: 3,
    summary: '3,081 downloads in this period.',
    state: 'ready',
    emptyMessage: '',
    errorMessage: '',
    retryHandler: null,
    retry: fn(),
  },
  argTypes: {
    state: { control: 'inline-radio', options: ['ready', 'loading', 'empty', 'error'] },
    headingLevel: { control: 'select', options: [1, 2, 3, 4, 5, 6] },
    retryHandler: {
      control: false,
      description: 'Called when Try again is pressed, for a host rendering the card by ID.',
    },
    headerAction: { control: false },
    content: { control: false },
    retry: { control: false, description: 'Try again was pressed.' },
  },
  render: (args) => ({
    props: { ...args, items: TOP_DOWNLOADS },
    template: `<div style="width: min(420px, 100vw - 32px)">
  <nxs-widget-card
    [heading]="heading"
    [headingLevel]="headingLevel"
    [summary]="summary"
    [state]="state"
    [emptyMessage]="emptyMessage"
    [errorMessage]="errorMessage"
    [retryHandler]="retryHandler"
    (retry)="retry($event)"
  >
    <nxs-ranked-list [items]="items" labelHeader="Document" valueHeader="Downloads" [label]="heading" />
  </nxs-widget-card>
</div>`,
  }),
};

export default meta;

type Story = StoryObj<NxsWidgetCardComponent>;

/** The widget's content, here a ranked list, under the heading and its one-line summary. */
export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 3, name: 'Top downloads' })).toBeVisible();
    await expect(canvas.getByText('3,081 downloads in this period.')).toBeVisible();
    await expect(canvas.getByRole('group', { name: 'Top downloads' })).toBeVisible();
    await expect(canvas.getAllByRole('row')).toHaveLength(6);
  },
};

/** While the data loads: a spinner and "Loading…". The summary is hidden. */
export const Loading: Story = {
  args: { state: 'loading' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading…');
    await expect(canvas.queryByText('3,081 downloads in this period.')).toBeNull();
  },
};

/** Nothing in the selected period. */
export const Empty: Story = {
  args: { state: 'empty' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'No data in this period',
    );
  },
};

/** The widget's own empty text: here the user is not allowed to read the history it counts. */
export const NoAccess: Story = {
  args: { state: 'empty', emptyMessage: "You don't have access to this data" },
};

/**
 * The data failed to load: an error banner, announced as an alert, with Try again. Pressing it
 * emits `retry`; the host fetches again and sets the card back to `loading`.
 */
export const LoadFailed: Story = {
  args: { state: 'error' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("Couldn't load this data.");
    const tryAgain = canvas.getByRole('button', { name: 'Try again' });
    tryAgain.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(args.retry).toHaveBeenCalledTimes(1));
  },
};

/** A More menu button in the header row, passed as the `headerAction` template. */
export const WithHeaderAction: Story = {
  parameters: { controls: { disable: true } },
  decorators: [moduleMetadata({ imports: [MatButtonModule, MatIconModule] })],
  render: () => ({
    props: { items: TOP_DOWNLOADS },
    template: `<ng-template #more>
  <button mat-icon-button type="button" aria-label="More actions for Top downloads">
    <mat-icon aria-hidden="true" svgIcon="more_vert" />
  </button>
</ng-template>
<div style="width: min(420px, 100vw - 32px)">
  <nxs-widget-card heading="Top downloads" summary="3,081 downloads in this period." [headerAction]="more">
    <nxs-ranked-list [items]="items" labelHeader="Document" valueHeader="Downloads" label="Top downloads" />
  </nxs-widget-card>
</div>`,
  }),
};

/** Every state side by side in the Analytics grid: white cards, at least 340px wide, 16px apart. */
export const InTheGrid: Story = {
  parameters: { controls: { disable: true } },
  render: () => ({
    props: { items: TOP_DOWNLOADS },
    template: `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: var(--nxs-card-gap); padding: 24px; background: var(--mat-sys-surface-container)">
  <nxs-widget-card heading="Top downloads" summary="3,081 downloads in this period.">
    <nxs-ranked-list [items]="items" labelHeader="Document" valueHeader="Downloads" label="Top downloads" />
  </nxs-widget-card>
  <nxs-widget-card heading="Most popular searches" state="loading" />
  <nxs-widget-card heading="Number of results" state="empty" />
  <nxs-widget-card heading="Average task duration per user" state="error" />
</div>`,
  }),
};
