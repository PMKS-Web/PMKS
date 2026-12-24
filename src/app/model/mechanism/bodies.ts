import { Joint, PrisJoint, RealJoint } from '../joint';
import { Link } from '../link';
import { groupRigidBodies } from '../rigid-bodies';
import { assemblyBodyIds, slideAssemblies } from '../slide-assembly';

/** The world: one body, however many anchored bars are drawn on top of it. */
export const WORLD = 'ground-body';

export interface BodyAssignment {
  /** The rigid body a link belongs to — WORLD for anything pinned down everywhere. */
  bodyOf(link: Link): string;
  /** Every distinct body meeting at a joint, the world among them. */
  bodiesAt(joint: RealJoint): Set<string>;
  /** Every body that can move: the drawing's bodies, less the world. */
  movingBodies: Set<string>;
  /**
   * The body a slider's slot is cut into: the world for a fixed guide, the
   * carrier's body for a floating one, `undefined` for a slot with nothing to
   * be cut into. Asked of the assignment rather than read off the carrier,
   * because a change counted before it is made can take the carrier apart.
   */
  carrierOf(slider: PrisJoint): string | undefined;
}

/**
 * A change of structure, counted before anyone makes it: the drawing's own
 * answer for everything the change leaves alone.
 */
export interface BodyChange {
  /**
   * Which sliders let their riders turn. A Pin-in-slot stops holding its
   * riders rigid with each other, so they are bodies again.
   */
  rotates?: (joint: PrisJoint) => boolean;
  /**
   * Each compound the change takes apart, and the pieces it leaves: groups of
   * its members that stay welded to each other. The members are counted in
   * the compound's place -- at the joints they hold, in the slots cut into
   * them -- so the pieces fall into bodies with everything else, the way the
   * drawing would once the change is made. Asked about the compound itself, as
   * an input set before the change still names it, the first piece answers.
   */
  splits?: ReadonlyMap<Link, Link[][]>;
}

/**
 * Which rigid body each link belongs to, and which bodies meet at each joint.
 *
 * Mobility counting and the split into separate mechanisms are two questions
 * asked of the same structure, and they have to agree: a mechanism whose
 * mobility was counted over one notion of "body" and whose extent was decided
 * by another would report a degree of freedom for a machine that is not the one
 * on the screen. So both read this, and there is one definition to be wrong.
 */
export function assignBodies(
  joints: Joint[],
  links: Link[],
  /**
   * Whether a joint counts as grounded. The drawing's own answer unless a
   * caller is asking about an edit before making it -- `free-motion.ts` asks
   * what ungrounding one joint would do, and a bar pinned down at both ends
   * stops being frame the moment one of them is not.
   */
  groundedAt: (joint: RealJoint) => boolean = (joint) => joint.ground,
  /** A change of joint type or a weld taken out, counted before it is made. */
  change: BodyChange = {}
): BodyAssignment {
  const { rotates, splits } = change;
  const holds = (link: Link, joint: Joint | undefined) =>
    joint !== undefined && link.joints.some((one) => one.id === joint.id);
  /** The links a joint holds once the change is made: a split compound's members there. */
  const linksAt = (joint: RealJoint): Link[] =>
    joint.links.flatMap((link) => {
      const pieces = splits?.get(link);
      return pieces ? pieces.flat().filter((member) => holds(member, joint)) : [link];
    });
  const counted = links.flatMap((link) => splits?.get(link)?.flat() ?? [link]);

  /**
   * Whether this joint holds its point still.
   *
   * `ground` reads two ways and only one of them means that. On a pin it does.
   * On a slider it says the *slot line* is fixed in the world while the joint
   * itself travels along it -- so a bar whose two ends are grounded sliders is
   * an elliptical trammel, which moves. Read as pinned, both its ends looked
   * fixed, the bar was folded into the world, and a one-freedom mechanism
   * counted as rigid. `frameBodies` in the force solver has always drawn this
   * line; this is the same line, in the one place that decides what a body is.
   */
  const pinnedDown = (joint: Joint): boolean =>
    joint instanceof RealJoint && groundedAt(joint) && !(joint instanceof PrisJoint);

  // A Slide's riders are held rigid by something no joint count can see, so the
  // caller names them. Links pinned to ground at every joint are merged for the
  // same reason: they cannot move, so they are one body — the world's, as
  // settled below where the world exists.
  const anchored = counted
    .filter((link) => link.joints.length > 0 && link.joints.every(pinnedDown))
    .map((link) => link.id);
  const slides = slideAssemblies(joints, rotates).map((assembly) =>
    splits ? linksAt(assembly.slider).map((link) => link.id) : assemblyBodyIds(assembly)
  );
  const welded = [...(splits?.values() ?? [])].flat().map((piece) => piece.map((link) => link.id));
  const rigidBody = groupRigidBodies(counted, [...slides, ...welded, anchored]);

  const groupOf = (link: Link) => rigidBody.get(link.id) ?? link.id;
  // A group every one of whose links is pinned down at every joint *is* the
  // world. Deciding it per group rather than per link keeps a rail that has
  // been merged with something movable out of the world by mistake.
  const anchoredGroups = new Set(
    [...new Set(counted.map(groupOf))].filter((group) =>
      counted
        .filter((link) => groupOf(link) === group)
        .every((link) => link.joints.length > 0 && link.joints.every(pinnedDown))
    )
  );
  const bodyOf = (link: Link): string => {
    const standIn = splits?.get(link)?.[0]?.[0];
    if (standIn) return bodyOf(standIn);
    return anchoredGroups.has(groupOf(link)) ? WORLD : groupOf(link);
  };

  /**
   * A slot is cut into the piece of its carrier that still holds both of its
   * ends -- the body `reconcileSlots` hands it to once the carrier is taken
   * apart -- and into nothing where no one piece does.
   */
  const carrierOf = (slider: PrisJoint): string | undefined => {
    if (slider.ground) return WORLD;
    const carrier = slider.carrier;
    if (!carrier) return undefined;
    const pieces = splits?.get(carrier);
    if (!pieces) return bodyOf(carrier);
    const hosts = pieces.filter(
      (piece) =>
        piece.some((member) => holds(member, slider.slotJointA)) &&
        piece.some((member) => holds(member, slider.slotJointB))
    );
    return hosts.length === 1 ? bodyOf(hosts[0][0]) : undefined;
  };

  /**
   * One rule for both joint types, because it is one question. A pin joins the
   * bodies of its links, plus the world if it is grounded; a sliding joint
   * joins its block to whatever the slot is cut into — the world for a fixed
   * guide, the carrier for a floating one.
   */
  const bodiesAt = (joint: RealJoint): Set<string> => {
    const bodies = new Set(linksAt(joint).map(bodyOf));
    if (groundedAt(joint)) {
      bodies.add(WORLD);
    }
    if (joint instanceof PrisJoint && !joint.ground) {
      // A slider with no carrier and no ground slides against nothing. It is an
      // invalid mechanism either way; naming the absent body keeps the reported
      // number the one this case has always reported.
      bodies.add(carrierOf(joint) ?? 'dangling-slot' + joint.id);
    }
    return bodies;
  };

  const movingBodies = new Set(counted.map(bodyOf));
  movingBodies.delete(WORLD);

  return { bodyOf, bodiesAt, movingBodies, carrierOf };
}
