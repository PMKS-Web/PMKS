import { createMechanismHarness } from '../../../test-utils/mechanism-harness';
import { urlGeneratorFor } from '../../../test-utils/url-encoding';
import { TEMPLATE_LINKAGES } from '../../component/MODALS/templates/template-linkages';
import { LinkTraceService } from '../link-trace.service';
import { MechanismBuilder } from './mechanism-builder';
import { StringTranscoder } from './string-transcoder';
import { Checksum } from './checksum';
import { readViewTraces, writeViewTraces } from './view-traces';

/**
 * The Show on Drawing switches ride the URL as 'V' entries in the trailing
 * section, beside the locks and holds: a velocity, acceleration or reaction
 * vector on a part, and a link's center-of-mass path. A joint's own path is
 * its `showCurve` flag and is not repeated here.
 */

function opened(payload: string) {
  const harness = createMechanismHarness();
  const decoder = new StringTranscoder();
  decoder.decodeURL(payload);
  new MechanismBuilder(harness.service, decoder, harness.settings, harness.active).build(true);
  const traces = readViewTraces(decoder.getViewTraces());
  harness.service.replaceTraceSwitches(traces.vectorKeys, traces.pathLinkIds);
  harness.service.updateMechanism();
  return harness;
}

function encoded(harness: ReturnType<typeof opened>): string {
  return urlGeneratorFor(
    harness.service,
    harness.settings,
    undefined,
    harness.injector.get(LinkTraceService)
  ).generateUrlQuery();
}

const body = (url: string) => new Checksum().strip(url);

describe('trace switches in the URL', () => {
  const fourBar = TEMPLATE_LINKAGES['4-Bar'];

  it('writes nothing when no switch is on', () => {
    const plain = opened(fourBar);
    expect(body(encoded(plain))).not.toMatch(/[.,]V[vafp][JL]/);
  });

  it('round-trips vectors on a joint and a link, and a link’s path', () => {
    const author = opened(fourBar);
    const joint = author.service.joints.find((one) => one.id === 'C')!;
    const link = author.service.links.find((one) => one.id === 'BC')!;
    author.service.toggleVectorTrace(joint, 'velocity');
    author.service.toggleVectorTrace(link, 'acceleration');
    author.injector.get(LinkTraceService).toggle(link);

    const url = encoded(author);
    expect(body(url)).toContain('VaLBC,VpLBC,VvJC');

    const reader = opened(url);
    const readJoint = reader.service.joints.find((one) => one.id === 'C')!;
    const readLink = reader.service.links.find((one) => one.id === 'BC')!;
    expect(reader.service.isVectorTraceOn(readJoint, 'velocity')).toBe(true);
    expect(reader.service.isVectorTraceOn(readJoint, 'acceleration')).toBe(false);
    expect(reader.service.isVectorTraceOn(readLink, 'acceleration')).toBe(true);
    expect(reader.injector.get(LinkTraceService).isOn(readLink)).toBe(true);
  });

  it('saves a vector flip as one undo entry', () => {
    const author = opened(fourBar);
    const before = author.saveCount();
    const joint = author.service.joints.find((one) => one.id === 'C')!;
    author.service.toggleVectorTrace(joint, 'velocity');
    expect(author.saveCount()).toBe(before + 1);
  });

  it('leaves out a switch whose part has gone', () => {
    const entries = writeViewTraces(['velocity:C', 'velocity:Z'], ['BC', 'QR'], (id) =>
      id === 'C' ? 'J' : id === 'BC' ? 'L' : undefined
    );
    expect(entries).toEqual(['VpLBC', 'VvJC']);
  });

  it('replaces the switches on a restore rather than adding to them', () => {
    // Undo replays an older URL: a switch turned on after it has to go.
    const author = opened(fourBar);
    const joint = author.service.joints.find((one) => one.id === 'C')!;
    author.service.toggleVectorTrace(joint, 'velocity');
    author.service.replaceTraceSwitches();
    expect(author.service.isVectorTraceOn(joint, 'velocity')).toBe(false);
  });

  it('refuses a trace on a part the URL does not carry, or of the wrong kind', () => {
    const author = opened(fourBar);
    author.service.toggleVectorTrace(
      author.service.joints.find((one) => one.id === 'C')!,
      'velocity'
    );
    const url = encoded(author);
    const edited = (to: string) => {
      const checksum = new Checksum();
      return checksum.stamp(checksum.strip(url).replace('VvJC', to));
    };
    const decode = (payload: string) => () => new StringTranscoder().decodeURL(payload);
    expect(decode(edited('VvJZ'))).toThrowError(/draws a trace/);
    // A reaction is carried at a joint; a joint's path is its own flag.
    expect(decode(edited('VfLBC'))).toThrowError(/draws a trace/);
    expect(decode(edited('VpJC'))).toThrowError(/draws a trace/);
    expect(decode(edited('VxJC'))).toThrowError(/draws a trace/);
  });
});
