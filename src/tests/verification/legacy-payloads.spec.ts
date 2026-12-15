// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { PrisJoint, RealJoint } from '../../app/model/joint';
import { RealLink } from '../../app/model/link';
import { LEGACY_TEMPLATE_PAYLOADS, MAIN_RELEASE_PAYLOADS } from '../../test-data/legacy-payloads';
import { TEMPLATE_LINKAGES } from '../../app/component/MODALS/templates/template-linkages';
import { buildMechanismFixture, MechanismFixture } from '../fixtures/mechanism-fixtures';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { MechanismService } from '../../app/services/mechanism.service';
import { LIBRARY_TEMPLATE_SIZES } from '../../test-utils/verification/template-fixtures';
import { AngleUnit, ForceUnit, LengthUnit } from '../../app/model/unit-enums';
import { payloadOfAddress } from '../../app/services/url-processor.service';
import { urlGeneratorFor } from '../../test-utils/url-encoding';

/**
 * The seventeen payloads a shipped release emitted, against the seventeen the
 * app writes today.
 *
 * Stage 1 of `docs/joint-type-and-cylinder-plan.md` changed what a slider is
 * and left the URL reading both spellings. `url-slider-fold.spec.ts` proves the
 * fold on a trio it builds itself, which is the right way to test it and cannot
 * catch a byte the old *writer* produced that the new reader mis-parses. These
 * are those bytes: for each template, the old string and the new one have to
 * decode to the same drawing.
 *
 * Compared on what a reader would notice -- which joints there are, where they
 * are, what they weigh, whether they slide and whether they turn in their slot,
 * and which bodies join which joints. Not compared byte for byte: the new
 * payload is deliberately the short spelling, which is the whole change.
 */
interface Shape {
  joints: string[];
  links: string[];
}

/**
 * `size` is how many times larger the template is published today than it was
 * drawn when the old payload was written (#308), divided back out so the two
 * compare as the same drawing.
 */
function shapeOf(service: MechanismService, size = 1): Shape {
  // Old URLs store thousandths of a user unit; compare their quantized
  // drawing against the precise modern one at that original storage grain.
  const position = (value: number) => Math.round((value / MODEL_SCALE / size) * 1000);
  const mass = (value: number) => Math.round(value * 1000);
  return {
    joints: service.joints
      .map((joint) => {
        const slot = joint instanceof PrisJoint;
        const real = joint instanceof RealJoint;
        return [
          joint.id,
          slot ? 'slot' : 'pin',
          position(joint.x),
          position(joint.y),
          `m=${slot ? mass((joint as PrisJoint).mass) : 0}`,
          `rotates=${slot ? (joint as PrisJoint).rotates : '-'}`,
          `ground=${real ? (joint as RealJoint).ground : '-'}`,
          `input=${real ? (joint as RealJoint).input : '-'}`,
        ].join(' ');
      })
      .sort(),
    links: service.links
      .filter((link): link is RealLink => link instanceof RealLink)
      .map(
        (link) =>
          `${link.id}[${link.joints
            .map((joint) => joint.id)
            .sort()
            .join('')}] m=${mass(link.mass)}`
      )
      .sort(),
  };
}

// Modern encodings retained when the duplicate library cards were retired.
const RETIRED_TEMPLATES: Record<string, string> = {
  Backhoe_Bucket:
    '2v.Ay,Im.5,0.1011.4A,A,01jO,0,0.0B,B,0sb,Py,0.hC,C,018N,HX,0,AB,A,B.0D,D,0Ha,hT,0.4G,G,0,0,0.0H,H,VG,Im,0.4J,J,o0,0P0,0.0K,K,1BI,2i,0.0T,T,1NW,0ee,0..YRAB,AB,0,0,01H-,C_,303e9f,A,B,,.YRCD,CD,0,0,0iz,UV,26A69A,C,D,,.YRDGH,DGH,0,0,4a,Kl,0d125a,D,G,H,,.YRHK,HK,0,0,rH,Ak,00695C,H,K,,.YRJKT,JKT,0,0,16x,0K-,303e9f,J,K,T,,...N_C*3qHKRi',
  Landing_Gear:
    '2v.Ay,5U.5,0.1011.4A,A,Zy,38,0.0B,B,bm,03h,0.GC,C,iS,0Sa,0.4D,D,Cw,JG,0.0E,E,NL,9f,0.hF,F,RL,5z,0,DE,D,E.4G,G,0Zy,38,0.0H,H,0bm,03h,0.GI,I,0iS,0Sa,0.4J,J,0Cw,JG,0.0K,K,0NL,9f,0.hL,L,0RL,5z,0,JK,J,K..YRABC,Starboard leg,0,0,dO,09j,303e9f,A,B,C,,.YRDE,DE,0,0,I7,ET,0d125a,D,E,,.YRBF,BF,0,0,WZ,19,26A69A,B,F,,.YRGHI,Port leg,0,0,0dO,09j,303e9f,G,H,I,,.YRJK,JK,0,0,0I7,ET,0d125a,J,K,,.YRHL,HL,0,0,0WZ,19,00695C,H,L,,...N_j*3XB8Vd',
};

// Modern encodings of templates redrawn since, as they stood before the redraw.
// The 2026-11 review moved both pumps' drive from the beam to the crank, which
// is a different mechanism on purpose, and the elliptical trammel traded its
// driven block for a crank and rod so it could draw its whole ellipse; what
// this file checks is that the old bytes still decode to the drawing they
// always were. The slider-crank inversions were redrawn the same month so that
// each link carries the joints its name says -- the oscillating cylinder had
// its frame and piston swapped -- and the held link is drawn in all four.
const REDRAWN_TEMPLATES: Record<string, string> = {
  Elliptical_Trammel:
    '2v.Ay,Im.5,0.1011.7A,A,Fe,0,0,,,,,,Elliptical trammel.5B,B,0,Fe,OZ.GT,T,AR,5D,0..YRABT,ABT,0,0,8i,6y,26A69A,A,B,T,,...N_.PJB~2~1.5707963267948966,PJT~0~0.6666666666666665,PJT~1~0.33333333333333326,PLABT~2~0.5555555555555555,PLABT~3~0.44444444444444442*2QZxip',
  Pumpjack:
    '2v.Ay,1E8.3,0.1011.4A,A,0gB,0oI,0.0M,M,0QZ,0o1,0.2P,P,0d4,0,0.4S,S,0,0,0.0H,H,o0,0,0.5R,R,r8,0eW,OZ..YRAM,AM,0,0,0YN,0oA,303e9f,A,M,,.YRMP,MP,0,0,0Wq,0P1,26A69A,M,P,,.YRPSH,PSH,0,0,3f,0,0d125a,P,S,H,,.YRHR,HR,0,0,pa,0KG,00695C,H,R,,...N_.PJA~0~-2.6990643176077627,PJA~1~-3.217926632074842,PJM~0~-1.6992015124463058,PJM~1~-3.20136248843078,PJR~1~-2.5922962793631443,PJR~2~1.5707963267948966,PLAM~2~-2.1991329150270342,PLAM~3~-3.2096445602528108,PLMP~2~-2.099600756223153,PLMP~3~-1.60068124421539,PLPSH~2~0.2333333333333334,PLHR~3~-1.2961481396815722q*0iiBXx',
  Slider_Crank_Inversions:
    '2v.Ay,1E8.5,0.1011.6A,A,0,1ba,0,,,,2SG,,Engine (L1 grounded).0B,B,9O,1rp,0.5C,C,kd,1ba,0.4E,E,2M0,1ba,0.6F,F,2em,1ba,0,,,,2SG,,Quick return (L2 grounded).1G,G,2z4,28m,0,EH,E,H.0H,H,3BQ,2Lg,0.6J,J,0,0,0,,,,2SG,,Oscillating cylinder (L3 grounded).1K,K,0EN,C3,0,MN,M,N.4M,M,ee,0,0.0N,N,0QY,Ek,0.6P,P,2M0,0,0,,,,2SG,,Pendulum pump (L4 grounded).0Q,Q,2yB,Dv,0.5R,R,38n,0,0..YRAB,L2,0,0,4i,1ji,26A69A,A,B,,.YRBC,L3,0,0,S0,1ji,0d125a,B,C,,.YRFG,L3,0,0,2ow,1tA,0d125a,F,G,,.YREH,L1,0,0,2mj,1zd,303e9f,E,H,,.YREF,L2,0,0,2VO,1ba,26A69A,E,F,,.YRJK,L2,0,0,07C,62,26A69A,J,K,,.YRMN,L1,0,0,73,7N,303e9f,M,N,,.YRJM,L3,0,0,KK,0,0d125a,J,M,,.YRPQ,L3,0,0,2f6,6z,0d125a,P,Q,,.YRQR,L2,0,0,32U,6z,26A69A,Q,R,,...N_.PJB~0~0.6000000000000001,PJB~1~7.539230484541326,PJC~0~2.9832750575625973,PJG~1~8.75166604983954,PJH~0~13.018020215097142,PJH~1~9.57849603039979,PJK~0~-0.9192533317427735,PJK~1~0.7713451316238473,PJN~0~-1.697975127872526,PJN~1~0.9420243097654809,PJQ~0~12.043200814043361,PJQ~1~0.8892523726467387,PJR~0~12.84894904875576,PLAB~2~0.30000000000000004,PLAB~3~7.019615242270663,PLBC~2~1.7916375287812984,PLBC~3~7.019615242270663,PLFG~3~7.62583302491977,PLEH~2~11.30901010754857,PLEH~3~8.039248015199895,PLJK~2~-0.45962666587138673,PLJK~3~0.38567256581192366,PLMN~2~0.4510124360637371,PLMN~3~0.47101215488274045,PLPQ~2~10.82160040702168,PLPQ~3~0.44462618632336937,PLQR~2~12.446074931399561,PLQR~3~0.44462618632336937d*2JuvIm',
  Pumping_Field:
    '2v.Ay,1E8.5,0.1011.4A,A,0gB,0oI,0.0B,B,0QZ,0o1,0.2C,C,0d4,0,0,,,,2SG.4D,D,0,0,0.0E,E,o0,0,0.5F,F,r8,0eW,OZ.4H,H,2Wz,0oI,0.0I,I,2mb,0o1,0.2J,J,2a4,0,0,,,,1z0.4K,K,3B8,0,0.0L,L,3z8,0,0.5M,M,40G,0eW,OZ.4O,O,5i5,0oI,0.0P,P,5xj,0o1,0.2Q,Q,5lC,0,0,,,,2xW.4R,R,6MG,0,0.0S,S,78G,0,0.5T,T,7BO,0eW,OZ..YRAB,AB,0,0,0YN,0oA,303e9f,A,B,,.YRBC,BC,0,0,0Wq,0P1,26A69A,B,C,,.YRCDE,CDE,0,0,3f,0,0d125a,C,D,E,,.YREF,EF,0,0,pa,0KG,00695C,E,F,,.YRHI,HI,0,0,2en,0oA,303e9f,H,I,,.YRIJ,IJ,0,0,2gK,0P1,26A69A,I,J,,.YRJKL,JKL,0,0,3En,0,0d125a,J,K,L,,.YRLM,LM,0,0,3_i,0KG,00695C,L,M,,.YROP,OP,0,0,5pv,0oA,303e9f,O,P,,.YRPQ,PQ,0,0,5rS,0P1,26A69A,P,Q,,.YRQRS,QRS,0,0,6Pv,0,0d125a,Q,R,S,,.YRST,ST,0,0,79q,0KG,00695C,S,T,,...N_.PJA~0~-2.6990643176077627,PJA~1~-3.217926632074842,PJB~0~-1.6992015124463058,PJB~1~-3.20136248843078,PJF~1~-2.5922962793631443,PJF~2~1.5707963267948966,PJH~0~10.300935682392238,PJH~1~-3.217926632074842,PJI~0~11.300798487553694,PJI~1~-3.20136248843078,PJM~1~-2.5922962793631443,PJM~2~1.5707963267948966,PJO~0~23.300935682392236,PJO~1~-3.217926632074842,PJP~0~24.3007984875537,PJP~1~-3.20136248843078,PJT~1~-2.5922962793631443,PJT~2~1.5707963267948966,PLAB~2~-2.1991329150270342,PLAB~3~-3.2096445602528108,PLBC~2~-2.099600756223153,PLBC~3~-1.60068124421539,PLCDE~2~0.2333333333333334,PLEF~3~-1.2961481396815722,PLHI~2~10.800867084972966,PLHI~3~-3.2096445602528108,PLIJ~2~10.900399243776846,PLIJ~3~-1.60068124421539,PLJKL~2~13.233333333333334,PLLM~2~16.299999999999997,PLLM~3~-1.2961481396815722,PLOP~2~23.800867084972964,PLOP~3~-3.2096445602528108,PLPQ~2~23.900399243776846,PLPQ~3~-1.60068124421539,PLQRS~2~26.233333333333334,PLST~2~29.299999999999997,PLST~3~-1.2961481396815722z*1GHiUP',
};

describe('the payloads a release before Stage 1 actually shipped', () => {
  for (const [name, legacy] of Object.entries(LEGACY_TEMPLATE_PAYLOADS)) {
    it(`${name} opens as the mechanism it is today`, () => {
      // Retired cards remain valid shared mechanisms; compare against the retained modern baseline.
      const current =
        REDRAWN_TEMPLATES[name] ??
        TEMPLATE_LINKAGES[name as keyof typeof TEMPLATE_LINKAGES] ??
        RETIRED_TEMPLATES[name];
      expect(current, `${name} is still a template`).toBeDefined();

      const was = shapeOf(buildMechanismFixture(legacy).service);
      const resized = REDRAWN_TEMPLATES[name]
        ? undefined
        : LIBRARY_TEMPLATE_SIZES[name as keyof typeof LIBRARY_TEMPLATE_SIZES];
      const now = shapeOf(buildMechanismFixture(current).service, resized?.factor);

      // The old spelling has one extra joint per slider -- the coincident pin
      // the fold keeps the letter of -- so a payload that decoded without
      // folding would show up here as a joint count that does not match.
      expect(was.joints.length, 'same joints').toBe(now.joints.length);
      expect(was).toEqual(now);
    });
  }
});

/**
 * What a reader of a version 2 document has to find in it, written as that
 * release held it in memory -- not as anything today's encoder writes -- at
 * the URL's storage grain of thousandths of a user unit.
 */
interface ReleaseMeaning {
  length: LengthUnit;
  angle: AngleUnit;
  force: ForceUnit;
  /** Signed rpm, counter-clockwise positive: the document-wide speed and direction. */
  drive: number;
  joints: string[];
  links: string[];
  forces: string[];
  /** After the crank has turned 30 degrees, where `joint` stood in that release's own solve. */
  at30: { joint: string; x: number; y: number };
  /** What every sample pose must keep, worked out from the stored geometry alone. */
  invariant: (positions: (id: string) => { x: number; y: number }[]) => void;
}

const grain = (value: number) => (value / MODEL_SCALE).toFixed(3);

function meaningOf(fixture: MechanismFixture) {
  const service = fixture.service;
  const joints = service.joints.map((joint) => {
    const real = joint as RealJoint;
    const slot =
      joint instanceof PrisJoint
        ? ` slot m=${joint.mass} rotates=${joint.rotates} angle=${joint.angle_rad}`
        : '';
    const flags = (['ground', 'input', 'isWelded'] as const)
      .filter((flag) => real[flag])
      .map((flag) => ` ${flag === 'isWelded' ? 'welded' : flag}`);
    // Zero is "follow the document's speed", which is all a version 2 URL can say.
    return `${joint.id} (${grain(joint.x)}, ${grain(joint.y)})${slot}${flags.join('')}, own speed ${real.driveSpeed}`;
  });
  const link = (body: RealLink): string =>
    `${body.id} m=${body.mass} I=${body.massMoI}` +
    (body.subset.length
      ? ` [${body.subset.map((part) => link(part as RealLink)).join(' | ')}]`
      : '');
  const links = service.links.map((body) => link(body as RealLink));
  const forces = service.forces.map(
    (force) =>
      `${force.id} on ${force.link.id}: ${force.mag} ${force.local ? 'local' : 'grid'} at ` +
      `(${grain(force.startCoord.x)}, ${grain(force.startCoord.y)}) toward ` +
      `${Math.round((force.angleRad * 180) / Math.PI)} deg`
  );
  const input = service.joints.find((joint) => (joint as RealJoint).input) as RealJoint;
  return { joints, links, forces, drive: service.driveSpeedOf(input) };
}

/** Every sample's position of one joint, in user units. */
function positionsIn(fixture: MechanismFixture) {
  return (id: string) =>
    fixture.mechanism.joints.map((pose) => {
      const joint = pose.find((one) => one.id === id)!;
      return { x: joint.x / MODEL_SCALE, y: joint.y / MODEL_SCALE };
    });
}

/** The sample at which crank AB has turned 30 degrees the way the drive says. */
function sampleAt30Degrees(fixture: MechanismFixture, drive: number): number {
  const a = positionsIn(fixture)('A')[0];
  const b = positionsIn(fixture)('B');
  const turn = (Math.sign(drive) * Math.PI) / 6;
  const target = {
    x: a.x + (b[0].x - a.x) * Math.cos(turn) - (b[0].y - a.y) * Math.sin(turn),
    y: a.y + (b[0].x - a.x) * Math.sin(turn) + (b[0].y - a.y) * Math.cos(turn),
  };
  const miss = b.map((at) => Math.hypot(at.x - target.x, at.y - target.y));
  const best = miss.indexOf(Math.min(...miss));
  expect(miss[best], 'a sample 30 degrees on').toBeLessThan(1e-3);
  // A whole turn passes every angle, so only an early sample shows which way it went.
  expect(best, 'reached by turning the way the drive says').toBeLessThan(b.length / 4);
  return best;
}

const distance = (p: { x: number; y: number }, q: { x: number; y: number }) =>
  Math.hypot(p.x - q.x, p.y - q.y);

const RELEASE_CASES: { name: string; payload: string; expected: ReleaseMeaning }[] = [
  {
    name: 'a slider-crank saved as a file in inches, turning 37 rpm counter-clockwise',
    payload: MAIN_RELEASE_PAYLOADS.file,
    expected: {
      length: LengthUnit.INCH,
      angle: AngleUnit.RADIAN,
      force: ForceUnit.LBF,
      drive: 37,
      // The release's slider was three records: prismatic D, the pin C over it
      // and a piston CD carrying the block's 1.25 lbm. It folds to one slider
      // that keeps the pin's letter and the piston's mass.
      joints: [
        'A (-1.213, -0.015) ground input, own speed 0',
        'B (-0.878, 0.940), own speed 0',
        'C (1.127, 0.453) slot m=1.25 rotates=true angle=0 ground, own speed 0',
      ],
      // AB's 0.002 is the template's 1 g converted to lbm, as that release stored it.
      links: ['AB m=0.002 I=0.342', 'BC m=2.5 I=0.75'],
      forces: ['F1 on BC: 15 grid at (0.124, 0.697) toward -90 deg'],
      at30: { joint: 'C', x: 0.5945, y: 0.4531 },
      invariant: (at) => {
        // Stroke of an offset slider-crank, from the stored lengths alone:
        // r = |AB|, l = |BC|, offset e = 0.468 between A and the slide line.
        const [r, l, e] = [Math.hypot(0.335, 0.955), Math.hypot(2.005, 0.487), 0.468];
        const xs = at('C').map((p) => p.x);
        expect(Math.max(...xs)).toBeCloseTo(-1.213 + Math.sqrt((l + r) ** 2 - e * e), 3);
        expect(Math.min(...xs)).toBeCloseTo(-1.213 + Math.sqrt((l - r) ** 2 - e * e), 3);
        at('C').forEach((p) => expect(p.y).toBeCloseTo(0.453, 6));
      },
    },
  },
  {
    name: 'a welded four-bar shared as a link in meters, turning 12 rpm clockwise',
    payload: payloadOfAddress(MAIN_RELEASE_PAYLOADS.url)!,
    expected: {
      length: LengthUnit.METER,
      angle: AngleUnit.DEGREE,
      force: ForceUnit.NEWTON,
      drive: -12,
      joints: [
        'A (0.000, 0.000) ground input, own speed 0',
        'B (0.000, 0.200), own speed 0',
        'C (0.550, 0.450), own speed 0',
        'D (0.600, 0.000) ground, own speed 0',
        'E (0.300, 0.550) welded, own speed 0',
        'F (0.500, 0.750), own speed 0',
      ],
      // That release stored 0.0001 kg·m² as 0 at its three-decimal grain.
      links: [
        'AB m=0.35 I=0',
        'CD m=0.001 I=0',
        'BCEF m=0.8 I=0.004 [BCE m=0.001 I=0 | FE m=1 I=1]',
      ],
      // Local and flipped: drawn downward from F, it pushes up.
      forces: ['F1 on BCEF: 42 local at (0.500, 0.750) toward 90 deg'],
      at30: { joint: 'F', x: 0.5709, y: 0.7483 },
      invariant: (at) => {
        // The weld makes B, C, E and F one body, so every pose keeps their spacing.
        const [b, c, e, f] = ['B', 'C', 'E', 'F'].map(at);
        b.forEach((_, i) => {
          expect(distance(b[i], f[i])).toBeCloseTo(Math.hypot(0.5, 0.55), 6);
          expect(distance(c[i], f[i])).toBeCloseTo(Math.hypot(0.05, 0.3), 6);
          expect(distance(e[i], f[i])).toBeCloseTo(Math.hypot(0.2, 0.2), 6);
        });
      },
    },
  },
];

describe('the documents the version 2 release on main wrote', () => {
  for (const { name, payload, expected } of RELEASE_CASES) {
    it(`${name} opens, and saves and reopens, meaning what it meant`, () => {
      const opened = buildMechanismFixture(payload);
      const resaved = urlGeneratorFor(opened.service, opened.settings).generateUrlQuery();
      const reopened = buildMechanismFixture(resaved);

      for (const [when, fixture] of [
        ['opened', opened],
        ['reopened', reopened],
      ] as const) {
        const { settings } = fixture;
        expect(
          [settings.lengthUnit.value, settings.angleUnit.value, settings.forceUnit.value],
          `${when} units`
        ).toEqual([expected.length, expected.angle, expected.force]);
        const meaning = meaningOf(fixture);
        expect(meaning.drive, `${when} drive`).toBe(expected.drive);
        expect(meaning.joints, `${when} joints`).toEqual(expected.joints);
        expect(meaning.links, `${when} links`).toEqual(expected.links);
        expect(meaning.forces, `${when} loads`).toEqual(expected.forces);

        expect(fixture.mechanism.isMechanismValid(), `${when} runs`).toBe(true);
        const step = sampleAt30Degrees(fixture, expected.drive);
        const there = positionsIn(fixture)(expected.at30.joint)[step];
        expect(there.x, `${when} ${expected.at30.joint}.x at 30 degrees`).toBeCloseTo(
          expected.at30.x,
          3
        );
        expect(there.y, `${when} ${expected.at30.joint}.y at 30 degrees`).toBeCloseTo(
          expected.at30.y,
          3
        );
        expected.invariant(positionsIn(fixture));
      }
    });
  }
});
