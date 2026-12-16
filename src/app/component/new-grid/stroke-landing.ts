import { Coord } from '../../model/coord';
import { Joint } from '../../model/joint';
import { Link, RealLink } from '../../model/link';
import { NotificationService } from '../../services/notification.service';
import { ViewportService } from '../../services/viewport.service';

/**
 * Whether a stroke would land on its own first point: a wobble past the drag
 * slop that snapped back onto the same grid point. It builds nothing, and the
 * tool keeps waiting for the second point.
 */
export function landsOnItsStart(start: Coord | undefined, landing: Coord): boolean {
  return !!start && Math.hypot(landing.x - start.x, landing.y - start.y) < 1e-9;
}

/**
 * The bar drawn under a screen point, read off the hit paths that carry its id
 * (`AB`, or `AB__wideHit` for the wide touch target). A stroke's release is
 * not a press, so no element has announced what it landed on.
 */
function linkUnderPoint(x: number, y: number, links: Link[]): RealLink | undefined {
  for (const element of document.elementsFromPoint(x, y)) {
    const id = element.id.replace(/__wideHit$/, '');
    const link = id ? links.find((candidate) => candidate.id === id) : undefined;
    if (link instanceof RealLink) return link;
  }
  return undefined;
}

/** Where a stroke ended, independent of the element that captured the finger. */
export function strokeTarget(
  { clientX: x, clientY: y }: MouseEvent,
  joints: readonly Joint[],
  links: Link[]
): Joint | RealLink | 'grid' | undefined {
  // Touch implicitly captures the pointer. The release still reaches the
  // canvas when the finger is over a panel, where it should build nothing.
  const hit = document.elementFromPoint(x, y);
  if (!hit?.closest('svg#canvas')) return;
  // Use the joint under the finger even when it cannot merge. The same
  // refusal that handles a tap on it must also answer this release.
  const id = hit.closest('[data-placement-joint]')?.getAttribute('data-placement-joint');
  return joints.find((joint) => joint.id === id) ?? linkUnderPoint(x, y, links) ?? 'grid';
}

/**
 * What a tap on the joint a part starts from says: the part needs a second,
 * different point. A drag from that joint says nothing, because it draws it.
 */
export function missedOwnJoint(
  part: 'link' | 'cylinder',
  notify: NotificationService,
  viewport: ViewportService
): () => void {
  const needs =
    part === 'link' ? 'A link needs two distinct joints' : 'A cylinder needs two distinct ends';
  const press = viewport.isTouch() ? 'Tap' : 'Click';
  return () =>
    notify.refusal(
      `${part}.already-joined`,
      `${needs}. ${press} another point or joint to finish it.`
    );
}
