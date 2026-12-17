import { RealJoint } from '../joint';
import type { Link } from '../link';
import { chainEnds, chainedLinks, plainLinks, progressAt, stepOf } from './chain';
import type { Lesson, Role } from './lesson';
import type { DrawingProgress, LessonDrawing } from './lesson-progress';

const real = (link: Link): RealJoint[] =>
  link.joints.filter((joint): joint is RealJoint => joint instanceof RealJoint);

/**
 * The Four-Bar read as a chain rather than as a script.
 *
 * The first lesson is the one most learners take, and they attach links in
 * every order there is: from either end of the first bar, the third bar from
 * the far end of the first. A chain of three is a chain of three whichever end
 * it grew from, so this lesson is read by connectivity (`chainedLinks`) and its
 * roles are assigned afterwards: A and D are the chain's ends -- the driven one
 * first, else the grounded one -- and B and C are the joints between.
 */
export function fourBarProgress(lesson: Lesson, drawing: LessonDrawing): DrawingProgress {
  const joints = [...drawing.joints];
  const all = [...drawing.allLinks];
  const links = plainLinks(joints, all);
  const pair = chainedLinks(links, 2);
  const chain = chainedLinks(links, 3);
  const roles = chain ? chainRoles(chain) : openRoles(links, pair);

  const ends = chain ? chainEnds(chain) : [];
  const inChain = new Set(chain?.flatMap(real) ?? []);
  const driven = [...inChain].some((joint) => joint.input);
  const flags: Record<string, boolean> = {
    link: links.length > 0,
    second: !!pair,
    third: !!chain,
    groundA: !!roles['A']?.ground && ends.includes(roles['A']),
    groundD: !!roles['D']?.ground && ends.includes(roles['D']),
    input: driven,
    pathB: roles['B']?.showCurve === true,
  };
  const order = [['link'], ['second', 'third'], ['groundA', 'groundD'], ['input', 'pathB']];
  const done = lesson.steps.map((step, stepIndex) =>
    step.tasks.map((_, index) => flags[order[stepIndex]?.[index] ?? ''] === true)
  );

  const reading = progressAt(joints, all, stepOf(joints, all));
  const middle = reading.groundedMiddle?.[0];
  return {
    done,
    roles,
    correction: reading.offScript
      ? { message: reading.offScript, joint: middle ?? undefined }
      : undefined,
  };
}

/** Roles on a closed-up chain of three: ends first, then the joints between. */
function chainRoles(chain: Link[]): Record<Role, RealJoint | undefined> {
  const ends = chainEnds(chain);
  ends.sort((a, b) => rank(b) - rank(a));
  const [a, d] = ends;
  const first = chain.find((link) => a && link.joints.includes(a));
  const b = first && real(first).find((joint) => joint !== a && joint.links.length > 1);
  const last = chain.find((link) => d && link.joints.includes(d));
  const c = last && real(last).find((joint) => joint !== d && joint.links.length > 1);
  return { A: a, B: b, C: c, D: d };
}

/** The end the card should call A: the driven one, else a grounded one. */
function rank(joint: RealJoint): number {
  return (joint.input ? 2 : 0) + (joint.ground ? 1 : 0);
}

/**
 * Roles while the chain is still being built: A and B on the first bar, C at
 * the far end of the second, so the card can name the joint to attach at.
 */
function openRoles(links: Link[], pair: Link[] | undefined): Record<Role, RealJoint | undefined> {
  if (pair) {
    const [one, two] = pair;
    const shared = real(one).find((joint) => two.joints.includes(joint));
    const a = real(one).find((joint) => joint !== shared && joint.links.length === 1);
    const c = real(two).find((joint) => joint !== shared && joint.links.length === 1);
    return { A: a, B: shared, C: c, D: undefined };
  }
  const [a, b] = links[0] ? real(links[0]) : [];
  return { A: a, B: b, C: undefined, D: undefined };
}
