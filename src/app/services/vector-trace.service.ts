import { Injectable, Injector, inject } from '@angular/core';
import { Force } from '../model/force';
import { Joint, RealJoint } from '../model/joint';
import { Link, RealLink } from '../model/link';
import { differencedVector } from '../model/mechanism/finite-difference-kinematics';
import { ForceAnalysisMode, ForceAnalysisSeries } from '../model/mechanism/force-solver';
import { Mechanism } from '../model/mechanism/mechanism';
import { issueText } from '../model/mechanism/setup-issue';
import { MODEL_SCALE } from '../model/render-scale';
import { selectableLinks } from '../model/selection';
import {
  buildVectorTrace,
  DrawnVectorTrace,
  LiveVectorArrow,
  liveArrowPath,
  planar,
  sweptSpanOf,
  VECTOR_INK,
  VectorQuantity,
  VectorTraceRefusal,
  VectorTraceShape,
} from '../model/vector-trace';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { AnalysisSampleService } from './analysis-sample.service';
import { GridUtilsService } from './grid-utils.service';
import { MechanismService } from './mechanism.service';
import { SettingsService } from './settings.service';

/**
 * What the vector traces draw: the arrows spaced along each switched-on part's
 * cycle, the heavy one at the pose on screen, and why a part will not take a
 * vector at all.
 *
 * Which parts carry which vector is the drawing's own state and stays with it
 * (`MechanismService.vectorTraceKeys`), because the URL and undo carry it.
 * Everything here is worked out from that state and the solved cycle, and is
 * cached against the revisions that move it.
 */
@Injectable({ providedIn: 'root' })
export class VectorTraceService {
  private mechanism = inject(MechanismService);
  private settings = inject(SettingsService);
  private gridUtils = inject(GridUtilsService);
  private injector = inject(Injector);

  // Looked up when first asked: both reach back to the mechanism service.
  private get tabs(): SelectedTabService {
    return this.injector.get(SelectedTabService);
  }
  private get samples(): AnalysisSampleService {
    return this.injector.get(AnalysisSampleService);
  }

  /** True where anything at all is switched on, for the canvas's own guard. */
  get anyShown(): boolean {
    return this.mechanism.vectorTraceKeys.size > 0 && this.vectorTracePaths().length > 0;
  }

  /**
   * Why this part will not take this vector, in the model's own words.
   *
   * Only the reasons this module owns. Whether the part's machine can be
   * analyzed at all is the readiness list's answer and the menu asks that
   * separately, because it is the same answer for every row on the card.
   */
  vectorTraceRefusal(part: Joint | Link, quantity: VectorQuantity): VectorTraceRefusal | undefined {
    if (quantity !== 'force') return this.answerVectorTraceRefusal(part, quantity);
    // Whether a reaction can be drawn needs the whole cycle's force analysis,
    // and Show on Drawing asks it on every change-detection pass: during a drag
    // that was a full force analysis per pointer move, for a switch whose
    // answer the reader is not stopping to read. Held through the gesture, as
    // the mode chips are (`gestureIsSettling`), and asked again at the commit.
    // Held as well while a large drawing's force answer is still being worked
    // out after an edit (`forceSetupIssues`), and for the same reason.
    // Against the force mode too: a pin with no static load may carry one in
    // motion, and the mode changes no revision.
    const mode = this.settings.forceAnalysisMode.value;
    const revision = this.mechanism.solveRevision;
    const held = this.forceVectorRefusals?.mode === mode ? this.forceVectorRefusals : undefined;
    const holding = this.mechanism.forceAnswerIsHeld();
    const current = held?.revision === revision && !held.provisional;
    if (held && (current || holding) && held.byPart.has(part.id)) return held.byPart.get(part.id);
    const answer = this.answerVectorTraceRefusal(part, quantity);
    // An answer worked out while the force answer is held read the list from
    // before the edit, so it is provisional: the first read after the hold
    // starts again rather than keep it under the new revision.
    if (!held || (!holding && !current)) {
      this.forceVectorRefusals = { revision, mode, provisional: false, byPart: new Map() };
    }
    if (holding) this.forceVectorRefusals!.provisional = true;
    this.forceVectorRefusals!.byPart.set(part.id, answer);
    return answer;
  }

  /** Each part's force-vector refusal, against the solve and mode it was asked of. */
  private forceVectorRefusals?: {
    revision: number;
    mode: ForceAnalysisMode;
    /** Holds answers worked out from a held force answer, to be asked again. */
    provisional: boolean;
    byPart: Map<string, VectorTraceRefusal | undefined>;
  };

  private answerVectorTraceRefusal(
    part: Joint | Link,
    quantity: VectorQuantity
  ): VectorTraceRefusal | undefined {
    const solved = this.mechanism.mechanismSolving(part);
    if (!solved?.isMechanismValid()) return undefined;
    if (quantity === 'force') {
      // Not before Force Analysis could be entered: a reaction drawn from an
      // analysis the setup drawer still refuses is a number nobody has been
      // allowed to read yet, and the same rule grays the mode's own tab.
      const unmet = this.mechanism.forceSetupIssues().find((one) => one.severity === 'blocker');
      if (unmet) {
        return { short: 'force analysis not ready', long: issueText(unmet) };
      }
      const series = solved.getForceAnalysis(this.settings.forceAnalysisMode.value);
      if (series.successfulFrames === 0) {
        return {
          short: 'no force solution',
          long: series.diagnostic ?? "Force analysis can't model this kind of mechanism yet.",
        };
      }
      if (!this.jointHasReactionVector(part)) {
        return this.mechanism.isFramePart(part)
          ? { short: 'on the frame', long: this.mechanism.noReactionSentence(part, 'this joint') }
          : {
              short: 'one part meets it',
              long: 'Only one part meets this joint, so there is no second body for it to react against and no force to draw.',
            };
      }
      // A pin that carries nothing all cycle -- the load sits on the crank
      // and the follower rides along unloaded -- has a reaction of zero at
      // every sample, and a switch that lights for an arrow of no length is a
      // switch that lies. Zero against the largest reaction anywhere in the
      // cycle, so round-off does not count as a load.
      if (this.reactionIsZeroAllCycle(series, part.id)) {
        return {
          short: 'carries no load',
          long: 'The reaction at this joint is zero throughout the cycle, so there is no vector to draw.',
        };
      }
      return undefined;
    }
    // A pin bolted to the frame stands still all cycle, so its arrow would be
    // a point. Answered from the geometry rather than by solving the cycle:
    // opening a menu should not cost an analysis.
    if (part instanceof RealJoint && this.groundedInPlace(part)) {
      return {
        short: 'fixed joint',
        long: `This joint is grounded, so its ${quantity} is always zero.`,
      };
    }
    return undefined;
  }

  /** Whether the reaction at a joint is nothing, at every solved sample, next to the cycle's largest. */
  private reactionIsZeroAllCycle(series: ForceAnalysisSeries, jointId: string): boolean {
    let largest = 0;
    let atJoint = 0;
    for (const frame of series.frames) {
      if (frame.status !== 'ok') continue;
      for (const [id, [x, y]] of frame.jointReactions) {
        const size = Math.hypot(x, y);
        largest = Math.max(largest, size);
        if (id === jointId) atJoint = Math.max(atJoint, size);
      }
    }
    return largest > 0 && atJoint <= largest * 1e-9;
  }

  /** Fixed to the frame, and not a slider whose *guide* is what is fixed. */
  private groundedInPlace(joint: RealJoint): boolean {
    return joint.ground && !this.gridUtils.isAttachedToSlider(joint);
  }

  /**
   * Whether a reaction vector is solved *at* this joint.
   *
   * Not `jointHasForceToGraph`, which also answers yes for the driven joint:
   * what that one has is the effort driving it, and an input torque is not a
   * vector anything can draw at a point.
   */
  jointHasReactionVector(part: Joint | Link): boolean {
    if (!(part instanceof RealJoint)) return false;
    const solved = this.mechanism.mechanismSolving(part);
    if (!solved?.isMechanismValid()) return false;
    const series = solved.getForceAnalysis(this.settings.forceAnalysisMode.value);
    return (series.reactionIndex.linksByJoint.get(part.id) ?? []).length > 0;
  }

  /**
   * The arrows spaced along each switched-on part's cycle.
   *
   * Cached on `solveRevision`, like the readiness list beside it: every input
   * is written by an edit, and a cycle of arrows costs one solve per sample.
   * The mode and the force-analysis kind are in the key because they change
   * which traces are drawn and what a force one reads. Rebuilt during a drag
   * too: the arrows sit on the part's path, and a path that follows the hand
   * while its arrows wait for the release leaves them stranded off it. The
   * rates they read are the ones an open graph solves for the same pose, so
   * with a graph open they cost nothing more.
   */
  vectorTracePaths(): DrawnVectorTrace[] {
    const tab = this.tabs.getCurrentTab();
    const mode = this.settings.forceAnalysisMode.value;
    const held = this.vectorTraceCache;
    if (
      !held ||
      held.revision !== this.mechanism.solveRevision ||
      held.switches !== this.mechanism.vectorTraceVersion ||
      held.tab !== tab ||
      held.mode !== mode ||
      held.warmed !== this.samples.idleSolves
    ) {
      this.vectorTraceCache = {
        revision: this.mechanism.solveRevision,
        switches: this.mechanism.vectorTraceVersion,
        tab,
        mode,
        warmed: this.samples.idleSolves,
        ...this.buildVectorTraces(tab, mode),
      };
    }
    return this.vectorTraceCache!.list;
  }

  private vectorTraceCache?: {
    revision: number;
    switches: number;
    tab: TabID;
    mode: ForceAnalysisMode;
    /** `AnalysisSampleService.idleSolves`: a warm landing redraws what waited for it. */
    warmed: number;
    /** Traces drawn from a coarse preview, which wait for the warmed rates on release. */
    coarse: Set<string>;
    list: DrawnVectorTrace[];
    scales: Map<string, VectorTraceShape['sizing']>;
  };

  private buildVectorTraces(
    tab: TabID,
    mode: ForceAnalysisMode
  ): {
    list: DrawnVectorTrace[];
    scales: Map<string, VectorTraceShape['sizing']>;
    coarse: Set<string>;
  } {
    const list: DrawnVectorTrace[] = [];
    const scales = new Map<string, VectorTraceShape['sizing']>();
    const coarse = new Set<string>();
    for (const key of [...this.mechanism.vectorTraceKeys]) {
      const quantity = key.slice(0, key.indexOf(':')) as VectorQuantity;
      const part = this.mechanism.partById(key.slice(key.indexOf(':') + 1));
      // The part is gone -- deleted, or cleared with the drawing. A switch on
      // nothing is not state worth keeping.
      if (!part || part instanceof Force) {
        this.mechanism.vectorTraceKeys.delete(key);
        continue;
      }
      // A trace describes the solved drawing, whichever working mode is open.
      // Its numerical readiness is checked by vectorShapeOf below.
      const shownIn: TabID[] = [TabID.EDIT, TabID.ANALYZE, TabID.FORCE];
      if (!shownIn.includes(tab)) continue;
      // A reaction at every sample is a force solve at every sample, which a
      // preview does not have time for: the last full answer stands until
      // the hand comes up.
      const held = this.vectorTraceCache;
      const machine = this.mechanism.mechanismContaining(part);
      // So does a coarse preview's rate trace on release, while the
      // full-resolution rates are worked out between frames: read now, every
      // sample would be solved in the frame the hand came up.
      const waiting =
        quantity === 'force'
          ? !!machine && machine.stride > 1
          : !!machine &&
            machine.stride === 1 &&
            !!held?.coarse.has(key) &&
            this.mechanism.kinematicsPending(machine);
      if (waiting && held) {
        const drawn = held.list.find((one) => one.key === key);
        const sizing = held.scales.get(key);
        if (drawn && sizing) {
          list.push(drawn);
          scales.set(key, sizing);
          if (held.coarse.has(key)) coarse.add(key);
        }
        continue;
      }
      if (machine && machine.stride > 1) coarse.add(key);
      const shape = this.vectorShapeOf(part, quantity, mode);
      if (!shape) continue;
      list.push({ key, quantity, ink: VECTOR_INK[quantity], d: shape.d });
      scales.set(key, shape.sizing);
    }
    return { list, scales, coarse };
  }

  private vectorShapeOf(
    part: Joint | Link,
    quantity: VectorQuantity,
    mode: ForceAnalysisMode
  ): VectorTraceShape | undefined {
    const solved = this.mechanism.mechanismContaining(part);
    if (!solved?.isMechanismValid()) return undefined;
    const positionAt = this.positionSamplerFor(solved, part);
    const vectorAt =
      solved.stride > 1 && quantity !== 'force'
        ? this.previewVectorSampler(solved, positionAt, quantity)
        : this.vectorSamplerFor(solved, part, quantity, mode);
    if (!vectorAt) return undefined;
    return buildVectorTrace(
      solved.joints.length,
      positionAt,
      vectorAt,
      sweptSpanOf(solved.joints, MODEL_SCALE)
    );
  }

  /**
   * A gesture's coarse preview reads its arrows off the positions rather than
   * the rate solver: on a large drawing the analytic rates of every sample, on
   * every pointer move, were a frame's work on their own. In the units
   * `vectorSamplerFor` answers in, so the live arrow's sizing still agrees.
   * The full-resolution solve on release brings back the analytic arrows.
   *
   * Every sample's position and value is kept once worked out: an
   * acceleration reads nine positions, the trace asks for each sample twice,
   * and finding a joint in a sample is a search of the whole drawing.
   */
  private previewVectorSampler(
    solved: Mechanism,
    positionAt: (index: number) => { x: number; y: number } | undefined,
    quantity: 'velocity' | 'acceleration'
  ): (index: number) => { x: number; y: number } | undefined {
    const positions = new Map<number, { x: number; y: number } | undefined>();
    const position = (index: number) => {
      if (!positions.has(index)) positions.set(index, positionAt(index));
      return positions.get(index);
    };
    const values = new Map<number, { x: number; y: number } | undefined>();
    return (index) => {
      if (!values.has(index)) {
        const value = differencedVector(solved, index, position, quantity);
        values.set(index, value && { x: value.x / MODEL_SCALE, y: value.y / MODEL_SCALE });
      }
      return values.get(index);
    };
  }

  /** Where the arrow's tail sits at one sample: the joint, or the link's CoM. */
  private positionSamplerFor(solved: Mechanism, part: Joint | Link) {
    if (part instanceof Joint) {
      return (index: number) => solved.joints[index]?.find((one) => one.id === part.id);
    }
    return (index: number) => {
      const link = selectableLinks(solved.links[index] ?? []).find((one) => one.id === part.id);
      return link instanceof RealLink ? link.CoM : undefined;
    };
  }

  /**
   * What the quantity reads at one sample, through the same service the graphs
   * plot from — so an arrow and a curve of the same thing cannot disagree.
   */
  private vectorSamplerFor(
    solved: Mechanism,
    part: Joint | Link,
    quantity: VectorQuantity,
    mode: ForceAnalysisMode
  ): ((index: number) => { x: number; y: number } | undefined) | undefined {
    if (quantity === 'force') {
      // A reaction is carried at a joint. A link has no single one.
      if (!(part instanceof Joint)) return undefined;
      return (index) =>
        planar(this.samples.sampleAt(solved, index, 'force', mode, 'Joint Forces', part.id));
    }
    const property =
      part instanceof Joint
        ? quantity === 'velocity'
          ? 'Linear Joint Vel'
          : 'Linear Joint Acc'
        : quantity === 'velocity'
          ? "Linear Link's CoM Vel"
          : "Linear Link's CoM Acc";
    return (index) =>
      planar(this.samples.sampleAt(solved, index, 'kinematic', '', property, part.id));
  }

  /**
   * One arrow per switched-on part, at the pose on screen.
   *
   * Cached against the pose rather than the solve, because this is the one
   * thing here that does move every animation frame — and against the path
   * list's identity too, so a change of mode rebuilds it even though no pose
   * moved.
   */
  liveVectorArrows(): LiveVectorArrow[] {
    const paths = this.vectorTracePaths();
    const held = this.liveVectorCache;
    if (!held || held.revision !== this.mechanism.poseRevision || held.from !== paths) {
      this.liveVectorCache = {
        revision: this.mechanism.poseRevision,
        from: paths,
        list: this.buildLiveVectors(paths),
      };
    }
    return this.liveVectorCache!.list;
  }

  private liveVectorCache?: {
    revision: number;
    from: DrawnVectorTrace[];
    list: LiveVectorArrow[];
  };

  /** Each force trace's live reaction at full resolution, for a preview to stand on. */
  private lastLiveForce = new Map<string, { x: number; y: number }>();

  private buildLiveVectors(paths: DrawnVectorTrace[]): LiveVectorArrow[] {
    const mode = this.settings.forceAnalysisMode.value;
    const scales = this.vectorTraceCache?.scales ?? new Map<string, VectorTraceShape['sizing']>();
    return paths.flatMap((trace) => {
      const part = this.mechanism.partById(trace.key.slice(trace.key.indexOf(':') + 1));
      if (!part || part instanceof Force) return [];
      const index = this.mechanism.indexOfMechanismContaining(part);
      const solved = this.mechanism.mechanisms[index];
      const sizing = scales.get(trace.key);
      if (!solved || sizing === undefined) return [];
      // A reaction on a coarse preview would be a whole force analysis of a
      // machine built for this one pointer move; the last full answer stands,
      // with its tail on the part as it moves.
      const preview = trace.quantity === 'force' && solved.stride > 1;
      const value = preview
        ? this.lastLiveForce.get(trace.key)
        : this.vectorSamplerFor(
            solved,
            part,
            trace.quantity,
            mode
          )?.(this.mechanism.currentSampleOf(index));
      if (trace.quantity === 'force' && !preview) {
        if (value) this.lastLiveForce.set(trace.key, value);
        else this.lastLiveForce.delete(trace.key);
      }
      // The tail rides the drawn part, not the sample: between samples the
      // pose is blended, and an arrow left at the last solved position would
      // detach from the joint it belongs to.
      const tail = part instanceof Joint ? part : part instanceof RealLink ? part.CoM : undefined;
      if (!value || !tail) return [];
      // Eased against the trace's own yardstick, so a drag through a dead
      // point -- which the held, pre-drag path cannot know about -- grows the
      // arrow toward the cap and marks it, rather than across the drawing.
      const d = liveArrowPath(tail, value, sizing);
      return d ? [{ key: trace.key, ink: trace.ink, x: tail.x, y: tail.y, d }] : [];
    });
  }
}
