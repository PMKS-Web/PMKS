import { Joint, PrisJoint, RealJoint } from './joint';
import { Link } from './link';
import { canDrive } from './actuator';
import { cylindersIn, cylindersOfLinkIn } from './cylinder';

/**
 * The four moves the tutorial teaches, and how to tell from the drawing which
 * one is still outstanding.
 *
 * Read off the mechanism rather than counted by a Next button: a student who
 * grounds the wrong joint simply stays where they are, and one who undoes a
 * move is taken back to it. The tutorial always begins on a bare grid, though:
 * read off somebody else's linkage, the steps were moves nobody took -- a
 * six-bar arrived at "step 5 of 5, build a four-bar".
 */
export type TutorialStepId = 1 | 2 | 3 | 4 | 5;

export const TUTORIAL_STEP_COUNT = 4;

/** What the drawing has to look like for a step to be behind you. */
export interface TutorialProgress {
  /** The first step this drawing has not satisfied. */
  step: TutorialStepId;
  /** The joint the card names and the grid rings, where a step has one. */
  target?: RealJoint;
  /** The second joint step 3 still wants, so the copy can name both at once. */
  alsoTarget?: RealJoint;
  /** Either open end of the chain may take the next link. */
  attachEnds?: readonly RealJoint[];
  /** What the *previous* step achieved, shown as the card's green line. */
  achieved?: string;
  /**
   * Where the drawing has left the script in a way that will stop it later,
   * and what to do about it. The steps are read off the drawing, so a student
   * who builds something else is never refused -- but a chain of four links or
   * a triangle still satisfies "three links chained" and then cannot run, and
   * finding that out two steps later with no word of why is the tutorial
   * failing them.
   */
  offScript?: string;
  /** The chain is at full extension and has no useful motion to read. */
  straightChain?: boolean;
  groundedMiddle?: RealJoint[];
}

const real = (joints: Joint[]): RealJoint[] =>
  joints.filter((joint): joint is RealJoint => joint instanceof RealJoint);

/**
 * The joints at the ends of a chain — the ones a four-bar grounds.
 *
 * Degree one in the link graph, which is what "the far end of the last bar"
 * means once the student has stopped following along exactly.
 */
export function endJoints(joints: Joint[]): RealJoint[] {
  return real(joints).filter((joint) => joint.links.length === 1);
}

/**
 * The three-or-more links that are actually joined up — the chain every later
 * step is then read against.
 *
 * Three separate bars are three links and are not a chain, and this is the
 * whole reason step 1 and step 2 are two steps: Add on the bare grid makes a
 * free-standing bar every time, so three of them never touch. Connectivity
 * is the test rather than a joint count, because a student who builds their
 * chain in a different order still built a chain — and every component is
 * tried, not only the one the first link happens to sit in, so a stray bar
 * left over from an earlier attempt does not hide the chain behind it.
 */
export function chainedLinks(links: Link[], minimum = 3): Link[] | undefined {
  // Walked only through the links it was given, so a cylinder left out of the
  // count is not the bridge that makes two bars look chained either.
  const allowed = new Set(links);
  const visited = new Set<Link>();
  for (const start of links) {
    if (visited.has(start)) continue;
    const reached = new Set<Link>([start]);
    const queue: Link[] = [start];
    while (queue.length > 0) {
      const link = queue.pop()!;
      for (const joint of link.joints) {
        if (!(joint instanceof RealJoint)) continue;
        for (const neighbor of joint.links) {
          if (allowed.has(neighbor) && !reached.has(neighbor)) {
            reached.add(neighbor);
            queue.push(neighbor);
          }
        }
      }
    }
    for (const link of reached) visited.add(link);
    if (reached.size >= minimum) return [...reached];
  }
  return undefined;
}

/** Whether the drawing holds three links that are actually joined up. */
export function linksAreChained(links: Link[]): boolean {
  return chainedLinks(links) !== undefined;
}

/**
 * The links the tutorial counts: the ordinary bars and plates.
 *
 * A cylinder is two members in `links`, and the steps read it as "first bar
 * drawn" -- after which Do This Step For Me had no bar to extend and said it
 * could not continue. Everything welded into a cylinder is left out too.
 */
export function plainLinks(joints: Joint[], links: Link[]): Link[] {
  const cylinders = cylindersIn(joints);
  if (cylinders.length === 0) return links;
  return links.filter((link) => cylindersOfLinkIn(cylinders, link).length === 0);
}

/**
 * The chain's free ends: on each link at the end of the chain, the one joint
 * that goes nowhere else.
 *
 * Not every joint on one link. A tracer point is a joint on one link too, and
 * counting it as an end had the tutorial ring it, ground it for the student,
 * and leave a four-bar that could not turn. So a link that joins the chain at
 * two places has no ends of its own, and a link at the end of it has one: the
 * grounded one if the student grounded one, else the first drawn.
 */
export function chainEnds(chain: Link[]): RealJoint[] {
  const inChain = new Set(chain);
  const ends: RealJoint[] = [];
  for (const link of chain) {
    const joints = real(link.joints);
    const joins = joints.filter((joint) =>
      joint.links.some((other) => other !== link && inChain.has(other))
    );
    if (joins.length !== 1) continue;
    const loose = joints.filter((joint) => !joins.includes(joint) && joint.links.length === 1);
    const end = loose.find((joint) => joint.ground) ?? loose[0];
    if (end) ends.push(end);
  }
  return ends;
}

/** The available joints for the next attachment on the four-bar's open chain. */
export function tutorialAttachEnds(joints: Joint[], drawn: Link[]): RealJoint[] {
  const links = plainLinks(joints, drawn);
  const chain = chainedLinks(links, 2);
  return chain ? chainEnds(chain) : real(links[0]?.joints ?? []);
}

/** The joints the qualifying chain is made of. */
function chainJoints(chain: Link[]): RealJoint[] {
  const joints = new Set<RealJoint>();
  for (const link of chain) for (const joint of real(link.joints)) joints.add(joint);
  return [...joints];
}

/**
 * The grounded joints step 3 is actually asking for.
 *
 * Scoped to the chain and to its free ends, so grounding a joint in the middle
 * of it — or one on an unrelated component — leaves the student where they
 * are, which is the contract at the top of this file. A chain that already
 * closes a loop has no degree-one end at all, and there any two of its own
 * grounded joints count, so a drawing that arrives finished is not stuck being
 * asked for ends it does not have.
 */
function groundedAnchors(own: RealJoint[], ends: RealJoint[]): RealJoint[] {
  return (ends.length > 0 ? ends : own).filter((joint) => joint.ground);
}

const nameOf = (joint: RealJoint): string => joint.name || joint.id;

/**
 * Which step this drawing is on, and the joint that step is about.
 *
 * The target is resolved from the drawing before the copy that names it: a
 * drawing that arrives with one end already grounded must ring the *other*
 * end, or the sentence sends the student to the finished one.
 */
export function progressFor(joints: Joint[], links: Link[]): TutorialProgress {
  return progressAt(joints, links, stepOf(joints, links));
}

/** The first unfinished exercise, or the page after the last one. */
export function stepOf(joints: Joint[], drawn: Link[]): TutorialStepId {
  const links = plainLinks(joints, drawn);
  if (links.length < 1) return 1;
  const chain = chainedLinks(links);
  if (!chain) return 2;
  const own = chainJoints(chain);
  if (groundedAnchors(own, chainEnds(chain)).length < 2) return 3;
  if (!own.some((joint) => joint.input)) return 4;
  return 5;
}

/**
 * One step's view of this drawing — including a step it is already past.
 *
 * The card can be turned back to re-read a step that is done, so every step has
 * to be describable against a drawing that has moved on. Where the joint a step
 * asks about has already been dealt with, the finished one is named instead of
 * nothing: the sentence becomes a record of what was done rather than an
 * instruction, and a record still has to say which joint it was about.
 */
export function progressAt(joints: Joint[], drawn: Link[], step: TutorialStepId): TutorialProgress {
  const links = plainLinks(joints, drawn);
  // Everything the card names comes off the qualifying chain, so the ringed
  // joint is one of the chain's own and not a lookalike on a stray component.
  const chain = chainedLinks(links);
  const own = chain ? chainJoints(chain) : real(joints);
  const ends = chain ? chainEnds(chain) : [];
  const grounded = groundedAnchors(own, ends);
  const input = own.find((joint) => joint.input);

  const straightChain = !!chain && straightAtFullExtension(chain, ends);
  const groundedMiddle = ends.length
    ? own.filter((joint) => joint.ground && !ends.includes(joint))
    : [];
  const offScript = chain
    ? (chainTrouble(chain, own, ends) ??
      middleGrounded(groundedMiddle) ??
      (straightChain
        ? 'The links are stretched into a straight line. In Edit, drag either middle joint off the line so the chain has room to move.'
        : undefined))
    : looseTrouble(links);

  switch (step) {
    case 1:
      return {
        step: 1,
        offScript:
          drawn.length > 0
            ? 'A cylinder is not a link. Start the four-bar with Link, under Add, beside it.'
            : undefined,
      };
    case 2:
      return {
        step: 2,
        achieved: 'First bar drawn',
        attachEnds: tutorialAttachEnds(joints, drawn),
        offScript,
      };
    case 3: {
      const loose = ends.filter((joint) => !joint.ground);
      const named = loose.length > 0 ? loose : ends;
      return {
        step: 3,
        target: named[0],
        alsoTarget: named[1],
        groundedMiddle,
        achieved: 'Three links chained',
        offScript,
        straightChain,
      };
    }
    case 4: {
      const drivable = grounded.filter((joint) => canDrive(joint));
      return {
        step: 4,
        offScript,
        straightChain,
        target: input ?? drivable[0] ?? grounded[0],
        groundedMiddle,
        achieved:
          grounded.length > 0
            ? `${grounded.length > 1 ? 'Joints' : 'Joint'} ${grounded.map(nameOf).join(' and ')} grounded`
            : undefined,
      };
    }
    default:
      return {
        step: 5,
        achieved: input ? `Joint ${nameOf(input)} is the input` : undefined,
        groundedMiddle,
        offScript,
        straightChain,
      };
  }
}

/**
 * What is wrong with a chain that counts as three links joined up but is not
 * the open chain of three a four-bar is built from.
 *
 * Each of these passes the step it was built in and fails at Play, which is
 * the worst place to find out: a longer chain needs a second input, a branch
 * leaves a link swinging loose, and a closed triangle is rigid.
 */
function chainTrouble(chain: Link[], own: RealJoint[], ends: RealJoint[]): string | undefined {
  if (chain.length > 3) {
    return `This chain has ${chain.length} links, and a four-bar uses three. Delete the extra links, or the mechanism will need more than one input to run.`;
  }
  if (ends.length === 0) {
    return 'These three links close into a triangle, which cannot move. Delete one link and attach the three end to end.';
  }
  if (ends.length > 2) {
    const hub = own.find((joint) => joint.links.length > 2);
    return `This chain branches${hub ? ` at joint ${nameOf(hub)}` : ''}. A four-bar needs its three links end to end, so delete the odd one out and attach it to the far end instead.`;
  }
  return undefined;
}

/**
 * A fully stretched open chain has no room to move once its two ends are fixed.
 * Compare the span with the three segments between the working joints. Extra
 * tracer points contribute no segment. A folded or nearly straight chain can
 * still move, so this only catches full extension within rounding tolerance.
 */
function straightAtFullExtension(chain: Link[], ends: RealJoint[]): boolean {
  if (chain.length !== 3 || ends.length !== 2) return false;
  const inChain = new Set(chain);
  const distance = (a: RealJoint, b: RealJoint) => Math.hypot(b.x - a.x, b.y - a.y);
  let reach = 0;
  for (const link of chain) {
    const pins = real(link.joints).filter(
      (joint) =>
        ends.includes(joint) || joint.links.some((other) => other !== link && inChain.has(other))
    );
    if (pins.length !== 2 || pins.some((joint) => joint instanceof PrisJoint)) return false;
    reach += distance(pins[0], pins[1]);
  }
  return reach > 0 && Math.abs(distance(ends[0], ends[1]) - reach) <= reach * 1e-5;
}

/**
 * Bars that never touch, which is what drawing Link from the bare grid three
 * times leaves -- the commonest way off the script, and the reason the step
 * names Attach. Said only once there are enough bars that a chain was
 * plainly what was being attempted.
 */
function looseTrouble(links: Link[]): string | undefined {
  if (links.length < 3) return undefined;
  return `These ${links.length} bars do not touch. A new bar joins the chain only when you start it from a joint already there, under Attach.`;
}

/**
 * A joint grounded in the middle of the chain: the step stays where it is, as
 * it should, and the student is told why rather than left wondering.
 */
function middleGrounded(middle: RealJoint[]): string | undefined {
  if (middle.length === 0) return undefined;
  const names = middle.map(nameOf).join(' and ');
  const several = middle.length > 1;
  return `${several ? 'Joints' : 'Joint'} ${names} ${several ? 'are' : 'is'} in the middle of the chain, so grounding ${several ? 'them' : 'it'} holds the chain still. Turn off Grounded for ${several ? 'joints' : 'joint'} ${names}, and ground the two ends instead.`;
}

/** The card's words for one step, with the joints of this drawing named in them. */
export interface TutorialCopy {
  title: string;
  body: string;
  hints?: readonly string[];
  controlLabel?: string;
  illustration?: { src: string; alt: string };
  hintGlyph?: string;
  /** A registered SVG icon drawn in place of `hintGlyph`, for a shape the font has no glyph for. */
  hintSvgIcon?: string;
}

/**
 * What the card says, given where the student is.
 *
 * Step 1 and step 2 name *different gestures*, which is the point of their
 * being two steps. Add on the bare grid always makes a free-standing bar —
 * doing it three times leaves three bars that never touch — so the chain is
 * built by attaching to the far end of what is already there.
 */
/**
 * What the card needs to know about the reader's device.
 *
 * Two questions, not one, and an iPad is what proves it: it is a touch device
 * with no right button *and* it is wide enough to keep the side panel. Asking
 * only "is this touch" told an iPad to look at the bottom of the window for a
 * panel that was down its left-hand side.
 */
export interface TutorialChrome {
  /** No right button: the menu is opened by holding. */
  touch?: boolean;
  /** Narrow enough that the mode panel is the sheet along the bottom. */
  sheetPanel?: boolean;
}

export function copyFor(progress: TutorialProgress, chrome: TutorialChrome = {}): TutorialCopy {
  const target = progress.target ? nameOf(progress.target) : '';
  const touch = chrome.touch ?? false;
  const open = touch ? 'Press and hold on' : 'Right-click';
  const place = touch ? 'tap' : 'left-click';
  const panel = chrome.sheetPanel ? 'The panel at the bottom' : 'The panel on the left';
  switch (progress.step) {
    case 1:
      return {
        title: 'Draw Your First Link',
        body: `${open} the grid, choose Link under Add, then ${place} to place the other end.`,
        hints: [`${panel} edits the selected part.`],
        controlLabel: 'Add → Link',
        hintSvgIcon: 'new_link',
      };
    case 2: {
      const ends = progress.attachEnds?.map(nameOf).join(' or ');
      const at = ends ? `joint ${ends}` : 'the end of the chain';
      return {
        title: 'Make a Chain of Three Links',
        body: `Choose Link under Attach at ${at}. Repeat until you have three links.`,
        hints: ['Bend the chain at each joint so it can move.'],
        controlLabel: 'Attach → Link',
        hintSvgIcon: 'new_link',
      };
    }
    case 3: {
      const also = progress.alsoTarget ? nameOf(progress.alsoTarget) : '';
      return {
        title: 'Ground Joints',
        body: `Turn on Grounded for ${also ? `joints ${target} and ${also}` : target ? `joint ${target}` : 'the joints at the ends'}.`,
        hints: ['Grounded joints stay fixed while the links move.'],
        controlLabel: 'Grounded',
        hintSvgIcon: 'add_ground',
      };
    }
    case 4:
    default:
      return {
        title: 'Add Input',
        body: target
          ? `Press Add Input for joint ${target}, then enter its Input Speed.`
          : 'Press Add Input for a grounded joint, then enter its Input Speed.',
        controlLabel: 'Add Input',
        hintSvgIcon: 'add_input',
      };
  }
}
