// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { PrisJoint, RevJoint } from '../../app/model/joint';
import { RealLink } from '../../app/model/link';
import { Link } from '../../app/model/link';
import { ForceSolver } from '../../app/model/mechanism/force-solver';
import { KinematicsSolver } from '../../app/model/mechanism/kinematic-solver';
import { PositionSolver } from '../../app/model/mechanism/position-solver';
import { Loop } from '../../app/model/mechanism/loop-solver';
import { circleCircleIntersection } from '../../app/model/utils';
import { buildMechanism } from '../../test-utils/verification/fixture';
import { fixturePayload } from '../../test-utils/verification/fixture-gallery';
import { mechanismSection } from '../../test-utils/verification/mechanism-section';
import { urlGeneratorFor } from '../../test-utils/url-encoding';
import { buildMechanismFixture } from '../fixtures/mechanism-fixtures';
import {
  sliderCrankTracerFixture,
  stephensonIiiEx2Fixture,
  teachingLabFourBarFixture,
  teachingLabSliderCrankFixture,
  wattIFixture,
} from '../../test-utils/verification/fixtures';
import { solveKinematics } from '../../test-utils/verification/solve';
import { alignRows } from '../../test-utils/verification/compare';

// Structural checks on the verification fixtures: degrees of freedom, loop
// identification, input-speed scaling, and URL-codec round-trips.

const FIXTURES = [
  ['TeachingLab four-bar', teachingLabFourBarFixture()],
  ['TeachingLab slider-crank', teachingLabSliderCrankFixture()],
  ['Slider-crank with tracer', sliderCrankTracerFixture()],
  ['Stephenson III Ex. 2', stephensonIiiEx2Fixture()],
  ['Watt I', wattIFixture()],
] as const;

/**
 * Link ids the loops traverse.
 *
 * Read straight off the edges. The letter-string format could only infer this
 * by searching for a link whose id contained both of two adjacent characters,
 * which was a guess that happened to be right for single-letter joint ids.
 */
function linkIdsCoveredByLoops(loops: Loop[], links: Link[]): Set<string> {
  const covered = new Set<string>();
  loops.forEach((loop) => {
    loop.edges.forEach((edge) => {
      if (edge.kind === 'link') {
        covered.add(edge.linkId);
      }
    });
  });
  return covered;
}

describe('mechanism structure', () => {
  it('every verification fixture is a valid DOF-1 mechanism', () => {
    for (const [name, fixture] of FIXTURES) {
      const { mechanism } = buildMechanism(fixture);
      expect(mechanism.dof, `${name} degrees of freedom`).toBe(1);
      expect(mechanism.isMechanismValid(), `${name} validity`).toBe(true);
      expect(mechanism.joints.length, `${name} timesteps`).toBeGreaterThan(1);
    }
  });

  it('preserves physical state and same-timestep ownership through the full motion', () => {
    const watt = buildMechanism(wattIFixture()).mechanism;
    for (let t = 0; t < watt.links.length; t++) {
      for (const initial of watt.links[0]) {
        const current = watt.links[t].find((link) => link.id === initial.id)!;
        expect(current.mass, `t=${t} link ${initial.id} mass`).toBe(initial.mass);
        expect(current.name, `t=${t} link ${initial.id} name`).toBe(initial.name);
        for (const joint of current.joints) {
          expect(joint, `t=${t} link ${initial.id} joint ${joint.id}`).toBe(
            watt.joints[t].find((candidate) => candidate.id === joint.id)
          );
        }
        if (initial instanceof RealLink && current instanceof RealLink) {
          expect(current.massMoI, `t=${t} link ${initial.id} MoI`).toBe(initial.massMoI);
          expect(current.fill, `t=${t} link ${initial.id} fill`).toBe(initial.fill);
          const a0 = initial.joints[0];
          const b0 = initial.joints[1];
          const at = current.joints[0];
          const bt = current.joints[1];
          const initialAxis = [b0.x - a0.x, b0.y - a0.y];
          const currentAxis = [bt.x - at.x, bt.y - at.y];
          const initialOffset = [initial.CoM.x - a0.x, initial.CoM.y - a0.y];
          const currentOffset = [current.CoM.x - at.x, current.CoM.y - at.y];
          const initialAlong =
            (initialOffset[0] * initialAxis[0] + initialOffset[1] * initialAxis[1]) /
            Math.hypot(...initialAxis);
          const currentAlong =
            (currentOffset[0] * currentAxis[0] + currentOffset[1] * currentAxis[1]) /
            Math.hypot(...currentAxis);
          const initialNormal =
            (-initialOffset[0] * initialAxis[1] + initialOffset[1] * initialAxis[0]) /
            Math.hypot(...initialAxis);
          const currentNormal =
            (-currentOffset[0] * currentAxis[1] + currentOffset[1] * currentAxis[0]) /
            Math.hypot(...currentAxis);
          expect(currentAlong).toBeCloseTo(initialAlong, 8);
          expect(currentNormal).toBeCloseTo(initialNormal, 8);
        }
      }
      for (const force of watt.forces[t]) {
        const link = watt.links[t].find((candidate) => candidate.id === force.link.id)!;
        expect(force.link).toBe(link);
        expect(link.forces).toContain(force);
        expect(link.forces.every((candidate) => watt.forces[t].includes(candidate))).toBe(true);
      }
    }

    const slider = buildMechanism(teachingLabSliderCrankFixture()).mechanism;
    for (let t = 0; t < slider.joints.length; t++) {
      // C is the joint that slides, and it is the only one: a slider was a pin,
      // a prismatic twin beside it and a zero-length block joining the two
      // until Stage 1 of `docs/joint-type-and-cylinder-plan.md`. The letter the
      // canvas drew was always the pin's, so that is the letter it kept, and
      // the mass the block carried is the joint's own now.
      const pris = slider.joints[t].find((joint) => joint.id === 'C');
      expect(pris, `t=${t} prismatic joint`).toBeInstanceOf(PrisJoint);
      expect((pris as PrisJoint).angle_rad).toBe(0);
      expect((pris as PrisJoint).mass, `t=${t} slider mass`).toBe(1.31788);
      expect(
        slider.links[t].every((link) => link instanceof RealLink),
        `t=${t} every body on the slider is a bar`
      ).toBe(true);
    }
  });

  it('preserves welded subset state and transports its CoM rigidly', () => {
    const fixture = teachingLabFourBarFixture();
    fixture.links[0].subset = [
      {
        joints: 'AB',
        mass: 2.75,
        moi: 0.625,
        com: [0.45, 0.2],
        name: 'welded crank member',
        fill: '#123456',
      },
    ];
    const built = buildMechanism(fixture);
    const mechanism = built.mechanism;
    const source = (built.links.find((link) => link.id === 'ABH') as RealLink)
      .subset[0] as RealLink;
    expect(source.CoM.x).toBeCloseTo(0.45, 12);
    expect(source.CoM.y).toBeCloseTo(0.2, 12);
    const initial = (mechanism.links[0].find((link) => link.id === 'ABH') as RealLink)
      .subset[0] as RealLink;
    expect(initial.CoM.x).toBeCloseTo(0.45, 12);
    expect(initial.CoM.y).toBeCloseTo(0.2, 12);
    for (let t = 0; t < mechanism.links.length; t++) {
      const parent = mechanism.links[t].find((link) => link.id === 'ABH') as RealLink;
      expect(parent.subset.length, `t=${t} subset count`).toBe(1);
      const subset = parent.subset[0] as RealLink;
      expect(subset.id, `t=${t} subset id`).toBe(initial.id);
      expect(subset.mass, `t=${t} subset mass`).toBe(initial.mass);
      expect(subset.massMoI, `t=${t} subset MoI`).toBe(initial.massMoI);
      expect(subset.name, `t=${t} subset name`).toBe(initial.name);
      expect(subset.fill, `t=${t} subset fill`).toBe(initial.fill);
      expect(subset.joints.every((joint) => mechanism.joints[t].includes(joint))).toBe(true);

      const [a0, b0] = initial.joints;
      const [at, bt] = subset.joints;
      const offset0 = [initial.CoM.x - a0.x, initial.CoM.y - a0.y];
      const offsetT = [subset.CoM.x - at.x, subset.CoM.y - at.y];
      const axis0 = [b0.x - a0.x, b0.y - a0.y];
      const axisT = [bt.x - at.x, bt.y - at.y];
      const components = (offset: number[], axis: number[]) => [
        (offset[0] * axis[0] + offset[1] * axis[1]) / Math.hypot(...axis),
        (-offset[0] * axis[1] + offset[1] * axis[0]) / Math.hypot(...axis),
      ];
      const [along0, normal0] = components(offset0, axis0);
      const [alongT, normalT] = components(offsetT, axisT);
      expect(alongT).toBeCloseTo(along0, 8);
      expect(normalT).toBeCloseTo(normal0, 8);
    }
  });

  it('rejects a mechanism whose coupler is grounded (DOF 0)', () => {
    const fixture = teachingLabFourBarFixture();
    fixture.joints.find((j) => j.id === 'C')!.ground = true;
    const { mechanism } = buildMechanism(fixture);
    expect(mechanism.dof).not.toBe(1);
    expect(mechanism.isMechanismValid()).toBe(false);
  });

  it('LoopSolver loops cover every link of the four-bars and Watt I', () => {
    for (const [name, fixture] of FIXTURES) {
      const built = buildMechanism(fixture);
      const covered = linkIdsCoveredByLoops(built.mechanism.requiredLoops, built.links);
      for (const link of built.links) {
        if (link instanceof RealLink) {
          expect(covered.has(link.id), `${name}: link ${link.id} missing from required loops`).toBe(
            true
          );
        }
      }
    }
  });

  it('velocities scale linearly and accelerations quadratically with input speed', () => {
    const slow = solveKinematics(buildMechanism(wattIFixture()));
    const fast = solveKinematics(
      buildMechanism({ ...wattIFixture(), inputAngVel: (2 * 10 * Math.PI) / 30 })
    );
    expect(fast.steps).toBe(slow.steps);
    for (let t = 0; t < slow.steps; t++) {
      for (const linkId of Object.keys(slow.linkAngVel[t])) {
        expect(fast.linkAngVel[t][linkId]).toBeCloseTo(2 * slow.linkAngVel[t][linkId], 8);
        expect(fast.linkAngAcc[t][linkId]).toBeCloseTo(4 * slow.linkAngAcc[t][linkId], 8);
      }
      for (const jointId of Object.keys(slow.jointVel[t])) {
        expect(fast.jointVel[t][jointId][0]).toBeCloseTo(2 * slow.jointVel[t][jointId][0], 8);
        expect(fast.jointVel[t][jointId][1]).toBeCloseTo(2 * slow.jointVel[t][jointId][1], 8);
        expect(fast.jointAcc[t][jointId][0]).toBeCloseTo(4 * slow.jointAcc[t][jointId][0], 8);
        expect(fast.jointAcc[t][jointId][1]).toBeCloseTo(4 * slow.jointAcc[t][jointId][1], 8);
      }
    }
  });
});

describe('focused solver regressions', () => {
  it('accepts rounded tangencies but rejects circles beyond the tolerance bound', () => {
    expect(circleCircleIntersection(0, 0, 1, 2.0005, 0, 1)).not.toBe(false);
    expect(circleCircleIntersection(0, 0, 1, 2.003, 0, 1)).toBe(false);
    expect(circleCircleIntersection(0, 0, 2, 0.9995, 0, 1)).not.toBe(false);
    expect(circleCircleIntersection(0, 0, 2, 0.998, 0, 1)).toBe(false);
    // The fixed decimal-rounding allowance must not grow with mechanism size.
    expect(circleCircleIntersection(0, 0, 50, 100.05, 0, 50)).toBe(false);
    expect(circleCircleIntersection(0, 0, 150, 99.95, 0, 50)).toBe(false);
  });

  it('clears prismatic angle state between mechanisms', () => {
    KinematicsSolver.desiredAngleMap.set('stale', Math.PI / 3);
    KinematicsSolver.resetVariables();
    expect(KinematicsSolver.desiredAngleMap.size).toBe(0);
    const first = buildMechanism(teachingLabSliderCrankFixture()).mechanism.kinematicLoopAnalysis();
    const angledFixture = teachingLabSliderCrankFixture();
    angledFixture.slider!.angleRad = Math.PI / 2;
    const second = buildMechanism(angledFixture).mechanism.kinematicLoopAnalysis();
    expect(first).not.toEqual(second);
  });

  it('orders the slider before its tracer through both toggle positions', () => {
    const { mechanism } = buildMechanism(sliderCrankTracerFixture());
    const solveOrder = [...PositionSolver.jointNumOrderSolverMap.entries()];
    const sliderOrder = solveOrder.find(([, jointIds]) => jointIds.includes('C'))?.[0];
    const tracerOrder = solveOrder.find(([, jointIds]) => jointIds.includes('D'))?.[0];
    expect(sliderOrder).toBeDefined();
    expect(tracerOrder).toBeDefined();
    expect(tracerOrder!).toBeGreaterThan(sliderOrder!);
    expect(mechanism.joints.length).toBeGreaterThanOrEqual(360);
    for (let t = 0; t < mechanism.joints.length; t++) {
      const tracer = mechanism.joints[t].find((joint) => joint.id === 'D')!;
      const coupler = mechanism.links[t].find((link) => link.id === 'BCD')!;
      expect(Number.isFinite(tracer.x) && Number.isFinite(tracer.y), `t=${t}`).toBe(true);
      expect(coupler.joints.find((joint) => joint.id === 'D')).toBe(tracer);
    }
  });

  it('computes force moments about a non-origin center of mass', () => {
    const pivot = new RevJoint('P', 2, 3);
    expect(ForceSolver.determineMoment(pivot, 5, 7, 6, -2)).toEqual([-6, -24, 0]);
  });

  it('consumes duplicate cycle endpoints instead of overwriting one row', () => {
    const report = alignRows([0, 120, 240, 360], [0, 120, 240, 360]);
    expect(report.pairs).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
    expect(report.unmatchedExpectedRows).toEqual([]);
  });
});

describe('URL round trip', () => {
  // Through the real generator and MechanismBuilder: what has to survive is
  // the trip out to Joint and Link objects and back.
  for (const [name, fixture] of FIXTURES) {
    it(`${name} rebuilds from its URL and re-encodes byte-identically`, () => {
      const first = fixturePayload(fixture);
      const rebuilt = buildMechanismFixture(first);
      const reencoded = urlGeneratorFor(rebuilt.service, rebuilt.settings).generateUrlQuery();
      expect(mechanismSection(reencoded)).toBe(mechanismSection(first));
    });
  }
});
