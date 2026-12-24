import '../../app/model/joint';
import { Joint, PrisJoint, RealJoint } from '../../app/model/joint';
import { Link } from '../../app/model/link';
import { Force } from '../../app/model/force';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import { partitionMechanisms } from '../../app/model/mechanism/mechanism-partition';
import { measureConstraintViolations } from '../../app/model/mechanism/constraint-residuals';
import { PositionSolver, URL_COORDINATE_GRAIN } from '../../app/model/mechanism/position-solver';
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

function solvePermuted(
  payload: string,
  order: 'reverse' | number,
  sampling: 'adaptive' | 'degree' = 'degree'
): Mechanism[] {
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
      sampling,
      new Set(partition.ownJoints.map((j) => j.id))
    );
  });
}

describe('runtime rigidity guard and geometric-invariant sweep', () => {
  const cases = publishedCases();

  describe('Layer 1: runtime post-solve constraint guard', () => {
    it('heals reordered Toggle Press via the coupled solver rather than animating stretched links', () => {
      const togglePress = cases.find((c) => c.title === 'Toggle press');
      expect(togglePress).toBeDefined();

      let sawCoupledRecovery = false;
      for (const order of ['reverse' as const, 1, 2, 3, 4, 5]) {
        const machines = solvePermuted(togglePress!.payload, order);
        expect(machines.length).toBeGreaterThan(0);
        for (const mechanism of machines) {
          expect(mechanism.isMechanismValid()).toBe(true);
          if (PositionSolver.coupledRoute) sawCoupledRecovery = true;
          const v = measureConstraintViolations(mechanism.joints, mechanism.links[0]);
          const posLimit = Math.max(1e-3 * v.drawingScale, 4 * URL_COORDINATE_GRAIN);
          expect(v.reflected).toBe(false);
          expect(v.rigidStretch).toBeLessThan(1e-3);
          expect(v.slotDrift).toBeLessThan(posLimit);
          expect(v.groundDrift).toBeLessThan(posLimit);
        }
      }
      expect(sawCoupledRecovery).toBe(true);
    });

    it('keeps small 3-decimal legacy rocking floating-slot drawings valid', () => {
      // Take the real Scotch Yoke template (which rocks a floating slider on a
      // slotted bar), scale it down to small spans (0.2 and 0.8 user units),
      // and round all coordinates to 0.001 user units as pre-#62 links did.
      const scotch = cases.find((c) => c.id === 'template.scotch-yoke');
      expect(scotch).toBeDefined();
      const round3 = (u: number) => Math.round(u * 1000) / 1000;
      for (const targetSpan of [0.2, 0.8]) {
        const { target, settings } = decodeDrawing(scotch!.payload);
        const xs = target.joints.map((j) => j.x);
        const ys = target.joints.map((j) => j.y);
        const currentSpan = Math.max(
          Math.max(...xs) - Math.min(...xs),
          Math.max(...ys) - Math.min(...ys)
        );
        const factor = (targetSpan * MODEL_SCALE) / currentSpan;
        for (const joint of target.joints) {
          joint.x = round3((joint.x * factor) / MODEL_SCALE) * MODEL_SCALE;
          joint.y = round3((joint.y * factor) / MODEL_SCALE) * MODEL_SCALE;
        }
        const partitions = partitionMechanisms(
          target.joints,
          target.links,
          target.forces
        ).mechanisms;
        expect(partitions.length).toBe(1);
        const p = partitions[0];
        const mechanism = new Mechanism(
          p.joints,
          p.links,
          p.forces,
          [],
          settings.isGravity.value,
          'm',
          (settings.inputSpeed.value * 2 * Math.PI) / 60,
          'adaptive',
          new Set(p.ownJoints.map((j) => j.id))
        );
        expect(mechanism.isMechanismValid()).toBe(true);
      }
    });

    it('refuses a cycle with solver-error if both the walk and coupled route violate rigidity', () => {
      const origStep = PositionSolver.determinePositionAnalysis.bind(PositionSolver);
      let stepInPass = 0;
      const routesSeen = new Set<boolean>();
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
          routesSeen.add(PositionSolver.coupledRoute);
          // Shift joint C on one interior frame by ~2% of the drawing span:
          // small enough not to trigger the 5% fold-jump subdivision, yet well
          // above the 0.1% runtime rigidity guard on both solver routes.
          if (result && stepInPass === 10) {
            const c = PositionSolver.jointMapPositions.get('C');
            if (c) PositionSolver.jointMapPositions.set('C', [c[0] + 0.1, c[1] + 0.1]);
          }
          return result;
        });
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const { mechanism } = buildMechanism(teachingLabFourBarFixture());
        expect(mechanism.isMechanismValid()).toBe(false);
        expect(mechanism.failure).toBe('solver-error');
        expect(routesSeen.has(false)).toBe(true);
        expect(routesSeen.has(true)).toBe(true);
      } finally {
        warnSpy.mockRestore();
        spy.mockRestore();
        resetSpy.mockRestore();
      }
    });
  });

  describe('Layer 2: published mechanisms keep rigid bodies and slots intact across orders', () => {
    it('covers the full published gallery and template library', () => {
      expect(cases.length).toBeGreaterThan(150);
    });

    it('preserves rigid-body lengths, handedness, grounded pins, and slots in published order (degree & adaptive)', () => {
      const failures: string[] = [];
      let checked = 0;
      for (const sampling of ['degree', 'adaptive'] as const) {
        for (const published of cases) {
          const { mechanisms } = solvedDrawing(published.payload, sampling);
          mechanisms.forEach((mechanism, index) => {
            if (!mechanism.isMechanismValid()) return;
            checked++;
            const v = measureConstraintViolations(mechanism.joints, mechanism.links[0]);
            // Rigid stretch stays under 1e-5; position offsets use the same
            // 4 * URL_COORDINATE_GRAIN floor as PositionSolver (covering legacy
            // 3-decimal links such as Aircraft Landing Gear, whose rider starts
            // 0.0445 model units off its barrel line at frame 0 / closing frame
            // while interior frames sit on the slot).
            const posLimit = Math.max(1e-5 * v.drawingScale, 4 * URL_COORDINATE_GRAIN);
            if (
              v.reflected ||
              v.rigidStretch >= 1e-5 ||
              v.slotDrift >= posLimit ||
              v.groundDrift >= posLimit
            ) {
              failures.push(
                `${published.title} (M${index + 1}, ${sampling}): stretch=${v.rigidStretch.toExponential(2)}, slot=${v.slotDrift.toExponential(2)}, ground=${v.groundDrift.toExponential(2)}, reflected=${v.reflected}`
              );
            }
          });
        }
      }
      expect(checked).toBeGreaterThan(300);
      expect(failures).toEqual([]);
    });

    it('preserves validity and geometric invariants under reversed and seeded-shuffled creation order', () => {
      const failures: string[] = [];
      const orders: ('reverse' | number)[] = ['reverse', 17, 42];
      let checked = 0;
      for (const published of cases) {
        const baseline = solvedDrawing(published.payload, 'degree').mechanisms.map((m) =>
          m.isMechanismValid()
        );
        const baselineValidCount = baseline.filter(Boolean).length;
        for (const order of orders) {
          const mechanisms = solvePermuted(published.payload, order, 'degree');
          const validCount = mechanisms.filter((m) => m.isMechanismValid()).length;
          if (validCount !== baselineValidCount) {
            const refusedByGuard = mechanisms.filter(
              (m) => !m.isMechanismValid() && m.failure === 'solver-error'
            );
            if (refusedByGuard.length > 0) {
              failures.push(
                `${published.title} (order=${order}): guard refused ${refusedByGuard.length} machine(s) (valid ${baselineValidCount} -> ${validCount})`
              );
            }
          }
          mechanisms.forEach((mechanism, index) => {
            if (!mechanism.isMechanismValid()) return;
            checked++;
            const v = measureConstraintViolations(mechanism.joints, mechanism.links[0]);
            const posLimit = Math.max(1e-4 * v.drawingScale, 4 * URL_COORDINATE_GRAIN);
            if (
              v.reflected ||
              v.rigidStretch >= 1e-4 ||
              v.slotDrift >= posLimit ||
              v.groundDrift >= posLimit
            ) {
              failures.push(
                `${published.title} (M${index + 1}, order=${order}): stretch=${v.rigidStretch.toExponential(2)}, slot=${v.slotDrift.toExponential(2)}, ground=${v.groundDrift.toExponential(2)}, reflected=${v.reflected}`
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
