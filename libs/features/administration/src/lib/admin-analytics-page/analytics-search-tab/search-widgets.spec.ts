import { describe, expect, it } from 'vitest';
import { analyticsFixture, type AnalyticsFixtureName } from '@agentic-ui/shared/testing';

import {
  type AnalyticsGroups,
  readGroups,
  readHoursOfDay,
  readRanges,
} from '../../analytics-data/analytics-answers';
import { PAGE_INDEX_RANGES, RESULT_COUNT_RANGES } from '../../analytics-data/analytics-queries';
import {
  OTHER_SEARCHES_KEY,
  PACKAGED_HIDDEN_FILTERS,
  PAGE_RANGE_LABEL_KEYS,
  RESULT_RANGE_LABEL_KEYS,
  SEARCH_ANALYTICS_PRESET,
  SHOWN_FILTERS,
  filterLabel,
  filterRows,
  hiddenFilterPatterns,
  hourRows,
  isHiddenFilter,
  rangeRows,
  searchTypeRows,
  termRows,
} from './search-widgets';

/**
 * The Search tab's rules (NXSAT-949) on NXSAT-943's made-up responses, read through 946's own readers, so the
 * numbers checked are the ones the page draws.
 */

// The catalogue as the page has it (`en.json`), with a lookup that answers `null` for a key it lacks.
const CATALOGUE: Readonly<Record<string, string>> = {
  [OTHER_SEARCHES_KEY]: 'Other searches',
  'admin.analytics.search.results-range.none': 'No results',
  'admin.analytics.search.results-range.under-50': 'Less than 50',
  'admin.analytics.search.results-range.from-51-to-200': 'Between 51 and 200',
  'admin.analytics.search.results-range.from-200-to-1000': 'Between 200 and 1000',
  'admin.analytics.search.results-range.over-1000': 'More than 1000',
  'admin.analytics.search.page-range.first': 'First page',
  'admin.analytics.search.page-range.second': 'Page 2',
  'admin.analytics.search.page-range.from-3-to-5': 'Pages 3 to 5',
  'admin.analytics.search.page-range.from-6-to-10': 'Pages 6 to 10',
  'admin.analytics.search.page-range.after-10': 'After 10 pages',
  'admin.analytics.search.filter.ecm_parentId': 'Location',
  'admin.analytics.search.filter.title': 'Title',
  'admin.analytics.search.filter.dc_title': 'Title',
  'admin.analytics.search.filter.dc_creator': 'Author',
};
const lookup = (key: string): string | null => CATALOGUE[key] ?? null;

function groups(name: AnalyticsFixtureName, scenario: 'typical-12m' | 'empty-30d' = 'typical-12m') {
  const read = name === 'S4-results-count' || name === 'S5-page-index' ? readRanges : readGroups;
  const answer = read(analyticsFixture(scenario, name).response);
  if (!answer) throw new Error(`${name} did not read`);
  return answer;
}

describe('Search tab widgets', () => {
  describe('S1 searches by type', () => {
    it('labels the group with no page provider "Other searches" and keeps every other name and count', () => {
      const answer = groups('S1-by-page-provider');
      const rows = searchTypeRows(answer.groups, lookup);

      expect(rows.map((r) => r.value)).toEqual(answer.groups.map((g) => g.count));
      const empty = answer.groups.findIndex((g) => g.key === '');
      expect(empty).toBeGreaterThan(-1); // the fixture has one: the case is real, not hypothetical
      expect(rows[empty].label).toBe('Other searches');
      rows.forEach((row, i) => {
        if (i !== empty) expect(row.label).toBe(answer.groups[i].key);
      });
    });

    it('treats a blank name like an empty one', () => {
      expect(searchTypeRows([{ key: '  ', count: 3 }], lookup)).toEqual([
        { label: 'Other searches', value: 3 },
      ]);
    });
  });

  describe('S2 searches by hour', () => {
    it('gives 24 columns, 00:00 to 23:00, with the totals read from the period', () => {
      const answer = readHoursOfDay(analyticsFixture('typical-12m', 'S2-per-hour').response);
      if (!answer) throw new Error('S2 did not read');
      const rows = hourRows(answer.counts);

      expect(rows).toHaveLength(24);
      expect(rows[0].label).toBe('00:00');
      expect(rows[23].label).toBe('23:00');
      expect(rows.map((r) => r.value)).toEqual(answer.counts);
      expect(rows.reduce((n, r) => n + r.value, 0)).toBe(answer.total);
    });
  });

  describe('S3 most popular search terms', () => {
    it('shows the terms as typed with their counts, in the server order', () => {
      const answer = groups('S3-fulltext-terms');
      expect(termRows(answer.groups)).toEqual(
        answer.groups.map((g) => ({ label: g.key, value: g.count })),
      );
    });
  });

  describe('S4 and S5 ranges', () => {
    it('has a label for every range the queries send', () => {
      expect(Object.keys(RESULT_RANGE_LABEL_KEYS)).toEqual(RESULT_COUNT_RANGES.map((r) => r.key));
      expect(Object.keys(PAGE_RANGE_LABEL_KEYS)).toEqual(PAGE_INDEX_RANGES.map((r) => r.key));
    });

    it('labels S4 in Web UI’s wording, in the request’s order, counts unchanged', () => {
      const answer = groups('S4-results-count');
      const rows = rangeRows(answer.groups, RESULT_RANGE_LABEL_KEYS, lookup);

      expect(rows.map((r) => r.label)).toEqual([
        'No results',
        'Less than 50',
        'Between 51 and 200',
        'Between 200 and 1000',
        'More than 1000',
      ]);
      expect(rows.map((r) => r.value)).toEqual(answer.groups.map((g) => g.count));
    });

    it('labels S5 in Web UI’s wording, counts unchanged', () => {
      const answer = groups('S5-page-index');
      const rows = rangeRows(answer.groups, PAGE_RANGE_LABEL_KEYS, lookup);

      expect(rows.map((r) => r.label)).toEqual([
        'First page',
        'Page 2',
        'Pages 3 to 5',
        'Pages 6 to 10',
        'After 10 pages',
      ]);
      expect(rows.map((r) => r.value)).toEqual(answer.groups.map((g) => g.count));
    });

    it('shows a key it has no label for as the server returned it', () => {
      expect(rangeRows([{ key: 'toString', count: 1 }], RESULT_RANGE_LABEL_KEYS, lookup)).toEqual([
        { label: 'toString', value: 1 },
      ]);
      expect(
        rangeRows([{ key: 'no result', count: 2 }], RESULT_RANGE_LABEL_KEYS, () => null),
      ).toEqual([{ label: 'no result', value: 2 }]);
    });
  });

  describe('S6 most used filters', () => {
    it('hides the packaged internal fields, then shows the first five left with readable names', () => {
      const answer = groups('S6-filters');
      // The fixture's first two are the saved search's own fields, the fourth the trashed flag.
      expect(answer.groups.map((g) => g.key).slice(0, 2)).toEqual([
        'saved:currentPageIndex',
        'saved:queryParams',
      ]);
      const rows = filterRows(answer.groups, PACKAGED_HIDDEN_FILTERS, lookup);

      const kept = answer.groups.filter(
        (g) => !g.key.startsWith('saved:') && !g.key.endsWith(':ecm_trashed'),
      );
      expect(rows.map((r) => r.value)).toEqual(kept.slice(0, SHOWN_FILTERS).map((g) => g.count));
      expect(rows[0]).toEqual({ label: 'Location', value: kept[0].count });
      expect(rows.some((r) => r.label.startsWith('saved:'))).toBe(false);
      expect(rows.some((r) => r.label.includes('ecm_trashed'))).toBe(false);
    });

    it('takes five after hiding, not five before', () => {
      const many: AnalyticsGroups['groups'] = [
        { key: 'saved:currentPageIndex', count: 90 },
        { key: 'saved:queryParams', count: 80 },
        ...Array.from({ length: 8 }, (_, i) => ({ key: `s:f${i}`, count: 70 - i })),
      ];
      const rows = filterRows(many, PACKAGED_HIDDEN_FILTERS, lookup);
      expect(rows.map((r) => r.label)).toEqual(['s:f0', 's:f1', 's:f2', 's:f3', 's:f4']);
    });

    it('is empty when every filter returned is hidden', () => {
      expect(
        filterRows([{ key: 'saved:queryParams', count: 5 }], PACKAGED_HIDDEN_FILTERS, lookup),
      ).toEqual([]);
    });

    it('shows a field with no label as its id, and tells two rows with the same label apart', () => {
      const rows = filterRows(
        [
          { key: 'defaults:dc_creator_agg', count: 9 },
          { key: 'advanced:dc_creator', count: 7 },
          { key: 'acme:priority', count: 5 },
          { key: 'defaults:dc_title', count: 3 },
        ],
        PACKAGED_HIDDEN_FILTERS,
        lookup,
      );
      expect(rows).toEqual([
        { label: 'Author (defaults:dc_creator_agg)', value: 9 },
        { label: 'Author (advanced:dc_creator)', value: 7 },
        { label: 'acme:priority', value: 5 },
        { label: 'Title', value: 3 },
      ]);
    });

    it('looks up a field name only when it is a plain name', () => {
      const asked: string[] = [];
      const record = (key: string) => (asked.push(key), null);
      expect(filterLabel('defaults:ecm_fulltext', record)).toBeNull();
      expect(filterLabel('x:a.b', record)).toBeNull();
      expect(filterLabel('x:', record)).toBeNull();
      expect(asked).toEqual(['admin.analytics.search.filter.ecm_fulltext']);
    });
  });

  it('falls back to the id, not a blank, when a catalogue entry is blanked', () => {
    const blank = () => '';
    expect(searchTypeRows([{ key: '', count: 1 }], blank)[0].label).toBe(OTHER_SEARCHES_KEY);
    expect(filterRows([{ key: 'defaults:dc_creator', count: 2 }], [], blank)).toEqual([
      { label: 'defaults:dc_creator', value: 2 },
    ]);
  });

  describe('the hidden-filter patterns', () => {
    it.each([
      ['saved:*', 'saved:currentPageIndex', true],
      ['saved:*', 'saved:', true],
      ['saved:*', 'advanced_content:saved', false],
      ['*:ecm_trashed', 'advanced_content:ecm_trashed', true],
      ['*:ecm_trashed', 'advanced_content:ecm_trashed_at', false],
      ['advanced_content:title', 'advanced_content:title', true],
      ['advanced_content:title', 'advanced_content:Title', false],
      ['a*b*c', 'aXbYc', true],
      ['a*b*c', 'acb', false],
      ['ab*ba', 'aba', false],
      ['*', 'anything', true],
    ])('%s hides %s: %s', (pattern, id, hidden) => {
      expect(isHiddenFilter(id, [pattern])).toBe(hidden);
    });

    it('uses the packaged list when the manifest says nothing', () => {
      expect(hiddenFilterPatterns({})).toEqual(['saved:*', '*:ecm_trashed']);
    });

    it('uses a package’s list in place of ours, so a customer can unhide and hide', () => {
      const presets = { [SEARCH_ANALYTICS_PRESET]: { hiddenFilters: ['*:ecm_parentId'] } };
      const hidden = hiddenFilterPatterns(presets);
      expect(hidden).toEqual(['*:ecm_parentId']);

      const rows = filterRows(groups('S6-filters').groups, hidden, lookup);
      expect(rows[0].label).toBe('saved:currentPageIndex');
      expect(rows.some((r) => r.label === 'Location')).toBe(false);
    });

    it('hides nothing for an empty list', () => {
      expect(hiddenFilterPatterns({ [SEARCH_ANALYTICS_PRESET]: { hiddenFilters: [] } })).toEqual(
        [],
      );
    });

    it.each([
      ['no preset', {}],
      ['a preset that is not an object', { [SEARCH_ANALYTICS_PRESET]: ['saved:*'] }],
      ['a list that is not a list', { [SEARCH_ANALYTICS_PRESET]: { hiddenFilters: 'saved:*' } }],
      ['a preset with no list', { [SEARCH_ANALYTICS_PRESET]: { other: true } }],
    ])('keeps ours for %s', (_, presets) => {
      expect(hiddenFilterPatterns(presets)).toBe(PACKAGED_HIDDEN_FILTERS);
    });

    it('drops entries that are not text, blank or too long, and trims the rest', () => {
      const presets = {
        [SEARCH_ANALYTICS_PRESET]: {
          hiddenFilters: [' saved:* ', 3, null, '', '   ', 'x'.repeat(201), 'a:b'],
        },
      };
      expect(hiddenFilterPatterns(presets)).toEqual(['saved:*', 'a:b']);
    });
  });

  it('reads the empty scenario as nothing to show', () => {
    expect(groups('S1-by-page-provider', 'empty-30d').total).toBe(0);
    expect(groups('S6-filters', 'empty-30d').groups).toEqual([]);
  });
});
