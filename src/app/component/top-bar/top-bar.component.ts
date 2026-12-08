import {
  AfterViewChecked,
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  NgZone,
  inject,
  isDevMode,
  viewChild,
} from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import { MatDialog } from '@angular/material/dialog';
import { SelectedTabService, TabID } from '../../selected-tab.service';
import { ViewportService } from '../../services/viewport.service';
import { ViewControlsComponent } from '../view-controls/view-controls.component';
import { MechanismService } from '../../services/mechanism.service';
import { SaveHistoryService } from '../../services/save-history.service';
import { AnalyticsService } from '../../services/analytics.service';
import { UrlGenerationService } from '../../services/url-generation.service';
import { UrlProcessorService } from '../../services/url-processor.service';
import { READINESS } from '../../ui-text';
import { RightPanelComponent } from '../right-panel/right-panel.component';
import { ExportFlowService } from '../../services/export/export-flow.service';
import { LoadingService } from 'src/app/services/loading.service';
import { SvgGridService } from 'src/app/services/svg-grid.service';
import { TemplatesComponent } from '../MODALS/templates/templates.component';
import { NotificationService } from '../../services/notification.service';
import { TutorialService } from '../../services/tutorial.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { LOGO_URL } from '../../model/brand';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { KeyboardShortcutsService, ShortcutId } from '../../services/keyboard-shortcuts.service';
import { GridUtilsService } from '../../services/grid-utils.service';
import { DrawingExportComponent } from '../MODALS/drawing-export/drawing-export.component';
import { ShortcutTipDirective } from '../BLOCKS/shortcut-tip/shortcut-tip.directive';
import { ChipComponent } from '../BLOCKS/chip/chip.component';
import { EditPermissionService } from '../../services/edit-permission.service';

/** A mode's chip: whether that analysis can be entered, and what is missing. */
interface TabStatus {
  text: string;
  ready: boolean;
  /**
   * What the chip is colored by: red where something stops the analysis,
   * amber where it will run but something is worth reading first, green where
   * there is nothing to say. One vocabulary, here and in the setup drawers.
   *
   * `neutral` is the fourth, and it exists for force analysis alone. See
   * `statusOf`.
   */
  kind: 'blocker' | 'warning' | 'ok' | 'neutral';
}

/** The shortcuts the project menu prints on its own rows, and so must honor. */
const MENU_SHORTCUTS: ShortcutId[] = ['app.settings', 'app.help'];

/** Written once the analysis invitation has had its say, however it ended. */
const ANALYSIS_INVITE_KEY = 'analysisInviteSeen';

/** The invitation card's width, as the design gives it. */
const INVITE_WIDTH = 320;

/** A mark in local storage, read safely: a private window may refuse the store. */
function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, 'true');
  } catch {
    // Without storage the invitation simply comes back next time.
  }
}

/**
 * The strip across the top: what may be done to the mechanism, and whether it
 * is ready to be analyzed.
 *
 * It replaces a horizontal file toolbar and a vertical mode rail which between
 * them took a whole edge and corner of the window. Opening and saving is not
 * what anyone is doing most of the time, so it folds into one menu and the
 * modes take the space instead.
 *
 * Both analysis tabs stay pressable even when they cannot be entered. A grayed
 * tab provokes exactly the question "why not?" and is the one control unable to
 * answer it; pressing these opens the setup list, which is the answer.
 *
 * One button per mode, carrying its readiness chip as a label rather than as a
 * second control beside it -- see `select` for the three things a press means.
 */
@Component({
  selector: 'app-top-bar',
  templateUrl: './top-bar.component.html',
  styleUrls: ['./top-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  animations: [
    // Undo/Redo giving the corner over to Export Data, and back. The one on its
    // way out leaves the flow, so the card takes the width of the one arriving
    // instead of holding both.
    // Export arrives from the right-hand edge it lives on, and leaves the same
    // way. It is joining a card that is already there rather than replacing
    // what is in it, so nothing already on the card may move: the two buttons
    // beside it keep their place and this slides in past them.
    trigger('slideInFromRight', [
      transition(':enter', [
        // Width as well as the slide, so the card grows *with* it. The card is
        // pinned to the window's right edge, so gaining a control widens it
        // leftwards -- and with only the button animating, that widening
        // happened in one frame and moved Undo and Redo before anything slid.
        // `margin-left` goes with it, or the card's own 6px gap is still there
        // at zero width and the growth starts with a jump of its own.
        style({ width: 0, marginLeft: '-6px', opacity: 0, transform: 'translateX(10px)' }),
        animate(
          '220ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ width: '*', marginLeft: '*', opacity: 1, transform: 'none' })
        ),
      ]),
      transition(':leave', [
        animate(
          '170ms cubic-bezier(0.4, 0, 1, 1)',
          style({ width: 0, marginLeft: '-6px', opacity: 0, transform: 'translateX(10px)' })
        ),
      ]),
    ]),
    trigger('swapFace', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(7px)' }),
        animate('180ms cubic-bezier(0.4, 0, 0.2, 1)', style({ opacity: 1, transform: 'none' })),
      ]),
      transition(':leave', [
        style({ position: 'absolute', top: 0, right: '6px', bottom: 0 }),
        animate(
          '140ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 0, transform: 'translateY(-7px)' })
        ),
      ]),
    ]),
    // The same 200ms and easing the mode highlight slides on, so the menu and
    // everything else in this strip move as one piece of machinery.
    trigger('menuOpen', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-6px)' }),
        animate('200ms cubic-bezier(0.4, 0, 0.2, 1)', style({ opacity: 1, transform: 'none' })),
      ]),
      transition(':leave', [
        animate(
          '150ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 0, transform: 'translateY(-6px)' })
        ),
      ]),
    ]),
  ],
  imports: [ShortcutTipDirective, MatTooltip, MatIcon, ChipComponent, ViewControlsComponent],
})
export class TopBarComponent implements AfterViewInit, AfterViewChecked, OnDestroy {
  tabs = inject(SelectedTabService);
  mechanism = inject(MechanismService);
  private history = inject(SaveHistoryService);
  private urlGeneration = inject(UrlGenerationService);
  private urlProcessor = inject(UrlProcessorService);
  private loading = inject(LoadingService);
  private svgGrid = inject(SvgGridService);
  private dialog = inject(MatDialog);
  private zone = inject(NgZone);
  private changes = inject(ChangeDetectorRef);
  private exportFlow = inject(ExportFlowService);
  private notify = inject(NotificationService);
  protected readonly tutorial = inject(TutorialService);
  private tutorialEntry = inject(TutorialEntryService);

  TabID = TabID;
  menuOpen = false;
  protected readonly logo = LOGO_URL;

  private analytics: AnalyticsService = inject(AnalyticsService);
  shortcuts = inject(KeyboardShortcutsService);
  private gridUtils = inject(GridUtilsService);
  readonly viewport = inject(ViewportService);
  private permission = inject(EditPermissionService);

  readonly tabStrip = viewChild<ElementRef<HTMLElement>>('tabStrip');
  readonly strip = viewChild<ElementRef<HTMLElement>>('strip');

  /**
   * How much of each label the strip has room for: 2 full, 1 short, 0 icons.
   *
   * Measured rather than guessed at a width. Fixed breakpoints have to be set
   * for the widest the strip ever gets -- four modes, two status chips, both
   * spelled out -- so they throw words away long before the window has run out
   * of room for them. This asks the strip.
   */
  labelLevel = 3;
  /**
   * The room and the labels the current level was chosen for.
   *
   * Nothing else is remembered between fits. The natural widths depend on the
   * chips, the font and the layout being finished, and a set measured before
   * any of that settled says the strip is small enough for anything -- which
   * is how a phone came to show four full labels in a card a fifth of the
   * width they need.
   */
  private lastFit = '';
  /** The strip's width as `watchCard` last measured it. */
  private stripWidth?: number;

  isDevMode(): boolean {
    return isDevMode();
  }

  /** Gate internal Debug menu behind an explicit ?debug query flag so review/dev menus stay clean. */
  showDebugMenu(): boolean {
    return (
      isDevMode() &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('debug')
    );
  }

  isActive(tab: TabID): boolean {
    return this.tabs.getCurrentTab() === tab && this.tabs.isTabVisible();
  }

  /**
   * Which mode button wears the active highlight: while a mode's setup drawer
   * is open, highlight that analysis tab so the reader knows which mode they
   * are configuring, without altering the underlying active tab state.
   */
  isTabSelected(tab: TabID): boolean {
    if (RightPanelComponent.isOpen) {
      if (RightPanelComponent.openTab === RightPanelComponent.KINEMATIC_SETUP_TAB) {
        return tab === TabID.ANALYZE;
      }
      if (RightPanelComponent.openTab === RightPanelComponent.FORCE_SETUP_TAB) {
        return tab === TabID.FORCE;
      }
    }
    return this.isActive(tab);
  }

  /**
   * Where the sliding highlight sits, measured off the active button.
   *
   * Measured rather than computed from an index because the tabs are different
   * widths, the divider takes space of its own, and the labels disappear on a
   * narrow window. Held as plain numbers and applied once per tab change: a
   * single CSS transition then eases the highlight across, so nothing runs per
   * frame that could stutter or strand it midway.
   *
   * Measured off a frame rather than read during change detection, because the
   * `active` class this looks for is applied by the same pass that would read
   * it back.
   */
  highlight = { left: 0, width: 0, visible: false };
  private pendingFrame = 0;
  private readonly onResize = () => this.scheduleHighlight();

  ngAfterViewInit(): void {
    this.scheduleHighlight();
    window.addEventListener('resize', this.onResize);
    document.fonts?.ready.then(() => {
      this.lastFit = '';
      this.zone.run(() => this.fitLabels());
    });
  }

  // After the pass, not during it: the `active` class this measures off is
  // written by the very pass that would read it back, so measuring inside one
  // reports where the highlight used to be and it trails a tab behind.
  ngAfterViewChecked(): void {
    this.watchCard();
    this.fitLabels();
    this.scheduleHighlight();
    this.watchInvitation();
  }

  /**
   * The card that steers a first-time reader from Edit into Kinematic
   * Analysis.
   *
   * Students who get a mechanism running tend to stay where they are, playing
   * it back in Edit, with no idea that the graphs are one press away. So the
   * first time a reader presses Play in Edit on a mechanism that runs -- and
   * has never opened Kinematic Analysis -- a card drops from its tab and says
   * so, with the one action it is steering toward. Either button, or opening
   * the mode any other way, puts it away for good. A tint on the tab was tried
   * first and read as a second selected mode beside Edit.
   */
  inviteOpen = false;
  /** Where the card stands: under the Kinematic Analysis tab, in window pixels. */
  inviteAt = { top: 0, left: 0, arrowLeft: 34 };

  /**
   * Defer the coachmark when paused mid-cycle in Edit so it never competes
   * with the "Paused mid-cycle / Return to Start" edit banner.
   */
  get inviteVisible(): boolean {
    // On a phone the tutorial's band is where this would drop down over, and
    // its last step already says the same thing (#396).
    if (this.viewport.isPhone() && this.tutorial.isRunning()) return false;
    return this.inviteOpen && (this.mechanism.isPlaying || this.mechanism.isAtStartPose());
  }

  private readonly kinematicTab = viewChild<ElementRef<HTMLElement>>('kinematicTab');
  private inviteDone = readFlag(ANALYSIS_INVITE_KEY);
  private wasPlaying = false;

  /**
   * Notice the two moments the card answers to: Play pressed in Edit, which
   * opens it once, and the reader arriving in Kinematic Analysis, which ends
   * it for good however they got there.
   */
  private watchInvitation(): void {
    if (this.isActive(TabID.ANALYZE)) {
      // Closed after this check, as it is opened: closing it during the check
      // changes the binding the check has just read.
      if (!this.inviteDone) {
        this.inviteDone = true;
        queueMicrotask(() => {
          this.finishInvite();
          this.changes.markForCheck();
        });
      }
      this.wasPlaying = this.mechanism.isPlaying;
      return;
    }
    const playing = this.mechanism.isPlaying;
    const started = playing && !this.wasPlaying;
    this.wasPlaying = playing;
    if (
      started &&
      !this.inviteDone &&
      !this.inviteOpen &&
      // A running tutorial says where to go next itself; two voices would compete.
      !this.tutorial.isRunning() &&
      this.isActive(TabID.EDIT) &&
      this.canAnalyze(TabID.ANALYZE)
    ) {
      // After this check: opening the card during it would be a change in it.
      queueMicrotask(() => {
        this.placeInvite();
        this.inviteOpen = true;
        this.changes.markForCheck();
      });
    }
  }

  /** Under the tab it points at, its arrow centered on the Kinematic tab. */
  private placeInvite(): void {
    const tab = this.kinematicTab()?.nativeElement.getBoundingClientRect();
    if (!tab) return;
    const isPhone = this.viewport.isPhone();
    const width = Math.min(isPhone ? 352 : INVITE_WIDTH, window.innerWidth - 24);
    const left = Math.max(12, Math.min(tab.left - 6, window.innerWidth - width - 12));
    const arrowLeft = Math.round(
      Math.max(18, Math.min(width - 28, tab.left + tab.width / 2 - left - 6))
    );
    this.inviteAt = {
      top: tab.bottom + (isPhone ? 8 : 14),
      left,
      arrowLeft,
    };
  }

  /** Not Now: the card goes, and does not come back. */
  dismissInvite(): void {
    this.finishInvite();
  }

  /** The action the card is steering toward. */
  acceptInvite(): void {
    this.finishInvite();
    this.select(TabID.ANALYZE);
  }

  private finishInvite(): void {
    this.inviteDone = true;
    this.inviteOpen = false;
    writeFlag(ANALYSIS_INVITE_KEY);
  }

  /**
   * Drop a level of label only once the level above will not fit.
   *
   * The three natural widths are measured once, by laying the strip out at each
   * level and reading what it wanted. After that it is arithmetic against the
   * space available, which is cheap enough to do on every checked pass.
   */
  private fitLabels(): void {
    const strip = this.strip()?.nativeElement;
    if (!strip) return;
    // The width the card watcher last saw, rather than read here: this runs
    // after every pass, and on a pass that changed the page a layout read
    // makes the browser lay the whole page out on the spot, then again at the
    // end of the frame. A tenth of a frame on a quiet page, a frame and a half
    // after a click on a large drawing. Read once, before the watcher's first
    // report.
    this.stripWidth ??= strip.clientWidth;
    if (this.stripWidth === 0) {
      this.stripWidth = undefined;
      return;
    }

    // Re-fit when the question changes, not on every pass: four class toggles
    // and four layout reads is cheap once and dear sixty times a second. The
    // chips are part of the question -- "Ready" is half of "3 to set".
    const question = [
      this.stripWidth,
      this.statusOf(TabID.ANALYZE).text,
      this.statusOf(TabID.FORCE).text,
      this.tabs.getCurrentTab(),
      RightPanelComponent.isOpen ? RightPanelComponent.openTab : -1,
    ].join('|');
    if (question === this.lastFit) return;
    this.lastFit = question;

    // What the strip wants at each level: its cards at their natural widths,
    // plus the gaps between them. Their laid-out widths would only tell us how
    // far they have already been squeezed.
    const childCount = Math.max(strip.children.length - 1, 0);
    const restore = strip.className;
    const wants = [0, 1, 2, 3].map((level) => {
      strip.classList.remove('fit0', 'fit1', 'fit2', 'fit3');
      strip.classList.add(`fit${level}`);
      const gap = parseFloat(getComputedStyle(strip).columnGap) || 12;
      return (
        [...strip.children].reduce((total, card) => total + card.scrollWidth, 0) + gap * childCount
      );
    });
    strip.className = restore;
    if (!(wants[3] > 0)) {
      // Nothing has been laid out yet. Ask again rather than remembering that.
      this.lastFit = '';
      return;
    }

    const width = this.stripWidth;
    // Below desktop widths, cap at short labels + chips (`fit2`) so adding the
    // first link does not jarringly jump "Kinematic Analysis" -> "Kinematic".
    const maxLevel = width < 1180 ? 2 : 3;
    const level = wants.reduce(
      (best, want, at) => (at <= maxLevel && want <= width ? Math.max(best, at) : best),
      0
    );
    if (level !== this.labelLevel) {
      this.labelLevel = level;
      this.changes.detectChanges();
    }
  }

  /**
   * The keys that pick a mode go through `select`, exactly as the buttons do,
   * so a mode that is not ready opens its setup drawer rather than half
   * switching -- the gate is the mode's, not the button's.
   */
  private readonly keyed: Partial<Record<ShortcutId, () => void>> = {
    'mode.synthesis': () => this.select(TabID.SYNTHESIZE),
    'mode.edit': () => this.select(TabID.EDIT),
    'mode.kinematic': () => this.select(TabID.ANALYZE),
    'mode.force': () => this.select(TabID.FORCE),
    'app.settings': () => this.openSettings(),
    'app.help': () => this.openHelp(),
  };

  private keySub = this.shortcuts.pressed.subscribe((id) => {
    this.keyed[id]?.();
  });

  ngOnDestroy(): void {
    this.keySub.unsubscribe();
    if (this.pendingFrame) cancelAnimationFrame(this.pendingFrame);
    window.removeEventListener('resize', this.onResize);
    this.cardWatch?.disconnect();
  }

  private cardWatch?: ResizeObserver;

  /**
   * Watch the card, not just the window.
   *
   * The card can be squeezed without the window changing -- a chip growing, a
   * drawer opening beside it -- and a squeeze nothing asks a question about is
   * one the reader sees as clipped text.
   */
  private watchCard(): void {
    const card = this.strip()?.nativeElement;
    if (!card || this.cardWatch || typeof ResizeObserver === 'undefined') return;
    this.cardWatch = new ResizeObserver(() =>
      this.zone.run(() => {
        this.stripWidth = card.clientWidth;
        this.lastFit = '';
        this.fitLabels();
      })
    );
    this.cardWatch.observe(card);
  }

  private scheduleHighlight(): void {
    // Coalesce rather than restart. Canceling the pending frame on every
    // checked pass means a busy app -- playback runs change detection every
    // frame -- cancels the measurement before it can ever run, and the
    // highlight sits on whichever tab was active last time things went quiet.
    if (this.pendingFrame) return;
    // Outside Angular, because this is asked after every pass. A frame booked
    // inside the zone is a pass of its own when it fires, which asks for the
    // next frame -- a whole-app check sixty times a second with nothing on
    // screen changing, and every keystroke in every field waiting behind it.
    this.pendingFrame = this.zone.runOutsideAngular(() =>
      requestAnimationFrame(() => this.measureHighlight())
    );
  }

  private measureHighlight(): void {
    this.pendingFrame = 0;
    const pill = this.tabStrip()?.nativeElement.querySelector<HTMLElement>('.tabButton.active');
    const next = pill
      ? { left: pill.offsetLeft, width: pill.offsetWidth, visible: this.tabs.isTabVisible() }
      : { ...this.highlight, visible: false };
    // Only on a real change, so the measure-every-pass above settles instead
    // of asking for another pass forever.
    if (
      next.left === this.highlight.left &&
      next.width === this.highlight.width &&
      next.visible === this.highlight.visible
    ) {
      return;
    }
    // Back inside Angular to assign it. An animation frame runs outside, so
    // the new position would sit in the field unrendered until something else
    // happened to trigger a pass -- which is the next tab change, leaving the
    // highlight permanently one behind.
    this.zone.run(() => {
      this.highlight = next;
      // And re-check this view explicitly. The assignment happens after the
      // pass that would have rendered it, so without this the new position
      // waits for whatever causes the *next* pass -- which is the next tab
      // change, leaving the highlight permanently one behind.
      this.changes.detectChanges();
    });
  }

  /**
   * One press, three things -- because there is one button per mode.
   *
   * Refused: the setup that says why, and no mode change. Ready and elsewhere:
   * the mode, and nothing else opens over it. Ready and already here: the setup
   * toggles, so the mode a reader is standing in is also the way back to what
   * it needs.
   *
   * The refusal deliberately stays an insist rather than a toggle. A reader
   * pressing a mode that will not open is asking why, and taking the answer
   * away is not one -- pressing twice used to leave them with nothing, which is
   * what `attentionCount` exists to stop.
   */
  select(tab: TabID): void {
    this.closeMenu();
    if (this.locked(tab)) {
      this.notify.refusal('mode-locked', this.tipFor(tab, 'Force Analysis'));
      return;
    }
    const setup = this.setupTabFor(tab);
    if (setup === null) {
      if (this.viewport.isPhone() && RightPanelComponent.isOpen) RightPanelComponent.dismiss();
      this.tabs.setTab(tab);
      return;
    }
    // A large drawing is not solved while it is being edited, so the readiness
    // below would refuse the mode for the want of an answer nobody had asked
    // for yet. Asking for it *is* pressing this button, so it happens first.
    //
    // Behind the cover, because that solve holds the main thread for seconds on
    // a drawing this size -- the render stress test's forty-five joints take
    // about three -- and a window that neither repaints nor answers a click
    // reads as a crash rather than as a wait. Saying so at the top of a
    // synchronous block would not paint, which is the whole reason `during`
    // exists: it puts the cover up, waits for it to reach the glass, and only
    // then takes the thread. Nothing here is faster; it is visible.
    if (this.mechanism.solvingIsDeferred) {
      void this.loading
        .during('Solving motion…', () => this.mechanism.solveNow())
        .then(() => this.openOrRefuse(tab, setup));
      return;
    }
    this.openOrRefuse(tab, setup);
  }

  /** Synthesis replaces the drawing a lesson is read off, so it waits for the tutorial to close. */
  protected guidedModeLocked(tab: TabID): boolean {
    return tab === TabID.SYNTHESIZE && !!this.tutorial.editorGuide();
  }

  /** What pressing a mode does once its answer is known to exist. */
  private openOrRefuse(tab: TabID, setup: number): void {
    if (!this.canAnalyze(tab, true)) {
      this.tutorial.record('setup-open');
      RightPanelComponent.insistOn(setup);
    } else if (this.isActive(tab)) {
      RightPanelComponent.tabClicked(setup);
    } else {
      this.tabs.setTab(tab);
      if (this.offersSetupOnArrival(tab)) RightPanelComponent.insistOn(setup);
    }
  }

  /**
   * Whether arriving in a mode opens its setup drawer too.
   *
   * One machine running is enough to enter Kinematic Analysis, so a drawing
   * with a second that cannot run used to open straight onto the first one's
   * graphs, and its chip said "1 fix" about a list nothing had opened. So
   * arriving opens the list whenever a machine in it is blocked -- once, on
   * arrival, and a reader who closes it keeps it closed until they come back.
   *
   * Not over Settings, Help or Export, which the reader opened for themselves,
   * and not on a phone, where the drawer covers the drawing they came to see:
   * the chip is the way in there. Force Analysis cannot be entered with a
   * blocker in its own list, so only Kinematic Analysis asks.
   */
  private offersSetupOnArrival(tab: TabID): boolean {
    if (tab !== TabID.ANALYZE || this.viewport.isPhone()) return false;
    const showing = RightPanelComponent.isOpen ? RightPanelComponent.openTab : undefined;
    if (
      showing !== undefined &&
      showing !== RightPanelComponent.KINEMATIC_SETUP_TAB &&
      showing !== RightPanelComponent.FORCE_SETUP_TAB
    ) {
      return false;
    }
    return this.mechanism
      .readinessOfEachMechanism()
      .some((machine) => machine.checks.some((check) => check.severity === 'blocker'));
  }

  /** The setup drawer that answers for a mode, or null for a mode with none. */
  private setupTabFor(tab: TabID): number | null {
    if (tab === TabID.FORCE) return RightPanelComponent.FORCE_SETUP_TAB;
    if (tab === TabID.ANALYZE) return RightPanelComponent.KINEMATIC_SETUP_TAB;
    return null;
  }

  /**
   * Kinematics needs one mechanism that runs. Force analysis needs more.
   *
   * `now` for the press itself: the chip may still be showing the answer from
   * before the last edit while a large drawing's forces are worked out
   * (`MechanismService.forceSetupIssues`), and the gate must not open on that.
   */
  canAnalyze(tab: TabID, now = false): boolean {
    if (tab !== TabID.FORCE) return this.mechanism.oneValidMechanismExists();
    return now ? this.mechanism.forceAnalysisReadyNow() : this.mechanism.forceAnalysisReady();
  }

  /**
   * An empty grid has nothing to be ready for.
   *
   * "Ready" over an empty grid is a promise about a mechanism that has not
   * been drawn: nothing is stopping analysis because there is nothing to
   * analyze.
   */
  hasStatus(): boolean {
    return this.mechanism.joints.length > 0 || this.mechanism.links.length > 0;
  }

  statusOf(tab: TabID): TabStatus {
    if (tab === TabID.FORCE) {
      // Split rather than filtered away: what is unmet and not a warning stops
      // the analysis, and what is only a warning still has to reach the chip or
      // a mechanism with something odd about it reads as clear.
      const outstanding = this.mechanism.forceSetupIssues();
      const missing = outstanding.filter((issue) => issue.severity === 'blocker').length;
      // Gray, where kinematics would be red. Forces are the one analysis a
      // reader can legitimately never want: a mechanism with no masses and no
      // loads is not a broken mechanism, it is one nobody has asked this
      // question about. Red on the strip from the first bar drawn until the
      // last mass typed reads as a fault the whole time, and the reader who is
      // only ever going to look at motion can never make it go away. So the
      // count is stated and left gray until the reader engages with forces at
      // all; from then on -- once something has a mass or a load -- amber and
      // green mean what they mean everywhere else.
      if (missing > 0) return { text: READINESS.toSet(missing), ready: false, kind: 'neutral' };
      return outstanding.length > 0
        ? { text: READINESS.toCheck(outstanding.length), ready: true, kind: 'warning' }
        : { text: 'Ready', ready: true, kind: 'ok' };
    }
    const blockers = this.mechanism.blockerCount();
    if (blockers > 0) {
      return {
        text: READINESS.fixes(blockers),
        ready: false,
        kind: 'blocker',
      };
    }
    const warnings = this.mechanism.warningCount();
    return warnings > 0
      ? { text: READINESS.toCheck(warnings), ready: true, kind: 'warning' }
      : { text: 'Ready', ready: true, kind: 'ok' };
  }

  /** Compact count for phone mode-tab micro-badges (empty for Ready). */
  phoneStatusCount(tab: TabID): string {
    const status = this.statusOf(tab);
    if (status.kind === 'ok') return '';
    const match = /^\d+/.exec(status.text);
    return match ? match[0] : '';
  }

  /**
   * The mode's name with its chip read into it.
   *
   * The chip is a label rather than a control, and a button carrying an
   * `aria-label` of its own does not read its contents -- so the count is said
   * here or it is not said at all.
   */
  nameOf(tab: TabID, name: string): string {
    if (this.guidedModeLocked(tab)) return `${name}, unavailable during this tutorial`;
    if (this.locked(tab)) return `${name}, unavailable until a mechanism runs`;
    return this.hasStatus() ? `${name}: ${this.statusOf(tab).text}` : name;
  }

  /**
   * Whether a mode cannot even be asked about yet.
   *
   * Force Analysis solves the reactions along a cycle, so until some machine
   * runs there is nothing it could say -- and its setup drawer, answering
   * "what does this need?", sent students to a masses table for a mechanism
   * that did not move. It stays shut, with the reason on its tooltip, until
   * Kinematic Analysis has something to show.
   */
  locked(tab: TabID): boolean {
    return (
      this.guidedModeLocked(tab) ||
      (tab === TabID.FORCE && !this.isActive(tab) && !this.mechanism.oneValidMechanismExists())
    );
  }

  /**
   * What the press will do, for the two presses that are not a mode change.
   *
   * One button now means three things, and which one it means depends on state
   * the reader cannot see -- so the tooltip says it rather than leaving them to
   * find out by pressing.
   */
  tipFor(tab: TabID, name: string): string {
    if (this.guidedModeLocked(tab)) return 'Close the tutorial to use this mode.';
    if (this.locked(tab)) return `${name} opens once a mechanism runs.`;
    if (this.canAnalyze(tab) && !this.isActive(tab)) return name;
    const shown =
      this.canAnalyze(tab) &&
      RightPanelComponent.isOpen &&
      RightPanelComponent.openTab === this.setupTabFor(tab);
    return `${name}. ${shown ? 'Hides' : 'Shows'} what this mode needs.`;
  }

  // Not while the mechanism is running: undo replays a URL, and replacing the
  // drawing underneath a playing animation is not something anyone asked for.
  // The keyboard shortcut quotes the same predicate, so the buttons and Ctrl+Z
  // cannot answer differently in the window where the ease home is still running.
  canUndo(): boolean {
    return this.gridUtils.canRestoreHistory() && this.history.canUndo();
  }

  canRedo(): boolean {
    return this.gridUtils.canRestoreHistory() && this.history.canRedo();
  }

  /** Why Undo is disabled, or its plain label when available. */
  undoTooltip(): string {
    if (this.canUndo()) return 'Undo';
    return this.permission.refusal('history')?.long ?? 'Nothing to undo yet.';
  }

  /** Why Redo is disabled, or its plain label when available. */
  redoTooltip(): string {
    if (this.canRedo()) return 'Redo';
    return this.permission.refusal('history')?.long ?? 'Nothing to redo.';
  }

  isHelpOpen(): boolean {
    return RightPanelComponent.isOpen && RightPanelComponent.openTab === 3;
  }

  /**
   * Whether there is anything to take away.
   *
   * A solved mechanism, rather than a selected part: the drawer offers every
   * part of every machine, so a reader who has selected nothing still has an
   * export to make -- which is exactly the case the old one-click command could
   * not serve.
   */
  canExport(): boolean {
    return this.mechanism.oneValidMechanismExists();
  }

  exportTooltip(): string {
    return this.canExport()
      ? 'Choose objects, quantities, and a file format.'
      : 'No mechanism has been solved yet, so there is no data to export.';
  }

  exportData(): void {
    if (!this.canExport()) return;
    // Closed first, like every other row that opens a drawer. Left open, the
    // menu's scrim covers the whole window and nothing in the drawer it just
    // opened can be pressed until the reader clicks once to dismiss a menu
    // they thought they had already left.
    this.closeMenu();
    this.exportFlow.reset();
    RightPanelComponent.insistOn(RightPanelComponent.EXPORT_TAB);
  }

  undo(): void {
    this.history.undo();
  }

  redo(): void {
    this.history.redo();
  }

  toggleMenu(event: MouseEvent): void {
    // A button activated from the keyboard reports a click with no pointer
    // behind it: `pointerType` is empty and `detail` is 0, where a real press
    // of any kind names its device and counts itself. That is the only place
    // the modality is knowable, so it is read here and remembered.
    const pointer = (event as PointerEvent).pointerType;
    this.menuOpen ? this.closeMenu() : this.openMenu(!pointer && event.detail === 0);
  }

  /**
   * Open it, and take focus with it.
   *
   * A popover that leaves focus on its trigger is one the keyboard cannot
   * reach: Tab walked the modes behind the scrim before it ever arrived at New
   * Project, and every key the drawing answers went on answering it out of
   * sight -- Delete removing a joint nobody could see, Escape deselecting
   * instead of closing this. The menu holds the keys while it is up
   * (`onMenuKey`) and gives focus back to the trigger when it goes.
   *
   * Whether that focus is *drawn* is a separate question, and `menuByKeyboard`
   * is this component's answer to it.
   */
  private openMenu(fromKeyboard: boolean): void {
    this.menuReturn = document.activeElement as HTMLElement | null;
    this.menuByKeyboard = fromKeyboard;
    this.menuOpen = true;
    // After the pass that renders it. There is nothing to focus until then.
    //
    // The card itself, never a row. A focused row is an *armed* row -- Space
    // and Enter press whatever button has focus -- and the first row is New
    // Project, which opens a fresh document. Space is also the play/pause key,
    // so a reader who opened this menu and then reached for the transport got a
    // new project in place of the drawing they were looking at, and a reader who
    // opened it *with* Space got one from pressing the same key twice.
    //
    // So an arrow key is what arms a row, and it draws the ring as it goes:
    // what Space will press is always something the reader can see. `onMenuKey`
    // starts at the first row from here, because nothing is focused yet.
    setTimeout(() => this.projectMenu()?.nativeElement.focus());
  }

  /**
   * Whether to draw the ring around the row that has focus.
   *
   * This used to be left to `:focus-visible`, on the reasoning that the browser
   * knows better than we do which of a click and a keypress just happened. It
   * does, except immediately after a page load: with no interaction recorded
   * yet, a script moving focus is treated as keyboard work, so the first menu
   * opened after a refresh drew a ring around New Project and every menu opened
   * after that did not. A highlight that appears only on the first try reads as
   * a bug in whatever it is highlighting.
   *
   * The component does not have to guess. It knows how the menu was opened,
   * because it handled the event that opened it, and it knows when a reader who
   * opened it with the mouse reaches for the arrow keys -- at which point the
   * ring is exactly what they need and it comes back.
   */
  menuByKeyboard = false;

  /** Where focus was when the menu took it, so closing can hand it back. */
  private menuReturn: HTMLElement | null = null;
  private readonly projectMenu = viewChild<ElementRef<HTMLElement>>('projectMenu');

  closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menuReturn?.focus();
    this.menuReturn = null;
  }

  /**
   * The rows the keyboard can actually land on.
   *
   * Grayed rows are left out because they are `disabled` buttons, and a
   * disabled button cannot take focus: `focus()` on one silently does nothing,
   * focus stayed where it was, and the next press worked out the same
   * destination again. Walking down the menu with nothing solved yet -- where
   * Export Data is grayed -- therefore stopped dead at Share project, one row
   * above it, and no number of presses got past.
   */
  private menuItems(): HTMLElement[] {
    const menu = this.projectMenu()?.nativeElement;
    if (!menu) return [];
    return [...menu.querySelectorAll<HTMLElement>('.menuItem')].filter(
      (item) => !(item as HTMLButtonElement).disabled
    );
  }

  /**
   * While the menu is up, the keys are the menu's.
   *
   * `KeyboardShortcutsService` listens on `window`, and stopping the event
   * here is the only way a popover can say the canvas is covered -- the
   * service's own "something is over" test knows about dialogs and nothing
   * else. Arrows and Tab walk the items, and neither leaves the card: behind
   * a scrim, the controls a Tab would reach cannot be pressed anyway.
   */
  onMenuKey(event: KeyboardEvent): void {
    event.stopPropagation();
    // Except the menu's own two. Their keys are printed on the rows, and a
    // shortcut a reader is looking straight at should work where they are
    // looking -- the rest stay blocked because the card is over the canvas and
    // most of them edit what is underneath it.
    const own = MENU_SHORTCUTS.find((id) => this.shortcuts.matches(id, event));
    if (own) {
      event.preventDefault();
      this.keyed[own]?.();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeMenu();
      return;
    }
    const step = event.key === 'ArrowDown' || (event.key === 'Tab' && !event.shiftKey) ? 1 : -1;
    if (!['ArrowDown', 'ArrowUp', 'Tab'].includes(event.key)) return;
    const items = this.menuItems();
    if (items.length === 0) return;
    event.preventDefault();
    // Opened with the mouse or not, this reader is steering with the keyboard
    // now, and needs to see where they are.
    this.menuByKeyboard = true;
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = at === -1 ? (step === 1 ? 0 : items.length - 1) : at + step;
    items[(next + items.length) % items.length].focus();
  }

  newProject(): void {
    this.closeMenu();
    this.analytics.track('new_project');
    window.open(window.location.origin + window.location.pathname, '_blank');
  }

  openTemplates(): void {
    this.closeMenu();
    // An unfinished build stays open if the student only browses. Loading a
    // mechanism closes it through the drawing-replaced event.
    if (this.tutorial.done) this.tutorial.finish();
    TemplatesComponent.openIn(this.dialog);
  }

  exportDrawing(): void {
    this.closeMenu();
    DrawingExportComponent.openIn(this.dialog);
  }

  openSettings(): void {
    this.closeMenu();
    RightPanelComponent.tabClicked(1);
  }

  openHelp(): void {
    this.closeMenu();
    RightPanelComponent.tabClicked(3);
  }

  openTutorial(): void {
    this.closeMenu();
    this.tutorialEntry.browse();
  }

  openDebug(): void {
    this.closeMenu();
    RightPanelComponent.tabClicked(4);
  }

  /** The current mode's setup, for anything outside the strip that wants it. */
  openSetup(): void {
    RightPanelComponent.tabClicked(
      this.setupTabFor(this.tabs.getCurrentTab()) ?? RightPanelComponent.KINEMATIC_SETUP_TAB
    );
  }

  upload($event: Event): void {
    this.closeMenu();
    const input = $event.target as HTMLInputElement;
    // Silently. This fires when the picker is dismissed, and canceling a
    // dialog is not a thing that went wrong -- the reader closed it knowing
    // full well that they had chosen nothing.
    if (!input.files || input.files.length !== 1) {
      return;
    }
    this.analytics.track('open_file');
    const reader = new FileReader();
    reader.onload = () => {
      // Behind the cover, and everything below waits on it: solving the
      // incoming mechanism takes the thread, so an opened file used to be a few
      // seconds of a window that had stopped answering.
      this.loading
        .during(
          'Opening mechanism…',
          () => this.urlProcessor.updateFromURL(reader.result as string),
          // Up until the drawing is framed, as a template's open is.
          () => this.svgGrid.nextFramed()
        )
        .then(() => this.afterUpload(input))
        // The cover comes down in `during`'s own `finally`; this is only so a
        // failed open is a console error rather than an unhandled rejection.
        .catch((error) => console.error('Unable to open the file', error));
    };
    reader.readAsText(input.files[0]);
  }

  /** What a finished upload says and tidies, once the drawing is actually in. */
  private afterUpload(input: HTMLInputElement): void {
    // After the decode, and only if it worked. Said first, a corrupt or
    // old-format file got a green "Mechanism loaded." followed by the
    // decoder's own sticky failure, over a drawing that had not changed.
    //
    // The decoder raises that failure a tick late -- it can run inside its
    // own constructor, before there is an overlay to open into -- so this
    // waits the same tick and then asks whether it is on screen.
    setTimeout(() => {
      if (this.notify.live.some((one) => one.id === 'url.undecodable')) return;
      this.notify.success('file.loaded', 'Mechanism loaded.');
    });
    // Reset the input so the same file can be opened again.
    input.value = '';
  }

  downloadLinkage(): void {
    this.closeMenu();
    this.analytics.track('save_file');
    const blob = new Blob([this.urlGeneration.generateUrlQuery()], {
      type: 'text;charset=utf-8;',
    });
    const link = document.createElement('a');
    if (link.download === undefined) return;
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `PMKS_${new Date().toISOString()}.pmks`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  copyURL(): void {
    this.closeMenu();
    this.analytics.track('share', { method: 'copy_link', content_type: 'mechanism' });
    this.urlGeneration.copyFullUrl();
    this.notify.success('share.copied', 'Link copied. Copy again after your next change.');
  }
}
