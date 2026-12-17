import type { MechanismFixture } from './fixture';
import { cylinderBetween } from './slot-fixtures';

/**
 * The drawings the later tutorials start from, instead of a bare grid.
 *
 * Each is the lesson's own canonical points (`model/tutorials/lessons.ts`), so
 * the card's mini render, Do This Step For Me and the start drawing all agree
 * on where every joint is. They are shipped as payloads generated from these
 * fixtures (`npm run tutorial-payloads`), the way the library templates are.
 */

const SPEED = (20 * Math.PI) / 30;

/** The Four-Bar lesson's crank-rocker, grounded and driven. */
export function tutorialFourBarFixture(): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: -2, y: 0, ground: true, input: true },
      { id: 'B', x: -2, y: 1 },
      { id: 'C', x: 0.99, y: 2.82 },
      { id: 'D', x: 2, y: 0, ground: true },
    ],
    links: [{ joints: 'AB' }, { joints: 'BC' }, { joints: 'CD' }],
    inputAngVel: SPEED,
  };
}

/** The Slider-Crank lesson's result, grounded and driven. */
export function tutorialSliderCrankFixture(): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: -2, y: 0, ground: true, input: true },
      { id: 'B', x: -2, y: 1 },
      { id: 'C', x: 2, y: 0 },
    ],
    links: [{ joints: 'AB' }, { joints: 'BC' }],
    sliders: [{ at: 'C', angleRad: 0 }],
    inputAngVel: SPEED,
  };
}

/**
 * A crank whose pin already rides a slot in an upright yoke, nothing grounded:
 * the Scotch Yoke lesson adds the guide and makes it run.
 */
export function tutorialScotchYokeStartFixture(): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: -2.4, y: 0 },
      { id: 'B', x: -1.15, y: 0 },
      { id: 'C', x: -1.15, y: -2.3 },
      { id: 'D', x: -1.15, y: 2.3 },
    ],
    links: [{ joints: 'AB' }, { joints: 'CD' }],
    sliders: [{ at: 'B', on: { carrier: 'CD', a: 'C', b: 'D' } }],
    inputAngVel: SPEED,
  };
}

/** One link grounded at A: the Cylinder-Powered Link lesson attaches the cylinder. */
export function tutorialCylinderLinkStartFixture(): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: -2, y: 0, ground: true },
      { id: 'B', x: -1, y: 2 },
    ],
    links: [{ joints: 'AB' }],
    inputAngVel: SPEED,
  };
}

/**
 * Two arms on one grounded pivot, a driven cylinder on one of them -- and the
 * arms not yet welded, so the other arm swings free and the machine cannot
 * run. The Bell Crank lesson reads why in Analysis Setup and welds them.
 */
export function tutorialBellCrankStartFixture(): MechanismFixture {
  const base = { x: -3, y: -1 };
  const tip = { x: 0, y: 2 };
  const { barrelEnd, pin } = cylinderBetween(base, tip, 0.5);
  return {
    joints: [
      { id: 'A', ...base, ground: true },
      { id: 'B', x: 0, y: 0, ground: true },
      { id: 'C', ...tip },
      { id: 'D', x: 2.4, y: 0 },
      { id: 'E', ...pin },
      { id: 'N', ...barrelEnd },
    ],
    links: [{ joints: 'BC' }, { joints: 'BD' }, { joints: 'AN' }, { joints: 'EC' }],
    slider: { at: 'E', on: { carrier: 'AN', a: 'A', b: 'N' }, sealed: true, input: true },
    welds: ['E'],
    inputAngVel: SPEED,
  };
}

/** The finished Bell Crank, for checking that the lesson's last step runs. */
export function tutorialBellCrankFixture(): MechanismFixture {
  const start = tutorialBellCrankStartFixture();
  return {
    ...start,
    links: [
      { joints: 'BCD', subset: [{ joints: 'BC' }, { joints: 'BD' }] },
      ...start.links.slice(2),
    ],
  };
}

/**
 * The Six-Bar lesson's result: a dyad hung from the coupler's midpoint, with
 * its far end grounded clear of the four-bar. Every pose of the crank keeps
 * the dyad well inside its reach (margin over two units), so a learner who
 * places F and G near the suggested points still gets a machine that turns.
 */
export function tutorialSixBarFixture(): MechanismFixture {
  const four = tutorialFourBarFixture();
  return {
    joints: [
      ...four.joints,
      { id: 'E', x: -0.505, y: 1.91 },
      { id: 'F', x: 2, y: 4.8 },
      { id: 'G', x: 3.5, y: 1.5, ground: true },
    ],
    links: [
      { joints: 'AB' },
      { joints: 'BCE' },
      { joints: 'CD' },
      { joints: 'EF' },
      { joints: 'FG' },
    ],
    inputAngVel: SPEED,
  };
}
