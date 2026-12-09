import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { testTranslateModule } from '@agentic-ui/testing/i18n';

import { formatFileSize, itemsText, updatedText, whenText } from './collection-format';

describe('collection-format', () => {
  let translate: TranslateService;
  const now = new Date(2026, 11, 4, 15, 30);

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [testTranslateModule()] });
    translate = TestBed.inject(TranslateService);
  });

  describe('itemsText', () => {
    it('says "1 item" for one and "N items" otherwise, including none', () => {
      expect(itemsText(translate, 1)).toBe('1 item');
      expect(itemsText(translate, 0)).toBe('0 items');
      expect(itemsText(translate, 12)).toBe('12 items');
    });
  });

  describe('whenText', () => {
    it('says Today for any time on the same day', () => {
      expect(whenText(translate, 'en-US', new Date(2026, 11, 4, 0, 5).toISOString(), now)).toBe(
        'Today',
      );
      expect(whenText(translate, 'en-US', new Date(2026, 11, 4, 23, 59).toISOString(), now)).toBe(
        'Today',
      );
    });

    it('says Yesterday for the day before, even a few minutes before midnight', () => {
      expect(whenText(translate, 'en-US', new Date(2026, 11, 3, 23, 59).toISOString(), now)).toBe(
        'Yesterday',
      );
    });

    it('writes the date from the day before that', () => {
      expect(whenText(translate, 'en-US', new Date(2026, 11, 2, 12).toISOString(), now)).toBe(
        'Dec 2, 2026',
      );
    });

    it('follows the locale it is given', () => {
      expect(whenText(translate, 'de-DE', new Date(2026, 9, 28, 12).toISOString(), now)).toBe(
        '28.10.2026',
      );
    });

    it('is blank for no date, or one that is not a date', () => {
      expect(whenText(translate, 'en-US', undefined, now)).toBe('');
      expect(whenText(translate, 'en-US', 'not a date', now)).toBe('');
    });
  });

  describe('updatedText', () => {
    it('reads "Updated Just now" for a collection changed since the page loaded, whatever the server says', () => {
      expect(updatedText(translate, 'en-US', '2020-01-01T00:00:00Z', true)).toBe(
        'Updated Just now',
      );
    });

    it('reads "Updated" and the date otherwise, and nothing when there is no date', () => {
      expect(updatedText(translate, 'en-US', new Date(2026, 9, 28, 12).toISOString(), false)).toBe(
        'Updated Oct 28, 2026',
      );
      expect(updatedText(translate, 'en-US', undefined, false)).toBe('');
    });
  });

  describe('formatFileSize', () => {
    it('writes the size as the prototype does, with a decimal under 10 and none from 10', () => {
      expect(formatFileSize(0)).toBe('0 B');
      expect(formatFileSize(512)).toBe('512 B');
      expect(formatFileSize(7_987)).toBe('7.8 KB');
      expect(formatFileSize(41_984)).toBe('41 KB');
      expect(formatFileSize(8_493_466)).toBe('8.1 MB');
      expect(formatFileSize(1_887_437)).toBe('1.8 MB');
      expect(formatFileSize(5 * 1024 ** 3)).toBe('5.0 GB');
    });

    it('is blank where there is no size to write', () => {
      expect(formatFileSize(null)).toBe('');
      expect(formatFileSize(undefined)).toBe('');
      expect(formatFileSize(Number.NaN)).toBe('');
      expect(formatFileSize(-1)).toBe('');
    });
  });
});
