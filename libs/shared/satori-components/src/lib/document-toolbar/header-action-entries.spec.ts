import type { ExtensionActionDescriptor } from '@nuxeo/satori-platform/extensions';

import {
  NXS_HEADER_ROW_SLOTS,
  nxsHeaderActionEntries,
  nxsHeaderActionPressed,
} from './header-action-entries';

const ID = 'app.headerActions.';

function descriptor(
  name: string,
  extra: Partial<ExtensionActionDescriptor> = {},
): ExtensionActionDescriptor {
  return { id: `${ID}${name}`, label: name, icon: `icon-${name}`, ...extra };
}

const plain = (action: ExtensionActionDescriptor) => ({ label: action.label, disabled: false });

describe('nxsHeaderActionEntries (NXSAT-881)', () => {
  it('groups the row and the menu separately, so the menu starts no group the row ended', () => {
    const entries = nxsHeaderActionEntries(
      [
        descriptor('copyLink'),
        descriptor('showDetails'),
        // An entry in the menu with no packaged group of its own takes nothing from the row.
        { id: 'acme.pin', label: 'Pin', overflow: true },
        descriptor('download', { overflow: true }),
        descriptor('move', { overflow: true }),
      ],
      plain,
    );
    expect(entries.map((entry) => [entry.id, entry.group, entry.overflow])).toEqual([
      [`${ID}copyLink`, 'target', false],
      [`${ID}showDetails`, 'details', false],
      ['acme.pin', undefined, true],
      [`${ID}download`, 'download', true],
      [`${ID}move`, 'organise', true],
    ]);
    expect(entries[2]).not.toHaveProperty('group');
  });

  it('honours a descriptor’s own group, a null one included, over the packaged one (NXSAT-880)', () => {
    const entries = nxsHeaderActionEntries(
      [
        descriptor('download', { overflow: true, group: null }),
        descriptor('move', { overflow: true, group: 'acme' }),
        descriptor('copy', { overflow: true }),
      ],
      plain,
    );
    expect(entries.map((entry) => entry.group)).toEqual([undefined, 'acme', 'organise']);
  });

  it('turns Show details’ icon and draws Delete permanently destructive, and nothing else', () => {
    const entries = nxsHeaderActionEntries(
      [descriptor('showDetails'), descriptor('deletePermanently'), descriptor('delete')],
      plain,
    );
    expect(entries[0].iconRotation).toBe(270);
    expect(entries[0]).not.toHaveProperty('destructive');
    expect(entries[1].destructive).toBe(true);
    expect(entries[1]).not.toHaveProperty('iconRotation');
    expect(entries[2]).not.toHaveProperty('iconRotation');
    expect(entries[2]).not.toHaveProperty('destructive');
  });

  it('takes the page’s label, disabled state, tooltip and pressed state', () => {
    const [own, worded, toggle] = nxsHeaderActionEntries(
      [
        descriptor('preview', { tooltip: 'Preview it' }),
        descriptor('addToCollection', { tooltip: 'Add' }),
        descriptor('favorite', { overflow: true }),
      ],
      (action) => {
        if (action.id === `${ID}addToCollection`) {
          return { label: 'Add to collection', disabled: true, tooltip: 'Nothing collectable' };
        }
        if (action.id === `${ID}favorite`)
          return { label: 'Favourite', disabled: false, pressed: true };
        return { label: 'Preview', disabled: false };
      },
    );
    expect(own).toEqual({
      id: `${ID}preview`,
      label: 'Preview',
      icon: 'icon-preview',
      tooltip: 'Preview it',
      disabled: false,
      overflow: false,
      group: 'target',
    });
    expect(own).not.toHaveProperty('pressed');
    expect(worded).toMatchObject({
      label: 'Add to collection',
      disabled: true,
      tooltip: 'Nothing collectable',
    });
    expect(toggle.pressed).toBe(true);
  });

  it('gives an entry with no tooltip of its own a null one', () => {
    const [entry] = nxsHeaderActionEntries([descriptor('copyLink')], plain);
    expect(entry.tooltip).toBeNull();
  });
});

describe('nxsHeaderActionPressed (NXSAT-881)', () => {
  const flags = { favorite: true, subscribed: false };

  it('follows the details panel for Show details and the flags for Favourite and Notify Me', () => {
    expect(nxsHeaderActionPressed(`${ID}showDetails`, { flags }, true)).toBe(true);
    expect(nxsHeaderActionPressed(`${ID}showDetails`, { flags }, false)).toBe(false);
    expect(nxsHeaderActionPressed(`${ID}favorite`, { flags }, false)).toBe(true);
    expect(nxsHeaderActionPressed(`${ID}subscribe`, { flags }, true)).toBe(false);
  });

  it('reads a missing flag as off, and is undefined for an entry that is no toggle', () => {
    expect(nxsHeaderActionPressed(`${ID}favorite`, { flags: {} }, false)).toBe(false);
    expect(nxsHeaderActionPressed(`${ID}copyLink`, { flags }, true)).toBeUndefined();
  });
});

describe('nxsHeaderActionEntries with a fixed row (NXSAT-906)', () => {
  const pin = (name: string, order: number) => descriptor(name, { order, pinned: true });
  const menu = (name: string, order: number) => descriptor(name, { order, overflow: true });
  const row = (entries: ReturnType<typeof nxsHeaderActionEntries>) =>
    entries.filter((entry) => !entry.overflow).map((entry) => entry.id.replace(ID, ''));
  const menuOf = (entries: ReturnType<typeof nxsHeaderActionEntries>) =>
    entries.filter((entry) => entry.overflow);

  const copyLink = pin('copyLink', 10);
  const addToCollection = pin('addToCollection', 20);
  const preview = pin('preview', 30);
  const showDetails = descriptor('showDetails', { order: 40 });
  const download = menu('download', 110);
  const clipboard = menu('addToClipboard', 310);
  const move = menu('move', 320);

  it('holds three slots by default', () => {
    expect(NXS_HEADER_ROW_SLOTS).toBe(3);
  });

  it('changes nothing when every pinned entry applies', () => {
    const actions = [copyLink, addToCollection, preview, showDetails, download, move];
    const fixed = nxsHeaderActionEntries(actions, plain, { displaced: [] });
    expect(fixed).toEqual(nxsHeaderActionEntries(actions, plain));
    expect(row(fixed)).toEqual(['copyLink', 'addToCollection', 'preview', 'showDetails']);
  });

  it('moves a refused pinned entry to the top of the menu, disabled, and fills its slot', () => {
    const entries = nxsHeaderActionEntries(
      [copyLink, addToCollection, showDetails, download, clipboard, move],
      plain,
      { displaced: [preview] },
    );
    // The first menu entry takes the eye's slot, ahead of Show details.
    expect(row(entries)).toEqual(['copyLink', 'addToCollection', 'download', 'showDetails']);
    const [first, ...rest] = menuOf(entries);
    expect(first).toMatchObject({ id: `${ID}preview`, overflow: true, disabled: true });
    expect(rest.map((entry) => entry.id.replace(ID, ''))).toEqual(['addToClipboard', 'move']);
    expect(rest.every((entry) => !entry.disabled)).toBe(true);
  });

  it('keeps Copy link above the eye in the menu, and moves both up when neither applies', () => {
    const entries = nxsHeaderActionEntries([addToCollection, download, clipboard, move], plain, {
      displaced: [preview, copyLink],
    });
    expect(row(entries)).toEqual(['addToCollection', 'download', 'addToClipboard']);
    expect(menuOf(entries).map((entry) => [entry.id.replace(ID, ''), entry.disabled])).toEqual([
      ['copyLink', true],
      ['preview', true],
      ['move', false],
    ]);
  });

  it('draws a pinned entry in the row even when its descriptor also says overflow', () => {
    const favourite = descriptor('favorite', { order: 120, overflow: true, pinned: true });
    const entries = nxsHeaderActionEntries(
      [copyLink, addToCollection, favourite, showDetails, download, move],
      plain,
      { displaced: [preview] },
    );
    // Favourite is pinned, so it holds a row slot itself; Download is not promoted in its place.
    expect(row(entries)).toEqual(['copyLink', 'addToCollection', 'favorite', 'showDetails']);
    expect(menuOf(entries).map((entry) => entry.id.replace(ID, ''))).toEqual([
      'preview',
      'download',
      'move',
    ]);
  });

  it('keeps the order the registry resolved for the row, so an order override still moves an entry', () => {
    const early = descriptor('showDetails', { order: 5 });
    const actions = [early, copyLink, addToCollection, preview, download, move];
    const fixed = nxsHeaderActionEntries(actions, plain, { displaced: [] });
    expect(row(fixed)).toEqual(['showDetails', 'copyLink', 'addToCollection', 'preview']);
    expect(row(fixed)).toEqual(row(nxsHeaderActionEntries(actions, plain)));
  });

  it('sorts a displaced entry whose order is null as 0, as the registry does', () => {
    const nulled = descriptor('acme', { pinned: true, order: null as unknown as number });
    const entries = nxsHeaderActionEntries([addToCollection, download, clipboard, move], plain, {
      displaced: [copyLink, nulled],
    });
    expect(menuOf(entries).map((entry) => entry.id.replace(ID, ''))).toEqual([
      'acme',
      'copyLink',
      'move',
    ]);
  });

  it('keeps displaced entries with no order after the ones that have one', () => {
    const unordered = descriptor('acme', { pinned: true });
    const entries = nxsHeaderActionEntries([addToCollection, download, clipboard, move], plain, {
      displaced: [unordered, copyLink, preview],
    });
    expect(menuOf(entries).map((entry) => entry.id.replace(ID, ''))).toEqual([
      'copyLink',
      'preview',
      'acme',
      'move',
    ]);
  });

  it('draws no divider among the promoted entries, and one between the refused pair and the menu', () => {
    const entries = nxsHeaderActionEntries(
      [addToCollection, showDetails, download, clipboard, move],
      plain,
      { displaced: [copyLink, preview] },
    );
    const inline = entries.filter((entry) => !entry.overflow);
    // Add to collection, Download and Add to Clipboard share one group, so none divides them.
    expect(inline.slice(0, 3).map((entry) => entry.group)).toEqual(['target', 'target', 'target']);
    expect(inline[3].group).toBe('details');
    const groups = menuOf(entries).map((entry) => entry.group);
    expect(groups).toEqual(['target', 'target', 'organise']);
  });

  it('draws a row short of the slots when the menu has nothing to give', () => {
    const entries = nxsHeaderActionEntries([addToCollection], plain, {
      displaced: [copyLink, preview],
    });
    expect(row(entries)).toEqual(['addToCollection']);
    expect(menuOf(entries).map((entry) => entry.id.replace(ID, ''))).toEqual([
      'copyLink',
      'preview',
    ]);
  });

  it('fills the whole row from the menu when no pinned entry applies', () => {
    const entries = nxsHeaderActionEntries([download, clipboard, move, showDetails], plain, {
      displaced: [copyLink, addToCollection, preview],
    });
    expect(row(entries)).toEqual(['download', 'addToClipboard', 'move', 'showDetails']);
    expect(menuOf(entries).map((entry) => entry.id.replace(ID, ''))).toEqual([
      'copyLink',
      'addToCollection',
      'preview',
    ]);
    // The promoted entries take the pinned entries' group, so the row draws no divider among them.
    expect(entries.slice(0, 3).map((entry) => entry.group)).toEqual(['target', 'target', 'target']);
  });

  it('puts a promoted entry in the group of the first pinned entry, a manifest’s included', () => {
    const entries = nxsHeaderActionEntries(
      [{ ...copyLink, group: 'acme' }, addToCollection, download],
      plain,
      { displaced: [preview] },
    );
    const inline = entries.filter((entry) => !entry.overflow);
    expect(inline.map((entry) => entry.id.replace(ID, ''))).toEqual([
      'copyLink',
      'addToCollection',
      'download',
    ]);
    // Add to collection keeps its own group, as the packaged map gives it; the promoted entry
    // follows the first pinned entry's.
    expect(inline.map((entry) => entry.group)).toEqual(['acme', 'target', 'acme']);
  });

  it('honours a different slot count', () => {
    const entries = nxsHeaderActionEntries([copyLink, showDetails, download, clipboard], plain, {
      slots: 2,
      displaced: [],
    });
    expect(row(entries)).toEqual(['copyLink', 'download', 'showDetails']);
  });

  it('never runs a displaced entry, whatever the page says about it', () => {
    const entries = nxsHeaderActionEntries([download], plain, { displaced: [copyLink] });
    expect(menuOf(entries)[0].disabled).toBe(true);
  });
});
