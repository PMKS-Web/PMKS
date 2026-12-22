import { SelectedTabService, TabID } from '../../selected-tab.service';
import {
  ChangeDetectionStrategy,
  Component,
  DoCheck,
  OnDestroy,
  OnInit,
  inject,
  input,
} from '@angular/core';
import type { TutorialReading } from '../../model/tutorials/lesson';
import { NgTemplateOutlet } from '@angular/common';
import { ViewportService } from '../../services/viewport.service';
import { ForceAnalysisMode, ForceReactionIndex } from 'src/app/model/mechanism/force-solver';
import { Mechanism } from 'src/app/model/mechanism/mechanism';
import { PrisJoint, RealJoint } from 'src/app/model/joint';
import { RealLink } from 'src/app/model/link';
import { Cylinder, cylinderJoints, isCylinderInner } from 'src/app/model/cylinder';
import { ActiveObjService, ActiveObjType } from 'src/app/services/active-obj.service';
import { Force } from 'src/app/model/force';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { MechanismService } from '../../services/mechanism.service';
import { SettingsService } from '../../services/settings.service';
import { TitleBlock } from '../BLOCKS/title/title.component';
import { MatIcon } from '@angular/material/icon';
import { MechanismPanelComponent } from '../mechanism-panel/mechanism-panel.component';
import { PanelSectionComponent } from '../BLOCKS/panel-section/panel-section.component';
import { AnalysisGraphSectionComponent } from '../analysis-graph-section/analysis-graph-section.component';
import { TabsComponent } from '../BLOCKS/tabs/tabs.component';
import { AnalysisPanelStateService } from '../../services/analysis-panel-state.service';
import { ToggleComponent } from '../BLOCKS/toggle/toggle.component';
import { AnalysisCompareService } from '../../services/analysis-compare.service';
import { DrawingSwitchesComponent } from '../drawing-switches/drawing-switches.component';
import { PanelFoldStateService } from '../../services/panel-fold-state.service';

/** One expandable force graph: the reaction between `linkId` and `jointId`. */
export interface ForceAnalysisRow {
  jointId: string;
  jointName: string;
  linkId: string;
  linkName: string;
  /**
   * What to head this graph with.
   *
   * Carried rather than composed at the template, because a slider does not
   * read as either of the two names: a pin's second reaction is the force in
   * its slot, and it belongs to the thing the slot is cut into.
   */
  label: string;
}

import { EditPermissionService } from '../../services/edit-permission.service';
import { TutorialService } from '../../services/tutorial.service';
import { guidedCreation, tutorialRefusal } from '../../model/tutorial-editor-guide';
import { ButtonComponent } from '../BLOCKS/button/button.component';
@Component({
  selector: 'app-analysis-panel',
  templateUrl: './analysis-panel.component.html',
  styleUrls: ['./analysis-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    TitleBlock,
    MatIcon,
    MechanismPanelComponent,
    PanelSectionComponent,
    AnalysisGraphSectionComponent,
    TabsComponent,
    ToggleComponent,
    FormsModule,
    ReactiveFormsModule,
    NgTemplateOutlet,
    DrawingSwitchesComponent,
    ButtonComponent,
  ],
})
export class AnalysisPanelComponent implements OnInit, OnDestroy, DoCheck {
  readonly tutorialReading = input<TutorialReading>();
  viewport = inject(ViewportService);
  activeSrv = inject(ActiveObjService);
  private fb = inject(FormBuilder);
  mechanismService = inject(MechanismService);
  settingsService = inject(SettingsService);
  private tabs = inject(SelectedTabService);
  private comparison = inject(AnalysisCompareService);
  private readonly panelState = inject(AnalysisPanelStateService);
  private readonly tutorial = inject(TutorialService);
  readonly kinematicsTab = this.panelState.linkKinematicsTab;
  readonly analysisWide = this.panelState.widePanel;

  toggleAnalysisWidth(): void {
    this.panelState.toggleWidePanel();
  }

  get usesTabs(): boolean {
    return this.showKinematic
      ? this.shownType === 'Link'
      : this.shownType === 'Link'
        ? this.linkForceHasGraphs
        : this.jointForceHasGraphs;
  }

  get panelTabIndex(): number {
    return this.showKinematic
      ? this.kinematicsTab() === 'com'
        ? 1
        : 0
      : this.forceAnalysisMode() === 'dynamic'
        ? 1
        : 0;
  }

  selectPanelTab(index: number): void {
    if (this.showKinematic) this.kinematicsTab.set(index === 1 ? 'com' : 'rot');
    else this.forceAnalysisFormGroup.patchValue({ mode: String(index) });
  }

  /**
   * On phones, hide the redundant "Readings at 0.00 s" subtitle when the
   * transport bar pinned directly below already shows the current timestamp,
   * unless comparison, tuning, or a force explanation needs that row.
   */
  get showPanelSub(): boolean {
    if (!((this.showKinematic && this.shownType === 'Joint') || this.usesTabs)) return false;
    if (!this.viewport.isPhone()) return true;
    return this.hasComparison || this.tuning;
  }

  /** A graph choice should reveal its reading when the card only shows its tabs. */
  revealPhoneGraph(): void {
    if (!this.viewport.isPhone()) return;
    if (this.tabs.sheetHeight() === 'small') this.tabs.sheetHeight.set('half');
  }

  /**
   * The tuning gesture is polled, not subscribed to: every edit ends in a
   * rebuild that publishes on nothing, which is the idiom the tutorial card
   * uses for the same reason.
   */
  ngDoCheck(): void {
    this.comparison.sync();
    if (this.showKinematic) this.mechanismService.warmKinematics();
  }

  /** A part is under the hand right now. */
  get tuning(): boolean {
    return this.comparison.live && !!this.comparison.record;
  }

  /** What is under the hand -- not necessarily what is graphed. */
  get heldLabel(): string {
    return this.comparison.record?.label ?? '';
  }

  /** Whether any open graph holds the curves from before a drag. */
  get hasComparison(): boolean {
    return this.comparison.hasComparison;
  }

  get compare(): boolean {
    return this.comparison.compare;
  }

  /**
   * The switch's form, mirroring the shared flag the graphs read. A form
   * because the app's toggle block is form-bound, and the panel's switch
   * should be the block every other switch in the app is.
   */
  compareForm = this.fb.group({ compare: [true] });

  /**
   * "Kinematics of Joint C" or "Forces on Joint C": the mode as a noun, and
   * the part, joined the way a textbook joins them.
   *
   * It said "Kinematic Analysis for Joint C", which is the tab's name again
   * over a panel the reader reached by pressing that tab, and then "Kinematics
   * for", which read as a menu item rather than as a subject.
   */
  get panelTitle(): string {
    const part =
      this.shownType === 'Joint' ? `Joint ${this.shownJoint.name}` : this.selectedBodyLabel;
    return `${this.modeNoun} ${this.modePreposition} ${part}`;
  }

  /**
   * The moment the rows read at, or why there is nothing to read.
   *
   * While a part is under the hand the numbers are following it and no time
   * describes them. A force panel with nothing to graph says why here, with
   * the way out in the hint row below.
   */
  get subtitle(): string {
    if (this.tuning) return 'Updating live';
    if (this.showForce && this.shownType === 'Joint' && !this.jointForceHasGraphs) {
      return this.mechanismService.noReactionSentence(
        this.shownJoint,
        `Joint ${this.shownJoint?.name}`
      );
    }
    if (this.showForce && this.shownType === 'Link' && !this.linkForceHasGraphs) {
      return `${this.selectedBodyLabel} does not meet another part at any of its joints, so there is no force to graph here.`;
    }
    return `Readings at ${this.readingsAt.toFixed(2)} s`;
  }

  /** Where the shown part's own machine stands in its cycle, in seconds. */
  private get readingsAt(): number {
    const part = this.selectedPart;
    const mechanism = part && this.mechanismService.mechanismForId(part.id);
    const at = mechanism ? this.mechanismService.mechanisms.indexOf(mechanism) : -1;
    return at === -1 ? 0 : this.mechanismService.secondsOf(at);
  }

  /**
   * What the empty analysis panel says, which depends on why it is empty.
   *
   * Nothing selected is a different situation from a selection whose mechanism
   * cannot run, and telling the second reader to select something would send
   * them round a loop they are already standing in.
   */
  get analysisHelpLead(): string {
    const part = this.selectedPart;
    if (part) {
      // Which machine would graph it, not which one owns it: a rail's end pin
      // is owned by no machine and solved by the one running along the rail,
      // and it is that machine's setup the reader has to finish.
      const owner = this.mechanismService.indexOfMechanismSolving(part);
      if (owner !== -1 && !this.mechanismService.mechanisms[owner]?.isMechanismValid()) {
        return `Finish analysis setup on ${this.mechanismService.partitions[owner].id} to see its graphs.`;
      }
      return 'This joint or link is not in a mechanism that can be solved, so it has no graphs.';
    }
    return 'Select a joint or link to analyze it.';
  }

  /**
   * What this mode has to offer, which is not what the other one offers.
   *
   * Force mode showed the kinematic sentence on entry -- a promise of position,
   * velocity and acceleration graphs made by the panel that draws reactions.
   */
  get analysisHelpHint(): string {
    // The verb the reader's device gives them, as everywhere else in the app.
    const pick = this.viewport.isTouch() ? 'Tap' : 'Click';
    return this.showForce
      ? `${pick} a joint for the reactions it carries, or a link for the forces at its joints. The input joint carries the effort that drives the mechanism.`
      : `${pick} a joint for position, velocity, and acceleration graphs, or a link for its angular kinematics.`;
  }

  /**
   * The other thing a hand can do here, on its own line with its own mark.
   *
   * Dragging edits here now, and it deliberately does *not* move what is
   * graphed -- so without saying so, a drag that leaves the heading on another
   * joint reads as a stale panel rather than as the point. One idea per row,
   * as the Edit panel's empty state has it: selecting and tuning are two
   * gestures, and one icon for both said only "the pointer".
   */
  get analysisTuneHint(): string {
    return this.viewport.isTouch()
      ? 'Drag a joint or link to tune it. The graphs stay on whatever you tapped.'
      : 'Drag a joint or link to tune it. The graphs stay on whatever you clicked.';
  }

  /**
   * What this panel is graphing, which a drag does not change.
   *
   * Click selects, drag tunes -- see `ActiveObjService.holdGraphSubject`. The
   * hold lives on the service because the panel cannot see a press early
   * enough: the selection changes on pointer-down, and the drag state that
   * would have gated it here is not armed until after.
   */
  get shownType(): ActiveObjType {
    return this.activeSrv.graphType;
  }

  get shownJoint(): RealJoint {
    return this.activeSrv.graphJoint;
  }

  get shownLink(): RealLink {
    return this.activeSrv.graphLink;
  }

  get shownForce(): Force {
    return this.activeSrv.graphForce;
  }

  /**
   * What the body under the selected force is called.
   *
   * The hint row names it twice -- "Graph Rod PC", "what it does to Rod PC" --
   * and named it by the link's own id, which on a bracket welded to a barrel
   * mount holds the buried inner end (D14, S11).
   */
  get forceBodyLabel(): string {
    const body = this.shownForce?.link;
    return body ? this.mechanismService.bodyLabel(body) : 'its link';
  }

  /**
   * Show the reactions on the part this force pushes.
   *
   * The same selection a click on that link would make, so the panel that
   * follows is the ordinary one rather than a second view of it.
   */
  graphTheLinkUnder(): void {
    const link = this.shownForce?.link;
    if (!link) return;
    this.activeSrv.updateSelectedObj(link);
    this.revealPhoneGraph();
  }

  /** Whether the force graphs this card points at exist in the mode we are in. */
  get inForceAnalysis(): boolean {
    return this.tabs.getCurrentTab() === TabID.FORCE;
  }

  /**
   * The way to the reactions from Kinematic Analysis: the other mode.
   *
   * The selection is kept, so the reader lands on the same force's card there
   * -- the one that offers the link to graph.
   */
  goToForceAnalysis(): void {
    this.tabs.setTab(TabID.FORCE);
  }

  private permission = inject(EditPermissionService);

  /** The three graphs a phone shows as tabs for what is selected, if any. */
  get phoneGraphs(): { keys: readonly string[]; labels: readonly string[] } | null {
    if (!this.viewport.isPhone() || !this.showKinematic || !this.selectionIsSimulatable)
      return null;
    const motion = ['Position', 'Velocity', 'Acceleration'];
    if (this.shownType === 'Joint') return { keys: ['JPos', 'JVel', 'JAcc'], labels: motion };
    if (this.shownType !== 'Link') return null;
    return this.panelTabIndex === 0
      ? { keys: ['LAng', 'LAngVel', 'LAngAcc'], labels: ['Angle', 'Velocity', 'Acceleration'] }
      : { keys: ['LPos', 'LVel', 'LAcc'], labels: motion };
  }

  /** Which of the three is open: the first the reader opened, or Velocity. */
  phoneGraph(keys: readonly string[]): number {
    const open = keys.findIndex((key, i) => this.isExpanded(key, i === 1));
    return open < 0 ? 1 : open;
  }

  /** Every graph but the chosen tab's is hidden on a phone. */
  phoneHides(key: string): boolean {
    const graphs = this.phoneGraphs;
    if (!graphs || !graphs.keys.includes(key)) return false;
    return graphs.keys[this.phoneGraph(graphs.keys)] !== key;
  }

  /** A tab chosen: that graph alone is open, and the card shows it whole. */
  choosePhoneGraph(keys: readonly string[], index: number): void {
    keys.forEach((key, i) => this.setExpanded(key, i === index));
    this.revealPhoneGraph();
  }

  /**
   * Why a force or tracer point cannot be attached to the shown link now, or
   * undefined when it can: at the start pose, on a link that takes them, and
   * permitted by any active tutorial step.
   */
  attachRefusal(kind?: 'force' | 'tracer'): string | undefined | null {
    const link = this.shownLink;
    if (!link) return null;
    const refused = this.permission.linkAttachmentRefusal(link)?.long;
    if (refused) return refused;
    const guide = this.tutorial.editorGuide();
    if (guide && kind && !guidedCreation(guide, kind, link)) {
      return tutorialRefusal(guide).long;
    }
    return undefined;
  }

  tutorialAttachActive(kind: 'force' | 'tracer'): boolean {
    const guide = this.tutorial.editorGuide();
    const link = this.shownLink;
    return (
      !!guide &&
      !!link &&
      !this.permission.linkAttachmentRefusal(link) &&
      guidedCreation(guide, kind, link)
    );
  }

  addForceAtCOM(): void {
    if (this.attachRefusal('force') === undefined) this.mechanismService.createForceAtCOM();
  }

  addTracerAtCOM(): void {
    if (this.attachRefusal('tracer') === undefined) this.mechanismService.addJointAtCOM();
  }

  /** The selected joint or link, when the selection is one of those. */
  get selectedPart(): RealJoint | RealLink | undefined {
    if (this.shownType === 'Joint') return this.shownJoint;
    if (this.shownType === 'Link') return this.shownLink;
    return undefined;
  }

  /**
   * Whether the selected part's own machine can be solved.
   *
   * Not "does the drawing hold a valid mechanism": with a four-bar beside a
   * half-drawn chain, that question says yes for a joint on the chain, and the
   * panel answered it with a full set of graph cards whose every header read
   * "—" over an all-null plot. `isPartSimulatable` is the per-part question,
   * and it is the one the context menu already asks before offering analysis.
   */
  get selectionIsSimulatable(): boolean {
    const part = this.selectedPart;
    return part ? this.mechanismService.isPartSimulatable(part) : false;
  }

  /**
   * With no part selected, the panel is about the machines: every one, or the
   * one picked. Only a grid with no machine on it has nothing to say.
   */
  get showOverview(): boolean {
    const selected = this.shownType;
    return (
      (selected === 'Grid' || selected === 'Nothing' || selected === 'Mechanism') &&
      this.mechanismService.partitions.length > 0
    );
  }

  /** The empty state stands in wherever the selection has no graphs to show. */
  get showAnalysisHelp(): boolean {
    const selected = this.shownType;
    if (selected === 'Grid' || selected === 'Nothing') return !this.showOverview;
    return (selected === 'Joint' || selected === 'Link') && !this.selectionIsSimulatable;
  }

  /**
   * Which half of the analysis this mode is asking for.
   *
   * The two used to sit one above the other in a single Analyze panel, which
   * meant every reader scrolled past the answer they did not want and neither
   * question could say what *it* needed. They are separate modes now, so the
   * panel shows one at a time.
   */
  get showKinematic(): boolean {
    return this.tabs.getCurrentTab() !== TabID.FORCE;
  }

  get showForce(): boolean {
    return this.tabs.getCurrentTab() === TabID.FORCE;
  }

  /**
   * Whether a card is open, for a key that may not be in the map yet.
   *
   * The force rows are keyed by the part they are about (`JForce_AB`), so they
   * are absent until the reader first opens one — and the card was handed
   * `undefined`, which drops `aria-expanded` from the button entirely rather
   * than reporting it collapsed. A screen reader was told nothing about the
   * one kind of row whose state it could not otherwise guess.
   */
  isExpanded(key: string, first = false): boolean {
    return this.graphExpanded[this.expansionKey(key)] ?? first;
  }

  setExpanded(key: string, expanded: boolean): void {
    this.graphExpanded[this.expansionKey(key)] = expanded;
  }

  private expansionKey(key: string): string {
    return key.includes('Force') ? `${this.forceAnalysisMode()}:${key}` : key;
  }

  // Kept for the session, not on this component, which every switch into an
  // analysis mode mounts afresh. Only explicit choices are remembered.
  readonly graphExpanded = inject(PanelFoldStateService).analysisGraphs;

  mechStateSub?: Subscription;
  private subscriptions = new Subscription();
  private rowCache?: { key: string; mechanism: unknown; rows: ForceAnalysisRow[] };

  constructor() {
    this.forceAnalysisFormGroup.patchValue(
      { mode: this.settingsService.forceAnalysisMode.value === 'dynamic' ? '1' : '0' },
      { emitEvent: false }
    );
  }

  ngOnInit(): void {
    this.mechStateSub = this.mechanismService.onMechUpdateState.subscribe((data) => {
      switch (data) {
        case 3:
          if (this.mechanismService.oneValidMechanismExists()) {
            this.mechanismService.onMechUpdateState.next(2);
          }
          break;
      }
    });

    this.subscriptions.add(
      this.compareForm.valueChanges.subscribe((value) => {
        if (!!value.compare !== this.comparison.compare) this.comparison.toggleCompare();
      })
    );

    // The toggle is one mechanism-wide setting, so the control and the service
    // mirror each other instead of the panel owning the value.
    this.subscriptions.add(
      this.forceAnalysisFormGroup.valueChanges.subscribe((value) => {
        const mode: ForceAnalysisMode = value.mode === '1' ? 'dynamic' : 'static';
        if (this.settingsService.forceAnalysisMode.value !== mode) {
          this.settingsService.forceAnalysisMode.next(mode);
        }
      })
    );
    this.subscriptions.add(
      this.settingsService.forceAnalysisMode.subscribe((mode) => {
        const control = mode === 'dynamic' ? '1' : '0';
        if (this.forceAnalysisFormGroup.value.mode !== control) {
          this.forceAnalysisFormGroup.patchValue({ mode: control }, { emitEvent: false });
        }
      })
    );
  }

  ngOnDestroy() {
    this.panelState.hoveredCoMLinkId = null;
    this.mechStateSub?.unsubscribe();
    this.subscriptions.unsubscribe();
  }

  forceAnalysisMode(): ForceAnalysisMode {
    return this.settingsService.forceAnalysisMode.value;
  }

  /** Joint id -> link ids and back, for one mechanism's reaction set. */
  private reactionIndex(mechanism: Mechanism | undefined): ForceReactionIndex | undefined {
    if (!mechanism?.isMechanismValid()) return undefined;
    return mechanism.getForceAnalysis(this.forceAnalysisMode()).reactionIndex;
  }

  /**
   * What a row calls the body it graphs -- the name the reader has seen on the
   * canvas, not the internal one.
   *
   * A cylinder's rod carries the id of the pin buried inside it, and a slider
   * block's ends in the letter of the sliding joint under it. Both were
   * printed straight into the label, so the panel offered a force on a link
   * the reader had never been shown and could not find.
   *
   * A body the drawing no longer holds has no name to give, and the id is not
   * one: it is where the buried joint would reappear if the lookup ever missed.
   * "That body" says nothing a reader can act on and nothing they have not been
   * shown, which is the right answer to a question with no answer.
   */
  private linkName(linkId: string): string {
    const body = this.mechanismService.links.find((link) => link.id === linkId);
    return body ? this.mechanismService.bodyLabel(body) : 'that body';
  }

  /**
   * One reaction a joint carries, named for what is on the other side of it.
   *
   * A slider's own point body is not one of them. The solver gives every
   * sliding joint a body named by its letter, and the force between the joint
   * and the bar it holds is already on this panel under the bar's own name.
   * What that body has of its own is the force in the slot, which is what sizes
   * a slide and is reachable from nowhere else -- so it is shown named after
   * what the slot presses on rather than after a body nobody has been shown.
   */
  private jointRow(jointId: string, linkId: string): ForceAnalysisRow {
    const slider = this.mechanismService.slotReactionOf(this.jointById(jointId));
    if (slider && slider.againstId === linkId) {
      return {
        jointId: slider.slot.id,
        jointName: this.jointName(slider.slot.id),
        linkId,
        linkName: slider.on,
        label: `Force on ${slider.on}`,
      };
    }
    return {
      jointId,
      jointName: this.jointName(jointId),
      linkId,
      linkName: this.linkName(linkId),
      label: `Force on ${this.linkName(linkId)}`,
    };
  }

  private jointName(jointId: string): string {
    return this.mechanismService.joints.find((joint) => joint.id === jointId)?.name ?? jointId;
  }

  /**
   * Whether this row would be the sliding joint's own point body, on a seal
   * whose slot is cut into a body that has a row of its own.
   *
   * The solver gives every prismatic joint a body keyed by the joint's own
   * letter (`pointBodies` in `force-solver.ts`), and what it reacts against is
   * the sum of the two forces the joint takes: the normal force in its slot and
   * the pin force on its rider. Where the slot is cut into a body -- and a
   * cylinder's always is, into its barrel -- that body carries the slot force
   * under its own name, so the point body's row repeated the barrel's name over
   * a different number. The reader saw the slide twice and had no way to tell
   * which was which.
   *
   * A grounded slot has nothing on the far side of it, so its point body is the
   * only row the slot force has anywhere and stays exactly as it was.
   */
  private isOwnPointBody(jointId: string, linkId: string): boolean {
    if (linkId !== jointId) return false;
    return this.mechanismService.sealedStructures().some((one) => one.seal.id === jointId);
  }

  /**
   * Rows are rebuilt only when the selection, the mode, or the mechanism
   * changes; the template reads them on every change-detection pass.
   */
  private cachedRows(kind: 'joint' | 'link', partId: string): ForceAnalysisRow[] {
    // The machine the selected part belongs to. Reactions are a property of one
    // machine, so a part in another one -- or in none, as an ungrounded chain is
    // -- must not be answered out of whichever mechanism came first.
    const mechanism = this.mechanismService.mechanismForId(partId);
    const key = `${kind}|${partId}|${this.forceAnalysisMode()}`;
    if (this.rowCache?.key === key && this.rowCache.mechanism === mechanism) {
      return this.rowCache.rows;
    }

    const index = this.reactionIndex(mechanism);
    let rows: ForceAnalysisRow[] = [];
    if (index && partId) {
      rows =
        kind === 'joint'
          ? (index.linksByJoint.get(partId) ?? [])
              .filter((linkId) => !this.isOwnPointBody(partId, linkId))
              .map((linkId) => this.jointRow(partId, linkId))
          : (index.jointsByLink.get(partId) ?? []).map((jointId) => {
              // A slot is named after the slider it belongs to: it has no
              // marker of its own and no name a reader has ever seen.
              const where =
                this.mechanismService.slotName(jointId) ?? `Joint ${this.jointName(jointId)}`;
              return {
                jointId,
                jointName: this.jointName(jointId),
                linkId: partId,
                linkName: this.linkName(partId),
                label: `Force at ${where}`,
              };
            });
      rows.sort((a, b) =>
        kind === 'joint'
          ? a.linkName.localeCompare(b.linkName)
          : a.jointName.localeCompare(b.jointName)
      );
    }
    this.rowCache = { key, mechanism, rows };
    return rows;
  }

  /** One row per link that reacts at the selected joint. */
  jointForceRows(): ForceAnalysisRow[] {
    return this.cachedRows('joint', this.shownJoint?.id ?? '');
  }

  /** In Force mode, does the selected joint have any graph to offer? */
  get jointForceHasGraphs(): boolean {
    return this.jointForceRows().length > 0 || !!this.shownJoint?.input;
  }

  /** In Force mode, does the selected link have any graph to offer? */
  get linkForceHasGraphs(): boolean {
    return this.linkForceRows().length > 0 || !!this.inputEffortJoint();
  }

  /**
   * One row per joint of the selected body, and of that body alone.
   *
   * A cylinder used to answer with both of its members here, whichever of them
   * the reader had picked -- from a time when a cylinder was one body to them
   * and two links to the solver. Each member has its own panel now (decision
   * S10), and answering both listed the whole part's joints against either
   * half: the far mount, the near mount, and the slide **twice**, once for the
   * barrel and once for the rod, under one name and over two different numbers.
   * A barrel now carries what pushes on the barrel -- its own end joint, and the
   * slide pressing in its slot -- and the rod what pushes on the rod.
   */
  linkForceRows(): ForceAnalysisRow[] {
    const rows = this.cachedRows('link', this.activeSrv.selectedLink?.id ?? '');
    const sealed = this.selectedCylinder;
    if (!sealed) return rows;
    // The buried barrel end alone (decision S11). It has no hitbox and no row
    // anywhere, and a pin reaction there is internal to a body the reader is
    // shown as one piece. The seal is not in that class any more: it is a
    // square a reader can point at, and the force between the barrel and the
    // rod is a number a cylinder is worth asking about.
    return rows.filter((row) => !isCylinderInner(sealed, this.jointById(row.jointId)!));
  }

  private jointById(id: string) {
    return this.mechanismService.joints.find((joint) => joint.id === id);
  }

  /** The sealed cylinder, when the selected body *is* one and not merely carrying one. */
  get selectedCylinder(): Cylinder | undefined {
    if (this.activeSrv.objType !== 'Link') return undefined;
    return this.mechanismService.cylinderOfBar(this.activeSrv.selectedLink);
  }

  /** Point at the thing on the grid these numbers describe, while asked to. */
  highlightCoM(on: boolean): void {
    this.panelState.hoveredCoMLinkId = on && this.shownType === 'Link' ? this.shownLink.id : null;
  }

  /**
   * Which analysis this panel is showing, as the noun the title starts with.
   *
   * It used to be an accordion inside the panel headed "Kinematic Analysis" --
   * a heading that only ever said what mode the reader had already chosen, and
   * one more thing to open before reaching a graph. The panel's own title says
   * it now.
   */
  get modeNoun(): string {
    return this.tabs.getCurrentTab() === TabID.FORCE ? 'Forces' : 'Kinematics';
  }

  /** The kinematics *of* a part, and the forces *on* it. */
  private get modePreposition(): string {
    return this.tabs.getCurrentTab() === TabID.FORCE ? 'on' : 'of';
  }

  /**
   * What to call the selected body: whatever the Edit panel calls it.
   *
   * Through `bodyLabel`, so there is one rule and not a second one here. This
   * had its own, and the two disagreed twice over. It headed both of a
   * cylinder's members `Cylinder GC`, after the part's two end joints -- so the
   * barrel and the rod, two bodies the reader can select apart and whose panels
   * hold different numbers, answered to one name while Edit was calling them
   * `Barrel GP` and `Rod PC`. And for everything else it printed the link's own
   * id, which for a bracket welded to a barrel mount holds the buried inner end
   * (D14, S11): `Link AA1D`, offering a joint the drawing never shows.
   */
  get selectedBodyLabel(): string {
    const body = this.shownLink;
    return body ? this.mechanismService.bodyLabel(body) : '';
  }

  inputEffortLabel(driven?: RealJoint): string {
    const joint = driven ?? this.activeSrv.selectedJoint;
    return joint instanceof PrisJoint ||
      joint?.connectedJoints.some((candidate) => candidate instanceof PrisJoint && candidate.input)
      ? 'Force'
      : 'Torque';
  }

  /**
   * The driven joint a selected cylinder carries, offered against the part too.
   *
   * A cylinder is driven at its seal, which used to be buried: no marker, no
   * hitbox, no row in the Edit panel, so the graph of the effort that drive has
   * to supply lived on a panel nobody could open. The seal is selectable now
   * (decision S11) and carries that graph on its own joint panel like every
   * other input -- and it stays here as well, because the reader who has picked
   * the cylinder is asking about the cylinder.
   *
   * **On the rod, which is the member that stands for the part.** The drive
   * acts between the two members and belongs to neither more than the other, so
   * it was offered against both -- one number under two headings, in a panel
   * whose whole point is now that the barrel's readings and the rod's are not
   * the same readings. The rod is the half the export catalog already lists the
   * cylinder under (`standsForCylinder`), so it is the half that carries this.
   */
  inputEffortJoint(): RealJoint | undefined {
    const sealed = this.selectedCylinder;
    if (!sealed || this.activeSrv.selectedLink?.id !== sealed.rod.id) return undefined;
    return cylinderJoints(sealed).find(
      (joint): joint is RealJoint => joint instanceof RealJoint && joint.input
    );
  }

  validMechanisms() {
    return this.mechanismService.oneValidMechanismExists();
  }

  forceAnalysisFormGroup = this.fb.group({
    mode: ['0', { updateOn: 'change' }],
  });
}
