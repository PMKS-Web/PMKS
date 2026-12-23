import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DoCheck,
  OnInit,
  inject,
  input,
} from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { selectionCount } from '../../model/selection-count';
import { skip } from 'rxjs';
import { Force } from '../../model/force';
import { RealJoint } from '../../model/joint';
import { HeldValue, holdsValue, RealLink } from '../../model/link';
import {
  guidedGrounding,
  tutorialRefusal,
  TutorialEditorGuide,
} from '../../model/tutorial-editor-guide';
import { MODEL_SCALE } from '../../model/render-scale';
import { CommonValue, aggregateCommonValue } from '../../model/selection';
import { AngleUnit } from '../../model/utils';
import { ActiveObjService } from '../../services/active-obj.service';
import { EditPermissionService } from '../../services/edit-permission.service';
import { MechanismService } from '../../services/mechanism.service';
import { MultiEditResult, MultiEditService } from '../../services/multi-edit.service';
import { NotificationService } from '../../services/notification.service';
import { NumberUnitParserService } from '../../services/number-unit-parser.service';
import { SelectionBatchService } from '../../services/selection-batch.service';
import { SettingsService } from '../../services/settings.service';
import { SvgGridService } from '../../services/svg-grid.service';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { ColorPickerComponent } from '../BLOCKS/color-picker/color-picker.component';
import { DualInputComponent } from '../BLOCKS/dual-input/dual-input.component';
import { EditableTitleComponent } from '../BLOCKS/editable-title/editable-title.component';
import { InputComponent } from '../BLOCKS/input/input.component';
import { PanelNoticeComponent } from '../BLOCKS/panel-notice/panel-notice.component';
import { PanelSectionComponent } from '../BLOCKS/panel-section/panel-section.component';
import { RadioComponent } from '../BLOCKS/radio/radio.component';
import { ToggleComponent } from '../BLOCKS/toggle/toggle.component';
import { EditBannerComponent } from '../BLOCKS/banner/edit-banner.component';
import { SegmentedComponent } from '../BLOCKS/segmented/segmented.component';
import { DrawingSwitchesComponent } from '../drawing-switches/drawing-switches.component';
import { JOINT_TYPES, JointTypeChoice } from '../../model/joint-type';
import { ViewportService } from '../../services/viewport.service';

/** The Edit drawer used when more than one typed mechanism part is selected. */
@Component({
  selector: 'app-multi-edit-panel',
  templateUrl: './multi-edit-panel.component.html',
  styleUrls: ['./multi-edit-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ButtonComponent,
    ColorPickerComponent,
    DrawingSwitchesComponent,
    DualInputComponent,
    EditableTitleComponent,
    EditBannerComponent,
    InputComponent,
    PanelNoticeComponent,
    PanelSectionComponent,
    RadioComponent,
    SegmentedComponent,
    ToggleComponent,
  ],
})
export class MultiEditPanelComponent implements OnInit, DoCheck {
  readonly active = inject(ActiveObjService);
  readonly tutorialGuide = input<TutorialEditorGuide>();
  protected viewport = inject(ViewportService);
  private mechanism = inject(MechanismService);
  private multi = inject(MultiEditService);
  private batch = inject(SelectionBatchService);
  private nup = inject(NumberUnitParserService);
  private settings = inject(SettingsService);
  private notify = inject(NotificationService);
  private svgGrid = inject(SvgGridService);
  private destroyRef = inject(DestroyRef);
  protected readonly permission = inject(EditPermissionService);

  panelIsFrozen(): boolean {
    return this.permission.menuRefusal('safe') !== null;
  }

  structureIsFrozen(): boolean {
    return !!this.tutorialGuide() || this.permission.menuRefusal('design') !== null;
  }

  /**
   * Freeze the pose-bound fields while the mechanism is away from its start.
   *
   * The single-part panel does this on its own controls; this one is a separate
   * component inside the same body, and the body's `inert` only covers the
   * states where *nothing* may be touched. Paused mid-cycle, X, Y, length and
   * angle are pose-bound, and each writes through `valueChanges`.
   *
   * Locks, holds, mass and traces change the authored drawing without moving
   * it. A force's direction and frame are typed geometry, so they wait for the
   * start like X and Y; its magnitude is Load, which reads the same at every
   * pose and stays typeable (`docs/editing-rules.md`).
   */
  ngDoCheck(): void {
    const placementFrozen = !this.permission.may('placement');
    const safeFrozen = this.panelIsFrozen();
    const forceFrozen = !this.permission.may('properties');
    const loadFrozen = !this.permission.may('load');
    const guiding = !!this.tutorialGuide();
    const groundFrozen =
      this.permission.menuRefusal('design') !== null || (guiding && !this.guidedGroundingActive());
    Object.entries(this.form.controls).forEach(([name, control]) => {
      // A Lock on a force holds which way it points, which is what its drag
      // handles edit; how big it is stays typeable, the same rule the one-force
      // panel keeps.
      const held = name === 'forceAngle' && this.forces.some((force) => force.locked);
      const frozen = ['x', 'y', 'length', 'angle'].includes(name)
        ? placementFrozen
        : name === 'ground'
          ? groundFrozen
          : name === 'magnitude'
            ? loadFrozen
            : ['forceAngle', 'isGlobal'].includes(name)
              ? forceFrozen
              : safeFrozen;
      const off = frozen || held || (guiding && ['trace', 'locked', 'isGlobal'].includes(name));
      if (off === control.disabled) return;
      if (off) control.disable({ emitEvent: false });
      else control.enable({ emitEvent: false });
    });
  }

  readonly form = new FormGroup({
    x: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    y: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    length: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    angle: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    mass: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    trace: new FormControl(false, { nonNullable: true }),
    locked: new FormControl(false, { nonNullable: true }),
    // The one structural switch a joint carries beside its type, and the two
    // values a bar can hold. Assigned rather than toggled: a mixed group has no
    // one state to flip, so what the switch shows is what the group will be.
    ground: new FormControl(false, { nonNullable: true }),
    fixedLength: new FormControl(false, { nonNullable: true }),
    fixedAngle: new FormControl(false, { nonNullable: true }),
    // A force's three: how big, which way, and whether it turns with the body.
    magnitude: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    forceAngle: new FormControl('', { nonNullable: true, updateOn: 'blur' }),
    isGlobal: new FormControl('0', { nonNullable: true }),
  });

  constructor() {
    this.form.controls.x.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitJointCoordinate('x', value));
    this.form.controls.y.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitJointCoordinate('y', value));
    this.form.controls.length.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitLinkGeometry('length', value));
    this.form.controls.angle.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitLinkGeometry('angle', value));
    this.form.controls.mass.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitMass(value));
    this.form.controls.trace.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.setTracePath(value));
    this.form.controls.locked.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.setLocked(value));
    this.form.controls.ground.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        const guide = this.tutorialGuide();
        if (guide && (value === this.groundChecked() || !this.guidedGroundingActive())) return;
        this.apply(this.multi.setGrounded(this.active.selectedPartRefs, value));
      });
    this.form.controls.fixedLength.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.setHold('length', value));
    this.form.controls.fixedAngle.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.setHold('angle', value));
    this.form.controls.magnitude.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitForceMagnitude(value));
    this.form.controls.forceAngle.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.commitForceAngle(value));
    this.form.controls.isGlobal.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) =>
        this.apply(this.multi.setForceFrame(this.active.selectedPartRefs, value === '0'))
      );
    this.active.onActiveObjChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncForm());
    // A mass unit picked in Settings re-reads the shared mass in it.
    this.settings.massUnit
      .pipe(skip(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncForm());
  }

  ngOnInit(): void {
    this.syncForm();
  }

  get joints(): RealJoint[] {
    return this.active.selectedParts.filter((part): part is RealJoint => part instanceof RealJoint);
  }

  get links(): RealLink[] {
    return this.active.selectedParts.filter((part): part is RealLink => part instanceof RealLink);
  }

  get homogeneousJoints(): boolean {
    return this.joints.length > 0 && this.joints.length === this.active.selectedParts.length;
  }

  get homogeneousLinks(): boolean {
    return this.links.length > 0 && this.links.length === this.active.selectedParts.length;
  }

  get forces(): Force[] {
    return this.active.selectedParts.filter((part): part is Force => part instanceof Force);
  }

  get homogeneousForces(): boolean {
    return this.forces.length > 0 && this.forces.length === this.active.selectedParts.length;
  }

  /**
   * Which body every selected force is on, when they agree.
   *
   * The Local option names it -- "Local (Link AB)" -- and eight forces spread
   * over four bars have no one bar to name, so the word stands on its own.
   *
   * Through `bodyLabel`, so a force left on a cylinder member by an older
   * drawing names the member rather than the concatenated id of two joints, one
   * of which is the buried end nobody has ever been shown.
   */
  get sharedForceLink(): string | undefined {
    const names = this.forces.map((force) => this.mechanism.bodyLabel(force.link));
    return names.length > 0 && names.every((name) => name === names[0]) ? names[0] : undefined;
  }

  get localOptionLabel(): string {
    const body = this.sharedForceLink;
    // Named when they share one, because the one-force panel names it. Eight
    // forces spread over four bars have no one bar to name, so the word carries
    // the meaning on its own -- and the field is narrow enough that a longer
    // phrase would be clipped rather than read.
    return body ? `Link (${body})` : 'Link (own link)';
  }

  forceValue(field: 'magnitude' | 'angle'): CommonValue<number> {
    return this.common(
      this.forces.map((force) => (field === 'angle' ? force.angleRad : force.mag)),
      (left, right) => Math.abs(left - right) < 1e-6
    );
  }

  forceFrameState(): CommonValue<boolean> {
    return this.common(this.forces.map((force) => force.local === true));
  }

  magnitudeText(value: CommonValue<number>): string {
    return value.kind === 'common'
      ? this.nup.formatStoredForce(
          value.value,
          this.settings.lengthUnit.value,
          this.settings.forceUnit.value
        )
      : '';
  }

  commitForceMagnitude(text: string): void {
    const [valid, value] = this.nup.parseStoredForce(
      text,
      this.settings.lengthUnit.value,
      this.settings.forceUnit.value
    );
    if (!valid || value < 0) {
      return this.invalid('force', 'A force magnitude must be zero or greater.');
    }
    this.apply(this.multi.setForceValue(this.active.selectedPartRefs, 'magnitude', value));
  }

  commitForceAngle(text: string): void {
    const [valid, value] = this.nup.parseAngleString(text, this.settings.angleUnit.value);
    if (!valid) return this.invalid('angle', 'Enter a valid angle.');
    this.apply(
      this.multi.setForceValue(
        this.active.selectedPartRefs,
        'angle',
        this.nup.convertAngle(value, this.settings.angleUnit.value, AngleUnit.RADIAN)
      )
    );
  }

  get ordinaryBinaryLinks(): boolean {
    return (
      this.homogeneousLinks &&
      this.links.every(
        (link) =>
          link.joints.length === 2 &&
          link.subset.length === 0 &&
          !this.mechanism.cylinderOfBar(link)
      )
    );
  }

  get selectionLabel(): string {
    return selectionCount(this.active.selectedParts, 'title');
  }

  private common<T>(values: readonly T[], equals: (left: T, right: T) => boolean = Object.is) {
    return aggregateCommonValue(values, equals);
  }

  jointValue(axis: 'x' | 'y'): CommonValue<number> {
    return this.common(
      this.joints.map((joint) => joint[axis]),
      (left, right) => Math.abs(left - right) < 1e-6
    );
  }

  linkValue(field: 'length' | 'angle' | 'mass'): CommonValue<number> {
    return this.common(
      this.links.map((link) => (field === 'angle' ? link.angleRad : link[field])),
      (left, right) => Math.abs(left - right) < 1e-6
    );
  }

  lockState(): CommonValue<boolean> {
    return this.common(
      this.active.selectedParts.map((part) => this.mechanism.isLockedTarget(part))
    );
  }

  lockChecked(): boolean {
    const state = this.lockState();
    return state.kind === 'common' && state.value;
  }

  /**
   * What the header's padlock shows.
   *
   * Mixed reads as unlocked, because pressing it locks the rest -- which is the
   * useful half of the gesture when some of a group is already held.
   */
  lockDisplay(): boolean | 'mixed' {
    const state = this.lockState();
    return state.kind === 'mixed' ? 'mixed' : this.lockChecked();
  }

  toggleLock(): void {
    this.setLocked(!this.lockChecked());
    this.form.patchValue({ locked: this.lockChecked() }, { emitEvent: false });
  }

  /**
   * Grounded, read the way the one-joint panel reads it: a joint that carries a
   * block is asking about its *slot*, which is the thing that can be bolted to
   * the frame.
   */
  groundState(): CommonValue<boolean> {
    return this.common(
      this.joints.map((joint) => this.mechanism.sliderFor(joint)?.ground ?? joint.ground === true)
    );
  }

  /**
   * The group's Joint Type choice: the type every selected joint shares, or
   * none when they disagree, with each type grayed for the group's own reason.
   */
  jointTypeChoice(): JointTypeChoice | undefined {
    return this.multi.jointTypeChoice(this.active.selectedPartRefs);
  }

  setJointType(index: number): void {
    const type = JOINT_TYPES[index];
    if (!type || this.structureIsFrozen()) return;
    this.apply(this.multi.setJointType(this.active.selectedPartRefs, type));
  }

  holdState(which: HeldValue): CommonValue<boolean> {
    return this.common(this.links.map((link) => holdsValue(link.hold, which)));
  }

  private checked(state: CommonValue<boolean>): boolean {
    return state.kind === 'common' && state.value;
  }

  guidedGroundingActive(): boolean {
    const guide = this.tutorialGuide();
    return (
      !!guide &&
      this.permission.menuRefusal('design') === null &&
      guidedGrounding(guide, this.groundChecked(), this.active.selectedParts)
    );
  }

  /** The tutorial is asking for exactly this: ground every selected joint. */
  guidedGroundHighlight(): boolean {
    return (
      this.tutorialGuide()?.action === 'ground' &&
      !this.groundChecked() &&
      this.guidedGroundingActive()
    );
  }

  /** What Grounded says on hover, including why the tutorial has it grayed. */
  groundTooltip(): string {
    const guide = this.tutorialGuide();
    if (guide && !this.guidedGroundingActive() && this.permission.menuRefusal('design') === null)
      return tutorialRefusal(guide).long;
    return 'Fixes every selected joint to the frame, so nothing can move them.';
  }

  groundChecked(): boolean {
    return this.checked(this.groundState());
  }

  holdChecked(which: HeldValue): boolean {
    return this.checked(this.holdState(which));
  }

  /** Each toggle is about its own value, as the one-bar padlocks and the menu rows are. */
  setHold(which: HeldValue, on: boolean): void {
    this.apply(this.multi.setHold(this.active.selectedPartRefs, which, on));
  }

  private apply(result: MultiEditResult): void {
    this.report(result);
    this.active.fakeUpdateSelectedObj();
    this.syncForm();
  }

  traceState(): CommonValue<boolean> {
    return this.common(this.joints.map((joint) => joint.showCurve === true));
  }

  traceChecked(): boolean {
    const state = this.traceState();
    return state.kind === 'common' && state.value;
  }

  setTracePath(traced: boolean): void {
    this.report(this.multi.setTracePath(this.active.selectedPartRefs, traced));
    this.active.fakeUpdateSelectedObj();
  }

  lengthText(value: CommonValue<number>): string {
    return value.kind === 'common'
      ? this.nup.formatModelLength(value.value, this.settings.lengthUnit.value)
      : '';
  }

  angleText(value: CommonValue<number>): string {
    if (value.kind !== 'common') return '';
    const displayed = this.nup.convertAngle(
      value.value,
      AngleUnit.RADIAN,
      this.settings.angleUnit.value
    );
    return this.nup.formatValueAndUnit(displayed, this.settings.angleUnit.value);
  }

  massText(value: CommonValue<number>): string {
    return value.kind === 'common'
      ? this.nup.formatStoredMass(
          value.value,
          this.settings.lengthUnit.value,
          this.settings.massUnit.value
        )
      : '';
  }

  placeholder(value: CommonValue<unknown>): string {
    return value.kind === 'mixed' ? 'Mixed' : '';
  }

  commitJointCoordinate(axis: 'x' | 'y', text: string): void {
    const [valid, value] = this.nup.parseModelLengthString(text, this.settings.lengthUnit.value);
    if (!valid) return this.invalid('length', 'Enter a coordinate with a valid length unit.');
    this.report(this.multi.assignJointCoordinate(this.active.selectedPartRefs, axis, value));
    this.active.fakeUpdateSelectedObj();
  }

  commitLinkGeometry(field: 'length' | 'angle', text: string): void {
    if (field === 'length') {
      const [valid, value] = this.nup.parseModelLengthString(text, this.settings.lengthUnit.value);
      if (!valid || !(value > 0))
        return this.invalid('length', 'Link length must be greater than zero.');
      this.report(this.multi.assignLinkGeometry(this.active.selectedPartRefs, field, value));
    } else {
      const [valid, value] = this.nup.parseAngleString(text, this.settings.angleUnit.value);
      if (!valid) return this.invalid('angle', 'Enter a valid angle.');
      this.report(
        this.multi.assignLinkGeometry(
          this.active.selectedPartRefs,
          field,
          this.nup.convertAngle(value, this.settings.angleUnit.value, AngleUnit.RADIAN)
        )
      );
    }
    this.active.fakeUpdateSelectedObj();
  }

  commitMass(text: string): void {
    const [valid, value] = this.nup.parseStoredMass(
      text,
      this.settings.lengthUnit.value,
      this.settings.massUnit.value
    );
    if (!valid || value < 0) return this.invalid('mass', 'Mass must be zero or greater.');
    this.report(this.multi.assignLinkMass(this.active.selectedPartRefs, value));
    this.active.fakeUpdateSelectedObj();
  }

  setLocked(locked: boolean): void {
    this.report(this.multi.setLocked(this.active.selectedPartRefs, locked));
    this.active.fakeUpdateSelectedObj();
  }

  duplicate(): void {
    if (this.refuseStructuralAction()) return;
    const step = this.svgGrid.minorCellSize || MODEL_SCALE;
    const result = this.batch.duplicateSelected(this.active.selectedPartRefs, { x: step, y: step });
    if (!result.ok) {
      this.notify.refusal(result.refusal.code, result.refusal.message);
      return;
    }
    this.active.restorePartSelection(
      { refs: result.selection, primary: result.selection.at(-1) },
      this.mechanism.joints,
      this.mechanism.links,
      this.mechanism.forces
    );
  }

  delete(): void {
    if (this.refuseStructuralAction()) return;
    const result = this.batch.deleteSelected(this.active.selectedPartRefs);
    if (!result.ok) {
      this.notify.refusal(result.refusal.code, result.refusal.message);
      return;
    }
    this.active.clearPartSelection();
  }

  get structureFreezeReason(): string | undefined {
    const guide = this.tutorialGuide();
    return guide ? tutorialRefusal(guide).long : this.permission.menuRefusal('design')?.long;
  }

  get duplicateTooltip(): string {
    return this.structureFreezeReason ?? 'Copies the selected parts one grid step away.';
  }

  private refuseStructuralAction(): boolean {
    const reason = this.structureFreezeReason;
    if (!reason) return false;
    this.notify.refusal('selection.edit-unavailable', reason);
    return true;
  }

  private report(result: MultiEditResult): void {
    if (!result.ok) this.notify.refusal(result.refusal.code, result.refusal.message);
  }

  private invalid(field: string, message: string): void {
    this.notify.refusal(`value.${field}`, message);
  }

  /** Local when they agree on it; Global when they do not, which is the neutral reading. */
  private forceLocal(): boolean {
    const state = this.forceFrameState();
    return state.kind === 'common' && state.value;
  }

  private syncForm(): void {
    this.form.patchValue(
      {
        x: this.lengthText(this.jointValue('x')),
        y: this.lengthText(this.jointValue('y')),
        length: this.lengthText(this.linkValue('length')),
        angle: this.angleText(this.linkValue('angle')),
        mass: this.massText(this.linkValue('mass')),
        trace: this.traceChecked(),
        locked: this.lockChecked(),
        ground: this.groundChecked(),
        fixedLength: this.holdChecked('length'),
        fixedAngle: this.holdChecked('angle'),
        magnitude: this.magnitudeText(this.forceValue('magnitude')),
        forceAngle: this.angleText(this.forceValue('angle')),
        isGlobal: this.forceLocal() ? '0' : '1',
      },
      { emitEvent: false }
    );
  }
}
