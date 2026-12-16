import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, within } from 'storybook/test';

import { NxsDetailsPanelComponent, type NxsDetailsPanelTab } from './details-panel.component';

const VIEWS: readonly NxsDetailsPanelTab[] = [
  { id: 'properties', label: 'Properties' },
  { id: 'comments', label: 'Comments' },
  { id: 'activity', label: 'Activity' },
];

/**
 * The side panel of a document page: a header with a close button, a strip of views, and the
 * selected view's content, which the host projects.
 */
const meta: Meta<NxsDetailsPanelComponent> = {
  title: 'Documents/Details panel',
  component: NxsDetailsPanelComponent,
  tags: ['autodocs'],
  render: (args) => ({
    props: args,
    template: `
      <nxs-details-panel [heading]="heading" [label]="label" [tabs]="tabs" [(selected)]="selected" [closeLabel]="closeLabel" [closable]="closable" [tabsDisabled]="tabsDisabled" (closed)="closed()" style="width: 380px; height: 260px; border: 1px solid var(--mat-sys-outline-variant)">
        <p>The {{ selected }} view's content, projected by the page.</p>
      </nxs-details-panel>
    `,
  }),
  args: {
    heading: 'Quarterly report.pdf',
    label: 'Document properties',
    tabs: VIEWS,
    selected: 'properties',
    closeLabel: '',
    closable: true,
    tabsDisabled: false,
    closed: fn(),
  },
  argTypes: {
    heading: { control: 'text', description: 'The header text, usually the file name.' },
    label: {
      control: 'text',
      description: 'The region’s accessible name. Blank falls back to `heading`.',
    },
    tabs: { description: 'The views, in order, already translated. Required.' },
    selected: {
      control: 'select',
      options: ['properties', 'comments', 'activity'],
      description: 'The selected view’s ID. Two-way.',
    },
    closeLabel: {
      control: 'text',
      description: 'The close button’s name. Blank falls back to “Close details”.',
    },
    closable: {
      control: 'boolean',
      description: 'Whether the header has a close button. Off where the host has its own toggle.',
    },
    tabsDisabled: {
      control: 'boolean',
      description: 'Disables every tab while the selected view is being edited.',
    },
    closed: { control: false, description: 'The close button was pressed.' },
  },
};

export default meta;

type Story = StoryObj<NxsDetailsPanelComponent>;

/** Properties, Comments and Activity, with Properties selected. */
export const DocumentDetails: Story = {};

/** A document without the Commentable facet: Web UI offers no Comments view, so neither does the page. */
export const NotCommentable: Story = {
  args: { tabs: VIEWS.filter((view) => view.id !== 'comments') },
};

/** The arrow keys move between views and select them. */
export const SwitchedFromTheKeyboard: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('tab', { name: 'Properties' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('tab', { name: 'Comments' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(
      await canvas.findByText("The comments view's content, projected by the page."),
    ).toBeInTheDocument();
    await expect(canvas.getByRole('tab', { name: 'Comments' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    const activity = canvas.getByRole('tab', { name: 'Activity' });
    await expect(activity).toHaveFocus();
    await expect(activity).toHaveAttribute('aria-selected', 'true');
    await expect(canvas.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', activity.id);
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('tab', { name: 'Properties' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(activity).toHaveFocus();
    await userEvent.keyboard('{Home}');
    await expect(canvas.getByRole('tab', { name: 'Properties' })).toHaveFocus();
    canvas.getByRole('button', { name: 'Close details' }).focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.closed).toHaveBeenCalledTimes(1);
  },
};

/**
 * While a view is being edited: the item's icon before a long name that wraps, Cancel and Save
 * pinned under the tabs, the tabs disabled, and no close button because the host has its own toggle.
 */
export const WhileEditing: Story = {
  args: { closable: false, tabsDisabled: true, tabs: VIEWS.slice(0, 2) },
  render: (args) => ({
    props: args,
    template: `
      <nxs-details-panel [heading]="heading" [label]="label" [tabs]="tabs" [(selected)]="selected" [closable]="closable" [tabsDisabled]="tabsDisabled" style="width: 368px; height: 320px; border: 1px solid var(--mat-sys-outline-variant); --nxs-details-panel-title-size: 20px; --nxs-details-panel-title-line-height: 28px; --nxs-details-panel-title-weight: 400; --nxs-details-panel-title-wrap: normal">
        <svg nxsDetailsPanelIcon width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="2" fill="currentColor" opacity="0.6" /></svg>
        <span nxsDetailsPanelActions><button type="button">Cancel</button> <button type="button">Save</button></span>
        <p>The {{ selected }} view's content, projected by the page.</p>
      </nxs-details-panel>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Close details' })).toBeNull();
    for (const tab of canvas.getAllByRole('tab')) await expect(tab).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeVisible();
  },
};
