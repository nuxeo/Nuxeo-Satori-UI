import { TestBed } from '@angular/core/testing';
import type { TemplateRef } from '@angular/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { PageHeaderService } from './page-header.service';

describe('PageHeaderService', () => {
  let service: PageHeaderService;
  const first = {} as TemplateRef<unknown>;
  const second = {} as TemplateRef<unknown>;

  beforeEach(() => {
    service = TestBed.inject(PageHeaderService);
  });

  it('shows the section’s name until a page asks for its own title', () => {
    expect(service.template()).toBeNull();
  });

  it('shows a page’s template, and takes it back when the page goes', () => {
    service.show(first);
    expect(service.template()).toBe(first);

    service.clear(first);
    expect(service.template()).toBeNull();
  });

  it('does not let a page that is leaving clear the title of the page that replaced it', () => {
    service.show(first);
    service.show(second);
    service.clear(first);

    expect(service.template()).toBe(second);
  });
});
