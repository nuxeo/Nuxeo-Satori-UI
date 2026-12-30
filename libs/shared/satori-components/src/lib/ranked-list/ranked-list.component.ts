import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  numberAttribute,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import { nxsVisibleText } from '../visible-text';

/**
 * One row of a ranked list: what it counts, and how many.
 *
 * With `routerLink` the label navigates in the application, with `href` it is a plain link, and with
 * neither it is text — the same three kinds as a breadcrumb.
 */
export interface NxsRankedListItem {
  /** What the row counts, such as a document's title or a search's keywords. Shown as text. */
  readonly label: string;
  /** How many: a download count, a number of calls. Formatted in the current language. */
  readonly value: number;
  readonly routerLink?: string | readonly (string | number)[];
  readonly queryParams?: Readonly<Record<string, string | number | boolean>>;
  readonly href?: string;
}

/** The rows shown when `maxRows` is not a usable number. */
const DEFAULT_MAX_ROWS = 5;

type RowKind = 'router' | 'href' | 'text';

interface Row {
  readonly item: NxsRankedListItem;
  readonly kind: RowKind;
  readonly value: string;
}

/**
 * The rows a ranked list would show, from items that may be raw server JSON: the list's own filter,
 * exported so a host decides its widget card's `state` by the same rule. `ready` when this returns
 * any row, `empty` when it returns none — a list left with no valid rows renders nothing.
 *
 * Kept, in order: an object whose `label` has visible text and whose `value` is a finite number.
 * The label is returned trimmed. A link that cannot be followed is dropped and the row kept as text:
 * a `routerLink` that is empty or blank, or holds anything but strings and finite numbers, and an
 * `href` that is not a string with visible text. `queryParams` that are not an object of strings, numbers and booleans
 * are dropped. Anything that is not an array is no rows.
 *
 * It does not rank and does not cut to `maxRows`. A row with a blank label is left out, so pass each
 * document's name with a fallback (`nxsDocumentName`: title, else path) to keep it in its place.
 */
export function nxsRankedListItems(items: unknown): readonly NxsRankedListItem[] {
  if (!Array.isArray(items)) return [];
  const kept: NxsRankedListItem[] = [];
  for (const item of items as readonly unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const {
      label: rawLabel,
      value,
      routerLink,
      queryParams,
      href,
    } = item as Record<string, unknown>;
    const label = typeof rawLabel === 'string' ? nxsVisibleText(rawLabel) : '';
    if (!label || typeof value !== 'number' || !Number.isFinite(value)) continue;
    const row: { -readonly [K in keyof NxsRankedListItem]: NxsRankedListItem[K] } = {
      label,
      value,
    };
    if (isRouterLink(routerLink)) {
      row.routerLink = routerLink;
      if (isQueryParams(queryParams)) row.queryParams = queryParams;
    }
    if (typeof href === 'string' && nxsVisibleText(href) !== '') row.href = href;
    kept.push(row);
  }
  return kept;
}

/**
 * A short ranked table — top downloads, top creators, most popular searches — with a label and a
 * count on each row, the label optionally a link.
 *
 * Rows render in the order given: the host ranks them, as the server's aggregate already does, so
 * ties keep the server's order. At most `maxRows` are shown, 5 by default.
 *
 * The items usually come straight from a server response, so each is checked as untyped JSON by
 * `nxsRankedListItems`, which states the rules: a row with a blank label or a value that is not a
 * finite number is left out, and a link that cannot be followed leaves its label as text. Labels
 * are rendered as text, never as markup. With no rows left nothing is rendered at all: the widget
 * card around the list shows its empty state instead, so a host sets the card's `state` from
 * `nxsRankedListItems(items).length`, the same rule the list applies.
 *
 * It knows nothing about where its rows come from, so any page can use it.
 */
@Component({
  selector: 'nxs-ranked-list',
  standalone: true,
  templateUrl: './ranked-list.component.html',
  styleUrl: './ranked-list.component.scss',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'nxs-ranked-list' },
})
export class NxsRankedListComponent {
  private readonly translate = inject(TranslateService);

  /** The rows, highest first. */
  readonly items = input.required<readonly NxsRankedListItem[]>();
  /** The label column's header, already translated, such as "Document". */
  readonly labelHeader = input.required<string>();
  /** The count column's header, already translated, such as "Downloads". */
  readonly valueHeader = input.required<string>();
  /**
   * The table's accessible name, already translated: usually the heading of the card it sits in.
   * Blank leaves the table unnamed.
   */
  readonly label = input('');
  /**
   * How many rows to show at most. Accepts a static attribute, `maxRows="10"`. A fraction is rounded
   * down; anything that is not a number of at least 1 shows 5.
   */
  readonly maxRows = input(DEFAULT_MAX_ROWS, { transform: numberAttribute });

  private readonly language = toSignal(this.translate.onLangChange.pipe(map((e) => e.lang)), {
    initialValue: this.translate.getCurrentLang() ?? 'en',
  });

  private readonly format = computed(() => numberFormat(this.language()));
  private readonly limit = computed(() => {
    const max = Math.floor(this.maxRows());
    return Number.isFinite(max) && max >= 1 ? max : DEFAULT_MAX_ROWS;
  });

  protected readonly name = computed(() => nxsVisibleText(this.label()));

  protected readonly rows = computed<readonly Row[]>(() => {
    const format = this.format();
    return nxsRankedListItems(this.items())
      .slice(0, this.limit())
      .map((item) => ({ item, kind: kindOf(item), value: format.format(item.value) }));
  });
}

/** The row's kind, from an item `nxsRankedListItems` has already checked. */
function kindOf(item: NxsRankedListItem): RowKind {
  if (item.routerLink !== undefined) return 'router';
  if (item.href !== undefined) return 'href';
  return 'text';
}

/**
 * A router link the router can resolve: a string with visible text, or a non-empty array of
 * strings with visible text and finite numbers. An empty or blank one resolves to the current page,
 * a link that goes nowhere; an object or a null among the segments makes the router throw.
 */
function isRouterLink(link: unknown): link is string | readonly (string | number)[] {
  if (typeof link === 'string') return nxsVisibleText(link) !== '';
  return (
    Array.isArray(link) &&
    link.length > 0 &&
    link.every(
      (part) =>
        (typeof part === 'string' && nxsVisibleText(part) !== '') ||
        (typeof part === 'number' && Number.isFinite(part)),
    )
  );
}

function isQueryParams(
  params: unknown,
): params is Readonly<Record<string, string | number | boolean>> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return false;
  return Object.values(params).every(
    (v) =>
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v)),
  );
}

/** The current language's number format; the runtime's own when the language tag is not valid. */
function numberFormat(language: string): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(language || undefined);
  } catch {
    return new Intl.NumberFormat();
  }
}
