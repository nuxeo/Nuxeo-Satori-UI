import { Component, forwardRef, input, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import {
  NxsDateInputComponent,
  NxsVocabularySelectComponent,
} from '@nuxeo/satori-platform/components';
import type { NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

import { CollectionDetailsComponent } from './collection-details.component';

/** A form control that holds a value and nothing else, in place of the directory-backed ones. */
function control(selector: string) {
  @Component({
    selector,
    standalone: true,
    template: '',
    providers: [{ provide: NG_VALUE_ACCESSOR, multi: true, useExisting: forwardRef(() => Stub) }],
  })
  class Stub implements ControlValueAccessor {
    readonly label = input('');
    readonly directory = input('');
    readonly multiple = input(false);
    value: unknown = null;
    writeValue(value: unknown): void {
      this.value = value;
    }
    registerOnChange(): void {
      /* not needed */
    }
    registerOnTouched(): void {
      /* not needed */
    }
  }
  return Stub;
}

const DOC = {
  uid: 'c-1',
  title: 'Event photos',
  type: 'Collection',
  properties: {
    'dc:creator': 'alice',
    'dc:created': '2026-10-09T10:00:00.000Z',
    'dc:modified': '2026-12-07T10:00:00.000Z',
    'dc:description': 'Photos from the launch',
    'dc:nature': null,
    'dc:subjects': ['sciences', 'art'],
    'dc:coverage': null,
    'dc:expired': '2027-01-15T00:00:00.000Z',
  },
} as unknown as NuxeoDocument;

describe('CollectionDetailsComponent', () => {
  let fixture: ComponentFixture<CollectionDetailsComponent>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (section: number): Record<string, string> =>
    Object.fromEntries(
      [...el().querySelectorAll('section')[section].querySelectorAll('dl > div')].map((row) => [
        row.querySelector('dt')?.textContent?.trim() ?? '',
        row.querySelector('dd')?.textContent?.trim() ?? '',
      ]),
    );
  const button = (label: string): HTMLButtonElement | undefined =>
    [...el().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    );

  async function render(inputs: Record<string, unknown> = {}): Promise<void> {
    fixture = TestBed.createComponent(CollectionDetailsComponent);
    fixture.componentRef.setInput('document', DOC);
    fixture.componentRef.setInput('name', 'Event photos');
    fixture.componentRef.setInput('itemsLabel', '4 items');
    fixture.componentRef.setInput('currentUser', 'alice');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), CollectionDetailsComponent],
      providers: [provideZonelessChangeDetection()],
    })
      .overrideComponent(CollectionDetailsComponent, {
        remove: { imports: [NxsVocabularySelectComponent, NxsDateInputComponent] },
        add: { imports: [control('nxs-vocabulary-select'), control('nxs-date-input')] },
      })
      .compileComponents();
  });

  it('names the collection and says what only the page knows', async () => {
    await render({ sharedWith: '', locked: true, lockedBy: 'alice', following: true });

    expect(el().querySelector('.details__title')?.textContent?.trim()).toBe('Event photos');
    expect(rows(0)).toEqual({
      Owner: 'You',
      Created: 'October 9, 2026',
      'Last modified': 'December 7, 2026',
      Items: '4 items',
      'Shared with': 'Only you',
      Locked: 'Yes, by you',
      Notifications: 'Following',
    });
  });

  it('names who locked it when it was someone else, and who it is shared with', async () => {
    await render({ sharedWith: 'Marketing team', locked: true, lockedBy: 'bob' });

    expect(rows(0)['Shared with']).toBe('Marketing team');
    expect(rows(0)['Locked']).toBe('Yes, by bob');
  });

  it('shows the Dublin Core fields, a dash where one is empty', async () => {
    await render();

    expect(rows(1)).toEqual({
      Description: 'Photos from the launch',
      Nature: '—',
      Subjects: 'sciences, art',
      Coverage: '—',
      Expires: 'January 15, 2027',
    });
  });

  it('turns the fields into inputs on Edit, with Cancel and Save in its place', async () => {
    await render();
    button('Edit')?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.editing()).toBe(true);
    expect(el().querySelector('form textarea')).not.toBeNull();
    expect(button('Edit')).toBeUndefined();
    expect(button('Cancel')).toBeDefined();
    expect(button('Save')).toBeDefined();
  });

  it('opens already editing when the page asks, with the fields holding what is stored', async () => {
    await render({ editing: true });

    expect((el().querySelector('textarea') as HTMLTextAreaElement).value).toBe(
      'Photos from the launch',
    );
  });

  it('says what to write on Save, and nothing on Cancel', async () => {
    await render({ editing: true });
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const area = el().querySelector('textarea') as HTMLTextAreaElement;
    area.value = '  New description ';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    button('Save')?.click();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved.mock.calls[0][0]).toMatchObject({
      'dc:description': 'New description',
      'dc:subjects': ['sciences', 'art'],
      // The stored instant, written back unmoved, because the day was not touched.
      'dc:expired': '2027-01-15T00:00:00.000Z',
    });

    button('Cancel')?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.editing()).toBe(false);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('waits while a save is on its way', async () => {
    await render({ editing: true, saving: true });

    expect(button('Save')?.disabled).toBe(true);
    expect(button('Cancel')?.disabled).toBe(true);
  });

  it('holds the description still while a save is on its way', async () => {
    await render({ editing: true, saving: true });

    const textarea = el().querySelector<HTMLTextAreaElement>('textarea');
    expect(textarea?.disabled).toBe(true);
  });

  it('puts focus back on Edit when the editor closes', async () => {
    await render({ editing: true });
    button('Cancel')?.focus();

    button('Cancel')?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));

    expect(document.activeElement).toBe(button('Edit'));
  });

  it('offers no Edit when the person may not change the collection, and says "Changes saved" after one', async () => {
    await render({ editable: false });
    expect(button('Edit')).toBeUndefined();

    fixture.componentRef.setInput('savedNote', true);
    fixture.detectChanges();
    expect(el().querySelector('[role="status"]')?.textContent?.trim()).toBe('Changes saved');
  });

  it('says when it was closed', async () => {
    await render();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    (el().querySelector('.details__close') as HTMLButtonElement).click();

    expect(closed).toHaveBeenCalledTimes(1);
  });

  describe('when the collection holds little', () => {
    const bare = { uid: 'c-2', title: 'Bare', type: 'Collection' } as NuxeoDocument;

    it('says "You" for a collection with no creator, dashes for dates it does not have', async () => {
      await render({ document: bare, currentUser: '' });

      expect(rows(0)['Owner']).toBe('You');
      expect(rows(0)['Created']).toBe('—');
      expect(rows(0)['Last modified']).toBe('—');
      expect(rows(1)).toEqual({
        Description: '—',
        Nature: '—',
        Subjects: '—',
        Coverage: '—',
        Expires: '—',
      });
    });

    it('falls back to the document’s own last-modified date', async () => {
      await render({
        document: { ...bare, lastModified: '2026-11-02T10:00:00.000Z' } as NuxeoDocument,
      });

      expect(rows(0)['Last modified']).toBe('November 2, 2026');
    });

    it('names the creator when it is somebody else', async () => {
      await render({
        document: { ...bare, properties: { 'dc:creator': 'bob' } } as unknown as NuxeoDocument,
        currentUser: 'alice',
      });

      expect(rows(0)['Owner']).toBe('bob');
    });

    it('draws nothing it can name with no document at all', async () => {
      await render({ document: null });

      expect(rows(0)['Owner']).toBe('You');
    });

    it('opens the fields empty, and writes nulls and no subjects when they stay empty', async () => {
      await render({ document: bare, editing: true });
      const saved = vi.fn();
      fixture.componentInstance.saved.subscribe(saved);

      button('Save')?.click();

      expect(saved).toHaveBeenCalledWith({
        'dc:description': null,
        'dc:nature': null,
        'dc:subjects': [],
        'dc:coverage': null,
        'dc:expired': null,
      });
    });

    it('will not save a date that is not a date', async () => {
      await render({ editing: true });
      const saved = vi.fn();
      fixture.componentInstance.saved.subscribe(saved);
      (fixture.componentInstance as unknown as { expires: { set(value: Date): void } }).expires.set(
        new Date('not a date'),
      );
      fixture.detectChanges();

      button('Save')?.click();

      expect(saved).not.toHaveBeenCalled();
    });
  });
});
