import '../../app/model/joint';
import { Coord } from '../../app/model/coord';
import { Cylinder, cylindersIn } from '../../app/model/cylinder';
import { settleHolds } from '../../app/model/hold-solver';
import { PrisJoint, RealJoint, RevJoint } from '../../app/model/joint';
import { RealLink } from '../../app/model/link';
import {
  cylinderOf,
  heldBars,
  heldBarsReaching,
  holdJoints,
  holdOf,
} from '../../app/model/link-holds';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { ActiveObjService } from '../../app/services/active-obj.service';
import { GridUtilsService } from '../../app/services/grid-utils.service';
import { MechanismService } from '../../app/services/mechanism.service';
import { NotificationService } from '../../app/services/notification.service';
import { SaveHistoryService } from '../../app/services/save-history.service';
import { UrlGenerationService } from '../../app/services/url-generation.service';
import { UrlProcessorService } from '../../app/services/url-processor.service';
import { createMechanismHarness } from '../../test-utils/mechanism-harness';
import { buildMechanism, buildMechanismAtScale } from '../../test-utils/verification/fixture';
import {
  CYLINDER_IN_A_TRIANGLE,
  TWO_RAMS_ONE_BRACKET,
} from '../../test-utils/verification/maintainer-cylinder-payloads';
import { cylinderBoomFixture } from '../../test-utils/verification/slot-fixtures';
import { TestBed } from '@angular/core/testing';

describe('cylinder-angle-hold', () => {
  /**
   * Holding the direction a cylinder points in.
   *
   * A cylinder is three links and a slide, and the two a reader sees are its
   * *mounts* -- the pin it hangs from and the pin it pushes. Everything between
   * them is machinery: the barrel's buried end and the welded pin are placed by
   * the layout, not by the reader, and re-derived every time the part is
   * normalized. So the angle worth holding is the mount-to-mount bearing, and
   * the bar handed to the solver has to be that pair.
   *
   * Which is what went wrong the first time. The hold flag lives on the barrel,
   * and a barrel is a perfectly good two-joint link in its own right -- so the
   * bar test answered about the barrel's own ends, both of them inside the part,
   * and holding them held nothing anybody could see. A cylinder cannot be
   * recognized from a link either: it resolves from the joints of its slide, and
   * a barrel's only tie to its assembly is the slot, an edge pointing outward.
   * The drawing is the only thing that can answer, which is why these all take
   * the joints.
   */
  describe('a cylinder that holds its angle', () => {
    /** The Gate 5 boom: ground pins O and G, boom O->C, cylinder G->C. */
    function boom() {
      const built = buildMechanism(cylinderBoomFixture());
      const sealed = cylindersIn(built.joints)[0];
      return { ...built, sealed, barrel: sealed.barrel as RealLink };
    }

    it('is one bar, and it is the two mounts', () => {
      const { links, joints, barrel } = boom();
      barrel.hold = 'angle';

      const bars = heldBars(links);
      expect(bars).toHaveLength(1);
      expect([bars[0].a, bars[0].b]).toEqual(['G', 'C']);
      expect(bars[0].hold).toBe('angle');
      // Not the barrel's own two joints, which is what a bar would have given.
      expect(barrel.joints.map((joint) => joint.id)).toEqual(['G', 'N']);
      // 4 up and 3 back from the mount: the bearing a reader would measure.
      expect((bars[0].angle * 180) / Math.PI).toBeCloseTo(126.87, 2);
      void joints;
    });

    it('answers the same whichever member the reader clicked', () => {
      const { links, joints, sealed, barrel } = boom();
      barrel.hold = 'angle';
      for (const part of [sealed.barrel, sealed.rod]) {
        if (!part) continue;
        expect(cylinderOf(part, joints)?.barrel.id).toBe(barrel.id);
        expect(holdOf(part, joints)).toBe('angle');
      }
      // And with no hold set, nothing is held anywhere.
      barrel.hold = undefined;
      expect(heldBars(links)).toEqual([]);
      expect(holdOf(sealed.rod, joints)).toBeUndefined();
    });

    it('slides the driven mount along the line rather than off it', () => {
      const { links, joints, barrel } = boom();
      barrel.hold = 'angle';
      const bars = heldBars(links);
      const bearing = bars[0].angle;

      // The mount the boom carries, asked somewhere well off the cylinder's
      // line. G is a ground pin, so the line through it is what is left.
      const solver = holdJoints(joints, (joint) => joint.ground && joint.id !== 'C');
      const out = settleHolds(solver, bars, [{ id: 'C', x: 6, y: 6 }]);
      expect(out.satisfied).toBe(true);
      expect(out.immovable).toEqual([]);

      const at = out.positions.get('C')!;
      const g = joints.find((joint) => joint.id === 'G')!;
      // Still pointing where it was, and no longer where it started.
      expect(Math.atan2(at.y - g.y, at.x - g.x)).toBeCloseTo(bearing, 6);
      expect(Math.hypot(at.x, at.y - 4)).toBeGreaterThan(0.5);
      // The mount that is bolted to the frame stayed bolted to it.
      expect(out.positions.has('G')).toBe(false);
    });

    it('names the cylinder when a move has to be refused', () => {
      const { links, joints, barrel } = boom();
      barrel.hold = 'angle';
      const c = joints.find((joint) => joint.id === 'C')!;
      // The reader grabbed a mount; the bar in the way is the cylinder, even
      // though the mount is not one of the barrel's own joints.
      expect(heldBarsReaching(c, links).map((link) => link.id)).toEqual([barrel.id]);
    });
  });
});

describe('cylinder-forces', () => {
  // Force analysis of a sealed cylinder, checked against the oldest result in
  // statics: the two-force member.
  //
  // The cylinder assembly — barrel, rod, block — touches the rest of the world at
  // exactly two pins, its mounts, and (with gravity off) carries no load of its
  // own. Every statics text solves machines like this boom by replacing the
  // cylinder with a force along the line between its mounts; if the matrix
  // solver is right, that property has to fall out of it rather than be put in.
  // It exercises the floating-carrier side of the guide couple too, since a
  // sealed cylinder's slot is cut into the moving barrel.

  describe('force analysis of a sealed cylinder', () => {
    const build = () => {
      // At the drawing scale the driven-cylinder kinematics suite pins: a
      // cylinder's stroke is measured against objectScale, and at the wrong one
      // the ram has no travel and the mechanism never runs at all.
      const fixture = cylinderBoomFixture(MODEL_SCALE);
      // A weight hung on the boom tip. The cylinder itself stays unloaded, which
      // is what makes it a two-force member.
      fixture.load = { onLink: 'OC', at: [0, 4 * MODEL_SCALE], vector: [0, -300] };
      return buildMechanismAtScale(fixture, 1 * MODEL_SCALE).mechanism;
    };

    it('solves every frame of the loaded cylinder-driven boom', () => {
      const series = build().getForceAnalysis('static');
      expect(series.diagnostic).toBeUndefined();
      expect(series.successfulFrames).toBe(series.frames.length);
      expect(series.frames.length).toBeGreaterThan(100);
    });

    it('acts as a two-force member: mount reactions along the mount line', () => {
      const mechanism = build();
      const series = mechanism.getForceAnalysis('static');

      series.frames.forEach((frame, t) => {
        const at = (id: string) => mechanism.joints[t].find((joint) => joint.id === id)!;
        const g = at('G');
        const c = at('C');
        const span = Math.hypot(c.x - g.x, c.y - g.y);
        const along = [(c.x - g.x) / span, (c.y - g.y) / span];

        // The world pushing on the barrel at its mount, and the boom pushing on
        // the rod at the other: the only two external forces on the assembly.
        const onBarrel = frame.jointReactionsByLink.get('G')!.get('GN')!;
        const onRod = frame.jointReactionsByLink.get('C')!.get('PC')!;

        expect(onBarrel[0] + onRod[0]).toBeCloseTo(0, 6);
        expect(onBarrel[1] + onRod[1]).toBeCloseTo(0, 6);
        const magnitude = Math.hypot(onBarrel[0], onBarrel[1]);
        expect(magnitude).toBeGreaterThan(0);
        const cross = onBarrel[0] * along[1] - onBarrel[1] * along[0];
        expect(Math.abs(cross) / magnitude).toBeLessThan(1e-8);
      });
    });

    it('obeys the third law where the rod meets the boom', () => {
      const frame = build().getForceAnalysis('static').frames[30];
      const atMount = frame.jointReactionsByLink.get('C')!;
      const onRod = atMount.get('PC')!;
      const onBoom = atMount.get('OC')!;
      expect(onRod[0] + onBoom[0]).toBeCloseTo(0, 8);
      expect(onRod[1] + onBoom[1]).toBeCloseTo(0, 8);
    });
  });
});

describe('cylinder-naming', () => {
  /**
   * A cylinder is four joints and shows three of them.
   *
   * The one inside it — the barrel's near end, buried under the rod — is never
   * drawn, labeled or listed, so spending a letter on it would run a drawing
   * through the alphabet faster than the joints anyone can see. The seal used to
   * be in that class and is not any more (decision S9): it is the square a reader
   * selects, so it takes a letter like the ends — and the three are handed out
   * *along the part*, so the letters read down the cylinder's own axis.
   */
  function drawCylinder() {
    const harness = createMechanismHarness();
    harness.service.createCylinderFrom(new Coord(0, 0), new Coord(4 * MODEL_SCALE, 0));
    return harness;
  }

  describe('Naming the joints of a cylinder', () => {
    it('spends letters on the two ends and the seal, and none on the buried one', () => {
      const { service } = drawCylinder();
      const ids = service.joints.map((joint) => joint.id);
      expect(ids).toHaveLength(4);

      const lettered = ids.filter((id) => /^[A-Za-z]+$/.test(id));
      const inside = ids.filter((id) => !/^[A-Za-z]+$/.test(id));
      // Along the part: the end the gesture started from, the slide, the far end.
      expect(lettered.sort()).toEqual(['A', 'B', 'C']);
      const sealed = service.sealedStructures()[0];
      expect([sealed.mountA.id, sealed.seal.id, sealed.mountB.id]).toEqual(['A', 'B', 'C']);
      // And the buried barrel end, hung off the mount's own letter.
      expect(inside.sort()).toEqual(['A1']);
    });

    it('names each member after its own two visible joints', () => {
      const { service } = drawCylinder();
      const sealed = service.sealedStructures()[0];
      // Named by the joints a reader can see, never by the buried one.
      expect(service.bodyLabel(sealed.barrel)).toMatch(/\bAB$/);
      expect(service.bodyLabel(sealed.rod)).toMatch(/\bBC$/);
      expect(service.bodyLabel(sealed.barrel)).not.toContain(sealed.inner.id);
    });

    it('leaves the next drawn joint the letter after the seal', () => {
      const { service } = drawCylinder();
      // D, not E: the one interior name took none of the alphabet.
      expect(service.determineNextLetter()).toBe('D');
    });

    it('gives a second ram on the same mount names of its own', () => {
      const { service } = drawCylinder();
      const mount = service.joints.find(
        (joint): joint is RealJoint => joint.id === 'A' && joint instanceof RealJoint
      )!;
      service.createCylinderFrom(new Coord(0, 0), new Coord(0, 4 * MODEL_SCALE), undefined, mount);
      const ids = service.joints.map((joint) => joint.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('draws an outline for a link whose joints are not single characters', () => {
      // The outline used to be built by concatenating joint ids into one string
      // and reading it back a character at a time, so any id longer than one
      // character came apart into characters naming no joint -- which is also
      // what a drawing past its fifty-second joint gets from determineNextLetter.
      const { service } = drawCylinder();
      const barrel = service.links.find(
        (link): link is RealLink => link instanceof RealLink && link.joints.length === 2
      )!;
      expect(barrel.d.length).toBeGreaterThan(0);
      expect(barrel.d).not.toContain('NaN');
    });
  });
});

describe('cylinder-both-ends-welded', () => {
  /**
   * Welding a cylinder's two end joints into one body.
   *
   * The maintainer: *"If you try welding joint F, it breaks it visually. I know
   * it's kind of a nonsensical example, but it should still be allowed in the
   * sense that it shouldn't visually break the app, even though it will never
   * simulate."*
   *
   * It did more than break visually. The weld fuses the two brackets into one
   * body whose joints now include the seal, `PrisJoint.isSlotWellFormed` refused
   * a carrier that holds the slider itself, and `reconcileSlots` answered by
   * calling `detach()` -- which cannot be undone, because unwelding rebuilds the
   * two bodies and cannot invent a bore. What was left was a joint that is
   * `isSealed` and not floating, which the transcoder's own validator refuses, so
   * a reload, a share or an undo opened an empty grid.
   *
   * The rule the fix rests on: a sealed seal's slot is cut in the **barrel
   * leaf**, and that leaf never holds the seal. Only the fused root does, because
   * the rod has become another leaf of the same body. So it stays a cylinder, and
   * unwelding gives back exactly what was there before.
   *
   * *(September 21, 2026: it used to be refused an extension as well, with the
   * sentence `cylinder.both-ends-fused`. **S21** took that away — a welded body
   * changes shape under an edit like any compound, so the length goes through and
   * the body follows. "It will never simulate" was left standing as readiness's
   * to say; **S25**, later the same day, found that readiness's answer is that it
   * **does**. A cylinder with one body at both ends is a fixed part of that body
   * rather than a sliding pair, so a drawing built on one runs like any other
   * rigid link — see `cylinder-frozen-body.spec.ts`. What it cannot do is stroke.
   * This drawing is not one of those: its two ends are in two bodies meeting at a
   * pin, which is a sliding pair still — and one a pin and a Slide together hold
   * rigid, so the span cannot change either.)*
   */

  function build() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const mechanism = TestBed.inject(MechanismService);
    const grid = TestBed.inject(GridUtilsService);
    const active = TestBed.inject(ActiveObjService);
    const history = TestBed.inject(SaveHistoryService);
    const notify = TestBed.inject(NotificationService);
    const urls = TestBed.inject(UrlGenerationService);
    TestBed.inject(UrlProcessorService).updateFromURL(CYLINDER_IN_A_TRIANGLE, false, true);
    const joint = (id: string) => mechanism.joints.find((one) => one.id === id) as RealJoint;
    return {
      mechanism,
      grid,
      active,
      history,
      notify,
      urls,
      joint,
      rams: () => cylindersIn(mechanism.joints),
      roots: () => mechanism.links.map((one) => one.id).sort(),
      span: (from: string, to: string) =>
        Math.hypot(joint(from).x - joint(to).x, joint(from).y - joint(to).y),
      said: () => notify.live.map((one) => `${one.id}|${one.text}`),
    };
  }

  /** Weld the joint the two brackets meet at, the way the menu row does. */
  function weldTheirPin(harness: ReturnType<typeof build>): void {
    harness.mechanism.weldJoint(harness.joint('F'));
  }

  describe('welding the joint a cylinder’s two brackets share', () => {
    it('leaves it a cylinder, with one body at both of its ends', () => {
      const harness = build();
      const before = harness.rams()[0];
      expect(before.barrelRoot.id).not.toBe(before.rodRoot.id);

      weldTheirPin(harness);

      const after = harness.rams();
      expect(after, 'the cylinder survived the weld').toHaveLength(1);
      expect(after[0].seal.id).toBe('E');
      expect(after[0].mountA.id).toBe('C');
      expect(after[0].mountB.id).toBe('D');
      // One body at both ends, which is the state the planner refuses to extend
      // rather than a drawing with nothing in it.
      expect(after[0].barrelRoot.id).toBe(after[0].rodRoot.id);
      expect(after[0].seal.isFloating).toBe(true);
      expect(after[0].seal.isSlotWellFormed).toBe(true);
    });

    it('writes a URL that opens again as the same drawing', () => {
      const harness = build();
      weldTheirPin(harness);
      const url = harness.urls.generateUrlQuery();
      expect(url.length).toBeGreaterThan(0);

      const reopened = build();
      TestBed.inject(UrlProcessorService).updateFromURL(url, false, true);
      const reloaded = TestBed.inject(MechanismService);
      const rams = cylindersIn(reloaded.joints);
      expect(rams, 'the shared link opens as a cylinder').toHaveLength(1);
      expect(rams[0].barrelRoot.id).toBe(rams[0].rodRoot.id);
      expect(reopened.said().filter((text) => /could not be opened/.test(text))).toEqual([]);
    });

    it('is one undo entry, and redo welds it again', () => {
      const harness = build();
      harness.mechanism.updateMechanism(true);
      const apart = harness.roots();

      weldTheirPin(harness);
      const fused = harness.roots();
      expect(fused).not.toEqual(apart);

      harness.history.undo();
      expect(harness.roots()).toEqual(apart);
      expect(cylindersIn(harness.mechanism.joints)).toHaveLength(1);

      harness.history.redo();
      expect(harness.roots()).toEqual(fused);
      expect(cylindersIn(harness.mechanism.joints)).toHaveLength(1);
    });

    it('gives the two bodies back when the weld is taken apart', () => {
      const harness = build();
      const barrelWas = harness.span('C', 'C1');
      const rodWas = harness.span('E', 'D');
      const apart = harness.roots();

      weldTheirPin(harness);
      harness.mechanism.unWeldJoint(harness.joint('F'));

      const ram = harness.rams()[0];
      expect(ram, 'the cylinder is still there').toBeDefined();
      expect(harness.roots()).toEqual(apart);
      expect(ram.barrelRoot.id).not.toBe(ram.rodRoot.id);
      // The bore was never taken away, so there is nothing to invent back --
      // which is the whole reason the weld had to stop detaching it.
      expect(ram.seal.isSlotWellFormed).toBe(true);
      expect(harness.span('C', 'C1')).toBeCloseTo(barrelWas, 6);
      expect(harness.span('E', 'D')).toBeCloseTo(rodWas, 6);

      // And it moves again as a whole, which is what this drawing allows: its
      // two ends are still in two bodies pinned at F, so it can go anywhere and
      // change no length, the same before the weld as after it.
      harness.grid.dragCylinder(ram, 10, 10);
      expect(harness.span('C', 'C1')).toBeCloseTo(barrelWas, 6);
      expect(harness.span('E', 'D')).toBeCloseTo(rodWas, 6);
    });

    it('takes a new barrel length, and the body changes shape to let it', () => {
      // It used to be refused in so many words (`cylinder.both-ends-fused`), on
      // the reading that the distance between two points of a rigid body is not a
      // number an edit gets to choose. **S21 reversed that on September 21,
      // 2026**: nothing else in the editor treats a welded body as rigid, and
      // dragging a corner of a welded triangle changes the triangle. The drawing
      // still never simulates -- which is readiness's job to say, not the
      // editor's to forbid.
      const harness = build();
      weldTheirPin(harness);
      const ram = harness.rams()[0];
      const wanted = harness.span('C', 'C1') * 1.3;

      expect(harness.grid.setBarrelLength(ram, wanted)).toBe(true);

      expect(harness.span('C', 'C1')).toBeCloseTo(wanted, 3);
      expect(harness.said()).toEqual([]);
      // And it is still one cylinder afterwards, with one body at both ends.
      const after = harness.rams();
      expect(after).toHaveLength(1);
      expect(after[0].barrelRoot.id).toBe(after[0].rodRoot.id);
    });

    it('still moves as one body, which is all a rigid part can do', () => {
      const harness = build();
      weldTheirPin(harness);
      const ram = harness.rams()[0];
      const was = harness.joint('F');
      const where = { x: was.x, y: was.y };

      harness.grid.dragCylinder(ram, 40, -25);

      expect(harness.joint('F').x).toBeCloseTo(where.x + 40, 4);
      expect(harness.joint('F').y).toBeCloseTo(where.y - 25, 4);
      expect(harness.rams()).toHaveLength(1);
    });
  });

  /**
   * The scope of the exception, stated on the predicate itself.
   *
   * One body holding both the slot and the thing riding in it is meaningless for
   * an ordinary slider and meaningful for a cylinder, and the difference is where
   * the slot is cut: a seal's is cut in the barrel leaf, which never holds it.
   * Read off the root, the two look identical, which is why this asks the leaf.
   */
  describe('a slot whose carrier holds the slider itself', () => {
    /** A slider riding a bar, with both welded into one compound. */
    function fused(sealed: boolean) {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 100, 0);
      const slider = new PrisJoint('S', 50, 0);
      slider.isSealed = sealed;
      slider.rotates = !sealed;
      const rider = new RevJoint('R', 50, 40);
      // The slot is cut in `AB`, which holds neither S nor R.
      const cut = new RealLink('AB', [a, b]);
      const riding = new RealLink('RS', [rider, slider]);
      const both = new RealLink('ABRS', [a, b, rider, slider], undefined, undefined, undefined, [
        cut,
        riding,
      ]);
      slider.slideOn(both, a, b);
      return slider;
    }

    it('is malformed for an ordinary slider, exactly as it always was', () => {
      // Its rider welded into its carrier really does leave nothing to slide.
      expect(fused(false).isSlotWellFormed).toBe(false);
    });

    it('is a cylinder with both ends welded into one body, and stands', () => {
      expect(fused(true).isSlotWellFormed).toBe(true);
    });

    it('is malformed either way when the bar the slot is cut in holds it', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 100, 0);
      const slider = new PrisJoint('S', 50, 0);
      slider.isSealed = true;
      const cut = new RealLink('ABS', [a, b, slider]);
      slider.slideOn(cut, a, b);
      expect(slider.isSlotWellFormed).toBe(false);
    });
  });
});

describe('cylinder-shared-bracket', () => {
  /**
   * Two cylinders whose barrels are welded into one bracket.
   *
   * The maintainer's drawing: an excavator elbow, where two rams hang off the
   * same pin `T` and both of their barrels are leaves of the one welded body
   * `TT1T2W`. Every length, angle and *Starts at* typed at either of them was
   * refused with "Moving this would stretch TU past what it can reach", while the
   * same edit on a single ram welded to a bracket went through.
   *
   * The plan lays the edited ram out from its own pose, which puts that ram's
   * buried end `T1` where the new length wants it. Placing the shared mount `T`
   * then wakes the *other* ram, which settles by carrying its barrel body
   * rigidly -- and that body is the same bracket, which holds `T1`. The carry
   * used to skip only the settling ram's own interior, so it wrote `T1` back
   * where it started, and the consistency check then found the edited ram was not
   * the length that had just been typed.
   *
   * The rule these hold the planner to: a body carried rigidly never writes a
   * joint that some cylinder places for itself.
   */

  interface Harness {
    mechanism: MechanismService;
    grid: GridUtilsService;
    notify: NotificationService;
    history: SaveHistoryService;
    rams: () => Cylinder[];
    at: (id: string) => { x: number; y: number };
    span: (from: string, to: string) => number;
  }

  function build(): Harness {
    TestBed.configureTestingModule({});
    const mechanism = TestBed.inject(MechanismService);
    const grid = TestBed.inject(GridUtilsService);
    const notify = TestBed.inject(NotificationService);
    const history = TestBed.inject(SaveHistoryService);
    TestBed.inject(UrlProcessorService).updateFromURL(TWO_RAMS_ONE_BRACKET, false, true);
    const at = (id: string) => {
      const joint = mechanism.joints.find((one) => one.id === id)!;
      return { x: joint.x, y: joint.y };
    };
    const span = (from: string, to: string) => {
      const a = at(from);
      const b = at(to);
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    return {
      mechanism,
      grid,
      notify,
      history,
      rams: () => cylindersIn(mechanism.joints),
      at,
      span,
    };
  }

  /** The ram whose barrel runs from the shared mount to `inner`. */
  function ramWithInner(harness: Harness, inner: string): Cylinder {
    return harness.rams().find((one) => one.inner.id === inner)!;
  }

  /**
   * Everything about the *other* ram -- the one whose barrel does not end at
   * `inner` -- and the bracket's third leaf, all of which must hold.
   */
  function untouchedShape(harness: Harness, inner: 'T1' | 'T2' = 'T1') {
    const [barrelEnd, head, rodEnd] = inner === 'T1' ? ['T2', 'Y', 'X'] : ['T1', 'V', 'U'];
    return {
      otherBarrel: harness.span('T', barrelEnd),
      otherRod: harness.span(head, rodEnd),
      otherSpan: harness.span('T', rodEnd),
      thirdLeaf: harness.span('T', 'W'),
    };
  }

  function expectUnchanged(
    was: ReturnType<typeof untouchedShape>,
    now: ReturnType<typeof untouchedShape>
  ): void {
    expect(now.otherBarrel).toBeCloseTo(was.otherBarrel, 6);
    expect(now.otherRod).toBeCloseTo(was.otherRod, 6);
    expect(now.otherSpan).toBeCloseTo(was.otherSpan, 6);
    expect(now.thirdLeaf).toBeCloseTo(was.thirdLeaf, 6);
  }

  describe('typing a new size at one of two rams in one bracket', () => {
    // Either ram: the second's barrel is the bracket's other leaf.
    for (const [inner, factor] of [
      ['T1', 1.2],
      ['T2', 0.8],
    ] as const) {
      it(`gives the barrel ending at ${inner} the length that was typed, and says nothing`, () => {
        const harness = build();
        // The premise, so this cannot go on asserting something about a drawing
        // it no longer describes: both barrels leaves of one body with one mount
        // between them, its third leaf the bar out to W.
        expect(harness.rams().map((one) => [one.mountA.id, one.barrelRoot.id])).toEqual([
          ['T', 'TT1T2W'],
          ['T', 'TT1T2W'],
        ]);
        const bracket = harness.mechanism.links.find((link) => link.id === 'TT1T2W') as RealLink;
        expect(bracket.subset.map((leaf) => leaf.id).sort()).toEqual(['TT1', 'TT2', 'TW']);

        const ram = ramWithInner(harness, inner);
        const was = untouchedShape(harness, inner);
        const wanted = harness.span('T', inner) * factor;

        expect(harness.grid.setBarrelLength(ram, wanted)).toBe(true);
        expect(harness.span('T', inner)).toBeCloseTo(wanted, 4);
        expectUnchanged(was, untouchedShape(harness, inner));
        // Nothing was refused.
        expect(harness.notify.live.map((one) => one.text)).toEqual([]);
      });
    }

    it('gives the rod the length that was typed', () => {
      const harness = build();
      const ram = ramWithInner(harness, 'T1');
      const was = untouchedShape(harness);
      const wanted = harness.span('V', 'U') * 1.15;

      expect(harness.grid.setRodLength(ram, wanted)).toBe(true);
      expect(harness.span('V', 'U')).toBeCloseTo(wanted, 4);
      expectUnchanged(was, untouchedShape(harness));
    });

    it('moves the head to a new Starts at', () => {
      const harness = build();
      const ram = ramWithInner(harness, 'T1');
      const was = untouchedShape(harness);
      const barrel = harness.span('T', 'T1');
      const rod = harness.span('V', 'U');
      const head = harness.at('V');

      expect(harness.grid.setCylinderStart(ram, 0.65)).toBe(true);
      // The head moved, and neither member changed length doing it.
      expect(Math.hypot(harness.at('V').x - head.x, harness.at('V').y - head.y)).toBeGreaterThan(
        1e-3
      );
      expect(harness.span('T', 'T1')).toBeCloseTo(barrel, 4);
      expect(harness.span('V', 'U')).toBeCloseTo(rod, 4);
      expectUnchanged(was, untouchedShape(harness));
    });

    it('turns the whole ram to a new Angle', () => {
      const harness = build();
      const ram = ramWithInner(harness, 'T1');
      const barrel = harness.span('T', 'T1');
      const rod = harness.span('V', 'U');
      const mount = harness.at('T');
      const wanted = Math.atan2(harness.at('U').y - mount.y, harness.at('U').x - mount.x) + 0.15;

      const otherBarrel = harness.span('T', 'T2');
      const otherRod = harness.span('Y', 'X');
      const otherEnd = harness.at('X');
      const bracketCorner = harness.at('W');

      expect(harness.grid.setCylinderAngle(ram, wanted)).toBe(true);

      const now = harness.at('U');
      expect(Math.atan2(now.y - harness.at('T').y, now.x - harness.at('T').x)).toBeCloseTo(
        wanted,
        4
      );
      expect(harness.span('T', 'T1')).toBeCloseTo(barrel, 4);
      expect(harness.span('V', 'U')).toBeCloseTo(rod, 4);
      // **The other cylinder does not move at all** (decision S21). A typed Angle
      // is not a body drag: it writes this cylinder's own joints and turns it
      // about the shared end joint `T`, which stays where it is -- so the bracket
      // has nothing to be carried by, and the second cylinder has no end joint
      // that moved to re-lay from. Until September 21, 2026 the bracket was
      // carried round rigidly and took the second cylinder with it.
      expect(harness.at('X').x).toBeCloseTo(otherEnd.x, 6);
      expect(harness.at('X').y).toBeCloseTo(otherEnd.y, 6);
      expect(harness.at('W').x).toBeCloseTo(bracketCorner.x, 6);
      expect(harness.at('W').y).toBeCloseTo(bracketCorner.y, 6);
      expect(harness.span('T', 'T2')).toBeCloseTo(otherBarrel, 4);
      expect(harness.span('Y', 'X')).toBeCloseTo(otherRod, 4);
    });

    it('is one undo entry, and undo puts the whole drawing back', () => {
      const harness = build();
      harness.mechanism.updateMechanism(true);
      const ram = ramWithInner(harness, 'T1');
      const was = new Map(harness.mechanism.joints.map((one) => [one.id, harness.at(one.id)]));

      expect(harness.grid.setBarrelLength(ram, harness.span('T', 'T1') * 1.2)).toBe(true);
      harness.mechanism.updateMechanism(true);
      harness.history.undo();

      for (const [id, point] of was) {
        // What "did not move" means across a URL round trip: the codec rounds to
        // a thousandth of a user unit, and undo replays a URL.
        expect(Math.hypot(harness.at(id).x - point.x, harness.at(id).y - point.y), id).toBeLessThan(
          0.5
        );
      }
    });
  });
});
