// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { buildMechanism, MechanismFixture } from '../../test-utils/verification/fixture';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import {
  Action,
  actionOfFix,
  followAdvice,
  readDrawing,
} from '../../test-utils/verification/follow-advice';
import { plateGroundedEverywhereFixture } from '../../test-utils/verification/mobility-fixtures';
import { partitionMechanisms } from '../../app/model/mechanism/mechanism-partition';
import { unassignedIssues } from '../../app/model/mechanism/unassigned-issues';
import { IssueKind, IssueSeverity, SetupIssue } from '../../app/model/mechanism/setup-issue';
import { isPart, textOf } from '../../app/model/prose';
import { read } from '../../test-utils/verification/issue-text';
import {
  braceAtInputFixture,
  bracedScotchYokeFixture,
  couplerInputAndHangingLinkFixture,
  crankLockedAtASlotPinFixture,
  deletedRockerFixture,
  frameBarFixture,
  groundedKneeLeftUnweldedFixture,
  groundedWattJointFixture,
  hangingLinkNoInputFixture,
  inputOnCouplerPointFixture,
  inputOnTheWeldedKneeFixture,
  linkHangingFromPivotFixture,
  lockedRockerBesideCouplerFixture,
  missingCouplerFixture,
  rockerBesideCouplerFixture,
  rockerOnTheCouplerPinFixture,
  secondCrankOnTheInputFixture,
  rodShortOfTheCrankPinFixture,
  sixBarLinkHungBesideAJointFixture,
  STUDENT_MISTAKE_GALLERY,
  strayLinkFixture,
  plateHeldByAGroundedLinkFixture,
  plateWithTwoHangingLinksFixture,
  twoInputsFixture,
  unweldedKneeFixture,
  weldedCouplerPinFixture,
  yokeOnPinInSlotFixture,
} from '../../test-utils/verification/student-mistake-fixtures';

/**
 * What the setup drawer decides about each mistake the student-mistakes sweep
 * taught it to name -- which issue, which edits in which order, whether the
 * drawing still runs -- and that doing what it says makes the drawing run. The
 * sweep measures the advice over hundreds of drawings; this pins the decision,
 * one drawing each, where a reviewer can read it.
 */

/**
 * An issue as its kind and the edits its fixes make. A fix no edit parses
 * ("Remove Input from joint D") is read as the parts it links to.
 */
interface Said {
  kind: IssueKind;
  fixes: (Action | string[])[];
  severity?: IssueSeverity;
}

function asSaid(issue: SetupIssue): Said {
  return {
    kind: issue.kind,
    fixes: issue.fixes.map(
      (fix) => actionOfFix(fix) ?? fix.filter(isPart).map((piece) => piece.part.id)
    ),
    ...(issue.severity === 'blocker' ? {} : { severity: issue.severity }),
  };
}

/** Every issue of every machine, whether each runs, and the frame and loose geometry. */
function said(fixture: MechanismFixture) {
  const { machines, drawing } = readDrawing(fixture);
  const { unassigned } = partitionMechanisms(drawing.joints, drawing.links, []);
  return {
    issues: machines.flatMap(({ readiness }) => readiness.checks.map(asSaid)),
    ready: machines.map(({ readiness }) => readiness.ready),
    unassigned: unassignedIssues(unassigned, drawing.joints).map(asSaid),
  };
}

const issue = (kind: IssueKind, ...fixes: Said['fixes']): Said => ({ kind, fixes });
const onJoint =
  (kind: Extract<Action, { joint: string; onto?: never }>['kind']) => (joint: string) =>
    ({ kind, joint }) as Action;
const [unweld, weld, ground, unground, prismatic, pinInSlot, input, attach] = (
  ['unweld', 'weld', 'ground', 'unground', 'prismatic', 'pin-in-slot', 'move-input'] as const
)
  .map(onJoint)
  .concat((joint: string): Action => ({ kind: 'attach', joint }));
const deleteLink = (link: string): Action => ({ kind: 'delete-link', link });
const addLink = (joints: string): Action => ({ kind: 'add-link', joints });
const merge = (joint: string, onto: string): Action => ({ kind: 'merge', joint, onto });
const then = (first: Action, second: Action): Action => ({ kind: 'then', first, second });

interface Case {
  name: string;
  fixture: () => MechanismFixture;
  issues: Said[];
  ready?: boolean[];
  unassigned?: Said[];
}

const CASES: Case[] = [
  {
    name: 'offers to unweld a pin welded by mistake',
    fixture: weldedCouplerPinFixture,
    issues: [issue('over-constrained', unweld('C'))],
  },
  {
    name: 'names two joints dropped beside each other, in both machines they made',
    fixture: rockerBesideCouplerFixture,
    issues: [
      issue('joints-beside-each-other', merge('E', 'C')),
      issue('joints-beside-each-other', merge('E', 'C')),
    ],
  },
  {
    // One machine, not a four-bar and a link beside it: a reader who hangs a
    // link off a pivot the linkage uses has drawn one thing, and it does not run.
    name: 'counts a link hanging from a pivot as part of the linkage on that pivot',
    fixture: linkHangingFromPivotFixture,
    ready: [false],
    issues: [issue('wrong-freedom', deleteLink('DE'), weld('D'), ground('E'))],
  },
  {
    name: 'names the links on an input pivot, and the one to take off it',
    fixture: braceAtInputFixture,
    issues: [issue('input-turns-several-links', deleteLink('AC'))],
  },
  {
    name: 'warns that a second input is ignored, and runs from the first',
    fixture: twoInputsFixture,
    ready: [true],
    issues: [{ ...issue('several-inputs', ['D']), severity: 'warning' }],
  },
  {
    name: 'names a stray link, and runs the mechanism beside it',
    fixture: strayLinkFixture,
    ready: [true],
    issues: [],
    unassigned: [
      {
        ...issue('link-attached-to-nothing', ground('E'), deleteLink('EF')),
        severity: 'unassigned',
      },
    ],
  },
  {
    // The halves share the grounded joint, so they are one machine and hear
    // one issue, not the same issue twice.
    name: 'ungrounds the joint that split a six-bar in two',
    fixture: groundedWattJointFixture,
    issues: [issue('over-constrained', unground('E'))],
  },
  {
    // Joining C to the pivot left behind first: it is the drawing that was
    // there. Deleting BC is listed too, and welding it to the crank as an arm;
    // a new pivot is not, with an old one standing right there to join.
    name: 'joins a free end to the pivot its deleted link left behind',
    fixture: deletedRockerFixture,
    issues: [issue('wrong-freedom', addLink('CD'), deleteLink('BC'), weld('B'))],
  },
  {
    name: 'runs with the frame drawn as a bar between its pivots',
    fixture: frameBarFixture,
    ready: [true],
    issues: [],
  },
  {
    name: 'says which joint can take an input set on a coupler point',
    fixture: inputOnCouplerPointFixture,
    issues: [issue('input-misplaced', input('A'))],
  },
  {
    // Welding B or E counts too, and so does grounding E, but each changes a
    // link the reader drew to turn about a pivot: they are listed after C, and
    // the list stops at three.
    name: 'welds a bent coupler at its knee, before anything that changes another link',
    fixture: unweldedKneeFixture,
    issues: [issue('wrong-freedom', weld('C'), weld('E'), ground('E'))],
  },
  {
    // B Prismatic counts as well, but B rides a slot in the moving yoke, and
    // the solver refuses a Prismatic joint on a moving carrier; it is not offered.
    name: "makes a Scotch yoke's guide Prismatic, so the yoke slides without turning",
    fixture: yokeOnPinInSlotFixture,
    issues: [issue('wrong-freedom', prismatic('C'))],
  },
  {
    // The solver stops at the count, and used to say only that; the input was
    // asked for once the count was fixed. With no input to hold, a fix has to
    // leave a freedom some joint could drive: grounding B, or welding it,
    // leaves one -- the hanging link's.
    name: 'says a count that is wrong and an input that is missing together',
    fixture: hangingLinkNoInputFixture,
    issues: [issue('wrong-freedom', deleteLink('CE'), attach('E')), issue('no-input', input('A'))],
  },
  {
    name: 'says an input that cannot be one beside the count, which is not its doing',
    fixture: couplerInputAndHangingLinkFixture,
    issues: [
      issue('input-misplaced', input('A')),
      issue('wrong-freedom', deleteLink('CF'), attach('F')),
    ],
  },
  {
    // Every way out for each, the two for one link together: deleting it, or
    // holding its free end to ground.
    name: 'says what each loose link needs, where no single edit is enough',
    fixture: plateWithTwoHangingLinksFixture,
    issues: [issue('wrong-freedom', deleteLink('AB'), attach('A'), deleteLink('FG'), attach('G'))],
  },
  {
    // Neither leaves exactly one freedom, because AB still hangs loose -- the
    // next issue, once the input can turn.
    name: 'names what frees a stuck input, though a loose link will still need its own fix',
    fixture: plateHeldByAGroundedLinkFixture,
    issues: [issue('input-cannot-move', unground('G'), deleteLink('FG'))],
  },
  {
    name: 'says a crank locked by a grounded link at a slot pin cannot turn, not that it is at a limit',
    fixture: crankLockedAtASlotPinFixture,
    issues: [issue('input-cannot-move', unground('J'), deleteLink('IJ'))],
  },
  {
    // H sits a hair from F, but joining them braces the six-bar rigid: the
    // merge is counted on the whole machine, and it is not offered.
    name: 'counts a link hung beside a joint with the linkage, and does not brace it there',
    fixture: sixBarLinkHungBesideAJointFixture,
    ready: [false],
    issues: [issue('wrong-freedom', deleteLink('DH'), weld('D'), ground('H'))],
  },
  {
    name: 'joins a rod dropped short of the crank pin, rather than giving it a slider of its own',
    fixture: rodShortOfTheCrankPinFixture,
    ready: [true, false],
    issues: [issue('joints-beside-each-other', merge('D', 'B'))],
  },
  {
    name: 'draws the missing coupler first, and only then offers the rocker its own input',
    fixture: missingCouplerFixture,
    issues: [issue('not-joined', addLink('CB'), input('D'))],
  },
  {
    name: 'names two joints drawn exactly on top of each other',
    fixture: rockerOnTheCouplerPinFixture,
    issues: [
      issue('joints-beside-each-other', merge('E', 'C')),
      issue('joints-beside-each-other', merge('E', 'C')),
    ],
  },
  {
    name: 'drags the joint that is not locked onto the one that is',
    fixture: lockedRockerBesideCouplerFixture,
    issues: [
      issue('joints-beside-each-other', merge('C', 'E')),
      issue('joints-beside-each-other', merge('C', 'E')),
    ],
  },
  {
    // Pin-in-slot at C counts one too, but the yoke then starts at a limit: it
    // is listed after the edit that leaves the drawing ready to play.
    name: 'deletes a brace across a Scotch yoke before freeing a guide that starts at a limit',
    fixture: bracedScotchYokeFixture,
    issues: [issue('over-constrained', deleteLink('BD'), pinInSlot('C'))],
  },
  {
    name: 'moves an input off a welded knee, and does not unweld a knee that counts two',
    fixture: inputOnTheWeldedKneeFixture,
    issues: [issue('input-misplaced', input('A'))],
  },
  {
    name: 'names both edits where a knee was grounded and its weld left off',
    fixture: groundedKneeLeftUnweldedFixture,
    issues: [
      issue(
        'over-constrained',
        then(unground('C'), weld('C')),
        then(unground('C'), weld('B')),
        then(unground('C'), weld('E'))
      ),
    ],
  },
  {
    name: 'lets a plate grounded at every joint turn by leaving it one support',
    fixture: plateGroundedEverywhereFixture,
    issues: [],
    unassigned: [
      {
        ...issue('link-grounded-throughout', then(unground('A'), unground('B'))),
        severity: 'unassigned',
      },
    ],
  },
];

describe('what the drawer decides about a mistake it has learned to name', () => {
  for (const { name, fixture, issues, ready, unassigned } of CASES) {
    it(name, () => {
      const seen = said(fixture());
      expect(seen.issues).toEqual(issues);
      if (ready) expect(seen.ready).toEqual(ready);
      if (unassigned) expect(seen.unassigned).toEqual(unassigned);
    });
  }

  it('names each fix by the control it uses, in the Edit panel and menu words', () => {
    const cases: [() => MechanismFixture, string][] = [
      [weldedCouplerPinFixture, 'Set joint C to Revolute'],
      [groundedWattJointFixture, 'Turn off Grounded for joint E'],
      [inputOnCouplerPointFixture, 'Add Input to joint A'],
      [twoInputsFixture, 'Remove Input from joint D'],
    ];
    for (const [fixture, fix] of cases) {
      const { machines } = readDrawing(fixture());
      expect(machines[0].readiness.checks[0].fixes.map(textOf)).toContain(fix);
    }
  });

  it('keeps distinct summaries where one IssueKind covers different causes', () => {
    const cases: [string, () => MechanismFixture, string, string | undefined][] = [
      [
        'near-coincident joints (almost on top)',
        rockerBesideCouplerFixture,
        "Joint E sits almost on top of joint C, but they're two joints.",
        undefined,
      ],
      [
        'rod dropped short (does not quite touch)',
        rodShortOfTheCrankPinFixture,
        'Joint D doesn’t quite touch joint B, so they’re separate joints.',
        undefined,
      ],
      [
        'input on coupler point (only one link)',
        inputOnCouplerPointFixture,
        'Only one link meets at joint E, so it has nothing to turn against.',
        undefined,
      ],
      [
        'plate held by a grounded link (stuck input)',
        plateHeldByAGroundedLinkFixture,
        'Link BDF and link FG are locked in place by the ground.',
        "Input at joint D can't turn",
      ],
      [
        'crank locked at a slot pin (stuck input)',
        crankLockedAtASlotPinFixture,
        'Link HI and link IJ are locked in place by the ground.',
        "Input at joint H can't turn",
      ],
      [
        'missing coupler (two mechanisms)',
        missingCouplerFixture,
        "Nothing joins link CD to link AB, so they're two mechanisms.",
        undefined,
      ],
    ];
    for (const [label, fixture, summary, title] of cases) {
      const checks = readDrawing(fixture()).machines.flatMap((m) => m.readiness.checks);
      expect(read(checks[0]).summary, label).toBe(summary);
      if (title !== undefined) expect(checks[0].title, label).toBe(title);
    }
  });

  it('does not run a drawing whose input pivot joins three bodies', () => {
    // The solver used to pick one pair and play it, under a drawer that said
    // the input could not be one.
    const { machines } = readDrawing(secondCrankOnTheInputFixture());
    expect(machines.map(({ readiness }) => readiness.ready)).toEqual([false]);
    expect(machines[0].readiness.checks[0].kind).toBe('input-misplaced');
    const built = buildMechanism(secondCrankOnTheInputFixture());
    const { mechanisms } = partitionMechanisms(built.joints, built.links, []);
    const solved = new Mechanism(mechanisms[0].joints, mechanisms[0].links, [], [], false, 'cm', 1);
    expect(solved.isMechanismValid()).toBe(false);
    expect(solved.failure).toBe('input-refused');
  });

  it('runs once the drawer is done with it, every one', () => {
    for (const entry of STUDENT_MISTAKE_GALLERY) {
      const walk = followAdvice({
        seed: 0,
        base: entry.name,
        intended: entry.fixture,
        broken: entry.fixture,
        mistakes: [],
      });
      expect(`${entry.name}: ${walk.outcome}`).toBe(
        `${entry.name}: ${entry.runs && walk.steps.length === 0 ? 'runs as drawn' : 'runs'}`
      );
    }
  });
});
