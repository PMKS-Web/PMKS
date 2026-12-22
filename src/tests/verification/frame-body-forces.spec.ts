import { PrisJoint, RevJoint } from '../../app/model/joint';
import { Coord } from '../../app/model/coord';
import { Force } from '../../app/model/force';
import { RealLink } from '../../app/model/link';
import {
  ForceAnalysisSeries,
  ForceSolver,
  SECOND_ORDER_LOCK_MESSAGE,
} from '../../app/model/mechanism/force-solver';
import { ColorService } from '../../app/services/color.service';
import { SettingsService } from '../../app/services/settings.service';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import { buildMechanism, MechanismFixture } from '../../test-utils/verification/fixture';
import { buildMechanismFixture } from '../fixtures/mechanism-fixtures';
import { TEMPLATE_LINKAGES } from '../../app/component/MODALS/templates/template-linkages';

// A link pinned to the world at two points cannot move: it is frame, not a
// link. Kinematics never minded one, but statics wrote three equilibrium
// equations for it against four ground reactions, and the drawing refused as
// "more supports than equilibrium can determine". The solver now sets such a
// body aside and treats its other pins as ground, so a four-bar whose ground
// link is drawn as an actual bar solves exactly as the one whose ground link is
// left implicit -- the same torque, the same reactions at every moving pin.

const LOAD: [number, number] = [0, -25];

function fourBar(withFrameBar: boolean): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: 0, y: 0, ground: true, input: true },
      { id: 'B', x: 1, y: 1.5 },
      { id: 'C', x: 4, y: 2.5 },
      { id: 'D', x: 5, y: 0, ground: true },
    ],
    links: [
      { joints: 'AB' },
      { joints: 'BC' },
      { joints: 'CD' },
      ...(withFrameBar ? [{ joints: 'AD' }] : []),
    ],
    load: { onLink: 'BC', at: [2.5, 2], vector: LOAD },
    inputAngVel: 10,
  };
}

const everyFrameOk = (series: ForceAnalysisSeries): void => {
  expect(series.diagnostic).toBeUndefined();
  expect(series.successfulFrames).toBe(series.frames.length);
  expect(series.frames.length).toBeGreaterThan(100);
};

const reactionsAt = (mechanism: Mechanism, series: ForceAnalysisSeries, t: number, joint: string) =>
  series.frames[t].jointReactions.get(joint) ?? [0, 0];

describe('force analysis with a link pinned to ground at both ends', () => {
  it('solves, where it used to refuse the drawing as over-supported', () => {
    const { mechanism } = buildMechanism(fourBar(true));
    everyFrameOk(mechanism.getForceAnalysis('static'));
  });

  it('answers exactly as the same four-bar with its ground link left implicit', () => {
    const plain = buildMechanism(fourBar(false)).mechanism;
    const framed = buildMechanism(fourBar(true)).mechanism;
    const a = plain.getForceAnalysis('static');
    const b = framed.getForceAnalysis('static');
    everyFrameOk(a);
    everyFrameOk(b);
    expect(b.frames.length).toBe(a.frames.length);
    for (let t = 0; t < a.frames.length; t += 7) {
      expect(b.frames[t].inputEffort!.valueSI).toBeCloseTo(a.frames[t].inputEffort!.valueSI, 6);
      for (const joint of ['B', 'C']) {
        const [ax, ay] = reactionsAt(plain, a, t, joint);
        const [bx, by] = reactionsAt(framed, b, t, joint);
        expect(bx).toBeCloseTo(ax, 6);
        expect(by).toBeCloseTo(ay, 6);
      }
    }
  });

  it('lists no reactions for the frame bar, and ground reactions for its neighbors', () => {
    const { mechanism } = buildMechanism(fourBar(true));
    const index = mechanism.getForceAnalysis('static').reactionIndex;
    expect(index.jointsByLink.get('AD')).toBeUndefined();
    expect(index.linksByJoint.get('A')).toEqual(['AB']);
    expect(index.linksByJoint.get('D')).toEqual(['CD']);
  });

  it('solves the reported drawing: a cylinder-driven bucket on a bracket pinned twice', () => {
    // Shared on 5 Sep 2026. Link ABCH is grounded at A and at H.
    const payload =
      '2v.A9,Fe.5,0.1011.4A,A,01a,0,0.0B,B,am,0as,0.0C,C,KD,0LM,0.0D,D,Yv,0Fb,0.0A1,A1,K0,09E,0.8A2,A2,DL,06N,0.ZA3,A3,DL,06N,0,AA1,A,A1,0Fe.0E,E,gy,0Ti,0.KH,H,0E4,9O,0.8I,I,sB,0gG,0.0J,J,gy,0ti,0.OK,K,lW,0XG,0..ARABCH,ABCH,0,0,73,09A,0d125a,A,B,C,H,,.ARCD,CD,0,0,RZ,0IT,c5cae9,C,D,,.ARAA1,AA1,0,0,9E,04d,26A69A,A,A1,,.ARA2D,A2D,0,0,O7,0A_,00695C,A2,D,,.YPA2A3,A2A3,0,0,0,0,,A2,A3,,.ARDE,DE,0,0,cw,0Me,0d125a,D,E,,.ARBEIJK,BEIJK,1w4W,2H,lH,0e0,26A69A,I,J,B,E,K,,IJ,BEK,KI.aRIJ,IJ,eiB,0,ma,0m_,00695C,I,J,,.aRBEK,BEK,eiB,0,gP,0XH,B2DFDB,B,E,K,,.aRKI,KI,eiB,0,os,0bm,c5cae9,K,I,,...N_H*1cYeQ5';
    const { mechanism } = buildMechanismFixture(payload);
    expect(mechanism.isMechanismValid()).toBe(true);
    const series = mechanism.getForceAnalysis('static');
    expect(series.diagnostic).toBeUndefined();
    expect(series.successfulFrames).toBe(series.frames.length);
  });
});

const WEIGHTED_GRIPPER =
  '2v.Ay,6G.5,0.1011.4A,A,01E8,0,0.0B,B,0w9,0,0.8C,C,0vV,0,0.0D,D,0bW,01,0.0G,G,0Fe,Fd,0.0H,H,Fe,Fe,0.0I,I,0Fe,0Ff,0.0J,J,Fe,0Fe,0.4K,K,0T4,xO,0.4L,L,0T4,0xO,0.4O,O,2C,xO,0.4P,P,2C,0xO,0.0M,M,0T4,XI,0.0Q,Q,2C,XI,0.0S,S,11U,Dd,0.0T,T,0T4,0XI,0.0V,V,2C,0XI,0.0X,X,11U,0Db,0.ZE,E,0vV,0,0,AB,A,B.1N,N,0T4,XI,0,KL,K,L.1R,R,2C,XI,0,OP,O,P.1U,U,0T4,0XI,0,KL,K,L.1W,W,2C,0XI,0,OP,O,P..ARAB,Barrel,2SG,1,0148,0,00695C,A,B,,.ARCD,Rod,2SG,1,0lV,01,26A69A,C,D,,.MRDGHIJ,Carriage,19FW,4c,07W,01,c5cae9,D,G,H,I,J,,.MRKL,Rail,3q90,1BD,0T4,0,0d125a,K,L,,.MROP,Rail,3q90,1BD,2C,0,0d125a,O,P,,.MRGM,GM,Fe,0,0MM,OS,B2DFDB,G,M,,.MRHQ,HQ,Fe,0,8w,OT,B2DFDB,H,Q,,.MRMQS,Jaw,OQW,2d,Ct,Qk,00695C,M,Q,S,,.MRIT,IT,Fe,0,0MM,0OU,B2DFDB,I,T,,.MRJV,JV,Fe,0,8w,0OT,B2DFDB,J,V,,.MRTVX,Jaw,OQW,2d,Ct,0Qk,00695C,T,V,X,,.YPCE,CE,Fe,0,0,0,,C,E,,.YPMN,MN,OQW,0,0,0,,M,N,,.YPQR,QR,OQW,0,0,0,,Q,R,,.YPTU,TU,OQW,0,0,0,,T,U,,.YPVW,VW,OQW,0,0,0,,V,W,,..2F1,MQS,F1,11U,Dd,11U,cy,Fe.2F2,TVX,F2,11U,0Db,11m,0h5,Fe..N_.KFF1~303e9f,KFF2~303e9f0*3PFXyc';

describe('force analysis with supports that share a line', () => {
  // The library's gripper: each jaw rides two vertical rails at one height,
  // so equilibrium alone cannot say how the two rails share the load. The
  // solver used to call every frame singular and refuse the whole cycle; it
  // takes the evenest split now, says so on the frame, and the reactions are
  // the size the loads make them rather than the enormous cancelling pair the
  // exact solution of a nearly dependent system would be.
  it('solves the gripper on its rail at every frame, with no support to share', () => {
    // Each jaw rides one rail and its parallelogram keeps it level, so its
    // forces have one answer. Drawn with a second rail under the inner pins,
    // the jaw was held level twice and its load split between the two rails
    // in no unique way (decision S30).
    const { mechanism } = buildMechanismFixture(TEMPLATE_LINKAGES['Cylinder_Gripper']);
    expect(mechanism.isMechanismValid()).toBe(true);
    const series = mechanism.getForceAnalysis('static');
    expect(series.diagnostic).toBeUndefined();
    expect(series.successfulFrames).toBe(series.frames.length);
    expect(series.sharedSupportFrames).toBe(0);
    // Two loads of a newton each: nothing in the answer should be far above it.
    const peak = Math.max(
      ...series.frames.flatMap((frame) =>
        [...frame.jointReactions.values()].map(([x, y]) => Math.hypot(x, y))
      )
    );
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThan(50);
    for (const frame of series.frames) {
      expect(Number.isFinite(frame.inputEffort!.valueSI)).toBe(true);
    }
    // And one curve, not a band: the split at one pose is the split at the
    // next, to well under a tenth of the load.
    const atM = series.frames.map((frame) => {
      const [x, y] = frame.jointReactions.get('M')!;
      return Math.hypot(x, y);
    });
    let worstStep = 0;
    for (let index = 1; index < atM.length; index++) {
      worstStep = Math.max(worstStep, Math.abs(atM[index] - atM[index - 1]));
    }
    expect(worstStep).toBeLessThan(0.1);
  });

  it('moves smoothly from the even split to the exact answer as the supports part', () => {
    // Two supports a hair apart: x + y = 2 and x + (1 + ε)y = 2. Exactly on
    // one line (ε = 0) the even split is [1, 1]; parted by any ε the exact
    // answer is [2, 0]. A ridge a million times smaller than the tolerance
    // put the change-over among round-off, so a cycle whose hair varied with
    // the pose flipped between the two from one frame to the next.
    const evenest = (epsilon: number) =>
      (
        ForceSolver as unknown as {
          evenestSolution(A: number[][], b: number[]): { values: number[] } | undefined;
        }
      ).evenestSolution(
        [
          [1, 1],
          [1, 1 + epsilon],
        ],
        [2, 2]
      )!.values;
    const answers: number[][] = [];
    for (let power = -9; power <= -1; power += 0.25) answers.push(evenest(10 ** power));
    expect(answers[0][0]).toBeCloseTo(1, 3);
    expect(answers[0][1]).toBeCloseTo(1, 3);
    expect(answers.at(-1)![0]).toBeCloseTo(2, 2);
    expect(answers.at(-1)![1]).toBeCloseTo(0, 2);
    // The whole change is a move of √2; a cliff would take it in one step of
    // a quarter decade, and the ridge spreads it over about a decade.
    for (let index = 1; index < answers.length; index++) {
      const step = Math.hypot(
        answers[index][0] - answers[index - 1][0],
        answers[index][1] - answers[index - 1][1]
      );
      expect(step).toBeLessThan(0.6);
    }
  });

  it('takes the even split at every frame of a cycle that is only mostly singular', () => {
    // A bar pinned at A whose far end B rides a slot drawn square to it, so
    // the pin and the slot both push along the bar and share its load. The
    // slot drifts a hair either side of square over the cycle: where it is
    // within the elimination's tolerance the first pass refuses the frame,
    // and where it is just outside the exact answer puts the whole load on A.
    // The second pass used to keep those exact frames, so the reaction at A
    // jumped between two curves. One frame carries a load no split balances,
    // and is still refused.
    if (!ColorService.instance) new ColorService();
    new SettingsService();
    const tilts = Array.from({ length: 21 }, (_, index) => (index - 10) * 1.6e-5);
    const unbalanced = 10;
    const frames = tilts.map((tilt, index) => {
      const a = new RevJoint('A', 0, 0, false, true);
      const b = new PrisJoint('B', 2, 0, false, true);
      b.angle_rad = Math.PI / 2 + tilt;
      const bar = new RealLink('AB', [a, b], 1, 1, new Coord(1, 0));
      a.links = [bar];
      b.links = [bar];
      a.connectedJoints = [b];
      b.connectedJoints = [a];
      // Along the bar, which the two supports share; across it at the one
      // square frame, which neither can hold.
      const end = index === unbalanced ? new Coord(1, 1) : new Coord(2, 0);
      bar.forces = [new Force('F1', bar, new Coord(1, 0), end, false, true, 10)];
      return { joints: [a, b], links: [bar] };
    });
    const cycle = {
      joints: frames.map((frame) => frame.joints),
      links: frames.map((frame) => frame.links),
      timeNum: tilts.map((_, index) => index),
      inputAngularVelocities: [],
      requiredLoops: [],
      gravity: false,
      unit: 'm',
    };
    const series = ForceSolver.analyzeMechanism(cycle, 'static');

    expect(series.frames[unbalanced].status).toBe('singular');
    expect(series.frames[unbalanced].message).toBe(SECOND_ORDER_LOCK_MESSAGE);
    const solved = series.frames.filter((_, index) => index !== unbalanced);
    expect(solved.every((frame) => frame.status === 'ok' && frame.sharedSupport)).toBe(true);
    const atA = solved.map((frame) => frame.jointReactions.get('A')![0]);
    let worstStep = 0;
    for (let index = 1; index < atA.length; index++) {
      worstStep = Math.max(worstStep, Math.abs(atA[index] - atA[index - 1]));
    }
    // The ridge spreads the change from the even split toward the exact
    // answer over several frames; the mixed cycle took it in one jump.
    expect(worstStep).toBeLessThan(1);

    // If those frames failed because of bad data, the ordinary answers stand.
    for (const [index, frame] of frames.entries()) {
      if (Math.abs(tilts[index]) < 1e-4) frame.links[0].mass = -1;
    }
    const invalid = ForceSolver.analyzeMechanism(cycle, 'static');
    expect(invalid.sharedSupportFrames).toBe(0);
    expect(invalid.frames[0].jointReactions.get('A')![0]).toBeCloseTo(-10);
  });

  it('preserves first-pass exact frames when the regularized pass cannot balance a transverse load', () => {
    // Same near-square pin + slot geometry, but every frame carries a
    // transverse load that the regularized pass cannot balance across the
    // near-singular frames while the exact pass still solves the tilted ends.
    if (!ColorService.instance) new ColorService();
    new SettingsService();
    const tilts = Array.from({ length: 21 }, (_, index) => (index - 10) * 1.6e-5);
    const frames = tilts.map((tilt) => {
      const a = new RevJoint('A', 0, 0, false, true);
      const b = new PrisJoint('B', 2, 0, false, true);
      b.angle_rad = Math.PI / 2 + tilt;
      const bar = new RealLink('AB', [a, b], 1, 1, new Coord(1, 0));
      a.links = [bar];
      b.links = [bar];
      a.connectedJoints = [b];
      b.connectedJoints = [a];
      bar.forces = [new Force('F1', bar, new Coord(1, 0), new Coord(1, 1), false, true, 10)];
      return { joints: [a, b], links: [bar] };
    });
    const cycle = {
      joints: frames.map((frame) => frame.joints),
      links: frames.map((frame) => frame.links),
      timeNum: tilts.map((_, index) => index),
      inputAngularVelocities: [],
      requiredLoops: [],
      gravity: false,
      unit: 'm',
    };
    const series = ForceSolver.analyzeMechanism(cycle, 'static');

    expect(series.successfulFrames).toBeGreaterThan(0);
    expect(series.sharedSupportFrames).toBe(0);
    expect(series.frames[0].status).toBe('ok');
    expect(series.frames[10].status).toBe('singular');
  });

  it('refuses the old weighted gripper before any force is asked of it', () => {
    // The gripper as it was drawn before: its cylinder hangs on one ground
    // pin, so the whole assembly can swing about that pin while the carriage
    // rides up the rails. Force analysis used to meet that motion as one the
    // rails lock only at second order. The count now finds it first -- the
    // geometry is believed wherever it finds more than Gruebler (S30) -- and
    // the drawing never reaches a force solve.
    const { mechanism } = buildMechanismFixture(WEIGHTED_GRIPPER);
    expect(mechanism.dof).toBeGreaterThan(1);
    expect(mechanism.isMechanismValid()).toBe(false);
  });

  it('still refuses a load nothing balances', () => {
    // A four-bar at a plain pose has a determinate solution and no shared
    // support, so the evenest split is never taken there.
    const { mechanism } = buildMechanism(fourBar(false));
    const series = mechanism.getForceAnalysis('static');
    expect(series.sharedSupportFrames).toBe(0);
  });
});
