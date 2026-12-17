import {
  END_GAP,
  TICK_GAP,
  labelWidth,
  MIN_LABEL_ROOM,
  plotPadding,
  widestLabel,
  yAxisGutter,
} from './plot-gutters';

// Apex 5.15's left-axis arithmetic, as `plot-gutters.ts` describes it: the
// axis group sits at gutter - 18 + labels.offsetX, its labels end at the
// group's origin plus `labels.padding`, and its line is drawn 31 + its own
// offset to the right of that origin. The plot begins at the gutter.
function placed(labels: string[]) {
  const axis = yAxisGutter(labels);
  const gutter = axis.labels!.minWidth!;
  const group = gutter - 18 + axis.labels!.offsetX!;
  return {
    gutter,
    labelsEnd: group + axis.labels!.padding!,
    line: group + 31 + axis.axisBorder!.offsetX!,
    widest: widestLabel(labels),
  };
}

describe('plot gutters', () => {
  it('measures a label in the lettering the axis is drawn in', () => {
    // Arial at 11px: a digit is 6.12px, the minus sign 6.42px, the point 3.06px.
    expect(labelWidth('6')).toBeCloseTo(6.12, 1);
    expect(labelWidth('−10')).toBeCloseTo(18.66, 1);
    expect(labelWidth('2.5')).toBeCloseTo(15.29, 1);
  });

  it('makes the gutter as wide as the widest label and the gap, down to a shared floor', () => {
    const short = placed(['0', '2', '4', '6']);
    const decimal = placed(['5.0', '2.5', '0.0', '−2.5']);
    const wide = placed(['30000', '20000', '10000', '0', '−10000']);
    // Short labels take the floor, so plots stacked in one panel share a left edge.
    expect(short.gutter).toBe(MIN_LABEL_ROOM + TICK_GAP);
    expect(decimal.gutter).toBe(short.gutter);
    expect(wide.gutter).toBe(wide.widest + TICK_GAP);
    // Apex clamps the axis between the two, so it can be neither wider nor narrower.
    const axis = yAxisGutter(['6']);
    expect(axis.labels!.maxWidth).toBe(axis.labels!.minWidth);
  });

  it('ends the labels one gap short of the plot, whose edge is the axis line', () => {
    for (const labels of [['6'], ['15', '−10'], ['30000', '−10000'], ['−2.5']]) {
      const at = placed(labels);
      expect(at.line).toBe(at.gutter);
      expect(at.gutter - at.labelsEnd).toBe(TICK_GAP);
      // The widest label therefore starts at the chart's own left edge, or
      // inside it by what the floor leaves over.
      expect(at.labelsEnd - at.widest).toBe(Math.max(0, MIN_LABEL_ROOM - at.widest));
    }
  });

  it('pads the plot on the right for whichever needs more: the end marker or the end label', () => {
    expect(plotPadding(['0', '2', '4', '6']).right).toBe(END_GAP);
    // "6.66" is 22px; centered on the plot's end, half of it hangs past.
    expect(plotPadding(['0', '2.22', '4.44', '6.66']).right).toBe(
      Math.ceil(widestLabel(['6.66']) / 2) + 1
    );
    expect(plotPadding(['0']).left).toBe(0);
  });
});
