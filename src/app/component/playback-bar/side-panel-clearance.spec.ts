// @vitest-environment jsdom
import { fittedScrubWidth } from './side-panel-clearance';

/** A row with a transport and a scrub card at the given boxes, jsdom having no layout. */
function rowWith(
  transport: { left: number; bottom?: number },
  scrub: { width: number; bottom?: number }
): HTMLElement {
  const row = document.createElement('div');
  const lead = document.createElement('div');
  lead.className = 'transportCard';
  const card = document.createElement('div');
  card.className = 'scrubCard';
  lead.getBoundingClientRect = () =>
    ({ left: transport.left, bottom: transport.bottom ?? 800 }) as DOMRect;
  card.getBoundingClientRect = () =>
    ({ width: scrub.width, bottom: scrub.bottom ?? 800 }) as DOMRect;
  row.append(lead, card);
  return row;
}

describe('the width the scrub card keeps', () => {
  it('narrows by the overlap with the analysis card and one gap', () => {
    // The analysis card ends at 412; one gap past it is 424.
    expect(fittedScrubWidth(rowWith({ left: 400 }, { width: 520 }), 12)).toBe(496);
  });

  it('keeps its own width when the cluster is already clear', () => {
    expect(fittedScrubWidth(rowWith({ left: 500 }, { width: 520 }), 12)).toBeNull();
  });

  it('never goes under the width the card is laid out for', () => {
    expect(fittedScrubWidth(rowWith({ left: 100 }, { width: 520 }), 12)).toBeNull();
  });

  it('waits while the cluster is wrapped onto two lines', () => {
    const row = rowWith({ left: 400, bottom: 800 }, { width: 520, bottom: 720 });
    expect(fittedScrubWidth(row, 12)).toBeUndefined();
  });
});
