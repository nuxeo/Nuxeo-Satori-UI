import { signal, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';
import type { ExtensionActionDescriptor } from '@nuxeo/satori-platform/extensions';

import { BulkActionsService } from '../selection/bulk-actions.service';
import { SelectionActionsComponent } from './selection-actions.component';

const action = (
  id: string,
  extra: Partial<ExtensionActionDescriptor> = {},
): ExtensionActionDescriptor =>
  ({ id, label: id.toUpperCase(), icon: 'download', ...extra }) as ExtensionActionDescriptor;

describe('SelectionActionsComponent', () => {
  const actions = signal<readonly ExtensionActionDescriptor[]>([]);
  const run = vi.fn();
  let enabled: (a: ExtensionActionDescriptor) => boolean;

  async function render(inputs: Record<string, unknown> = {}) {
    await TestBed.configureTestingModule({
      imports: [testTranslateModule(), SelectionActionsComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: BulkActionsService,
          useValue: { actions, isEnabled: (a: ExtensionActionDescriptor) => enabled(a), run },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SelectionActionsComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    run.mockClear();
    enabled = () => true;
    actions.set([
      action('a'),
      action('b'),
      action('c'),
      action('d'),
      action('e', { icon: undefined }),
    ]);
  });

  it('shows the first few registered actions as icons and the rest behind More', async () => {
    const fixture = await render();
    const entries = fixture.componentInstance.entries();

    expect(entries.map((e) => [e.id, e.overflow])).toEqual([
      ['a', false],
      ['b', false],
      ['c', false],
      ['d', true],
      // No icon to draw, so it cannot be an icon button.
      ['e', true],
    ]);
  });

  it('takes how many show inline as an input', async () => {
    const fixture = await render({ inline: 1 });
    expect(
      fixture.componentInstance
        .entries()
        .filter((e) => !e.overflow)
        .map((e) => e.id),
    ).toEqual(['a']);
  });

  it('shows a disabled action rather than hiding it, and never runs it', async () => {
    enabled = (a) => a.id !== 'b';
    const fixture = await render();
    expect(fixture.componentInstance.entries().find((e) => e.id === 'b')?.disabled).toBe(true);
  });

  it('runs a registered action through the shared service', async () => {
    const fixture = await render();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('[data-action-id="a"]')
      ?.click();

    expect(run).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('puts the page’s own entries behind More, and says when one is chosen', async () => {
    const fixture = await render({
      extraEntries: [{ id: 'page.extra', label: 'Open original location' }],
    });
    const spy = vi.fn();
    fixture.componentInstance.extraSelected.subscribe(spy);
    const extra = fixture.componentInstance.entries().at(-1);

    expect(extra).toMatchObject({ id: 'page.extra', overflow: true });
    (fixture.componentInstance as unknown as { run(e: unknown): void }).run(extra);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: 'page.extra' }));
    expect(run).not.toHaveBeenCalled();
  });

  it('shows a page entry inline when it says so, after the registered ones in their own group', async () => {
    const fixture = await render({
      extraEntries: [
        {
          id: 'page.details',
          label: 'Show details',
          icon: 'thumbnails',
          overflow: false,
          group: 'panel',
        },
      ],
    });
    const entries = fixture.componentInstance.entries();

    expect(entries.at(-1)).toMatchObject({ id: 'page.details', overflow: false, group: 'panel' });
    expect(entries.slice(0, -1).every((e) => e.group === 'selection')).toBe(true);
  });

  it('lets an action stay inline past the first few when it says so, and the rest follow their place', async () => {
    actions.set([action('a'), action('b'), action('c'), action('d', { overflow: false })]);
    const fixture = await render({ inline: 2 });

    expect(fixture.componentInstance.entries().map((e) => [e.id, e.overflow])).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
      ['d', false],
    ]);
  });
});
