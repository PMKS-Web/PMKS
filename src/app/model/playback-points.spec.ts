import './joint';
import { createMechanismHarness } from '../../test-utils/mechanism-harness';
import { buildMechanism, MechanismFixture } from '../../test-utils/verification/fixture';
import { TEMPLATE_LINKAGES, TemplateID } from '../component/MODALS/templates/template-linkages';
import { MechanismBuilder } from '../services/transcoding/mechanism-builder';
import { StringTranscoder } from '../services/transcoding/string-transcoder';
import { driveProfileOf } from './mechanism/drive-profile';
import { Mechanism } from './mechanism/mechanism';
import { findSmoothExtrema } from './playback-point-signals';
import { playbackPointsOf, PlaybackPoint } from './playback-points';

/**
 * Six-bar whose C-E dyad passes through tangency (from toggle-subdivision.spec.ts).
 * The solver cuts the step finer (`hasAddedSamples === true`) at the fold.
 */
const TOGGLE_SIX_BAR =
  '2P.1jO,1E8.8,2n.1011.6O,O,0,0,0.0A,A,3gO,0,0.4G,G,040G,01L6,0.0B,B,040G,2bR,0.0C,C,0F0c,0kK,0.' +
  '0D,D,0A33,08Zy,0.0E,E,0ETW,06sL,0.GF,F,0AYO,0MPj,0..MROA,OA,0,0,1rC,0,303e9f,O,A,,.MRAB,AB,0,0,' +
  '0Ay,1Ij,26A69A,A,B,,.MRGBC,GBC,0,0,07h2,BL,0d125a,G,B,C,,.MRAD,AD,0,0,03CM,04H-,00695C,A,D,,.' +
  'MRGD,GD,0,0,071g,04yX,303e9f,G,D,,.MRCE,CE,0,0,0El3,03oK,B2DFDB,C,E,,.MRDEF,DEF,0,0,0Bhf,0Ccg,' +
  '26A69A,D,E,F,,...N_N';

/** Build a four-bar from link lengths (ground L1, input L2, coupler L3, output L4). */
function fourBarByLengths(
  L1: number,
  L2: number,
  L3: number,
  L4: number,
  startAngleRad: number,
  branch: 1 | -1 = 1
): MechanismFixture {
  const A = { x: 0, y: 0 };
  const D = { x: L1, y: 0 };
  const B = { x: L2 * Math.cos(startAngleRad), y: L2 * Math.sin(startAngleRad) };
  const dx = D.x - B.x;
  const dy = D.y - B.y;
  const d = Math.hypot(dx, dy);
  const reach = (L3 * L3 - L4 * L4 + d * d) / (2 * d);
  const across = Math.sqrt(Math.max(0, L3 * L3 - reach * reach));
  const C = {
    x: B.x + (reach * dx - branch * across * dy) / d,
    y: B.y + (reach * dy + branch * across * dx) / d,
  };
  return {
    joints: [
      { id: 'A', x: A.x, y: A.y, ground: true, input: true },
      { id: 'B', x: B.x, y: B.y },
      { id: 'C', x: C.x, y: C.y },
      { id: 'D', x: D.x, y: D.y, ground: true },
    ],
    links: [
      { joints: 'AB', mass: 1, moi: 0.1 },
      { joints: 'BC', mass: 1, moi: 0.1 },
      { joints: 'CD', mass: 1, moi: 0.1 },
    ],
    inputAngVel: 1,
  };
}

function solveUrl(payload: string) {
  const harness = createMechanismHarness();
  const decoder = new StringTranscoder();
  decoder.decodeURL(payload);
  new MechanismBuilder(harness.service, decoder, harness.settings, harness.active).build(true);
  harness.service.updateMechanism();
  return harness;
}

function solveTemplate(id: TemplateID) {
  return solveUrl(TEMPLATE_LINKAGES[id]);
}

function pointsForFixture(fixture: MechanismFixture): {
  mechanism: Mechanism;
  points: PlaybackPoint[];
} {
  const built = buildMechanism(fixture);
  const mechanism = built.mechanism;
  const profile = driveProfileOf(mechanism);
  const points = playbackPointsOf(mechanism, profile);
  return { mechanism, points };
}

function pointsForService(
  harness: ReturnType<typeof createMechanismHarness>,
  index = 0
): PlaybackPoint[] {
  const mechanism = harness.service.mechanisms[index];
  const profile = harness.service.driveProfileOf(index);
  return playbackPointsOf(mechanism, profile);
}

describe('playbackPointsOf — toggle, limit, and branch positions across Grashof and non-Grashof mechanisms', () => {
  it('marks the two exact crank+coupler collinear toggle positions on a Grashof crank-rocker', () => {
    // Classic Grashof crank-rocker: L1=4, L2=1.5 (shortest=crank), L3=3.5, L4=3
    const { mechanism, points } = pointsForFixture(fourBarByLengths(4, 1.5, 3.5, 3, Math.PI / 3));
    const toggles = points.filter((p) => p.kind === 'toggle');
    expect(toggles).toHaveLength(2);
    // At each toggle, crank AB and coupler BC must be nearly collinear (|sin(angle)| < 0.05).
    for (const pt of toggles) {
      const frame = mechanism.joints[pt.sample];
      const A = frame.find((j) => j.id === 'A')!;
      const B = frame.find((j) => j.id === 'B')!;
      const C = frame.find((j) => j.id === 'C')!;
      const abx = B.x - A.x;
      const aby = B.y - A.y;
      const bcx = C.x - B.x;
      const bcy = C.y - B.y;
      const sinAngle =
        Math.abs(abx * bcy - aby * bcx) / (Math.hypot(abx, aby) * Math.hypot(bcx, bcy));
      expect(sinAngle).toBeLessThan(0.05);
    }
  });

  it('marks zero toggles on a Grashof double-crank (drag-link)', () => {
    // Shortest = ground (L1=1, L2=2, L3=3, L4=2.5)
    const { points } = pointsForFixture(fourBarByLengths(1, 2, 3, 2.5, Math.PI / 3));
    expect(points).toHaveLength(0);
  });

  it('marks the two collinear change-points as branch points on a Parallelogram', () => {
    const harness = solveTemplate('Parallelogram');
    const branches = pointsForService(harness, 0).filter((p) => p.kind === 'branch');
    expect(branches).toHaveLength(2);
  });

  it('still detects both branch points when a Parallelogram starts directly on a collinear crossing', () => {
    // Parallelogram: L1=L3=4, L2=L4=2, starting at angle 0 (all four joints collinear at sample 0).
    const { points } = pointsForFixture(fourBarByLengths(4, 2, 4, 2, 0));
    const branches = points.filter((p) => p.kind === 'branch');
    expect(branches).toHaveLength(2);
  });

  it('marks zero kinematic POIs on a Grashof rocker-crank and puts no POIs at the rocker ends', () => {
    // Shortest = output (L4=1, L1=2.5, L2=2, L3=3); input L2 rocks between its travel limits.
    const { points } = pointsForFixture(fourBarByLengths(2.5, 2, 3, 1, Math.PI / 3));
    expect(points).toHaveLength(0);
  });

  it('marks the two interior output toggles on a Grashof double-rocker, with none at the ends', () => {
    // Shortest = coupler (L3=1, L1=3, L2=2.5, L4=2); input L2 rocks and passes both
    // extended and folded alignments with coupler L3 inside its swing.
    const { points } = pointsForFixture(fourBarByLengths(3, 2.5, 1, 2, Math.PI / 4));
    const toggles = points.filter((p) => p.kind === 'toggle');
    expect(toggles).toHaveLength(2);
    for (const pt of toggles) {
      expect(pt.at).toBeGreaterThan(20);
      expect(pt.at).toBeLessThan(980);
    }
  });

  it('handles non-Grashof triple-rockers intuitively with zero markers at the ends of the bar', () => {
    // Case 1: Non-Grashof with NO interior output toggles (L1=2, L2=3, L3=2.5, L4=3.2):
    // L2+L3 = 5.5 > L1+L4 = 5.2 (can't align extended), |L2-L3| = 0.5 < |L1-L4| = 1.2 (can't align folded).
    const none = pointsForFixture(fourBarByLengths(2, 3, 2.5, 3.2, Math.PI / 3));
    expect(none.points).toHaveLength(0);

    // Case 2: Non-Grashof with ONE interior output toggle (L1=4, L2=2.5, L3=2.2, L4=3.5):
    // s+l = 2.2+4 = 6.2 > 2.5+3.5 = 6.0 (non-Grashof).
    // L2+L3 = 4.7 < L1+L4 = 7.5 (extended alignment reachable inside swing),
    // |L2-L3| = 0.3 < |L1-L4| = 0.5 (folded alignment NOT reachable).
    const one = pointsForFixture(fourBarByLengths(4, 2.5, 2.2, 3.5, Math.PI / 3));
    const oneToggles = one.points.filter((p) => p.kind === 'toggle');
    expect(oneToggles).toHaveLength(1);
    expect(oneToggles[0].at).toBeGreaterThan(20);
    expect(oneToggles[0].at).toBeLessThan(980);

    // Case 3: Non-Grashof with ONE folded interior output toggle (L1=2.2, L2=3.2, L3=2.0, L4=2.4):
    // s+l = 2.0+3.2 = 5.2 > 2.2+2.4 = 4.6 (non-Grashof).
    // L2+L3 = 5.2 > L1+L4 = 4.6 (extended NOT reachable), |L2-L3| = 1.2 > |L1-L4| = 0.2 (folded IS reachable).
    const folded = pointsForFixture(fourBarByLengths(2.2, 3.2, 2.0, 2.4, Math.PI / 3));
    const foldedToggles = folded.points.filter((p) => p.kind === 'toggle');
    expect(foldedToggles).toHaveLength(1);
    expect(foldedToggles[0].at).toBeGreaterThan(20);
    expect(foldedToggles[0].at).toBeLessThan(980);
  });

  it('handles all four mechanisms in the Four-Bar Inversions template', () => {
    const harness = solveTemplate('Four_Bar_Inversions');
    expect(harness.service.mechanisms).toHaveLength(4);
    const counts = harness.service.mechanisms.map(
      (_, i) => pointsForService(harness, i).filter((p) => p.kind === 'toggle').length
    );
    // M1: crank-rocker (2), M2: crank-rocker (2), M3: double-crank (0), M4: double-rocker (1 interior, 0 at ends)
    expect(counts).toEqual([2, 2, 0, 1]);
  });

  it('distinguishes collinear toggles (Slider-Crank) from slot-driven limits (Scotch Yoke, Shaper Quick-Return)', () => {
    const sc = solveTemplate('Slider_Crank');
    const scPoints = pointsForService(sc, 0);
    expect(scPoints.filter((p) => p.kind === 'toggle')).toHaveLength(2);
    expect(scPoints.filter((p) => p.kind === 'limit')).toHaveLength(0);

    const yoke = solveTemplate('Scotch_Yoke');
    const yokePoints = pointsForService(yoke, 0);
    expect(yokePoints.filter((p) => p.kind === 'limit')).toHaveLength(2);
    expect(yokePoints.filter((p) => p.kind === 'toggle')).toHaveLength(0);

    const shaper = solveTemplate('Shaper_Quick_Return');
    const shaperPoints = pointsForService(shaper, 0);
    expect(shaperPoints.filter((p) => p.kind === 'limit')).toHaveLength(2);
    expect(shaperPoints.filter((p) => p.kind === 'toggle')).toHaveLength(0);

    const boom = solveTemplate('Cylinder_Boom');
    expect(pointsForService(boom, 0)).toHaveLength(0);
  });

  it('does not emit solver-subdivision markers on TOGGLE_SIX_BAR beyond true kinematic events', () => {
    const harness = solveUrl(TOGGLE_SIX_BAR);
    const mechanism = harness.service.mechanisms[0];
    expect(mechanism.hasAddedSamples).toBe(true);
    expect(mechanism.addedSamples.filter(Boolean).length).toBeGreaterThan(0);

    const pts = pointsForService(harness, 0);
    // Exactly the three real kinematic alignments (two branch crossings and one
    // collinear toggle); solver subdivision around the fast fold adds no extra markers.
    expect(pts.map((p) => p.kind)).toEqual(['branch', 'toggle', 'branch']);

    // Independent geometric check: at every emitted marker, a structural
    // pin-connected link pair in TOGGLE_SIX_BAR aligns nearly collinearly.
    const triples: [string, string, string][] = [
      ['O', 'A', 'B'],
      ['A', 'B', 'G'],
      ['O', 'A', 'D'],
      ['A', 'D', 'G'],
      ['G', 'C', 'E'],
      ['C', 'E', 'D'],
      ['E', 'D', 'G'],
    ];
    for (const pt of pts) {
      const frame = mechanism.joints[pt.sample];
      const byId = new Map(frame.map((j) => [j.id, j]));
      const minSin = Math.min(
        ...triples.map(([id1, pivotId, id2]) => {
          const p1 = byId.get(id1)!;
          const pv = byId.get(pivotId)!;
          const p2 = byId.get(id2)!;
          const ux = p1.x - pv.x;
          const uy = p1.y - pv.y;
          const vx = p2.x - pv.x;
          const vy = p2.y - pv.y;
          return Math.abs(ux * vy - uy * vx) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
        })
      );
      expect(minSin).toBeLessThan(0.12);
    }
  });

  it('marks interior toggles on Toggle Clamp & Offset-Load Rocker while keeping Locking Pliers ends clear', () => {
    const clamp = solveTemplate('Toggle_Clamp');
    const clampToggles = pointsForService(clamp, 0).filter((p) => p.kind === 'toggle');
    expect(clampToggles).toHaveLength(2);

    const rocker = solveTemplate('Offset_Load_Rocker');
    const rockerToggles = pointsForService(rocker, 0).filter((p) => p.kind === 'toggle');
    expect(rockerToggles).toHaveLength(1);
    expect(rockerToggles[0].at).toBeGreaterThan(20);
    expect(rockerToggles[0].at).toBeLessThan(980);

    // Locking Pliers reaches its over-center toggle at the cylinder stops (0%/100%),
    // so no interior toggle markers clutter the ends of the bar.
    const pliers = solveTemplate('Locking_Pliers');
    expect(pointsForService(pliers, 0)).toHaveLength(0);
  });

  it('never flickers in and out as a joint is dragged continuously within a Grashof class', () => {
    // Sweep crank length from 1.0 to 1.8 in 17 smooth steps inside crank-rocker space.
    let prevPositions: number[] | undefined;
    for (let step = 0; step <= 16; step++) {
      const L2 = 1.0 + step * 0.05;
      const { points } = pointsForFixture(fourBarByLengths(4, L2, 3.5, 3, Math.PI / 3));
      const toggles = points.filter((p) => p.kind === 'toggle');
      expect(toggles).toHaveLength(2);
      const positions = toggles.map((p) => p.at);
      if (prevPositions) {
        for (let k = 0; k < 2; k++) {
          const jump = Math.min(
            Math.abs(positions[k] - prevPositions[k]),
            1000 - Math.abs(positions[k] - prevPositions[k])
          );
          expect(jump).toBeLessThan(35);
        }
      }
      prevPositions = positions;
    }

    // Sweep coupler length smoothly inside strictly non-Grashof single-toggle space
    // (L1=4, L2=2.5, L4=3.5 -> change-point boundary is L3=2.0, so L3 in [2.05, 2.55] is non-Grashof).
    let prevNgAt: number | undefined;
    for (let step = 0; step <= 10; step++) {
      const L3 = 2.05 + step * 0.05;
      const { points } = pointsForFixture(fourBarByLengths(4, 2.5, L3, 3.5, Math.PI / 3));
      const toggles = points.filter((p) => p.kind === 'toggle');
      expect(toggles).toHaveLength(1);
      if (prevNgAt !== undefined) {
        expect(Math.abs(toggles[0].at - prevNgAt)).toBeLessThan(30);
      }
      prevNgAt = toggles[0].at;
    }
  });

  it('reflects playback time when a continuously driven mechanism is reversed', () => {
    const { mechanism } = pointsForFixture(fourBarByLengths(4, 1.5, 3.5, 3, Math.PI / 3));
    const reversed = mechanism.withReversedDrive();
    expect(reversed).toBeDefined();
    const fwdPoints = playbackPointsOf(mechanism, driveProfileOf(mechanism));
    const revPoints = playbackPointsOf(reversed!, driveProfileOf(reversed!));
    expect(fwdPoints).toHaveLength(2);
    expect(revPoints).toHaveLength(2);
    for (const fwd of fwdPoints) {
      const matching = revPoints.find((p) => p.sample === fwd.sample);
      expect(matching).toBeDefined();
      if (fwd.timeSeconds > 0) {
        expect(matching!.timeSeconds).toBeCloseTo(mechanism.cyclePeriod - fwd.timeSeconds, 4);
      }
    }
  });

  it('still detects an interior toggle when a closed reciprocating cycle starts directly on it', () => {
    // Non-Grashof single-toggle four-bar (L1=4, L2=2.5, L3=2.2, L4=3.5) started
    // directly at its extended L2+L3 collinear toggle pose so sample 0 sits on the toggle.
    const L1 = 4;
    const L2 = 2.5;
    const L3 = 2.2;
    const L4 = 3.5;
    const toggleAngle = Math.acos(
      (L1 * L1 + (L2 + L3) * (L2 + L3) - L4 * L4) / (2 * L1 * (L2 + L3))
    );
    const { mechanism, points } = pointsForFixture(fourBarByLengths(L1, L2, L3, L4, toggleAngle));
    const profile = driveProfileOf(mechanism)!;
    expect(profile.continuous).toBe(false);

    const toggles = points.filter((p) => p.kind === 'toggle');
    expect(toggles).toHaveLength(1);
    expect(toggles[0].at).toBeGreaterThan(20);
    expect(toggles[0].at).toBeLessThan(980);
  });

  it('keeps distinct nearby toggles separate on a dual slider-crank offset by 5 degrees', () => {
    // One continuous crank AB (L=1) driving two grounded sliders whose rails
    // pass through A at 0 deg and 5 deg (connecting rods BC and BD of length 3).
    // Dead centers occur at 0/5 deg (~14 track units apart) and 180/185 deg.
    const startAngle = Math.PI / 3;
    const bx = Math.cos(startAngle);
    const by = Math.sin(startAngle);
    const rod = 3;
    const cx = bx + Math.sqrt(rod * rod - by * by);
    const alpha = (5 * Math.PI) / 180;
    const ux = Math.cos(alpha);
    const uy = Math.sin(alpha);
    const proj = bx * ux + by * uy;
    const perp = -bx * uy + by * ux;
    const s = proj + Math.sqrt(rod * rod - perp * perp);
    const dx = s * ux;
    const dy = s * uy;

    const fixture: MechanismFixture = {
      joints: [
        { id: 'A', x: 0, y: 0, ground: true, input: true },
        { id: 'B', x: bx, y: by },
        { id: 'C', x: cx, y: 0, ground: true },
        { id: 'D', x: dx, y: dy, ground: true },
      ],
      links: [
        { joints: 'AB', mass: 1, moi: 0.1 },
        { joints: 'BC', mass: 1, moi: 0.1 },
        { joints: 'BD', mass: 1, moi: 0.1 },
      ],
      sliders: [
        { at: 'C', angleRad: 0 },
        { at: 'D', angleRad: alpha },
      ],
      inputAngVel: 1,
    };

    const { points } = pointsForFixture(fixture);
    const toggles = points.filter((p) => p.kind === 'toggle');
    expect(toggles).toHaveLength(4);
    const gaps = [toggles[1].at - toggles[0].at, toggles[3].at - toggles[2].at];
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(10);
      expect(gap).toBeLessThanOrEqual(18);
    }
  });

  it('detects a reversal across a closed seam even when step 1 is flat', () => {
    // Peak plateau straddles sample 0: [1, 1, 0, -1, 0, 1] has rate[1] === 0.
    const extrema = findSmoothExtrema(
      [1, 1, 0, -1, 0, 1],
      [0, 1, 2, 3, 4, 5],
      [0, 1, 1, 1, 1, 1],
      [false, false, false, false, false, false],
      true,
      0.1
    );
    expect(extrema.map((e) => e.sample).sort((a, b) => a - b)).toEqual([0, 3]);

    // Multi-step flat plateau straddling sample 0: [1, 1, 1, 0, -1, 0, 1, 1].
    const multiFlat = findSmoothExtrema(
      [1, 1, 1, 0, -1, 0, 1, 1],
      [0, 1, 2, 3, 4, 5, 6, 7],
      [0, 1, 1, 1, 1, 1, 1, 1],
      [false, false, false, false, false, false, false, false],
      true,
      0.1
    );
    expect(multiFlat.map((e) => e.sample).sort((a, b) => a - b)).toEqual([0, 4]);
  });
});
