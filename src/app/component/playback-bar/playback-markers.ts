import { PlaybackPoint } from '../../model/playback-points';
import { TimeUnit } from '../../model/utils';
import { NumberUnitParserService } from '../../services/number-unit-parser.service';

/** One point-of-interest marker rendered on a mechanism's scrub track. */
export interface PlaybackRailMarker {
  readonly point: PlaybackPoint;
  /** Position along the rail in percent (0..100), bound to `--at`. */
  readonly percent: number;
  /** Hit-box width in px (up to 16px, shrunk only when neighbors are closer than 16px). */
  readonly hitWidthPx: number;
  /** True while the 24px scrubber handle overlaps this marker's hit area. */
  readonly covered: boolean;
  /** Complete-sentence tooltip shown on hover. */
  readonly tooltip: string;
  /** Accessible button label. */
  readonly ariaLabel: string;
}

const TRACK_UNITS = 1000;
/** Rendered scrubber thumb width in px (matches `.rowScrubber` thumb CSS). */
export const THUMB_DIAMETER_PX = 24;
const THUMB_RADIUS_PX = THUMB_DIAMETER_PX / 2;
/** Default hit target width in px when markers have room. */
const MARKER_HIT_WIDTH_PX = 16;
/** Fallback rail width used before layout measurement (e.g. unit tests). */
export const DEFAULT_RAIL_WIDTH_PX = 420;

/**
 * Project a row's points of interest into positioned, tooltip-ready rail markers.
 *
 * Uses the rendered `.trackWell` width so:
 * 1. Thumb coverage tracks actual pixel overlap with the 24px handle across
 *    both narrow phone rails and wide desktop rails.
 * 2. Closely spaced markers shrink their horizontal hit box to the midpoint
 *    between neighbors so clicking an earlier glyph's center never hits a
 *    later marker instead.
 */
export function projectPlaybackMarkers(
  points: readonly PlaybackPoint[],
  scrub: number,
  nup: NumberUnitParserService,
  railWidthPx = DEFAULT_RAIL_WIDTH_PX
): PlaybackRailMarker[] {
  if (!points.length) return [];
  const width = railWidthPx > THUMB_DIAMETER_PX ? railWidthPx : DEFAULT_RAIL_WIDTH_PX;
  const travelSpanPx = Math.max(1, width - THUMB_DIAMETER_PX);
  const centersPx = points.map((p) => (p.at / TRACK_UNITS) * travelSpanPx);
  const thumbPx = (scrub / TRACK_UNITS) * travelSpanPx;

  return points.map((point, i) => {
    const leftGap = i > 0 ? centersPx[i] - centersPx[i - 1] : Infinity;
    const rightGap = i + 1 < points.length ? centersPx[i + 1] - centersPx[i] : Infinity;
    const minGapPx = Math.min(leftGap, rightGap);
    const hitWidthPx = Math.min(MARKER_HIT_WIDTH_PX, Math.max(1, Math.floor(minGapPx)));
    const covered = Math.abs(thumbPx - centersPx[i]) < THUMB_RADIUS_PX + hitWidthPx / 2;
    return {
      point,
      percent: point.at / 10,
      hitWidthPx,
      covered,
      tooltip: markerTooltip(point, nup),
      ariaLabel: markerAriaLabel(point, nup),
    };
  });
}

function markerTooltip(point: PlaybackPoint, nup: NumberUnitParserService): string {
  const time = nup.formatValueAndUnit(point.timeSeconds, TimeUnit.SECOND);
  if (point.kind === 'branch') {
    return `Branch point at ${time}, where the mechanism can switch assembly branches. Click to jump here.`;
  }
  if (point.kind === 'toggle') {
    return `Toggle position at ${time}, where links align and output motion reverses. Click to jump here.`;
  }
  return `Limit position at ${time}, where output motion stops and reverses. Click to jump here.`;
}

function markerAriaLabel(point: PlaybackPoint, nup: NumberUnitParserService): string {
  const time = nup.formatValueAndUnit(point.timeSeconds, TimeUnit.SECOND);
  if (point.kind === 'branch') return `Jump to branch point at ${time}`;
  if (point.kind === 'toggle') return `Jump to toggle position at ${time}`;
  return `Jump to limit position at ${time}`;
}
