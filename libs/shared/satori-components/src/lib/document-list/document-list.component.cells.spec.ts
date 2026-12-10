import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { provideNxsComponents } from '../provide-nxs-components';
import {
  NxsDocumentListComponent,
  type NxsDocumentListCellContext,
  type NxsDocumentListColumn,
  type NxsDocumentListNameDetailContext,
} from './document-list.component';

function doc(n: number): NuxeoDocument {
  return {
    uid: `uid-${n}`,
    title: `Report ${n}`,
    type: 'File',
    path: `/default-domain/workspaces/ws/report-${n}`,
    lastModified: '2026-03-04T10:00:00.000Z',
    properties: { 'file:content': { length: n * 1024 } },
  } as unknown as NuxeoDocument;
}

const COLUMNS: readonly NxsDocumentListColumn[] = [
  { key: 'title', label: 'Name' },
  { key: 'modified', label: 'Modified' },
  { key: 'size', label: 'Size' },
];

/** The templates a page hands the list, declared as a page declares them. */
@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <ng-template #sizeCell let-doc let-key="key" let-i="index">
      <span class="probe-size" [attr.data-key]="key" [attr.data-index]="i">{{
        doc.properties['file:content'].length
      }}</span>
    </ng-template>
    <ng-template #location let-doc let-i="index">
      <a class="probe-location" href="#" [attr.data-index]="i">{{ doc.path }}</a>
    </ng-template>
  `,
})
class TemplatesComponent {
  readonly sizeCell = viewChild.required<TemplateRef<NxsDocumentListCellContext>>('sizeCell');
  readonly location = viewChild.required<TemplateRef<NxsDocumentListNameDetailContext>>('location');
}

describe('NxsDocumentListComponent page-supplied cells', () => {
  let fixture: ComponentFixture<NxsDocumentListComponent>;
  let templates: TemplatesComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLTableRowElement[] => [
    ...el().querySelectorAll<HTMLTableRowElement>('tr.nxs-document-list__row'),
  ];
  const cells = (row: number): (string | undefined)[] =>
    [...rows()[row].querySelectorAll('td')].map((td) => td.textContent?.trim());

  async function render(inputs: Record<string, unknown> = {}): Promise<void> {
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NxsDocumentListComponent, TemplatesComponent],
      providers: [provideZonelessChangeDetection(), provideNxsComponents()],
    }).compileComponents();
    const host = TestBed.createComponent(TemplatesComponent);
    host.detectChanges();
    templates = host.componentInstance;

    fixture = TestBed.createComponent(NxsDocumentListComponent);
    await render({ documents: [doc(1), doc(2)], columns: COLUMNS, label: 'Contents of Reports' });
  });

  it('shows a list given no templates as it always has: packaged cells, and nothing for an unknown key', () => {
    // select, name, modified, size — the size is the packaged cell, from the file's length.
    expect(cells(0)[1]).toBe('Report 1');
    expect(cells(0)[2]).toContain('Mar 4, 2026');
    expect(cells(0)[3]).toBe('1.0 KB');
    expect(el().querySelector('.probe-size')).toBeNull();
    expect(el().querySelector('.nxs-document-list__name')).toBeNull();
  });

  it('draws a column from the page’s template, with the row’s document, the key and the index', async () => {
    await render({ cellTemplates: { size: templates.sizeCell() } });

    const probes = [...el().querySelectorAll<HTMLElement>('.probe-size')];
    expect(probes.map((p) => p.textContent?.trim())).toEqual(['1024', '2048']);
    expect(probes.map((p) => p.dataset['key'])).toEqual(['size', 'size']);
    expect(probes.map((p) => p.dataset['index'])).toEqual(['0', '1']);
  });

  it('leaves every other column on its packaged cell', async () => {
    await render({ cellTemplates: { size: templates.sizeCell() } });

    expect(cells(0)[1]).toBe('Report 1');
    expect(cells(0)[2]).toContain('Mar 4, 2026');
  });

  it('lets a template replace a packaged column, the name cell included', async () => {
    await render({ cellTemplates: { title: templates.sizeCell() } });

    expect(rows()[0].querySelector('.nxs-document-list__open')).toBeNull();
    expect(rows()[0].querySelector('.probe-size')).not.toBeNull();
  });

  it('goes back to the packaged cell when the template is taken away', async () => {
    await render({ cellTemplates: { size: templates.sizeCell() } });
    expect(el().querySelector('.probe-size')).not.toBeNull();

    await render({ cellTemplates: {} });
    expect(el().querySelector('.probe-size')).toBeNull();
    expect(cells(0)[3]).toBe('1.0 KB');
  });

  it('draws the name detail under each name, keeping the icon and the name button', async () => {
    await render({ nameDetail: templates.location() });

    const first = rows()[0];
    const name = first.querySelector('.nxs-document-list__name') as HTMLElement;
    expect(name).not.toBeNull();
    expect([...name.children].map((c) => c.className.split(' ')[0])).toEqual([
      'nxs-document-list__open',
      'probe-location',
    ]);
    expect(name.querySelector('.probe-location')?.textContent).toBe(
      '/default-domain/workspaces/ws/report-1',
    );
    expect(
      first.querySelector('.nxs-document-list__icon, .nxs-document-list__thumb'),
    ).not.toBeNull();
    expect(
      [...el().querySelectorAll<HTMLElement>('.probe-location')].map((d) => d.dataset['index']),
    ).toEqual(['0', '1']);
  });

  it('puts no wrapper around the name button when there is no detail, so existing rows are unchanged', () => {
    const open = rows()[0].querySelector('.nxs-document-list__open') as HTMLElement;
    expect(open.parentElement?.classList).toContain('nxs-document-list__title');
  });

  it('takes the detail’s own controls out of the Tab sequence, like every control in a row', async () => {
    await render({ nameDetail: templates.location() });

    expect(
      [...el().querySelectorAll<HTMLElement>('.probe-location')].map((a) =>
        a.getAttribute('tabindex'),
      ),
    ).toEqual(['-1', '-1']);
  });
});
