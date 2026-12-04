import type { TranslateService } from '@ngx-translate/core';

/**
 * The words a collection's size and last change are told in, shared by the grid's cards and the
 * detail page's subtitle so both read the same.
 */

const DAY_MS = 86_400_000;

/** "1 item", "5 items". */
export function itemsText(translate: TranslateService, count: number): string {
  return translate.instant(
    count === 1
      ? 'collections.collections-grid.item-one'
      : 'collections.collections-grid.item-other',
    { count },
  );
}

/** "Today", "Yesterday", or the date, as the prototype words when something last changed. */
export function whenText(
  translate: TranslateService,
  locale: string,
  iso: string | undefined,
  now: Date = new Date(),
): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const startOfDay = (d: Date): number =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days === 0) return translate.instant('collections.collections-grid.today');
  if (days === 1) return translate.instant('collections.collections-grid.yesterday');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
}

/** "Updated Yesterday", or "Updated Just now" for a collection changed since the page loaded. */
export function updatedText(
  translate: TranslateService,
  locale: string,
  iso: string | undefined,
  justChanged: boolean,
): string {
  const when = justChanged
    ? translate.instant('collections.collections-grid.just-now')
    : whenText(translate, locale, iso);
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
