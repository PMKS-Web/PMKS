import { Injectable, inject, signal } from '@angular/core';
import { MODEL_SCALE } from '../model/render-scale';
import { SettingsService } from './settings.service';
import { LengthUnit } from '../model/unit-enums';
import { NumberUnitParserService } from './number-unit-parser.service';

/**
 * A picture pinned behind the grid, for building a linkage on top of one.
 *
 * Everything here is in internal model units (see MODEL_SCALE), the same units
 * a Joint's x and y are in, so the placement numbers can be handed straight to
 * the SVG alongside the mechanism's own geometry.
 */
export interface BackgroundImage {
  /** The picture itself, as a data URL: the file is never uploaded anywhere. */
  src: string;
  /** The file's own pixel size, which fixes the aspect ratio. */
  naturalWidth: number;
  naturalHeight: number;
  /** Where the middle of the picture sits, in model units. */
  centerX: number;
  centerY: number;
  /** How wide the picture is drawn, in model units. Height follows the ratio. */
  width: number;
  /**
   * How far the picture is turned about its own center, in radians,
   * counter-clockwise-positive — the same sense as every other angle in the
   * app. A photograph is rarely taken square to the mechanism in it.
   */
  rotationRad: number;
  /** 0..1. A tracing underlay wants to be visible *through*, not just under. */
  opacity: number;
  /** The name of the file it came from, for the panel to show. */
  fileName: string;
}

/**
 * Where a shipped picture goes and how big it is drawn, in model units.
 *
 * Everything but the width has a sensible default, because a backdrop centered
 * on the origin at half opacity is what a tracing underlay usually wants; the
 * width has none, since only the drawing knows how much of the grid the picture
 * is supposed to cover.
 */
export interface AssetPlacement {
  width: number;
  centerX?: number;
  centerY?: number;
  rotationRad?: number;
  opacity?: number;
  fileName?: string;
}

/** The largest file we will read, in bytes. */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

/**
 * Nothing narrower than this is a picture you could trace anything against.
 *
 * A floor for the corner drag, which can be pulled through zero; a typed width
 * below it is refused by the panel rather than quietly rounded up here, so the
 * number in the field is always the number that took effect.
 */
export const MIN_WIDTH = 0.05 * MODEL_SCALE;

@Injectable({ providedIn: 'root' })
export class BackgroundImageService {
  /**
   * The one picture, or none.
   *
   * Deliberately outside the URL codec and outside the undo history: an image
   * is megabytes and a shared URL is a few hundred characters, so there is no
   * version of this that survives a link. The panel says so in as many words.
   */
  readonly image = signal<BackgroundImage | null>(null);

  private settings = inject(SettingsService);
  private nup = inject(NumberUnitParserService);

  constructor() {
    // A change of length unit rescales every stored coordinate in the drawing,
    // so a picture whose placement stayed put would be left at the conversion
    // factor's worth of wrong size — a linkage traced in centimeters came back
    // a hundred times too small against its own photograph.
    //
    // Watched here rather than patched into the settings panel because a unit
    // change also arrives by replaying a URL: undo and redo cross one whenever
    // the step they are undoing did, and both routes come through this subject.
    let previous = this.settings.lengthUnit.value;
    this.settings.lengthUnit.subscribe((unit) => {
      const from = previous;
      previous = unit;
      if (from === unit) return;
      this.rescale(this.nup.convertLength(1, from, unit));
    });
  }

  /** Restate the placement in units that are now worth `factor` times as much. */
  private rescale(factor: number): void {
    const current = this.image();
    if (!current || !Number.isFinite(factor) || factor <= 0) return;
    this.image.set({
      ...current,
      centerX: current.centerX * factor,
      centerY: current.centerY * factor,
      width: current.width * factor,
    });
  }

  /** How tall the picture is drawn, in model units — the ratio decides. */
  heightOf(image: BackgroundImage): number {
    return (image.width * image.naturalHeight) / image.naturalWidth;
  }

  /** The picture's left edge in SVG coordinates. */
  leftOf(image: BackgroundImage): number {
    return image.centerX - image.width / 2;
  }

  /**
   * The picture's top edge in SVG coordinates.
   *
   * The image layer is drawn unflipped, so a model y of +2 is an SVG y of -2 —
   * which is why this negates the center rather than adding to it.
   */
  topOf(image: BackgroundImage): number {
    return -image.centerY - this.heightOf(image) / 2;
  }

  /**
   * Y coordinate of the rotation knob in SVG space. Flips inward inside the top
   * border whenever placing the stalk above the image would bury the knob
   * behind the floating top toolbar.
   */
  rotateKnobY(
    image: BackgroundImage,
    reach: number,
    viewBoxMinY: number,
    safeTopSvg: number
  ): number {
    const top = this.topOf(image);
    return top - reach < viewBoxMinY + safeTopSvg ? top + reach : top - reach;
  }

  /**
   * The turn, as an SVG transform about the picture's own center.
   *
   * Negated: the stored angle is counter-clockwise-positive like every other
   * angle in the app, and SVG's rotate is clockwise-positive because its y
   * points down. Everything drawn inside this transform can then be laid out
   * as though the picture were square to the grid.
   */
  transformOf(image: BackgroundImage): string {
    const degrees = (-image.rotationRad * 180) / Math.PI;
    return `rotate(${degrees}, ${image.centerX}, ${-image.centerY})`;
  }

  /**
   * Read a chosen file and place it, centered on the origin, sized to `fitWidth`.
   *
   * Rejects rather than guesses on anything it cannot decode: a broken data URL
   * drawn into the canvas is an invisible failure, and the caller turns this
   * into a message the user can act on.
   */
  async load(file: File, fitWidth: number): Promise<void> {
    if (!file.type.startsWith('image/')) {
      throw new Error(`${file.name} is not an image.`);
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(
        `${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${
          MAX_IMAGE_BYTES / 1024 / 1024
        } MB.`
      );
    }

    const src = await readAsDataURL(file);
    const { width, height } = await measure(src);

    this.image.set({
      src,
      naturalWidth: width,
      naturalHeight: height,
      centerX: 0,
      centerY: 0,
      width: Math.max(MIN_WIDTH, fitWidth),
      rotationRad: 0,
      opacity: 0.5,
      fileName: file.name,
    });
  }

  /**
   * Place a picture the app ships, rather than one the reader chose.
   *
   * A template can come with the drawing it was traced from -- a photograph or
   * a schematic to build on top of -- and that picture cannot ride the URL: it
   * is megabytes and a shared link is a few hundred characters. So it stays an
   * asset, named by the card and fetched when the card is opened.
   *
   * `src` is the asset's own path rather than a data URL. Nothing here needs it
   * inlined: the file is served from the same origin as the app, and keeping it
   * a path means the picture is not copied into memory once per undo entry.
   * A reader's *own* file still becomes a data URL, because there is no path to
   * give it.
   */
  async loadFromUrl(src: string, placement: AssetPlacement): Promise<void> {
    const { width, height } = await measure(src);
    this.image.set({
      src,
      naturalWidth: width,
      naturalHeight: height,
      centerX: placement.centerX ?? 0,
      centerY: placement.centerY ?? 0,
      width: Math.max(MIN_WIDTH, placement.width),
      rotationRad: placement.rotationRad ?? 0,
      opacity: clamp(placement.opacity ?? 0.5, 0, 1),
      fileName: placement.fileName ?? src.split('/').pop() ?? src,
    });
  }

  /**
   * The same, written the way a catalog row writes it: centimeters.
   *
   * A template is authored in centimeters and its payload carries whichever
   * unit it was saved in, so the numbers beside a card are converted here
   * rather than at the call site -- and a picture placed 16 cm wide is 16 cm
   * wide whether the mechanism opened in inches or in meters.
   */
  async placeInCentimeters(src: string, placement: AssetPlacement): Promise<void> {
    const unit = this.settings.lengthUnit.value;
    const toModel = (value: number) =>
      this.nup.convertLength(value, LengthUnit.CM, unit) * MODEL_SCALE;
    await this.loadFromUrl(src, {
      ...placement,
      width: toModel(placement.width),
      centerX: toModel(placement.centerX ?? 0),
      centerY: toModel(placement.centerY ?? 0),
    });
  }

  /** Change part of the placement, leaving the picture itself alone. */
  place(
    change: Partial<
      Pick<BackgroundImage, 'centerX' | 'centerY' | 'width' | 'rotationRad' | 'opacity'>
    >
  ): void {
    const current = this.image();
    if (!current) return;
    this.image.set({
      ...current,
      ...change,
      width: Math.max(MIN_WIDTH, change.width ?? current.width),
      opacity: clamp(change.opacity ?? current.opacity, 0, 1),
    });
  }

  remove(): void {
    this.image.set(null);
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
    reader.readAsDataURL(file);
  });
}

function measure(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const probe = new Image();
    probe.onload = () => {
      if (!probe.naturalWidth || !probe.naturalHeight) {
        reject(new Error('The browser could not read the dimensions of that image.'));
        return;
      }
      resolve({ width: probe.naturalWidth, height: probe.naturalHeight });
    };
    probe.onerror = () => reject(new Error('That image could not be decoded.'));
    probe.src = src;
  });
}
