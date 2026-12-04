import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { NewCollectionDialogComponent } from './new-collection-dialog';

describe('NewCollectionDialogComponent', () => {
  let fixture: ComponentFixture<NewCollectionDialogComponent>;
  const close = vi.fn();

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const input = (): HTMLInputElement => el().querySelector('input') as HTMLInputElement;
  const error = (): string => el().querySelector('.error')?.textContent?.trim() ?? '';

  async function type(value: string): Promise<void> {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    el().querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    close.mockClear();
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), NewCollectionDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: { existingNames: ['Brand assets'] } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(NewCollectionDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('has a heading, a Name field limited to 120 characters, and Cancel and Create', () => {
    expect(el().querySelector('h2')?.textContent?.trim()).toBe('New collection');
    expect(el().querySelector('label')?.textContent).toContain('Name');
    expect(input().maxLength).toBe(120);
    expect([...el().querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
      'Cancel',
      'Create',
    ]);
  });

  it('closes with the trimmed name', async () => {
    await type('  Launch plan  ');
    await submit();

    expect(close).toHaveBeenCalledWith('Launch plan');
  });

  it('refuses an empty name, and says what to do', async () => {
    await type('   ');
    await submit();

    expect(close).not.toHaveBeenCalled();
    expect(error()).toBe('Enter a name for the collection.');
    expect(input().getAttribute('aria-invalid')).toBe('true');
  });

  it('refuses a name another collection has, ignoring case', async () => {
    await type('brand ASSETS');
    await submit();

    expect(close).not.toHaveBeenCalled();
    expect(error()).toBe('A collection with this name already exists.');
  });

  it('clears the error as soon as the name is edited', async () => {
    await type('');
    await submit();
    expect(error()).not.toBe('');

    await type('L');
    expect(error()).toBe('');
    expect(input().getAttribute('aria-invalid')).toBeNull();
  });
});
