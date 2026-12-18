import { SettingsService } from '../settings.service';
import {
  crankBar,
  decodeDrawing,
  encodeDrawing,
  restamp,
} from '../../../test-utils/url-round-trip';

// §5.2. A driven prismatic joint's speed is length per second, which is not the
// rotational speed in another unit — it has its own setting, its own default,
// and its own place in the URL. The interesting half of that is the URLs
// written before it existed, which have to keep opening.

// Any linkage at all: this file is about the settings, not the geometry.
const encodeWith = (settings: SettingsService) =>
  encodeDrawing(crankBar({ driven: false }), settings);
const decodeInto = (url: string, settings: SettingsService) => decodeDrawing(url, { settings });

/**
 * The same URL as it would have been written before LINEAR_INPUT_SPEED existed:
 * one decimal setting instead of two. Re-stamped, or the decoder rejects the
 * URL for the wrong reason and the test passes without testing anything.
 */
function asLegacyUrl(encoded: string): string {
  return restamp(encoded, (body) => {
    const parts = body.split('.');
    parts[1] = parts[1].split(',').slice(0, -1).join(',');
    return parts.join('.');
  });
}

describe('linear input speed in the URL', () => {
  it('round-trips a speed nobody could express in RPM, apart from the rotational one', () => {
    // The two settings are different quantities. Writing one must not be
    // readable as the other, which is exactly what sharing a single field did.
    const written = new SettingsService();
    written.inputSpeed.next(42);
    written.linearInputSpeed.next(3.5);

    const read = new SettingsService();
    decodeInto(encodeWith(written), read);

    expect(read.inputSpeed.value).toBe(42);
    expect(read.linearInputSpeed.value).toBe(3.5);
  });

  it('opens a URL written before the setting existed, at the default', () => {
    const written = new SettingsService();
    written.linearInputSpeed.next(3.5);
    const legacy = asLegacyUrl(encodeWith(written));

    const read = new SettingsService();
    const fresh = new SettingsService().linearInputSpeed.value;
    decodeInto(legacy, read);

    expect(read.linearInputSpeed.value).toBe(fresh);
  });

  it('leaves everything else in a legacy URL exactly where it was', () => {
    // The missing token is at the end of the decimal section, so a decoder that
    // mis-handled it would shift the object scale — the other decimal — and the
    // whole mechanism would open at the wrong size.
    const written = new SettingsService();
    // Read rather than assumed: objectScale is a static the whole suite shares.
    const scaleBefore = SettingsService.objectScale;
    const legacy = asLegacyUrl(encodeWith(written));

    const read = new SettingsService();
    decodeInto(legacy, read);

    expect(SettingsService.objectScale).toBeCloseTo(scaleBefore, 6);
  });
});
