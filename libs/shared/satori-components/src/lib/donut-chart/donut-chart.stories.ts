import type { Meta, StoryObj } from '@storybook/angular';

import { cardWidth, darkScheme } from '../../../.storybook/chart-decorators';
import { NxsDonutChartComponent } from './donut-chart.component';

/** The text below stands in for what a caller binds through its translate pipe. */
const meta: Meta<NxsDonutChartComponent> = {
  title: 'Components/Charts/Donut chart',
  component: NxsDonutChartComponent,
  tags: ['autodocs'],
  decorators: [cardWidth],
  args: {
    label: 'Documents by type',
    data: [
      { label: 'File', value: 1204 },
      { label: 'Note', value: 640 },
      { label: 'Picture', value: 312 },
      { label: 'Video', value: 88 },
      { label: 'Folder', value: 45 },
    ],
  },
};

export default meta;

type Story = StoryObj<NxsDonutChartComponent>;

export const Default: Story = {};

/** A slice names its own colour: here, done in teal and overdue in red. */
export const OwnColours: Story = {
  args: {
    label: 'Tasks by state',
    data: [
      { label: 'Done', value: 18, color: 'teal' },
      { label: 'Running', value: 6, color: 'purple' },
      { label: 'Overdue', value: 2, color: 'red' },
    ],
  },
};

/** All seven categorical colours, in the guide's order; an eighth slice starts again at purple. */
export const AllColours: Story = {
  args: {
    label: 'Documents by type',
    data: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((label, i) => ({
      label: `Type ${label}`,
      value: 8 - i,
    })),
  },
};

/** One slice is the whole ring, with no gap. */
export const OneSlice: Story = {
  args: { label: 'Documents by type', data: [{ label: 'File', value: 42 }] },
};

/** Every value is 0: the ring is an empty track and the legend lists each at 0. */
export const AllZero: Story = {
  args: {
    label: 'Documents by type',
    data: [
      { label: 'File', value: 0 },
      { label: 'Note', value: 0 },
    ],
  },
};

/** No slices at all: the track, an empty legend, and "No data" in the description. */
export const NoData: Story = {
  args: { data: [] },
};

/** The page formats the values, here as durations. */
export const FormattedValues: Story = {
  args: {
    label: 'Average task duration',
    data: [
      { label: 'Review', value: 3.3 },
      { label: 'Approve', value: 1.5 },
    ],
    valueFormatter: (value: number) => `${value} days`,
  },
};

/** The dark colour scheme. */
export const Dark: Story = {
  decorators: [darkScheme],
};
