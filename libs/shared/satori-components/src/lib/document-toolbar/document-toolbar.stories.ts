import { signal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';

import { NxsDocumentToolbarComponent, type NxsToolbarAction } from './document-toolbar.component';

/** The packaged `toolbar` slot for a File the user can edit, locked by someone else. */
const FILE_TOOLBAR: readonly NxsToolbarAction[] = [
  { id: 'app.toolbar.edit', label: 'Edit', icon: 'pencil' },
  { id: 'app.toolbar.addToCollection', label: 'Add to collection', icon: 'bookmark' },
  {
    id: 'app.toolbar.unlock',
    label: 'Unlock',
    icon: 'lock',
    tooltip: 'Locked by Jane Doe on May 3, 2026',
    active: true,
  },
  { id: 'app.toolbar.addToFavorites', label: 'Add to Favorites', icon: 'star' },
  { id: 'app.toolbar.share', label: 'Share', icon: 'share' },
  { id: 'app.toolbar.delete', label: 'Delete', icon: 'trash' },
  { id: 'app.toolbar.publish', label: 'Publish document', icon: 'publish', overflow: true },
  { id: 'app.toolbar.subscribe', label: 'Notify Me', icon: 'bell', overflow: true },
  {
    id: 'app.toolbar.addToClipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    overflow: true,
  },
  { id: 'app.toolbar.export', label: 'Export', icon: 'import_export', overflow: true },
  { id: 'app.toolbar.startProcess', label: 'Start Process', icon: 'processes', overflow: true },
];

/**
 * The action row of a document page. The host resolves its `toolbar` slot into entries — labels
 * translated, rules and enabled rules evaluated, tooltips chosen — and runs the one `selected`
 * names; the toolbar runs nothing itself.
 */
const meta: Meta<NxsDocumentToolbarComponent> = {
  title: 'Documents/Document toolbar',
  component: NxsDocumentToolbarComponent,
  tags: ['autodocs'],
  args: { actions: FILE_TOOLBAR, label: '', moreLabel: '', actionHandler: fn(), selected: fn() },
  argTypes: {
    actions: {
      description:
        'Every entry in display order, already translated; `overflow` puts one behind the menu.',
    },
    label: {
      control: 'text',
      description: 'The group’s accessible name. Blank falls back to “Document actions”.',
    },
    moreLabel: {
      control: 'text',
      description: 'The menu button’s name and tooltip. Blank falls back to “More actions”.',
    },
    actionHandler: {
      control: false,
      description:
        'Called with the entry the user ran, as `selected` emits it. What a host rendering the ID through an outlet passes.',
    },
    selected: { control: false, description: 'The entry the user ran. Never a disabled one.' },
  },
};

export default meta;

type Story = StoryObj<NxsDocumentToolbarComponent>;

/** Six inline actions and five behind "More actions"; the padlock is drawn as on. */
export const FileLockedByAnotherUser: Story = {};

export const KeyboardContract: Story = {
  args: {
    actions: FILE_TOOLBAR.map((action) =>
      action.id === 'app.toolbar.edit' ? { ...action, disabled: true } : action,
    ),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const edit = canvas.getByRole('button', { name: 'Edit' });
    edit.focus();
    await expect(edit).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    await expect(args.selected).not.toHaveBeenCalled();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Add to collection' })).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(args.selected).toHaveBeenCalledWith(FILE_TOOLBAR[1]);
    await expect(args.actionHandler).toHaveBeenCalledWith(FILE_TOOLBAR[1]);
  },
};

/** A user with Read only: the edit actions' enabled rules say no, so they stay visible and inert. */
export const ReadOnlyUser: Story = {
  args: {
    actions: FILE_TOOLBAR.map((action) =>
      ['app.toolbar.edit', 'app.toolbar.unlock', 'app.toolbar.delete'].includes(action.id)
        ? { ...action, disabled: true, active: false }
        : action,
    ),
  },
};

/** Opened with Enter from the focused menu button, so the first overflow entry has focus. */
export const MoreActionsOpen: Story = {
  // Leaves the menu open: the with-and-without-Satori capture screenshots this story.
  play: async ({ args, canvasElement }) => {
    (await within(canvasElement).findByRole('button', { name: 'More actions' })).focus();
    await userEvent.keyboard('{Enter}');
    const menu = within(await within(canvasElement.ownerDocument.body).findByRole('menu'));
    await waitFor(() =>
      expect(menu.getByRole('menuitem', { name: 'Publish document' })).toHaveFocus(),
    );
    await expect(args.selected).not.toHaveBeenCalled();
  },
};

/** Nothing overflows: no menu button renders, rather than one that opens an empty menu. */
export const NothingOverflows: Story = {
  args: { actions: FILE_TOOLBAR.filter((action) => !action.overflow) },
};

/** The design's header bar, each entry in its group: two in the row, three in the menu. */
const GROUPED_TOOLBAR: readonly NxsToolbarAction[] = [
  { id: 'acme.toolbar.copyLink', label: 'Copy link', icon: 'share', group: 'share' },
  {
    id: 'app.toolbar.addToCollection',
    label: 'Add to collection',
    icon: 'add_list',
    group: 'share',
  },
  { id: 'acme.toolbar.preview', label: 'Preview', icon: 'publish', group: 'share' },
  {
    id: 'acme.toolbar.showDetails',
    label: 'Show details',
    icon: 'star',
    active: true,
    group: 'view',
  },
  {
    id: 'acme.toolbar.download',
    label: 'Download',
    icon: 'import_export',
    overflow: true,
    group: 'actions',
  },
  {
    id: 'app.toolbar.startProcess',
    label: 'Start Process',
    icon: 'processes',
    overflow: true,
    group: 'actions',
  },
  {
    id: 'app.toolbar.addToFavorites',
    label: 'Favourite',
    icon: 'star',
    overflow: true,
    group: 'actions',
  },
  {
    id: 'app.toolbar.addToClipboard',
    label: 'Add to Clipboard',
    icon: 'content_paste',
    overflow: true,
    group: 'clipboard',
  },
  { id: 'app.toolbar.delete', label: 'Delete', icon: 'trash', overflow: true, group: 'clipboard' },
  {
    id: 'acme.toolbar.permissions',
    label: 'Permissions',
    icon: 'lock',
    overflow: true,
    group: 'admin',
  },
  { id: 'app.toolbar.subscribe', label: 'Notify Me', icon: 'bell', overflow: true, group: 'admin' },
];

/**
 * The design's header bar, grouped. `group` draws a divider wherever two neighbours' groups differ:
 * one in the row, between Preview and Show details, and one between each pair of groups in the
 * menu. None before "More actions" nor after the menu's last entry. Leaves the menu open, so both
 * kinds of divider show.
 */
export const GroupedWithDividers: Story = {
  args: { actions: GROUPED_TOOLBAR },
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('[role="group"]');
    const sequence = [...(row?.children ?? [])].map((node) =>
      node.classList.contains('mat-divider') ? '|' : node.getAttribute('data-action-id'),
    );
    await expect(sequence).toEqual([
      'acme.toolbar.copyLink',
      'app.toolbar.addToCollection',
      'acme.toolbar.preview',
      '|',
      'acme.toolbar.showDetails',
      null,
    ]);
    (await within(canvasElement).findByRole('button', { name: 'More actions' })).focus();
    await userEvent.keyboard('{Enter}');
    const menu = await within(canvasElement.ownerDocument.body).findByRole('menu');
    await waitFor(() => expect(within(menu).getAllByRole('separator')).toHaveLength(2));
    await expect(menu.querySelector('.mat-mdc-menu-content > :last-child')).toHaveAttribute(
      'data-action-id',
      'app.toolbar.subscribe',
    );
  },
};

/**
 * The same bar with Preview and Delete, each the last entry of its group, hidden, as a page hides an
 * entry its rules reject: the dividers between the groups stay.
 */
export const GroupedWithLastEntriesHidden: Story = {
  args: {
    actions: GROUPED_TOOLBAR.filter(
      (action) => !['acme.toolbar.preview', 'app.toolbar.delete'].includes(action.id),
    ),
  },
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector('[role="group"]');
    const sequence = [...(row?.children ?? [])].map((node) =>
      node.classList.contains('mat-divider') ? '|' : node.getAttribute('data-action-id'),
    );
    await expect(sequence).toEqual([
      'acme.toolbar.copyLink',
      'app.toolbar.addToCollection',
      '|',
      'acme.toolbar.showDetails',
      null,
    ]);
  },
};

/** The header bar with a selected document: Show details is a toggle, and so is Notify Me. */
const TOGGLE_TOOLBAR: readonly NxsToolbarAction[] = [
  { id: 'acme.toolbar.copyLink', label: 'Copy link', icon: 'copy' },
  { id: 'app.toolbar.addToCollection', label: 'Add to collection', icon: 'add_list' },
  { id: 'acme.toolbar.preview', label: 'Preview', icon: 'view' },
  { id: 'acme.toolbar.details', label: 'Show details', icon: 'panel_open', pressed: false },
  { id: 'acme.toolbar.download', label: 'Download', icon: 'download', overflow: true },
  {
    id: 'app.toolbar.subscribe',
    label: 'Notify Me',
    icon: 'bell',
    overflow: true,
    pressed: true,
  },
];

/**
 * Show details is a toggle: `pressed` defined makes it `aria-pressed`, drawn pressed while on. The
 * toolbar only reports the press; this story's host flips `pressed` on `selected`, as a page does
 * when it opens or closes its details panel. Notify Me, in the menu, is a checkbox item.
 */
export const Toggle: Story = {
  args: { actions: TOGGLE_TOOLBAR },
  render: (args) => {
    const actions = signal<readonly NxsToolbarAction[]>(args.actions);
    // `fn()` in `args` stands in for the output, so the Actions panel still records the press.
    const record = args.selected as unknown as (entry: NxsToolbarAction) => void;
    return {
      props: {
        ...args,
        actions,
        run: (entry: NxsToolbarAction) => {
          record(entry);
          if (entry.pressed === undefined) return;
          actions.update((list) =>
            list.map((action) =>
              action.id === entry.id ? { ...action, pressed: !action.pressed } : action,
            ),
          );
        },
      },
      template: `<nxs-document-toolbar [actions]="actions()" [label]="label" [moreLabel]="moreLabel" (selected)="run($event)" />`,
    };
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const details = canvas.getByRole('button', { name: 'Show details' });
    await expect(details).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas.getByRole('button', { name: 'Preview' })).not.toHaveAttribute(
      'aria-pressed',
    );
    await userEvent.click(details);
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'true'));
    await expect(args.selected).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acme.toolbar.details', pressed: false }),
    );
    details.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'false'));
    await userEvent.keyboard(' ');
    await waitFor(() => expect(details).toHaveAttribute('aria-pressed', 'true'));
  },
};
