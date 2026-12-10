import type { StartDrawingId } from '../../app/model/tutorials/lesson';
import type { GalleryEntry } from './fixture-gallery';
import type { MechanismFixture } from './fixture';
import {
  tutorialBellCrankFixture,
  tutorialBellCrankStartFixture,
  tutorialCylinderLinkStartFixture,
  tutorialFourBarFixture,
  tutorialScotchYokeStartFixture,
  tutorialSixBarFixture,
  tutorialSliderCrankFixture,
} from './tutorial-fixtures';

/** The drawing each partly built tutorial opens on. */
export const TUTORIAL_START_FIXTURES: Record<StartDrawingId, () => MechanismFixture> = {
  'scotch-yoke': tutorialScotchYokeStartFixture,
  'cylinder-link': tutorialCylinderLinkStartFixture,
  'bell-crank': tutorialBellCrankStartFixture,
  'running-four-bar': tutorialFourBarFixture,
  'running-slider-crank': tutorialSliderCrankFixture,
};

const SPEC = 'tutorial-start-drawings.spec.ts';

/** The tutorials' start drawings, and the two finished builds worth checking run. */
export const TUTORIAL_GALLERY: GalleryEntry[] = [
  {
    name: 'Tutorial: running four-bar',
    purpose: 'Where the Six-Bar and Kinematic Analysis tutorials start',
    spec: SPEC,
    floatingSlot: false,
    fixture: tutorialFourBarFixture(),
  },
  {
    name: 'Tutorial: running slider-crank',
    purpose: 'Where the Force Analysis tutorial starts: no load and no mass yet',
    spec: SPEC,
    floatingSlot: false,
    fixture: tutorialSliderCrankFixture(),
  },
  {
    name: 'Tutorial: Scotch yoke, before the guide',
    purpose: 'A crank pin already in the yoke’s slot, nothing grounded',
    spec: SPEC,
    floatingSlot: true,
    fixture: tutorialScotchYokeStartFixture(),
  },
  {
    name: 'Tutorial: link for a cylinder',
    purpose: 'One link grounded at A, waiting for a cylinder at B',
    spec: SPEC,
    floatingSlot: false,
    fixture: tutorialCylinderLinkStartFixture(),
  },
  {
    name: 'Tutorial: bell crank, arms not welded',
    purpose: 'Refused on purpose: the second arm swings free until Joint B is welded',
    spec: SPEC,
    floatingSlot: true,
    slide: true,
    fixture: tutorialBellCrankStartFixture(),
  },
  {
    name: 'Tutorial: bell crank, welded',
    purpose: 'The Bell Crank tutorial’s result: one welded body turned by the cylinder',
    spec: SPEC,
    floatingSlot: true,
    slide: true,
    fixture: tutorialBellCrankFixture(),
  },
  {
    name: 'Tutorial: six-bar',
    purpose: 'The Six-Bar tutorial’s result: a dyad from the coupler’s midpoint turns all cycle',
    spec: SPEC,
    floatingSlot: false,
    fixture: tutorialSixBarFixture(),
  },
];
