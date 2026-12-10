import { Injector, output, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { nxsActionBarDividers, nxsActionBarView } from './action-bar-view';
import type { NxsToolbarAction } from './document-toolbar.component';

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
