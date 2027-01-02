import { describe, expect, it } from 'vitest';

import type { AnalyticsDownload } from '../../analytics-data/analytics-answers';
import type { AnalyticsWidgetState } from '../../analytics-data/analytics-widget';
import { WEB_UI_MIME_EXTENSIONS, WEB_UI_MIME_NAME_KEYS } from './analytics-mime-labels';
import {
  MIME_TYPE_KEY_PREFIX,
  TOP_DOWNLOADS_ROWS,
  bucketLabel,
  documentsCardState,
  downloadRows,
  mimeTypeLabel,
} from './analytics-repository-view';

const keyOnly = (key: string) => `«${key}»`;

describe('analytics-repository-view', () => {
  describe('mimeTypeLabel: Web UI’s rule (_types in nuxeo-repository-analytics.js)', () => {
    it('gives a type with a Web UI name its name, from the catalogue', () => {
      expect(mimeTypeLabel('application/pdf', keyOnly)).toBe(`«${MIME_TYPE_KEY_PREFIX}pdf»`);
      // Two types Web UI names the same share one text.
      expect(mimeTypeLabel('application/msword', keyOnly)).toBe(
        mimeTypeLabel(
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          keyOnly,
        ),
      );
    });

    it('gives a type with no name its first extension in capitals, untranslated', () => {
      expect(mimeTypeLabel('audio/mpeg', keyOnly)).toBe('MPGA');
      expect(mimeTypeLabel('application/zip', keyOnly)).toBe('ZIP');
    });

    it('shows any other type as it is, and never reads an object’s own properties', () => {
      expect(mimeTypeLabel('text/x-freemarker', keyOnly)).toBe('text/x-freemarker');
      expect(mimeTypeLabel('__proto__', keyOnly)).toBe('__proto__');
      expect(mimeTypeLabel('constructor', keyOnly)).toBe('constructor');
      expect(mimeTypeLabel('', keyOnly)).toBe('');
    });

    it('holds Web UI’s whole table: 58 names and 767 extension codes', () => {
      expect(WEB_UI_MIME_NAME_KEYS.size).toBe(58);
      expect(WEB_UI_MIME_EXTENSIONS.size).toBe(767);
      for (const type of WEB_UI_MIME_NAME_KEYS.keys())
        expect(WEB_UI_MIME_EXTENSIONS.has(type)).toBe(false);
      for (const code of WEB_UI_MIME_EXTENSIONS.values()) expect(code).toBe(code.toUpperCase());
    });
  });

  describe('bucketLabel', () => {
    it('labels day and week buckets with their day, month buckets with their month', () => {
      expect(bucketLabel('2026-12-29', 'day', 'en-GB')).toBe('29 Dec');
      expect(bucketLabel('2026-12-29', 'week', 'en-GB')).toBe('29 Dec');
      expect(bucketLabel('2026-12-01', 'month', 'en-GB')).toBe('Dec 2026');
    });

    it('formats the calendar day it is given, whatever the zone (no shift to the day before)', () => {
      expect(bucketLabel('2026-01-01', 'day', 'en-US')).toBe('Jan 1');
    });

    it('follows the language, and a tag Intl rejects falls back rather than throwing', () => {
      expect(bucketLabel('2026-12-01', 'month', 'fr')).toBe('déc. 2026');
      expect(() => bucketLabel('2026-12-01', 'month', 'fr_FR.UTF-8')).not.toThrow();
    });
  });

  describe('downloadRows', () => {
    const doc = (i: number, title = `Doc ${i}`): AnalyticsDownload => ({
      id: `id-${i}`,
      count: 100 - i,
      title,
      type: 'File',
      path: `/default-domain/doc-${i}`,
    });

    it('keeps the first 5 in rank order, each opening its document (Q5, Q23)', () => {
      const rows = downloadRows([1, 2, 3, 4, 5, 6, 7].map((i) => doc(i)));
      expect(TOP_DOWNLOADS_ROWS).toBe(5);
      expect(rows.map((r) => r.label)).toEqual(['Doc 1', 'Doc 2', 'Doc 3', 'Doc 4', 'Doc 5']);
      expect(rows.map((r) => r.value)).toEqual([99, 98, 97, 96, 95]);
      expect(rows[0].routerLink).toEqual(['/doc', 'id-1']);
    });

    it('shows all there are when fewer than 5 resolve, and names an untitled one by its path', () => {
      const rows = downloadRows([doc(1), doc(2, '  ')]);
      expect(rows.map((r) => r.label)).toEqual(['Doc 1', '/default-domain/doc-2']);
    });
  });

  describe('documentsCardState', () => {
    const ready = (n: number): AnalyticsWidgetState<number> => ({ status: 'ready', data: n });
    const loading: AnalyticsWidgetState<number> = { status: 'loading' };
    const error: AnalyticsWidgetState<number> = { status: 'error' };
    const forbidden: AnalyticsWidgetState<number> = { status: 'forbidden' };

    it('is ready with both numbers, zero included', () => {
      expect(documentsCardState(ready(1204), ready(0))).toEqual({
        status: 'ready',
        data: { total: 1204, added: 0 },
      });
    });

    it('waits for both, and an error or a refusal in either is the card’s', () => {
      expect(documentsCardState(ready(1), loading).status).toBe('loading');
      expect(documentsCardState(loading, ready(1)).status).toBe('loading');
      expect(documentsCardState(ready(1), error).status).toBe('error');
      expect(documentsCardState(error, loading).status).toBe('error');
      expect(documentsCardState(forbidden, ready(1)).status).toBe('forbidden');
      expect(documentsCardState(forbidden, error).status).toBe('error');
    });
  });
});
