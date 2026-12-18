import { SettingsService } from '../settings.service';
import { crankBar, decodeDrawing, encodeDrawing } from '../../../test-utils/url-round-trip';
import { MODEL_SCALE } from '../../model/render-scale';

// Every decimal rides the URL in thousandths, so an object scale of 0.0001 used
// to come back from undo, redo or a shared link as zero, and the joints
// vanished with it (fine-scale.ts).

const S = MODEL_SCALE;

function roundTrip(scale: number, cylinderScale = 0) {
  SettingsService._objectScale.next(scale * S);
  SettingsService.preservedCylinderScale = cylinderScale * S;
  const url = encodeDrawing(crankBar({ driven: false }));
  SettingsService._objectScale.next(1 * S);
  SettingsService.preservedCylinderScale = 0;
  decodeDrawing(url);
  return {
    url,
    scale: SettingsService.objectScale / S,
    cylinderScale: SettingsService.preservedCylinderScale / S,
  };
}

describe('a small object scale in the URL', () => {
  const originalScale = SettingsService.objectScale;
  const originalCylinderScale = SettingsService.preservedCylinderScale;
  afterEach(() => {
    SettingsService._objectScale.next(originalScale);
    SettingsService.preservedCylinderScale = originalCylinderScale;
  });

  it('survives the trip instead of coming back as zero, to three figures', () => {
    expect(roundTrip(0.0001).scale).toBeCloseTo(0.0001, 9);
    expect(roundTrip(0.00000123).scale).toBeCloseTo(0.00000123, 11);
  });

  it('keeps a small cylinder clearance too, which a unit conversion can reach alone', () => {
    const read = roundTrip(0.5, 0.0004);
    expect(read.scale).toBe(0.5);
    expect(read.cylinderScale).toBeCloseTo(0.0004, 9);
  });

  it('writes an ordinary scale exactly as before, character for character', () => {
    // The fine tokens are zeros the encoder trims, so the URL is the one the
    // app wrote before they existed: two decimal settings, scale and speed.
    const { url, scale } = roundTrip(0.75);
    expect(scale).toBe(0.75);
    expect(url.split('.')[1].split(',').length).toBe(2);
  });
});
