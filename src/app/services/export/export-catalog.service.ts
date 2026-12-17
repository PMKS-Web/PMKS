import { Injectable, inject } from '@angular/core';
import { Joint, PrisJoint, RealJoint } from '../../model/joint';
import { Cylinder, cylinderJoints } from '../../model/cylinder';
import { Link, RealLink } from '../../model/link';
import { AngleUnit, LengthUnit } from '../../model/unit-enums';
import { MechanismService } from '../mechanism.service';
import { NumberUnitParserService } from '../number-unit-parser.service';
import { SettingsService } from '../settings.service';
import { ExportPart, ExportPartGroup } from './export-model';
import { ActiveObjService } from '../active-obj.service';

/**
 * Every part this drawing has to offer an export, and what to call things.
 *
 * Derivation only: nothing here remembers what was ticked. The drawer's own
 * state lives in `ExportFlowService`, and what a chosen part can be asked for
 * lives in `ExportColumnsService`.
 */
@Injectable({ providedIn: 'root' })
export class ExportCatalogService {
  private mechanism = inject(MechanismService);
  private activeObj = inject(ActiveObjService);
  private settings = inject(SettingsService);
  private nup = inject(NumberUnitParserService);

  /**
   * Every part of every mechanism, grouped by machine.
   *
   * Grounded joints are listed in both modes and tickable in only one: a fixed
   * joint has no motion to report, but it does carry a reaction.
   */
  partGroups(withForces: boolean): ExportPartGroup[] {
    const cylinders = this.mechanism.sealedStructures();
    return this.mechanism.partitions.map((partition, index) => {
      const solved = this.mechanism.mechanisms[index];
      const valid = solved?.isMechanismValid() ?? false;
      const joints = partition.ownJoints
        .filter((joint): joint is RealJoint => joint instanceof RealJoint)
        // Every joint the canvas draws a marker for, and no others.
        //
        // A slot used to be a joint to the solver and nothing at all to a
        // reader -- a zero-sized marker, no hitbox, no panel -- so it was
        // dropped here and the force it carries was reached through the block
        // riding in it. A slider *is* the joint a reader points at now (Stage 1
        // of `docs/joint-type-and-cylinder-plan.md`): it wears the letter, the
        // marker and the hitbox, so dropping it would take a part the reader
        // can plainly see out of the list.
        .filter((joint) => !this.isCylinderInner(cylinders, joint))
        .map((joint) => this.jointPart(joint, partition.id, index, withForces));
      // Bars, and the rods that stand for rams. A reader sees one slider where
      // the solver has two bodies, and what the slider has of its own is the
      // force in its slot -- which the joint carries. See `slotReactionOf`.
      const links = partition.links
        .filter((link): link is RealLink => link instanceof RealLink)
        // A sealed cylinder stands in the list as one part. Its barrel, its
        // piston and the joints buried inside it are pieces of a ram nobody
        // drew and nobody can point at on the canvas.
        .filter((link) => this.standsForCylinder(cylinders, link) !== 'hidden')
        .map((link) => this.linkPart(link, partition.id, index, valid, cylinders));
      const parts = valid ? [...joints, ...links] : [...joints, ...links].map(this.unsolved);
      return {
        index,
        id: partition.id,
        note: this.noteFor(index, parts.length),
        forcesReady: this.forcesSolve(index),
        parts,
      };
    });
  }

  /** Nothing solves for a mechanism that does not run, so nothing is on offer. */
  private unsolved = (part: ExportPart): ExportPart => ({ ...part, available: false });

  /**
   * A free point carried by one body, in the sense the right-click menu means.
   *
   * The same rule `jointKind` applies, and deliberately the same word: a joint
   * that meets only one link joins nothing, it rides. What makes the test worth
   * writing out is the exclusions -- a ground pivot, a driven pin or a weld
   * with a single link is not a tracer, because in each case the more important
   * thing about the joint has already been said. The weld is the one that is
   * easy to miss: welding fuses the bars that met here into one compound, so
   * the joint is left on a single body and looks like a tracer by the count
   * alone. A slider pin never reaches this test -- the caller has already
   * spent the note on it -- and a bare slot is not in the list at all.
   */
  private isTracer(joint: RealJoint): boolean {
    return joint.links.length === 1 && !joint.ground && !joint.input && !joint.isWelded;
  }

  /**
   * The one joint a cylinder keeps to itself: the buried barrel end, which has
   * no hitbox and no row (decision S11).
   *
   * It covered the seal as well until the seal became the square a reader
   * selects. A seal is now a slider like any other in this list: it has a
   * position, a velocity and a slot reaction, and it wears a letter.
   */
  private isCylinderInner(cylinders: Cylinder[], joint: Joint): boolean {
    return cylinders.some((cylinder) => cylinder.inner.id === joint.id);
  }

  /**
   * Whether a body is a piece of a cylinder, and if so which piece.
   *
   * The rod stands for the whole ram — it is the member that moves, and it
   * shares the barrel's angle — so it keeps its row under the cylinder's name
   * and the barrel is hidden behind it.
   */
  private standsForCylinder(cylinders: Cylinder[], link: Link): 'rod' | 'hidden' | 'none' {
    const cylinder = cylinders.find(
      (candidate) => candidate.rod.id === link.id || candidate.barrel.id === link.id
    );
    if (!cylinder) return 'none';
    return cylinder.rod.id === link.id ? 'rod' : 'hidden';
  }

  private jointPart(
    joint: RealJoint,
    machine: string,
    index: number,
    withForces: boolean
  ): ExportPart {
    const notes: string[] = [];
    if (joint.ground) notes.push('grounded');
    if (joint.input) notes.push('input');
    if (this.mechanism.sliderFor(joint)) notes.push('slider');
    else if (this.isTracer(joint)) notes.push('tracer');
    // "Traced", not "tracer point": the row above already spends the word
    // "tracer" on what a joint *is*, and this is a view of it -- whether its
    // path is being drawn -- which is a different fact about a different thing.
    if (joint.showCurve) notes.push('traced');
    const selected =
      (this.activeObj.objType === 'Mechanism' && this.activeObj.selectedMechanismIndex === index) ||
      this.mechanism.isSelectedJoint(joint);
    if (selected) notes.push('currently selected');
    return {
      // Qualified by machine, because a joint can belong to two of them: a
      // chain bolted to another's ground shares that pin, and keyed by its
      // letter alone, ticking it under one machine ticked it under both --
      // which wrote a file for a machine the reader had not asked about.
      key: `${machine}|joint:${joint.id}`,
      kind: 'joint',
      id: joint.id,
      label: `Joint ${joint.name || joint.id}`,
      note: notes.join(', '),
      selected,
      // Every joint of a mechanism that solves. A pinned one has a position
      // worth writing down and a reaction worth reading, and a list that
      // decided for the reader which of those they meant was a list that
      // hid parts they had come looking for.
      available: true,
      part: joint,
      mechanismIndex: index,
    };
  }

  private linkPart(
    link: Link,
    machine: string,
    index: number,
    valid: boolean,
    cylinders: Cylinder[]
  ): ExportPart {
    const notes: string[] = [];
    const ram = this.standsForCylinder(cylinders, link) === 'rod';
    if (ram) notes.push('cylinder');
    const input = link.joints.find((joint) => (joint as RealJoint).input);
    if (input) notes.push(input instanceof PrisJoint ? 'driven' : 'input crank');
    if (link instanceof RealLink && link.subset.length > 0) notes.push('compound');
    const selected =
      (this.activeObj.objType === 'Mechanism' && this.activeObj.selectedMechanismIndex === index) ||
      this.mechanism.isSelectedBody(link);
    if (selected) notes.push('currently selected');
    return {
      key: `${machine}|link:${link.id}`,
      kind: 'link',
      id: link.id,
      label: ram ? this.cylinderLabel(cylinders, link) : this.mechanism.bodyLabel(link),
      note: notes.join(', '),
      selected,
      available: valid,
      part: link,
      mechanismIndex: index,
    };
  }

  /** `Cylinder AC` — the ram by the two mounts a reader can see. */
  private cylinderLabel(cylinders: Cylinder[], link: Link): string {
    const cylinder = cylinders.find((candidate) => candidate.rod.id === link.id)!;
    const mounts =
      (cylinder.mountA.name || cylinder.mountA.id) + (cylinder.mountB.name || cylinder.mountB.id);
    return `Cylinder ${mounts}`;
  }

  /**
   * What to call a body anywhere a reader will read it: whatever the panels
   * call it.
   *
   * A cylinder's two members used to answer to the whole part's name here, on
   * the reading that a cylinder is one part in this drawer and a reaction
   * headed `Rod GC` would name a body the parts list never offered. Both halves
   * of that stopped being true. The barrel and the rod are selected apart and
   * titled apart on the analysis panels (decision S10), so `Rod PC` is a name
   * the reader has been shown; and naming them both after the part is what made
   * a slide's two reactions -- one on the barrel, one on the rod -- into two
   * identical rows a reader could not tell apart.
   */
  labelFor(link: Link): string {
    return this.mechanism.bodyLabel(link);
  }

  /**
   * The links a body is made of, for asking the force solver about it.
   *
   * One for an ordinary bar. A cylinder is one part to the reader and two links
   * to the solver, and its two mounts sit on different ones — the barrel
   * carries the far mount and the rod the other — so asking about the rod
   * alone listed the force at one end of a ram and nothing at the end it is
   * pushing. The same rule the analysis panel uses, for the same reason.
   *
   * Two links where there were three: the sliding body was a zero-length block
   * link of its own until Stage 1 of `docs/joint-type-and-cylinder-plan.md`.
   */
  memberIdsOf(linkId: string): string[] {
    const body = this.mechanism.links.find((link) => link.id === linkId);
    const sealed = body && this.mechanism.cylinderOfBar(body);
    return sealed ? [sealed.barrel.id, sealed.rod.id] : [linkId];
  }

  /**
   * The joint driving a cylinder, offered against the part as well as itself.
   *
   * It used to have no marker, no hitbox and no row in any panel, so the effort
   * that drive supplies could only be asked for against the body. The seal has
   * a row of its own now (decision S11), and this stays because a reader who
   * chose the cylinder is asking about the cylinder.
   */
  drivenJointOf(linkId: string): RealJoint | undefined {
    const body = this.mechanism.links.find((link) => link.id === linkId);
    const sealed = body && this.mechanism.cylinderOfBar(body);
    if (!sealed) return undefined;
    return cylinderJoints(sealed).find(
      (joint): joint is RealJoint => joint instanceof RealJoint && joint.input
    );
  }

  /** The slot this pin rides in, where that slot is what drives the mechanism. */
  drivingSlotOf(joint: RealJoint): RealJoint | undefined {
    const slider = this.mechanism.sliderFor(joint);
    return slider?.input ? slider : undefined;
  }

  /** The joint a cylinder keeps to itself, by id: the buried barrel end. */
  hiddenJointIds(): Set<string> {
    return new Set(this.mechanism.sealedStructures().map((cylinder) => cylinder.inner.id));
  }

  /** What a machine is, in the one line the section heading has room for. */
  private noteFor(index: number, count: number): string {
    // The count alone. It used to carry the drive's speed and direction as
    // well, which is the transport's business and wrapped the line.
    const facts = this.mechanism.readinessOfEachMechanism()[index]?.facts ?? [];
    const running = !!facts.find((fact) => fact.label === 'Input speed')?.value;
    const objects = `${count} ${count === 1 ? 'object' : 'objects'}`;
    return running ? objects : `${objects} · not running`;
  }

  /**
   * Whether force analysis is set up *and* solves for this machine.
   *
   * Both halves matter. A linkage with nothing loading it solves to a page of
   * zeroes, which is not an answer anyone asked for — so the drawing-wide
   * requirements decide whether forces are on offer at all, and this machine's
   * own frames decide whether it is one of the machines that has them.
   */
  forcesSolve(index: number): boolean {
    const solved = this.mechanism.mechanisms[index];
    if (!solved?.isMechanismValid() || !this.mechanism.forceAnalysisReadyNow()) return false;
    const mode = this.settings.forceAnalysisMode.value;
    return solved.getForceAnalysis(mode).successfulFrames > 0;
  }

  forceUnit(): string {
    return this.nup.unitLabel(this.settings.forceUnit.value);
  }

  torqueUnit(): string {
    return this.nup.torqueLabel(this.settings.forceUnit.value, this.settings.lengthUnit.value);
  }

  /** The same words the panels put on an axis, so the file agrees with them. */
  unitStr(unit: LengthUnit | AngleUnit): string {
    switch (unit) {
      case AngleUnit.RADIAN:
        return 'rad';
      case AngleUnit.DEGREE:
        return 'deg';
      case LengthUnit.INCH:
        return 'in';
      case LengthUnit.METER:
        return 'm';
      default:
        return 'cm';
    }
  }

  /** Parts of one mechanism, in the order the drawer lists them. */
  partsOf(groups: ExportPartGroup[], keys: Set<string>): ExportPart[] {
    return groups.flatMap((group) => group.parts.filter((part) => keys.has(part.key)));
  }
}
