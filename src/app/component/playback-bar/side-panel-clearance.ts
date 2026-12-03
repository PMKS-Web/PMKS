/**
 * How the playback cluster and the side panel above-left of it share the
 * bottom of the window.
 *
 * The panel runs to the status strip unless a playback card reaches under it,
 * in which case it stops above the cluster -- the clearance the playback bar
 * publishes. A card that only just reaches under it gives way first.
 */
export function publishSidePanelClearance(row: HTMLElement, clearance: number, gap: number): void {
  const panel = document.querySelector('app-left-tabs .panel:not(.sheet)');
  const right = panel?.getBoundingClientRect().right ?? 0;
  giveWay(row, right, gap);
  const collides = Array.from(row.querySelectorAll('.transportCard, .scrubCard')).some((card) => {
    const box = card.getBoundingClientRect();
    return box.width > 0 && box.left < right + gap;
  });
  const root = document.documentElement.style;
  if (collides) root.setProperty('--edit-panel-clearance', `${clearance}px`);
  else root.removeProperty('--edit-panel-clearance');
}

/**
 * How much narrower the scrub card may go so the side panel beside it can run
 * to the bottom of the window.
 *
 * When the cluster only just reaches under the panel, shortening the panel by
 * the whole height of the cluster costs a graph's worth of room to save a few
 * pixels of scrub card. Within this much, the card gives way instead; past it,
 * the panel stops above the cluster as before. 120 covers the analysis panel
 * at a 1440px window, the commonest laptop width, where the overlap is 109.
 */
export const SCRUB_GIVES_PX = 120;

/** The narrowest the scrub card is laid out for: its own `min-width`. */
export const SCRUB_FLOOR_PX = 250;

/**
 * Narrow the scrub card just enough to clear the side panel, when that is a
 * little: see `SCRUB_GIVES_PX`.
 *
 * Measured against the card's natural width every time -- the cap is taken
 * off, the row read, and the cap put back or not -- so a wider window or a
 * narrower panel lets the card grow back rather than keeping a squeeze it no
 * longer needs. All of it happens before the next frame, so the observer
 * watching the row sees only the width it ends at.
 *
 * Only while the cluster is one line: wrapped, the scrub card is on a line of
 * its own and narrowing it moves nothing else. The row is right-aligned, so
 * every pixel the card gives up moves the transport, its left-hand end, one
 * pixel clear of the panel.
 */
export function giveWay(row: HTMLElement, panelRight: number, gap: number): void {
  const scrub = row.querySelector<HTMLElement>('.scrubCard');
  const transport = row.querySelector<HTMLElement>('.transportCard');
  if (!scrub) return;
  scrub.style.removeProperty('max-width');
  if (!transport || panelRight <= 0) return;
  const card = scrub.getBoundingClientRect();
  const lead = transport.getBoundingClientRect();
  const oneLine = Math.abs(card.bottom - lead.bottom) < 2;
  const overlap = Math.ceil(panelRight + gap - lead.left);
  if (!oneLine || overlap <= 0 || overlap > SCRUB_GIVES_PX) return;
  if (card.width - overlap < SCRUB_FLOOR_PX) return;
  scrub.style.maxWidth = `${Math.floor(card.width - overlap)}px`;
}
