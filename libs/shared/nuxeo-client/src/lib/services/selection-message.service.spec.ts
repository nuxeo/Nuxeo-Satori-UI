import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { SelectionMessageService } from './selection-message.service';

describe('SelectionMessageService', () => {
  it('starts with nothing to say, so the selection bar shows its own count', () => {
    expect(TestBed.inject(SelectionMessageService).message()).toBeNull();
  });

  it('is one message for everything that injects it', () => {
    TestBed.inject(SelectionMessageService).message.set('All 26 items selected across 2 pages.');

    expect(TestBed.inject(SelectionMessageService).message()).toBe(
      'All 26 items selected across 2 pages.',
    );
  });
});
