import { readFlag, writeFlag } from '../stored-flag';
import { RightPanelComponent } from '../right-panel/right-panel.component';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  Injector,
  afterEveryRender,
  effect,
  inject,
} from '@angular/core';
import { animate, state, style, transition, trigger } from '@angular/animations';
import { SelectedTabService, TabID } from 'src/app/selected-tab.service';
import { SynthesisPanelComponent } from '../synthesis-panel/synthesis-panel.component';
import { EditPanelComponent } from '../edit-panel/edit-panel.component';
import { AnalysisPanelComponent } from '../analysis-panel/analysis-panel.component';
import { ViewportService } from '../../services/viewport.service';
import { ActiveObjService } from '../../services/active-obj.service';
import { AnalysisPanelStateService } from '../../services/analysis-panel-state.service';
import { ScrollShadowDirective } from '../../scroll-shadow.directive';
import { CHROME_MOVED } from '../../model/chrome-motion';
import { MatIcon } from '@angular/material/icon';
import { DragStateService } from '../../services/drag-state.service';
import { canvasHandle } from '../../services/canvas-handle';
import { armedToolPrompt } from '../../model/armed-tool-prompt';
import { SheetDrag } from './sheet-drag';
import { coastScroll } from './scroll-coast';
import { TransportService } from '../../services/transport.service';
import { NotificationService } from '../../services/notification.service';
import { SynthesisBuilderService } from '../../services/synthesis/synthesis-builder.service';
import { SvgGridService } from '../../services/svg-grid.service';
import {
  SheetHeight,
  SheetMetrics,
  settleHeight,
  sheetFloat,
  sheetHeights,
  tappedHeight,
  typingHeight,
} from '../../model/sheet-heights';

/**
 * How long after the sheet stops changing size the canvas is re-framed.
 *
 * Short enough that the camera glide feels immediate once a slide or drag
 * finishes, while still coalescing back-to-back layout ticks into one move.
 */
const SETTLE_MS = 40;

/**
 * How long the card takes to move between two heights: this much, plus a
 * little per pixel of the way, up to the most.
 */
const SLIDE_MS = 180;
const SLIDE_MAX_MS = 360;
/**
 * Fast out of the gate, gently into the stop: a released card is already
 * moving at the finger's speed, so it must not start slowly.
 */
const SLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** The tutorial's band folded to its step row, before it has been measured so. */
const BAND_FOLDED_PX = 60;

/** Keep Small detents crisp at the primary row boundary without slicing the next heading. */
const PEEK_PX = 0;

/** Where the top strip's cards end: `$top-strip-bottom` in left-tabs.vars. */
const STRIP_BOTTOM_PX = 60;

/** Remembers that the reader has opened the card once, so the tip stops. */
const SWIPE_TIP_KEY = 'sheetSwipeTipSeen';

/** How long the keyboard takes to come up before a focused field is scrolled to. */
const KEYBOARD_SETTLE_MS = 350;

/** How long a first-time reader looks at the card before the tip appears. */
const SWIPE_TIP_DELAY_MS = 1500;

@Component({
  selector: 'app-left-tabs',
  templateUrl: './left-tabs.component.html',
  styleUrls: ['./left-tabs.component.scss'],
  animations: [
    trigger('openClose', [
      // ...
      // The card's own width, plus the gap it keeps from the window on one side
      // and the room its shadow needs on the other -- `$card-inset` and
      // `$shadow-room` in left-tabs.vars.scss. An animation state is a style
      // written onto the element, so it beats the stylesheet and these two have
      // to be kept in step by hand: 270 + 12 + 16, and 400 + 12 + 16.
      state(
        'open',
        style({
          transform: 'translateX(0)',
          width: '298px', //Be careful, there are multiple places to change this value
        })
      ),
      state(
        'closed',
        style({
          transform: 'translateX(calc(-100% - 100px))',
        })
      ),
      state(
        'openWide',
        style({
          width: '428px', //Be careful, there are multiple places to change this value
        })
      ),
      state(
        'openExpanded',
        style({
          width: '548px',
        })
      ),
      transition('open => openWide', [animate('0.1s ease-in-out')]),
      transition('openWide => open', [animate('0.1s ease-in-out')]),
      transition('openWide <=> openExpanded', [animate('0.16s ease-in-out')]),
      transition('* => *', [animate('0.3s ease-in-out')]),
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    SynthesisPanelComponent,
    EditPanelComponent,
    AnalysisPanelComponent,
    MatIcon,
    ScrollShadowDirective,
  ],
})
/**
 * The panel down the left: whatever the current mode has to say about the
 * selected part.
 *
 * The mode buttons that used to sit beside it have moved to the strip along the
 * top, so this is now only the drawer they open. It keeps its own slide, which
 * is why it is still a component rather than a bare @if in the shell.
 */
export class LeftTabsComponent implements AfterViewInit, OnDestroy {
  tabs = inject(SelectedTabService);
  viewport = inject(ViewportService);
  private svgGrid = inject(SvgGridService, { optional: true });
  private active = inject(ActiveObjService);
  private panelState = inject(AnalysisPanelStateService);
  protected readonly tutorial = inject(TutorialService);
  private readonly lessons = inject(TutorialLessonsService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  // `effect` is created in ngAfterViewInit, which is outside the injection
  // context it wants, so it is handed one.
  private injector = inject(Injector);

  /** The card's height lives on the tab service: the canvas sets it too. */
  readonly sheetHeight = this.tabs.sheetHeight;
  /** Wider analysis drawer on desktop/landscape tablet when viewing part graphs. */
  get isAnalysisExpanded(): boolean {
    return (
      this.tabs.isAnalysisMode() &&
      !this.viewport.isPhone() &&
      this.panelState.widePanel() &&
      (this.active.graphType === 'Joint' || this.active.graphType === 'Link')
    );
  }

  private dragState = inject(DragStateService);

  constructor() {
    // Every render, because what decides the card's heights -- the panel's
    // content, which part is selected, a refusal strip arriving -- changes
    // with no event of its own. Coalesced to one measurement a frame.
    afterEveryRender(() => this.scheduleMeasure());
  }

  private synthesis = inject(SynthesisBuilderService);

  /** Whether the grid is the next thing to touch: a canvas tool, or a synthesis position to place. */
  private get toolArmed(): boolean {
    return this.dragState.isPlacingTool || this.placingPosition !== undefined;
  }

  /** The synthesis position a press on the grid would place, while placing is armed. */
  private get placingPosition(): number | undefined {
    if (this.tabs.getCurrentTab() !== TabID.SYNTHESIZE || !this.synthesis.armed) return undefined;
    return this.synthesis.getFirstUndefinedPose();
  }

  /** What an armed canvas tool wants next, said in the card's title row. */
  get toolPrompt(): string | undefined {
    const position = this.placingPosition;
    if (position !== undefined) {
      return `Press where position ${position} of 3 goes, then drag the way it faces.`;
    }
    if (!this.dragState.isPlacingTool) return undefined;
    return armedToolPrompt(this.dragState.grid, true, this.dragState.stroke.live);
  }

  cancelTool(): void {
    if (this.placingPosition !== undefined) this.synthesis.setArmed(false);
    else canvasHandle()?.cancelCanvasTool();
  }

  readonly transport = inject(TransportService);
  private notify = inject(NotificationService);

  /**
   * Play or pause. A machine that cannot run keeps its Play, grayed, and a
   * press says why rather than doing nothing.
   */
  pressPlay(): void {
    if (!this.transport.canPlay) {
      this.notify.refusal('sheet-play', this.transport.refusal);
      return;
    }
    if (this.tutorial.eventPrompt('stop')) this.transport.stop();
    else this.transport.togglePlay();
  }

  /** The analysis transport is pinned under the card, so the card stands on it. */
  get onTransport(): boolean {
    return this.tabs.isAnalysisMode();
  }

  // ---- the three heights ------------------------------------------------

  /** How tall each height came out at the last measurement. */
  private px: Record<SheetHeight, number> = { small: 0, half: 0, full: 0 };

  /** Whether the card has anything more to show than Small does. */
  get canGrow(): boolean {
    return this.px.full > this.px.small + 8;
  }

  // Graphs have three useful sizes. The handle also lets keyboard users
  // reach the full plot without dragging.
  private get nextHandleHeight(): SheetHeight {
    if (
      this.tabs.isAnalysisMode() &&
      this.sheetHeight() === 'half' &&
      this.px.full > this.px.half + 1
    ) {
      return 'full';
    }
    return tappedHeight(this.sheetHeight(), this.px);
  }

  get handleLabel(): string {
    const height = this.sheetHeight();
    // A Half folded into Full is Full to the reader.
    const px = this.px[height];
    const name = px <= this.px.small + 1 ? 'Small' : px >= this.px.full - 1 ? 'Full' : 'Half';
    return `Panel, ${name}. ${this.nextHandleHeight === 'small' ? 'Show less' : 'Show more'}`;
  }

  /** The panel element, once rendered. */
  private panel?: HTMLElement;
  private drag?: SheetDrag;
  /** The click a drag's release produces, which is not a tap on the grabber. */
  private swallowNextClick = false;
  private measureFrame?: number;
  /** Animate the next change of height: the reader or the app chose it. */
  private animateNext = false;
  /** The height the card was at before a tool dropped it to Small. */
  private beforeTool?: SheetHeight;
  /** The height last chosen in each mode, which the mode opens at next time. */
  private heightByMode = new Map<TabID, SheetHeight>();
  private lastTab?: TabID;

  onHandleClick(): void {
    if (this.swallowNextClick) {
      this.swallowNextClick = false;
      return;
    }
    if (!this.canGrow && this.sheetHeight() === 'small') return;
    this.chooseHeight(this.nextHandleHeight);
  }

  handleDragStart(event: PointerEvent): void {
    this.swallowNextClick = false;
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    this.drag?.start(event.clientY, event.timeStamp);
  }

  handleDragMove(event: PointerEvent): void {
    this.drag?.move(event.clientY, event.timeStamp);
  }

  handleDragEnd(event: PointerEvent): void {
    if (this.drag?.end(event.clientY, event.timeStamp)) this.swallowNextClick = true;
  }

  /** The reader (or the app on their behalf) picked a height. */
  chooseHeight(height: SheetHeight): void {
    this.animateNext = true;
    if (height === this.sheetHeight()) {
      this.scheduleMeasure();
      return;
    }
    this.sheetHeight.set(height);
  }

  private scheduleMeasure(): void {
    if (this.measureFrame !== undefined || !this.panel) return;
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = undefined;
      this.measure();
    });
  }

  /**
   * Work out the three heights from what the card holds now, and put the
   * card at the one chosen. Also where the app's own moves are made, because
   * this is the one place that sees every change of mode and tool.
   */
  private measure(): void {
    const panel = this.panel;
    if (!panel) return;
    if (!this.viewport.isPhone()) {
      if (panel.style.height) panel.style.removeProperty('height');
      return;
    }
    this.followMode();
    this.followTool();
    this.followTutorial();
    if (this.drawerOpen) {
      this.publishBand(panel, 0);
      return;
    }
    if (this.drag?.dragging) return;
    const metrics = this.metrics(panel);
    this.px = sheetHeights(metrics);
    // New stops can make the same height float differently.
    this.write(panel);
    const target = this.typing ? typingHeight(metrics) : this.px[this.sheetHeight()];
    this.markOpen(this.viewport.isPhone() && target > this.px.small + 1);
    const now = Math.round(panel.getBoundingClientRect().height);
    if (Math.abs(now - target) <= 1 && panel.style.height) {
      this.animateNext = false;
      return;
    }
    const from = panel.style.height ? now : target;
    panel.style.height = `${target}px`;
    const runningSlide = panel.getAnimations().some((a) => a.playState === 'running');
    const smoothContentResize = !this.typing && Math.abs(target - from) >= 6 && !runningSlide;
    if ((this.animateNext || smoothContentResize) && from !== target) {
      this.slide(panel, from, target);
    }
    this.animateNext = false;
  }

  /** Entering a mode opens the card at the height last chosen in it. */
  private followMode(): void {
    const tab = this.tabs.getCurrentTab();
    if (tab === this.lastTab) return;
    if (this.lastTab !== undefined) this.heightByMode.set(this.lastTab, this.sheetHeight());
    this.lastTab = tab;
    const remembered = this.heightByMode.get(tab) ?? (tab === TabID.SYNTHESIZE ? 'half' : 'small');
    this.beforeTool = undefined;
    if (remembered !== this.sheetHeight()) {
      this.animateNext = true;
      this.sheetHeight.set(remembered);
    }
  }

  /**
   * Arming a tool drops the card to Small, because the grid is the next thing
   * to touch; when the tool finishes, the card goes back to where it was.
   */
  private followTool(): void {
    const armed = this.toolArmed;
    if (armed && this.beforeTool === undefined) {
      this.beforeTool = this.sheetHeight();
      if (this.beforeTool !== 'small') this.chooseHeight('small');
    } else if (!armed && this.beforeTool !== undefined) {
      const back = this.beforeTool;
      this.beforeTool = undefined;
      if (this.sheetHeight() === 'small' && back !== 'small') this.chooseHeight(back);
    }
  }

  private lastStep?: number;

  /** Each tutorial step starts with the card at Small, the grid in view. */
  private followTutorial(): void {
    const step = this.tutorial.isRunning() ? this.tutorial.viewedStep : undefined;
    if (step === this.lastStep) return;
    this.lastStep = step;
    if (step !== undefined && this.sheetHeight() !== 'small') this.chooseHeight('small');
  }

  private metrics(panel: HTMLElement): SheetMetrics {
    const scroller = this.scrollerIn(panel);
    const frame = panel.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    const natural = this.naturalHeight(panel, frame.height);
    // Down to the end of the primary row, measured in the scroller's content
    // so a panel scrolled away from its top still knows where its row ends.
    // A title standing above the scroller (the synthesis design's) does not
    // scroll, so it is measured where it is; and whatever is pinned under the
    // scroller (synthesis's Generate Solutions) shows at every height.
    const primary = this.primaryIn(scroller) ?? this.primaryIn(panel);
    const pinned = Math.max(0, frame.bottom - box.bottom);
    const inside = primary !== null && scroller.contains(primary);
    const end = !primary
      ? box.top - frame.top + scroller.scrollHeight
      : inside
        ? primary.getBoundingClientRect().bottom -
          box.top +
          scroller.scrollTop +
          box.top -
          frame.top
        : primary.getBoundingClientRect().bottom - frame.top;
    const noPeek = primary?.hasAttribute('data-sheet-no-peek') ?? false;
    const small = Math.ceil(
      end + (primary && !noPeek ? PEEK_PX : 0) + (scroller === panel ? 0 : pinned)
    );
    // The tutorial's band stands on the card, and what is under the drawing
    // is counted together: the card gives up the band's height (#396).
    const band = bandHeight();
    const bandManualFold = !!document.querySelector(
      '#rightPanel.soleTutorial .tutorialCard.phoneFolded'
    );
    this.publishBand(panel, band);
    // The band is whole at Small and one row above it, and only one of the
    // two can be measured at a time: each is kept from when it was last seen.
    if (band > 0) {
      if (this.sheetOpen || bandManualFold) this.bandFolded = band;
      else if (!document.querySelector('#rightPanel .phoneDetails')) this.bandWhole = band;
    }
    const analysisGraphs =
      this.tabs.isAnalysisMode() &&
      (this.active.graphType === 'Joint' || this.active.graphType === 'Link');
    const transport = Math.max(0, Math.round(window.innerHeight - frame.bottom));
    let analysisOverrides: Partial<SheetMetrics> = {};
    if (analysisGraphs) {
      const drawingShare = this.viewport.isShort() ? 0.17 : 0.21;
      const minGap = 40;
      const fullCap = Math.round(
        window.innerHeight - STRIP_BOTTOM_PX - drawingShare * window.innerHeight - transport
      );
      const minHalf = Math.round(window.innerHeight * 0.44 - transport);
      // Aim for 55% including transport. On short screens allow enough
      // room for the plot and its time axis before handing off to Full.
      const splitBudget = Math.max(416, window.innerHeight * 0.55);
      const maxHalf = Math.max(
        minHalf,
        Math.min(Math.round(splitBudget - transport), fullCap - minGap - 4)
      );
      const graphBottom = this.analysisHalfBottom(scroller, box, frame, maxHalf);
      const halfPx =
        graphBottom !== null
          ? Math.min(maxHalf, Math.max(minHalf, Math.ceil(graphBottom + 12)))
          : Math.min(maxHalf, Math.round(window.innerHeight * 0.56 - transport));
      analysisOverrides = {
        drawingShare,
        halfPx,
        minGap,
        // Keep Full pinned to the same height across Position, Velocity,
        // Acceleration, Magnitude, and X & Y tabs instead of bouncing whenever
        // a tab has one stats row fewer or more.
        natural: Math.max(natural, fullCap),
      };
    } else if (transport > 150) {
      // Unsynced multi-mechanism rows make the transport tall; relax drawingShare
      // slightly so All Mechanisms still has room to expand and keeps its grabber.
      analysisOverrides = { drawingShare: 0.22, minGap: 48 };
    }
    return {
      viewport: window.innerHeight,
      stripBottom: STRIP_BOTTOM_PX,
      band: band > 0 ? (bandManualFold ? band : (this.bandWhole ?? band)) : 0,
      bandFolded: band > 0 ? (this.bandFolded ?? BAND_FOLDED_PX) : 0,
      transport,
      // The empty Edit panel removes its hints while a tool is active.
      // Its old height would briefly reopen the sheet over the canvas.
      natural: this.toolArmed && primary?.closest('.helpPanel') ? small : natural,
      small,
      ...analysisOverrides,
    };
  }

  /**
   * Bottom of the active analysis graph's stats table (when it fits cleanly
   * under `maxHalf`) or its plot element in card coordinates, so Half shows
   * the whole chart cleanly without slicing a stats row or covering the canvas.
   */
  private analysisHalfBottom(
    scroller: HTMLElement,
    box: DOMRect,
    frame: DOMRect,
    maxHalf: number
  ): number | null {
    const bottomOf = (el: Element | null): number | null => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return null;
      return rect.bottom - box.top + scroller.scrollTop + (box.top - frame.top);
    };
    const statsBottom = bottomOf(
      scroller.querySelector<HTMLElement>(
        'app-analysis-graph-section:not(.phoneHidden) .statsTable'
      )
    );
    if (statsBottom !== null && statsBottom + 10 <= maxHalf) return statsBottom;
    const chartBottom = bottomOf(
      scroller.querySelector<HTMLElement>(
        'app-analysis-graph-section:not(.phoneHidden) app-analysis-apex-chart'
      )
    );
    const xTitleBottom = bottomOf(
      scroller.querySelector(
        'app-analysis-graph-section:not(.phoneHidden) .apexcharts-xaxis-title-text'
      )
    );
    if (chartBottom !== null || xTitleBottom !== null) {
      return Math.max(chartBottom ?? 0, xTitleBottom ?? 0);
    }
    return bottomOf(
      scroller.querySelector<HTMLElement>('app-analysis-graph-section:not(.phoneHidden) .graphBody')
    );
  }

  /** How tall the panel's content was when it last could be read, whatever the card's height. */
  private contentPx?: number;
  /** Whether the content may have changed since then: new elements, or a new width. */
  private contentStale = true;

  /**
   * How tall the card would be with nothing capping it.
   *
   * While something is out of sight, that is the card's height plus what is
   * hidden. When nothing is, the content fits and may be shorter than the
   * card -- a drag let go past Full, or a part with less to say selected at
   * Full -- and the card's own height would hand back as the content's
   * whatever extra it was stretched by, so the card would never come back
   * down. The content is then read with the card's height lifted, once per
   * change to it rather than once a frame.
   */
  private naturalHeight(panel: HTMLElement, card: number): number {
    const hidden = this.hiddenBelow(panel);
    if (hidden > 0) {
      this.contentPx = Math.ceil(card + hidden);
      this.contentStale = false;
      return this.contentPx;
    }
    const most = Math.ceil(card);
    // A running slide writes the height over the element's own, so the
    // content cannot be read under it; the slide's end measures again.
    if (panel.getAnimations().length) {
      return this.contentStale ? most : Math.min(most, this.contentPx ?? most);
    }
    if (this.contentStale || this.contentPx === undefined) {
      this.contentPx = this.unclampedHeight(panel);
      this.contentStale = false;
    }
    return Math.min(most, this.contentPx);
  }

  /** The panel's height with the card's written height taken off it for a moment. */
  private unclampedHeight(panel: HTMLElement): number {
    const scroller = this.scrollerIn(panel);
    const scrolled = scroller.scrollTop;
    const written = panel.style.height;
    panel.style.removeProperty('height');
    const px = Math.ceil(panel.getBoundingClientRect().height);
    panel.style.height = written;
    scroller.scrollTop = scrolled;
    return px;
  }

  /**
   * How much of the panel is out of sight below the card's current height:
   * the most any box inside it is overflowing, whether it scrolls (the Edit
   * panel's card) or clips (the synthesis chooser, which has no scroll of its
   * own and is simply cut off).
   */
  private hiddenBelow(panel: HTMLElement): number {
    // The scroller always counts, however far Small has squeezed it; any other
    // box only once it is big enough to be a region rather than a clipped label.
    const scroller = this.scrollerIn(panel);
    let most = scroller === panel ? 0 : scroller.scrollHeight - scroller.clientHeight;
    for (const el of this.overflowBoxes(panel)) {
      if (el.clientHeight < 40) continue;
      most = Math.max(most, el.scrollHeight - el.clientHeight);
    }
    return most;
  }

  /** Every box in the page that scrolls or clips, found again only when the DOM changes. */
  private boxes?: HTMLElement[];
  private domWatch?: MutationObserver;

  private overflowBoxes(panel: HTMLElement): HTMLElement[] {
    if (this.boxes) return this.boxes;
    const page = panel.querySelector<HTMLElement>(
      ':scope > .page1, :scope > .page2, :scope > .page3'
    );
    if (!page) return [];
    this.boxes = [page, ...Array.from(page.querySelectorAll<HTMLElement>('*'))].filter((el) =>
      /auto|scroll|hidden/.test(getComputedStyle(el).overflowY)
    );
    return this.boxes;
  }

  /**
   * What scrolls inside the card: the panel's own card where it scrolls
   * itself (the Edit panel's, the synthesis design), or the page around a
   * card that does not.
   */
  private scrollerIn(panel: HTMLElement): HTMLElement {
    const boxes = this.overflowBoxes(panel);
    const page = boxes[0];
    if (!page) return panel;
    const scrolls = boxes.find(
      (el) =>
        el !== page && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > 0
    );
    return scrolls ?? page;
  }

  /**
   * Where Small ends: the last thing the panel marks as its primary row, or
   * its title when it marks none.
   */
  private primaryIn(scroller: HTMLElement): HTMLElement | null {
    const shown = (el: Element): boolean => el.getBoundingClientRect().height > 0;
    const marked = Array.from(
      scroller.querySelectorAll<HTMLElement>('[data-sheet-primary]')
    ).filter(shown);
    if (marked.length) {
      return marked.reduce((a, b) =>
        a.getBoundingClientRect().bottom >= b.getBoundingClientRect().bottom ? a : b
      );
    }
    const title = scroller.querySelector<HTMLElement>(
      '.sectionHead, .mechHead, .helpTitle, .chooser__head, .work__head'
    );
    return title && shown(title) ? title : null;
  }

  // ---- a drag on the card's body ----------------------------------------

  /**
   * A vertical drag anywhere on the card that is not a control moves the
   * card, the way a phone's own sheets go: upward until it is Full, downward
   * once its content is scrolled to the top. Otherwise the same finger
   * scrolls the panel.
   */
  private listenForBodyDrag(panel: HTMLElement): void {
    // Only what answers a vertical drag itself: a number dragged by its
    // label, a slider, a graph read by sliding along it. A text field, a
    // button or the title still lets a vertical drag move the card, as a map
    // app's sheet does; a tap on them is untouched, because a tap never
    // travels past the slop.
    const ownsItsDrag =
      '[role="slider"], input[type="range"], [numberDrag], canvas, app-analysis-graph, textarea:focus, input:focus';
    let candidate = false;
    let decided = false;
    let onBand = false;
    let startX = 0;
    let startY = 0;
    let scroller: HTMLElement = panel;
    // Heard on the document, because the sheet is two elements when the
    // tutorial's band stands on the card, and a drag on either moves it.
    const start = (event: TouchEvent): void => {
      const el = event.target as Element | null;
      onBand = !!el?.closest('#rightPanel.soleTutorial');
      candidate =
        this.viewport.isPhone() &&
        event.touches.length === 1 &&
        !!el &&
        (onBand || panel.contains(el)) &&
        !el.closest(ownsItsDrag) &&
        !el.closest('.stepBody, .summaryBody');
      decided = false;
      this.scrollHandoff = undefined;
      // A finger on the card stops content still coasting from the last one.
      this.stopCoast();
      if (!candidate) return;
      const touch = event.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      scroller = this.scrollerIn(panel);
      this.drag?.start(touch.clientY, event.timeStamp);
    };
    const move = (event: TouchEvent): void => {
      if (!candidate || !this.drag) return;
      const touch = event.touches[0];
      if (!decided) {
        const dy = touch.clientY - startY;
        const across = Math.abs(touch.clientX - startX);
        if (Math.max(Math.abs(dy), across) <= SheetDrag.SLOP_PX) return;
        decided = true;
        const up = dy < 0;
        // The band and the title row are the sheet's own and always move it;
        // inside the content, an upward drag does while the card can still
        // grow, and a downward one once the content is back at its top.
        const inHead = onBand || !scroller.contains(event.target as Node);
        const canGrow = this.px.full - Math.round(panel.getBoundingClientRect().height) > 1;
        const ours = Math.abs(dy) > across && (inHead || (up ? canGrow : scroller.scrollTop <= 0));
        if (!ours) {
          candidate = false;
          this.drag.abandon();
          return;
        }
        // Grown to Full, the same finger goes on scrolling the content.
        if (!inHead && up) this.scrollHandoff = { scroller, from: scroller.scrollTop };
      }
      if (this.drag.move(touch.clientY, event.timeStamp)) event.preventDefault();
    };
    const finish = (event: TouchEvent): void => {
      if (!candidate) return;
      candidate = false;
      const touch = event.changedTouches[0];
      if (touch) this.drag?.end(touch.clientY, event.timeStamp);
      this.scrollHandoff = undefined;
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', finish, { passive: true });
    document.addEventListener('touchcancel', finish, { passive: true });
    this.stopBodyDrag = () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', finish);
      document.removeEventListener('touchcancel', finish);
    };
  }

  /** Set while a drag that began in the content may scroll it once the card is Full. */
  private scrollHandoff?: { scroller: HTMLElement; from: number };
  private stopBodyDrag?: () => void;
  /** Stops content still coasting from a hand-off, if any is. */
  private stopCoast = (): void => undefined;

  // ---- the first-time tip -----------------------------------------------

  private tipSeen = readFlag(SWIPE_TIP_KEY, 'true');
  private tipReady = false;

  /**
   * A first-time reader is told once that the card swipes up. Only while it
   * is Small with more to show, and never over something asking for their
   * attention already: a tool's prompt, the tutorial or its offer.
   */
  get showSwipeTip(): boolean {
    return (
      this.tipReady &&
      !this.tipSeen &&
      this.viewport.isPhone() &&
      this.tabs.isTabVisible() &&
      this.sheetHeight() === 'small' &&
      this.canGrow &&
      !this.toolPrompt &&
      !this.drawerOpen &&
      this.notify.live.length === 0 &&
      !this.tutorial.offerVisible() &&
      !this.tutorial.isRunning()
    );
  }

  openFromTip(): void {
    this.retireTip();
    this.chooseHeight('half');
  }

  retireTip(): void {
    if (this.tipSeen) return;
    this.tipSeen = true;
    writeFlag(SWIPE_TIP_KEY);
  }

  get panelAnimationState(): string {
    if (!this.tabs.isTabVisible()) return 'closed';
    if (this.isAnalysisExpanded) return 'openExpanded';
    return this.tabs.isWidePanel() ? 'openWide' : 'open';
  }

  /**
   * How tall the card is, for whatever stands on it.
   *
   * The tip and the grabber are placed from `--sheet-height`, and the canvas
   * frames the drawing into what the card leaves.
   */
  ngAfterViewInit(): void {
    const panel = this.host.nativeElement.querySelector('.panel') as HTMLElement | null;
    if (!panel || typeof ResizeObserver === 'undefined') return;
    this.panel = panel;
    this.publishHeight(panel);
    this.heightWatch = new ResizeObserver(() => this.publishHeight(panel));
    this.heightWatch.observe(panel);
    // The drag moves the whole sheet, band and card together, so its top stays
    // under the finger. When the band folds past Small the card grows by what
    // the band gave up: the band collapses and the content slides up (#396).
    this.drag = new SheetDrag({
      current: () => Math.round(panel.getBoundingClientRect().height) + this.bandNow(),
      bounds: () => this.sheetBounds(),
      follow: (total) => {
        panel.getAnimations().forEach((a) => a.cancel());
        this.host.nativeElement.classList.add('sheetDragging');
        const { min, max } = this.sheetBounds();
        const openAt = Math.min(SheetDrag.SLOP_PX, Math.max(1, (max - min) / 2));
        this.markOpen(max > min && total > min + openAt);
        panel.style.height = `${Math.max(0, total - this.bandNow())}px`;
      },
      overflow: (excess) => {
        const handoff = this.scrollHandoff;
        if (!handoff) return false;
        handoff.scroller.scrollTop = handoff.from + excess;
        return true;
      },
      release: (total, speed) => {
        this.host.nativeElement.classList.remove('sheetDragging');
        const px = total - this.bandNow();
        // Upward on screen is a negative speed.
        const climb = -speed;
        const handoff = this.scrollHandoff;
        if (handoff && climb > 0 && handoff.scroller.scrollTop > handoff.from) {
          this.stopCoast = coastScroll(handoff.scroller, climb);
        }
        const next = settleHeight(this.sheetHeight(), px, speed, this.px);
        this.animateNext = true;
        this.sheetHeight.set(next);
        // Even when it lands where it began, the card goes back to that
        // height rather than staying wherever the finger let go.
        this.scheduleMeasure();
        this.publishHeight(panel);
      },
    });
    this.listenForBodyDrag(panel);
    this.domWatch = new MutationObserver(() => {
      this.boxes = undefined;
      this.contentStale = true;
    });
    this.domWatch.observe(panel, { childList: true, subtree: true });
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onKeyboard);
    window.visualViewport?.addEventListener('scroll', this.onKeyboard);
    // A field the reader is typing in stays in sight above the keyboard, and
    // the edited part stays visible in the clear canvas band above the sheet.
    panel.addEventListener('focusin', (event) => {
      const field = event.target as HTMLElement | null;
      if (!this.viewport.isPhone() || !field?.matches('input, textarea, select')) return;
      requestAnimationFrame(() => this.svgGrid?.keepSelectedInView(true));
      setTimeout(() => {
        if (field !== document.activeElement) return;
        field.scrollIntoView({ block: 'nearest' });
        this.svgGrid?.keepSelectedInView(true);
      }, KEYBOARD_SETTLE_MS);
    });
    this.tipTimer = setTimeout(() => {
      this.tipReady = true;
      this.scheduleMeasure();
    }, SWIPE_TIP_DELAY_MS);

    effect(
      () => {
        const height = this.sheetHeight();
        // Opened once, any way at all: the reader has found it.
        if (height !== 'small') this.retireTip();
        // Back to Small is back to the primary row, at the top of the panel.
        if (height === 'small') this.scrollerIn(panel).scrollTop = 0;
        this.animateNext = true;
        this.scheduleMeasure();
      },
      { injector: this.injector }
    );
  }

  private readonly onResize = (): void => {
    // A new width wraps the panel's lines anew.
    this.contentStale = true;
    this.scheduleMeasure();
  };

  /**
   * The card rides on the on-screen keyboard while a field has focus: the
   * keyboard's height is published so the card can stand on it.
   */
  private readonly onKeyboard = (): void => {
    const view = window.visualViewport;
    const keyboard = view ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
    const root = document.documentElement.style;
    const typing = keyboard > 80;
    if (typing) root.setProperty('--keyboard-inset', `${Math.round(keyboard)}px`);
    else root.removeProperty('--keyboard-inset');
    if (typing !== this.typing) this.animateNext = true;
    this.typing = typing;
    if (typing) {
      // Safari can pan the visual viewport again after focus or Next.
      cancelAnimationFrame(this.keyboardFrame);
      this.keyboardFrame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (field && this.panel?.contains(field) && field.matches('input, textarea, select')) {
          field.scrollIntoView({ block: 'nearest' });
        }
      });
    }
    // The card stands somewhere else now, so its heights are worked out
    // again rather than whenever the page next happens to render.
    this.scheduleMeasure();
  };
  private tipTimer?: ReturnType<typeof setTimeout>;
  /** Whether the on-screen keyboard is up, which gives the card the whole window (`typingHeight`). */
  private typing = false;
  private keyboardFrame = 0;

  ngOnDestroy(): void {
    cancelAnimationFrame(this.keyboardFrame);
    clearTimeout(this.settle);
    clearTimeout(this.tipTimer);
    this.stopCoast();
    if (this.measureFrame !== undefined) cancelAnimationFrame(this.measureFrame);
    this.stopBodyDrag?.();
    window.removeEventListener('resize', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onKeyboard);
    window.visualViewport?.removeEventListener('scroll', this.onKeyboard);
    this.heightWatch?.disconnect();
    this.domWatch?.disconnect();
    document.documentElement.style.removeProperty('--sheet-height');
    document.documentElement.style.removeProperty('--sheet-band');
    document.documentElement.style.removeProperty('--sheet-float');
    document.documentElement.style.removeProperty('--left-panel-width');
    document.documentElement.removeAttribute('data-sheet-open');
  }

  private heightWatch?: ResizeObserver;

  private lastPublished = -1;
  private lastLeftWidth = -1;
  private settle?: ReturnType<typeof setTimeout>;

  private publishHeight(panel: HTMLElement): void {
    this.write(panel);
    // Once the card has stopped moving, not on every frame of it: re-framing
    // the drawing against sixty different rects on the way is wasted work and
    // a linkage that crawls while the card moves.
    clearTimeout(this.settle);
    const sliding = panel.getAnimations().some((a) => a.playState === 'running');
    if (this.drag?.dragging || sliding) return;
    this.settle = setTimeout(() => {
      this.write(panel);
      // Not while the keyboard is up or a placement tool is armed: reframing
      // mid-input or mid-placement moves the canvas under the reader's finger.
      if (!this.viewport.isPhone() || this.typing || this.toolArmed) return;
      CHROME_MOVED.next(true);
    }, SETTLE_MS);
  }

  /**
   * Move the card between two heights. The height is already written; this
   * only animates the way there, and leaves nothing behind when it ends.
   */
  private slide(panel: HTMLElement, from: number, to: number): void {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    panel.getAnimations().forEach((a) => a.cancel());
    // Longer for a longer way, so every move reads at the same speed rather
    // than a short settle snapping and a long one crawling.
    const duration = Math.min(SLIDE_MAX_MS, SLIDE_MS + Math.abs(to - from) * 0.4);
    // The destination height is already in layout. Start the camera once,
    // before the animation puts the panel back at its starting height.
    if (!this.typing && !this.toolArmed && !this.drawerOpen) this.svgGrid?.frameSheetDestination();
    const slide = panel.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration,
      easing: SLIDE_EASING,
      fill: 'none',
    });
    // Nothing could be measured under the slide; now it can, and the canvas
    // can glide to clear the settled sheet without waiting for another tick.
    slide.onfinish = () => {
      this.scheduleMeasure();
      this.publishHeight(panel);
    };
  }

  /** The band standing on the card now, in px; 0 without a tutorial. */
  private bandNow(): number {
    return Math.max(0, this.lastBand);
  }

  /**
   * The whole sheet's lowest and highest, band included: whole at Small,
   * folded at Full. Without a tutorial both are the card's own stops.
   */
  private sheetBounds(): { min: number; max: number } {
    const banded = this.lastBand > 0;
    const whole = banded ? (this.bandWhole ?? this.lastBand) : 0;
    const folded = banded ? (this.bandFolded ?? BAND_FOLDED_PX) : 0;
    const min = this.px.small + whole;
    return { min, max: Math.max(min, this.px.full + folded) };
  }

  private lastBand = -1;
  private bandWhole?: number;
  private bandFolded?: number;
  /** Whether the card is open past Small, which folds the tutorial's band. */
  private sheetOpen = false;

  /** Say on the page whether the card is open past Small, for the band to fold by. */
  private markOpen(open: boolean): void {
    if (open === this.sheetOpen) return;
    this.sheetOpen = open;
    const root = document.documentElement;
    if (open) root.setAttribute('data-sheet-open', '');
    else root.removeAttribute('data-sheet-open');
    // The band folds or unfolds the moment the attribute changes, mid-drag
    // included, and the grabber on its top edge has to go with it.
    if (this.panel) this.publishBand(this.panel, bandHeight());
  }

  /**
   * The band's height, for the grabber that sits on top of it, and a class
   * that makes band and card one sheet.
   */
  private publishBand(panel: HTMLElement, band: number): void {
    if (band === this.lastBand) return;
    this.lastBand = band;
    this.panelState.tutorialBand.set(band > 0);
    panel.classList.toggle('banded', band > 0);
    const root = document.documentElement.style;
    if (band > 0) root.setProperty('--sheet-band', `${band}px`);
    else root.removeProperty('--sheet-band');
  }

  /** Publish the card's height, left-panel width, and float fraction if changed. */
  private write(panel: HTMLElement): void {
    const phone = this.viewport.isPhone();
    const box = panel.getBoundingClientRect();
    const height = phone ? Math.round(box.height) : 0;
    const leftWidth =
      !phone && box.width > 0 && box.height > 0 ? Math.max(0, Math.round(box.right)) : 0;
    const root = document.documentElement.style;
    if (height !== this.lastPublished) {
      this.lastPublished = height;
      root.setProperty('--sheet-height', `${height}px`);
    }
    if (leftWidth !== this.lastLeftWidth) {
      this.lastLeftWidth = leftWidth;
      root.setProperty('--left-panel-width', `${leftWidth}px`);
    }
    // Every frame of a drag or a slide, so the card opens out as it climbs.
    // On the keyboard the card runs edge to edge, as the keyboard does.
    const float = phone ? (this.typing ? 0 : sheetFloat(height, this.px)).toFixed(3) : '';
    if (float === this.lastFloat) return;
    this.lastFloat = float;
    if (float) root.setProperty('--sheet-float', float);
    else root.removeProperty('--sheet-float');
  }

  private lastFloat = '';

  public get TabID(): typeof TabID {
    return TabID;
  }

  get guidedPanel(): boolean {
    const tab = this.tabs.getCurrentTab();
    return (
      this.tutorial.isRunning() &&
      (tab === TabID.EDIT || (this.tabs.isAnalysisMode(tab) && this.tutorial.analysisStep()))
    );
  }

  /** Keep the Edit panel available while a guided step is teaching its controls. */
  get drawerOpen(): boolean {
    // Only a full right-hand utility/setup drawer hides the left panel on
    // narrow viewports; the tutorial card guides actions inside the left panel
    // on both phones and portrait tablets (#396).
    return (
      RightPanelComponent.isOpen ||
      this.lessons.visible() ||
      this.tutorial.phonePageOpen() ||
      (!this.viewport.isPhone() && this.tutorial.isRunning() && !this.guidedPanel)
    );
  }
}

/** The tutorial's band standing on the card, in CSS pixels, or 0 where there is none. */
function bandHeight(): number {
  return Math.round(
    document.querySelector('#rightPanel.soleTutorial')?.getBoundingClientRect().height ?? 0
  );
}
