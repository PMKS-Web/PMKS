import { pathSparkline, SPARK_HEIGHT, SPARK_WIDTH, timeSparkline } from './sparkline';

const inside = ({ x, y }: { x: number; y: number }) =>
  x >= 0 && x <= SPARK_WIDTH && y >= 0 && y <= SPARK_HEIGHT;

describe('a graph row’s small chart', () => {
  it('draws values against time, highest value at the top', () => {
    const chart = timeSparkline([{ values: [0, 10, 0], color: 'red' }], [0, 5, 10], 11)!;
    expect(chart.lines[0].d.startsWith('M')).toBe(true);
    const [low] = chart.dots(0, [0]);
    const [high] = chart.dots(5, [10]);
    expect(high.y).toBeLessThan(low.y);
    expect(high.x).toBeGreaterThan(low.x);
    expect([low, high].every(inside)).toBe(true);
  });

  it('puts the dot at the playhead’s sample, not at the nearest one it read', () => {
    const chart = timeSparkline([{ values: [0, 1], color: 'red' }], [0, 359], 360)!;
    const [start] = chart.dots(0, [0]);
    const [middle] = chart.dots(180, [0.5]);
    const [end] = chart.dots(359, [1]);
    expect(middle.x).toBeCloseTo((start.x + end.x) / 2, 0);
  });

  it('breaks the line where the solve has no value, rather than joining across it', () => {
    const chart = timeSparkline(
      [{ values: [1, Number.NaN, 2, 3], color: 'red' }],
      [0, 1, 2, 3],
      4
    )!;
    expect(chart.lines[0].d.match(/M/g)?.length).toBe(2);
    expect(chart.dots(1, [Number.NaN])).toEqual([]);
  });

  it('draws a quantity that holds still as a flat line through the middle', () => {
    const chart = timeSparkline([{ values: [2, 2, 2], color: 'red' }], [0, 1, 2], 3)!;
    const [dot] = chart.dots(1, [2]);
    expect(dot.y).toBeCloseTo(SPARK_HEIGHT / 2, 5);
  });

  it('shares one scale between components, as the full plot does', () => {
    const chart = timeSparkline(
      [
        { values: [0, 1], color: 'x' },
        { values: [0, 10], color: 'y' },
      ],
      [0, 1],
      2
    )!;
    const [x, y] = chart.dots(1, [1, 10]);
    expect(y.y).toBeLessThan(x.y);
  });

  it('draws a position as its path, one scale on both axes, y up', () => {
    // A path ten wide and one tall keeps that shape rather than filling the box.
    const chart = pathSparkline([0, 10], [0, 1], 'blue')!;
    const [left] = chart.dots(0, [0, 0]);
    const [right] = chart.dots(1, [10, 1]);
    const scale = (right.x - left.x) / 10;
    expect(left.y - right.y).toBeCloseTo(scale, 5);
    expect([left, right].every(inside)).toBe(true);
  });

  it('has nothing to draw where nothing was solved', () => {
    expect(timeSparkline([{ values: [Number.NaN], color: 'red' }], [0], 2)).toBeUndefined();
    expect(pathSparkline([Number.NaN], [Number.NaN], 'blue')).toBeUndefined();
  });
});
