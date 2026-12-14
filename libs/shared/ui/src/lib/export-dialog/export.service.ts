import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { DocumentDetailService } from '@nuxeo/satori-platform/nuxeo-client';
import { TranslateService } from '@ngx-translate/core';
import { from, map, mergeMap, toArray, type Observable } from 'rxjs';

import {
  ExportDialogComponent,
  type ExportDialogData,
  type ExportDialogResult,
  type ExportFile,
  type ExportTarget,
  type ExportType,
} from './export-dialog.component';

/** How many XML exports are requested at once. */
const XML_CONCURRENCY = 4;

/** What to export, and how a page's own kinds of document differ. */
export interface ExportRequest {
  readonly targets: readonly ExportTarget[];
  /** Thumbnail and PDF, which only one file has. False for a folder, a collection or several. */
  readonly renditions: boolean;
  /**
   * The ZIP of the targets, where the default is not it: a collection's ZIP holds its files. The
   * default is the document's own export for one target and a bulk download for several.
   */
  readonly zip?: () => Observable<Blob>;
}

/**
 * Opens the Export dialog and runs what it asks for, for every page that exports: the one place that
 * knows how a format is read, so Browse, a document and a collection export the same way.
 */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly dialog = inject(MatDialog);
  private readonly details = inject(DocumentDetailService);
  private readonly translate = inject(TranslateService);

  /**
   * Opens the dialog. On success it closes and `notify` is told, in words, what is being exported:
   * the page shows that as its snackbar. Focus returns to what opened the dialog (Material does).
   */
  open(request: ExportRequest, notify: (message: string) => void): void {
    this.dialog
      .open<ExportDialogComponent, ExportDialogData, ExportDialogResult>(ExportDialogComponent, {
        data: {
          targets: request.targets,
          renditions: request.renditions,
          exportFn: (type) => this.files(type, request),
        },
        width: '480px',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result) notify(this.message(request.targets, result.formats));
      });
  }

  /** The files one format yields for the request. */
  files(type: ExportType, request: ExportRequest): Observable<readonly ExportFile[]> {
    const targets = request.targets;
    const one = (blob$: Observable<Blob>, filename: string): Observable<readonly ExportFile[]> =>
      blob$.pipe(map((blob) => [{ blob, filename }]));
    const first = targets[0];
    switch (type) {
      case 'thumbnail':
        return one(this.details.fetchThumbnail(first.uid), `${first.title}.png`);
      case 'pdf':
        return one(this.details.fetchPdfRendition(first.uid), `${first.title}.pdf`);
      case 'zip':
        if (request.zip) return one(request.zip(), `${first.title}.zip`);
        return targets.length === 1
          ? one(this.details.exportZip(first.uid, `${first.title}.zip`), `${first.title}.zip`)
          : one(this.details.bulkDownload(targets.map((t) => t.uid)), 'export.zip');
      case 'xml':
        // A few requests at a time: a selection reaches across pages and may hold thousands.
        return from(targets).pipe(
          mergeMap(
            (target) =>
              this.details
                .exportXml(target.uid)
                .pipe(map((blob): ExportFile => ({ blob, filename: `${target.title}.xml` }))),
            XML_CONCURRENCY,
          ),
          toArray(),
        );
    }
  }

  private message(targets: readonly ExportTarget[], formats: readonly ExportType[]): string {
    const labels = formats.map((format) =>
      this.translate.instant(`shared-ui.export-dialog.format-${format}`),
    );
    const list = new Intl.ListFormat(this.translate.currentLang() || undefined, {
      style: 'long',
      type: 'conjunction',
    }).format(labels);
    return targets.length === 1
      ? this.translate.instant('shared-ui.export-dialog.exporting-one', {
          name: targets[0].title,
          formats: list,
        })
      : this.translate.instant('shared-ui.export-dialog.exporting-many', {
          count: targets.length,
          formats: list,
        });
  }
}
