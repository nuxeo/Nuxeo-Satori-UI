import { InteractivityChecker } from '@angular/cdk/a11y';
import {
  Component,
  provideZonelessChangeDetection,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NxsColumnPickerComponent, type NxsPickableColumn } from './column-picker.component';

/**
 * jsdom lays nothing out, so CDK's checker finds no element visible and the focus trap would have
 * nothing to wrap to. This one reads the markup instead: an enabled button or input is tabbable.
 */
const markupChecker: Pick<
  InteractivityChecker,
  'isDisabled' | 'isVisible' | 'isFocusable' | 'isTabbable'
> = {
  isDisabled: (el) => el.hasAttribute('disabled'),
  isVisible: () => true,
  isFocusable: (el) => el.matches('button, input') && !el.hasAttribute('disabled'),
  isTabbable: (el) => el.matches('button, input') && !el.hasAttribute('disabled'),
};

const COLUMNS: readonly NxsPickableColumn[] = [
  { key: 'title', label: 'Title', visible: true },
  { key: 'modified', label: 'Modified', visible: true },
  { key: 'author', label: 'Author', visible: false },
  { key: 'state', label: 'State', visible: false },
];

@Component({
  standalone: true,
  imports: [NxsColumnPickerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <button type="button" class="opener" (click)="open.set(true)">Manage columns</button>
    @if (open()) {
      <nxs-column-picker
        [columns]="columns()"
        [required]="required()"
        [defaults]="defaults()"
        [searchable]="searchable()"
        (apply)="applied.push($event); open.set(false)"
        (dismiss)="dismissed = dismissed + 1; open.set(false)"
      />
    }
  `,
})
class HostComponent {
  readonly open = signal(true);
  readonly columns = signal<readonly NxsPickableColumn[]>(COLUMNS);
  readonly required = signal<readonly string[]>(['title']);
  readonly defaults = signal<readonly string[]>(['title', 'modified']);
  readonly searchable = signal(true);
  readonly applied: (readonly string[])[] = [];
  dismissed = 0;
}

describe('NxsColumnPickerComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const panel = (): HTMLElement | null => el().querySelector('[role="dialog"]');
  const checkbox = (label: string): HTMLInputElement => {
    const option = [...el().querySelectorAll('mat-checkbox')].find(
      (node) => node.textContent?.trim() === label,
    );
    const input = option?.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    if (!input) throw new Error(`no checkbox labelled ${label}`);
    return input;
  };
  const button = (text: string): HTMLButtonElement => {
    const match = [...el().querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === text,
    );
    if (!match) throw new Error(`no button reading ${text}`);
    return match as HTMLButtonElement;
  };

  async function click(target: HTMLElement): Promise<void> {
    target.click();
    await render();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: InteractivityChecker, useValue: markupChecker },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    await render();
  });

  afterEach(() => fixture.nativeElement.remove());

  it('is a modal dialog named by its heading', () => {
    const heading = el().querySelector('.nxs-column-picker__title') as HTMLElement;
    expect(panel()?.getAttribute('aria-modal')).toBe('true');
    expect(panel()?.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(heading.textContent?.trim()).toBe('Choose visible columns');
    expect(heading.getAttribute('role')).toBe('heading');
  });

  it('names the backdrop, so the way out is announced', () => {
    expect(el().querySelector('.nxs-column-picker__backdrop')?.getAttribute('aria-label')).toBe(
      'Close column picker',
    );
  });

  it('takes focus on its search field when it opens', () => {
    expect(document.activeElement).toBe(el().querySelector('input[type="text"]'));
  });

  it('takes focus itself when it has no search field', async () => {
    host.open.set(false);
    await render();
    host.searchable.set(false);
    host.open.set(true);
    await render();
    expect(el().querySelector('input[type="text"]')).toBeNull();
    expect(document.activeElement).toBe(panel());
  });

  describe('searching the columns', () => {
    const search = async (text: string): Promise<void> => {
      const input = el().querySelector('input[type="text"]') as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await render();
    };
    const shown = (): string[] =>
      [...el().querySelectorAll('mat-checkbox')].map((node) => node.textContent?.trim() ?? '');

    it('narrows the list to the columns whose name holds the text, ignoring case', async () => {
      await search('mod');
      expect(shown()).toEqual(['Modified']);
    });

    it('says so when nothing matches, and offers every column again when cleared', async () => {
      await search('zzz');
      expect(shown()).toEqual([]);
      expect(el().querySelector('.nxs-column-picker__empty')?.textContent?.trim()).toBe(
        'No columns match.',
      );
      await search('');
      expect(shown()).toEqual(['Title', 'Modified', 'Author', 'State']);
    });

    it('keeps a choice made before the list was narrowed', async () => {
      await click(checkbox('Author'));
      await search('mod');
      await search('');
      expect(checkbox('Author').checked).toBe(true);
      await click(button('Apply'));
      expect(host.applied).toEqual([['title', 'modified', 'author']]);
    });
  });

  it('says which column is always shown', () => {
    expect(el().querySelector('.nxs-column-picker__note')?.textContent?.trim()).toBe(
      'Title is always shown.',
    );
    expect(checkbox('Title').getAttribute('aria-describedby')).toBe(
      el().querySelector('.nxs-column-picker__note')?.id,
    );
  });

  it('has no note when every column can be switched off', async () => {
    host.required.set([]);
    await render();
    expect(el().querySelector('.nxs-column-picker__note')).toBeNull();
  });

  it('closes from its close button, discarding pending changes', async () => {
    await click(checkbox('Author'));
    await click(el().querySelector('button[aria-label="Close"]') as HTMLElement);
    expect(host.dismissed).toBe(1);
    expect(host.applied).toEqual([]);
  });

  describe('keeps keyboard focus inside the modal panel', () => {
    // The trap's anchors sit just outside the panel: Tab past the last control lands on the end
    // anchor, Shift+Tab before the first lands on the start anchor, and each sends focus back in.
    const anchors = (): HTMLElement[] => [
      ...el().querySelectorAll<HTMLElement>('.cdk-focus-trap-anchor'),
    ];

    it('wraps Tab from Apply to the close button', () => {
      expect(anchors()).toHaveLength(2);
      anchors()[1].focus();
      expect(document.activeElement).toBe(el().querySelector('button[aria-label="Close"]'));
    });

    it('wraps Shift+Tab from the close button to Apply', () => {
      anchors()[0].focus();
      expect(document.activeElement).toBe(button('Apply'));
    });

    it('never lets the backdrop take Tab focus from inside the panel', () => {
      const backdrop = el().querySelector('.nxs-column-picker__backdrop');
      const [start, end] = anchors();
      expect(backdrop?.compareDocumentPosition(start) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(panel()?.contains(start)).toBe(false);
      expect(panel()?.contains(end)).toBe(false);
    });
  });

  it('offers every column, checked as it is shown now', () => {
    expect(checkbox('Title').checked).toBe(true);
    expect(checkbox('Modified').checked).toBe(true);
    expect(checkbox('Author').checked).toBe(false);
    expect(checkbox('State').checked).toBe(false);
  });

  it('will not let a required column be switched off', async () => {
    expect(checkbox('Title').disabled).toBe(true);
    await click(button('Apply'));
    expect(host.applied.at(-1)).toContain('title');
  });

  it('keeps a required column even when the host passes it hidden', async () => {
    host.columns.set(COLUMNS.map((c) => (c.key === 'title' ? { ...c, visible: false } : c)));
    await render();
    expect(checkbox('Title').checked).toBe(true);
    await click(button('Apply'));
    expect(host.applied.at(-1)).toEqual(['title', 'modified']);
  });

  it('emits the chosen keys in the columns’ order, not click order', async () => {
    await click(checkbox('State'));
    await click(checkbox('Author'));
    await click(button('Apply'));
    expect(host.applied).toEqual([['title', 'modified', 'author', 'state']]);
  });

  it('removes a column the user unticks', async () => {
    await click(checkbox('Modified'));
    await click(button('Apply'));
    expect(host.applied).toEqual([['title']]);
  });

  it('resets to the host’s defaults, not to what was shown', async () => {
    host.defaults.set(['title', 'state']);
    await render();
    await click(button('Reset'));
    expect(checkbox('Modified').checked).toBe(false);
    expect(checkbox('State').checked).toBe(true);
    await click(button('Apply'));
    expect(host.applied).toEqual([['title', 'state']]);
  });

  it('discards pending changes on Escape and emits dismiss, not apply', async () => {
    await click(checkbox('Author'));
    checkbox('Author').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await render();
    expect(host.dismissed).toBe(1);
    expect(host.applied).toEqual([]);
    expect(panel()).toBeNull();
  });

  it('consumes Escape before ancestor navigation handlers run', async () => {
    let bubbled = false;
    el().addEventListener('keydown', () => {
      bubbled = true;
    });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    checkbox('Author').dispatchEvent(event);
    await render();
    expect(event.defaultPrevented).toBe(true);
    expect(bubbled).toBe(false);
    expect(host.dismissed).toBe(1);
  });

  it('ignores Escape during composition or when a child consumed it', async () => {
    checkbox('Author').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }),
    );
    const consumed = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    consumed.preventDefault();
    checkbox('Author').dispatchEvent(consumed);
    await render();
    expect(host.dismissed).toBe(0);
    expect(panel()).not.toBeNull();
  });

  it('discards pending changes on a backdrop click', async () => {
    await click(checkbox('Author'));
    await click(el().querySelector('.nxs-column-picker__backdrop') as HTMLElement);
    expect(host.dismissed).toBe(1);
    expect(host.applied).toEqual([]);
  });

  it('opens fresh from the host’s state after a discarded edit', async () => {
    await click(checkbox('Author'));
    checkbox('Author').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await render();
    host.open.set(true);
    await render();
    expect(checkbox('Author').checked).toBe(false);
  });

  it('hands focus back to the control that opened it', async () => {
    host.open.set(false);
    await render();
    const opener = el().querySelector('.opener') as HTMLButtonElement;
    opener.focus();
    host.open.set(true);
    await render();
    expect(document.activeElement).toBe(el().querySelector('input[type="text"]'));
    await click(button('Apply'));
    expect(document.activeElement).toBe(opener);
  });

  it('does not try to refocus an opener that has left the page', async () => {
    host.open.set(false);
    await render();
    const opener = el().querySelector('.opener') as HTMLButtonElement;
    opener.focus();
    host.open.set(true);
    await render();
    opener.remove();
    const focus = vi.spyOn(opener, 'focus');
    await click(button('Apply'));
    expect(focus).not.toHaveBeenCalled();
  });

  it('renders an empty list, and still applies, when there are no columns', async () => {
    host.columns.set([]);
    host.required.set([]);
    await render();
    expect(el().querySelectorAll('mat-checkbox').length).toBe(0);
    await click(button('Apply'));
    expect(host.applied).toEqual([[]]);
  });

  it('ignores a toggle on a required column', async () => {
    const picker = fixture.debugElement.children
      .map((child) => child.componentInstance)
      .find((instance) => instance instanceof NxsColumnPickerComponent) as unknown as {
      toggle(key: string): void;
    };
    picker.toggle('title');
    await render();
    await click(button('Apply'));
    expect(host.applied).toEqual([['title', 'modified']]);
  });
});
