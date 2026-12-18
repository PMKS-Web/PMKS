import './joint';
import { TEMPLATE_CARDS } from '../component/MODALS/templates/template-catalog';
import { formatRowReading, readsAtTwoDecimals, widestReading } from './analysis-series';
import { describeError } from './analytics-events';
import { Coord } from './coord';
import { HEAD_CLEARANCE_R, cylinderHeadHalf, cylinderSpanLayoutFrom } from './cylinder';
import { EventQueue } from './event-queue';
import { Force } from './force';
import { groupTransformRefusal } from './group-transform-refusal';
import { holdChips } from './hold-chips';
import { PrisJoint, RevJoint } from './joint';
import { RealLink } from './link';
import { frozenJointIds, locksHolding } from './lock-set';
import { MOST_MACHINES } from './mechanism/mechanism-partition';
import { MODEL_SCALE } from './render-scale';
import {
  aggregateCommonValue,
  getsSelectionBox,
  isAdditiveSelectionGesture,
  partRef,
  resolveSelectedParts,
  samePartRef,
} from './selection';
import { selectionCount } from './selection-count';
import { anglesTurnedSince, refuseMovingStart } from './start-move-refusal';
import { WHATS_NEW } from './whats-new';

describe('selection', () => {
  describe('typed part selection', () => {
    it('keeps a joint and link with the same id distinct', () => {
      const joint = new RevJoint('A', 0, 0);
      const other = new RevJoint('B', 1, 0);
      const link = new RealLink('A', [joint, other]);

      expect(partRef(joint)).toEqual({ kind: 'joint', id: 'A' });
      expect(partRef(link)).toEqual({ kind: 'link', id: 'A' });
      expect(samePartRef(partRef(joint), partRef(link))).toBe(false);
    });

    it('resolves compound leaves as selectable links', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 1, 0);
      const c = new RevJoint('C', 2, 0);
      const ab = new RealLink('AB', [a, b]);
      const bc = new RealLink('BC', [b, c]);
      const compound = new RealLink('ABC', [a, b, c], 0, 0, undefined, [ab, bc]);

      expect(resolveSelectedParts([{ kind: 'link', id: 'BC' }], [a, b, c], [compound])).toEqual([
        bc,
      ]);
    });
  });

  describe('additive selection modifier', () => {
    it('uses Command on macOS and leaves Control-click to the context menu', () => {
      expect(isAdditiveSelectionGesture({ ctrlKey: true, metaKey: false }, 'MacIntel')).toBe(false);
      expect(isAdditiveSelectionGesture({ ctrlKey: false, metaKey: true }, 'MacIntel')).toBe(true);
    });

    it('uses Control on Windows and Linux', () => {
      expect(isAdditiveSelectionGesture({ ctrlKey: true, metaKey: false }, 'Win32')).toBe(true);
      expect(isAdditiveSelectionGesture({ ctrlKey: true, metaKey: false }, 'Linux x86_64')).toBe(
        true
      );
    });
  });

  describe('common-value aggregation', () => {
    it('reports a common value when every selected item agrees', () => {
      expect(aggregateCommonValue([4, 4, 4])).toEqual({ kind: 'common', value: 4 });
    });

    it('reports Mixed when selected values differ', () => {
      expect(aggregateCommonValue([4, 5])).toEqual({ kind: 'mixed' });
    });

    it('accepts a caller-supplied equality rule for numeric display tolerances', () => {
      const aggregate = aggregateCommonValue(
        [1, 1 + 1e-10],
        (left, right) => Math.abs(left - right) < 1e-8
      );

      expect(aggregate).toEqual({ kind: 'common', value: 1 });
    });

    it('distinguishes no applicable values from a mixed value', () => {
      expect(aggregateCommonValue([])).toEqual({ kind: 'empty' });
    });
  });

  describe('getsSelectionBox', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 1, 0);
    const ab = new RealLink('AB', [a, b]);

    it('boxes two parts, and one link only when Cmd/Ctrl picked it', () => {
      expect(getsSelectionBox([a, b], false)).toBe(true);
      expect(getsSelectionBox([ab], true)).toBe(true);
      expect(getsSelectionBox([ab], false)).toBe(false);
    });

    it('never boxes a lone joint or nothing', () => {
      expect(getsSelectionBox([a], true)).toBe(false);
      expect(getsSelectionBox([], true)).toBe(false);
    });
  });
});

describe('selection-count', () => {
  // Read with ordinary spaces; the no-break space is checked on its own below.
  const said = (...args: Parameters<typeof selectionCount>) =>
    selectionCount(...args).replace(/\u00a0/g, ' ');

  describe('selectionCount', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 1, 0);
    const link = new RealLink('AB', [a, b]);
    const force = new Force('F1', link, new Coord(0, 0), new Coord(0, 1));

    it('names one kind on its own', () => {
      expect(said([a, b])).toBe('2 joints');
    });

    it('joins two kinds with "and"', () => {
      expect(said([a, link])).toBe('1 joint and 1 link');
    });

    it('lists three kinds as a sentence, with no separator dots', () => {
      expect(said([a, b, link, force])).toBe('2 joints, 1 link, and 1 force');
    });

    it('keeps each count on the same line as its noun', () => {
      expect(selectionCount([a, link])).toBe('1\u00a0joint and 1\u00a0link');
    });

    it('capitalizes the nouns, and only the nouns, for a title', () => {
      expect(said([a, link, force], 'title')).toBe('1 Joint, 1 Link, and 1 Force');
    });
  });
});

describe('group-transform-refusal', () => {
  describe('groupTransformRefusal', () => {
    it('names the Lock when no hold is in the way', () => {
      expect(
        groupTransformRefusal({ applied: false, lockedJointIds: ['A', 'B'] }, 'translate').key
      ).toBe('selection.transform-locked');
    });

    it('names the hold for a turn or a resize', () => {
      const ab = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 1, 0)]);
      ab.hold = 'angle';
      const refused = groupTransformRefusal(
        {
          applied: false,
          lockedJointIds: [],
          reason: 'held',
          brokenHolds: [{ link: ab, values: ['angle'] }],
        },
        'rotate'
      );
      expect(refused.key).toBe('selection.transform-held');
    });
  });
});

describe('start-move-refusal', () => {
  /**
   * Which fixed values moving a machine's start would change.
   *
   * Only an angle can be turned by the motion, and only one whose bar points
   * somewhere else now than at the start: a parallelogram's coupler keeps its
   * bearing all the way round, so promoting any pose leaves its angle alone.
   */
  describe('moving the start past a fixed value', () => {
    function bar(id: string, from: [number, number], to: [number, number]): RealLink {
      return new RealLink(id, [new RevJoint(id[0], ...from), new RevJoint(id[1], ...to)]);
    }

    it('names a fixed angle the pose on screen has turned', () => {
      const crank = bar('AB', [0, 0], [0, 1]);
      crank.hold = 'angle';
      const start = [new RevJoint('A', 0, 0), new RevJoint('B', 1, 0)];

      expect(anglesTurnedSince(holdChips([crank], []), start).map((chip) => chip.id)).toEqual([
        'AB',
      ]);
    });

    it('passes an angle that kept its bearing, however far the bar has moved', () => {
      const coupler = bar('BC', [1, 1], [5, 1]);
      coupler.hold = 'angle';
      const start = [new RevJoint('B', 0, 2), new RevJoint('C', 4, 2)];

      expect(anglesTurnedSince(holdChips([coupler], []), start)).toEqual([]);
    });

    it('never names a length, which no pose can change', () => {
      const rocker = bar('CD', [0, 0], [0, 4]);
      rocker.hold = 'length';
      const start = [new RevJoint('C', 0, 0), new RevJoint('D', 4, 0)];

      expect(anglesTurnedSince(holdChips([rocker], []), start)).toEqual([]);
    });

    it('says nothing when nothing is turned, and names every bar that is', () => {
      const one = bar('AB', [0, 0], [0, 1]);
      const two = bar('CD', [0, 0], [0, 1]);
      one.hold = 'angle';
      two.hold = 'angle';

      expect(refuseMovingStart([])).toBeUndefined();
      const refused = refuseMovingStart([one, two]);
      expect(refused).toBeDefined();
      expect(refused!.long).toContain('AB');
      expect(refused!.long).toContain('CD');
    });
  });
});

describe('lock-set', () => {
  const S = MODEL_SCALE;

  /**
   * What a Lock mark holds still is a set of joints, and this file pins the
   * translation: marks spread along consequence, not membership. The directed
   * cases — a mount that stays free while an interior joint seals the part, a
   * floating slider that holds its own place without holding its channel — are
   * exactly the ones a symmetric "traveling group" closure gets wrong.
   */

  function fourBar() {
    const a = new RevJoint('A', 0, 0, true, true);
    const b = new RevJoint('B', 0, 2 * S);
    const c = new RevJoint('C', 3 * S, 2 * S);
    const d = new RevJoint('D', 3 * S, 0, false, true);
    const ab = new RealLink('AB', [a, b], 1, 1);
    const bc = new RealLink('BC', [b, c], 1, 1);
    const cd = new RealLink('CD', [c, d], 1, 1);
    [a, b].forEach((joint) => joint.links.push(ab));
    [b, c].forEach((joint) => joint.links.push(bc));
    [c, d].forEach((joint) => joint.links.push(cd));
    return { joints: [a, b, c, d], links: [ab, bc, cd], a, b, c, d, ab, bc, cd };
  }

  /**
   * The sealed-cylinder shape url-sealed-cylinder.spec builds, minus the codec.
   *
   * Four joints, not five: C is the slider the rod hangs on. It was a coincident
   * pin and a prismatic joint joined by a zero-length block until Stage 1 of
   * `docs/joint-type-and-cylinder-plan.md`.
   */
  function sealedCylinder() {
    const angle = 0.31;
    const at = (along: number) =>
      new Coord(along * Math.cos(angle) * S, along * Math.sin(angle) * S);
    const CLEARANCE = HEAD_CLEARANCE_R * 0.15;
    const { stroke } = cylinderSpanLayoutFrom(8, 0.5, 0.15);
    const HEAD_HALF = cylinderHeadHalf(stroke + CLEARANCE, 0.15);
    const buried = -4 + stroke + CLEARANCE;
    const pinAlong = -4 + CLEARANCE + HEAD_HALF + stroke * 0.5;

    const a = new RevJoint('A', at(-4).x, at(-4).y, false, true);
    const b = new RevJoint('B', at(buried).x, at(buried).y);
    const c = new PrisJoint('C', at(pinAlong).x, at(pinAlong).y);
    const d = new RevJoint('D', at(4).x, at(4).y);
    c.isSealed = true;
    c.rotates = false;

    const barrel = new RealLink('AB', [a, b], 1, 1);
    const rod = new RealLink('CD', [c, d], 1, 1);
    [a, b].forEach((joint) => joint.links.push(barrel));
    [c, d].forEach((joint) => joint.links.push(rod));
    c.slideOn(barrel, a, b);

    return {
      joints: [a, b, c, d],
      links: [barrel, rod],
      mountA: a,
      buried: b,
      slider: c,
      mountD: d,
    };
  }

  describe('what a Lock mark holds still', () => {
    it('a locked joint holds itself and nothing else', () => {
      const { joints, links, b } = fourBar();
      b.locked = true;

      expect(frozenJointIds(joints, links)).toEqual(new Set(['B']));
    });

    it('one lock layer: freeing one joint of a marked pair frees exactly it', () => {
      // Locking a link is a shortcut that marks each of its joints — so this is
      // what "lock link BC, then unlock joint B" leaves behind.
      const { joints, links, b, c } = fourBar();
      b.locked = true;
      c.locked = true;
      expect(frozenJointIds(joints, links)).toEqual(new Set(['B', 'C']));

      b.locked = false;
      expect(frozenJointIds(joints, links)).toEqual(new Set(['C']));
    });

    it('a locked slider holds itself and nothing else', () => {
      // There used to be a symmetric rule here: a slider was a prismatic joint
      // and a coincident pin joined by a block, and holding either had to hold
      // both. One joint carries the mark now, so the pair it spoke about is gone
      // and so is the rule.
      const slider = new PrisJoint('P', 0, 0);
      const far = new RevJoint('E', 2 * S, 0);
      const rider = new RealLink('EP', [slider, far], 1, 1);
      [slider, far].forEach((joint) => joint.links.push(rider));
      slider.locked = true;

      expect(frozenJointIds([slider, far], [rider])).toEqual(new Set(['P']));
    });

    it('a locked interior joint seals the whole cylinder', () => {
      const part = sealedCylinder();
      part.slider.locked = true;

      expect(frozenJointIds(part.joints, part.links)).toEqual(new Set(['A', 'B', 'C', 'D']));
    });

    it('a locked mount holds only the mount — the ram still re-poses and swings about it', () => {
      const part = sealedCylinder();
      part.mountA.locked = true;

      expect(frozenJointIds(part.joints, part.links)).toEqual(new Set(['A']));
    });

    it('a locked floating slider holds its place in the slot and leaves the channel free', () => {
      // The mark is parametric: it spends the one freedom the slider has, which
      // is where it sits along the slot. The two joints that cut the slot keep
      // moving, and the reseat takes the slider with them.
      const { joints, links, a, b, ab } = fourBar();
      const slider = new PrisJoint('P', 1 * S, 1 * S);
      const far = new RevJoint('E', 1 * S, 3 * S);
      const rider = new RealLink('EP', [slider, far], 1, 1);
      [slider, far].forEach((joint) => joint.links.push(rider));
      slider.slideOn(ab, a, b);
      const withSlot = { joints: [...joints, slider, far], links: [...links, rider] };

      slider.locked = true;
      expect(frozenJointIds(withSlot.joints, withSlot.links)).toEqual(new Set(['P']));

      slider.locked = false;
      a.locked = true;
      expect(frozenJointIds(withSlot.joints, withSlot.links)).toEqual(new Set(['A']));
    });

    it('keeps holding through a weld: marks live on joints, which no weld restructures', () => {
      const { joints, b, c, d, bc, cd } = fourBar();
      b.locked = true;
      c.locked = true;
      const compound = new RealLink('BCD', [b, c, d], 1, 1, undefined, [bc, cd]);
      const links = [compound];

      expect(frozenJointIds(joints, links)).toEqual(new Set(['B', 'C']));
    });

    it('names the mark that holds a joint, so Unlock can clear exactly it', () => {
      const { joints, links, b, c } = fourBar();
      b.locked = true;

      expect(locksHolding('B', joints, links)).toEqual([b]);
      expect(locksHolding('A', joints, links)).toEqual([]);
      expect(locksHolding(c.id, joints, links)).toEqual([]);
    });
  });
});

describe('event-queue', () => {
  describe('EventQueue', () => {
    it('holds events until it is connected, then sends them in order', () => {
      const queue = new EventQueue();
      const seen: string[] = [];
      queue.push('app_start', { entry: 'link' });
      queue.push('playback_start');
      queue.connect((name, params) => seen.push(`${name} ${JSON.stringify(params ?? {})}`));
      queue.push('share', { method: 'copy_link' });
      expect(seen).toEqual([
        'app_start {"entry":"link"}',
        'playback_start {}',
        'share {"method":"copy_link"}',
      ]);
    });

    it('sends a once-per-visit event once for each set of parameters', () => {
      const queue = new EventQueue();
      const seen: string[] = [];
      queue.connect((name, params) => seen.push(`${name} ${params?.['graph'] ?? ''}`));
      queue.pushOnce('graph_open', { graph: 'Joint Position' });
      queue.pushOnce('graph_open', { graph: 'Joint Position' });
      queue.pushOnce('graph_open', { graph: 'Joint Velocity' });
      expect(seen).toEqual(['graph_open Joint Position', 'graph_open Joint Velocity']);
    });

    it('never lets a failing sink reach the app', () => {
      const queue = new EventQueue();
      queue.connect(() => {
        throw new Error('blocked');
      });
      expect(() => queue.push('new_project')).not.toThrow();
    });
  });
});

describe('analytics-events', () => {
  describe('describeError', () => {
    it('names the error and says what it was', () => {
      expect(describeError(new TypeError('Cannot read properties of undefined'))).toBe(
        'TypeError: Cannot read properties of undefined'
      );
    });

    // A message can quote a name the reader typed, or a value from the drawing.
    it('cuts out what the message quotes, and every number', () => {
      expect(describeError(new Error("No link named 'Crank arm' at 12.5, -3"))).toBe(
        'Error: No link named … at #, -#'
      );
    });

    // A link that would not decode can quote its own payload, which is the
    // reader's drawing.
    it('cuts out anything shaped like a mechanism payload', () => {
      const payload = '2v.Fe,1E8.A,0.1011.6A,A,0mv,0VU,0.0B,B,0e_,E6,0.0C,C,l1,WW';
      expect(describeError(new Error(`Could not decode ${payload}`))).toBe(
        'Error: Could not decode …'
      );
    });

    it('keeps within the length GA keeps', () => {
      expect(describeError('word '.repeat(60)).length).toBeLessThanOrEqual(100);
    });

    it("keeps Angular's own error codes, which are not the reader's", () => {
      expect(describeError(new Error('NG0100: Expression has changed'))).toBe(
        'Error: NG0100: Expression has changed'
      );
    });

    it('says something for a thrown value that is not an error', () => {
      expect(describeError({ code: 3 })).toBe('Unknown error');
    });
  });
});

describe('whats-new', () => {
  describe('WHATS_NEW', () => {
    it('keeps its numbers in step with the app', () => {
      // The notes quote two counts. If either changes, the sentence is wrong.
      const text = WHATS_NEW.map((note) => note.body).join(' ');
      expect(MOST_MACHINES).toBe(4);
      expect(text).toContain('up to four independent mechanisms');
      expect(text).toContain(`${TEMPLATE_CARDS.length}-mechanism library`);
    });
  });
});

describe('widest-reading', () => {
  /**
   * The room a graph row keeps for its number, so the small chart beside it
   * does not slide while the mechanism plays.
   */
  describe('a graph row’s reading', () => {
    it('stays at two decimals through zero when the series reaches 0.005', () => {
      expect(readsAtTwoDecimals([0.41, 0.0036, -0.38])).toBe(true);
      expect(formatRowReading(0.0036, true)).toBe('0.00');
      expect(formatRowReading(-0.0036, true)).toBe('0.00');
      expect(formatRowReading(0.41, true)).toBe('0.41');
    });

    it('keeps small-value precision for a series that stays tiny', () => {
      expect(readsAtTwoDecimals([0.0012, -0.0036])).toBe(false);
      expect(formatRowReading(0.0036, false)).toBe('0.0036');
    });

    it('reserves the longest the series prints, at the row’s precision', () => {
      expect(widestReading([[0.12, 0.0042, 12.3]])).toBe('12.30');
      expect(widestReading([[0.0012, 0.0036]])).toBe('0.0012');
    });

    it('keeps room for a minus sign the longest value lacks', () => {
      expect(widestReading([[-0.1, 12.5]])).toBe('−12.50');
    });

    it('writes a pair the way the row does', () => {
      expect(
        widestReading([
          [0.65, -0.1],
          [12.5, 6.95],
        ])
      ).toBe('(−0.65, 12.50)');
    });

    it('skips samples the solve had nothing for', () => {
      expect(widestReading([[Number.NaN, 1.5]])).toBe('1.50');
      expect(widestReading([[Number.NaN]])).toBe('');
    });
  });
});
