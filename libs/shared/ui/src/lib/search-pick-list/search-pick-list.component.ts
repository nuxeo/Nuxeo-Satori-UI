import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { MatCheckboxModule, type MatCheckboxChange } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

/** How a row's checkbox reads: all of it, none of it, or part of it (a picker's "2 of 3 already in"). */
export type SearchPickState = 'checked' | 'unchecked' | 'mixed';

/** One row of the list. */
export interface SearchPickItem {
  readonly id: string;
  /** The row's name, already translated. */
  readonly label: string;
  /** A second, smaller line, already translated: a folder, an item count. */
  readonly meta?: string;
  /** A Satori icon name shown before the name. */
  readonly icon?: string;
  readonly state: SearchPickState;
}

/** A row's checkbox was toggled: `checked` is what it now asks for (a mixed row asks to be checked). */
export interface SearchPickToggle {
  readonly id: string;
  readonly checked: boolean;
}

/**
 * A search box above a list of checkboxes, with a status line below it: the body of the Add items
 * dialog and of the Add-to-collection picker.
 *
 * It holds no data and does nothing itself. The page filters `items` by `query`, applies a toggle
 * however it likes (at once in the picker, on a button in Add items) and says what happened in
 * `status`, which a screen reader hears. A row can be mixed, for a collection that holds only some
 * of the chosen files. With a `createLabel`, a first row offers to create what was typed.
 *
 * Every text is already translated by the page, so the component has no catalogue of its own.
 */
@Component({
  selector: 'lib-search-pick-list',
  standalone: true,
  imports: [MatCheckboxModule, MatFormFieldModule, MatIconModule, MatInputModule],
  templateUrl: './search-pick-list.component.html',
  styleUrl: './search-pick-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchPickListComponent {
  /** The rows to show. The page filters them by `query`. */
  readonly items = input<readonly SearchPickItem[]>([]);
  /** What is typed in the search box. Two-way: `[(query)]`. */
  readonly query = model('');
  /** The search box's accessible name, already translated. */
  readonly searchLabel = input.required<string>();
  /** The search box's placeholder, already translated. */
  readonly searchPlaceholder = input('');
  /** Shown when there are no rows and nothing to create. Blank shows nothing. */
  readonly emptyText = input('');
  /** Offers a first row that creates what was typed, such as "Create “Launch”". `null` offers none. */
  readonly createLabel = input<string | null>(null);
  /** What just happened, spoken politely and shown below the list. Blank says nothing. */
  readonly status = input('');
  /** Stops the rows and the create row from being used, while a change is made. */
  readonly disabled = input(false);

  /** A row's checkbox was toggled. */
  readonly toggled = output<SearchPickToggle>();
  /** The create row was pressed. */
  readonly create = output<void>();

  protected onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected onToggle(item: SearchPickItem, change: MatCheckboxChange): void {
    if (this.disabled()) return;
    this.toggled.emit({ id: item.id, checked: change.checked });
  }
}
