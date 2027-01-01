import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import { SelectionMessageService, SelectionService } from '@nuxeo/satori-platform/nuxeo-client';

import { SelectionClearComponent } from './selection-clear.component';

describe('SelectionClearComponent', () => {
  async function render(message = '') {
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), SelectionClearComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(SelectionClearComponent);
    fixture.componentRef.setInput('message', message);
    fixture.detectChanges();
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      selection: TestBed.inject(SelectionService),
    };
  }

  it('still announces the count when nothing is summarised beside the button', async () => {
    const { fixture, el, selection } = await render();
    selection.toggle('a');
    selection.toggle('b');
    fixture.detectChanges();

    const status = el.querySelector('.cdk-visually-hidden[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.textContent?.trim()).not.toBe('');
  });

  it('shows nothing until something is selected', async () => {
    const { el } = await render();
    expect(el.querySelector('button')).toBeNull();
  });

  it('clears the shared selection, and goes away with it', async () => {
    const { fixture, el, selection } = await render();
    selection.toggle('a', 'Duck');
    selection.toggle('b', 'Mountains');
    fixture.detectChanges();

    const button = el.querySelector('button') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Clear selection');
    button.click();
    fixture.detectChanges();

    expect(selection.selectedCount()).toBe(0);
    expect(el.querySelector('button')).toBeNull();
  });

  it('says what is selected beside the button when the list has to', async () => {
    const { fixture, el, selection } = await render('All 124 items selected across 3 pages.');
    selection.toggle('a');
    fixture.detectChanges();

    expect(el.querySelector('[role="status"]')?.textContent).toBe(
      'All 124 items selected across 3 pages.',
    );
  });

  it('does not keep a given summary once the selection is cleared', async () => {
    const { fixture, el, selection } = await render('All 124 items selected across 3 pages.');
    selection.toggle('a');
    fixture.detectChanges();
    expect(el.querySelector('[role="status"]')).not.toBeNull();

    selection.clear();
    fixture.detectChanges();

    expect(el.querySelector('[role="status"]')).toBeNull();
    expect(el.querySelector('button')).toBeNull();
  });

  it('says what the list is doing while nothing is selected yet, and offers no Clear button', async () => {
    const { fixture, el } = await render();
    TestBed.inject(SelectionMessageService).message.set('Selecting all items…');
    fixture.detectChanges();

    expect(el.querySelector('[role="status"]')?.textContent).toBe('Selecting all items…');
    expect(el.querySelector('button')).toBeNull();
  });

  it('says what the list published about a selection across pages, when it is given no message', async () => {
    const { fixture, el, selection } = await render();
    selection.toggle('a', 'Duck');
    TestBed.inject(SelectionMessageService).message.set('All 124 items selected across 3 pages.');
    fixture.detectChanges();

    expect(el.querySelector('[role="status"]')?.textContent).toContain('across 3 pages');
  });
});
