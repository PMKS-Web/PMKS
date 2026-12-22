import '../model/joint';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { Coord } from '../model/coord';
import { RevJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { MechanismService } from './mechanism.service';
import { PlacementTargetService } from './placement-target.service';
import { SettingsService } from './settings.service';
import { SvgGridService } from './svg-grid.service';

/** Option on a joint drag: a plain two-joint bar's bearing steps in 15° (#410 review). */
describe('PlacementTargetService under Option', () => {
  let targets: PlacementTargetService;
  let links: RealLink[];
  let joints: RevJoint[];
  let cylinderBars: Set<RealLink>;
  const a = () => joints[0];
  const b = () => joints[1];

  const degreesFrom = (from: { x: number; y: number }, to: { x: number; y: number }) =>
    (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const offStep = (degrees: number) => Math.abs(degrees / 15 - Math.round(degrees / 15)) * 15;

  beforeEach(() => {
    joints = [new RevJoint('A', 0, 0), new RevJoint('B', 10, 0), new RevJoint('C', 10, 10)];
    links = [];
    cylinderBars = new Set();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MechanismService,
          useValue: {
            getLinks: () => links,
            getJoints: () => joints,
            visibleJoints: () => joints,
            isPartInert: () => false,
            attachRefusal: () => undefined,
            rootLinkOwning: (link: RealLink) => link,
            cylinderAt: (link: RealLink) => (cylinderBars.has(link) ? {} : undefined),
          },
        },
        { provide: SettingsService, useValue: { isSnapToAlignment: new BehaviorSubject(true) } },
        {
          provide: SvgGridService,
          useValue: { scaleWithZoom: (px: number) => px / 100, snapToGrid: (at: Coord) => at },
        },
      ],
    });
    targets = TestBed.inject(PlacementTargetService);
  });

  const wanted = new Coord(7.3, 4.1);

  it('steps a joint of a plain bar to 15° from its other end', () => {
    links = [new RealLink('AB', [a(), b()])];
    const landed = targets.snapJoint(b(), wanted, true).point;
    expect(offStep(degreesFrom(a(), landed))).toBeLessThan(1e-9);
  });

  it('leaves the joint free when its only link is a plate, a welded compound, or a cylinder member', () => {
    const plate = new RealLink('ABC', [a(), b(), joints[2]]);
    links = [plate];
    expect(targets.snapJoint(b(), wanted, true).point).toEqual(wanted);

    const bar = new RealLink('AB', [a(), b()]);
    bar.subset = [new RealLink('AB', [a(), b()])];
    links = [bar];
    expect(targets.snapJoint(b(), wanted, true).point).toEqual(wanted);

    const member = new RealLink('AB', [a(), b()]);
    cylinderBars.add(member);
    links = [member];
    expect(targets.snapJoint(b(), wanted, true).point).toEqual(wanted);
  });

  it('steps a cylinder end joint the same way when a plain bar meets it there', () => {
    links = [new RealLink('AB', [a(), b()])];
    const sealed = { mountA: b(), mountB: joints[2] } as never;
    const landed = targets.snapMount(sealed, b(), wanted, true).point;
    expect(offStep(degreesFrom(a(), landed))).toBeLessThan(1e-9);
  });

  it('draws no creation guides while a start click would pick a part', () => {
    links = [new RealLink('AB', [a(), b()])];
    links[0].showHighlight = true;
    const picked = targets.resolveCreation({
      cursor: new Coord(0.02, 5),
      placingEnd: false,
      snapSuspended: false,
    });
    expect(picked.guides).toEqual([]);
  });

  it('snaps a cylinder end preview onto another pin of the same bar when within reach', () => {
    joints = [new RevJoint('A', 0, 0), new RevJoint('B', 200, 0)];
    const bar = new RealLink('AB', [a(), b()]);
    a().links = [bar];
    b().links = [bar];
    links = [bar];
    const nearA = new Coord(10, 10);
    const cylinderEnd = targets.resolveCreation({
      cursor: nearA,
      start: new Coord(b().x, b().y),
      source: b(),
      placingEnd: true,
      snapSuspended: false,
      cylinder: true,
    });
    expect(cylinderEnd.point).toEqual(new Coord(a().x, a().y));

    const linkEnd = targets.resolveCreation({
      cursor: nearA,
      start: new Coord(b().x, b().y),
      source: b(),
      placingEnd: true,
      snapSuspended: false,
      cylinder: false,
    });
    expect(linkEnd.point).toEqual(nearA);
  });
});
