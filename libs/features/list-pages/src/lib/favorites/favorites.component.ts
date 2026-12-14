import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';

import { CURRENT_USERNAME, CollectionService } from '@nuxeo/satori-platform/nuxeo-client';

import { allDocumentsOf } from '../all-documents';
import { ListPageComponent } from '../list-page/list-page.component';
import { toListPageResult, type ListPageConfig } from '../list-page/list-page.types';

/** Favorites: the documents the user starred, on the shared list page. */
@Component({
  selector: 'lib-favorites',
  standalone: true,
  imports: [ListPageComponent],
  templateUrl: './favorites.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoritesComponent {
  private readonly collections = inject(CollectionService);
  private readonly username = inject(CURRENT_USERNAME);

  /** What makes this list its own: handed to the shared list page. */
  readonly config: ListPageConfig = {
    subtitleKey: 'list-pages.favorites.subtitle',
    labelKey: 'list-pages.favorites.label',
    emptyKey: 'list-pages.empty',
    source: {
      load: (pageSize, pageIndex) =>
        this.collections
          .getFavorites(this.username() ?? '', pageSize, { pageIndex, withFile: true })
          .pipe(map(toListPageResult)),
      // With each file's size, so the documents the host remembers are as complete as a page's.
      allDocuments: () =>
        allDocumentsOf((pageSize, pageIndex) =>
          this.collections.getFavorites(this.username() ?? '', pageSize, {
            pageIndex,
            withFile: true,
          }),
        ),
    },
  };
}
