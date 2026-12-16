import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AppConfigService } from '@nuxeo/satori-platform/app-config';

import { AppExtensionsService } from './app-extensions.service';
import type { ExtensionActionDescriptor } from './extension-actions';
import { resolveExtensionLayers } from './extension-config';
import { EMPTY_EXTENSION_RULE_CONTEXT, type ExtensionRuleContext } from './extension-rules';
import { EXTENSION_SLOTS } from './extension-slots';
import { PACKAGED_HEADER_ACTIONS } from './packaged-actions';

/**
 * NXSAT-906: the header row's pinned entries, and `resolveDetailed`, which keeps an entry whose rule
 * refuses so a host can draw it disabled in the menu instead of losing it.
 */

const slot = EXTENSION_SLOTS.headerActions;
const ID = 'app.headerActions.';
const short = (actions: readonly { id: string }[]) =>
  actions.map((action) => action.id.replace(ID, ''));

/** Two checked files, as Browse resolves them: a count and no focused document. */
const several: ExtensionRuleContext = { ...EMPTY_EXTENSION_RULE_CONTEXT, selectionCount: 2 };

describe('the header row’s pinned entries (NXSAT-906)', () => {
  let manifest: WritableSignal<{ extensionLayers: readonly unknown[] }>;
  let service: AppExtensionsService;

  beforeEach(() => {
    manifest = signal<{ extensionLayers: readonly unknown[] }>({ extensionLayers: [] });
    TestBed.configureTestingModule({
      providers: [{ provide: AppConfigService, useValue: { manifest } }],
    });
    service = TestBed.inject(AppExtensionsService);
    service.register(slot, PACKAGED_HEADER_ACTIONS);
    TestBed.tick();
  });

  const layer = (layers: readonly unknown[]) => {
    manifest.set({ extensionLayers: layers });
    TestBed.tick();
  };

  it('pins exactly Copy link, Add to collection and Preview in the packaged set', () => {
    expect(short(PACKAGED_HEADER_ACTIONS.filter((action) => action.pinned))).toEqual([
      'copyLink',
      'addToCollection',
      'preview',
    ]);
    // Every one sits in the row, not the menu: a pinned entry holds a slot in the row.
    expect(
      PACKAGED_HEADER_ACTIONS.filter((action) => action.pinned).every((a) => !a.overflow),
    ).toBe(true);
  });

  it('keeps an entry whose rule refuses in resolveDetailed, marked as not applying', () => {
    const detailed = service.resolveDetailed<ExtensionActionDescriptor>(slot, several);
    const byId = new Map(detailed.map((entry) => [entry.element.id, entry.applies]));

    // Copy link and the eye are for one target: refused for two, but still there.
    expect(byId.get(`${ID}copyLink`)).toBe(false);
    expect(byId.get(`${ID}preview`)).toBe(false);
    expect(byId.get(`${ID}addToCollection`)).toBe(true);
  });

  it('resolves to exactly the entries resolveDetailed says apply, in the same order', () => {
    for (const context of [several, { ...several, selectionCount: 1 }]) {
      const applying = service
        .resolveDetailed<ExtensionActionDescriptor>(slot, context)
        .filter((entry) => entry.applies)
        .map((entry) => entry.element.id);
      expect(service.resolve<ExtensionActionDescriptor>(slot, context).map((a) => a.id)).toEqual(
        applying,
      );
    }
  });

  it('does not bring back an entry a manifest hides, even a refused one', () => {
    layer([{ overrides: { [`${ID}copyLink`]: { visible: false } } }]);

    const ids = service
      .resolveDetailed<ExtensionActionDescriptor>(slot, several)
      .map((entry) => entry.element.id);
    expect(ids).not.toContain(`${ID}copyLink`);
  });

  it('lets a manifest pin another entry, and unpin a packaged one with false', () => {
    layer([
      {
        overrides: {
          [`${ID}favorite`]: { pinned: true },
          [`${ID}preview`]: { pinned: false },
        },
      },
    ]);
    const detailed = service.resolveDetailed<ExtensionActionDescriptor>(slot, {
      ...several,
      selectionCount: 1,
    });
    const pinned = (id: string) =>
      detailed.find((entry) => entry.element.id === id)?.element.pinned;
    expect(pinned(`${ID}favorite`)).toBe(true);
    expect(pinned(`${ID}preview`)).toBe(false);
  });

  it('refuses a pinned that is not a boolean, costing that key only', () => {
    const read = resolveExtensionLayers([
      {
        $name: 'acme',
        overrides: {
          'app.headerActions.copyLink': { pinned: 'yes', order: 12 },
          'app.headerActions.preview': { pinned: false },
        },
      },
    ]);
    // The bad key costs that key only; the rest of the override stands.
    expect(read.config.overrides?.['app.headerActions.copyLink']).toEqual({ order: 12 });
    expect(read.config.overrides?.['app.headerActions.preview']).toEqual({ pinned: false });
    expect(read.refusedOverrides).toEqual([
      expect.objectContaining({
        id: 'app.headerActions.copyLink',
        reason: expect.stringContaining('"pinned" must be true or false, not a string'),
      }),
    ]);
  });

  it('leaves every other packaged header entry unpinned', () => {
    const others = PACKAGED_HEADER_ACTIONS.filter((action) => !action.pinned);
    expect(others.every((action) => action.pinned === undefined)).toBe(true);
  });
});
