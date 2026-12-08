import {
  NXS_VIEWER_READING_LINE,
  nxsViewerPageAtReadingLine,
  nxsViewerSelectPages,
  nxsViewerSelectionForPage,
  nxsViewerSelectionMode,
} from './viewer-pages-math';

describe('nxsViewerSelectionMode', () => {
  it.each([
    ['a plain click', {}, 'single'],
    ['Ctrl', { ctrlKey: true }, 'toggle'],
    ['Cmd', { metaKey: true }, 'toggle'],
    ['Shift', { shiftKey: true }, 'range'],
    [
      'Ctrl and Shift, Ctrl winning as in the prototype',
      { ctrlKey: true, shiftKey: true },
      'toggle',
    ],
  ])('reads %s as %s', (_case, event, expected) => {
    expect(nxsViewerSelectionMode(event)).toBe(expected);
  });
});

describe('nxsViewerSelectPages', () => {
  it('selects only the clicked page on a plain click', () => {
    expect(nxsViewerSelectPages([1, 2, 3], 5, 1, 6, 'single')).toEqual([5]);
  });

  it('adds a page with Ctrl or Cmd, kept in page order', () => {
    expect(nxsViewerSelectPages([4], 2, 4, 6, 'toggle')).toEqual([2, 4]);
  });

  it('removes a selected page with Ctrl or Cmd', () => {
    expect(nxsViewerSelectPages([2, 4], 4, 4, 6, 'toggle')).toEqual([2]);
  });

  it('never removes the last selected page', () => {
    expect(nxsViewerSelectPages([3], 3, 3, 6, 'toggle')).toEqual([3]);
  });

  it.each([
    ['forwards', 2, 5, [2, 3, 4, 5]],
    ['backwards', 5, 2, [2, 3, 4, 5]],
    ['on the current page', 3, 3, [3]],
  ])(
    'selects a range with Shift, %s from the current page',
    (_case, current, clicked, expected) => {
      expect(nxsViewerSelectPages([current], clicked, current, 6, 'range')).toEqual(expected);
    },
  );

  it('replaces the selection with the range, as the prototype does', () => {
    expect(nxsViewerSelectPages([1, 6], 4, 3, 6, 'range')).toEqual([3, 4]);
  });

  it('ranges from the clicked page alone when the current page is outside the file', () => {
    expect(nxsViewerSelectPages([], 2, 9, 6, 'range')).toEqual([2]);
  });

  it.each([0, 7, 2.5, Number.NaN])('changes nothing for a click on page %s', (clicked) => {
    expect(nxsViewerSelectPages([2, 4], clicked, 2, 6, 'single')).toEqual([2, 4]);
  });

  it('drops selected pages a shorter file does not have', () => {
    expect(nxsViewerSelectPages([2, 9, 2, 0], 3, 2, 4, 'toggle')).toEqual([2, 3]);
  });

  it('accepts a Set, and does not change it', () => {
    const before = new Set([1, 3]);
    expect(nxsViewerSelectPages(before, 2, 1, 4, 'toggle')).toEqual([1, 2, 3]);
    expect([...before]).toEqual([1, 3]);
  });
});

describe('nxsViewerSelectionForPage', () => {
  it('moves a single selection to the page on screen', () => {
    expect(nxsViewerSelectionForPage([2], 5, 6)).toEqual([5]);
  });

  it('keeps a selection of several pages', () => {
    expect(nxsViewerSelectionForPage([4, 2], 5, 6)).toEqual([2, 4]);
  });

  it('selects the page on screen when nothing is selected', () => {
    expect(nxsViewerSelectionForPage([], 3, 6)).toEqual([3]);
  });

  it('keeps a valid single selection when the page given is outside the file', () => {
    expect(nxsViewerSelectionForPage([2], 9, 6)).toEqual([2]);
    expect(nxsViewerSelectionForPage([], 9, 6)).toEqual([1]);
  });
});

describe('nxsViewerPageAtReadingLine', () => {
  // A 1000px-high area at the top of the window: the reading line is at 350.
  const area = { top: 0, height: 1000 };

  it('reads at 35% of the area', () => {
    expect(NXS_VIEWER_READING_LINE).toBe(0.35);
  });

  it('is page 1 before any page reaches the line', () => {
    expect(nxsViewerPageAtReadingLine([400, 1400, 2400], area.top, area.height)).toBe(1);
  });

  it('is the last page whose top is at or above the line', () => {
    expect(nxsViewerPageAtReadingLine([-1200, -100, 350, 1300], area.top, area.height)).toBe(3);
    expect(nxsViewerPageAtReadingLine([-1200, -100, 351, 1300], area.top, area.height)).toBe(2);
  });

  it('measures the line from the area top, not the window top', () => {
    // An area 400 high starting at 200: the line is at 200 + 400 * 0.35 = 340, not at 140.
    expect(nxsViewerPageAtReadingLine([100, 360], 200, 400)).toBe(1);
    expect(nxsViewerPageAtReadingLine([100, 340], 200, 400)).toBe(2);
  });

  it('is page 1 with no pages or a collapsed area', () => {
    expect(nxsViewerPageAtReadingLine([], 0, 1000)).toBe(1);
    expect(nxsViewerPageAtReadingLine([10, 20], 0, -5)).toBe(1);
  });
});
