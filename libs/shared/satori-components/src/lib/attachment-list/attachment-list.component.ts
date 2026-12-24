import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  booleanAttribute,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import {
  MISSING_FILE_ICON,
  docTypeIcon,
  fileExtensionIcon,
} from '@nuxeo/satori-platform/nuxeo-client';

import { fileSizeText } from '../document-list/document-list.component';
import { NxsFileDropTracker } from '../file-drop';

/** One file attached to a document, as the list names it. */
export interface NxsAttachment {
  /** Stable while the file is attached: what `fresh` and the host's own bookkeeping refer to. */
  readonly id: string;
  readonly name: string;
  /** In bytes; `null` when Nuxeo did not say. */
  readonly size: number | null;
}

let nextId = 0;

/**
 * The files attached to a document beside its main file (Nuxeo's `files:files`): each one's name,
 * size, Download and Remove, and a zone that takes more, by picker or by dropping files anywhere on
 * the list. The Properties panel's Attachments section.
 *
 * It saves nothing itself: it reports what was asked (`download`, `remove`, `filesAdded`) and shows
 * what it is given, including the error to put on the zone. `readOnly` hides the zone and Remove, for
 * a reader who may not change the document.
 */
@Component({
  selector: 'nxs-attachment-list',
  standalone: true,
  templateUrl: './attachment-list.component.html',
  styleUrl: './attachment-list.component.scss',
  imports: [MatButtonModule, MatIconModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'nxs-attachment-list',
    '(dragenter)': 'drop.enter($event)',
    '(dragover)': 'drop.overTarget($event)',
    '(dragleave)': 'drop.leave($event)',
    '(drop)': 'onDrop($event)',
  },
})
export class NxsAttachmentListComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly uid = `nxs-attachment-list-${nextId++}`;

  /** The attachments, in the document's order. */
  readonly items = input<readonly NxsAttachment[]>([]);
  /** Hides the zone and every Remove: for someone who may not change the document. */
  readonly readOnly = input(false, { transform: booleanAttribute });
  /**
   * While a change is on its way: Remove and the zone wait, so two changes never overlap, and
   * Download waits too, since a change in flight can move the files a row's position names.
   */
  readonly busy = input(false, { transform: booleanAttribute });
  /** Why the last files were not attached, already translated. Shown on the zone; `''` for none. */
  readonly error = input('');
  /** Attachments just added, by `id`: tinted for a moment so the confirmation is in the list itself. */
  readonly fresh = input<readonly string[]>([]);

  /** Download was pressed for this attachment. */
  readonly download = output<NxsAttachment>();
  /** Remove was pressed for this attachment. */
  readonly remove = output<NxsAttachment>();
  /** Files were chosen or dropped. The host checks and attaches them. */
  readonly filesAdded = output<readonly File[]>();

  protected readonly drop = new NxsFileDropTracker(() => !this.readOnly() && !this.busy());
  protected readonly zoneId = `${this.uid}-zone`;
  protected readonly errorId = `${this.uid}-error`;
  private readonly picker = viewChild<ElementRef<HTMLInputElement>>('picker');

  /**
   * The file's own kind, from its extension, as the document list draws a file (the prototype's
   * `fileIconHtml`): a PDF's icon for a PDF. A name with no extension, or one Satori has no icon
   * for, takes the generic file icon. It was the File type's icon for every attachment.
   */
  protected iconOf(item: NxsAttachment): string {
    const icon = fileExtensionIcon(item.name);
    return icon && icon !== MISSING_FILE_ICON ? icon : docTypeIcon('File');
  }

  protected sizeText(size: number | null): string {
    return size === null ? '' : fileSizeText(size);
  }

  protected isFresh(item: NxsAttachment): boolean {
    return this.fresh().includes(item.id);
  }

  protected choose(): void {
    if (!this.readOnly() && !this.busy()) this.picker()?.nativeElement.click();
  }

  protected onPicked(event: Event): void {
    const field = event.target as HTMLInputElement;
    const files = Array.from(field.files ?? []);
    // Cleared, so choosing the same file again (after its Undo, say) still reports it.
    field.value = '';
    if (files.length) this.filesAdded.emit(files);
  }

  protected onDrop(event: DragEvent): void {
    const files = this.drop.drop(event);
    if (files.length) this.filesAdded.emit(files);
  }

  /**
   * Puts focus where it should go once the attachment at `index` has left: the Remove of the one
   * that took its place, else the last one's, else the zone. A host calls it after a removal, so
   * focus does not fall to the page.
   */
  focusAfterRemoval(index: number): void {
    const removes = this.host.nativeElement.querySelectorAll<HTMLButtonElement>(
      '.nxs-attachment-list__remove',
    );
    const next = removes[Math.min(index, removes.length - 1)];
    (next ?? this.host.nativeElement.querySelector<HTMLButtonElement>(`#${this.zoneId}`))?.focus();
  }
}
