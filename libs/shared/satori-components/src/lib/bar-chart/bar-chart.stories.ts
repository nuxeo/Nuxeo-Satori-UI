import type { Meta, StoryObj } from '@storybook/angular';

import { cardWidth, darkScheme } from '../../../.storybook/chart-decorators';
import { NxsBarChartComponent } from './bar-chart.component';

/** Calls per hour of the day, as a column chart shows them. */
const HOURS = Array.from({ length: 24 }, (_, hour) => ({
  label: `${String(hour).padStart(2, '0')}:00`,
  value: Math.round(100 * Math.exp(-((hour - 12) ** 2) / 18)),
}));

/** The text below stands in for what a caller binds through its translate pipe. */
const meta: Meta<NxsBarChartComponent> = {
  title: 'Components/Charts/Bar chart',
  component: NxsBarChartComponent,
  tags: ['autodocs'],
  decorators: [cardWidth],
  argTypes: { orientation: { control: 'inline-radio', options: ['horizontal', 'vertical'] } },
  args: {
    label: 'Top creators',
    data: [
      { label: 'Ana Ferreira', value: 412 },
      { label: 'Bo Lindqvist', value: 286 },
      { label: 'Chidi Okafor', value: 197 },
      { label: 'Dana Kim', value: 120 },
      { label: 'Eli Moreau', value: 54 },
    ],
  },
};

export default meta;

type Story = StoryObj<NxsBarChartComponent>;

/** A bar list, the default: name, bar and value on each row. */
export const Default: Story = {};

/** Columns on a four-step axis, with the first and last label and a note naming the highest. */
export const Columns: Story = {
  args: { label: 'Calls per hour', orientation: 'vertical', data: HOURS },
};

/** A few columns spread across the plot; none is wider than 24px. */
export const FewColumns: Story = {
  args: {
    label: 'Searches per day',
    orientation: 'vertical',
    data: [
      { label: 'Mon', value: 12 },
      { label: 'Tue', value: 30 },
      { label: 'Wed', value: 18 },
    ],
  },
};

/** A bar names its own colour. */
export const OwnColour: Story = {
  args: {
    label: 'Workflows by state',
    data: [
      { label: 'Finished', value: 40, color: 'teal' },
      { label: 'Running', value: 12 },
      { label: 'Overdue', value: 3, color: 'red' },
    ],
  },
};

/** No bars: "No data" in the description, an empty list. */
export const NoData: Story = {
  args: { data: [] },
};

/** Columns with every value at 0: an empty plot on a 0 to 4 axis, and no note. */
export const ColumnsAllZero: Story = {
  args: {
    label: 'Calls per hour',
    orientation: 'vertical',
    data: HOURS.map((hour) => ({ ...hour, value: 0 })),
  },
};

/** The dark colour scheme, for both orientations. */
export const Dark: Story = {
  decorators: [darkScheme],
};

export const DarkColumns: Story = {
  args: { label: 'Calls per hour', orientation: 'vertical', data: HOURS },
  decorators: [darkScheme],
};
