import { moduleMetadata, type Meta, type StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, within } from 'storybook/test';

import { NxsViewerPageThumbnailDirective } from './viewer-page-thumbnail.directive';
import { NxsViewerPagesComponent } from './viewer-pages.component';

/**
 * The full-screen viewer's page thumbnails column. It holds no state: each story passes the page
 * on screen, the selection and the rotations in, and the actions panel shows what the column asks
 * the host to do.
 */
const meta: Meta<NxsViewerPagesComponent> = {
  title: 'Media/Viewer pages',
  component: NxsViewerPagesComponent,
  tags: ['autodocs'],
  decorators: [moduleMetadata({ imports: [NxsViewerPageThumbnailDirective] })],
  render: (args) => ({
    props: args,
    template: `
      <div style="block-size: 560px; display: flex">
        <nxs-viewer-pages
          [pageCount]="pageCount"
          [page]="page"
          [selectedPages]="selectedPages"
          [rotations]="rotations"
          [label]="label"
          (selectionChange)="selectionChange($event)"
          (pageChange)="pageChange($event)"
        />
      </div>
    `,
  }),
  args: {
    pageCount: 6,
    page: 1,
    selectedPages: [1],
    rotations: new Map(),
    label: '',
    selectionChange: fn(),
    pageChange: fn(),
  },
  argTypes: {
    pageCount: { control: { type: 'number', min: 1 }, description: 'How many pages the file has.' },
    page: { control: { type: 'number', min: 1 }, description: 'The page on screen, from 1.' },
    selectedPages: { control: 'object', description: 'The selected pages.' },
    rotations: {
      control: false,
      description: 'Each page’s clockwise turn in degrees, by page number.',
    },
    label: {
      control: 'text',
      description: 'The column’s accessible name, already translated. Blank names it “Pages”.',
    },
    selectionChange: { control: false, description: 'The pages selected after a click.' },
    pageChange: { control: false, description: 'The page to show, after a plain click.' },
  },
};

export default meta;

type Story = StoryObj<NxsViewerPagesComponent>;

/** A six-page document on page 1. A plain click selects a page and asks to go to it. */
export const Document: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('complementary', { name: 'Pages' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Go to page 1' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Go to page 4' }));
    await expect(args.selectionChange).toHaveBeenLastCalledWith([4]);
    await expect(args.pageChange).toHaveBeenLastCalledWith(4);
  },
};

/** Ctrl or Cmd click adds a page; Shift click selects the range from the page on screen. */
export const SelectingPages: Story = {
  args: { page: 2, selectedPages: [2] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    // One user, so a key held down is still held for the click that follows.
    const user = userEvent.setup();
    await user.keyboard('{Meta>}');
    await user.click(canvas.getByRole('button', { name: 'Go to page 5' }));
    await user.keyboard('{/Meta}');
    await expect(args.selectionChange).toHaveBeenLastCalledWith([2, 5]);
    await user.keyboard('{Shift>}');
    await user.click(canvas.getByRole('button', { name: 'Go to page 4' }));
    await user.keyboard('{/Shift}');
    await expect(args.selectionChange).toHaveBeenLastCalledWith([2, 3, 4]);
    await expect(args.pageChange).not.toHaveBeenCalled();
  },
};

/** Three pages selected for rotating, page 3 on screen. */
export const SeveralSelected: Story = {
  args: { page: 3, selectedPages: [2, 3, 5] },
};

/** Pages 2 and 4 have been turned; each sheet shows its own turn. */
export const Rotated: Story = {
  args: {
    rotations: new Map([
      [2, 90],
      [4, 180],
    ]),
  },
};

/**
 * With a `[nxsViewerPageThumbnail]` template the host draws each page. This stand-in, a heading
 * and lines, exists only in this story; a real host renders the page's own image. It holds no
 * text: text in a thumbnail joins the button's visible label, which then no longer matches its
 * name "Go to page N" (WCAG 2.5.3, found by the NXSAT-876 audit).
 */
export const WithPageImages: Story = {
  render: (args) => ({
    props: args,
    template: `
      <div style="block-size: 560px; display: flex">
        <nxs-viewer-pages [pageCount]="pageCount" [page]="page" [selectedPages]="selectedPages">
          <ng-template nxsViewerPageThumbnail let-page>
            <span style="display: flex; flex-direction: column; gap: 6px; padding: 14px 10px; box-sizing: border-box">
              <span data-stand-in-page style="block-size: 6px; inline-size: 50%; background: var(--mat-sys-on-surface-variant)"></span>
              <span style="block-size: 3px; background: var(--mat-sys-outline-variant)"></span>
              <span style="block-size: 3px; background: var(--mat-sys-outline-variant)"></span>
              <span style="block-size: 3px; inline-size: 70%; background: var(--mat-sys-outline-variant)"></span>
            </span>
          </ng-template>
        </nxs-viewer-pages>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Every page drew the host's template, inside its thumbnail.
    await expect(canvasElement.querySelectorAll('button [data-stand-in-page]')).toHaveLength(6);
  },
};

// A stand-in page image far larger than the sheet, drawn in the story so no file is fetched. A real
// host gives the column an image it fetched itself, through a blob URL (AGENTS/07).
const LARGE_PAGE_IMAGE =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600">' +
      '<rect width="1200" height="1600" fill="#fff"/>' +
      '<rect x="120" y="160" width="960" height="60" fill="#999"/>' +
      '<rect x="120" y="300" width="720" height="40" fill="#bbb"/></svg>',
  );

/**
 * A page image as a host would pass it: an `<img>` much larger than the sheet. It is scaled to fill
 * the sheet and keeps its proportions, rather than keeping its own size and being cropped.
 */
export const WithImageThumbnails: Story = {
  render: (args) => ({
    props: { ...args, image: LARGE_PAGE_IMAGE },
    template: `
      <div style="block-size: 560px; display: flex">
        <nxs-viewer-pages [pageCount]="pageCount" [page]="page" [selectedPages]="selectedPages">
          <ng-template nxsViewerPageThumbnail let-page>
            <img [src]="image" alt="" />
          </ng-template>
        </nxs-viewer-pages>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const sheet = canvasElement.querySelector('.nxs-viewer-pages__sheet') as HTMLElement;
    const image = sheet.querySelector('img') as HTMLImageElement;
    const box = image.getBoundingClientRect();
    await expect([Math.round(box.width), Math.round(box.height)]).toEqual([
      sheet.clientWidth,
      sheet.clientHeight,
    ]);
    await expect(getComputedStyle(image).objectFit).toBe('contain');
  },
};

/** Every thumbnail is a Tab stop in page order; Enter or Space selects and goes to the page.
 * Ctrl+Enter (Cmd+Enter on a Mac) adds the focused page to the selection without moving. */
export const KeyboardContract: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('button', { name: 'Go to page 1' }).focus();
    await userEvent.tab();
    const second = canvas.getByRole('button', { name: 'Go to page 2' });
    await expect(second).toHaveFocus();
    // Tab scrolls a thumbnail only until its own edge shows: its scroll margin must leave room for
    // the whole focus ring outside it, or the ring is cut off at the column's edge.
    const style = getComputedStyle(second);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    await expect(ring).toBeGreaterThan(0);
    await expect(parseFloat(style.scrollMarginTop)).toBeGreaterThanOrEqual(ring);
    await expect(parseFloat(style.scrollMarginBottom)).toBeGreaterThanOrEqual(ring);
    await userEvent.keyboard('{Enter}');
    await expect(args.pageChange).toHaveBeenLastCalledWith(2);
    await userEvent.tab();
    await userEvent.keyboard(' ');
    await expect(args.pageChange).toHaveBeenLastCalledWith(3);
    await userEvent.tab({ shift: true });
    await expect(canvas.getByRole('button', { name: 'Go to page 2' })).toHaveFocus();
    const moves = (args.pageChange as ReturnType<typeof fn>).mock.calls.length;
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await expect(args.selectionChange).toHaveBeenLastCalledWith([1, 2]);
    await expect(args.pageChange).toHaveBeenCalledTimes(moves);
  },
};
