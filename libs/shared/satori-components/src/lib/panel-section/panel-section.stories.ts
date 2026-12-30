import type { Meta, StoryObj } from '@storybook/angular';
import { expect, userEvent, within } from 'storybook/test';

import { NxsPanelSectionComponent } from './panel-section.component';

/**
 * One collapsible section of a side panel. Several stacked make the Properties panel's sections.
 */
const meta: Meta<NxsPanelSectionComponent> = {
  title: 'Documents/Panel section',
  component: NxsPanelSectionComponent,
  tags: ['autodocs'],
  render: (args) => ({
    props: args,
    template: `
      <div style="inline-size: 336px; padding: 16px; background: var(--mat-sys-surface-container-low)">
        <nxs-panel-section [heading]="heading" [headingLevel]="headingLevel" [(expanded)]="expanded">
          <p style="margin: 0">The section's content, projected by the panel.</p>
        </nxs-panel-section>
      </div>
    `,
  }),
  args: { heading: 'General info', headingLevel: 4, expanded: true },
  argTypes: {
    heading: { control: 'text', description: 'The section’s name, already translated. Required.' },
    headingLevel: {
      control: 'select',
      options: [1, 2, 3, 4, 5, 6],
      description: 'The level of the native heading that holds the button.',
    },
    expanded: { control: 'boolean', description: 'Whether the body shows. Two-way.' },
  },
};

export default meta;

type Story = StoryObj<NxsPanelSectionComponent>;

/** An open section. */
export const Open: Story = {};

/** A closed section: only its heading shows. */
export const Closed: Story = { args: { expanded: false } };

/** Sections stacked as the Properties panel shows them, each opening on its own. */
export const Stacked: Story = {
  render: () => ({
    template: `
      <div style="display: grid; gap: 8px; inline-size: 336px; padding: 16px; background: var(--mat-sys-surface-container-low)">
        <nxs-panel-section heading="General info" [expanded]="true"><p style="margin: 0">Title, Description, Type…</p></nxs-panel-section>
        <nxs-panel-section heading="Tags"><p style="margin: 0">Chips</p></nxs-panel-section>
        <nxs-panel-section heading="Attachments" [expanded]="true"><p style="margin: 0">There are no attachments</p></nxs-panel-section>
      </div>
    `,
  }),
};

/** In the full-screen viewer the sections are grey: the host sets the surface property. */
export const GreySurface: Story = {
  render: (args) => ({
    props: args,
    template: `
      <div style="inline-size: 336px; padding: 16px; background: var(--mat-sys-surface-container-lowest)">
        <nxs-panel-section [heading]="heading" [(expanded)]="expanded" style="--nxs-panel-section-surface: var(--mat-sys-surface-container-low)">
          <p style="margin: 0">The section's content, projected by the panel.</p>
        </nxs-panel-section>
      </div>
    `,
  }),
};

/** Enter and Space open and close it from the keyboard. */
export const FromTheKeyboard: Story = {
  args: { expanded: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'General info' });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await userEvent.keyboard('{Enter}');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(canvas.getByText("The section's content, projected by the panel.")).toBeVisible();
    await userEvent.keyboard(' ');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  },
};
