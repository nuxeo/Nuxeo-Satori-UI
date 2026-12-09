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
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import {
  NXS_PRIMITIVE_IDS,
  NxsCardComponent,
  NxsThumbnailComponent,
} from '@nuxeo/satori-platform/components';
import { ExtensionOutletComponent } from '@nuxeo/satori-platform/extensions';
import { docTypeIcon } from '@nuxeo/satori-platform/nuxeo-client';

/** How many members the picture shows: one large, or the first four in a 2 × 2 mosaic. */
const MOSAIC_TILES = 4;

/**
 * One collection in the grid: a picture of what is inside, then the name and a line about it.
 *
 * It is `nxs-card`, drawn by its registered ID like every card in the application, with the
 * collection's picture as the card's media and a delete button as its corner control. This component
 * only decides what goes in those slots and dresses the card from outside — the picture first, a
 * 16:10 frame, the delete button over the picture's corner — so the card itself is untouched.
 *
 * The picture follows the design: an icon for an empty collection, one large tile for one member,
 * and a 2 × 2 mosaic from two on. A tile is the member's thumbnail, or a document icon until there is
 * one.
 *
 * Every text arrives already translated. A card being deleted opens nothing and has no delete button:
 * it stays on screen, greyed, until the server is done.
 */
@Component({
  selector: 'lib-collection-card',
  standalone: true,
  imports: [
    ExtensionOutletComponent,
    MatButtonModule,
    MatIconModule,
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
  /** The delete button's accessible name, "Delete collection Brand assets". */
  readonly deleteLabel = input('');
  /** Whether the user may delete the collection. Without it the card opens but has no delete button. */
  readonly deletable = input(true, { transform: booleanAttribute });

  /** The card was opened. */
  readonly open = output<void>();
  /** The delete button was pressed. */
  readonly remove = output<void>();

  protected readonly cardId = NXS_PRIMITIVE_IDS.card;
  protected readonly fileIcon = docTypeIcon('File');
  protected readonly collectionIcon = docTypeIcon('Collection');

  private readonly mediaTemplate = viewChild<TemplateRef<unknown>>('media');
  private readonly deleteTemplate = viewChild<TemplateRef<unknown>>('deleteButton');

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
    headerAction: this.deleting() || !this.deletable() ? null : (this.deleteTemplate() ?? null),
    actions: null,
  }));
}
