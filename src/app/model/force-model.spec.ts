import './joint';
import { SettingsService } from '../services/settings.service';
import { Coord } from './coord';
import { Force } from './force';
import { anchorBodiesOf, anchorIsOnLink, constrainForceAnchor } from './force-anchor';
import { anchorToWrite, renameAnchors } from './force-anchor-name';
import { carryForce, frameTurn } from './force-carry';
import { forceAngleGuide, forceFrameAngle, forceFrameDirection } from './force-frame';
import {
  forceOffRefusedJoint,
  holdOffJoint,
  refuseForceOnJoint,
  refusedJointAt,
} from './force-on-joint';
import { PrisJoint, RevJoint } from './joint';
import { RealLink } from './link';

describe('force-frame', () => {
  describe('force frame drawing', () => {
    const make = () =>
      new Force(
        'F1',
        new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 2, 2)]),
        new Coord(1, 1),
        new Coord(1, 3),
        true
      );
    it('measures a local angle from the body and a global angle from the grid', () => {
      const force = make();
      expect(forceFrameDirection(force)).toBeCloseTo(Math.PI / 4);
      const guide = forceAngleGuide(force, 1);
      expect(guide.axis.x - guide.at.x).toBeCloseTo(guide.axis.y - guide.at.y);
      force.setLocal(false);
      expect(forceFrameDirection(force)).toBeCloseTo(Math.PI / 2);
      expect(forceAngleGuide(force, 1).axis.y).toBe(1);
    });
    it('aligns the local datum to live geometry even when an imported angle is stale', () => {
      const force = make();
      force.link.angleRad = Math.PI / 3;
      force.link.joints[1].y = 0.5;
      expect(forceFrameAngle(force)).toBeCloseTo(Math.atan2(0.5, 2));
    });
    it('flips the physical guide without moving the anchor and leaves room for its mark', () => {
      const force = make();
      force.flipForce();
      expect(forceFrameDirection(force)).toBeCloseTo((-3 * Math.PI) / 4);
      expect(force.startCoord).toEqual(new Coord(1, 1));
      expect(force.endCoord).toEqual(new Coord(1, 3));
      const tip = force.forceArrow.split(' ').slice(1, 3).map(Number);
      expect(tip[1]).toBeCloseTo(1 + force.visualWidth * SettingsService.objectScale);
    });
  });
});

describe('force-anchor-name', () => {
  function bar(id: string, from: RevJoint, to: RevJoint): RealLink {
    return new RealLink(id, [from, to]);
  }

  function forceOn(link: RealLink, anchoredTo?: string): Force {
    const force = new Force('F1', link, new Coord(0.5, 0), new Coord(0.5, 1), false, true, 1);
    force.anchoredTo = anchoredTo;
    return force;
  }

  describe('force anchor names', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 1, 0);
    const c = new RevJoint('C', 2, 0);

    it('follows a rename of the bar a force remembers, and leaves the others alone', () => {
      const ab = bar('AB', a, b);
      const moved = forceOn(ab, 'CD');
      const other = forceOn(ab, 'AB');

      renameAnchors([moved, other], 'CD', 'BC');

      expect(moved.anchoredTo).toBe('BC');
      expect(other.anchoredTo).toBe('AB');
    });

    it('writes the remembered member while a welded body still holds it', () => {
      const ab = bar('AB', a, b);
      const bc = bar('BC', b, c);
      const abc = new RealLink('ABC', [a, b, c]);
      abc.subset = [ab, bc];

      expect(anchorToWrite(forceOn(abc, 'BC'), [abc])).toBe('BC');
    });

    it('writes the body that carries the force when the remembered bar is gone', () => {
      const ab = bar('AB', a, b);
      const bc = bar('BC', b, c);
      const abc = new RealLink('ABC', [a, b, c]);
      abc.subset = [ab, bc];

      expect(anchorToWrite(forceOn(abc, 'CD'), [abc])).toBe('ABC');
      expect(anchorToWrite(forceOn(ab), [ab])).toBe('AB');
    });
  });
});

describe('force-carry', () => {
  function forceOn(local: boolean, end = new Coord(1, 1)): Force {
    const link = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 2, 0)]);
    return new Force('F1', link, new Coord(1, 0), end, local, true, 6);
  }

  describe('carrying a force with its body', () => {
    it('moves a Grid force’s point and keeps its bearing, arrow and magnitude', () => {
      const force = forceOn(false);
      carryForce(force, { x: 5, y: 5 }, { x: 0, y: 1 }, Math.PI / 2);
      expect([force.startCoord.x, force.startCoord.y]).toEqual([5, 5]);
      expect(force.endCoord.x).toBeCloseTo(5, 12);
      expect(force.endCoord.y).toBeCloseTo(6, 12);
      expect(force.angleRad).toBeCloseTo(Math.PI / 2, 12);
      expect(force.mag).toBe(6);
    });

    it('turns a Local force by however far its link turned, keeping its arrow’s length', () => {
      const force = forceOn(true);
      carryForce(force, { x: 5, y: 5 }, { x: 0, y: 1 }, Math.PI / 2);
      expect(force.endCoord.x).toBeCloseTo(4, 12);
      expect(force.endCoord.y).toBeCloseTo(5, 12);
      expect(force.angleRad).toBeCloseTo(Math.PI, 12);
      expect(force.mag).toBe(6);
    });

    it('turns the stored direction of a Local force whose arrow has no length', () => {
      const force = forceOn(true);
      force.moveDirectionHandle(new Coord(1, 0));
      carryForce(force, { x: 2, y: 0 }, { x: 0, y: 0 }, Math.PI / 2);
      expect(force.angleRad).toBeCloseTo(Math.PI, 12);
      // Still no arrow: the turn is the stored direction's, not a new handle's.
      expect([force.endCoord.x, force.endCoord.y]).toEqual([2, 0]);
    });

    it('adds a replayed turn to the direction it began at, not to the last move’s', () => {
      // A group drag replays one snapshot on every pointer move, each with the
      // whole turn so far. Read off the force, a collapsed arrow's direction
      // already held the last move's turn, and the next added it again.
      const force = forceOn(true);
      force.moveDirectionHandle(new Coord(1, 0));
      const began = force.angleRad;
      carryForce(force, { x: 1, y: 0 }, { x: 0, y: 0 }, 0.25, began);
      carryForce(force, { x: 1, y: 0 }, { x: 0, y: 0 }, 0.5, began);
      expect(force.angleRad).toBeCloseTo(began + 0.5, 12);
    });

    it('turns a collapsed Local force even when the move leaves its tip a rounding error away', () => {
      // A bar from (0, 0) to (4, 0) turned 90 degrees about its middle sends the
      // anchor at (0.13, 0) to (2, -1.87). Moved by the same step, the tip lands
      // 2.2e-16 from it, which is not a collapsed arrow any more.
      const link = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 4, 0)]);
      const force = new Force('F1', link, new Coord(0.13, 0), new Coord(0.13, 1), true, true, 6);
      force.moveDirectionHandle(new Coord(0.13, 0));
      const began = force.angleRad;
      const at = {
        x: 2 + (0.13 - 2) * Math.cos(Math.PI / 2),
        y: (0.13 - 2) * Math.sin(Math.PI / 2),
      };
      carryForce(force, at, { x: 0, y: 0 }, Math.PI / 2, began);
      expect(force.angleRad).toBeCloseTo(began + Math.PI / 2, 12);
      expect([force.endCoord.x, force.endCoord.y]).toEqual([
        force.startCoord.x,
        force.startCoord.y,
      ]);
    });

    it('says how far a frame turned, the short way round', () => {
      const turn = frameTurn(
        [
          { x: 0, y: 0 },
          { x: -1, y: 0.01 },
        ],
        [
          { x: 0, y: 0 },
          { x: -1, y: -0.01 },
        ]
      );
      expect(turn).toBeCloseTo(0.02, 3);
    });
  });
});

describe('force-anchor', () => {
  const bar = () => new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 4, 0)]);
  const plate = () =>
    new RealLink('ABC', [
      new RevJoint('A', 0, 0),
      new RevJoint('B', 4, 0),
      new RevJoint('C', 0, 3),
    ]);
  const boom = () =>
    new RealLink('ABC', [
      new RevJoint('A', 0, 0),
      new RevJoint('B', 2, 0),
      new RevJoint('C', 5, 0),
    ]);
  const compound = () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4, 0);
    const c = new RevJoint('C', 4, 3);
    const first = new RealLink('AB', [a, b]);
    const second = new RealLink('BC', [b, c]);
    return new RealLink('ABC', [a, b, c], undefined, undefined, undefined, [first, second]);
  };

  describe('where a force may be anchored on a link', () => {
    it('holds a bar’s anchor to the line between its two joints', () => {
      const at = constrainForceAnchor(bar(), { x: 1, y: 2 }, 0);
      expect(at.x).toBeCloseTo(1, 9);
      expect(at.y).toBeCloseTo(0, 9);
      // And not past either end.
      expect(constrainForceAnchor(bar(), { x: 7, y: 0 }, 0).x).toBeCloseTo(4, 9);
    });

    it('lets a plate’s anchor go anywhere inside the triangle its joints make', () => {
      const inside = constrainForceAnchor(plate(), { x: 1, y: 1 }, 0);
      expect(inside.x).toBeCloseTo(1, 9);
      expect(inside.y).toBeCloseTo(1, 9);
      expect(anchorIsOnLink(plate(), { x: 1, y: 1 }, 1e-9)).toBe(true);
    });

    it('keeps a plate’s anchor short of its drawn edge, on the line between two joints', () => {
      // Out past the hypotenuse, where the drawn plate still has some width.
      const kept = constrainForceAnchor(plate(), { x: 3, y: 3 }, 0);
      expect(anchorIsOnLink(plate(), kept, 1e-9)).toBe(true);
      // On the hypotenuse 3x + 4y = 12.
      expect(3 * kept.x + 4 * kept.y).toBeCloseTo(12, 6);
      expect(anchorIsOnLink(plate(), { x: 3, y: 3 }, 1e-9)).toBe(false);
    });

    it('draws an anchor near the line between two joints onto that line, when asked', () => {
      // Just above the base, inside the plate: free it stays, snapping it lands.
      const free = constrainForceAnchor(plate(), { x: 2, y: 0.1 }, 0);
      expect(free.y).toBeCloseTo(0.1, 9);
      const snapped = constrainForceAnchor(plate(), { x: 2, y: 0.1 }, 0.2);
      expect(snapped.y).toBeCloseTo(0, 9);
      expect(snapped.x).toBeCloseTo(2, 9);
      // Beyond the snap distance it is left where it is.
      expect(constrainForceAnchor(plate(), { x: 2, y: 0.5 }, 0.2).y).toBeCloseTo(0.5, 9);
    });

    it('treats a boom whose three joints lie on one line as the bar between its ends', () => {
      const at = constrainForceAnchor(boom(), { x: 3.5, y: 1 }, 0);
      expect(at.x).toBeCloseTo(3.5, 9);
      expect(at.y).toBeCloseTo(0, 9);
      expect(constrainForceAnchor(boom(), { x: 9, y: 0 }, 0).x).toBeCloseTo(5, 9);
    });

    it('keeps a compound’s anchor on one of its bars, not in the corner between them', () => {
      const welded = compound();
      expect(anchorBodiesOf(welded)).toHaveLength(2);
      // The corner the two bars enclose, inside their triangle: on a plate it
      // would stay, but this is two bars welded at a right angle.
      const at = constrainForceAnchor(welded, { x: 3, y: 0.5 }, 0);
      expect(anchorIsOnLink(welded, at, 1e-9)).toBe(true);
      expect(at.y === 0 || at.x === 4).toBe(true);
      expect(anchorIsOnLink(welded, { x: 3, y: 0.5 }, 1e-9)).toBe(false);
    });

    it('says a lone anchor has left its link once a joint is dragged out from under it', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0);
      const c = new RevJoint('C', 0, 3);
      const link = new RealLink('ABC', [a, b, c]);
      expect(anchorIsOnLink(link, { x: 1, y: 1 }, 1e-9)).toBe(true);
      c.y = 0.5;
      expect(anchorIsOnLink(link, { x: 1, y: 1 }, 1e-9)).toBe(false);
      const kept = constrainForceAnchor(link, { x: 1, y: 1 }, 0);
      expect(anchorIsOnLink(link, kept, 1e-9)).toBe(true);
    });
  });
});

describe('force-on-joint', () => {
  /** A link through `joints`, listed on each of them, as the drawing keeps it. */
  function wire(id: string, joints: RevJoint[]): RealLink {
    const link = new RealLink(id, joints);
    joints.forEach((joint) => joint.links.push(link));
    return link;
  }

  describe('which joints a force may sit on', () => {
    it('lets a force sit on a tracer point, a joint on one link and nothing else', () => {
      const a = new RevJoint('A', 0, 0);
      const t = new RevJoint('T', 4, 0);
      wire('AT', [a, t]);
      expect(refuseForceOnJoint(t)).toBeUndefined();
    });

    it('refuses a joint two links meet at', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0);
      const c = new RevJoint('C', 4, 3);
      wire('AB', [a, b]);
      wire('BC', [b, c]);
      expect(refuseForceOnJoint(b)?.code).toBe('shared');
    });

    // Issue #138: the ground is a second body, so a grounded pin on one link
    // is as ambiguous as one two links share. An input is grounded too.
    it('refuses a grounded joint, input or not, even on one link', () => {
      const o = new RevJoint('O', 0, 0, false, true);
      const driven = new RevJoint('A', 0, 0, true, true);
      wire('OT', [o, new RevJoint('T', 4, 0)]);
      wire('AB', [driven, new RevJoint('B', 4, 0)]);
      expect(refuseForceOnJoint(o)?.code).toBe('grounded');
      expect(refuseForceOnJoint(driven)?.code).toBe('grounded');
    });

    it('refuses a slider, whose slot is the second body', () => {
      const c = new PrisJoint('C', 0, 0);
      c.links.push(new RealLink('BC', [new RevJoint('B', 0, 3), c]));
      expect(refuseForceOnJoint(c)?.code).toBe('slider');
    });

    it('allows the joints of one welded body, which are on one link', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0);
      const c = new RevJoint('C', 4, 3);
      const first = new RealLink('AB', [a, b]);
      const second = new RealLink('BC', [b, c]);
      const compound = new RealLink('ABC', [a, b, c], undefined, undefined, undefined, [
        first,
        second,
      ]);
      [a, b, c].forEach((joint) => joint.links.push(compound));
      b.isWelded = true;
      expect(refuseForceOnJoint(b)).toBeUndefined();
    });
  });

  describe('moving a force off a joint that refuses it', () => {
    function crane() {
      const o = new RevJoint('O', 0, 0, false, true);
      const t = new RevJoint('T', 4, 0);
      const boom = wire('OT', [o, t]);
      return { o, t, boom };
    }

    it('finds the refused joint a point is on, and ignores a tracer point', () => {
      const { o, boom } = crane();
      expect(refusedJointAt(boom, { x: 0.01, y: 0 }, 0.1)).toBe(o);
      expect(refusedJointAt(boom, { x: 4, y: 0 }, 0.1)).toBeUndefined();
      expect(refusedJointAt(boom, { x: 2, y: 0 }, 0.1)).toBeUndefined();
    });

    it('moves the force along its bar, toward the other end, by the margin', () => {
      const { o, boom } = crane();
      const off = forceOffRefusedJoint(boom, { x: 0, y: 0 }, 0.1, 0.5);
      expect(off?.joint).toBe(o);
      expect(off?.to.x).toBeCloseTo(0.5, 9);
      expect(off?.to.y).toBeCloseTo(0, 9);
    });

    it('never carries the load past the middle of a short bar', () => {
      const { boom } = crane();
      const off = forceOffRefusedJoint(boom, { x: 0, y: 0 }, 0.1, 10);
      expect(off?.to.x).toBeCloseTo(2, 9);
    });

    // The derrick crane's luffing pin is halfway along its boom, where the
    // boom's middle is the pin itself and gives no direction to move in.
    it('moves a load off a pin halfway along a boom to the side it came from', () => {
      const o = new RevJoint('O', 0, 0, false, true);
      const c = new RevJoint('C', 3, 0);
      const t = new RevJoint('T', 6, 0);
      const boom = wire('OCT', [o, c, t]);
      wire('CK', [c, new RevJoint('K', 3, -2)]);
      expect(holdOffJoint(boom, c, { x: 3.01, y: 0 }, 0.5).x).toBeCloseTo(3.5, 9);
      expect(holdOffJoint(boom, c, { x: 2.99, y: 0 }, 0.5).x).toBeCloseTo(2.5, 9);
      expect(forceOffRefusedJoint(boom, { x: 3, y: 0 }, 0.1, 0.5)?.joint).toBe(c);
    });

    it('leaves a force alone that is already off the joint', () => {
      const { boom } = crane();
      expect(forceOffRefusedJoint(boom, { x: 2, y: 0 }, 0.1, 0.5)).toBeUndefined();
    });

    it('moves a force on a plate’s corner into the plate', () => {
      const a = new RevJoint('A', 0, 0, false, true);
      const plate = wire('ABC', [a, new RevJoint('B', 4, 0), new RevJoint('C', 0, 4)]);
      const to = holdOffJoint(plate, a, { x: 0, y: 0 }, 0.5);
      expect(Math.hypot(to.x, to.y)).toBeCloseTo(0.5, 9);
      expect(to.x).toBeGreaterThan(0);
      expect(to.y).toBeGreaterThan(0);
    });
  });
});

describe('force', () => {
  describe('Force', () => {
    function makeForce(
      start = new Coord(0, 0),
      end = new Coord(2, 0),
      local = false,
      outward = true,
      magnitude = 10
    ): Force {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 2, 0);
      return new Force('F1', new RealLink('AB', [a, b]), start, end, local, outward, magnitude);
    }

    it('joins the shaft to the triangle base for both arrow senses and rotated forces', () => {
      for (const angle of [0, Math.PI / 3, -2.3]) {
        for (const outward of [true, false]) {
          const force = makeForce(
            new Coord(0, 0),
            new Coord(500 * Math.cos(angle), 500 * Math.sin(angle)),
            false,
            outward
          );
          const points = force.forceArrow.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
          const shaft = force.forceLine.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
          expect(shaft[2]).toBeCloseTo((points[2] + points[4]) / 2);
          expect(shaft[3]).toBeCloseTo((points[3] + points[5]) / 2);
        }
      }
    });

    it('keeps magnitude and direction as the canonical physical vector', () => {
      const force = makeForce();
      expect(force.xComp).toBeCloseTo(10, 12);
      expect(force.yComp).toBeCloseTo(0, 12);

      force.setDirectionRadians(Math.PI / 2);
      expect(force.mag).toBe(10);
      expect(force.xComp).toBeCloseTo(0, 12);
      expect(force.yComp).toBeCloseTo(10, 12);

      force.setComponents(3, 4);
      expect(force.mag).toBe(5);
      expect(force.angleRad).toBeCloseTo(Math.atan2(4, 3), 12);
      expect(force.xComp).toBeCloseTo(3, 12);
      expect(force.yComp).toBeCloseTo(4, 12);
    });

    it('preserves direction for zero magnitude and rejects invalid magnitude values', () => {
      const force = makeForce();
      force.setDirectionRadians(Math.PI / 3);
      force.setComponents(0, 0);
      expect(force.mag).toBe(0);
      expect(force.angleRad).toBeCloseTo(Math.PI / 3, 12);
      expect(force.xComp).toBeCloseTo(0, 12);
      expect(force.yComp).toBeCloseTo(0, 12);

      force.setMagnitude(-5);
      expect(force.mag).toBe(0);
      force.setMagnitude(Number.NaN);
      expect(force.mag).toBe(0);
    });

    it('moves the application point without changing the physical vector', () => {
      const force = makeForce();
      const originalHandle = force.endCoord.clone().subtract(force.startCoord);
      force.moveAnchor(new Coord(5, 6));
      expect(force.startCoord).toEqual(new Coord(5, 6));
      expect(force.endCoord.clone().subtract(force.startCoord)).toEqual(originalHandle);
      expect(force.mag).toBe(10);
      expect(force.angleRad).toBeCloseTo(0, 12);
    });

    it('uses the direction handle only for angle and reverses atomically', () => {
      const force = makeForce();
      force.moveDirectionHandle(new Coord(0, 5));
      expect(force.mag).toBe(10);
      expect(force.angleRad).toBeCloseTo(Math.PI / 2, 12);

      force.reverseDirection();
      expect(force.mag).toBe(10);
      expect(force.angleRad).toBeCloseTo(-Math.PI / 2, 12);
      expect(force.xComp).toBeCloseTo(0, 12);
      expect(force.yComp).toBeCloseTo(-10, 12);
    });

    it('preserves inward arrows and their physical vector', () => {
      const force = makeForce(new Coord(0, 0), new Coord(100, 0), true, false, 2);
      expect(force.arrowOutward).toBe(false);
      expect(force.endCoord).toEqual(new Coord(100, 0));
      expect(Math.abs(force.angleRad)).toBeCloseTo(Math.PI, 12);
      expect(force.xComp).toBeCloseTo(-2, 12);
    });

    it('flips in place, reverses the load, and keeps the application point', () => {
      const force = makeForce(new Coord(1, 0), new Coord(1, 3));
      const before = force.forceArrow;
      force.flipForce();
      expect(force.startCoord).toEqual(new Coord(1, 0));
      expect(force.endCoord).toEqual(new Coord(1, 3));
      expect(force.tailCoord).toEqual(force.endCoord);
      expect(force.yComp).toBeCloseTo(-10);
      expect(force.forceArrow).not.toBe(before);
      force.updateInternalValues();
      expect(force.yComp).toBeCloseTo(-10);
      force.setDirectionRadians(0);
      expect(force.xComp).toBeCloseTo(10);
      expect(force.endCoord.x).toBeCloseTo(-2);
      force.moveDirectionHandle(new Coord(1, 2));
      expect(force.yComp).toBeCloseTo(-10);
      force.flipForce();
      expect(force.yComp).toBeCloseTo(10);
    });

    it('uses a stable default width for one force and bounded relative widths for several', () => {
      const loneForce = makeForce(undefined, undefined, false, true, 1000);
      Force.normalizeVisualWidths([loneForce]);
      expect(loneForce.visualWidth).toBe(Force.DEFAULT_VISUAL_WIDTH);

      const small = makeForce(undefined, undefined, false, true, 1);
      const medium = makeForce(undefined, undefined, false, true, 10);
      const large = makeForce(undefined, undefined, false, true, 100);
      Force.normalizeVisualWidths([small, medium, large]);

      expect(small.visualWidth).toBe(Force.MIN_VISUAL_WIDTH);
      expect(medium.visualWidth).toBeCloseTo(Force.DEFAULT_VISUAL_WIDTH, 12);
      expect(large.visualWidth).toBe(Force.MAX_VISUAL_WIDTH);
      expect(large.visualWidth / small.visualWidth).toBeLessThanOrEqual(2);
      expect(small.forceArrow).not.toBe('');
      expect(large.forceArrow).not.toBe('');
    });

    it('does not exaggerate small magnitude differences between multiple forces', () => {
      const first = makeForce(undefined, undefined, false, true, 1);
      const second = makeForce(undefined, undefined, false, true, 1.1);
      Force.normalizeVisualWidths([first, second]);

      expect(second.visualWidth).toBeGreaterThan(first.visualWidth);
      expect(second.visualWidth / first.visualWidth).toBeLessThan(1.05);
    });
  });
});
