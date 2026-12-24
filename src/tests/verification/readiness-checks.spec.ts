// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { partitionMechanisms } from '../../app/model/mechanism/mechanism-partition';
import { ReadinessHelpers, readinessOf } from '../../app/model/mechanism/readiness';
import { unassignedIssues } from '../../app/model/mechanism/unassigned-issues';
import { Cylinder } from '../../app/model/cylinder';
import { RealJoint } from '../../app/model/joint';
import { RealLink } from '../../app/model/link';
import { textOf } from '../../app/model/prose';
import { buildMechanism, MechanismFixture } from '../../test-utils/verification/fixture';
import { read } from '../../test-utils/verification/issue-text';
import { actionOfFix } from '../../test-utils/verification/follow-advice';
import { SetupIssue } from '../../app/model/mechanism/setup-issue';

/**
 * What the app tells a student who has pressed play and got nothing.
 *
 * Every one of these situations used to arrive as the same silence, or at best
 * as one first-blocker-wins sentence about the whole drawing. What is checked
 * here is not that a message exists but that it is the *right* message for the
 * solver's actual reason, and that it names a way out — a blocker that only
 * describes the wall leaves the reader exactly where they were.
 */
describe('why a mechanism will not run', () => {
  const noHelpers: ReadinessHelpers = {
    strokeWarning: () => undefined,
    describeSpeed: () => '20.00 RPM CCW',
  };

  function checksFor(fixture: MechanismFixture, helpers = noHelpers) {
    const built = buildMechanism(fixture);
    const { mechanisms } = partitionMechanisms(built.joints, built.links, built.forces);
    return readinessOf(mechanisms[0], built.mechanism, helpers);
  }

  const actions = (issue: SetupIssue) => issue.fixes.map(actionOfFix);

  const workingFourBar: MechanismFixture = {
    joints: [
      { id: 'A', x: 0, y: 0, ground: true, input: true },
      { id: 'B', x: 0, y: 1 },
      { id: 'C', x: 3, y: 2 },
      { id: 'D', x: 4, y: 0, ground: true },
    ],
    links: [{ joints: 'AB' }, { joints: 'BC' }, { joints: 'CD' }],
    inputAngVel: 1,
  };

  // Grounded at one end only, so the chain flaps: mobility 2.
  const looseChain: MechanismFixture = {
    joints: [
      { id: 'A', x: 0, y: 0, ground: true, input: true },
      { id: 'B', x: 1, y: 0 },
      { id: 'C', x: 2, y: 0 },
    ],
    links: [{ joints: 'AB' }, { joints: 'BC' }],
    inputAngVel: 1,
  };

  // The slider is a joint of the grounded chain, so it is part of that
  // mechanism. A detached slider hanging off nothing else is a different
  // situation entirely -- it never reaches ground, so it is unassigned
  // geometry rather than a broken mechanism, and a case below covers it.
  const sliderWithoutSlot: MechanismFixture = {
    ...workingFourBar,
    sliders: [{ at: 'C', on: { carrier: 'AB', a: 'A', b: 'B' } }],
    detach: ['C'],
  };

  const noInput: MechanismFixture = {
    ...workingFourBar,
    joints: workingFourBar.joints.map((joint) => ({ ...joint, input: false })),
  };

  function floatingReports() {
    const built = buildMechanism({
      ...workingFourBar,
      joints: [
        ...workingFourBar.joints,
        { id: 'E', x: 0, y: 6 },
        { id: 'F', x: 2, y: 7 },
        { id: 'G', x: 9, y: 9 },
      ],
      links: [...workingFourBar.links, { joints: 'EF' }],
    });
    return unassignedIssues(
      partitionMechanisms(built.joints, built.links, built.forces).unassigned
    );
  }

  it('says nothing at all about a mechanism that runs', () => {
    const readiness = checksFor(workingFourBar);

    expect(readiness.ready).toBe(true);
    expect(readiness.checks).toEqual([]);
  });

  it('counts the degrees of freedom and points at the free end that carries the extra one', () => {
    const readiness = checksFor(looseChain);

    expect(readiness.ready).toBe(false);
    expect(readiness.checks.map((check) => [check.kind, check.severity])).toEqual([
      ['wrong-freedom', 'blocker'],
    ]);
    // C hangs on one link, and that is where the second degree of freedom
    // lives. Grounding C would leave the pair rigid, so the way out is a link
    // from C to ground. The counted fix is deleting BC, so it comes first.
    const ways = actions(readiness.checks[0]);
    expect(ways[0]).toEqual({ kind: 'delete-link', link: 'BC' });
    expect(ways).toContainEqual({ kind: 'attach', joint: 'C' });
    expect(ways).not.toContainEqual({ kind: 'ground', joint: 'C' });
    expect(read(readiness.checks[0]).parts).toEqual(expect.arrayContaining(['BC', 'C']));
  });

  it('reports the mobility first, and the missing input beside it', () => {
    // Giving this an input would not make it run, so the count is first.
    // Neither waits on the other, so both are said at once.
    const readiness = checksFor({
      ...looseChain,
      joints: looseChain.joints.map((joint) => ({ ...joint, input: false })),
    });

    expect(readiness.checks.map((check) => check.kind)).toEqual(['wrong-freedom', 'no-input']);
  });

  it('names a joint that could take the drive when nothing is driven', () => {
    const readiness = checksFor(noInput);

    expect(readiness.checks.map((check) => check.kind)).toEqual(['no-input']);
    // Names a joint that can actually take the job, so the fix is an answer
    // rather than a place to start looking.
    expect(actions(readiness.checks[0])).toEqual([
      { kind: 'move-input', joint: expect.stringMatching(/^[A-Z]$/) },
    ]);
    expect(read(readiness.checks[0]).parts).toHaveLength(1);
  });

  it('names the slider when one has nothing to slide along', () => {
    const [check] = checksFor(sliderWithoutSlot).checks;

    expect(check.kind).toBe('slider-without-slot');
    expect(check.fixes).toHaveLength(2);
    expect(read(check).parts).toEqual(['C', 'C', 'C']);
    expect(actions(check)).toContainEqual({ kind: 'ground', joint: 'C' });
  });

  it('leaves a good linkage alone when a detached slider floats beside it', () => {
    // Splitting the drawing changed this for the better: the four-bar used to
    // be dragged down by the dangling slider, because both were one mechanism.
    // Now the slider simply never reaches ground.
    const built = buildMechanism({
      ...workingFourBar,
      joints: [...workingFourBar.joints, { id: 'E', x: 1.5, y: 1.5 }],
      sliders: [{ at: 'E', on: { carrier: 'BC', a: 'B', b: 'C' } }],
      detach: ['E'],
    });
    const { mechanisms, unassigned } = partitionMechanisms(built.joints, built.links, built.forces);

    expect(mechanisms).toHaveLength(1);
    expect(mechanisms[0].joints.map((j) => j.id).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(unassigned.floatingChains.length + unassigned.looseJoints.length).toBeGreaterThan(0);
  });

  it('reports a drive the actuator cannot describe, even on a solved mechanism', () => {
    // The refusal is asked of every mechanism, not only broken ones: the toggle
    // guards this, but a later edit can add a third body to a joint that was
    // legitimately driven when it was switched on.
    const built = buildMechanism(workingFourBar);
    const { mechanisms } = partitionMechanisms(built.joints, built.links, built.forces);
    // A brace drawn from the input's pivot after the input was set, and after
    // the solve: the pivot now joins three bodies.
    const [a, c] = ['A', 'C'].map((id) => built.joints.find((one) => one.id === id) as RealJoint);
    a.links.push(new RealLink('AC', [a, c]));
    const readiness = readinessOf(mechanisms[0], built.mechanism, noHelpers);

    expect(readiness.ready).toBe(false);
    expect(readiness.checks[0].severity).toBe('blocker');
    expect(readiness.checks[0].kind).toBe('input-turns-several-links');
    expect(readiness.checks[0].title).toContain('Joint A');
    expect(read(readiness.checks[0]).parts).toEqual(expect.arrayContaining(['AB', 'AC']));
  });

  it('treats a cylinder that cannot use its whole stroke as a warning, not a blocker', () => {
    const built = buildMechanism(workingFourBar);
    const [a, b] = ['A', 'B'].map((id) => built.joints.find((one) => one.id === id)!);
    const barrel = built.links.find((link) => link.id === 'AB')!;
    const cylinder = { barrel, mountA: a, mountB: b } as unknown as Cylinder;
    const readiness = checksFor(workingFourBar, {
      ...noHelpers,
      strokeWarning: () => ({ cylinder, percent: 40 }),
    });

    // It runs, and every number it reports is right; there is simply something
    // about the result worth knowing.
    expect(readiness.ready).toBe(true);
    expect(readiness.checks.map((check) => [check.kind, check.severity])).toEqual([
      ['stroke-use', 'warning'],
    ]);
    expect(readiness.checks[0].title).toContain('uses 40% of its stroke');
  });

  it('tells a floating chain what it is missing, and a lone joint what it is', () => {
    const reports = floatingReports();

    expect(reports.map((report) => report.kind)).toEqual([
      'link-attached-to-nothing',
      'joint-without-link',
    ]);
    expect(actions(reports[0])).toEqual([
      { kind: 'ground', joint: 'E' },
      { kind: 'delete-link', link: 'EF' },
    ]);
    expect(actions(reports[1])[1]).toEqual({ kind: 'delete-joint', joint: 'G' });
  });

  // A fix names the control it uses, in the Edit panel's and the menu's words,
  // so a reader can find the button from the sentence.
  it('words every fix as the control a reader presses', () => {
    const [chain, joint] = floatingReports().map((report) => report.fixes);
    const cases: [string, SetupIssue['fixes'], string[]][] = [
      [
        'loose chain',
        checksFor(looseChain).checks[0].fixes,
        [
          'Delete link BC',
          'Set joint B to Welded',
          'Attach Link at joint C, then ground its far end',
        ],
      ],
      [
        'slider without a slot',
        checksFor(sliderWithoutSlot).checks[0].fixes,
        ['Drag slider C onto a link to cut a slot', 'Ground slider C to fix its direction'],
      ],
      ['floating link', chain, ['Ground joint E', 'Delete link EF']],
      ['lone joint', joint, ['Attach Link to joint G', 'Delete joint G']],
    ];
    for (const [name, fixes, words] of cases) {
      expect(fixes.map(textOf), name).toEqual(words);
    }
    expect(checksFor(noInput).checks[0].fixes.map(textOf)).toEqual([
      expect.stringMatching(/^Add Input to joint [A-Z]$/),
    ]);
  });
});
