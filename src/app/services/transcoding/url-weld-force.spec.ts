import '../../model/joint';
import { Coord } from '../../model/coord';
import { Force } from '../../model/force';
import { RevJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { ForceUnit, GlobalUnit, LengthUnit } from '../../model/unit-enums';
import { ActiveObjService } from '../active-obj.service';
import { SettingsService } from '../settings.service';
import { decodeDrawing, encodeDrawing, restamp, urlBody } from '../../../test-utils/url-round-trip';
import { FlagPacker } from './flag-packer';
import { BoolSetting, EnumSetting } from './stored-settings';
import { StringTranscoder } from './string-transcoder';
import { LEGACY_FORCE_MECHANISM } from '../../../tests/fixtures/mechanism-fixtures';
import { MODEL_SCALE } from '../../model/render-scale';

// Models are built in internal model units (user units x MODEL_SCALE) so the
// encoded URLs carry the same user-unit numbers they always have.
const S = MODEL_SCALE;

/** A hand-built body, stamped the way the encoder stamps one. */
function weldedSource() {
  const a = new RevJoint('A', 0, 0);
  const b = new RevJoint('B', 1 * S, 0);
  const c = new RevJoint('C', 2 * S, 0);
  b.isWelded = true;
  const ab = new RealLink('AB', [a, b], 2, 3, new Coord(0.5 * S, 0));
  const bc = new RealLink('BC', [b, c], 1, 4, new Coord(1.5 * S, 0));
  const root = new RealLink('ABC', [a, b, c], 3, 23 / 3, new Coord((5 / 6) * S, 0), [ab, bc]);
  [a, b, c].forEach((joint) => {
    joint.links = [root];
    joint.connectedJoints = [a, b, c].filter((candidate) => candidate !== joint);
  });
  const force = new Force(
    'F1',
    root,
    new Coord(0.25 * S, 0),
    new Coord(0.25 * S, -1 * S),
    true,
    true,
    10
  );
  root.forces.push(force);
  return { joints: [a, b, c], links: [root], forces: [force], force };
}

/** The welded drawing's URL with its enum section (units) rewritten, re-stamped. */
const withEnums = (edit: (enums: string) => string) =>
  restamp(encodeDrawing(weldedSource()), (body) => {
    const sections = body.split('.');
    sections[3] = edit(sections[3]);
    return sections.join('.');
  });

describe('welded force URL compatibility', () => {
  it('round-trips production welded forces and the last enum, carrying no selection', () => {
    const source = weldedSource();
    const settings = new SettingsService();
    settings.lengthUnit.next(LengthUnit.METER);
    settings.forceUnit.next(ForceUnit.NEWTON);
    settings.globalUnit.next(GlobalUnit.SI);
    const active = new ActiveObjService();
    active.updateSelectedObj(source.force);
    const encoded = encodeDrawing(source, settings);

    const decoder = new StringTranscoder();
    decoder.decodeURL(encoded);
    expect(decoder.getBoolSetting(BoolSetting.IS_FORCES)).toBe(true);
    expect(decoder.getEnumSetting(EnumSetting.GLOBAL_UNIT, GlobalUnit)).toBe(GlobalUnit.SI);

    const targetSettings = new SettingsService();
    const targetActive = new ActiveObjService();
    const target = decodeDrawing(encoded, { settings: targetSettings, active: targetActive });

    expect(target.links).toHaveLength(1);
    expect((target.links[0] as RealLink).subset.map((link) => link.id).sort()).toEqual([
      'AB',
      'BC',
    ]);
    expect(target.forces).toHaveLength(1);
    expect(target.forces[0].link).toBe(target.links[0]);
    expect((target.links[0] as RealLink).forces).toEqual(target.forces);
    // What is selected is deliberately not part of the URL: a shared link
    // should open on the reader's own nothing-selected rather than on whatever
    // the sender last clicked, and undo — which replays these URLs — should
    // move the mechanism rather than the highlight.
    // 'Grid' is how this app spells nothing-selected once something has looked:
    // the grid is what is active when no part is.
    expect(targetActive.objType).toBe('Grid');
    expect(targetSettings.globalUnit.value).toBe(GlobalUnit.SI);
    expect(targetSettings.lengthUnit.value).toBe(LengthUnit.METER);
    expect(targetSettings.forceUnit.value).toBe(ForceUnit.NEWTON);
  });

  it('round-trips an inward force without moving its two endpoints', () => {
    const source = weldedSource();
    source.force.flipForce();
    const target = decodeDrawing(encodeDrawing(source), { updateSettings: false });
    const force = target.forces[0];
    expect(force.arrowOutward).toBe(false);
    expect(force.startCoord.x).toBeCloseTo(source.force.startCoord.x, 3);
    expect(force.startCoord.y).toBeCloseTo(source.force.startCoord.y, 3);
    expect(force.endCoord.x).toBeCloseTo(source.force.endCoord.x, 3);
    expect(force.endCoord.y).toBeCloseTo(source.force.endCoord.y, 3);
    expect(force.xComp).toBeCloseTo(source.force.xComp, 6);
    expect(force.yComp).toBeCloseTo(source.force.yComp, 6);
  });

  it('maps legacy subset-owned forces to the compound root', () => {
    const legacy = restamp(encodeDrawing(weldedSource()), (body) =>
      body.replace('F1,ABC,', 'F1,AB,')
    );
    const target = decodeDrawing(legacy, { updateSettings: false });
    expect(target.forces[0].link).toBe(target.links[0]);
    expect((target.links[0] as RealLink).forces).toEqual(target.forces);
  });

  it('loads URLs without an active-object section and ignores the legacy force-disable bit', () => {
    const legacy = restamp(encodeDrawing(weldedSource()), (body) => {
      const raw = body.slice(0, body.lastIndexOf('.'));
      const boolEnd = raw.indexOf('.');
      const flags = FlagPacker.unpack(raw.slice(0, boolEnd), 8);
      flags[BoolSetting.IS_FORCES] = false;
      return FlagPacker.pack(flags) + raw.slice(boolEnd);
    });

    const decoder = new StringTranscoder();
    decoder.decodeURL(legacy);
    expect(decoder.getBoolSetting(BoolSetting.IS_FORCES)).toBe(false);
    const active = new ActiveObjService();
    const target = decodeDrawing(legacy, { active, updateSettings: false });
    expect(target.forces).toHaveLength(1);
    expect(active.objType).toBe('Grid');
  });

  it('derives Metric/Newton settings from a legacy three-enum URL', () => {
    const settings = new SettingsService();
    decodeDrawing(
      withEnums((enums) => {
        expect(enums).toHaveLength(4);
        return enums.slice(0, 3);
      }),
      { settings }
    );

    expect(settings.lengthUnit.value).toBe(LengthUnit.CM);
    expect(settings.forceUnit.value).toBe(ForceUnit.NEWTON);
    expect(settings.globalUnit.value).toBe(GlobalUnit.METRIC);
  });

  it('normalizes contradictory four-enum settings from the encoded length unit', () => {
    const settings = new SettingsService();
    // centimeter, degrees, lbf, SI
    decodeDrawing(
      withEnums(() => '1002'),
      { settings }
    );

    expect(settings.lengthUnit.value).toBe(LengthUnit.CM);
    expect(settings.forceUnit.value).toBe(ForceUnit.NEWTON);
    expect(settings.globalUnit.value).toBe(GlobalUnit.METRIC);
  });

  it('terminates and loads the pre-active-object legacy force URL', () => {
    const target = decodeDrawing(LEGACY_FORCE_MECHANISM, { updateSettings: false });
    expect(target.forces).toHaveLength(1);
    expect(target.forces[0].link.id).toBe('bc');
  });

  it('carries the reader\u2019s force unit, kilograms-force included', () => {
    // The force unit used to be re-derived from the length one on the way out
    // and on the way in, which is fine while there is one metric force unit
    // and wrong the moment there are two: a link shared in kgf opened in N.
    const source = weldedSource();
    const settings = new SettingsService();
    settings.lengthUnit.next(LengthUnit.CM);
    settings.globalUnit.next(GlobalUnit.METRIC);
    settings.forceUnit.next(ForceUnit.KGF);
    const restored = new SettingsService();
    decodeDrawing(encodeDrawing(source, settings), { settings: restored });

    expect(restored.forceUnit.value).toBe(ForceUnit.KGF);
    expect(restored.lengthUnit.value).toBe(LengthUnit.CM);
  });

  it('lands on pounds-force under English, whatever the panel last held', () => {
    // English has no kilogram-force. The pick survives a trip through metric
    // rather than being spent, but it is never what an inch drawing reads in.
    const source = weldedSource();
    const settings = new SettingsService();
    settings.lengthUnit.next(LengthUnit.INCH);
    settings.globalUnit.next(GlobalUnit.ENGLISH);
    settings.forceUnit.next(ForceUnit.KGF);
    const encoded = encodeDrawing(source, settings);

    const decoder = new StringTranscoder();
    decoder.decodeURL(encoded);
    expect(decoder.getEnumSetting(EnumSetting.FORCE_UNIT, ForceUnit)).toBe(ForceUnit.LBF);
    const restored = new SettingsService();
    decodeDrawing(encoded, { settings: restored });
    expect(restored.forceUnit.value).toBe(ForceUnit.LBF);
  });

  it('rejects malformed or corrupted data instead of partially decoding it', () => {
    const decoder = new StringTranscoder();
    expect(() => decoder.decodeURL('not-a-mechanism')).toThrow();
    expect(() => decoder.decodeURL(urlBody(LEGACY_FORCE_MECHANISM) + '0')).toThrow();
  });
});
