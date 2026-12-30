// joint.ts first: the model modules form an import cycle that only resolves from this end.
import '../joint';
import { PrisJoint, RealJoint } from '../joint';
import { RealLink, type Link } from '../link';
import { buildDrawing, type MechanismFixture } from '../../../test-utils/verification/fixture';
import {
  tutorialFourBarFixture,
  tutorialScotchYokeStartFixture,
  tutorialSixBarFixture,
  tutorialSliderCrankFixture,
} from '../../../test-utils/verification/tutorial-fixtures';
import { isMomentTask, restoreLessonMoments, type Lesson } from './lesson';
import { lessonById, LESSONS } from './lessons';
import { fillNames, progressOfLesson, type LessonDrawing } from './lesson-progress';

/** The drawing as the engine reads it, from a fixture, with nothing solved. */
function drawingOf(fixture: MechanismFixture): LessonDrawing {
  const built = buildDrawing(fixture);
  const leaves = built.links.flatMap((link) =>
    link instanceof RealLink && link.subset.length ? link.subset : [link]
  );
  const rootOf = (leaf: Link) =>
    built.links.find(
      (link) => link === leaf || (link as RealLink).subset?.includes(leaf as RealLink)
    );
  return {
    joints: built.joints,
    allLinks: built.links,
    links: leaves.filter((link): link is RealLink => link instanceof RealLink),
    cylinders: [],
    forces: built.forces,
    rootOf,
  };
}

const lesson = (id: string): Lesson => lessonById(id as Lesson['id'])!;

/** Which steps the drawing alone finishes, counting only the drawing's own tasks. */
function drawnSteps(id: string, fixture: MechanismFixture): boolean[] {
  const it = lesson(id);
  const { done } = progressOfLesson(it, drawingOf(fixture));
  return it.steps.map((step, index) =>
    step.tasks.every((task, at) => isMomentTask(task) || done[index][at])
  );
}

describe('lesson progress', () => {
  it('every lesson reads an empty grid as nothing done', () => {
    for (const each of LESSONS) {
      const { done } = progressOfLesson(each, drawingOf({ joints: [], links: [], inputAngVel: 1 }));
      expect(done.flat().some(Boolean), each.id).toBe(false);
    }
  });

  it('a finished four-bar finishes every step the drawing can say', () => {
    expect(drawnSteps('four-bar', tutorialFourBarFixture())).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it('a four-bar with nothing grounded stops at Ground the Ends', () => {
    const fixture = tutorialFourBarFixture();
    fixture.joints = fixture.joints.map((joint) => ({ ...joint, ground: false, input: false }));
    expect(drawnSteps('four-bar', fixture).slice(0, 4)).toEqual([true, true, false, false]);
  });

  it('a first link drawn top to bottom still binds A at the bottom of the chain', () => {
    const fixture = tutorialSliderCrankFixture();
    // B first: the link was drawn from its top end.
    fixture.links = [{ joints: 'BA' }, ...fixture.links.slice(1)];
    const { roles } = progressOfLesson(lesson('slider-crank'), drawingOf(fixture));
    expect(roles['A']?.name).toBe('A');
    expect(roles['C']?.name).toBe('C');
  });

  it('the slider-crank reads the slot it was given', () => {
    const steps = drawnSteps('slider-crank', tutorialSliderCrankFixture());
    expect(steps.slice(0, 3)).toEqual([true, true, true]);
  });

  it('a later step is not credited while an earlier one is open', () => {
    const fixture = tutorialSliderCrankFixture();
    fixture.links = fixture.links.slice(0, 1);
    const steps = drawnSteps('slider-crank', fixture);
    expect(steps[0]).toBe(true);
    expect(steps.slice(1).some(Boolean)).toBe(false);
  });

  it('grounding the joint the lesson needs moving says so by name', () => {
    const fixture = tutorialSliderCrankFixture();
    fixture.joints = fixture.joints.map((joint) =>
      joint.id === 'B' ? { ...joint, ground: true } : joint
    );
    const { correction } = progressOfLesson(lesson('slider-crank'), drawingOf(fixture));
    expect(correction?.message).toBe('Joint B needs to move. Turn off Grounded for Joint B.');
  });

  it('the six-bar finishes the links it adds from the running four-bar', () => {
    const steps = drawnSteps('six-bar', tutorialSixBarFixture());
    expect(steps.slice(0, 2)).toEqual([true, true]);
  });

  it('a task names the learner’s own joints and links', () => {
    const drawing = drawingOf(tutorialFourBarFixture());
    const { roles } = progressOfLesson(lesson('four-bar'), drawing);
    expect(fillNames('Joint {B} on Link {BC}.', roles, drawing.links)).toBe('Joint B on Link BC.');
    expect(roles['B']).toBeInstanceOf(RealJoint);
  });

  it('asks to restore a missing starter link even when its end joints remain', () => {
    const fixture = tutorialFourBarFixture();
    fixture.links = fixture.links.filter((link) => link.joints !== 'BC');
    for (const id of ['six-bar', 'kinematic']) {
      expect(progressOfLesson(lesson(id), drawingOf(fixture)).correction?.restore).toBe(true);
    }
  });

  it('keeps the starter role when a joint is renamed', () => {
    const drawing = drawingOf(tutorialSixBarFixture());
    const pivot = drawing.joints.find((joint) => joint.id === 'A')!;
    pivot.name = 'Pivot';
    const result = progressOfLesson(lesson('six-bar'), drawing);
    expect(result.roles['A']).toBe(pivot);
    expect(result.correction).toBeUndefined();
  });

  it('asks to restore the Force Analysis starter if Joint C is a fixed pivot', () => {
    const fixture = tutorialSliderCrankFixture();
    fixture.sliders = [];
    fixture.joints = fixture.joints.map((joint) =>
      joint.id === 'C' ? { ...joint, ground: true } : joint
    );
    expect(progressOfLesson(lesson('force'), drawingOf(fixture)).correction?.restore).toBe(true);
  });

  it('pairs the sliding joint with its fixed guide in one step', () => {
    for (const [id, index] of [
      ['slider-crank', 2],
      ['scotch-yoke', 0],
    ] as const) {
      const tasks = lesson(id).steps[index].tasks;
      expect(tasks.map((task) => task.kind)).toEqual(['joint-type', 'ground']);
      expect(tasks[1]).toMatchObject({ at: 'C' });
    }
  });

  it('requires the Scotch Yoke crank to be drawn as a disc around grounded A', () => {
    const fixture = tutorialScotchYokeStartFixture();
    const c = fixture.joints.find((joint) => joint.id === 'C')!;
    c.ground = true;
    fixture.sliders!.push({ at: 'C', angleRad: 0 });
    const drawing = drawingOf(fixture);
    const guide = drawing.joints.find((joint) => joint.id === 'C') as PrisJoint;
    guide.rotates = false;
    const pivot = drawing.joints.find((joint) => joint.id === 'A') as RealJoint;
    const crank = drawing.links.find((link) => link.id === 'AB')!;
    const progress = () => progressOfLesson(lesson('scotch-yoke'), drawing).done[1];

    expect(progress()).toEqual([false, false]);
    crank.isCircle = true;
    expect(progress()).toEqual([false, false]);
    crank.isCircle = false;
    pivot.ground = true;
    expect(progress()).toEqual([true, false]);
    crank.isCircle = true;
    expect(progress()).toEqual([true, true]);
  });

  it('moves a saved Scotch Yoke Play checkpoint to the final step', () => {
    const moments = new Set(['1:2']);
    restoreLessonMoments(lesson('scotch-yoke'), moments, {});
    expect([...moments]).toEqual(['2:1']);
  });

  it('asks for a flipped load and follows the direction through magnitude changes', () => {
    const fixture = tutorialSliderCrankFixture();
    fixture.load = { onLink: 'BC', at: [0, 0.5], vector: [1 / Math.sqrt(10), 3 / Math.sqrt(10)] };
    const drawing = drawingOf(fixture);
    const progress = () => progressOfLesson(lesson('force'), drawing).done;
    expect(progress()[1]).toEqual([true, false]);
    const force = drawing.forces[0];
    force.flipForce();
    expect(progress()[1]).toEqual([true, true]);
    expect(progress()[3][1]).toBe(false);
    force.setMagnitude(2);
    expect(progress()[3][1]).toBe(true);
    force.flipForce();
    expect(progress()[1]).toEqual([true, false]);
    expect(progress()[3][1]).toBe(false);
  });

  it('mentions each inline control once in the instruction', () => {
    for (const step of LESSONS.flatMap((row) => row.steps)) {
      for (const { control, say } of step.tasks) {
        if (control) expect(say.split(control.label).length, say).toBe(2);
      }
    }
  });
});
