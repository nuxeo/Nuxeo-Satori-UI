/**
 * What the Repository content tab draws from the data service's answers (NXSAT-948). Pure, so each rule is tested
 * on its own: which rows a list keeps, how a MIME type and a histogram bucket are labelled, and the Documents card's
 * one state from its two requests.
 */
import { nxsDocumentName, type NxsRankedListItem } from '@nuxeo/satori-platform/components';

import type { AnalyticsDownload } from '../../analytics-data/analytics-answers';
import type { AnalyticsDay, AnalyticsInterval } from '../../analytics-data/analytics-queries';
import type { AnalyticsWidgetState } from '../../analytics-data/analytics-widget';
import { WEB_UI_MIME_EXTENSIONS, WEB_UI_MIME_NAME_KEYS } from './analytics-mime-labels';

/** Rows in the Top downloads list (Q5: five in every list). The service resolves up to 20, in rank order (Q23). */
export const TOP_DOWNLOADS_ROWS = 5;

/** People in the Top creators chart (user decision 2027-01-02: 5). Web UI's request asks for 10; the rest are cut. */
export const TOP_CREATORS_SHOWN = 5;

/** Where a Web UI MIME name lives in the message catalogue. */
export const MIME_TYPE_KEY_PREFIX = 'admin.analytics.repository.mime-type.';

/**
 * A MIME type as Web UI labels it (`_types()` in `nuxeo-repository-analytics.js`): its name, translated; else its
 * first extension in capitals; else the type itself.
 */
export function mimeTypeLabel(type: string, translate: (key: string) => string): string {
  const nameKey = WEB_UI_MIME_NAME_KEYS.get(type);
  if (nameKey !== undefined) return translate(MIME_TYPE_KEY_PREFIX + nameKey);
  return WEB_UI_MIME_EXTENSIONS.get(type) ?? type;
}

/**
 * The line charts' category for a bucket, in the app's language: the day for day and week buckets ("29 Dec", the
 * week's first day, or the range start for the first), the month for month buckets ("Dec 2026"). The bucket is a
 * calendar day already in the browser's zone, so it is formatted as that day, with no second zone conversion.
 */
export function bucketLabel(
  start: AnalyticsDay,
  interval: AnalyticsInterval,
  language: string,
): string {
  const [y, m, d] = start.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  const options: Intl.DateTimeFormatOptions =
    interval === 'month'
      ? { month: 'short', year: 'numeric', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', timeZone: 'UTC' };
  return dateFormat(language, options).format(day);
}

/** The first rows of Top downloads, each opening its document. Labelled with the title, else the path. */
export function downloadRows(
  downloads: readonly AnalyticsDownload[],
): readonly NxsRankedListItem[] {
  return downloads.slice(0, TOP_DOWNLOADS_ROWS).map((doc) => ({
    label: nxsDocumentName({ uid: doc.id, title: doc.title, path: doc.path }),
    value: doc.count,
    routerLink: ['/doc', doc.id],
  }));
}

/**
 * The Documents card's state from its two requests, the range-free total (R0) and the count added in the period
 * (R1). It shows both numbers or neither: an error in either is the card's error (Try again asks both again), a
 * refusal in either is the no-access message, and it is loading until both are in. Zero is a number, not "no data".
 */
export function documentsCardState(
  total: AnalyticsWidgetState<number>,
  added: AnalyticsWidgetState<number>,
): AnalyticsWidgetState<{ readonly total: number; readonly added: number }> {
  if (total.status === 'error' || added.status === 'error') return { status: 'error' };
  if (total.status === 'forbidden' || added.status === 'forbidden') return { status: 'forbidden' };
  if (total.status === 'loading' || added.status === 'loading') return { status: 'loading' };
  return { status: 'ready', data: { total: total.data, added: added.data } };
}

function dateFormat(language: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(language || undefined, options);
  } catch {
    // A language tag `Intl` rejects (`fr_FR`): the browser's own.
    return new Intl.DateTimeFormat(undefined, options);
  }
}
