import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { NxsProfileFlyoutComponent } from './profile-flyout.component';

/**
 * The account button at the end of the header and the flyout it opens. It shows what the host gives
 * it and reports what the person chooses; it changes nothing itself.
 */
const meta: Meta<NxsProfileFlyoutComponent> = {
  title: 'Shell/Profile flyout',
  component: NxsProfileFlyoutComponent,
  tags: ['autodocs'],
  args: {
    initials: 'NU',
    name: 'Nora Updike',
    title: 'Records manager',
    department: 'Legal',
    email: 'nora.updike@example.com',
    timeZone: 'UTC -8:00 Pacific Time',
    location: 'Phoenix, Arizona, USA',
    darkTheme: null,
    open: false,
    hiddenItems: [],
    unavailableItems: [],
    itemSelected: fn(),
    copyResult: fn(),
    darkThemeChange: fn(),
    openChange: fn(),
  },
  argTypes: {
    initials: {
      control: 'text',
      description: 'The initials on the button and the avatar. Required.',
    },
    name: { control: 'text', description: 'The display name. Required.' },
    title: { control: 'text', description: 'Job title; the line is left out when blank.' },
    department: { control: 'text', description: 'Department; the line is left out when blank.' },
    email: {
      control: 'text',
      description: 'Email address. With it: a mailto link and a copy button. Without: neither.',
    },
    timeZone: { control: 'text', description: 'Time zone as it should read; left out when blank.' },
    location: { control: 'text', description: 'Location as it should read; left out when blank.' },
    darkTheme: {
      control: 'select',
      options: [null, true, false],
      description: 'Whether dark theme is on. `null` follows the system until a choice is made.',
    },
    open: { control: 'boolean', description: 'Whether the flyout is open. Two-way.' },
    company: {
      control: 'text',
      description: 'Company or organisation; the line is left out when blank.',
    },
    hiddenItems: {
      control: 'object',
      description:
        'Rows to leave out, by ID: title, department, company, email, copy-email, time-zone, location, dark-theme, or any menu entry.',
    },
    unavailableItems: {
      control: 'object',
      description: 'Menu entries that show “not available yet” instead of reporting a choice.',
    },
    itemSelected: { control: false, description: 'A menu entry the host handles was chosen.' },
    copyResult: { control: false, description: 'The email was copied, or could not be.' },
  },
  decorators: [
    (story) => ({
      ...story(),
      template: `<div style="min-height: 560px; display: flex; justify-content: flex-end; padding: 8px 16px">${story().template}</div>`,
    }),
  ],
};

export default meta;

type Story = StoryObj<NxsProfileFlyoutComponent>;

/** The button at rest: the person's initials, named "NU Your profile". */
export const Closed: Story = {};

/** Open: avatar, identity, details, the Dark theme switch and the account menu. */
export const Open: Story = { args: { open: true } };

/** Choose Dark theme: the switch turns on, a message says so, and the flyout stays open. */
export const ChoosingDarkTheme: Story = {
  // Explicitly light, so the switch starts off whatever the browser prefers; left to follow the
  // system it would start on for a person who prefers dark, and choosing it would turn it off.
  args: { open: true, darkTheme: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('menuitemcheckbox', { name: /dark theme/i }));
    await waitFor(() => expect(args.darkThemeChange).toHaveBeenCalledWith(true));
    await expect(await canvas.findByText('Dark theme on.')).toBeVisible();
  },
};

/** Entries the host has not built yet say so and leave the flyout open. */
export const UnavailableEntries: Story = {
  args: { open: true, unavailableItems: ['language', 'documentation', 'switch-account'] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('menuitem', { name: 'Language' }));
    await expect(await canvas.findByText('Language is not available yet.')).toBeVisible();
    await expect(args.itemSelected).not.toHaveBeenCalled();
  },
};

/** Only what the host has: no title, department, time zone or location, and no email, so no copy button. */
export const NameOnly: Story = {
  args: { open: true, title: '', department: '', email: '', timeZone: '', location: '' },
};

/** A customer who wants a shorter flyout lists the rows to leave out. */
export const RowsLeftOut: Story = {
  args: {
    open: true,
    hiddenItems: [
      'title',
      'department',
      'time-zone',
      'location',
      'dark-theme',
      'documentation',
      'switch-account',
    ],
  },
};

/** A long name and email wrap rather than overflow. */
export const LongValues: Story = {
  args: {
    open: true,
    name: 'Maximilian Alexander Featherstonehaugh-Cholmondeley',
    email:
      'maximilian.alexander.featherstonehaugh-cholmondeley@a-very-long-company-name.example.com',
  },
};
