import '../model/joint';
import { TestBed } from '@angular/core/testing';
import { Coord } from '../model/coord';
import { Force } from '../model/force';
import { RevJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { forceStates } from '../model/utils';
import { ActiveObjService } from './active-obj.service';
import { DragStateService } from './drag-state.service';
import { EditPermissionService } from './edit-permission.service';
import { ForceAimService } from './force-aim.service';
import { PlacementTargetService } from './placement-target.service';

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

  it('shows no angle pill when no force is being aimed', () => {
    expect(aim.pill(force)).toBeUndefined();
  });
});
