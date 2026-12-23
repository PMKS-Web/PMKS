import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { forceStates, gridStates, jointStates, linkStates } from '../model/utils';

/** What a released gesture asks the caller to do, once. */
export interface GestureOutcome {
  /** A force endpoint moved, so the mechanism has to be rebuilt before saving. */
  rebuild: boolean;
  /** The gesture changed the mechanism, so it earns exactly one undo entry. */
  save: boolean;
  /**
   * The pointer travelled: this was a drag rather than a click.
   *
   * A different question from `save` -- a drag that got refused still
   * travelled, and it must not take the graphs with it either way.
   */
  travelled: boolean;
}

/**
 * The canvas interaction state machine.
 *
 * Four independent enums used to be four fields on NewGridComponent, assigned
 * from roughly a dozen scattered sites; a gesture that forgot one of them left
 * the canvas in a state no single field described. They live here instead,
 * behind named transitions, so the legal moves are enumerable and testable
 * without a DOM.
 *
 * The service also owns *gesture* bookkeeping, which is a different question
 * from "what is in flight": undo is a stack of URL strings, so a drag has to
 * produce exactly one save on release rather than one per pointer-move.
 */
import { CreationStroke } from '../model/creation-stroke';
@Injectable({
  providedIn: 'root',
})
export class DragStateService {
  /** A drag from an armed Add tool's first point, which draws the part (#396). */
  readonly stroke = new CreationStroke();

  private _grid: gridStates = gridStates.waiting;
  private _joint: jointStates = jointStates.waiting;
  private _link: linkStates = linkStates.waiting;
  private _force: forceStates = forceStates.waiting;

  private pointerIsDown = false;
  /**
   * Fires once whenever a press ends, however it ended: released, cancelled,
   * or abandoned by a long press or a pinch. For work that waits for the hand
   * to come up, such as solving a large drawing at full resolution again.
   */
  readonly pressEnded = new Subject<void>();
  private pointerMoved = false;
  private mechanismModified = false;
  /** The creation states this press's release restores, set by `keepCreatingThroughRelease`. */
  private reopenOnRelease?: {
    grid: gridStates;
    joint: jointStates;
    link: linkStates;
    force: forceStates;
  };

  get grid(): gridStates {
    return this._grid;
  }

  get joint(): jointStates {
    return this._joint;
  }

  get link(): linkStates {
    return this._link;
  }

  get force(): forceStates {
    return this._force;
  }

  /** True while a rubber band is being stretched towards a new joint. */
  get isCreatingLink(): boolean {
    return (
      this._grid === gridStates.createJointFromGrid ||
      this._grid === gridStates.createJointFromJoint ||
      this._grid === gridStates.createJointFromLink
    );
  }

  /** True while placing the second end of a link or cylinder. */
  get isCreatingPart(): boolean {
    return this.isCreatingLink || this._grid === gridStates.createCylinder;
  }

  /** True while aiming either end of a new link or cylinder on the canvas. */
  get isAligningCreation(): boolean {
    return (
      this.isCreatingPart ||
      this._grid === gridStates.pickLinkStart ||
      this._grid === gridStates.pickCylinderStart
    );
  }

  /** True while any click-to-place or pick-a-target canvas tool is armed. */
  get isPlacingTool(): boolean {
    return (
      this.isAligningCreation ||
      this._grid === gridStates.placeInSlot ||
      this._grid === gridStates.createForce
    );
  }

  /**
   * The tracing underlay is being moved or resized by its handles.
   *
   * Kept apart from the four enums because it is not mechanism state: it makes
   * `isDragging` true, so the canvas does not pan underneath the gesture, but
   * it never reaches `noteMechanismModified` and so earns no undo entry.
   */
  private backgroundImageHeld = false;

  /** True while an existing object is being moved, as opposed to created. */
  get isDragging(): boolean {
    return (
      this._joint === jointStates.dragging ||
      this._link === linkStates.dragging ||
      this._force === forceStates.draggingStart ||
      this._force === forceStates.draggingEnd ||
      this._force === forceStates.draggingBody ||
      this.backgroundImageHeld
    );
  }

  /**
   * Whether this gesture has actually travelled, rather than merely been held.
   *
   * The distinction a click and a drag are told apart by, which more than the
   * save path needs now: an analysis-mode gesture puts the graphs back on what
   * the reader was studying, and only a gesture that moved something should.
   */
  get travelled(): boolean {
    return this.pointerMoved;
  }

  /** This gesture has changed the mechanism so far, and will be saved on release. */
  get hasModified(): boolean {
    return this.mechanismModified;
  }

  get isPointerDown(): boolean {
    return this.pointerIsDown;
  }

  // --- Creation ---------------------------------------------------------

  beginPickingLinkStart(): void {
    this._grid = gridStates.pickLinkStart;
  }

  beginPickingCylinderStart(): void {
    this._grid = gridStates.pickCylinderStart;
  }

  beginPlacingInSlot(): void {
    this._grid = gridStates.placeInSlot;
  }

  beginCreatingLinkFromGrid(): void {
    this._grid = gridStates.createJointFromGrid;
  }

  beginCreatingLinkFromJoint(): void {
    this._grid = gridStates.createJointFromJoint;
    this._joint = jointStates.creating;
  }

  beginCreatingLinkFromLink(): void {
    this._grid = gridStates.createJointFromLink;
    this._link = linkStates.creating;
  }

  beginCreatingForce(): void {
    this._grid = gridStates.createForce;
    this._force = forceStates.creating;
  }

  /** Two-point cylinder creation: start point chosen, ghost tracking cursor. */
  beginCreatingCylinder(): void {
    this._grid = gridStates.createCylinder;
  }

  /**
   * Keep the creation gesture in flight open through this press's release,
   * which otherwise clears every state. For a click that missed: Attach Link
   * landing on the joint it started from.
   */
  keepCreatingThroughRelease(): void {
    this.reopenOnRelease = {
      grid: this._grid,
      joint: this._joint,
      link: this._link,
      force: this._force,
    };
  }

  /**
   * The pointer came up on a stroke. Returns whether that release finishes
   * the part: only a stroke that travelled, with its link or cylinder still
   * waiting for a second point.
   */
  finishStroke(travelled: boolean): boolean {
    const open = this.isCreatingLink || this._grid === gridStates.createCylinder;
    return this.stroke.release(travelled, open);
  }

  /**
   * A press on the joint a link or cylinder is being attached from: kept open
   * through its release, so a drag from it draws the part and a tap on it
   * says `onMiss` and goes on waiting for the second point.
   */
  pressOnStart(onMiss: () => void): void {
    this.keepCreatingThroughRelease();
    this.stroke.begin(onMiss);
  }

  /**
   * A touch press placing the second end of a link or cylinder anywhere on the
   * canvas: kept open through its release so dragging aims the free end
   * without panning the grid, while a plain tap still commits where lifted.
   */
  pressToPlaceEndpoint(): void {
    this.keepCreatingThroughRelease();
    this.stroke.begin(undefined, true);
  }

  /** A creation gesture reached its second click and produced its object. */
  finishCreating(): void {
    // A creation stroke finishes inside the press that began it (#396), whose
    // release would otherwise reopen the gesture it has just completed.
    this.reopenOnRelease = undefined;
    this._grid = gridStates.waiting;
    this._joint = jointStates.waiting;
    this._link = linkStates.waiting;
    this._force = forceStates.waiting;
  }

  // --- Dragging ---------------------------------------------------------

  beginDraggingJoint(): void {
    this._joint = jointStates.dragging;
  }

  beginDraggingLink(): void {
    this._link = linkStates.dragging;
  }

  beginDraggingForceStart(): void {
    this._force = forceStates.draggingStart;
  }

  beginDraggingForceEnd(): void {
    this._force = forceStates.draggingEnd;
  }

  beginDraggingForceBody(): void {
    this._force = forceStates.draggingBody;
  }

  beginDraggingBackgroundImage(): void {
    this.backgroundImageHeld = true;
  }

  // --- Gesture ----------------------------------------------------------

  /** A pointer went down. Starts a fresh gesture; nothing is owed yet. */
  press(): void {
    this.pointerIsDown = true;
    this.pointerMoved = false;
    this.mechanismModified = false;
  }

  /** The pointer moved at all — not necessarily over anything draggable. */
  notePointerMoved(): void {
    this.pointerMoved = true;
  }

  /** Something in the mechanism actually changed during this gesture. */
  noteMechanismModified(): void {
    this.mechanismModified = true;
  }

  /**
   * The gesture has put things back exactly where it found them.
   *
   * A force follows the hand along its bar now, and a hand that wanders far
   * off the bar and back leaves the force where it started; credited for the
   * wandering, the release would push a URL identical to the last one onto
   * the history, and Undo would be armed with nothing to undo.
   */
  noteMechanismRestored(): void {
    this.mechanismModified = false;
  }

  /**
   * The pointer came up: clear everything in flight and report what the gesture
   * earned. A gesture that moved nothing, or moved the pointer without touching
   * the mechanism, earns no undo entry — that is what keeps a click from
   * pushing a duplicate state onto the history stack.
   */
  release(): GestureOutcome {
    const outcome: GestureOutcome = {
      rebuild: this._force !== forceStates.waiting && this.mechanismModified,
      save: this.pointerMoved && this.mechanismModified,
      // Whether the gesture was a drag rather than a click, which is a
      // different question from whether it changed anything: a drag that got
      // refused still travelled, and the graphs it must not steal are the same
      // graphs either way.
      travelled: this.pointerMoved,
    };
    const reopen = this.reopenOnRelease;
    this.cancel();
    if (reopen) {
      this._grid = reopen.grid;
      this._joint = reopen.joint;
      this._link = reopen.link;
      this._force = reopen.force;
    }
    this.pointerIsDown = false;
    // The credit itself is cleared by the next press(), not here — a released
    // gesture has nothing left to owe.
    return outcome;
  }

  /**
   * Abandon whatever is in flight without crediting the gesture. Used by the
   * middle- and right-button paths, and by creation gestures that get refused.
   */
  cancel(): void {
    this.stroke.drop();
    // Everything the gesture had, including what it had *earned*. The credits
    // used to survive a cancel, so a drag abandoned by a delete left them for
    // the next release to spend: the delete minted one entry, the release
    // minted a second, and the first Undo took back only half of what the
    // reader had just seen happen.
    this.pointerMoved = false;
    this.mechanismModified = false;
    this.reopenOnRelease = undefined;
    this._grid = gridStates.waiting;
    this._joint = jointStates.waiting;
    this._link = linkStates.waiting;
    this._force = forceStates.waiting;
    this.backgroundImageHeld = false;
    // The press is over too. It used to be left latched, so a gesture abandoned
    // rather than released -- which is what a long press and a pinch both are
    // -- left the canvas believing a pointer was still down.
    const wasDown = this.pointerIsDown;
    this.pointerIsDown = false;
    if (wasDown) this.pressEnded.next();
  }
}
