import type { TranslateService } from '@ngx-translate/core';

/**
 * The words a collection's size and last change are told in, shared by the grid's cards and the
 * detail page's subtitle so both read the same.
 */

/** "1 item", "5 items". */
export function itemsText(translate: TranslateService, count: number): string {
  return translate.instant(
    count === 1
      ? 'collections.collections-grid.item-one'
      : 'collections.collections-grid.item-other',
    { count },
  );
}

/** The date a collection last changed, "Dec 4, 2026": the same on every card and page, never "Today". */
export function whenText(locale: string, iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
}

/**
 * How long a change made on a collection's own page still counts as "Just now", about as long as the
 * search index takes to show it. The grid and the collection page share it, so both say the same.
 */
export const RECENT_CHANGE_MS = 60_000;

/**
 * Whether the collection was changed in the last minute, by the time recorded when the change
 * succeeded. Judged when it is asked, not as time passes, so a page that is drawn again after the
 * minute reads the date.
 */
export function changedRecently(
  changedAt: ReadonlyMap<string, number>,
  uid: string,
  now: number = Date.now(),
): boolean {
  const at = changedAt.get(uid);
  return at !== undefined && now - at < RECENT_CHANGE_MS;
}

/** "Updated Dec 4, 2026", or "Updated Just now" for a collection changed a moment ago. */
export function updatedText(
  translate: TranslateService,
  locale: string,
  iso: string | undefined,
  justChanged: boolean,
): string {
  const when = justChanged
    ? translate.instant('collections.collections-grid.just-now')
    : whenText(locale, iso);
  return when ? translate.instant('collections.collections-grid.updated', { when }) : '';
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** A file's size as the prototype writes it: "8.1 MB", "340 KB". Blank when there is no size. */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = unit > 0 && value < 10 ? value.toFixed(1) : String(Math.round(value));
  return `${text} ${UNITS[unit]}`;
}
