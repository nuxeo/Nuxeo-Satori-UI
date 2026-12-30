import { ChangeDetectionStrategy, Component, inject, input, viewChild } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { DescriptorLabelPipe, type AdminPageDescriptor } from '@nuxeo/satori-platform/extensions';

/**
 * "Administration page": the select that takes the Administration column's place where the column
 * would squeeze the page (design guide, layout.md "Administration across widths"). It lists the
 * same pages as the column and opens the one chosen.
 */
@Component({
  selector: 'lib-admin-page-select',
  standalone: true,
  imports: [MatFormFieldModule, MatSelectModule, TranslatePipe, DescriptorLabelPipe],
  templateUrl: './admin-page-select.component.html',
  styleUrl: './admin-page-select.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPageSelectComponent {
  private readonly router = inject(Router);

  /** The pages to offer, already filtered by the signed-in user's rules and in order. */
  readonly pages = input.required<readonly AdminPageDescriptor[]>();
  /** The id of the page on screen, or `null` on a URL no listed page owns. */
  readonly currentId = input<string | null>(null);

  private readonly select = viewChild.required(MatSelect);

  /**
   * Takes the chosen page's id, not Material's event, so no Material type is in this API.
   *
   * A route guard can refuse the page, or send the user back where they were (a manifest may list a
   * page for someone its guard keeps out). `currentId` then does not change, so its binding never
   * corrects the select, which would go on showing the refused page. So it is put back by hand
   * whenever the user did not end up on the page they chose.
   */
  protected open(id: string): void {
    const page = this.pages().find((candidate) => candidate.id === id);
    if (!page) return;
    void this.router.navigateByUrl(page.path).then(() => {
      const path = this.router.url.split(/[?#]/, 1)[0];
      if (path !== page.path && !path.startsWith(`${page.path}/`)) {
        this.select().value = this.currentId();
      }
    });
  }
}
