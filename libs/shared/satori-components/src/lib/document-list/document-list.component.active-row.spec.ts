import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DocumentDetailService, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';
import { throwError } from 'rxjs';
import { vi } from 'vitest';

import { provideNxsComponents } from '../provide-nxs-components';
import { NxsDocumentListComponent, type NxsDocumentListColumn } from './document-list.component';

function doc(n: number): NuxeoDocument {
  return {
    uid: `uid-${n}`,
    title: `Report ${n}`,
    type: 'File',
    path: `/default-domain/workspaces/ws/report-${n}`,
    lastModified: '2026-03-04T10:00:00.000Z',
    properties: {},
  } as NuxeoDocument;
}

const COLUMNS: readonly NxsDocumentListColumn[] = [{ key: 'title', label: 'Title' }];

@Component({
  standalone: true,
  imports: [NxsDocumentListComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-document-list
      [documents]="documents()"
      [columns]="columns"
      label="Contents"
      [(selectedIds)]="selected"
      [activatable]="activatable()"
      [(activeId)]="activeId"
      (open)="opened.push($event.uid)"
    />
  `,
})
class HostComponent {
  readonly documents = signal<readonly NuxeoDocument[]>([doc(1), doc(2), doc(3)]);
  readonly columns = COLUMNS;
  readonly selected = signal<readonly string[]>([]);
  readonly activatable = signal(true);
  readonly activeId = signal<string | null>(null);
  readonly opened: string[] = [];
}

/**
 * The active row (UX guide v0.3, Behaviours, "Active row"; NXSAT-882): clicking or focusing a row
 * while nothing is checked makes it the one the header actions apply to; it never selects or opens.
 */
describe('NxsDocumentListComponent — active row', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLTableRowElement[] => [
    ...el().querySelectorAll<HTMLTableRowElement>('tr.nxs-document-list__row'),
  ];
  const active = (): string[] =>
    rows()
      .filter((row) => row.classList.contains('nxs-document-list__row--active'))
      .map((row) => row.dataset['uid'] as string);

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideNxsComponents(),
        { provide: LiveAnnouncer, useValue: { announce: vi.fn().mockResolvedValue(undefined) } },
        {
          provide: DocumentDetailService,
          useValue: { fetchThumbnail: () => throwError(() => ({ status: 404 })) },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await settle();
  });

  it('makes a clicked row active, marked and current, without selecting or opening it', async () => {
    rows()[1].click();
    await settle();

    expect(host.activeId()).toBe('uid-2');
    expect(active()).toEqual(['uid-2']);
    expect(rows()[1].getAttribute('aria-current')).toBe('true');
    expect(host.selected()).toEqual([]);
    expect(host.opened).toEqual([]);
  });

  it('still opens a row from its name', async () => {
    (rows()[0].querySelector('.nxs-document-list__open') as HTMLButtonElement).click();
    await settle();

    expect(host.opened).toEqual(['uid-1']);
  });

  it('makes a focused row active, but not when focus lands inside it', async () => {
    rows()[2].focus();
    await settle();
    expect(host.activeId()).toBe('uid-3');

    host.activeId.set(null);
    await settle();
    (rows()[0].querySelector('input[type="checkbox"]') as HTMLInputElement).focus();
    await settle();
    expect(host.activeId()).toBeNull();
  });

  it('ends on Escape, on a click on blank space, and when a row is checked', async () => {
    rows()[0].click();
    await settle();
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(host.activeId()).toBeNull();

    rows()[0].click();
    await settle();
    el()
      .querySelector('nxs-document-list')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(host.activeId()).toBeNull();

    rows()[0].click();
    await settle();
    host.selected.set(['uid-2']);
    await settle();
    expect(host.activeId()).toBeNull();
    expect(active()).toEqual([]);
  });

  it('ends when its document leaves the page', async () => {
    rows()[0].click();
    await settle();
    host.documents.set([doc(2), doc(3)]);
    await settle();

    expect(host.activeId()).toBeNull();
  });

  it('opens on click, as before, when the list is not activatable', async () => {
    host.activatable.set(false);
    await settle();
    rows()[0].click();
    await settle();

    expect(host.opened).toEqual(['uid-1']);
    expect(host.activeId()).toBeNull();
    expect(active()).toEqual([]);
  });
});
