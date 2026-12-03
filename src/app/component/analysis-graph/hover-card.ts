/**
 * The card that follows the pointer along a plot, written by hand rather than
 * left to Apex.
 *
 * Apex's own was a gray title bar over a list of large round markers, in its
 * own type and its own corners: the one card on the panel that looked like it
 * came from somewhere else. This one is a card like the panel's: the moment,
 * then a row per curve -- a short stroke in the curve's color, the same mark
 * the table under the plot uses, its name, and the number with its unit. A curve
 * from before a drag is the faint second line under the one it was.
 */

/** What Apex hands a `custom` tooltip: the parts this reads. */
export interface HoverContext {
  dataPointIndex: number;
  w: {
    globals: {
      series: number[][];
      seriesX: number[][];
      seriesNames: string[];
      colors: string[];
      collapsedSeriesIndices?: number[];
    };
  };
}

const BEFORE = / before$/;

/** A number as the panel writes one: two decimals, and a real minus. */
function reading(value: number): string {
  return value.toFixed(2).replace('-', '−');
}

/** Only ever the names this file is handed by its own chart, but escaped all the same. */
function escaped(text: string): string {
  return text.replace(/[&<>"']/g, (one) => `&#${one.charCodeAt(0)};`);
}

/** The card's markup at one sample, or nothing when there is nothing at it. */
export function hoverCard({ dataPointIndex, w }: HoverContext, unit: string): string {
  const { series, seriesX, seriesNames, colors } = w.globals;
  const hidden = new Set(w.globals.collapsedSeriesIndices ?? []);
  const rows: string[] = [];
  let time: number | undefined;
  // Live curves first, each followed by its own earlier one: the order a
  // reader compares them in, whatever order Apex was given them.
  const order = seriesNames
    .map((name, index) => ({ name, index }))
    .sort((a, b) => Number(BEFORE.test(a.name)) - Number(BEFORE.test(b.name)));
  for (const { name, index } of order) {
    const value = series[index]?.[dataPointIndex];
    if (hidden.has(index) || value === undefined || !Number.isFinite(value)) continue;
    time ??= seriesX[index]?.[dataPointIndex];
    const before = BEFORE.test(name);
    // "Z" is a magnitude, which needs no name: the row above the plot says it.
    const label = name.replace(BEFORE, '').replace(/^Z ?/, '');
    rows.push(
      `<div class="hoverCardRow${before ? ' is-before' : ''}">` +
        `<span class="hoverCardMark${before ? ' is-dashed' : ''}" style="--mark:${escaped(colors[index] ?? '')}"></span>` +
        `<span class="hoverCardName">${escaped(before ? (label ? `${label} before` : 'Before') : label)}</span>` +
        `<span class="hoverCardValue">${reading(value)}<span class="hoverCardUnit">${escaped(unit)}</span></span>` +
        `</div>`
    );
  }
  if (!rows.length) return '';
  const moment = time === undefined ? '' : `<div class="hoverCardTime">${reading(time)} s</div>`;
  return `<div class="hoverCard">${moment}${rows.join('')}</div>`;
}
