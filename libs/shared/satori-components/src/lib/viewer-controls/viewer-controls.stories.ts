import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, within } from 'storybook/test';

import { NxsViewerControlsComponent } from './viewer-controls.component';

/**
 * The full-screen viewer's controls bar. It holds no state: each story passes the page, zoom and
 * toggles in, and the actions panel shows what the bar asks the host to do.
 */
const meta: Meta<NxsViewerControlsComponent> = {
  title: 'Media/Viewer controls',
  component: NxsViewerControlsComponent,
  tags: ['autodocs'],
  args: {
    page: 3,
    pageCount: 12,
    zoom: 100,
    paged: true,
    thumbnailsOpen: false,
    selectedPages: [],
    fullscreen: false,
    label: '',
    pageChange: fn(),
    zoomChange: fn(),
    rotate: fn(),
    thumbnailsToggle: fn(),
    fullscreenToggle: fn(),
  },
  argTypes: {
    page: { control: { type: 'number', min: 1 }, description: 'The page on screen, from 1.' },
    pageCount: { control: { type: 'number', min: 1 }, description: 'How many pages the file has.' },
    zoom: {
      control: { type: 'number', min: 25, max: 400 },
      description: 'The zoom in percent, 25 to 400.',
    },
    paged: {
      control: 'boolean',
      description: 'Whether the file has pages. `false` hides the thumbnails toggle and paging.',
    },
    thumbnailsOpen: {
      control: 'boolean',
      description: 'Whether the page thumbnails column is open.',
    },
    selectedPages: {
      control: 'object',
      description:
        'The pages selected in the thumbnails column; Rotate turns them while it is open.',
    },
    fullscreen: { control: 'boolean', description: 'Whether the viewer is in full screen.' },
    label: {
      control: 'text',
      description:
        'The group’s accessible name, already translated. Blank names it “Viewer controls”.',
    },
    pageChange: { control: false, description: 'The page to show.' },
    zoomChange: { control: false, description: 'The zoom to apply, in percent.' },
    rotate: { control: false, description: 'The pages to turn 90° clockwise.' },
    thumbnailsToggle: { control: false, description: 'Open or close the thumbnails column.' },
    fullscreenToggle: { control: false, description: 'Enter or leave full screen.' },
  },
};

export default meta;

type Story = StoryObj<NxsViewerControlsComponent>;

/** Page 3 of a 12-page document at 100%. */
export const PagedDocument: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Next page' }));
    await expect(args.pageChange).toHaveBeenLastCalledWith(4);
    await userEvent.click(canvas.getByRole('button', { name: 'Zoom in' }));
    await expect(args.zoomChange).toHaveBeenLastCalledWith(125);
    await userEvent.click(canvas.getByRole('button', { name: 'Rotate this page' }));
    await expect(args.rotate).toHaveBeenLastCalledWith([3]);
  },
};

/** Typing a page or a zoom applies it on Enter, limited to the file and to 25–400%. */
export const TypedValues: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = canvas.getByRole('textbox', { name: 'Page number, of 12' });
    await userEvent.clear(page);
    await userEvent.type(page, '99{Enter}');
    await expect(args.pageChange).toHaveBeenLastCalledWith(12);
    const zoom = canvas.getByRole('textbox', { name: 'Zoom' });
    await userEvent.clear(zoom);
    await userEvent.type(zoom, '150.6%{Enter}');
    await expect(args.zoomChange).toHaveBeenLastCalledWith(151);
  },
};

/** The thumbnails column is open with three pages selected: Rotate turns all three. */
export const SelectedPages: Story = {
  args: { thumbnailsOpen: true, selectedPages: [2, 5, 7] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Page thumbnails' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Rotate 3 selected pages' }));
    await expect(args.rotate).toHaveBeenLastCalledWith([2, 5, 7]);
  },
};

/** The first page at the narrowest zoom: Previous page and Zoom out are disabled. */
export const AtTheLimits: Story = {
  args: { page: 1, zoom: 25 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
  },
};

/** A picture: no thumbnails toggle and no paging, only zoom, rotate and full screen. */
export const Picture: Story = {
  args: { paged: false, pageCount: 1, page: 1 },
};

/** In full screen the button says Exit full screen and shows as pressed. */
export const FullScreen: Story = {
  args: { fullscreen: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Exit full screen' });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);
    await expect(args.fullscreenToggle).toHaveBeenCalled();
  },
};

/** Every control is a Tab stop, in reading order; Enter or Space presses a button. */
export const KeyboardContract: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const thumbnails = canvas.getByRole('button', { name: 'Page thumbnails' });
    thumbnails.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.thumbnailsToggle).toHaveBeenCalled();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Previous page' })).toHaveFocus();
    await userEvent.tab();
    const nextPage = canvas.getByRole('button', { name: 'Next page' });
    await expect(nextPage).toHaveFocus();
    // Material marks a focused icon button only with a faint state layer; the bar adds a solid
    // 2px ring (NXSAT-876 audit, docs/accessibility.md).
    await expect(getComputedStyle(nextPage).outlineStyle).toBe('solid');
    await expect(getComputedStyle(nextPage).outlineWidth).toBe('2px');
    await userEvent.keyboard(' ');
    await expect(args.pageChange).toHaveBeenLastCalledWith(4);
    await userEvent.tab();
    await expect(canvas.getByRole('textbox', { name: 'Page number, of 12' })).toHaveFocus();
  },
};
