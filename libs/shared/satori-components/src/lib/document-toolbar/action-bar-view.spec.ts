import { Injector, output, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { TranslateService } from '@ngx-translate/core';

import { nxsActionBarDividers, nxsActionBarView } from './action-bar-view';
import type { NxsToolbarAction } from './document-toolbar.component';
import {
  NXS_ACTION_TARGET_LABEL_KEY,
  nxsToolbarActionName,
  nxsToolbarActionTargetLabel,
} from './toolbar-action-text';

const entry = (id: string, extra: Partial<NxsToolbarAction> = {}): NxsToolbarAction => ({
  id,
  label: id,
  ...extra,
});

describe('nxsActionBarDividers', () => {
  const ids = (section: readonly NxsToolbarAction[]) => nxsActionBarDividers(section);

  it('follows the last entry before each change of group, in order', () => {
    expect(
      ids([
        entry('a', { group: 'one' }),
        entry('b', { group: 'one' }),
        entry('c', { group: 'two' }),
        entry('d', { group: 'three' }),
      ]),
    ).toEqual(['b', 'c']);
  });

  it('draws none at the end of a section, nor within one group', () => {
    expect(ids([entry('a', { group: 'one' }), entry('b', { group: 'one' })])).toEqual([]);
    expect(ids([entry('a', { group: 'one' })])).toEqual([]);
    expect(ids([])).toEqual([]);
  });

  it('draws none when no entry has a group', () => {
    expect(ids([entry('a'), entry('b'), entry('c')])).toEqual([]);
  });

  it('draws none next to an entry with no group, even between two groups', () => {
    expect(ids([entry('a', { group: 'one' }), entry('x'), entry('b', { group: 'two' })])).toEqual(
      [],
    );
    expect(ids([entry('x'), entry('a', { group: 'one' }), entry('b', { group: 'two' })])).toEqual([
      'a',
    ]);
  });

  it("keeps the divider when a group's last entry is hidden", () => {
    const full = [
      entry('fav', { group: 'actions' }),
      entry('delete', { group: 'clipboard' }),
      entry('info', { group: 'admin' }),
    ];
    expect(ids(full)).toEqual(['fav', 'delete']);
    expect(ids(full.filter((e) => e.id !== 'delete'))).toEqual(['fav']);
  });

  it('leaves exactly one divider between the neighbours of a hidden group', () => {
    expect(ids([entry('fav', { group: 'actions' }), entry('info', { group: 'admin' })])).toEqual([
      'fav',
    ]);
  });
});

describe('nxsActionBarView dividers', () => {
  function viewOf(actions: readonly NxsToolbarAction[]) {
    const injector = TestBed.inject(Injector);
    return runInInjectionContext(injector, () =>
      nxsActionBarView({
        actions: signal(actions),
        label: signal(''),
        moreLabel: signal(''),
        actionHandler: signal(null),
        selected: output<NxsToolbarAction>(),
      }),
    );
  }

  it('judges the row and the menu apart, so an overflow entry between two inline ones does not touch the row', () => {
    const view = viewOf([
      entry('copy', { group: 'share' }),
      entry('preview', { group: 'share' }),
      entry('download', { group: 'actions', overflow: true }),
      entry('details', { group: 'view' }),
      entry('delete', { group: 'clipboard', overflow: true }),
    ]);
    expect([...view.dividersAfter()]).toEqual(['preview', 'download']);
  });

  it('draws none before More actions, the last inline entry ending its section', () => {
    const view = viewOf([
      entry('preview', { group: 'share' }),
      entry('details', { group: 'view' }),
      entry('delete', { group: 'clipboard', overflow: true }),
    ]);
    expect([...view.dividersAfter()]).toEqual(['preview']);
  });
});

describe('nxsToolbarActionTargetLabel (NXSAT-879)', () => {
  const calls: { key: string; params: Readonly<Record<string, string>> }[] = [];
  const fake = (key: string, params: Readonly<Record<string, string>>): string => {
    calls.push({ key, params });
    return `[${params['label']}|${params['name']}]`;
  };
  beforeEach(() => (calls.length = 0));

  it('words the label and the name through the one translation key', () => {
    expect(nxsToolbarActionTargetLabel('Copy link', 'Product imagery', fake)).toBe(
      '[Copy link|Product imagery]',
    );
    expect(calls).toEqual([
      {
        key: 'satori-components.document-toolbar.target-label',
        params: { label: 'Copy link', name: 'Product imagery' },
      },
    ]);
  });

  it('returns the plain label, untranslated, with no name, a blank one or an invisible one', () => {
    for (const name of [undefined, null, '', '   ', '\u200b']) {
      expect(nxsToolbarActionTargetLabel('Copy link', name, fake)).toBe('Copy link');
    }
    expect(calls).toEqual([]);
  });

  it('passes the name trimmed of what does not show', () => {
    nxsToolbarActionTargetLabel('Preview', '  Q3 report\u200b ', fake);
    expect(calls[0].params['name']).toBe('Q3 report');
  });

  it('reads `Copy link “Product imagery”` from the English catalogue, in curly quotes', () => {
    const translate = TestBed.inject(TranslateService);
    translate.use('en');
    expect(
      nxsToolbarActionTargetLabel('Copy link', 'Product imagery', (key, params) =>
        translate.instant(key, params),
      ),
    ).toBe('Copy link \u201cProduct imagery\u201d');
    expect(translate.instant(NXS_ACTION_TARGET_LABEL_KEY)).not.toBe(NXS_ACTION_TARGET_LABEL_KEY);
  });
});

describe('nxsToolbarActionName', () => {
  it('starts with the named label, then what the tooltip adds', () => {
    const unlock = entry('Unlock', { tooltip: 'Locked by Jane on 3 May' });
    expect(nxsToolbarActionName(unlock)).toBe('Unlock. Locked by Jane on 3 May');
    expect(nxsToolbarActionName(unlock, 'Unlock “Q3”')).toBe(
      'Unlock “Q3”. Locked by Jane on 3 May',
    );
    expect(nxsToolbarActionName(entry('Edit'), 'Edit “Q3”')).toBe('Edit “Q3”');
  });
});

describe('nxsActionBarView target name (NXSAT-879)', () => {
  function viewOf(actions: readonly NxsToolbarAction[], targetName?: string) {
    const injector = TestBed.inject(Injector);
    TestBed.inject(TranslateService).use('en');
    return runInInjectionContext(injector, () =>
      nxsActionBarView({
        actions: signal(actions),
        label: signal(''),
        moreLabel: signal(''),
        actionHandler: signal(null),
        selected: output<NxsToolbarAction>(),
        ...(targetName === undefined ? {} : { targetName: signal(targetName) }),
      }),
    );
  }
  const ACTIONS = [
    entry('copy', { label: 'Copy link' }),
    entry('details', { label: 'Show details', tooltip: 'Opens the panel' }),
    entry('delete', { label: 'Delete', overflow: true }),
  ];

  it('names each inline entry after the target, and keeps the tooltips plain', () => {
    const view = viewOf(ACTIONS, ' Product imagery ');
    expect(view.ownTargetName()).toBe('Product imagery');
    expect(view.nameOf(ACTIONS[0])).toBe('Copy link “Product imagery”');
    expect(view.nameOf(ACTIONS[1])).toBe('Show details “Product imagery”. Opens the panel');
    expect(view.tooltipOf(ACTIONS[0])).toBe('Copy link');
    expect(view.tooltipOf(ACTIONS[1])).toBe('Opens the panel');
  });

  it('does not name a More actions entry after the target', () => {
    expect(viewOf(ACTIONS, 'Product imagery').nameOf(ACTIONS[2])).toBe('Delete');
  });

  it('keeps every name plain with no target, a blank one, or a source that has no targetName', () => {
    for (const view of [viewOf(ACTIONS, ''), viewOf(ACTIONS, '  '), viewOf(ACTIONS)]) {
      expect(view.ownTargetName()).toBe('');
      expect(view.nameOf(ACTIONS[0])).toBe('Copy link');
    }
  });
});
