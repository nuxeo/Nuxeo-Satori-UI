import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';

import { CURRENT_USERNAME, DocumentService } from '@nuxeo/satori-platform/nuxeo-client';

import { allDocumentsOf } from '../all-documents';
import { ListPageComponent } from '../list-page/list-page.component';
import { toListPageResult, type ListPageConfig } from '../list-page/list-page.types';

/** Recently Viewed: the documents the user opened most recently, on the shared list page. */
@Component({
  selector: 'lib-recently-viewed',
  standalone: true,
  imports: [ListPageComponent],
  templateUrl: './recently-viewed.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecentlyViewedComponent {
  private readonly documentService = inject(DocumentService);
  private readonly username = inject(CURRENT_USERNAME);

  /** What makes this list its own: handed to the shared list page. */
  readonly config: ListPageConfig = {
    subtitleKey: 'list-pages.recently-viewed.subtitle',
    labelKey: 'list-pages.recently-viewed.label',
    emptyKey: 'list-pages.empty',
    source: {
      load: (pageSize, pageIndex) =>
        this.documentService
          .getRecentlyViewed(this.username() ?? '', pageSize, { pageIndex, withFile: true })
          .pipe(map(toListPageResult)),
      // With each file's size, so the documents the host remembers are as complete as a page's.
      allDocuments: () =>
        allDocumentsOf((pageSize, pageIndex) =>
          this.documentService.getRecentlyViewed(this.username() ?? '', pageSize, {
            pageIndex,
            withFile: true,
          }),
        ),
    },
  };
}
