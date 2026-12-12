import type { ExtensionActionDescriptor } from '@nuxeo/satori-platform/extensions';

import { nxsHeaderActionEntries, nxsHeaderActionPressed } from './header-action-entries';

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
