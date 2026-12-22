import { Cylinder, cylindersIn } from '../cylinder';
import { Joint } from '../joint';
import { Link } from '../link';
import { capitalized, isPart, jointRef, linkRef, listOf, prose, sliderRef } from '../prose';
import {
  ForceAnalysisFrame,
  ForceAnalysisSeries,
  ForceSolver,
  SECOND_ORDER_LOCK_MESSAGE,
} from './force-solver';
import { SetupIssue } from './setup-issue';

/**
 * What force analysis still needs, from facts the service measures: whether a
 * mechanism runs, what the force solver made of it, and what loads it.
 *
 * Only what is outstanding. A requirement that is met is a tick nobody needs
 * to read, and the chip already says "Ready" when nothing is left.
 */
export interface ForceFacts {
  /** Some mechanism's kinematics close, so there is a cycle to solve forces along. */
  runs: boolean;
  /** Where the force solver balanced no pose at all, what it said. */
  refused?: Pick<ForceAnalysisFrame, 'status' | 'message' | 'diagnostic'>;
  /** Two supports hold a body along one line somewhere in the cycle. */
  sharedSupport: boolean;
  /** Links that weigh nothing, where something else loads the mechanism. */
  massless: Link[];
  cylinders: readonly Cylinder[];
  /** How many forces are applied to the mechanisms that run. */
  forces: number;
  gravityOn: boolean;
  /** Some part of a mechanism that runs has a mass. */
  weighted: boolean;
}

/** Solved frames contain copies. Clicking a named part must select the editable original. */
export function forceRefusal(
  series: Pick<ForceAnalysisSeries, 'frames' | 'diagnostic'>,
  links: Link[],
  joints: Joint[]
): ForceFacts['refused'] {
  const frame = series.frames[0];
  const diagnostic = frame?.diagnostic;
  const status = frame?.status ?? 'unsupported-topology';
  if (!diagnostic) return { status, message: series.diagnostic };
  const cylinders = cylindersIn(joints);
  const summary = diagnostic.summary.map((piece) => {
    if (!isPart(piece)) return piece;
    const parts = piece.part instanceof Link ? links : joints;
    const part = parts.find((candidate) => candidate.id === piece.part.id);
    if (!part) return piece.label;
    const fresh =
      part instanceof Link
        ? linkRef(part, cylinders).label
        : piece.label.toLowerCase().startsWith('slider ')
          ? sliderRef(part).label
          : jointRef(part).label;
    const label = /^[A-Z]/.test(piece.label) ? capitalized(fresh) : fresh;
    return { part, label };
  });
  return { status, diagnostic: { ...diagnostic, summary } };
}

export function forceIssues(facts: ForceFacts): SetupIssue[] {
  if (!facts.runs) {
    return [
      {
        severity: 'blocker',
        title: 'No mechanism runs yet',
        summary: prose`Forces are solved along the motion, and nothing moves yet.`,
        explain:
          'Force analysis solves every pose of the cycle, so the kinematics have to work first.',
        fixes: [prose`Fix the issues listed for Kinematic Analysis`],
      },
    ];
  }
  const issues: SetupIssue[] = [];
  if (facts.refused) issues.push(unbalanced(facts.refused));

  const loaded = facts.forces > 0 || (facts.gravityOn && facts.weighted);
  // Mass with nothing else is still a load in motion: accelerating a link takes
  // force, so In-motion readings are real while Static ones are zero. Only a
  // drawing with no mass and no force has nothing to solve at all.
  const inertiaOnly = !loaded && facts.weighted;
  if (inertiaOnly) issues.push(inertiaAlone());
  else if (!loaded) issues.push(unloaded());

  // Supports that share a line -- two rails holding one jaw at one height --
  // leave the split of the load between them to stiffness, which statics
  // cannot see. The solver takes the evenest split rather than refusing.
  if (facts.sharedSupport) {
    issues.push({
      severity: 'warning',
      title: 'Two supports share a line',
      summary: prose`Statics can't split the load between them, so it's shown split evenly.`,
      explain:
        'How two supports on one line share a load depends on how stiff each one is, which statics alone never sees.',
      fixes: [prose`Offset one support if the split matters`],
    });
  }

  // A massless link is a legitimate idealization, so this is a warning. It is
  // worth one because zero is the mass nobody chose: every link starts there.
  // Only once something loads the mechanism: the unloaded blocker already says
  // nothing weighs anything, and saying it twice made the list longer than the
  // problem.
  if ((loaded || inertiaOnly) && facts.massless.length > 0) {
    const refs = facts.massless.map((link) => linkRef(link, facts.cylinders));
    const one = refs.length === 1;
    issues.push({
      severity: 'warning',
      title: one
        ? `${capitalized(refs[0].label)} is massless`
        : `${refs.length} links are massless`,
      summary: prose`${listOf(refs)} ${one ? 'weighs' : 'weigh'} nothing, so gravity and inertia skip ${one ? 'it' : 'them'}.`,
      explain:
        'A massless link is a fine idealization for a light bar. Give it a mass when its weight or inertia matters.',
      fixes: [prose`Type a mass in the Masses table`],
    });
  }
  return issues;
}

/** Gravity off and no force, with mass to accelerate: In-motion has a load, Static has none. */
function inertiaAlone(): SetupIssue {
  return {
    severity: 'warning',
    title: 'Only inertia loads the mechanism',
    summary: prose`Gravity is off and no force is applied, so every Static reading is zero.`,
    explain:
      'Moving a link with mass takes force, so In-motion readings show the inertia alone. Static readings balance loads, and there are none.',
    fixes: [prose`Turn on Gravity in the Settings panel`, prose`Attach Force to any link`],
  };
}

/**
 * Nothing to react against: no force, and no mass for gravity to weigh or the
 * motion to accelerate. The same whether gravity is on or off.
 */
function unloaded(): SetupIssue {
  return {
    severity: 'blocker',
    title: 'Nothing loads the mechanism',
    summary: prose`No force is applied and every link is massless.`,
    explain:
      'Force analysis finds the reactions that balance the loads. With no load, every reaction is zero.',
    fixes: [prose`Attach Force to any link`, prose`Type a mass in the Masses table`],
  };
}

/** The force solver could balance no pose, said by what kind of failure it was. */
function unbalanced({
  status,
  message,
  diagnostic,
}: NonNullable<ForceFacts['refused']>): SetupIssue {
  const base = { severity: 'blocker' as const, title: "Forces can't be balanced" };
  const summary = diagnostic?.summary ?? prose`${message ?? ForceSolver.statusMessage(status)}`;
  const rawFix = diagnostic?.fix;
  const fixList = Array.isArray(rawFix) ? rawFix : rawFix ? [rawFix] : [];
  if (status === 'invalid-properties') {
    return {
      ...base,
      summary,
      explain:
        'Force analysis needs a real number for every mass, mass moment of inertia, and force before it can balance them.',
      // The solver chose the control from the property it rejected: a mass in
      // the Masses table, a force at the force itself, units in Settings.
      fixes: fixList.length
        ? fixList.map((one) => prose`${one}`)
        : [
            prose`Re-enter a mass in the Masses table`,
            prose`Select a force and re-enter its values`,
          ],
    };
  }
  if (message === SECOND_ORDER_LOCK_MESSAGE) {
    return {
      ...base,
      summary: prose`No finite reactions balance the loads at this pose.`,
      explain:
        'Some loads push in a direction the mechanism only resists after deflecting. A rigid-body model cannot balance them with finite forces.',
      fixes: [prose`Add a support to the moving link`, prose`Remove the load from that link`],
    };
  }
  if (status === 'missing-kinematics') {
    return {
      ...base,
      summary: prose`Some links are missing the motion data in-motion analysis needs.`,
      explain:
        "In-motion analysis uses each link's acceleration. Without it, the inertia forces are unknown.",
      fixes: [],
    };
  }
  return {
    ...base,
    summary:
      status === 'unsupported-topology'
        ? summary
        : prose`The force equations have no single answer at this pose.`,
    explain:
      'Force analysis writes a balance of forces and moments for each link. Some arrangements give equations with no single answer.',
    fixes: fixList.map((one) => prose`${one}`),
  };
}
