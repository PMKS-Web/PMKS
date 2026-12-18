// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { Joint } from '../../app/model/joint';
import { Cylinder, cylindersIn } from '../../app/model/cylinder';
import { barrelFillOf, rodFillOf } from '../../app/model/cylinder-skin';
import { LEGACY_TEMPLATE_PAYLOADS } from '../../test-data/legacy-payloads';
import { TEMPLATE_LINKAGES } from '../../app/component/MODALS/templates/template-linkages';
import { FIXTURE_GALLERY, fixturePayload } from '../../test-utils/verification/fixture-gallery';
import { buildMechanismFixture } from '../fixtures/mechanism-fixtures';

/**
 * Every cylinder anyone can already open -- the seventeen payloads a shipped
 * release emitted, the templates the app writes today, and every gallery
 * fixture -- decoded once and asked two things.
 *
 * **Slot order.** Stage 2 of `docs/joint-type-and-cylinder-plan.md` made
 * `slotJointA` the mount and `slotJointB` the inner end (decision S1), and left
 * the old distance rule alive in exactly one place: the reader, which puts an
 * old payload's slot in that order once, on decode. The two rules must agree.
 * The old rule is written out here rather than imported, because the point is
 * to compare against something that is gone.
 *
 * **Rod color.** A rod welded into a larger body uses that body's chosen
 * color; a standalone rod paints in its barrel's color (decision S15). A rod
 * has carried a fill since the format was written, because creation hands every
 * new link the next color off the palette -- and the skin has never drawn it.
 * These payloads store rod colors that differ from their barrels', and a build
 * that simply believed them would recolor every shared link and every card in
 * the library at once. `ownColor` is what stands between the two.
 */
function mountByTheOldRule(cylinder: Cylinder): Joint {
  const from = cylinder.mountB;
  const reach = (end: Joint) => Math.hypot(end.x - from.x, end.y - from.y);
  return reach(cylinder.mountA) >= reach(cylinder.inner) ? cylinder.mountA : cylinder.inner;
}

interface Reading {
  cylinders: number;
  /** Cylinders whose decoded slot order the old distance rule disputes. */
  disagreements: string[];
  /** Members drawn in a color nobody chose for them. */
  repainted: string[];
  /** Rods carrying a color that the skin has never drawn — the whole hazard. */
  strayColors: number;
}

function reading(payload: string): Reading {
  const found = cylindersIn(buildMechanismFixture(payload).service.joints);
  return {
    cylinders: found.length,
    disagreements: found
      .filter((cylinder) => mountByTheOldRule(cylinder).id !== cylinder.mountA.id)
      .map((cylinder) => `${cylinder.barrel.id}: A is ${cylinder.mountA.id}`),
    repainted: found
      .filter(
        (cylinder) =>
          cylinder.rod.ownColor ||
          rodFillOf(cylinder) !==
            (cylinder.rodRoot.subset.length ? cylinder.rodRoot.fill : barrelFillOf(cylinder))
      )
      .map(
        (cylinder) => `${cylinder.rod.id}: ${rodFillOf(cylinder)} beside ${barrelFillOf(cylinder)}`
      ),
    strayColors: found.filter((cylinder) => cylinder.rod.fill !== barrelFillOf(cylinder)).length,
  };
}

const SOURCES: Record<string, () => [string, string][]> = {
  'as a release before Stage 1 emitted it': () => Object.entries(LEGACY_TEMPLATE_PAYLOADS),
  'as the app writes it today': () => Object.entries(TEMPLATE_LINKAGES),
  'as a gallery fixture': () =>
    FIXTURE_GALLERY.map((entry) => [entry.name, fixturePayload(entry.fixture)]),
};

const readings = new Map<string, [string, Reading][]>();
function readSource(source: string): [string, Reading][] {
  if (!readings.has(source)) {
    readings.set(
      source,
      SOURCES[source]().map(([name, payload]) => [name, reading(payload)])
    );
  }
  return readings.get(source)!;
}

describe('every cylinder payload in circulation', () => {
  for (const source of Object.keys(SOURCES)) {
    it(`keeps the old slot order and the authored rod color, ${source}`, () => {
      const read = readSource(source);
      expect(read.flatMap(([name, one]) => one.disagreements.map((d) => `${name}: ${d}`))).toEqual(
        []
      );
      expect(read.flatMap(([name, one]) => one.repainted.map((r) => `${name}: ${r}`))).toEqual([]);
    });
  }

  it('is asked about cylinders that really do store a second color', () => {
    // A guard on the guard, twice over. Every assertion above passes trivially
    // if nothing decodes to a cylinder -- and the color check passes just as
    // trivially if the rods happen to store the color they are drawn in, the
    // one case where believing the record would be harmless.
    const gallery = readSource('as a gallery fixture').filter(([, one]) => one.cylinders > 0);
    expect(gallery.length).toBeGreaterThan(3);
    const shipped = [
      ...readSource('as a release before Stage 1 emitted it'),
      ...readSource('as the app writes it today'),
    ].filter(([, one]) => one.cylinders > 0);
    expect(shipped.length).toBeGreaterThan(3);
    expect(
      shipped.reduce((sum, [, one]) => sum + one.strayColors, 0),
      'rods storing a color the skin has never drawn'
    ).toBeGreaterThan(3);
  });
});
