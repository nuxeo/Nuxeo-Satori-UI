import type { MatDialog } from '@angular/material/dialog';
import type { TranslateService } from '@ngx-translate/core';
import { map, type Observable } from 'rxjs';

import {
  NxsConfirmDialogComponent,
  type NxsConfirmDialogData,
} from '@nuxeo/satori-platform/components';

import { itemsText } from './collection-format';

/**
 * Asks whether to delete a collection, in the words the design uses, and says whether the person
 * agreed: "Delete this collection?", the name, how many items stay where they are, and a
 * "Delete collection" button.
 *
 * Deleting a collection never deletes its files, so the question says so. It is the one place that
 * asks, for the grid's card menu and for the collection's own page, so both say the same thing.
 */
export function confirmCollectionDelete(
  dialog: MatDialog,
  translate: TranslateService,
  name: string,
  itemCount: number,
): Observable<boolean> {
  const t = (key: string, params?: object): string =>
    translate.instant(`collections.collections-grid.${key}`, params);
  const data: NxsConfirmDialogData = {
    title: t('delete-title'),
    message: t('delete-message', { name, items: itemsText(translate, itemCount) }),
    confirmLabel: t('delete-confirm'),
  };
  return dialog
    .open<NxsConfirmDialogComponent, NxsConfirmDialogData, true>(NxsConfirmDialogComponent, {
      data,
      width: '480px',
    })
    .afterClosed()
    .pipe(map((confirmed) => confirmed === true));
}
