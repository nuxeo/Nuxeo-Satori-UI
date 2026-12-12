import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';

import {
  SAVED_SEARCH_DESCRIPTION_MAX,
  SAVED_SEARCH_NAME_MAX,
  SaveSearchDialogComponent,
  type SaveSearchDialogData,
} from './save-search-dialog.component';

describe('SaveSearchDialogComponent', () => {
  let fixture: ComponentFixture<SaveSearchDialogComponent>;
  const close = vi.fn();

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const nameInput = (): HTMLInputElement =>
    el().querySelector('input[name="name"]') as HTMLInputElement;
  const descInput = (): HTMLTextAreaElement =>
    el().querySelector('textarea[name="description"]') as HTMLTextAreaElement;
  const saveButton = (): HTMLButtonElement =>
    el().querySelector('button[type="submit"]') as HTMLButtonElement;
  const errors = (): string[] =>
    Array.from(el().querySelectorAll('mat-error')).map((e) => e.textContent?.trim() ?? '');

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await render();
  }

  async function press(): Promise<void> {
    saveButton().click();
    await render();
  }

  async function create(
    data: SaveSearchDialogData = { keyword: 'contract', filterCount: 2, existingNames: ['Taken'] },
  ): Promise<void> {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [SaveSearchDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideTranslateService(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(SaveSearchDialogComponent);
    await render();
  }

  beforeEach(() => create());

  it('shows no error until the user has left the field or pressed Save', async () => {
    expect(errors()).toEqual([]);
    nameInput().dispatchEvent(new Event('blur'));
    await render();
    expect(errors()).toHaveLength(1);
  });

  it('refuses a blank name without closing', async () => {
    await type(nameInput(), '   ');
    await press();
    expect(close).not.toHaveBeenCalled();
    expect(errors()).toHaveLength(1);
  });

  it(`refuses a name over ${SAVED_SEARCH_NAME_MAX} characters`, async () => {
    await type(nameInput(), 'x'.repeat(SAVED_SEARCH_NAME_MAX + 1));
    await press();
    expect(close).not.toHaveBeenCalled();
  });

  it(`accepts a name of exactly ${SAVED_SEARCH_NAME_MAX} characters`, async () => {
    await type(nameInput(), 'x'.repeat(SAVED_SEARCH_NAME_MAX));
    await press();
    expect(close).toHaveBeenCalled();
  });

  it('refuses a name containing a slash', async () => {
    await type(nameInput(), 'a/b');
    await press();
    expect(close).not.toHaveBeenCalled();
  });

  it('refuses a duplicate name whatever its case or padding', async () => {
    await type(nameInput(), '  tAKEN ');
    await press();
    expect(close).not.toHaveBeenCalled();
    expect(errors()).toHaveLength(1);
  });

  it(`refuses a description over ${SAVED_SEARCH_DESCRIPTION_MAX} characters`, async () => {
    await type(nameInput(), 'Fine');
    await type(descInput(), 'd'.repeat(SAVED_SEARCH_DESCRIPTION_MAX + 1));
    await press();
    expect(close).not.toHaveBeenCalled();
    expect(errors()).toHaveLength(1);
  });

  it('shows the banner only when both fields have a problem', async () => {
    await type(descInput(), 'd'.repeat(SAVED_SEARCH_DESCRIPTION_MAX + 1));
    await press();
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
  });

  it('shows no banner for a single problem', async () => {
    await type(nameInput(), '');
    await press();
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('closes with the trimmed name and description when both are valid', async () => {
    await type(nameInput(), '  Q3 contracts ');
    await type(descInput(), ' Quarterly review ');
    await press();
    expect(close).toHaveBeenCalledWith({ name: 'Q3 contracts', description: 'Quarterly review' });
  });

  it('closes with nothing on Cancel', async () => {
    (el().querySelector('button[type="button"]') as HTMLButtonElement).click();
    expect(close).toHaveBeenCalledWith();
  });
});
