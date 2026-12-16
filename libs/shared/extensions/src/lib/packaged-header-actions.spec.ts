import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';
import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { AppExtensionsService } from './app-extensions.service';
import { DOCUMENT_RULE_EVALUATORS } from './document-rules';
import { EMPTY_EXTENSION_RULE_CONTEXT, type ExtensionRuleContext } from './extension-rules';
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

  it('keeps the five icon actions in the row, Restore first, and every other entry in More', () => {
    const inline = PACKAGED_HEADER_ACTIONS.filter((action) => !action.overflow)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((action) => action.id);
    expect(inline).toEqual([
      'app.headerActions.restore',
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

/**
 * NXSAT-883: the same slot in the Trash. What each packaged entry does for trashed targets, one and
 * several, and that Browse's targets see exactly the set they saw before.
 */
describe('PACKAGED_HEADER_ACTIONS on trashed and live targets', () => {
  const ALL_PERMISSIONS = ['Read', 'ReadWrite', 'Write', 'WriteVersion', 'Remove', 'Everything'];

  function document(uid: string, extra: Partial<NuxeoDocument> = {}): NuxeoDocument {
    return {
      'entity-type': 'document',
      uid,
      title: uid,
      type: 'File',
      path: `/ws/${uid}`,
      facets: ['Versionable', 'Publishable', 'Downloadable'],
      isTrashed: false,
      properties: { 'file:content': { name: 'a.pdf', 'mime-type': 'application/pdf' } },
      contextParameters: { permissions: ALL_PERMISSIONS },
      ...extra,
    } as NuxeoDocument;
  }

  let service: AppExtensionsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
      ],
    });
    service = TestBed.inject(AppExtensionsService);
    TestBed.tick();
  });

  /** The ids the slot shows for this context, in order. */
  const shown = (context: Partial<ExtensionRuleContext>): string[] =>
    [...PACKAGED_HEADER_ACTIONS]
      .filter((action) =>
        service.evaluateRule(action.rule, { ...EMPTY_EXTENSION_RULE_CONTEXT, ...context }),
      )
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((action) => action.id.replace('app.headerActions.', ''));

  it('offers one trashed target Restore and Delete permanently, and nothing else', () => {
    const trashed = document('t1', { isTrashed: true });
    expect(shown({ document: trashed, selection: [trashed], selectionCount: 1 })).toEqual([
      'restore',
      'deletePermanently',
    ]);
    // Published without `selection`, as a host that only knows the focused document would.
    expect(shown({ document: trashed, selectionCount: 1 })).toEqual([
      'restore',
      'deletePermanently',
    ]);
  });

  it('offers several trashed targets the same two, through the selection’s documents', () => {
    const selection = [document('t1', { isTrashed: true }), document('t2', { isTrashed: true })];
    expect(shown({ document: null, selection, selectionCount: 2 })).toEqual([
      'restore',
      'deletePermanently',
    ]);
  });

  it('hides Copy link and Add to Clipboard for trashed targets, as the guide says', () => {
    const trashed = document('t1', { isTrashed: true });
    const ids = shown({ document: trashed, selection: [trashed], selectionCount: 1 });
    expect(ids).not.toContain('copyLink');
    expect(ids).not.toContain('addToClipboard');
  });

  it('keeps Browse’s one live target exactly as before, and never offers it Restore', () => {
    const live = document('f1');
    expect(shown({ document: live, selectionCount: 1 })).toEqual([
      'copyLink',
      'addToCollection',
      'preview',
      'showDetails',
      'download',
      'startProcess',
      'favorite',
      'edit',
      'rename',
      'lock',
      'addToClipboard',
      'move',
      'copy',
      'export',
      'delete',
      'information',
      'manageVersions',
      'permissions',
      'history',
      'share',
      'publish',
      'subscribe',
    ]);
  });

  it('keeps Browse’s several targets exactly as before: no document, no selection documents', () => {
    expect(shown({ document: null, selectionCount: 3 })).toEqual([
      'addToCollection',
      'downloadZip',
      'addToClipboard',
      'move',
      'copy',
      'export',
      'delete',
      'compare',
    ]);
  });

  it('offers one target the user may not remove neither Move nor Delete, as its row menu does', () => {
    const readOnly = document('r1', { contextParameters: { permissions: ['Read', 'ReadWrite'] } });
    const ids = shown({ document: readOnly, selectionCount: 1 });
    expect(ids).not.toContain('move');
    expect(ids).not.toContain('delete');
    // Copy needs no Remove: the original stays where it is.
    expect(ids).toContain('copy');
    // Several targets are not gated: no one document's permissions speak for all of them.
    expect(shown({ document: null, selectionCount: 2 })).toEqual(
      expect.arrayContaining(['move', 'delete']),
    );
  });

  it('does not treat a mixed selection as trashed', () => {
    const selection = [document('t1', { isTrashed: true }), document('f1')];
    const ids = shown({ document: null, selection, selectionCount: 2 });
    expect(ids).not.toContain('restore');
    expect(ids).not.toContain('deletePermanently');
    expect(ids).toContain('move');
  });

  it('shows nothing with no target, trashed or not', () => {
    expect(shown({ document: null, selectionCount: 0 })).toEqual([]);
    const trashed = document('t1', { isTrashed: true });
    expect(shown({ document: null, selection: [trashed], selectionCount: 0 })).toEqual([]);
  });

  it('puts Restore in the target group and Delete permanently with Delete', () => {
    expect(PACKAGED_HEADER_ACTION_GROUPS['app.headerActions.restore']).toBe('target');
    expect(PACKAGED_HEADER_ACTION_GROUPS['app.headerActions.deletePermanently']).toBe('organise');
    const byId = new Map(PACKAGED_HEADER_ACTIONS.map((action) => [action.id, action]));
    expect(byId.get('app.headerActions.restore')?.icon).toBe('restore');
    expect(byId.get('app.headerActions.restore')?.overflow).toBeFalsy();
    expect(byId.get('app.headerActions.deletePermanently')?.icon).toBe('trash_x');
    expect(byId.get('app.headerActions.deletePermanently')?.overflow).toBe(true);
  });
});

describe('app.rules.isTrashedSelection', () => {
  const rule = DOCUMENT_RULE_EVALUATORS['app.rules.isTrashedSelection'];
  const at = (selection: readonly Partial<NuxeoDocument>[]): boolean =>
    rule(
      { ...EMPTY_EXTENSION_RULE_CONTEXT, selection: selection as NuxeoDocument[] },
      [],
      () => false,
    );

  it('is true only when every selected document is trashed', () => {
    expect(at([{ isTrashed: true }, { isTrashed: true }])).toBe(true);
    expect(at([{ isTrashed: true }, { isTrashed: false }])).toBe(false);
    expect(at([{ isTrashed: true }, {}])).toBe(false);
  });

  it('is false for an empty selection, as Browse publishes', () => {
    expect(at([])).toBe(false);
  });
});
