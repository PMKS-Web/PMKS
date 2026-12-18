import './joint';
import { ram, ram as cylinderGraph, rewire } from '../../test-utils/cylinder-graph';
import { Cylinder, cylindersIn } from './cylinder';
import { memberSilhouette } from './cylinder-fusion';
import { FusingSkin, cylinderPaintOrder, memberIsFused } from './cylinder-paint-order';
import { barrelFillOf, paintCylinderMember, rodFillOf } from './cylinder-skin';
import { RevJoint } from './joint';
import { Link, RealLink } from './link';

describe('cylinder-color', () => {
  /**
   * The rod's own color (decision S15): what the skin draws, and what pressing a
   * swatch on either member does to the other.
   *
   * The whole difficulty is that a rod has always *stored* a color the skin never
   * drew — creation hands every new link the next one off the palette — so the
   * stored number and the drawn one have never had to agree. `ownColor` is the
   * difference between the two, and these are the rules that keep them apart.
   */

  const NAVY = '#303e9f';
  const TEAL = '#00695c';
  const PALE = '#b2dfdb';

  /** A cylinder whose rod carries a color nobody asked for, as every decoded one does. */
  function withAStrayRodColor() {
    const parts = cylinderGraph();
    parts.barrel.fill = NAVY;
    parts.rod.fill = TEAL;
    return { parts, cylinder: cylindersIn(parts.joints)[0] };
  }

  describe('what ink the two members are drawn in', () => {
    it('paints the rod from the barrel while the rod has made no choice', () => {
      const { cylinder } = withAStrayRodColor();
      expect(barrelFillOf(cylinder)).toBe(NAVY);
      expect(rodFillOf(cylinder)).toBe(NAVY);
      // The stored color is untouched and simply not read: nothing repaints a
      // drawing by deciding to believe a number that has always been there.
      expect(cylinder.rod.fill).toBe(TEAL);
    });

    it('paints it from its own record once it has', () => {
      const { cylinder } = withAStrayRodColor();
      cylinder.rod.ownColor = true;
      expect(rodFillOf(cylinder)).toBe(TEAL);
      expect(barrelFillOf(cylinder)).toBe(NAVY);
    });
  });

  describe('recoloring one member leaves the other alone', () => {
    it('gives the rod a color of its own, and the barrel keeps its', () => {
      const { parts, cylinder } = withAStrayRodColor();
      paintCylinderMember(parts.rod, PALE, cylinder);

      expect(rodFillOf(cylinder)).toBe(PALE);
      expect(cylinder.rod.ownColor).toBe(true);
      expect(barrelFillOf(cylinder)).toBe(NAVY);
    });

    it('hands a rod that has made no choice the barrel color it was standing in', () => {
      const { parts, cylinder } = withAStrayRodColor();
      paintCylinderMember(parts.barrel, PALE, cylinder);

      // The rod looks exactly as it did a moment ago, which is the whole of what
      // "changing one never drags the other along" means while one of them is
      // being drawn in the other's ink.
      expect(rodFillOf(cylinder)).toBe(NAVY);
      expect(cylinder.rod.ownColor).toBe(true);
      expect(barrelFillOf(cylinder)).toBe(PALE);
    });

    it('leaves a rod that has one exactly where it is', () => {
      const { parts, cylinder } = withAStrayRodColor();
      paintCylinderMember(parts.rod, TEAL, cylinder);
      paintCylinderMember(parts.barrel, PALE, cylinder);

      expect(rodFillOf(cylinder)).toBe(TEAL);
      expect(barrelFillOf(cylinder)).toBe(PALE);
    });

    it('answers the same in either order, and for both members in turn', () => {
      const first = withAStrayRodColor();
      paintCylinderMember(first.parts.rod, PALE, first.cylinder);
      paintCylinderMember(first.parts.barrel, TEAL, first.cylinder);

      const second = withAStrayRodColor();
      paintCylinderMember(second.parts.barrel, TEAL, second.cylinder);
      paintCylinderMember(second.parts.rod, PALE, second.cylinder);

      for (const both of [first, second]) {
        expect(barrelFillOf(both.cylinder)).toBe(TEAL);
        expect(rodFillOf(both.cylinder)).toBe(PALE);
      }
    });

    it('is a plain repaint for a link that is not a member', () => {
      const parts = cylinderGraph();
      const bar = new RealLink('XY', [parts.mountB, parts.mountA]);
      paintCylinderMember(bar, PALE, undefined);
      expect(bar.fill).toBe(PALE);
      expect(bar.ownColor).toBe(false);
    });
  });

  describe('the canvas is told to repaint', () => {
    it('when the flag is the whole of the change', () => {
      // Giving a rod the color it was already storing moves no fill at all, and
      // the canvas caches its skins on `paintRevision`. Without the flag bumping
      // it too, the one case where only the flag moves repainted nothing.
      const { parts, cylinder } = withAStrayRodColor();
      const before = RealLink.paintRevision;
      paintCylinderMember(parts.rod, TEAL, cylinder);
      expect(RealLink.paintRevision).toBeGreaterThan(before);
    });
  });

  describe('a welded member recolored, and then unwelded', () => {
    it('keeps the color the reader chose once the weld is split (#348)', () => {
      const { parts, cylinder } = withAStrayRodColor();
      // Welded at its mount: the rod is a leaf of a body, which takes the color.
      const body = new RealLink('body', [...parts.rod.joints]);
      const welded = { ...cylinder, rodRoot: body };
      paintCylinderMember(parts.rod, PALE, welded);
      expect(body.fill).toBe(PALE);

      // Split: the rod is its own root again and is drawn from its own record.
      expect(rodFillOf(cylinder)).toBe(PALE);
    });
  });
});

describe('cylinder-fusion', () => {
  /**
   * One body holding **both** members of one cylinder.
   *
   * Weld a ram's barrel mount to a bar, its rod mount to another, and the two
   * bars to each other, and the drawing is a rigid triangle with a ram down one
   * side. It will never move — the maintainer's own example says so — but it has
   * to draw, and drawing it means answering a question nothing else asks: what
   * draws a member when no skin is drawing one. Where such a shape is painted is
   * `cylinder-paint-order.spec.ts`.
   */

  const R = 0.15 * 25;

  /**
   * The ram's two members welded into one body, with a bar at each mount meeting
   * at an apex — the drawing the maintainer built, in miniature.
   *
   * Mirrors what `mergeLinks` leaves behind: one top-level compound holding all
   * four bars, every joint of it named on the compound (the seal included, which
   * is the joint the whole question turns on), and `rewire` carrying the slot up
   * to that compound exactly as `reconcileSlots` does.
   */
  function triangleAroundTheRam() {
    const parts = ram();
    const apex = new RevJoint('F', 5, -6);
    const barrelSide = new RealLink('AF', [parts.mountA, apex]);
    const rodSide = new RealLink('DF', [parts.mountB, apex]);
    const body = new RealLink(
      'ABCDF',
      [parts.mountA, parts.inner, parts.seal, parts.mountB, apex],
      undefined,
      undefined,
      undefined,
      [parts.barrel, barrelSide, parts.rod, rodSide]
    );
    parts.mountA.isWelded = true;
    parts.mountB.isWelded = true;
    apex.isWelded = true;
    parts.joints.push(apex);
    parts.links = [body];
    rewire(parts.joints, parts.links);
    return { parts, body, apex };
  }

  /** A cylinder record whose two members sit in the same body. */
  function bothEndsIn(body: RealLink): Cylinder {
    const parts = ram();
    return { ...cylindersIn(parts.joints)[0], barrelRoot: body, rodRoot: body };
  }

  /** What `MechanismService.tellEachBarHowItIsDrawn` leaves on the two bars. */
  function tellTheBars(cylinder: Cylinder): void {
    for (const role of ['barrel', 'rod'] as const) {
      const bar = (role === 'barrel' ? cylinder.barrel : cylinder.rod) as RealLink;
      bar.drawnByACylinderSkin = true;
      bar.skinSilhouette = memberSilhouette(cylinder, role, R);
    }
  }

  /**
   * Whether the body's drawn outline covers this point.
   *
   * A ray cast over the union's own edges, counted the way the canvas fills it:
   * an odd number of crossings is inside, so a point in a compound's hole reads
   * as outside exactly as `fill-rule="evenodd"` paints it.
   */
  function drawnOutlineCovers(link: RealLink, point: { x: number; y: number }): boolean {
    link.reComputeDPath();
    let crossings = 0;
    for (const line of link.externalLines) {
      const a = line.startPosition;
      const b = line.endPosition;
      if (a.y > point.y === b.y > point.y) continue;
      if (a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x) > point.x) crossings++;
    }
    return crossings % 2 === 1;
  }

  describe('a body draws every bar it is made of', () => {
    /** The middle of the rod, which is the bar that went missing. */
    const middleOfTheRod = (parts: ReturnType<typeof ram>) => ({
      x: (parts.seal.x + parts.mountB.x) / 2,
      y: (parts.seal.y + parts.mountB.y) / 2,
    });

    it('draws the rod as a bar when nothing resolves a cylinder there', () => {
      // The state this guards is "the body holds a rod and no skin is drawing
      // one", whatever put the drawing there. It used to be this very fixture:
      // the compound swallowed the seal, `isSlotWellFormed` said no and the
      // cylinder vanished — which turned out to be a defect rather than a state
      // (a detached bore cannot be invented back, and the URL it wrote was one
      // the decoder refuses), so a welded triangle resolves as a cylinder now.
      // Unsealing is the reachable way left to hold a rod with no skin over it,
      // and it changes no geometry, so the shape asked about is the same one.
      const { parts, body } = triangleAroundTheRam();
      parts.seal.isSealed = false;
      expect(cylindersIn(parts.joints)).toEqual([]);
      expect(drawnOutlineCovers(body, middleOfTheRod(parts))).toBe(true);
    });

    it('draws it as the skin’s silhouette when one is', () => {
      // The other answer the model could give. The body then carries the shape
      // the skin would have drawn, so the part comes out the same whichever way
      // the question about the slot is settled.
      const { parts, body } = triangleAroundTheRam();
      const fused = bothEndsIn(body);
      fused.barrel = parts.barrel;
      fused.rod = parts.rod;
      tellTheBars(fused);
      expect(drawnOutlineCovers(body, middleOfTheRod(parts))).toBe(true);
    });
  });
});

describe('cylinder-paint-order', () => {
  /**
   * Where every cylinder in a drawing is painted, and in what order (S24).
   *
   * The rule is one line per cylinder -- whatever paints its barrel, then its
   * head, then whatever paints its rod -- and everything here is that line
   * holding for every cylinder at once while bodies are shared between them. The
   * case the maintainer reported is `two rods welded into one bar`: painted per
   * cylinder, the shared body landed inside the first cylinder's stack and
   * outside the second's, so the second head came out bare black.
   */

  /** A body standing in for a member: a bar somewhere else in the drawing. */
  function bodyNamed(id: string): Link {
    return new RealLink(id, [new RevJoint(`${id}a`, 0, 0), new RevJoint(`${id}b`, 1, 1)]);
  }

  /** One drawn cylinder, with either member optionally swallowed by a body. */
  function markFor(suffix: string, roots: { barrel?: Link; rod?: Link } = {}): FusingSkin {
    const parts = ram(suffix);
    const cylinder = {
      ...cylindersIn(parts.joints)[0],
      barrelRoot: roots.barrel ?? parts.barrel,
      rodRoot: (roots.rod ?? parts.rod) as RealLink,
    };
    return { id: cylinder.seal.id, cylinder };
  }

  const keysOf = (marks: FusingSkin[], plates: { id: string; links: Link[] }[] = []) =>
    cylinderPaintOrder(marks, plates).map((step) => step.key);

  describe('the paint order of a drawing’s cylinders', () => {
    it('paints one unwelded cylinder as a single step', () => {
      // Its own three pieces are one unit: barrel, head and rod in that order
      // inside the group, where the constraint holds by construction.
      const only = markFor('');
      expect(keysOf([only])).toEqual(['cylinder:C']);
      expect(memberIsFused(cylinderPaintOrder([only]), only, 'barrel')).toBe(false);
      expect(memberIsFused(cylinderPaintOrder([only]), only, 'rod')).toBe(false);
    });

    it('puts a welded barrel’s body under the head and a welded rod’s over it', () => {
      const barrelWelded = markFor('', { barrel: bodyNamed('X') });
      expect(keysOf([barrelWelded])).toEqual(['body:X', 'cylinder:C']);

      const rodWelded = markFor('', { rod: bodyNamed('X') });
      expect(keysOf([rodWelded])).toEqual(['cylinder:C', 'body:X']);
    });

    it('paints a body holding both members of one cylinder in the rod’s place', () => {
      // The constraints contradict each other -- the body is both under and over
      // the same head -- and the barrel's is the one that gives: a barrel painted
      // over its head is a cue dimmed, a rod painted under one is a cue deleted.
      const both = bodyNamed('X');
      const mark = markFor('', { barrel: both, rod: both });
      expect(keysOf([mark])).toEqual(['cylinder:C', 'body:X']);
      // And neither member paints itself beside it.
      const steps = cylinderPaintOrder([mark]);
      expect(memberIsFused(steps, mark, 'barrel')).toBe(true);
      expect(memberIsFused(steps, mark, 'rod')).toBe(true);
      expect(steps[1].fused!.members.map((held) => held.role).sort()).toEqual(['barrel', 'rod']);
    });

    it('paints two rods welded into one bar after both heads', () => {
      // The reported scene. Both heads are painted before the body their rods are
      // in, so both read as the same darker band -- which is what said, before,
      // that one of the two was bare black.
      const bar = bodyNamed('X');
      const first = markFor('1', { rod: bar });
      const second = markFor('2', { rod: bar });
      expect(keysOf([first, second])).toEqual(['cylinder:C1', 'cylinder:C2', 'body:X']);
    });

    it('paints two barrels welded into one bracket before both heads', () => {
      const bracket = bodyNamed('X');
      const first = markFor('1', { barrel: bracket });
      const second = markFor('2', { barrel: bracket });
      expect(keysOf([first, second])).toEqual(['body:X', 'cylinder:C1', 'cylinder:C2']);
    });

    it('paints a chain as head, shared body, head', () => {
      // One cylinder's rod mount welded to the next one's barrel mount. The body
      // holds a rod and a barrel and there is exactly one place for it.
      const shared = bodyNamed('X');
      const boom = markFor('1', { rod: shared });
      const stick = markFor('2', { barrel: shared });
      expect(keysOf([boom, stick])).toEqual(['cylinder:C1', 'body:X', 'cylinder:C2']);
    });

    it('breaks a cycle at a barrel and never at a rod', () => {
      // Body X holds cylinder 1's rod and cylinder 2's barrel; body Y holds the
      // other two. Nothing satisfies all four constraints, so one barrel is
      // given up -- and both rods are still painted over their own heads.
      const x = bodyNamed('X');
      const y = bodyNamed('Y');
      const first = markFor('1', { barrel: y, rod: x });
      const second = markFor('2', { barrel: x, rod: y });
      const order = keysOf([first, second]);
      expect(order).toEqual(['cylinder:C2', 'body:Y', 'cylinder:C1', 'body:X']);
      // Both rods over their heads: C1 before X, C2 before Y.
      expect(order.indexOf('cylinder:C1')).toBeLessThan(order.indexOf('body:X'));
      expect(order.indexOf('cylinder:C2')).toBeLessThan(order.indexOf('body:Y'));
    });

    it('paints a plate holding a rod above that rod’s head', () => {
      // A Slide at a rod's end joint fuses the rod into the slider's weld plate,
      // and the plate stands where the rod stands (decision S18).
      const mark = markFor('');
      const rod = mark.cylinder.rod;
      const plate = { id: 'P', links: [rod as Link] };
      expect(keysOf([mark], [plate])).toEqual(['cylinder:C', 'plate:P']);
      expect(memberIsFused(cylinderPaintOrder([mark], [plate]), mark, 'rod')).toBe(true);
    });

    it('gives the same order whatever order the marks arrive in', () => {
      // DOM order is what `@for` tracks and what a hit test reads, so it has to
      // be a function of the drawing rather than of the list the canvas built.
      const bar = bodyNamed('X');
      const bracket = bodyNamed('W');
      const marks = [
        markFor('1', { rod: bar }),
        markFor('2', { rod: bar }),
        markFor('3', { barrel: bracket }),
      ];
      const forwards = keysOf(marks);
      expect(forwards).toEqual(keysOf([...marks].reverse()));
      expect(forwards).toEqual(keysOf([marks[1], marks[2], marks[0]]));
    });
  });
});
