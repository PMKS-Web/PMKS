import '../../model/joint';
import { LEGACY_TEMPLATE_PAYLOADS } from '../../../test-data/legacy-payloads';
import { createMechanismHarness, wireGraph } from '../../../test-utils/mechanism-harness';
import { demoteSeal, everyLink } from '../../../test-utils/old-seal-name';
import { encodeUrlOf } from '../../../test-utils/url-encoding';
import {
  decodeDrawing,
  encodeDrawing as encode,
  restamp,
  urlBody as body,
} from '../../../test-utils/url-round-trip';
import { Coord } from '../../model/coord';
import {
  HEAD_CLEARANCE_R,
  cylinderAtSeal,
  cylinderHeadHalf,
  cylinderSpanLayoutFrom,
  cylindersIn,
  derivedInterior,
} from '../../model/cylinder';
import { barrelFillOf, rodFillOf } from '../../model/cylinder-skin';
import { PrisJoint, RealJoint, RevJoint } from '../../model/joint';
import { Link, RealLink } from '../../model/link';
import { MODEL_SCALE } from '../../model/render-scale';
import { ActiveObjService } from '../active-obj.service';
import { MechanismService } from '../mechanism.service';
import { SettingsService } from '../settings.service';
import { MechanismBuilder } from './mechanism-builder';
import { StringTranscoder } from './string-transcoder';

describe('url-cylinder-letters', () => {
  /**
   * A cylinder's seal is the square a reader selects, so it wears a letter
   * (decision S9).
   *
   * Creation hands one out; this is the other half, which is every drawing
   * already shared. A seal used to be interior — no marker, no hitbox, no row —
   * so creation spent an *interior* name on it, `A2`, and that name would now
   * read on the canvas, in a panel title and in an export column. The reader
   * gives such a seal the next free letter as the last step of the build.
   *
   * What has to survive it is everything a payload attaches by id: the link ids
   * are rebuilt from the joints, and the locks, holds, forces and center-of-mass
   * anchors stay on the bodies that carried them. The codec is untouched — this
   * renames objects after they are built — so the proof that nothing else moved
   * is that the geometry decodes to the same numbers and a second pass changes
   * nothing at all.
   */

  const S = MODEL_SCALE;

  const decoded = (url: string) => decodeDrawing(url, { updateSettings: false });

  function reencode(target: MechanismService): string {
    return encodeUrlOf(target, new SettingsService());
  }

  /**
   * The drawing a release before this one wrote: a cylinder whose seal carries an
   * interior name, with a bracket on its rod end holding a length, a load on that
   * bracket, a lock on the part and a hand-placed center of mass.
   *
   * Built through `createCylinderFrom` and then *demoted*, rather than assembled
   * by hand: the shape has to be one the app itself produced, and the only thing
   * that has changed about it is the two names.
   */
  function oldStyleDrawing(options: { welded?: boolean } = {}) {
    const harness = createMechanismHarness();
    const { service, active } = harness;
    service.createCylinderFrom(new Coord(0, 0), new Coord(4 * S, 0));
    const ram = service.sealedStructures()[0];
    const mount = ram.mountB as RealJoint;

    const bracket = service.addBarFrom(mount, new Coord(mount.x + S, mount.y + S)) as RealLink;
    const tip = bracket.joints.find((joint) => joint.id !== mount.id) as RealJoint;
    if (options.welded) {
      active.updateSelectedObj(mount);
      service.weldJoint();
    }
    // Three things a payload attaches by id, each on the bracket so that the
    // rename cannot be said to have worked by leaving everything alone.
    bracket.hold = 'length';
    bracket.comIsCustom = true;
    bracket.CoM = new Coord(tip.x + 0.2 * S, tip.y - 0.1 * S);
    bracket.comAnchor = { joint: tip.id };
    bracket.captureComOffset();
    service.createForce(new Coord(tip.x, tip.y), new Coord(tip.x, tip.y + S), bracket);
    // A Lock on a cylinder is one mark on the seal (decision S8).
    (ram.seal as RealJoint).locked = true;

    demoteSeal(service);
    wireGraph(service);
    return { harness, service, bracketId: bracket.id, tipId: tip.id };
  }

  const LETTERS = /^[A-Za-z]+$/;

  describe('a seal that arrives with an interior name', () => {
    it('is given the next free letter, and the links holding it are renamed', () => {
      const { service } = oldStyleDrawing();
      const before = service.sealedStructures()[0];
      expect(before.seal.id, 'the fixture really is an old payload').toBe('A2');

      const target = decoded(reencode(service));
      const ram = cylindersIn(target.joints)[0];
      expect(ram, 'the cylinder still resolves').toBeDefined();
      expect(ram.seal.id).toMatch(LETTERS);
      // The letter creation would have reached for, over the joints this payload
      // actually carries: A and C are the ends and D is the bracket's tip, so the
      // seal that was demoted to `A2` comes back as E.
      expect(ram.seal.id).toBe('E');
      // Unnamed, a joint reads as its id -- which is the whole point of giving
      // it one a reader can be shown.
      expect(ram.seal.name).toBe('E');
      // The buried barrel end is never renamed: nothing shows it, and its name is
      // what keeps `determineNextLetter` from counting it.
      expect(ram.inner.id).toBe('A1');
      // A link id is the sorted concatenation of its joints', so the rod's moved
      // with the seal and the barrel's did not.
      expect(ram.rod.id).toBe('CE');
      expect(ram.barrel.id).toBe('AA1');
    });

    it('moves no geometry, and keeps every mark on the body that carried it', () => {
      const { service, bracketId, tipId } = oldStyleDrawing();
      const was = new Map(service.joints.map((joint) => [joint.id, { x: joint.x, y: joint.y }]));
      const ram = service.sealedStructures()[0];

      const target = decoded(reencode(service));
      const now = cylindersIn(target.joints)[0];
      // By role, because the seal's *name* is the one thing that changed.
      const pairs: [{ x: number; y: number }, string][] = [
        [now.mountA, ram.mountA.id],
        [now.inner, ram.inner.id],
        [now.seal, ram.seal.id],
        [now.mountB, ram.mountB.id],
      ];
      for (const [joint, id] of pairs) {
        // The codec rounds to a thousandth of a user unit, so this is what "did
        // not move" means for any decode.
        expect(Math.hypot(joint.x - was.get(id)!.x, joint.y - was.get(id)!.y)).toBeLessThan(
          0.002 * S
        );
      }

      const bracket = target.links.find((link) => link.id === bracketId) as RealLink;
      expect(bracket, 'the bracket came back under its own name').toBeDefined();
      expect(bracket.hold).toBe('length');
      expect(bracket.comAnchor).toEqual({ joint: tipId });
      expect(target.forces).toHaveLength(1);
      expect(target.forces[0].link.id).toBe(bracketId);
      // The Lock rode on the seal, whose id the payload spells the old way; it is
      // re-armed before the rename and so lands on the joint it belongs to.
      const seal = target.joints.find((joint) => joint.id === now.seal.id) as RealJoint;
      expect(seal.locked).toBe(true);
    });

    it('leaves a name somebody chose alone, and still gives the id a letter', () => {
      const { service } = oldStyleDrawing();
      service.sealedStructures()[0].seal.name = 'Seal';

      const ram = cylindersIn(decoded(reencode(service)).joints)[0];
      expect(ram.seal.id).toMatch(LETTERS);
      expect(ram.seal.name).toBe('Seal');
    });

    it('settles after one pass, which is what undo replaying a URL needs', () => {
      const { service } = oldStyleDrawing();
      const first = reencode(decoded(reencode(service)));
      const second = reencode(decoded(first));
      expect(second).toBe(first);
    });

    it("follows a welded mount's compound as well as the bar inside it", () => {
      const { service } = oldStyleDrawing({ welded: true });
      const target = decoded(reencode(service));
      const ram = cylindersIn(target.joints)[0];

      expect(ram.rodRoot.id, 'the rod was swallowed by the bracket').not.toBe(ram.rod.id);
      // Every body holding the seal names it by its new letter, leaf and compound
      // alike -- an id built from a joint that no longer answers is a body no
      // panel, export column or URL can name.
      for (const link of everyLink(target.links)) {
        if (!link.joints.some((joint) => joint.id === ram.seal.id)) continue;
        expect(link.id, link.id).toContain(ram.seal.id);
        expect(link.id, link.id).not.toContain('A2');
      }
    });
  });

  describe('a seal that already has a letter', () => {
    it('keeps it, through a payload a shipped release actually wrote', () => {
      // `Cylinder_Boom` as the last release before Stage 1 emitted it. It spells
      // its slider the old way -- a prismatic joint, a coincident pin and a
      // zero-length block joining them -- and the fold keeps the *pin's* letter,
      // `P`, which is a name a reader can be shown. Nothing here to rename.
      const target = decoded(LEGACY_TEMPLATE_PAYLOADS['Cylinder_Boom']);
      const seal = target.joints.find((joint): joint is PrisJoint => joint instanceof PrisJoint)!;
      expect(cylinderAtSeal(seal), 'the payload really is a cylinder').toBeDefined();
      expect(seal.id).toBe('P');
      expect(reencode(decoded(reencode(target)))).toBe(reencode(target));
    });

    it('keeps it through a drawing this release wrote, which never demotes one', () => {
      const harness = createMechanismHarness();
      harness.service.createCylinderFrom(new Coord(0, 0), new Coord(4 * S, 0));
      wireGraph(harness.service);
      const url = reencode(harness.service);
      const target = decoded(url);
      const ram = cylindersIn(target.joints)[0];
      // The slide takes the letter after the end the gesture started from (S9).
      expect(ram.seal.id).toBe('B');
      expect(reencode(target)).toBe(url);
    });
  });
});

describe('url-sealed-cylinder', () => {
  // Models are built in internal model units (user units x MODEL_SCALE) so the
  // encoded URLs carry the same user-unit numbers they always have.
  const S = MODEL_SCALE;

  /**
   * A sealed cylinder tilted off the axes, so the codec's 3-decimal user-unit
   * quantization actually perturbs the collinearity it has to preserve.
   * Proportions mirror the fixture gallery's hydraulic cylinder.
   *
   * Only the two mounts are chosen. Barrel and rod are the same length in every
   * cylinder that can exist, so the buried barrel end and the pin follow from the
   * mounts and from where in its travel the part sits — mid-stroke here, as a
   * freshly drawn ram is. Typing them instead would build a part the geometric
   * test refuses, and the round-trip below would then be checking nothing.
   */
  function sealedSource(
    options: { sealed?: boolean; angle?: number; reversedSlot?: boolean } = {}
  ) {
    const angle = options.angle ?? 0.31; // radians, deliberately irrational-ish
    const at = (along: number) =>
      new Coord(along * Math.cos(angle) * S, along * Math.sin(angle) * S);

    // In user units: R is 0.15 objectScale and one objectScale is one user unit,
    // so each constant at that R is just itself scaled by 0.15.
    const CLEARANCE = HEAD_CLEARANCE_R * 0.15;
    const MOUNT_A = -4;
    const MOUNT_D = 4;
    // Through the model's own span rule rather than by hand: the body length a
    // span carries is not a constant, because the head shrinks on a short ram.
    const { stroke } = cylinderSpanLayoutFrom(MOUNT_D - MOUNT_A, 0.5, 0.15);
    const HEAD_HALF = cylinderHeadHalf(stroke + CLEARANCE, 0.15);
    const buried = MOUNT_A + stroke + CLEARANCE;

    const a = new RevJoint('A', at(MOUNT_A).x, at(MOUNT_A).y, false, true);
    const b = new RevJoint('B', at(buried).x, at(buried).y);
    const pinAlong = MOUNT_A + CLEARANCE + HEAD_HALF + stroke * 0.5;
    const c = new RevJoint('C', at(pinAlong).x, at(pinAlong).y);
    const d = new RevJoint('D', at(MOUNT_D).x, at(MOUNT_D).y);
    const slider = new PrisJoint('P', c.x, c.y);
    slider.isSealed = options.sealed ?? true;

    const barrel = new RealLink('AB', [a, b], 1, 1);
    const rod = new RealLink('CD', [c, d], 1, 1);
    const block = new Link('CP', [c, slider], 1);

    [a, b].forEach((joint) => joint.links.push(barrel));
    [c, d].forEach((joint) => joint.links.push(rod));
    c.links.push(block);
    slider.links.push(block);
    c.isWelded = true;
    // Mount first, buried end second -- the order creation writes and the order
    // the roles are read from. Reversed, this is a payload from before that was
    // promised, which the reader is what puts right.
    if (options.reversedSlot) slider.slideOn(barrel, b, a);
    else slider.slideOn(barrel, a, b);
    c.connectedJoints.push(d, slider);
    d.connectedJoints.push(c);
    a.connectedJoints.push(b);
    b.connectedJoints.push(a);
    slider.connectedJoints.push(c);

    return {
      joints: [a, b, c, d, slider],
      links: [barrel, rod, block],
      forces: [],
      slider,
      pin: c,
    };
  }

  const rebuild = (url: string) => decodeDrawing(url, { updateSettings: false });

  describe('sealed cylinder URL round-trip', () => {
    it('keeps the sealed bit through encode → decode → rebuild', () => {
      const target = rebuild(encode(sealedSource()));

      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;
      expect(slider.isSealed).toBe(true);
      expect(slider.isFloating).toBe(true);
    });

    it('decodes straight: the derivation has nothing to put back', () => {
      const target = rebuild(encode(sealedSource()));

      // The seal and the pin the rod hangs on are one joint now, so this is the
      // same lookup the slider gets above.
      const pin = target.joints.find((joint) => joint.id === 'C')!;
      const found = cylinderAtSeal(pin);
      expect(found).toBeDefined();
      expect(found!.barrel.id).toBe('AB');
      expect(found!.rod.id).toBe('CD');

      // The codec rounds to 1/1000 of a user unit, so a decoded joint can sit a
      // few ten-thousandths off the axis its mounts define. That used to be
      // measured against a collinearity tolerance the shape had to stay inside;
      // there is no such test any more, and what matters instead is that the
      // derivation run on every rebuild finds the part where it already is --
      // within the quantization, and never enough to move a joint at the six
      // decimals a write rounds to.
      const derived = derivedInterior(found!)!;
      const off = (was: { x: number; y: number }, to: { x: number; y: number }) =>
        Math.hypot(to.x - was.x, to.y - was.y);
      const quantizationBound = 0.002 * S; // a few rounding steps, generously
      expect(off(found!.inner, derived.inner)).toBeLessThanOrEqual(quantizationBound);
      expect(off(found!.seal, derived.seal)).toBeLessThanOrEqual(quantizationBound);
    });

    it('puts an old payload’s slot in mount-first order', () => {
      // A URL written before Stage 2 promises nothing about which way round its
      // slot was stored, and the roles are read straight off that order now. The
      // reader is the one place the old distance rule survives: the barrel joint
      // further from the rod's mount is the mount.
      const target = rebuild(encode(sealedSource({ reversedSlot: true })));

      const found = cylinderAtSeal(target.joints.find((joint) => joint.id === 'C')!)!;
      expect(found.mountA.id).toBe('A');
      expect(found.inner.id).toBe('B');

      // And it is the same answer the old inference gave, computed here the way
      // it was computed there.
      const fromRod = (joint: { x: number; y: number }) =>
        Math.hypot(joint.x - found.mountB.x, joint.y - found.mountB.y);
      expect(fromRod(found.mountA)).toBeGreaterThan(fromRod(found.inner));
    });

    it('leaves a slot that is already in order alone, however often it is replayed', () => {
      // Undo and redo replay URLs, so the ordering pass runs again on every step
      // of the history: a second look has to be a no-op.
      const ordered = encode(rebuild(encode(sealedSource({ reversedSlot: true }))));
      const replayed = encode(rebuild(ordered));
      expect(replayed).toBe(ordered);

      const found = cylinderAtSeal(rebuild(replayed).joints.find((joint) => joint.id === 'C')!)!;
      expect(found.mountA.id).toBe('A');
      expect(found.inner.id).toBe('B');
    });

    it('leaves an unsealed welded slide unsealed — and unskinned', () => {
      const target = rebuild(encode(sealedSource({ sealed: false })));

      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;
      expect(slider.isSealed).toBe(false);
      // A plain slide never skins any more: sealed ⇔ skinned.
      expect(cylindersIn(target.joints)).toHaveLength(0);
    });

    it('rejects a URL that seals a joint that is not a floating slider', () => {
      const source = sealedSource();
      // Ground the slider: sealed no longer describes a cylinder's pin.
      source.slider.groundAt(0);

      const decoder = new StringTranscoder();
      expect(() => decoder.decodeURL(encode(source))).toThrow(
        /seals a joint that is not a floating slider/
      );
    });
  });
});

describe('url-welded-mount', () => {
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
   * A drawing with a welded mount, written out and read back.
   *
   * The encoding is unchanged and does not need to change: it already carries
   * weld flags, subsets, blocks and carrier references. What has to be true is
   * that the decode *builds the compound* rather than merely keeping the flag --
   * `reconcileAssemblyWelds` repairs a flag that has outrun its compound only
   * where there is something to repair to, so a payload whose bracket did not
   * come back would come back unwelded and say nothing about it.
   */

  /** A ram from the origin, with a bracket bar on its rod mount, welded. */
  function weldedMountDrawing() {
    const harness = createMechanismHarness();
    harness.service.createCylinderFrom(new Coord(0, 0), new Coord(3 * S, 0));
    const slider = harness.service.joints.find(
      (joint): joint is PrisJoint => joint instanceof PrisJoint
    )!;
    // Asked of the slider itself. This used to hop to `connectedJoints[0]`,
    // which was the coincident pin a slider no longer has -- that hop now lands
    // on whichever link-mate happens to be first, and resolves nothing.
    const sealed = cylinderAtSeal(slider)!;
    const mount = sealed.mountB as RealJoint;
    const tip = new RevJoint('W', mount.x + S, mount.y + S);
    const bracket = new RealLink(mount.id + tip.id, [mount, tip]);
    harness.service.joints.push(tip);
    harness.service.links.push(bracket);
    wireGraph(harness.service);
    harness.active.updateSelectedObj(mount);
    harness.service.weldJoint();
    return { ...harness, sealed, mount, tip, bracketId: mount.id + tip.id };
  }

  function reopen(source: MechanismService): MechanismService {
    return decodeDrawing(encodeUrlOf(source, new SettingsService()), { updateSettings: false });
  }

  describe('a welded mount through the URL', () => {
    it('comes back as a compound, not as a flag with the bracket detached', () => {
      const h = weldedMountDrawing();

      const target = reopen(h.service);

      const compounds = target.links.filter(
        (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
      );
      expect(compounds, 'the compound is rebuilt').toHaveLength(1);
      expect(compounds[0].subset.map((leaf) => leaf.id).sort()).toEqual(
        [h.sealed.rod.id, h.bracketId].sort()
      );
      const mount = target.joints.find((joint) => joint.id === h.mount.id) as RealJoint;
      expect(mount.isWelded, 'and the flag with it').toBe(true);
    });

    it('is still a ram on the other side', () => {
      const h = weldedMountDrawing();

      const target = reopen(h.service);

      const cylinders = cylindersIn(target.joints);
      expect(cylinders).toHaveLength(1);
      expect(cylinders[0].seal.isSealed).toBe(true);
      // What the pin's weld used to record: the rod cannot turn against the slot.
      expect(cylinders[0].seal.rotates).toBe(false);
      // The rod is a leaf of the compound now, and the resolver follows it there.
      expect(cylinders[0].rod.id).toBe(h.sealed.rod.id);
      expect(cylinders[0].mountB.id).toBe(h.mount.id);
    });

    it('writes the same bytes the second time round', () => {
      // Encode, decode, encode: a drawing that changed on the way through would
      // drift a little more with every save, and the difference would first show
      // up as a mechanism that no longer matches the link somebody shared.
      const h = weldedMountDrawing();
      const once = encodeUrlOf(h.service, new SettingsService());
      const target = reopen(h.service);

      expect(encodeUrlOf(target, new SettingsService())).toBe(once);
    });

    it('keeps a hold set on one leaf of the compound', () => {
      const h = weldedMountDrawing();
      const compound = h.service.links.find(
        (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
      )!;
      const leaf = compound.subset.find((member) => member.id === h.bracketId) as RealLink;
      leaf.hold = 'length';

      const target = reopen(h.service);

      const rebuilt = target.links.find(
        (link): link is RealLink => link instanceof RealLink && link.subset.length > 0
      )!;
      const back = rebuilt.subset.find((member) => member.id === h.bracketId) as RealLink;
      expect(back.hold).toBe('length');
    });

    it('keeps a block on the other mount, on its own guide', () => {
      // Two blocks on two distinct pins: the ram's own, sealed and floating, and
      // an external one on the barrel's mount.
      const h = weldedMountDrawing();
      const far = h.service.joints.find((joint) => joint.id === h.sealed.mountA.id)!;
      h.active.updateSelectedObj(far);
      (h.service as unknown as { sliderTopology: () => void }).sliderTopology();
      h.service.finishStructuralEdit(true);

      const target = reopen(h.service);

      const blocks = target.joints.filter(
        (joint): joint is PrisJoint => joint instanceof PrisJoint
      );
      expect(blocks, 'two blocks, on two pins').toHaveLength(2);
      expect(blocks.filter((block) => block.isSealed)).toHaveLength(1);
      expect(cylindersIn(target.joints)).toHaveLength(1);
    });

    it('survives a merge that renames one end of the ram’s own slot', () => {
      // The slot inside a ram names two joints of the barrel, and a merge onto
      // the barrel's mount replaces one of those names. Encoded by reference,
      // the payload would point at a joint that no longer exists.
      const h = weldedMountDrawing();
      const loose = new RevJoint('Q', h.sealed.mountA.x - S, h.sealed.mountA.y);
      const stub = new RevJoint('R', h.sealed.mountA.x - 2 * S, h.sealed.mountA.y + S);
      h.service.joints.push(loose, stub);
      h.service.links.push(new RealLink('QR', [loose, stub]));
      wireGraph(h.service);

      expect(h.service.mergeJoints(loose, h.sealed.mountA as RealJoint)).toBeUndefined();
      h.service.finishStructuralEdit(true);

      const target = reopen(h.service);
      expect(cylindersIn(target.joints)).toHaveLength(1);
      const slider = target.joints.find(
        (joint): joint is PrisJoint => joint instanceof PrisJoint && joint.isSealed
      )!;
      expect(slider.isFloating).toBe(true);
      expect(target.joints.some((joint) => joint.id === slider.slotJointA!.id)).toBe(true);
      expect(target.joints.some((joint) => joint.id === slider.slotJointB!.id)).toBe(true);
    });
  });
});

describe('url-rod-color', () => {
  /**
   * `KR<link>`: this rod is drawn in its own color (decision S15).
   *
   * It joins `KJ` and `KF` in the 'K' family — a tagged reference to something
   * the URL already carries that has been asked to be drawn in a color of its
   * own. Unlike those two it carries no value, because there is nothing to
   * carry: a link's color has ridden the URL since the format was written, and
   * what this adds is that somebody chose it rather than the palette handing it
   * out. Every cylinder in circulation stores a rod color the skin has never
   * drawn, so without the entry a build that read those colors would repaint
   * every drawing ever shared.
   *
   * Which is also why the bytes matter here more than usual: a drawing where
   * nobody chose a rod color has to write exactly the URL it wrote before this
   * existed.
   */

  const S = MODEL_SCALE;
  const PALE = '#b2dfdb';

  const decoded = (url: string) => decodeDrawing(url, { updateSettings: false });

  function reencode(target: MechanismService): string {
    return encodeUrlOf(target, new SettingsService());
  }

  /** One cylinder on an empty grid, optionally welded into a bracket at its rod end. */
  function cylinderDrawing(options: { welded?: boolean } = {}) {
    const harness = createMechanismHarness();
    const { service, active } = harness;
    service.createCylinderFrom(new Coord(0, 0), new Coord(4 * S, 0));
    const found = service.sealedStructures()[0];
    if (options.welded) {
      const end = found.mountB as RealJoint;
      service.addBarFrom(end, new Coord(end.x + S, end.y + S));
      active.updateSelectedObj(end);
      service.weldJoint();
    }
    wireGraph(service);
    return { ...harness, cylinder: service.sealedStructures()[0] };
  }

  describe('a rod asked for a color of its own', () => {
    it('rides the URL as one valueless entry, and comes back asking', () => {
      const drawn = cylinderDrawing();
      drawn.cylinder.rod.fill = PALE;
      drawn.cylinder.rod.ownColor = true;

      const url = reencode(drawn.service);
      expect(body(url)).toContain(`KR${drawn.cylinder.rod.id}`);
      // No '~': the color is the link's own field, which this URL already has.
      expect(body(url)).not.toContain(`KR${drawn.cylinder.rod.id}~`);

      const opened = cylindersIn(decoded(url).joints)[0];
      expect(opened.rod.ownColor).toBe(true);
      expect(rodFillOf(opened)).toBe(PALE);
      expect(barrelFillOf(opened)).toBe(barrelFillOf(drawn.cylinder));
    });

    it('writes nothing at all where nobody asked, whatever the rod stores', () => {
      // The bytes every URL in circulation already has. A fresh cylinder stores a rod
      // color, and a decoded one stores a different color from its barrel; both
      // have to say nothing, or every shared link changes color at once.
      const plain = reencode(cylinderDrawing().service);
      expect(body(plain)).not.toContain('KR');

      const strayed = cylinderDrawing();
      strayed.cylinder.rod.fill = PALE;
      expect(reencode(strayed.service)).toBe(
        // Only the rod's own `color` field moved, which the format has always
        // carried; the trailing section is untouched.
        reencode(decoded(reencode(strayed.service)))
      );
      expect(body(reencode(strayed.service))).not.toContain('KR');
    });

    it('survives being welded into a compound, as a leaf', () => {
      const drawn = cylinderDrawing({ welded: true });
      expect(drawn.cylinder.rodRoot.id, 'the rod really was swallowed').not.toBe(
        drawn.cylinder.rod.id
      );
      drawn.cylinder.rod.ownColor = true;
      drawn.cylinder.rod.fill = PALE;

      const url = reencode(drawn.service);
      expect(body(url)).toContain(`KR${drawn.cylinder.rod.id}`);
      const opened = cylindersIn(decoded(url).joints)[0];
      expect(opened.rodRoot.id).not.toBe(opened.rod.id);
      // The choice is on file and comes back on file. What is *drawn* while the
      // rod is part of a body is the body's color (decision S16) -- a welded
      // member is not a color of its own any more than an ordinary welded bar is
      // -- so the stored choice is what the URL has to carry, and it is what
      // unwelding gives back.
      expect(opened.rod.ownColor).toBe(true);
      expect(opened.rod.fill).toBe(PALE);
      expect(rodFillOf(opened)).toBe((opened.rodRoot as RealLink).fill);
    });

    it('round-trips unchanged, twice', () => {
      const drawn = cylinderDrawing();
      drawn.cylinder.rod.ownColor = true;
      drawn.cylinder.rod.fill = PALE;
      const url = reencode(drawn.service);
      expect(reencode(decoded(url))).toBe(url);
      expect(reencode(decoded(reencode(decoded(url))))).toBe(url);
    });
  });

  describe('what the reader refuses', () => {
    function coloredRod(): { url: string; rodId: string } {
      const drawn = cylinderDrawing();
      drawn.cylinder.rod.ownColor = true;
      return { url: reencode(drawn.service), rodId: drawn.cylinder.rod.id };
    }

    it('a rod color on a link the URL does not carry', () => {
      // Fail closed, as the lock, anchor and sibling color sections do: a
      // reference that does not resolve is a URL this build cannot honor.
      const { url, rodId } = coloredRod();
      const decoder = new StringTranscoder();
      expect(() =>
        decoder.decodeURL(restamp(url, (b) => b.replace(`KR${rodId}`, 'KRZZ')))
      ).toThrow();
    });

    it('a rod color carrying a value, which nothing writes', () => {
      const { url, rodId } = coloredRod();
      const decoder = new StringTranscoder();
      expect(() =>
        decoder.decodeURL(restamp(url, (b) => b.replace(`KR${rodId}`, `KR${rodId}~b2dfdb`)))
      ).toThrow();
    });

    it('but accepts one naming a link that is not a rod, and draws it the same', () => {
      // Deliberately not refused. Whether a link is a rod is a *structure* — a
      // sealed slot, its rider, the bar at its far end — and this validator reads
      // records. More to the point the app writes such an entry itself: unseal a
      // cylinder and the bar that was its rod keeps the color it was given, so
      // the URL goes on naming a link that is no longer a rod. Refusing would
      // leave the codec unable to read what it had just written, and the flag on
      // a plain bar draws nothing different.
      const { url, rodId } = coloredRod();
      const opened = decoded(url);
      const barrelId = cylindersIn(opened.joints)[0].barrel.id;

      const moved = restamp(url, (b) => b.replace(`KR${rodId}`, `KR${barrelId}`));
      const reopened = decoded(moved);
      const after = cylindersIn(reopened.joints)[0];
      expect(after.rod.ownColor, 'the rod was not asked').toBe(false);
      expect(rodFillOf(after)).toBe(barrelFillOf(after));
    });
  });

  describe('the entry is read before the seal is re-lettered', () => {
    it('keeps a recolored rod through the rename the build ends with', () => {
      // A payload whose seal arrives with an interior name has its links renamed
      // as the last step of the build (decision S9). A 'KR' entry names the rod
      // by the id the *URL* wrote, so it has to be read before that pass — after
      // it, the entry would be looking for a link that no longer answers.
      const drawn = cylinderDrawing();
      drawn.cylinder.rod.ownColor = true;
      drawn.cylinder.rod.fill = PALE;
      expect(demoteSeal(drawn.service), 'the fixture really is an old payload').toBe('A2');
      const demotedRod = drawn.cylinder.rod.id;

      const url = reencode(drawn.service);
      expect(body(url)).toContain(`KR${demotedRod}`);

      const opened = cylindersIn(decoded(url).joints)[0];
      expect(opened.seal.id, 'and the seal really was re-lettered').not.toBe('A2');
      expect(opened.rod.id).not.toBe(demotedRod);
      expect(opened.rod.ownColor).toBe(true);
      expect(rodFillOf(opened)).toBe(PALE);
    });
  });
});

describe('url-floating-slot', () => {
  // Models are built in internal model units (user units x MODEL_SCALE) so the
  // encoded URLs carry the same user-unit numbers they always have.
  const S = MODEL_SCALE;

  function invertedSliderCrank() {
    const a = new RevJoint('A', 0, 0, true, true);
    const b = new RevJoint('B', 1 * S, 0);
    const c = new RevJoint('C', 3 * S, 0, false, true);
    const d = new RevJoint('D', 3 * S, 2 * S);
    const ab = new RealLink('AB', [a, b], 1, 1, new Coord(0.5 * S, 0));
    const cd = new RealLink('CD', [c, d], 1, 1, new Coord(3 * S, 1 * S));

    const slot = new PrisJoint('P', 1 * S, 0);
    slot.slideOn(cd, c, d);
    const block = new Link('BP', [b, slot], 1);

    [a, b].forEach((joint) => (joint.links = [ab]));
    [c, d].forEach((joint) => (joint.links = [cd]));
    b.links.push(block);
    slot.links = [block];
    a.connectedJoints = [b];
    b.connectedJoints = [a, slot];
    c.connectedJoints = [d];
    d.connectedJoints = [c];
    slot.connectedJoints = [b];

    return { joints: [a, b, c, d, slot], links: [ab, cd, block], forces: [], slot };
  }

  const rebuild = (url: string) => decodeDrawing(url, { updateSettings: false });

  describe('floating slot URL round-trip', () => {
    it('restores the carrier and both slot joints as the rebuilt objects', () => {
      const target = rebuild(encode(invertedSliderCrank()));

      const slot = target.joints.find((joint) => joint.id === 'B') as PrisJoint;
      const carrier = target.links.find((link) => link.id === 'CD')!;
      expect(slot.isFloating).toBe(true);
      // Identity, not just id: a slot bound to objects from a different copy of
      // the mechanism reads positions that never move.
      expect(slot.carrier).toBe(carrier);
      expect(slot.slotJointA).toBe(target.joints.find((joint) => joint.id === 'C'));
      expect(slot.slotJointB).toBe(target.joints.find((joint) => joint.id === 'D'));
      expect(slot.isSlotWellFormed).toBe(true);
    });

    it('carries the slot direction rather than a stored angle', () => {
      const target = rebuild(encode(invertedSliderCrank()));
      const slot = target.joints.find((joint) => joint.id === 'B') as PrisJoint;

      // C is at (3,0) and D at (3,2), so the slot points straight up — a value
      // that was never encoded anywhere, only re-derived.
      expect(slot.slotAngle).toBeCloseTo(Math.PI / 2, 9);
      expect(slot.angle_rad).toBe(0);
    });

    it('writes no slot tokens for a grounded slider', () => {
      const a = new RevJoint('A', 0, 0, true, true);
      const b = new RevJoint('B', 1 * S, 0);
      const ab = new RealLink('AB', [a, b], 1, 1, new Coord(0.5 * S, 0));
      const slot = new PrisJoint('P', 1 * S, 0, false, true);
      slot.angle_rad = Math.PI / 6;
      const block = new Link('BP', [b, slot], 1);
      a.links = [ab];
      b.links = [ab, block];
      slot.links = [block];

      const encoded = encode({ joints: [a, b, slot], links: [ab, block], forces: [] });
      const slotRecord = encoded.split('.').find((record) => record.split(',')[1] === 'P')!;

      // Five tokens, exactly as before floating slots existed. A grounded slider
      // that grew three empty tokens would still decode, but every shared URL
      // would silently get longer. A slider carrying mass writes a sixth token
      // now (the block's mass became the joint's); this one is massless, so the
      // record is byte-for-byte what it always was.
      expect(slotRecord.split(',')).toHaveLength(5);

      const target = rebuild(encoded);
      const rebuilt = target.joints.find((joint) => joint.id === 'B') as PrisJoint;
      expect(rebuilt.isFloating).toBe(false);
      // Three decimals is all the URL stores. A floating slot has no such loss:
      // it re-derives its angle from coordinates instead of carrying a number.
      expect(rebuilt.slotAngle).toBeCloseTo(Math.PI / 6, 3);
    });

    it('reads a URL written before slots existed as a grounded slider', () => {
      // Strip the three tokens off a floating slot and what is left is exactly
      // the record shape every previously shared URL has.
      const legacy = restamp(encode(invertedSliderCrank()), (body) => body.replace(',CD,C,D', ''));

      const target = rebuild(legacy);
      const slot = target.joints.find((joint) => joint.id === 'B') as PrisJoint;

      expect(slot.isFloating).toBe(false);
      expect(slot.carrier).toBeUndefined();
      expect(slot.slotAngle).toBe(0);
    });
  });

  describe('floating slot decode validation', () => {
    const CORRUPTIONS: [string, string, RegExp][] = [
      ['has lost one of its three tokens', ',CD,C', /missing its carrier or slot joints/],
      ['names a carrier that does not exist', ',ZZ,C,D', /carrier link is missing/],
      ['names a defining joint that does not exist', ',CD,C,Q', /defining joints are missing/],
      ['is defined by one joint named twice', ',CD,C,C', /one joint twice/],
      ['has defining joints that are not on the carrier', ',AB,C,D', /not on its carrier/],
      ['is defined by the sliding joint itself', ',CD,C,P', /defined by the sliding joint itself/],
    ];

    for (const [what, slot, error] of CORRUPTIONS) {
      it(`refuses a slot that ${what}`, () => {
        const url = restamp(encode(invertedSliderCrank()), (body) => body.replace(',CD,C,D', slot));
        expect(() => new StringTranscoder().decodeURL(url)).toThrow(error);
      });
    }

    it('builds no mechanism at all from a broken slot', () => {
      // The failure §2.4a exists to prevent: a half-decoded slot reaching the
      // builder and coming out as a working grounded slider, which moves
      // differently from the mechanism that was actually shared.
      const raw = restamp(encode(invertedSliderCrank()), (body) =>
        body.replace(',CD,C,D', ',CD,C')
      );
      const target = { joints: [], links: [], forces: [] } as unknown as MechanismService;

      expect(() => {
        const decoder = new StringTranscoder();
        decoder.decodeURL(raw);
        new MechanismBuilder(target, decoder, new SettingsService(), new ActiveObjService()).build(
          false
        );
      }).toThrow();

      expect(target.joints).toEqual([]);
      expect(target.links).toEqual([]);
    });
  });
});

describe('url-slider-fold', () => {
  /**
   * Every URL ever shared spells a slider as three objects, and a slider is one
   * joint now (Stage 1 of `docs/joint-type-and-cylinder-plan.md`). This is the
   * seam: the reader folds the prismatic joint, its coincident pin and the
   * zero-length block joining them into the single joint that carries all three's
   * state, and it has to be exact, because undo and redo are URL replay.
   *
   * The legacy payloads here are not hand-typed strings. A drawing built the old
   * way encodes to exactly the old form -- the writer writes whatever the model
   * holds -- so building the trio and encoding it is both shorter and safer than
   * pasting bytes that could drift from what the app used to produce.
   */

  const S = MODEL_SCALE;

  const rebuild = (url: string) => decodeDrawing(url, { updateSettings: false });

  function legacySliderCrank({ welded, mass }: { welded: boolean; mass: number }) {
    const a = new RevJoint('A', 0, 0, true, true);
    const b = new RevJoint('B', 1 * S, 0);
    const pin = new RevJoint('C', 3 * S, 0);
    const slider = new PrisJoint('P', 3 * S, 0, false, true);
    slider.angle_rad = 0;
    pin.isWelded = welded;

    const crank = new RealLink('AB', [a, b], 2, 3, new Coord(0.5 * S, 0));
    const rod = new RealLink('BC', [b, pin], 4, 5, new Coord(2 * S, 0));
    const block = new Link('CP', [pin, slider], mass);

    [a, b].forEach((joint) => joint.links.push(crank));
    [b, pin].forEach((joint) => joint.links.push(rod));
    pin.links.push(block);
    slider.links.push(block);

    return { joints: [a, b, pin, slider], links: [crank, rod, block], forces: [] };
  }

  describe('folding a three-object slider into one joint', () => {
    it('keeps the pin’s id, so nothing that named it has to be repaired', () => {
      const target = rebuild(encode(legacySliderCrank({ welded: true, mass: 1.318 })));

      // The pin's letter is the one the canvas has always drawn -- a slider's own
      // letter is never shown -- so keeping it leaves the drawing lettered exactly
      // as it was, and every link id built from it still names something.
      expect(target.joints.map((joint) => joint.id)).toEqual(['A', 'B', 'C']);
      expect(target.links.map((link) => link.id)).toEqual(['AB', 'BC']);

      const slider = target.joints.find((joint) => joint.id === 'C');
      expect(slider).toBeInstanceOf(PrisJoint);
    });

    it('carries the block’s mass and the pin’s weld onto that joint', () => {
      const target = rebuild(encode(legacySliderCrank({ welded: true, mass: 1.318 })));
      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;

      expect(slider.mass).toBeCloseTo(1.318, 9);
      // The pin was welded, which is what a Slide used to be: the rider cannot
      // turn against the slot.
      expect(slider.rotates).toBe(false);
      // And the weld bit itself means nothing on a slider any more.
      expect(slider.isWelded).toBe(false);
    });

    it('reads an unwelded pin as a pin-in-slot', () => {
      const target = rebuild(encode(legacySliderCrank({ welded: false, mass: 0 })));
      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;

      expect(slider.rotates).toBe(true);
      expect(slider.mass).toBe(0);
    });

    it('leaves no block behind, and points the rider at the joint itself', () => {
      const target = rebuild(encode(legacySliderCrank({ welded: true, mass: 1.318 })));
      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;
      const rod = target.links.find((link) => link.id === 'BC')!;

      expect(target.links.every((link) => link instanceof RealLink)).toBe(true);
      // Identity, not id: a rider holding some other copy of the joint reads a
      // position that never moves.
      expect(rod.joints).toContain(slider);
      expect(slider.links).toContain(rod);
    });

    it('moves nothing: the geometry and the slot are what the URL said', () => {
      const target = rebuild(encode(legacySliderCrank({ welded: true, mass: 1.318 })));
      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;

      expect(slider.x).toBeCloseTo(3 * S, 6);
      expect(slider.y).toBeCloseTo(0, 6);
      expect(slider.ground).toBe(true);
      expect(slider.slotAngle).toBeCloseTo(0, 6);
      expect(target.joints.find((joint) => joint.id === 'A')!.x).toBeCloseTo(0, 6);
      expect(target.joints.find((joint) => joint.id === 'B')!.x).toBeCloseTo(1 * S, 6);
    });

    it('writes the short form afterwards, and reads its own writing back the same', () => {
      const once = rebuild(encode(legacySliderCrank({ welded: true, mass: 1.318 })));
      const written = encode(once);

      // No piston record: the block is not a thing any more, so there is nothing
      // to write one from.
      const records = written.split('.');
      expect(records.some((record) => /^[A-Za-z0-9_-]P/.test(record))).toBe(false);

      // Undo and redo replay URLs, so the second read has to land on the same
      // drawing as the first -- otherwise a single undo would quietly change the
      // mechanism it was undoing.
      const twice = rebuild(written);
      const shape = (target: ReturnType<typeof rebuild>) => ({
        joints: target.joints.map((joint) => ({
          id: joint.id,
          prismatic: joint instanceof PrisJoint,
          rotates: joint instanceof PrisJoint ? joint.rotates : undefined,
          mass: joint instanceof PrisJoint ? joint.mass : undefined,
          ground: joint instanceof RealJoint ? joint.ground : undefined,
          x: Math.round(joint.x * 1000) / 1000,
          y: Math.round(joint.y * 1000) / 1000,
        })),
        links: target.links.map(
          (link) => `${link.id}[${link.joints.map((one) => one.id).join('')}]`
        ),
      });
      expect(shape(twice)).toEqual(shape(once));
    });

    it('keeps a renamed pin’s name on the joint that survives it', () => {
      const source = legacySliderCrank({ welded: false, mass: 0 });
      (source.joints[2] as RevJoint).name = 'Carriage';

      const target = rebuild(encode(source));
      expect(target.joints.find((joint) => joint.id === 'C')!.name).toBe('Carriage');
    });

    // The rest of a URL goes on naming the *prismatic* joint, which is the id the
    // fold spends. A lock put on a sealed part marks `sealed.slider` -- the
    // prismatic joint -- so every shared URL with a locked ram says `JP` here,
    // and a color chosen while the prismatic joint happened to be selected says
    // `KJP`. Both resolved to nothing once the fold renamed P away, and both were
    // dropped in silence. The fold hands back what it renamed so each of these
    // falls through it.
    it('keeps a lock that was written on the prismatic joint', () => {
      const source = legacySliderCrank({ welded: true, mass: 1.318 });
      (source.joints[3] as PrisJoint).locked = true;

      const target = rebuild(encode(source));
      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;
      expect(slider.locked).toBe(true);
    });

    it('keeps a color that was chosen on the prismatic joint', () => {
      const source = legacySliderCrank({ welded: true, mass: 1.318 });
      (source.joints[3] as PrisJoint).colorFamily = 'b';

      const target = rebuild(encode(source));
      expect(target.joints.find((joint) => joint.id === 'C')!.colorFamily).toBe('b');
    });

    it('carries a drive that the pin rather than the slot was holding', () => {
      // Which side holds the drive depends on how old the URL is, the same way
      // ground and input do.
      const source = legacySliderCrank({ welded: true, mass: 0 });
      const pin = source.joints[2] as RevJoint;
      pin.input = true;
      pin.driveSpeed = -7;

      const target = rebuild(encode(source));
      const slider = target.joints.find((joint) => joint.id === 'C') as PrisJoint;
      expect(slider.input).toBe(true);
      expect(slider.driveSpeed).toBeCloseTo(-7, 9);
    });
  });
});
