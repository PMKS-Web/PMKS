// @vitest-environment jsdom
import { ExportPlot } from './export-table.service';
import { plotSvg } from './graph-svg';

describe('exported graph time axis', () => {
  function render(times: number[], series = [times.map(() => 1)]): SVGSVGElement {
    const plot: ExportPlot = {
      title: 'Position of Joint B',
      head: 'Position B',
      unit: 'cm',
      columnKey: 'position',
      partKey: 'B',
      mechanismIndex: 0,
      series: series.map((values, i) => ({ name: `S${i}`, values })),
    };
    const svg = plotSvg(plot, times, { width: 676, height: 360, standalone: true });
    return new DOMParser().parseFromString(svg, 'image/svg+xml')
      .documentElement as unknown as SVGSVGElement;
  }

  function xs(line: Element): number[] {
    return line
      .getAttribute('points')!
      .split(' ')
      .map((point) => Number(point.split(',')[0]));
  }

  /** The plot's left and right edges, read off a curve that spans the whole range. */
  const edges = (() => {
    const all = xs(render([0, 1]).querySelector('polyline')!);
    return { left: all[0], right: all[all.length - 1] };
  })();

  /** Where time `t` falls across the plot, as a fraction of its width. */
  const fraction = (x: number) => (x - edges.left) / (edges.right - edges.left);

  it('places adaptive samples by elapsed time, not by row number', () => {
    const times = [0, 1, 1.25, 1.5, 4];
    const got = xs(render(times).querySelector('polyline')!).map(fraction);
    times.forEach((t, i) => expect(got[i]).toBeCloseTo(t / 4, 9));
  });

  it('uses the same time range for the curve and its endpoint labels', () => {
    const svg = render([2, 3, 6]);
    const got = xs(svg.querySelector('polyline')!).map(fraction);
    [0, 0.25, 1].forEach((want, i) => expect(got[i]).toBeCloseTo(want, 9));
    const labels = [...svg.querySelectorAll('text')].map((el) => el.textContent?.trim() ?? '');
    expect(labels.some((text) => /^2(\.0+)? s$/.test(text))).toBe(true);
    expect(labels.some((text) => /^6(\.0+)? s$/.test(text))).toBe(true);
  });

  it('centers a single sample without nonfinite coordinates', () => {
    const svg = render([0]);
    expect(fraction(Number(svg.querySelector('circle')!.getAttribute('cx')))).toBeCloseTo(0.5, 9);
    expect(svg.outerHTML).not.toMatch(/NaN|Infinity/);
  });

  it('draws a line per series', () => {
    expect(
      render(
        [0, 1, 2],
        [
          [1, 2, 3],
          [3, 2, 1],
        ]
      ).querySelectorAll('polyline')
    ).toHaveLength(2);
  });

  it('keeps missing results as separate runs at their actual timestamps', () => {
    // Joined into one, the picture drew a straight line through exactly the
    // positions it has no answer for -- where the panel's own chart leaves a hole.
    const svg = render([0, 0.1, 0.2, 0.4, 1], [[1, 1, NaN, 1, 1]]);
    const lines = [...svg.querySelectorAll('polyline')];
    expect(lines).toHaveLength(2);
    expect(fraction(xs(lines[1])[0])).toBeCloseTo(0.4, 9);
  });
});
