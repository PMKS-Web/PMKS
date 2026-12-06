/**
 * TEMPORARY, for #396 on the hardware; delete with src/assets/edge-test.html
 * before #401 merges.
 *
 * Opened with `#edges` after the address, it prints what the runway sees on
 * the phone itself: whether the browser asked for it, whether it is laid,
 * where the page is scrolled and where the canvas is, what clips, and which
 * fixed boxes stand near an edge (iOS 26 Safari paints a solid bar behind its
 * chrome when one does). Two buttons force the runway on or off and reload.
 */
export function showRunwayReadout(): void {
  if (typeof window === 'undefined' || !window.location.hash.includes('edges')) return;
  const box = document.createElement('div');
  Object.assign(box.style, {
    position: 'fixed',
    top: '30%',
    left: '24px',
    right: '24px',
    zIndex: '99999',
    padding: '10px',
    borderRadius: '12px',
    background: 'rgb(255 255 240 / 0.95)',
    border: '1px solid rgb(0 0 0 / 0.3)',
    font: '11px ui-monospace, monospace',
    whiteSpace: 'pre-wrap',
    pointerEvents: 'auto',
  });
  const text = document.createElement('div');
  const force = (value: string | null): void => {
    try {
      if (value) localStorage.setItem('pmksCanvasRunway', value);
      else localStorage.removeItem('pmksCanvasRunway');
    } catch {
      // Private window: nothing to force with.
    }
    window.location.reload();
  };
  const button = (label: string, value: string | null): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    Object.assign(b.style, { margin: '8px 8px 0 0', padding: '8px 12px', fontSize: '14px' });
    b.addEventListener('click', () => force(value));
    return b;
  };
  const tried: string[] = [];
  const trial = (label: string, run: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    Object.assign(b.style, { margin: '8px 8px 0 0', padding: '8px 12px', fontSize: '14px' });
    b.addEventListener('click', () => {
      run();
      tried.push(label);
      b.disabled = true;
    });
    return b;
  };
  // 1. Safari is said to look at its bars again only when the page scrolls.
  const nudge = (): void => {
    const y = Math.round(window.scrollY);
    window.scrollTo(0, y - 1);
    requestAnimationFrame(() => window.scrollTo(0, y));
  };
  // 2. A fixed box near an edge is said to make Safari paint a solid bar.
  const hideFixed = (): void => {
    for (const el of document.querySelectorAll<HTMLElement>('*')) {
      if (el === box || box.contains(el)) continue;
      if (getComputedStyle(el).position === 'fixed')
        el.style.setProperty('display', 'none', 'important');
    }
    nudge();
  };
  // 4. The mode card alone, since it floats 12px off the bottom edge.
  const hideSheet = (): void => {
    for (const el of document.querySelectorAll<HTMLElement>('.panel.sheet, .sheetHandle')) {
      el.style.setProperty('display', 'none', 'important');
    }
    nudge();
  };
  // 3. The test page that reached under both bars drew its grid as a plain div.
  const plainGrid = (): void => {
    const grid = document.createElement('div');
    Object.assign(grid.style, {
      position: 'absolute',
      left: '0',
      top: 'calc(-1 * var(--runway, 0px))',
      width: '100vw',
      height: 'var(--runway-canvas, 100lvh)',
      backgroundColor: 'white',
      backgroundImage:
        'linear-gradient(rgb(40 80 220 / 0.35), rgb(40 80 220 / 0.35)),' +
        'linear-gradient(rgb(220 40 40 / 0.45), rgb(220 40 40 / 0.45)),' +
        'linear-gradient(rgb(0 0 0 / 0.12) 1px, transparent 1px),' +
        'linear-gradient(90deg, rgb(0 0 0 / 0.12) 1px, transparent 1px)',
      backgroundSize: '100% 24px, 100% 24px, 40px 40px, 40px 40px',
      backgroundPosition: 'top, bottom, 0 0, 0 0',
      backgroundRepeat: 'no-repeat, no-repeat, repeat, repeat',
    });
    document.body.prepend(grid);
    document.getElementById('canvas')?.style.setProperty('visibility', 'hidden');
    nudge();
  };
  box.append(
    text,
    button('Force runway on', 'on'),
    button('Clear force', null),
    document.createElement('br'),
    trial('1 Nudge scroll', nudge),
    trial('2 Hide fixed', hideFixed),
    trial('3 Plain grid', plainGrid),
    trial('4 Hide sheet only', hideSheet)
  );
  const show = (): void => {
    if (!box.isConnected) document.body.append(box);
    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    const canvas = document.getElementById('canvas')?.getBoundingClientRect();
    const view = window.visualViewport;
    let forced = '?';
    try {
      forced = String(localStorage.getItem('pmksCanvasRunway'));
    } catch {
      forced = 'no storage';
    }
    const near: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('*')) {
      if (el === box || box.contains(el)) continue;
      const s = getComputedStyle(el);
      if (s.position !== 'fixed' && s.position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      const gapTop = Math.round(r.top);
      const gapBottom = Math.round(window.innerHeight - r.bottom);
      if (r.width < window.innerWidth * 0.6 || (gapTop > 24 && gapBottom > 24)) continue;
      const id = el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0];
      near.push(
        `${el.tagName.toLowerCase()}${id} ${Math.round(r.width)}x${Math.round(r.height)} ` +
          `top ${gapTop} bot ${gapBottom} ${s.display} ${s.visibility}`
      );
    }
    text.textContent = [
      `touch-callout ${CSS.supports('-webkit-touch-callout', 'none')}  ` +
        `standalone ${matchMedia('(display-mode: standalone)').matches}  forced ${forced}`,
      `runway class ${document.documentElement.classList.contains('canvasRunway')}`,
      `scroll ${Math.round(scrollX)},${Math.round(scrollY)}  inner ${innerWidth}x${innerHeight}  ` +
        `screen ${screen.width}x${screen.height}`,
      `visual ${Math.round(view?.height ?? 0)} top ${Math.round(view?.offsetTop ?? 0)}`,
      `canvas top ${Math.round(canvas?.top ?? NaN)} bottom ${Math.round(canvas?.bottom ?? NaN)}`,
      `html ${root.overflowY} ${root.position}  body ${body.overflowY} ${body.position} ${body.top}`,
      `fixed near an edge: ${near.length ? '\n  ' + near.join('\n  ') : 'none'}`,
      `tried: ${tried.join(', ') || 'nothing'}`,
      navigator.userAgent.match(/OS [\d_]+/)?.[0] ?? '',
    ].join('\n');
  };
  setInterval(show, 500);
  setTimeout(show, 0);
}
