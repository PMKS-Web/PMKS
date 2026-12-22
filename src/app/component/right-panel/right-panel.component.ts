import { TabID } from '../../selected-tab.service';
import { CHROME_MOVED } from '../../model/chrome-motion';
import {
  AfterViewInit,
  Component,
  ElementRef,
  inject,
  ChangeDetectionStrategy,
  DestroyRef,
  DoCheck,
  HostListener,
  viewChild,
} from '@angular/core';
import { whenModeChanges } from '../../services/mode-change-hooks';
import { animate, state, style, transition, trigger } from '@angular/animations';
import { NewGridComponent } from '../new-grid/new-grid.component';
import { gridStates, jointStates, linkStates, forceStates } from '../../model/utils';
import { ActiveObjService } from '../../services/active-obj.service';
import { MechanismService } from '../../services/mechanism.service';
import { RealLink } from '../../model/link';
import { SettingsService } from '../../services/settings.service';
import { Arc, Line } from '../../model/line';
import { Coord } from '../../model/coord';
import { SvgGridService } from '../../services/svg-grid.service';
import { TutorialService } from '../../services/tutorial.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { AnalysisSetupComponent } from '../analysis-setup/analysis-setup.component';
import { ExportPanelComponent } from '../export-panel/export-panel.component';
import { TutorialPanelComponent } from '../tutorial-panel/tutorial-panel.component';
import { TutorialLessonsComponent } from '../tutorial-lessons/tutorial-lessons.component';
import { SettingsPanelComponent } from '../settings-panel/settings-panel.component';
import { EquationPanelComponent } from '../equation-panel/equation-panel.component';
import { HelpPanelComponent } from '../help-panel/help-panel.component';
import { PanelSectionComponent } from '../BLOCKS/panel-section/panel-section.component';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { LinkageTableComponent } from '../linkage-table/linkage-table.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';

import { ViewportService } from '../../services/viewport.service';
@Component({
  selector: 'app-right-panel',
  templateUrl: './right-panel.component.html',
  styleUrls: ['./right-panel.component.scss'],
  animations: [
    trigger('openClose', [
      // ...
      // No width here: the drawer is as wide as the view controls it sits
      // above, which only the stylesheet can know -- see `--view-controls-width`.
      // An animation state is written onto the element and beats a stylesheet,
      // so a width here would be a second, silent opinion about it.
      state(
        'open',
        style({
          transform: 'translateX(0)',
        })
      ),
      state(
        'closed',
        style({
          // Clear of the 12px inset the drawer now floats at, plus a margin.
          // The old 10px was measured against a panel flush to the edge and
          // left a two-pixel sliver of it on screen.
          transform: 'translateX(calc(100% + 24px))',
          // And genuinely gone. Parked off the edge it still occupied the
          // page's width, so a closed drawer could be scrolled back into view.
          visibility: 'hidden',
        })
      ),
      state('openWide', style({})),
      // On a phone a page is docked at the bottom like the mode card (#396),
      // so it rises from the bottom edge rather than sliding in from the side.
      state('phoneOpen', style({ transform: 'translateY(0)' })),
      // An active tutorial step floats directly below the top nav strip so the
      // bottom mode sheet keeps its normal size and swipe behavior unchanged.
      state('phoneTopOpen', style({ transform: 'translateY(0)', opacity: 1 })),
      state('phoneClosed', style({ transform: 'translateY(100%)', visibility: 'hidden' })),
      transition('open => openWide', [animate('0.1s ease-in-out')]),
      transition('openWide => open', [animate('0.1s ease-in-out')]),
      transition('void => phoneTopOpen, phoneClosed => phoneTopOpen', [
        style({ transform: 'translateY(-14px)', opacity: 0 }),
        animate(
          '200ms cubic-bezier(0.22, 1, 0.36, 1)',
          style({ transform: 'translateY(0)', opacity: 1 })
        ),
      ]),
      transition('phoneOpen => phoneTopOpen', [
        style({ transform: 'translateY(-10px)', opacity: 0 }),
        animate(
          '180ms cubic-bezier(0.22, 1, 0.36, 1)',
          style({ transform: 'translateY(0)', opacity: 1 })
        ),
      ]),
      transition('phoneTopOpen => phoneClosed', [
        animate('160ms ease-in', style({ transform: 'translateY(-14px)', opacity: 0 })),
      ]),
      transition('phoneOpen => phoneClosed', [animate('0.18s ease-in')]),
      transition('* => *', [animate('0.3s ease-in-out')]),
    ]),
    // The page inside the frame, kept for as long as the frame takes to leave.
    //
    // The frame has always animated both ways, but the page was torn down the
    // instant the drawer closed -- so what slid away was an empty box. The
    // drawer appeared to vanish rather than leave, and the canvas, which frames
    // itself around the cards standing on it by measuring them, saw a drawer of
    // no height in the first frame and re-framed in one jump instead of
    // following the drawer out the way it follows it in.
    trigger('drawerCard', [
      // Nothing for the page itself to do: the frame moves and it goes along,
      // on the frame's own timing.
      transition('sole => void', [animate('0.3s ease-in-out', style({ opacity: 1 }))]),
      // Unless the tutorial's card is holding the frame open, in which case
      // nothing is traveling and the page has to leave on its own.
      transition('held => void', [animate('0.2s ease-in-out', style({ opacity: 0 }))]),
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    AnalysisSetupComponent,
    ExportPanelComponent,
    TutorialPanelComponent,
    TutorialLessonsComponent,
    SettingsPanelComponent,
    EquationPanelComponent,
    HelpPanelComponent,
    PanelSectionComponent,
    ButtonComponent,
    LinkageTableComponent,
    CloseButtonComponent,
  ],
})
export class RightPanelComponent implements DoCheck, AfterViewInit {
  activeObjService = inject(ActiveObjService);
  mechanismService = inject(MechanismService);
  settingsService = inject(SettingsService);
  svgService = inject(SvgGridService);
  /**
   * The tutorial asks to be shown rather than reaching in and setting the tab.
   *
   * A service that imported this component to open it would close the loop
   * this component's own page has already opened -- the tutorial page injects
   * the service -- so the request travels the other way.
   */
  private tutorial = inject(TutorialService);
  protected readonly lessons = inject(TutorialLessonsService);
  private readonly lessonPanel = viewChild(TutorialLessonsComponent);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly viewport = inject(ViewportService);
  private topWatch?: ResizeObserver;
  private topFrameSettle?: ReturnType<typeof setTimeout>;
  private lastTutorialTopBottom = 0;

  /**
   * Whether the tutorial's card is showing above whatever page is open.
   *
   * It is pinned rather than paged: a student following a step has to be able
   * to open Settings or Export without the thing they are following being put
   * away, so it is not one of the numbered pages and does not take the drawer
   * from one.
   */
  tutorialShowing(): boolean {
    return this.tutorial.isRunning() || this.lessons.visible();
  }

  /** The frame stands open for a page, for the tutorial, or for both. */
  frameOpen(): boolean {
    return RightPanelComponent.isOpen || this.tutorialShowing();
  }

  protected focusTutorialLesson(): void {
    this.lessonPanel()?.focusHeading();
  }

  /**
   * The phone's drawer has finished sliding shut, and is taken out of the
   * layout until it next moves. Slid off and hidden is not gone to iOS 26
   * Safari, which reads the fixed boxes on the window's edges, at any height
   * and however hidden, when it decides what to paint behind its bars (#396,
   * read on the hardware). Only `display: none` takes a box off its list.
   */
  protected parked = false;

  constructor() {
    // A setup drawer answers a question about one mode, so it goes when that
    // mode does. On a phone, any docked drawer occupies the mode sheet's place,
    // so switching modes always closes it and returns the reader to that mode.
    const stop = whenModeChanges((tab) => {
      if (this.viewport.isPhone()) RightPanelComponent.dismiss();
      else RightPanelComponent.closeSetupUnlessFor(tab);
    });
    // On a phone, tapping a part on the canvas while Analysis Setup is docked
    // dismisses Setup so the selected part's sheet is immediately reachable.
    const sub = this.activeObjService.onActiveObjChange.subscribe((type) => {
      if (
        !this.viewport.isPhone() ||
        !RightPanelComponent.isOpen ||
        (RightPanelComponent.openTab !== RightPanelComponent.KINEMATIC_SETUP_TAB &&
          RightPanelComponent.openTab !== RightPanelComponent.FORCE_SETUP_TAB)
      ) {
        return;
      }
      if (type === 'Joint' || type === 'Link' || type === 'Force') {
        RightPanelComponent.dismiss();
      }
    });
    inject(DestroyRef).onDestroy(() => {
      stop();
      sub.unsubscribe();
      this.topWatch?.disconnect();
      clearTimeout(this.topFrameSettle);
      document.documentElement.style.removeProperty('--tutorial-top-bottom');
    });
  }

  ngAfterViewInit(): void {
    const frame = this.host.nativeElement.querySelector<HTMLElement>('#rightPanel');
    if (!frame || typeof ResizeObserver === 'undefined') return;
    this.topWatch = new ResizeObserver(() => this.publishTopTutorial(frame));
    this.topWatch.observe(frame);
    this.publishTopTutorial(frame);
  }

  private publishTopTutorial(frame: HTMLElement): void {
    const root = document.documentElement.style;
    if (!this.isPhoneSoleTutorial() || this.parked) {
      if (this.lastTutorialTopBottom !== 0) {
        this.lastTutorialTopBottom = 0;
        root.removeProperty('--tutorial-top-bottom');
      }
      return;
    }
    const bottom = Math.round(frame.getBoundingClientRect().bottom);
    if (bottom <= 0) return;
    if (bottom !== this.lastTutorialTopBottom) {
      const had = this.lastTutorialTopBottom > 0;
      this.lastTutorialTopBottom = bottom;
      root.setProperty('--tutorial-top-bottom', `${bottom}px`);
      // Re-frame the canvas when folding/unfolding the top tutorial bar, while
      // leaving the drawing steady when peeking at Step details.
      if (had && !frame.querySelector('.phoneDetails')) {
        clearTimeout(this.topFrameSettle);
        this.topFrameSettle = setTimeout(() => CHROME_MOVED.next(true), 60);
      }
    }
  }

  static openTab = 0; //Default open tab to "Edit" /
  static isOpen = false; // Is the tab open?
  /**
   * The two setup drawers, one per analysis mode.
   *
   * Separate because they answer different questions with different fixes: a
   * mechanism that will not run and a force analysis that has nothing to react
   * against are not the same problem, and a reader refused by one mode should
   * not have to read past the other mode's list to find out why.
   *
   * Numbered like their neighbors because that is how this panel has always
   * been addressed; named because "5" at a call site says nothing.
   */
  static readonly KINEMATIC_SETUP_TAB = 5;
  static readonly FORCE_SETUP_TAB = 6;
  /**
   * Export Data, which is a drawer rather than a dialog for the same reason the
   * setups are: the canvas stays visible, so ticking a part is done next to the
   * drawing it is a part of.
   */
  static readonly EXPORT_TAB = 7;
  turnOnDebugger() {
    this.settingsService.isGridDebugOn = !this.settingsService.isGridDebugOn;
  }

  /**
   * Bumped when a drawer is asked for that is already showing.
   *
   * Pressing a mode that is not ready opens the setup that says why. Pressing
   * it again used to close that setup -- so the reader who did not spot it the
   * first time asked twice and got nothing. It draws attention to itself
   * instead, which is what the second press was asking for.
   */
  static attentionCount = 0;

  /** Ask for a drawer without ever closing it. */
  static insistOn(tabID: number): void {
    if (this.isOpen && this.openTab === tabID) {
      this.attentionCount++;
      return;
    }
    this.isOpen = true;
    this.openTab = tabID;
  }

  static tabClicked(tabID: number) {
    if (!this.isOpen) {
      this.isOpen = true;
      this.openTab = tabID;
    } else {
      if (this.openTab === tabID) {
        this.isOpen = false;
      } else {
        this.openTab = tabID;
      }
    }
  }

  /**
   * Whether the drawer is currently being pointed at.
   *
   * A class for one animation's length, taken off again so a second ask plays
   * it a second time rather than doing nothing.
   */
  attention = false;
  private shownAttention = 0;

  /**
   * The drawer's shape, as the canvas behind it cares about it: whether it is
   * there, and how much room it takes when it is.
   *
   * Announced from here rather than from each of the five places that open or
   * close a drawer, because that is five places to remember and this is one --
   * and the state is a static that any of them may set. Seeded with what is
   * already true, so the first check announces nothing.
   */
  private shownShape = this.drawerShape();
  private lastPhoneSoleTutorial = this.isPhoneSoleTutorial();

  protected lessonBand(): boolean {
    return !this.lessons.visible() && this.tutorial.isRunning() && !this.tutorial.onSummary();
  }

  private isPhoneSoleTutorial(): boolean {
    return this.viewport.isPhone() && this.lessonBand() && !RightPanelComponent.isOpen;
  }

  private drawerShape(): string {
    // On phones, utility/setup drawers sit behind a full-screen scrim as modal
    // overlays and should never bounce the dimmed canvas underneath. Only the
    // docked soleTutorial band shares the live viewport with the canvas.
    if (this.viewport.isPhone()) {
      return `phoneSoleTutorial:${this.isPhoneSoleTutorial()}`;
    }
    // `frameOpen`, not `isOpen`: the tutorial card opens the frame on its own,
    // so starting or ending it with no page open changes the drawer's shape
    // without any page changing. And the width class rather than one of the
    // two width questions -- switching an open drawer from Settings to Export
    // is 79px the canvas was never told about.
    return `${this.frameOpen()}:${this.drawerWidthClass()}`;
  }

  ngDoCheck(): void {
    const shape = this.drawerShape();
    if (shape !== this.shownShape) {
      this.shownShape = shape;
      const frame = this.host.nativeElement.querySelector<HTMLElement>('#rightPanel');
      if (frame) this.publishTopTutorial(frame);
      CHROME_MOVED.next();
    }
    if (RightPanelComponent.attentionCount !== this.shownAttention && !this.attention) {
      this.shownAttention = RightPanelComponent.attentionCount;
      this.attention = true;
      setTimeout(() => (this.attention = false), 650);
    }
  }

  onDrawerDone(toState: string, fromState?: string): void {
    this.parked = toState === 'phoneClosed';
    const frame = this.host.nativeElement.querySelector<HTMLElement>('#rightPanel');
    if (frame) this.publishTopTutorial(frame);
    if (fromState === 'void') return;
    if (this.viewport.isPhone()) {
      const sole = this.isPhoneSoleTutorial();
      if (sole === this.lastPhoneSoleTutorial) return;
      this.lastPhoneSoleTutorial = sole;
    }
    CHROME_MOVED.next(true);
  }

  /** Shut the drawer, whichever one is open. */
  close(): void {
    RightPanelComponent.dismiss();
  }

  /**
   * Escape shuts it, as Escape shuts everything else that is over the drawing.
   *
   * It closed a dialog, it cleared a selection, it now puts down a half-drawn
   * bar -- and it did nothing at all to the one panel covering a third of the
   * window, which had to be dismissed by its X. Ignored when nothing is open,
   * so a reader pressing Escape at the canvas still reaches whatever else
   * answers it.
   */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (RightPanelComponent.isOpen) RightPanelComponent.dismiss();
  }

  /** Shut the drawer from outside it, the mirror of `insistOn`. */
  static dismiss(): void {
    RightPanelComponent.isOpen = false;
  }

  /**
   * Close a setup drawer that no longer describes the mode being shown.
   *
   * Settings and Help are about the app rather than a mode, so they stay.
   */
  static closeSetupUnlessFor(tab: TabID): void {
    if (!this.isOpen) {
      return;
    }
    // Both setup drawers survive Edit, where their fixes are made: a part link
    // in the list takes the reader to Edit and selects the part, and the list
    // stays beside it, updating as each fix lands. The force drawer holds the
    // mass table too, whose header offers "Switch to Edit mode" -- a switch
    // that must not close the thing that offered it. Each leaves for the other
    // analysis mode and for Synthesis.
    const wanted =
      tab === TabID.FORCE
        ? RightPanelComponent.FORCE_SETUP_TAB
        : tab === TabID.ANALYZE
          ? RightPanelComponent.KINEMATIC_SETUP_TAB
          : -1;
    const isSetup =
      this.openTab === RightPanelComponent.FORCE_SETUP_TAB ||
      this.openTab === RightPanelComponent.KINEMATIC_SETUP_TAB;
    if (isSetup) {
      if (tab !== TabID.EDIT && this.openTab !== wanted) {
        this.isOpen = false;
      }
      return;
    }
    // Export is an analysis-mode command: there is nothing to take away from a
    // mechanism being drawn, and the drawer's own lists come from a solved
    // cycle that Edit is about to change.
    if (this.openTab === RightPanelComponent.EXPORT_TAB && wanted === -1) {
      this.isOpen = false;
    }
  }

  getOpenTab() {
    return RightPanelComponent.openTab;
  }

  /**
   * How much room the open page takes.
   *
   * One answer for the template's width class and for the shape the canvas is
   * told about, so a page cannot change the drawer's width without the canvas
   * hearing about it.
   *
   * Only the debug page, which holds a table rather than a panel, takes more
   * than the view controls' width. The export page used to as well, for the
   * note beside each machine's name -- and a drawer that changed width by
   * page broke the one line its left edge is meant to share with the view
   * controls under it. The note wraps now instead.
   */
  drawerWidthClass(): 'wide' | 'base' {
    return this.getOpenTab() === 4 ? 'wide' : 'base';
  }

  getIsOpen() {
    return RightPanelComponent.isOpen;
  }

  debugGetGridState() {
    return (
      NewGridComponent.debugGetGridState() +
      ' (' +
      gridStates[NewGridComponent.debugGetGridState()] +
      ')'
    );
  }

  debugGetJointState() {
    return (
      NewGridComponent.debugGetJointState() +
      ' (' +
      jointStates[NewGridComponent.debugGetJointState()] +
      ')'
    );
  }

  debugGetLinkState() {
    return (
      NewGridComponent.debugGetLinkState() +
      ' (' +
      linkStates[NewGridComponent.debugGetLinkState()] +
      ')'
    );
  }

  debugGetForceState() {
    return (
      NewGridComponent.debugGetForceState() +
      ' (' +
      forceStates[NewGridComponent.debugGetForceState()] +
      ')'
    );
  }

  getLinkDesiredOrder() {
    return RealLink.debugDesiredJointsIDs;
  }

  printMechanism() {
    console.log(this.mechanismService.mechanisms);
    console.log(this.mechanismService.links);
    console.log(this.mechanismService.joints);
  }

  redrawAllLinks() {
    console.log('Redrawing all links');
    this.mechanismService.links.forEach((link) => {
      (link as RealLink).reComputeDPath();
    });
  }

  printActiveObject() {
    switch (this.activeObjService.objType) {
      case 'Joint':
        console.log(this.activeObjService.selectedJoint);
        break;
      case 'Link':
        console.log(this.activeObjService.selectedLink);
        break;
      case 'Force':
        console.log(this.activeObjService.selectedForce);
        break;
      default:
        console.log('No active object');
    }
  }

  runGeometryUnitTests() {
    this.svgService.panZoomObject.zoomAtPoint(2, { x: 0, y: 0 });
    console.log('Running interseciton tests');
    let arc = new Arc(new Coord(0, 0), new Coord(0, 2), new Coord(0, 1));
    let arc2 = new Arc(new Coord(-1, 1), new Coord(1, 1), new Coord(0, 1));
    console.log('Arc intersects with arc2, should be infinite points:');
    console.log(arc.intersectsWith(arc2));

    let line = new Line(new Coord(1, 0), new Coord(1, 2));
    console.log('Arc intersects with line, should be one point:');
    console.log(arc.intersectsWith(line));

    let line2 = new Line(new Coord(0.8, 0), new Coord(0.8, 2));
    console.log('Arc intersects with line2, should be two points:');
    console.log(arc.intersectsWith(line2));
    console.log(line2.intersectsWith(arc));

    let line3 = new Line(new Coord(-1, 0), new Coord(0, 0));
    console.log('Arc intersects with line 3 but only at the end, no points:');
    console.log(line3.intersectsWith(arc));
    console.log(arc.intersectsWith(line3));

    let line4 = new Line(new Coord(0, 2), new Coord(-1, 2));
    console.log('Arc intersects with line 4 but only at the start, no points:');
    console.log(line4.intersectsWith(arc));
    console.log(arc.intersectsWith(line4));

    let arc3 = new Arc(new Coord(-1, 2), new Coord(-1, 0), new Coord(-1, 1));
    console.log('Arc intersects with arc3 but only at the start, no points:');
    console.log(arc3.intersectsWith(line3));
    console.log(line3.intersectsWith(arc3));

    let arcTest = new Arc(
      new Coord(-0.1926, -7.258),
      new Coord(1.038, -7.36),
      new Coord(0.422, -7.31)
    );
    let lineTest = new Line(new Coord(1, 9.95), new Coord(0.457, 0.52));
    console.log('Arc intersects with lineTest, should be undefined:');
    console.log(arcTest.intersectsWith(lineTest));
    console.log(lineTest.intersectsWith(arcTest));

    //Two circle intersection test
    let arc4 = new Arc(new Coord(0, -1), new Coord(0, 1), new Coord(0, 0));
    let arc5 = new Arc(new Coord(1, 1), new Coord(1, -1), new Coord(1, 0));
    console.log('Arc intersects with arc5, should be two points:');
    console.log(arc4.intersectsWith(arc5));
    console.log(arc5.intersectsWith(arc4));

    let arc6 = new Arc(new Coord(3.94, 3.12), new Coord(3.73, 4.33), new Coord(3.83, 3.73));
    let arc7 = new Arc(new Coord(3.49, 4.29), new Coord(3.91, 5.45), new Coord(3.67, 4.88));
    console.log('Arc intersects with arc5, should be two points:');
    console.log(arc6.intersectsWith(arc7));
    console.log(arc7.intersectsWith(arc6));

    //Check with lines that touch each other don't count as intersection
    let line5 = new Line(new Coord(0, 0), new Coord(1, 0));
    let line6 = new Line(new Coord(0.5, 0), new Coord(0.5, 1));
    console.log('Line intersects with line6, should be one point:');
    console.log(line5.intersectsWith(line6));
    console.log(line6.intersectsWith(line5));

    //These two arcs should not intersect
    let arc8 = new Arc(new Coord(0, 0.6), new Coord(0, -0.6), new Coord(0, 0));
    let arc9 = new Arc(new Coord(0.5, 0), new Coord(1.7, 0), new Coord(1.1, 0));
    console.log('Does not intersect, should be no points:');
    console.log(arc8.intersectsWith(arc9));
    console.log(arc9.intersectsWith(arc8));

    //These two arcs should not intersect
    let arc10 = new Arc(new Coord(1, 0), new Coord(-1, 0), new Coord(0, 0));
    let arc11 = new Arc(new Coord(1, 0.1), new Coord(-1, 0.1), new Coord(0, 0.1));
    console.log('Does not intersect, should be no points:');
    console.log(arc10.intersectsWith(arc11));
    console.log(arc11.intersectsWith(arc10));
  }
}
