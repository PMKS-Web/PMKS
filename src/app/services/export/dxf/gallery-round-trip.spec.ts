import DxfParser, { IEntity } from 'dxf-parser';
import { Force } from '../../../model/force';
import { Joint } from '../../../model/joint';
import { Link, RealLink } from '../../../model/link';
import { MODEL_SCALE } from '../../../model/render-scale';
import { TEMPLATE_LINKAGES } from '../../../component/MODALS/templates/template-linkages';
import { buildDrawing } from '../../../../test-utils/verification/fixture';
import { FIXTURE_GALLERY } from '../../../../test-utils/verification/fixture-gallery';
import { decodeDrawing } from '../../../../test-utils/verification/template-drawing';
import { DxfEntity, DxfLine, DxfPoint } from './dxf-model';
import { DxfExportChoices, DXF_PRESETS, NEUTRAL_DXF_OPTIONS } from './dxf-options';
import { buildSemanticDxf, centimetersIn, DXF_LAYER, originShift } from './semantic-dxf';
import { writeDxf } from './dxf-writer';

/**
 * Every published mechanism, exported and read back by a parser that knows
 * nothing about how it was written, plus the stray-centerline invariant (#292).
 *
 * Uses `buildDrawing` / `decodeDrawing` (no kinematic solve) because DXF export
 * only reads the static pose at timestep 0.
 */
const PRESETS: { name: string; choices: Partial<DxfExportChoices> }[] = [
  { name: 'build parts', choices: DXF_PRESETS.build },
  { name: 'reference sketch', choices: DXF_PRESETS.reference },
];

function coordinatesOf(entity: IEntity): number[] {
  const parts = entity as unknown as {
    vertices?: { x: number; y: number }[];
    center?: { x: number; y: number };
    startPoint?: { x: number; y: number };
    radius?: number;
  };
  return [
    ...(parts.vertices ?? []).flatMap((vertex) => [vertex.x, vertex.y]),
    ...(parts.center ? [parts.center.x, parts.center.y] : []),
    ...(parts.startPoint ? [parts.startPoint.x, parts.startPoint.y] : []),
    ...(parts.radius === undefined ? [] : [parts.radius]),
  ];
}

function linesAlongABody(
  entities: DxfEntity[],
  joints: Joint[],
  links: Link[],
  choices: { origin: string; originJointId?: string }
): number {
  const unitScale = centimetersIn('cm') / MODEL_SCALE;
  const shift = originShift({ joints }, choices, unitScale);
  const at = (joint: Joint): DxfPoint => ({
    x: joint.x * unitScale - shift.x,
    y: joint.y * unitScale - shift.y,
  });
  const bodies: RealLink[] = [];
  const visit = (link: Link) => {
    if (!(link instanceof RealLink)) return;
    bodies.push(link);
    link.subset.forEach(visit);
  };
  links.forEach(visit);
  const near = (a: DxfPoint, b: DxfPoint) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
  const along = (line: DxfLine, body: RealLink) =>
    body.joints.some((from, i) =>
      body.joints.some((to, j) => i !== j && near(line.start, at(from)) && near(line.end, at(to)))
    );
  return entities.filter(
    (entity): entity is DxfLine =>
      entity.type === 'LINE' && bodies.some((body) => along(entity, body))
  ).length;
}

function strayCenterlines(entities: DxfEntity[], joints: Joint[], links: Link[]): number {
  const options = { ...NEUTRAL_DXF_OPTIONS, ...DXF_PRESETS.build };
  const shared = entities.filter(
    (entity) => entity.type === 'LINE' && entity.layer === DXF_LAYER.links
  ).length;
  return shared + linesAlongABody(entities, joints, links, options);
}

function expectValidR12(text: string): void {
  expect(text).toContain('$ACADVER\r\n1\r\nAC1009');
  const parsed = new DxfParser().parseSync(text);
  expect(parsed).not.toBeNull();
  expect(parsed!.entities.length).toBeGreaterThan(0);

  const declared = new Set(Object.keys(parsed!.tables.layer.layers));
  for (const entity of parsed!.entities) {
    expect(declared.has(entity.layer), `undeclared layer ${entity.layer}`).toBe(true);
    for (const value of coordinatesOf(entity)) {
      expect(Number.isFinite(value), 'non-finite coordinate').toBe(true);
    }
    if (entity.type !== 'POLYLINE') continue;
    const loop = entity as unknown as {
      shape: boolean;
      vertices: { x: number; y: number; bulge?: number }[];
    };
    if (!loop.shape) continue;
    expect(loop.vertices.length).toBeGreaterThanOrEqual(2);
    if (loop.vertices.length === 2) {
      expect(loop.vertices.every((vertex) => (vertex.bulge ?? 0) !== 0)).toBe(true);
    }
  }
}

function exportDoc(
  joints: Joint[],
  links: Link[],
  forces: Force[],
  choices: Partial<DxfExportChoices>
) {
  return buildSemanticDxf({
    joints,
    links,
    forces,
    lengthUnit: 'cm',
    defaultInputClockwise: false,
    options: { ...NEUTRAL_DXF_OPTIONS, ...choices },
  });
}

describe('every published mechanism, exported and parsed back', () => {
  it('survives R12 round-trip for both presets, emits link bodies, and leaves no stray centerlines', () => {
    const emptyBodies: string[] = [];
    for (const entry of FIXTURE_GALLERY) {
      const built = buildDrawing(entry.fixture);
      for (const preset of PRESETS) {
        const doc = exportDoc(built.joints, built.links, built.forces, preset.choices);
        expectValidR12(writeDxf(doc));
        if (preset.name === 'build parts') {
          const bodies = doc.entities.filter(
            (entity) => entity.type === 'POLYLINE' && /^PMKS_LINK_/.test(entity.layer)
          );
          if (bodies.length === 0) emptyBodies.push(entry.name);
          expect(strayCenterlines(doc.entities, built.joints, built.links), entry.name).toBe(0);
        }
      }
    }
    expect(emptyBodies).toEqual([]);
  });

  it('leaves no centerline beside an outline in any library card', () => {
    for (const [name, payload] of Object.entries(TEMPLATE_LINKAGES)) {
      const { joints, links, forces } = decodeDrawing(payload);
      // The canvas builds compound outlines on render; build them here so a
      // compound does not read as collapsed and keep its centerline.
      links.forEach((link) => {
        if (link instanceof RealLink && link.subset.length > 0) link.getCompoundPathString();
      });
      const doc = exportDoc(joints, links, forces, DXF_PRESETS.build);
      expect(strayCenterlines(doc.entities, joints, links), name).toBe(0);
    }
  });
});
