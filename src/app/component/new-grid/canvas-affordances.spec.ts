import { barHalfWidth } from '../../model/joint-marks';
import { pillWidthPx } from './canvas-pill/pill-width';
import '../../model/joint';
import { Coord } from '../../model/coord';
import { RealJoint, RevJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { AngleUnit, LengthUnit, gridStates } from '../../model/utils';
import {
  ArmedCanvasClickHost,
  computeCreationDimensionPill,
  computeForceAnglePill,
  computeLinkEditEndpoints,
  computeSlotDropPill,
  handleArmedCanvasClick,
  resolveArmedCanvasTool,
} from './canvas-affordances';

describe('canvas affordances', () => {
  describe('resolveArmedCanvasTool', () => {
    it('identifies armed panel tools from grid state and active panel tool', () => {
      expect(resolveArmedCanvasTool(gridStates.placeInSlot, false)).toBe('placeInSlot');
      expect(resolveArmedCanvasTool(gridStates.pickLinkStart, false)).toBe('addLink');
      expect(resolveArmedCanvasTool(gridStates.pickCylinderStart, false)).toBe('addCylinder');
      expect(resolveArmedCanvasTool(gridStates.waiting, true, 'attachLink')).toBe('attachLink');
      expect(resolveArmedCanvasTool(gridStates.createCylinder, false, 'attachCylinder')).toBe(
        'attachCylinder'
      );
      expect(resolveArmedCanvasTool(gridStates.waiting, false, 'addLink')).toBeUndefined();
    });
  });

  describe('computeForceAnglePill', () => {
    const opts = {
      angleUnit: AngleUnit.DEGREE,
      zoomOffset: 0.2,
      widthOf: () => 1,
      nup: { formatValueAndUnit: (v: number) => `${Math.round(v)} deg` },
    };

    it("reads the force's own angle, not its handle's bearing", () => {
      const flipped = computeForceAnglePill(new Coord(0, 0), new Coord(2, 0), Math.PI, opts);
      expect(flipped!.label).toBe('180 deg');
    });

    it('sits above a level arrow', () => {
      const pill = computeForceAnglePill(new Coord(0, 0), new Coord(2, 0), 0, opts)!;
      expect(pill.at.x).toBeCloseTo(1);
      expect(pill.at.y).toBeCloseTo(0.2);
    });

    it('steps clear of a plumb arrow by half its own width as well', () => {
      const pill = computeForceAnglePill(new Coord(0, 0), new Coord(0, -2), -Math.PI / 2, opts)!;
      expect(Math.abs(pill.at.x)).toBeCloseTo(0.7);
      expect(pill.at.y).toBeCloseTo(-1);
    });

    it('says nothing for an arrow with no length', () => {
      expect(computeForceAnglePill(new Coord(1, 1), new Coord(1, 1), 0, opts)).toBeUndefined();
    });
  });

  describe('computeCreationDimensionPill', () => {
    const nup = {
      formatModelLength: (v: number) => `${v.toFixed(1)} cm`,
      formatValueAndUnit: (v: number, unit: AngleUnit) =>
        `${Math.round(v)} ${unit === AngleUnit.DEGREE ? 'deg' : 'rad'}`,
    };

    it('formats live length and angle above the preview bar', () => {
      const pill = computeCreationDimensionPill(new Coord(0, 0), new Coord(3, 4), {
        angleUnit: AngleUnit.DEGREE,
        lengthUnit: LengthUnit.CM,
        drawingScale: 1,
        zoomOffset: 0.2,
        nup,
      });
      expect(pill).toBeDefined();
      expect(pill!.label).toBe('5.0 cm · 53 deg');
      expect(pill!.at.y).toBeGreaterThan(2);
    });

    it('returns undefined when the span is zero or start is missing', () => {
      expect(
        computeCreationDimensionPill(undefined, new Coord(1, 0), {
          angleUnit: AngleUnit.DEGREE,
          lengthUnit: LengthUnit.CM,
          drawingScale: 1,
          zoomOffset: 0.2,
          nup,
        })
      ).toBeUndefined();
      expect(
        computeCreationDimensionPill(new Coord(2, 2), new Coord(2, 2), {
          angleUnit: AngleUnit.DEGREE,
          lengthUnit: LengthUnit.CM,
          drawingScale: 1,
          zoomOffset: 0.2,
          nup,
        })
      ).toBeUndefined();
    });
  });

  describe('computeSlotDropPill', () => {
    // One model unit per screen pixel and no bar, so the room is the pill's own.
    const size = { zoom: { scaleWithZoom: (px: number) => px }, drawingScale: 0 };
    const label = 'Click to place in slot on Link AB';
    const halfWidth = pillWidthPx(label) / 2;

    it('switches copy between armed Place in Slot click and drag release', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0);
      const carrier = new RealLink('AB', [a, b]);
      const slot = { carrier, a, b, x: 2, y: 0 };

      expect(computeSlotDropPill(slot, true, false, () => 'Link AB', size)?.label).toBe(
        'Click to place in slot on Link AB'
      );
      expect(computeSlotDropPill(slot, false, true, () => 'Link AB', size)?.label).toBe(
        'Release to place in slot on Link AB'
      );
      expect(computeSlotDropPill(slot, false, false, () => 'Link AB', size)).toBeUndefined();
    });

    it('stands above a level bar and beside an upright one, never on it', () => {
      const a = new RevJoint('A', 0, 0);
      const level = new RevJoint('B', 4, 0);
      const upright = new RevJoint('C', 0, 4);
      const flat = computeSlotDropPill(
        { carrier: new RealLink('AB', [a, level]), a, b: level, x: 2, y: 0 },
        true,
        false,
        () => 'Link AB',
        size
      )!;
      expect(flat.at.x).toBeCloseTo(2);
      expect(flat.at.y).toBeCloseTo(barHalfWidth(0) + 8 + 12);

      const steep = computeSlotDropPill(
        { carrier: new RealLink('AC', [a, upright]), a, b: upright, x: 0, y: 2 },
        true,
        false,
        () => 'Link AB',
        size
      )!;
      expect(steep.at.x).toBeCloseTo(barHalfWidth(0) + 8 + halfWidth);
      expect(steep.at.y).toBeCloseTo(2);
    });

    it('takes the other side of the bar when the preferred side is under a panel', () => {
      const a = new RevJoint('A', 0, 0);
      const upright = new RevJoint('C', 0, 4);
      // A panel over everything right of x = 10: the clamp pulls a pill back to it.
      const clamp = (pill: { label: string; at: { x: number; y: number } }) => ({
        ...pill,
        at: { x: Math.min(pill.at.x, 10 - halfWidth), y: pill.at.y },
      });
      const pill = computeSlotDropPill(
        { carrier: new RealLink('AC', [a, upright]), a, b: upright, x: 0, y: 2 },
        true,
        false,
        () => 'Link AB',
        { ...size, clamp }
      )!;
      expect(pill.at.x).toBeCloseTo(-(barHalfWidth(0) + 8 + halfWidth));
    });
  });

  describe('computeLinkEditEndpoints', () => {
    it('identifies the grounded or first joint as Fixed and the other as Moves', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0, false, true);
      const link = new RealLink('AB', [a, b]);

      const ends = computeLinkEditEndpoints({
        activeType: 'Link',
        showLinkAngleOverlay: -1,
        showLinkLengthOverlay: -2,
        overlayValueLocked: () => false,
        selectedLink: link,
        isCylinder: false,
        frozenIds: new Set(),
        drawingScale: 1,
        pillOffset: 0.5,
      });

      expect(ends?.anchor).toBe(b);
      expect(ends?.moving).toBe(a);
    });

    it('returns undefined when the edited dimension is locked or both ends are frozen', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0);
      const link = new RealLink('AB', [a, b]);

      expect(
        computeLinkEditEndpoints({
          activeType: 'Link',
          showLinkAngleOverlay: -2,
          showLinkLengthOverlay: -1,
          overlayValueLocked: () => true,
          selectedLink: link,
          isCylinder: false,
          frozenIds: new Set(),
          drawingScale: 1,
          pillOffset: 0.5,
        })
      ).toBeUndefined();

      expect(
        computeLinkEditEndpoints({
          activeType: 'Link',
          showLinkAngleOverlay: -2,
          showLinkLengthOverlay: -1,
          overlayValueLocked: () => false,
          selectedLink: link,
          isCylinder: false,
          frozenIds: new Set(['A', 'B']),
          drawingScale: 1,
          pillOffset: 0.5,
        })
      ).toBeUndefined();
    });
  });

  it('draws the ends a Distance to Joints row hands it', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4, 0);
    const ends = computeLinkEditEndpoints({
      activeType: 'Joint',
      showLinkAngleOverlay: -2,
      showLinkLengthOverlay: 0,
      overlayValueLocked: () => false,
      selectedLink: undefined,
      isCylinder: false,
      frozenIds: new Set(),
      drawingScale: 1,
      pillOffset: 0.5,
      distanceEnds: { anchor: a, moving: b },
    });
    expect(ends).toEqual({ anchor: a, moving: b, radius: 0.24, pillOffset: 0.5 });
  });

  describe('handleArmedCanvasClick', () => {
    function makeHost(overrides: Partial<ArmedCanvasClickHost> = {}): ArmedCanvasClickHost {
      return {
        gridState: gridStates.waiting,
        lastLeftClick: undefined,
        placeInSlotSource: undefined,
        slotCandidate: undefined,
        slotDropRadius: () => 1,
        isCylinderMemberLink: () => false,
        snapToGrid: (pos) => pos,
        attachRefusal: () => undefined,
        refuse: vi.fn(),
        selectObj: vi.fn(),
        startLinkFromJoint: vi.fn(),
        startLinkFromLink: vi.fn(),
        startLinkFromGrid: vi.fn(),
        startCylinderAt: vi.fn(),
        keepCreatingThroughRelease: vi.fn(),
        commitSlotPlacement: vi.fn(),
        mechanismSrv: { links: [], sealedStructures: () => [] },
        ...overrides,
      };
    }

    it('starts a link from the clicked grid point when pickLinkStart is armed', () => {
      const host = makeHost({ gridState: gridStates.pickLinkStart });
      const handled = handleArmedCanvasClick(host, new Coord(2, 3), false);

      expect(handled).toBe(true);
      expect(host.startLinkFromGrid).toHaveBeenCalledWith(new Coord(2, 3));
      expect(host.keepCreatingThroughRelease).toHaveBeenCalledTimes(1);
    });

    it('attaches from an existing joint when pickCylinderStart clicks a joint', () => {
      const joint = new RevJoint('A', 1, 2);
      const host = makeHost({ gridState: gridStates.pickCylinderStart, lastLeftClick: joint });
      const handled = handleArmedCanvasClick(host, new Coord(1, 2), false);

      expect(handled).toBe(true);
      expect(host.selectObj).toHaveBeenCalledWith(joint);
      expect(host.startCylinderAt).toHaveBeenCalledWith(new Coord(1, 2), joint, undefined);
    });

    it('refuses and keeps armed when placeInSlot clicks empty canvas', () => {
      const source = new RevJoint('A', 0, 0);
      const host = makeHost({ gridState: gridStates.placeInSlot, placeInSlotSource: source });
      const handled = handleArmedCanvasClick(host, new Coord(5, 5), false);

      expect(handled).toBe(true);
      expect(host.refuse).toHaveBeenCalledWith(
        'slot.pick-link',
        'Click another link to place this joint in a slot, or press Esc to cancel.'
      );
      expect(host.commitSlotPlacement).not.toHaveBeenCalled();
    });

    it('commits slot placement when placeInSlot clicks a valid carrier link', () => {
      const source: RealJoint = new RevJoint('A', 0, 0);
      const c = new RevJoint('C', 0, 2);
      const d = new RevJoint('D', 4, 2);
      const carrier = new RealLink('CD', [c, d]);
      const host = makeHost({
        gridState: gridStates.placeInSlot,
        placeInSlotSource: source,
        mechanismSrv: { links: [carrier], sealedStructures: () => [] },
      });

      const handled = handleArmedCanvasClick(host, new Coord(2, 2), false);

      expect(handled).toBe(true);
      expect(host.commitSlotPlacement).toHaveBeenCalledWith(
        source,
        expect.objectContaining({ carrier, a: c, b: d })
      );
    });
  });
});
