import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';

import {
  SAVED_SEARCH_DESCRIPTION_MAX,
  SAVED_SEARCH_NAME_MAX,
  SaveSearchDialogComponent,
  type SaveSearchDialogData,
} from './save-search-dialog.component';

/** The English the dialog shows, so the specs read the prototype's wording, not keys. */
const EN = {
  search: {
    'save-dialog': {
      title: 'Save this search',
      'update-title': 'Update saved search',
      'rename-title': 'Rename saved search',
      'summary-keyword': '“{{keyword}}”',
      'summary-filter': '{{count}} filter',
      'summary-filters': '{{count}} filters',
      banner: 'Fix {{count}} things to save',
      'name-label': 'Name',
      'description-label': 'Description',
      'name-required': 'Enter a name for the saved search.',
      'name-too-long': 'The name is {{count}} characters too long. Use {{max}} or fewer.',
      'name-slash': 'A name cannot contain “/”.',
      'name-duplicate': 'A saved search called “{{name}}” already exists. Choose another name.',
      'description-too-long':
        'The description is {{count}} characters too long. Use {{max}} or fewer.',
      cancel: 'Cancel',
      save: 'Save',
      'save-as-new': 'Save as new',
      update: 'Update',
      rename: 'Rename',
    },
  },
};

describe('SaveSearchDialogComponent', () => {
  let fixture: ComponentFixture<SaveSearchDialogComponent>;
  const close = vi.fn();

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const nameInput = (): HTMLInputElement =>
    el().querySelector('input[name="name"]') as HTMLInputElement;
  const descInput = (): HTMLTextAreaElement | null =>
    el().querySelector('textarea[name="description"]');
  const button = (label: string): HTMLButtonElement =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
  const buttons = (): string[] =>
    [...el().querySelectorAll('mat-dialog-actions button')].map((b) => b.textContent!.trim());
  const errors = (): string[] =>
    Array.from(el().querySelectorAll('mat-error')).map((e) => e.textContent?.trim() ?? '');
  const banner = (): HTMLElement | null => el().querySelector('[role="alert"]');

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

  async function leave(field: HTMLInputElement | HTMLTextAreaElement) {
    field.dispatchEvent(new Event('blur'));
    await render();
  }

  async function press(label: string): Promise<void> {
    button(label).click();
    await render();
  }

  async function create(
    data: SaveSearchDialogData = { keyword: 'contract', filterCount: 2, existingNames: ['Taken'] },
  ): Promise<void> {
    vi.clearAllMocks();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [SaveSearchDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideTranslateService(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN);
    translate.use('en');
    fixture = TestBed.createComponent(SaveSearchDialogComponent);
    await render();
  }

  describe('Save this search', () => {
    beforeEach(() => create());

    it('is titled Save this search and summarises the keyword and filters', () => {
      expect(el().querySelector('h2')?.textContent?.trim()).toBe('Save this search');
      expect(el().querySelector('.nxs-save-search-dialog__summary')?.textContent?.trim()).toBe(
        '“contract” · 2 filters',
      );
      expect(buttons()).toEqual(['Cancel', 'Save']);
    });

    it('shows no error for a field left without typing, then checks one the user typed in', async () => {
      await leave(nameInput());
      expect(errors()).toEqual([]);
      await type(nameInput(), 'a');
      await type(nameInput(), '');
      await leave(nameInput());
      expect(errors()).toEqual(['Enter a name for the saved search.']);
      // Once shown, the error follows what the user types.
      await type(nameInput(), 'Fine');
      expect(errors()).toEqual([]);
    });

    it('refuses a blank name without closing', async () => {
      await type(nameInput(), '   ');
      await press('Save');
      expect(close).not.toHaveBeenCalled();
      expect(errors()).toEqual(['Enter a name for the saved search.']);
    });

    it(`refuses a name over ${SAVED_SEARCH_NAME_MAX} characters, saying by how much`, async () => {
      await type(nameInput(), 'x'.repeat(SAVED_SEARCH_NAME_MAX + 3));
      await press('Save');
      expect(close).not.toHaveBeenCalled();
      expect(errors()).toEqual(['The name is 3 characters too long. Use 80 or fewer.']);
    });

    it(`accepts a name of exactly ${SAVED_SEARCH_NAME_MAX} characters`, async () => {
      await type(nameInput(), 'x'.repeat(SAVED_SEARCH_NAME_MAX));
      await press('Save');
      expect(close).toHaveBeenCalled();
    });

    it('refuses a name containing a slash', async () => {
      await type(nameInput(), 'a/b');
      await press('Save');
      expect(close).not.toHaveBeenCalled();
    });

    it('refuses a duplicate name whatever its case or padding', async () => {
      await type(nameInput(), '  tAKEN ');
      await press('Save');
      expect(close).not.toHaveBeenCalled();
      expect(errors()).toEqual([
        'A saved search called “tAKEN” already exists. Choose another name.',
      ]);
    });

    it(`refuses a description over ${SAVED_SEARCH_DESCRIPTION_MAX} characters`, async () => {
      await type(nameInput(), 'Fine');
      await type(descInput()!, 'd'.repeat(SAVED_SEARCH_DESCRIPTION_MAX + 1));
      await press('Save');
      expect(close).not.toHaveBeenCalled();
      expect(errors()).toEqual(['The description is 1 characters too long. Use 250 or fewer.']);
    });

    it('shows the banner only when both fields have a problem, linking to each message', async () => {
      await type(descInput()!, 'd'.repeat(SAVED_SEARCH_DESCRIPTION_MAX + 1));
      await press('Save');
      expect(banner()?.querySelector('p')?.textContent?.trim()).toBe('Fix 2 things to save');
      const links = [...banner()!.querySelectorAll('a')];
      expect(links.map((a) => a.textContent?.trim())).toEqual([
        'Enter a name for the saved search.',
        'The description is 1 characters too long. Use 250 or fewer.',
      ]);
      links[1].click();
      expect(document.activeElement).toBe(descInput());
    });

    it('shows no banner for a single problem', async () => {
      await press('Save');
      expect(banner()).toBeNull();
    });

    it('creates with the trimmed name and description when both are valid', async () => {
      await type(nameInput(), '  Q3 contracts ');
      await type(descInput()!, ' Quarterly review ');
      await press('Save');
      expect(close).toHaveBeenCalledWith({
        action: 'create',
        name: 'Q3 contracts',
        description: 'Quarterly review',
      });
    });

    it('closes with nothing on Cancel', async () => {
      await press('Cancel');
      expect(close).toHaveBeenCalledWith();
    });
  });

  it('summarises only what there is: a keyword alone, or one filter alone', async () => {
    await create({ keyword: 'budget', filterCount: 0, existingNames: [] });
    expect(el().querySelector('.nxs-save-search-dialog__summary')?.textContent?.trim()).toBe(
      '“budget”',
    );
    await create({ keyword: '', filterCount: 1, existingNames: [] });
    expect(el().querySelector('.nxs-save-search-dialog__summary')?.textContent?.trim()).toBe(
      '1 filter',
    );
  });

  describe('Update saved search', () => {
    const data: SaveSearchDialogData = {
      mode: 'update',
      keyword: 'budget',
      filterCount: 1,
      existingNames: ['Budget papers', 'Other'],
      currentName: 'Budget papers',
      currentDescription: 'Budget documents across Assets.',
    };
    beforeEach(() => create(data));

    it('starts from the open search, and offers Save as new beside Update', () => {
      expect(el().querySelector('h2')?.textContent?.trim()).toBe('Update saved search');
      expect(nameInput().value).toBe('Budget papers');
      expect(descInput()?.value).toBe('Budget documents across Assets.');
      expect(buttons()).toEqual(['Cancel', 'Save as new', 'Update']);
    });

    it('updates under its own name, which is not a duplicate of itself', async () => {
      await press('Update');
      expect(close).toHaveBeenCalledWith({
        action: 'update',
        name: 'Budget papers',
        description: 'Budget documents across Assets.',
      });
    });

    it('still refuses the name of another saved search', async () => {
      await type(nameInput(), 'other');
      await press('Update');
      expect(close).not.toHaveBeenCalled();
    });

    it('refuses Save as new under the same name, since that makes a second search', async () => {
      await press('Save as new');
      expect(close).not.toHaveBeenCalled();
      expect(errors()).toEqual([
        'A saved search called “Budget papers” already exists. Choose another name.',
      ]);
      await type(nameInput(), 'Budget papers 2');
      await press('Save as new');
      expect(close).toHaveBeenCalledWith({
        action: 'create',
        name: 'Budget papers 2',
        description: 'Budget documents across Assets.',
      });
    });
  });

  describe('Rename saved search', () => {
    beforeEach(() =>
      create({ mode: 'rename', existingNames: ['Budget papers'], currentName: 'Budget papers' }),
    );

    it('asks for the name only, with no summary', () => {
      expect(el().querySelector('h2')?.textContent?.trim()).toBe('Rename saved search');
      expect(descInput()).toBeNull();
      expect(el().querySelector('.nxs-save-search-dialog__summary')).toBeNull();
      expect(buttons()).toEqual(['Cancel', 'Rename']);
    });

    it('renames with the new name', async () => {
      await type(nameInput(), ' Budget 2027 ');
      await press('Rename');
      expect(close).toHaveBeenCalledWith({
        action: 'rename',
        name: 'Budget 2027',
        description: '',
      });
    });
  });
});
