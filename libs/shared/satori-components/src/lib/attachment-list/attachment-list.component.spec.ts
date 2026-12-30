import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { By } from '@angular/platform-browser';
import { docTypeIcon } from '@nuxeo/satori-platform/nuxeo-client';

import { provideTestTranslations } from '@agentic-ui/testing/i18n';

import { type NxsAttachment, NxsAttachmentListComponent } from './attachment-list.component';

// Real catalogue, so the assertions read the English a person sees rather than keys.
provideTestTranslations();

const signed: NxsAttachment = { id: 'a', name: 'Signed copy.pdf', size: 842 * 1024 };
const exhibit: NxsAttachment = { id: 'b', name: 'Exhibit A.xlsx', size: 96 * 1024 };

describe('NxsAttachmentListComponent', () => {
  let fixture: ComponentFixture<NxsAttachmentListComponent>;
  let added: File[][];
  let removed: NxsAttachment[];
  let downloaded: NxsAttachment[];

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (): HTMLElement[] => [
    ...el().querySelectorAll<HTMLElement>('.nxs-attachment-list__row'),
  ];
  const zone = (): HTMLButtonElement | null =>
    el().querySelector<HTMLButtonElement>('.nxs-attachment-list__zone');
  const picker = (): HTMLInputElement =>
    el().querySelector('.nxs-attachment-list__input') as HTMLInputElement;

  async function render(inputs: Partial<Record<string, unknown>> = {}): Promise<void> {
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function dragEvent(type: string, files: File[], types = ['Files']): DragEvent {
    const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(event, 'dataTransfer', {
      value: { types, files, dropEffect: 'none' },
    });
    return event;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NxsAttachmentListComponent],
      providers: [provideZonelessChangeDetection()],
    });
    fixture = TestBed.createComponent(NxsAttachmentListComponent);
    added = [];
    removed = [];
    downloaded = [];
    fixture.componentInstance.filesAdded.subscribe((files) => added.push([...files]));
    fixture.componentInstance.remove.subscribe((item) => removed.push(item));
    fixture.componentInstance.download.subscribe((item) => downloaded.push(item));
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('names each attachment with its size, and its buttons after it (V2e)', async () => {
    await render({ items: [signed, exhibit] });
    expect(
      rows().map((row) => row.querySelector('.nxs-attachment-list__name')?.textContent),
    ).toEqual(['Signed copy.pdf', 'Exhibit A.xlsx']);
    expect(
      rows().map((row) => row.querySelector('.nxs-attachment-list__size')?.textContent),
    ).toEqual(['842 KB', '96 KB']);
    const [download, remove] = [...rows()[0].querySelectorAll('button')];
    expect(download.getAttribute('aria-label')).toBe('Download Signed copy.pdf');
    expect(remove.getAttribute('aria-label')).toBe('Remove Signed copy.pdf');
  });

  it('draws each file by its kind, and Remove with the close cross', async () => {
    const plain = { id: 'r', name: 'README', size: 10 };
    const unknown = { id: 'u', name: 'model.step', size: 10 };
    await render({ items: [signed, exhibit, plain, unknown] });
    const icons = fixture.debugElement
      .queryAll(By.css('.nxs-attachment-list__icon'))
      .map((icon) => (icon.componentInstance as MatIcon).svgIcon);
    // A PDF's icon for a PDF, Excel's for a spreadsheet; the generic file icon for the rest.
    expect(icons).toEqual(['pdf', 'excel', docTypeIcon('File'), docTypeIcon('File')]);
    const cross = fixture.debugElement.query(By.css('.nxs-attachment-list__remove mat-icon'));
    expect((cross.componentInstance as MatIcon).svgIcon).toBe('x_large');
  });

  it('reports Download and Remove for the row pressed', async () => {
    await render({ items: [signed, exhibit] });
    (rows()[1].querySelector('.nxs-attachment-list__download') as HTMLButtonElement).click();
    (rows()[0].querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).click();
    expect(downloaded).toEqual([exhibit]);
    expect(removed).toEqual([signed]);
  });

  it('says so when nothing is attached, and keeps the zone', async () => {
    await render({ items: [] });
    expect(rows()).toHaveLength(0);
    expect(el().querySelector('.nxs-attachment-list__empty')?.textContent?.trim()).toBe(
      'There are no attachments',
    );
    expect(zone()?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Upload attachment or drop files here',
    );
  });

  it('read-only shows the files and Download, with no zone and no Remove', async () => {
    await render({ items: [signed], readOnly: true });
    expect(rows()[0].querySelector('.nxs-attachment-list__download')).not.toBeNull();
    expect(rows()[0].querySelector('.nxs-attachment-list__remove')).toBeNull();
    expect(zone()).toBeNull();
    expect(el().querySelector('input[type="file"]')).toBeNull();
  });

  it('the zone opens the picker, and the files picked are reported once', async () => {
    await render({ items: [] });
    const click = vi.spyOn(picker(), 'click');
    zone()!.click();
    expect(click).toHaveBeenCalledTimes(1);
    const file = new File(['x'], 'note.txt');
    Object.defineProperty(picker(), 'files', { value: [file], configurable: true });
    picker().dispatchEvent(new Event('change'));
    expect(added).toEqual([[file]]);
    expect(picker().value).toBe('');
  });

  it('takes files dropped anywhere on the list, lighting the zone while they are over it', async () => {
    await render({ items: [signed] });
    const file = new File(['x'], 'photo.jpg');
    rows()[0].dispatchEvent(dragEvent('dragenter', [file]));
    await render();
    expect(zone()!.classList).toContain('nxs-attachment-list__zone--over');
    const drop = dragEvent('drop', [file]);
    rows()[0].dispatchEvent(drop);
    await render();
    expect(drop.defaultPrevented).toBe(true);
    expect(added).toEqual([[file]]);
    expect(zone()!.classList).not.toContain('nxs-attachment-list__zone--over');
  });

  it('leaves a drag of text to the browser, and takes no drop while read-only', async () => {
    await render({ items: [] });
    const text = dragEvent('drop', [], ['text/plain']);
    el().dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
    await render({ readOnly: true });
    const files = dragEvent('drop', [new File(['x'], 'a.txt')]);
    el().dispatchEvent(files);
    expect(files.defaultPrevented).toBe(false);
    expect(added).toEqual([]);
  });

  it('while busy, Download, Remove and the zone wait and a drop is not taken', async () => {
    await render({ items: [signed], busy: true });
    expect(
      (rows()[0].querySelector('.nxs-attachment-list__remove') as HTMLButtonElement).disabled,
    ).toBe(true);
    // A write in flight can move the files a row's position names.
    expect(
      (rows()[0].querySelector('.nxs-attachment-list__download') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(zone()!.disabled).toBe(true);
    const drop = dragEvent('drop', [new File(['x'], 'a.txt')]);
    el().dispatchEvent(drop);
    expect(added).toEqual([]);
  });

  it('puts the error on the zone, announced and described by it', async () => {
    await render({ items: [] });
    const alert = el().querySelector('[role="alert"]') as HTMLElement;
    expect(alert.textContent).toBe('');
    expect(zone()!.hasAttribute('aria-describedby')).toBe(false);
    await render({ error: 'a.txt: Already attached. Rename the file or remove the old one.' });
    expect(alert.textContent).toBe(
      'a.txt: Already attached. Rename the file or remove the old one.',
    );
    expect(zone()!.getAttribute('aria-describedby')).toBe(alert.id);
    expect(zone()!.classList).toContain('nxs-attachment-list__zone--error');
  });

  it('tints the attachments just added', async () => {
    await render({ items: [signed, exhibit], fresh: ['b'] });
    expect(rows().map((row) => row.classList.contains('nxs-attachment-list__row--fresh'))).toEqual([
      false,
      true,
    ]);
  });

  it('after a removal, focuses the next Remove, else the last, else the zone', async () => {
    await render({ items: [signed, exhibit] });
    fixture.componentInstance.focusAfterRemoval(1);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove Exhibit A.xlsx');
    fixture.componentInstance.focusAfterRemoval(5);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Remove Exhibit A.xlsx');
    await render({ items: [] });
    fixture.componentInstance.focusAfterRemoval(0);
    expect(document.activeElement).toBe(zone());
  });
});
