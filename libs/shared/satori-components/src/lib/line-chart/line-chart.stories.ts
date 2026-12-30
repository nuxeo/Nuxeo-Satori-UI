import type { Meta, StoryObj } from '@storybook/angular';

import { cardWidth, darkScheme } from '../../../.storybook/chart-decorators';
import { NxsLineChartComponent } from './line-chart.component';

/** Thirty days, labelled as a caller would after formatting its dates. */
const DAYS = Array.from({ length: 30 }, (_, i) => `${i + 1} Mar`);
const created = DAYS.map((_, i) => Math.round(20 + 15 * Math.sin(i / 3) + i));
const modified = DAYS.map((_, i) => Math.round(10 + 8 * Math.cos(i / 4) + i / 2));

/** The text below stands in for what a caller binds through its translate pipe. */
const meta: Meta<NxsLineChartComponent> = {
  title: 'Components/Charts/Line chart',
  component: NxsLineChartComponent,
  tags: ['autodocs'],
  decorators: [cardWidth],
  args: {
    label: 'Documents per day',
    categories: DAYS,
    series: [
      { label: 'Created', values: created },
      { label: 'Modified', values: modified },
    ],
  },
};

export default meta;

type Story = StoryObj<NxsLineChartComponent>;

/** Two series over thirty days. */
export const Default: Story = {};

/** One series, coloured by the page. */
export const OneSeries: Story = {
  args: {
    label: 'Searches per month',
    categories: [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ],
    series: [
      {
        label: 'Searches',
        values: [40, 52, 61, 58, 70, 88, 64, 49, 77, 90, 95, 81],
        color: 'teal',
      },
    ],
  },
};

/** One category: a level line across the plot, since a point alone draws nothing. */
export const OneCategory: Story = {
  args: {
    label: 'Documents per day',
    categories: ['1 Mar'],
    series: [{ label: 'Created', values: [14] }],
  },
};

/** No categories: an empty plot on a 0 to 4 axis, and "No data" in the description. */
export const NoData: Story = {
  args: { categories: [], series: [] },
};

/** The dark colour scheme. */
export const Dark: Story = {
  decorators: [darkScheme],
};
