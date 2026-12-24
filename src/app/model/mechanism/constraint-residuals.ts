import { Joint, PrisJoint, RealJoint } from '../joint';
import { bodiesUnder, Link } from '../link';

/**
 * How far a solved configuration is from satisfying each constraint.
 *
 * Every closed-form step in the position solver answers some constraint. These
 * functions state those constraints independently of the formula that solves
 * them, so a test can assert that an answer satisfies its own constraint rather
 * than only that it matches a number someone wrote down.
 *
 * They also back the post-solve rigidity guard in `Mechanism`: after a cycle is
 * walked, every rigid body, grounded pin, and slider slot/rail is checked
 * against the drawn geometry so a closed-form ordering bug can never silently
 * animate stretching bars or off-slot riders.
 */

export interface ConstraintViolations {
  /** Worst relative distance change across every pair of joints in a rigid body. */
  rigidStretch: number;
  /** Worst perpendicular distance of any slider from its slot or rail, in model units. */
  slotDrift: number;
  /** Worst displacement of any grounded pin from its frame-0 position, in model units. */
  groundDrift: number;
  /** Frame-0 bounding-box span in model units (floor 1e-9). */
  drawingScale: number;
  /** True if any non-collinear rigid body flipped handedness (reflected) relative to frame 0. */
  reflected: boolean;
}

/** Signed error in a rigid link's length: zero when the joints are `length` apart. */
export function rigidLinkResidual(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  length: number
): number {
  return Math.hypot(bx - ax, by - ay) - length;
}

/**
 * Signed perpendicular distance from a sliding point to its slot.
 *
 * The slot is the line through `a` and `b` (§2.4), so this is the cross product
 * of the slot's unit direction with the offset to the point — zero exactly when
 * the point lies on the line, and signed by which side it has strayed to.
 */
export function slotResidual(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return NaN;
  }
  return ((px - ax) * dy - (py - ay) * dx) / length;
}

/**
 * Measure the worst rigid-body stretch, slider slot/rail offset, grounded-pin
 * displacement, and rigid-body reflection across every solved frame.
 */
export function measureConstraintViolations(
  frames: readonly (readonly Joint[])[],
  links: readonly Link[]
): ConstraintViolations {
  const start = frames[0];
  if (frames.length <= 1 || !start || start.length === 0) {
    return { rigidStretch: 0, slotDrift: 0, groundDrift: 0, drawingScale: 1, reflected: false };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const indexById = new Map<string, number>();
  for (let i = 0; i < start.length; i++) {
    const j = start[i];
    if (!indexById.has(j.id)) indexById.set(j.id, i);
    if (j.x < minX) minX = j.x;
    if (j.x > maxX) maxX = j.x;
    if (j.y < minY) minY = j.y;
    if (j.y > maxY) maxY = j.y;
  }
  const drawingScale = Math.max(maxX - minX, maxY - minY, 1e-9);
  const minArea = (drawingScale * 1e-4) ** 2;

  const seenPairs = new Set<number>();
  const pairs: { i: number; j: number; drawn: number }[] = [];
  const triples: { i0: number; i1: number; i2: number; cross0: number }[] = [];

  for (const body of bodiesUnder(links)) {
    const indices: number[] = [];
    for (const joint of body.joints) {
      const idx = indexById.get(joint.id);
      if (idx !== undefined && !indices.includes(idx)) indices.push(idx);
    }
    for (let a = 0; a < indices.length; a++) {
      for (let b = a + 1; b < indices.length; b++) {
        const i = Math.min(indices[a], indices[b]);
        const j = Math.max(indices[a], indices[b]);
        const key = i * start.length + j;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        const p0 = start[i];
        const p1 = start[j];
        const drawn = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (drawn > 1e-9) {
          pairs.push({ i, j, drawn });
        }
      }
    }
    if (indices.length >= 3) {
      let best: { i0: number; i1: number; i2: number; cross0: number } | undefined;
      let bestAbs = minArea;
      for (let a = 0; a < indices.length; a++) {
        const p0 = start[indices[a]];
        for (let b = a + 1; b < indices.length; b++) {
          const p1 = start[indices[b]];
          const dx1 = p1.x - p0.x;
          const dy1 = p1.y - p0.y;
          for (let c = b + 1; c < indices.length; c++) {
            const p2 = start[indices[c]];
            const cross0 = dx1 * (p2.y - p0.y) - dy1 * (p2.x - p0.x);
            const abs = Math.abs(cross0);
            if (abs > bestAbs) {
              bestAbs = abs;
              best = { i0: indices[a], i1: indices[b], i2: indices[c], cross0 };
            }
          }
        }
      }
      if (best) triples.push(best);
    }
  }

  const floatingSlots: { k: number; ia: number; ib: number }[] = [];
  const groundedRails: { k: number; ax: number; ay: number; bx: number; by: number }[] = [];
  const groundedPins: { k: number; x0: number; y0: number }[] = [];
  for (let k = 0; k < start.length; k++) {
    const joint = start[k];
    if (joint instanceof PrisJoint) {
      if (joint.carrier && joint.slotJointA && joint.slotJointB) {
        const ia = indexById.get(joint.slotJointA.id);
        const ib = indexById.get(joint.slotJointB.id);
        if (ia !== undefined && ib !== undefined) {
          floatingSlots.push({ k, ia, ib });
        }
      } else if (joint.ground) {
        groundedRails.push({
          k,
          ax: joint.x,
          ay: joint.y,
          bx: joint.x + Math.cos(joint.angle_rad),
          by: joint.y + Math.sin(joint.angle_rad),
        });
      }
    } else if (joint instanceof RealJoint && joint.ground) {
      groundedPins.push({ k, x0: joint.x, y0: joint.y });
    }
  }

  let rigidStretch = 0;
  let slotDrift = 0;
  let groundDrift = 0;
  let reflected = false;

  for (let f = 1; f < frames.length; f++) {
    const frame = frames[f];
    for (const { i, j, drawn } of pairs) {
      const pa = frame[i];
      const pb = frame[j];
      const residual = Math.abs(rigidLinkResidual(pa.x, pa.y, pb.x, pb.y, drawn)) / drawn;
      if (!Number.isFinite(residual)) {
        rigidStretch = Infinity;
      } else if (residual > rigidStretch) {
        rigidStretch = residual;
      }
    }
    if (!reflected) {
      for (const { i0, i1, i2, cross0 } of triples) {
        const p0 = frame[i0];
        const p1 = frame[i1];
        const p2 = frame[i2];
        const cross = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
        if (!Number.isFinite(cross) || cross * cross0 <= 0) {
          reflected = true;
          break;
        }
      }
    }
    for (const { k, ia, ib } of floatingSlots) {
      const pk = frame[k];
      const pa = frame[ia];
      const pb = frame[ib];
      const drift = Math.abs(slotResidual(pk.x, pk.y, pa.x, pa.y, pb.x, pb.y));
      if (!Number.isFinite(drift)) {
        slotDrift = Infinity;
      } else if (drift > slotDrift) {
        slotDrift = drift;
      }
    }
    for (const { k, ax, ay, bx, by } of groundedRails) {
      const pk = frame[k];
      const drift = Math.abs(slotResidual(pk.x, pk.y, ax, ay, bx, by));
      if (!Number.isFinite(drift)) {
        slotDrift = Infinity;
      } else if (drift > slotDrift) {
        slotDrift = drift;
      }
    }
    for (const { k, x0, y0 } of groundedPins) {
      const pk = frame[k];
      const drift = Math.hypot(pk.x - x0, pk.y - y0);
      if (!Number.isFinite(drift)) {
        groundDrift = Infinity;
      } else if (drift > groundDrift) {
        groundDrift = drift;
      }
    }
  }

  return { rigidStretch, slotDrift, groundDrift, drawingScale, reflected };
}
