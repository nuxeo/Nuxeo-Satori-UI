import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PageIntroComponent } from './page-intro.component';

@Component({
  standalone: true,
  imports: [PageIntroComponent],
  template: `
    <lib-page-intro subtitle="Groups of content you have gathered.">
      <button class="info">i</button>
      <select pageIntroTools class="sort"></select>
    </lib-page-intro>
  `,
})
class Host {}

describe('PageIntroComponent', () => {
  it('puts the subtitle and what follows it at the start, and the tools at the end', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.page-intro__start .page-intro__subtitle')?.textContent).toBe(
      'Groups of content you have gathered.',
    );
    expect(el.querySelector('.page-intro__start .info')).not.toBeNull();
    expect(el.querySelector('.page-intro__tools .sort')).not.toBeNull();
  });
});
