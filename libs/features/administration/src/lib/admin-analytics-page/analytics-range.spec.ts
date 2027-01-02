import { describe, expect, it } from 'vitest';

import {
  ANALYTICS_RANGE_CHOICES,
  addAnalyticsDays,
  addAnalyticsMonths,
  analyticsDayOf,
  analyticsDayToDate,
  analyticsToday,
  customRangeProblem,
  isAnalyticsRangeChoice,
  parseAnalyticsDay,
  presetAnalyticsRange,
} from './analytics-range';
import * as dataRange from '../analytics-data/analytics-queries';

describe('analytics-range', () => {
  it('offers the ticket’s four choices only, in order (Q18b)', () => {
    expect(ANALYTICS_RANGE_CHOICES).toEqual(['7d', '30d', '12m', 'custom']);
    expect(isAnalyticsRangeChoice('30d')).toBe(true);
    expect(isAnalyticsRangeChoice('3m')).toBe(false);
    expect(isAnalyticsRangeChoice(undefined)).toBe(false);
  });

  it('reads only real calendar days', () => {
    expect(parseAnalyticsDay('2026-02-28')).toEqual([2026, 2, 28]);
    expect(parseAnalyticsDay('2026-02-29')).toBeNull();
    expect(parseAnalyticsDay('2026-2-1')).toBeNull();
    expect(parseAnalyticsDay('2026-02-01T00:00')).toBeNull();
    expect(parseAnalyticsDay(20260201)).toBeNull();
  });

  it('takes the day from the browser’s zone, not UTC (Q7c)', () => {
    // 23:30 local on 31 December is 31 December here, whatever UTC says.
    const lateEvening = new Date(2026, 11, 31, 23, 30);
    expect(analyticsDayOf(lateEvening)).toBe('2026-12-31');
    expect(analyticsToday(new Date(2027, 0, 1, 0, 5))).toBe('2027-01-01');
    const back = analyticsDayToDate('2026-03-29');
    expect([back?.getFullYear(), back?.getMonth(), back?.getDate(), back?.getHours()]).toEqual([
      2026, 2, 29, 0,
    ]);
    expect(analyticsDayToDate('nope')).toBeNull();
  });

  it('moves by days across month and year ends', () => {
    expect(addAnalyticsDays('2027-01-01', -7)).toBe('2026-12-25');
    expect(addAnalyticsDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('moves by months, clamped to the month’s last day', () => {
    expect(addAnalyticsMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addAnalyticsMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(addAnalyticsMonths('2026-12-31', -12)).toBe('2025-12-31');
  });

  it('has no copy of its own of the range type’s rules: the page and the data service share one', () => {
    // NXSAT-948: 946 and 947 each had the month arithmetic. The page re-exports the data service's.
    expect(addAnalyticsMonths).toBe(dataRange.addAnalyticsMonths);
    expect(parseAnalyticsDay).toBe(dataRange.parseAnalyticsDay);
    // The 12-month rule the presets use is the service's own: the longest preset is a range it accepts, one day
    // more is not.
    const longest = presetAnalyticsRange('12m', '2026-03-31');
    expect(dataRange.isValidAnalyticsRange(longest)).toBe(true);
    expect(
      dataRange.isValidAnalyticsRange({ ...longest, from: addAnalyticsDays(longest.from, -1) }),
    ).toBe(false);
  });

  it('counts the presets back from today as Web UI does, today included', () => {
    const today = '2026-12-31';
    expect(presetAnalyticsRange('7d', today)).toEqual({ from: '2026-12-24', to: today });
    expect(presetAnalyticsRange('30d', today)).toEqual({ from: '2026-12-01', to: today });
    expect(presetAnalyticsRange('12m', today)).toEqual({ from: '2025-12-31', to: today });
  });

  describe('customRangeProblem', () => {
    const today = '2026-12-31';

    it('accepts a range up to 12 calendar months ending today', () => {
      expect(customRangeProblem('2025-12-31', '2026-12-31', today)).toBeNull();
      expect(customRangeProblem('2026-06-01', '2026-06-01', today)).toBeNull();
    });

    it('refuses one day more than 12 months', () => {
      expect(customRangeProblem('2025-12-30', '2026-12-31', today)).toBe('too-long');
    });

    it('refuses a To after today', () => {
      expect(customRangeProblem('2026-12-01', '2027-01-01', today)).toBe('future');
    });

    it('refuses From after To', () => {
      expect(customRangeProblem('2026-06-02', '2026-06-01', today)).toBe('order');
    });

    it('refuses a missing or unreal day', () => {
      expect(customRangeProblem(null, '2026-06-01', today)).toBe('missing');
      expect(customRangeProblem('2026-06-01', undefined, today)).toBe('missing');
      expect(customRangeProblem('2026-02-30', '2026-06-01', today)).toBe('missing');
    });

    it('applies the 12-month rule the data service applies (from >= to minus 12 months)', () => {
      // 28 Feb 2025 minus 12 months is 28 Feb 2024: the earliest From.
      expect(customRangeProblem('2024-02-28', '2025-02-28', '2026-01-01')).toBeNull();
      expect(customRangeProblem('2024-02-27', '2025-02-28', '2026-01-01')).toBe('too-long');
    });
  });
});
