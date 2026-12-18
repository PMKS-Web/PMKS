import './joint';
import { ram, rewire, weldBracketOnto } from '../../test-utils/cylinder-graph';
import { SettingsService } from '../services/settings.service';
import { barLabelAxis } from './bar-label-axis';
import { LOGO_ASPECT, LOGO_URL } from './brand';
import { buildCompoundPath, transformRigidPath } from './compound-link-path';
import { blackOnCanvas } from './contrast';
import { Coord } from './coord';
import { Cylinder, cylindersIn } from './cylinder';
import { drawnOutlineOf } from './cylinder-fusion';
import { cylinderSkinFrame } from './cylinder-skin';
import { ghostArtwork } from './ghost-artwork';
import { ghostInkOf, ghostPathOf } from './ghost-paint';
import { overlayBarEnds } from './hover-dimension';
import { PrisJoint, RevJoint } from './joint';
import { PART_COLORS, paintOf } from './joint-colors';
import { barrelPath, rodBodyPath } from './joint-marks';
import {
  bodyLabelAngle,
  bodyLabelCenter,
  jointLabelOffset,
  placeBarLabel,
  uprightAngle,
} from './label-placement';
import { Link, RealLink } from './link';
import { linkArtwork, schematicLink } from './link-artwork';
import { GhostBody } from './mechanism/anchor';
import { selectionHalos } from './selection-halo';
import { SPARK_HEIGHT, SPARK_WIDTH, pathSparkline, timeSparkline } from './sparkline';
import { placementLines, tracerLines, tracerSnapTargets } from './tracer-lines';
import {
  ARROW_CAP,
  PATH_ARROW_COUNT,
  REFERENCE_ARROW_FRACTION,
  arrowPath,
  arrowSampleIndices,
  buildVectorTrace,
  easedRatio,
  planar,
  sizedArrow,
} from './vector-trace';
import { existsSync, readFileSync } from 'node:fs';

describe('bar-label-axis', () => {
  describe('bar label attachment', () => {
    it('keeps the label at the same end across horizontal during playback', () => {
      const start = [new RevJoint('A', 0, 0), new RevJoint('B', 2, 1)];
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 2, -0.01);
      const link = new RealLink('AB', [a, b]);
      const below = barLabelAxis(link, start)!;
      b.y = 0.01;
      const above = barLabelAxis(link, start)!;
      expect(below.x).toBeGreaterThan(0);
      expect(above.x).toBeGreaterThan(0);
      expect(Math.hypot(above.x - below.x, above.y - below.y)).toBeLessThan(0.02);
    });
  });
});

describe('compound-link-path', () => {
  /**
   * The Bell Crank library card's welded body, CD and DE meeting at a right
   * angle at D, exactly as the canvas built their outlines (#291). Both caps at D
   * lie on one circle, and their flattened vertices fall within 1e-14 of each
   * other -- close enough that the union library could not close a ring.
   */
  const BELL_CRANK_LEAVES = [
    'M -362.4226615137755 172.2655364438033 L -16.012499999999985 -27.73446355619665 A 32.025 32.025 0 0 1 16.012499999999996 27.734463556196648 L -330.3976615137755 227.73446355619663 A 32.025 32.025 0 0 1 -362.4226615137755 172.2655364438033 Z ',
    'M -27.734463556196648 16.012499999999996 L 132.2655364438033 293.1406292110204 A 32.025 32.025 0 0 0 187.73446355619663 261.1156292110204 L 27.734463556196648 -16.012499999999996 A 32.025 32.025 0 0 0 -27.734463556196648 16.012499999999996 Z ',
  ];

  function ringArea(ring: number[][]): number {
    let twice = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      twice += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    }
    return Math.abs(twice) / 2;
  }

  describe('buildCompoundPath', () => {
    it('fuses two bars whose caps share a circle at the weld (#291)', () => {
      const geometry = buildCompoundPath(BELL_CRANK_LEAVES, 32.025);

      expect(geometry.rings).toHaveLength(1);
      // One outline, not the two leaves laid side by side.
      expect(geometry.path.match(/M/g)).toHaveLength(1);
      // Two bars of 400 and 320 units by 64, plus their caps, less the overlap
      // at D: well over either bar alone and under the two added up.
      const area = ringArea(geometry.rings[0]);
      const capsule = (length: number) => length * 64.05 + Math.PI * 32.025 ** 2;
      expect(area).toBeGreaterThan(capsule(400));
      expect(area).toBeLessThan(capsule(400) + capsule(320));
    });

    it('still falls back to the leaves for a path it cannot read', () => {
      const geometry = buildCompoundPath(['M 0 0 C 1 1 2 2 3 3 Z', 'M 0 0 L 1 0 L 1 1 Z'], 1);

      expect(geometry.rings).toEqual([]);
      expect(geometry.path).toBe('M 0 0 C 1 1 2 2 3 3 Z M 0 0 L 1 0 L 1 1 Z');
    });
  });
});

describe('hover-dimension', () => {
  /**
   * A dimension and the field that raised it are the same statement said twice.
   *
   * A cylinder member has two spans and they belong to different fields: its
   * Length is its own, and its Angle is the part's. Both used to answer end joint
   * to end joint, so hovering a rod reading 0.89 cm drew 1.97 cm across the whole
   * part.
   */
  describe('which span a hover dimension measures', () => {
    it('measures an ordinary bar between its own two joints, either way round', () => {
      const bar = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 4, 0)]);
      for (const which of ['length', 'angle'] as const) {
        expect(overlayBarEnds(bar, which, []).map((joint) => joint.id)).toEqual(['A', 'B']);
      }
    });

    it('measures a member’s Length along the member and its Angle across the part', () => {
      const parts = ram();
      const cylinders = cylindersIn(parts.joints);

      expect(
        overlayBarEnds(parts.rod, 'length', cylinders)
          .map((joint) => joint.id)
          .sort()
      ).toEqual([parts.seal.id, parts.mountB.id].sort());
      expect(
        overlayBarEnds(parts.barrel, 'length', cylinders)
          .map((joint) => joint.id)
          .sort()
      ).toEqual([parts.mountA.id, parts.inner.id].sort());

      for (const member of [parts.barrel, parts.rod]) {
        expect(overlayBarEnds(member, 'angle', cylinders).map((joint) => joint.id)).toEqual([
          parts.mountA.id,
          parts.mountB.id,
        ]);
      }
    });
  });
});

describe('selection-halo', () => {
  const joint = (id: string, x: number, y: number) => ({ id, x, y });
  const bar = (id: string, ...joints: ReturnType<typeof joint>[]) => {
    const link = Object.create(RealLink.prototype) as RealLink;
    Object.assign(link, { id, joints, subset: [] });
    return link;
  };
  const compound = (id: string, ...parts: RealLink[]) => {
    const link = Object.create(RealLink.prototype) as RealLink;
    Object.assign(link, { id, joints: parts.flatMap((p) => p.joints), subset: parts });
    return link;
  };

  describe('selectionHalos', () => {
    const [a, b, c] = [joint('A', 0, 0), joint('B', 4, 0), joint('C', 4, 3)];
    const ab = bar('AB', a, b);
    const bc = bar('BC', b, c);
    const body = compound('ABC', ab, bc);
    const plain = bar('CD', c, joint('D', 0, 3));
    const roots: Link[] = [body, plain];

    it('bands a whole body solid along every one of its lines', () => {
      const halos = selectionHalos(
        roots,
        (l) => (l === body ? 'link-selected' : ''),
        undefined,
        []
      );
      expect(halos.map((h) => [h.key, h.kind])).toEqual([['ABC', 'picked']]);
      expect(halos[0].d).toBe('M 0 0 L 4 0 M 4 0 L 4 3');
    });

    it('bands a picked part solid, over a dotted band along the rest of its body', () => {
      const halos = selectionHalos(roots, () => 'link-default', bc, []);
      expect(halos.map((h) => [h.key, h.kind])).toEqual([
        ['ABC:context', 'context'],
        ['BC', 'picked'],
      ]);
      expect(halos[1].d).toBe('M 4 0 L 4 3');
    });

    it('says nothing about a body nobody has picked or pointed at', () => {
      expect(selectionHalos(roots, () => 'link-default', undefined, [])).toEqual([]);
    });

    it('bands a machine pointed at from the transport more lightly', () => {
      const halos = selectionHalos(
        roots,
        (l) => (l === plain ? 'link-hovered' : ''),
        undefined,
        []
      );
      expect(halos.map((h) => h.kind)).toEqual(['hovered']);
    });
  });
});

describe('ghost-artwork', () => {
  describe('a held ghost follows drawing style without changing its held shape', () => {
    it('retains the last reachable geometry after an edit and a zoom', () => {
      const a = new RevJoint('A', 0, 0),
        b = new RevJoint('B', 400, 0);
      const link = new RealLink('AB', [a, b]);
      const ghost = (): GhostBody => ({
        d: link.d,
        fill: link.fill,
        transform: '',
        linkId: link.id,
        move: {
          from: { x: 0, y: 0 },
          to: { x: 400, y: 0 },
          there: { x: 100, y: 100 },
          thereEnd: { x: 100, y: 500 },
        },
      });
      const held = ghost();
      ghostArtwork(held, link, [], 20, false, '');
      const larger = ghostArtwork(ghost(), link, [], 60, false, '');
      const lines = ghostArtwork(ghost(), link, [], 60, true, '');
      b.x = 800;
      b.y = 200;
      expect(ghostArtwork(held, link, [], 60, false, '')).toBe(larger);
      expect(ghostArtwork(held, link, [], 60, true, '')).toBe(lines);
      expect([b.x, b.y]).toEqual([800, 200]);
    });
  });

  describe('a cylinder ghost keeps the live skin corners', () => {
    it('keeps square cuts for both members across display scales', () => {
      const parts = ram();
      const cylinders = cylindersIn(parts.joints);
      for (const link of [parts.barrel, parts.rod]) {
        const [from, to] = link.joints;
        const body: GhostBody = {
          d: link.d,
          fill: link.fill,
          transform: '',
          linkId: link.id,
          move: { from, to, there: from, thereEnd: to },
        };
        for (const scale of [20, 60]) {
          const path = ghostArtwork(body, link, cylinders, scale, false, '');
          expect(path.replace(/[^A-Za-z]/g, '')).toBe('MLALZ');
          expect(path).not.toContain('NaN');
        }
      }
    });
  });
});

describe('ghost-paint', () => {
  /**
   * The start-pose ghost paints what the canvas paints (`model/ghost-paint.ts`).
   *
   * The ghost is "the same shapes in the same colors, at 22%", and a cylinder is
   * where reading the record instead of the rule shows: its rod stores a palette
   * color that has never been drawn, and both members store the thin bar their
   * two joints describe rather than the silhouette the skin puts there. So each
   * claim below is the same question asked of the live drawing and of the ghost,
   * and the two answers have to match.
   */

  const NAVY = '#303e9f';
  const TEAL = '#00695c';
  const BRACKET = '#c5cae9';
  const R = 0.15 * 25;

  /** The ghost of a link, standing exactly where the link is. */
  function ghostOf(link: RealLink): GhostBody {
    const [from, to] = link.joints;
    return {
      d: link.d,
      fill: link.fill ?? '',
      transform: '',
      linkId: link.id,
      // The identity move: a ghost at the pose it was built from, so the shape it
      // draws can be compared with the one the canvas is drawing right now.
      move: {
        from: { x: from.x, y: from.y },
        to: { x: to.x, y: to.y },
        there: { x: from.x, y: from.y },
        thereEnd: { x: to.x, y: to.y },
      },
    };
  }

  /** A ram whose rod carries a color nobody asked for, as every decoded one does. */
  function strayRodColor(): { parts: ReturnType<typeof ram>; cylinder: Cylinder } {
    const parts = ram();
    parts.barrel.fill = NAVY;
    parts.rod.fill = TEAL;
    return { parts, cylinder: cylindersIn(parts.joints)[0] };
  }

  describe('the ink the ghost paints a body in', () => {
    it('draws a rod that has chosen no color in its barrel’s, as the canvas does', () => {
      const { parts, cylinder } = strayRodColor();
      const rod = ghostOf(parts.rod);
      // What the record says, and what is on the canvas. The ghost used to answer
      // with the first of these.
      expect(rod.fill).toBe(TEAL);
      expect(ghostInkOf(rod, parts.rod, [cylinder])).toBe(paintOf(NAVY));
      expect(ghostInkOf(ghostOf(parts.barrel), parts.barrel, [cylinder])).toBe(paintOf(NAVY));
    });

    it('draws a rod that has chosen one in its own', () => {
      const { parts, cylinder } = strayRodColor();
      parts.rod.ownColor = true;
      expect(ghostInkOf(ghostOf(parts.rod), parts.rod, [cylinder])).toBe(TEAL);
    });

    it('draws a welded member in the color of the body that swallowed it', () => {
      const parts = ram();
      parts.barrel.fill = NAVY;
      parts.rod.fill = TEAL;
      const { compound } = weldBracketOnto(parts, parts.mountA, parts.barrel, 'BR', {
        x: -4,
        y: 3,
      });
      compound.fill = BRACKET;
      const cylinder = cylindersIn(parts.joints)[0];

      // The body is one color (decision S16), and the rod follows the barrel up
      // into it while it has chosen nothing of its own.
      expect(ghostInkOf(ghostOf(parts.barrel), parts.barrel, [cylinder])).toBe(BRACKET);
      expect(ghostInkOf(ghostOf(parts.rod), parts.rod, [cylinder])).toBe(BRACKET);
      expect(ghostInkOf(ghostOf(compound), compound, [cylinder])).toBe(BRACKET);
    });

    it('keeps the color it was built with for a body that has left the drawing', () => {
      // A ghost the anchor can no longer reach is held, and outlives its link.
      const { parts, cylinder } = strayRodColor();
      expect(ghostInkOf(ghostOf(parts.rod), undefined, [cylinder])).toBe(TEAL);
    });
  });

  describe('the shape the ghost draws', () => {
    it('is the skin’s silhouette for a member, not the bar its joints describe', () => {
      const { parts, cylinder } = strayRodColor();
      const frame = cylinderSkinFrame(cylinder, R);
      const skin = {
        barrel: barrelPath(R, frame.anchor, frame.mouth),
        rod: rodBodyPath(R, frame.reach, frame.headHalf),
      };
      for (const [role, member] of [
        ['barrel', parts.barrel],
        ['rod', parts.rod],
      ] as const) {
        const body = ghostOf(member);
        const drawn = ghostPathOf(body, member, [cylinder], R, '');
        expect(drawn).not.toBe(body.d);
        // The skin's own builder, command for command, placed where the part is.
        expect(drawn.replace(/[^A-Za-z]/g, '')).toBe(skin[role].replace(/[^A-Za-z]/g, ''));
        // And without the eased corners, which are the one way the silhouette a
        // welded body is handed differs from what the skin draws: they keep a
        // union from filleting the barrel's mouth, and there is no union here.
        expect(drawn).not.toContain('Q');
        expect(drawnOutlineOf([cylinder], member, R)).toContain('Q');
      }
    });

    it('is the body’s own outline for everything else, with its slots cut back in', () => {
      const { parts, cylinder } = strayRodColor();
      const bar = new RealLink('XY', [parts.mountA, parts.mountB]);
      const body = ghostOf(bar);
      expect(ghostPathOf(body, bar, [cylinder], R, '')).toBe(body.d);
      expect(ghostPathOf(body, bar, [cylinder], R, 'M 0 0')).toBe(`${body.d} M 0 0`);
    });
  });
});

describe('link-artwork', () => {
  describe('display artwork separated from geometry', () => {
    it('changes thickness without changing points, mass, document outlines or CAD loops', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 400, 0);
      const bar = new RealLink('AB', [a, b], 12, 23);
      const original = { d: bar.d, loops: bar.outlineLoops(), points: [a.x, a.y, b.x, b.y] };
      const small = linkArtwork(bar, 20, []);
      const large = linkArtwork(bar, 200, []);
      expect(small).not.toBe(large);
      expect(bar.d).toBe(original.d);
      expect(bar.outlineLoops()).toEqual(original.loops);
      expect([a.x, a.y, b.x, b.y]).toEqual(original.points);
      expect([bar.mass, bar.massMoI]).toEqual([12, 23]);
    });

    it('places a cached compound at its current animated pose and rebuilds a deformed shape', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 400, 0);
      const c = new RevJoint('C', 400, 400);
      const ab = new RealLink('AB', [a, b]);
      const bc = new RealLink('BC', [b, c]);
      const body = new RealLink('ABC', [a, b, c], 0, 0, undefined, [ab, bc]);
      const first = linkArtwork(body, 40, []);
      for (const p of [a, b, c]) {
        const x = p.x;
        p.x = -p.y + 800;
        p.y = x + 600;
      }
      const moved = linkArtwork(body, 40, []);
      expect(moved).not.toBe(first);
      expect(moved).not.toMatch(/NaN|Infinity/);
      const copy = new RealLink('ABC', [a, b, c], 0, 0, undefined, [ab, bc]);
      const numbers = (path: string) => path.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g)!.map(Number);
      const actual = numbers(moved);
      const expected = numbers(linkArtwork(copy, 40, []));
      // Polygon union may choose a different first vertex; compare the bounds.
      expect(Math.min(...actual)).toBeCloseTo(Math.min(...expected), 4);
      expect(Math.max(...actual)).toBeCloseTo(Math.max(...expected), 4);
      c.x += 80;
      expect(linkArtwork(body, 40, [])).not.toBe(moved);
    });

    it('keeps the piston head length physical even for legacy cylinders', () => {
      const physical = SettingsService.preservedCylinderScale;
      try {
        SettingsService.preservedCylinderScale = 0;
        const parts = ram();
        const cylinder = cylindersIn(parts.joints)[0];
        const narrow = cylinderSkinFrame(cylinder, 0.01);
        const wide = cylinderSkinFrame(cylinder, 1000);
        expect(wide).toEqual(narrow);
        const before = parts.joints.map((p) => [p.x, p.y]);
        linkArtwork(parts.barrel, 20, [cylinder]);
        linkArtwork(parts.rod, 500, [cylinder]);
        expect(parts.joints.map((p) => [p.x, p.y])).toEqual(before);
      } finally {
        SettingsService.preservedCylinderScale = physical;
      }
    });

    it('leaves cylinder members to their symbols inside a schematic welded body', () => {
      const parts = ram();
      const tip = new RevJoint('X', -4, 3);
      const bracket = new RealLink('AX', [parts.mountA, tip]);
      const body = new RealLink('ABX', [...parts.barrel.joints, tip], 0, 0, undefined, [
        parts.barrel,
        bracket,
      ]);
      parts.links = [body, parts.rod];
      parts.joints.push(tip);
      rewire(parts.joints, parts.links);
      const cylinders = cylindersIn(parts.joints);
      expect(schematicLink(body, cylinders)).toContain('M 0 0 L -4 3');
      expect(schematicLink(parts.barrel, cylinders)).toBe('');
    });
  });
});

describe('link.deferred-artwork', () => {
  /**
   * A solved sample's link carries its artwork across from the sample it was
   * built from -- but only when something reads it. A sweep builds every link at
   * every sample and draws one, so copying at construction was most of what a
   * drag cost. What has to stay true is that a reader cannot tell the difference.
   */

  function bar(id: string, ax: number, ay: number, bx: number, by: number): RealLink {
    const a = new RevJoint(id[0], ax, ay);
    const b = new RevJoint(id[1], bx, by);
    const link = new RealLink(id, [a, b], 2, 3);
    a.links.push(link);
    b.links.push(link);
    return link;
  }

  /** The same link, moved to where a later sample put its pins. */
  function sampleOf(source: RealLink, ax: number, ay: number, bx: number, by: number): RealLink {
    const a = new RevJoint(source.joints[0].id, ax, ay);
    const b = new RevJoint(source.joints[1].id, bx, by);
    return new RealLink(
      source.id,
      [a, b],
      source.mass,
      source.massMoI,
      new Coord(ax, ay),
      [],
      source
    );
  }

  const deferred = (link: RealLink): boolean =>
    (link as unknown as { visualSource?: object }).visualSource !== undefined;

  describe('a solved sample defers copying its link artwork', () => {
    it('waits until the path is read, then answers with the rigid move of the source', () => {
      const source = bar('AB', 0, 0, 400, 0);
      const moved = sampleOf(source, 100, 50, 100 + 400 * Math.SQRT1_2, 50 + 400 * Math.SQRT1_2);
      expect(deferred(moved)).toBe(true);
      expect(moved.isVisualGeometryCurrent).toBe(true);

      const expected = transformRigidPath(
        source.d,
        source.joints[0],
        source.joints[1],
        moved.joints[0],
        moved.joints[1]
      );
      expect(moved.d).toBe(expected);
      expect(deferred(moved)).toBe(false);
      expect(moved.externalLines.length).toBe(source.externalLines.length);
      expect(moved.initialExternalLines.length).toBe(source.initialExternalLines.length);
    });

    it('realizes through the outline as well as through the path', () => {
      const source = bar('AB', 0, 0, 400, 0);
      const moved = sampleOf(source, 0, 0, 0, 400);
      const lines = moved.externalLines;
      expect(deferred(moved)).toBe(false);
      expect(lines.length).toBe(source.externalLines.length);
      // The outline came with the pins, not from the source's place.
      const ys = lines.flatMap((line) => [line.startPosition.y, line.endPosition.y]);
      expect(Math.max(...ys)).toBeGreaterThan(300);
    });

    it('forgets the source once a path is assigned or rebuilt', () => {
      const source = bar('AB', 0, 0, 400, 0);
      const assigned = sampleOf(source, 0, 0, 0, 400);
      assigned.d = 'M 0 0 L 1 1 Z';
      expect(deferred(assigned)).toBe(false);
      expect(assigned.d).toBe('M 0 0 L 1 1 Z');

      const rebuilt = sampleOf(source, 0, 0, 0, 400);
      rebuilt.reComputeDPath();
      expect(deferred(rebuilt)).toBe(false);
      expect(rebuilt.d).toBe(bar('AB', 0, 0, 0, 400).d);
    });

    it('builds the center-of-mass marks on first read and again after the center moves', () => {
      const link = bar('AB', 0, 0, 400, 0);
      expect(link.CoM_d1).toContain('M' + link.CoM.x + ' ' + link.CoM.y);
      link.CoM = new Coord(1000, 2000);
      link.updateCoMDs();
      expect(link.CoM_d3).toContain('M1000 2000');
    });
    it('carries the artwork from where the source stood when the sample was made', () => {
      // The source is the editable link, and the display moves its joints and
      // rewrites its path before a sample's outline is first read. Read live,
      // the move from source to sample was the identity and the body stayed a
      // frame behind its pins.
      const source = bar('AB', 0, 0, 4, 0);
      const expected = transformRigidPath(
        source.d,
        source.joints[0],
        source.joints[1],
        { x: 1, y: 1 },
        { x: 1, y: 5 }
      );
      const sample = sampleOf(source, 1, 1, 1, 5);
      expect(deferred(sample)).toBe(true);
      // The display moves on before anything reads the sample.
      source.joints[0].x = 10;
      source.joints[0].y = 10;
      source.joints[1].x = 14;
      source.joints[1].y = 10;
      source.d = 'M 99 99 L 100 100 Z';
      expect(sample.d).toBe(expected);
    });
  });
});

describe('tracer-lines', () => {
  const never = () => false;

  /** A bar B-C with a tracer E riding it. */
  function tracedBar() {
    const b = new RevJoint('B', 0, 0);
    const c = new RevJoint('C', 4, 3);
    const e = new RevJoint('E', 2, 1.6);
    const bar = new RealLink('BCE', [b, c, e]);
    [b, c, e].forEach((joint) => joint.links.push(bar));
    return { b, c, e, bar };
  }

  describe('tracerLines', () => {
    it("gives a tracer the line through its bar's other two joints", () => {
      const { e } = tracedBar();
      const lines = tracerLines(e, never);
      expect(lines).toHaveLength(1);
      expect([lines[0].from, lines[0].to].map((p) => (p as RevJoint).id)).toEqual(['B', 'C']);
    });

    it('gives a joint that also joins another body no line', () => {
      const { b, e } = tracedBar();
      b.links.push(new RealLink('AB', [new RevJoint('A', -1, -1), b]));
      expect(tracerLines(b, never)).toEqual([]);
      expect(tracerLines(e, never)).toHaveLength(1);
    });

    it('gives a grounded or driven pin no line', () => {
      const { e } = tracedBar();
      e.ground = true;
      expect(tracerLines(e, never)).toEqual([]);
    });

    it('takes the lines from the welded bar that holds the tracer, not the whole compound', () => {
      const { b, c, e, bar } = tracedBar();
      const d = new RevJoint('D', 4, -2);
      const other = new RealLink('CD', [c, d]);
      const compound = new RealLink('BCDE', [b, c, d, e]);
      compound.subset = [bar, other];
      [b, c, d, e].forEach((joint) => (joint.links = [compound]));
      const lines = tracerLines(e, never);
      expect(lines).toHaveLength(1);
    });

    it("does not snap onto a cylinder member's line", () => {
      const { e, bar } = tracedBar();
      expect(tracerLines(e, (link) => link === bar)).toEqual([]);
    });

    it('squares up against every other pin, and none when there is no line', () => {
      const { b, c, e } = tracedBar();
      expect(tracerSnapTargets(e, [b, c, e], never).others).toEqual([b, c]);
      b.ground = true;
      expect(tracerSnapTargets(b, [b, c, e], never).others).toEqual([]);
    });
  });

  describe('placementLines', () => {
    /** A bar B-C welded to a bar C-D, the compound right-clicked on `member`. */
    function weldedPair() {
      const b = new RevJoint('B', 0, 0);
      const c = new RevJoint('C', 4, 3);
      const d = new RevJoint('D', 4, -2);
      const bc = new RealLink('BC', [b, c]);
      const cd = new RealLink('CD', [c, d]);
      const compound = new RealLink('BCD', [b, c, d]);
      compound.subset = [bc, cd];
      return { bc, cd, compound };
    }

    const ends = (lines: ReturnType<typeof placementLines>) =>
      lines.map((line) => [line.from, line.to].map((p) => (p as RevJoint).id).join(''));

    it('gives a plain bar its own line', () => {
      expect(ends(placementLines(weldedPair().bc, never))).toEqual(['BC']);
    });

    it('takes the member the right-click landed on, not lines across the compound', () => {
      const { cd, compound } = weldedPair();
      compound.lastSelectedSublink = cd;
      expect(ends(placementLines(compound, never))).toEqual(['CD']);
    });

    it('gives a compound whose member is unknown, or a cylinder member, no line', () => {
      const { bc, compound } = weldedPair();
      expect(placementLines(compound, never)).toEqual([]);
      expect(placementLines(bc, (link) => link === bc)).toEqual([]);
      expect(placementLines(undefined, never)).toEqual([]);
    });
  });
});

describe('label-placement', () => {
  describe('label clearance', () => {
    it('does not flip a name when two connected spokes pass each other', () => {
      const joint = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 1, 0);
      const c = new RevJoint('C', 1, 0.01);
      joint.connectedJoints = [b, c];
      const reference = [
        new RevJoint('A', 0, 0),
        new RevJoint('B', 1, 0),
        new RevJoint('C', 1, 0.01),
      ];
      const before = jointLabelOffset(joint, 0.2, 1, reference);
      c.y = -0.01;
      const after = jointLabelOffset(joint, 0.2, 1, reference);
      expect(before.x).toBeLessThan(0);
      expect(after.x).toBeLessThan(0);
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.02);
    });
    it('clears the full slider block instead of treating it as a small round pin', () => {
      const joint = new PrisJoint('C', 0, 0);
      const offset = jointLabelOffset(joint, 0.2, 1);
      expect(Math.hypot(offset.x, offset.y)).toBeGreaterThan(0.7);
    });
    it('puts a long name beside a short bar instead of pushing it through the end pin', () => {
      const link = new RealLink('AB', [new RevJoint('A', -1, 0), new RevJoint('B', 1, 0)]);
      const placed = placeBarLabel(
        link,
        { x: 0, y: 0 },
        'Luffing link',
        0,
        { x: 1, y: 0 },
        0.3,
        1,
        true
      );
      expect(placed.outside).toBe(true);
      expect(placed.x).toBe(0);
      expect(placed.y - 0.3 * 0.55).toBeGreaterThan(0.15);
    });

    it('keeps a joint label in its authored open sector while its neighbors move', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 1, -0.01);
      const c = new RevJoint('C', -1, -0.01);
      a.connectedJoints = [b, c];
      const reference = [
        new RevJoint('A', 0, 0),
        new RevJoint('B', 1, -0.01),
        new RevJoint('C', -1, -0.01),
      ];
      const before = jointLabelOffset(a, 0.2, 1, reference);
      b.y = c.y = 0.01;
      const after = jointLabelOffset(a, 0.2, 1, reference);
      expect(before.y).toBeGreaterThan(0.15);
      expect(after.y).toBeGreaterThan(0.15);
      expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(0.02);
    });

    it('keeps collinear wheel-point labels outside the spokes throughout a revolution', () => {
      const joint = new RevJoint('I', 0, 0);
      const center = new RevJoint('G', 1, 0);
      const pin = new RevJoint('H', 1.7, 0);
      joint.connectedJoints = [center, pin];
      const reference = [
        new RevJoint('I', 0, 0),
        new RevJoint('G', 1, 0),
        new RevJoint('H', 1.7, 0),
      ];
      let previous = jointLabelOffset(joint, 0.2, 1, reference);
      for (let degree = 0; degree <= 360; degree++) {
        const angle = (degree * Math.PI) / 180;
        center.x = Math.cos(angle);
        center.y = Math.sin(angle);
        pin.x = 1.7 * Math.cos(angle);
        pin.y = 1.7 * Math.sin(angle) + (degree % 2 ? 1e-12 : -1e-12);
        const next = jointLabelOffset(joint, 0.2, 1, reference);
        expect(next.x * center.x + next.y * center.y).toBeLessThan(0);
        expect(Math.hypot(next.x - previous.x, next.y - previous.y)).toBeLessThan(0.02);
        previous = next;
      }
    });

    it('writes a long compound ID along the narrow constituent it names', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 0, 10);
      const c = new RevJoint('C', 0.1, 6);
      const part = new RealLink('ABC', [a, b, c]);
      const body = new RealLink('ABCDEFGHIJK', [a, b, c], 0, 0, undefined, [part]);
      expect(Math.abs(bodyLabelAngle(body, body.id, 0.2, 1))).toBe(90);
      expect(bodyLabelCenter(body, body.id, 0.2, 1).y).toBe(3);
      a.x = 0.01;
      b.x = -0.01;
      expect(Math.abs(bodyLabelAngle(body, body.id, 0.2, 1))).toBeGreaterThan(89);
    });
    it('reads a steep name bottom to top, a few degrees either side of vertical', () => {
      const turned = {
        '-90': -90,
        '90': -90,
        '85': -95,
        '-95': -95,
        '78': -102,
        '74': 74,
        '0': 0,
        '105': -75,
      };
      for (const [degrees, upright] of Object.entries(turned))
        expect(uprightAngle(+degrees)).toBeCloseTo(upright, 9);
      const bar = (dx: number) =>
        new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', dx, 20)]);
      expect(bodyLabelAngle(bar(1), 'AB', 1, 1)).toBeLessThan(-80);
      expect(bodyLabelAngle(bar(-1), 'AB', 1, 1)).toBeLessThan(-80);
    });
    it('runs every bar name along its bar, however short the name', () => {
      const bar = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 0, 50)]);
      expect(bodyLabelAngle(bar, 'AB', 1, 100)).toBe(-90);
      expect(bodyLabelAngle(bar, 'AB', 1, 0.01)).toBe(-90);
    });
  });
});

describe('vector-trace', () => {
  /**
   * What a vector trace has to get right is the one thing a graph cannot help
   * with: size. Velocity, acceleration and force have three different units and
   * none of them is a length, so an arrow drawn in model units is either a dot
   * or a mile. Everything below is about the arithmetic that picks a size.
   */
  describe('vector traces', () => {
    const straight = (index: number) => ({ x: index, y: 0 });

    describe('how many arrows, and where', () => {
      it('spaces them across the cycle and lands on both ends', () => {
        const indices = arrowSampleIndices(360);
        expect(indices.length).toBe(PATH_ARROW_COUNT);
        expect(indices[0]).toBe(0);
        expect(indices[indices.length - 1]).toBe(359);
      });

      it('never asks for more arrows than there are samples', () => {
        expect(arrowSampleIndices(5)).toEqual([0, 1, 2, 3, 4]);
        expect(arrowSampleIndices(1)).toEqual([0]);
        expect(arrowSampleIndices(0)).toEqual([]);
      });
    });

    it('thins short strokes by distance while retaining the opposing return vectors', () => {
      const count = (span: number, reverse = false) => {
        const trace = buildVectorTrace(
          360,
          (i) => ({ x: Math.sin((i * Math.PI) / 180) * span, y: 0 }),
          (i) => ({ x: reverse ? Math.cos((i * Math.PI) / 180) : 1, y: 0 }),
          100
        )!;
        return (trace.d.match(/M /g) ?? []).length / 3;
      };
      expect(count(0.5)).toBe(1);
      expect(count(0.5, true)).toBe(2);
      expect(count(50)).toBeGreaterThan(count(5));
    });

    describe('scale', () => {
      // The whole reason this module exists: the same drawing has to carry a
      // velocity of 12 in/s and an acceleration of 900 in/s^2 without one of
      // them leaving the screen.
      const shafts = (d: string) =>
        d
          .split('M ')
          .filter(Boolean)
          .filter((_, i) => i % 3 === 0)
          .map((piece) => {
            const [x0, y0, , x1, y1] = piece.trim().split(' ').map(Number);
            return Math.hypot(x1 - x0, y1 - y0);
          });

      it('draws a steady quantity at the reference fraction of the machine', () => {
        const trace = buildVectorTrace(4, straight, () => ({ x: 3, y: 0 }), 100)!;
        expect(trace.largest).toBe(3);
        expect(trace.sizing.reference).toBe(3);
        expect(trace.sizing.length).toBeCloseTo(100 * REFERENCE_ARROW_FRACTION, 6);
      });

      it('normalizes each quantity against its own cycle', () => {
        const slow = buildVectorTrace(4, straight, straight, 100)!;
        const fast = buildVectorTrace(4, straight, (index) => ({ x: index * 1000, y: 0 }), 100)!;
        // A thousand times the numbers, the same arrows on the drawing.
        expect(shafts(fast.d)).toEqual(shafts(slow.d));
      });

      // A rocker-driven crank passes a dead point where its velocity spikes.
      // Scaled against that one instant, the rest of the cycle was dots.
      it('keeps one spike from shrinking the rest of the cycle to dots', () => {
        const samples = 360;
        const spiky = buildVectorTrace(
          samples,
          (i) => ({ x: Math.cos((i * Math.PI) / 180) * 50, y: Math.sin((i * Math.PI) / 180) * 50 }),
          (i) => ({ x: i === 90 ? 40 : 1, y: 0 }),
          100
        )!;
        const lengths = shafts(spiky.d);
        const longest = Math.max(...lengths);
        const typical = lengths.filter((length) => length < longest)[0];
        expect(typical).toBeCloseTo(100 * REFERENCE_ARROW_FRACTION, 6);
        expect(longest).toBeLessThanOrEqual(100 * REFERENCE_ARROW_FRACTION * ARROW_CAP + 1e-9);
      });

      it('eases past the reference without a kink and never past the cap', () => {
        expect(easedRatio(0.5)).toBe(0.5);
        expect(easedRatio(1)).toBe(1);
        expect(easedRatio(1.0001) - 1).toBeCloseTo(0.0001, 6);
        expect(easedRatio(1000)).toBeLessThanOrEqual(ARROW_CAP);
        expect(easedRatio(3)).toBeGreaterThan(easedRatio(2));
      });

      it('marks an arrow drawn well short of its true length', () => {
        const sizing = { reference: 1, length: 10 };
        expect(sizedArrow(0, 0, { x: 1.1, y: 0 }, sizing)!.broken).toBe(false);
        const spike = sizedArrow(0, 0, { x: 30, y: 0 }, sizing)!;
        expect(spike.broken).toBe(true);
        // A shaft and two barbs, then two slashes across the shaft.
        expect(arrowPath([spike]).split('M').length - 1).toBe(5);
      });

      it('draws nothing for a quantity that is zero all cycle', () => {
        expect(buildVectorTrace(4, straight, () => ({ x: 0, y: 0 }), 100)).toBeUndefined();
      });

      it('draws nothing for a machine with no size to scale against', () => {
        expect(buildVectorTrace(4, straight, straight, 0)).toBeUndefined();
      });
    });

    describe('the path', () => {
      it('leaves out an arrow the solver could not answer for', () => {
        const trace = buildVectorTrace(
          4,
          straight,
          (index) => (index === 2 ? undefined : { x: index + 1, y: 0 }),
          1
        )!;
        // Three of the four samples carry an arrow, and each is a shaft and two
        // barbs -- three subpaths, so three moves.
        expect(trace.d.split('M').length - 1).toBe(9);
      });

      it('drops an arrow of no length rather than drawing a blot', () => {
        expect(arrowPath([{ x: 0, y: 0, dx: 0, dy: 0 }])).toBe('');
      });
    });

    describe('reading a solved sample', () => {
      it('takes the plane part and refuses a sample that did not solve', () => {
        expect(planar([3, 4, 5])).toEqual({ x: 3, y: 4 });
        expect(planar([Number.NaN, Number.NaN, Number.NaN])).toBeUndefined();
        expect(planar([])).toBeUndefined();
      });
    });
  });
});

describe('sparkline', () => {
  const inside = ({ x, y }: { x: number; y: number }) =>
    x >= 0 && x <= SPARK_WIDTH && y >= 0 && y <= SPARK_HEIGHT;

  describe('a graph row’s small chart', () => {
    it('draws values against time, highest value at the top', () => {
      const chart = timeSparkline([{ values: [0, 10, 0], color: 'red' }], [0, 5, 10], 11)!;
      expect(chart.lines[0].d.startsWith('M')).toBe(true);
      const [low] = chart.dots(0, [0]);
      const [high] = chart.dots(5, [10]);
      expect(high.y).toBeLessThan(low.y);
      expect(high.x).toBeGreaterThan(low.x);
      expect([low, high].every(inside)).toBe(true);
    });

    it('puts the dot at the playhead’s sample, not at the nearest one it read', () => {
      const chart = timeSparkline([{ values: [0, 1], color: 'red' }], [0, 359], 360)!;
      const [start] = chart.dots(0, [0]);
      const [middle] = chart.dots(180, [0.5]);
      const [end] = chart.dots(359, [1]);
      expect(middle.x).toBeCloseTo((start.x + end.x) / 2, 0);
    });

    it('breaks the line where the solve has no value, rather than joining across it', () => {
      const chart = timeSparkline(
        [{ values: [1, Number.NaN, 2, 3], color: 'red' }],
        [0, 1, 2, 3],
        4
      )!;
      expect(chart.lines[0].d.match(/M/g)?.length).toBe(2);
      expect(chart.dots(1, [Number.NaN])).toEqual([]);
    });

    it('draws a quantity that holds still as a flat line through the middle', () => {
      const chart = timeSparkline([{ values: [2, 2, 2], color: 'red' }], [0, 1, 2], 3)!;
      const [dot] = chart.dots(1, [2]);
      expect(dot.y).toBeCloseTo(SPARK_HEIGHT / 2, 5);
    });

    it('shares one scale between components, as the full plot does', () => {
      const chart = timeSparkline(
        [
          { values: [0, 1], color: 'x' },
          { values: [0, 10], color: 'y' },
        ],
        [0, 1],
        2
      )!;
      const [x, y] = chart.dots(1, [1, 10]);
      expect(y.y).toBeLessThan(x.y);
    });

    it('draws a position as its path, one scale on both axes, y up', () => {
      // A path ten wide and one tall keeps that shape rather than filling the box.
      const chart = pathSparkline([0, 10], [0, 1], 'blue')!;
      const [left] = chart.dots(0, [0, 0]);
      const [right] = chart.dots(1, [10, 1]);
      const scale = (right.x - left.x) / 10;
      expect(left.y - right.y).toBeCloseTo(scale, 5);
      expect([left, right].every(inside)).toBe(true);
    });

    it('has nothing to draw where nothing was solved', () => {
      expect(timeSparkline([{ values: [Number.NaN], color: 'red' }], [0], 2)).toBeUndefined();
      expect(pathSparkline([Number.NaN], [Number.NaN], 'blue')).toBeUndefined();
    });
  });
});

describe('contrast', () => {
  describe('canvas label contrast', () => {
    it('reads every painted part color with a black name', () => {
      for (const color of PART_COLORS) expect(blackOnCanvas(paintOf(color))).toBeGreaterThan(4.5);
    });
    it('is why the darkest navy is painted lighter than it is stored', () => {
      expect(blackOnCanvas('#0d125a')).toBeLessThan(4.5);
      expect(paintOf('#0D125A')).not.toBe('#0D125A');
      expect(paintOf('#B2DFDB')).toBe('#B2DFDB');
    });
  });
});

describe('brand', () => {
  /**
   * The brand files are generated (`npm run brand`) and named by hand in several
   * places that no build step checks: the page head, the manifest, the build's
   * asset list. A renamed or missing file would only show as a broken icon on
   * somebody's home screen, so this asks each of them.
   */
  describe('brand files', () => {
    const read = (path: string) => readFileSync(path, 'utf8');

    it('keeps LOGO_ASPECT to the logo file’s viewBox', () => {
      const viewBox = /viewBox="([^"]+)"/.exec(read(`src/${LOGO_URL}`))![1];
      const [, , width, height] = viewBox.split(/\s+/).map(Number);
      expect(LOGO_ASPECT).toBeCloseTo(width / height, 3);
    });

    it('has every file the page head names', () => {
      const named = [...read('src/index.html').matchAll(/(?:href|src)="(assets\/brand\/[^"]+)"/g)];
      expect(named.length).toBeGreaterThan(2);
      for (const [, path] of named) expect(existsSync(`src/${path}`), path).toBe(true);
    });

    it('has every icon the manifest names', () => {
      const manifest = JSON.parse(read('src/manifest.webmanifest')) as { icons: { src: string }[] };
      for (const { src } of manifest.icons) expect(existsSync(`src/${src}`), src).toBe(true);
    });

    it('serves /favicon.ico from the brand set', () => {
      const build = JSON.parse(read('angular.json')).projects.PMKSWeb.architect.build.options;
      const rule = (
        build.assets as (string | { glob: string; input: string; output: string })[]
      ).find((asset) => typeof asset !== 'string' && asset.glob === 'favicon.ico') as {
        input: string;
        output: string;
      };
      expect(rule.output).toBe('/');
      expect(existsSync(`${rule.input}/favicon.ico`)).toBe(true);
    });
  });
});
