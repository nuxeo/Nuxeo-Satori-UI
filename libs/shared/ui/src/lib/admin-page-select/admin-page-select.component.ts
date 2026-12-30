import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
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

  /** Takes the chosen page's id, not Material's event, so no Material type is in this API. */
  protected open(id: string): void {
    const page = this.pages().find((candidate) => candidate.id === id);
    if (page) void this.router.navigateByUrl(page.path);
  }
}
