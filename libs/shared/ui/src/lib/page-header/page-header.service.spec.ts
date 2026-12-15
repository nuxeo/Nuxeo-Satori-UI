import { TestBed } from '@angular/core/testing';
import { Component, signal, type TemplateRef } from '@angular/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { PageHeaderService, bindPageHeader } from './page-header.service';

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

describe('PageHeaderService actions', () => {
  const first = {} as TemplateRef<unknown>;
  const second = {} as TemplateRef<unknown>;

  it('keeps a page’s actions apart from its title', () => {
    const service = TestBed.inject(PageHeaderService);
    service.showActions(first);

    expect(service.actions()).toBe(first);
    expect(service.template()).toBeNull();
  });

  it('does not let a page that is leaving clear the actions of the page that replaced it', () => {
    const service = TestBed.inject(PageHeaderService);
    service.showActions(first);
    service.showActions(second);
    service.clearActions(first);

    expect(service.actions()).toBe(second);
  });
});

describe('bindPageHeader', () => {
  const title = {} as TemplateRef<unknown>;
  const actions = {} as TemplateRef<unknown>;
  const titleSignal = signal<TemplateRef<unknown> | undefined>(title);
  const actionsSignal = signal<TemplateRef<unknown> | undefined>(actions);

  @Component({ selector: 'lib-bound-page', standalone: true, template: '' })
  class BoundPage {
    constructor() {
      bindPageHeader({ title: titleSignal, actions: actionsSignal });
    }
  }

  it('shows the page’s templates, and takes each back when it goes or is gone', async () => {
    const service = TestBed.inject(PageHeaderService);
    const fixture = TestBed.createComponent(BoundPage);
    fixture.detectChanges();

    expect(service.template()).toBe(title);
    expect(service.actions()).toBe(actions);

    actionsSignal.set(undefined);
    fixture.detectChanges();
    expect(service.actions()).toBeNull();
    expect(service.template()).toBe(title);

    fixture.destroy();
    expect(service.template()).toBeNull();
  });
});

describe('PageHeaderService selection', () => {
  it('leaves the shell’s selection bar alone until a page takes the selection over', () => {
    const service = TestBed.inject(PageHeaderService);
    expect(service.ownsSelection()).toBe(false);

    const release = service.claimSelection();
    expect(service.ownsSelection()).toBe(true);

    release();
    release();
    expect(service.ownsSelection()).toBe(false);
  });

  it('gives it back when the page that bound it goes', () => {
    @Component({ selector: 'lib-owner', standalone: true, template: '' })
    class Owner {
      constructor() {
        bindPageHeader({ ownsSelection: true });
      }
    }
    const service = TestBed.inject(PageHeaderService);
    const fixture = TestBed.createComponent(Owner);
    fixture.detectChanges();
    expect(service.ownsSelection()).toBe(true);

    fixture.destroy();
    expect(service.ownsSelection()).toBe(false);
  });
});

describe('bindPageHeader with only a title', () => {
  it('leaves the actions and the selection to the shell, and gives the title back', () => {
    const title = {} as TemplateRef<unknown>;
    const titleSignal = signal<TemplateRef<unknown> | undefined>(title);

    @Component({ selector: 'lib-title-only', standalone: true, template: '' })
    class TitleOnly {
      constructor() {
        bindPageHeader({ title: titleSignal });
      }
    }
    const service = TestBed.inject(PageHeaderService);
    const fixture = TestBed.createComponent(TitleOnly);
    fixture.detectChanges();

    expect(service.template()).toBe(title);
    expect(service.actions()).toBeNull();
    expect(service.ownsSelection()).toBe(false);

    titleSignal.set(undefined);
    fixture.detectChanges();
    expect(service.template()).toBeNull();
  });
});
