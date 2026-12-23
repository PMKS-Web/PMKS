import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { PartLinkComponent } from '../BLOCKS/part-link/part-link.component';
import { forceFrameAngle, forceFrameDirection } from '../../model/force-frame';
import { ForceGuideService } from '../../services/force-guide.service';
import { NumberDragDirective } from '../../directives/number-drag.directive';
import {
  DistanceNeighbor,
  DistanceRowEnds,
  distanceNeighbors,
  distanceRowEnds,
} from '../../model/joint-distances';
import { describeActuatorRefusal } from '../../model/actuator';
import {
  DriveKind,
  driveDirectionIcon,
  driveDirectionLabel,
  driveDirectionPair,
  driveKindOf,
  speedTurning,
  turnsClockwise,
} from '../../model/drive-direction';
import { Subscription, skip } from 'rxjs';
import {
  AfterContentInit,
  DoCheck,
  Component,
  OnDestroy,
  OnInit,
  ChangeDetectionStrategy,
  effect,
  inject,
} from '@angular/core';
import { ActiveObjService } from 'src/app/services/active-obj.service';
import { ViewportService } from '../../services/viewport.service';
import { Joint, PrisJoint, RealJoint, RevJoint } from 'src/app/model/joint';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import { Coord } from 'src/app/model/coord';
import {
  AngleUnit,
  AngularVelocityUnit,
  ForceUnit,
  getDistance,
  getNewOtherJointPos,
  LengthUnit,
} from 'src/app/model/utils';
import { NumberUnitParserService } from 'src/app/services/number-unit-parser.service';
import { SettingsService } from '../../services/settings.service';
import { MechanismService } from '../../services/mechanism.service';
import { EditPermissionService } from '../../services/edit-permission.service';
import { EditRefusal } from '../../model/edit-permission';
import { GridUtilsService } from '../../services/grid-utils.service';
import { SvgGridService } from '../../services/svg-grid.service';
import { Link, RealLink } from '../../model/link';
import { canvasHandle } from '../../services/canvas-handle';
import { refusePlaceInSlot } from '../../model/drop-target';
import { registerEditPanel } from '../../services/edit-panel-handle';
import { MODEL_SCALE } from '../../model/render-scale';
import { EditBannerComponent } from '../BLOCKS/banner/edit-banner.component';
import { StateInputComponent } from '../BLOCKS/state-input/state-input.component';
import { derivedCenterOfMass } from '../../model/link-body';
import { cylinderAtSeal, cylinderLengthsOf, cylinderSizeOf, Cylinder } from '../../model/cylinder';
import { bodyLabelParts } from '../../model/body-label';
import { NotificationService } from 'src/app/services/notification.service';
import { BackgroundImageService, MIN_WIDTH } from 'src/app/services/background-image.service';
import { NOT_A } from 'src/app/ui-text';
import { MatIcon } from '@angular/material/icon';
import { TutorialService } from '../../services/tutorial.service';
import {
  guidedCreation,
  guidedGrounding,
  guidedInput,
  guidedJointType,
  tutorialRefusal,
} from '../../model/tutorial-editor-guide';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { MechanismPanelComponent } from '../mechanism-panel/mechanism-panel.component';
import { PanelSectionComponent } from '../BLOCKS/panel-section/panel-section.component';
import { PanelFoldStateService } from '../../services/panel-fold-state.service';
import { TOOLTIPS_ARE_LABELS } from '../BLOCKS/tooltips-are-labels';
import { EditableTitleComponent } from '../BLOCKS/editable-title/editable-title.component';
import { NgTemplateOutlet } from '@angular/common';
import { CollapsibleSubsectionComponent } from '../BLOCKS/collapsible-subsection/collapsible-subsection.component';
import { DualInputComponent } from '../BLOCKS/dual-input/dual-input.component';
import { HoldFieldComponent } from '../BLOCKS/hold-field/hold-field.component';
import { FieldLockComponent } from '../BLOCKS/field-lock/field-lock.component';
import { ToggleComponent } from '../BLOCKS/toggle/toggle.component';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { InputComponent } from '../BLOCKS/input/input.component';
import { ColorPickerComponent } from '../BLOCKS/color-picker/color-picker.component';
import { RadioComponent } from '../BLOCKS/radio/radio.component';
import { MatTooltip } from '@angular/material/tooltip';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MultiEditPanelComponent } from '../multi-edit-panel/multi-edit-panel.component';
import { SegmentedComponent } from '../BLOCKS/segmented/segmented.component';
import { DrawingSwitchesComponent } from '../drawing-switches/drawing-switches.component';
import { PanelNoticeComponent } from '../BLOCKS/panel-notice/panel-notice.component';
import { JointTypeService } from '../../services/joint-type.service';
import { SplitJointService } from '../../services/split-joint.service';
import {
  JOINT_TYPES,
  JointTypeChoice,
  NOWHERE_TO_SLIDE,
  ORPHANED_JOINT,
  isOrphanedJoint,
} from '../../model/joint-type';
import { holdWords, releaseLabel } from '../../model/link-holds';

/**
 * Input Settings unit choices, in the order the picker shows them. The labels
 * match how the unit parser prints these units everywhere else in the app.
 */
const INPUT_SPEED_UNITS = [
  { unit: AngularVelocityUnit.RPM, label: 'RPM' },
  { unit: AngularVelocityUnit.DEG_PER_SEC, label: 'deg/s' },
  { unit: AngularVelocityUnit.RAD_PER_SEC, label: 'rad/s' },
];

@Component({
  selector: 'app-edit-panel',
  templateUrl: './edit-panel.component.html',
  styleUrls: ['./edit-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  // The CoM frame's help opens beside a select it cannot clear in a 250px
  // panel; a tooltip the pointer passes through cannot hold a press on it.
  providers: [TOOLTIPS_ARE_LABELS],
  imports: [
    DrawingSwitchesComponent,
    NumberDragDirective,
    EditBannerComponent,
    PanelNoticeComponent,
    MatTooltip,
    MatSlideToggle,
    MatIcon,
    StateInputComponent,
    MechanismPanelComponent,
    NgTemplateOutlet,
    PanelSectionComponent,
    EditableTitleComponent,
    CollapsibleSubsectionComponent,
    DualInputComponent,
    HoldFieldComponent,
    FieldLockComponent,
    FormsModule,
    ReactiveFormsModule,
    ToggleComponent,
    ButtonComponent,
    InputComponent,
    ColorPickerComponent,
    RadioComponent,
    MultiEditPanelComponent,
    SegmentedComponent,
    PartLinkComponent,
  ],
})
export class EditPanelComponent implements OnInit, AfterContentInit, DoCheck, OnDestroy {
  activeSrv = inject(ActiveObjService);
  viewport = inject(ViewportService);

  /**
   * How a pointer reader opens the context menu.
   *
   * Sentence-initial, because that is the only place the panel uses it; touch
   * readers have their own copy in the template.
   */
  get press(): string {
    return 'Right-click';
  }

  protected settingsService = inject(SettingsService);
  private fb = inject(FormBuilder);
  private nup = inject(NumberUnitParserService);
  mechanismService = inject(MechanismService);
  /** The one place that says whether an edit may happen, and in what words. */
  /** Read from the template too: the CoM frame selector is not a form control. */
  readonly permission = inject(EditPermissionService);

  protected readonly addTracerAtCOM = () => {
    if (!this.linkAttachDisabled('tracer')) this.mechanismService.addJointAtCOM();
  };

  protected readonly addForceAtCOM = () => {
    if (!this.linkAttachDisabled('force')) this.mechanismService.createForceAtCOM();
  };

  /** Why a button under a link's Attach band is grayed, if it is. */
  protected linkAttachRefusal(kind: 'link' | 'cylinder' | 'tracer' | 'force'): string | undefined {
    const link = this.activeSrv.selectedLink;
    if (!link) return undefined;
    const policy = kind === 'link' || kind === 'cylinder' ? 'create' : 'annotation';
    const refusal = this.permission.linkAttachmentRefusal(link, policy)?.long;
    if (refusal) return refusal;
    const guide = this.tutorial.editorGuide();
    const creationKind = kind === 'link' ? 'bar' : kind;
    return guide && !guidedCreation(guide, creationKind, link)
      ? tutorialRefusal(guide).long
      : undefined;
  }

  protected linkAttachDisabled(kind: 'link' | 'cylinder' | 'tracer' | 'force'): boolean {
    return !this.activeSrv.selectedLink || !!this.linkAttachRefusal(kind);
  }

  /** The tutorial is asking for exactly this button on the selected link. */
  protected tutorialLinkAttachActive(kind: 'tracer' | 'force'): boolean {
    const guide = this.tutorial.editorGuide();
    return guide?.action === kind && guidedCreation(guide, kind, this.activeSrv.selectedLink);
  }

  gridUtils = inject(GridUtilsService);
  private svgGrid = inject(SvgGridService, { optional: true });
  bgImage = inject(BackgroundImageService);
  private notify = inject(NotificationService);
  private jointTypes = inject(JointTypeService);
  protected splitJoints = inject(SplitJointService);
  /** What the Joint Type choice says under a block with nowhere to slide. */
  protected readonly nowhereToSlide = NOWHERE_TO_SLIDE;

  protected readonly orphanedJoint = ORPHANED_JOINT;
  /** The CoM frame choice does two jobs, and its help mark names both. */
  protected readonly comFrameHelp =
    'X and Y are measured from this point. While you edit, the center of mass keeps its ' +
    'place relative to it.';
  protected jointIsOrphaned(): boolean {
    return isOrphanedJoint(this.activeSrv.selectedJoint);
  }
  tutorial = inject(TutorialService);

  /** Why a control the tutorial's step did not ask for is grayed. Undefined outside a tutorial. */
  protected tutorialReason(): string | undefined {
    const guide = this.tutorial.editorGuide();
    return guide ? tutorialRefusal(guide).long : undefined;
  }

  private selectedIsGrounded(): boolean {
    const joint = this.activeSrv.selectedJoint;
    return this.gridUtils.getGround(this.mechanismService.sliderFor(joint) ?? joint) === true;
  }

  /** Grounded is grayed because the step asks for something else. Turning it off never is. */
  protected groundLockedByTutorial(): boolean {
    const guide = this.tutorial.editorGuide();
    return (
      !!guide && !guidedGrounding(guide, this.selectedIsGrounded(), [this.activeSrv.selectedJoint])
    );
  }

  protected tutorialGroundActive(): boolean {
    const guide = this.tutorial.editorGuide();
    return (
      guide?.action === 'ground' && !this.selectedIsGrounded() && !this.groundLockedByTutorial()
    );
  }

  protected tutorialTypeIndex(): number {
    const guide = this.tutorial.editorGuide();
    const type = guide && guidedJointType(guide);
    return type && guide?.joints?.includes(this.activeSrv.selectedJoint)
      ? JOINT_TYPES.indexOf(type)
      : -1;
  }

  protected tutorialInputActive(): boolean {
    const guide = this.tutorial.editorGuide();
    const joint = this.activeSrv.selectedJoint;
    return (
      guide?.action === 'input' &&
      guide.joints?.includes(joint) === true &&
      !this.gridUtils.isVisuallyInput(joint)
    );
  }

  private inputLockedByTutorial(): boolean {
    const guide = this.tutorial.editorGuide();
    const joint = this.activeSrv.selectedJoint;
    return !!guide && !guidedInput(guide, joint, this.gridUtils.isVisuallyInput(joint));
  }

  private tutorialEntry = inject(TutorialEntryService);

  listOfOtherJoints: RealJoint[] = [];
  /**
   * The rows of Distance to Joints, one per entry of `listOfOtherJoints`. A
   * row with a `bar` is the two ends of a welded bar: it is drawn with the
   * Link panel's own length and angle fields, padlocks included, over
   * `distanceBarForms[i]`.
   */
  distanceRows: DistanceNeighbor[] = [];
  distanceBarForms: (FormGroup | undefined)[] = [];
  private currentlyOpenJointID: string = '';
  /** The joint whose Distance to Joints rows are shown. */
  private shownDistanceJoint: RealJoint | undefined;

  /** Whether each collapsible section is open, kept for the session rather
   *  than on this component, which every switch into Edit mounts afresh. */
  readonly sectionExpanded = inject(PanelFoldStateService).editSections;

  /**
   * A massless link has no inertia and no center of mass to speak of.
   *
   * Those three fields describe how a mass is distributed, so with no mass
   * they describe nothing -- and a force analysis run off numbers nobody chose
   * reports an answer that looks meant. Angular's own disable is what grays
   * them, so the value stays and comes back the moment a mass does.
   */
  private syncMassDependents(): void {
    const massless = !(this.activeSrv.selectedLink?.mass > 0);
    const dependents = [
      this.linkForm.controls.massMoI,
      this.linkForm.controls.comX,
      this.linkForm.controls.comY,
    ];
    for (const control of dependents) {
      if (!control) continue;
      if (massless && control.enabled) control.disable({ emitEvent: false });
      if (!massless && control.disabled) control.enable({ emitEvent: false });
    }
  }

  /** Nothing drawn yet, so nothing to select and nothing to drag. */
  gridIsEmpty(): boolean {
    return this.mechanismService.joints.length === 0 && this.mechanismService.links.length === 0;
  }

  /**
   * Why editing is refused right now, or nothing when it is not.
   *
   * The panel used to replace itself with a placeholder card and an animated
   * GIF the moment anything moved -- so pressing Play took away the thing the
   * reader was in the middle of reading, and the way back was a picture rather
   * than a control. It stays now: the fields are inert and dimmed, this
   * sentence sits across the top, and the button beside it is the way out.
   */
  banner(): EditRefusal | null {
    return this.permission.editingBanner();
  }

  /** The same question, for the handlers that must not write while refused. */
  editingRefused(): boolean {
    return this.banner() !== null;
  }

  /**
   * Whether the mechanism's structure may not change right now: Delete,
   * Grounded, Joint Type, Add Input, Split Joint.
   *
   * Paused away from the start these wait for the start, exactly as the
   * context menu's rows of the same names do (`docs/editing-rules.md`). The
   * panel and the menu ask one question so the two can never disagree.
   */
  structureRefused(): boolean {
    return !this.permission.may('structure');
  }

  /** Why a structural control is grayed, in the menu's own words. */
  structureReason(): string | undefined {
    return this.permission.refusal('structure')?.long;
  }

  /**
   * Whether the panel as a whole is out of reach.
   *
   * Coarser than the banner, and deliberately so. Playing, or in Synthesis,
   * nothing here may be touched. Merely *paused* away from the start, the safe
   * properties stay live -- mass, name, color, Lock, the holds, Trace Path --
   * because none of them is read off the pose or can stop the mechanism
   * running; structure and typed geometry are grayed control by control.
   */
  panelIsFrozen(): boolean {
    return this.permission.menuRefusal('safe') !== null;
  }

  /** Why the selected joint's Delete is grayed: a tracer point is an annotation. */
  jointDeleteRefused(): boolean {
    const joint = this.activeSrv.selectedJoint;
    return !!joint && this.permission.deleteJointRefusal(joint) !== null;
  }

  /**
   * A Lock holds this joint, the selected one by default: its position fields
   * wear the padlock that points at the title bar's Lock.
   */
  jointLockedInPlace(joint = this.activeSrv.selectedJoint): boolean {
    return !!joint && this.gridUtils.frozenJointIds().has(joint.id);
  }

  /** Why the selected force's Delete is grayed: a force is an annotation. */
  forceDeleteRefused(): boolean {
    return this.permission.menuRefusal('annotation') !== null;
  }

  /** A force's direction and frame are typed geometry. */
  forceGeometryRefused(): boolean {
    return !this.permission.may('properties');
  }

  /** A force's size and Flip Force are the load, the same at every pose. */
  forceLoadRefused(): boolean {
    return !this.permission.may('load');
  }

  /** Why the selected joint's Delete button is disabled, if it is. */
  jointDeleteReason(): string | undefined {
    const joint = this.activeSrv.selectedJoint;
    return joint ? this.permission.deleteJointRefusal(joint)?.long : undefined;
  }

  /** Why the selected force's Delete button is disabled, if it is. */
  forceDeleteReason(): string | undefined {
    return this.permission.menuRefusal('annotation')?.long;
  }

  /** Why creating a new link or cylinder is currently unavailable, if it is. */
  createRefusal(): string | undefined {
    return this.permission.refusal('create')?.long;
  }

  /** Whether the canvas currently has the given placement or picking tool armed. */
  isArmedTool(
    tool: 'addLink' | 'addCylinder' | 'attachLink' | 'attachCylinder' | 'placeInSlot'
  ): boolean {
    return canvasHandle()?.armedCanvasTool() === tool;
  }

  protected tutorialAddLinkActive(): boolean {
    return this.tutorial.editorGuide()?.action === 'bar' && this.permission.may('create');
  }

  protected tutorialAllowsAddLink(): boolean {
    return guidedCreation(this.tutorial.editorGuide(), 'bar', undefined);
  }

  /** The Add buttons' hover text: the app's own refusal, the tutorial's, or what they do. */
  protected addTooltip(kind: 'link' | 'cylinder'): string {
    const refused = this.createRefusal();
    if (refused) return refused;
    const allowed = kind === 'link' ? this.tutorialAllowsAddLink() : !this.tutorial.editorGuide();
    const why = this.tutorialReason();
    if (!allowed && why) return why;
    const armed = this.isArmedTool(kind === 'link' ? 'addLink' : 'addCylinder');
    const what = kind === 'link' ? 'draw a link' : 'place a cylinder';
    return armed
      ? `Click two points on the grid to ${what}, or press again to cancel.`
      : `Click two points on the grid to ${what}.`;
  }

  toggleAddLink = (): void => {
    if (this.isArmedTool('addLink')) canvasHandle()?.cancelCanvasTool();
    else canvasHandle()?.beginAddLink();
  };

  toggleAddCylinder = (): void => {
    if (this.isArmedTool('addCylinder')) canvasHandle()?.cancelCanvasTool();
    else canvasHandle()?.beginAddCylinder();
  };

  openBackgroundImage = (): void => {
    if (this.tutorial.editorGuide()) return;
    canvasHandle()?.openBackgroundImage();
  };

  lockAll = (): void => {
    this.mechanismService.setAllLocks(true);
  };

  unlockAll = (): void => {
    this.mechanismService.setAllLocks(false);
  };

  duplicateLinkDisabled(): boolean {
    const link = this.activeSrv.selectedLink;
    return (
      !link ||
      this.structureRefused() ||
      !!this.tutorial.editorGuide() ||
      !this.mechanismService.canDuplicate(link)
    );
  }

  duplicateLinkTooltip(): string {
    const why = this.structureReason() ?? this.tutorialReason();
    if (why) return why;
    const link = this.activeSrv.selectedLink;
    if (link && !this.mechanismService.canDuplicate(link)) {
      return 'This is several links welded together. Copy one of the links it is made of instead.';
    }
    return 'Place a standalone copy of this link beside it.';
  }

  duplicateSelectedLink = (): void => {
    if (this.duplicateLinkDisabled()) return;
    this.mechanismService.duplicateLink(this.activeSrv.selectedLink);
  };

  /**
   * The single member of a welded compound link that can be deleted on its own,
   * matching `ContextMenuBuilderService.deleteMemberRow`.
   */
  get deletableMember(): RealLink | undefined {
    const body = this.activeSrv.selectedLink;
    const leaf = body?.lastSelectedSublink;
    if (!body?.isCompound || !(leaf instanceof RealLink) || leaf.isCompound) return undefined;
    if (this.mechanismService.cylinderOfBar(leaf)) return undefined;
    return leaf;
  }

  get deletableMemberName(): string {
    const leaf = this.deletableMember;
    return leaf ? this.mechanismService.visibleBodyName(leaf) : '';
  }

  deleteSelectedMember = (): void => {
    const leaf = this.deletableMember;
    if (!leaf || this.structureRefused()) return;
    this.activeSrv.updateSelectedObj(leaf);
    this.mechanismService.deleteLink();
  };

  toggleAttachLink = (): void => {
    const joint = this.activeSrv.selectedJoint;
    if (!joint) return;
    if (this.isArmedTool('attachLink')) canvasHandle()?.cancelCanvasTool();
    else canvasHandle()?.beginAttachLink(joint);
  };

  /** Draw a new link or cylinder from the selected link, the menu's Attach rows from the panel. */
  toggleAttachFromLink = (kind: 'link' | 'cylinder'): void => {
    const link = this.activeSrv.selectedLink;
    if (!link) return;
    if (this.isArmedTool(kind === 'link' ? 'attachLink' : 'attachCylinder')) {
      canvasHandle()?.cancelCanvasTool();
    } else if (!this.linkAttachDisabled(kind)) {
      if (kind === 'link') canvasHandle()?.beginAttachLink(link);
      else canvasHandle()?.beginAttachCylinder(link);
    }
  };

  linkAttachTooltip(kind: 'link' | 'cylinder'): string {
    const refused = this.linkAttachRefusal(kind);
    if (refused) return refused;
    if (this.isArmedTool(kind === 'link' ? 'attachLink' : 'attachCylinder')) {
      return 'Click where the far end goes, or press again to cancel.';
    }
    return `Draw a new ${kind} starting at this link’s center of mass.`;
  }

  toggleAttachCylinder = (): void => {
    const joint = this.activeSrv.selectedJoint;
    if (!joint) return;
    if (this.isArmedTool('attachCylinder')) canvasHandle()?.cancelCanvasTool();
    else canvasHandle()?.beginAttachCylinder(joint);
  };

  protected tutorialAttachActive(kind: 'link' | 'cylinder'): boolean {
    const guide = this.tutorial.editorGuide();
    return (
      !!guide &&
      guidedCreation(guide, kind === 'link' ? 'bar' : 'cylinder', this.activeSrv.selectedJoint)
    );
  }

  attachDisabled(kind: 'link' | 'cylinder'): boolean {
    const joint = this.activeSrv.selectedJoint;
    return (
      !this.permission.may('create') ||
      !joint ||
      !!this.mechanismService.attachRefusal(joint) ||
      (!!this.tutorial.editorGuide() && !this.tutorialAttachActive(kind))
    );
  }

  attachTooltip(kind: 'link' | 'cylinder'): string {
    if (this.viewport.isPhone() && this.backToStartHelps()) return '';
    const createWhy = this.permission.refusal('create')?.long;
    if (createWhy) return createWhy;
    const joint = this.activeSrv.selectedJoint;
    const attachWhy = joint ? this.mechanismService.attachRefusal(joint)?.long : undefined;
    if (attachWhy) return attachWhy;
    const why = this.tutorialReason();
    if (why && !this.tutorialAttachActive(kind)) return why;
    const armed = this.isArmedTool(kind === 'link' ? 'attachLink' : 'attachCylinder');
    if (this.viewport.isPhone()) return '';
    if (armed) return 'Click where the far end goes, or press again to cancel.';
    return kind === 'link'
      ? 'Draw a new link starting at this joint.'
      : 'Draw a new cylinder starting at this joint.';
  }

  private placeInSlotRefusal(): { short: string; long: string } | undefined {
    if (!this.permission.may('structure')) {
      return {
        short: 'unavailable',
        long: this.structureReason() ?? 'Cannot place in a slot right now.',
      };
    }
    const joint = this.activeSrv.selectedJoint;
    if (!joint) return undefined;
    return refusePlaceInSlot(
      joint,
      this.mechanismService.links,
      this.mechanismService.sealedStructures(),
      this.mechanismService.isLockedTarget(joint)
    );
  }

  private placeInSlotLockedByTutorial(): boolean {
    const guide = this.tutorial.editorGuide();
    return !!guide && !guidedCreation(guide, 'slot', this.activeSrv.selectedJoint);
  }

  /** The tutorial is asking for Place in Slot on this joint. */
  protected tutorialSlotActive(): boolean {
    return !!this.tutorial.editorGuide() && !this.placeInSlotLockedByTutorial();
  }

  placeInSlotDisabled(): boolean {
    return this.placeInSlotLockedByTutorial() || !!this.placeInSlotRefusal();
  }

  placeInSlotTooltip(): string {
    const refusal = this.placeInSlotRefusal();
    if (refusal) return refusal.long;
    if (this.placeInSlotLockedByTutorial()) return this.tutorialReason()!;
    if (this.isArmedTool('placeInSlot')) {
      return 'Click a link on the grid to place this joint in a slot, or press again to cancel.';
    }
    return 'Choose a link on the grid to cut a slot for this joint.';
  }

  togglePlaceInSlot(): void {
    const joint = this.activeSrv.selectedJoint;
    if (!joint) return;
    if (this.isArmedTool('placeInSlot')) canvasHandle()?.cancelCanvasTool();
    else canvasHandle()?.beginPlaceInSlot(joint);
  }

  drivenInputDisabled(): boolean {
    const joint = this.activeSrv.selectedJoint;
    return (
      !joint ||
      this.structureRefused() ||
      !this.canToggleInput(joint) ||
      this.inputLockedByTutorial()
    );
  }

  toggleDrivenInput(): void {
    if (this.drivenInputDisabled()) return;
    this.mechanismService.adjustInput();
  }

  splitDisabled(): boolean {
    const joint = this.activeSrv.selectedJoint;
    return !joint || this.structureRefused() || !!this.splitJoints.choiceFor(joint).refusal;
  }

  inputDirectionTooltip(): string {
    if (this.driveIsFrozen()) {
      return (
        this.permission.refusal('drive')?.long ??
        'Return to the start pose to change the input direction.'
      );
    }
    if (this.cylinderDirectionForced) {
      return 'This cylinder is at its travel stop, so it can only move in one direction.';
    }
    return 'Reverse the input direction.';
  }

  flipForceTooltip(): string {
    if (this.activeSrv.selectedForce?.locked) {
      return 'Unlock this force first to flip it.';
    }
    if (this.forceLoadRefused()) {
      return this.permission.refusal('load')?.long ?? 'Cannot flip this force right now.';
    }
    return 'Reverse the force at the same endpoints, keeping its application point in place.';
  }

  comFrameDisabledReason(): string | undefined {
    return this.permission.refusal('properties')?.long;
  }

  /**
   * The fields that read a pose rather than a design.
   *
   * A joint's X and Y outright. A link's length reads pose-invariantly but its
   * handler repositions joints along the *displayed* orientation, which at a
   * displaced pose writes pose geometry. A force's endpoints are world
   * coordinates when it is global. A cylinder is re-derived from its mounts on
   * every rebuild. And an input speed moves the visible pose by changing what
   * the held elapsed seconds land on.
   *
   * Frozen from `ngDoCheck` rather than by a template binding, because a
   * reactive control's disabled state belongs to the control: setting it from
   * the template is what produces Angular's own warning about the two of them
   * disagreeing.
   */
  private freezePoseBoundFields(): void {
    const frozen = !this.permission.may('placement');
    if (!frozen) {
      // Exactly what this froze, and nothing else -- and then the lock rules
      // again, because a control can be held by both. Enabling only its own set
      // was not enough: a Lock applied *while displaced* was recorded by
      // `syncLockDisabledFields` on a control this had already disabled, so it
      // was never in that set, and returning to the start handed back a field
      // the lock was still holding.
      const held = [...this.frozenByPose];
      this.frozenByPose.clear();
      held.forEach((control) => control.enable({ emitEvent: false }));
      this.syncLockDisabledFields();
      this.syncTutorialGroundLock();
      return;
    }
    const freeze = (group: FormGroup, names: string[]) =>
      names.forEach((name) => {
        const control = group.get(name);
        if (!control || control.disabled) return;
        control.disable({ emitEvent: false });
        this.frozenByPose.add(control);
      });
    // Not the masses. A mass is not read off a pose and needs no transform
    // back to the start, so it is typed at any pose, playing included: the
    // force graphs re-solve under it, which is the point of typing it then.
    freeze(this.jointForm, [
      'xPos',
      'yPos',
      'prisAngle',
      'cylinderStart',
      'inputSpeed',
      'inputSpeedUnit',
      // Structure, not placement -- but refused in exactly the same states
      // wherever this panel shows, so one freeze holds both.
      'ground',
    ]);
    this.otherJoints.controls.forEach((control) => {
      if (control.disabled) return;
      control.disable({ emitEvent: false });
      this.frozenByPose.add(control);
    });
    freeze(this.linkForm, ['length', 'angle', 'comX', 'comY']);
    // Not the magnitude: it is the load, not a place, and `editForcesAtPose`
    // carries it back to the start the way Flip Force is carried.
    freeze(this.forceForm, ['angle', 'xComp', 'yComp', 'isGlobal']);
  }

  /** The controls this freeze disabled, so unfreezing gives back only those. */
  private frozenByPose = new Set<AbstractControl>();
  private groundFrozenByTutorial = false;

  /**
   * Hold `ground` disabled whenever the active tutorial step locks it, and give
   * it back once the step moves on or closes. Owning it here alongside the pose
   * freeze keeps selection-sync passes and pose unfreezes from re-enabling the
   * switch behind `<toggle-block>`'s back.
   */
  private syncTutorialGroundLock(): void {
    const control = this.jointForm.get('ground');
    if (!control) return;
    const locked = this.groundLockedByTutorial();
    if (locked) {
      if (control.enabled) {
        control.disable({ emitEvent: false });
        this.groundFrozenByTutorial = true;
      }
    } else if (this.groundFrozenByTutorial) {
      this.groundFrozenByTutorial = false;
      if (control.disabled && !this.frozenByPose.has(control)) {
        control.enable({ emitEvent: false });
      }
    }
  }

  /** Whether any machine on the grid is running. */
  playingNow(): boolean {
    const mechanism = this.mechanismService;
    return (
      mechanism.isPlaying || mechanism.mechanisms.some((_, i) => mechanism.isMechanismPlaying(i))
    );
  }

  /**
   * The masses are typed at any pose -- they are not read off one -- but not
   * while the machine runs, like every other setting: a rebuild under a solve
   * in flight is the one thing the freeze exists to prevent.
   */
  private freezeMassesWhilePlaying(): void {
    if (!this.playingNow()) {
      const held = [...this.frozenByPlay];
      this.frozenByPlay.clear();
      held.forEach((control) => control.enable({ emitEvent: false }));
      if (held.length) this.syncLockDisabledFields();
      return;
    }
    const freeze = (group: FormGroup, names: string[]) =>
      names.forEach((name) => {
        const control = group.get(name);
        if (!control || control.disabled) return;
        control.disable({ emitEvent: false });
        this.frozenByPlay.add(control);
      });
    freeze(this.jointForm, ['sliderMass']);
    freeze(this.linkForm, ['mass', 'massMoI']);
    freeze(this.forceForm, ['magnitude']);
  }

  private frozenByPlay = new Set<AbstractControl>();

  /** Whether the input's direction may be turned round -- it moves the pose. */
  driveIsFrozen(): boolean {
    return !this.permission.may('drive');
  }

  /** Whether the banner's own way out would do anything. */
  backToStartHelps(): boolean {
    return this.banner()?.backToStartHelps === true;
  }

  backToStart(): void {
    // Stopped, then walked home. `easeToStart` only moves the pose; pressed
    // while the mechanism was running it would have been racing the playback
    // that was still advancing underneath it.
    this.mechanismService.pauseInPlace();
    this.settingsService.animating.next(false);
    this.mechanismService.easeToStart();
  }

  /**
   * Keep the shown coordinates honest while the mechanism moves.
   *
   * The fields are patched on selection and on commit, neither of which happens
   * during playback -- so a panel that no longer vanishes would sit there
   * showing the start pose's numbers beside a joint visibly somewhere else.
   * Reading them tick is the reason the panel stays.
   *
   * From `ngDoCheck` rather than a subscription, for the reason the tutorial
   * card is: `animate()` mutates the joints in place and publishes on nothing.
   */
  ngDoCheck(): void {
    this.syncTutorialGroundLock();
    this.freezePoseBoundFields();
    this.freezeMassesWhilePlaying();
    this.freezeWeldedMemberMass();
    if (!this.editingRefused() || this.activeSrv.objType !== 'Joint') return;
    const joint = this.activeSrv.selectedJoint;
    if (!joint) return;
    const unit = this.settingsService.lengthUnit.getValue();
    this.jointForm.patchValue(
      {
        xPos: this.nup.formatModelLength(joint.x, unit),
        yPos: this.nup.formatModelLength(joint.y, unit),
      },
      { emitEvent: false }
    );
  }

  /** Unit choices for the Input Speed field's inline picker. */
  readonly speedUnitOptions = INPUT_SPEED_UNITS.map((option, index) => ({
    value: index.toString(),
    label: option.label,
  }));

  /**
   * The joint whose drive this panel is editing, if it is editing one.
   *
   * One hop shorter than it was. A cylinder used to be driven from the panel of
   * a *body*, so this had to find the pin underneath it; the slide is a joint a
   * reader can click now (D9), and it is the joint the drive has always been
   * on. Without the hop the Input Settings section rendered while every handler
   * here missed the machine: the speed went to the document default, and the
   * direction flip turned the *other* mechanisms round.
   */
  private get drivenJoint(): RealJoint | undefined {
    if (this.activeSrv.objType !== 'Joint') return undefined;
    const joint = this.activeSrv.selectedJoint;
    return joint && joint.input ? joint : undefined;
  }

  /** One button for both directions: flip rather than pick. */
  flipInputDirection(): void {
    const joint = this.drivenJoint;
    if (joint) {
      // This mechanism's drive, not the document's. A drawing can hold several
      // and turning one round must leave the others turning as they were.
      this.mechanismService.setDriveSpeed(joint, -this.mechanismService.driveSpeedOf(joint));
    } else {
      this.settingsService.isInputCW.next(!this.settingsService.isInputCW.value);
    }
    this.mechanismService.updateMechanism(true);
  }

  /**
   * Show the stored speed in whichever unit the picker is set to.
   *
   * A slider input reads a different setting, not the same one in another unit:
   * `linearInputSpeed` is length per second and is shown exactly as stored,
   * where the rotational speed is kept in RPM and converted for display.
   */
  private displayedInputSpeed(): number {
    const own = Math.abs(this.mechanismService.driveSpeedOf(this.drivenJoint));
    const shown = this.isSliderInput
      ? own
      : this.nup.convertAngularVelocity(
          own,
          AngularVelocityUnit.RPM,
          this.settingsService.inputSpeedUnit.value
        );
    return Number(shown.toFixed(2));
  }

  private patchInputSpeedField(): void {
    this.jointForm.patchValue(
      { inputSpeed: this.displayedInputSpeed().toString() },
      { emitEvent: false }
    );
  }

  /** Mirror the current input speed and unit into the Input Settings fields. */
  private syncInputSettingsFields(): void {
    const unitIndex = this.isSliderInput
      ? 0
      : INPUT_SPEED_UNITS.findIndex(
          (option) => option.unit === this.settingsService.inputSpeedUnit.value
        );
    this.jointForm.patchValue(
      { inputSpeedUnit: (unitIndex < 0 ? 0 : unitIndex).toString() },
      { emitEvent: false }
    );
    this.patchInputSpeedField();
  }

  constructor() {
    //Set the instance to this
    EditPanelComponent.instance = this;
    // The analysis setup drawer lands the reader on a section through this
    // rather than through the static, so it never imports this panel.
    registerEditPanel({ expandSection: (key) => (this.sectionExpanded[key] = true) });
    // The picture can now be moved and resized on the canvas as well as typed
    // at, so the fields follow it rather than only leading it. Patched without
    // emitting, so mirroring a drag cannot loop back into a commit.
    effect(() => {
      this.bgImage.image();
      this.patchBackgroundImageForm();
    });
  }

  //Instance of this
  static instance: EditPanelComponent;

  //maintain a list of subcriptions to unsubscribe later
  onDestroySubscriptions: Subscription[] = [];
  //dynamic form array subscriptions
  otherJoitnsSubscriptions: Subscription[] = [];
  /**
   * The pending re-enable pass scheduled by a selection change. It has to be
   * cancellable: the pass asks the mechanism what the joint may do, and a
   * timer that fires after the component is gone reaches an injector that no
   * longer exists.
   */
  private pendingFieldSync?: ReturnType<typeof setTimeout>;

  private readonly forceGuide = inject(ForceGuideService);

  setForceAngleGuide(show: boolean): void {
    this.forceGuide.force.set(show ? this.activeSrv.selectedForce : undefined);
  }

  flipForce(): void {
    const force = this.activeSrv.selectedForce;
    if (this.forceLoadRefused() || force.locked) return;
    this.mechanismService.changeForceDirection();
    this.activeSrv.fakeUpdateSelectedObj();
  }

  ngOnDestroy() {
    this.forceGuide.force.set(undefined);
    this.onDestroySubscriptions.forEach((subscription) => subscription.unsubscribe());
    this.otherJoitnsSubscriptions.forEach((subscription) => subscription.unsubscribe());
    if (this.pendingFieldSync !== undefined) clearTimeout(this.pendingFieldSync);
    if (EditPanelComponent.instance === this) registerEditPanel(undefined);
  }

  lengthUnit: LengthUnit = this.settingsService.lengthUnit.value;
  angleUnit: AngleUnit = this.settingsService.angleUnit.value;
  forceUnit: ForceUnit = this.settingsService.forceUnit.value;
  // torqueUnit: TorqueUnit = this.settingsService.inputTorque.value;
  jointForm = this.fb.group(
    {
      xPos: [''],
      yPos: [''],
      prisAngle: [''],
      // A cylinder's slide alone: where along the stroke the rod begins its
      // cycle, in percent (D9, D11). It belongs to the joint form because the
      // slide is a joint -- the field used to sit on a panel for the whole
      // part, beside a Travel the barrel's own Length says better.
      cylinderStart: [''],
      ground: [false, { updateOn: 'change' }],
      // No input control: Add Input is a button that presses
      // `MechanismService.adjustInput`, which is the one door to the drive.
      // There was a control here as well, bound to nothing, writing the flag
      // straight onto the joint and rebuilding without an undo entry.
      // No slider or weld control: the two are the joint's type, which the
      // Joint Type choice reads and changes through JointTypeService.
      // Input Settings. The unit picker commits on change; the speed field commits
      // on blur like every other numeric field. Direction is a button, not a control.
      inputSpeed: [''],
      inputSpeedUnit: ['0', { updateOn: 'change' }],
      // The sliding body's own mass. It lives on the block, which is a link
      // nobody can select -- clicking one picks the pin it rides on -- so
      // without a field here the only way to it was the mass table in the
      // force-analysis drawer.
      sliderMass: [''],
      otherJoints: this.fb.array([]), //Dynamic form array
    },
    { updateOn: 'blur' }
  );

  linkForm = this.fb.group(
    {
      length: [''],
      angle: [''],
      mass: [''],
      massMoI: [''],
      comX: [''],
      comY: [''],
      // A switch, not a blurred field: it flips the moment it is pressed.
      drawAsDisc: [false, { updateOn: 'change' }],
    },
    { updateOn: 'blur' }
  );
  /**
   * Where the tracing underlay sits and how solid it is drawn.
   *
   * Position and width are lengths in the panel's own unit; opacity is a plain
   * percentage, because there is no unit for "how far you can see through it".
   */
  backgroundImageForm = this.fb.group(
    {
      centerX: [''],
      centerY: [''],
      width: [''],
      rotation: [''],
      opacity: [''],
    },
    { updateOn: 'blur' }
  );

  forceForm = this.fb.group(
    {
      magnitude: [''],
      angle: [''],
      xComp: [''],
      yComp: [''],
      isGlobal: ['0', { updateOn: 'change' }],
    },
    { updateOn: 'blur' }
  );

  get otherJoints() {
    return this.jointForm.get('otherJoints') as FormArray;
  }

  debug() {
    this.mechanismService.animate(5, false);
    this.mechanismService.mechanismTimeStep = 0;
    this.mechanismService.updateMechanism();
  }

  ngOnInit(): void {
    this.onChanges();
    this.disableAndEnableJointFields();
  }

  ngAfterContentInit() {
    this.activeSrv.fakeUpdateSelectedObj();
  }

  mouseDown(): void {
    console.log('test');
  }

  /**
   * Ground is no longer disabled while Slider is on (§4.1).
   *
   * The two were coupled because toggleSlider only ever produced a grounded
   * slider and toggleGround dismantled one. They are independent axes now, so
   * coupling their controls would make a reachable cell of the 2x2 unreachable
   * -- which is the gate condition this phase has to meet.
   *
   * The angle field belongs to a grounded guide alone: a floating slot's
   * direction is the line through two of its carrier's joints, so there is no
   * number to type and no frame to type it in. A cylinder's slide is the
   * exception (D10): the part has one bearing, and the slide is one of the
   * three places it is stated.
   */
  disableAndEnableJointFields(): void {
    const wantsAngle = this.isGroundedSlider || this.sealCylinder !== undefined;
    //This is such a werid bug, the only way to update the visual of the input to be enabled is to emit the event
    //But emitting the event causes the update to be called, which calls this function, which causes an infinite loop
    //So we have to only call the enable on change
    if (wantsAngle && this.jointForm.get('prisAngle')?.disabled) {
      this.jointForm.get('prisAngle')?.enable({ emitEvent: true });
    }
    if (!wantsAngle && this.jointForm.get('prisAngle')?.enabled) {
      this.jointForm.get('prisAngle')?.disable({ emitEvent: true });
    }
    // Nothing to do for the joint's type: which types it can take is asked of
    // the refusal model by the Joint Type choice each time it is drawn, not
    // kept on a control that could go stale.

    this.syncLockDisabledFields();
    this.syncTutorialGroundLock();
    // Last, so it is the outer authority: a lock and a displaced pose can both
    // hold the same field, and the pose freeze must not be undone by the lock
    // rules deciding that particular field is free.
    this.freezePoseBoundFields();
    this.freezeMassesWhilePlaying();
  }

  /**
   * The fields that move geometry go quiet while a Lock holds it — the same
   * statement the canvas makes by refusing the drag, made in the panel's own
   * language. Everything else (ground, weld, mass, color, rename) stays
   * live: a lock pins position, it does not embalm the object.
   */
  private syncLockDisabledFields(): void {
    const setEnabled = (control: AbstractControl | null, on: boolean) => {
      if (!control) return;
      if (on && control.disabled) control.enable({ emitEvent: false });
      if (!on && control.enabled) control.disable({ emitEvent: false });
    };
    if (this.activeSrv.objType === 'Joint' && this.activeSrv.selectedJoint) {
      const frozenIds = this.gridUtils.frozenJointIds();
      const held = frozenIds.has(this.activeSrv.selectedJoint.id);
      setEnabled(this.jointForm.get('xPos'), !held);
      setEnabled(this.jointForm.get('yPos'), !held);
      // The guide's direction is part of what a lock on a slider holds; only
      // the held case is written, because the grounded-guide rule above owns
      // the enabled side. *Starts at* moves the part the same way, so it goes
      // quiet with it.
      if (held) {
        setEnabled(this.jointForm.get('prisAngle'), false);
        setEnabled(this.jointForm.get('cylinderStart'), false);
      } else {
        setEnabled(this.jointForm.get('cylinderStart'), true);
      }
      // Per row, by the joint the row would MOVE. A distance field
      // repositions the *other* joint, so a held selected joint may still
      // edit its distances — and a free selected joint must not be a back
      // door for moving a held neighbor.
      this.listOfOtherJoints.forEach((other, i) => {
        const otherHeld = frozenIds.has(other.id);
        setEnabled(this.otherJoints.controls[i * 2] ?? null, !otherHeld);
        setEnabled(this.otherJoints.controls[i * 2 + 1] ?? null, !otherHeld);
      });
    } else if (this.activeSrv.objType === 'Link' && this.activeSrv.selectedLink) {
      const frozenIds = this.gridUtils.frozenJointIds();
      const sealed = this.mechanismService.cylinderOfBar(this.activeSrv.selectedLink);
      if (sealed) {
        // A member's Length and its Angle each move some of the part, and the
        // part re-lays itself from whatever is still free -- so one held joint
        // is the ordinary case, exactly as a bar with one pinned end. All four
        // held is the real refusal: there is nothing left for either to move,
        // which is also the state whose fields wear `field-lock`.
        const movable = [sealed.mountA, sealed.mountB, sealed.seal, sealed.inner].some(
          (joint) => !frozenIds.has(joint.id)
        );
        setEnabled(this.linkForm.get('length'), movable);
        setEnabled(this.linkForm.get('angle'), movable);
      } else {
        // A bar with one end pinned is the ordinary case, not a refused one:
        // the lock says where that end is, and lengthening the bar swings the
        // *other* end. `resolveNewLink` anchors on the held joint, so the mark
        // is honored rather than worked around.
        //
        // Both ends held is the real refusal -- there is nothing left to move,
        // and a length is the distance between two points that are both fixed.
        const held = this.activeSrv.selectedLink.joints.filter((joint) => frozenIds.has(joint.id));
        if (held.length >= this.activeSrv.selectedLink.joints.length) {
          setEnabled(this.linkForm.get('length'), false);
          setEnabled(this.linkForm.get('angle'), false);
        }
      }
    } else if (this.activeSrv.objType === 'Force' && this.activeSrv.selectedForce) {
      // Direction is what the drag handles edit, so the lock covers it;
      // magnitude is not a position and stays live.
      const held = this.activeSrv.selectedForce.locked;
      setEnabled(this.forceForm.get('angle'), !held);
      setEnabled(this.forceForm.get('xComp'), !held);
      setEnabled(this.forceForm.get('yComp'), !held);
    }
  }

  // No "is this joint on a cylinder" question here any more, and that is
  // decision D13: a mount is a pin like any other, so Joint Type, Grounded and
  // Add Input are its own rows, and what the *interior* joints may not do is
  // the permission model's to say (`groundRefused`, `refuseJointType`) rather
  // than a branch this panel keeps for itself.

  /**
   * The sealed cylinder whose own bar is selected.
   *
   * Its own bar, not a body carrying it: a bracket welded to a mount is a body
   * of its own, with its own name, color and mass, and answering here with the
   * ram inside it opened the cylinder's card over the bracket's and left the
   * bracket's properties unreachable.
   */
  get selectedCylinder(): Cylinder | undefined {
    if (this.activeSrv.objType !== 'Link') return undefined;
    return this.mechanismService.cylinderOfBar(this.activeSrv.selectedLink);
  }

  /**
   * The cylinder whose *slide* is the selected joint — S, the square the skin
   * draws (D9).
   *
   * The counterpart of `selectedCylinder`: that one answers for a body, this
   * one for the joint in the middle of the part. Between them they are every
   * piece of a cylinder a reader can open a panel on, and the two are never
   * both answered, because one is a link selection and the other a joint.
   */
  get sealCylinder(): Cylinder | undefined {
    if (this.activeSrv.objType !== 'Joint') return undefined;
    const joint = this.activeSrv.selectedJoint;
    return joint ? cylinderAtSeal(joint) : undefined;
  }

  /**
   * Whether the selected body's inertia and center follow its shape, with no
   * field to type one into (decision S14).
   *
   * The Mass Settings section asks this rather than `selectedCylinder`, so it
   * is quoting the same predicate the linkage table, the analysis setup and
   * the center-of-mass drag quote. A control offered here and thrown away by
   * the next decode is worse than no control: the reader has no way to find
   * out their number is gone.
   */
  /** The compound the selected link is welded into, which owns its mass. */
  protected weldedInto(): RealLink | undefined {
    if (this.activeSrv.objType !== 'Link') return undefined;
    const link = this.activeSrv.selectedLink;
    if (!this.mechanismService.isWeldedMember(link)) return undefined;
    return this.mechanismService.rootLinkOwning(link) as RealLink | undefined;
  }

  /**
   * A welded member's mass is its share of the compound's, so its field is
   * read-only. Kept apart from the play freeze so neither hands back a field
   * the other is still holding.
   */
  private freezeWeldedMemberMass(): void {
    const control = this.linkForm.controls['mass'];
    if (this.weldedInto()) {
      if (control.enabled) control.disable({ emitEvent: false });
      this.frozenAsMember = true;
    } else if (this.frozenAsMember && !this.playingNow()) {
      this.frozenAsMember = false;
      control.enable({ emitEvent: false });
      this.syncLockDisabledFields();
    }
  }

  private frozenAsMember = false;

  protected memberMassDerived(): boolean {
    if (this.activeSrv.objType !== 'Link') return false;
    return this.mechanismService.memberInertiaIsDerived(this.activeSrv.selectedLink);
  }

  /** The ram's own size and position, read back off its joints. */
  private cylinderSize(sealed: Cylinder) {
    return cylinderSizeOf(sealed, 0.15 * SettingsService.cylinderObjectScale);
  }

  /** The Starts-at field's value: where the rod begins, as a share of the stroke. */
  private cylinderStartLabel(sealed: Cylinder): string {
    // One decimal, not a whole number. Rounded to an integer the field said
    // 34 for a ram positioned at 33.7%, and on a long ram that gap is a real
    // distance -- the panel would be quietly disagreeing with the drawing.
    return `${Math.round(this.cylinderSize(sealed).start * 1000) / 10}`;
  }

  /**
   * A ram parked at one end of its travel: 0 fully closed, 1 fully open.
   *
   * The bound is the panel's own resolution — *Starts at* shows one decimal, so
   * anything that reads 0.0% or 100.0% counts as parked. A tighter test would
   * leave the field saying 100.0 beside a control still offering both
   * directions, which is the disagreement this exists to prevent.
   */
  private cylinderTravelEnd(sealed: Cylinder): 0 | 1 | undefined {
    const { start } = this.cylinderSize(sealed);
    if (start < 5e-4) return 0;
    if (start > 1 - 5e-4) return 1;
    return undefined;
  }

  /**
   * A ram at a stop has one way to go, so its direction stops being a choice.
   *
   * Not a refusal — the control is grayed rather than left to be pressed and
   * silently undone. The solver already reverses a drive commanded past a stop
   * on its first sample, so pressing it changed nothing about the animation
   * while the label, the arrows and the Analyze text all claimed otherwise.
   */
  get cylinderDirectionForced(): boolean {
    const sealed = this.sealCylinder;
    return !!sealed && !!sealed.seal.input && this.cylinderTravelEnd(sealed) !== undefined;
  }

  /**
   * Point a driven ram the only way it can go, when its start leaves only one.
   *
   * Through the ram's own drive rather than through `isInputCW`: the direction
   * this panel and the solver read is the sign on the joint, so writing only
   * the document-wide default left the grayed button naming the one direction
   * the ram cannot take. `setDriveSpeed` mirrors the default along anyway.
   */
  private syncCylinderDirection(sealed: Cylinder): void {
    if (!sealed.seal.input) return;
    const end = this.cylinderTravelEnd(sealed);
    if (end === undefined) return;
    const wantsRetract = end === 1;
    const signed = this.mechanismService.driveSpeedOf(sealed.seal);
    if (signed === 0 || turnsClockwise(signed) === wantsRetract) return;
    this.mechanismService.setDriveSpeed(sealed.seal, speedTurning(wantsRetract, signed));
    this.mechanismService.updateMechanism(false);
  }

  /**
   * Mount-to-mount axis angle, in the user's angle unit.
   *
   * The one bearing a cylinder has (D10). The Barrel's Angle, the Rod's Angle
   * and the slide's Slider Angle are all this number, read here once so the
   * three fields cannot show three answers.
   */
  private cylinderAngleLabel(sealed: Cylinder): string {
    const raw = Math.atan2(sealed.mountB.y - sealed.mountA.y, sealed.mountB.x - sealed.mountA.x);
    return this.nup.formatValueAndUnit(
      this.nup.convertAngle(raw, AngleUnit.RADIAN, this.settingsService.angleUnit.getValue()),
      this.settingsService.angleUnit.getValue()
    );
  }

  /**
   * What a committed cylinder edit does after the geometry has landed.
   *
   * The grid utils own the transaction and the refusal; what is left is the
   * panel's own three duties. A refusal has already been said, so nothing here
   * runs on one -- and in particular nothing is saved, because an edit that
   * changed nothing must not take an undo step with it.
   */
  private afterCylinderEdit(sealed: Cylinder, went: boolean): boolean {
    if (!went) return false;
    // A ram parked at a stop has one way left to go; its drive is pointed that
    // way before the save, so the entry holds the pair as the reader sees it.
    this.syncCylinderDirection(sealed);
    this.mechanismService.onMechUpdateState.next(2);
    // One committed edit, one undo step. A canvas drag saves on release and a
    // panel edit did not, so typing a ram's size and then pressing Undo took
    // back whatever the *previous* gesture was -- on a freshly opened template,
    // the template itself.
    this.mechanismService.save();
    return true;
  }

  /** The selected member's own length: the barrel's, or the rod's (S3). */
  private memberLength(sealed: Cylinder): number {
    const lengths = cylinderLengthsOf(sealed);
    return this.activeSrv.selectedLink === sealed.barrel ? lengths.barrel : lengths.rod;
  }

  /**
   * Give the selected member the length typed into its own field (S6).
   *
   * Which member it is decides which joint moves: the barrel's buried end, or
   * the joint at the rod's far end. The ladder underneath — what gives when
   * that joint is grounded, and when the answer is a refusal — is the model's
   * (`model/cylinder-edit.ts`), so this only says which of the two was typed.
   */
  private commitMemberLength(sealed: Cylinder, value: number): void {
    const went =
      this.activeSrv.selectedLink === sealed.barrel
        ? this.gridUtils.setBarrelLength(sealed, value)
        : this.gridUtils.setRodLength(sealed, value);
    this.afterCylinderEdit(sealed, went);
    // Either way, from the drawing: a refused edit has to put the old number
    // back, and an accepted one is reformatted at the length that landed.
    this.patchLinkSize();
  }

  /** Turn the whole part to the bearing typed into a member's Angle field (D10). */
  private commitMemberAngle(sealed: Cylinder, radians: number): void {
    this.afterCylinderEdit(sealed, this.gridUtils.setCylinderAngle(sealed, radians));
    this.patchLinkSize();
  }

  /** The selected joint's slider, whichever end of the pair is selected. */
  get selectedSlider(): PrisJoint | undefined {
    const joint = this.activeSrv.selectedJoint;
    return joint instanceof PrisJoint ? joint : undefined;
  }

  get isGroundedSlider(): boolean {
    return this.selectedSlider?.ground === true;
  }

  /**
   * The sliding joint whose mass this panel edits, where the selection is one.
   *
   * D6: Mass Settings shows for a joint whose type has a slot — a cylinder's
   * slide included, which is where the sliding body's mass has lived since the
   * three-body Edit Cylinder panel was retired.
   *
   * This used to answer with the *block* -- a zero-length link nobody could
   * select, which is the whole reason the field is here. Stage 1 of
   * `docs/joint-type-and-cylinder-plan.md` moved that mass onto the joint.
   */
  get sliderMassJoint(): PrisJoint | undefined {
    if (this.activeSrv.objType !== 'Joint') return undefined;
    const joint = this.activeSrv.selectedJoint;
    return joint instanceof PrisJoint ? joint : undefined;
  }

  /** Concise summary shown on the link Mass Settings header when collapsed. */
  get linkMassSummary(): string {
    const raw = (this.linkForm.get('mass')?.value ?? '').trim();
    if (!raw) return '';
    const link = this.activeSrv.selectedLink;
    const custom = link && (link.moiIsCustom || link.comIsCustom);
    return custom ? `${raw} · Custom` : raw;
  }

  /** Concise summary shown on the slider Mass Settings header when collapsed. */
  get sliderMassSummary(): string {
    return (this.jointForm.get('sliderMass')?.value ?? '').trim();
  }

  /**
   * Write a mass to the sliding body.
   *
   * The same door every other mass goes through, so a slider's weight reaches
   * the solver the way a bar's does: it is what gravity pulls on and what the
   * guide has to take, and in an in-motion analysis it is the reciprocating
   * mass -- on a slider-crank it moves the input torque further than either
   * bar's does.
   */
  private commitSliderMass(raw: string | null): void {
    const slider = this.sliderMassJoint;
    if (!slider) return;
    const [success, value] = this.parseMass(raw ?? '');
    if (!success || value < 0) {
      this.notify.refusal('value.mass', success ? NOT_A.nonNegativeMass : NOT_A.mass);
      this.patchSliderMass();
      return;
    }
    // Written straight onto the joint. `assignBodyMass` is the one door for a
    // *body's* mass because a compound and its members have to keep telling one
    // story; a joint belongs to no compound, so there is no aggregate to keep
    // true and nothing for that door to do.
    slider.mass = value;
    this.mechanismService.updateMechanism(true);
    this.mechanismService.onMechUpdateState.next(2);
    this.patchSliderMass();
  }

  /** Mirror the sliding body's mass into the field, without re-firing it. */
  patchSliderMass(): void {
    const slider = this.sliderMassJoint;
    if (!slider) return;
    this.jointForm.patchValue({ sliderMass: this.formatMass(slider.mass) }, { emitEvent: false });
  }

  /**
   * Whether the drive on this joint is a translation rather than a rotation.
   *
   * Everything the Input Settings section says changes with the answer. A block
   * on a slot does not turn clockwise, and it does not have an RPM: the panel
   * was offering both, and the value in the box was not reaching the solver at
   * all, so a slider input always ran at one fixed speed however it was set.
   */
  get isSliderInput(): boolean {
    // A cylinder's slide is one of these: it is a prismatic joint, so its speed
    // is a translation — same unit, same field, same machinery.
    return this.activeSrv.objType === 'Joint' && this.selectedSlider !== undefined;
  }

  /**
   * What the Input Speed field's help says, in terms of what is being driven.
   *
   * The pair of directions is the table's, not a fourth spelling of it: a block
   * on a rail was told its speed could be made "negative" without ever being
   * told what the two directions are called, while the button underneath names
   * them.
   */
  get inputSpeedHelp(): string {
    const kind = this.inputDriveKind;
    if (kind === 'pin') return 'How fast this joint turns. Negative reverses it.';
    const choose = `Use the direction button to choose ${driveDirectionPair(kind)}.`;
    return kind === 'cylinder'
      ? `How fast the rod travels. ${choose}`
      : `How fast this block slides. ${choose}`;
  }

  /** Length per second, in whatever length unit the mechanism is drawn in. */
  get linearSpeedUnitOptions(): { value: string; label: string }[] {
    return [{ value: '0', label: this.linearSpeedUnitLabel }];
  }

  /** Whichever force unit the reader is currently reading in — one of three. */
  get forceUnitLabel(): string {
    return this.nup.unitLabel(this.settingsService.forceUnit.value);
  }

  /**
   * The body a selected force turns with, for the Reference frame choice.
   *
   * By the name the canvas tags it with rather than the link's own, which for a
   * bracket welded to a barrel mount is an id holding the buried inner end
   * (D14, S11) -- so the reader was offered a frame named after a joint the
   * drawing never shows.
   */
  get forceFrameOption(): string {
    const body = this.activeSrv.selectedForce?.link;
    return `Link (${body ? this.mechanismService.visibleBodyName(body) : ''})`;
  }

  /**
   * A stored force in the unit the reader picked.
   *
   * Magnitudes are held in the length system's own force unit — lbf under
   * English, newtons otherwise — and kilograms-force is a way of reading them
   * rather than a way of keeping them, so every force field converts at this
   * boundary and nowhere else.
   */
  private forceText(stored: number): string {
    return this.nup.formatStoredForce(
      stored,
      this.settingsService.lengthUnit.getValue(),
      this.settingsService.forceUnit.getValue()
    );
  }

  /** The same boundary the other way: typed in the reader's unit, kept in ours. */
  private parseForce(input: string): [boolean, number] {
    return this.nup.parseStoredForce(
      input,
      this.settingsService.lengthUnit.getValue(),
      this.settingsService.forceUnit.getValue()
    );
  }

  /** A translation's speed has exactly one unit — shown as plain text, no picker. */
  get linearSpeedUnitLabel(): string {
    const unit = this.settingsService.lengthUnit.value;
    return unit === LengthUnit.INCH ? 'in/s' : unit === LengthUnit.METER ? 'm/s' : 'cm/s';
  }

  /**
   * Which way *this* drive is set, read off the joint rather than off
   * `isInputCW` — that setting only mirrors the machine whose speed was set
   * last, so on a drawing holding several it described whichever one the reader
   * had touched most recently rather than the one in front of them.
   */
  private get drivenClockwise(): boolean {
    return turnsClockwise(this.mechanismService.driveSpeedOf(this.drivenJoint));
  }

  /**
   * Which way the drive sets off, said in the terms that drive has (§5.5).
   *
   * The words themselves are `drive-direction.ts`'s, so this button, the
   * transport's note and every readiness fact cannot drift apart again. What is
   * decided here is only *which kind of drive this is*; the table says what its
   * two directions are called, and the label form adds "along slot" where the
   * slot is the only thing "forward" could be measured against.
   */
  get inputDirectionLabel(): string {
    // Toward the two ends of the stroke *Starts at* measures along, for a
    // cylinder; along the slot whose angle is shown right above this, for a
    // bare block.
    return driveDirectionLabel(this.inputDriveKind, this.drivenClockwise);
  }

  /** A pin, a cylinder or a bare slider — the three that have different words. */
  private get inputDriveKind(): DriveKind {
    return driveKindOf(this.isSliderInput, this.sealCylinder !== undefined);
  }

  /** The glyph beside the word, from the same table so the two agree. */
  get inputDirectionIcon(): string {
    return driveDirectionIcon(this.inputDriveKind, this.drivenClockwise);
  }

  /**
   * What the Joint Type choice draws for the selected joint: its type, the
   * glyph set Grounded picks, each type it cannot take with the model's reason,
   * and whether the chosen one has nowhere to slide.
   */
  get jointTypeChoice(): JointTypeChoice | undefined {
    const joint = this.activeSrv.selectedJoint;
    if (!(joint instanceof RealJoint)) return undefined;
    const choice = this.jointTypes.choiceFor(joint);
    const why = this.structureReason();
    const guided = this.tutorialReason();
    const target = guided ? this.tutorialTypeIndex() : -1;
    if (guided) {
      const disabledAt = choice.labels.flatMap((_, index) =>
        index === target || index === choice.chosen ? [] : [index]
      );
      return {
        ...choice,
        disabledAt: [...new Set([...disabledAt, ...choice.disabledAt])],
        reasons: choice.reasons.map(
          (reason, index) => reason ?? (disabledAt.includes(index) ? guided : undefined)
        ),
      };
    }
    if (!why) return choice;
    // Every other value grayed with the menu's reason, held so the control is
    // handed the same arrays on every pass rather than measuring again.
    if (this.refusedChoice?.from !== choice || this.refusedChoice.why !== why) {
      const reasons = choice.reasons.map((reason, index) =>
        index === choice.chosen ? reason : why
      );
      const disabledAt = choice.labels.flatMap((_, index) =>
        index === choice.chosen ? [] : [index]
      );
      this.refusedChoice = { from: choice, why, choice: { ...choice, reasons, disabledAt } };
    }
    return this.refusedChoice.choice;
  }

  private refusedChoice?: { from: JointTypeChoice; why: string; choice: JointTypeChoice };

  /**
   * Make the selected joint the type chosen: one press, one edit, whatever the
   * block and the weld underneath it have to do (`JointTypeService.set`).
   */
  setJointType(index: number): void {
    const joint = this.activeSrv.selectedJoint;
    const type = JOINT_TYPES[index];
    if (!(joint instanceof RealJoint) || !type || this.structureRefused()) return;
    if (this.tutorialReason() && this.tutorialTypeIndex() !== index) return;
    this.jointTypes.set(joint, type);
    this.mechanismService.onMechUpdateState.next(2);
    // The type decides which rows the panel has -- Slider Angle, Mass
    // Settings -- and what they read, so the form is patched again.
    this.activeSrv.fakeUpdateSelectedObj();
    if (this.viewport.isPhone() && this.jointTypeChoice?.invalid) {
      requestAnimationFrame(() => {
        if (this.activeSrv.selectedJoint?.id !== joint.id) return;
        document
          .querySelector('.panel.sheet #editWrapper segmented-block + app-panel-notice')
          ?.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  disableAndEnableLinkFields(): void {
    if (this.activeSrv.selectedLink) {
      if (this.activeSrv.selectedLink.joints.length > 2) {
        this.linkForm.get('angle')?.disable({ emitEvent: false });
        this.linkForm.get('length')?.disable({ emitEvent: false });
      } else {
        this.linkForm.get('angle')?.enable({ emitEvent: false });
        this.linkForm.get('length')?.enable({ emitEvent: false });
      }
    }
  }

  /**
   * Why the selected joint has no Grounded row, or nothing when it has one.
   *
   * Quoted from the permission model rather than asked again here, so the row
   * the menu grays and the row this panel leaves out are one rule: a cylinder
   * is bolted to the world at the joints at its two ends, never at the slide
   * in the middle of it (D9).
   */
  get groundRefused(): boolean {
    return this.gridUtils.groundRefusal(this.activeSrv.selectedJoint) !== undefined;
  }

  /**
   * The joints the center-of-mass frame may be held against: the body's own,
   * less the one a cylinder derives.
   *
   * N has no marker and no hitbox, so it is no more an anchor a reader can
   * choose than it is a letter they can read (D14, S11).
   */
  get comFrameJoints(): Joint[] {
    return this.mechanismService.visibleJoints(this.activeSrv.selectedLink?.joints ?? []);
  }

  /** The noun the selected body's title is headed with: Barrel, Rod or Link (S10). */
  get bodyNoun(): string {
    return bodyLabelParts(
      this.activeSrv.selectedLink,
      this.selectedCylinder,
      this.mechanismService.sealedStructures()
    ).noun;
  }

  /**
   * The name beside it: a member's two ends, and otherwise the body's own
   * visible name.
   *
   * It answered for a member alone and left a plain link to the title block's
   * fallback, which reads the link's stored `name` -- and that is its id, which
   * holds the cylinder's buried inner end wherever a barrel mount has been
   * welded. A bracket came out headed `Edit Link AA1D` over a canvas showing
   * two joints. One answer for every body instead, and the Rename field
   * pre-fills from it.
   */
  get bodyName(): string {
    return bodyLabelParts(
      this.activeSrv.selectedLink,
      this.selectedCylinder,
      this.mechanismService.sealedStructures()
    ).name;
  }

  /** What the Length row's help says on a member, where "two joints" names one nobody sees. */
  get memberLengthHelp(): string | undefined {
    const sealed = this.selectedCylinder;
    if (sealed) {
      return this.activeSrv.selectedLink === sealed.barrel
        ? 'How long the barrel is. The stroke, and where the rod starts in it, follow.'
        : 'How long the rod is. The joint at its far end moves.';
    }
    if (this.activeSrv.selectedLink?.joints.length === 2) {
      return 'Distance between this link’s two joints. Lock a joint to keep that end fixed while the other end moves.';
    }
    return undefined;
  }

  /** And the Angle row's: one bearing for the whole part, not this member's own (D10). */
  get memberAngleHelp(): string | undefined {
    if (this.selectedCylinder) return 'The direction the cylinder points, joint to joint.';
    if (this.activeSrv.selectedLink?.joints.length === 2) {
      return 'Angle of this link from horizontal. Lock a joint to keep that end fixed while the other end moves.';
    }
    return undefined;
  }

  onChanges(): void {
    this.onDestroySubscriptions.push(
      this.settingsService.angleUnit.subscribe((val) => {
        this.activeSrv.fakeUpdateSelectedObj();
      })
    );

    // A mass unit picked in Settings while a link is open re-reads its mass
    // and inertia in the new unit; skip the replay of the value it opened with.
    this.onDestroySubscriptions.push(
      this.settingsService.massUnit.pipe(skip(1)).subscribe(() => {
        this.activeSrv.fakeUpdateSelectedObj();
      })
    );

    this.onDestroySubscriptions.push(
      this.activeSrv.onActiveObjChange.subscribe((val) => {
        this.disableAndEnableLinkFields();
        clearTimeout(this.pendingFieldSync);
        this.pendingFieldSync = setTimeout(() => {
          this.pendingFieldSync = undefined;
          this.disableAndEnableJointFields();
        });
      })
    );

    this.onDestroySubscriptions.push(
      this.jointForm.controls['sliderMass'].valueChanges.subscribe((val) => {
        if (this.panelIsFrozen()) return;
        this.commitSliderMass(val ?? '');
      })
    );

    for (const axis of ['xPos', 'yPos'] as const) {
      this.onDestroySubscriptions.push(
        this.jointForm.controls[axis].valueChanges.subscribe((val) => {
          if (this.editingRefused()) return;
          const joint = this.activeSrv.selectedJoint;
          const unit = this.settingsService.lengthUnit.getValue();
          const [valid, value] = this.nup.parseModelLengthString(val ?? '', unit);
          if (valid) {
            const beforeX = joint.x;
            const beforeY = joint.y;
            // heldBars measures its constraints from the current endpoints.
            // Pass the goal separately so the old length and angle survive.
            const goal = axis === 'xPos' ? new Coord(value, joint.y) : new Coord(joint.x, value);
            this.gridUtils.dragJoint(joint, goal);
            if (this.gridUtils.lastHoldRefusal) {
              this.refuseTypedValue('position');
            }
            if (Math.hypot(joint.x - beforeX, joint.y - beforeY) > 1e-9) {
              this.mechanismService.onMechUpdateState.next(2);
              this.mechanismService.save();
            }
          } else {
            this.notify.refusal('value.length', NOT_A.length);
          }
          // A hold may have moved both coordinates or refused the request.
          this.jointForm.patchValue(
            {
              xPos: this.nup.formatModelLength(joint.x, unit),
              yPos: this.nup.formatModelLength(joint.y, unit),
            },
            { emitEvent: false }
          );
        })
      );
    }

    this.onDestroySubscriptions.push(
      this.jointForm.controls['prisAngle'].valueChanges.subscribe((val) => {
        if (this.editingRefused()) return;
        // Enabling and disabling this control emits (see
        // disableAndEnableJointFields), and a disabled control's emission is
        // not a reader typing an angle. Handled as one, grounding a slider's
        // pin wrote the angle it already had and minted two history entries
        // beside the toggle's own -- so one Undo took back none of it.
        if (this.jointForm.controls['prisAngle'].disabled) return;
        const [success, value] = this.nup.parseAngleString(
          val!,
          this.settingsService.angleUnit.getValue()
        );
        if (!this.activeSrv.selectedJoint) return;
        const slider = this.selectedSlider;
        if (!slider) return;
        // A cylinder's slide states the part's one bearing rather than its own
        // slot's (D10): typing it turns A–N–S–B about the slide, or about a
        // grounded end joint, and is refused when both ends are grounded. The
        // Barrel's and the Rod's Angle fields read the same number after it,
        // because all three are this one.
        const sealed = this.sealCylinder;
        if (sealed) {
          if (val !== this.cylinderAngleLabel(sealed)) {
            if (!success) this.notify.refusal('value.angle', NOT_A.angle);
            else {
              this.afterCylinderEdit(
                sealed,
                this.gridUtils.setCylinderAngle(
                  sealed,
                  this.nup.convertAngle(
                    value,
                    this.settingsService.angleUnit.getValue(),
                    AngleUnit.RADIAN
                  )
                )
              );
            }
            this.patchSlideFields(sealed);
          }
          return;
        }
        // Nor is the angle it already has, as this panel shows it: the control
        // is patched with the angle rounded for display, and re-parsing that
        // is not the same number as the radians on the joint.
        const shown = this.nup.formatValueAndUnit(
          this.nup.convertAngle(
            this.selectedSlider?.angle_rad ?? 0,
            AngleUnit.RADIAN,
            this.settingsService.angleUnit.getValue()
          ),
          this.settingsService.angleUnit.getValue()
        );
        if (val === shown) return;
        if (!success) {
          this.notify.refusal('value.angle', NOT_A.angle);
          // Two things had to be true for this to recurse until the stack ran
          // out, and both were: the angle was read off the *pin*, which has no
          // angle_rad, so the field was restored to the string "NaN"; and the
          // restore emitted, so the handler ran again on its own unparseable
          // output. Neither is new -- both predate this branch -- but the angle
          // field is a Phase 4 surface now, so they are fixed here.
          this.jointForm.patchValue(
            {
              prisAngle: this.nup
                .convertAngle(
                  this.selectedSlider?.angle_rad ?? 0,
                  AngleUnit.RADIAN,
                  this.settingsService.angleUnit.getValue()
                )
                .toFixed(0)
                .toString(),
            },
            { emitEvent: false }
          );
        } else {
          slider.angle_rad = this.nup.convertAngle(
            value,
            this.settingsService.angleUnit.getValue(),
            AngleUnit.RADIAN
          );
          this.jointForm.patchValue(
            {
              prisAngle: this.nup.formatValueAndUnit(
                value,
                this.settingsService.angleUnit.getValue()
              ),
            },
            { emitEvent: false }
          );
          this.mechanismService.updateMechanism();
          this.mechanismService.onMechUpdateState.next(2);
          // One committed edit, one undo step, exactly as the position fields
          // above: `updateMechanism` does not save on its own, so without this
          // Undo took back the slot angle *and* whatever was done before it.
          this.mechanismService.save();
        }
      })
    );

    // *Starts at*, the slide's own field: where the rod begins its cycle, as a
    // share of the stroke (D11). Percent alone -- the length it used to offer
    // beside it was the mount-to-mount span, which the barrel's and the rod's
    // own Length fields now say between them.
    this.onDestroySubscriptions.push(
      this.jointForm.controls['cylinderStart'].valueChanges.subscribe((val) => {
        if (this.editingRefused()) return;
        const sealed = this.sealCylinder;
        if (!sealed) return;
        // A blank field is not 0%. `Number('')` is zero, so emptying the box
        // and tabbing away would retract the rod to its stop -- an edit nobody
        // asked for, made out of an absence.
        const typed = String(val ?? '')
          .replace('%', '')
          .trim();
        const asked = Number(typed);
        if (typed !== '' && Number.isFinite(asked)) {
          // Outside its own travel there is nowhere further to go, so the ends
          // are what an out-of-range number means.
          const held = Math.min(Math.max(asked / 100, 0), 1);
          this.afterCylinderEdit(sealed, this.gridUtils.setCylinderStart(sealed, held));
        }
        this.patchSlideFields(sealed);
      })
    );

    this.onDestroySubscriptions.push(
      this.jointForm.controls['ground'].valueChanges.subscribe((val) => {
        if (this.structureRefused() || this.groundLockedByTutorial()) return;
        const joint = this.activeSrv.selectedJoint;
        const grounded = this.gridUtils.getGround(this.mechanismService.sliderFor(joint) ?? joint);
        if (val === (grounded === true)) return;
        // Through the service rather than straight onto the joint. A slider is
        // selected by its pin, and the pin's own ground flag is not the slot's
        // -- writing it here grounded the pin and left the guide floating, with
        // no reconcile and no undo entry. toggleGround resolves the pair.
        this.mechanismService.toggleGround();
        this.mechanismService.onMechUpdateState.next(2);
      })
    );

    // URL restore and undo rewrite the speed behind the panel's back; mirror it
    // back into the field so an open Input Settings section stays truthful. The
    // direction button reads its state directly, so it needs no subscription.
    this.onDestroySubscriptions.push(
      this.settingsService.inputSpeed.subscribe(() => this.syncInputSettingsFields())
    );
    this.onDestroySubscriptions.push(
      this.settingsService.linearInputSpeed.subscribe(() => this.syncInputSettingsFields())
    );

    this.onDestroySubscriptions.push(
      this.jointForm.controls['inputSpeed'].valueChanges.subscribe((val) => {
        // The unit comes from the picker beside the field, never from the text, so
        // this reads as a plain number rather than going through the unit parser.
        const typed = Number(String(val ?? '').trim());
        // A rejected value changes nothing, so it must not mint an undo entry.
        if (Number.isFinite(typed) && typed !== 0) {
          const joint = this.drivenJoint;
          const magnitude = this.isSliderInput
            ? Math.abs(typed)
            : this.nup.convertAngularVelocity(
                Math.abs(typed),
                this.settingsService.inputSpeedUnit.value,
                AngularVelocityUnit.RPM
              );
          // The field carries magnitude; a minus sign reads as "the other way",
          // so -20 becomes 20 with the direction flipped.
          const wasClockwise = turnsClockwise(this.mechanismService.driveSpeedOf(joint));
          const clockwise = typed < 0 ? !wasClockwise : wasClockwise;
          if (joint) {
            this.mechanismService.setDriveSpeed(joint, speedTurning(clockwise, magnitude));
          } else if (this.isSliderInput) {
            this.settingsService.linearInputSpeed.next(magnitude);
            this.settingsService.isInputCW.next(clockwise);
          } else {
            this.settingsService.inputSpeed.next(magnitude);
            this.settingsService.isInputCW.next(clockwise);
          }
          this.mechanismService.updateMechanism(true);
        } else {
          this.notify.refusal(
            'input.speed',
            'Input Speed must be a nonzero number. Use Pause to stop the animation.'
          );
        }
        this.patchInputSpeedField();
      })
    );

    this.onDestroySubscriptions.push(
      this.jointForm.controls['inputSpeedUnit'].valueChanges.subscribe((val) => {
        // Changing the unit re-expresses the same speed; it does not alter it.
        this.settingsService.inputSpeedUnit.next(INPUT_SPEED_UNITS[Number(val)].unit);
        this.patchInputSpeedField();
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['length'].valueChanges.subscribe((val) => {
        const [success, value] = this.nup.parseModelLengthString(
          val!,
          this.settingsService.lengthUnit.getValue()
        );
        // Zero is a bar collapsed onto a point and a negative one is a bar
        // with a sign the geometry cannot carry -- both used to be taken
        // silently, the second stored as its own absolute value while the
        // field went on showing the minus.
        if (!success || value <= 0) {
          this.notify.refusal('value.length', success ? NOT_A.positiveLength : NOT_A.length);
          this.patchLinkSize();
        } else if (this.selectedCylinder) {
          // A member's own length (S3): the barrel's moves its buried end and
          // the stroke with it, the rod's moves the joint at its far end.
          this.commitMemberLength(this.selectedCylinder, value);
        } else {
          // Near a lock the number is a constraint to solve, not an end to
          // move; the solver says whether it can be true at all.
          const solved = this.gridUtils.setBarValue(this.activeSrv.selectedLink, 'length', value);
          if (solved === 'refused') {
            this.refuseTypedValue('length');
            this.patchLinkLength();
            return;
          }
          if (solved === 'unheld') {
            this.activeSrv.selectedLink.length = value;
            this.resolveNewLink();
          }
          this.mechanismService.onMechUpdateState.next(2);
          // One committed edit, one undo step. Some fields in this panel
          // reached `updateMechanism(true)` and entered the history; the ones
          // that re-pose through a drag did not, so typing a coordinate and
          // pressing Undo took back the gesture before it -- on a freshly
          // opened template, the template.
          this.mechanismService.save();
          this.linkForm.patchValue(
            {
              length: this.nup.formatModelLength(value, this.settingsService.lengthUnit.getValue()),
            },
            { emitEvent: false }
          );
        }
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['angle'].valueChanges.subscribe((val) => {
        const [success, value] = this.nup.parseAngleString(
          val!,
          this.settingsService.angleUnit.getValue()
        );
        const radians = success
          ? this.nup.convertAngle(
              value,
              this.settingsService.angleUnit.getValue(),
              AngleUnit.RADIAN
            )
          : 0;
        if (!success) {
          this.notify.refusal('value.angle', NOT_A.angle);
          this.patchLinkSize();
        } else if (this.selectedCylinder) {
          // One bearing for the whole part (D10), so the Rod's field and the
          // slide's Slider Angle read this the moment it lands.
          this.commitMemberAngle(this.selectedCylinder, radians);
        } else {
          const solved = this.gridUtils.setBarValue(this.activeSrv.selectedLink, 'angle', radians);
          if (solved === 'refused') {
            this.refuseTypedValue('angle');
            this.patchLinkAngle();
            return;
          }
          if (solved === 'unheld') {
            this.activeSrv.selectedLink.angleRad = radians;
            this.resolveNewLink();
          }
          this.mechanismService.onMechUpdateState.next(2);
          // One committed edit, one undo step. Some fields in this panel
          // reached `updateMechanism(true)` and entered the history; the ones
          // that re-pose through a drag did not, so typing a coordinate and
          // pressing Undo took back the gesture before it -- on a freshly
          // opened template, the template.
          this.mechanismService.save();
          this.linkForm.patchValue(
            {
              angle: this.nup.formatValueAndUnit(value, this.settingsService.angleUnit.getValue()),
            },
            { emitEvent: false }
          );
        }
        this.activeSrv.fakeUpdateSelectedObj();
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['mass'].valueChanges.subscribe((val) => {
        const [success, value] = this.parseMass(val ?? '');
        if (!success || value < 0) {
          this.notify.refusal('value.mass', success ? NOT_A.nonNegativeMass : NOT_A.mass);
          this.linkForm.patchValue(
            { mass: this.formatMass(this.activeSrv.selectedLink.mass) },
            { emitEvent: false }
          );
          return;
        }
        if (!this.mechanismService.assignBodyMass(this.activeSrv.selectedLink, value)) return;
        this.syncMassDependents();
        this.mechanismService.updateMechanism(true);
        this.mechanismService.onMechUpdateState.next(2);
        this.linkForm.patchValue({ mass: this.formatMass(value) }, { emitEvent: false });
        // An auto moment of inertia follows the mass it belongs to; show what
        // the rebuild just derived rather than the number from before it.
        this.refreshDerivedMassFields();
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['massMoI'].valueChanges.subscribe((val) => {
        // A member's inertia follows its shape and has no field (decision S14).
        if (this.memberMassDerived()) return;
        // Typed in the display unit (the reader's mass times length squared),
        // stored in the unit the solver and every URL are written against.
        const [success, value] = this.nup.parseStoredInertia(
          val ?? '',
          this.settingsService.lengthUnit.getValue(),
          this.settingsService.massUnit.getValue()
        );
        if (!success || value < 0 || !(this.activeSrv.selectedLink.mass > 0)) {
          if (!success || value < 0) this.notify.refusal('value.inertia', NOT_A.momentOfInertia);
          this.refreshDerivedMassFields();
          return;
        }
        this.activeSrv.selectedLink.massMoI = value;
        this.activeSrv.selectedLink.moiIsCustom = true;
        this.mechanismService.updateMechanism(true);
        this.mechanismService.onMechUpdateState.next(2);
        this.refreshDerivedMassFields();
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['comX'].valueChanges.subscribe((val) => {
        this.updateLinkCenterOfMass('x', val);
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['comY'].valueChanges.subscribe((val) => {
        this.updateLinkCenterOfMass('y', val);
      })
    );

    this.onDestroySubscriptions.push(
      this.linkForm.controls['drawAsDisc'].valueChanges.subscribe((wanted) => {
        // The switch says what the link should be drawn as; the service owns
        // the flip. Pressed to a state the link is already in there is nothing
        // to do, which is what a programmatic sync looks like from here.
        if (wanted === this.drawnAsDisc()) return;
        if (!this.canDrawAsDisc()) {
          this.linkForm.patchValue({ drawAsDisc: this.drawnAsDisc() }, { emitEvent: false });
          return;
        }
        this.mechanismService.toggleLinkCircular();
        this.linkForm.patchValue({ drawAsDisc: this.drawnAsDisc() }, { emitEvent: false });
      })
    );

    this.onDestroySubscriptions.push(
      this.forceForm.controls['magnitude'].valueChanges.subscribe((val) => {
        const [success, value] = this.parseForce(val!);
        if (!success || value < 0) {
          this.notify.refusal(
            'value.force',
            success
              ? 'Force magnitude must be zero or greater. Change the angle to reverse its direction.'
              : NOT_A.force
          );
          // The stored value in the unit the field shows, and quietly: a
          // refusal that emits runs the parser over its own restore.
          this.forceForm.patchValue(
            { magnitude: this.forceText(this.activeSrv.selectedForce.mag) },
            { emitEvent: false }
          );
        } else {
          const force = this.activeSrv.selectedForce;
          if (!this.mechanismService.editForcesAtPose([force], () => force.setMagnitude(value))) {
            force.setMagnitude(value);
            this.mechanismService.updateMechanism(true);
            this.mechanismService.onMechUpdateState.next(2);
          }
          this.forceForm.patchValue(
            {
              magnitude: this.forceText(this.activeSrv.selectedForce.mag),
            },
            { emitEvent: false }
          );
        }
      })
    );

    this.onDestroySubscriptions.push(
      this.forceForm.controls['angle'].valueChanges.subscribe((val) => {
        const [success, value] = this.nup.parseAngleString(
          val!,
          this.settingsService.angleUnit.getValue()
        );
        if (!success) {
          this.notify.refusal('value.angle', NOT_A.angle);
          // Put back what the force actually points at, in the unit this field
          // is read in, and without waking this handler again. It used to write
          // the raw radians as a bare number *and* emit -- so refusing "zzz" on
          // a force pointing straight down fed "-1.57" back through the parser,
          // which read it as -1.57 *degrees* and swung the arrow to horizontal.
          // The refusal did the edit it was refusing.
          this.forceForm.patchValue(
            {
              angle: this.nup.formatValueAndUnit(
                this.nup.convertAngle(
                  forceFrameDirection(this.activeSrv.selectedForce),
                  AngleUnit.RADIAN,
                  this.settingsService.angleUnit.getValue()
                ),
                this.settingsService.angleUnit.getValue()
              ),
            },
            { emitEvent: false }
          );
        } else {
          //Always convert to Radian since Force.angle is in Radian
          this.activeSrv.selectedForce.setDirectionRadians(
            this.nup.convertAngle(
              value,
              this.settingsService.angleUnit.getValue(),
              AngleUnit.RADIAN
            ) + forceFrameAngle(this.activeSrv.selectedForce)
          );
          this.mechanismService.updateMechanism(true);
          this.mechanismService.onMechUpdateState.next(2);
          this.forceForm.patchValue(
            {
              angle: this.nup.formatValueAndUnit(value, this.settingsService.angleUnit.getValue()),
            },
            { emitEvent: false }
          );
        }
        this.activeSrv.fakeUpdateSelectedObj();
      })
    );

    this.onDestroySubscriptions.push(
      this.forceForm.controls['xComp'].valueChanges.subscribe((val) => {
        const [success, value] = this.parseForce(val!);
        if (!success) {
          this.notify.refusal('value.force', NOT_A.force);
          // The stored value in the unit the field shows, and quietly: a
          // refusal that emits runs the parser over its own restore.
          this.forceForm.patchValue(
            { xComp: this.forceText(this.activeSrv.selectedForce.xComp) },
            { emitEvent: false }
          );
        } else {
          this.activeSrv.selectedForce.setComponents(value, this.activeSrv.selectedForce.yComp);
          this.mechanismService.updateMechanism(true);
          this.mechanismService.onMechUpdateState.next(2);
          this.forceForm.patchValue(
            {
              xComp: this.forceText(value),
            },
            { emitEvent: false }
          );
        }
      })
    );

    this.onDestroySubscriptions.push(
      this.forceForm.controls['yComp'].valueChanges.subscribe((val) => {
        const [success, value] = this.parseForce(val!);
        if (!success) {
          this.notify.refusal('value.force', NOT_A.force);
          // The stored value in the unit the field shows, and quietly: a
          // refusal that emits runs the parser over its own restore.
          this.forceForm.patchValue(
            { yComp: this.forceText(this.activeSrv.selectedForce.yComp) },
            { emitEvent: false }
          );
        } else {
          this.activeSrv.selectedForce.setComponents(this.activeSrv.selectedForce.xComp, value);
          this.mechanismService.updateMechanism(true);
          this.mechanismService.onMechUpdateState.next(2);
          this.forceForm.patchValue(
            {
              yComp: this.forceText(value),
            },
            { emitEvent: false }
          );
        }
      })
    );

    this.onDestroySubscriptions.push(
      this.forceForm.controls['isGlobal'].valueChanges.subscribe((val) => {
        if (this.editingRefused()) {
          return;
        }
        this.mechanismService.changeForceLocal();
        this.activeSrv.fakeUpdateSelectedObj();
      })
    );

    // The three lengths behave alike, so they are wired alike. Nothing here
    // calls updateMechanism or save: moving a picture is not an edit to the
    // linkage, and putting it in the undo history would mean Undo silently
    // re-posing the machine because the user nudged the underlay.
    (['centerX', 'centerY', 'width'] as const).forEach((field) => {
      this.onDestroySubscriptions.push(
        this.backgroundImageForm.controls[field].valueChanges.subscribe((val) => {
          this.commitBackgroundImageLength(field, val);
        })
      );
    });

    this.onDestroySubscriptions.push(
      this.backgroundImageForm.controls['rotation'].valueChanges.subscribe((val) => {
        if (!this.bgImage.image()) return;
        const [ok, value] = this.nup.parseAngleString(
          val ?? '',
          this.settingsService.angleUnit.getValue()
        );
        if (!ok) {
          this.notify.refusal('value.angle', NOT_A.angle);
        } else {
          this.bgImage.place({
            rotationRad: this.nup.convertAngle(
              value,
              this.settingsService.angleUnit.getValue(),
              AngleUnit.RADIAN
            ),
          });
        }
        this.patchBackgroundImageForm();
      })
    );

    this.onDestroySubscriptions.push(
      this.backgroundImageForm.controls['opacity'].valueChanges.subscribe((val) => {
        if (!this.bgImage.image()) return;
        const typed = (val ?? '').replace('%', '').trim();
        const percent = Number(typed);
        // Emptiness is not zero. Number('') is 0, so a blank field silently
        // turned the picture invisible -- and then the panel reported 0% as
        // though that had been asked for.
        if (typed === '' || !Number.isFinite(percent) || percent < 0 || percent > 100) {
          this.notify.refusal('bgImage.opacity', 'Opacity must be a number from 0 to 100.');
        } else {
          this.bgImage.place({ opacity: percent / 100 });
        }
        this.patchBackgroundImageForm();
      })
    );

    this.onDestroySubscriptions.push(
      this.activeSrv.onActiveObjChange.subscribe((newObjType: string) => {
        if (newObjType == 'Joint') {
          // A new joint, or the same one after a weld or an unweld changed
          // which bars it is measured along: the rows are rebuilt either way,
          // or a typed length went through the row kind from before the weld.
          // Compared by object, not by id: an undo rebuilds every joint and bar
          // under the same ids, and rows kept from before it type into parts
          // that are no longer in the drawing.
          if (
            this.currentlyOpenJointID != this.activeSrv.selectedJoint.id ||
            this.shownDistanceJoint !== this.activeSrv.selectedJoint ||
            !this.sameDistanceRows(this.getOtherJointsInLink(this.activeSrv.selectedJoint))
          ) {
            this.listOfOtherJoints = [];
            setTimeout(() => {
              this.reloadOtherJointForm();
              this.listOfOtherJoints.forEach((joint, i) => {
                this.setFormDistAndAngle(this.activeSrv.selectedJoint, joint, i);
              });
            });
          }

          this.listOfOtherJoints.forEach((joint, i) => {
            this.setFormDistAndAngle(this.activeSrv.selectedJoint, joint, i);
          });
          this.currentlyOpenJointID = this.activeSrv.selectedJoint.id;

          const angleTemp_rad = this.selectedSlider?.angle_rad ?? 0;
          this.jointForm.patchValue(
            {
              xPos: this.nup.formatModelLength(
                this.activeSrv.selectedJoint.x,
                this.settingsService.lengthUnit.getValue()
              ),
              yPos: this.nup.formatModelLength(
                this.activeSrv.selectedJoint.y,
                this.settingsService.lengthUnit.getValue()
              ),
              prisAngle: this.nup.formatValueAndUnit(
                this.nup.convertAngle(
                  angleTemp_rad,
                  AngleUnit.RADIAN,
                  this.settingsService.angleUnit.getValue()
                ),
                this.settingsService.angleUnit.getValue()
              ),
              // A slider's ground lives on its PrisJoint, not on the pin the
              // panel selected, so reading the pin shows every grounded guide
              // as ungrounded.
              ground: this.selectedSlider?.ground ?? this.activeSrv.selectedJoint.ground,
              sliderMass: this.sliderMassJoint ? this.formatMass(this.sliderMassJoint.mass) : '',
            },
            { emitEvent: false }
          );
          // A cylinder's slide overwrites both of those: its Slider Angle is
          // the part's one bearing rather than its own slot's, and *Starts at*
          // is the only field on this panel that reads off the whole assembly.
          const sealed = this.sealCylinder;
          if (sealed) this.patchSlideFields(sealed);
          this.syncInputSettingsFields();

          this.disableAndEnableLinkFields();
          setTimeout(() => {
            this.disableAndEnableJointFields();
          });
        } else if (newObjType == 'Link') {
          this.currentlyOpenJointID = '';
          this.patchLinkSize();
          this.linkForm.patchValue(
            {
              mass: this.formatMass(this.activeSrv.selectedLink.mass),
              drawAsDisc: this.drawnAsDisc(),
            },
            { emitEvent: false }
          );
          this.refreshDerivedMassFields();
          this.syncMassDependents();
        } else if (newObjType == 'Force') {
          this.currentlyOpenJointID = '';
          this.forceForm.patchValue(
            {
              magnitude: this.forceText(this.activeSrv.selectedForce.mag),
              angle: this.nup.formatValueAndUnit(
                this.nup.convertAngle(
                  forceFrameDirection(this.activeSrv.selectedForce),
                  AngleUnit.RADIAN,
                  this.settingsService.angleUnit.getValue()
                ),
                this.settingsService.angleUnit.getValue()
              ),
              xComp: this.forceText(this.activeSrv.selectedForce.xComp),
              yComp: this.forceText(this.activeSrv.selectedForce.yComp),
              isGlobal: this.activeSrv.selectedForce.local ? '0' : '1',
            },
            { emitEvent: false }
          );
        } else if (newObjType == 'BackgroundImage') {
          this.currentlyOpenJointID = '';
          this.patchBackgroundImageForm();
        } else {
          this.currentlyOpenJointID = '';
        }
      })
    );
  }

  /**
   * Whether the selected link is on the canvas as a disc right now.
   *
   * Not the same question as "was it asked to be one": the choice is kept
   * through a ground being removed, so that putting the ground back brings the
   * disc back rather than making someone ask twice. In between, the link is
   * drawn as a bar, and everything a person can see about it should agree.
   */
  drawnAsDisc(): boolean {
    const link = this.activeSrv.selectedLink;
    return !!link?.isCircle && this.canDrawAsDisc();
  }

  /**
   * Whether this body may be drawn as a disc at all.
   *
   * A cylinder's member never may, whatever its own two joints look like: the
   * part is drawn by one skin from end to end, and a barrel bolted to the frame
   * at its mount otherwise passes the link's own test and offers a switch that
   * the skin would ignore. Shown grayed rather than hidden (D12), with the
   * reason on the row.
   */
  canDrawAsDisc(): boolean {
    return !this.selectedCylinder && this.activeSrv.selectedLink?.canBeCircular() === true;
  }

  /** Why Draw as a Disc is unavailable, in terms of this particular body. */
  whyNotCircular(): string {
    if (this.selectedCylinder) {
      return (
        'A disc is centered on a fixed pin. This is part of a cylinder, which slides along its ' +
        'own axis rather than rotating around a pin.'
      );
    }
    const link = this.activeSrv.selectedLink;
    const grounded = link.joints.filter(
      (joint) => joint instanceof RealJoint && joint.ground && !(joint instanceof PrisJoint)
    );
    const held = link.isCircle ? 'Drawn as a bar: a' : 'A';
    if (link.subset.length > 0) {
      return (
        `${held} disc is centered on a fixed pin. This compound link is welded across multiple ` +
        'links, so it can’t be drawn as a single disc.'
      );
    }
    if (grounded.length === 0) {
      return (
        `${held} disc requires a fixed pin, and this link has no ground joint. ` +
        'Ground one of its joints to draw it as a disc.'
      );
    }
    if (grounded.length > 1) {
      return (
        `${held} disc requires a single fixed pin, and this link is grounded at ` +
        `${grounded.length} joints, so it cannot rotate around any of them.`
      );
    }
    return (
      `${held} disc requires a fixed revolute pin; this link’s grounded joint is a slider, ` +
      'which anchors a slot rather than a pivot.'
    );
  }

  /**
   * The frame the Center of Mass is both typed in and held against, read off
   * the selected link rather than remembered here — it is the link's property,
   * so selecting another link shows that link's answer and a reloaded drawing
   * shows the one it was saved with.
   */
  get comFrame(): string {
    const anchor = this.activeSrv.selectedLink?.comAnchor ?? 'centroid';
    if (anchor === 'grid' || anchor === 'centroid') return anchor;
    return 'joint:' + anchor.joint;
  }

  setComFrame(frame: string): void {
    const link = this.activeSrv.selectedLink;
    if (!link) return;
    link.comAnchor =
      frame === 'grid'
        ? 'grid'
        : frame.startsWith('joint:')
          ? { joint: frame.slice('joint:'.length) }
          : 'centroid';
    // Re-read the offsets against the new anchor before anything moves, so
    // choosing a frame re-describes where the point already is instead of
    // moving it there.
    link.captureComOffset();
    this.mechanismService.updateMechanism(true);
    this.refreshDerivedMassFields();
  }

  /** Where the chosen frame's zero sits, in model coordinates. */
  private comFrameOrigin(link: RealLink): { x: number; y: number } {
    if (this.comFrame === 'grid') return { x: 0, y: 0 };
    if (this.comFrame.startsWith('joint:')) {
      const id = this.comFrame.slice('joint:'.length);
      const joint = link.joints.find((candidate) => candidate.id === id);
      if (joint) return { x: joint.x, y: joint.y };
    }
    return derivedCenterOfMass(link);
  }

  // ---------------------------------------------------------------------------
  // Background image
  //
  // The one thing this panel edits that is not part of the mechanism: it never
  // touches MechanismService, never enters the undo history, and never reaches
  // the URL codec. Its numbers are ordinary lengths, so they go through the same
  // parser and the same length unit as every other length here.
  // ---------------------------------------------------------------------------

  /** Show the placement as it actually is, in the user's own units. */
  private patchBackgroundImageForm(): void {
    const image = this.bgImage.image();
    if (!image) return;
    const unit = this.settingsService.lengthUnit.getValue();
    this.backgroundImageForm.patchValue(
      {
        centerX: this.nup.formatModelLength(image.centerX, unit),
        centerY: this.nup.formatModelLength(image.centerY, unit),
        width: this.nup.formatModelLength(image.width, unit),
        rotation: this.nup.formatValueAndUnit(
          this.nup.convertAngle(
            image.rotationRad,
            AngleUnit.RADIAN,
            this.settingsService.angleUnit.getValue()
          ),
          this.settingsService.angleUnit.getValue()
        ),
        opacity: Math.round(image.opacity * 100).toString(),
      },
      { emitEvent: false }
    );
  }

  /**
   * Commit one length field, or put back the value that is still true.
   *
   * A width the picture cannot have is refused rather than silently rounded up
   * to the minimum: the number left in the field has to be the number that took
   * effect, or the panel is lying about where the picture is.
   */
  private commitBackgroundImageLength(
    field: 'centerX' | 'centerY' | 'width',
    raw: string | null
  ): void {
    if (!this.bgImage.image()) return;
    const [ok, value] = this.nup.parseModelLengthString(
      raw ?? '',
      this.settingsService.lengthUnit.getValue()
    );
    if (!ok) {
      this.notify.refusal('value.length', NOT_A.length);
    } else if (field === 'width' && value < MIN_WIDTH) {
      this.notify.refusal(
        'bgImage.width',
        `A background image has to be at least ${this.nup.formatModelLength(
          MIN_WIDTH,
          this.settingsService.lengthUnit.getValue()
        )} wide.`
      );
    } else {
      this.bgImage.place({ [field]: value });
    }
    // Either way the field is rewritten from the picture: a rejected entry goes
    // back to the truth, and an accepted one is reformatted.
    this.patchBackgroundImageForm();
  }

  saveBackgroundImage(): void {
    // The placement is already live -- every field commits on blur -- so this
    // closes the editor rather than writing anything. Leaving the picture
    // selected would keep its outline on the canvas over finished work.
    this.activeSrv.updateSelectedObj(null);
    this.notify.success('bgImage.saved', 'Background image placed.');
  }

  deleteBackgroundImage(): void {
    this.bgImage.remove();
    this.activeSrv.updateSelectedObj(null);
    this.notify.success('bgImage.removed', 'Background image removed.');
  }

  private updateLinkCenterOfMass(axis: 'x' | 'y', rawValue: string | null): void {
    // A member offers no such field (decision S14). The control still exists on
    // the form, and a form control nothing renders is exactly the kind of door
    // a later template change reopens by accident.
    if (this.memberMassDerived()) return;
    const [success, value] = this.nup.parseModelLengthString(
      rawValue ?? '',
      this.settingsService.lengthUnit.getValue()
    );
    const link = this.activeSrv.selectedLink;
    if (!success) {
      this.notify.refusal('value.length', NOT_A.length);
      this.refreshDerivedMassFields();
      return;
    }

    const origin = this.comFrameOrigin(link);
    const point = {
      x: axis === 'x' ? origin.x + value : link.CoM.x,
      y: axis === 'y' ? origin.y + value : link.CoM.y,
    };
    link.placeCustomCoM(point);
    this.mechanismService.updateMechanism(true);
    this.mechanismService.onMechUpdateState.next(2);
    this.refreshDerivedMassFields();
  }

  /** Hand both derived fields back to the shape at once. */
  useUniformBody(): void {
    this.activeSrv.selectedLink.moiIsCustom = false;
    this.activeSrv.selectedLink.comIsCustom = false;
    this.activeSrv.selectedLink.comOffset = undefined;
    this.mechanismService.updateMechanism(true);
    this.mechanismService.onMechUpdateState.next(2);
    this.refreshDerivedMassFields();
  }

  /** Hand a field back to the uniform body, and show what it derives. */
  useUniformBodyMoI(): void {
    this.activeSrv.selectedLink.moiIsCustom = false;
    this.mechanismService.updateMechanism(true);
    this.mechanismService.onMechUpdateState.next(2);
    this.refreshDerivedMassFields();
  }

  useUniformBodyCoM(): void {
    this.activeSrv.selectedLink.comIsCustom = false;
    this.activeSrv.selectedLink.comOffset = undefined;
    this.mechanismService.updateMechanism(true);
    this.mechanismService.onMechUpdateState.next(2);
    this.refreshDerivedMassFields();
  }

  /** Re-read MoI and CoM from the link after a rebuild may have re-derived them. */
  private refreshDerivedMassFields(): void {
    const link = this.activeSrv.selectedLink;
    if (!link) return;
    const length = this.settingsService.lengthUnit.getValue();
    const origin = this.comFrameOrigin(link);
    this.linkForm.patchValue(
      {
        // The unit is typed into the box, as every Basic Settings field does
        // it; the center-of-mass pair stays bare — its unit is the frame's.
        massMoI: this.nup.formatStoredInertia(
          link.massMoI,
          length,
          this.settingsService.massUnit.value
        ),
        comX: this.formatCoMValue((link.CoM.x - origin.x) / MODEL_SCALE),
        comY: this.formatCoMValue((link.CoM.y - origin.y) / MODEL_SCALE),
      },
      { emitEvent: false }
    );
  }

  /** Active length unit abbreviation for bare coordinate inputs such as CoM X/Y. */
  get lengthUnitLabel(): string {
    return this.nup.unitLabel(this.settingsService.lengthUnit.value);
  }

  /** Format a center-of-mass coordinate without signed negative zero (-0.00). */
  private formatCoMValue(value: number): string {
    return Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2);
  }

  /** A stored mass, in the reader's mass unit. */
  private formatMass(stored: number): string {
    return this.nup.formatStoredMass(
      stored,
      this.settingsService.lengthUnit.value,
      this.settingsService.massUnit.value
    );
  }

  /** A typed mass, returned in the unit storage uses. */
  private parseMass(typed: string): [boolean, number] {
    return this.nup.parseStoredMass(
      typed,
      this.settingsService.lengthUnit.value,
      this.settingsService.massUnit.value
    );
  }

  getDistanceBetweenJoints(j1: RevJoint, j2: RevJoint): number {
    return Math.sqrt((j1.x - j2.x) ** 2 + (j1.y - j2.y) ** 2);
  }

  getAngleBetweenJoints(j1: RevJoint, j2: RevJoint): number {
    return Math.atan2(j2.y - j1.y, j2.x - j1.x);
  }

  updateDistanceBetweenJoints(j1: RevJoint, j2: RevJoint, newDist: number): void {
    //Use gridUtils to move the joint
    this.gridUtils.dragJoint(
      j2,
      getNewOtherJointPos(j1, this.getAngleBetweenJoints(j1, j2), newDist)
    );
  }

  updateAngleBetweenJoints(j1: RevJoint, j2: RevJoint, newAngle: number): void {
    //Use gridUtils to move the joint
    this.gridUtils.dragJoint(
      j2,
      getNewOtherJointPos(j1, newAngle, this.getDistanceBetweenJoints(j1, j2))
    );
  }

  /**
   * Re-place the link's far end after its length or angle was typed.
   *
   * One end holds still and the other swings; which is which is the whole of
   * the decision, and it is made once here rather than in two branches that
   * can disagree. A Lock outranks ground: the reader has said in as many words
   * that this joint does not move, where ground is only the default when
   * nothing has been said. Without that, a typed length on a bar with one
   * pinned end moved the pinned end -- the one thing the mark exists to stop --
   * and the old shape could do it even with the lock read, because a free end
   * that happens to be grounded took the branch that moves the *other* one.
   */
  /** No configuration of the locked bars makes the typed number true. */
  private refuseTypedValue(which: 'length' | 'angle' | 'position'): void {
    const holds = this.gridUtils.lastHoldRefusal?.bars ?? [];
    // Each bar by the name the canvas tags it with. The bar's own name is its
    // id, and a body welded to a barrel mount carries the buried inner end in
    // its id (D14, S11) -- so this sentence named a joint nothing draws.
    const named = holds
      .map((bar) => `fixed ${holdWords(bar.hold)} ${this.mechanismService.visibleBodyName(bar)}`)
      .join(', ');
    const message = named
      ? `No mechanism position satisfies this ${which} while ${named} is fixed. Release a constraint, or enter a reachable value.`
      : `No mechanism position satisfies this ${which} with the current constraints. Release a constraint, or enter a reachable value.`;
    this.notify.refusal('hold.typed', message, {
      actions:
        holds.length > 0
          ? [
              {
                label: releaseLabel(holds),
                run: () => this.mechanismService.releaseHolds(holds),
              },
            ]
          : [],
    });
  }

  /**
   * Length and Angle as the selected body has them.
   *
   * A member's two are the part's rather than the link's own: the length is
   * this half of it (S3), and the angle is the one bearing mount to mount
   * (D10), which is not the same reading as the barrel's own joints — its far
   * end is the buried one no reader has ever been shown.
   */
  private patchLinkSize(): void {
    const link = this.activeSrv.selectedLink;
    if (!link) return;
    const sealed = this.selectedCylinder;
    if (!sealed) {
      this.patchLinkLength();
      this.patchLinkAngle();
      return;
    }
    this.linkForm.patchValue(
      {
        length: this.nup.formatModelLength(
          this.memberLength(sealed),
          this.settingsService.lengthUnit.getValue()
        ),
        angle: this.cylinderAngleLabel(sealed),
      },
      { emitEvent: false }
    );
  }

  /** Slider Angle and Starts at, as the cylinder's slide has them (D9, D10). */
  private patchSlideFields(sealed: Cylinder): void {
    this.jointForm.patchValue(
      {
        prisAngle: this.cylinderAngleLabel(sealed),
        cylinderStart: this.cylinderStartLabel(sealed),
      },
      { emitEvent: false }
    );
  }

  /** Put the field back on the length the link actually has. */
  private patchLinkLength(): void {
    this.activeSrv.selectedLink.updateLengthAndAngle();
    this.linkForm.patchValue(
      {
        length: this.nup.formatModelLength(
          this.activeSrv.selectedLink.length,
          this.settingsService.lengthUnit.getValue()
        ),
      },
      { emitEvent: false }
    );
  }

  /** Put the field back on the angle the link actually has. */
  private patchLinkAngle(): void {
    this.activeSrv.selectedLink.updateLengthAndAngle();
    this.linkForm.patchValue(
      {
        angle: this.nup.formatValueAndUnit(
          this.nup.convertAngle(
            this.activeSrv.selectedLink.angleRad,
            AngleUnit.RADIAN,
            this.settingsService.angleUnit.getValue()
          ),
          this.settingsService.angleUnit.getValue()
        ),
      },
      { emitEvent: false }
    );
  }

  resolveNewLink() {
    if (this.editingRefused()) return;
    const joints = this.activeSrv.selectedLink.joints;
    if (joints.length < 2) return;
    const frozenIds = this.gridUtils.frozenJointIds();
    const held = (at: number) => frozenIds.has(joints[at]!.id);
    const grounded = (at: number) => (joints[at] as RevJoint).ground;
    // Which end stays put. Held beats grounded beats "the first one", and the
    // other end is the one that moves.
    const anchor = held(0) ? 0 : held(1) ? 1 : grounded(1) ? 1 : 0;
    const moving = anchor === 0 ? 1 : 0;
    // The link's angle is measured from joint 0 to joint 1, so swinging the
    // near end about the far one is the same angle turned around.
    const bearing =
      anchor === 0
        ? this.activeSrv.selectedLink.angleRad
        : this.activeSrv.selectedLink.angleRad + Math.PI;
    const to = getNewOtherJointPos(joints[anchor], bearing, this.activeSrv.selectedLink.length);
    this.gridUtils.dragJoint(joints[moving] as RevJoint, to);
  }

  resolveNewForceAngle() {
    if (!this.editingRefused()) {
      //Whenever angle is changed, the end point of the force is changed
      const distanceBetweenPoints = getDistance(
        this.activeSrv.selectedForce.startCoord,
        this.activeSrv.selectedForce.endCoord
      );

      const endCoordLocation = getNewOtherJointPos(
        this.activeSrv.selectedForce.startCoord,
        this.activeSrv.selectedForce.angleRad,
        distanceBetweenPoints
      );

      this.gridUtils.dragForce(this.activeSrv.selectedForce, endCoordLocation, 'direction');
    }
  }

  resolveNewForceMagnitude() {
    if (!this.editingRefused()) {
      const endX = this.activeSrv.selectedForce.startCoord.x + this.activeSrv.selectedForce.xComp;
      const endY = this.activeSrv.selectedForce.startCoord.y + this.activeSrv.selectedForce.yComp;

      this.gridUtils.dragForce(this.activeSrv.selectedForce, new Coord(endX, endY), 'direction');
    }
  }

  deleteJoint() {
    if (this.jointDeleteRefused()) return;
    this.svgGrid?.disengageFit();
    this.activeSrv.updateSelectedObj(undefined);
    this.mechanismService.deleteJoint();
  }

  deleteLink() {
    if (this.structureRefused()) return;
    this.svgGrid?.disengageFit();
    this.activeSrv.updateSelectedObj(undefined);
    this.mechanismService.deleteLink();
  }

  deleteForce() {
    if (this.forceDeleteRefused()) return;
    this.svgGrid?.disengageFit();
    this.activeSrv.updateSelectedObj(undefined);
    this.mechanismService.deleteForce();
  }

  isWeldable(joint: RealJoint) {
    //If there are at least two links that share this joint, return true
    return joint.canBeWelded();
  }

  /** One rule, shared with the right-click menu so the two cannot disagree. */
  canToggleInput(selectedJoint: RealJoint) {
    return this.gridUtils.canToggleInput(selectedJoint);
  }

  /**
   * Why Add Input is gray, from the model that grays it -- the same sentence
   * the right-click menu's row carries, so a button and a row cannot disagree.
   */
  inputRefusal(): string | undefined {
    const joint = this.activeSrv.selectedJoint;
    const pose = this.structureReason();
    if (pose) return pose;
    if (joint && !this.canToggleInput(joint))
      return describeActuatorRefusal(joint)?.long ?? 'This joint cannot be driven.';
    return this.inputLockedByTutorial() ? this.tutorialReason() : undefined;
  }

  /** Point at a CoM field, see what it states: the CoM mark, plus the
   *  distance drawn from the chosen frame's zero along that axis — the same
   *  show-me the length and angle fields give. */
  setComPreview(axis: 'x' | 'y', on: boolean) {
    const link = this.activeSrv.selectedLink;
    const showing = on && !!link;
    this.settingsService.previewCoMLinkId = showing ? link.id : null;
    canvasHandle()?.setComMeasureOverlay(
      showing
        ? {
            axis,
            origin: this.comFrameOrigin(link),
            com: { x: link.CoM.x, y: link.CoM.y },
            mode: this.comFrame === 'grid' ? 'axis' : 'origin',
          }
        : undefined
    );
  }

  setShowLinkLengthOverlay($event: number) {
    const ends = this.distanceEnds($event, 'length');
    canvasHandle()?.setLinkLengthOverlay($event, this.listOfOtherJoints, ends);
  }

  setShowLinkAngleOverlay($event: number) {
    const ends = this.distanceEnds($event, 'angle');
    canvasHandle()?.setLinkAngleOverlay($event, this.listOfOtherJoints, ends);
  }

  /**
   * Which joint a Distance to Joints row's number keeps still and which it
   * moves, for the Fixed and Moves marks the Link panel's fields raise too.
   */
  private distanceEnds(index: number, which: 'length' | 'angle'): DistanceRowEnds | undefined {
    const row = this.distanceRows[index];
    const selected = this.activeSrv.selectedJoint;
    if (!row || !(selected instanceof RealJoint)) return undefined;
    const movers = row.bar ? this.gridUtils.typedBarMovers(row.bar, which) : 'unheld';
    return distanceRowEnds(selected, row, movers, this.gridUtils.frozenJointIds());
  }

  /** Show what a grounded slot's angle is measured from, while it is pointed at. */
  setSlotAngleOverlay(showing: boolean) {
    canvasHandle()?.setSlotAngleOverlay(showing);
  }

  /**
   * Show where the rod can get to, while *Starts at* is pointed at.
   *
   * The stretch of grid the rod's end joint covers, with the share of it the
   * field states marked on it — what a reader typing a percentage wants to see
   * is a place on the drawing rather than a number in the abstract.
   */
  setCylinderStartOverlay(showing: boolean) {
    canvasHandle()?.setStartsAtOverlay(showing);
  }

  getOtherJointsInLink(selectedJoint: RealJoint): DistanceNeighbor[] {
    return distanceNeighbors(
      selectedJoint,
      this.mechanismService.links,
      (link) => !!this.mechanismService.cylinderAt(link)
    );
  }

  /** What a bar row's Length help says: which bar, and what its padlock does. */
  distanceBarHelp(row: DistanceNeighbor): string {
    return (
      `Length of the welded link from joint ${this.activeSrv.selectedJoint.name} to joint ` +
      `${row.joint.name}. The padlock keeps it fixed while you edit other joints.`
    );
  }

  /** And its Angle help. */
  distanceBarAngleHelp(row: DistanceNeighbor): string {
    return (
      `Angle of the welded link from joint ${this.activeSrv.selectedJoint.name} to joint ` +
      `${row.joint.name}, measured from the positive x-axis. Use the padlock to keep it fixed.`
    );
  }

  /**
   * Put a typed number on a welded bar the way the Link panel does: as a
   * constraint when a hold reaches it, so a fixed bar takes the new number as
   * its fixed one and its neighbors' holds stay true. False when it was
   * refused, after saying why.
   *
   * `value` is the distance, or the angle from the selected joint to the other
   * one, which is the bar's own angle or that plus a half turn.
   */
  private commitBarValue(
    row: DistanceNeighbor,
    kind: 'length' | 'angle',
    value: number
  ): 'applied' | 'unheld' | 'refused' {
    const bar = row.bar!;
    const fromSelected = bar.joints[0] === this.activeSrv.selectedJoint;
    const asked = kind === 'angle' && !fromSelected ? value + Math.PI : value;
    const solved = this.gridUtils.setBarValue(bar, kind, asked);
    if (solved === 'refused') this.refuseTypedValue(kind);
    if (solved === 'applied') this.mechanismService.save();
    return solved;
  }

  /** Whether these are the rows Distance to Joints shows, part for part. */
  private sameDistanceRows(rows: readonly DistanceNeighbor[]): boolean {
    return (
      rows.length === this.distanceRows.length &&
      rows.every(
        (row, i) => row.joint === this.distanceRows[i].joint && row.bar === this.distanceRows[i].bar
      )
    );
  }

  private reloadOtherJointForm() {
    this.distanceRows = this.getOtherJointsInLink(this.activeSrv.selectedJoint);
    this.shownDistanceJoint = this.activeSrv.selectedJoint;
    this.listOfOtherJoints = this.distanceRows.map((row) => row.joint);
    this.jointForm.controls['otherJoints'] = this.fb.array([]);
    this.otherJoitnsSubscriptions.forEach((subscription) => subscription.unsubscribe());
    this.otherJoitnsSubscriptions = [];

    this.listOfOtherJoints.forEach((joint, i) => {
      this.otherJoints.push(this.fb.control('', { updateOn: 'blur' }));
      this.otherJoitnsSubscriptions.push(
        this.otherJoints.controls[i * 2].valueChanges.subscribe((val) => {
          const [success, value] = this.nup.parseModelLengthString(
            val!,
            this.settingsService.lengthUnit.getValue()
          );
          // A distance is a distance: a negative one is not a shorter bar, it
          // is the same bar with a minus sign the field then goes on showing
          // over geometry that never took it.
          if (!success || value < 0) {
            this.notify.refusal('value.length', success ? NOT_A.positiveLength : NOT_A.length);
            this.otherJoints.controls[i * 2].patchValue(
              this.nup.formatModelLength(
                this.getDistanceBetweenJoints(this.activeSrv.selectedJoint, joint),
                this.settingsService.lengthUnit.getValue()
              ),
              { emitEvent: false }
            );
          } else {
            const row = this.distanceRows[i];
            const solved = row?.bar ? this.commitBarValue(row, 'length', value) : 'unheld';
            if (solved === 'refused') {
              this.setFormDistAndAngle(this.activeSrv.selectedJoint, joint, i);
              return;
            }
            if (solved === 'unheld') {
              this.updateDistanceBetweenJoints(this.activeSrv.selectedJoint, joint, value);
              // A drag does not save, so the typed number is its own undo step here.
              this.mechanismService.save();
            }
            this.mechanismService.onMechUpdateState.next(2);
            this.otherJoints.controls[i * 2].patchValue(
              this.nup.formatModelLength(value, this.settingsService.lengthUnit.getValue()),
              { emitEvent: false }
            );
          }
        })
      );
      this.otherJoints.push(this.fb.control('', { updateOn: 'blur' }));
      this.otherJoitnsSubscriptions.push(
        this.otherJoints.controls[i * 2 + 1].valueChanges.subscribe((val) => {
          const [success, value] = this.nup.parseAngleString(
            val!,
            this.settingsService.angleUnit.getValue()
          );
          if (!success) {
            this.notify.refusal('value.angle', NOT_A.angle);
            // The bearing between *these two joints*, which is what this field
            // is about. It used to reach for `selectedLink.angleRad` while a
            // joint was selected -- so `selectedLink` was undefined, the throw
            // took the restore with it, and the box sat there still showing
            // whatever had just been refused.
            this.otherJoints.controls[i * 2 + 1].patchValue(
              this.nup.formatValueAndUnit(
                this.nup.convertAngle(
                  this.getAngleBetweenJoints(this.activeSrv.selectedJoint, joint),
                  AngleUnit.RADIAN,
                  this.settingsService.angleUnit.getValue()
                ),
                this.settingsService.angleUnit.getValue()
              ),
              { emitEvent: false }
            );
          } else {
            const radians = this.nup.convertAngle(
              value,
              this.settingsService.angleUnit.getValue(),
              AngleUnit.RADIAN
            );
            const row = this.distanceRows[i];
            const solved = row?.bar ? this.commitBarValue(row, 'angle', radians) : 'unheld';
            if (solved === 'refused') {
              this.setFormDistAndAngle(this.activeSrv.selectedJoint, joint, i);
              return;
            }
            if (solved === 'unheld') {
              this.updateAngleBetweenJoints(this.activeSrv.selectedJoint, joint, radians);
              this.mechanismService.save();
            }
            this.mechanismService.onMechUpdateState.next(2);
            this.otherJoints.controls[i * 2 + 1].patchValue(
              this.nup.formatValueAndUnit(value, this.settingsService.angleUnit.getValue()),
              { emitEvent: false }
            );
          }
        })
      );
    });
    // A bar row is drawn by the Link panel's hold-field block, which reads a
    // group with `length` and `angle`. The group wraps the row's own two
    // controls rather than copying them, so what is typed there commits
    // through the subscriptions above, and freezing and refreshing the array
    // reach it too. (A control's parent becomes the group; nothing reads
    // `otherJoints` as a value, only control by control.)
    this.distanceBarForms = this.distanceRows.map((row, i) =>
      row.bar
        ? new FormGroup({
            length: this.otherJoints.controls[i * 2],
            angle: this.otherJoints.controls[i * 2 + 1],
          })
        : undefined
    );
  }

  private setFormDistAndAngle(
    currentJoint: RealJoint,
    otherJoint: RealJoint,
    otherJointID: number
  ) {
    let distance = this.getDistanceBetweenJoints(currentJoint, otherJoint);
    let angle = this.getAngleBetweenJoints(currentJoint, otherJoint);

    angle = this.nup.convertAngle(
      angle,
      AngleUnit.RADIAN,
      this.settingsService.angleUnit.getValue()
    );

    this.otherJoints.controls[otherJointID * 2].setValue(
      this.nup.formatModelLength(distance, this.settingsService.lengthUnit.getValue()),
      { emitEvent: false }
    );

    this.otherJoints.controls[otherJointID * 2 + 1].setValue(
      this.nup.formatValueAndUnit(angle, this.settingsService.angleUnit.getValue()),
      { emitEvent: false }
    );
  }

  /** Open the tutorial, or resume it, asking first if that clears the grid. */
  protected readonly tutorialLessons = inject(TutorialLessonsService);

  startTutorial(): void {
    this.tutorialEntry.open();
  }

  /** Turn the offer down for good, and say where it went. */
  dismissTutorial(): void {
    this.tutorial.dismissOffer();
    this.notify.success(
      'tutorial.dismissed',
      'Tutorial dismissed. You can reopen it anytime from the top-left project menu.'
    );
  }
}
