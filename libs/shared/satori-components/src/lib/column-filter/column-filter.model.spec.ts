import { nxsColumnFilterActive } from './column-filter.model';

describe('nxsColumnFilterActive', () => {
  it('is false for nothing', () => {
    expect(nxsColumnFilterActive(null)).toBe(false);
    expect(nxsColumnFilterActive(undefined)).toBe(false);
  });

  it('is false for blank text and true for text', () => {
    expect(nxsColumnFilterActive('')).toBe(false);
    expect(nxsColumnFilterActive('   ')).toBe(false);
    expect(nxsColumnFilterActive('report')).toBe(true);
  });

  it('is true for a list only when it holds a choice', () => {
    expect(nxsColumnFilterActive([])).toBe(false);
    expect(nxsColumnFilterActive(['Note'])).toBe(true);
  });

  it('is true for a range with either end', () => {
    expect(nxsColumnFilterActive({ from: null, to: null })).toBe(false);
    expect(nxsColumnFilterActive({ from: '2026-01-02', to: null })).toBe(true);
    expect(nxsColumnFilterActive({ from: null, to: '2026-01-02' })).toBe(true);
  });
});
