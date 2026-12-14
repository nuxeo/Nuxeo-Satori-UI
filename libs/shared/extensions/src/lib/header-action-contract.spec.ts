import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';

import { AppExtensionsService } from './app-extensions.service';
import type { ExtensionActionDescriptor } from './extension-actions';
import { readExtensionConfig, resolveExtensionLayers } from './extension-config';
import { EMPTY_EXTENSION_RULE_CONTEXT, type ExtensionRuleContext } from './extension-rules';
import { EXTENSION_SLOTS } from './extension-slots';
import {
  PACKAGED_HEADER_ACTION_GROUPS,
  PACKAGED_HEADER_ACTIONS,
  headerActionGroups,
} from './packaged-actions';

/**
 * NXSAT-880: the action bar's extension contract — a descriptor's `group`, which decides where the
 * dividers fall, and its `pressedRule`, which makes it a toggle — and the manifest's way to set and
 * clear both.
 */

const slot = EXTENSION_SLOTS.headerActions;
const byOrder = (a: ExtensionActionDescriptor, b: ExtensionActionDescriptor) =>
  (a.order ?? 0) - (b.order ?? 0);

/** Each section's groups, the way both headers assign them: the row, then the menu. */
function sectionGroups(actions: readonly ExtensionActionDescriptor[]) {
  const inline = actions.filter((action) => !action.overflow);
  const menu = actions.filter((action) => action.overflow);
  return { inline: headerActionGroups(inline), menu: headerActionGroups(menu) };
}

/** Where a divider falls in a section: after the entry at each index whose group differs next. */
function dividersAfter(ids: readonly string[], groups: readonly (string | undefined)[]): string[] {
  return ids.filter((_, index) => {
    const here = groups[index];
    const next = groups[index + 1];
    return here !== undefined && next !== undefined && here !== next;
  });
}

describe('headerActionGroups with descriptors (NXSAT-880)', () => {
  it('gives every packaged descriptor exactly the group its ID did, the rendered result unchanged', () => {
    const sorted = [...PACKAGED_HEADER_ACTIONS].sort(byOrder);
    for (const section of [
      sorted.filter((action) => !action.overflow),
      sorted.filter((action) => action.overflow),
    ]) {
      const ids = section.map((action) => action.id);
      expect(headerActionGroups(section)).toEqual(headerActionGroups(ids));
      expect(headerActionGroups(section)).toEqual(
        ids.map((id) => PACKAGED_HEADER_ACTION_GROUPS[id]),
      );
    }
    // No packaged descriptor carries either field: the ID map is the packaged default.
    for (const action of PACKAGED_HEADER_ACTIONS) {
      expect(action.group, action.id).toBeUndefined();
      expect(action.pressedRule, action.id).toBeUndefined();
    }
  });

  it('lets a descriptor’s own group win over the packaged group for its ID', () => {
    expect(
      headerActionGroups([
        { id: 'app.headerActions.copy' },
        { id: 'app.headerActions.delete', group: 'manage' },
        { id: 'app.headerActions.information' },
      ]),
    ).toEqual(['organise', 'manage', 'manage']);
  });

  it('puts an entry whose group is null in no group, and the unknown entry after it too', () => {
    expect(
      headerActionGroups([
        { id: 'app.headerActions.move' },
        { id: 'app.headerActions.copy', group: null },
        { id: 'acme.headerActions.archive' },
        { id: 'app.headerActions.delete' },
      ]),
    ).toEqual(['organise', undefined, undefined, 'organise']);
  });

  it('lets an added entry name its own group, and the next added entry join it', () => {
    expect(
      headerActionGroups([
        { id: 'app.headerActions.delete' },
        { id: 'acme.headerActions.archive', group: 'records' },
        { id: 'acme.headerActions.hold' },
        { id: 'app.headerActions.information' },
      ]),
    ).toEqual(['organise', 'records', 'records', 'manage']);
  });
});

describe('a manifest setting and clearing group and pressedRule (NXSAT-880)', () => {
  let manifest: WritableSignal<{ extensionLayers: readonly unknown[] }>;
  let warn: MockInstance<typeof console.warn>;
  let service: AppExtensionsService;

  const live: ExtensionRuleContext = {
    ...EMPTY_EXTENSION_RULE_CONTEXT,
    selectionCount: 1,
    document: {
      'entity-type': 'document',
      uid: 'f1',
      title: 'f1',
      type: 'File',
      path: '/ws/f1',
      facets: ['Versionable', 'Publishable', 'Downloadable'],
      isTrashed: false,
      properties: { 'file:content': { name: 'a.pdf', 'mime-type': 'application/pdf' } },
      contextParameters: {
        permissions: ['Read', 'ReadWrite', 'Write', 'WriteVersion', 'Remove', 'Everything'],
      },
    } as unknown as ExtensionRuleContext['document'],
  };

  beforeEach(() => {
    manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
    service = TestBed.inject(AppExtensionsService);
    service.register(slot, PACKAGED_HEADER_ACTIONS);
    TestBed.tick();
  });

  afterEach(() => warn.mockRestore());

  /** Several targets, as Browse resolves them: a count and no `document`. */
  const several: ExtensionRuleContext = { ...EMPTY_EXTENSION_RULE_CONTEXT, selectionCount: 2 };

  const resolved = (layers: readonly unknown[], context: ExtensionRuleContext = live) => {
    manifest.set({ extensionLayers: layers });
    TestBed.tick();
    return service.resolve<ExtensionActionDescriptor>(slot, context);
  };
  /** The menu's ids, and the ids a divider follows there, short. */
  const menuOf = (actions: readonly ExtensionActionDescriptor[]) => {
    const menu = actions.filter((action) => action.overflow);
    const short = (id: string) => id.replace('app.headerActions.', '');
    const ids = menu.map((action) => action.id);
    return {
      ids: ids.map(short),
      dividersAfter: dividersAfter(ids, headerActionGroups(menu)).map(short),
    };
  };
  const find = (actions: readonly ExtensionActionDescriptor[], id: string) =>
    actions.find((action) => action.id === id);

  it('sets a group from overrides, and clears it with null', () => {
    const set = resolved([{ overrides: { 'app.headerActions.delete': { group: 'manage' } } }]);
    expect(find(set, 'app.headerActions.delete')?.group).toBe('manage');

    const cleared = resolved([{ overrides: { 'app.headerActions.delete': { group: null } } }]);
    expect(find(cleared, 'app.headerActions.delete')).toHaveProperty('group', null);
    // Cleared means in no group — not back to the packaged default.
    const menu = cleared.filter((action) => action.overflow);
    const index = menu.findIndex((action) => action.id === 'app.headerActions.delete');
    expect(headerActionGroups(menu)[index]).toBeUndefined();
  });

  it('sets a pressedRule from overrides, and clears it with null', () => {
    const set = resolved([
      { overrides: { 'app.headerActions.copyLink': { pressedRule: 'core.true' } } },
    ]);
    const copyLink = find(set, 'app.headerActions.copyLink');
    expect(copyLink?.pressedRule).toBe('core.true');
    expect(service.evaluatePressed(copyLink!, live)).toBe(true);

    const cleared = resolved([
      { overrides: { 'app.headerActions.favorite': { pressedRule: null } } },
    ]);
    const favourite = find(cleared, 'app.headerActions.favorite');
    expect(favourite).toHaveProperty('pressedRule', null);
    // Null outranks the host's own state: a plain button even though Browse would say pressed.
    expect(service.evaluatePressed(favourite!, live, true)).toBeUndefined();
  });

  it('sets both from a slots entry, on an added ID and on a packaged one', () => {
    const actions = resolved([
      {
        slots: {
          headerActions: [
            {
              id: 'acme.headerActions.pin',
              label: 'Pin',
              icon: 'pin',
              order: 335,
              overflow: true,
              group: 'records',
              pressedRule: { type: 'app.rules.isFavorite' },
            },
            { id: 'app.headerActions.showDetails', group: 'target' },
          ],
        },
      },
    ]);
    expect(find(actions, 'acme.headerActions.pin')).toMatchObject({
      group: 'records',
      pressedRule: { type: 'app.rules.isFavorite' },
    });
    expect(find(actions, 'app.headerActions.showDetails')?.group).toBe('target');
    const favourite = { ...live, flags: { favorite: true } };
    expect(service.evaluatePressed(find(actions, 'acme.headerActions.pin')!, favourite)).toBe(true);
    expect(service.evaluatePressed(find(actions, 'acme.headerActions.pin')!, live)).toBe(false);
  });

  it('moves the menu’s divider when a manifest moves an entry to the next group', () => {
    const before = sectionGroups(resolved([]));
    const menuIds = (actions: readonly ExtensionActionDescriptor[]) =>
      actions.filter((action) => action.overflow).map((action) => action.id);
    const packaged = resolved([]);
    expect(dividersAfter(menuIds(packaged), before.menu)).toEqual([
      'app.headerActions.download',
      'app.headerActions.lock',
      'app.headerActions.delete',
    ]);

    const moved = resolved([{ overrides: { 'app.headerActions.delete': { group: 'manage' } } }]);
    expect(dividersAfter(menuIds(moved), sectionGroups(moved).menu)).toEqual([
      'app.headerActions.download',
      'app.headerActions.lock',
      'app.headerActions.export',
    ]);
  });

  /**
   * Review of PR 845: §10b's example was true for one target only. A group never moves an entry —
   * order does — so with several targets Compare (organise, 350) still follows Delete (340), and a
   * Delete moved to `manage` by its group alone sits between two organise entries. The example now
   * sets the order too, and these are its results for both, as §10b states them.
   */
  it('gives §10b’s example its documented dividers with one target and with several', () => {
    const packagedOne = menuOf(resolved([]));
    const packagedSeveral = menuOf(resolved([], several));
    expect(packagedOne.dividersAfter).toEqual(['download', 'lock', 'delete']);
    expect(packagedSeveral).toEqual({
      ids: ['downloadZip', 'addToClipboard', 'move', 'copy', 'export', 'delete', 'compare'],
      dividersAfter: ['downloadZip'],
    });

    const example = [
      {
        overrides: {
          'app.headerActions.delete': { group: 'manage', order: 405 },
          'app.headerActions.download': { group: null },
          'app.headerActions.downloadZip': { group: null },
        },
      },
    ];
    const one = menuOf(resolved(example));
    expect(one.ids.slice(one.ids.indexOf('export'), one.ids.indexOf('export') + 3)).toEqual([
      'export',
      'delete',
      'information',
    ]);
    expect(one.dividersAfter).toEqual(['lock', 'export']);
    expect(menuOf(resolved(example, several))).toEqual({
      ids: ['downloadZip', 'addToClipboard', 'move', 'copy', 'export', 'compare', 'delete'],
      dividersAfter: ['compare'],
    });
  });

  it('leaves Delete where it was when only its group changes, so several targets get two dividers', () => {
    const groupOnly = [{ overrides: { 'app.headerActions.delete': { group: 'manage' } } }];
    // One target: Information follows Delete, so the divider simply moves up one.
    expect(menuOf(resolved(groupOnly)).dividersAfter).toEqual(['download', 'lock', 'export']);
    // Several: Compare still follows Delete, so Delete is fenced off on both sides.
    expect(menuOf(resolved(groupOnly, several))).toEqual({
      ids: ['downloadZip', 'addToClipboard', 'move', 'copy', 'export', 'delete', 'compare'],
      dividersAfter: ['downloadZip', 'export', 'delete'],
    });
    // And `"group": null` on Download does nothing to Download zip, which keeps its divider.
    const download = [{ overrides: { 'app.headerActions.download': { group: null } } }];
    expect(menuOf(resolved(download)).dividersAfter).toEqual(['lock', 'delete']);
    expect(menuOf(resolved(download, several)).dividersAfter).toEqual(['downloadZip']);
  });

  /**
   * Review of PR 845, kept as the rule: an entry in no group is neutral, and the bar draws a
   * divider only between two entries that both have a group. So `null` where two groups meet
   * removes their divider — the very effect §10b's `"download": { "group": null }` relies on.
   */
  it('removes the divider where two groups meet when an entry in no group sits between them', () => {
    expect(
      dividersAfter(
        ['copy', 'acme.a', 'acme.b', 'information'],
        headerActionGroups([
          { id: 'app.headerActions.copy' },
          { id: 'acme.a', group: null },
          { id: 'acme.b' },
          { id: 'app.headerActions.information' },
        ]),
      ),
    ).toEqual([]);

    const between = (group: string | null) => [
      {
        slots: {
          headerActions: [
            { id: 'acme.a', label: 'A', order: 345, overflow: true, group },
            { id: 'acme.b', label: 'B', order: 346, overflow: true },
          ],
        },
      },
    ];
    expect(menuOf(resolved(between(null))).dividersAfter).toEqual(['download', 'lock']);
    // Named, the pair keeps one divider: here they join the group before them.
    expect(menuOf(resolved(between('organise'))).dividersAfter).toEqual([
      'download',
      'lock',
      'acme.b',
    ]);
  });

  /**
   * Review of PR 845: §12's merge spreads a later string into an earlier object, so a plain
   * `pressedRule` id over an earlier layer's object rule is neither — it keeps the object's
   * `type` and `parameters`, and the toggle follows the earlier rule. `$replace` is the way.
   */
  it('keeps an earlier object pressedRule under a plain string, and replaces it with $replace', () => {
    const base = {
      $name: 'base',
      overrides: {
        'app.headerActions.share': {
          pressedRule: { type: 'core.not', parameters: ['core.true'] },
        },
      },
    };
    const plain = find(
      resolved([base, { overrides: { 'app.headerActions.share': { pressedRule: 'core.true' } } }]),
      'app.headerActions.share',
    );
    expect(plain?.pressedRule).toEqual({
      ...Object.fromEntries([...'core.true'].map((char, index) => [index, char])),
      type: 'core.not',
      parameters: ['core.true'],
    });
    expect(service.evaluatePressed(plain!, live)).toBe(false);
    // Nothing is reported: each layer's value was well formed when it was read.
    expect(service.refusedOverrides()).toEqual([]);

    const replaced = find(
      resolved([
        base,
        { overrides: { 'app.headerActions.share': { 'pressedRule.$replace': 'core.true' } } },
      ]),
      'app.headerActions.share',
    );
    expect(replaced?.pressedRule).toBe('core.true');
    expect(service.evaluatePressed(replaced!, live)).toBe(true);
  });

  it('removes the row’s divider when Show details joins the target group', () => {
    const rowIds = (actions: readonly ExtensionActionDescriptor[]) =>
      actions.filter((action) => !action.overflow).map((action) => action.id);
    const packaged = resolved([]);
    expect(dividersAfter(rowIds(packaged), sectionGroups(packaged).inline)).toEqual([
      'app.headerActions.preview',
    ]);
    const joined = resolved([
      { overrides: { 'app.headerActions.showDetails': { group: 'target' } } },
    ]);
    expect(dividersAfter(rowIds(joined), sectionGroups(joined).inline)).toEqual([]);
  });

  it('resolves a manifest without the new fields exactly as an empty one, with no refusal', () => {
    const empty = resolved([]);
    const old = resolved([
      {
        $name: 'acme',
        overrides: {
          'app.headerActions.copyLink': { label: 'Copy URL', order: 15 },
          'app.headerActions.export': { visible: false },
        },
        slots: {
          headerActions: [
            {
              id: 'acme.headerActions.archive',
              label: 'Archive',
              icon: 'archive',
              order: 325,
              overflow: true,
              rule: 'app.rules.hasSelection',
            },
          ],
        },
      },
    ]);
    expect(service.refusedOverrides()).toEqual([]);
    expect(service.refusedSlotEntries()).toEqual([]);
    // Every field but the three the manifest changed, entry by entry.
    const strip = (actions: readonly ExtensionActionDescriptor[]) =>
      actions
        .filter(
          (action) =>
            action.id !== 'acme.headerActions.archive' && action.id !== 'app.headerActions.export',
        )
        .map(({ label: _label, labelKey: _labelKey, order: _order, ...rest }) => rest);
    expect(strip(old)).toEqual(
      strip(empty.filter((action) => action.id !== 'app.headerActions.export')),
    );
    for (const action of old) {
      expect(action, action.id).not.toHaveProperty('group');
      expect(action, action.id).not.toHaveProperty('pressedRule');
    }
    // The added entry joins the clipboard group, as before NXSAT-880.
    const menu = old.filter((action) => action.overflow);
    const groups = headerActionGroups(menu);
    expect(groups[menu.findIndex((action) => action.id === 'acme.headerActions.archive')]).toBe(
      'organise',
    );
  });
});

describe('evaluatePressed (NXSAT-880)', () => {
  let warn: MockInstance<typeof console.warn>;
  let service: AppExtensionsService;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: AppConfigService, useValue: { manifest: signal({ extensionLayers: [] }) } },
      ],
    });
    service = TestBed.inject(AppExtensionsService);
    TestBed.tick();
  });

  afterEach(() => warn.mockRestore());

  const ctx = EMPTY_EXTENSION_RULE_CONTEXT;
  const reports = () =>
    warn.mock.calls
      .map(([message]) => String(message))
      .filter((message) => message.includes('[agentic-ui-extensions]'));

  it('keeps the host’s state when the descriptor has no pressedRule, and a plain button with none', () => {
    expect(service.evaluatePressed({ id: 'x' }, ctx, true)).toBe(true);
    expect(service.evaluatePressed({ id: 'x' }, ctx, false)).toBe(false);
    expect(service.evaluatePressed({ id: 'x' }, ctx)).toBeUndefined();
  });

  it('lets the rule decide over the host’s state', () => {
    expect(service.evaluatePressed({ id: 'x', pressedRule: 'core.false' }, ctx, true)).toBe(false);
    expect(service.evaluatePressed({ id: 'x', pressedRule: 'core.true' }, ctx, false)).toBe(true);
    expect(
      service.evaluatePressed(
        { id: 'x', pressedRule: { type: 'core.not', parameters: ['app.rules.isFavorite'] } },
        { ...ctx, flags: { favorite: true } },
      ),
    ).toBe(false);
  });

  it('reads an unknown rule as not pressed, failing closed, and says so once', () => {
    const typo = { id: 'acme.headerActions.pin', pressedRule: 'app.rules.isFavourite' };
    expect(service.evaluatePressed(typo, ctx)).toBe(false);
    expect(service.evaluatePressed(typo, ctx)).toBe(false);
    // A visibility rule with the same typo fails open, as it always has.
    expect(service.evaluateRule(typo.pressedRule, ctx)).toBe(true);
    expect(reports()).toEqual([
      '[agentic-ui-extensions] acme.headerActions.pin.pressedRule: unknown rule' +
        ' "app.rules.isFavourite"; shown not pressed',
    ]);
  });

  it('keeps the host’s state for a pressedRule of the wrong shape, which the read refused', () => {
    // A number is refused where the manifest is read, so evaluation never sees it: the entry reads
    // as though it set no pressedRule, and Favourite stays as Browse has it — on, here. Only `null`
    // makes it a plain button whatever the host says.
    const read = resolveExtensionLayers([
      { overrides: { 'app.headerActions.favorite': { pressedRule: 42 } } },
    ]);
    expect(read.refusedOverrides).toHaveLength(1);
    const favourite = {
      id: 'app.headerActions.favorite',
      ...read.config.overrides?.['app.headerActions.favorite'],
    };
    expect(favourite).not.toHaveProperty('pressedRule');
    expect(service.evaluatePressed(favourite, ctx, true)).toBe(true);
    expect(service.evaluatePressed({ ...favourite, pressedRule: null }, ctx, true)).toBeUndefined();
  });
});

describe('the manifest read refusing bad group and pressedRule values (NXSAT-880)', () => {
  it('drops a bad override key, keeps the rest of the override, and says why', () => {
    const read = resolveExtensionLayers([
      {
        $name: 'acme',
        overrides: {
          'app.headerActions.delete': { group: 3, label: 'Bin' },
          'app.headerActions.copy': { group: '  ' },
          'app.headerActions.copyLink': { pressedRule: 42, order: 15 },
          'app.headerActions.preview': { pressedRule: { parameters: [] } },
          'app.headerActions.share': { pressedRule: '' },
        },
      },
    ]);
    expect(read.config.overrides).toEqual({
      'app.headerActions.delete': { label: 'Bin' },
      'app.headerActions.copy': {},
      'app.headerActions.copyLink': { order: 15 },
      'app.headerActions.preview': {},
      'app.headerActions.share': {},
    });
    const group = 'a non-blank string, or null for no group';
    const rule = 'a rule id or an object with a rule "type", or null for a plain button';
    const tail = 'the rest of the override applies';
    // Copy, Preview and Share had nothing but the bad key, so there is no rest to apply.
    const none = 'nothing else is left in the override, so it changes nothing';
    expect(read.refusedOverrides).toEqual([
      {
        id: 'app.headerActions.delete',
        source: 'acme',
        reason: `"group" must be ${group}, not a number, so "group" is ignored; ${tail}`,
      },
      {
        id: 'app.headerActions.copy',
        source: 'acme',
        reason: `"group" must be ${group}, not a blank string, so "group" is ignored; ${none}`,
      },
      {
        id: 'app.headerActions.copyLink',
        source: 'acme',
        reason: `"pressedRule" must be ${rule}, not a number, so "pressedRule" is ignored; ${tail}`,
      },
      {
        id: 'app.headerActions.preview',
        source: 'acme',
        reason: `"pressedRule" must be ${rule}, not an object, so "pressedRule" is ignored; ${none}`,
      },
      {
        id: 'app.headerActions.share',
        source: 'acme',
        reason: `"pressedRule" must be ${rule}, not a blank string, so "pressedRule" is ignored; ${none}`,
      },
    ]);
  });

  it('drops a bad key from a slots entry, keeping the entry, and names the entry', () => {
    const read = resolveExtensionLayers([
      {
        $name: 'acme',
        slots: {
          headerActions: [
            { id: 'acme.ok', label: 'OK', group: 'records', pressedRule: null },
            { id: 'acme.bad', label: 'Bad', group: ['records'], pressedRule: true },
          ],
        },
      },
    ]);
    expect(read.config.slots?.['headerActions']).toEqual([
      { id: 'acme.ok', label: 'OK', group: 'records', pressedRule: null },
      { id: 'acme.bad', label: 'Bad' },
    ]);
    expect(read.refused).toEqual([
      {
        slot: 'headerActions',
        id: 'acme.bad',
        source: 'acme',
        reason:
          'entry 2 "group" must be a non-blank string, or null for no group, not a list, so' +
          ' "group" is ignored',
      },
      {
        slot: 'headerActions',
        id: 'acme.bad',
        source: 'acme',
        reason:
          'entry 2 "pressedRule" must be a rule id or an object with a rule "type", or null for a' +
          ' plain button, not a boolean, so "pressedRule" is ignored',
      },
    ]);
  });

  it('checks the $replace spelling too, so a later layer cannot replace a valid value with a bad one', () => {
    const read = resolveExtensionLayers([
      {
        $name: 'base',
        overrides: { 'app.headerActions.delete': { group: 'organise' } },
        slots: { headerActions: [{ id: 'acme.pin', label: 'Pin', pressedRule: 'core.true' }] },
      },
      {
        $name: 'acme',
        overrides: { 'app.headerActions.delete': { 'group.$replace': 42 } },
        slots: { headerActions: [{ id: 'acme.pin', 'pressedRule.$replace': true }] },
      },
    ]);
    // The bad replacement is dropped, so the earlier layer's valid value stands.
    expect(read.config.overrides?.['app.headerActions.delete']).toEqual({ group: 'organise' });
    expect(read.config.slots?.['headerActions']).toEqual([
      { id: 'acme.pin', label: 'Pin', pressedRule: 'core.true' },
    ]);
    expect(read.refusedOverrides).toEqual([
      {
        id: 'app.headerActions.delete',
        source: 'acme',
        reason:
          '"group.$replace" must be a non-blank string, or null for no group, not a number, so' +
          ' "group.$replace" is ignored; nothing else is left in the override, so it changes' +
          ' nothing',
      },
    ]);
    expect(read.refused).toContainEqual({
      slot: 'headerActions',
      id: 'acme.pin',
      source: 'acme',
      reason:
        'entry 1 "pressedRule.$replace" must be a rule id or an object with a rule "type", or null' +
        ' for a plain button, not a boolean, so "pressedRule.$replace" is ignored',
    });
  });

  it('lets a valid $replace replace an earlier layer’s object rule with a rule id', () => {
    const read = resolveExtensionLayers([
      {
        overrides: {
          'app.headerActions.share': {
            pressedRule: { type: 'core.not', parameters: ['app.rules.isFavorite'] },
          },
        },
      },
      { overrides: { 'app.headerActions.share': { 'pressedRule.$replace': 'core.true' } } },
    ]);
    expect(read.refusedOverrides).toEqual([]);
    expect(read.config.overrides?.['app.headerActions.share']).toEqual({
      pressedRule: 'core.true',
    });
  });

  it('says the override changes nothing when every key in it was refused', () => {
    const read = resolveExtensionLayers([
      {
        $name: 'acme',
        overrides: {
          'app.headerActions.delete': { group: 3, pressedRule: 4 },
          'app.headerActions.copy': { group: 3, visible: false },
        },
      },
    ]);
    expect(read.config.overrides).toEqual({
      'app.headerActions.delete': {},
      'app.headerActions.copy': { visible: false },
    });
    expect(read.refusedOverrides.map(({ id, reason }) => [id, reason.split('; ')[1]])).toEqual([
      ['app.headerActions.delete', 'nothing else is left in the override, so it changes nothing'],
      ['app.headerActions.delete', 'nothing else is left in the override, so it changes nothing'],
      ['app.headerActions.copy', 'the rest of the override applies'],
    ]);
  });

  it('trims a group, on both spellings, without touching the manifest it was read from', () => {
    const override = { group: '  records ' };
    const replace = { 'group.$replace': 'records\t' };
    const entry = { id: 'acme.hold', label: 'Hold', group: ' records' };
    const raw = {
      overrides: { 'app.headerActions.delete': override, 'app.headerActions.copy': replace },
      slots: { headerActions: [entry] },
    };
    const read = resolveExtensionLayers([raw]);
    expect(read.refusedOverrides).toEqual([]);
    expect(read.refused).toEqual([]);
    expect(read.config.overrides?.['app.headerActions.delete']).toEqual({ group: 'records' });
    expect(read.config.overrides?.['app.headerActions.copy']).toEqual({
      'group.$replace': 'records',
    });
    expect(read.config.slots?.['headerActions']).toEqual([
      { id: 'acme.hold', label: 'Hold', group: 'records' },
    ]);
    // The shared manifest is as it was written.
    expect(override).toEqual({ group: '  records ' });
    expect(replace).toEqual({ 'group.$replace': 'records\t' });
    expect(entry.group).toBe(' records');
  });

  it('accepts every valid value, null included, and refuses nothing', () => {
    const read = resolveExtensionLayers([
      {
        overrides: {
          a: { group: 'g', pressedRule: 'core.true' },
          b: { group: null, pressedRule: null },
          c: { pressedRule: { type: 'core.not', parameters: ['app.rules.isFavorite'] } },
        },
      },
    ]);
    expect(read.refusedOverrides).toEqual([]);
    expect(read.config.overrides?.['b']).toEqual({ group: null, pressedRule: null });
  });

  it('reads a manifest without either field to the very same objects', () => {
    const override = { visible: false };
    const entry = { id: 'acme.x', label: 'X' };
    const config = readExtensionConfig({
      overrides: { 'app.headerActions.export': override },
      slots: { headerActions: [entry] },
    });
    expect(config.overrides?.['app.headerActions.export']).toBe(override);
    expect(config.slots?.['headerActions']?.[0]).toBe(entry);
  });
});
