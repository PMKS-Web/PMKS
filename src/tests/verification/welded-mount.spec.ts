import '../../app/model/joint';
import { buildCompoundPath } from '../../app/model/compound-link-path';
import { Coord } from '../../app/model/coord';
import { Cylinder, cylindersIn } from '../../app/model/cylinder';
import { memberSilhouette } from '../../app/model/cylinder-fusion';
import { cylinderPaintOrder } from '../../app/model/cylinder-paint-order';
import { barrelFillOf, cylinderSkinFrame, rodFillOf } from '../../app/model/cylinder-skin';
import { PrisJoint, RealJoint, RevJoint } from '../../app/model/joint';
import { CYLINDER, barHalfWidth } from '../../app/model/joint-marks';
import { RealLink } from '../../app/model/link';
import { materialOf } from '../../app/model/link-body';
import { assignBodies } from '../../app/model/mechanism/bodies';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { uniformBodyOf } from '../../app/model/uniform-body';
import { ActiveObjService } from '../../app/services/active-obj.service';
import { MechanismService } from '../../app/services/mechanism.service';
import { SettingsService } from '../../app/services/settings.service';
import { SliderMarkService } from '../../app/services/slider-mark.service';
import { MechanismBuilder } from '../../app/services/transcoding/mechanism-builder';
import { StringTranscoder } from '../../app/services/transcoding/string-transcoder';
import { createMechanismHarness } from '../../test-utils/mechanism-harness';
import { encodeUrlOf } from '../../test-utils/url-encoding';
import { weldedBoomFixture } from '../../test-utils/verification/coupled-mount-fixtures';
import { MechanismFixture, buildMechanismAtScale } from '../../test-utils/verification/fixture';

describe('welded-mount-drawing', () => {
  const S = MODEL_SCALE;

  let previousObjectScale: number;
  beforeEach(() => {
    previousObjectScale = SettingsService.objectScale;
    SettingsService._objectScale.next(1 * S);
  });
  afterEach(() => {
    SettingsService._objectScale.next(previousObjectScale);
  });

  // Weld a bar to a cylinder's mount and the two are rigid, which is the same
  // thing a weld between two ordinary links means -- so it has to draw the same
  // way: one
  // fill, one continuous outline, a fillet in the elbow (decision S16).
  //
  // It did not. The compound left the member out of its union altogether, so the
  // bracket was its own shape with its own edge and the skin was painted over it
  // with a seam and no fillet; at a barrel mount the bracket's round end showed
  // as a circle sitting inside the barrel. The member is in the union now, as the
  // silhouette the skin draws rather than as the thin bar its two joints
  // describe, and `buildCompoundPath` does the rest.
  //
  // The leaf still cannot work any of this out for itself: after the weld its
  // joints list only the compound root, and the sealed PrisJoint that knows the
  // pairing is reachable from the rod's pin, which a barrel-welded compound does
  // not hold. Both answers are told to it where the structures are resolved.

  /** A cylinder with a bar welded to one of its two mounts. */
  function weldedAt(end: 'barrel' | 'rod') {
    const harness = createMechanismHarness();
    const service = harness.service;

    service.createCylinderFrom(new Coord(-1 * S, 0), new Coord(5 * S, 0));
    const ram = cylindersIn(service.joints)[0];
    const mount = (end === 'barrel' ? ram.mountA : ram.mountB) as RealJoint;

    const tip = new RevJoint('W', mount.x + (end === 'barrel' ? -2 : 2) * S, mount.y + 3 * S);
    service.joints.push(tip);
    service.links.push(new RealLink(mount.id + tip.id, [mount, tip]));
    service.finishStructuralEdit(true);
    harness.active.updateSelectedObj(mount);
    service.weldJoint();
    service.finishStructuralEdit(true);

    const compound = service.links.find(
      (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
    )!;
    const bracket = compound.subset.find(
      (leaf): leaf is RealLink =>
        leaf instanceof RealLink && leaf.joints.some((j) => j.id === tip.id)
    )!;
    return { ...harness, ram: cylindersIn(service.joints)[0], compound, bracket, mount, tip };
  }

  /** What the compound would draw if the bracket were all it held. */
  function bracketAlone(bracket: RealLink): string {
    bracket.reComputeDPath();
    return buildCompoundPath([bracket.d], barHalfWidth(SettingsService.objectScale)).path;
  }

  /** How many closed loops a built outline is made of. One ring is one body. */
  function rings(path: string): number {
    return (path.match(/Z/g) ?? []).length;
  }

  /** How many corners of it were filleted -- a fillet is the one curve this emits. */
  function fillets(path: string): number {
    return (path.match(/Q/g) ?? []).length;
  }

  /** Two ordinary bars welded at their shared joint, for the drawing to be held against. */
  function ordinaryWeldedPair() {
    const harness = createMechanismHarness();
    const service = harness.service;
    const first = service.addBar(new Coord(0, 0), new Coord(3 * S, 2 * S))!;
    const elbow = first.joints[1] as RealJoint;
    service.addBarFrom(elbow, new Coord(6 * S, -1 * S));
    service.finishStructuralEdit(true);
    harness.active.updateSelectedObj(elbow);
    service.weldJoint();
    service.finishStructuralEdit(true);
    return service.links.find(
      (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
    )!;
  }

  describe('a compound holding one of a cylinder’s bars', () => {
    (['barrel', 'rod'] as const).forEach((end) => {
      it(`draws the ${end} and the bracket as one body`, () => {
        const { compound, bracket, ram } = weldedAt(end);
        const member = (end === 'barrel' ? ram.barrel : ram.rod) as RealLink;

        // Both bars are in the body -- the weld is real, and mass and mobility
        // depend on it -- and the member's own silhouette is what the body's
        // outline was built from.
        expect(compound.subset.map((leaf) => leaf.id)).toContain(member.id);
        expect(compound.subset.length).toBe(2);
        expect(member.skinSilhouette).toBeTruthy();
        expect(compound.d).not.toBe(bracketAlone(bracket));

        // One ring, not two, and the union really did take the silhouette: the
        // fused outline is the same shape the bracket and that silhouette make
        // together, to the character.
        expect(rings(compound.d)).toBe(1);
        expect(compound.d).toBe(
          buildCompoundPath(
            [bracket.d, member.skinSilhouette!],
            barHalfWidth(SettingsService.objectScale)
          ).path
        );
      });

      it(`fillets the ${end}'s elbow the way an ordinary weld is filleted`, () => {
        const { compound } = weldedAt(end);
        // Held against a pair of ordinary bars welded at their shared joint,
        // because "filleted" is a property of that drawing and not a number worth
        // pinning on its own. An elbow of two bars softens the one sharp notch
        // its union has; a bracket leaving a member that is wider than it has two.
        const ordinary = fillets(ordinaryWeldedPair().d);
        expect(ordinary).toBeGreaterThanOrEqual(1);
        expect(fillets(compound.d)).toBeGreaterThanOrEqual(ordinary);
      });

      it(`keeps the ${end}'s own cut square through the union`, () => {
        // The union fillets every corner it finds and cannot tell the elbow,
        // where two parts meet, from the barrel's mouth or the rod's back, where
        // nothing does. Filleted, the mouth stops being a cut plane and the rod
        // lifts off the black head block it is flush with, letting the black
        // through at both corners. `CYLINDER.cutEase` is what stops it.
        const { compound, bracket, ram } = weldedAt(end);
        const r = 0.15 * SettingsService.objectScale;
        const fillet = barHalfWidth(SettingsService.objectScale);
        const squared = buildCompoundPath(
          [bracket.d, memberSilhouette(ram, end, r, 0)],
          fillet
        ).path;

        cutCorners(ram, end, r).forEach((corner) => {
          expect(nearestEdgePointTo(compound.d, corner)).toBeLessThan(CYLINDER.cutEase * r * 1.5);
          // And without the ease the outline turns a whole fillet short of that
          // same corner, which is the failure this is standing in front of.
          expect(nearestEdgePointTo(squared, corner)).toBeGreaterThan(fillet / 2);
        });
      });
    });

    it('says which bars a skin draws, and stops saying it when the part goes', () => {
      const { service, compound, bracket, ram } = weldedAt('barrel');

      expect((ram.barrel as RealLink).drawnByACylinderSkin).toBe(true);
      expect((ram.rod as RealLink).drawnByACylinderSkin).toBe(true);
      expect((ram.barrel as RealLink).skinSilhouette).toBeTruthy();
      expect(bracket.drawnByACylinderSkin).toBe(false);
      expect(bracket.skinSilhouette).toBeUndefined();
      expect(compound.drawnByACylinderSkin).toBe(false);

      const wasTheBarrel = ram.barrel as RealLink;
      service.deleteCylinder(ram);
      service.sealedStructures();
      expect(cylindersIn(service.joints).length).toBe(0);
      expect(wasTheBarrel.drawnByACylinderSkin).toBe(false);
      expect(wasTheBarrel.skinSilhouette).toBeUndefined();
    });

    it('paints the fused body in one color, and gives the fills back on unweld', () => {
      const { service, active, compound, ram, mount } = weldedAt('barrel');
      const barrelOwn = (ram.barrel as RealLink).fill;
      compound.fill = '#1f8a80';

      // One body, one color: the member is drawn in its root's fill, exactly as
      // an ordinary bar welded into a body is.
      expect(barrelFillOf(ram)).toBe('#1f8a80');
      // And a rod that has chosen nothing follows its barrel, which is now the
      // body -- so the whole part reads as one drawing rather than two.
      expect(ram.rod.ownColor).toBe(false);
      expect(rodFillOf(ram)).toBe('#1f8a80');

      active.updateSelectedObj(service.joints.find((joint) => joint.id === mount.id)!);
      service.unweldSelectedJoint();
      service.finishStructuralEdit(true);
      const freed = cylindersIn(service.joints)[0];
      // Its own body again, drawn from its own two joints and in its own color.
      expect(freed.barrelRoot.id).toBe(freed.barrel.id);
      expect(barrelFillOf(freed)).toBe(barrelOwn);
      expect((freed.barrel as RealLink).skinSilhouette).toBeTruthy();
    });

    it('leaves the compound’s mass, inertia and center of mass alone', () => {
      const { service, compound, ram } = weldedAt('rod');
      const leaves = compound.subset.filter((leaf): leaf is RealLink => leaf instanceof RealLink);
      service.assignBodyMass(compound, 3);
      service.finishStructuralEdit(true);

      // Straight off the joints: each leaf's centroid, weighted by its share of
      // the one mass, which is its length (#279). Nothing here can see a
      // silhouette: the rod's is wider than the bar its two joints describe and
      // reaches back behind the seal, so a center of mass that had drifted toward
      // the picture would miss this by a visible margin.
      const totalMaterial = leaves.reduce((sum, leaf) => sum + materialOf(leaf), 0);
      const expected = leaves.reduce(
        (sum, leaf) => {
          const centroid = uniformBodyOf(leaf.joints).centroid;
          const share = materialOf(leaf) / totalMaterial;
          return { x: sum.x + share * centroid.x, y: sum.y + share * centroid.y };
        },
        { x: 0, y: 0 }
      );
      expect(compound.CoM.x).toBeCloseTo(expected.x, 6);
      expect(compound.CoM.y).toBeCloseTo(expected.y, 6);

      // And the painted outline really is a separate thing: take the silhouettes
      // away, rebuild the picture, and the numbers do not move.
      const before = {
        mass: compound.mass,
        com: compound.CoM,
        moi: compound.massMoI,
        d: compound.d,
      };
      (ram.rod as RealLink).skinSilhouette = undefined;
      compound.reComputeDPath();
      expect(compound.d).not.toBe(before.d);
      expect(compound.mass).toBe(before.mass);
      expect(compound.CoM.x).toBeCloseTo(before.com.x, 9);
      expect(compound.CoM.y).toBeCloseTo(before.com.y, 9);
      expect(compound.massMoI).toBeCloseTo(before.moi, 9);
    });

    it('gives the export the body without the member fused into it', () => {
      // A parts drawing, not a picture: the cylinder is already exported as its
      // own barrel and rod on their own layer, so a bracket face carrying the
      // barrel as well would lay a second, differently shaped barrel over it.
      const { compound, bracket } = weldedAt('barrel');
      const loops = compound.outlineLoops();
      expect(loops.length).toBe(1);
      const unfused = buildCompoundPath([bracket.d], barHalfWidth(SettingsService.objectScale));
      expect(loops[0].length).toBe(unfused.rings[0].length - 1);
    });

    it('leaves the bore out of the channels cut into it', () => {
      // The bore is the skin's own business. While the barrel was the carrier
      // this never showed: the barrel is skinned, so the link layer dropped its
      // outline and the channel with it. Welded, the carrier becomes the
      // compound -- and the bore came out as a filled capsule the length of the
      // barrel, in the bracket's color. Still true now the compound is what
      // paints the barrel: the guard is what keeps the bore out, not the layer.
      const { service, ram } = weldedAt('barrel');
      const sealed = service.joints.find(
        (joint): joint is PrisJoint => joint instanceof PrisJoint && joint.isSealed
      )!;

      expect(sealed.carrier?.id).toBe(ram.barrelRoot?.id ?? sealed.carrier?.id);
      const channels = new SliderMarkService().channels(
        service.joints,
        0.15 * SettingsService.objectScale
      );
      expect(channels.length).toBe(0);
    });

    it('still cuts a channel for an ordinary block riding that same compound', () => {
      const { service, compound, mount, tip } = weldedAt('rod');
      // A block riding the bracket, on the line between the bracket's own two
      // joints: an external slot in the very root that also holds the rod.
      // It has to be drawn.
      //
      // The block is a joint of its own rather than the bracket's far end. It
      // could be that end while a slider was a pin with a prismatic twin beside
      // it, because the twin rode the slot and the pin went on being a slot
      // joint; a slider is that joint now (Stage 1 of
      // `docs/joint-type-and-cylinder-plan.md`), and a slot cannot be drawn
      // through the joint that rides it.
      const rider = new RevJoint('Z', (mount.x + tip.x) / 2, (mount.y + tip.y) / 2);
      service.joints.push(rider);
      service.cutSlotOn(rider, { carrier: compound, a: mount, b: tip, x: rider.x, y: rider.y });
      service.finishStructuralEdit(true);

      const channels = new SliderMarkService().channels(
        service.joints,
        0.15 * SettingsService.objectScale
      );
      expect(channels.map((channel) => channel.carrierId)).toEqual([compound.id]);
    });
  });

  describe('where the skin paints a welded body', () => {
    const markFor = (cylinder: Cylinder) => ({ id: cylinder.seal.id, cylinder });
    const keysOf = (cylinders: Cylinder[]) =>
      cylinderPaintOrder(cylinders.map(markFor)).map((step) => step.key);

    it('paints a barrel’s body under the head and a rod’s body over it', () => {
      const barrelEnd = weldedAt('barrel');
      expect(keysOf([barrelEnd.ram])).toEqual([
        `body:${barrelEnd.ram.barrelRoot.id}`,
        `cylinder:${barrelEnd.ram.seal.id}`,
      ]);

      const rodEnd = weldedAt('rod');
      expect(keysOf([rodEnd.ram])).toEqual([
        `cylinder:${rodEnd.ram.seal.id}`,
        `body:${rodEnd.ram.rodRoot.id}`,
      ]);
    });

    it('paints a bracket two cylinders are welded to exactly once, between the two heads', () => {
      // A boom and a stick: one part's rod mount is the next one's barrel mount,
      // and a bracket welded there belongs to both. Painted once per cylinder it
      // would be drawn twice at its own alpha, over itself; it belongs after the
      // boom's head, whose rod it holds, and before the stick's, whose barrel it
      // holds -- and both cues survive only in that one place.
      const harness = createMechanismHarness();
      const service = harness.service;
      service.createCylinderFrom(new Coord(-5 * S, -1 * S), new Coord(0, 0));
      const boom = cylindersIn(service.joints)[0];
      service.createCylinderFrom(
        new Coord(0, 0),
        new Coord(4 * S, 3 * S),
        undefined,
        boom.mountB as RealJoint
      );
      service.addBarFrom(boom.mountB as RealJoint, new Coord(-1 * S, 3 * S));
      service.finishStructuralEdit(true);
      harness.active.updateSelectedObj(boom.mountB);
      service.weldJoint();
      service.finishStructuralEdit(true);

      const rams = service.sealedStructures();
      expect(rams.length).toBe(2);
      const shared = rams.filter((ram) => ram.rodRoot.id !== ram.rod.id);
      expect(shared.length).toBe(1);

      const steps = cylinderPaintOrder(rams.map(markFor));
      const bodies = steps.filter((step) => step.fused);
      expect(bodies.length).toBe(1);
      expect(bodies[0].key).toBe(`body:${shared[0].rodRoot.id}`);
      // Between the two heads: after the one whose rod it holds, before the one
      // whose barrel it holds.
      const other = rams.find((ram) => ram.seal.id !== shared[0].seal.id)!;
      expect(steps.map((step) => step.key)).toEqual([
        `cylinder:${shared[0].seal.id}`,
        `body:${shared[0].rodRoot.id}`,
        `cylinder:${other.seal.id}`,
      ]);
      // And both members it holds are listed, so each still has a region of its
      // own to be picked by.
      expect(bodies[0].fused!.members.map((member) => member.role).sort()).toEqual([
        'barrel',
        'rod',
      ]);
    });

    it('paints nothing but the cylinder itself for a part nobody has welded', () => {
      const harness = createMechanismHarness();
      harness.service.createCylinderFrom(new Coord(0, 0), new Coord(6 * S, 0));
      harness.service.finishStructuralEdit(true);
      const loose = harness.service.sealedStructures()[0];
      expect(keysOf([loose])).toEqual([`cylinder:${loose.seal.id}`]);
    });
  });

  /** The two corners of a member's square cut, in the drawing's own coordinates. */
  function cutCorners(
    ram: Cylinder,
    role: 'barrel' | 'rod',
    r: number
  ): { x: number; y: number }[] {
    const frame = cylinderSkinFrame(ram, r);
    const along = role === 'barrel' ? frame.mouth : -frame.headHalf * Math.sign(frame.reach || 1);
    const across = (role === 'barrel' ? CYLINDER.barrelHalf : CYLINDER.rodHalf) * r;
    const cos = Math.cos(frame.angleRad);
    const sin = Math.sin(frame.angleRad);
    return [across, -across].map((side) => ({
      x: frame.x + along * cos - side * sin,
      y: frame.y + along * sin + side * cos,
    }));
  }

  /**
   * How far the nearest point *on* a built outline falls from a given point.
   *
   * A filleted corner is written `Q <corner> <after>`, so the corner itself is
   * still in the path as the control point -- counting every number would say a
   * rounded corner is exactly where the square one was. Only the on-curve points
   * are read: the `L` and `M` targets, and a `Q`'s second pair.
   */
  function nearestEdgePointTo(path: string, point: { x: number; y: number }): number {
    const tokens = path.match(/[MLQZ]|-?\d+(\.\d+)?(e[-+]?\d+)?/gi) ?? [];
    let nearest = Infinity;
    const number = (at: number) => Number(tokens[at]);
    for (let index = 0; index < tokens.length; index++) {
      const command = tokens[index].toUpperCase();
      if (command !== 'M' && command !== 'L' && command !== 'Q') continue;
      const at = index + (command === 'Q' ? 3 : 1);
      nearest = Math.min(nearest, Math.hypot(number(at) - point.x, number(at + 1) - point.y));
      index = at + 1;
    }
    return nearest;
  }
});

describe('welded-mount-forces', () => {
  /**
   * Statics of a ram bolted to a bracket, which is not a two-force member.
   *
   * The rule everyone knows -- replace a cylinder with a force along the line
   * between its mounts -- is a statement about a pin-ended body carrying no load
   * of its own, and `cylinder-forces.spec.ts` checks that the solver reproduces
   * it for the ordinary boom. Welding the rod into a bracket does not by itself
   * break it: the assembly still touches the world at two pins. Hanging a load
   * on the bracket does, and it is the case the existing equations were never
   * asked about.
   *
   * Nothing here is a new force law. The plan's audit found the existing
   * equilibrium model already covers these joint types -- block force rows, a
   * guide couple per Slide, compound ownership resolved recursively -- so what
   * is asserted is that they come out right, not that anything was added.
   */

  const S = MODEL_SCALE;
  /** Where the witness stands, from `weldedBoomFixture`. */
  const WITNESS = { x: -2 * S, y: 5 * S };

  function build(load?: MechanismFixture['load']): Mechanism {
    const fixture = weldedBoomFixture(S);
    if (load) fixture.load = load;
    return buildMechanismAtScale(fixture, 1 * S).mechanism;
  }

  /** The load a bracket carries, across the ram rather than along it. */
  const TRANSVERSE = {
    onLink: 'PCW',
    at: [WITNESS.x, WITNESS.y] as [number, number],
    vector: [220, 0] as [number, number],
  };

  describe('a ram whose rod is welded into a bracket', () => {
    it('solves every frame, loaded and unloaded', () => {
      for (const load of [undefined, TRANSVERSE]) {
        const series = build(load).getForceAnalysis('static');
        expect(series.diagnostic).toBeUndefined();
        expect(series.successfulFrames).toBe(series.frames.length);
        expect(series.frames.length).toBeGreaterThan(100);
      }
    });

    it('is still a two-force member while nothing is hung on the bracket', () => {
      // Welding changes what the body *can* transmit, not what it does: with no
      // load on it the assembly still meets the world at two pins only, and
      // equilibrium puts both reactions on the line between them.
      const mechanism = build({ onLink: 'OC', at: [0, 4 * S], vector: [0, -300] });
      const series = mechanism.getForceAnalysis('static');

      series.frames.forEach((frame, t) => {
        const at = (id: string) => mechanism.joints[t].find((joint) => joint.id === id)!;
        const g = at('G');
        const c = at('C');
        const span = Math.hypot(c.x - g.x, c.y - g.y);
        const along = [(c.x - g.x) / span, (c.y - g.y) / span];
        const onBarrel = frame.jointReactionsByLink.get('G')!.get('GN')!;
        const onCompound = frame.jointReactionsByLink.get('C')!.get('PCW')!;

        expect(onBarrel[0] + onCompound[0]).toBeCloseTo(0, 6);
        expect(onBarrel[1] + onCompound[1]).toBeCloseTo(0, 6);
        const magnitude = Math.hypot(onBarrel[0], onBarrel[1]);
        expect(magnitude).toBeGreaterThan(0);
        expect(Math.abs(onBarrel[0] * along[1] - onBarrel[1] * along[0]) / magnitude).toBeLessThan(
          1e-8
        );
      });
    });

    it('stops being one the moment the bracket carries a load', () => {
      const mechanism = build(TRANSVERSE);
      const series = mechanism.getForceAnalysis('static');
      let worstOffAxis = 0;

      series.frames.forEach((frame, t) => {
        const at = (id: string) => mechanism.joints[t].find((joint) => joint.id === id)!;
        const g = at('G');
        const c = at('C');
        const span = Math.hypot(c.x - g.x, c.y - g.y);
        const along = [(c.x - g.x) / span, (c.y - g.y) / span];
        const onBarrel = frame.jointReactionsByLink.get('G')!.get('GN')!;
        const magnitude = Math.hypot(onBarrel[0], onBarrel[1]);
        worstOffAxis = Math.max(
          worstOffAxis,
          Math.abs(onBarrel[0] * along[1] - onBarrel[1] * along[0]) / Math.max(magnitude, 1e-9)
        );
      });

      // Not a rounding wobble off the mount line: a real transverse component,
      // which is the moment the bracket is feeding into the part.
      expect(worstOffAxis).toBeGreaterThan(0.05);
    });

    it('balances, load and all, force and moment', () => {
      // The whole of the check that matters: take the body the ram and its
      // bracket make, add up everything the outside world does to it, and it
      // must come to nothing -- in force and about a point.
      const mechanism = build(TRANSVERSE);
      const series = mechanism.getForceAnalysis('static');

      series.frames.forEach((frame, t) => {
        const at = (id: string) => mechanism.joints[t].find((joint) => joint.id === id)!;
        const g = at('G');
        const c = at('C');
        const onBarrel = frame.jointReactionsByLink.get('G')!.get('GN')!;
        const onCompound = frame.jointReactionsByLink.get('C')!.get('PCW')!;
        // The load as components: `startCoord` is where it acts and the span to
        // `endCoord` is the unit direction it was built along, scaled by `mag`.
        const force = mechanism.forces[t][0];
        const reach = Math.hypot(
          force.endCoord.x - force.startCoord.x,
          force.endCoord.y - force.startCoord.y
        );
        const applied = [
          (force.mag * (force.endCoord.x - force.startCoord.x)) / reach,
          (force.mag * (force.endCoord.y - force.startCoord.y)) / reach,
        ];

        expect(onBarrel[0] + onCompound[0] + applied[0], `x at ${t}`).toBeCloseTo(0, 5);
        expect(onBarrel[1] + onCompound[1] + applied[1], `y at ${t}`).toBeCloseTo(0, 5);

        // Moments about the barrel's own mount, so its reaction drops out.
        const moment =
          (c.x - g.x) * onCompound[1] -
          (c.y - g.y) * onCompound[0] +
          (force.startCoord.x - g.x) * applied[1] -
          (force.startCoord.y - g.y) * applied[0];
        const scale = Math.max(
          Math.hypot(onCompound[0], onCompound[1]) * Math.hypot(c.x - g.x, c.y - g.y),
          1
        );
        expect(Math.abs(moment) / scale, `moment at ${t}`).toBeLessThan(1e-5);
      });
    });

    it('obeys the third law where the bracket meets the boom', () => {
      const frame = build(TRANSVERSE).getForceAnalysis('static').frames[30];
      const atMount = frame.jointReactionsByLink.get('C')!;
      const onCompound = atMount.get('PCW')!;
      const onBoom = atMount.get('OC')!;
      expect(onCompound[0] + onBoom[0]).toBeCloseTo(0, 8);
      expect(onCompound[1] + onBoom[1]).toBeCloseTo(0, 8);
    });

    it('asks the ram for more effort when the bracket is loaded across it', () => {
      // The number a reader is actually after: what the actuator has to push.
      // A load the old two-force reading cannot see is one the effort must.
      const unloaded = build().getForceAnalysis('static').frames[30].inputEffort!;
      const loaded = build(TRANSVERSE).getForceAnalysis('static').frames[30].inputEffort!;

      expect(unloaded).toBeDefined();
      expect(loaded).toBeDefined();
      expect(Math.abs(loaded.valueSI - unloaded.valueSI)).toBeGreaterThan(1);
    });

    it('solves as a dynamic problem too, with the bodies carrying their mass', () => {
      const series = build(TRANSVERSE).getForceAnalysis('dynamic');
      expect(series.diagnostic).toBeUndefined();
      expect(series.successfulFrames).toBe(series.frames.length);
      // Inertia is a real term here, not a rounding of the static answer: the
      // ram accelerates the bracket, and the two analyses disagree because of it.
      const statics = build(TRANSVERSE).getForceAnalysis('static');
      const at = 30;
      const dynamic = series.frames[at].jointReactionsByLink.get('G')!.get('GN')!;
      const still = statics.frames[at].jointReactionsByLink.get('G')!.get('GN')!;
      expect(Math.hypot(dynamic[0] - still[0], dynamic[1] - still[1])).toBeGreaterThan(1e-6);
    });
  });
});

describe('welded-mount-identity', () => {
  const S = MODEL_SCALE;

  let previousObjectScale: number;
  beforeEach(() => {
    previousObjectScale = SettingsService.objectScale;
    SettingsService._objectScale.next(1 * S);
  });
  afterEach(() => {
    SettingsService._objectScale.next(previousObjectScale);
  });

  // Two questions a body can be asked about a ram, and they have different
  // answers for exactly one kind of body: a bracket welded to a mount.
  //
  //   "Is anything under here part of a ram?"  -- what a delete, a drag or a
  //   copy has to know, because missing one tears the ram it was carrying.
  //
  //   "Is this body the ram?"                  -- what everything that *names* a
  //   body has to know.
  //
  // Until a mount could be welded, no compound ever held a cylinder leaf, so the
  // two could not be told apart and one method answered both. Now one does, and
  // the naming surfaces were all answering with the ram: the bracket opened the
  // cylinder's panel, wore "Cylinder AB · Barrel and rod" as its menu title, and
  // offered a Delete Cylinder that took the ram and left the bracket standing --
  // while Delete on that same selection took the whole body.

  function boomWithABracket() {
    const harness = createMechanismHarness();
    const service = harness.service;

    service.createCylinderFrom(new Coord(-4 * S, 0), new Coord(2 * S, 0));
    const ram = cylindersIn(service.joints)[0];
    const mount = ram.mountB as RealJoint;

    const tip = new RevJoint('W', mount.x + 2 * S, mount.y + 3 * S);
    service.joints.push(tip);
    service.links.push(new RealLink(mount.id + tip.id, [mount, tip]));
    service.finishStructuralEdit(true);
    harness.active.updateSelectedObj(mount);
    service.weldJoint();
    service.finishStructuralEdit(true);

    const compound = service.links.find(
      (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
    )!;
    return { ...harness, ram: cylindersIn(service.joints)[0], compound, tip };
  }

  describe('a bracket welded to a cylinder mount', () => {
    it('is carrying a ram and is not one', () => {
      const { service, compound, ram } = boomWithABracket();

      // Compared by the bar they name: resolving the structures builds a fresh
      // Cylinder each time, so two answers about one ram are equal and not the
      // same object.
      expect(service.cylinderAt(compound)?.barrel.id).toBe(ram.barrel.id);
      expect(service.cylinderOfBar(compound)).toBeUndefined();

      // The ram's own bars answer both the same way, which is why nothing else
      // ever had to tell the questions apart.
      [ram.barrel, ram.rod].forEach((bar) => {
        expect(service.cylinderAt(bar)?.barrel.id).toBe(ram.barrel.id);
        expect(service.cylinderOfBar(bar)?.barrel.id).toBe(ram.barrel.id);
      });
    });

    it('is named after itself, and the ram after the ram', () => {
      const { service, compound, ram } = boomWithABracket();

      // Three bodies, three names, and the ram's bars named after their visible
      // joints (decision S10) -- never as "Link AA1", which names a joint a
      // reader cannot even click.
      const labels = [compound, ram.barrel, ram.rod].map((body) => service.bodyLabel(body));
      expect(new Set(labels).size).toBe(3);
      labels.forEach((label) => expect(label).not.toContain(ram.inner.id));
    });

    it('does not light up when the ram beside it is chosen, or the other way round', () => {
      const { service, active, compound, ram } = boomWithABracket();

      active.updateSelectedObj(ram.barrel as RealLink);
      expect(service.isSelectedBody(ram.rod)).toBe(true);
      expect(service.isSelectedBody(compound)).toBe(false);

      active.updateSelectedObj(compound);
      expect(service.isSelectedBody(compound)).toBe(true);
      expect(service.isSelectedBody(ram.barrel)).toBe(false);
    });

    it('takes the ram with it when the body is deleted', () => {
      const { service, active, compound } = boomWithABracket();
      active.updateSelectedObj(compound);
      service.deleteLink();
      service.finishStructuralEdit(true);

      // Deleting the body takes the ram: a ram with no rod is not a ram, and
      // leaving one behind is what the carrying question is there to prevent.
      expect(cylindersIn(service.joints).length).toBe(0);
      expect(service.links.length).toBe(0);
    });

    it('leaves the ram alone when the ram is what was deleted', () => {
      const { service, ram, compound, tip } = boomWithABracket();
      service.deleteCylinder(ram);
      service.finishStructuralEdit(true);

      // The bracket survives on its own, and it is a plain bar again rather than
      // a compound with a missing leaf.
      expect(cylindersIn(service.joints).length).toBe(0);
      expect(service.links.length).toBe(1);
      expect(service.links[0].joints.some((joint) => joint.id === tip.id)).toBe(true);
      expect((service.links[0] as RealLink).subset.length).toBe(0);
      expect(service.links[0].id).not.toBe(compound.id);
    });
  });
});

describe('welded-mount-release', () => {
  const S = MODEL_SCALE;

  let previousObjectScale: number;
  beforeEach(() => {
    previousObjectScale = SettingsService.objectScale;
    SettingsService._objectScale.next(1 * S);
  });
  afterEach(() => {
    SettingsService._objectScale.next(previousObjectScale);
  });

  /**
   * The welded-mount mechanism a reader can actually draw, end to end.
   *
   * `coupled-mount-fixtures.ts` holds five that are *constraint sets*: they are
   * handed to the solver directly, and one of them -- `weldedBoomFixture` --
   * describes a graph the editor would repair into something else, because three
   * bodies meet at its welded joint and only two are in the compound. That is a
   * fine way to check algebra and a bad way to claim the feature works.
   *
   * This one is built the way the app builds it: draw a ram, hang a bar on a
   * mount, weld it, pin a boom to the bar's far end. Every step goes through the
   * service, so the reconcilers run, and what comes out is what a reader would
   * have. Then it is written to a URL and read back -- which is also what undo
   * and redo do, the history being a stack of them -- and has to be the same
   * mechanism on the other side.
   *
   * The boom hangs on the bracket's *far* joint rather than on the welded mount,
   * and that is not incidental: a weld says every body meeting there is rigid,
   * so a boom pinned to the mount is not pinned, it is welded, and the freedom
   * being drawn is gone.
   */
  function drawIt() {
    const harness = createMechanismHarness();
    const service = harness.service;

    service.createCylinderFrom(new Coord(-4 * S, 0), new Coord(2 * S, 0));
    const ram = cylindersIn(service.joints)[0];
    const mount = ram.mountB as RealJoint;
    (ram.mountA as RealJoint).ground = true;

    // A bracket on the rod mount, then the weld that fuses it to the rod.
    const elbow = new RevJoint('W', mount.x + 2 * S, mount.y + 3 * S);
    service.joints.push(elbow);
    service.links.push(new RealLink(mount.id + elbow.id, [mount, elbow]));
    service.finishStructuralEdit(true);
    harness.active.updateSelectedObj(mount);
    service.weldJoint();

    // The boom, pinned to the bracket's far end and to ground.
    const anchor = new RevJoint('Z', elbow.x + 3 * S, elbow.y + S);
    anchor.ground = true;
    service.joints.push(anchor);
    service.links.push(new RealLink(elbow.id + anchor.id, [elbow, anchor]));
    service.finishStructuralEdit(true);

    harness.active.updateSelectedObj(cylindersIn(service.joints)[0].seal);
    service.adjustInput();
    service.updateMechanism(true);
    return { ...harness, mountId: mount.id, elbowId: elbow.id, anchorId: anchor.id };
  }

  /** What has to be the same on both sides of a save. */
  function shapeOf(service: MechanismService) {
    const compound = service.links.find(
      (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
    );
    const rams = cylindersIn(service.joints);
    const bodies = assignBodies(service.joints, service.links);
    return {
      joints: service.joints.map((joint) => joint.id).sort(),
      links: service.links.map((link) => link.id).sort(),
      compound: compound ? compound.subset.map((leaf) => leaf.id).sort() : undefined,
      welded: service.joints
        .filter((joint) => joint instanceof RealJoint && joint.isWelded)
        .map((joint) => joint.id)
        .sort(),
      rams: rams.length,
      sealed: rams.every((ram) => ram.seal.isSealed && ram.seal.isFloating),
      movingBodies: bodies.movingBodies.size,
    };
  }

  function reopen(source: MechanismService): MechanismService {
    const decoder = new StringTranscoder();
    decoder.decodeURL(encodeUrlOf(source, new SettingsService()));
    const target = {
      joints: [],
      links: [],
      forces: [],
      mechanismTimeStep: 0,
    } as unknown as MechanismService;
    new MechanismBuilder(target, decoder, new SettingsService(), new ActiveObjService()).build(
      false
    );
    return target;
  }

  describe('the welded-mount mechanism a reader can draw', () => {
    it('comes out of the editor as one body of two leaves, and runs', () => {
      const h = drawIt();

      const shape = shapeOf(h.service);
      expect(shape.rams, 'still one ram').toBe(1);
      expect(shape.sealed, 'still sealed, still in its bore').toBe(true);
      expect(shape.compound, 'the rod and the bracket are one body').toHaveLength(2);
      expect(shape.welded).toContain(h.mountId);

      const machine = h.service.mechanisms[0];
      expect(machine.dof, 'one freedom').toBe(1);
      expect(machine.isMechanismValid()).toBe(true);
      expect(machine.joints.length, 'a whole cycle of samples').toBeGreaterThan(100);
    });

    it('is the same mechanism after a save and a reopen', () => {
      // Which is also what undo and redo do: the history is a stack of these.
      const h = drawIt();
      const before = shapeOf(h.service);

      const after = shapeOf(reopen(h.service));

      expect(after).toEqual(before);
    });

    it('and still runs, with the same freedom, on the other side', () => {
      const h = drawIt();
      const reopened = reopen(h.service);

      // Rebuilt through the service so the reopened drawing is solved the way a
      // reopened drawing is.
      const fresh = createMechanismHarness();
      fresh.service.joints = reopened.joints;
      fresh.service.links = reopened.links;
      fresh.service.forces = reopened.forces;
      fresh.service.finishStructuralEdit(false);

      const machine = fresh.service.mechanisms[0];
      expect(machine.dof).toBe(1);
      expect(machine.isMechanismValid()).toBe(true);
      expect(machine.joints.length).toBeGreaterThan(100);
    });

    it('carries its bracket rigidly through the whole cycle', () => {
      // The off-axis half. A body is rigid or it is not, and the joint that is
      // not on the ram's axis is the only one that can tell: a compound that
      // quietly deformed would keep every joint on the axis in its place.
      const h = drawIt();
      const machine = h.service.mechanisms[0];
      const spanAt = (t: number) => {
        const pose = machine.joints[t];
        const mount = pose.find((joint) => joint.id === h.mountId)!;
        const elbow = pose.find((joint) => joint.id === h.elbowId)!;
        const pin = pose.find((joint) => joint.id === cylindersIn(h.service.joints)[0].seal.id)!;
        return {
          arm: Math.hypot(elbow.x - mount.x, elbow.y - mount.y),
          // The angle the bracket stands at, in the rod's own frame: the number
          // a weld is a claim about.
          opening:
            Math.atan2(elbow.y - mount.y, elbow.x - mount.x) -
            Math.atan2(pin.y - mount.y, pin.x - mount.x),
        };
      };
      const start = spanAt(0);

      for (let t = 1; t < machine.joints.length; t++) {
        const now = spanAt(t);
        expect(Math.abs(now.arm - start.arm), `the bracket's length at ${t}`).toBeLessThan(1e-3);
        const turned = Math.atan2(
          Math.sin(now.opening - start.opening),
          Math.cos(now.opening - start.opening)
        );
        expect(Math.abs(turned), `the bracket's angle to the rod at ${t}`).toBeLessThan(1e-6);
      }
    });
  });
});
