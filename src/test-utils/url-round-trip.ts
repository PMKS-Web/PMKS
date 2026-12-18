import '../app/model/joint';
import { Force } from '../app/model/force';
import { Joint, RevJoint } from '../app/model/joint';
import { RealLink } from '../app/model/link';
import { MODEL_SCALE } from '../app/model/render-scale';
import { ActiveObjService } from '../app/services/active-obj.service';
import { MechanismService } from '../app/services/mechanism.service';
import { SettingsService } from '../app/services/settings.service';
import { SynthesisBuilderService } from '../app/services/synthesis/synthesis-builder.service';
import { Checksum } from '../app/services/transcoding/checksum';
import { MechanismBuilder } from '../app/services/transcoding/mechanism-builder';
import { StringTranscoder } from '../app/services/transcoding/string-transcoder';
import { urlGeneratorFor } from './url-encoding';

/**
 * Encode and decode a drawing without a running app, for the transcoding specs.
 *
 * A drawing here is only the three arrays the URL writer reads, so a spec can
 * build exactly the joints and links it is about and compare the bytes.
 */
export interface Drawing {
  joints: unknown[];
  links: unknown[];
  forces: unknown[];
}

export function encodeDrawing(
  drawing: Drawing,
  settings = new SettingsService(),
  design?: SynthesisBuilderService
): string {
  return urlGeneratorFor(
    { ...drawing, mechanismTimeStep: 0 } as unknown as MechanismService,
    settings,
    design
  ).generateUrlQuery();
}

/**
 * Rebuild a URL into a bare target. `updateSettings` is the builder's own
 * flag: false leaves the document settings (and the static object scale) alone.
 */
export function decodeDrawing(
  url: string,
  { settings = new SettingsService(), active = new ActiveObjService(), updateSettings = true } = {}
): MechanismService {
  const decoder = new StringTranscoder();
  decoder.decodeURL(url);
  const target = {
    joints: [],
    links: [],
    forces: [],
    mechanismTimeStep: 0,
  } as unknown as MechanismService;
  new MechanismBuilder(target, decoder, settings, active).build(updateSettings);
  return target;
}

/** The mechanism itself, without the characters that check it. */
export function urlBody(url: string): string {
  return new Checksum().strip(url);
}

export function stampUrl(body: string): string {
  return new Checksum().stamp(body);
}

/**
 * An edit to the mechanism, with the URL's checks brought up to date after it,
 * so a decoder refusal is the rule under test firing rather than the checksum.
 */
export function restamp(url: string, edit: (body: string) => string): string {
  return stampUrl(edit(urlBody(url)));
}

/** One bar from pin A (grounded, driven unless told otherwise) to pin B two units along x. */
export function crankBar({ driven = true } = {}) {
  const a = new RevJoint('A', 0, 0, driven, true);
  const b = new RevJoint('B', 2 * MODEL_SCALE, 0);
  const bar = new RealLink('AB', [a, b], 1, 1);
  [a, b].forEach((joint) => joint.links.push(bar));
  a.connectedJoints.push(b);
  b.connectedJoints.push(a);
  return { joints: [a, b] as Joint[], links: [bar], forces: [] as Force[], a, b, bar };
}
