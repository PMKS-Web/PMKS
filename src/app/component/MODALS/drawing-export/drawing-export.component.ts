import { NumberDragDirective } from '../../../directives/number-drag.directive';
import { SegmentedComponent } from '../../BLOCKS/segmented/segmented.component';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import {
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { unitsPerCentimeter } from '../../../services/export/dxf/dxf-options';
import {
  DEFAULT_DXF_EXPORT_OPTIONS,
  DxfDataFile,
  DxfExportChoices,
  DxfExportService,
  DxfExportUnit,
  DxfFileFormat,
  DxfJointCircles,
  DxfLinkBodies,
  DxfOrigin,
  DxfPresetName,
  DxfSummary,
  DXF_PRESETS,
  unitWord,
} from '../../../services/export/dxf/dxf-export.service';
import { CloseButtonComponent } from '../../BLOCKS/close-button/close-button.component';

/** A row in the Layers checklist: what it is called here, and in CAD. */
interface LayerRow {
  /** Absent for the two that are always written. */
  key?: keyof DxfExportChoices;
  name: string;
  cad: string;
  /** Shown ticked and unpressable, with this as the reason. */
  fixed?: string;
  /** Only written when the links are drawn this way. */
  onlyWith?: DxfLinkBodies;
}

const LAYER_ROWS: LayerRow[] = [
  { key: 'perLinkLayers', name: 'One layer per link', cad: 'PMKS_LINK_*' },
  {
    name: 'Link centerlines',
    cad: 'PMKS_LINK_CENTERLINES',
    // Only when the links *are* centerlines. Exported as outlines they are not
    // written at all, and the row said "Always included" over a layer that was
    // not in the file.
    fixed: 'Always included — a drawing without centerlines is empty.',
    onlyWith: 'centerlines',
  },
  {
    name: 'Joint centers',
    cad: 'PMKS_JOINT_CENTERS',
    fixed: 'Always included.',
    onlyWith: 'centerlines',
  },
  { key: 'includeGroundPoints', name: 'Ground points', cad: 'PMKS_GROUND_POINTS' },
  {
    key: 'includeKinematicAnnotations',
    name: 'Kinematic annotations',
    cad: 'PMKS_KINEMATIC_ANNOTATIONS',
  },
  { key: 'includeLabels', name: 'Labels', cad: 'PMKS_LABELS' },
  { key: 'includeNotes', name: 'Notes', cad: 'PMKS_NOTES' },
];

/**
 * The CAD Export dialog.
 *
 * A destination first, the detail folded behind four summaries, and a live
 * count with a thumbnail above the button. The argument, which the brief in
 * `docs/cad-export-design.md` makes at length: this is not a DXF options panel.
 * A reader is trying to get a linkage into SolidWorks and build a part per
 * link, and eleven checkboxes with no recommended path would be a worse screen
 * than the four it replaced. So one question carries nine of the ten decisions,
 * and the detail is there for the reader who wants it.
 */
@Component({
  selector: 'app-drawing-export',
  templateUrl: './drawing-export.component.html',
  styleUrls: ['./drawing-export.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    NumberDragDirective,
    FormsModule,
    MatButton,
    MatDialogActions,
    MatDialogClose,
    MatDialogContent,
    MatIcon,
    MatTooltip,
    SegmentedComponent,
    CloseButtonComponent,
  ],
})
export class DrawingExportComponent {
  static openIn(dialog: MatDialog): MatDialogRef<DrawingExportComponent> {
    return dialog.open(DrawingExportComponent, {
      width: 'min(520px, calc(100vw - 16px))',
      maxWidth: 'calc(100vw - 16px)',
      maxHeight: 'calc(100dvh - 16px)',
      autoFocus: 'dialog',
    });
  }

  private exportService = inject(DxfExportService);
  private dialogRef = inject<MatDialogRef<DrawingExportComponent> | null>(
    MatDialogRef<DrawingExportComponent>,
    { optional: true }
  );

  /** Leave without exporting anything. */
  close(): void {
    this.dialogRef?.close();
  }

  options: DxfExportChoices = { ...DEFAULT_DXF_EXPORT_OPTIONS };
  preset: DxfPresetName | 'custom' = 'build';

  open = { file: false, geometry: false, layers: false, data: false };

  /** The layers this export will actually contain, in the order they appear. */
  get layerRows(): LayerRow[] {
    return LAYER_ROWS.filter(
      (row) => row.onlyWith === undefined || row.onlyWith === this.options.linkBodies
    );
  }
  // Millimeters first: it is what CAD importers default to and what a drawing
  // is dimensioned in, whatever the project happens to be drawn in.
  readonly unitChoices: { label: string; value: DxfExportUnit }[] = [
    { label: 'mm', value: 'mm' },
    { label: 'cm', value: 'cm' },
    { label: 'm', value: 'm' },
    { label: 'in', value: 'in' },
  ];
  readonly originChoices: { label: string; value: DxfOrigin }[] = [
    { label: 'Keep model coordinates', value: 'model' },
    { label: 'First ground joint', value: 'ground' },
    { label: 'Center of drawing', value: 'center' },
    { label: 'Choose a joint…', value: 'joint' },
  ];
  readonly formatChoices: { label: string; value: DxfFileFormat }[] = [
    { label: 'DXF', value: 'dxf' },
    { label: 'SVG', value: 'svg' },
  ];
  readonly bodyChoices: { label: string; note: string; value: DxfLinkBodies }[] = [
    {
      label: 'Closed outlines',
      note: 'The part shape, with its pin holes — a face CAD can extrude.',
      value: 'outlines',
    },
    {
      label: 'Centerlines',
      note: 'One line per link—a reference sketch, not an extrudable part.',
      value: 'centerlines',
    },
  ];
  readonly circleChoices: { label: string; value: DxfJointCircles }[] = [
    { label: 'None', value: 'none' },
    { label: 'Marks only', value: 'marks' },
    { label: 'Pin holes at Ø', value: 'holes' },
  ];
  readonly dataChoices: { label: string; note: string; value: DxfDataFile }[] = [
    // The drawing's own name, because "the DXF on its own" was on screen while
    // an SVG was being written.
    { label: 'None', note: 'The drawing on its own.', value: 'none' },
    {
      label: 'CSV',
      note: 'Separate files for joints, links, and any applied forces.',
      value: 'csv',
    },
    { label: 'JSON', note: 'The same tables, one structured file.', value: 'json' },
  ];

  // --- what the drawing can offer -------------------------------------------

  get isEmpty(): boolean {
    return !this.exportService.hasGeometry();
  }

  get isCustom(): boolean {
    return this.preset === 'custom';
  }

  /**
   * The unit this export is in.
   *
   * `options.unit` is only set once a reader has chosen one; until then the
   * export follows the project. The segmented control compares against this
   * rather than against the word in the summary -- comparing a `LengthUnit` to
   * the string 'cm' is never true, which is why no unit looked selected.
   */
  get effectiveUnit(): DxfExportUnit {
    return this.options.unit ?? this.exportService.projectUnit();
  }

  /**
   * The hole this export will cut, chosen or derived.
   *
   * Same shape as `effectiveUnit` and for the same reason: the field shows what
   * will happen, whether or not anybody has typed into it. Derived means half
   * the width the link bodies are drawn at, so the hole fits the part.
   */
  get effectivePinDiameter(): number {
    return this.exportService.pinDiameter(this.options);
  }

  jointChoices(): { id: string; name: string }[] {
    return this.exportService.originJointChoices();
  }

  /**
   * A choice list's labels, as one array for as long as they read the same.
   *
   * The pill takes its labels as an input, and an array made fresh on every
   * pass would read as a new value every pass.
   */
  labelsOf(choices: { label: string }[]): string[] {
    return this.labels(choices.map((choice) => choice.label));
  }

  indexIn(choices: { value: unknown }[], value: unknown): number {
    return Math.max(
      0,
      choices.findIndex((choice) => choice.value === value)
    );
  }

  private readonly heldLabels = new Map<string, string[]>();

  private labels(next: string[]): string[] {
    const key = next.join('\u0001');
    let held = this.heldLabels.get(key);
    if (!held) {
      held = next;
      this.heldLabels.set(key, held);
    }
    return held;
  }

  /** Why a row is grayed, or nothing. The rule the rest of the app follows. */
  reasonFor(key: keyof DxfExportChoices): string {
    if (this.isEmpty) return 'Nothing to export yet — draw a mechanism first.';
    if (key === 'includeTracedPaths' && !this.exportService.hasTracedJoint()) {
      return 'No joint is tracing a path. Turn one on from the Edit panel.';
    }
    return '';
  }

  blocked(key: keyof DxfExportChoices): boolean {
    return this.reasonFor(key) !== '';
  }

  // --- choosing -------------------------------------------------------------

  pick(name: DxfPresetName): void {
    this.options = { ...this.options, ...DXF_PRESETS[name] };
    this.preset = name;
  }

  /**
   * Any change to the detail below means the reader has left the preset.
   *
   * The values are kept rather than reset: Custom is a description of where
   * they are, not a mode they switched into.
   */
  touch(patch: Partial<DxfExportChoices>): void {
    this.options = { ...this.options, ...patch };
    this.preset = 'custom';
  }

  /**
   * A change no preset has an opinion about: the file's name, its units, its
   * format. Neither preset sets any of them, so leaving the preset over
   * one would put a "Reset to Build parts" button on screen offering to undo
   * something it would not actually undo -- and the file name, in that same
   * section, never did.
   */
  set(patch: Partial<DxfExportChoices>): void {
    this.options = { ...this.options, ...patch };
  }

  /**
   * Change the unit the export is written in, keeping the pin the size it is.
   *
   * The pin diameter is a physical hole, typed in whatever unit the file is in.
   * Left alone, switching to meters turns the 0.6 cm default into a 0.6 m one
   * beside a field that still reads 0.6, which nobody would catch until the
   * part came back.
   */
  chooseUnit(unit: DxfExportUnit): void {
    // A pin nobody has chosen is derived from the drawing and already follows
    // the unit, so there is nothing to rescale -- and rescaling it would pin it
    // to a number, which is exactly what "unset" is avoiding.
    if (this.options.pinDiameter === undefined) {
      this.set({ unit });
      return;
    }
    const factor = unitsPerCentimeter(unit) / unitsPerCentimeter(this.effectiveUnit);
    this.set({
      unit,
      pinDiameter: Number((this.options.pinDiameter * factor).toPrecision(4)),
    });
  }

  toggle(key: keyof DxfExportChoices): void {
    if (this.blocked(key)) return;
    this.touch({ [key]: !this.options[key] } as Partial<DxfExportChoices>);
  }

  isOn(key: keyof DxfExportChoices): boolean {
    return this.options[key] === true;
  }

  // --- what each folded section says ----------------------------------------

  /** The format's name, for every sentence that has to say which file this is. */
  get formatWord(): string {
    return this.options.fileFormat === 'svg' ? 'SVG' : 'DXF';
  }

  /** The format, as the subtitle names it. */
  get formatName(): string {
    return this.options.fileFormat === 'svg' ? 'SVG' : 'DXF R12';
  }

  /** What each format is for, in the words of somebody choosing between them. */
  get formatNote(): string {
    return this.options.fileFormat === 'svg' ? 'For laser cutters and drawing programs' : 'For CAD';
  }

  /** What kind of drawing this will be, said under the title. */
  get subtitleShape(): string {
    return this.options.linkBodies === 'outlines' ? 'part outlines' : 'centerline sketch';
  }

  /** How this export's unit is spelled wherever the dialog names one. */
  get unitWord(): string {
    return unitWord(this.effectiveUnit);
  }

  get fileSummary(): string {
    return this.exportService.fileNames(this.options)[0];
  }

  get geometrySummary(): string {
    const bodies = this.options.linkBodies === 'outlines' ? 'outlines' : 'centerlines';
    const origin =
      this.options.origin === 'model'
        ? 'model coordinates'
        : this.options.origin === 'center'
          ? 'origin at center'
          : `origin at ${this.originJointLabel}`;
    const circles =
      this.options.jointCircles === 'none'
        ? 'points only'
        : this.options.jointCircles === 'marks'
          ? 'joint marks'
          : `Ø${this.effectivePinDiameter} ${this.summary.unit} holes`;
    return `${bodies} · ${origin} · ${circles}`;
  }

  get originJointLabel(): string {
    if (this.options.origin === 'joint') {
      return this.options.originJointId ?? this.jointChoices()[0]?.id ?? 'A';
    }
    return this.exportService.firstGroundJointName() ?? 'ground';
  }

  get layersSummary(): string {
    const rows = this.layerRows;
    const on = rows.filter(
      (row) => row.fixed || (row.key !== undefined && this.isOn(row.key) && !this.blocked(row.key))
    ).length;
    return `${on} of ${rows.length} groups included`;
  }

  /** Whether a layer row shows a tick. */
  layerOn(row: LayerRow): boolean {
    return row.fixed !== undefined || (row.key !== undefined && this.isOn(row.key));
  }

  layerBlocked(row: LayerRow): boolean {
    return row.fixed !== undefined || (row.key !== undefined && this.blocked(row.key));
  }

  layerReason(row: LayerRow): string {
    return row.fixed ?? (row.key ? this.reasonFor(row.key) : '');
  }

  toggleLayer(row: LayerRow): void {
    if (row.key && !row.fixed) this.toggle(row.key);
  }

  get dataSummary(): string {
    return this.options.dataFile === 'none'
      ? `${this.formatWord} only`
      : `${this.formatWord} + ${this.options.dataFile.toUpperCase()} (zip)`;
  }

  // --- the footer -----------------------------------------------------------

  get summary(): DxfSummary {
    return this.exportService.summarize(this.options);
  }

  get liveSummary(): string {
    if (this.isEmpty) return 'Nothing to export yet — draw a mechanism first.';
    const { entities, layers, width, height, unit } = this.summary;
    return `${entities} entities · ${layers} layers · ${width.toFixed(0)} × ${height.toFixed(0)} ${unit}`;
  }

  /** A hole wider than the part it is cut in, said where the reader is looking. */
  get warning(): string {
    return this.isEmpty ? '' : this.pinDiameterError || this.exportService.pinWarning(this.options);
  }

  get pinDiameterError(): string {
    if (this.options.jointCircles !== 'holes') return '';
    const diameter = this.effectivePinDiameter;
    return Number.isFinite(diameter) && diameter > 0
      ? ''
      : 'Pin diameter must be greater than zero. Choose joint marks or no circles to omit holes.';
  }

  get deliveryLine(): string {
    if (this.isEmpty) return 'The grid is empty.';
    const names = this.exportService.fileNames(this.options);
    const download = this.exportService.downloadName(this.options);
    if (names.length === 1) return `Downloads as ${download}`;
    return `Downloads as ${download} — ${names.join(', ')}`;
  }

  get exportLabel(): string {
    return this.options.dataFile === 'none'
      ? `Export ${this.formatWord}`
      : `Export ${this.formatWord} + ${this.options.dataFile.toUpperCase()}`;
  }

  get exportDisabledReason(): string {
    if (this.isEmpty) return 'Draw a mechanism before exporting a drawing.';
    return this.pinDiameterError;
  }

  download(): void {
    if (this.isEmpty || this.pinDiameterError) return;
    const file = this.exportService.create(this.options);
    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.name;
    anchor.click();
    URL.revokeObjectURL(url);
    this.dialogRef?.close();
  }
}
