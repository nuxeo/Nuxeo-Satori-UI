import { LiveAnnouncer } from '@angular/cdk/a11y';
import { COMMA, ENTER } from '@angular/cdk/keycodes';
import {
  Component,
  provideZonelessChangeDetection,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TagService } from '@nuxeo/satori-platform/nuxeo-client';

import { NXS_SEARCH_DEBOUNCE_MS } from '../pickers/search-as-you-type';
import { NxsTagInputComponent } from './tag-input.component';

@Component({
  standalone: true,
  imports: [NxsTagInputComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-tag-input label="Tags" [allowNew]="allowNew()" [formControl]="tags" />`,
})
class HostComponent {
  readonly allowNew = signal(true);
  readonly tags = new FormControl<readonly string[]>([], Validators.required);
}

@Component({
  standalone: true,
  imports: [NxsTagInputComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-tag-input label="Tags" /><nxs-tag-input label="Keywords" />`,
})
class TwoFieldsComponent {}

@Component({
  standalone: true,
  imports: [NxsTagInputComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<nxs-tag-input
    label="Add a tag"
    placeholder="Type a tag and press Enter"
    chipsAbove
    [formControl]="tags"
  />`,
})
class ChipsAboveHostComponent {
  readonly tags = new FormControl<readonly string[]>([]);
}

/** Each input with the text of the labels that name it, as `getByLabelText` finds it. */
const labelledInputs = (root: HTMLElement) =>
  [...root.querySelectorAll('input')].map((input) => ({
    id: input.id,
    labels: [...(input.labels ?? [])].map((label) => label.textContent?.trim()),
  }));

describe('NxsTagInputComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let suggestTags: ReturnType<typeof vi.fn>;
  let announce: ReturnType<typeof vi.fn>;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const input = (): HTMLInputElement => root().querySelector('input') as HTMLInputElement;
  const options = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('mat-option')];
  const optionTexts = (): string[] => options().map((option) => option.textContent?.trim() ?? '');
  const chips = (): string[] =>
    [...root().querySelectorAll('mat-chip-row')].map(
      (chip) => chip.querySelector('.mat-mdc-chip-action-label')?.textContent?.trim() ?? '',
    );

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function type(value: string): Promise<void> {
    input().focus();
    input().value = value;
    input().dispatchEvent(new Event('input'));
    await render();
    vi.advanceTimersByTime(NXS_SEARCH_DEBOUNCE_MS);
    await render();
  }

  async function press(keyCode: number, key: string): Promise<void> {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'keyCode', { get: () => keyCode });
    input().dispatchEvent(event);
    await render();
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    suggestTags = vi.fn(() => of(['contract', 'claims']));
    announce = vi.fn(() => Promise.resolve());
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: TagService, useValue: { suggestTags } },
        { provide: LiveAnnouncer, useValue: { announce } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  afterEach(() => vi.useRealTimers());

  it('is named by its label, through an id of its own', () => {
    expect(labelledInputs(root())).toEqual([
      { id: expect.stringMatching(/^nxs-tag-input-\d+$/), labels: ['Tags'] },
    ]);
  });

  it('suggests existing tags from the first character, as Web UI does', async () => {
    await type('c');
    expect(suggestTags).toHaveBeenCalledExactlyOnceWith('c');
    expect(optionTexts()).toEqual(['contract', 'claims', 'Add “c”']);
    expect(announce).toHaveBeenLastCalledWith('2 results', 'polite');
  });

  it('adds a suggestion chosen as a chip', async () => {
    await type('con');
    options()
      .find((option) => option.getAttribute('data-tag') === 'contract')
      ?.click();
    await render();
    expect(host.tags.value).toEqual(['contract']);
    expect(chips()).toEqual(['contract']);
    expect(input().value).toBe('');
  });

  it('adds what was typed with Enter, or with a comma', async () => {
    await type('urgent ');
    await press(ENTER, 'Enter');
    await type('q4');
    await press(COMMA, ',');
    expect(host.tags.value).toEqual(['urgent', 'q4']);
  });

  it('offers to add a tag no document has yet, and adds it from that entry', async () => {
    suggestTags.mockReturnValue(of([]));
    await type('renewal');
    expect(optionTexts()).toEqual(['Add “renewal”']);
    options()[0].click();
    await render();
    expect(host.tags.value).toEqual(['renewal']);
  });

  it('adds nothing new when new tags are not allowed', async () => {
    host.allowNew.set(false);
    suggestTags.mockReturnValue(of([]));
    await type('renewal');
    expect(optionTexts()).toEqual(['No results']);
    await press(ENTER, 'Enter');
    expect(host.tags.value).toEqual([]);
  });

  it('does not add a tag twice, whatever its case, nor suggest one it holds', async () => {
    host.tags.setValue(['Contract']);
    await render();
    await type('contract');
    await press(ENTER, 'Enter');
    expect(host.tags.value).toEqual(['Contract']);
    await type('c');
    expect(optionTexts()).toEqual(['claims', 'Add “c”']);
  });

  it('puts a long tag in a truncating span and keeps it whole in the title and the remove name', async () => {
    const long = 'whatthesiegeofgondorteachesusaboutawssqs';
    host.tags.setValue([long]);
    await render();

    const chip = root().querySelector('mat-chip-row') as HTMLElement;
    // The span the picker styles to end in an ellipsis inside a narrow panel (NXSAT-912 ST7).
    expect(
      chip.querySelector('.mat-mdc-chip-action-label .nxs-picker__chip-text')?.textContent,
    ).toBe(long);
    expect(chip.getAttribute('title')).toBe(long);
    expect(chip.querySelector('[matChipRemove]')?.getAttribute('aria-label')).toBe(
      `Remove ${long}`,
    );
  });

  it('keeps its input outside the chip grid, which may hold only rows (axe aria-required-children)', async () => {
    host.tags.setValue(['contract']);
    await render();
    const grid = root().querySelector('mat-chip-grid');
    expect(grid?.getAttribute('role')).toBe('grid');
    expect(grid?.querySelector('input')).toBeNull();
    expect(input().previousElementSibling).toBe(grid);
  });

  it('removes a tag with its named button', async () => {
    host.tags.setValue(['contract', 'claims']);
    await render();
    const remove = root().querySelector<HTMLButtonElement>(
      'mat-chip-row[data-tag="contract"] button[matChipRemove]',
    );
    expect(remove?.getAttribute('aria-label')).toBe('Remove contract');
    remove?.click();
    await render();
    expect(host.tags.value).toEqual(['claims']);
  });

  it('says the search failed, and still adds what was typed', async () => {
    suggestTags.mockReturnValue(throwError(() => ({ status: 500 })));
    await type('urgent');
    expect(optionTexts()).toEqual(['Search failed. Try again.', 'Add “urgent”']);
    await press(ENTER, 'Enter');
    expect(host.tags.value).toEqual(['urgent']);
  });

  it('shows the form’s required error once the user has left the field empty', async () => {
    input().dispatchEvent(new Event('blur'));
    await render();
    expect(root().querySelector('mat-error')?.textContent?.trim()).toBe('Required');
  });
});

describe('NxsTagInputComponent, twice in a form', () => {
  describe('chipsAbove (the prototype’s properties panel)', () => {
    let above: ComponentFixture<ChipsAboveHostComponent>;
    const aboveRoot = (): HTMLElement => above.nativeElement as HTMLElement;
    const field = (): HTMLInputElement => aboveRoot().querySelector('input') as HTMLInputElement;

    async function settle(): Promise<void> {
      above.detectChanges();
      await above.whenStable();
    }

    beforeEach(async () => {
      above = TestBed.createComponent(ChipsAboveHostComponent);
      await settle();
    });

    it('keeps focus in the list when a tag is removed, then on the field once none is left', async () => {
      document.body.appendChild(aboveRoot());
      above.componentInstance.tags.setValue(['legal', 'brand', 'q4']);
      await settle();
      const removes = (): HTMLButtonElement[] => [
        ...aboveRoot().querySelectorAll<HTMLButtonElement>('.nxs-picker__above-remove'),
      ];
      const press = async (index: number) => {
        removes()[index].focus();
        removes()[index].click();
        await settle();
      };
      await press(1);
      expect(above.componentInstance.tags.value).toEqual(['legal', 'q4']);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove q4');
      await press(1);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove legal');
      await press(0);
      expect(document.activeElement).toBe(field());
      aboveRoot().remove();
    });

    it('lists the tags above a plain field with its hint, and draws no chip grid', async () => {
      above.componentInstance.tags.setValue(['legal', 'brand']);
      await settle();
      expect(
        [...aboveRoot().querySelectorAll('.nxs-picker__above-chip')].map((li) =>
          li.textContent?.trim(),
        ),
      ).toEqual(['legal', 'brand']);
      expect(aboveRoot().querySelector('mat-chip-grid')).toBeNull();
      expect(field().placeholder).toBe('Type a tag and press Enter');
      expect(field().labels?.[0]?.textContent?.trim()).toBe('Add a tag');
    });

    it('draws no list while there is no tag', () => {
      expect(aboveRoot().querySelector('.nxs-picker__above')).toBeNull();
    });

    it('adds what was typed with Enter or a comma, and removes a tag with its named button', async () => {
      for (const [value, key] of [
        ['urgent', 'Enter'],
        ['q4', ','],
      ]) {
        field().value = value;
        field().dispatchEvent(new Event('input'));
        field().dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
        await settle();
      }
      expect(above.componentInstance.tags.value).toEqual(['urgent', 'q4']);
      expect(field().value).toBe('');

      const remove = aboveRoot().querySelector<HTMLButtonElement>(
        '.nxs-picker__above-chip[data-tag="urgent"] .nxs-picker__above-remove',
      );
      expect(remove?.getAttribute('aria-label')).toBe('Remove urgent');
      remove?.click();
      await settle();
      expect(above.componentInstance.tags.value).toEqual(['q4']);
    });

    it('adds nothing while an input method is composing, or with a modifier held', async () => {
      field().value = '東京';
      field().dispatchEvent(new Event('input'));
      for (const init of [
        { key: 'Enter', isComposing: true },
        { key: 'Enter', metaKey: true },
        { key: ',', ctrlKey: true },
      ]) {
        const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
        field().dispatchEvent(event);
        await settle();
        expect(event.defaultPrevented).toBe(false);
      }
      expect(above.componentInstance.tags.value).toEqual([]);
      expect(field().value).toBe('東京');
    });
  });

  it('gives each field its own id, so each label names its own input', async () => {
    await TestBed.configureTestingModule({
      imports: [TwoFieldsComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: TagService, useValue: { suggestTags: () => of([]) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TwoFieldsComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const fields = labelledInputs(fixture.nativeElement as HTMLElement);
    expect(fields.map(({ labels }) => labels)).toEqual([['Tags'], ['Keywords']]);
    expect(new Set(fields.map(({ id }) => id)).size).toBe(2);
  });
});
