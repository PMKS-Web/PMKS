import { Coord } from '../../model/coord';
import { Force } from '../../model/force';
import { Joint, RealJoint } from '../../model/joint';
import { Link, RealLink } from '../../model/link';
import { TutorialEditorGuide, tutorialPlacement } from '../../model/tutorial-editor-guide';
import { gridStates } from '../../model/utils';
import { DragStateService } from '../../services/drag-state.service';
import { NotificationService } from '../../services/notification.service';
import { ViewportService } from '../../services/viewport.service';

export interface CreationStart {
  readonly grid: gridStates;
  readonly cylinderCreateAt: RealJoint | undefined;
  readonly linkCreateFrom: Joint | Link | undefined;
}

/** True for a touch/pen primary pointerdown while placing a link or cylinder's second end. */
export function isTouchEndpointDown(
  event: MouseEvent | undefined,
  isCreatingPart: boolean
): event is PointerEvent {
  return (
    isCreatingPart &&
    event instanceof PointerEvent &&
    event.type === 'pointerdown' &&
    event.button === 0 &&
    event.pointerType !== 'mouse'
  );
}

/** The existing joint an armed creation gesture started from, if any. */
function creationStartJoint({
  grid,
  cylinderCreateAt,
  linkCreateFrom,
}: CreationStart): RealJoint | undefined {
  if (grid === gridStates.createCylinder) return cylinderCreateAt;
  return linkCreateFrom instanceof RealJoint ? linkCreateFrom : undefined;
}

/** Whether `target` is the same joint an armed creation gesture started from. */
function isCreationStartJoint(target: unknown, startJoint: RealJoint | undefined): boolean {
  return !!startJoint && target instanceof RealJoint && target.id === startJoint.id;
}

/** Start a touch preview stroke for placing a link or cylinder's second end. */
export function startTouchEndpointStroke(
  dragState: DragStateService,
  start: CreationStart,
  clicked: unknown,
  notify: NotificationService,
  viewport: ViewportService
): void {
  if (isCreationStartJoint(clicked, creationStartJoint(start))) {
    const part = dragState.grid === gridStates.createCylinder ? 'cylinder' : 'link';
    dragState.pressOnStart(missedOwnJoint(part, notify, viewport));
  } else {
    dragState.pressToPlaceEndpoint();
  }
}

/** Whether a creation gesture's start part and landing part belong to different mechanisms. */
export function creationCrossesMachines(
  from: Joint | Link | Force | undefined,
  onto: unknown,
  mechanismOf: (part: Joint | Link | Force) => number
): boolean {
  if (!from || !(onto instanceof Joint || onto instanceof Link)) return false;
  const a = mechanismOf(from);
  const b = mechanismOf(onto);
  return a !== -1 && b !== -1 && a !== b;
}

/** Where a stroke ended, excluding the joint an armed creation started from. */
export function resolveStrokeTarget(
  event: MouseEvent,
  joints: readonly Joint[],
  links: Link[],
  start: CreationStart
): Joint | RealLink | 'grid' | undefined {
  const target = strokeTarget(event, joints, links);
  return !target || isCreationStartJoint(target, creationStartJoint(start)) ? undefined : target;
}

/** Check whether an armed creation landing is refused by a tutorial or mechanism rule. */
export function creationLandingRefusal(opts: {
  cylinder: boolean;
  landed: Joint | undefined;
  from: Joint | Link | undefined;
  mergeTarget: Joint | undefined;
  onGrid: boolean;
  start: Coord | undefined;
  end: Coord;
  guide: TutorialEditorGuide | undefined;
  attachRefusal: (part: Joint | Link | undefined) => { code: string; long: string } | undefined;
  dragState: DragStateService;
  notify: NotificationService;
}): 'allow' | 'retry' | 'cancel' {
  const placement =
    opts.guide &&
    tutorialPlacement(opts.guide, {
      kind: opts.cylinder ? 'cylinder' : 'bar',
      source: opts.from,
      target: opts.landed ?? opts.mergeTarget,
      grid: opts.onGrid,
      start: opts.start,
      end: opts.end,
    });
  if (placement === 'retry') {
    opts.dragState.keepCreatingThroughRelease();
    opts.notify.refusal(
      'tutorial.place-free-end',
      'Place the new end on an open spot on the grid, away from the existing joints and links.'
    );
    return 'retry';
  }
  const closed = opts.attachRefusal(opts.landed) ?? opts.attachRefusal(opts.from);
  if (!closed && placement !== 'cancel') return 'allow';
  if (closed) opts.notify.refusal(closed.code, closed.long);
  return 'cancel';
}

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
