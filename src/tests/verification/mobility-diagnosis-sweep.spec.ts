// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { cylindersIn } from '../../app/model/cylinder';
import { Joint, PrisJoint, RealJoint, RevJoint } from '../../app/model/joint';
import { Link, RealLink } from '../../app/model/link';
import { diagnoseMobility, MobilityFix } from '../../app/model/mechanism/free-motion';
import { assignBodies, WORLD } from '../../app/model/mechanism/bodies';
import { Mechanism } from '../../app/model/mechanism/mechanism';
import {
  MechanismPartition,
  partitionMechanisms,
} from '../../app/model/mechanism/mechanism-partition';
import { readinessOf } from '../../app/model/mechanism/readiness';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { read } from '../../test-utils/verification/issue-text';
import { ActiveObjService } from '../../app/services/active-obj.service';
import { MechanismService } from '../../app/services/mechanism.service';
import { SettingsService } from '../../app/services/settings.service';
import { MechanismBuilder } from '../../app/services/transcoding/mechanism-builder';
import { StringTranscoder } from '../../app/services/transcoding/string-transcoder';
import {
  TEMPLATE_IDS,
  TEMPLATE_LINKAGES,
} from '../../app/component/MODALS/templates/template-linkages';

/**
 * Every library drawing, broken one way at a time, and what readiness says.
 *
 * The hand-built drawings in `mobility-diagnosis.spec.ts` each have one right
 * answer; this asks the questions that have to hold for *every* drawing, on the
 * shapes a student actually makes out of a working one: a joint grounded that
 * should not be, a ground taken away, a link deleted, the input set on the
 * wrong joint, a bar drawn across the linkage with a link left hanging off it.
 * Each machine is built the
 * way `MechanismService` builds it -- one `Mechanism` per partition, handed the
 * joints it owns -- because that, not a single mechanism over the whole drawing,
 * is where "No input is set" was once said beside an input's own arrow.
 *
 * What must hold:
 * - nothing throws;
 * - "No input is set" is never said while an input joint sits in this machine
 *   and no other machine owns it -- an input on a link grounded at both ends is
 *   the drawing that was reported. An input a frame bar brings in from the
 *   machine next door is that machine's, and the sentence is true;
 * - every fix the diagnosis offers, made for real on a fresh copy, leaves the
 *   parts it was about as one machine at one degree of freedom -- not the right
 *   count split across a machine that runs and a rigid piece that cannot;
 * - every fix offered for an input that cannot move, made for real, lets it;
 * - no sentence names, and no button goes to, a joint a cylinder places for
 *   itself, and every button goes to something that is in the drawing.
 */
describe('readiness across every library drawing, broken one way at a time', () => {
  const settings = new SettingsService();

  interface Drawing {
    joints: Joint[];
    links: Link[];
    forces: [];
  }

  function decode(id: string): Drawing {
    const decoder = new StringTranscoder();
    decoder.decodeURL(TEMPLATE_LINKAGES[id as keyof typeof TEMPLATE_LINKAGES]);
    const target = {
      joints: [],
      links: [],
      forces: [],
      mechanismTimeStep: 0,
    } as unknown as MechanismService;
    new MechanismBuilder(target, decoder, settings, new ActiveObjService()).build(true, false);
    return { joints: target.joints, links: target.links, forces: [] };
  }

  /** One `Mechanism` per machine, as the service builds them. */
  function machines(drawing: Drawing) {
    const { mechanisms } = partitionMechanisms(drawing.joints, drawing.links, drawing.forces);
    return mechanisms.map((partition) => {
      const driven = partition.ownJoints.find(
        (joint): joint is RealJoint => joint instanceof RealJoint && joint.input
      );
      const speed = driven?.driveSpeed || 10;
      const mechanism = new Mechanism(
        partition.joints,
        partition.links,
        partition.forces,
        [],
        false,
        'cm',
        driven instanceof PrisJoint ? speed * MODEL_SCALE : (speed * Math.PI) / 30,
        'adaptive',
        new Set(partition.ownJoints.map((joint) => joint.id))
      );
      const readiness = readinessOf(partition, mechanism, {
        strokeWarning: () => undefined,
        describeSpeed: () => '10.00 RPM',
        drawing: () => drawing,
      });
      return { partition, mechanism, readiness };
    });
  }

  /** The edits a student makes out of a working drawing, one at a time. */
  function mutations(drawing: Drawing): { label: string; apply: (d: Drawing) => void }[] {
    const edits: { label: string; apply: (d: Drawing) => void }[] = [];
    for (const joint of drawing.joints) {
      if (!(joint instanceof RealJoint) || joint instanceof PrisJoint) continue;
      edits.push({
        label: `${joint.ground ? 'unground' : 'ground'} ${joint.id}`,
        apply: (d) => {
          const found = d.joints.find((one) => one.id === joint.id) as RealJoint;
          found.ground = !found.ground;
        },
      });
    }
    for (const link of drawing.links) {
      if (!(link instanceof RealLink)) continue;
      edits.push({ label: `delete ${link.id}`, apply: (d) => deleteLink(d, link.id) });
    }
    // Set straight on the model, past the menu that would refuse most of these:
    // a joint that was a fine input can be made a poor one by any later edit.
    // Not on a cylinder's buried inner end, which no reader can see to choose.
    const buried = new Set(cylindersIn(drawing.joints).map((cylinder) => cylinder.inner.id));
    for (const joint of drawing.joints) {
      if (!(joint instanceof RealJoint) || joint.input || buried.has(joint.id)) continue;
      edits.push({
        label: `input at ${joint.id}`,
        apply: (d) =>
          d.joints.forEach((one) => {
            if (one instanceof RealJoint) one.input = one.id === joint.id;
          }),
      });
    }
    // A bar drawn across the linkage from the crank's moving end, with a link
    // left hanging off its far end: the shape that was reported. The brace
    // takes the input's freedom away and the hanging link gives one back, so
    // the count reads right and the input cannot turn.
    const input = drawing.joints.find((joint) => joint instanceof RealJoint && joint.input);
    const crankEnds = (input instanceof RealJoint ? input.links : [])
      .flatMap((link) => link.joints)
      .filter((joint) => joint instanceof RealJoint && !joint.ground && !buried.has(joint.id));
    const braces = crankEnds.flatMap((from) =>
      drawing.joints
        .filter(
          (to) =>
            to instanceof RealJoint &&
            !(to instanceof PrisJoint) &&
            to !== from &&
            !buried.has(to.id) &&
            !(from as RealJoint).links.some((link) => link.joints.includes(to))
        )
        .map((to) => [from.id, to.id])
    );
    for (const [from, to] of braces.slice(0, MAX_BRACES)) {
      edits.push({
        label: `brace ${from}${to}, hang a link off ${to}`,
        apply: (d) => brace(d, from, to),
      });
    }
    return edits;
  }

  /** How many braces each drawing is tried with: enough to reach every shape, few enough to stay quick. */
  const MAX_BRACES = 6;

  function brace(drawing: Drawing, fromId: string, toId: string): void {
    const find = (id: string) => drawing.joints.find((one) => one.id === id) as RealJoint;
    const from = find(fromId);
    const to = find(toId);
    const hanging = new RevJoint('Z9', to.x + 0.7, to.y - 0.4);
    drawing.joints.push(hanging);
    for (const [a, b] of [
      [from, to],
      [to, hanging],
    ]) {
      const link = new RealLink([a.id, b.id].sort().join(''), [a, b]);
      drawing.links.push(link);
      a.links.push(link);
      b.links.push(link);
      a.connectedJoints.push(b);
      b.connectedJoints.push(a);
    }
  }

  /** What `deleteLink` does to the model: the link goes, and so do joints nothing else holds. */
  function deleteLink(drawing: Drawing, id: string): void {
    const link = drawing.links.find((one) => one.id === id);
    if (!link) return;
    drawing.links.splice(drawing.links.indexOf(link), 1);
    for (const joint of link.joints) {
      if (!(joint instanceof RealJoint)) continue;
      joint.links = joint.links.filter((one) => one !== link);
      joint.connectedJoints = joint.connectedJoints.filter((one) => !link.joints.includes(one));
    }
    drawing.joints = drawing.joints.filter(
      (joint) => !(joint instanceof RealJoint) || joint.links.length > 0 || joint.ground
    );
  }

  function applyFix(drawing: Drawing, fix: MobilityFix): void {
    if (fix.kind === 'then') {
      applyFix(drawing, fix.first);
      applyFix(drawing, fix.second);
      return;
    }
    if (fix.kind === 'delete-link') {
      deleteLink(drawing, fix.link.id);
      return;
    }
    const byId = (id: string) => drawing.joints.find((one) => one.id === id) as RealJoint;
    const joint = byId(fix.joint.id);
    if (fix.kind === 'ground') joint.ground = true;
    if (fix.kind === 'unground') joint.ground = false;
    // As the app makes it (`unweldTopology`): the compound a Prismatic weld
    // built from its riders goes back to its members, then they may turn.
    if (fix.kind === 'pin-in-slot') {
      unweld(drawing, joint, byId);
      (joint as PrisJoint).rotates = true;
    }
    if (fix.kind === 'prismatic') (joint as PrisJoint).rotates = false;
    if (fix.kind === 'weld') weld(drawing, joint);
    if (fix.kind === 'unweld') unweld(drawing, joint, byId);
    if (fix.kind === 'merge') merge(drawing, joint, byId(fix.onto.id));
    if (fix.kind === 'connect') connect(drawing, joint, byId(fix.to.id));
  }

  /**
   * What Unweld does to the model (`unweldJointTopology`): the compound splits
   * into the pieces its other welds still hold together, each a compound of
   * its own where it has more than one member.
   */
  function unweld(drawing: Drawing, joint: RealJoint, byId: (id: string) => RealJoint): void {
    const compound = joint.links.find(
      (link): link is RealLink => link instanceof RealLink && link.subset.length > 1
    );
    if (!compound) return;
    joint.isWelded = false;
    const leaves = compound.subset as RealLink[];
    leaves.forEach((leaf) => (leaf.joints = leaf.joints.map((one) => byId(one.id) ?? one)));
    const pieces: RealLink[][] = [];
    const left = [...leaves];
    while (left.length) {
      const piece = [left.shift()!];
      for (let i = 0; i < piece.length; i++) {
        for (let j = left.length - 1; j >= 0; j--) {
          const welded = piece[i].joints.some(
            (one) => one instanceof RealJoint && one.isWelded && left[j].joints.includes(one)
          );
          if (welded) piece.push(...left.splice(j, 1));
        }
      }
      pieces.push(piece);
    }
    const replacements = pieces.map((piece) => {
      if (piece.length === 1) return piece[0];
      const joints = [...new Set(piece.flatMap((leaf) => leaf.joints))];
      const id = joints
        .map((one) => one.id)
        .sort()
        .join('');
      return new RealLink(id, joints, 0, 0, undefined, piece);
    });
    drawing.links.splice(drawing.links.indexOf(compound), 1, ...replacements);
    // A slot cut into the compound goes to the piece that still holds both of
    // its ends, and to nothing where none does, as `reconcileSlots` hands it on.
    for (const slider of drawing.joints) {
      if (!(slider instanceof PrisJoint) || slider.carrier !== compound) continue;
      const [a, b] = [slider.slotJointA!, slider.slotJointB!];
      const holds = (piece: RealLink, end: Joint) => piece.joints.some((one) => one.id === end.id);
      const hosts = replacements.filter((piece) => holds(piece, a) && holds(piece, b));
      if (hosts.length === 1) slider.slideOn(hosts[0], a, b);
      else slider.detach();
    }
    for (const one of compound.joints) {
      if (!(one instanceof RealJoint)) continue;
      one.links = one.links.flatMap((link) =>
        link === compound ? replacements.filter((piece) => piece.joints.includes(one)) : [link]
      );
    }
  }

  /** What Welded does to the model: the links at the pin become one compound. */
  function weld(drawing: Drawing, joint: RealJoint): void {
    const meeting = joint.links.filter((link): link is RealLink => link instanceof RealLink);
    if (meeting.length < 2) return;
    const members = meeting.flatMap((link) => (link.subset.length ? link.subset : [link]));
    const joints = [...new Set(meeting.flatMap((link) => link.joints))];
    const id = joints
      .map((one) => one.id)
      .sort()
      .join('');
    const compound = new RealLink(id, joints, 0, 0, undefined, members);
    drawing.links = drawing.links.filter((link) => !meeting.includes(link as RealLink));
    drawing.links.push(compound);
    for (const one of joints) {
      if (!(one instanceof RealJoint)) continue;
      one.links = [...one.links.filter((link) => !meeting.includes(link as RealLink)), compound];
    }
    // A slot cut in a link that was welded rides the compound now, as
    // `reconcileSlots` remaps it in the app.
    for (const one of drawing.joints) {
      if (!(one instanceof PrisJoint) || !one.isFloating) continue;
      if (!meeting.includes(one.carrier as RealLink)) continue;
      one.slideOn(compound, one.slotJointA!, one.slotJointB!);
    }
    joint.isWelded = true;
  }

  /** What dropping one joint onto another does: one joint, holding what both held. */
  function merge(drawing: Drawing, joint: RealJoint, onto: RealJoint): void {
    for (const link of joint.links) {
      link.joints = link.joints.map((one) => (one === joint ? onto : one));
      if (!onto.links.includes(link)) onto.links.push(link);
    }
    onto.ground = onto.ground || joint.ground;
    for (const other of drawing.joints) {
      if (!(other instanceof RealJoint)) continue;
      other.connectedJoints = other.connectedJoints.map((one) => (one === joint ? onto : one));
    }
    onto.connectedJoints = [
      ...new Set([...onto.connectedJoints, ...joint.connectedJoints].filter((one) => one !== onto)),
    ];
    drawing.joints = drawing.joints.filter((one) => one !== joint);
  }

  /** A new link between two joints. */
  function connect(drawing: Drawing, a: RealJoint, b: RealJoint): void {
    const link = new RealLink([a.id, b.id].sort().join(''), [a, b]);
    drawing.links.push(link);
    a.links.push(link);
    b.links.push(link);
    a.connectedJoints.push(b);
    b.connectedJoints.push(a);
  }

  const describeFix = (fix: MobilityFix): string =>
    fix.kind === 'then'
      ? `${describeFix(fix.first)}, then ${describeFix(fix.second)}`
      : fix.kind === 'delete-link'
        ? `delete ${fix.link.id}`
        : fix.kind === 'merge'
          ? `merge ${fix.joint.id} onto ${fix.onto.id}`
          : fix.kind === 'connect'
            ? `connect ${fix.joint.id} to ${fix.to.id}`
            : `${fix.kind} ${fix.joint.id}`;

  /** The joints of a machine that move: its own, less the grounded pins it may share. */
  const movingJoints = (partition: MechanismPartition): string[] =>
    partition.ownJoints
      .filter(
        (joint) => joint instanceof RealJoint && !(joint.ground && !(joint instanceof PrisJoint))
      )
      .map((joint) => joint.id);

  /**
   * The links of a machine that move: the ones no other machine can share, as
   * the frame bars it is handed are.
   */
  const movingLinks = (partition: MechanismPartition): string[] => {
    const { bodyOf } = assignBodies(partition.joints, partition.links);
    return partition.links.filter((link) => bodyOf(link) !== WORLD).map((link) => link.id);
  };

  const problems: string[] = [];
  let drawings = 0;
  let fixesChecked = 0;
  let stuckSeen = 0;

  for (const id of TEMPLATE_IDS) {
    const base = decode(id);
    const cases: { label: string; apply: (d: Drawing) => void }[] = [
      { label: 'as drawn', apply: () => undefined },
      ...mutations(base),
    ];
    for (const edit of cases) {
      const where = `${id}, ${edit.label}`;
      try {
        const drawing = decode(id);
        edit.apply(drawing);
        drawings++;
        const built = machines(drawing);
        const owned = new Set(
          built.flatMap(({ partition }) => partition.ownJoints.map((j) => j.id))
        );
        const hidden = new Set(
          cylindersIn(drawing.joints).flatMap((cylinder) => [cylinder.inner.id])
        );

        const present = new Set([
          ...drawing.joints.map((joint) => joint.id),
          ...drawing.links.map((link) => link.id),
        ]);

        for (const { partition, readiness } of built) {
          for (const check of readiness.checks) {
            const issue = read(check);
            const said = [issue.title, issue.summary, issue.explain, ...issue.fixes].join(' ');
            if (check.title === 'No input is set') {
              const orphan = partition.joints.find(
                (joint) => joint instanceof RealJoint && joint.input && !owned.has(joint.id)
              );
              if (orphan) {
                problems.push(`${where}: "No input is set" beside input ${orphan.id}`);
              }
            }
            for (const buried of hidden) {
              if (new RegExp(`[Jj]oints? (?:[A-Z0-9]+, )*${buried}\\b`).test(said)) {
                problems.push(`${where}: names the cylinder's buried joint ${buried}: ${said}`);
              }
            }
            for (const id of issue.parts) {
              if (hidden.has(id) || !present.has(id)) {
                problems.push(`${where}: "${check.title}" links to ${id}`);
              }
            }
            // The explanation teaches the rule, true of any drawing.
            if (/\b(joint|link|slider|cylinder|barrel|rod) [A-Z][A-Z0-9]*\b/.test(issue.explain)) {
              problems.push(`${where}: "${check.title}" names a part in its explanation`);
            }
            if (!issue.title || !issue.summary || !issue.explain) {
              problems.push(`${where}: an issue with nothing to say: ${JSON.stringify(said)}`);
            }
          }
          if (
            !readiness.checks.some((check) =>
              /degrees of freedom|Over-constrained|on (its|their) own|moves freely|can't (turn|slide)|Starts at a limit/.test(
                check.title
              )
            )
          ) {
            continue;
          }
          const before = new Set(movingLinks(partition));
          const movingBefore = new Set(movingJoints(partition));
          const diagnosis = diagnoseMobility(partition, drawing);
          const drivenId = partition.ownJoints.find(
            (joint) => joint instanceof RealJoint && joint.input
          )?.id;
          if (diagnosis.stuck) stuckSeen++;
          for (const fix of diagnosis.stuck?.fixes ?? []) {
            fixesChecked++;
            const fixed = decode(id);
            edit.apply(fixed);
            applyFix(fixed, fix);
            const after = machines(fixed).find(({ partition: part }) =>
              part.ownJoints.some((joint) => joint.id === drivenId)
            );
            if (!after || diagnoseMobility(after.partition).stuck) {
              problems.push(
                `${where}: offered ${describeFix(fix)}, and the input still cannot move`
              );
            }
          }
          for (const fix of diagnosis.fixes) {
            fixesChecked++;
            const fixed = decode(id);
            edit.apply(fixed);
            applyFix(fixed, fix);
            // Every machine that took over a moving part of this one.
            // By link, and by joint where an unweld has renamed the links.
            const after = machines(fixed).filter(
              ({ partition: part }) =>
                movingLinks(part).some((link) => before.has(link)) ||
                movingJoints(part).some((joint) => movingBefore.has(joint))
            );
            const counts = after.map(({ mechanism }) => mechanism.dof);
            if (counts.length !== 1 || counts[0] !== 1) {
              problems.push(
                `${where}: offered ${describeFix(fix)}, which left ${JSON.stringify(counts)} degrees of freedom`
              );
            }
          }
        }
      } catch (error) {
        problems.push(`${where}: threw ${String(error).slice(0, 160)}`);
      }
    }
  }

  it('holds for every drawing and every edit', () => {
    expect(drawings).toBeGreaterThan(1000);
    expect(problems).toEqual([]);
  });

  it('reached the reported shape, an input that cannot move', () => {
    expect(stuckSeen).toBeGreaterThan(30);
  });

  it('says which joint to drag only at a real limit', () => {
    const drivenFrom = (id: string, at: string) => {
      const drawing = decode(id);
      drawing.joints.forEach((joint) => {
        if (joint instanceof RealJoint) joint.input = joint.id === at;
      });
      return machines(drawing).flatMap(({ readiness }) => readiness.checks);
    };
    // The Scotch yoke driven from its yoke, drawn at the end of the stroke:
    // a dead center, and dragging the crank pin takes it off one.
    const yoke = drivenFrom('Scotch_Yoke', 'C');
    expect(yoke.map((check) => check.title)).toEqual(['Starts at a limit']);
    expect(read(yoke[0]).fixes).toEqual(['Drag joint B slightly off the limit']);
    // A smaller initial step now starts this narrow drive. Its former first-
    // step refusal must not survive as a stale readiness diagnostic.
    const gear = drivenFrom('Aircraft_Landing_Gear', 'A');
    expect(gear).toEqual([]);
  });

  it('actually checked some fixes', () => {
    expect(fixesChecked).toBeGreaterThan(500);
  });
});
