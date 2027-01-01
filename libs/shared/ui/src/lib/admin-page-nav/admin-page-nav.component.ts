import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { DescriptorLabelPipe, type AdminPageDescriptor } from '@nuxeo/satori-platform/extensions';

/**
 * The Administration column: the second column beside the main navigation that lists the pages of
 * Administration (design guide, layout.md "Administration").
 *
 * It only draws what it is given. The shell resolves the pages from `APP_ADMIN_PAGES`, so a
 * manifest that hides, reorders or adds a page changes this column with no code, and works out
 * which page is current from the URL, so a user's detail page keeps Users & Groups current.
 *
 * There is no visible heading (guide, 16 Dec 2026): the page header already says
 * "Administration". The landmark keeps that name for screen readers.
 */
@Component({
  selector: 'lib-admin-page-nav',
  standalone: true,
  imports: [RouterLink, TranslatePipe, DescriptorLabelPipe],
  templateUrl: './admin-page-nav.component.html',
  styleUrl: './admin-page-nav.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPageNavComponent {
  /** The pages to list, already filtered by the signed-in user's rules and in order. */
  readonly pages = input.required<readonly AdminPageDescriptor[]>();
  /** The id of the page on screen, or `null` on a URL no listed page owns. */
  readonly currentId = input<string | null>(null);
}
