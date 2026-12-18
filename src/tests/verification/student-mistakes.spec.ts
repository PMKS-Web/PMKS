// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { followAdvice } from '../../test-utils/verification/follow-advice';
import { studentScenarios } from '../../test-utils/verification/student-mistakes';

/**
 * Hundreds of small drawings broken the way students break them, and the app's
 * own advice followed on each until it runs or leaves the reader guessing:
 * which mistakes the drawer walks a reader out of, in how many steps, and
 * whether they end up with the mechanism they meant.
 */
describe('advice followed on drawings broken the way students break them', () => {
  const scenarios = studentScenarios(600, 1);
  const walks = scenarios.map((scenario) => ({ scenario, walk: followAdvice(scenario) }));

  it('never throws', () => {
    const thrown = walks.filter(({ walk }) => walk.outcome === 'threw');
    expect(thrown.map(({ scenario, walk }) => `${scenario.seed}: ${walk.error}`)).toEqual([]);
  });

  // Floors a little under what the advice reaches today, so a change that
  // makes it worse fails here rather than in a classroom.
  const single = walks.filter(({ scenario }) => scenario.mistakes.length === 1);
  const runs = (list: typeof walks) =>
    list.filter(({ walk }) => walk.outcome === 'runs' || walk.outcome === 'runs as drawn');

  it('walks a reader out of almost every single mistake', () => {
    expect(runs(single).length / single.length).toBeGreaterThan(0.97);
  });

  it('and out of it into the mechanism they meant', () => {
    const fixed = single.filter(({ walk }) => walk.outcome === 'runs');
    const meant = fixed.filter(({ walk }) => walk.intended);
    expect(meant.length / fixed.length).toBeGreaterThan(0.85);
  });

  it('and out of most pairs of mistakes within three steps', () => {
    const pairs = walks.filter(({ scenario }) => scenario.mistakes.length === 2);
    expect(runs(pairs).length / pairs.length).toBeGreaterThan(0.75);
  });
});
