import '../model/joint';
import { TestBed } from '@angular/core/testing';
import { computeForceLabelAt } from '../component/new-grid/canvas-affordances';
import { Coord } from '../model/coord';
import { Force } from '../model/force';
import { RevJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { AngleUnit, forceStates } from '../model/utils';
import { ActiveObjService } from './active-obj.service';
import { DragStateService } from './drag-state.service';
import { EditPermissionService } from './edit-permission.service';
import { ForceAimService, computeForceAnglePill } from './force-aim.service';
import { PlacementTargetService } from './placement-target.service';
import { SvgGridService } from './svg-grid.service';

/** Aiming a force: Option and the guides reach a dragged arrowhead too (#410 review). */
describe('ForceAimService', () => {
  let aim: ForceAimService;
  let drag: { force: forceStates; hasModified: boolean };
  let mayDrag: boolean;
  let force: Force;

  const degrees = (f: Force) => (f.angleRad * 180) / Math.PI;

  beforeEach(() => {
    const link = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 10, 0)]);
    force = new Force('F1', link, new Coord(5, 0), new Coord(7, 0));
    drag = { force: forceStates.waiting, hasModified: false };
    mayDrag = true;
    TestBed.configureTestingModule({
      providers: [
        { provide: DragStateService, useValue: drag },
        { provide: ActiveObjService, useValue: { selectedForce: force } },
        { provide: EditPermissionService, useValue: { may: () => mayDrag } },
        { provide: SvgGridService, useValue: { scaleWithZoom: (px: number) => px } },
        {
          provide: PlacementTargetService,
          useValue: {
            // Option's step alone, so the service is tested and not the rule.
            snapForceHead: (anchor: Coord, wanted: Coord, option: boolean) => ({
              point: option ? new Coord(anchor.x + 1, anchor.y + 1) : wanted,
              guides: [],
            }),
          },
        },
      ],
    });
    aim = TestBed.inject(ForceAimService);
  });

  it('aims the ghost while one is drawn', () => {
    drag.force = forceStates.creating;
    expect(aim.aimHeld(force, new Coord(5, 3), false)).toEqual([]);
    expect(degrees(force)).toBeCloseTo(90);
  });

  it('does not move a dragged arrowhead for a key pressed before the drag has moved it', () => {
    drag.force = forceStates.draggingEnd;
    expect(aim.aimHeld(undefined, new Coord(5, 3), true)).toBeUndefined();
    expect(degrees(force)).toBeCloseTo(0);
  });

  it('re-aims a dragged arrowhead once the drag is under way, Option stepping it', () => {
    drag.force = forceStates.draggingEnd;
    drag.hasModified = true;
    expect(aim.aimHeld(undefined, new Coord(5, 3), true)).toEqual([]);
    expect(degrees(force)).toBeCloseTo(45);
  });

  it('leaves it alone when the pose forbids the drag', () => {
    drag.force = forceStates.draggingEnd;
    drag.hasModified = true;
    mayDrag = false;
    expect(aim.aimHeld(undefined, new Coord(5, 3), true)).toBeUndefined();
    expect(degrees(force)).toBeCloseTo(0);
  });

  it('leaves a locked force alone during aim, aimSelected, and Option re-aim', () => {
    drag.force = forceStates.draggingEnd;
    drag.hasModified = true;
    force.locked = true;
    expect(aim.aim(force, new Coord(5, 3), false)).toEqual([]);
    expect(aim.aimSelected(new Coord(5, 3), false)).toEqual([]);
    expect(aim.aimHeld(undefined, new Coord(5, 3), true)).toBeUndefined();
    expect(degrees(force)).toBeCloseTo(0);
  });

  it('shows the reference-frame angle in the pill for Local forces and global angle for Grid forces', () => {
    const rad30 = Math.PI / 6;
    const rad60 = Math.PI / 3;
    const slanted = new RealLink('CD', [
      new RevJoint('C', 0, 0),
      new RevJoint('D', 10 * Math.cos(rad30), 10 * Math.sin(rad30)),
    ]);
    const localForce = new Force(
      'F2',
      slanted,
      new Coord(0, 0),
      new Coord(2 * Math.cos(rad60), 2 * Math.sin(rad60)),
      true
    );
    drag.force = forceStates.creating;
    expect(aim.pill(localForce)?.label).toBe('30 deg');

    const gridForce = new Force(
      'F3',
      slanted,
      new Coord(0, 0),
      new Coord(2 * Math.cos(rad60), 2 * Math.sin(rad60)),
      false
    );
    expect(aim.pill(gridForce)?.label).toBe('60 deg');
  });

  it('shows no angle pill when no force is being aimed', () => {
    expect(aim.pill(force)).toBeUndefined();
  });
});

describe('computeForceAnglePill', () => {
  const opts = {
    angleUnit: AngleUnit.DEGREE,
    gap: 0.1,
    halfHeight: 0.1,
    widthOf: () => 1,
    nup: { formatValueAndUnit: (v: number) => `${Math.round(v)} deg` },
  };

  it("reads the force's own angle, not its handle's bearing", () => {
    const flipped = computeForceAnglePill(new Coord(0, 0), new Coord(2, 0), Math.PI, opts);
    expect(flipped!.label).toBe('180 deg');
  });

  it('sits below a level arrow, across from the force name', () => {
    const pill = computeForceAnglePill(new Coord(0, 0), new Coord(2, 0), 0, opts)!;
    expect(pill.at.x).toBeCloseTo(1);
    expect(pill.at.y).toBeCloseTo(-0.2);
  });

  it('steps clear of a plumb arrow by half its own width on the left side', () => {
    const pill = computeForceAnglePill(new Coord(0, 0), new Coord(0, -2), -Math.PI / 2, opts)!;
    expect(pill.at.x).toBeCloseTo(-0.6);
    expect(pill.at.y).toBeCloseTo(-1);
  });

  it('stays on the opposite side of the arrow from the force name at every bearing', () => {
    const anchor = new Coord(0, 0);
    for (const deg of [0, 30, 45, 89, 90, 91, 135, 180, -135, -91, -90, -89, -45]) {
      const rad = (deg * Math.PI) / 180;
      const handle = new Coord(2 * Math.cos(rad), 2 * Math.sin(rad));
      const mid = { x: handle.x / 2, y: handle.y / 2 };
      const name = computeForceLabelAt(anchor, handle, 1);
      const pill = computeForceAnglePill(anchor, handle, rad, opts)!;
      const dot = (name.x - mid.x) * (pill.at.x - mid.x) + (name.y - mid.y) * (pill.at.y - mid.y);
      expect(dot).toBeLessThan(0);
    }
  });

  it('says nothing for an arrow with no length', () => {
    expect(computeForceAnglePill(new Coord(1, 1), new Coord(1, 1), 0, opts)).toBeUndefined();
  });
});
