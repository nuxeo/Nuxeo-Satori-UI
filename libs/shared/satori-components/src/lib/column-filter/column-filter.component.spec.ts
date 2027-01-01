import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';

import { NxsDateInputComponent } from '../date-input/date-input.component';
import { provideNxsComponents } from '../provide-nxs-components';
import { NxsColumnFilterComponent } from './column-filter.component';
import type {
  NxsColumnFilterDefinition,
  NxsColumnFilterOption,
  NxsColumnFilterValue,
} from './column-filter.model';

const TEXT: NxsColumnFilterDefinition = {
  key: 'title',
  kind: 'text',
  title: 'Name',
  fieldLabel: 'Enter the name',
};
const LIST: NxsColumnFilterDefinition = { key: 'type', kind: 'options', title: 'Type' };
const SEARCHABLE: NxsColumnFilterDefinition = { ...LIST, searchable: true };
const DATES: NxsColumnFilterDefinition = { key: 'created', kind: 'date-range', title: 'Created' };

const OPTIONS: readonly NxsColumnFilterOption[] = [
  { value: 'File', label: 'File' },
  { value: 'Folder', label: 'Folder' },
  { value: 'Note', label: 'Note' },
];

@Component({
  standalone: true,
  imports: [NxsColumnFilterComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <nxs-column-filter
      [definition]="definition()"
      [value]="value()"
      [options]="options()"
      [loading]="loading()"
      [failed]="failed()"
      (apply)="applied.push($event)"
      (clear)="cleared = cleared + 1"
      (dismiss)="dismissed = dismissed + 1"
    />
  `,
})
class HostComponent {
  readonly definition = signal<NxsColumnFilterDefinition>(TEXT);
  readonly value = signal<NxsColumnFilterValue | null>(null);
  readonly options = signal<readonly NxsColumnFilterOption[]>(OPTIONS);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly applied: (NxsColumnFilterValue | null)[] = [];
  cleared = 0;
  dismissed = 0;
}

describe('NxsColumnFilterComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }
  async function open(
    definition: NxsColumnFilterDefinition,
    value: NxsColumnFilterValue | null = null,
  ): Promise<void> {
    host.definition.set(definition);
    host.value.set(value);
    await render();
  }
  const button = (text: string): HTMLButtonElement => {
    const match = [...el().querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === text,
    );
    if (!match) throw new Error(`no button reading ${text}`);
    return match as HTMLButtonElement;
  };
  const checkbox = (label: string): HTMLInputElement => {
    const option = [...el().querySelectorAll('mat-checkbox')].find(
      (node) => node.textContent?.trim() === label,
    );
    const input = option?.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    if (!input) throw new Error(`no checkbox labelled ${label}`);
    return input;
  };
  const textInput = (): HTMLInputElement =>
    el().querySelector('input[type="text"]') as HTMLInputElement;
  async function type(input: HTMLInputElement, text: string): Promise<void> {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await render();
  }
  const shown = (): string[] =>
    [...el().querySelectorAll('mat-checkbox')].map((node) => node.textContent?.trim() ?? '');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideNxsComponents(),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    await render();
  });

  afterEach(() => fixture.nativeElement.remove());

  it('is a dialog named by its title, with Clear and Apply', () => {
    const dialog = el().querySelector('[role="dialog"]') as HTMLElement;
    const heading = el().querySelector('.nxs-column-filter__title') as HTMLElement;
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(heading.textContent?.trim()).toBe('Name');
    expect(heading.getAttribute('role')).toBe('heading');
    expect(button('Clear')).toBeTruthy();
    expect(button('Apply')).toBeTruthy();
  });

  describe('a text filter with no field label of its own', () => {
    it('names the field after the title of the filter, so the text box is not unnamed', async () => {
      await open({ key: 'title', kind: 'text', title: 'Name' });
      expect(el().querySelector('mat-label')?.textContent?.trim()).toBe('Name');
    });
  });

  describe('a text filter', () => {
    it('labels its field and takes focus on it', () => {
      expect(el().querySelector('mat-label')?.textContent?.trim()).toBe('Enter the name');
      expect(document.activeElement).toBe(textInput());
    });

    it('starts from the applied text', async () => {
      await open(TEXT, 'invoice');
      expect(textInput().value).toBe('invoice');
    });

    it('applies the trimmed text', async () => {
      await type(textInput(), '  invoice ');
      button('Apply').click();
      expect(host.applied).toEqual(['invoice']);
    });

    it('applies nothing for blank text, so the filter is dropped', async () => {
      await type(textInput(), '   ');
      button('Apply').click();
      expect(host.applied).toEqual([null]);
    });

    it('does not apply on the Enter that confirms an input-method candidate', async () => {
      await type(textInput(), 'にほん');
      const composing = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        isComposing: true,
      });
      textInput().dispatchEvent(composing);
      await render();
      expect(host.applied).toEqual([]);
      expect(composing.defaultPrevented).toBe(false);

      // The Enter after the candidate is confirmed does apply.
      textInput().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await render();
      expect(host.applied).toEqual(['にほん']);
    });

    it('applies on Enter', async () => {
      await type(textInput(), 'plan');
      textInput().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await render();
      expect(host.applied).toEqual(['plan']);
    });
  });

  describe('a checkbox-list filter', () => {
    beforeEach(() => open(LIST));

    it('lists the options in order, none ticked', () => {
      expect(shown()).toEqual(['File', 'Folder', 'Note']);
      expect(checkbox('Note').checked).toBe(false);
    });

    it('starts from the applied choices', async () => {
      await open(LIST, ['Folder']);
      expect(checkbox('Folder').checked).toBe(true);
      expect(checkbox('File').checked).toBe(false);
    });

    it('applies the ticked values', async () => {
      checkbox('Note').click();
      checkbox('File').click();
      await render();
      button('Apply').click();
      expect(host.applied).toEqual([['Note', 'File']]);
    });

    it('lets a ticked option be unticked', async () => {
      checkbox('Note').click();
      await render();
      checkbox('Note').click();
      await render();
      button('Apply').click();
      expect(host.applied).toEqual([null]);
    });

    it('has no search field unless asked for', () => {
      expect(textInput()).toBeNull();
    });

    it('says when it is loading, and when there is nothing to choose', async () => {
      host.options.set([]);
      host.loading.set(true);
      await render();
      expect(el().querySelector('.nxs-column-filter__note')?.textContent?.trim()).toBe(
        'Loading options…',
      );
      host.loading.set(false);
      await render();
      expect(el().querySelector('.nxs-column-filter__note')?.textContent?.trim()).toBe(
        'No options.',
      );
    });

    it('says when the options could not be loaded', async () => {
      host.options.set([]);
      host.failed.set(true);
      await render();
      expect(el().querySelector('.nxs-column-filter__note')?.textContent?.trim()).toBe(
        'The options could not be loaded.',
      );
    });
  });

  describe('a searchable checkbox list', () => {
    beforeEach(() => open(SEARCHABLE));

    it('narrows the options to those holding the text, ignoring case', async () => {
      await type(textInput(), 'FOL');
      expect(shown()).toEqual(['Folder']);
    });

    it('keeps a tick made before the list was narrowed', async () => {
      checkbox('Note').click();
      await render();
      await type(textInput(), 'fi');
      await type(textInput(), '');
      expect(checkbox('Note').checked).toBe(true);
    });
  });

  describe('a date-range filter', () => {
    beforeEach(() => open(DATES));

    const dateFields = (): NxsDateInputComponent[] =>
      fixture.debugElement
        .queryAll(By.directive(NxsDateInputComponent))
        .map((node) => node.componentInstance as NxsDateInputComponent);

    it('offers From and To', () => {
      expect(dateFields().map((field) => field.label())).toEqual(['From', 'To']);
    });

    it('starts from the applied range', async () => {
      await open(DATES, { from: '2026-01-02', to: '2026-03-04' });
      expect(dateFields()[0].value()).toEqual(new Date(2026, 0, 2));
      expect(dateFields()[1].value()).toEqual(new Date(2026, 2, 4));
    });

    it('keeps the box open, applying nothing, while a date field holds text that is not a date', async () => {
      dateFields()[1].value.set(new Date(2026, 2, 4));
      await render();
      const from = fixture.nativeElement.querySelectorAll(
        'nxs-date-input input',
      )[0] as HTMLInputElement;
      from.value = 'not a date';
      from.dispatchEvent(new Event('input', { bubbles: true }));
      await render();
      expect(dateFields()[0].invalid()).toBe(true);

      button('Apply').click();
      await render();

      // Not the range with an open start, and not the filter dropped: nothing happens.
      expect(host.applied).toEqual([]);
      expect(host.dismissed).toBe(0);

      // Corrected, it applies.
      from.value = '';
      from.dispatchEvent(new Event('input', { bubbles: true }));
      await render();
      button('Apply').click();
      expect(host.applied).toEqual([{ from: null, to: '2026-03-04' }]);
    });

    it('applies the range as ISO days', async () => {
      dateFields()[0].value.set(new Date(2026, 0, 2));
      dateFields()[1].value.set(new Date(2026, 2, 4));
      await render();
      button('Apply').click();
      expect(host.applied).toEqual([{ from: '2026-01-02', to: '2026-03-04' }]);
    });

    it('applies a range open at one end', async () => {
      dateFields()[0].value.set(new Date(2026, 0, 2));
      await render();
      button('Apply').click();
      expect(host.applied).toEqual([{ from: '2026-01-02', to: null }]);
    });

    it('reads a range that ends before it starts as the single day it starts', async () => {
      dateFields()[0].value.set(new Date(2026, 5, 10));
      dateFields()[1].value.set(new Date(2026, 5, 1));
      await render();
      button('Apply').click();
      expect(host.applied).toEqual([{ from: '2026-06-10', to: '2026-06-10' }]);
    });

    it('applies nothing for an empty range', async () => {
      button('Apply').click();
      expect(host.applied).toEqual([null]);
    });

    it('ignores a value that is not a range', async () => {
      await open(DATES, 'oops');
      expect(dateFields()[0].value()).toBeNull();
    });
  });

  it('asks the host to drop the filter on Clear', () => {
    button('Clear').click();
    expect(host.cleared).toBe(1);
    expect(host.applied).toEqual([]);
  });

  it('closes from its close button', () => {
    (el().querySelector('button[aria-label="Close"]') as HTMLButtonElement).click();
    expect(host.dismissed).toBe(1);
  });

  it('closes on Escape, and keeps Escape from reaching the page', async () => {
    let bubbled = false;
    el().addEventListener('keydown', () => {
      bubbled = true;
    });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    textInput().dispatchEvent(event);
    await render();
    expect(host.dismissed).toBe(1);
    expect(event.defaultPrevented).toBe(true);
    expect(bubbled).toBe(false);
  });

  it('leaves an Escape that cancels an input-method candidate alone', async () => {
    const composing = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    textInput().dispatchEvent(composing);
    await render();
    expect(host.dismissed).toBe(0);
    expect(composing.defaultPrevented).toBe(false);
  });

  it('leaves an Escape a child already used, such as a calendar closing', async () => {
    const used = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    used.preventDefault();
    textInput().dispatchEvent(used);
    await render();
    expect(host.dismissed).toBe(0);
  });
});
