import '../../model/joint';
import { createMechanismHarness } from '../../../test-utils/mechanism-harness';
import { urlGeneratorFor } from '../../../test-utils/url-encoding';
import {
  crankBar,
  crankBar as crank,
  decodeDrawing,
  decodeDrawing as decode,
  encodeDrawing,
  encodeDrawing as encode,
  restamp,
  stampUrl,
  urlBody,
  urlBody as body,
} from '../../../test-utils/url-round-trip';
import { AUDIT_FIXTURES } from '../../../test-utils/verification/audit-fixtures';
import {
  BUILT_IN_TEMPLATE_IDS,
  TEMPLATE_LINKAGES,
} from '../../component/MODALS/templates/template-linkages';
import { Coord } from '../../model/coord';
import { Force } from '../../model/force';
import { Joint, PrisJoint, RealJoint, RevJoint } from '../../model/joint';
import { DEFAULT_FORCE_COLOR } from '../../model/joint-colors';
import { ComAnchor, Link, RealLink } from '../../model/link';
import { displayMassUnit } from '../../model/mass-units';
import { mechanismName, writeMechanismName } from '../../model/mechanism/mechanism-name';
import { partitionMechanisms } from '../../model/mechanism/mechanism-partition';
import { MODEL_SCALE } from '../../model/render-scale';
import { LengthUnit, MassUnit } from '../../model/utils';
import { LinkTraceService } from '../link-trace.service';
import { SettingsService } from '../settings.service';
import { Checksum } from './checksum';
import { FlagPacker } from './flag-packer';
import { MechanismBuilder } from './mechanism-builder';
import { DecimalSetting, IntSetting } from './stored-settings';
import { StringTranscoder } from './string-transcoder';
import { readViewTraces, writeViewTraces } from './view-traces';

describe('precise-values', () => {
  describe('the compatible numeric precision tail', () => {
    it('continues to decode every retained legacy audit link', () => {
      for (const fixture of AUDIT_FIXTURES) {
        const decoder = new StringTranscoder();
        decoder.decodeURL(fixture.payload);
        expect(decoder.getJoints().length, fixture.name).toBeGreaterThan(0);
        const reopened = new StringTranscoder();
        reopened.decodeURL(decoder.encodeURL());
        expect(reopened.getJoints(), fixture.name).toEqual(decoder.getJoints());
        expect(reopened.getLinks(), fixture.name).toEqual(decoder.getLinks());
        expect(reopened.getForces(), fixture.name).toEqual(decoder.getForces());
      }
    });

    it('round-trips geometry, cardinal angles, tiny properties and speeds exactly', () => {
      const encoder = new StringTranscoder();
      encoder.decodeURL(AUDIT_FIXTURES.find((fixture) => fixture.id === 38)!.payload);
      const joint = encoder.getJoints()[0];
      joint.x = 0.000123456789012345;
      joint.y = -0.00123456789012345;
      joint.angleRadians = Math.PI / 2;
      joint.driveSpeed = 0.0001;
      joint.mass = 0.00000015;
      const link = encoder.getLinks()[0];
      link.mass = 0.0015;
      link.massMoI = 0.00000001;
      link.xCoM = Math.PI / 1000;
      encoder.addIntSetting(IntSetting.INPUT_SPEED, 0.0001);
      encoder.addDecimalSetting(DecimalSetting.LINEAR_INPUT_SPEED, 0.0001);
      const decoder = new StringTranscoder();
      decoder.decodeURL(encoder.encodeURL());
      expect(decoder.getJoints()).toEqual(encoder.getJoints());
      expect(decoder.getLinks()).toEqual(encoder.getLinks());
      expect(decoder.getIntSetting(IntSetting.INPUT_SPEED)).toBe(0.0001);
      expect(decoder.getDecimalSetting(DecimalSetting.LINEAR_INPUT_SPEED)).toBe(0.0001);
    });

    it('refuses malformed, nonfinite and unknown precision corrections', () => {
      const source = AUDIT_FIXTURES.find((fixture) => fixture.id === 38)!.payload;
      const checksum = new Checksum();
      const body = checksum.digestSplit(source)!.body.slice(0, -1);
      for (const entry of [
        'PJmissing~0~1',
        'PJA~0~NaN',
        'PJA~99~1',
        'PI~0~Infinity',
        'PJA~0~1~2',
      ]) {
        const decoder = new StringTranscoder();
        expect(() => decoder.decodeURL(checksum.stamp(body + '.' + entry))).toThrow();
      }
    });
  });
});

describe('url-digest', () => {
  /**
   * What a shared link's checks actually catch.
   *
   * The format has carried one character of checksum since the beginning, and it
   * is the string's *length* modulo 62 — it says nothing about the contents. So
   * every corruption that left the length alone went through: a link mangled in
   * transit by a mailer, a chat client wrapping a line, a copy that clipped and
   * was retyped, opened a *different mechanism* and said nothing about it. That
   * is the worst failure a share can have, because the reader has no way to know.
   *
   * A digest of the contents rides after it. The rule that makes this safe to add
   * to a format already in circulation is that its mark is a character the codec
   * can never write, so its *absence* means an older link rather than a damaged
   * one — which is the first thing checked below.
   */
  describe('the checks a shared link carries', () => {
    /**
     * A four-bar as the app wrote it *before* the digest existed.
     *
     * A literal, on purpose: what has to keep working is a string somebody
     * already has in a bookmark or an email, and a string built by today's
     * encoder cannot stand for one.
     */
    const LEGACY_FOUR_BAR =
      '2v.Fe,1E8.A,0.1011.6A,A,0mv,0VU,0.0B,B,0e_,E6,0.0C,C,l1,WW,0.4D,D,qD,0Pk,0..' +
      'YRAB,AB,0,0,0ix,08i,303e9f,A,B,,.YRBC,BC,0,0,32,NJ,26A69A,B,C,,.' +
      'YRCD,CD,0,0,nd,3P,0d125a,C,D,,...N_p';

    const ALPHABET = Checksum.CHECKSUM_CHARS;

    it('opens a link written before the digest existed, exactly as it always did', () => {
      const decoder = new StringTranscoder();
      expect(() => decoder.decodeURL(LEGACY_FOUR_BAR)).not.toThrow();
      expect(decoder.getJoints().map((joint) => joint.id)).toEqual(['A', 'B', 'C', 'D']);
    });

    it('and the same link with a digest on it opens to the same mechanism', () => {
      const stamped = new Checksum().stamp(new Checksum().strip(LEGACY_FOUR_BAR));
      const before = new StringTranscoder();
      const after = new StringTranscoder();
      before.decodeURL(LEGACY_FOUR_BAR);
      after.decodeURL(stamped);
      expect(after.getJoints()).toEqual(before.getJoints());
    });

    it('refuses every single-character corruption, which the length check did not', () => {
      const body = LEGACY_FOUR_BAR;
      // What the app writes today: the same mechanism, with a digest on the end.
      const shared = new Checksum().stamp(new Checksum().strip(body));
      const digest = shared.slice(body.length);

      let lengthCheckCaught = 0;
      let digestCaught = 0;
      let tried = 0;
      for (let at = 0; at < body.length; at++) {
        const was = body[at];
        if (!ALPHABET.includes(was)) continue;
        const now = ALPHABET[(ALPHABET.indexOf(was) + 7) % ALPHABET.length];
        const damaged = body.slice(0, at) + now + body.slice(at + 1);
        tried++;

        // The format as it was: body and length character, nothing else. Most of
        // these went straight through, and some of them decoded into a mechanism
        // that was not the one shared.
        try {
          new StringTranscoder().decodeURL(damaged);
        } catch {
          lengthCheckCaught++;
        }

        // The format as it is: the digest is the one the *sender* wrote, which is
        // the whole point -- a wire does not recompute it on the way past.
        let caught = false;
        try {
          new StringTranscoder().decodeURL(damaged + digest);
        } catch {
          caught = true;
        }
        if (caught) digestCaught++;
      }

      expect(tried).toBeGreaterThan(20);
      expect(digestCaught).toBe(tried);
      // The measurement that made this worth doing.
      expect(lengthCheckCaught).toBeLessThan(tried);
    });

    it('leaves a body it has stamped exactly recoverable', () => {
      const checksum = new Checksum();
      const body = 'anything the codec might write, tildes ~ and all';
      expect(checksum.strip(checksum.stamp(body))).toBe(body);
    });

    it('reads no digest where the mark is part of the mechanism', () => {
      // The trailing sections join a part to its color with a tilde, so a URL can
      // legitimately end in one followed by six characters. That used to be the
      // mark, and it would have been read as a digest.
      const checksum = new Checksum();
      expect(checksum.digestSplit('...KFF1~ff0000x')).toBeUndefined();
    });
  });
});

describe('url-drive-speed', () => {
  /**
   * A drawing can hold several mechanisms and each is driven at its own speed, so
   * the speed can no longer be one document-wide number.
   *
   * It rides on the driven joint, which is the only handle on a mechanism the URL
   * carries: mechanism names are derived from the geometry rather than saved, so
   * there is nothing else stable to key on. The half of this that matters most is
   * every URL written before it existed, which has to keep opening — and keep
   * opening at the speed it was shared at.
   */

  function encode(driveSpeed: number): string {
    const drawing = crankBar();
    drawing.a.driveSpeed = driveSpeed;
    return encodeDrawing(drawing);
  }

  const drivenSpeed = (url: string) =>
    (decodeDrawing(url).joints.find((j) => j instanceof RealJoint && j.input) as RealJoint)
      .driveSpeed;

  describe('a driven joint carries its own speed', () => {
    // The sign is the direction, so a negative speed has to survive too.
    for (const speed of [42.5, -17.25, 0]) {
      it(`round-trips a speed of ${speed}`, () => {
        expect(drivenSpeed(encode(speed))).toBeCloseTo(speed, 3);
      });
    }

    it('writes nothing for the document default, so a URL from before the speed opens at it', () => {
      // A pre-feature URL is the joint record without the speed token and the
      // empty slot placeholders in front of it. The default must encode to
      // exactly that, so every template and shared URL comes back byte-identical.
      const legacy = urlBody(encode(42.5)).replace(/,,,,[^.,]+\./, '.');

      expect(legacy).not.toBe(urlBody(encode(42.5)));
      expect(urlBody(encode(0))).toBe(legacy);
      expect(drivenSpeed(stampUrl(legacy))).toBe(0);
    });
  });
});

describe('url-fine-scale', () => {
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
});

describe('url-linear-speed', () => {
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
});

describe('url-mass-unit', () => {
  // Issue #142. The reader's mass unit rides the URL as one appended flag, "the
  // other metric mass", so a drawing read in the mass its length stores writes
  // exactly the URL it always did -- and every URL written before the flag opens
  // in the mass it always showed.

  // Any linkage at all: this file is about the settings, not the geometry.
  const encodeWith = (settings: SettingsService) =>
    encodeDrawing(crankBar({ driven: false }), settings);
  const decodeInto = (url: string, settings: SettingsService) => decodeDrawing(url, { settings });

  function settingsIn(length: LengthUnit, mass: MassUnit): SettingsService {
    const settings = new SettingsService();
    settings.lengthUnit.next(length);
    settings.massUnit.next(mass);
    return settings;
  }

  /** What the reader sees, which is the question; the setting itself may be "no pick". */
  const shown = (settings: SettingsService) =>
    displayMassUnit(settings.lengthUnit.value, settings.massUnit.value);

  describe('mass unit in the URL', () => {
    it('writes no flag for a drawing whose length was set without a mass pick', () => {
      // Fixtures and templates set meters and leave mass alone; they must encode
      // as they did before the choice existed.
      const meters = new SettingsService();
      meters.lengthUnit.next(LengthUnit.METER);
      const flags = encodeWith(meters).split('.')[0];
      expect(FlagPacker.unpack(flags, 10)[9]).toBe(false);
    });

    it('round-trips kilograms under centimeters and grams under meters', () => {
      for (const [length, mass] of [
        [LengthUnit.CM, MassUnit.KG],
        [LengthUnit.METER, MassUnit.GRAM],
      ] as const) {
        const read = new SettingsService();
        decodeInto(encodeWith(settingsIn(length, mass)), read);
        expect(read.lengthUnit.value).toBe(length);
        expect(shown(read)).toBe(mass);
      }
    });

    it('opens a drawing in its stored mass when the reader never left it', () => {
      for (const [length, mass] of [
        [LengthUnit.CM, MassUnit.GRAM],
        [LengthUnit.METER, MassUnit.KG],
        [LengthUnit.INCH, MassUnit.LBM],
      ] as const) {
        // Start the reader on the other pick, so a decode that leaves the
        // setting alone cannot pass.
        const read = settingsIn(LengthUnit.CM, MassUnit.KG);
        decodeInto(encodeWith(settingsIn(length, mass)), read);
        expect(shown(read)).toBe(mass);
      }
    });

    it('writes the same URL as before the choice existed while the stored mass is read', () => {
      // The flag is the tenth boolean. Ten flags pack into the same two
      // characters as nine, so with it false the settings token is exactly what
      // a nine-flag encoder wrote.
      const flags = (url: string) => url.split('.')[0];
      const plain = flags(encodeWith(settingsIn(LengthUnit.CM, MassUnit.GRAM)));
      expect(FlagPacker.pack(FlagPacker.unpack(plain, 9))).toBe(plain);

      const other = flags(encodeWith(settingsIn(LengthUnit.CM, MassUnit.KG)));
      expect(other.length).toBe(plain.length);
      expect(FlagPacker.unpack(other, 10)[9]).toBe(true);
    });

    it('keeps an English drawing in pounds-mass whatever the reader had picked', () => {
      const read = new SettingsService();
      decodeInto(encodeWith(settingsIn(LengthUnit.INCH, MassUnit.KG)), read);
      expect(shown(read)).toBe(MassUnit.LBM);
    });
  });
});

describe('url-mechanism-name', () => {
  /**
   * A mechanism's name is kept on one of its joints and rides the URL at the end
   * of that joint's record, so a drawing nobody named encodes exactly as before
   * and a named one comes back named.
   */

  const S = MODEL_SCALE;

  const partitionOf = (drawing: { joints: Joint[]; links: Link[] }) =>
    partitionMechanisms(drawing.joints, drawing.links, []).mechanisms[0];

  describe('a mechanism’s name', () => {
    it('is kept on the driven joint and comes back from the URL', () => {
      const drawing = crank();
      writeMechanismName(partitionOf(drawing), '  Pump   jack ');
      expect(drawing.joints[0].machineName).toBe('Pump jack');
      const back = decode(encode(drawing));
      expect(mechanismName(partitionOf(back))).toBe('Pump jack');
    });

    it('writes nothing for a mechanism nobody named', () => {
      const plain = encode(crank());
      const named = crank();
      writeMechanismName(partitionOf(named), 'Wiper');
      expect(encode(named)).toContain(',Wiper');
      expect(plain).not.toContain(',Wiper');
      writeMechanismName(partitionOf(named), '');
      expect(encode(named)).toBe(plain);
    });

    it('is found again when the input moves to another joint', () => {
      const drawing = crank({ driven: false });
      writeMechanismName(partitionOf(drawing), 'Arm');
      (drawing.joints[0] as RealJoint).input = false;
      (drawing.joints[1] as RealJoint).input = true;
      expect(mechanismName(partitionOf(drawing))).toBe('Arm');
    });

    it('keeps every hand-authored template’s URL exactly as it was', () => {
      // The generated library templates name their machines on purpose
      // (`LIBRARY_TEMPLATE_NAMES`, read back in template-machine-names.spec.ts).
      // The hand-authored ones are strings people have shared, and naming a
      // machine in the codec must not have changed a byte of them.
      for (const id of BUILT_IN_TEMPLATE_IDS) {
        const decoded = decode(TEMPLATE_LINKAGES[id]);
        expect(decoded.joints.some((joint) => joint.machineName)).toBe(false);
      }
    });

    it('rides a slider’s record after its mass', () => {
      const slider = new PrisJoint('C', S, 0);
      slider.mass = 2;
      slider.machineName = 'Ram';
      const drawing = crank();
      drawing.joints.push(slider);
      const back = decode(encode(drawing)).joints.find((joint) => joint.id === 'C') as PrisJoint;
      expect(back.machineName).toBe('Ram');
      expect(back.mass).toBeCloseTo(2, 3);
    });
  });
});

describe('url-part-names', () => {
  /**
   * A part is named after its id until someone gives it a name (#317).
   *
   * The codec writes a part's name as `name` reads it, which is the id when
   * nobody named it -- so a URL cannot tell "AB" the automatic name from "AB" a
   * name somebody typed. Read back as a typed name, it froze: a link drawn in
   * this session became `ABE` when a tracer point was added to it, and the same
   * link opened from a template, a shared URL, a reload or an undo stayed `AB`.
   */
  describe('A part’s automatic name, after the URL', () => {
    beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => undefined));
    afterEach(() => vi.restoreAllMocks());

    function open(url: string) {
      const harness = createMechanismHarness();
      const decoder = new StringTranscoder();
      decoder.decodeURL(url);
      new MechanismBuilder(harness.service, decoder, harness.settings, harness.active).build(true);
      harness.service.updateMechanism();
      return harness;
    }

    const linkAB = (harness: ReturnType<typeof open>) =>
      harness.service.links.find((link) => link.id === 'AB') as RealLink;

    /** A tracer point on AB, a little off its line, the way the menu adds one. */
    function addTracer(harness: ReturnType<typeof open>): RealLink {
      const link = linkAB(harness);
      const [a, b] = link.joints;
      harness.active.updateSelectedObj(link);
      harness.service.addJointAt(new Coord((a.x + b.x) / 2, (a.y + b.y) / 2 + 10));
      return link;
    }

    it('follows the joints of a link opened from a template', () => {
      const harness = open(TEMPLATE_LINKAGES['4-Bar']);
      const link = addTracer(harness);
      expect(link.id).toBe('ABE');
      expect(link.name).toBe('ABE');
    });

    it('and of one that has been through the URL again, as undo and reload put it', () => {
      let url = TEMPLATE_LINKAGES['4-Bar'];
      for (let pass = 0; pass < 3; pass++) {
        const harness = open(url);
        url = urlGeneratorFor(harness.service, harness.settings).generateUrlQuery();
      }
      const link = addTracer(open(url));
      expect(link.name).toBe('ABE');
    });

    it('and of one drawn here, added to once, written out and opened again', () => {
      const first = open(TEMPLATE_LINKAGES['4-Bar']);
      addTracer(first);
      const harness = open(urlGeneratorFor(first.service, first.settings).generateUrlQuery());
      const link = harness.service.links.find((one) => one.id === 'ABE') as RealLink;
      const [a, b] = link.joints;
      harness.active.updateSelectedObj(link);
      harness.service.addJointAt(new Coord((a.x + b.x) / 2, (a.y + b.y) / 2 - 10));
      expect(link.name).toBe('ABEF');
    });

    it('leaves a name somebody typed exactly as it was', () => {
      const first = open(TEMPLATE_LINKAGES['4-Bar']);
      linkAB(first).name = 'Crank';
      const harness = open(urlGeneratorFor(first.service, first.settings).generateUrlQuery());
      expect(linkAB(harness).name).toBe('Crank');
      const link = addTracer(harness);
      expect(link.id).toBe('ABE');
      expect(link.name).toBe('Crank');
    });

    it('keeps a joint’s typed name through the URL too', () => {
      const first = open(TEMPLATE_LINKAGES['4-Bar']);
      first.service.joints.find((joint) => joint.id === 'A')!.name = 'Pivot';
      const harness = open(urlGeneratorFor(first.service, first.settings).generateUrlQuery());
      expect(harness.service.joints.map((joint) => joint.name)).toEqual(['Pivot', 'B', 'C', 'D']);
    });

    it('still shows the id, and writes it, so no URL already shared changes', () => {
      const harness = open(TEMPLATE_LINKAGES['4-Bar']);
      expect(harness.service.links.map((link) => link.name)).toEqual(['AB', 'BC', 'CD']);
      expect(harness.service.joints.map((joint) => joint.name)).toEqual(['A', 'B', 'C', 'D']);
      const once = urlGeneratorFor(harness.service, harness.settings).generateUrlQuery();
      const again = open(once);
      expect(urlGeneratorFor(again.service, again.settings).generateUrlQuery()).toBe(once);
      expect(once).toMatch(/RAB,AB,/);
    });
  });
});

describe('url-part-color', () => {
  /**
   * A part drawn in a color of its own travels in the trailing section
   * the lock marks and the center-of-mass anchors already share: a tagged
   * reference to an object the URL carries. Its tag is 'K', which none of the
   * others uses, and what follows is the family's id rather than a color -- a
   * joint is drawn resting, pointed at and picked, and the URL names the set
   * rather than one member of it.
   *
   * It is in the URL rather than kept on this machine because undo and redo are
   * a stack of these strings -- a color written anywhere else would be wiped by
   * the first undo -- and because which pin a reader is being pointed at is a
   * fact about the drawing, so a shared link should carry it.
   */

  const S = MODEL_SCALE;

  function source(colors: Record<string, string>) {
    const drawing = crankBar();
    drawing.joints.forEach((joint) => (joint.colorFamily = colors[joint.id] ?? ''));
    return drawing;
  }

  const encode = (colors: Record<string, string>) => encodeDrawing(source(colors));

  /** Re-stamped, so the refusal is the color rule firing rather than the checksum. */
  const refuses = (url: string, from: string, to: string) =>
    expect(() => new StringTranscoder().decodeURL(restamp(url, (b) => b.replace(from, to))));

  const familyOf = (opened: { joints: Joint[] }, id: string) =>
    opened.joints.find((joint) => joint.id === id)!.colorFamily;

  describe('a joint color in the URL', () => {
    it('round-trips the family onto each joint it names', () => {
      const opened = decode(encode({ B: 'd' }));
      expect(familyOf(opened, 'B')).toBe('d');
      expect(familyOf(opened, 'A')).toBe('');

      const both = decode(encode({ A: 'o', B: 'b' }));
      expect(familyOf(both, 'A')).toBe('o');
      expect(familyOf(both, 'B')).toBe('b');
    });

    it('writes nothing for the family every joint already wears', () => {
      // The bytes every URL in circulation already has: the section is written
      // only when there is something to say, and amber is what a joint says
      // nothing about.
      expect(body(encode({}))).not.toContain('.K');
      expect(body(encode({ B: '' }))).toBe(body(encode({})));
      expect(body(encode({ B: 'o' }))).toBe(body(encode({})) + '.KJB~o');
    });

    it('sits alongside lock marks without either reading the other', () => {
      const withBoth = source({ B: 'b' });
      withBoth.a.locked = true;
      const encoded = encodeDrawing(withBoth);

      expect(body(encoded)).toContain('.JA,KJB~b');
      const opened = decode(encoded);
      expect((opened.joints.find((joint) => joint.id === 'A') as RevJoint).locked).toBe(true);
      expect(familyOf(opened, 'B')).toBe('b');
      expect(opened.links[0].id).toBe('AB');
    });

    it('refuses a color on a joint the URL does not carry', () => {
      // Fail closed, as the lock and anchor sections do: a reference that does
      // not resolve would otherwise decode as a color quietly dropped, and the
      // reader would be looking at a different drawing than the one shared.
      refuses(encode({ B: 'o' }), 'KJB~', 'KJZ~').toThrow();
    });

    it('refuses a family this build does not have', () => {
      // Including the default's own empty id, which is never written: an entry
      // naming it is a URL saying nothing twice.
      refuses(encode({ B: 'o' }), '~o', '~zz').toThrow();
      refuses(encode({ B: 'o' }), '~o', '~').toThrow();
    });
  });

  describe('a force color in the URL', () => {
    function loaded(color: string) {
      const parts = source({});
      const force = new Force('F1', parts.bar, new Coord(0, 0), new Coord(S, S));
      force.color = color;
      return { ...parts, forces: [force] };
    }

    const encodeForce = (color: string) => encodeDrawing(loaded(color));

    it('round-trips the color onto the force it names', () => {
      const opened = decode(encodeForce('#26A69A'));
      expect(opened.forces[0].color).toBe('#26A69A');
    });

    it('says nothing about a force drawn in the color they all share', () => {
      // Including one that has been set to it by hand: what is written is the
      // difference from the default, not the fact that somebody opened a picker.
      expect(body(encodeForce(''))).not.toContain('.K');
      expect(body(encodeForce(DEFAULT_FORCE_COLOR))).toBe(body(encodeForce('')));
    });

    it('shares the section with a joint color without either reading the other', () => {
      const both = loaded('#00695C');
      both.joints[1].colorFamily = 'd';
      const encoded = encodeDrawing(both);

      // Written exactly as the palette spells it: the link records have
      // carried these six strings verbatim since long before this section, and a
      // color that changed case between them would stop matching.
      expect(body(encoded)).toContain('.KJB~d,KFF1~00695C');
      const opened = decode(encoded);
      expect(familyOf(opened, 'B')).toBe('d');
      expect(opened.forces[0].color).toBe('#00695C');
    });

    it('refuses a color on a force the URL does not carry', () => {
      refuses(encodeForce('#26A69A'), 'KFF1~', 'KFZZ~').toThrow();
      refuses(encodeForce('#26A69A'), '~26A69A', '~teal').toThrow();
    });

    it('refuses a tag naming neither a joint nor a force', () => {
      refuses(encodeForce('#26A69A'), 'KFF1~', 'KXF1~').toThrow();
    });
  });
});

describe('url-view-traces', () => {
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
      const edited = (to: string) => restamp(url, (b) => b.replace('VvJC', to));
      const decode = (payload: string) => () => new StringTranscoder().decodeURL(payload);
      expect(decode(edited('VvJZ'))).toThrowError(/draws a trace/);
      // A reaction is carried at a joint; a joint's path is its own flag.
      expect(decode(edited('VfLBC'))).toThrowError(/draws a trace/);
      expect(decode(edited('VpJC'))).toThrowError(/draws a trace/);
      expect(decode(edited('VxJC'))).toThrowError(/draws a trace/);
    });
  });
});

describe('url-com-anchor', () => {
  /**
   * What a hand-placed center of mass is held against travels in the same
   * trailing section the lock marks use -- tagged references to objects the URL
   * already carries, which is exactly what these are. The 'C' tag is one no lock
   * uses, so the two share a list without either being able to read the other's
   * entries.
   *
   * As with locks, the section is written only when there is something to say,
   * so a drawing whose centers all ride their own links encodes to the bytes it
   * did before any of this existed.
   */

  const S = MODEL_SCALE;

  function source(anchor: ComAnchor | undefined) {
    const drawing = crankBar();
    if (anchor !== undefined) {
      drawing.bar.placeCustomCoM({ x: 0.5 * S, y: 0.25 * S });
      drawing.bar.comAnchor = anchor;
      drawing.bar.captureComOffset();
    }
    return drawing;
  }

  function encode(anchor: ComAnchor | undefined): string {
    return encodeDrawing(source(anchor));
  }

  describe('a center-of-mass anchor in the URL', () => {
    it('writes nothing when every center rides its own link', () => {
      // A hand-placed center held the way one always was records nothing: that
      // is the spelling every URL in circulation already has.
      expect(body(encode('centroid'))).not.toContain('.C');

      // The two that do record something record exactly one entry, and are
      // otherwise the same bytes -- so nothing about the format moved.
      expect(body(encode('grid'))).toBe(body(encode('centroid')) + '.CGAB');
      expect(body(encode({ joint: 'B' }))).toBe(body(encode('centroid')) + '.CJAB~B');
    });

    it('sits alongside lock marks without either reading the other', () => {
      const withBoth = source('grid');
      withBoth.a.locked = true;
      const encoded = encodeDrawing(withBoth);

      expect(body(encoded)).toContain('.JA,CGAB');
      const opened = decode(encoded);
      expect((opened.joints.find((joint) => joint.id === 'A') as RevJoint).locked).toBe(true);
      expect((opened.links[0] as RealLink).comAnchor).toBe('grid');
    });

    it('refuses an anchor on a pin the link does not hold', () => {
      // Fail closed, as the lock section does: a reference that does not resolve
      // would otherwise decode as a center quietly held against nothing.
      const decoder = new StringTranscoder();
      const edited = (anchor: ComAnchor, from: string, to: string) =>
        restamp(encode(anchor), (url) => url.replace(from, to));
      expect(() => decoder.decodeURL(edited({ joint: 'B' }, 'CJAB~B', 'CJAB~Z'))).toThrow();
      expect(() => decoder.decodeURL(edited('grid', 'CGAB', 'CGZZ'))).toThrow();
    });

    it('round-trips the anchor and holds the point through the first rebuild', () => {
      // The URL carries the coordinate and the anchor but not the offset between
      // them, and a non-centroid anchor with no offset reads exactly like one
      // whose pin has left the link -- so a decode that did not capture it put
      // the anchor quietly back to 'centroid' on the first update, losing the
      // one thing this section exists to carry.
      (['grid', { joint: 'B' }] as ComAnchor[]).forEach((anchor) => {
        const bar = decode(encode(anchor)).links[0] as RealLink;
        const placed = bar.customCoMFromOffset();

        expect(bar.comAnchor).toEqual(anchor);
        expect(placed?.x).toBeCloseTo(bar.CoM.x, 9);
        expect(placed?.y).toBeCloseTo(bar.CoM.y, 9);
      });
    });

    it('opens a hand-placed center from before anchors existed riding its link', () => {
      // Before anchors, a hand-placed center was the coordinate alone: the same
      // URL without its 'C' entry.
      const legacy = restamp(encode('grid'), (url) => url.replace('.CGAB', ''));
      const bar = decode(legacy).links[0] as RealLink;

      expect(bar.comAnchor).toBe('centroid');
      expect(bar.CoM.x).toBeCloseTo(0.5 * S, 6);
      expect(bar.CoM.y).toBeCloseTo(0.25 * S, 6);
    });
  });
});

describe('url-circular-link', () => {
  /**
   * Whether a link is drawn as a disc rides in the link record's leading
   * character, alongside root-ness and the two auto/custom mass flags. There is
   * nowhere behind it to append to -- the record's tail is a variable-length list
   * of joint ids -- so the flag had to go into the one slot that is fixed width.
   *
   * The compatibility claim, and the reason it is worth stating in bytes: the
   * eight legacy characters keep their exact meanings, and the eight new ones are
   * reached only by a link someone actually asked to draw round. A drawing with
   * no circular link in it therefore encodes to the same bytes it always did.
   */

  function encode(round: boolean): string {
    const drawing = crankBar();
    drawing.bar.isCircle = round;
    return encodeDrawing(drawing);
  }

  describe('a circular link in the URL', () => {
    it('round-trips the choice', () => {
      const opened = decode(encode(true));
      const crank = opened.links.find((link) => link.id === 'AB') as RealLink;

      expect(crank.isCircle).toBe(true);
    });

    it('leaves a drawing of ordinary bars byte-for-byte as it was', () => {
      // One character differs between the two spellings, and it is the link
      // record's first -- so nothing about the format moved.
      const barUrl = encode(false);
      const discUrl = encode(true);
      // Compared as bodies, not as whole URLs: the digest at the end is a
      // function of everything before it, so one changed character in the
      // mechanism changes six more in the digest and this would be counting
      // those instead of the one it is about.
      const asBar = urlBody(barUrl);
      const asDisc = urlBody(discUrl);

      expect(asBar.length).toBe(asDisc.length);
      const at = [...asBar].findIndex((char, i) => char !== asDisc[i]);
      expect([...asBar].filter((char, i) => char !== asDisc[i]).length).toBe(1);
      // 'A' is root with both mass properties following the shape; '1' is that
      // same link, drawn round. The pairing is the table's, not this test's.
      expect(asBar[at]).toBe('A');
      expect(asDisc[at]).toBe('1');
      expect(decode(barUrl).links.every((link) => !(link as RealLink).isCircle)).toBe(true);
    });

    it('refuses a link flag character it does not know', () => {
      // Fail closed, as the format already did: a record from some future
      // spelling must reject the URL rather than decode as a link nobody drew.
      const decoder = new StringTranscoder();
      const unknown = restamp(encode(true), (body) => body.replace('1R', '$R'));
      expect(() => decoder.decodeURL(unknown)).toThrow();
    });
  });
});
