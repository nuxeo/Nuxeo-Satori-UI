import {
  NXS_VIEWER_ZOOM_DEFAULT,
  NXS_VIEWER_ZOOM_MAX,
  NXS_VIEWER_ZOOM_MIN,
  NXS_VIEWER_ZOOM_STEPS,
  nxsClampViewerPage,
  nxsClampViewerZoom,
  nxsRotateViewerPages,
  nxsViewerControlsAvailability,
  nxsViewerPageCount,
  nxsViewerPageFromInput,
  nxsViewerRotateTargets,
  nxsViewerZoomFromInput,
  nxsViewerZoomIn,
  nxsViewerZoomOut,
  type NxsViewerRotations,
} from './viewer-controls-math';

describe('viewer zoom steps', () => {
  it('are the steps in the acceptance criteria, in order', () => {
    expect(NXS_VIEWER_ZOOM_STEPS).toEqual([25, 50, 75, 100, 125, 150, 200, 300, 400]);
    expect(NXS_VIEWER_ZOOM_MIN).toBe(25);
    expect(NXS_VIEWER_ZOOM_MAX).toBe(400);
    expect(NXS_VIEWER_ZOOM_DEFAULT).toBe(100);
  });
});

describe('nxsViewerPageCount', () => {
  it.each([
    ['a paged document', 6, 6],
    ['one page', 1, 1],
    ['a fractional count', 3.7, 3],
    ['zero, for a file that is not a paged document', 0, 1],
    ['a negative count', -2, 1],
    ['NaN', Number.NaN, 1],
    ['Infinity', Number.POSITIVE_INFINITY, 1],
  ])('is %s -> %s', (_case, count, expected) => {
    expect(nxsViewerPageCount(count)).toBe(expected);
  });
});

describe('nxsClampViewerPage', () => {
  it.each([
    [3, 6, 3],
    [0, 6, 1],
    [-4, 6, 1],
    [99, 6, 6],
    [2.9, 6, 2],
    [Number.NaN, 6, 1],
    [5, 0, 1],
  ])('limits %s in a %s-page file to %s', (page, count, expected) => {
    expect(nxsClampViewerPage(page, count)).toBe(expected);
  });
});

describe('nxsViewerPageFromInput', () => {
  it.each([
    ['a page in range', '4', 2, 6, 4],
    ['99 becomes N', '99', 2, 6, 6],
    ['0 becomes 1', '0', 3, 6, 1],
    ['a negative number becomes 1', '-3', 3, 6, 1],
    ['surrounding spaces', '  5 ', 2, 6, 5],
    ['a plus sign', '+5', 2, 6, 5],
    ['trailing text after the digits, read as the prototype reads it', '4abc', 2, 6, 4],
    ['a decimal, read as its whole part', '4.9', 2, 6, 4],
    ['the last page of a one-page file', '2', 1, 1, 1],
  ])('goes to the typed page for %s', (_case, text, current, count, expected) => {
    expect(nxsViewerPageFromInput(text, current, count)).toBe(expected);
  });

  it.each([
    ['an empty field', ''],
    ['spaces only', '   '],
    ['letters', 'abc'],
    ['a percent sign alone', '%'],
    ['a leading letter', 'p4'],
  ])('keeps the current page for %s', (_case, text) => {
    expect(nxsViewerPageFromInput(text, 3, 6)).toBe(3);
  });

  it('keeps the current page within range when the count shrank under it', () => {
    expect(nxsViewerPageFromInput('abc', 9, 6)).toBe(6);
  });
});

describe('nxsClampViewerZoom', () => {
  it.each([
    [100, 100],
    [110, 110],
    [150.6, 151],
    [150.4, 150],
    [10, 25],
    [0, 25],
    [-50, 25],
    [1000, 400],
    [Number.NaN, NXS_VIEWER_ZOOM_DEFAULT],
  ])('limits %s to %s', (zoom, expected) => {
    expect(nxsClampViewerZoom(zoom)).toBe(expected);
  });
});

describe('nxsViewerZoomFromInput', () => {
  it.each([
    ['a step', '150', 100, 150],
    ['with a percent sign, as the field shows it', '200%', 100, 200],
    ['a value between steps, kept as typed', '110', 100, 110],
    ['a decimal, rounded up', '150.6', 100, 151],
    ['a decimal, rounded down', '150.4%', 100, 150],
    ['below the range', '10', 100, 25],
    ['0, limited to the range', '0', 100, 25],
    ['above the range', '1000%', 100, 400],
    ['surrounding spaces', ' 75 ', 100, 75],
    ['a comma decimal, as a French or German keyboard types it', '150,6', 100, 151],
    ['a comma decimal with the percent sign', '150,4 %', 100, 150],
    ['a number too large to hold, as the widest zoom', '1e999', 100, 400],
    ['a negative number too large to hold, as the narrowest zoom', '-1e999', 100, 25],
  ])('lands on the typed zoom for %s', (_case, text, current, expected) => {
    expect(nxsViewerZoomFromInput(text, current)).toBe(expected);
  });

  it.each([
    ['an empty field', ''],
    ['letters', 'big'],
    ['a percent sign alone', '%'],
    ['the word Infinity, which parseFloat reads as a number', 'Infinity'],
    ['the word -Infinity', ' -Infinity%'],
  ])('keeps the current zoom for %s', (_case, text) => {
    expect(nxsViewerZoomFromInput(text, 125)).toBe(125);
  });
});

describe('nxsViewerZoomIn and nxsViewerZoomOut', () => {
  it('step through every level and stop at the limits', () => {
    const upward: number[] = [];
    for (let zoom = 25; zoom < 400; zoom = nxsViewerZoomIn(zoom)) upward.push(zoom);
    upward.push(400);
    expect(upward).toEqual([...NXS_VIEWER_ZOOM_STEPS]);
    expect(nxsViewerZoomIn(400)).toBe(400);

    const downward: number[] = [];
    for (let zoom = 400; zoom > 25; zoom = nxsViewerZoomOut(zoom)) downward.push(zoom);
    downward.push(25);
    expect(downward).toEqual([...NXS_VIEWER_ZOOM_STEPS].reverse());
    expect(nxsViewerZoomOut(25)).toBe(25);
  });

  it.each([
    [110, 125, 100],
    [101, 125, 100],
    [399, 400, 300],
    [26, 50, 25],
  ])('move a typed %s to the next step up (%s) or down (%s)', (zoom, up, down) => {
    expect(nxsViewerZoomIn(zoom)).toBe(up);
    expect(nxsViewerZoomOut(zoom)).toBe(down);
  });
});

describe('nxsViewerControlsAvailability', () => {
  it('disables Previous page on the first page and Zoom out at the minimum', () => {
    expect(nxsViewerControlsAvailability(1, 6, 25)).toEqual({
      previousPage: false,
      nextPage: true,
      zoomIn: true,
      zoomOut: false,
    });
  });

  it('disables Next page on the last page and Zoom in at the maximum', () => {
    expect(nxsViewerControlsAvailability(6, 6, 400)).toEqual({
      previousPage: true,
      nextPage: false,
      zoomIn: false,
      zoomOut: true,
    });
  });

  it('disables both page buttons for a file with one page', () => {
    const one = nxsViewerControlsAvailability(1, 1, 100);
    expect(one.previousPage).toBe(false);
    expect(one.nextPage).toBe(false);
    expect(one.zoomIn).toBe(true);
    expect(one.zoomOut).toBe(true);
  });

  it('treats a missing page count as one page', () => {
    const none = nxsViewerControlsAvailability(1, 0, 100);
    expect(none.previousPage).toBe(false);
    expect(none.nextPage).toBe(false);
  });
});

describe('nxsViewerRotateTargets', () => {
  it('turns only the current page while the thumbnails column is closed', () => {
    expect(nxsViewerRotateTargets(3, 6, false, [1, 2, 5])).toEqual([3]);
  });

  it('turns the selected pages, in page order, while the column is open', () => {
    expect(nxsViewerRotateTargets(3, 6, true, [5, 1, 2])).toEqual([1, 2, 5]);
  });

  it('counts one selected page as one target', () => {
    expect(nxsViewerRotateTargets(3, 6, true, [4])).toEqual([4]);
  });

  it('drops repeats and pages outside the file', () => {
    expect(nxsViewerRotateTargets(2, 3, true, [3, 3, 0, 7, 2.5, -1, 2])).toEqual([2, 3]);
  });

  it('turns the current page when nothing valid is selected', () => {
    expect(nxsViewerRotateTargets(2, 3, true, [])).toEqual([2]);
    expect(nxsViewerRotateTargets(2, 3, true, [9])).toEqual([2]);
  });

  it('accepts a Set, as the pages column keeps its selection', () => {
    expect(nxsViewerRotateTargets(1, 4, true, new Set([4, 2]))).toEqual([2, 4]);
  });
});

describe('nxsRotateViewerPages', () => {
  it('turns a page 90 degrees clockwise each time and back to upright after four', () => {
    let rotations: NxsViewerRotations = new Map();
    const seen: Array<number | undefined> = [];
    for (let turn = 0; turn < 4; turn += 1) {
      rotations = nxsRotateViewerPages(rotations, [2]);
      seen.push(rotations.get(2));
    }
    expect(seen).toEqual([90, 180, 270, undefined]);
    expect(rotations.size).toBe(0);
  });

  it('keeps each page its own turn', () => {
    const first = nxsRotateViewerPages(new Map(), [1, 3]);
    const second = nxsRotateViewerPages(first, [3]);
    expect([...second.entries()]).toEqual([
      [1, 90],
      [3, 180],
    ]);
  });

  it('does not change the map it was given', () => {
    const before: NxsViewerRotations = new Map([[1, 90]]);
    nxsRotateViewerPages(before, [1, 2]);
    expect([...before.entries()]).toEqual([[1, 90]]);
  });

  it('returns an equal map when there is nothing to turn', () => {
    const before: NxsViewerRotations = new Map([[2, 180]]);
    expect([...nxsRotateViewerPages(before, []).entries()]).toEqual([[2, 180]]);
  });
});
