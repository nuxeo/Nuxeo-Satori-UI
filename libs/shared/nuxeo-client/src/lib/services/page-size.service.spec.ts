import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, PageSizeService } from './page-size.service';

describe('PageSizeService', () => {
  let service: PageSizeService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(PageSizeService);
  });

  it('starts at 50, and offers 25, 50 and 100', () => {
    expect(service.size()).toBe(DEFAULT_PAGE_SIZE);
    expect(DEFAULT_PAGE_SIZE).toBe(50);
    expect(service.options).toEqual(PAGE_SIZE_OPTIONS);
    expect(PAGE_SIZE_OPTIONS).toEqual([25, 50, 100]);
  });

  it('is one setting for everything that injects it', () => {
    service.set(100);

    expect(TestBed.inject(PageSizeService).size()).toBe(100);
  });

  it('takes a whole number from a two-way binding as well', () => {
    service.size.set(25);

    expect(service.size()).toBe(25);
  });

  it('ignores a size that is not a whole number of at least 1', () => {
    service.set(25);
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) service.set(bad);

    expect(service.size()).toBe(25);
  });

  it('floors a fraction', () => {
    service.set(40.9);

    expect(service.size()).toBe(40);
  });
});
