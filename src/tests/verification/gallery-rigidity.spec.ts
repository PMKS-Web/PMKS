import '../../app/model/joint';
import { bodiesUnder } from '../../app/model/link';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import { solvedDrawing } from '../../test-utils/machine-facts/drawing';
import { publishedCases } from '../../test-utils/oracle/published-cases';

/**
 * Every rigid body in every published mechanism and template keeps its shape at
 * every sample. This used to be written out once per mechanism, as a
 * hand-listed table of bars in each of a dozen spec files; one sweep reads the
 * bodies off the drawing instead, so a new gallery entry is covered without
 * anyone remembering to list its bars.
 */
function worstStretch(mechanism: Mechanism): number {
  const at = mechanism.joints[0].map((joint) => joint.id);
  let worst = 0;
  for (const link of mechanism.links) {
    for (const body of bodiesUnder(link)) {
      for (let a = 0; a < body.joints.length; a++) {
        for (const b of body.joints.slice(a + 1)) {
          const p0 = body.joints[a];
          const drawn = Math.hypot(p0.x - b.x, p0.y - b.y);
          const i = at.indexOf(p0.id);
          const j = at.indexOf(b.id);
          if (i < 0 || j < 0) continue;
          for (const frame of mechanism.joints) {
            const now = Math.hypot(frame[i].x - frame[j].x, frame[i].y - frame[j].y);
            worst = Math.max(worst, Math.abs(now - drawn) / Math.max(drawn, 1e-9));
          }
        }
      }
    }
  }
  return worst;
}

describe('every published mechanism', () => {
  const machines = publishedCases().flatMap((published) =>
    solvedDrawing(published.payload, 'degree')
      .mechanisms.filter((mechanism) => mechanism.isMechanismValid())
      .map((mechanism, index) => ({ name: `${published.title} (M${index + 1})`, mechanism }))
  );

  it('has enough running machines for the sweep to mean something', () => {
    expect(machines.length).toBeGreaterThan(150);
  });

  for (const { name, mechanism } of machines) {
    it(`keeps every body of ${name} the shape it was drawn`, () => {
      expect(mechanism.joints.length).toBeGreaterThan(1);
      expect(worstStretch(mechanism)).toBeLessThan(1e-5);
    });
  }
});
