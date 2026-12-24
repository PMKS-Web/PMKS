import '../../app/model/joint';
import { Joint, PrisJoint, RealJoint } from '../../app/model/joint';
import { Link } from '../../app/model/link';
import { Force } from '../../app/model/force';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import { partitionMechanisms } from '../../app/model/mechanism/mechanism-partition';
import { measureConstraintViolations } from '../../app/model/mechanism/constraint-residuals';
import { PositionSolver } from '../../app/model/mechanism/position-solver';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { LengthUnit } from '../../app/model/unit-enums';
import { decodeDrawing, solvedDrawing } from '../../test-utils/machine-facts/drawing';
import { publishedCases } from '../../test-utils/oracle/published-cases';
import { buildMechanism } from '../../test-utils/verification/fixture';
import { teachingLabFourBarFixture } from '../../test-utils/verification/fixtures';

/** Deterministic PRNG (Mulberry32) so joint/link shuffles are reproducible across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function solvePermuted(payload: string, order: 'reverse' | number): Mechanism[] {
  const { target, settings } = decodeDrawing(payload);
  const rand = typeof order === 'number' ? mulberry32(order) : undefined;
  const permute = <T>(arr: readonly T[]): T[] =>
    rand ? shuffled(arr, rand) : arr.slice().reverse();

  const joints: Joint[] = permute(target.joints);
  const links: Link[] = permute(target.links);
  for (const joint of joints) {
    if (joint instanceof RealJoint) {
      joint.links = permute(joint.links);
      joint.connectedJoints = permute(joint.connectedJoints);
    }
  }
  const forces: Force[] = target.forces;

  const unit = settings.lengthUnit.value;
  const lengthUnit = unit === LengthUnit.INCH ? 'in' : unit === LengthUnit.METER ? 'm' : 'cm';
  const partitions = partitionMechanisms(joints, links, forces).mechanisms;
  return partitions.map((partition) => {
    const driven = partition.ownJoints.find((j) => j instanceof RealJoint && j.input) as
      RealJoint | undefined;
    const signed =
      driven && driven.driveSpeed !== 0
        ? driven.driveSpeed
        : (settings.isInputCW.value ? -1 : 1) *
          (driven instanceof PrisJoint
            ? settings.linearInputSpeed.value
            : settings.inputSpeed.value);
    const speed = driven instanceof PrisJoint ? signed * MODEL_SCALE : (signed * 2 * Math.PI) / 60;
    return new Mechanism(
      partition.joints,
      partition.links,
      partition.forces,
      [],
      settings.isGravity.value,
      lengthUnit,
      speed,
      'degree',
      new Set(partition.ownJoints.map((j) => j.id))
    );
  });
}

describe('runtime rigidity guard and geometric-invariant sweep', () => {
  const cases = publishedCases();

  describe('Layer 1: runtime post-solve constraint guard', () => {
    it('heals or refuses reordered Toggle Press rather than animating stretched links', () => {
      const togglePress = cases.find((c) => c.title === 'Toggle press');
      expect(togglePress).toBeDefined();

      let validCount = 0;
      for (const order of ['reverse' as const, 1, 2, 3, 4, 5]) {
        const machines = solvePermuted(togglePress!.payload, order);
        expect(machines.length).toBeGreaterThan(0);
        for (const mechanism of machines) {
          if (mechanism.isMechanismValid()) {
            validCount++;
            const v = measureConstraintViolations(mechanism.joints, mechanism.links[0]);
            expect(v.reflected).toBe(false);
            expect(v.rigidStretch).toBeLessThan(1e-3);
            expect(v.slotDrift).toBeLessThan(1e-3);
          } else {
            expect(mechanism.failure).toBe('solver-error');
          }
        }
      }
      // The coupled-solver fallback should keep Toggle press runnable and rigid.
      expect(validCount).toBeGreaterThan(0);
    });

    it('refuses a cycle with solver-error if even the coupled route violates rigidity', () => {
      const origStep = PositionSolver.determinePositionAnalysis.bind(PositionSolver);
      let stepInPass = 0;
      const origReset = PositionSolver.resetStaticVariables.bind(PositionSolver);
      const resetSpy = vi.spyOn(PositionSolver, 'resetStaticVariables').mockImplementation(() => {
        stepInPass = 0;
        origReset();
      });
      const spy = vi
        .spyOn(PositionSolver, 'determinePositionAnalysis')
        .mockImplementation((...args) => {
          const result = origStep(...args);
          stepInPass++;
          // Shift joint C on one interior frame by ~2% of the drawing span:
          // small enough not to trigger the 5% fold-jump subdivision, yet well
          // above the 0.1% runtime rigidity guard on both solver routes.
          if (result && stepInPass === 10) {
            const c = PositionSolver.jointMapPositions.get('C');
            if (c) PositionSolver.jointMapPositions.set('C', [c[0] + 0.1, c[1] + 0.1]);
          }
          return result;
        });
      try {
        const { mechanism } = buildMechanism(teachingLabFourBarFixture());
        expect(mechanism.isMechanismValid()).toBe(false);
        expect(mechanism.failure).toBe('solver-error');
      } finally {
        spy.mockRestore();
        resetSpy.mockRestore();
      }
    });
  });

  describe('Layer 2: published mechanisms keep rigid bodies and slots intact across orders', () => {
    it('covers the full published gallery and template library', () => {
      expect(cases.length).toBeGreaterThan(150);
    });

    it('preserves rigid-body lengths, handedness, and slider slots in published order', () => {
      const failures: string[] = [];
      let checked = 0;
      for (const published of cases) {
        const { mechanisms } = solvedDrawing(published.payload, 'degree');
        mechanisms.forEach((mechanism, index) => {
          if (!mechanism.isMechanismValid()) return;
          checked++;
          const v = measureConstraintViolations(mechanism.joints, mechanism.links[0]);
          // Rigid-body stretch stays under 1e-5; slot drift allows up to 2e-4
          // for legacy 3-decimal cylinder URLs (e.g. Aircraft Landing Gear's
          // barrel tip rounding of 1.1e-4 relative to its 40 cm span).
          if (v.reflected || v.rigidStretch >= 1e-5 || v.slotDrift >= 2e-4) {
            failures.push(
              `${published.title} (M${index + 1}): stretch=${v.rigidStretch.toExponential(2)}, slot=${v.slotDrift.toExponential(2)}, reflected=${v.reflected}`
            );
          }
        });
      }
      expect(checked).toBeGreaterThan(150);
      expect(failures).toEqual([]);
    });

    it('preserves rigid-body lengths, handedness, and slider slots under reversed and seeded-shuffled creation order', () => {
      const failures: string[] = [];
      const orders: ('reverse' | number)[] = ['reverse', 17, 42];
      let checked = 0;
      for (const published of cases) {
        for (const order of orders) {
          const mechanisms = solvePermuted(published.payload, order);
          mechanisms.forEach((mechanism, index) => {
            if (!mechanism.isMechanismValid()) return;
            checked++;
            const v = measureConstraintViolations(mechanism.joints, mechanism.links[0]);
            if (v.reflected || v.rigidStretch >= 1e-4 || v.slotDrift >= 2e-4) {
              failures.push(
                `${published.title} (M${index + 1}, order=${order}): stretch=${v.rigidStretch.toExponential(2)}, slot=${v.slotDrift.toExponential(2)}, reflected=${v.reflected}`
              );
            }
          });
        }
      }
      expect(checked).toBeGreaterThan(400);
      expect(failures).toEqual([]);
    });
  });
});
