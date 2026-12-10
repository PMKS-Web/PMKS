import { Coord } from '../coord';
import { Cylinder } from '../cylinder';
import { PrisJoint, RealJoint, RevJoint } from '../joint';
import { Link, RealLink } from '../link';
import { progressOfBuild } from './build-progress';
import { BUILDS } from './builds';

function bar(...joints: RealJoint[]): RealLink {
  return new RealLink(joints.map((joint) => joint.id).join(''), joints, 1, 1, new Coord(0, 0));
}

const identityRoot = (link: Link) => link;

describe('guided build progress', () => {
  it('uses the driven end after the first link of a sliding build is rebuilt', () => {
    const hinge = new RevJoint('B', 0, 1);
    const slider = new PrisJoint('C', 4, 0, false, true);
    const input = new RevJoint('D', 0, 0, true, true);
    const progress = progressOfBuild(
      BUILDS.slider,
      [bar(hinge, slider), bar(hinge, input)],
      [],
      identityRoot
    );
    expect(progress.step).toBe(BUILDS.slider.stepCount + 1);
    expect(progress.joints['A']).toBe(input);
    expect(progress.joints['C']).toBe(slider);
    expect(progress.correction).toBeUndefined();
  });

  it('recognizes a cylinder attached between the ends, including a preexisting middle joint', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 0, 2);
    const middle = new RevJoint('C', 0.06, 1);
    const mount = new RevJoint('D', -2, 1);
    const inner = new RevJoint('D1', -1, 1);
    const seal = new PrisJoint('E', -1, 1);
    const barrel = bar(mount, inner);
    const rod = bar(seal, middle);
    const cylinder: Cylinder = {
      mountA: mount,
      mountB: middle,
      inner,
      seal,
      barrel,
      rod,
      barrelRoot: barrel,
      rodRoot: rod,
      start: 0,
    };
    const progress = progressOfBuild(
      BUILDS.crosshead,
      [bar(middle, b, a)],
      [cylinder],
      identityRoot
    );
    expect(progress.step).toBe(3);
    expect(progress.joints['C']).toBe(middle);
  });

  it('waits for the slot type and both grounds without requiring an angle', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 0, 1);
    const c = new PrisJoint('C', 4, 0);
    const links = [bar(a, b), bar(b, c)];
    const step = () => progressOfBuild(BUILDS.slider, links, [], identityRoot).step;
    c.rotates = false;
    expect(step()).toBe(3);
    c.rotates = true;
    expect(step()).toBe(4);
    c.groundAt(Math.PI / 4);
    a.ground = true;
    expect(step()).toBe(5);
  });

  it('does not treat a link sharing the rider pin as a separate carrier', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 0, 1);
    const c = new RevJoint('C', 3, 0);
    const d = new RevJoint('D', -2, 2);
    const shared = progressOfBuild(BUILDS.slot, [bar(a, b), bar(b, c, d)], [], identityRoot);
    expect(shared.step).toBe(2);
    expect(shared.correction?.message).toContain('share an end joint');
    for (const rail of [bar(c, d), bar(d, c)]) {
      const separate = progressOfBuild(BUILDS.slot, [bar(a, b), rail], [], identityRoot);
      expect(separate.step).toBe(3);
      expect(separate.correction).toBeUndefined();
    }
  });

  it('names the attached link when a reciprocating saw end is grounded', () => {
    const base = new RevJoint('A', -2, 0);
    const pin = new PrisJoint('B', -1, 0);
    const bottom = new RevJoint('C', -1, -2);
    const top = new RevJoint('D', -1, 2);
    const freeEnd = new RevJoint('E', 2, -2);
    const upright = bar(bottom, top);
    const moving = bar(bottom, freeEnd);
    moving.name = 'Horizontal Link';
    freeEnd.ground = true;
    pin.slideOn(upright, bottom, top);

    const { correction } = progressOfBuild(
      BUILDS.saw,
      [bar(base, pin), upright, moving],
      [],
      identityRoot
    );

    expect(correction?.joint).toBe(freeEnd);
    expect(correction?.message).toContain('Link Horizontal Link needs to move.');
  });

  it('recognizes the floating slot on a welded carrier only for the defining pair', () => {
    const a = new RevJoint('A', 0, 0);
    const pin = new PrisJoint('B', 0, 1);
    const c = new RevJoint('C', 3, 0);
    const d = new RevJoint('D', -2, 2);
    const extension = new RevJoint('E', -3, 3);
    const rider = bar(a, pin);
    const rail = bar(c, d);
    const root = bar(c, d, extension);
    const rootOf = (link: Link) => (link === rail ? root : link);
    pin.slideOn(root, d, c);
    expect(progressOfBuild(BUILDS.slot, [rider, rail], [], rootOf).step).toBe(4);
    pin.slideOn(root, d, extension);
    expect(progressOfBuild(BUILDS.slot, [rider, rail], [], rootOf).step).toBe(3);
  });
});
