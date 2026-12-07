import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  SearchPickListComponent,
  type SearchPickItem,
  type SearchPickToggle,
} from './search-pick-list.component';

@Component({
  standalone: true,
  imports: [SearchPickListComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <lib-search-pick-list
      [items]="items()"
      [(query)]="query"
      searchLabel="Search files"
      searchPlaceholder="Search files by name or folder"
      [emptyText]="emptyText()"
      [createLabel]="createLabel()"
      [status]="status()"
      [disabled]="disabled()"
      (toggled)="toggles.push($event)"
      (create)="created = created + 1"
    />
  `,
})
class HostComponent {
  readonly items = signal<readonly SearchPickItem[]>([
    { id: 'a', label: 'Contract.pdf', meta: 'Legal / 2026', icon: 'document', state: 'unchecked' },
    { id: 'b', label: 'Invoice.docx', meta: 'Repository', state: 'checked' },
    { id: 'c', label: 'Photos', meta: '2 of 3 already in', state: 'mixed' },
  ]);
  readonly query = signal('');
  readonly emptyText = signal('No files match your search.');
  readonly createLabel = signal<string | null>(null);
  readonly status = signal('');
  readonly disabled = signal(false);
  readonly toggles: SearchPickToggle[] = [];
  created = 0;
}

describe('SearchPickListComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('.row')];
  const checkbox = (row: number): HTMLInputElement =>
    rows()[row].querySelector('input[type=checkbox]') as HTMLInputElement;
  const search = (): HTMLInputElement =>
    el().querySelector('input[type=search]') as HTMLInputElement;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  it('shows each row’s name and second line, and an icon only where one is given', () => {
    expect(rows().map((r) => r.querySelector('.name')?.textContent?.trim())).toEqual([
      'Contract.pdf',
      'Invoice.docx',
      'Photos',
    ]);
    expect(rows().map((r) => r.querySelector('.meta')?.textContent?.trim())).toEqual([
      'Legal / 2026',
      'Repository',
      '2 of 3 already in',
    ]);
    expect(rows().map((r) => r.querySelector('.icon') !== null)).toEqual([true, false, false]);
  });

  it('reads each row’s state as a checkbox: unchecked, checked, and mixed for part of it', () => {
    expect(checkbox(0).checked).toBe(false);
    expect(checkbox(1).checked).toBe(true);
    expect(checkbox(2).indeterminate).toBe(true);
  });

  it('names the search box and puts the page’s placeholder in it', () => {
    expect(search().getAttribute('aria-label')).toBe('Search files');
    expect(search().placeholder).toBe('Search files by name or folder');
  });

  it('writes what is typed back to the page, and shows what the page sets', async () => {
    search().value = 'invoice';
    search().dispatchEvent(new Event('input'));
    await render();
    expect(host.query()).toBe('invoice');

    host.query.set('legal');
    await render();
    expect(search().value).toBe('legal');
  });

  it('reports the row toggled and what it now asks for', async () => {
    checkbox(0).click();
    checkbox(1).click();
    await render();

    expect(host.toggles).toEqual([
      { id: 'a', checked: true },
      { id: 'b', checked: false },
    ]);
  });

  it('leaves a box as it was when the page does not apply the change, as when it fails', async () => {
    checkbox(0).click();
    checkbox(1).click();
    checkbox(2).click();
    await render();

    expect(checkbox(0).checked).toBe(false);
    expect(checkbox(1).checked).toBe(true);
    expect(checkbox(2).indeterminate).toBe(true);
  });

  it('asks a mixed row to be checked, which adds what is missing', async () => {
    checkbox(2).click();
    await render();

    expect(host.toggles).toEqual([{ id: 'c', checked: true }]);
  });

  it('does nothing, and disables every checkbox, while it is disabled', async () => {
    host.disabled.set(true);
    await render();

    expect(rows().every((_, i) => checkbox(i).disabled)).toBe(true);
    checkbox(0).click();
    await render();
    expect(host.toggles).toEqual([]);
  });

  describe('the create row', () => {
    it('is absent unless the page offers one', () => {
      expect(el().querySelector('.create')).toBeNull();
    });

    it('comes first, says what it creates and reports a press', async () => {
      host.createLabel.set('Create “Launch”');
      await render();

      const create = el().querySelector('.create') as HTMLButtonElement;
      expect(create.textContent?.trim()).toBe('Create “Launch”');
      expect(create.nextElementSibling?.classList).toContain('rows');
      create.click();
      expect(host.created).toBe(1);
    });

    it('is disabled while the list is', async () => {
      host.createLabel.set('Create “Launch”');
      host.disabled.set(true);
      await render();

      expect((el().querySelector('.create') as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe('when there are no rows', () => {
    beforeEach(async () => {
      host.items.set([]);
      await render();
    });

    it('says why, in the page’s words', () => {
      expect(el().querySelector('.empty')?.textContent?.trim()).toBe('No files match your search.');
      expect(el().querySelector('.rows')).toBeNull();
    });

    it('says nothing when the page gave no text', async () => {
      host.emptyText.set('');
      await render();
      expect(el().querySelector('.empty')).toBeNull();
    });

    it('leaves the creating to the create row, with no "nothing found" beside it', async () => {
      host.createLabel.set('Create “Launch”');
      await render();
      expect(el().querySelector('.empty')).toBeNull();
      expect(el().querySelector('.create')).not.toBeNull();
    });
  });

  it('keeps a status line that a screen reader hears, and fills it with what the page says', async () => {
    const status = el().querySelector('.status') as HTMLElement;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent?.trim()).toBe('');

    host.status.set('Added 2 items to “Brand assets”.');
    await render();
    expect(status.textContent?.trim()).toBe('Added 2 items to “Brand assets”.');
  });
});
