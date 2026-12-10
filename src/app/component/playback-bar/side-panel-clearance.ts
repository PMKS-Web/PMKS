/**
 * How the playback cluster and the side panel above-left of it share the
 * bottom of the window.
 *
 * The panel runs to the status strip unless a playback card reaches under it,
 * in which case it stops above the cluster -- the clearance the playback bar
 * publishes.
 */

/**
 * The room the panel's frame keeps around its card for the card's shadow:
 * `$shadow-room` in left-tabs.vars.scss. The frame is what the page measures;
 * the card is what a reader sees, and the gap to the cluster is from the card.
 */
const SHADOW_ROOM_PX = 16;

/**
 * Where the analysis panel's card ends: `$card-inset` from the window, then
 * the 400px `.page3` of left-tabs.component.scss. The scrub card is sized once
 * against this, the narrow analysis panel, so it never changes with the mode.
 */
const ANALYSIS_CARD_RIGHT_PX = 12 + 400;

/** The narrowest the scrub card is laid out for: its own `min-width`. */
export const SCRUB_FLOOR_PX = 250;

/** Publish whether the side panel has to stop above the cluster. */
export function publishSidePanelClearance(row: HTMLElement, clearance: number, gap: number): void {
  const panel = document.querySelector('app-left-tabs .panel:not(.sheet)');
  const frame = panel?.getBoundingClientRect().right ?? 0;
  const card = frame > 0 ? frame - SHADOW_ROOM_PX : 0;
  const collides = Array.from(row.querySelectorAll('.transportCard, .scrubCard')).some((one) => {
    const box = one.getBoundingClientRect();
    return box.width > 0 && box.left < card + gap;
  });
  const root = document.documentElement.style;
  if (collides) root.setProperty('--edit-panel-clearance', `${clearance}px`);
  else root.removeProperty('--edit-panel-clearance');
}

/**
 * The width the scrub card keeps, worked out once: narrow enough that the
 * cluster stands one gap clear of the analysis panel, so the panel runs to the
 * bottom of the window beside it.
 *
 * Once, and then held. A card that resized on every mode change and every
 * window resize was a control that moved under the reader; the analysis panel
 * is the narrow one that needs the room, and Edit, being narrower still, is
 * clear of a card sized for it.
 *
 * `undefined` while it cannot be decided yet -- no transport on the row, or the
 * cluster wrapped onto two lines, where narrowing the card moves nothing else.
 * `null` when no width will do: the card would have to go under its floor, so
 * it keeps its own and the panel stops above the cluster as before. The row is
 * right-aligned, so every pixel the card gives up moves the transport, its
 * left-hand end, one pixel clear of the panel.
 */
export function fittedScrubWidth(row: HTMLElement, gap: number): number | null | undefined {
  const scrub = row.querySelector<HTMLElement>('.scrubCard');
  const transport = row.querySelector<HTMLElement>('.transportCard');
  if (!scrub || !transport) return undefined;
  const card = scrub.getBoundingClientRect();
  const lead = transport.getBoundingClientRect();
  if (card.width <= 0 || Math.abs(card.bottom - lead.bottom) >= 2) return undefined;
  const overlap = Math.ceil(ANALYSIS_CARD_RIGHT_PX + gap - lead.left);
  if (overlap <= 0) return null;
  const fitted = Math.floor(card.width - overlap);
  return fitted >= SCRUB_FLOOR_PX ? fitted : null;
}

export function noteWidth(like: HTMLElement, text: string): number {
  const probe = document.createElement('span');
  probe.textContent = text;
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(like).font}`;
  like.parentElement?.appendChild(probe);
  const width = probe.offsetWidth;
  probe.remove();
  return width;
}
