import { AnalyticsService } from '../../services/analytics.service';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { animate, AUTO_STYLE, state, style, transition, trigger } from '@angular/animations';
import {
  AnalysisGraphComponent,
  defaultSeriesSelection,
  type GraphEmphasis,
  SeriesSelection,
} from '../analysis-graph/analysis-graph.component';
import { MechanismService } from '../../services/mechanism.service';
import { SettingsService } from '../../services/settings.service';
import { NumberUnitParserService } from '../../services/number-unit-parser.service';
import { AnalysisSampleService } from '../../services/analysis-sample.service';
import { ForceAnalysisMode } from '../../model/mechanism/force-solver';
import { Mechanism } from '../../model/mechanism/mechanism';
import {
  ANALYSIS_SERIES_COLORS,
  angularScale,
  formatReading,
  formatRowReading,
  readsAtTwoDecimals,
  widestReading,
} from '../../model/analysis-series';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { SegmentedComponent } from '../BLOCKS/segmented/segmented.component';
import { DragStateService } from '../../services/drag-state.service';
import { ViewportService } from '../../services/viewport.service';
import { SelectedTabService } from '../../selected-tab.service';
import {
  pathSparkline,
  SPARK_HEIGHT,
  SPARK_WIDTH,
  SparkDot,
  Sparkline,
  timeSparkline,
} from '../../model/sparkline';

/** How many of the cycle's samples a small chart reads: one in five of a full turn. */
const SPARK_SAMPLES = 72;

/** One value of one series, at the pose on screen. */
export interface SeriesPreview {
  key: 'x' | 'y' | 'z';
  name: string;
  color: string;
  /** The number alone; the row says the unit once, after all of them. */
  text: string;
}

/**
 * Which of a plot's series the reader is looking at: the magnitude, or the two
 * components it is the magnitude of. Two lines or four, never six -- and never
 * a lone component, which is a picture of half a vector.
 */
export type SeriesMode = 'mag' | 'xy';

/** The series a mode draws, for a plot with this many of them. */
export function selectionFor(count: number, mode: SeriesMode): SeriesSelection {
  if (count === 1 || (count === 3 && mode === 'mag')) return { x: false, y: false, z: true };
  return { x: true, y: true, z: false };
}

/**
 * One analysable quantity: its name, its value right now, and its graph.
 *
 * The value is the point of the row. A reader looking for "where is joint B"
 * had to open a graph to find out, and the ten graphs a joint and a link offer
 * between them are ten things to open. The number is there before the graph is,
 * and the graph is what you open when the number is not enough.
 */
@Component({
  selector: 'app-analysis-graph-section',
  // The same open and close every other section in the app uses.
  animations: [
    trigger('openClose', [
      state('open', style({ visibility: AUTO_STYLE, height: AUTO_STYLE, opacity: '1' })),
      state('closed', style({ opacity: '0', height: '0px', padding: '0px' })),
      transition(':enter', []),
      transition('* => *', [animate('0.15s ease-in-out')]),
    ]),
  ],
  templateUrl: './analysis-graph-section.component.html',
  styleUrls: ['./analysis-graph-section.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon, MatTooltip, AnalysisGraphComponent, SegmentedComponent],
})
export class AnalysisGraphSectionComponent {
  private mechanismService = inject(MechanismService);
  private settings = inject(SettingsService);
  private nup = inject(NumberUnitParserService);
  private samples = inject(AnalysisSampleService);
  private analytics = inject(AnalyticsService);
  private drag = inject(DragStateService);
  private viewport = inject(ViewportService, { optional: true });
  private tabs = inject(SelectedTabService, { optional: true });

  /** True while the phone sheet is collapsed to Small, so the peek row shows the live sparkline. */
  get collapsedOnPhone(): boolean {
    return !!this.viewport?.isPhone() && this.tabs?.sheetHeight() === 'small';
  }

  readonly emphasize = input<GraphEmphasis>();
  readonly label = input('');
  /** Short text in a row whose surrounding heading already names the subject. */
  readonly rowLabel = input<string>();
  @Input() help = '';
  readonly analysis = input('');
  readonly analysisType = input('');
  readonly mechProp = input('');
  readonly mechPart = input('');
  readonly reactionLinkId = input('');
  readonly expanded = input(false);
  readonly collapsible = input(true);
  /** True on phones when an outer tab already names this graph, merging split + readout on one row. */
  readonly tabTitled = input(false);
  /** Direction a phone tab-switched graph slides in from ('left', 'right', or 'none'). */
  readonly slideDirection = input<'left' | 'right' | 'none'>('none');
  readonly expandedChange = output<boolean>();
  readonly graph = viewChild<AnalysisGraphComponent>('graph');

  /**
   * The last answer, and what it was an answer to.
   *
   * Reading one sample means solving the mechanism at that pose, and the
   * template asks this three times per pass -- to decide whether to draw the
   * row, to draw it, and to size the legend. Once per pose is enough.
   */
  private previewCache?: {
    key: string;
    mechanism: unknown;
    series: SeriesPreview[];
    unit: string;
    /** The same sample unformatted, for the dot on the small chart. */
    values: number[];
    step: number;
  };

  /**
   * What this quantity reads at the pose on screen.
   *
   * One sample, not the cycle: the header is answering "what is it now", and
   * solving every sample of every collapsed graph to answer that would cost
   * more than the graphs themselves.
   */
  get preview(): SeriesPreview[] {
    const mechanism = this.mechanismService.mechanismForId(this.mechPart());
    if (!mechanism) return [];
    // This machine's own sample, not the shared clock's: while the machines
    // are unsynced they are each somewhere different, and the header has to
    // agree with the pose actually on screen.
    const at = this.mechanismService.mechanisms.indexOf(mechanism);
    const step = Math.min(
      at === -1
        ? this.mechanismService.mechanismTimeStep
        : this.mechanismService.currentSampleOf(at),
      mechanism.joints.length - 1
    );
    const key = [
      step,
      // The pose, not just the sample. A drag changes the geometry without
      // moving the playhead, so keyed on the sample alone this header went on
      // quoting the number it read before the drag started.
      this.mechanismService.poseRevision,
      this.settings.lengthUnit.value,
      this.settings.angleUnit.value,
      this.settings.forceUnit.value,
      this.analysis(),
      this.analysisType(),
      this.mechProp(),
      this.mechPart(),
      this.reactionLinkId(),
    ].join('|');
    if (this.previewCache?.key === key && this.previewCache.mechanism === mechanism) {
      return this.previewCache.series;
    }
    const values = this.samples.sampleAt(
      mechanism,
      Math.max(step, 0),
      this.analysis(),
      this.analysisType(),
      this.mechProp(),
      this.mechPart(),
      this.reactionLinkId()
    );
    const names = this.seriesNames(values.length);
    const keys: ('x' | 'y' | 'z')[] = ['x', 'y', 'z'];
    const unit = this.unitFor(mechanism);
    // The same conversion the plot below applies. Without it the header quoted
    // a link's angular velocity in radians per second under a "deg/s" label,
    // directly above a curve reading the same instant in degrees.
    const scale = angularScale(this.mechProp(), this.settings.angleUnit.value);
    const series = values.map((value, index) => ({
      key: keys[index],
      name: names[index],
      color: this.colorFor(names[index]),
      text: Number.isFinite(value) ? formatReading(value * scale) : '—',
    }));
    this.previewCache = { key, mechanism, series, unit, values, step: Math.max(step, 0) };
    return series;
  }

  /** What every number in this row is in. */
  get unit(): string {
    // The preview computes it; asking for the preview first keeps the cache warm.
    this.preview;
    return this.previewCache?.unit ?? '';
  }

  /**
   * The row's number: what the plot's chosen series read right now.
   *
   * The pair as "(x, y)" and a magnitude on its own, so the closed row already
   * says what the open one would draw. Bare, "3.2, -1.5" read as two numbers
   * rather than as one point.
   */
  get readout(): string {
    const preview = this.preview;
    if (!preview.length) return '';
    const steady = this.steadyReadout();
    if (steady !== undefined) return steady;
    if (preview.length === 1) return preview[0].text;
    if (preview.length === 3 && this.mode === 'mag') return preview[2].text;
    return `(${preview[0].text}, ${preview[1].text})`;
  }

  /**
   * The curve this row opens onto, drawn small beside its number.
   *
   * What a closed row needed to read as something that opens: without it the
   * row was a name and a value, the shape of every read-only list in the
   * panels. It draws what the plot would lead with -- the magnitude, the two
   * components, a lone series -- and a position as the path it makes.
   *
   * The whole cycle, a sample in every few, read once per solve by `cycle`.
   */
  get spark(): { lines: Sparkline['lines']; dots: SparkDot[] } | undefined {
    const shape = this.cycle()?.shape;
    if (!shape) return undefined;
    const cache = this.previewCache;
    const dots = cache ? shape.dots(cache.step, this.shownValues(cache.values)) : [];
    return { lines: shape.lines, dots };
  }

  /**
   * Room for the widest number this row can read over the cycle, kept under
   * the one it reads now: one entry per way the row can read it, magnitude and
   * the pair. The number is right-aligned and the small chart sits just left
   * of it, so without this the chart moved every time the number changed width
   * while the mechanism played -- and, with only the shown mode's room, every
   * time the reader switched between Magnitude and X & Y Components, taking
   * every row's chart in the list along with it.
   */
  get widestReadouts(): string[] {
    return this.cycle()?.widest ?? [];
  }

  /**
   * The reading at two decimals where the cycle says so (`readsAtTwoDecimals`),
   * or nothing while the cycle has not been read.
   */
  private steadyReadout(): string | undefined {
    const twoDecimals = this.cycle()?.twoDecimals;
    const cache = this.previewCache;
    if (!twoDecimals || !cache) return undefined;
    const scale = angularScale(this.mechProp(), this.settings.angleUnit.value);
    const shown = this.shownValues(cache.values);
    if (shown.length !== twoDecimals.length) return undefined;
    const texts = shown.map((value, index) =>
      Number.isFinite(value) ? formatRowReading(value * scale, twoDecimals[index]) : '\u2014'
    );
    return texts.length === 2 ? `(${texts[0]}, ${texts[1]})` : texts[0];
  }

  /**
   * The row's whole cycle, read once per solve: the small chart's shape and
   * the widest reading. Held still while a part is being dragged, as the vector
   * traces on the drawing are, so a gesture does not re-read every row's cycle
   * on every move.
   */
  private cycle():
    { shape: Sparkline | undefined; widest: string[]; twoDecimals?: boolean[] } | undefined {
    const mechanism = this.mechanismService.mechanismForId(this.mechPart());
    if (!mechanism) return undefined;
    this.preview;
    const key = [
      this.mechanismService.solveRevision,
      this.settings.lengthUnit.value,
      this.settings.angleUnit.value,
      this.settings.forceUnit.value,
      this.mode,
      this.analysis(),
      this.analysisType(),
      this.mechProp(),
      this.mechPart(),
      this.reactionLinkId(),
    ].join('|');
    const held = this.sparkCache;
    const stale = held?.key !== key || held.mechanism !== mechanism;
    // Held a little longer after an edit, until the rates at every sample
    // have been worked out between frames. Read here, the whole cycle was
    // solved in the frame the hand came up, a tenth of a second on a large
    // drawing.
    const waiting =
      stale &&
      this.samples.readsRates(this.analysis(), this.mechProp()) &&
      this.mechanismService.kinematicsPending(mechanism);
    if (!held || (stale && !this.drag.isDragging && !waiting)) {
      this.sparkCache = { key, mechanism, ...this.cycleOf(mechanism) };
    }
    return this.sparkCache;
  }

  private sparkCache?: {
    key: string;
    mechanism: Mechanism;
    shape: Sparkline | undefined;
    widest: string[];
    twoDecimals?: boolean[];
  };

  /** The series the row's number reads, in the order the chart is given them. */
  private shownValues(values: number[], mode = this.mode): number[] {
    if (values.length === 3) return mode === 'mag' ? [values[2]] : [values[0], values[1]];
    return values;
  }

  private cycleOf(mechanism: Mechanism): {
    shape: Sparkline | undefined;
    widest: string[];
    twoDecimals?: boolean[];
  } {
    const count = mechanism.joints.length;
    if (count < 2) return { shape: undefined, widest: [] };
    // Every sample, because the number can stop at any of them; the chart
    // draws one in every few. Each sample's solve is kept by
    // `AnalysisSampleService`, so an open plot reads the same answers again.
    const raw = Array.from({ length: count }, (_, sample) =>
      this.samples.sampleAt(
        mechanism,
        sample,
        this.analysis(),
        this.analysisType(),
        this.mechProp(),
        this.mechPart(),
        this.reactionLinkId()
      )
    );
    const scale = angularScale(this.mechProp(), this.settings.angleUnit.value);
    /** The cycle's samples as series, read through one choice of what to show. */
    const seriesOf = (pick: (values: number[]) => number[]) => {
      const read = raw.map(pick);
      const width = read.find((values) => values.length > 0)?.length ?? 0;
      return Array.from({ length: width }, (_, index) =>
        read.map((values) => values[index] ?? Number.NaN)
      );
    };
    const scaledOf = (series: number[][]) =>
      series.map((values) => values.map((value) => value * scale));
    const series = seriesOf((values) => this.shownValues(values));
    if (series.length === 0) return { shape: undefined, widest: [] };
    const scaled = scaledOf(series);
    const anyTwoDecimals = scaled.some(readsAtTwoDecimals);
    // A row that offers the split keeps room for both ways of reading, so the
    // chart beside the number holds still when the reader switches.
    const modes: SeriesMode[] = raw.some((values) => values.length === 3)
      ? ['mag', 'xy']
      : [this.mode];
    return {
      shape: this.shapeOf(series, count),
      widest: modes.map((mode) =>
        widestReading(scaledOf(seriesOf((values) => this.shownValues(values, mode))))
      ),
      twoDecimals: scaled.map((values) => anyTwoDecimals || readsAtTwoDecimals(values)),
    };
  }

  /** The small chart, from one in every few of the cycle's samples. */
  private shapeOf(series: number[][], count: number): Sparkline | undefined {
    const taken = Math.min(count, SPARK_SAMPLES);
    const samples = Array.from({ length: taken }, (_, index) =>
      Math.round((index * (count - 1)) / (taken - 1))
    );
    const column = (index: number) => samples.map((sample) => series[index][sample]);
    if (series.length === 2 && this.preview.length === 2) {
      return pathSparkline(column(0), column(1), ANALYSIS_SERIES_COLORS.X);
    }
    const colors =
      series.length === 1
        ? [ANALYSIS_SERIES_COLORS.Z]
        : [ANALYSIS_SERIES_COLORS.X, ANALYSIS_SERIES_COLORS.Y];
    return timeSparkline(
      colors.map((color, index) => ({ values: column(index), color })),
      samples,
      count
    );
  }

  protected readonly sparkWidth = SPARK_WIDTH;
  protected readonly sparkHeight = SPARK_HEIGHT;

  /** The two halves of the split, held so the pill is not handed a new array each pass. */
  private readonly splitOptionsFull = ['Magnitude', 'X & Y Components'];
  private readonly splitOptionsCompact = ['Magnitude', 'X & Y'];

  get splitOptions(): string[] {
    return this.tabTitled() || this.viewport?.isPhone()
      ? this.splitOptionsCompact
      : this.splitOptionsFull;
  }

  /** Whether this plot has a magnitude and its components to choose between. */
  get hasSplit(): boolean {
    return this.preview.length === 3;
  }

  /**
   * Which half of the split the reader chose, held here rather than asked of
   * the graph.
   *
   * The graph only exists while the row is open, so asking it during the
   * template's own evaluation gave a different answer before and after the
   * child was created in that same pass -- which Angular reports as NG0100.
   * Held here, it also survives the row being closed and opened again, which
   * is what a reader who switched to the components expects.
   *
   * Undefined until the reader has an opinion, which is when the graph's own
   * default stands: force plots open on the components, since the direction
   * of a reaction is what is being read; kinematic ones lead with the
   * magnitude.
   */
  private chosen?: SeriesMode;
  private tutorialChoice?: SeriesMode;

  get mode(): SeriesMode {
    if (this.emphasize() === 'y-max') return this.tutorialChoice ?? 'xy';
    if (this.chosen) return this.chosen;
    const fallback = defaultSeriesSelection(this.preview.length, this.analysis());
    return fallback.z && !fallback.x ? 'mag' : 'xy';
  }

  /**
   * The selection, held rather than made fresh each time it is asked for.
   *
   * It is handed to the graph as an input, and a new object every pass would
   * read as a new value -- which rebuilds the chart, which asks again.
   */
  private selection = selectionFor(0, 'xy');
  private selectionKey = '';

  get shownSeries(): SeriesSelection {
    const key = `${this.preview.length}|${this.mode}`;
    if (key !== this.selectionKey) {
      this.selectionKey = key;
      this.selection = selectionFor(this.preview.length, this.mode);
    }
    return this.selection;
  }

  setMode(mode: SeriesMode): void {
    if (this.mode === mode) return;
    if (this.emphasize() === 'y-max') this.tutorialChoice = mode;
    else this.chosen = mode;
    this.graph()?.showSeries(this.shownSeries);
  }

  /**
   * The graph reporting what it is drawing, which is the switch's own state.
   *
   * By value: the graph reports after every rebuild, and an answer that
   * agrees with the switch must not move it.
   */
  adoptSeries(selection: SeriesSelection): void {
    if (this.emphasize() === 'y-max') return;
    const mode: SeriesMode = selection.z && !selection.x && !selection.y ? 'mag' : 'xy';
    if (mode !== this.mode) this.chosen = mode;
  }

  /**
   * Ask the panel to open or close this section; do not decide it here.
   *
   * Every use of this component binds `expanded` both ways, so writing the
   * field as well as emitting gave the flag two owners: the view was checked
   * against the old value from the parent and then changed by the local write
   * in the same pass, which is what NG0100 was reporting against the card's
   * own open/closed class.
   */
  toggle(): void {
    // The graph's own label, from the app's catalog, never the part's name.
    if (!this.expanded()) {
      this.analytics.trackOnce('graph_open', { analysis: this.analysis(), graph: this.mechProp() });
    }
    this.expandedChange.emit(!this.expanded());
  }

  /**
   * The names the graph plots these under.
   *
   * A third series is the magnitude of the first two, force analysis included:
   * a planar reaction has no out-of-plane component, and the solver returns
   * hypot(x, y) there like everywhere else.
   */
  private seriesNames(count: number): string[] {
    if (count === 1) return [''];
    if (count === 2) return ['X', 'Y'];
    return ['X', 'Y', 'Magnitude'];
  }

  private colorFor(name: string): string {
    if (name === 'Y') return ANALYSIS_SERIES_COLORS.Y;
    // A magnitude, and a lone series -- an angle, an input effort -- which is
    // a magnitude too, and is drawn in the same amber on its plot.
    if (name === 'Magnitude' || name === '') return ANALYSIS_SERIES_COLORS.Z;
    return ANALYSIS_SERIES_COLORS.X;
  }

  /** Spelled the way the graph's own axis spells it. */
  private unitFor(mechanism: Mechanism | undefined): string {
    const angle = this.nup.unitLabel(this.settings.angleUnit.value);
    const mechProp = this.mechProp();
    if (mechProp.includes('Angular')) {
      if (mechProp.includes('Acc')) return `${angle}/s²`;
      if (mechProp.includes('Vel')) return `${angle}/s`;
      return angle;
    }
    if (this.analysis() === 'force') return this.forceUnitFor(mechanism);
    const length = this.nup.unitLabel(this.settings.lengthUnit.value);
    if (mechProp.includes('Acc')) return `${length}/s²`;
    if (mechProp.includes('Vel')) return `${length}/s`;
    return length;
  }

  /**
   * What a force card's number is in — the same two facts the plot's own axis
   * title is built from.
   *
   * The sample arrives already converted (lbf under English units, kgf where
   * that was picked, and an input torque in the matching moment unit), so a
   * fixed "N" mislabeled every English reading and every torque. Whether the input is driven by a force or a
   * torque is a property of the drive, not of the units, so it is read off the
   * solved frames rather than guessed from the joint.
   */
  private forceUnitFor(mechanism: Mechanism | undefined): string {
    const force = this.nup.unitLabel(this.settings.forceUnit.value);
    const mechProp = this.mechProp();
    if (mechProp !== 'Input Torque' && mechProp !== 'Input Effort') return force;
    const mode: ForceAnalysisMode = this.analysisType() === 'dynamic' ? 'dynamic' : 'static';
    const kind = mechanism
      ?.getForceAnalysis(mode)
      .frames.find((frame) => frame.status === 'ok' && frame.inputEffort)?.inputEffort?.kind;
    if (kind === 'force') return force;
    return this.nup.torqueLabel(this.settings.forceUnit.value, this.settings.lengthUnit.value);
  }
}
