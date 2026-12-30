import { LOCALE_ID, inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService, type InterpolationParameters } from '@ngx-translate/core';
import { merge } from 'rxjs';

import type { NxsChartValueFormatter } from './chart-geometry';

/** What every chart needs to put its numbers and its own words into text. */
export interface NxsChartText {
  /** Changes with the language or the catalogue; read it inside a `computed()` that translates. */
  readonly translations: Signal<unknown>;
  /** A key from the application's catalogue, as `instant()` gives it. */
  translate(key: string, params?: InterpolationParameters): string;
  /** A value as text: the page's formatter when it gave one, else a number in the app's locale. */
  format(value: number, formatter: NxsChartValueFormatter | null): string;
  /** Parts joined as a list in the app's locale: "a, b and c" in English, "a, b et c" in French. */
  list(parts: readonly string[]): string;
}

/**
 * The text helpers a chart uses, created in its injection context. Numbers and lists follow
 * Angular's `LOCALE_ID`, as the other library components' dates do; words come from the
 * application's catalogue under `satori-components.chart.*`.
 */
export function injectNxsChartText(): NxsChartText {
  const translateService = inject(TranslateService);
  const locale = inject(LOCALE_ID);
  const numbers = new Intl.NumberFormat(locale);
  const lists = new Intl.ListFormat(locale, { type: 'unit', style: 'short' });
  const translations = toSignal(
    merge(translateService.onLangChange, translateService.onTranslationChange),
    { initialValue: null },
  );
  return {
    translations,
    translate: (key, params) => translateService.instant(key, params) as string,
    format: (value, formatter) => (formatter ? formatter(value) : numbers.format(value)),
    list: (parts) => lists.format(parts),
  };
}
