// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { PrisJoint, RealJoint, RevJoint } from '../../app/model/joint';
import { RealLink } from '../../app/model/link';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { createMechanismHarness, MechanismHarness } from '../../test-utils/mechanism-harness';
import { issueText } from '../../app/model/mechanism/setup-issue';

// §6: "this linkage is not valid" is true of every failure and useful for none
// of them. The one-line reason is the setup drawer's own first blocker, title
// and summary, rather than a second set of sentences free to drift from the
// first. What each blocker says is readiness-checks.spec.ts's business.

const S = MODEL_SCALE;

/** A pin, grounded or driven by name rather than by argument position. */
function pin(id: string, x: number, y: number, flags: { ground?: boolean; input?: boolean } = {}) {
  const joint = new RevJoint(id, x * S, y * S);
  joint.ground = flags.ground ?? false;
  joint.input = flags.input ?? false;
  return joint;
}

/** Joints and bars into a real service, then the drawing rebuilt. */
function drawing(harness: MechanismHarness, joints: RealJoint[], bars: [number, number][]) {
  bars.forEach(([i, j]) => {
    const link = new RealLink(joints[i].id + joints[j].id, [joints[i], joints[j]]);
    joints[i].links.push(link);
    joints[j].links.push(link);
    joints[i].connectedJoints.push(joints[j]);
    joints[j].connectedJoints.push(joints[i]);
    harness.service.links.push(link);
  });
  harness.service.joints.push(...joints);
  harness.service.updateMechanism();
  return harness.service;
}

const fourBar = (input: boolean) => [
  pin('A', 0, 0, { ground: true, input }),
  pin('B', 0, 1),
  pin('C', 3, 2),
  pin('D', 4, 0, { ground: true }),
];
const fourBars: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
];

function slotless() {
  const slider = new PrisJoint('C', 3 * S, 0);
  slider.detach();
  return slider;
}

describe('why a mechanism will not run', () => {
  const cases: {
    name: string;
    kind: string;
    joints: () => RealJoint[];
    bars: [number, number][];
  }[] = [
    {
      name: 'too many freedoms',
      kind: 'wrong-freedom',
      joints: () => [pin('A', 0, 0, { ground: true, input: true }), pin('B', 1, 0), pin('C', 2, 0)],
      bars: fourBars.slice(0, 2),
    },
    { name: 'no input', kind: 'no-input', joints: () => fourBar(false), bars: fourBars },
    {
      name: 'a slider with nowhere to slide',
      kind: 'slider-without-slot',
      joints: () => [pin('A', 0, 0, { ground: true, input: true }), pin('B', 0, 1), slotless()],
      bars: fourBars.slice(0, 2),
    },
  ];

  for (const { name, kind, joints, bars } of cases) {
    it(`says the setup drawer's first blocker, for ${name}`, () => {
      const service = drawing(createMechanismHarness(), joints(), bars);
      const first = service
        .readinessOfEachMechanism()
        .flatMap((readiness) => readiness.checks)
        .find((issue) => issue.severity === 'blocker')!;
      expect(first.kind).toBe(kind);
      expect(service.invalidReason()).toBe(issueText(first));
    });
  }

  it('says nothing at all when the mechanism is fine', () => {
    const service = drawing(createMechanismHarness(), fourBar(true), fourBars);
    expect(service.invalidReason()).toBeUndefined();
  });
});
