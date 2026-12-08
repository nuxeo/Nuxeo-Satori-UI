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
  let collections: { changes: unknown; getSummaries: ReturnType<typeof vi.fn> };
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
    collections = { changes, getSummaries: vi.fn() };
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

  it('draws a card for each collection, newest change first, and a New collection card last', async () => {
    await render();

    expect(names()).toEqual(['Contract review', 'Brand assets', 'Zebra ideas']);
    expect(el().querySelectorAll('.cell').length).toBe(4);
    expect(el().querySelector('.new-card')?.textContent?.trim()).toBe('New collection');
    expect(el().querySelector('.footnote')?.textContent).toContain('holds references to files');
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
    const press = (): void => (el().querySelector('.new') as HTMLButtonElement).click();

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

    it('does the same from the New collection card', async () => {
      await render();
      dialogResult = 'Launch plan';
      documents.createCollection.mockReturnValue(of({ uid: 'c-new' }));
      (el().querySelector('.new-card') as HTMLButtonElement).click();

      expect(documents.createCollection).toHaveBeenCalledWith('Launch plan');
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

  describe('deleting a collection', () => {
    const deleteButton = (name: string): HTMLButtonElement =>
      cards()[names().indexOf(name)].querySelector('.collection-card__delete') as HTMLButtonElement;

    it('names the button for its collection', async () => {
      await render();
      expect(deleteButton('Brand assets').getAttribute('aria-label')).toBe(
        'Delete collection Brand assets',
      );
    });

    it('offers no delete button on a collection the user may not remove, which still opens', async () => {
      const readOnly: CollectionSummary = {
        ...LEGAL,
        doc: {
          ...LEGAL.doc,
          contextParameters: { ...LEGAL.doc.contextParameters, permissions: ['Read'] },
        },
      };
      await render([BRAND, readOnly]);

      const card = cards()[names().indexOf('Contract review')];
      expect(card.querySelector('.collection-card__delete')).toBeNull();
      expect(deleteButton('Brand assets')).not.toBeNull();
    });

    it('asks first, saying the files are not deleted, and does nothing if it is declined', async () => {
      await render();
      dialogResult = undefined;
      deleteButton('Brand assets').click();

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
      deleteButton('Brand assets').click();
      await settle();

      const card = cards()[names().indexOf('Brand assets')];
      expect(documents.trashDocument).toHaveBeenCalledWith('c-brand');
      expect(meta(card)).toBe('Deleting…');
      expect(card.classList).toContain('collection-card--deleting');
      expect(card.querySelector('.collection-card__delete')).toBeNull();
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
      deleteButton('Brand assets').click();
      await settle();

      expect(names()).toContain('Brand assets');
      expect(deleteButton('Brand assets')).not.toBeNull();
      expect(toast.error).toHaveBeenCalledWith('“Brand assets” could not be deleted.');
    });
  });
});
