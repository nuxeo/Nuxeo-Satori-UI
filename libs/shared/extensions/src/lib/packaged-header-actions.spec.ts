import {
  PACKAGED_HEADER_ACTION_GROUPS,
  PACKAGED_HEADER_ACTIONS,
  headerActionGroups,
} from './packaged-actions';

/** NXSAT-882: the Browse header's packaged action set and the groups its dividers follow. */
describe('PACKAGED_HEADER_ACTIONS', () => {
  it('gives every packaged entry an app.headerActions ID, a translation key, an icon and a group', () => {
    const ids = PACKAGED_HEADER_ACTIONS.map((action) => action.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const action of PACKAGED_HEADER_ACTIONS) {
      expect(action.id).toMatch(/^app\.headerActions\.[a-zA-Z]+$/);
      expect(action.labelKey).toMatch(/^action\.header-actions-[a-z-]+$/);
      expect(action.icon).toBeTruthy();
      expect(PACKAGED_HEADER_ACTION_GROUPS[action.id]).toBeTruthy();
    }
    expect(Object.keys(PACKAGED_HEADER_ACTION_GROUPS).sort()).toEqual([...ids].sort());
  });

  it('keeps the four icon actions in the row and every other entry in More', () => {
    const inline = PACKAGED_HEADER_ACTIONS.filter((action) => !action.overflow)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((action) => action.id);
    expect(inline).toEqual([
      'app.headerActions.copyLink',
      'app.headerActions.addToCollection',
      'app.headerActions.preview',
      'app.headerActions.showDetails',
    ]);
  });

  it('orders the menu as the guide does: Download, then work, organise and manage', () => {
    const menu = PACKAGED_HEADER_ACTIONS.filter((action) => action.overflow).sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    );
    const groups = menu.map((action) => PACKAGED_HEADER_ACTION_GROUPS[action.id]);
    expect([...new Set(groups)]).toEqual(['download', 'work', 'organise', 'manage']);
    // Each group is contiguous, so the bar draws exactly three dividers in the menu.
    const changes = groups.filter((group, index) => index > 0 && group !== groups[index - 1]);
    expect(changes.length).toBe(3);
  });

  it('makes Download and Download zip mutually exclusive by cardinality', () => {
    const byId = new Map(PACKAGED_HEADER_ACTIONS.map((action) => [action.id, action]));
    expect(JSON.stringify(byId.get('app.headerActions.downloadZip')?.rule)).toContain(
      'hasMultipleSelection',
    );
    // Download needs a focused document, which a multiple selection does not have.
    expect(JSON.stringify(byId.get('app.headerActions.download')?.rule)).toContain('hasFile');
  });

  it('offers a collection neither Start Process nor Permissions, which Collections cannot open', () => {
    const byId = new Map(PACKAGED_HEADER_ACTIONS.map((action) => [action.id, action]));
    for (const id of ['app.headerActions.startProcess', 'app.headerActions.permissions']) {
      expect(JSON.stringify(byId.get(id)?.rule), id).toContain(
        '{"type":"core.not","parameters":[{"type":"app.rules.hasFacet","parameters":["Collection"]}]}',
      );
    }
  });

  it('runs the four bulk-backed entries through the bulk handlers, which act on the targets', () => {
    const delegated = PACKAGED_HEADER_ACTIONS.filter((action) => action.action).map((action) => [
      action.id,
      action.action,
    ]);
    expect(delegated).toEqual([
      ['app.headerActions.addToCollection', 'app.bulkActions.addToCollection'],
      ['app.headerActions.downloadZip', 'app.bulkActions.downloadZip'],
      ['app.headerActions.addToClipboard', 'app.bulkActions.addToClipboard'],
      ['app.headerActions.compare', 'app.bulkActions.compare'],
    ]);
  });
});

describe('headerActionGroups', () => {
  it('returns each packaged entry’s own group', () => {
    expect(headerActionGroups(['app.headerActions.download', 'app.headerActions.edit'])).toEqual([
      'download',
      'work',
    ]);
  });

  it('puts an unknown entry in the group of the entry before it', () => {
    expect(
      headerActionGroups([
        'app.headerActions.move',
        'acme.headerActions.archive',
        'app.headerActions.information',
      ]),
    ).toEqual(['organise', 'organise', 'manage']);
  });

  it('leaves an unknown entry first in its section without a group', () => {
    expect(headerActionGroups(['acme.headerActions.archive', 'app.headerActions.share'])).toEqual([
      undefined,
      'manage',
    ]);
  });
});
