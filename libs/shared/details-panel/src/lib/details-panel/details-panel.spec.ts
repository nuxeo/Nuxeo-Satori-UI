import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, DestroyRef, forwardRef, input, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgControl } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Observable, Subject, of, throwError } from 'rxjs';

import {
  DocumentLayoutComponent,
  DocumentLayoutFormComponent,
} from '@agentic-ui/shared/document-layouts';
import {
  NxsAttachmentListComponent,
  NxsCommentsComponent,
  NxsToastService,
} from '@nuxeo/satori-platform/components';
import {
  CollectionService,
  DirectoryService,
  DocumentDetailService,
  TagService,
  UserService,
  type L10nDirectoryEntry,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';

import {
  type AttachResult,
  DetailsPanelData,
  type DetailsProcess,
  type DetailsSaveResult,
} from '../details-data.service';
import { AppConfigService } from '@nuxeo/satori-platform/app-config';

import { DetailsSectionState } from '../section-state.service';
import { DetailsPanelWrites } from '../details-writes.service';
import { DetailsPanelComponent } from './details-panel';

/** The type's metadata layout reads layouts and extensions; here it only records what it was given. */
@Component({ selector: 'lib-document-layout', standalone: true, template: '' })
class LayoutStub {
  readonly document = input<NuxeoDocument | null>(null);
  readonly mode = input('');
}

/**
 * The type's edit layout, or a contributed documentEdit form. It answers what the test sets, and is
 * found by the panel under the real component's token.
 */
@Component({
  selector: 'lib-document-layout-form',
  standalone: true,
  template: '',
  providers: [{ provide: DocumentLayoutFormComponent, useExisting: forwardRef(() => FormStub) }],
})
class FormStub {
  readonly document = input<NuxeoDocument | null>(null);
  readonly mode = input('');
  readonly dublinCore = input(true);
  readonly omitFields = input<readonly string[]>([]);
  readonly disabled = input(false);
  readonly headingLevel = input(3);
  readonly usesEntry = signal(false);
  readonly ready = signal(true);
  valid = true;
  changes: Record<string, unknown> = {};
  readonly validate = vi.fn(() => this.valid);
  readonly changedProperties = vi.fn(() => this.changes);
  readonly showServerErrors = vi.fn((errors: Record<string, string>) => Object.values(errors));
}

const WRITE = ['Read', 'Write', 'WriteProperties'];
/** The deployment's bootstrap.json, as much of it as the panel reads. */
const bootstrapConfig = signal<{ comments: { maxLength: number | null } }>({
  comments: { maxLength: null },
});

const file = (overrides: Partial<NuxeoDocument> = {}): NuxeoDocument => ({
  uid: 'file-1',
  title: 'Quarterly report.pdf',
  type: 'File',
  path: '/default-domain/workspaces/finance/Quarterly report.pdf',
  lastModified: '2026-12-01T10:00:00Z',
  facets: ['NXTag', 'Commentable', 'Versionable'],
  properties: { 'files:files': [] },
  contextParameters: { permissions: WRITE } as NuxeoDocument['contextParameters'],
  ...overrides,
});

describe('DetailsPanelComponent', () => {
  let fixture: ComponentFixture<DetailsPanelComponent>;
  let reads: Subject<NuxeoDocument>;
  let getFullDocument: ReturnType<typeof vi.fn>;
  let closes: number;
  let editing: boolean[];
  let data: {
    contentsCount: ReturnType<typeof vi.fn>;
    processes: ReturnType<typeof vi.fn>;
    subjects: ReturnType<typeof vi.fn>;
    natures: ReturnType<typeof vi.fn>;
    coverages: ReturnType<typeof vi.fn>;
    attach: ReturnType<typeof vi.fn>;
    removeAttachments: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let dialogAnswer: true | undefined;
  let dialogOpen: ReturnType<typeof vi.fn>;
  let fetchBlobByXpath: ReturnType<typeof vi.fn>;
  let removeMembers: ReturnType<typeof vi.fn>;
  /** `CollectionService.changes`: a collection changed anywhere in the app, with a growing counter. */
  let collectionChanges: ReturnType<typeof signal<ReadonlyMap<string, number>>>;
  let addToCollection: ReturnType<typeof vi.fn>;
  let toast: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (cls: string): HTMLButtonElement | null =>
    el().querySelector<HTMLButtonElement>(`.lib-details-panel__${cls}`);
  const tabs = (): HTMLButtonElement[] => [
    ...el().querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ];
  const sections = (): string[] =>
    [...el().querySelectorAll('nxs-panel-section')].map(
      (s) => s.getAttribute('data-section') ?? '',
    );
  const sectionButton = (id: string): HTMLButtonElement =>
    el().querySelector(`nxs-panel-section[data-section="${id}"] button`) as HTMLButtonElement;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open(doc: NuxeoDocument | null, full: NuxeoDocument | null = doc): Promise<void> {
    fixture.componentRef.setInput('document', doc);
    await render();
    if (full) reads.next(full);
    await render();
  }

  beforeEach(async () => {
    reads = new Subject<NuxeoDocument>();
    getFullDocument = vi.fn(() => reads.asObservable());
    closes = 0;
    editing = [];
    data = {
      contentsCount: vi.fn(() => of(3)),
      processes: vi.fn(() => of<DetailsProcess[]>([])),
      subjects: vi.fn(() => of<L10nDirectoryEntry[]>([])),
      natures: vi.fn(() => of([{ id: 'application', displayLabel: 'Application' }])),
      coverages: vi.fn(() =>
        of([
          { id: 'africa', properties: { id: 'africa', label_en: 'Africa', parent: '' } },
          { id: 'Benin', properties: { id: 'Benin', label_en: 'Benin', parent: 'africa' } },
        ]),
      ),
      attach: vi.fn((_uid: string, files: File[]) =>
        of<AttachResult>({ attached: files, failed: null }),
      ),
      removeAttachments: vi.fn(() => of({})),
      save: vi.fn(() => of<DetailsSaveResult>({ failedTags: [] })),
    };
    dialogAnswer = true;
    dialogOpen = vi.fn(() => ({ afterClosed: () => of(dialogAnswer) }));
    fetchBlobByXpath = vi.fn(() => of(new Blob(['x'])));
    removeMembers = vi.fn(() => of(undefined));
    collectionChanges = signal<ReadonlyMap<string, number>>(new Map());
    addToCollection = vi.fn(() => of({}));
    toast = { show: vi.fn(), error: vi.fn() };
    bootstrapConfig.set({ comments: { maxLength: null } });
    await TestBed.configureTestingModule({
      imports: [DetailsPanelComponent],
      providers: [
        {
          provide: DocumentDetailService,
          useValue: {
            getFullDocument,
            addToCollection,
            fetchBlobByXpath,
            getAllComments: () => of({ entries: [] }),
            getComments: () => of({ entries: [] }),
          },
        },
        { provide: DetailsPanelData, useValue: data },
        {
          provide: CollectionService,
          useValue: { removeMembers, changes: collectionChanges.asReadonly() },
        },
        { provide: NxsToastService, useValue: toast },
        { provide: AppConfigService, useValue: { bootstrap: bootstrapConfig } },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: TagService, useValue: { suggestTags: () => of([]) } },
        { provide: UserService, useValue: { getUser: () => of({ id: 'x', properties: {} }) } },
        {
          provide: DirectoryService,
          useValue: {
            getEntries: () => of([{ id: 'application', displayLabel: 'Application' }]),
            getAllL10nEntries: () =>
              of([
                { id: 'art', properties: { id: 'art', label_en: 'Art', parent: '' } },
                {
                  id: 'architecture',
                  properties: { id: 'architecture', label_en: 'Architecture', parent: 'art' },
                },
              ]),
          },
        },
      ],
    })
      .overrideComponent(DetailsPanelComponent, {
        remove: { imports: [DocumentLayoutComponent, DocumentLayoutFormComponent] },
        add: { imports: [LayoutStub, FormStub] },
      })
      .compileComponents();
    TestBed.inject(DetailsSectionState);
    fixture = TestBed.createComponent(DetailsPanelComponent);
    fixture.componentRef.setInput('onClose', () => (closes += 1));
    fixture.componentRef.setInput('onEditingChange', (value: boolean) => editing.push(value));
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('shows nothing without a document', async () => {
    await render();
    expect(el().querySelector('nxs-details-panel')).toBeNull();
    expect(getFullDocument).not.toHaveBeenCalled();
  });

  it('names the item with its icon at once, then reads the full document (P2)', async () => {
    fixture.componentRef.setInput('document', file());
    await render();
    expect(el().querySelector('.nxs-details-panel__title')?.textContent?.trim()).toBe(
      'Quarterly report.pdf',
    );
    expect(el().querySelector('.nxs-details-panel__icon nxs-doc-type-icon')).not.toBeNull();
    expect(el().querySelector('.lib-details-panel__loading')?.textContent).toContain(
      'Loading the properties',
    );
    expect(getFullDocument).toHaveBeenCalledWith('file-1', { breadcrumb: true });
    reads.next(file());
    await render();
    expect(el().querySelector('.lib-details-panel__loading')).toBeNull();
  });

  it('offers the Properties and Comments tabs, Properties first (P3)', async () => {
    await open(file());
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(['Properties', 'Comments']);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    tabs()[1].click();
    await render();
    expect(el().querySelector('nxs-comments')).not.toBeNull();
    expect(el().querySelector('nxs-panel-section')).toBeNull();
    expect(button('edit')).toBeNull();
  });

  it('offers Comments only on a document with the Commentable facet, as Web UI does', async () => {
    await open(file());
    tabs()[1].click();
    await render();
    expect(el().querySelector('nxs-comments')).not.toBeNull();

    // The next item has no Commentable facet: no Comments tab, and Properties on screen.
    await open(file({ uid: 'file-2', facets: ['NXTag', 'Versionable'] }));
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(['Properties']);
    expect(el().querySelector('nxs-comments')).toBeNull();
    expect(el().querySelector('nxs-panel-section')).not.toBeNull();
  });

  it('caps a comment at 250 characters, with the count under the box (C3)', async () => {
    await open(file());
    tabs()[1].click();
    await render();
    const comments = fixture.debugElement.query(By.directive(NxsCommentsComponent))
      .componentInstance as NxsCommentsComponent;
    expect(comments.inputMaxLength()).toBe(250);
    expect(el().querySelector('nxs-comments textarea')?.getAttribute('maxlength')).toBe('250');
    expect(el().querySelector('.nxs-comments__count')?.textContent?.trim()).toBe('0 / 250');
  });

  it('takes the deployment’s comment limit from bootstrap.json (Layer 0)', async () => {
    bootstrapConfig.set({ comments: { maxLength: 500 } });
    await open(file());
    tabs()[1].click();
    await render();
    expect(el().querySelector('nxs-comments textarea')?.getAttribute('maxlength')).toBe('500');
    expect(el().querySelector('.nxs-comments__count')?.textContent?.trim()).toBe('0 / 500');
  });

  it('lets the host’s limit win over the deployment’s', async () => {
    bootstrapConfig.set({ comments: { maxLength: 500 } });
    fixture.componentRef.setInput('commentMaxLength', 80);
    await open(file());
    tabs()[1].click();
    await render();
    expect(el().querySelector('nxs-comments textarea')?.getAttribute('maxlength')).toBe('80');
  });

  it('takes another comment limit from the host, or none', async () => {
    fixture.componentRef.setInput('commentMaxLength', 1000);
    await open(file());
    tabs()[1].click();
    await render();
    expect(el().querySelector('nxs-comments textarea')?.getAttribute('maxlength')).toBe('1000');
    fixture.componentRef.setInput('commentMaxLength', null);
    await render();
    expect(el().querySelector('nxs-comments textarea')?.hasAttribute('maxlength')).toBe(false);
  });

  it('shows a file every file section in order, a folder none of them (P4, V2)', async () => {
    await open(file());
    expect(sections()).toEqual([
      'general',
      'tags',
      'categories',
      'collections',
      'attachments',
      'processes',
      'dublinCore',
    ]);
    expect(sectionButton('general').textContent?.trim()).toBe('General info');
    await open(
      file({ uid: 'folder-1', title: 'Finance', type: 'Folder', facets: ['Folderish', 'NXTag'] }),
    );
    expect(sections()).toEqual(['general', 'tags', 'categories']);
  });

  it('opens General info, Collections and Attachments by default and remembers changes', async () => {
    await open(file());
    const opened = (): string[] =>
      sections().filter((id) => sectionButton(id).getAttribute('aria-expanded') === 'true');
    expect(opened()).toEqual(['general', 'collections', 'attachments']);
    sectionButton('general').click();
    sectionButton('tags').click();
    await render();
    expect(opened()).toEqual(['tags', 'collections', 'attachments']);
    await open(file({ uid: 'file-2', title: 'Other.pdf' }));
    expect(opened()).toEqual(['tags', 'collections', 'attachments']);
  });

  it('offers Edit only to someone who may write, and never on a version (V1)', async () => {
    await open(file());
    expect(button('edit')?.textContent?.trim()).toBe('Edit');
    await open(
      file({
        uid: 'ro',
        contextParameters: { permissions: ['Read'] } as NuxeoDocument['contextParameters'],
      }),
    );
    expect(button('edit')).toBeNull();
    await open(file({ uid: 'v1', isVersion: true }));
    expect(button('edit')).toBeNull();
  });

  it('pins Edit with the header, outside the scrolling sections', async () => {
    await open(file());
    expect(
      el().querySelector('.nxs-details-panel__actions .lib-details-panel__edit'),
    ).not.toBeNull();
    expect(el().querySelector('[role="tabpanel"] .lib-details-panel__edit')).toBeNull();
  });

  it('Edit opens every section, disables the tabs, swaps in Cancel and Save, and reports it', async () => {
    await open(file());
    sectionButton('general').click();
    await render();
    button('edit')?.click();
    await render();
    expect(
      sections().every((id) => sectionButton(id).getAttribute('aria-expanded') === 'true'),
    ).toBe(true);
    expect(tabs().every((tab) => tab.disabled)).toBe(true);
    expect(button('edit')).toBeNull();
    expect(button('cancel')?.textContent?.trim()).toBe('Cancel');
    expect(button('save')?.textContent?.trim()).toBe('Save');
    expect(editing).toEqual([true]);
  });

  it('Cancel goes back to view, reports it and puts focus on Edit', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    button('cancel')?.click();
    await render();
    await Promise.resolve();
    expect(button('cancel')).toBeNull();
    expect(tabs().some((tab) => tab.disabled)).toBe(false);
    expect(editing).toEqual([true, false]);
    expect(document.activeElement).toBe(button('edit'));
  });

  it('Save with nothing changed goes back to view without a request', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    button('save')?.click();
    await render();
    expect(button('edit')).not.toBeNull();
    expect(editing).toEqual([true, false]);
    expect(getFullDocument).toHaveBeenCalledTimes(1);
  });

  it('Escape inside the panel cancels an edit and stops there', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    button('save')?.dispatchEvent(escape);
    await render();
    document.body.removeEventListener('keydown', outside);
    expect(button('edit')).not.toBeNull();
    expect(editing).toEqual([true, false]);
    expect(outside).not.toHaveBeenCalled();
    expect(escape.defaultPrevented).toBe(true);
  });

  it('leaves an Escape that ends an IME composition to the input method (review 5039696943)', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    const composing = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    el().querySelector<HTMLElement>('[data-field="description"]')?.dispatchEvent(composing);
    await render();
    expect(editing).toEqual([true]);
    expect(button('save')).not.toBeNull();
    expect(composing.defaultPrevented).toBe(false);
  });

  it('leaves Escape to a field whose suggestion list is open: the list closes, the edit stays', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    const field = el().querySelector('nxs-tag-input input') as HTMLInputElement;
    expect(field.getAttribute('role')).toBe('combobox');
    field.setAttribute('aria-expanded', 'true');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await render();
    expect(button('save')).not.toBeNull();
    expect(editing).toEqual([true]);
    // With the list closed, the same Escape cancels.
    field.setAttribute('aria-expanded', 'false');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await render();
    expect(editing).toEqual([true, false]);
  });

  it('leaves Escape alone when not editing, so the host can use it', async () => {
    await open(file());
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    button('edit')?.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
  });

  it('closing calls the host and drops an edit first', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    (el().querySelector('.nxs-details-panel__close') as HTMLButtonElement).click();
    await render();
    expect(editing).toEqual([true, false]);
    expect(closes).toBe(1);
  });

  it('has no close button when the host has its own toggle', async () => {
    fixture.componentRef.setInput('closable', false);
    await open(file());
    expect(el().querySelector('.nxs-details-panel__close')).toBeNull();
  });

  it('a different item ends an edit and is read in its turn', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    await open(file({ uid: 'file-2', title: 'Other.pdf' }));
    expect(editing).toEqual([true, false]);
    expect(getFullDocument).toHaveBeenLastCalledWith('file-2', { breadcrumb: true });
    expect(button('edit')).not.toBeNull();
  });

  it('the same item passed again is not read again', async () => {
    await open(file());
    fixture.componentRef.setInput('document', { ...file() });
    await render();
    expect(getFullDocument).toHaveBeenCalledTimes(1);
  });

  it('reads the item again when the host passes a copy changed since, and shows it', async () => {
    await open(file({ lastModified: '2026-12-01T10:00:00.000Z' }));
    // An older or equal time is the host's copy of what the panel has: no read.
    fixture.componentRef.setInput('document', file({ lastModified: '2026-12-01T09:00:00.000Z' }));
    await render();
    expect(getFullDocument).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput(
      'document',
      file({ title: 'Edited.pdf', lastModified: '2026-12-02T10:00:00.000Z' }),
    );
    await render();
    expect(getFullDocument).toHaveBeenCalledTimes(2);
    reads.next(file({ title: 'Edited.pdf', lastModified: '2026-12-02T10:00:00.000Z' }));
    await render();
    expect(el().querySelector('.nxs-details-panel__title')?.textContent?.trim()).toBe('Edited.pdf');
  });

  it('does not read a changed copy again while editing, so the draft keeps its base', async () => {
    await open(file({ lastModified: '2026-12-01T10:00:00.000Z' }));
    button('edit')?.click();
    await render();
    fixture.componentRef.setInput('document', file({ lastModified: '2026-12-02T10:00:00.000Z' }));
    await render();
    expect(getFullDocument).toHaveBeenCalledTimes(1);
    expect(button('save')).not.toBeNull();
  });

  it('reads a copy that came in during an edit once the edit is cancelled', async () => {
    await open(file({ lastModified: '2026-12-01T10:00:00.000Z' }));
    button('edit')?.click();
    await render();
    // Someone saved the Note's content meanwhile: the host passes the newer copy. Not read yet.
    fixture.componentRef.setInput(
      'document',
      file({ title: 'Newer.pdf', lastModified: '2026-12-02T10:00:00.000Z' }),
    );
    await render();
    expect(getFullDocument).toHaveBeenCalledTimes(1);
    button('cancel')?.click();
    await render();
    // Load-bearing: Cancel reads it, so the read-only panel is not left showing the older one.
    expect(getFullDocument).toHaveBeenCalledTimes(2);
    reads.next(file({ title: 'Newer.pdf', lastModified: '2026-12-02T10:00:00.000Z' }));
    await render();
    expect(el().querySelector('.nxs-details-panel__title')?.textContent?.trim()).toBe('Newer.pdf');
  });

  it('says so when the item cannot be read, and tries again on request', async () => {
    fixture.componentRef.setInput('document', file());
    await render();
    reads.error(new Error('500'));
    await render();
    expect(el().querySelector('.lib-details-panel__failed')?.textContent).toContain(
      'The properties could not be loaded.',
    );
    expect(button('edit')).toBeNull();
    reads = new Subject<NuxeoDocument>();
    (el().querySelector('.lib-details-panel__failed button') as HTMLButtonElement).click();
    await render();
    reads.next(file());
    await render();
    expect(el().querySelector('.lib-details-panel__failed')).toBeNull();
    expect(sections().length).toBeGreaterThan(0);
  });

  it('ends an edit it is destroyed in, so a host does not stay locked', async () => {
    await open(file());
    button('edit')?.click();
    await render();
    fixture.destroy();
    expect(editing).toEqual([true, false]);
  });

  it('names its region after the item', async () => {
    await open(file());
    expect(el().querySelector('nxs-details-panel')?.getAttribute('aria-label')).toBe(
      'Details of Quarterly report.pdf',
    );
  });

  describe('sections (ST3)', () => {
    const body = (id: string): HTMLElement =>
      el().querySelector(
        `nxs-panel-section[data-section="${id}"] .nxs-panel-section__body`,
      ) as HTMLElement;
    const rows = (id: string): Array<[string, string]> =>
      [...body(id).querySelectorAll(':scope > dl > div')].map((row) => [
        row.querySelector('dt')?.textContent?.trim() ?? '',
        row.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      ]);
    const openSection = async (id: string): Promise<void> => {
      if (sectionButton(id).getAttribute('aria-expanded') !== 'true') sectionButton(id).click();
      await render();
    };

    beforeEach(() =>
      TestBed.inject(DetailsSectionState).openAll([
        'general',
        'tags',
        'categories',
        'collections',
        'processes',
        'image',
        'dublinCore',
      ]),
    );

    it('General info lists a file’s rows, "—" for what it lacks, then the type’s layout (V2a)', async () => {
      await open(
        file({
          properties: {
            'files:files': [],
            'dc:title': 'Quarterly report',
            'dc:creator': 'jsmith',
            'dc:modified': '2026-12-02T09:00:00.000Z',
            'file:content': { name: 'q.pdf', length: 20480 },
          },
        }),
      );
      expect(rows('general')).toEqual([
        ['Title', 'Quarterly report'],
        ['Description', '—'],
        ['Type', 'File'],
        ['Size', '20 KB'],
        ['Modified', 'December 2, 2026'],
        ['Created by', 'jsmith'],
        ['Location', 'default-domain / workspaces / finance'],
        ['Contributors', '—'],
        ['Version', '0.0'],
        ['Created', '—'],
      ]);
      const layout = fixture.debugElement.query((d) => d.componentInstance instanceof LayoutStub)
        .componentInstance as LayoutStub;
      expect(layout.mode()).toBe('metadata');
      expect(layout.document()?.uid).toBe('file-1');
      expect(data.contentsCount).not.toHaveBeenCalled();
    });

    it('a folder shows how many items it holds instead of a size', async () => {
      const folder = file({
        uid: 'folder-1',
        type: 'Folder',
        facets: ['Folderish'],
        properties: {},
      });
      await open(folder);
      expect(data.contentsCount).toHaveBeenCalledWith('folder-1');
      expect(rows('general').find(([label]) => label === 'Contents')).toEqual([
        'Contents',
        '3 items',
      ]);
      expect(rows('general').some(([label]) => label === 'Size')).toBe(false);
    });

    it('a folder holding one item or none says so in words', async () => {
      data.contentsCount.mockReturnValueOnce(of(1));
      await open(file({ uid: 'f1', type: 'Folder', facets: ['Folderish'], properties: {} }));
      expect(rows('general').find(([l]) => l === 'Contents')?.[1]).toBe('1 item');
      data.contentsCount.mockReturnValueOnce(of(0));
      await open(file({ uid: 'f2', type: 'Folder', facets: ['Folderish'], properties: {} }));
      expect(rows('general').find(([l]) => l === 'Contents')?.[1]).toBe('No items');
    });

    it('a count that cannot be read leaves the row with "—", the panel still shows', async () => {
      data.contentsCount.mockReturnValueOnce(throwError(() => new Error('500')));
      await open(file({ uid: 'f3', type: 'Folder', facets: ['Folderish'], properties: {} }));
      expect(rows('general').find(([l]) => l === 'Contents')?.[1]).toBe('—');
    });

    it('Tags shows each tag as a chip, or the prototype’s empty line (V2b)', async () => {
      await open(file({ properties: { 'files:files': [], 'nxtag:tags': ['urgent', 'water'] } }));
      expect(
        [...body('tags').querySelectorAll('.lib-details-panel__tag')].map((t) =>
          t.textContent?.trim(),
        ),
      ).toEqual(['urgent', 'water']);
      await open(file({ uid: 'file-2' }));
      expect(body('tags').textContent?.trim()).toBe('There are currently no tags added');
    });

    it('Categories lists each by its label once the vocabulary is read (V2c)', async () => {
      data.subjects.mockReturnValue(
        of([
          { id: 'art', properties: { id: 'art', label_en: 'Art', parent: '' } },
          {
            id: 'architecture',
            properties: { id: 'architecture', label_en: 'Architecture', parent: 'art' },
          },
        ] as unknown as L10nDirectoryEntry[]),
      );
      await open(file({ properties: { 'files:files': [], 'dc:subjects': ['art/architecture'] } }));
      expect(
        [...body('categories').querySelectorAll('li')].map((li) => li.textContent?.trim()),
      ).toEqual(['Art / Architecture']);
    });

    it('asks for an empty vocabulary once, and shows the stored ids (it used to ask forever)', async () => {
      await open(file({ properties: { 'files:files': [], 'dc:subjects': ['art/architecture'] } }));
      await render();
      expect(data.subjects).toHaveBeenCalledTimes(1);
      expect(body('categories').textContent).toContain('art/architecture');
    });

    it('asks again for the next item after an empty answer, so one failed read is not for the session', async () => {
      const categorised = (uid: string) =>
        file({ uid, properties: { 'files:files': [], 'dc:subjects': ['art/architecture'] } });
      await open(categorised('file-1'));
      expect(data.subjects).toHaveBeenCalledTimes(1);
      data.subjects.mockReturnValueOnce(
        of([
          { id: 'art', properties: { id: 'art', label_en: 'Art', parent: '' } },
          {
            id: 'architecture',
            properties: { id: 'architecture', label_en: 'Architecture', parent: 'art' },
          },
        ]),
      );
      await open(categorised('file-2'));
      expect(data.subjects).toHaveBeenCalledTimes(2);
      expect(body('categories').textContent).toContain('Art / Architecture');
      // Once it has the vocabulary, it does not ask again.
      await open(categorised('file-3'));
      expect(data.subjects).toHaveBeenCalledTimes(2);
    });

    it('does not read the vocabulary for a document without categories', async () => {
      await open(file());
      expect(data.subjects).not.toHaveBeenCalled();
      expect(body('categories').textContent?.trim()).toBe(
        'There are currently no categories added',
      );
    });

    describe('Collections (V2d)', () => {
      const inCollection = () =>
        file({
          contextParameters: {
            permissions: WRITE,
            collections: [
              { uid: 'c1', title: 'Spring campaign', type: 'Collection' },
              { uid: 'fav', title: 'Favorites', type: 'Favorites' },
            ],
          } as NuxeoDocument['contextParameters'],
        });
      const chips = (): string[] =>
        [
          ...body('collections').querySelectorAll(
            '.lib-details-panel__collection-open, .lib-details-panel__collection-name',
          ),
        ].map((b) => b.textContent?.trim() ?? '');

      it('shows the collections, Favorites left out, and opens one through the host', async () => {
        const opened: string[] = [];
        fixture.componentRef.setInput('onCollectionOpen', (uid: string) => opened.push(uid));
        await open(inCollection());
        expect(chips()).toEqual(['Spring campaign']);
        (
          body('collections').querySelector('.lib-details-panel__collection-open') as HTMLElement
        ).click();
        expect(opened).toEqual(['c1']);
      });

      it('takes the document out at once, with Undo that puts it back', async () => {
        await open(inCollection());
        const remove = body('collections').querySelector(
          '.lib-details-panel__collection-remove',
        ) as HTMLButtonElement;
        expect(remove.getAttribute('aria-label')).toBe('Remove from Spring campaign');
        remove.click();
        await render();
        expect(removeMembers).toHaveBeenCalledWith('c1', ['file-1']);
        expect(chips()).toEqual([]);
        expect(body('collections').textContent).toContain('This file is not in any collection');
        const [message, options] = toast.show.mock.calls[0];
        expect(message).toBe('Removed from “Spring campaign”. The file is not deleted.');
        options.action.run();
        await render();
        expect(addToCollection).toHaveBeenCalledWith('file-1', 'c1');
        expect(chips()).toEqual(['Spring campaign']);
      });

      it('says so when an Undo pressed after the panel closed fails (review 5034009528)', async () => {
        await open(inCollection());
        (
          body('collections').querySelector('.lib-details-panel__collection-remove') as HTMLElement
        ).click();
        await render();
        const undo = toast.show.mock.calls[0][1].action.run as () => void;
        fixture.destroy();
        addToCollection.mockReturnValueOnce(throwError(() => new Error('403')));
        undo();
        expect(toast.error).toHaveBeenCalledWith('The change could not be made. Try again.');
      });

      it('says a removal that ends after the panel closed, with Undo (review 5039696831)', async () => {
        const removal = new Subject<void>();
        removeMembers.mockReturnValueOnce(removal);
        await open(inCollection());
        (
          body('collections').querySelector('.lib-details-panel__collection-remove') as HTMLElement
        ).click();
        await render();
        fixture.destroy();
        expect(toast.show).not.toHaveBeenCalled();
        removal.next();
        removal.complete();
        const [message, options] = toast.show.mock.calls[0];
        expect(message).toBe('Removed from “Spring campaign”. The file is not deleted.');
        options.action.run();
        expect(addToCollection).toHaveBeenCalledWith('file-1', 'c1');
      });

      it('a collections refresh from before going away and back does not put the old list back', async () => {
        fixture.componentRef.setInput('onAddToCollection', () => Promise.resolve(true));
        await open(inCollection());
        // Add to collection re-reads the collections; that read is slow.
        const slow = new Subject<NuxeoDocument>();
        getFullDocument.mockReturnValueOnce(slow);
        button('collection-add')?.click();
        await Promise.resolve();
        await render();
        // Browse goes to another item and back; the read of the item brings both collections.
        await open(file({ uid: 'file-2', title: 'Other.pdf' }));
        const both = file({
          contextParameters: {
            permissions: WRITE,
            collections: [
              { uid: 'c1', title: 'Spring campaign', type: 'Collection' },
              { uid: 'c2', title: 'Board pack', type: 'Collection' },
            ],
          } as NuxeoDocument['contextParameters'],
        });
        await open(both);
        expect(chips()).toEqual(['Spring campaign', 'Board pack']);
        // The slow refresh answers with the copy from before.
        slow.next(inCollection());
        slow.complete();
        await render();
        // Load-bearing: the newer list stays.
        expect(chips()).toEqual(['Spring campaign', 'Board pack']);
      });

      it('keeps the chip and says so when the removal fails', async () => {
        removeMembers.mockReturnValueOnce(throwError(() => new Error('403')));
        await open(inCollection());
        (
          body('collections').querySelector('.lib-details-panel__collection-remove') as HTMLElement
        ).click();
        await render();
        expect(chips()).toEqual(['Spring campaign']);
        expect(toast.error).toHaveBeenCalledWith('The change could not be made. Try again.');
      });

      it('draws a collection as text, not a button, where the host opens none (the viewer)', async () => {
        await open(inCollection());
        expect(chips()).toEqual(['Spring campaign']);
        expect(body('collections').querySelector('.lib-details-panel__collection-open')).toBeNull();
        expect(
          body('collections')
            .querySelector('.lib-details-panel__collection-name')
            ?.textContent?.trim(),
        ).toBe('Spring campaign');
        expect(
          body('collections').querySelector('.lib-details-panel__collection-remove'),
        ).not.toBeNull();
      });

      it('after Add to collection, re-reads only the collections: an open edit keeps its draft', async () => {
        fixture.componentRef.setInput('onAddToCollection', () => Promise.resolve(true));
        await open(inCollection());
        button('edit')?.click();
        await render();
        const description = el().querySelector('[data-field="description"]') as HTMLTextAreaElement;
        description.value = 'Typed, not saved';
        description.dispatchEvent(new Event('input'));
        await render();
        const before = getFullDocument.mock.calls.length;
        button('collection-add')?.click();
        await Promise.resolve();
        await render();
        expect(getFullDocument.mock.calls.length).toBe(before + 1);
        reads.next(
          file({
            contextParameters: {
              permissions: WRITE,
              collections: [
                { uid: 'c1', title: 'Spring campaign', type: 'Collection' },
                { uid: 'c2', title: 'Board pack', type: 'Collection' },
              ],
            } as NuxeoDocument['contextParameters'],
          }),
        );
        await render();
        expect(editing).toEqual([true]);
        expect(
          (el().querySelector('[data-field="description"]') as HTMLTextAreaElement).value,
        ).toBe('Typed, not saved');
        expect(body('collections').textContent).toContain('Board pack');
      });

      it('re-reads after a host’s promise that is not the global Promise (zone.js in the app)', async () => {
        // In the app zone.js replaces the global Promise, so a native async function's result is not
        // an instance of it. A plain thenable stands in for that here.
        const answer: PromiseLike<boolean> = {
          then: (done) => Promise.resolve(done?.(true)) as never,
        };
        expect(answer instanceof Promise).toBe(false);
        fixture.componentRef.setInput('onAddToCollection', () => answer);
        await open(inCollection());
        const before = getFullDocument.mock.calls.length;
        button('collection-add')?.click();
        await Promise.resolve();
        await Promise.resolve();
        await render();
        expect(getFullDocument.mock.calls.length).toBe(before + 1);
      });

      it('does not re-read when the host says nothing was added', async () => {
        fixture.componentRef.setInput('onAddToCollection', () => Promise.resolve(false));
        await open(inCollection());
        const before = getFullDocument.mock.calls.length;
        button('collection-add')?.click();
        await Promise.resolve();
        await render();
        expect(getFullDocument.mock.calls.length).toBe(before);
      });

      it('re-reads the collections when one changes elsewhere in the app, keeping an edit', async () => {
        await open(inCollection());
        button('edit')?.click();
        await render();
        const before = getFullDocument.mock.calls.length;
        // Added from the document page's toolbar or Browse's header, not from this panel.
        collectionChanges.set(new Map([['c2', 1]]));
        await render();
        expect(getFullDocument.mock.calls.length).toBe(before + 1);
        reads.next(
          file({
            contextParameters: {
              permissions: WRITE,
              collections: [
                { uid: 'c1', title: 'Spring campaign', type: 'Collection' },
                { uid: 'c2', title: 'Board pack', type: 'Collection' },
              ],
            } as NuxeoDocument['contextParameters'],
          }),
        );
        await render();
        expect(chips()).toEqual(['Spring campaign', 'Board pack']);
        expect(editing).toEqual([true]);
        // Negative: the same change seen again is not read again.
        collectionChanges.set(new Map([['c2', 1]]));
        await render();
        expect(getFullDocument.mock.calls.length).toBe(before + 1);
      });

      it('drops a re-read that set out before a removal, so the removed chip stays gone', async () => {
        fixture.componentRef.setInput('onAddToCollection', () => Promise.resolve(true));
        await open(inCollection());
        // Its own answer: `reads` also feeds the panel's first read, still listening in this test.
        const refresh = new Subject<NuxeoDocument>();
        getFullDocument.mockReturnValueOnce(refresh);
        button('collection-add')?.click();
        await Promise.resolve();
        await render();
        expect(refresh.observed).toBe(true);
        // The re-read is on its way; the user removes Spring campaign before it answers.
        (
          body('collections').querySelector('.lib-details-panel__collection-remove') as HTMLElement
        ).click();
        await render();
        expect(chips()).toEqual([]);
        // The answer was read before the removal reached the server.
        refresh.next(inCollection());
        await render();
        expect(chips()).toEqual([]);
      });

      it('keeps keyboard focus in Collections after a removal', async () => {
        fixture.componentRef.setInput('onAddToCollection', () => Promise.resolve(false));
        await open(
          file({
            contextParameters: {
              permissions: WRITE,
              collections: [
                { uid: 'c1', title: 'Spring campaign', type: 'Collection' },
                { uid: 'c2', title: 'Board pack', type: 'Collection' },
              ],
            } as NuxeoDocument['contextParameters'],
          }),
        );
        const removes = (): HTMLButtonElement[] => [
          ...body('collections').querySelectorAll<HTMLButtonElement>(
            '.lib-details-panel__collection-remove',
          ),
        ];
        removes()[0].focus();
        removes()[0].click();
        await render();
        // The chip that took its place.
        expect(document.activeElement).toBe(removes()[0]);
        expect(removes()[0].getAttribute('aria-label')).toBe('Remove from Board pack');
        removes()[0].click();
        await render();
        // None left: Add to collection.
        expect(document.activeElement).toBe(button('collection-add'));
      });

      it('leaves focus alone when a removal ends after the user moved on', async () => {
        fixture.componentRef.setInput('onAddToCollection', () => Promise.resolve(false));
        const pending = new Subject<void>();
        removeMembers.mockReturnValueOnce(pending);
        await open(inCollection());
        (
          body('collections').querySelector('.lib-details-panel__collection-remove') as HTMLElement
        ).click();
        await render();
        const elsewhere = document.createElement('button');
        document.body.appendChild(elsewhere);
        try {
          elsewhere.focus();
          pending.next();
          pending.complete();
          await render();
          expect(chips()).toEqual([]);
          // Load-bearing: the user's focus stays where they put it.
          expect(document.activeElement).toBe(elsewhere);
        } finally {
          elsewhere.remove();
        }
      });

      it('offers Add to collection only when the host can open its dialog', async () => {
        await open(inCollection());
        expect(button('collection-add')).toBeNull();
        const asked: string[] = [];
        fixture.componentRef.setInput('onAddToCollection', (doc: NuxeoDocument) =>
          asked.push(doc.uid),
        );
        await render();
        button('collection-add')?.click();
        expect(asked).toEqual(['file-1']);
      });
    });

    it('reads Linked processes only once the section is open, and names them (V2f)', async () => {
      TestBed.inject(DetailsSectionState).set('processes', false);
      data.processes.mockReturnValue(
        of<DetailsProcess[]>([
          { id: 'w1', title: 'wf.serialDocumentReview.SerialDocumentReview', status: 'running' },
          { id: 'w2', title: 'Claim review', status: 'done' },
        ]),
      );
      await open(file());
      expect(data.processes).not.toHaveBeenCalled();
      await openSection('processes');
      expect(data.processes).toHaveBeenCalledTimes(1);
      expect(data.processes).toHaveBeenCalledWith('file-1');
      const items = [...body('processes').querySelectorAll('li')].map((li) =>
        li.textContent?.replace(/\s+/g, ' ').trim(),
      );
      expect(items).toEqual(['Serial Document Review, In progress', 'Claim review, Completed']);
      sectionButton('processes').click();
      await render();
      await openSection('processes');
      expect(data.processes).toHaveBeenCalledTimes(1);
    });

    it('says when no process is linked', async () => {
      await open(file());
      expect(body('processes').textContent?.trim()).toBe('No processes are linked to this file');
    });

    it('Image info shows a picture’s size, from what Nuxeo measured without EXIF (V2g)', async () => {
      await open(
        file({
          type: 'Picture',
          facets: ['Picture', 'NXTag'],
          properties: { 'files:files': [], 'picture:info': { width: 1200, height: 1500 } },
        }),
      );
      expect(rows('image')).toEqual([
        ['Image width', '1200'],
        ['Image height', '1500'],
        ['Date and time', '—'],
      ]);
    });

    it('Dublin Core shows the same title as General info, with language and rights (V2h)', async () => {
      await open(
        file({
          properties: {
            'files:files': [],
            'dc:title': 'Q4',
            'dc:language': 'English',
            'dc:rights': '© Acme',
          },
        }),
      );
      expect(rows('dublinCore')).toEqual([
        ['Title', 'Q4'],
        ['Language', 'English'],
        ['Rights', '© Acme'],
        ['Nature', '—'],
        ['Coverage', '—'],
        ['Expires', '—'],
      ]);
      expect(rows('general')[0]).toEqual(['Title', 'Q4']);
      expect(data.natures).not.toHaveBeenCalled();
      expect(data.coverages).not.toHaveBeenCalled();
    });

    // The rows the panel this one replaced showed, which QA found missing (NXSAT-939 F4).
    it('Dublin Core names Nature and Coverage from their vocabularies, and Expires as its day', async () => {
      await open(
        file({
          properties: {
            'files:files': [],
            'dc:nature': 'application',
            'dc:coverage': 'africa/Benin',
            // UTC midnight: the day someone picked, the same day in every zone (NXSAT-727).
            'dc:expired': '2026-12-31T00:00:00.000Z',
          },
        }),
      );
      expect(rows('dublinCore').slice(3)).toEqual([
        ['Nature', 'Application'],
        ['Coverage', 'Africa / Benin'],
        ['Expires', 'December 31, 2026'],
      ]);
      expect(data.natures).toHaveBeenCalledWith('en');
    });

    it('Dublin Core shows the stored ids while its vocabularies cannot be read', async () => {
      data.natures.mockReturnValue(of([]));
      data.coverages.mockReturnValue(of([]));
      await open(
        file({
          properties: {
            'files:files': [],
            'dc:nature': 'application',
            'dc:coverage': 'africa/Benin',
          },
        }),
      );
      expect(rows('dublinCore').slice(3, 5)).toEqual([
        ['Nature', 'application'],
        ['Coverage', 'africa/Benin'],
      ]);
    });

    it('General info ends with the state, the version and the creation date', async () => {
      await open(
        file({
          state: 'project',
          isCheckedOut: true,
          properties: {
            'files:files': [],
            'uid:major_version': 1,
            'uid:minor_version': 0,
            'dc:created': '2026-12-29T12:00:00.000Z',
          },
        }),
      );
      expect(rows('general').slice(-3)).toEqual([
        ['State', 'Project'],
        ['Version', '1.0+'],
        ['Created', 'December 29, 2026'],
      ]);
    });

    it('a state a customer lifecycle adds shows as Nuxeo names it; no version row for a folder', async () => {
      await open(
        file({
          uid: 'folder-1',
          type: 'Folder',
          facets: ['Folderish'],
          state: 'underReview',
          properties: {},
        }),
      );
      const labels = rows('general').map(([label]) => label);
      expect(rows('general').find(([label]) => label === 'State')).toEqual([
        'State',
        'underReview',
      ]);
      expect(labels).not.toContain('Version');
    });
  });

  describe('attachments (ST4)', () => {
    const entry = (name: string, digest: string, length = '2048') => ({
      file: { name, digest, length, 'mime-type': 'text/plain' },
    });
    const withFiles = (files: unknown[], over: Partial<NuxeoDocument> = {}) =>
      file({ properties: { 'files:files': files }, ...over });
    const list = () => fixture.debugElement.query(By.directive(NxsAttachmentListComponent));
    const names = (): string[] =>
      [...el().querySelectorAll('.nxs-attachment-list__name')].map((n) => n.textContent ?? '');
    const zone = () => el().querySelector<HTMLButtonElement>('.nxs-attachment-list__zone');
    const add = async (files: File[]) => {
      list().triggerEventHandler('filesAdded', files);
      await render();
    };

    beforeEach(() => TestBed.inject(DetailsSectionState).set('attachments', true));

    it('lists the files with Download, Remove and the zone for someone who may write (V2e)', async () => {
      await open(withFiles([entry('Signed copy.pdf', 'd1'), entry('Exhibit A.xlsx', 'd2')]));
      expect(names()).toEqual(['Signed copy.pdf', 'Exhibit A.xlsx']);
      expect(el().querySelectorAll('.nxs-attachment-list__remove')).toHaveLength(2);
      expect(zone()).not.toBeNull();
    });

    it('is read-only without write permission, and on a version (Q8)', async () => {
      await open(
        withFiles([entry('a.pdf', 'd1')], {
          contextParameters: { permissions: ['Read'] } as NuxeoDocument['contextParameters'],
        }),
      );
      expect(el().querySelector('.nxs-attachment-list__download')).not.toBeNull();
      expect(el().querySelector('.nxs-attachment-list__remove')).toBeNull();
      expect(zone()).toBeNull();
      await open(withFiles([entry('a.pdf', 'd1')], { uid: 'v1', isVersion: true }));
      expect(zone()).toBeNull();
    });

    it('attaches at once, re-reads, tints the new row and offers Undo (Q1)', async () => {
      const saved: string[] = [];
      fixture.componentRef.setInput('onSaved', (doc: NuxeoDocument) => saved.push(doc.uid));
      await open(withFiles([entry('a.pdf', 'd1')]));
      const photo = new File(['jpeg'], 'photo.jpg');
      await add([photo]);
      expect(data.attach).toHaveBeenCalledWith('file-1', [photo]);
      expect(zone()!.disabled).toBe(true);
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('photo.jpg', 'p1')]));
      await render();
      expect(zone()!.disabled).toBe(false);
      expect(names()).toEqual(['a.pdf', 'photo.jpg']);
      expect(el().querySelectorAll('.nxs-attachment-list__row--fresh')).toHaveLength(1);
      expect(saved).toEqual(['file-1']);
      const [message, options] = toast.show.mock.calls.at(-1)!;
      expect(message).toBe('Attached “photo.jpg”.');
      options.action.run();
      await render();
      expect(data.removeAttachments).toHaveBeenCalledWith('file-1', [
        { name: 'photo.jpg', digest: 'p1' },
      ]);
    });

    it('finishes an upload when the panel is closed part way, and says how it went', async () => {
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      const saved: NuxeoDocument[] = [];
      fixture.componentRef.setInput('onSaved', (doc: NuxeoDocument) => saved.push(doc));
      await open(withFiles([]));
      const files = [new File(['a'], 'one.txt'), new File(['b'], 'two.txt')];
      await add(files);
      fixture.destroy();
      // Load-bearing: the upload is still listened to, so the second file still goes.
      expect(upload.observed).toBe(true);
      upload.next({ attached: files, failed: null });
      upload.complete();
      // And the read after it still runs, so the host's list shows both files.
      const after = withFiles([entry('one.txt', 'o1'), entry('two.txt', 't1')]);
      reads.next(after);
      expect(saved).toEqual([after]);
      const [message, options] = toast.show.mock.calls.at(-1)!;
      expect(message).toBe('2 files attached.');
      // Both files were found again, so they can still be taken off (review 5041259404).
      expect(options?.action).toBeDefined();
    });

    it('runs Undo after an upload still under way, so its read sees that file and keeps it', async () => {
      await open(withFiles([]));
      await add([new File(['a'], 'a.txt')]);
      reads.next(withFiles([entry('a.txt', 'a1')]));
      await render();
      const undo = toast.show.mock.calls.at(-1)![1].action.run as () => void;
      // B starts uploading; A's Undo is pressed before B has gone in.
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      const b = new File(['b'], 'b.txt');
      await add([b]);
      // Cold, as the service's is: nothing is read or written until it is subscribed.
      let undoStarted = false;
      data.removeAttachments.mockImplementationOnce(
        () =>
          new Observable((subscriber) => {
            undoStarted = true;
            subscriber.next({});
            subscriber.complete();
          }),
      );
      undo();
      await render();
      // Load-bearing: Undo's read of `files:files` waits, or it would write back a list without B.
      expect(undoStarted).toBe(false);
      expect(zone()!.disabled).toBe(true);
      upload.next({ attached: [b], failed: null });
      upload.complete();
      reads.next(withFiles([entry('a.txt', 'a1'), entry('b.txt', 'b1')]));
      await render();
      expect(undoStarted).toBe(true);
      expect(data.removeAttachments).toHaveBeenLastCalledWith('file-1', [
        { name: 'a.txt', digest: 'a1' },
      ]);
      // Both ended: the zone takes files again.
      reads.next(withFiles([entry('b.txt', 'b1')]));
      await render();
      expect(zone()!.disabled).toBe(false);
    });

    it('says when a removal that outlived its panel failed', async () => {
      const pending = new Subject<NuxeoDocument | null>();
      data.removeAttachments.mockReturnValueOnce(pending);
      await open(withFiles([entry('a.pdf', 'd1')]));
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      fixture.destroy();
      pending.error(new Error('500'));
      expect(toast.error).toHaveBeenCalledWith('“a.pdf” could not be removed. Try again.');
    });

    it('names the files it will not attach on the zone, and attaches the rest', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      const ok = new File(['x'], 'b.txt');
      await add([new File(['x'], 'a.pdf'), new File([], 'empty.txt'), ok]);
      expect(data.attach).toHaveBeenCalledWith('file-1', [ok]);
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent).toBe(
        '2 files were not attached. a.pdf: Already attached. Rename the file or remove the old one.',
      );
    });

    it('sends nothing when every file is refused', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      await add([new File(['x'], 'a.pdf')]);
      expect(data.attach).not.toHaveBeenCalled();
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent).toBe(
        'a.pdf: Already attached. Rename the file or remove the old one.',
      );
    });

    it('says which file failed when an upload stops part way, and keeps what went in', async () => {
      const [a, b] = [new File(['x'], 'a.txt'), new File(['x'], 'b.txt')];
      data.attach.mockReturnValueOnce(of<AttachResult>({ attached: [a], failed: b }));
      await open(withFiles([]));
      await add([a, b]);
      reads.next(withFiles([entry('a.txt', 'da')]));
      await render();
      expect(names()).toEqual(['a.txt']);
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent).toBe(
        '“b.txt” could not be attached. Try again.',
      );
      expect(toast.show.mock.calls.at(-1)![0]).toBe('Attached “a.txt”.');
    });

    it('says so on the zone when the upload cannot be made at all', async () => {
      data.attach.mockReturnValueOnce(throwError(() => new Error('500')));
      await open(withFiles([]));
      await add([new File(['x'], 'a.txt')]);
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent).toBe(
        'The files could not be attached. Try again.',
      );
      expect(zone()!.disabled).toBe(false);
      expect(toast.show).not.toHaveBeenCalled();
    });

    it('ends the tint on new rows after 2.5 s', async () => {
      await open(withFiles([]));
      vi.useFakeTimers();
      try {
        await add([new File(['x'], 'a.txt')]);
        reads.next(withFiles([entry('a.txt', 'da')]));
        fixture.detectChanges();
        expect(el().querySelectorAll('.nxs-attachment-list__row--fresh')).toHaveLength(1);
        vi.advanceTimersByTime(2500);
        fixture.detectChanges();
        expect(el().querySelectorAll('.nxs-attachment-list__row--fresh')).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('Undo re-reads and reports the save; a failed Undo says what to do instead', async () => {
      const saved: string[] = [];
      fixture.componentRef.setInput('onSaved', (doc: NuxeoDocument) => saved.push(doc.uid));
      await open(withFiles([]));
      await add([new File(['x'], 'a.txt')]);
      reads.next(withFiles([entry('a.txt', 'da')]));
      await render();
      toast.show.mock.calls.at(-1)![1].action.run();
      reads.next(withFiles([]));
      await render();
      expect(names()).toEqual([]);
      expect(saved).toEqual(['file-1', 'file-1']);

      await add([new File(['x'], 'b.txt')]);
      reads.next(withFiles([entry('b.txt', 'db')]));
      await render();
      data.removeAttachments.mockReturnValueOnce(throwError(() => new Error('409')));
      toast.show.mock.calls.at(-1)![1].action.run();
      await render();
      expect(toast.error).toHaveBeenCalledWith(
        'The files could not be taken off again. Remove them from the list.',
      );
      expect(zone()!.disabled).toBe(false);
    });

    it('an attach that went in is not called failed when the read after it fails', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      getFullDocument.mockReturnValueOnce(throwError(() => new Error('timeout')));
      const photo = new File(['jpeg'], 'photo.jpg');
      await add([photo]);
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent?.trim()).toBe('');
      const [message, options] = toast.show.mock.calls.at(-1)!;
      expect(message).toBe('Attached “photo.jpg”.');
      // Undo cannot find what it would take off, so it is not offered.
      expect(options).toBeUndefined();
      // The list is read again quietly; then the same file is refused, not attached twice.
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('photo.jpg', 'p1')]));
      await render();
      expect(names()).toEqual(['a.pdf', 'photo.jpg']);
      await add([new File(['jpeg'], 'photo.jpg')]);
      expect(data.attach).toHaveBeenCalledTimes(1);
    });

    it('offers no Undo when the re-read does not show the file that went in', async () => {
      await open(withFiles([]));
      await add([new File(['x'], 'renamed.txt')]);
      reads.next(withFiles([entry('renamed (1).txt', 'r1')]));
      await render();
      expect(toast.show.mock.calls.at(-1)![1]).toBeUndefined();
    });

    it('a removal that went in is not called failed when the read after it fails', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      getFullDocument.mockReturnValueOnce(throwError(() => new Error('timeout')));
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.show.mock.calls.at(-1)![0]).toBe('Removed “a.pdf” from the attachments.');
    });

    it('tells the host when the quiet read after a failed one brings the document', async () => {
      const saved: string[] = [];
      fixture.componentRef.setInput('onSaved', (doc: NuxeoDocument) => saved.push(doc.uid));
      await open(withFiles([entry('a.pdf', 'd1')]));
      getFullDocument.mockReturnValueOnce(throwError(() => new Error('timeout')));
      await add([new File(['jpeg'], 'photo.jpg')]);
      expect(saved).toEqual([]);
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('photo.jpg', 'p1')]));
      await render();
      expect(saved).toEqual(['file-1']);
    });

    it('a quiet read that ends after a newer write does not put the older copy back', async () => {
      const reported: NuxeoDocument[] = [];
      fixture.componentRef.setInput('onSaved', (d: NuxeoDocument) => reported.push(d));
      await open(withFiles([entry('a.pdf', 'd1')]));
      // The read after the upload fails, and the quiet one after it is slow.
      const slow = new Subject<NuxeoDocument>();
      getFullDocument
        .mockReturnValueOnce(throwError(() => new Error('timeout')))
        .mockReturnValueOnce(slow);
      await add([new File(['jpeg'], 'photo.jpg')]);
      // Meanwhile a newer write, the removal of a.pdf, ends and its read comes back.
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      reads.next(withFiles([entry('photo.jpg', 'p1')]));
      await render();
      expect(names()).toEqual(['photo.jpg']);
      const told = reported.length;
      // The quiet read brings the copy from before the removal.
      slow.next(withFiles([entry('a.pdf', 'd1'), entry('photo.jpg', 'p1')]));
      slow.complete();
      await render();
      expect(names()).toEqual(['photo.jpg']);
      expect(reported.length).toBe(told);
    });

    it('a quiet read that started while an Undo waited does not bring the file back', async () => {
      const reported: NuxeoDocument[] = [];
      fixture.componentRef.setInput('onSaved', (d: NuxeoDocument) => reported.push(d));
      await open(withFiles([]));
      await add([new File(['a'], 'a.txt')]);
      reads.next(withFiles([entry('a.txt', 'a1')]));
      await render();
      const undo = toast.show.mock.calls.at(-1)![1].action.run as () => void;
      // B starts uploading, and A's Undo is queued behind it: it takes its claim now.
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      const b = new File(['b'], 'b.txt');
      await add([b]);
      undo();
      await render();
      // B goes in; the read after it fails, and the quiet one, started after Undo's claim, is slow.
      const slow = new Subject<NuxeoDocument>();
      getFullDocument
        .mockReturnValueOnce(throwError(() => new Error('timeout')))
        .mockReturnValueOnce(slow);
      upload.next({ attached: [b], failed: null });
      upload.complete();
      await render();
      // Undo runs, takes A off, and its read comes back.
      reads.next(withFiles([entry('b.txt', 'b1')]));
      await render();
      expect(names()).toEqual(['b.txt']);
      const told = reported.length;
      // The quiet read's copy is from before the Undo.
      slow.next(withFiles([entry('a.txt', 'a1'), entry('b.txt', 'b1')]));
      slow.complete();
      await render();
      expect(names()).toEqual(['b.txt']);
      expect(reported.length).toBe(told);
    });

    it('does not say it removed a file that was already gone', async () => {
      data.removeAttachments.mockReturnValueOnce(of(null));
      await open(withFiles([entry('a.pdf', 'd1')]));
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      reads.next(withFiles([]));
      await render();
      expect(names()).toEqual([]);
      expect(toast.show).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('downloads nothing while a removal moves the files, then by the new position', async () => {
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2'), entry('c.pdf', 'd3')]));
      const removal = new Subject<object>();
      data.removeAttachments.mockReturnValueOnce(removal);
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      // A's removal is stored; the read after it has not come back, so B is still second here.
      removal.next({});
      removal.complete();
      await render();
      const b = (list().componentInstance as NxsAttachmentListComponent).items()[1];
      expect(b.name).toBe('b.pdf');
      list().triggerEventHandler('download', b);
      // Load-bearing: position 1 is now C, which would be saved under B's name.
      expect(fetchBlobByXpath).not.toHaveBeenCalled();
      reads.next(withFiles([entry('b.pdf', 'd2'), entry('c.pdf', 'd3')]));
      await render();
      const first = (list().componentInstance as NxsAttachmentListComponent).items()[0];
      list().triggerEventHandler('download', first);
      reads.next(withFiles([entry('b.pdf', 'd2'), entry('c.pdf', 'd3')]));
      expect(fetchBlobByXpath).toHaveBeenCalledWith(
        'file-1',
        'files:files/0/file',
        expect.anything(),
      );
    });

    it('says so when a download fails', async () => {
      fetchBlobByXpath.mockReturnValueOnce(throwError(() => new Error('404')));
      await open(withFiles([entry('a.pdf', 'd1')]));
      (el().querySelector('.nxs-attachment-list__download') as HTMLButtonElement).click();
      reads.next(withFiles([entry('a.pdf', 'd1')]));
      expect(toast.error).toHaveBeenCalledWith('“a.pdf” could not be downloaded. Try again.');
    });

    it('downloads by where the file is now when the read after a removal failed (review 5034009308)', async () => {
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2'), entry('c.pdf', 'd3')]));
      // A's removal is stored, but the read after it fails: the old list stays on screen.
      getFullDocument.mockReturnValueOnce(throwError(() => new Error('timeout')));
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      const b = (list().componentInstance as NxsAttachmentListComponent).items()[1];
      expect(b.name).toBe('b.pdf');
      list().triggerEventHandler('download', b);
      reads.next(withFiles([entry('b.pdf', 'd2'), entry('c.pdf', 'd3')]));
      // Load-bearing: B is first now; position 1 is C, which would be saved under B's name.
      expect(fetchBlobByXpath).toHaveBeenCalledTimes(1);
      expect(fetchBlobByXpath).toHaveBeenCalledWith('file-1', 'files:files/0/file', {
        clientReason: 'download',
      });
    });

    it('downloads nothing, and says so, when the file has gone meanwhile', async () => {
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
      (el().querySelectorAll('.nxs-attachment-list__download')[1] as HTMLButtonElement).click();
      reads.next(withFiles([entry('a.pdf', 'd1')]));
      expect(fetchBlobByXpath).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith('“b.pdf” could not be downloaded. Try again.');
    });

    it('waits for a write this panel did not start, then reads the position (review 5034009232)', async () => {
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
      // A write to the same document from a panel that has since closed, still under way.
      const elsewhere = new Subject<void>();
      TestBed.inject(DetailsPanelWrites).run('file-1', elsewhere, TestBed.inject(DestroyRef));
      const calls = getFullDocument.mock.calls.length;
      (el().querySelectorAll('.nxs-attachment-list__download')[1] as HTMLButtonElement).click();
      // Load-bearing: nothing is read or fetched while that write may still move the files.
      expect(getFullDocument.mock.calls.length).toBe(calls);
      expect(fetchBlobByXpath).not.toHaveBeenCalled();
      elsewhere.complete();
      expect(getFullDocument.mock.calls.length).toBe(calls + 1);
      reads.next(withFiles([entry('b.pdf', 'd2')]));
      expect(fetchBlobByXpath).toHaveBeenCalledWith('file-1', 'files:files/0/file', {
        clientReason: 'download',
      });
    });

    it('still saves a download, or says it failed, when the panel closes first (review 5039088258)', async () => {
      const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      try {
        await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
        const elsewhere = new Subject<void>();
        TestBed.inject(DetailsPanelWrites).run('file-1', elsewhere, TestBed.inject(DestroyRef));
        const downloads = el().querySelectorAll<HTMLButtonElement>(
          '.nxs-attachment-list__download',
        );
        downloads[1].click();
        fetchBlobByXpath
          .mockReturnValueOnce(of(new Blob(['b'])))
          .mockReturnValueOnce(throwError(() => new Error('404')));
        downloads[0].click();
        fixture.destroy();
        elsewhere.complete();
        reads.next(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
        reads.next(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
        // Load-bearing: B is saved, under its name, and A's failure is said, after the close.
        expect(click).toHaveBeenCalledTimes(1);
        expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('b.pdf');
        expect(toast.error).toHaveBeenCalledWith('“a.pdf” could not be downloaded. Try again.');
      } finally {
        [create, click].forEach((spy) => spy.mockRestore());
      }
    });

    it('a write to one item ending does not drop the next item’s first read (review 5039088304)', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      const photo = new File(['jpeg'], 'photo.jpg');
      await add([photo]);
      // Browse moves on to B while A's upload is under way; B's read is slow.
      const readOfB = new Subject<NuxeoDocument>();
      getFullDocument.mockReturnValueOnce(readOfB);
      fixture.componentRef.setInput('document', file({ uid: 'file-2', title: 'Other.pdf' }));
      await render();
      // A's upload ends, and the read after it comes back.
      upload.next({ attached: [photo], failed: null });
      upload.complete();
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('photo.jpg', 'p1')]));
      await render();
      readOfB.next(file({ uid: 'file-2', title: 'Other.pdf' }));
      await render();
      // Load-bearing: B's properties are shown, not "Loading the properties" for good. (The title
      // alone would not tell: it is the host's copy until the read comes.)
      expect(el().querySelector('.lib-details-panel__loading')).toBeNull();
    });

    it('a read of a newer copy that ends after a removal does not bring the file back (review 5034009372)', async () => {
      await open(withFiles([entry('a.pdf', 'd1')], { lastModified: '2026-12-01T10:00:00.000Z' }));
      // The host passes a newer copy; its read is slow.
      const slow = new Subject<NuxeoDocument>();
      getFullDocument.mockReturnValueOnce(slow);
      fixture.componentRef.setInput(
        'document',
        withFiles([entry('a.pdf', 'd1')], { lastModified: '2026-12-02T10:00:00.000Z' }),
      );
      await render();
      // Meanwhile a.pdf is removed, and the read after the removal comes back first.
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      reads.next(withFiles([], { lastModified: '2026-12-02T10:05:00.000Z' }));
      await render();
      expect(names()).toEqual([]);
      // The slow read's copy is from before the removal.
      slow.next(withFiles([entry('a.pdf', 'd1')], { lastModified: '2026-12-02T10:00:00.000Z' }));
      slow.complete();
      await render();
      expect(names()).toEqual([]);
    });

    it('says an upload that ends after Browse moved on in a toast, not on the next item (review 5039696899)', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      const one = new File(['1'], 'one.txt');
      const two = new File(['2'], 'two.txt');
      await add([one, two]);
      // B's read answers on its own, so A's read below reaches only A's write.
      const b = withFiles([entry('b.pdf', 'd2')], { uid: 'file-2', title: 'Other.pdf' });
      getFullDocument.mockReturnValueOnce(of(b));
      fixture.componentRef.setInput('document', b);
      await render();
      // A's upload: one file goes in, the second does not.
      upload.next({ attached: [one], failed: two });
      upload.complete();
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('one.txt', 'o1')]));
      await render();
      // Load-bearing: B's zone says nothing about A's files, and B's rows are not tinted.
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent?.trim() ?? '').toBe('');
      expect(names()).toEqual(['b.pdf']);
      expect(el().querySelector('.nxs-attachment-list__row--fresh')).toBeNull();
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('two.txt'));
      // The file that went in is said with its Undo, as on screen (review 5041259404).
      const [message, options] = toast.show.mock.calls.at(-1)!;
      expect(message).toBe('Attached “one.txt”.');
      expect(options?.action).toBeDefined();
    });

    it('keeps Undo for an upload that ends after the panel closed (review 5041259404)', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      const photo = new File(['jpeg'], 'photo.jpg');
      await add([photo]);
      fixture.destroy();
      upload.next({ attached: [photo], failed: null });
      upload.complete();
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('photo.jpg', 'p1')]));
      const [message, options] = toast.show.mock.calls.at(-1)!;
      expect(message).toBe('Attached “photo.jpg”.');
      // Load-bearing: Undo is offered, and takes off the file that went in.
      data.removeAttachments.mockReturnValueOnce(of({}));
      options.action.run();
      expect(data.removeAttachments).toHaveBeenCalledWith('file-1', [
        { name: 'photo.jpg', digest: 'p1' },
      ]);
    });

    it('says a failed upload for an item no longer on screen in a toast', async () => {
      await open(withFiles([entry('a.pdf', 'd1')]));
      const upload = new Subject<AttachResult>();
      data.attach.mockReturnValueOnce(upload);
      await add([new File(['1'], 'one.txt')]);
      await open(withFiles([], { uid: 'file-2', title: 'Other.pdf' }));
      upload.error(new Error('500'));
      await render();
      expect(el().querySelector('.nxs-attachment-list__error')?.textContent?.trim() ?? '').toBe('');
      expect(toast.error).toHaveBeenCalledWith('The files could not be attached. Try again.');
    });

    it('does not carry an attachment error over to the next item (review 5034009592)', async () => {
      data.attach.mockReturnValueOnce(throwError(() => new Error('413')));
      await open(withFiles([entry('a.pdf', 'd1')]));
      await add([new File(['x'], 'big.bin')]);
      const error = () =>
        el().querySelector('.nxs-attachment-list__error')?.textContent?.trim() ?? '';
      expect(error()).not.toBe('');
      await open(withFiles([], { uid: 'file-2', title: 'Other.pdf' }));
      expect(error()).toBe('');
    });

    it('asks before removing, and does nothing when the answer is no', async () => {
      dialogAnswer = undefined;
      await open(withFiles([entry('a.pdf', 'd1')]));
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      expect(dialogOpen.mock.calls[0][1].data).toMatchObject({
        message: 'Remove “a.pdf”? This cannot be undone.',
        confirmLabel: 'Remove',
        destructive: true,
      });
      expect(data.removeAttachments).not.toHaveBeenCalled();
    });

    it('removes on yes by name and digest, with no Undo, and keeps focus in the list', async () => {
      document.body.appendChild(el());
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
      (el().querySelectorAll('.nxs-attachment-list__remove')[0] as HTMLButtonElement).click();
      await render();
      expect(data.removeAttachments).toHaveBeenCalledWith('file-1', [
        { name: 'a.pdf', digest: 'd1' },
      ]);
      reads.next(withFiles([entry('b.pdf', 'd2')]));
      await render();
      expect(names()).toEqual(['b.pdf']);
      const [message, options] = toast.show.mock.calls.at(-1)!;
      expect(message).toBe('Removed “a.pdf” from the attachments.');
      expect(options).toBeUndefined();
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove b.pdf');
      el().remove();
    });

    it('leaves focus alone when a removal ends after the user moved on', async () => {
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
      (el().querySelectorAll('.nxs-attachment-list__remove')[0] as HTMLButtonElement).click();
      await render();
      const elsewhere = document.createElement('button');
      document.body.appendChild(elsewhere);
      try {
        // The read after the removal is still on its way; the user goes to another control.
        elsewhere.focus();
        reads.next(withFiles([entry('b.pdf', 'd2')]));
        await render();
        expect(names()).toEqual(['b.pdf']);
        // Load-bearing: their focus stays where they put it.
        expect(document.activeElement).toBe(elsewhere);
      } finally {
        elsewhere.remove();
      }
    });

    it('says so when a removal fails, and the file stays', async () => {
      data.removeAttachments.mockReturnValueOnce(throwError(() => new Error('403')));
      await open(withFiles([entry('a.pdf', 'd1')]));
      (el().querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
      await render();
      expect(toast.error).toHaveBeenCalledWith('“a.pdf” could not be removed. Try again.');
      expect(names()).toEqual(['a.pdf']);
    });

    it('downloads through the authenticated API and revokes the object URL', async () => {
      const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
      const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      await open(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
      vi.useFakeTimers();
      (el().querySelectorAll('.nxs-attachment-list__download')[1] as HTMLButtonElement).click();
      reads.next(withFiles([entry('a.pdf', 'd1'), entry('b.pdf', 'd2')]));
      expect(fetchBlobByXpath).toHaveBeenCalledWith('file-1', 'files:files/1/file', {
        clientReason: 'download',
      });
      expect(click).toHaveBeenCalledTimes(1);
      expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('b.pdf');
      // Not in the click's task: Safari and Firefox may start the save after it.
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(39_999);
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(revoke).toHaveBeenCalledWith('blob:x');
      vi.useRealTimers();
      [create, revoke, click].forEach((spy) => spy.mockRestore());
    });
  });

  describe('edit and save (ST5)', () => {
    const body = (id: string): HTMLElement =>
      el().querySelector(
        `nxs-panel-section[data-section="${id}"] .nxs-panel-section__body`,
      ) as HTMLElement;
    const rows = (id: string): Array<[string, string]> =>
      [...body(id).querySelectorAll(':scope > dl > div')].map((row) => [
        row.querySelector('dt')?.textContent?.trim() ?? '',
        row.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      ]);
    const doc = (properties: Record<string, unknown> = {}, over: Partial<NuxeoDocument> = {}) =>
      file({
        properties: {
          'files:files': [],
          'dc:title': 'Quarterly report.pdf',
          'dc:description': 'Q4 numbers',
          'dc:language': 'en',
          'dc:rights': '',
          'nxtag:tags': [{ label: 'finance', username: 'jo' }],
          ...properties,
        },
        ...over,
      });
    const field = (name: string): HTMLInputElement =>
      el().querySelector(`[data-field="${name}"]`) as HTMLInputElement;
    const type = async (name: string, value: string) => {
      const input = field(name);
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      await render();
    };
    const stub = (): FormStub =>
      fixture.debugElement.query(By.directive(FormStub)).componentInstance;
    const edit = async (d: NuxeoDocument = doc()) => {
      await open(d);
      button('edit')?.click();
      await render();
    };
    const save = async () => {
      button('save')?.click();
      await render();
    };
    const saved = (): string =>
      el().querySelector('.lib-details-panel__saved')?.textContent?.trim() ?? '';

    it('turns Title, Description, Language and Rights into fields, the rest stays rows (E1, E2)', async () => {
      await edit();
      expect(field('title').value).toBe('Quarterly report.pdf');
      expect(field('description').value).toBe('Q4 numbers');
      expect(field('language').value).toBe('en');
      expect(rows('general').map(([label]) => label)).toEqual([
        'Type',
        'Size',
        'Modified',
        'Created by',
        'Location',
        'Contributors',
        'Version',
        'Created',
      ]);
      expect(document.activeElement).toBe(field('title'));
      expect(stub().mode()).toBe('edit');
      expect(stub().dublinCore()).toBe(false);
      expect(stub().omitFields()).toContain('dc:title');
    });

    // Dublin Core's other fields, edited where they are shown (NXSAT-939 F4).
    describe('Nature, Coverage and Expires', () => {
      const control = (name: string) =>
        fixture.debugElement.query(By.css(`[data-field="${name}"]`)).injector.get(NgControl)
          .control;
      const stored = () =>
        doc({
          'dc:nature': 'application',
          'dc:coverage': 'africa/Benin',
          'dc:expired': '2027-01-31T15:45:00.000Z',
        });

      it('opens on the stored values and sends nothing when they are left alone', async () => {
        await edit(stored());
        expect(control('nature')?.value).toBe('application');
        expect(control('coverage')?.value).toBe('africa/Benin');
        const day = control('expires')?.value as Date;
        expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2027, 0, 31]);
        await type('rights', 'CC BY');
        await save();
        // The stored time of day is kept: only Rights changed.
        expect(data.save).toHaveBeenCalledWith('file-1', { 'dc:rights': 'CC BY' }, [], []);
      });

      it('sends a changed Nature, a cleared Coverage and a new Expires day', async () => {
        await edit(stored());
        control('nature')?.setValue('article');
        control('coverage')?.setValue(null);
        control('expires')?.setValue(new Date(2027, 2, 1));
        await render();
        await save();
        expect(data.save).toHaveBeenCalledWith(
          'file-1',
          {
            'dc:nature': 'article',
            'dc:coverage': null,
            'dc:expired': '2027-03-01T00:00:00.000Z',
          },
          [],
          [],
        );
      });

      it('leaves them out of the type’s layout form, which would otherwise edit them twice', async () => {
        await edit(stored());
        expect(stub().omitFields()).toEqual(
          expect.arrayContaining(['dc:nature', 'dc:coverage', 'dc:expired']),
        );
      });
    });

    it('both Title fields edit the same dc:title (Q11)', async () => {
      await edit();
      await type('title', 'Q4 report');
      expect(field('dc-title').value).toBe('Q4 report');
      await type('dc-title', 'Q4 report, final');
      expect(field('title').value).toBe('Q4 report, final');
      await save();
      expect(data.save).toHaveBeenCalledWith('file-1', { 'dc:title': 'Q4 report, final' }, [], []);
    });

    it('saves what the user changed, not what a read during the edit brought', async () => {
      await edit();
      await type('title', 'Q4 report');
      // An attach during the edit reads the item again; someone else had changed the Description.
      fixture.debugElement
        .query(By.directive(NxsAttachmentListComponent))
        .triggerEventHandler('filesAdded', [new File(['x'], 'x.txt')]);
      await render();
      reads.next(doc({ 'dc:description': 'Changed by someone else' }));
      await render();
      expect(field('description').value).toBe('Q4 numbers');
      await save();
      expect(data.save).toHaveBeenCalledWith('file-1', { 'dc:title': 'Q4 report' }, [], []);
    });

    it('a save that ends after the panel moved on leaves the next item’s edit alone', async () => {
      const pending = new Subject<DetailsSaveResult>();
      data.save.mockReturnValueOnce(pending);
      const reported: string[] = [];
      fixture.componentRef.setInput('onSaved', (d: NuxeoDocument) => reported.push(d.uid));
      await edit();
      await type('title', 'Q4 report');
      await save();
      // Browse moves the panel to another file while the save is on its way, and its edit starts.
      const other = doc({ 'dc:title': 'Other.pdf' }, { uid: 'file-2', title: 'Other.pdf' });
      await open(other);
      button('edit')?.click();
      await render();
      await type('title', 'Other, renamed');
      // The first save ends; the read after it fails.
      getFullDocument.mockReturnValueOnce(throwError(() => new Error('timeout')));
      const calls = getFullDocument.mock.calls.length;
      pending.next({ failedTags: [] });
      pending.complete();
      await render();
      expect(button('save')).not.toBeNull();
      expect(field('title').value).toBe('Other, renamed');
      expect(saved()).toBe('');
      // Only the save's own read: the panel is not sent back to the first file.
      expect(getFullDocument.mock.calls.slice(calls).map(([uid]) => uid)).toEqual(['file-1']);
      expect(reported).toEqual([]);
    });

    it('saves only what changed, says "Changes saved" for 3 s and reports the document', async () => {
      const reported: string[] = [];
      fixture.componentRef.setInput('onSaved', (d: NuxeoDocument) => reported.push(d.uid));
      await edit();
      stub().changes = { 'my:code': 'A1' };
      await type('description', 'Q4 numbers, final');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        await save();
        expect(data.save).toHaveBeenCalledWith(
          'file-1',
          { 'my:code': 'A1', 'dc:description': 'Q4 numbers, final' },
          [],
          [],
        );
        expect(button('save')?.disabled).toBe(true);
        reads.next(doc({ 'dc:description': 'Q4 numbers, final' }));
        await render();
        expect(button('edit')).not.toBeNull();
        expect(editing).toEqual([true, false]);
        expect(saved()).toBe('Changes saved');
        expect(rows('general')[1]).toEqual(['Description', 'Q4 numbers, final']);
        expect(reported).toEqual(['file-1']);
        expect(document.activeElement).toBe(button('edit'));
        vi.advanceTimersByTime(3000);
        await render();
        expect(saved()).toBe('');
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not say "Changes saved" about the next item (review 5034009592)', async () => {
      await edit();
      await type('description', 'Q4 numbers, final');
      await save();
      reads.next(doc({ 'dc:description': 'Q4 numbers, final' }));
      await render();
      expect(saved()).toBe('Changes saved');
      await open(file({ uid: 'file-2', title: 'Other.pdf' }));
      expect(saved()).toBe('');
    });

    it('a Title left empty is not saved, and says why', async () => {
      await edit();
      await type('title', '   ');
      await save();
      expect(data.save).not.toHaveBeenCalled();
      expect(el().querySelector('mat-error')?.textContent?.trim()).toBe('Enter a title');
      expect(editing).toEqual([true]);
    });

    it('keeps Save off until the type’s edit layout has loaded', async () => {
      await edit();
      stub().ready.set(false);
      await render();
      expect(button('save')?.disabled).toBe(true);
      stub().ready.set(true);
      await render();
      expect(button('save')?.disabled).toBe(false);
    });

    it('does not save while the type’s own fields are invalid', async () => {
      await edit();
      await type('description', 'changed');
      stub().valid = false;
      await save();
      expect(stub().validate).toHaveBeenCalled();
      expect(data.save).not.toHaveBeenCalled();
    });

    it('adds and takes off tags with the PUT, and keeps only the failed ones in the draft', async () => {
      data.save.mockReturnValueOnce(of<DetailsSaveResult>({ failedTags: ['urgent'] }));
      await edit();
      // The tag field's own add and remove are its spec's; here the panel reads the list it holds.
      fixture.debugElement
        .query(By.css('nxs-tag-input'))
        .injector.get(NgControl)
        .control?.setValue(['urgent']);
      await type('rights', 'CC BY');
      await save();
      expect(data.save).toHaveBeenCalledWith(
        'file-1',
        { 'dc:rights': 'CC BY' },
        ['urgent'],
        ['finance'],
      );
      reads.next(doc({ 'dc:rights': 'CC BY', 'nxtag:tags': [] }));
      await render();
      expect(editing).toEqual([true]);
      expect(el().querySelector('.lib-details-panel__save-error')?.textContent).toBe(
        'Your other changes were saved, but these tags could not be changed: urgent. Try again.',
      );
      expect(field('rights').value).toBe('CC BY');
      data.save.mockClear();
      await save();
      expect(data.save).toHaveBeenCalledWith('file-1', {}, ['urgent'], []);
    });

    it('a retry keeps a tag someone else added meanwhile (review 5039696734)', async () => {
      data.save.mockReturnValueOnce(of<DetailsSaveResult>({ failedTags: ['urgent'] }));
      await edit();
      fixture.debugElement
        .query(By.css('nxs-tag-input'))
        .injector.get(NgControl)
        .control?.setValue(['urgent']);
      await save();
      // "finance" came off; "urgent" did not go on; someone else added "legal" meanwhile.
      reads.next(doc({ 'nxtag:tags': ['legal'] }));
      await render();
      data.save.mockClear();
      await save();
      // Load-bearing: "legal" is not taken off, and "finance" is not sent again.
      expect(data.save).toHaveBeenCalledWith('file-1', {}, ['urgent'], []);
    });

    it('retries only the failed tags when the read after the Save fails too (review 5039320728)', async () => {
      data.save.mockReturnValueOnce(of<DetailsSaveResult>({ failedTags: ['urgent'] }));
      await edit();
      fixture.debugElement
        .query(By.css('nxs-tag-input'))
        .injector.get(NgControl)
        .control?.setValue(['urgent']);
      await type('rights', 'CC BY');
      getFullDocument.mockReturnValueOnce(throwError(() => new Error('timeout')));
      await save();
      await render();
      expect(editing).toEqual([true]);
      expect(el().querySelector('.lib-details-panel__save-error')?.textContent).toBe(
        'Your other changes were saved, but these tags could not be changed: urgent. Try again.',
      );
      expect(field('rights').value).toBe('CC BY');
      data.save.mockClear();
      await save();
      // Load-bearing: not the rights again, and not the removal of "finance", which went in.
      expect(data.save).toHaveBeenCalledWith('file-1', {}, ['urgent'], []);
    });

    it('without Write, tags stay as chips: WriteProperties alone cannot tag', async () => {
      await edit(
        doc(
          {},
          {
            contextParameters: {
              permissions: ['Read', 'WriteProperties'],
            } as NuxeoDocument['contextParameters'],
          },
        ),
      );
      expect(el().querySelector('nxs-tag-input')).toBeNull();
      expect(el().querySelector('.lib-details-panel__tag')).not.toBeNull();
      expect(field('title')).not.toBeNull();
    });

    it('edits categories in the vocabulary picker (E3)', async () => {
      await edit(doc({ 'dc:subjects': ['art/architecture'] }));
      const picker = el().querySelector('nxs-vocabulary-select');
      expect(picker).not.toBeNull();
      expect(picker?.textContent).toContain('Add a category');
      await save();
      // The picker reading the stored ids is not a change.
      expect(data.save).not.toHaveBeenCalled();
    });

    it('edits a picture’s size and date, and refuses a size that is not a whole number', async () => {
      await edit(
        doc(
          { 'imd:pixel_xdimension': 640, 'imd:pixel_ydimension': 480 },
          {
            type: 'Picture',
            facets: ['Picture', 'NXTag'],
          },
        ),
      );
      await type('width', '64.5');
      await save();
      expect(data.save).not.toHaveBeenCalled();
      expect(el().querySelector('[data-section="image"] mat-error')?.textContent?.trim()).toBe(
        'Enter a whole number',
      );
      await type('width', '1024');
      await save();
      expect(data.save).toHaveBeenCalledWith('file-1', { 'imd:pixel_xdimension': 1024 }, [], []);
    });

    it('a refused Save keeps the draft and puts Nuxeo’s message on the field (Q8)', async () => {
      data.save.mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: {
                'entity-type': 'exception',
                message:
                  "Constraint violation thrown on property dc:description[0]: 'This property cannot contain more than 2,000 character(s).'",
              },
            }),
        ),
      );
      await edit();
      await type('description', 'x'.repeat(2001));
      await save();
      expect(editing).toEqual([true]);
      expect(field('description').value).toHaveLength(2001);
      expect(el().querySelector('[data-section="general"] mat-error')?.textContent?.trim()).toBe(
        'This property cannot contain more than 2,000 character(s).',
      );
      expect(el().querySelector('.lib-details-panel__save-error')).toBeNull();
      expect(button('save')?.disabled).toBe(false);
    });

    it('a message for a field the panel does not draw goes to the type’s form, the rest above', async () => {
      data.save.mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: {
                'entity-type': 'exception',
                message: "Constraint violation thrown on property my:code: 'Too short.'",
              },
            }),
        ),
      );
      await edit();
      stub().changes = { 'my:code': 'A' };
      stub().showServerErrors.mockReturnValueOnce(['Too short.']);
      await save();
      expect(stub().showServerErrors).toHaveBeenCalledWith({ 'my:code': 'Too short.' });
      expect(el().querySelector('.lib-details-panel__save-error')?.textContent).toBe('Too short.');
    });

    it('says so when Save is refused for permission or fails otherwise', async () => {
      data.save.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 403 })));
      await edit();
      await type('rights', 'CC BY');
      await save();
      expect(el().querySelector('.lib-details-panel__save-error')?.textContent).toBe(
        'You do not have permission to change this document.',
      );
      data.save.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
      await save();
      expect(el().querySelector('.lib-details-panel__save-error')?.textContent).toBe(
        'The changes could not be saved. Try again.',
      );
    });

    it('Cancel, Escape and closing drop the draft: the next Edit starts from the document', async () => {
      await edit();
      await type('title', 'Draft title');
      button('cancel')?.click();
      await render();
      expect(rows('general')[0]).toEqual(['Title', 'Quarterly report.pdf']);
      button('edit')?.click();
      await render();
      expect(field('title').value).toBe('Quarterly report.pdf');
      await type('title', 'Again');
      field('title').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();
      expect(button('edit')).not.toBeNull();
      expect(data.save).not.toHaveBeenCalled();
    });

    it('with a contributed documentEdit form, the panel does not draw Title, Description or Dublin Core (D3)', async () => {
      await edit();
      stub().usesEntry.set(true);
      await render();
      expect(field('title')).toBeNull();
      expect(field('description')).toBeNull();
      expect(field('language')).toBeNull();
      expect(rows('dublinCore')[0]).toEqual(['Title', 'Quarterly report.pdf']);
      stub().changes = { 'dc:title': 'From the component' };
      await save();
      expect(data.save).toHaveBeenCalledWith(
        'file-1',
        { 'dc:title': 'From the component' },
        [],
        [],
      );
    });

    it('finishes a Save when the panel is closed during it, and says it was saved', async () => {
      const pending = new Subject<DetailsSaveResult>();
      data.save.mockReturnValueOnce(pending);
      const saved: NuxeoDocument[] = [];
      fixture.componentRef.setInput('onSaved', (d: NuxeoDocument) => saved.push(d));
      await edit();
      await type('rights', 'CC BY');
      await save();
      fixture.destroy();
      // Load-bearing: the PUT and the tag writes after it are still under way.
      expect(pending.observed).toBe(true);
      pending.next({ failedTags: [] });
      pending.complete();
      // Load-bearing: the read after it runs too, and the host hears of it (the viewer's title,
      // the list under it), not only a toast.
      const after = doc({ 'dc:rights': 'CC BY' });
      reads.next(after);
      expect(saved).toEqual([after]);
      expect(toast.show).toHaveBeenCalledWith('Changes saved');
    });

    it('says when a Save that outlived its panel failed', async () => {
      const pending = new Subject<DetailsSaveResult>();
      data.save.mockReturnValueOnce(pending);
      await edit();
      await type('rights', 'CC BY');
      await save();
      fixture.destroy();
      pending.error(new HttpErrorResponse({ status: 500 }));
      expect(toast.error).toHaveBeenCalledWith('The changes could not be saved. Try again.');
    });

    it('with a contributed form, a field error goes to that form and does not block the next Save', async () => {
      data.save.mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: {
                'entity-type': 'exception',
                message: "Constraint violation thrown on property dc:description: 'Too long.'",
              },
            }),
        ),
      );
      await edit();
      stub().usesEntry.set(true);
      await render();
      stub().changes = { 'dc:description': 'x'.repeat(5000) };
      stub().showServerErrors.mockReturnValueOnce([]);
      await save();
      // The contributed form draws Description, so it is told; the panel's hidden control is not.
      expect(stub().showServerErrors).toHaveBeenCalledWith({ 'dc:description': 'Too long.' });
      // Load-bearing: the user shortens it in the contributed form and saves again, and it goes.
      stub().changes = { 'dc:description': 'Short' };
      await save();
      expect(data.save).toHaveBeenCalledTimes(2);
      expect(data.save).toHaveBeenLastCalledWith('file-1', { 'dc:description': 'Short' }, [], []);
    });

    it('on a folder, an error for a Dublin Core field it does not show does not block the next Save', async () => {
      const folder = doc({}, { uid: 'folder-1', type: 'Folder', facets: ['Folderish'] });
      data.save.mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: {
                'entity-type': 'exception',
                message: "Constraint violation thrown on property dc:rights: 'Not allowed.'",
              },
            }),
        ),
      );
      await edit(folder);
      expect(field('rights')).toBeNull();
      await type('description', 'Changed');
      await save();
      expect(stub().showServerErrors).toHaveBeenCalledWith({ 'dc:rights': 'Not allowed.' });
      // Load-bearing: the next Save goes, rather than stopping at a hidden invalid control.
      await type('description', 'Changed again');
      await save();
      expect(data.save).toHaveBeenCalledTimes(2);
    });

    it('Edit is not offered on a published copy (proxy)', async () => {
      await open(doc({}, { isProxy: true }));
      expect(button('edit')).toBeNull();
    });
  });
});

// jsdom does no layout, so the in-app check is the proof (ST7 evidence, `noSidewaysOverflow` in all
// three hosts); this keeps the rule that fixed it from being dropped without a test going red.
describe('the sections column', () => {
  it('is no wider than the panel, so a long value cannot scroll the panel sideways', () => {
    const scss = readFileSync(join(import.meta.dirname, 'details-panel.scss'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    const block = scss.match(/\.lib-details-panel__sections\s*\{[^}]*\}/)?.[0] ?? '';
    expect(block).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });
});
