import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  input,
  output,
  viewChild,
  type TemplateRef,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import {
  NXS_PRIMITIVE_IDS,
  NxsActionMenuComponent,
  NxsCardComponent,
  NxsThumbnailComponent,
  type NxsMenuAction,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import { docTypeIcon } from '@nuxeo/satori-platform/nuxeo-client';

/** How many members the picture shows: one large, or the first four in a 2 × 2 mosaic. */
const MOSAIC_TILES = 4;

/**
 * One collection in the grid: a picture of what is inside, then the name and a line about it.
 *
 * It is `nxs-card`, drawn by its registered ID like every card in the application, with the
 * collection's picture as the card's media and a 3-dot menu as its corner control. This component
 * only decides what goes in those slots and dresses the card from outside — the picture first, a
 * 16:10 frame, the menu button over the picture's corner — so the card itself is untouched.
 *
 * The picture follows the design: an icon for an empty collection, one large tile for one member,
 * and a 2 × 2 mosaic from two on. A tile is the member's thumbnail, or a document icon until there is
 * one.
 *
 * The menu lists every action on the card — the page decides which, and what each does — so the
 * card stays one component for any list of cards. Every text arrives already translated. A card
 * being deleted opens nothing and has no menu: it stays on screen, greyed, until the server is done.
 */
@Component({
  selector: 'lib-collection-card',
  standalone: true,
  imports: [
    ExtensionOutletComponent,
    MatIconModule,
    NxsActionMenuComponent,
    NxsCardComponent,
    NxsThumbnailComponent,
  ],
  templateUrl: './collection-card.html',
  styleUrl: './collection-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.collection-card--deleting]': 'deleting()' },
})
export class CollectionCardComponent {
  /** The collection's name, already translated text. */
  readonly name = input.required<string>();
  /** The line under the name: "3 items · Shared · Updated Dec 3, 2026". */
  readonly meta = input('');
  /** The collection's members, in order. Only the first four are drawn. */
  readonly memberIds = input<readonly string[]>([]);
  /** Greys the card and turns it off while the collection is being deleted. */
  readonly deleting = input(false, { transform: booleanAttribute });
  /**
   * What the card's 3-dot menu offers, in order. None, and the card opens but has no menu button.
   * Open is listed although the card itself opens: for voice control, screen readers and switch
   * access.
   */
  readonly menuActions = input<readonly NxsMenuAction[]>([]);
  /** The menu button's accessible name, "More actions for Brand assets". */
  readonly menuLabel = input('');

  /** The card was opened. */
  readonly open = output<void>();
  /** An entry of the card's menu was chosen. */
  readonly action = output<NxsMenuAction>();

  protected readonly cardId = NXS_PRIMITIVE_IDS.card;
  protected readonly fileIcon = docTypeIcon('File');
  /** The outlined bookmark: the design's mark for a collection with nothing in it. */
  protected readonly collectionIcon = 'bookmark';

  private readonly mediaTemplate = viewChild<TemplateRef<unknown>>('media');
  private readonly menuTemplate = viewChild<TemplateRef<unknown>>('menu');

  protected readonly tiles = computed(() => this.memberIds().slice(0, MOSAIC_TILES));
  /** The mosaic's shape: `empty`, `single`, or the 2 × 2 grid. */
  protected readonly shape = computed(() => {
    const count = this.memberIds().length;
    return count === 0 ? 'empty' : count === 1 ? 'single' : 'grid';
  });
  /** Four tiles in a 2 × 2 grid: a member's id, or `null` where the collection has fewer than four. */
  protected readonly gridTiles = computed(() =>
    Array.from({ length: MOSAIC_TILES }, (_, index) => this.tiles()[index] ?? null),
  );

  /** What the card renders by ID and, unresolved, as `nxs-card`. */
  protected readonly cardInputs = computed(() => ({
    heading: this.name(),
    subheading: this.meta(),
    selected: false,
    selectionLabel: '',
    selectionHandler: null,
    openHandler: this.deleting() ? null : () => this.open.emit(),
    media: this.mediaTemplate() ?? null,
    headerAction:
      this.deleting() || this.menuActions().length === 0 ? null : (this.menuTemplate() ?? null),
    actions: null,
  }));
}
