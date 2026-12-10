import { RevJoint } from './joint';
import { Coord } from './coord';
import { BUILDS, buildTasksFor } from './tutorial-lessons/builds';
import { RealLink } from './link';
import { TutorialStepId, copyFor, endJoints, linksAreChained, progressFor } from './tutorial-steps';

/** One bar between two joints, wired the way the grid wires one. */
function bar(a: RevJoint, b: RevJoint): RealLink {
  const link = new RealLink(a.id + b.id, [a, b], 1, 1, new Coord((a.x + b.x) / 2, (a.y + b.y) / 2));
  a.links.push(link);
  b.links.push(link);
  a.connectedJoints.push(b);
  b.connectedJoints.push(a);
  return link;
}

/** A─B─C─D, the chain the tutorial is walking the student towards. */
function chain() {
  const a = new RevJoint('A', -2, 0);
  const b = new RevJoint('B', -2, 1);
  const c = new RevJoint('C', 0.99, 2.82);
  const d = new RevJoint('D', 2, 0);
  const links = [bar(a, b), bar(b, c), bar(c, d)];
  return { joints: [a, b, c, d], links, a, b, c, d };
}

/** Three bars that never touch — what `Add Link` three times actually leaves. */
function looseBars() {
  const joints: RevJoint[] = [];
  const links: RealLink[] = [];
  for (const [one, two] of [
    ['A', 'B'],
    ['C', 'D'],
    ['E', 'F'],
  ]) {
    const p = new RevJoint(one, 0, 0);
    const q = new RevJoint(two, 1, 1);
    joints.push(p, q);
    links.push(bar(p, q));
  }
  return { joints, links };
}

/** A bar off to one side, with nothing to do with the tutorial's chain. */
function stray(one: string, two: string) {
  const p = new RevJoint(one, 5, 5);
  const q = new RevJoint(two, 6, 6);
  return { joints: [p, q], link: bar(p, q), p, q };
}

describe('which step the drawing is on', () => {
  it('starts at step 1 with nothing drawn', () => {
    expect(progressFor([], []).step).toBe(1);
  });

  it('asks for the chain once one bar exists', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 1, 0);
    const progress = progressFor([a, b], [bar(a, b)]);
    expect(progress.step).toBe(2);
    expect(progress.achieved).toBe('First bar drawn');
    expect(copyFor(progress).tasks.map(({ kind }) => kind)).toEqual(['second-link', 'third-link']);
    expect(copyFor(progress).tasks[1].text).toBe('Attach the third link to either free end.');
  });

  it('names the remaining open ends after another link is attached', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 0, 1);
    const c = new RevJoint('C', 1, 2);
    const progress = progressFor([a, b, c], [bar(a, b), bar(b, c)]);
    expect(progress.attachEnds?.map((joint) => joint.id)).toEqual(['A', 'C']);
    expect(copyFor(progress).tasks[1].text).toBe('Attach the third link to either free end.');
  });

  /**
   * The reason step 1 and step 2 are two steps rather than one.
   *
   * The prototype counted links, so three bars dropped on bare grid read as a
   * finished chain and sent the student on to ground "the two end joints" of
   * something with six of them. Connectivity is the question being asked.
   */
  it('does not accept three bars that never touch as a chain', () => {
    const { joints, links } = looseBars();
    expect(links.length).toBe(3);
    expect(linksAreChained(links)).toBe(false);
    expect(progressFor(joints, links).step).toBe(2);
  });

  it('moves to grounding once three links are joined up', () => {
    const { joints, links } = chain();
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(3);
    expect(progress.achieved).toBe('Three links chained');
  });

  it('names and rings an end joint, not one in the middle', () => {
    const { joints, links, a, d } = chain();
    expect(endJoints(joints).map((j) => j.id)).toEqual(['A', 'D']);
    const progress = progressFor(joints, links);
    expect([a, d]).toContain(progress.target);
    expect(copyFor(progress).tasks.map(({ joint }) => joint)).toEqual([a, d]);
  });

  /**
   * A drawing can arrive with one end already grounded — a shared link, or a
   * student who did half of it. Naming the finished end sends them nowhere.
   */
  it('skips past the end that is already grounded', () => {
    const { joints, links, a, d } = chain();
    a.ground = true;
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(3);
    expect(progress.target).toBe(d);
    expect(progress.alsoTarget).toBeUndefined();
    expect(copyFor(progress).tasks.map(({ joint }) => joint)).toEqual([a, d]);
  });

  it('asks for an input once both ends are grounded', () => {
    const { joints, links, a, d } = chain();
    a.ground = true;
    d.ground = true;
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(4);
    expect(progress.achieved).toBe('Joints A and D grounded');
    expect(progress.target).toBe(a);
    expect(copyFor(progress).tasks[0].text).toContain('Driven Input for Joint A');
  });

  it('records completed construction once a joint drives it', () => {
    const { joints, links, a, d } = chain();
    a.ground = true;
    d.ground = true;
    a.input = true;
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(5);
    expect(progress.achieved).toBe('Joint A is the input');
  });

  /**
   * Step 3 asks for the chain's two *ends*. Pinning a joint in the middle is a
   * different move, and the step it was asked of has not been made.
   */
  it('does not count a grounded joint in the middle of the chain', () => {
    const { joints, links, a, b, d } = chain();
    a.ground = true;
    b.ground = true;
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(3);
    expect(progress.target).toBe(d);
  });

  it('ignores grounds and inputs on a bar off to one side', () => {
    const built = chain();
    const off = stray('X', 'Y');
    const joints = [...built.joints, ...off.joints];
    const links = [...built.links, off.link];
    off.p.ground = true;
    off.q.ground = true;
    off.p.input = true;
    expect(progressFor(joints, links).step).toBe(3);

    built.a.ground = true;
    built.d.ground = true;
    expect(progressFor(joints, links).step).toBe(4);

    built.a.input = true;
    expect(progressFor(joints, links).step).toBe(5);
  });

  it('finds the chain even when a stray bar is drawn first', () => {
    const built = chain();
    const off = stray('X', 'Y');
    const links = [off.link, ...built.links];
    expect(linksAreChained(links)).toBe(true);
    expect(progressFor([...off.joints, ...built.joints], links).step).toBe(3);
  });
});

describe('what the card says', () => {
  /**
   * The two gestures are genuinely different controls, and the mock had step
   * one telling the student to use the wrong one three times.
   */
  it('puts both placement routes below the step goal', () => {
    const first = copyFor({ step: 1 });
    expect(first.tasks[0].text).toBe('Place both ends of the link on the grid.');
    expect(first.tasks[0].directions?.map(({ text }) => text)).toEqual([
      'In the Edit panel, choose Link under Add, then click two points on the grid.',
      'Right-click the grid and choose Link under Add, then left-click to place the other end.',
    ]);
    expect(first.tasks[0].directions?.[0].svgIcon).toBe('new_link');
    expect(
      copyFor({ step: 2 }).tasks[0].directions?.every(({ text }) => text.includes('under Attach'))
    ).toBe(true);
  });

  it('names the same switches in the context menu and Edit panel routes', () => {
    for (const [step, label] of [
      [3, 'Grounded'],
      [4, 'Driven Input'],
    ] as const) {
      expect(
        copyFor({ step }).tasks[0].directions?.filter(({ text }) => text.includes(label))
      ).toHaveLength(2);
    }
  });

  it('gives the actual speed and units without an alternate instruction', () => {
    const speed = copyFor({ step: 4 }).tasks[1];
    expect(speed).toEqual({
      kind: 'speed',
      text: 'In the Edit panel, enter 20 RPM for Input Speed, then press Enter.',
    });
    expect(
      copyFor({ step: 4 }, { inputSpeed: { value: 120, unit: 'deg/s' } }).tasks[1].text
    ).toContain('120 deg/s');
  });

  it('checks the two sliding-link supports without a slot angle task', () => {
    const at = new RevJoint('A', 0, 0);
    const slot = new RevJoint('C', 3, 0);
    const step = BUILDS.slider.steps.find(({ action }) => action === 'ground')!;
    const tasks = buildTasksFor(step, {}, (role) => role, { A: at, C: slot }, 'RPM');
    expect(tasks.map(({ kind }) => kind)).toEqual(['ground', 'ground']);
    expect(tasks.map(({ joint }) => joint)).toEqual([at, slot]);
  });

  it('includes a speed task only for the input step', () => {
    const { steps } = BUILDS.slot;
    const taskKinds = (index: number) =>
      buildTasksFor(steps[index], {}, (role) => role, {}, 'RPM', 15).map(({ kind }) => kind);
    expect(taskKinds(0)).toEqual(['action']);
    expect(taskKinds(steps.length - 1)).toEqual(['input', 'speed']);
  });

  it('uses touch gestures and names the bottom sheet when appropriate', () => {
    const copy = copyFor({ step: 1 }, { touch: true, sheetPanel: true });
    expect(copy.tasks[0].directions?.[1].text).toContain('Press and hold the grid');
    expect(copy.tasks[0].directions?.[1].text).toContain('tap to place');
    expect(copy.tasks[0].directions?.[0].text).toContain('the Edit panel at the bottom');
    expect(copyFor({ step: 1 }, { touch: true }).tasks[0].directions?.[0].text).not.toContain(
      'at the bottom'
    );
  });

  it('leaves no step telling a phone to click', () => {
    for (const step of [1, 2, 3, 4] as TutorialStepId[]) {
      const copy = copyFor({ step, target: { id: 'A' } as never }, { touch: true });
      expect(
        `${copy.title} ${copy.tasks.flatMap(({ text, directions }) => [text, ...(directions ?? []).map((line) => line.text)]).join(' ')}`
      ).not.toMatch(/click/i);
    }
  });
});

// A student who builds something else is never refused a step -- the steps are
// read off the drawing -- but four of the shapes that pass "three links
// chained" then cannot run, and the card has to say so at the step where it
// can still be fixed rather than leave them at a Play button that does nothing.
describe('off the script', () => {
  it('says why three bars that do not touch are not a chain', () => {
    const { joints, links } = looseBars();
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(2);
    expect(progress.offScript).toContain('do not touch');
    expect(progress.offScript).toContain('Attach');
  });

  it('says nothing while the chain is simply unfinished', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 1, 0);
    const c = new RevJoint('C', 2, 0);
    expect(progressFor([a, b, c], [bar(a, b), bar(b, c)]).offScript).toBeUndefined();
  });

  it('says nothing about the chain the tutorial asked for', () => {
    const { joints, links } = chain();
    expect(progressFor(joints, links).offScript).toBeUndefined();
  });

  it('warns about a chain of four, which would need two inputs', () => {
    const { joints, links, d } = chain();
    const e = new RevJoint('E', 3, 1);
    const progress = progressFor([...joints, e], [...links, bar(d, e)]);
    expect(progress.step).toBe(3);
    expect(progress.offScript).toContain('4 links');
  });

  it('warns about a closed triangle, which cannot move', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 1, 0);
    const c = new RevJoint('C', 0, 1);
    const progress = progressFor([a, b, c], [bar(a, b), bar(b, c), bar(c, a)]);
    expect(progress.offScript).toContain('triangle');
  });

  it('warns about a branch and names the joint it branches at', () => {
    const hub = new RevJoint('A', 0, 0);
    const spokes = ['B', 'C', 'D'].map((id, i) => new RevJoint(id, Math.cos(i), Math.sin(i)));
    const links = spokes.map((spoke) => bar(hub, spoke));
    const progress = progressFor([hub, ...spokes], links);
    expect(progress.offScript).toContain('branches at Joint A');
  });

  it('explains a ground in the middle of the chain with the control that undoes it', () => {
    const { joints, links, b } = chain();
    b.ground = true;
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(3);
    expect(progress.offScript).toContain('Turn off Grounded for Joint B');
  });
});

// A tracer point is a joint on one link, which is what an end of the chain
// looked like: the tutorial rang it, grounded it for the student, and left a
// four-bar that could not turn.
describe('a tracer point on the chain', () => {
  function withTracer() {
    const a = new RevJoint('A', -2, 0);
    const b = new RevJoint('B', -2, 1);
    const c = new RevJoint('C', 0.99, 2.82);
    const d = new RevJoint('D', 2, 0);
    const e = new RevJoint('E', -0.5, 2.2);
    const coupler = new RealLink('BCE', [b, c, e], 1, 1, new Coord(0, 2));
    for (const joint of [b, c, e]) joint.links.push(coupler);
    const links = [bar(a, b), coupler, bar(c, d)];
    return { joints: [a, b, c, d, e], links, a, d, e };
  }

  it('is not an end the card asks to ground', () => {
    const { joints, links, a, d } = withTracer();
    const progress = progressFor(joints, links);
    expect(progress.step).toBe(3);
    expect([progress.target, progress.alsoTarget]).toEqual([a, d]);
    expect(progress.offScript).toBeUndefined();
  });

  it('does not stand in for an end once the real ends are grounded', () => {
    const { joints, links, a, d, e } = withTracer();
    a.ground = true;
    e.ground = true;
    expect(progressFor(joints, links).step).toBe(3);
    d.ground = true;
    e.ground = false;
    expect(progressFor(joints, links).step).toBe(4);
  });
});
