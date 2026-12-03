import { giveWay, SCRUB_GIVES_PX } from './side-panel-clearance';

/** A row with a transport and a scrub card at the given boxes, jsdom having no layout. */
function rowWith(
  transport: { left: number; bottom?: number },
  scrub: { width: number; bottom?: number }
) {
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
  return { row, card };
}

describe('the scrub card giving way to the side panel', () => {
  it('narrows by exactly the overlap when the overlap is small', () => {
    const { row, card } = rowWith({ left: 400 }, { width: 520 });
    giveWay(row, 428, 12);
    expect(card.style.maxWidth).toBe('480px');
  });

  it('leaves the card alone once the overlap is more than it may give', () => {
    const { row, card } = rowWith({ left: 440 - SCRUB_GIVES_PX - 1 }, { width: 520 });
    giveWay(row, 428, 12);
    expect(card.style.maxWidth).toBe('');
  });

  it('never goes under the width the card is laid out for', () => {
    const { row, card } = rowWith({ left: 400 }, { width: 280 });
    giveWay(row, 428, 12);
    expect(card.style.maxWidth).toBe('');
  });

  it('does nothing while the cluster is wrapped onto two lines', () => {
    const { row, card } = rowWith({ left: 400, bottom: 800 }, { width: 520, bottom: 720 });
    giveWay(row, 428, 12);
    expect(card.style.maxWidth).toBe('');
  });

  it('takes an old cap off when the panel no longer reaches the cluster', () => {
    const { row, card } = rowWith({ left: 600 }, { width: 480 });
    card.style.maxWidth = '480px';
    giveWay(row, 428, 12);
    expect(card.style.maxWidth).toBe('');
  });
});
