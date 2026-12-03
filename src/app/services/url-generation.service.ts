import { readsOtherMetricMass } from '../model/mass-units';
import { Injectable, inject } from '@angular/core';
import { MechanismService } from './mechanism.service';
import { heldValues, Link, RealLink } from '../model/link';
import { LengthUnit, AngleUnit, ForceUnit, GlobalUnit } from '../model/utils';
import {
  EnumSetting,
  BoolSetting,
  IntSetting,
  DecimalSetting,
} from './transcoding/stored-settings';
import { StringTranscoder } from './transcoding/string-transcoder';
import { writeViewTraces } from './transcoding/view-traces';
import { LinkTraceService } from './link-trace.service';
import { Force } from '../model/force';
import { anchorToWrite } from '../model/force-anchor-name';
import { Joint, RealJoint, RevJoint, PrisJoint } from '../model/joint';
import {
  JointData,
  JOINT_TYPE,
  LinkData,
  LINK_TYPE,
  ForceData,
  ActiveObjData,
  ACTIVE_TYPE,
} from './transcoding/transcoder-data';
import { SettingsService } from './settings.service';
import { MODEL_SCALE } from '../model/render-scale';
import { fineScaleToken } from './transcoding/fine-scale';
import { DEFAULT_FORCE_COLOR } from '../model/joint-colors';
import { SynthesisBuilderService } from './synthesis/synthesis-builder.service';
import { encodeSynthesisDesign } from './synthesis/synthesis-url';

/*
 * This service is responsible for generating the URL from the current mechanism.
 * It is not responsible for decoding the URL.
 *
 * The internal world is MODEL_SCALE times the user's units (render-scale.ts),
 * so every length divides by MODEL_SCALE on its way into the URL. Together
 * with the matching multiply in MechanismBuilder, URLs carry exactly the same
 * numbers they did before the internal scale existed.
 */

@Injectable({
  providedIn: 'root',
})
export class UrlGenerationService {
  private mechanism = inject(MechanismService);
  private settings = inject(SettingsService);
  private synthesis = inject(SynthesisBuilderService);
  /** Which links have their center-of-mass path drawn; absent where the codec is tested alone. */
  private linkTraces = inject(LinkTraceService, { optional: true });

  _addJointToEncoder(encoder: StringTranscoder, joint: Joint) {
    if (joint instanceof RevJoint) {
      encoder.addJoint(
        new JointData(
          JOINT_TYPE.REVOLUTE,
          joint.id,
          joint.name,
          joint.x / MODEL_SCALE,
          joint.y / MODEL_SCALE,
          joint.ground,
          joint.input,
          joint.isWelded,
          0,
          joint.showCurve,
          '',
          '',
          '',
          false,
          joint.driveSpeed,
          0,
          joint.machineName
        )
      );
    } else if (joint instanceof PrisJoint) {
      encoder.addJoint(
        new JointData(
          JOINT_TYPE.PRISMATIC,
          joint.id,
          joint.name,
          joint.x / MODEL_SCALE,
          joint.y / MODEL_SCALE,
          joint.ground,
          joint.input,
          // The weld bit of a prismatic record says the rider is rigid with the
          // block -- a Slide. It used to be the coincident pin's, and it could
          // never mean anything on the slider itself, whose only link was that
          // block and whose weld would have had nothing to fuse.
          !joint.rotates,
          joint.angle_rad,
          joint.showCurve,
          joint.carrier?.id ?? '',
          joint.slotJointA?.id ?? '',
          joint.slotJointB?.id ?? '',
          joint.isSealed,
          joint.driveSpeed,
          joint.mass,
          joint.machineName
        )
      );
    }
  }

  _addLinkToEncoder(encoder: StringTranscoder, link: Link, isRoot: boolean) {
    if (link instanceof RealLink) {
      encoder.addLink(
        new LinkData(
          isRoot,
          LINK_TYPE.REAL,
          link.id,
          link.name,
          link.mass,
          link.massMoI,
          link.CoM.x / MODEL_SCALE,
          link.CoM.y / MODEL_SCALE,
          link.fill,
          link.joints.map((joint) => joint.id),
          link.subset.map((subset) => subset.id),
          link.moiIsCustom,
          link.comIsCustom,
          link.isCircle
        )
      );
    } else {
      // A body that is not a bar, which since Stage 1 of
      // `docs/joint-type-and-cylinder-plan.md` nothing in the app creates: a
      // slider's block was the only one, and a slider is one joint now. The
      // branch stays because the record type does — every URL ever shared
      // carries these, and the specs that prove those URLs still open build
      // them through here.
      encoder.addLink(
        new LinkData(
          isRoot,
          LINK_TYPE.PISTON,
          link.id,
          link.name,
          link.mass,
          0,
          0,
          0,
          '',
          link.joints.map((joint) => joint.id),
          []
        )
      );
    }
  }

  _addForceToEncoder(encoder: StringTranscoder, force: Force) {
    encoder.addForce(
      new ForceData(
        force.id,
        anchorToWrite(force, this.mechanism.links),
        force.name,
        force.startCoord.x / MODEL_SCALE,
        force.startCoord.y / MODEL_SCALE,
        force.endCoord.x / MODEL_SCALE,
        force.endCoord.y / MODEL_SCALE,
        force.local,
        force.arrowOutward,
        force.mag
      )
    );
  }

  generateUrlQuery(): string {
    // The format stores the start pose, so encoding is a round trip through
    // t = 0 -- and every machine has to come back to its own place afterwards,
    // not to the master's, which is the mechanism service's job because the
    // clocks are its. A collaborator that has no clocks to protect -- the
    // stubs the codec is tested against -- encodes where it stands.
    const park =
      this.mechanism.encodeFromStartPose?.bind(this.mechanism) ??
      ((run: (step: number) => string) => run(this.mechanism.mechanismTimeStep ?? 0));
    return park((cachedAnimationFrame) => {
      let encoder = new StringTranscoder();

      // add each joint
      this.mechanism.joints.forEach((joint) => {
        this._addJointToEncoder(encoder, joint);
      });

      // add each (non-subset) link
      this.mechanism.links.forEach((link) => {
        this._addLinkToEncoder(encoder, link, true);
      });

      // for each link, add subset links
      this.mechanism.links.forEach((link) => {
        if (link instanceof RealLink) {
          link.subset.forEach((subsetLink) => {
            this._addLinkToEncoder(encoder, subsetLink, false);
          });
        }
      });

      this.mechanism.forces.forEach((force) => {
        this._addForceToEncoder(encoder, force);
      });

      // Lock marks, as type-tagged references. Only joints and forces carry
      // marks — locking a link is a shortcut that marks its joints — but the
      // decoder still honors 'L' references from earlier spellings.
      encoder.setLockedIds([
        ...this.mechanism.joints
          .filter((joint): joint is RealJoint => joint instanceof RealJoint && joint.locked)
          .map((joint) => 'J' + joint.id),
        ...this.mechanism.forces.filter((force) => force.locked).map((force) => 'F' + force.id),
      ]);

      // Which bars hold a length or an angle. Only the bars that hold one, so a
      // drawing with no holds says nothing about them -- and the leaves of a
      // compound as well as the bodies standing on their own, because a bar
      // welded into something is still a bar and can still hold its length.
      // Only the top level was written, so a hold set inside a compound was
      // lost on the next save with nothing said.
      encoder.setHolds(
        [
          ...this.mechanism.links,
          ...this.mechanism.links.flatMap((link) => (link instanceof RealLink ? link.subset : [])),
        ]
          .filter(
            (link): link is RealLink =>
              link instanceof RealLink && link.hold !== undefined && link.joints.length === 2
          )
          // A bar holding both writes both entries (#309), so a URL written
          // before both were allowed decodes exactly as it always did.
          .flatMap((link) =>
            heldValues(link.hold).map((which) => 'H' + (which === 'length' ? 'l' : 'a') + link.id)
          )
      );

      // What the reader asked to see drawn on each part beyond its own path,
      // which is the joint's flag. Optional all the way down, because the codec
      // is also tested against stub drawings that have no switches.
      encoder.setViewTraces(
        writeViewTraces(
          this.mechanism.vectorTraceKeys ?? [],
          this.linkTraces?.ids() ?? [],
          (id) => {
            const part = this.mechanism.partById?.(id);
            return part instanceof Joint ? 'J' : part instanceof Link ? 'L' : undefined;
          }
        )
      );

      // Where a hand-placed center of mass is held. Only the links that answer
      // something other than "against the link itself", which is the answer
      // every link gave before this was a choice.
      encoder.setComAnchors(
        this.mechanism.links
          .filter(
            (link): link is RealLink =>
              link instanceof RealLink && link.comIsCustom && link.comAnchor !== 'centroid'
          )
          .map((link) =>
            link.comAnchor === 'grid'
              ? 'CG' + link.id
              : 'CJ' + link.id + '~' + (link.comAnchor as { joint: string }).joint
          )
      );

      // Which parts wear a color of their own. Only those, and only where the
      // color is not the one they would be drawn in anyway: a drawing where
      // nobody chose is byte-identical to one written before this was possible.
      encoder.setPartColors([
        ...this.mechanism.joints
          .filter((joint) => !!joint.colorFamily)
          .map((joint) => 'KJ' + joint.id + '~' + joint.colorFamily),
        ...this.mechanism.forces
          .filter((force) => !!force.color && force.color !== DEFAULT_FORCE_COLOR)
          .map((force) => 'KF' + force.id + '~' + force.color.replace('#', '')),
        // A rod asked to wear its own color rather than the barrel's (S15).
        // The color itself is the link's own `color` field, which every URL has
        // always carried, so the entry is the request and nothing more -- and
        // no rod in circulation has made it, which is what keeps every existing
        // URL byte-identical. Leaves as well as top-level bodies, the same walk
        // the holds make: a rod welded at its far end is a subset leaf and is
        // still the rod the skin paints.
        ...[
          ...this.mechanism.links,
          ...this.mechanism.links.flatMap((link) => (link instanceof RealLink ? link.subset : [])),
        ]
          .filter((link): link is RealLink => link instanceof RealLink && link.ownColor)
          .map((link) => 'KR' + link.id),
      ]);

      // The synthesis design, if one is being worked on. It is not part of the
      // mechanism -- nothing here is on the grid yet -- but undo and redo are a
      // stack of these strings, so a design left out of them could not be
      // undone, and a link shared mid-design would open on an empty panel.
      encoder.setSynthesisMarks(encodeSynthesisDesign(this.synthesis));

      // Encode global settings
      encoder.addEnumSetting(
        EnumSetting.LENGTH_UNIT,
        LengthUnit,
        this.settings.lengthUnit.getValue()
      );
      encoder.addEnumSetting(EnumSetting.ANGLE_UNIT, AngleUnit, this.settings.angleUnit.getValue());
      const normalizedGlobal =
        this.settings.lengthUnit.getValue() === LengthUnit.INCH
          ? GlobalUnit.ENGLISH
          : this.settings.lengthUnit.getValue() === LengthUnit.METER
            ? GlobalUnit.SI
            : GlobalUnit.METRIC;
      // The reader's own pick, not one derived from the length system: metric
      // and SI can show newtons or kilograms-force, and which was chosen has to
      // ride the URL like every other setting. English has only lbf, so it is
      // written whatever the panel last held.
      const forceUnit = this.settings.forceUnit.getValue();
      encoder.addEnumSetting(
        EnumSetting.FORCE_UNIT,
        ForceUnit,
        normalizedGlobal === GlobalUnit.ENGLISH ? ForceUnit.LBF : forceUnit
      );
      encoder.addEnumSetting(EnumSetting.GLOBAL_UNIT, GlobalUnit, normalizedGlobal);
      encoder.addBoolSetting(BoolSetting.IS_INPUT_CW, this.settings.isInputCW.getValue());
      // Inverted on purpose: false is what every pre-flag URL unpacks, and
      // false has to keep meaning gravity on (see stored-settings.ts).
      encoder.addBoolSetting(BoolSetting.GRAVITY_OFF, !this.settings.isGravity.getValue());
      // The reader's mass, as "the other metric one" rather than as a unit, so
      // a drawing read in the stored mass writes the bit every older URL holds.
      encoder.addBoolSetting(
        BoolSetting.OTHER_METRIC_MASS,
        readsOtherMetricMass(this.settings.lengthUnit.getValue(), this.settings.massUnit.getValue())
      );
      encoder.addIntSetting(IntSetting.INPUT_SPEED, this.settings.inputSpeed.getValue());
      encoder.addDecimalSetting(
        DecimalSetting.LINEAR_INPUT_SPEED,
        this.settings.linearInputSpeed.getValue()
      );
      encoder.addBoolSetting(
        BoolSetting.IS_SHOW_MAJOR_GRID,
        this.settings.isShowMajorGrid.getValue()
      );
      encoder.addBoolSetting(
        BoolSetting.IS_SHOW_MINOR_GRID,
        this.settings.isShowMinorGrid.getValue()
      );
      encoder.addBoolSetting(BoolSetting.IS_SHOW_ID, this.settings.isShowID.getValue());
      // Frozen at the old default: the CoM toggle is a machine-local display
      // preference now and the decoder no longer reads this bit. Writing the
      // live value would churn every generated URL for a bit nobody consumes.
      encoder.addBoolSetting(BoolSetting.IS_SHOW_COM, false);
      const scale = this.settings.objectScale / MODEL_SCALE;
      const cylinderScale = SettingsService.preservedCylinderScale / MODEL_SCALE;
      encoder.addDecimalSetting(DecimalSetting.SCALE, scale);
      encoder.addDecimalSetting(DecimalSetting.CYLINDER_SCALE, cylinderScale);
      encoder.addDecimalSetting(DecimalSetting.FINE_SCALE, fineScaleToken(scale));
      encoder.addDecimalSetting(DecimalSetting.FINE_CYLINDER_SCALE, fineScaleToken(cylinderScale));

      encoder.addIntSetting(IntSetting.TIMESTEP, cachedAnimationFrame);

      // Keep this legacy bit enabled so existing URL field positions remain compatible.
      encoder.addBoolSetting(BoolSetting.IS_FORCES, true);

      // Deliberately empty. What is selected is not part of the mechanism: a
      // shared link should open on the reader's own nothing-selected, not on
      // whatever the sender last clicked, and undo -- which replays these URLs --
      // should move the mechanism rather than the highlight.
      //
      // The field itself stays, always empty, because its position in the format
      // is load-bearing for every URL already shared.
      encoder.setActiveObj(new ActiveObjData(ACTIVE_TYPE.NOTHING, '_'));

      let urlRaw = encoder.encodeURL();

      return urlRaw;
    });
  }

  getURLPrefix(): string {
    const protocol = window.location.protocol;
    const hostname = window.location.hostname;
    const pathname = window.location.pathname;
    const port = window.location.port;
    return `${protocol}//${hostname}${port ? `:${port}` : ''}${pathname}`;
  }

  generateFullUrl(): string {
    let urlQuery = this.generateUrlQuery();

    const url = this.getURLPrefix();
    const dataURLString = `${url}?${urlQuery}`;
    const dataURL = encodeURI(dataURLString);
    return dataURL;
  }

  /**
   * Put the share link on the clipboard.
   *
   * Through a scratch textarea and `execCommand` rather than the clipboard
   * API, which needs a secure context and a permission the app has never asked
   * for. Here rather than in a panel because two of them share it now.
   */
  copyFullUrl(): void {
    const url = this.generateFullUrl();
    const scratch = document.createElement('textarea');
    document.body.appendChild(scratch);
    scratch.value = url;
    scratch.textContent = url;
    scratch.select();
    document.execCommand('copy');
    document.body.removeChild(scratch);
  }
}
