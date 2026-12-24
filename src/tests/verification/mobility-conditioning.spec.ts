// joint.ts first: see the import-cycle note in test-utils/verification/fixture.ts.
import '../../app/model/joint';
import { Joint } from '../../app/model/joint';
import { Link } from '../../app/model/link';
import { assignBodies } from '../../app/model/mechanism/bodies';
import { mobilityFromGeometry } from '../../app/model/mechanism/mobility';
import { solvedDrawing } from '../../test-utils/machine-facts/drawing';
import { publishedCases } from '../../test-utils/oracle/published-cases';
import {
  buildDrawing,
  buildMechanism,
  MechanismFixture,
} from '../../test-utils/verification/fixture';
import {
  teachingLabFourBarFixture,
  teachingLabSliderCrankFixture,
} from '../../test-utils/verification/fixtures';
import { motionGenGripperFixture } from '../../test-utils/verification/slot-fixtures';

/**
 * The geometry's count is a property of the drawing, so nothing about how the
 * drawing happens to be written down may change it: not the order its joints
 * and links are listed in, not a pin sitting a hair off a bar's middle rather
 * than on it, and not whether the drawing is a millimeter or a kilometer
 * across. Each of those once changed the answer (#332, PR #433).
 */

const geometry = (fixture: MechanismFixture): number | undefined => {
  const { joints, links } = buildDrawing(fixture);
  return mobilityFromGeometry(joints, links, assignBodies(joints, links));
};

const countOf = (joints: Joint[], links: Link[]): number | undefined =>
  mobilityFromGeometry(joints, links, assignBodies(joints, links));

/** A fixed, repeatable shuffle, so a failure names an order that can be replayed. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i--) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The orders a drawing is re-listed in: reversed, links alone reversed, and three shuffles. */
function reorderings<J, L>(joints: J[], links: L[]): [J[], L[]][] {
  return [
    [[...joints].reverse(), [...links].reverse()],
    [joints, [...links].reverse()],
    [shuffled(joints, 7), shuffled(links, 11)],
    [shuffled(joints, 99), shuffled(links, 3)],
    [shuffled(joints, 1234), shuffled(links, 4321)],
  ];
}

/** A three-joint bar pinned to ground at B, `offset` along the bar from its middle. */
function centerPinnedBar(offset: number, half: number, y: number, ids = 'XYZ'): MechanismFixture {
  return {
    joints: [
      { id: ids[0], x: -half, y },
      { id: ids[1], x: offset, y, ground: true },
      { id: ids[2], x: half, y },
    ],
    links: [{ joints: ids }],
    inputAngVel: 1,
  };
}

function beside(a: MechanismFixture, b: MechanismFixture): MechanismFixture {
  return { ...a, joints: [...a.joints, ...b.joints], links: [...a.links, ...b.links] };
}

describe('the geometry count, however the drawing is written down', () => {
  it('counts a bar pinned at or a hair off its middle as one turn, at any size', () => {
    // On the middle, the pin moves nothing as the bar turns; a hair off it, it
    // moves by the hair, and a step sized to move the pin by a thousandth of
    // the drawing became thousands of radians. Neither may lose the turn.
    const seen: Record<string, unknown> = {};
    for (const size of [1e-3, 1, 1e3]) {
      for (const hair of [0, 1e-12, 1e-9, 1e-6, 1e-3, 1e-1]) {
        const bar = centerPinnedBar(hair * size, size, 0);
        seen[`bar ${size} off ${hair}`] = geometry(bar);
        // Beside a four-bar it is one freedom more, wherever it sits.
        const rotor = centerPinnedBar(hair * size, size, -20 * Math.max(size, 1));
        seen[`four-bar + bar ${size} off ${hair}`] = geometry(
          beside(teachingLabFourBarFixture(), rotor)
        );
      }
    }
    for (const [name, count] of Object.entries(seen)) {
      expect(count, name).toBe(name.startsWith('four-bar') ? 2 : 1);
    }
  });

  it('counts n bars spinning on the pivot of a rigid slider-crank as n, in any order', () => {
    // The slider-crank welded at its block is rigid and drawn tangent, so the
    // count needs the second order; every bar on its grounded crank pivot
    // turns on its own. A root found in the plane of two such turns is only a
    // mix of the two, and kept as a third direction it counted n + 1.
    const welded = { ...teachingLabSliderCrankFixture(), welds: ['C'] };
    const pivot = welded.joints.find((joint) => joint.id === 'A')!;
    const ends = 'PQRSTUVWXY';
    for (const hair of [0, 1e-7, 1e-2]) {
      for (let n = 1; n <= 4; n++) {
        const joints = [...welded.joints];
        const links = [...welded.links];
        for (let k = 0; k < n; k++) {
          const angle = (k * Math.PI) / n + 0.3;
          const [p, q] = [ends[2 * k], ends[2 * k + 1]];
          joints.push({ id: p, x: pivot.x - Math.cos(angle) + hair, y: pivot.y - Math.sin(angle) });
          joints.push({ id: q, x: pivot.x + Math.cos(angle), y: pivot.y + Math.sin(angle) });
          links.push({ joints: `${p}A${q}` });
        }
        const drawing = { ...welded, joints, links };
        expect(geometry(drawing), `${n} bars, off ${hair}`).toBe(n);
        for (const [order, [j, l]] of reorderings(joints, links).entries()) {
          expect(geometry({ ...drawing, joints: j, links: l }), `${n} bars, order ${order}`).toBe(
            n
          );
        }
      }
    }
  });

  it('counts the MotionGen gripper at one in every link order and at any scale', () => {
    // Listed with its links reversed, elimination handed back two nearly equal
    // vectors, one carrying a sliver of the jaw tilt that dies at second order.
    // The sliver's gap was far under a thousandth of the slide's, so both
    // passed the one-at-a-time test and the gripper counted two.
    for (const scale of [1e-3, 1, 1e3]) {
      const gripper = motionGenGripperFixture(scale);
      const { links } = gripper;
      for (let turn = 0; turn < links.length; turn++) {
        const rotated = [...links.slice(turn), ...links.slice(0, turn)];
        expect(geometry({ ...gripper, links: rotated }), `scale ${scale}, turn ${turn}`).toBe(1);
        expect(
          geometry({ ...gripper, links: [...rotated].reverse() }),
          `scale ${scale}, turn ${turn}, reversed`
        ).toBe(1);
      }
    }
    const reversed = motionGenGripperFixture();
    expect(
      buildMechanism({ ...reversed, links: [...reversed.links].reverse() }).mechanism.dof
    ).toBe(1);
  });

  it('gives every published machine the same count whatever order it is listed in', () => {
    // The library, the fixture gallery and the tutorial drawings, as the
    // oracle publishes them: the broadest set of real drawings there is.
    const differs: Record<string, (number | undefined)[]> = {};
    let machines = 0;
    for (const published of publishedCases()) {
      const { partitions } = solvedDrawing(published.payload, 'degree');
      partitions.forEach((partition, index) => {
        machines++;
        const drawn = countOf(partition.joints, partition.links);
        const relisted = reorderings(partition.joints, partition.links).map(([j, l]) =>
          countOf(j, l)
        );
        if (relisted.some((count) => count !== drawn)) {
          differs[`${published.id}.m${index + 1}`] = [drawn, ...relisted];
        }
      });
    }
    expect(machines).toBeGreaterThan(200);
    expect(differs).toEqual({});
  });
});
