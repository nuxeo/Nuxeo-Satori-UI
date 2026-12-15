import {
  ChangeDetectionStrategy,
  Component,
  input,
  provideZonelessChangeDetection,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExtensionComponentRegistry } from '@nuxeo/satori-platform/extensions';
import { NXS_ASSET_GRID_ID, type NxsAssetCard } from '@nuxeo/satori-platform/components';
import {
  AssetService,
  DocumentChanges,
  DocumentDetailService,
  SearchService,
  SelectionService,
  type NuxeoDocument,
} from '@nuxeo/satori-platform/nuxeo-client';
import { testTranslateProviders } from '@agentic-ui/testing/i18n';
import { DocumentOpener } from '@nuxeo/satori-platform/ui';

import { AssetSearchResultsComponent } from './asset-search-results.component';

/**
 * The screen's side of the grid extraction: what it hands `nxs-asset-grid`, and that what comes
 * back still opens a document and still moves the selection.
 *
 * Both wirings are covered, because they are different code and either can break alone: the
 * packaged fallback binds outputs, while a component registered under the ID is handed callbacks
 * as inputs — `lib-extension-outlet` sets inputs only. Exercising the fallback alone would leave
 * the callback path, which is the one every customer grid takes, untested.
 */

/** Stands in for a customer component registered under the grid ID. */
@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<p class="custom-grid">custom grid</p>',
})
class CustomGridComponent {
  static lastInstance: CustomGridComponent | null = null;
  // Declared inputs, not plain fields: the outlet writes only what
  // `reflectComponentType(type).inputs` reports.
  readonly assets = input<readonly NxsAssetCard[]>([]);
  readonly selectedIds = input<ReadonlySet<string>>(new Set<string>());
  readonly openHandler = input<((card: NxsAssetCard) => void) | null>(null);
  readonly selectionToggleHandler = input<((id: string) => void) | null>(null);

  constructor() {
    CustomGridComponent.lastInstance = this;
  }
}

function doc(uid: string, title: string, type = 'Picture'): NuxeoDocument {
  return {
    uid,
    title,
    type,
    path: `/default-domain/${uid}`,
    state: 'project',
    lastModified: '2026-01-02T03:04:05.000Z',
    properties: { 'file:content': { 'mime-type': 'image/png' }, 'dc:created': '2026-01-01' },
  } as unknown as NuxeoDocument;
}

describe('AssetSearchResultsComponent — the grid it renders by ID', () => {
  let fixture: ComponentFixture<AssetSearchResultsComponent>;
  let component: AssetSearchResultsComponent;
  let selection: SelectionService;
  let registry: ExtensionComponentRegistry;
  const navigate = vi.fn();
  const opener = { open: vi.fn() };
  const searchAssets = vi.fn();
  const queryParamMap = new BehaviorSubject(convertToParamMap({}));

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const overlay = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
  const cardNames = (): string[] =>
    Array.from(el().querySelectorAll('.nxs-asset-grid__name'), (n) => (n.textContent ?? '').trim());

  /**
   * `lib-extension-outlet` resolves through a promise, so the first round of change detection only
   * shows its placeholder. Every render settles the microtask queue and draws again.
   */
  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    CustomGridComponent.lastInstance = null;
    searchAssets.mockReturnValue(
      of({
        entries: [doc('1', 'Beach.png'), doc('2', 'Mountain.png')],
        aggregations: {},
        resultsCount: 2,
      }),
    );

    await TestBed.configureTestingModule({
      imports: [AssetSearchResultsComponent],
      providers: [
        provideZonelessChangeDetection(),
        testTranslateProviders(),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap.asObservable() } },
        { provide: Router, useValue: { navigate, events: of(), url: '/documents' } },
        { provide: DocumentOpener, useValue: opener },
        { provide: MatDialog, useValue: { open: vi.fn(() => ({ afterClosed: () => of(null) })) } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
        { provide: AssetService, useValue: { searchAssets } },
        { provide: SearchService, useValue: { getSavedSearches: () => of([]) } },
        { provide: DocumentDetailService, useValue: { fetchThumbnail: () => of(null) } },
      ],
    }).compileComponents();

    selection = TestBed.inject(SelectionService);
    registry = TestBed.inject(ExtensionComponentRegistry);
    fixture = TestBed.createComponent(AssetSearchResultsComponent);
    component = fixture.componentInstance;
    component.viewMode.set('grid');
    await render();
  });

  // NXSAT-867: an asset renamed or moved to the trash from the full-screen viewer opened here.
  describe('after a document changed elsewhere', () => {
    it('runs the search again, keeping the cards shown until it answers', async () => {
      expect(cardNames()).toEqual(['Beach.png', 'Mountain.png']);
      const answer = new Subject<unknown>();
      searchAssets.mockReturnValue(answer);
      const calls = searchAssets.mock.calls.length;

      TestBed.inject(DocumentChanges).removed('2');
      await render();
      expect(searchAssets).toHaveBeenCalledTimes(calls + 1);
      // Load-bearing: no loading state over the list while it runs again.
      expect(component.loading()).toBe(false);
      expect(cardNames()).toEqual(['Beach.png', 'Mountain.png']);

      answer.next({ entries: [doc('1', 'Beach renamed.png')], aggregations: {}, resultsCount: 1 });
      answer.complete();
      await render();
      expect(cardNames()).toEqual(['Beach renamed.png']);
    });
  });

  it('dismisses through the CDK backdrop without applying changes and restores focus', async () => {
    component.viewMode.set('list');
    await render();
    const columns = [...component.visibleColumnKeys()];
    const opener = el().querySelector<HTMLButtonElement>('.gear-btn');
    opener?.focus();
    opener?.click();
    await render();
    component.togglePendingColumn('type');
    const backdrop = overlay().querySelector<HTMLElement>('.cdk-overlay-backdrop');
    expect(backdrop).not.toBeNull();
    backdrop?.click();
    await render();
    expect(component.columnPanelOpen()).toBe(false);
    expect(component.visibleColumnKeys()).toEqual(columns);
    expect(document.activeElement).toBe(opener);
  });

  it.each([
    '.col-panel input[type="checkbox"]',
    '.col-panel-actions button:first-child',
    '.col-panel-actions button:last-child',
  ])(
    'dismisses the picker from %s without applying changes or closing navigation',
    async (selector) => {
      component.viewMode.set('list');
      await render();
      const opener = el().querySelector<HTMLButtonElement>('.gear-btn');
      opener?.focus();
      opener?.click();
      await render();
      const columns = [...component.visibleColumnKeys()];
      component.togglePendingColumn('type');
      const control = overlay().querySelector<HTMLElement>(selector);
      expect(control).not.toBeNull();
      control?.focus();
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      control?.dispatchEvent(escape);
      await render();
      expect(escape.defaultPrevented).toBe(true);
      expect(component.columnPanelOpen()).toBe(false);
      expect(component.visibleColumnKeys()).toEqual(columns);
      expect(document.activeElement).toBe(opener);
    },
  );

  it.each(['consumed', 'composition'])('leaves the picker open for %s Escape', async (kind) => {
    component.viewMode.set('list');
    component.openColumnPanel();
    await render();
    const control = overlay().querySelector<HTMLInputElement>('.col-panel input[type="checkbox"]');
    control?.focus();
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      keyCode: 27,
      isComposing: kind === 'composition',
    });
    if (kind === 'consumed') escape.preventDefault();
    control?.dispatchEvent(escape);
    await render();
    expect(component.columnPanelOpen()).toBe(true);
    expect(overlay().querySelector('.col-panel')).not.toBeNull();
    expect(control?.isConnected).toBe(true);
    expect(document.activeElement).toBe(control);
    expect(escape.defaultPrevented).toBe(kind === 'consumed');
  });

  it('buffers Reset until Done, then applies the default columns and restores focus', async () => {
    component.viewMode.set('list');
    component.visibleColumnKeys.set(['type']);
    await render();
    const opener = el().querySelector<HTMLButtonElement>('.gear-btn');
    opener?.focus();
    opener?.click();
    await render();
    // CDK initial focus and Tab containment need layout; the Chrome audit covers them.
    overlay().querySelector<HTMLButtonElement>('.col-panel-actions button:first-child')?.click();
    await render();
    expect(component.visibleColumnKeys()).toEqual(['type']);
    overlay().querySelector<HTMLButtonElement>('.col-panel-actions button:last-child')?.click();
    await render();
    expect(component.visibleColumnKeys()).toEqual(['name', 'modified', 'contributor']);
    expect(component.columnPanelOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('turns each result into a card the grid can draw', async () => {
    expect(cardNames()).toEqual(['Beach.png', 'Mountain.png']);
  });

  it('opens the document when a card name is pressed', async () => {
    const first = el().querySelector<HTMLButtonElement>('.nxs-asset-grid__name');
    first?.click();
    await render();
    // In the full-screen viewer, among the results shown.
    expect(opener.open).toHaveBeenCalledWith(
      { uid: '1', type: 'Picture', title: 'Beach.png' },
      { among: [expect.objectContaining({ uid: '1' }), expect.objectContaining({ uid: '2' })] },
    );
    expect(navigate).not.toHaveBeenCalledWith(['/doc', '1']);
  });

  it('steps through the cards in the order the grid shows them', async () => {
    component.gridGroupBy.set('name');
    component.gridSortOrder.set('desc');
    await render();
    expect(cardNames()).toEqual(['Mountain.png', 'Beach.png']);

    el().querySelector<HTMLButtonElement>('.nxs-asset-grid__name')?.click();
    await render();

    expect(opener.open).toHaveBeenCalledWith(expect.objectContaining({ uid: '2' }), {
      among: [expect.objectContaining({ uid: '2' }), expect.objectContaining({ uid: '1' })],
    });
  });

  it('steps through the rows in the order the table shows them', async () => {
    component.viewMode.set('list');
    component.sortColumn.set('name');
    component.sortDirection.set('desc');
    await render();

    component.openAsset(component.sortedAssets()[1]);

    expect(opener.open).toHaveBeenCalledWith(expect.objectContaining({ uid: '1' }), {
      among: [expect.objectContaining({ uid: '2' }), expect.objectContaining({ uid: '1' })],
    });
  });

  it('moves the selection when a card checkbox is ticked', async () => {
    const checkbox = el().querySelector<HTMLInputElement>(
      '.nxs-asset-grid__select input[type="checkbox"]',
    );
    checkbox?.click();
    await render();
    expect([...selection.selectedIds()]).toEqual(['1']);
    expect(selection.selectedLabels().get('1')).toBe('Beach.png');
  });

  /**
   * The outlet path. A registered grid is handed `openHandler` and `selectionToggleHandler` as
   * inputs; nothing binds its outputs. Both have to reach the same methods the fallback's outputs
   * do, or a customer grid would render its cards and then do nothing when they are pressed.
   */
  it('passes working callbacks and the current selection to a grid registered under the ID', async () => {
    registry.register({ [NXS_ASSET_GRID_ID]: CustomGridComponent });
    fixture = TestBed.createComponent(AssetSearchResultsComponent);
    component = fixture.componentInstance;
    component.viewMode.set('grid');
    await render();

    expect(el().querySelector('.custom-grid')).not.toBeNull();
    expect(el().querySelector('nxs-asset-grid')).toBeNull();

    const grid = CustomGridComponent.lastInstance;
    expect(grid?.assets().map((card) => card.name)).toEqual(['Beach.png', 'Mountain.png']);
    expect(grid?.assets().every((card) => card.thumbnailUrl === null)).toBe(true);

    grid?.selectionToggleHandler()?.('2');
    await render();
    expect([...selection.selectedIds()]).toEqual(['2']);
    expect(grid?.selectedIds().has('2')).toBe(true);

    grid?.openHandler()?.({
      id: '2',
      name: 'Mountain.png',
      type: 'Picture',
      icon: 'image',
      thumbnailUrl: null,
    });
    expect(opener.open).toHaveBeenCalledWith(
      expect.objectContaining({ uid: '2', type: 'Picture' }),
      expect.anything(),
    );
  });

  describe('Export CSV', () => {
    let blobs: Blob[];
    let revoke: ReturnType<typeof vi.fn>;
    let clicks: HTMLAnchorElement[];

    beforeEach(() => {
      blobs = [];
      clicks = [];
      revoke = vi.fn();
      Object.assign(URL, {
        createObjectURL: vi.fn((blob: Blob) => {
          blobs.push(blob);
          return 'blob:assets';
        }),
        revokeObjectURL: revoke,
      });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicks.push(this);
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
      Object.assign(URL, { createObjectURL: undefined, revokeObjectURL: undefined });
    });

    it('downloads assets.csv, one row per asset, empty cells left empty', async () => {
      component.exportCsv();

      expect(clicks[0]?.download).toBe('assets.csv');
      expect(revoke).toHaveBeenCalledWith('blob:assets');
      const lines = (await blobs[0].text()).split('\r\n');
      expect(lines).toHaveLength(3);
      expect(lines[0]).toBe(
        '"Title","Type","Modified","Last Contributor","State","Version","Created","Author","Nature","Coverage","Subjects","Flags"',
      );
      expect(lines[1]).toContain('"Beach.png","Picture"');
      expect(lines[1]).not.toContain('—');
    });

    it('starts with the UTF-8 byte order mark and writes a formula title as plain text', async () => {
      searchAssets.mockReturnValue(
        of({
          entries: [doc('3', '=HYPERLINK("http://x","y")'), doc('4', 'Café')],
          aggregations: {},
          resultsCount: 2,
        }),
      );
      fixture = TestBed.createComponent(AssetSearchResultsComponent);
      component = fixture.componentInstance;
      await render();

      component.exportCsv();

      const bytes = new Uint8Array(await blobs[0].arrayBuffer());
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = await blobs[0].text();
      expect(text).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
      expect(text).toContain('"Café"');
    });
  });
});
