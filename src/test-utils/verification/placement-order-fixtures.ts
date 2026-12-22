import { MechanismFixture } from './fixture';
import type { GalleryEntry } from './fixture-gallery';
import { INPUT_SPEED } from './slot-fixtures';

// A grounded slider is known before the position walk begins, but it has no
// position for this sample until its own step runs (#334). Each drawing below
// leads the walk to a step that reads such a slider before that step has run.

/**
 * A rider whose slot runs out to a grounded slider.
 *
 * Four-bar ABCD; C drives the grounded slider G along y = 1 through the bar CG,
 * and the slot cut along CG carries H, which hangs from the dyad C-E-F. C's
 * links are listed so the walk reaches E, and through it H, before it comes
 * back to G.
 */
export function riderOnASlotToAGroundedSliderFixture(): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: 0, y: 0, ground: true, input: true },
      { id: 'B', x: 0, y: 1 },
      { id: 'C', x: 3, y: 2 },
      { id: 'D', x: 4, y: 0, ground: true },
      { id: 'E', x: 3, y: 4 },
      { id: 'F', x: 6, y: 4, ground: true },
      { id: 'G', x: 5, y: 1 },
      { id: 'H', x: 4, y: 1.5 },
    ],
    links: [
      { joints: 'AB' },
      { joints: 'BC' },
      { joints: 'CD' },
      { joints: 'CE' },
      { joints: 'EF' },
      { joints: 'EH' },
      { joints: 'CG' },
    ],
    sliders: [
      { at: 'G', angleRad: 0 },
      { at: 'H', on: { carrier: 'CG', a: 'C', b: 'G' } },
    ],
    inputAngVel: INPUT_SPEED,
  };
}

/**
 * Two guided rods linked through a grounded slider.
 *
 * Crank AB pushes the rod FG along a level guide; G drives the slider E along
 * y = -1, and E pushes the rod CD up and down a vertical guide. C and D come
 * first in the drawing, so the sweep meets the vertical rod while E is known
 * but has not been placed this sample.
 */
export function slideAssembliesLinkedThroughASliderFixture(): MechanismFixture {
  return {
    joints: [
      { id: 'A', x: 0, y: 0, ground: true, input: true },
      { id: 'B', x: 0, y: 1 },
      { id: 'C', x: 7, y: 0 },
      { id: 'D', x: 6, y: 0 },
      { id: 'E', x: 5, y: -1 },
      { id: 'F', x: 3, y: 0 },
      { id: 'G', x: 3, y: 1 },
    ],
    links: [
      { joints: 'AB' },
      { joints: 'BG' },
      { joints: 'FG' },
      { joints: 'EG' },
      { joints: 'DE' },
      { joints: 'CD' },
    ],
    sliders: [
      { at: 'C', angleRad: Math.PI / 2 },
      { at: 'E', angleRad: 0 },
      { at: 'F', angleRad: 0 },
    ],
    welds: ['C', 'F'],
    inputAngVel: INPUT_SPEED,
  };
}

export const PLACEMENT_ORDER_GALLERY: GalleryEntry[] = [
  {
    name: 'Guided rods linked through a slider',
    purpose:
      'One welded assembly located by a link from a grounded slider, which has to be placed this sample before the link is measured from it',
    spec: 'grounded-slider-placed-first.spec.ts',
    floatingSlot: false,
    slide: true,
    fixture: slideAssembliesLinkedThroughASliderFixture(),
  },
  {
    name: 'Rider on a slot to a grounded slider',
    purpose:
      'A slot whose far end is a grounded slider: the rider waits for that slider to be placed this sample, so it stays on the slot',
    spec: 'grounded-slider-placed-first.spec.ts',
    floatingSlot: true,
    fixture: riderOnASlotToAGroundedSliderFixture(),
  },
];
