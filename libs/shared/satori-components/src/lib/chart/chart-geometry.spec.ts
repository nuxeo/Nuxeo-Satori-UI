import {
  NXS_CHART_COLORS,
  NXS_DONUT_GEOMETRY,
  nxsChartAxisMax,
  nxsChartCategories,
  nxsChartColumnCentre,
  nxsChartTooltipShift,
  nxsDonutAnchors,
  nxsLinePointX,
  nxsChartColor,
  nxsChartItems,
  nxsChartLabel,
  nxsChartLines,
  nxsChartMax,
  nxsChartPeak,
  nxsChartShares,
  nxsChartTicks,
  nxsChartValue,
  nxsDonutArcs,
  nxsDonutRadius,
  nxsLinePoints,
} from './chart-geometry';

/** The parts of a `stroke-dasharray` as numbers. */
const dash = (value: string): number[] => value.split(' ').map(Number);

describe('chart colours', () => {
  it('follow the design guide order: purple, blue, pink, teal, yellow, green, red', () => {
    expect([...NXS_CHART_COLORS]).toEqual([
      'purple',
      'blue',
      'pink',
      'teal',
      'yellow',
      'green',
      'red',
    ]);
  });

  it('are taken in order and start again after red', () => {
    expect([0, 1, 6, 7, 8].map((i) => nxsChartColor(i))).toEqual([
      'purple',
      'blue',
      'red',
      'purple',
      'blue',
    ]);
  });

  it('keep a colour a datum names, and ignore one that is not a chart colour', () => {
    expect(nxsChartColor(0, 'teal')).toBe('teal');
    expect(nxsChartColor(1, 'orange')).toBe('blue');
    expect(nxsChartColor(2, 42)).toBe('pink');
  });
});

describe('reading values and labels', () => {
  it('reads a finite number of zero or more as itself', () => {
    expect(nxsChartValue(0)).toBe(0);
    expect(nxsChartValue(12.5)).toBe(12.5);
  });

  it('reads a negative, non-finite or non-number value as 0', () => {
    for (const bad of [-3, Number.NaN, Infinity, -Infinity, '12', null, undefined, {}]) {
      expect(nxsChartValue(bad)).toBe(0);
    }
  });

  it('reads a non-string label as empty', () => {
    expect(nxsChartLabel('Note')).toBe('Note');
    expect(nxsChartLabel(undefined)).toBe('');
    expect(nxsChartLabel(7)).toBe('');
  });
});

describe('nxsChartItems', () => {
  it('is empty for anything but an array', () => {
    for (const bad of [null, undefined, 'x', 3, { label: 'a', value: 1 }]) {
      expect(nxsChartItems(bad)).toEqual([]);
    }
  });

  it('skips entries that are not objects and reads the rest', () => {
    expect(nxsChartItems([null, 'x', { label: 'Note', value: -1 }, { value: 4 }])).toEqual([
      { label: 'Note', value: 0, color: 'purple' },
      { label: '', value: 4, color: 'blue' },
    ]);
  });

  it('gives each item the next colour, or the one it names', () => {
    expect(
      nxsChartItems([
        { label: 'a', value: 1 },
        { label: 'b', value: 1, color: 'red' },
        { label: 'c', value: 1 },
      ]).map((item) => item.color),
    ).toEqual(['purple', 'red', 'pink']);
  });

  it('gives every item one colour when asked, unless an item names a valid one', () => {
    expect(
      nxsChartItems(
        [
          { label: 'a', value: 1 },
          { label: 'b', value: 1, color: 'green' },
          { label: 'c', value: 1, color: 'not-a-colour' },
        ],
        'blue',
      ).map((item) => item.color),
    ).toEqual(['blue', 'green', 'blue']);
  });

  it('keeps duplicate labels as separate items', () => {
    expect(
      nxsChartItems([
        { label: 'a', value: 1 },
        { label: 'a', value: 2 },
      ]),
    ).toHaveLength(2);
  });
});

describe('nxsChartLines and nxsChartCategories', () => {
  it('gives every series exactly one value per category', () => {
    const [line] = nxsChartLines([{ label: 'Created', values: [1, 2, 3, 4] }], 3);
    expect(line.values).toEqual([1, 2, 3]);
    const [short] = nxsChartLines([{ label: 'Created', values: [5] }], 3);
    expect(short.values).toEqual([5, 0, 0]);
  });

  it('reads a series without values as zeros, and anything but an array as no series', () => {
    expect(nxsChartLines([{ label: 'x', values: 'nope' }], 2)[0].values).toEqual([0, 0]);
    expect(nxsChartLines(undefined, 2)).toEqual([]);
  });

  it('colours series in the guide order unless one names its own', () => {
    expect(
      nxsChartLines([{ values: [] }, { values: [], color: 'teal' }], 0).map((l) => l.color),
    ).toEqual(['purple', 'teal']);
  });

  it('reads categories as text', () => {
    expect(nxsChartCategories(['Mon', 2, null])).toEqual(['Mon', '', '']);
    expect(nxsChartCategories('Mon')).toEqual([]);
  });
});

describe('nxsDonutArcs', () => {
  const radius = nxsDonutRadius();
  const circumference = 2 * Math.PI * radius;

  it('centres the ring inside the drawing', () => {
    expect(radius).toBe((NXS_DONUT_GEOMETRY.size - NXS_DONUT_GEOMETRY.ring) / 2);
  });

  it('draws nothing with no values or only zeros', () => {
    expect(nxsDonutArcs([])).toEqual([]);
    expect(nxsDonutArcs([0, 0])).toEqual([]);
  });

  it('draws a single slice as the whole ring, with no gap', () => {
    const [arc] = nxsDonutArcs([5]);
    const [length, rest] = dash(arc.dashArray);
    expect(length).toBeCloseTo(circumference, 2);
    expect(rest).toBeCloseTo(0, 2);
    expect(arc.dashOffset).toBe(0);
  });

  it('sizes slices by share, less the gap, each starting where the one before began plus its share', () => {
    const arcs = nxsDonutArcs([1, 3]);
    const gap = NXS_DONUT_GEOMETRY.gap;
    expect(dash(arcs[0].dashArray)[0]).toBeCloseTo(circumference / 4 - gap, 2);
    expect(dash(arcs[1].dashArray)[0]).toBeCloseTo((circumference * 3) / 4 - gap, 2);
    expect(arcs[0].dashOffset).toBe(0);
    expect(arcs[1].dashOffset).toBeCloseTo(-circumference / 4, 2);
  });

  it('keeps one arc per value, a zero value drawing nothing, and no gap when one slice is drawn', () => {
    const arcs = nxsDonutArcs([0, 2, 0]);
    expect(arcs).toHaveLength(3);
    expect(dash(arcs[0].dashArray)[0]).toBe(0);
    expect(dash(arcs[1].dashArray)[0]).toBeCloseTo(circumference, 2);
    expect(dash(arcs[2].dashArray)[0]).toBe(0);
  });

  it('never draws a negative length for a slice smaller than the gap', () => {
    const arcs = nxsDonutArcs([0.0001, 1000]);
    expect(dash(arcs[0].dashArray)[0]).toBe(0);
  });

  it('reports each arc’s drawn length, 0 for a slice the gap uses up', () => {
    const arcs = nxsDonutArcs([10000, 3]);
    expect(arcs[0].length).toBeGreaterThan(0);
    expect(arcs[1].length).toBe(0);
  });
});

describe('the value axis', () => {
  it('has four equal round steps from 0', () => {
    expect(nxsChartAxisMax(100)).toBe(100);
    expect(nxsChartAxisMax(101)).toBe(200);
    expect(nxsChartAxisMax(7)).toBe(8);
    expect(nxsChartAxisMax(30)).toBe(40);
    expect(nxsChartAxisMax(1)).toBe(1);
  });

  it('uses 2.5 steps only where they stay whole or the values are fractions', () => {
    expect(nxsChartAxisMax(10)).toBe(20); // not 2.5, 5, 7.5, 10
    expect(nxsChartAxisMax(90)).toBe(100); // steps of 25
    expect(nxsChartAxisMax(0.9)).toBe(1); // steps of 0.25
  });

  it('keeps the scale of small fractions, with distinct equal steps', () => {
    expect(nxsChartAxisMax(0.0002)).toBe(0.0002);
    expect(nxsChartTicks(nxsChartAxisMax(0.0015)).map((tick) => tick.value)).toEqual([
      0, 0.0005, 0.001, 0.0015, 0.002,
    ]);
    expect(nxsChartTicks(0.3).map((tick) => tick.value)).toEqual([0, 0.075, 0.15, 0.225, 0.3]);
  });

  it('runs from 0 to 4 with nothing above zero', () => {
    expect(nxsChartAxisMax(0)).toBe(4);
    expect(nxsChartAxisMax(Number.NaN)).toBe(4);
  });

  it('places five gridlines from the bottom to the top', () => {
    expect(nxsChartTicks(200)).toEqual([
      { value: 0, percent: 0 },
      { value: 50, percent: 25 },
      { value: 100, percent: 50 },
      { value: 150, percent: 75 },
      { value: 200, percent: 100 },
    ]);
  });
});

describe('nxsChartMax', () => {
  it('gives the largest value across every list, 0 with nothing above it', () => {
    expect(nxsChartMax([[1, 7], [3], []])).toBe(7);
    expect(nxsChartMax([])).toBe(0);
    expect(nxsChartMax([[0, 0]])).toBe(0);
  });

  it('handles more values than a spread into Math.max can take', () => {
    // 2,000,000 values: `Math.max(...values)` throws a RangeError well before this.
    const long = new Array<number>(1_000_000).fill(1);
    expect(nxsChartMax([long, [...long.slice(1), 9]])).toBe(9);
  });
});

describe('nxsChartShares', () => {
  it('gives each value its share of the maximum', () => {
    expect(nxsChartShares([0, 5, 10], 10)).toEqual([0, 50, 100]);
  });

  it('caps at 100 and is all 0 with a maximum of 0', () => {
    expect(nxsChartShares([20], 10)).toEqual([100]);
    expect(nxsChartShares([0, 0], 0)).toEqual([0, 0]);
  });
});

describe('nxsLinePoints', () => {
  it('runs from the left edge to the right, 0 at the bottom', () => {
    expect(nxsLinePoints([0, 50, 100], 100)).toBe('0,100 50,50 100,0');
  });

  it('draws a single value as a level line', () => {
    expect(nxsLinePoints([25], 100)).toBe('0,75 100,75');
  });

  it('is empty with no values', () => {
    expect(nxsLinePoints([], 100)).toBe('');
  });
});

describe('nxsChartPeak', () => {
  it('finds the largest value and its first position', () => {
    expect(nxsChartPeak([3, 9, 9, 1])).toEqual({ value: 9, index: 1 });
  });

  it('reports the first position when every value is 0, and -1 with none', () => {
    expect(nxsChartPeak([0, 0])).toEqual({ value: 0, index: 0 });
    expect(nxsChartPeak([])).toEqual({ value: 0, index: -1 });
  });
});

describe('tooltip positions', () => {
  it('anchors each slice at the middle of its arc, clockwise from 12 o’clock', () => {
    const radius = (nxsDonutRadius() / NXS_DONUT_GEOMETRY.size) * 100;
    const [first, second] = nxsDonutAnchors([1, 1]);
    expect(first.x).toBeCloseTo(50 + radius, 2); // 3 o'clock
    expect(first.y).toBeCloseTo(50, 2);
    expect(second.x).toBeCloseTo(50 - radius, 2); // 9 o'clock
    expect(nxsDonutAnchors([0, 0])).toEqual([]);
  });

  it('slides the tooltip from start-aligned to end-aligned across the plot', () => {
    expect(nxsChartTooltipShift(0)).toBe('translate(0%, -100%)');
    expect(nxsChartTooltipShift(50)).toBe('translate(-50%, -100%)');
    expect(nxsChartTooltipShift(100)).toBe('translate(-100%, -100%)');
    expect(nxsChartTooltipShift(140)).toBe('translate(-100%, -100%)');
  });

  it('centres a column in its share of the plot, and a line point where the line draws it', () => {
    expect(nxsChartColumnCentre(0, 4)).toBe(12.5);
    expect(nxsChartColumnCentre(0, 0)).toBe(0);
    expect(nxsLinePointX(2, 3)).toBe(100);
    expect(nxsLinePointX(0, 1)).toBe(50);
  });
});
