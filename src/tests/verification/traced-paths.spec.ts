// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { TestBed } from '@angular/core/testing';
import { MechanismService } from '../../app/services/mechanism.service';
import { UrlProcessorService } from '../../app/services/url-processor.service';
import { fixturePayload } from '../../test-utils/verification/fixture-gallery';
import { cylinderBoomFixture } from '../../test-utils/verification/slot-fixtures';

/**
 * When a joint's traced path is drawn: whenever there is a valid mechanism to
 * trace, whatever the play state.
 */
describe('the traced path of a joint', () => {
  let mechanism: MechanismService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    mechanism = TestBed.inject(MechanismService);
    TestBed.inject(UrlProcessorService).updateFromURL(
      fixturePayload(cylinderBoomFixture()),
      false,
      true,
      false
    );
  });

  afterEach(() => {
    mechanism.isPlaying = false;
  });

  it('is drawn parked at the start pose, playing, and through the wrap', () => {
    // Hidden while parked, it hid the path the reader had just switched on:
    // the whole cycle is precomputed the moment the mechanism is valid.
    mechanism.animate(0, false);
    expect(mechanism.showPathHolder).toBe(true);

    // The playback loop calls `animate(step)` with no animation state, which
    // was once read as "stopped": every frame landing on step 0 -- once per
    // cycle -- hid every trace on the canvas.
    mechanism.animate(0, true);
    mechanism.animate(5);
    expect(mechanism.showPathHolder).toBe(true);
    mechanism.animate(0);
    expect(mechanism.showPathHolder, 'the wrap back through the start').toBe(true);
  });

  it('answers with no path at all rather than throwing, when there is none yet', () => {
    // This runs from a template binding, so a throw does not lose one path — it
    // aborts the change-detection pass and the whole frame goes unrendered.
    const joint = mechanism.joints[0];
    mechanism.mechanisms = [];
    expect(() => mechanism.getJointPath(joint)).not.toThrow();
    expect(mechanism.getJointPath(joint)).toBe('');
  });
});
