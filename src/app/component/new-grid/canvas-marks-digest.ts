import { Joint, PrisJoint, RealJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { MechanismService } from '../../services/mechanism.service';
import type { Channel, SliderMark } from '../../services/slider-mark.service';

type CanvasMarks = { marks: SliderMark[]; channels: Channel[] };

export class CanvasMarksDigest {
  private markCache?: { key: string; value: CanvasMarks };

  cachedMarks(key: string, draw: () => CanvasMarks): CanvasMarks {
    if (this.markCache?.key !== key) {
      this.markCache = { key, value: draw() };
    }
    return this.markCache.value;
  }

  /**
   * Every drive's direction, as one string.
   *
   * The mark caches below are keyed on where things are, and reversing a drive
   * moves nothing at all — so without this, flipping one machine's direction
   * redraws no arrows. One entry per driven joint rather than one boolean for
   * the drawing, because each machine turns its own way.
   */
  private driveDirections(joints: Joint[], drivenClockwise: (joint: Joint) => boolean): string {
    return joints
      .filter((joint) => (joint as RealJoint).input)
      .map((joint) => `${joint.id}:${drivenClockwise(joint) ? 1 : 0}`)
      .join(',');
  }

  /**
   * Every link's color, as one string.
   *
   * A mark can be painted in a link's own color — a Slide's weld plate is its
   * rider's, a cylinder's skin is its barrel's — so recoloring changes a mark
   * while moving nothing at all. Every cache down here is keyed on where things
   * *are*, and a color is the one edit that changes what is drawn without
   * changing that, so it has to be in the key or the panel shows the new color
   * beside a canvas still wearing the old one.
   */
  private linkPaint(mechanism: MechanismService): string {
    return mechanism
      .getLinks()
      .map((link) => `${link.id}:${(link as RealLink).fill}`)
      .join(',');
  }

  /**
   * The strings the mark caches are keyed on, written once per revision.
   *
   * The fingerprint below is deliberately exhaustive -- every coordinate,
   * flag, color, drive direction and slot binding that can change a mark --
   * and building it walks every joint and every link. That was fine on a
   * four-bar. On a workbench of forty-nine joints it was the lag: change
   * detection reads `channelList` through several bindings per link, on each
   * of the hundred-odd passes a second the app runs even at rest, so the
   * string was being rebuilt about ten thousand times a second with nothing
   * moving. Every mutation that can change it goes through `updateMechanism`
   * or `applyPose`, and both move a revision; so the fingerprint is rebuilt
   * when a revision has moved and compared by reference otherwise. The key
   * itself is kept, rather than the revisions alone, so a revision that
   * changed nothing the marks draw (a rename, a tracer's path) still hits.
   */
  private digestMemo?: {
    pose: number;
    solve: number;
    cylinders: number;
    scale: number;
    painted: number;
    paint: string;
    forward: string;
    marksKey: string;
  };

  read(
    mechanism: MechanismService,
    scale: number,
    drivenClockwise: (joint: Joint) => boolean
  ): { paint: string; forward: string; marksKey: string } {
    const pose = mechanism.poseRevision;
    const solve = mechanism.solveRevision;
    const cylinders = mechanism.cylinderRevision;
    // A recolor bumps none of the mechanism's revisions -- nothing moved and
    // nothing needs solving -- so a memo checked on those alone answered
    // with the old paint, and a cylinder kept its old color until a drag or
    // a play made it look again. The links' own paint revision is the fourth
    // key.
    const painted = RealLink.paintRevision;
    const memo = this.digestMemo;
    if (
      memo &&
      memo.pose === pose &&
      memo.solve === solve &&
      memo.cylinders === cylinders &&
      memo.scale === scale &&
      memo.painted === painted
    ) {
      return memo;
    }
    const joints = mechanism.getJoints();
    const r = 0.15 * scale;
    const paint = this.linkPaint(mechanism);
    const forward = this.driveDirections(joints, drivenClockwise);
    const marksKey =
      `${r}|${paint}|${forward}|` +
      joints
        .map((joint) => {
          const real = joint as RealJoint;
          const base = `${joint.id},${joint.x.toFixed(6)},${joint.y.toFixed(6)},${real.ground},${real.input},${real.isWelded}`;
          // Rebinding a slot changes its channel without moving anything, and a
          // grounded guide's angle turns its whole mark while every coordinate
          // in the mechanism stays exactly where it was -- so both have to be in
          // here, or editing the angle field redraws nothing.
          //
          // `rotates` too: it decides whether the mark draws a weld plate or
          // its riders, and it moves no joint at all. The bit lived on the
          // coincident pin, so it used to arrive in that joint's own `base`.
          return joint instanceof PrisJoint
            ? `${base},${joint.rotates},${joint.angle_rad},${joint.carrier?.id},${joint.slotJointA?.id},${joint.slotJointB?.id}`
            : base;
        })
        .join(';');
    this.digestMemo = { pose, solve, cylinders, scale, painted, paint, forward, marksKey };
    return this.digestMemo;
  }
}
