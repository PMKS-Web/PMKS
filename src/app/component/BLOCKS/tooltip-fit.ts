/**
 * Shrink every wrapped tooltip to its longest line.
 *
 * A tooltip is capped at 280px (`styles.scss`, and the Tooltips rule in
 * docs/ui-style-guide.md). A one-line tooltip shrinks to its text by itself,
 * but a box whose text wraps takes the whole cap, however short its lines come
 * out: "Draws this link as a solid disc around its / fixed pin..." broke well
 * short of 280px and left a gutter of empty bubble down the right-hand side.
 * CSS has no width for "as wide as the longest line after wrapping", so it is
 * measured: the lines are read off the text, and the surface is given their
 * width.
 *
 * Material draws every tooltip into the CDK overlay at the end of the
 * document, so one observer on the body sees all of them, whichever component
 * asked.
 *
 * Returns the function that stops watching.
 */
export function fitTooltipsToText(root: HTMLElement = document.body): () => void {
  if (typeof MutationObserver === 'undefined') return () => undefined;
  const pending = new Set<HTMLElement>();
  let frame = 0;
  const flush = (): void => {
    frame = 0;
    pending.forEach((surface) => {
      if (surface.isConnected) fitTooltip(surface);
    });
    pending.clear();
  };
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      // Its text changing, or a tooltip arriving. Not removals: the probe
      // `fitTooltip` measures with comes and goes as a child of the overlay,
      // and answering that would measure again every frame.
      const own = closestSurface(mutation.target);
      if (own) pending.add(own);
      mutation.addedNodes.forEach((node) => {
        if (node instanceof HTMLElement && !node.hasAttribute(PROBE)) {
          surfacesIn(node).forEach((surface) => pending.add(surface));
        }
      });
    });
    if (pending.size && !frame) frame = requestAnimationFrame(flush);
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
  };
}

const SURFACE = '.mdc-tooltip__surface';
const PROBE = 'data-tooltip-probe';

function closestSurface(node: Node): HTMLElement | null {
  const element = node instanceof HTMLElement ? node : node.parentElement;
  return element?.closest<HTMLElement>(SURFACE) ?? null;
}

function surfacesIn(element: HTMLElement): HTMLElement[] {
  return element.matches(SURFACE) ? [element] : [...element.querySelectorAll<HTMLElement>(SURFACE)];
}

/**
 * One surface, to the width of its longest line; a single line is left alone.
 *
 * Measured on an invisible copy rather than on the tooltip itself. Material
 * grows a tooltip in from `scale(0)`, so the one on screen has no width to
 * measure when it arrives, and the copy is the same text, in the same classes,
 * in the same place in the overlay, with nothing scaling it.
 */
export function fitTooltip(surface: HTMLElement): void {
  const tooltip = surface.parentElement;
  const pane = tooltip?.parentElement;
  if (!tooltip || !pane) return;
  const probe = tooltip.cloneNode(true) as HTMLElement;
  probe.setAttribute(PROBE, '');
  probe.style.cssText =
    'position:absolute;left:0;top:0;visibility:hidden;transform:none;animation:none;';
  pane.appendChild(probe);
  const copy = probe.querySelector<HTMLElement>(SURFACE);
  const width = copy ? longestLineWidth(copy) : null;
  probe.remove();
  surface.style.width = width === null ? '' : `${width}px`;
}

/** The surface's width at its longest line, or null when it is one line. */
function longestLineWidth(surface: HTMLElement): number | null {
  surface.style.width = '';
  const range = document.createRange();
  range.selectNodeContents(surface);
  const lines = [...range.getClientRects()].filter((line) => line.width > 0);
  if (new Set(lines.map((line) => Math.round(line.top))).size < 2) return null;
  const longest =
    Math.max(...lines.map((line) => line.right)) - Math.min(...lines.map((line) => line.left));
  const style = getComputedStyle(surface);
  const padding =
    style.boxSizing === 'border-box'
      ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      : 0;
  // A pixel over the measured line, so rounding never wraps a word the
  // measurement had room for.
  return Math.ceil(longest + padding) + 1;
}
