import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FieldErrorComponent } from './field-error.component';

describe('FieldErrorComponent', () => {
  async function render(message: string) {
    await TestBed.configureTestingModule({
      imports: [FieldErrorComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(FieldErrorComponent);
    fixture.componentRef.setInput('message', message);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('says the reason as an alert, with the error icon before it', async () => {
    const { el } = await render('Enter a name for the collection.');

    expect(el.querySelector('[role="alert"]')?.textContent).toBe(
      'Enter a name for the collection.',
    );
    expect(el.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws nothing without a reason, and keeps its line so nothing moves', async () => {
    const { fixture, el } = await render('');

    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('mat-icon')).toBeNull();

    fixture.componentRef.setInput('message', 'Too long.');
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('Too long.');
  });
});
