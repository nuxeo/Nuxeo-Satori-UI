import { MatMenuModule } from '@angular/material/menu';
import { applicationConfig, moduleMetadata, type Meta, type StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { NxsViewerPageThumbnailDirective } from '../viewer-pages/viewer-page-thumbnail.directive';
import { NxsViewerComponent } from './viewer.component';
import { provideNxsViewerFullscreenOverlays } from './viewer-fullscreen-overlays';
import {
  NxsViewerPropertiesDirective,
  NxsViewerStageDirective,
  NxsViewerTitleBarDirective,
} from './viewer-slots.directive';

/**
 * The full-screen viewer. Each story renders in its own frame because the viewer covers the
 * window. The title bar, the pages and the Properties panel here are stand-ins that exist only in
 * these stories: the real title bar is NXSAT-872, the real stage renders the file, and the real
 * panel is `nxs-properties-panel`.
 */
const files = ['Quarterly report.pdf', 'Site photo.jpg', 'Contract draft.docx'];

const titleBar = `
  <ng-template nxsViewerTitleBar let-bar>
    <div style="display: flex; align-items: center; gap: 12px; padding: 0 24px; box-sizing: border-box">
      <button type="button" [disabled]="!bar.canPrevious" (click)="bar.previous()">Previous file</button>
      <strong style="font: var(--mat-sys-title-medium)">{{ files[bar.index] }}</strong>
      <button type="button" [disabled]="!bar.canNext" (click)="bar.next()">Next file</button>
      <span style="flex: 1"></span>
      <button type="button" [attr.aria-pressed]="bar.propertiesOpen" (click)="bar.toggleProperties()">Properties</button>
      <button type="button" [matMenuTriggerFor]="more">More actions</button>
      <mat-menu #more="matMenu">
        <button mat-menu-item type="button" (click)="bar.note('Link copied')">Copy link</button>
        <button
          mat-menu-item
          type="button"
          (click)="bar.note('Added “' + files[bar.index] + '” to the clipboard.', {
            label: 'Undo',
            accessibleName: 'Undo adding “' + files[bar.index] + '” to the clipboard',
            run: undoAdd(bar, files[bar.index])
          })"
        >
          Add to Clipboard
        </button>
        <button mat-menu-item type="button">Download</button>
      </mat-menu>
      <button type="button" (click)="bar.close()">Close preview</button>
    </div>
  </ng-template>`;

/** What the stories' Undo runs: the host's own removal, said in a note of its own. */
const undoAdd = (bar: { note: (text: string) => void }, name: string) => () =>
  bar.note(`Removed “${name}” from the clipboard.`);

const pagedStage = `
  <ng-template nxsViewerStage let-stage>
    @for (n of pageNumbers; track n) {
      <div
        [attr.data-nxs-viewer-page]="n"
        role="img"
        [attr.aria-label]="'Page ' + n"
        [style.inline-size.px]="784 * stage.zoom / 100"
        [style.block-size.px]="1014 * stage.zoom / 100"
        [style.rotate.deg]="stage.rotations.get(n) ?? 0"
        style="flex: none; margin-block-end: 24px; box-sizing: border-box; padding: 48px; background: #fff; color: #333; box-shadow: var(--nxs-shadow-menu-base); transition: rotate 160ms"
      >
        <span style="font: var(--mat-sys-headline-small)">{{ files[stage.index] }}, page {{ n }}</span>
      </div>
    }
  </ng-template>`;

const properties = `
  <ng-template nxsViewerProperties let-file>
    <div style="padding: 24px">
      <h2 style="font: var(--mat-sys-title-medium); margin: 0 0 16px">Properties</h2>
      <p style="margin: 0 0 16px">{{ files[file] }}</p>
      <label style="display: grid; gap: 4px">Title <input [value]="files[file]" /></label>
    </div>
  </ng-template>`;

const meta: Meta<NxsViewerComponent> = {
  title: 'Media/Viewer',
  component: NxsViewerComponent,
  tags: ['autodocs'],
  decorators: [
    // As the app lists it at its root: tooltips stay visible in browser full screen.
    applicationConfig({ providers: [provideNxsViewerFullscreenOverlays()] }),
    moduleMetadata({
      imports: [
        MatMenuModule,
        NxsViewerTitleBarDirective,
        NxsViewerStageDirective,
        NxsViewerPropertiesDirective,
        NxsViewerPageThumbnailDirective,
      ],
    }),
  ],
  parameters: {
    layout: 'fullscreen',
    docs: { story: { inline: false, iframeHeight: 560 } },
  },
  render: (args) => ({
    props: {
      ...args,
      files,
      pageNumbers: Array.from({ length: Number(args.pageCount ?? 1) }, (_, at) => at + 1),
      undoAdd,
    },
    template: `
      <nxs-viewer
        [count]="count"
        [(index)]="index"
        [paged]="paged"
        [pageCount]="pageCount"
        [editing]="editing"
        [(propertiesOpen)]="propertiesOpen"
        [label]="files[index]"
        (closed)="closed()"
      >
        ${titleBar}
        ${pagedStage}
        ${properties}
      </nxs-viewer>
    `,
  }),
  args: {
    count: 3,
    index: 0,
    paged: true,
    zoomable: false,
    pageCount: 5,
    editing: false,
    propertiesOpen: true,
    label: '',
    closed: fn(),
  },
  argTypes: {
    count: {
      control: { type: 'number', min: 1 },
      description: 'How many files the viewer steps through.',
    },
    index: { control: { type: 'number', min: 0 }, description: 'The file on screen, from 0.' },
    paged: {
      control: 'boolean',
      description: 'Whether the file has pages: shows the Pages column and controls bar.',
    },
    zoomable: {
      control: 'boolean',
      description:
        'A file without pages the viewer zooms and rotates (a picture): the bar without paging.',
    },
    pageCount: { control: { type: 'number', min: 1 }, description: 'How many pages the file has.' },
    editing: {
      control: 'boolean',
      description: 'A property is being edited: Previous and Next file wait.',
    },
    propertiesOpen: { control: 'boolean', description: 'Whether the Properties panel is open.' },
    label: {
      control: 'text',
      description: 'The screen’s accessible name; blank is “Document preview”.',
    },
    closed: { control: false, description: 'Close preview or Escape.' },
  },
};

export default meta;

type Story = StoryObj<NxsViewerComponent>;

/** A five-page document, the first of three files. Zoom, rotate, page through it, open the Pages column. */
export const Document: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('dialog', { name: 'Quarterly report.pdf' })).toBeVisible();
    await expect(canvas.getByRole('group', { name: 'Viewer controls' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Page thumbnails' }));
    await expect(await canvas.findByRole('complementary', { name: 'Pages' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Go to page 3' }));
    await waitFor(() =>
      expect(canvas.getByRole('textbox', { name: /Page number/ })).toHaveValue('3'),
    );
  },
};

/**
 * A picture: no pages, so no Pages column and no page controls, but the viewer's zoom, rotate and
 * full screen (`zoomable`). The picture fits the height the bar leaves it: the file area is a size
 * container and `--nxs-viewer-stage-block-end` is the room under the file. Zoomed in and turned,
 * it starts again at 100% and upright on the next file.
 */
export const Picture: Story = {
  args: { index: 1, paged: false, zoomable: true, pageCount: 1 },
  render: (args) => ({
    props: { ...args, files, undoAdd },
    template: `
      <nxs-viewer [count]="count" [(index)]="index" [paged]="paged" [zoomable]="zoomable" [label]="files[index]" (closed)="closed()">
        ${titleBar}
        <ng-template nxsViewerStage let-stage>
          <div
            role="img"
            [attr.aria-label]="files[stage.index]"
            [attr.data-zoom]="stage.zoom"
            [style.block-size]="'calc((100cqb - 24px - var(--nxs-viewer-stage-block-end)) * ' + stage.zoom / 100 + ')'"
            [style.rotate.deg]="stage.rotations.get(1) ?? 0"
            style="flex: none; aspect-ratio: 4 / 3; background: var(--mat-sys-surface-container-highest); transition: rotate 160ms"
          ></div>
        </ng-template>
        ${properties}
      </nxs-viewer>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup();
    const picture = canvas.getByRole('img', { name: 'Site photo.jpg' });
    await expect(picture).toBeVisible();
    const bar = canvas.getByRole('group', { name: 'Viewer controls' });
    await expect(bar).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Rotate this page' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Page thumbnails' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Next page' })).toBeNull();
    await expect(canvas.queryByRole('textbox', { name: /Page number/ })).toBeNull();
    // Fitted to the room the bar leaves: a real height (the size container resolved), ending
    // above the bar.
    await expect(picture.getBoundingClientRect().height).toBeGreaterThan(300);
    await expect(picture.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      bar.getBoundingClientRect().top,
    );
    await user.click(canvas.getByRole('button', { name: 'Zoom in' }));
    await user.click(canvas.getByRole('button', { name: 'Rotate this page' }));
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Zoom' })).toHaveValue('125%'));
    await waitFor(() => expect(picture.style.rotate).toBe('90deg'));
    await user.click(canvas.getByRole('button', { name: 'Next file' }));
    const next = await canvas.findByRole('img', { name: 'Contract draft.docx' });
    await waitFor(() => expect(canvas.getByRole('textbox', { name: 'Zoom' })).toHaveValue('100%'));
    await expect(next.dataset['zoom']).toBe('100');
    await expect(next.style.rotate).toBe('0deg');
  },
};

/**
 * A video: no pages and not `zoomable`, so no controls bar at all; the video's own player has its
 * controls. The stand-in here takes the place of that player.
 */
export const Video: Story = {
  args: { index: 0, count: 1, paged: false, zoomable: false, pageCount: 1 },
  render: (args) => ({
    props: { ...args, files: ['Site walkthrough.mp4'], undoAdd },
    template: `
      <nxs-viewer [count]="count" [(index)]="index" [paged]="paged" [zoomable]="zoomable" [label]="files[index]" (closed)="closed()">
        ${titleBar}
        <ng-template nxsViewerStage let-stage>
          <div role="img" [attr.aria-label]="files[stage.index] + ', the video player'" style="inline-size: min(784px, 100%); aspect-ratio: 16 / 9; margin-block-start: 72px; background: var(--mat-sys-surface-container-highest)"></div>
        </ng-template>
        ${properties}
      </nxs-viewer>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('img', { name: 'Site walkthrough.mp4, the video player' }),
    ).toBeVisible();
    await expect(canvas.queryByRole('group', { name: 'Viewer controls' })).toBeNull();
  },
};

/**
 * The Properties panel opens with the viewer. Closed with the Properties toggle, it stays closed as
 * the user steps to the next file, and opens again from the same toggle.
 */
export const PropertiesClosed: Story = {
  args: { propertiesOpen: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('complementary', { name: 'Properties' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Next file' }));
    await expect(canvas.queryByRole('complementary', { name: 'Properties' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Properties' }));
    await expect(canvas.getByRole('complementary', { name: 'Properties' })).toHaveTextContent(
      'Site photo.jpg',
    );
  },
};

/** A Properties panel longer than the screen: its last field ends 24 rows down. */
const longProperties = `
  <ng-template nxsViewerProperties let-file>
    <div style="padding: 24px; display: grid; gap: 16px">
      <h2 style="font: var(--mat-sys-title-medium); margin: 0">Properties</h2>
      @for (n of fieldNumbers; track n) {
        <label style="display: grid; gap: 4px">Field {{ n }} <input /></label>
      }
      <label style="display: grid; gap: 4px">Last field <input /></label>
    </div>
  </ng-template>`;

/**
 * Scrolls the Properties panel to its end and clicks its last field where it shows: the point a
 * finger would land on must be the field, not the controls bar floating over the panel.
 */
async function reachLastField(doc: Document): Promise<void> {
  const panel = await waitFor(() => {
    const found = doc.querySelector<HTMLElement>('.nxs-viewer__properties');
    if (!found) throw new Error('no Properties panel yet');
    return found;
  });
  panel.scrollTop = panel.scrollHeight;
  const field = within(panel).getByRole('textbox', { name: 'Last field' });
  // Scrolled to its end, the panel leaves the stage's room for the bar under its content, no more:
  // a second reservation on top of it left a blank band over the bar.
  const content = panel.querySelector(':scope > div') as HTMLElement;
  const room = parseFloat(panel.style.getPropertyValue('--nxs-viewer-stage-block-end'));
  await expect(room).toBeGreaterThan(0);
  await expect(
    Math.round(panel.getBoundingClientRect().bottom - content.getBoundingClientRect().bottom),
  ).toBe(room);
  await waitFor(() => {
    const box = field.getBoundingClientRect();
    const hit = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    expect(hit === field || field.contains(hit), `${hit?.outerHTML.slice(0, 80)} is on top`).toBe(
      true,
    );
  });
  await userEvent.setup({ document: doc }).click(field);
  await expect(doc.activeElement).toBe(field);
}

/**
 * Tab through the Properties panel from the top, without scrolling it first: every field focus
 * lands on is on top where it shows, never under the controls bar.
 */
async function tabThroughFields(doc: Document): Promise<void> {
  const panel = doc.querySelector<HTMLElement>('.nxs-viewer__properties') as HTMLElement;
  panel.scrollTop = 0;
  const fields = within(panel).getAllByRole('textbox');
  fields[0].focus();
  const user = userEvent.setup({ document: doc });
  for (let at = 0; at < fields.length; at++) {
    const focused = doc.activeElement as HTMLElement;
    await expect(focused).toBe(fields[at]);
    const box = focused.getBoundingClientRect();
    const hit = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    await expect(
      hit === focused || focused.contains(hit),
      `field ${at + 1}: ${hit?.outerHTML.slice(0, 80)} is on top`,
    ).toBe(true);
    if (at < fields.length - 1) await user.tab();
  }
}

/** A paged document with a long Properties panel: its last field shows above the controls bar. */
export const LongProperties: Story = {
  render: (args) => ({
    props: {
      ...args,
      files,
      pageNumbers: Array.from({ length: Number(args.pageCount ?? 1) }, (_, at) => at + 1),
      fieldNumbers: Array.from({ length: 23 }, (_, at) => at + 1),
      undoAdd,
    },
    template: `
      <nxs-viewer [count]="count" [(index)]="index" [paged]="paged" [pageCount]="pageCount" [label]="files[index]" (closed)="closed()">
        ${titleBar}
        ${pagedStage}
        ${longProperties}
      </nxs-viewer>
    `,
  }),
  play: async ({ canvasElement }) => reachLastField(canvasElement.ownerDocument),
};

/**
 * `LongProperties` on a 375px phone, in a frame of that width so the viewer's narrow layout
 * applies: the panel covers the file area and the controls bar floats over the panel's bottom.
 * Scrolled to its end, the panel's last field still shows above the bar and takes the click.
 */
export const LongPropertiesOnAPhone: Story = {
  // The frame is a Storybook preview with its own axe run: one axe reaching into another's frame
  // never finishes. The framed story is `LongProperties`, which axe checks on its own.
  parameters: { a11y: { options: { iframes: false } } },
  render: () => ({
    template: `
      <iframe
        title="The viewer on a 375px phone"
        src="iframe.html?id=media-viewer--long-properties&viewMode=story"
        style="inline-size: 375px; block-size: 700px; border: 0"
      ></iframe>
    `,
  }),
  play: async ({ canvasElement }) => {
    const frame = canvasElement.querySelector('iframe') as HTMLIFrameElement;
    const doc = await waitFor(
      () => {
        const inner = frame.contentDocument;
        if (!inner?.querySelector('.nxs-viewer__controls')) throw new Error('viewer not drawn');
        return inner;
      },
      { timeout: 15000 },
    );
    await expect(frame.contentWindow?.innerWidth).toBe(375);
    await reachLastField(doc);
    await tabThroughFields(doc);
  },
};

/** A property is being edited: Previous and Next file wait until it is saved or cancelled. */
export const WhileEditing: Story = {
  args: { index: 1, editing: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Previous file' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Next file' })).toBeDisabled();
  },
};

/**
 * Opened from a file's menu, as in the app, so the overlay container already exists when the
 * viewer opens. The title bar's More menu then opens in that container at the end of `<body>`,
 * outside the viewer. The page behind the viewer is hidden from assistive technology; the
 * container, and the menu in it, are not.
 */
export const MoreMenu: Story = {
  render: (args) => ({
    props: { ...args, files, pageNumbers: [1, 2, 3, 4, 5], open: false, undoAdd },
    template: `
      <button type="button" [matMenuTriggerFor]="fileMenu">File actions</button>
      <mat-menu #fileMenu="matMenu">
        <button mat-menu-item type="button" (click)="open = true">Preview</button>
      </mat-menu>
      @if (open) {
        <nxs-viewer [count]="count" [(index)]="index" [paged]="paged" [pageCount]="pageCount" [label]="files[index]" (closed)="open = false">
          ${titleBar}
          ${pagedStage}
        </nxs-viewer>
      }
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    // The panel fades in and takes no clicks until it has: wait for the animation to end.
    const ready = (element: HTMLElement) =>
      waitFor(() => {
        expect(element).toBeVisible();
        expect(getComputedStyle(element).pointerEvents).not.toBe('none');
      });
    await userEvent.click(canvas.getByRole('button', { name: 'File actions' }));
    const preview = await page.findByRole('menuitem', { name: 'Preview' });
    await ready(preview);
    await userEvent.click(preview);
    await waitFor(() => expect(canvas.getByRole('dialog')).toHaveFocus());
    await userEvent.click(canvas.getByRole('button', { name: 'More actions' }));
    // Found by role only if nothing hides it: a role query skips what is aria-hidden.
    const menu = await page.findByRole('menu');
    const copyLink = within(menu).getByRole('menuitem', { name: 'Copy link' });
    await ready(copyLink);
    await userEvent.click(copyLink);
    await expect(canvas.getByRole('status')).toHaveTextContent('Link copied');
  },
};

/**
 * A note with an action: Add to Clipboard says so and offers Undo, named for the file. The note
 * stays 8 seconds, and as long as it has focus or the pointer; Undo closes it, puts focus back on
 * the viewer, and the host says what it did in a note of its own. The live region carries only the
 * note's text, so the button is not read into the announcement.
 */
export const NoteWithUndo: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = canvas.getByRole('dialog');
    await userEvent.click(canvas.getByRole('button', { name: 'More actions' }));
    const add = await page.findByRole('menuitem', { name: 'Add to Clipboard' });
    await waitFor(() => expect(getComputedStyle(add).pointerEvents).not.toBe('none'));
    await userEvent.click(add);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Added “Quarterly report.pdf” to the clipboard.',
    );
    const undo = canvas.getByRole('button', {
      name: 'Undo adding “Quarterly report.pdf” to the clipboard',
    });
    await expect(undo).toHaveTextContent('Undo');
    undo.focus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Removed “Quarterly report.pdf” from the clipboard.',
    );
    await expect(canvas.queryByRole('button', { name: /^Undo adding/ })).toBeNull();
    await expect(dialog).toHaveFocus();
  },
};

/**
 * Left and Right step through the files without wrapping, but not from a field or from a file
 * area that scrolls sideways; Escape closes; Tab stays inside, and still does after stepping from
 * a thumbnail that the step removes.
 */
export const KeyboardContract: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup();
    const dialog = canvas.getByRole('dialog');
    // A key the viewer ignores changes nothing, so give it a render to prove that.
    const settle = () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    // Whether the viewer took the last key: its handler is inside, so by the document it has run.
    let taken: boolean | undefined;
    const record = (event: KeyboardEvent) => {
      taken = event.defaultPrevented;
    };
    canvasElement.ownerDocument.addEventListener('keydown', record);
    await waitFor(() => expect(dialog).toHaveFocus());
    await user.keyboard('{ArrowLeft}');
    await expect(canvas.getByRole('dialog', { name: 'Quarterly report.pdf' })).toBeVisible();
    await user.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('dialog', { name: 'Site photo.jpg' })).toBeVisible();
    await user.keyboard('{ArrowLeft}');
    await expect(canvas.getByRole('dialog', { name: 'Quarterly report.pdf' })).toBeVisible();
    // Previous file is disabled on the first file, so Next file is the first control. Shift+Tab
    // from it wraps to the last, Full screen; Tab from there comes back to Next file.
    const nextFile = canvas.getByRole('button', { name: 'Next file' });
    nextFile.focus();
    await user.tab({ shift: true });
    await expect(canvas.getByRole('button', { name: 'Full screen' })).toHaveFocus();
    await user.tab();
    await expect(nextFile).toHaveFocus();
    // Next page disables itself on the last page; focus comes back to the screen, not <body>.
    canvas.getByRole('button', { name: 'Next page' }).focus();
    for (let step = 0; step < 4; step += 1) await user.keyboard('{Enter}');
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Next page' })).toBeDisabled());
    await waitFor(() => expect(dialog).toHaveFocus());
    // A field keeps its arrows: Right in the Properties panel's Title field moves its caret.
    await user.click(canvas.getByRole('textbox', { name: 'Title' }));
    await user.keyboard('{ArrowRight}');
    await settle();
    await expect(taken).toBe(false);
    await expect(canvas.getByRole('dialog', { name: 'Quarterly report.pdf' })).toBeVisible();
    // Zoomed wider than the screen, the file area scrolls sideways: there Right is the browser's
    // (a real key press pans it; this synthetic one only proves the viewer leaves it alone).
    const area = canvas.getByRole('region', { name: 'Document' });
    for (let step = 0; step < 6 && area.scrollWidth <= area.clientWidth; step += 1) {
      await user.click(canvas.getByRole('button', { name: 'Zoom in' }));
      await settle();
    }
    await expect(area.scrollWidth).toBeGreaterThan(area.clientWidth);
    area.focus();
    await user.keyboard('{ArrowRight}');
    await settle();
    await expect(taken).toBe(false);
    await expect(canvas.getByRole('dialog', { name: 'Quarterly report.pdf' })).toBeVisible();
    // Stepping from a focused thumbnail closes the Pages column under it. Focus comes back to the
    // screen, so Escape still reaches the viewer.
    await user.click(canvas.getByRole('button', { name: 'Page thumbnails' }));
    canvas.getByRole('button', { name: 'Go to page 2' }).focus();
    await user.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('dialog', { name: 'Site photo.jpg' })).toBeVisible();
    await waitFor(() => expect(dialog).toHaveFocus());
    await user.keyboard('{Escape}');
    await expect(args.closed).toHaveBeenCalledTimes(1);
    canvasElement.ownerDocument.removeEventListener('keydown', record);
  },
};
