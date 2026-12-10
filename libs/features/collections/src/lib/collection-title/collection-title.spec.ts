import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { CollectionTitleComponent } from './collection-title';

@Component({
  standalone: true,
  imports: [CollectionTitleComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <lib-collection-title
      [collectionId]="collectionId()"
      [name]="name()"
      [existingNames]="existingNames()"
      [renamable]="renamable()"
      (back)="backs = backs + 1"
      (rename)="renames.push($event)"
    />
  `,
})
class HostComponent {
  readonly collectionId = signal<string | null>('c-a');
  readonly name = signal('Brand assets 2026');
  readonly existingNames = signal<readonly string[]>(['Contract review', 'Event photos']);
  readonly renamable = signal(true);
  backs = 0;
  readonly renames: string[] = [];
}

describe('CollectionTitleComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const field = (): HTMLInputElement | null => el().querySelector('input');
  const button = (label: string): HTMLButtonElement | null =>
    el().querySelector(`button[aria-label="${label}"]`);
  const error = (): string => el().querySelector('.error')?.textContent?.trim() ?? '';

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function type(value: string): Promise<void> {
    (field() as HTMLInputElement).value = value;
    field()?.dispatchEvent(new Event('input'));
    await settle();
  }

  async function submit(): Promise<void> {
    el()
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  }

  async function startEditing(): Promise<void> {
    button('Rename collection')?.click();
    await settle();
    await new Promise((resolve) => setTimeout(resolve));
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent, testTranslateModule()],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await settle();
  });

  it('shows the name as the page’s heading, between the back arrow and the pencil', () => {
    expect(el().querySelector('[role=heading]')?.textContent?.trim()).toBe('Brand assets 2026');
    expect(el().querySelector('[role=heading]')?.getAttribute('aria-level')).toBe('1');
    expect(button('Back to all collections')).not.toBeNull();
    expect(button('Rename collection')).not.toBeNull();
  });

  it('reports the back arrow', () => {
    button('Back to all collections')?.click();
    expect(host.backs).toBe(1);
  });

  it('offers no pencil where the collection may not be renamed', async () => {
    host.renamable.set(false);
    await settle();

    expect(button('Rename collection')).toBeNull();
    expect(button('Back to all collections')).not.toBeNull();
  });

  describe('editing the name', () => {
    it('turns the name into a field holding it, limited to 120 characters', async () => {
      await startEditing();

      expect(field()?.value).toBe('Brand assets 2026');
      expect(field()?.getAttribute('maxlength')).toBe('120');
      expect(field()?.getAttribute('aria-label')).toBe('Collection name');
      expect(button('Save name')).not.toBeNull();
      expect(button('Cancel renaming')).not.toBeNull();
    });

    it('keeps the back arrow while editing', async () => {
      await startEditing();
      button('Back to all collections')?.click();
      expect(host.backs).toBe(1);
    });

    it('reports a new name, trimmed, and shows the title again', async () => {
      await startEditing();
      await type('  Brand assets 2027  ');
      await submit();

      expect(host.renames).toEqual(['Brand assets 2027']);
      expect(field()).toBeNull();
      expect(el().querySelector('[role=heading]')).not.toBeNull();
    });

    it('reports nothing when the name was left as it was, or only its case or spaces differ from itself', async () => {
      await startEditing();
      await submit();

      expect(host.renames).toEqual([]);
      expect(field()).toBeNull();
    });

    it('lets the collection keep its own name in another case', async () => {
      await startEditing();
      await type('BRAND ASSETS 2026');
      await submit();

      expect(host.renames).toEqual(['BRAND ASSETS 2026']);
    });

    it('refuses an empty name, with the reason, and stays in the field', async () => {
      await startEditing();
      await type('   ');
      await submit();

      expect(host.renames).toEqual([]);
      expect(field()).not.toBeNull();
      expect(error()).toBe('Enter a name for the collection.');
      expect(field()?.getAttribute('aria-invalid')).toBe('true');
    });

    it('refuses a name another collection has, ignoring case', async () => {
      await startEditing();
      await type('contract REVIEW');
      await submit();

      expect(host.renames).toEqual([]);
      expect(error()).toBe('A collection with this name already exists.');
    });

    it('clears the reason as soon as the name is edited', async () => {
      await startEditing();
      await type('');
      await submit();
      expect(error()).not.toBe('');

      await type('B');
      expect(error()).toBe('');
      expect(field()?.getAttribute('aria-invalid')).toBeNull();
    });

    it('closes without renaming on the cross, and on Escape', async () => {
      await startEditing();
      await type('Something else');
      button('Cancel renaming')?.click();
      await settle();
      expect(field()).toBeNull();
      expect(host.renames).toEqual([]);

      await startEditing();
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      field()?.dispatchEvent(escape);
      expect(escape.defaultPrevented).toBe(true);
      await settle();
      expect(field()).toBeNull();
      expect(host.renames).toEqual([]);
    });

    it('drops a name being typed when the page is reused for another collection', async () => {
      await startEditing();
      await type('Typed for the first');
      expect(field()).not.toBeNull();

      // Back or Forward to another collection: the same title component, another collection.
      host.collectionId.set('c-b');
      host.name.set('Another collection');
      await settle();

      expect(field()).toBeNull();
      expect(host.renames).toEqual([]);
      await startEditing();
      expect(field()?.value).toBe('Another collection');
    });

    it('starts again from the current name each time it is opened', async () => {
      await startEditing();
      await type('Abandoned');
      button('Cancel renaming')?.click();
      await settle();

      await startEditing();
      expect(field()?.value).toBe('Brand assets 2026');
    });
  });
});
