import { Joint, PrisJoint, RealJoint } from '../../model/joint';
import { Link } from '../../model/link';
import { partitionMechanisms } from '../../model/mechanism/mechanism-partition';
import { mechanismName, writeMechanismName } from '../../model/mechanism/mechanism-name';
import { MODEL_SCALE } from '../../model/render-scale';
import {
  crankBar as crank,
  decodeDrawing as decode,
  encodeDrawing as encode,
} from '../../../test-utils/url-round-trip';
import {
  BUILT_IN_TEMPLATE_IDS,
  TEMPLATE_LINKAGES,
} from '../../component/MODALS/templates/template-linkages';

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
