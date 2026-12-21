import {
  EXTENSION_SLOTS,
  PACKAGED_COLLECTION_ACTIONS,
  PACKAGED_COLLECTION_CARD_ACTIONS,
  provideSatoriExtensions,
} from '@nuxeo/satori-platform/extensions';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Router, provideRouter, withDisabledInitialNavigation } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { NxsToastService, provideNxsComponents } from '@nuxeo/satori-platform/components';
import {
  CURRENT_USERNAME,
  CollectionService,
  DocumentDetailService,
  type CollectionSummary,
  type NuxeoAce,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { PageHeaderService } from '@nuxeo/satori-platform/ui';

import { CollectionsGridComponent } from './collections-grid';

const ME = 'alice';

function ace(username: string): NuxeoAce {
  return {
    id: username,
    username,
    externalUser: false,
    permission: 'Read',
    granted: true,
    creator: null,
    begin: null,
    end: null,
    status: 'effective',
  };
}

function summary(
  uid: string,
  title: string,
  members: readonly string[],
  modified: string,
  sharedWith: readonly string[] = [],
): CollectionSummary {
  const doc = {
    uid,
    title,
    type: 'Collection',
    path: `/${uid}`,
    lastModified: modified,
    properties: {},
    contextParameters: { acls: [{ name: 'local', aces: sharedWith.map(ace) }] },
  } as NuxeoDocument;
  return {
    uid,
    title,
    itemCount: members.length,
    memberIds: members,
    modified,
    creator: ME,
    doc,
  };
}

const BRAND = summary(
  'c-brand',
  'Brand assets',
  ['a', 'b', 'c', 'd', 'e'],
  '2026-12-01T10:00:00Z',
  ['bob'],
);
const LEGAL = summary('c-legal', 'Contract review', ['a'], '2026-12-03T10:00:00Z');
const EMPTY = summary('c-empty', 'Zebra ideas', [], '2026-11-20T10:00:00Z');

describe('CollectionsGridComponent', () => {
  let fixture: ComponentFixture<CollectionsGridComponent>;
  let changes: ReturnType<typeof signal<ReadonlyMap<string, number>>>;
  let changedAt: ReturnType<typeof signal<ReadonlyMap<string, number>>>;
  let removed: ReturnType<typeof signal<ReadonlySet<string>>>;
  let collections: {
    changes: unknown;
    changedAt: unknown;
    removed: unknown;
    recordRemoval: ReturnType<typeof vi.fn>;
    getSummaries: ReturnType<typeof vi.fn>;
  };
  let documents: {
    createCollection: ReturnType<typeof vi.fn>;
    trashDocument: ReturnType<typeof vi.fn>;
    fetchThumbnail: ReturnType<typeof vi.fn>;
  };
  let dialogResult: unknown;
  let dialogCalls: { component: unknown; config: { data?: unknown } }[];
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const cards = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('lib-collection-card')];
  const names = (): string[] =>
    cards().map((c) => c.querySelector('.nxs-card__heading')?.textContent?.trim() ?? '');
  const meta = (card: HTMLElement): string =>
    card.querySelector('.nxs-card__subheading')?.textContent?.trim() ?? '';

  /** The page's header actions, drawn the way the app shell draws them. */
  function headerActions(): HTMLElement {
    const template = TestBed.inject(PageHeaderService).actions();
    if (!template) throw new Error('The page put no actions in the header.');
    const view = template.createEmbeddedView({});
    view.detectChanges();
    const host = document.createElement('div');
    view.rootNodes.forEach((node: Node) => host.appendChild(node));
    return host;
  }

  const menuButton = (name: string): HTMLButtonElement =>
    cards()[names().indexOf(name)].querySelector('.nxs-action-menu__trigger') as HTMLButtonElement;
  const menuItemIds = (): (string | undefined)[] =>
    // The menu opened last: an earlier one may not have finished leaving the page.
    [
      ...([...document.querySelectorAll('.mat-mdc-menu-content')]
        .at(-1)
        ?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
    ].map((i) => i.dataset['actionId']?.replace('app.collectionCardMenu.', ''));
  async function openMenu(name: string): Promise<void> {
    menuButton(name).click();
    await settle();
  }
  async function choose(name: string, id: string): Promise<void> {
    await openMenu(name);
    (
      document.querySelector(
        `[role="menuitem"][data-action-id="app.collectionCardMenu.${id}"]`,
      ) as HTMLElement
    ).click();
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function render(list: readonly CollectionSummary[] = [BRAND, LEGAL, EMPTY]): Promise<void> {
    collections.getSummaries.mockReturnValue(of(list));
    fixture = TestBed.createComponent(CollectionsGridComponent);
    await settle();
  }

  beforeEach(async () => {
    changes = signal<ReadonlyMap<string, number>>(new Map());
    changedAt = signal<ReadonlyMap<string, number>>(new Map());
    removed = signal<ReadonlySet<string>>(new Set());
    collections = {
      changes,
      changedAt,
      removed,
      recordRemoval: vi.fn((uid: string) => removed.update((set) => new Set(set).add(uid))),
      getSummaries: vi.fn(),
    };
    documents = {
      createCollection: vi.fn(),
      trashDocument: vi.fn(),
      fetchThumbnail: vi.fn(() => throwError(() => new Error('no thumbnail'))),
    };
    dialogResult = undefined;
    dialogCalls = [];
    toast = { show: vi.fn(), error: vi.fn() };
    navigate = vi.fn().mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), CollectionsGridComponent],
      providers: [
        provideZonelessChangeDetection(),
        // The packaged collection actions, as the app registers them.
        provideSatoriExtensions(() => ({
          slots: {
            [EXTENSION_SLOTS['collection-actions']]: PACKAGED_COLLECTION_ACTIONS,
            [EXTENSION_SLOTS['collection-card-menu']]: PACKAGED_COLLECTION_CARD_ACTIONS,
          },
        })),
        provideRouter([], withDisabledInitialNavigation()),
        provideNxsComponents(),
        { provide: CURRENT_USERNAME, useValue: () => ME },
        { provide: CollectionService, useValue: collections },
        { provide: DocumentDetailService, useValue: documents },
        {
          provide: MatDialog,
          useValue: {
            open: (component: unknown, config: { data?: unknown }) => {
              dialogCalls.push({ component, config });
              return { afterClosed: () => of(dialogResult) };
            },
          },
        },
      ],
    })
      .overrideComponent(CollectionsGridComponent, {
        set: { providers: [{ provide: NxsToastService, useValue: toast }] },
      })
      .compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate as never);
  });

  it('draws a card for each collection, newest change first, with no New collection card', async () => {
    await render();

    expect(names()).toEqual(['Contract review', 'Brand assets', 'Zebra ideas']);
    expect(el().querySelectorAll('.cell').length).toBe(3);
    expect(el().querySelector('.new-card')).toBeNull();
    expect(el().querySelector('.new')).toBeNull();
    expect(headerActions().querySelector('.new')?.textContent?.trim()).toBe('New collection');
    expect(el().querySelector('.footnote')?.textContent).toContain('holds references to files');
  });

  it('draws no card until the collections have been read', async () => {
    collections.getSummaries.mockReturnValue(new Subject());
    fixture = TestBed.createComponent(CollectionsGridComponent);
    await settle();

    expect(cards()).toHaveLength(0);
    expect(el().querySelector('nxs-spinner')).not.toBeNull();
  });

  it('tells each collection’s size, and "Shared" only where someone else has access', async () => {
    await render();

    const byName = (name: string): HTMLElement => cards()[names().indexOf(name)];
    expect(meta(byName('Brand assets'))).toMatch(/^5 items · Shared · Updated /);
    expect(meta(byName('Contract review'))).toMatch(/^1 item · Updated /);
    expect(meta(byName('Zebra ideas'))).toMatch(/^0 items · Updated /);
    expect(meta(byName('Contract review'))).not.toContain('Shared');
  });

  it('puts a collection changed since the page loaded first, and calls it "Just now"', async () => {
    await render();
    changes.set(new Map([['c-empty', 1]]));
    await settle();

    expect(names()[0]).toBe('Zebra ideas');
    expect(meta(cards()[0])).toBe('0 items · Updated Just now');
  });

  it('still calls a collection "Just now" when the list is opened after its change, until the server catches up', async () => {
    // Changed on its own page, then the person went back: a new list, the change older than it.
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', Date.now() - 5_000]]));
    await render();

    expect(names()[0]).toBe('Zebra ideas');
    expect(meta(cards()[0])).toBe('0 items · Updated Just now');
  });

  it('stops calling a collection "Just now" once its change is older than the index lag', async () => {
    // Changed earlier in the session: the server has long since caught up, so its own timestamp
    // decides, and a collection changed elsewhere since ranks above it.
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', Date.now() - 10 * 60_000]]));
    await render();

    expect(names()[0]).not.toBe('Zebra ideas');
    expect(meta(cards()[names().indexOf('Zebra ideas')])).not.toBe('0 items · Updated Just now');
  });

  it('ends "Just now" on a list left open, once the change is older than the limit', async () => {
    const timeouts = vi.spyOn(window, 'setTimeout');
    const start = Date.now();
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', start - 5_000]]));
    await render();
    expect(names()[0]).toBe('Zebra ideas');
    expect(meta(cards()[0])).toBe('0 items · Updated Just now');

    // The timer the grid set for the end of the change, fired with the clock moved past it.
    const expiry = timeouts.mock.calls.find(
      ([, ms]) => typeof ms === 'number' && ms > 10_000 && ms <= 61_000,
    );
    expect(expiry).toBeDefined();
    vi.spyOn(Date, 'now').mockReturnValue(start + 61_000);
    (expiry?.[0] as () => void)();
    await settle();

    expect(names()[0]).not.toBe('Zebra ideas');
    expect(meta(cards()[names().indexOf('Zebra ideas')])).not.toBe('0 items · Updated Just now');
    vi.restoreAllMocks();
  });

  it('reads the summaries again at the end of "Just now", so a caught-up date replaces a stale one', async () => {
    const timeouts = vi.spyOn(window, 'setTimeout');
    const start = Date.now();
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', start - 5_000]]));
    // The first read came from an index that had not yet shown the change: Zebra ideas is still
    // dated November. The second, a minute later, has it.
    await render();
    const expiry = timeouts.mock.calls.find(
      ([, ms]) => typeof ms === 'number' && ms > 10_000 && ms <= 61_000,
    );
    const caughtUp = summary('c-empty', 'Zebra ideas', [], '2026-12-19T10:00:00Z');
    collections.getSummaries.mockReturnValue(of([BRAND, LEGAL, caughtUp]));
    vi.spyOn(Date, 'now').mockReturnValue(start + 61_000);
    (expiry?.[0] as () => void)();
    await settle();

    expect(collections.getSummaries).toHaveBeenCalledTimes(2);
    // Newest by the server's own date, not sent back to November's place.
    expect(names()[0]).toBe('Zebra ideas');
    expect(meta(cards()[0])).toBe('0 items · Updated Dec 19, 2026');
    vi.restoreAllMocks();
  });

  it('keeps the newer summaries when the first read answers after the one that ends "Just now"', async () => {
    const timeouts = vi.spyOn(window, 'setTimeout');
    const start = Date.now();
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', start - 5_000]]));
    // The first read is still on its way when the timer for the end of "Just now" fires.
    const first = new Subject<CollectionSummary[]>();
    collections.getSummaries.mockReturnValue(first);
    fixture = TestBed.createComponent(CollectionsGridComponent);
    await settle();
    const expiry = timeouts.mock.calls.find(
      ([, ms]) => typeof ms === 'number' && ms > 10_000 && ms <= 61_000,
    );
    expect(expiry).toBeDefined();

    const caughtUp = summary('c-empty', 'Zebra ideas', [], '2026-12-19T10:00:00Z');
    collections.getSummaries.mockReturnValue(of([BRAND, LEGAL, caughtUp]));
    vi.spyOn(Date, 'now').mockReturnValue(start + 61_000);
    (expiry?.[0] as () => void)();
    await settle();
    expect(meta(cards()[0])).toBe('0 items · Updated Dec 19, 2026');

    // The slow first read, from the lagging index, answers last and must not win.
    first.next([BRAND, LEGAL, EMPTY]);
    await settle();
    expect(names()[0]).toBe('Zebra ideas');
    expect(meta(cards()[0])).toBe('0 items · Updated Dec 19, 2026');
    vi.restoreAllMocks();
  });

  it('shows the error, with Retry, when the refresh fails while the first read is still on its way', async () => {
    const timeouts = vi.spyOn(window, 'setTimeout');
    const start = Date.now();
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', start - 5_000]]));
    collections.getSummaries.mockReturnValue(new Subject<CollectionSummary[]>());
    fixture = TestBed.createComponent(CollectionsGridComponent);
    await settle();
    const expiry = timeouts.mock.calls.find(
      ([, ms]) => typeof ms === 'number' && ms > 10_000 && ms <= 61_000,
    );
    expect(el().querySelector('nxs-error-state')).toBeNull();

    collections.getSummaries.mockReturnValue(throwError(() => ({ status: 500 })));
    vi.spyOn(Date, 'now').mockReturnValue(start + 61_000);
    (expiry?.[0] as () => void)();
    await settle();

    expect(el().querySelector('nxs-error-state')).not.toBeNull();
    vi.restoreAllMocks();
  });

  it('clears the error when the refresh succeeds after the first read failed', async () => {
    const timeouts = vi.spyOn(window, 'setTimeout');
    const start = Date.now();
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', start - 5_000]]));
    collections.getSummaries.mockReturnValue(throwError(() => ({ status: 500 })));
    fixture = TestBed.createComponent(CollectionsGridComponent);
    await settle();
    expect(el().querySelector('nxs-error-state')).not.toBeNull();
    const expiry = timeouts.mock.calls.find(
      ([, ms]) => typeof ms === 'number' && ms > 10_000 && ms <= 61_000,
    );

    collections.getSummaries.mockReturnValue(of([BRAND, LEGAL, EMPTY]));
    vi.spyOn(Date, 'now').mockReturnValue(start + 61_000);
    (expiry?.[0] as () => void)();
    await settle();

    expect(el().querySelector('nxs-error-state')).toBeNull();
    expect(names().length).toBe(3);
    vi.restoreAllMocks();
  });

  it('refreshes at once when a change ended between the grid being built and its first run', async () => {
    const timeouts = vi.spyOn(window, 'setTimeout');
    const start = Date.now();
    changes.set(new Map([['c-empty', 1]]));
    changedAt.set(new Map([['c-empty', start - 5_000]]));
    collections.getSummaries.mockReturnValue(of([BRAND, LEGAL, EMPTY]));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    fixture = TestBed.createComponent(CollectionsGridComponent);
    // The change's 60 seconds end after the grid was built and before its first effect runs.
    clock.mockReturnValue(start + 61_000);
    await settle();

    const due = timeouts.mock.calls.find(([, ms]) => ms === 50);
    expect(due).toBeDefined();
    (due?.[0] as () => void)();
    await settle();
    expect(collections.getSummaries).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('does not rank a collection first for a change made before this list was read', async () => {
    changes.set(new Map([['c-empty', 1]]));
    await render();

    expect(names()[0]).not.toBe('Zebra ideas');
    expect(meta(cards()[names().indexOf('Zebra ideas')])).not.toBe('0 items · Updated Just now');
  });

  it('orders by name or by number of items when asked', async () => {
    await render();
    const open = async (label: string): Promise<void> => {
      (el().querySelector('mat-select') as HTMLElement).click();
      await settle();
      const option = [...document.querySelectorAll<HTMLElement>('mat-option')].find(
        (o) => o.textContent?.trim() === label,
      );
      option?.click();
      await settle();
    };

    await open('Name A to Z');
    expect(names()).toEqual(['Brand assets', 'Contract review', 'Zebra ideas']);

    await open('Most items');
    expect(names()).toEqual(['Brand assets', 'Contract review', 'Zebra ideas']);

    await open('Recently updated');
    expect(names()).toEqual(['Contract review', 'Brand assets', 'Zebra ideas']);
  });

  it('opens a collection from its card', async () => {
    await render();
    (cards()[0].querySelector('.nxs-card__open') as HTMLButtonElement).click();

    expect(navigate).toHaveBeenCalledWith(['/collections', 'c-legal']);
  });

  it('says it could not load the collections, and tries again on Retry', async () => {
    collections.getSummaries.mockReturnValue(throwError(() => ({ status: 500 })));
    fixture = TestBed.createComponent(CollectionsGridComponent);
    await settle();

    expect(el().querySelector('nxs-error-state')).not.toBeNull();
    expect(el().querySelector('.grid')).toBeNull();

    collections.getSummaries.mockReturnValue(of([BRAND]));
    (el().querySelector('nxs-error-state button') as HTMLButtonElement).click();
    await settle();

    expect(names()).toEqual(['Brand assets']);
  });

  describe('New collection', () => {
    const press = (): void => (headerActions().querySelector('.new') as HTMLButtonElement).click();

    it('offers the existing names, so the dialog can refuse a duplicate', async () => {
      await render();
      press();

      expect((dialogCalls[0].config.data as { existingNames: string[] }).existingNames).toEqual([
        'Brand assets',
        'Contract review',
        'Zebra ideas',
      ]);
    });

    it('creates the collection, says so, and opens it', async () => {
      await render();
      dialogResult = 'Launch plan';
      documents.createCollection.mockReturnValue(of({ uid: 'c-new' }));
      press();

      expect(documents.createCollection).toHaveBeenCalledWith('Launch plan');
      expect(toast.show).toHaveBeenCalledWith('Created “Launch plan”.');
      expect(navigate).toHaveBeenCalledWith(['/collections', 'c-new']);
    });

    it('creates nothing when the dialog is cancelled', async () => {
      await render();
      dialogResult = undefined;
      press();

      expect(documents.createCollection).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('reports a failure, and creates again on Retry', async () => {
      await render();
      dialogResult = 'Launch plan';
      documents.createCollection.mockReturnValueOnce(throwError(() => new Error('down')));
      press();

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();

      documents.createCollection.mockReturnValue(of({ uid: 'c-new' }));
      toast.error.mock.calls[0][1].retry();
      expect(navigate).toHaveBeenCalledWith(['/collections', 'c-new']);
    });
  });

  describe('the card’s 3-dot menu', () => {
    it('names the button for its collection', async () => {
      await render();
      expect(menuButton('Brand assets').getAttribute('aria-label')).toBe(
        'More actions for Brand assets',
      );
    });

    it('gives each entry the design’s icon', async () => {
      await render();
      await openMenu('Brand assets');

      const icons = [...document.querySelectorAll('.mat-mdc-menu-content [role="menuitem"]')].map(
        (item) => item.querySelector('mat-icon')?.getAttribute('data-mat-icon-name'),
      );
      expect(icons).toEqual(['view', 'users', 'restore', 'trash']);
    });

    it('lists Open, Permissions and History, then Delete collection after a divider', async () => {
      await render();
      await openMenu('Brand assets');

      const panel = document.querySelector('.mat-mdc-menu-content') as HTMLElement;
      const order = [...panel.children].map((node) =>
        node.tagName === 'MAT-DIVIDER' ? '—' : (node as HTMLElement).textContent?.trim(),
      );
      expect(order).toEqual(['Open', 'Permissions', 'History', '—', 'Delete collection']);
    });

    it('opens the collection from Open, though the card itself opens it', async () => {
      await render();
      await choose('Contract review', 'open');

      expect(navigate).toHaveBeenCalledWith(['/collections', 'c-legal']);
    });

    it.each(['permissions', 'history'])(
      'opens %s as a screen, with Back returning to this grid',
      async (screen) => {
        await render();
        await choose('Contract review', screen);

        expect(navigate).toHaveBeenCalledWith(['/collections', 'c-legal', screen], {
          queryParams: { from: 'card' },
        });
      },
    );
  });

  describe('a collection deleted elsewhere', () => {
    it('is left out, though the listing still shows it while the search index catches up', async () => {
      removed.set(new Set(['c-legal']));
      await render();

      expect(names()).toEqual(['Brand assets', 'Zebra ideas']);
    });

    it('is noted when this grid deletes one, so it does not come back on the next visit', async () => {
      await render();
      dialogResult = true;
      documents.trashDocument.mockReturnValue(of({}));
      await choose('Brand assets', 'delete');
      await settle();

      expect(collections.recordRemoval).toHaveBeenCalledWith('c-brand');
    });
  });

  describe('deleting a collection', () => {
    it('offers no Delete on a collection the user may not remove, which still opens and has a menu', async () => {
      const readOnly: CollectionSummary = {
        ...LEGAL,
        doc: {
          ...LEGAL.doc,
          contextParameters: { ...LEGAL.doc.contextParameters, permissions: ['Read'] },
        },
      };
      await render([BRAND, readOnly]);

      await openMenu('Contract review');
      expect(menuItemIds()).toEqual(['open', 'permissions', 'history']);
      await openMenu('Brand assets');
      expect(menuItemIds()).toEqual(['open', 'permissions', 'history', 'delete']);
    });

    it('asks first, saying the files are not deleted, and does nothing if it is declined', async () => {
      await render();
      dialogResult = undefined;
      await choose('Brand assets', 'delete');

      const data = dialogCalls[0].config.data as { title: string; message: string };
      expect(data.title).toBe('Delete this collection?');
      expect(data.message).toBe(
        '“Brand assets” will be deleted. Its 5 items stay where they are and are not deleted.',
      );
      expect(documents.trashDocument).not.toHaveBeenCalled();
      expect(names()).toContain('Brand assets');
    });

    it('greys the card as "Deleting…" while it is on its way, then removes it', async () => {
      await render();
      const pending = new Subject<unknown>();
      dialogResult = true;
      documents.trashDocument.mockReturnValue(pending);
      await choose('Brand assets', 'delete');
      await settle();

      const card = cards()[names().indexOf('Brand assets')];
      expect(documents.trashDocument).toHaveBeenCalledWith('c-brand');
      expect(meta(card)).toBe('Deleting…');
      expect(card.classList).toContain('collection-card--deleting');
      expect(card.querySelector('.nxs-action-menu__trigger')).toBeNull();
      expect(card.querySelector('.nxs-card__open')).toBeNull();
      expect(toast.show).toHaveBeenCalledWith('Deleting “Brand assets” in the background…');

      pending.next({});
      pending.complete();
      await settle();

      expect(names()).not.toContain('Brand assets');
      expect(toast.show).toHaveBeenLastCalledWith(
        '“Brand assets” was deleted. Its files were not touched.',
      );
    });

    it('keeps the card and says so when the deletion fails', async () => {
      await render();
      dialogResult = true;
      documents.trashDocument.mockReturnValue(throwError(() => new Error('refused')));
      await choose('Brand assets', 'delete');
      await settle();

      expect(names()).toContain('Brand assets');
      expect(menuButton('Brand assets')).not.toBeNull();
      expect(toast.error).toHaveBeenCalledWith('“Brand assets” could not be deleted.');
    });
  });
});
