import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { BackTitleComponent } from './back-title.component';

describe('BackTitleComponent', () => {
  it('names the screen, names where the arrow goes, and says back when it is pressed', async () => {
    await TestBed.configureTestingModule({
      imports: [BackTitleComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(BackTitleComponent);
    fixture.componentRef.setInput('title', 'Permissions');
    fixture.componentRef.setInput('backLabel', 'Back to “Brand assets”');
    const back = vi.fn();
    fixture.componentInstance.back.subscribe(back);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[role="heading"]')?.textContent?.trim()).toBe('Permissions');
    const button = el.querySelector('button') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Back to “Brand assets”');
    button.click();
    expect(back).toHaveBeenCalledTimes(1);
  });
});
