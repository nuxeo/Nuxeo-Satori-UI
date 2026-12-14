import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox, MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { concat, toArray, type Observable } from 'rxjs';

import { FieldErrorComponent } from '../field-error/field-error.component';

/** The pause between one downloaded file and the next, in milliseconds. */
const DOWNLOAD_GAP_MS = 300;

/** The formats the Export dialog offers (UX guide, Behaviours, "Export"). */
export type ExportType = 'thumbnail' | 'pdf' | 'zip' | 'xml';

/** What is exported: one document, or the several a selection holds. */
export interface ExportTarget {
  readonly uid: string;
  readonly title: string;
}

/** A file the export produced, which the dialog hands to the browser to download. */
export interface ExportFile {
  readonly blob: Blob;
  readonly filename: string;
}

export interface ExportDialogData {
  readonly targets: readonly ExportTarget[];
  /**
   * Whether Thumbnail and PDF are on offer: they are renditions of one file, so not for a folder or
   * for several items (the guide: "Available when one file is selected.").
   */
  readonly renditions: boolean;
  /** Produces the files of one format for the targets. */
  readonly exportFn: (type: ExportType) => Observable<readonly ExportFile[]>;
}

/** What the dialog closes with when the files were exported. */
export interface ExportDialogResult {
  readonly formats: readonly ExportType[];
}

interface ExportOption {
  readonly type: ExportType;
  readonly label: string;
  readonly hint: string;
  readonly disabled: boolean;
}

/**
 * Export, as the guide has it: a checkbox for each format with a one-line hint, nothing ticked at
 * first, Cancel and a primary Export that is never disabled. Export with nothing ticked says to
 * choose a format, under the list, and puts focus on the first box; ticking one takes that away.
 */
@Component({
  selector: 'lib-export-dialog',
  standalone: true,
  imports: [
    FieldErrorComponent,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    TranslatePipe,
  ],
  templateUrl: './export-dialog.component.html',
  styleUrl: './export-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExportDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<ExportDialogComponent, ExportDialogResult>>(MatDialogRef);
  private readonly data = inject<ExportDialogData>(MAT_DIALOG_DATA);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly boxes = viewChildren(MatCheckbox);

  protected readonly chosen = signal<ReadonlySet<ExportType>>(new Set());
  protected readonly exporting = signal(false);
  /** Said under the list: nothing chosen, or the export failed. */
  protected readonly error = signal('');

  protected readonly title = computed(() => {
    const targets = this.data.targets;
    return targets.length === 1
      ? this.translate.instant('shared-ui.export-dialog.title-one', { name: targets[0].title })
      : this.translate.instant('shared-ui.export-dialog.title-many', { count: targets.length });
  });

  protected readonly options = computed<readonly ExportOption[]>(() => {
    const t = (key: string): string => this.translate.instant(`shared-ui.export-dialog.${key}`);
    const types: readonly [ExportType, boolean][] = [
      ['thumbnail', true],
      ['pdf', true],
      ['zip', false],
      ['xml', false],
    ];
    return types.map(([type, rendition]) => {
      const disabled = rendition && !this.data.renditions;
      return {
        type,
        label: t(`format-${type}`),
        hint: disabled ? t('one-file-only') : t(`hint-${type}`),
        disabled,
      };
    });
  });

  protected toggle(type: ExportType, checked: boolean): void {
    this.chosen.update((current) => {
      const next = new Set(current);
      if (checked) next.add(type);
      else next.delete(type);
      return next;
    });
    // Ticking a box takes the reminder away.
    if (checked) this.error.set('');
  }

  protected onExport(): void {
    if (this.exporting()) return;
    const formats = this.options()
      .map((option) => option.type)
      .filter((type) => this.chosen().has(type));
    if (formats.length === 0) {
      this.error.set(this.translate.instant('shared-ui.export-dialog.choose-one'));
      this.boxes()
        .find((box) => !box.disabled)
        ?.focus();
      return;
    }
    this.error.set('');
    this.exporting.set(true);
    // One format after another, so the browser is not handed several downloads at once.
    concat(...formats.map((type) => this.data.exportFn(type)))
      .pipe(toArray(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (batches) => {
          // Spaced out: a browser takes a burst of downloads from one click as a nuisance and may
          // keep only the first. It still asks once to allow several, which is the browser's to ask.
          batches
            .flat()
            .forEach((file, index) =>
              setTimeout(() => this.download(file), index * DOWNLOAD_GAP_MS),
            );
          this.exporting.set(false);
          this.dialogRef.close({ formats });
        },
        error: () => {
          this.exporting.set(false);
          this.error.set(this.translate.instant('shared-ui.export-dialog.failed'));
        },
      });
  }

  private download(file: ExportFile): void {
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.filename;
    link.click();
    URL.revokeObjectURL(url);
  }
}
