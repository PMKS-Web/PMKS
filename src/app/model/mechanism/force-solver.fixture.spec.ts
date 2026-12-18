import { Mechanism } from './mechanism';
import { ForceAnalysisMode } from './force-solver';
import { TEMPLATE_LINKAGES } from '../../component/MODALS/templates/template-linkages';
import {
  buildMechanismFixture,
  COMPLEX_WELDED_MECHANISM,
  LEGACY_FORCE_MECHANISM,
  LOOPLESS_WELDED_MECHANISM,
} from '../../../tests/fixtures/mechanism-fixtures';

function expectForceAnalysis(mechanism: Mechanism, mode: ForceAnalysisMode) {
  const result = mechanism.getForceAnalysis(mode);
  expect(result.mode).toBe(mode);
  expect(result.frames).toHaveLength(mechanism.timeNum.length);
  expect(result.successfulFrames).toBeGreaterThanOrEqual(2);
  expect(result.diagnostic).toBeUndefined();

  const issues: string[] = [];
  result.frames.forEach((frame, index) => {
    if (frame.mode !== mode || frame.timeSeconds !== mechanism.timeNum[index]) {
      issues.push(`frame ${index}: mismatched mode/time`);
      return;
    }
    if (frame.status !== 'ok' && frame.status !== 'singular') {
      issues.push(`frame ${index}: unexpected status ${frame.status}`);
      return;
    }
    if (frame.status !== 'ok') return;

    const maxResidual = frame.sharedSupport ? 1e-3 : 1e-8;
    if (frame.rank <= 0 || !Number.isFinite(frame.residual) || frame.residual > maxResidual) {
      issues.push(`frame ${index}: rank=${frame.rank} residual=${frame.residual}`);
    }
    // Healthy solves stay an order of magnitude above the singularity tolerance
    // (corpus-wide minimum measured 1.3e-2 against the 1e-4 line).
    if (!frame.sharedSupport && (frame.minPivot ?? 0) <= 1e-3) {
      issues.push(`frame ${index}: minPivot=${frame.minPivot}`);
    }
    if (!frame.inputEffort || !Number.isFinite(frame.inputEffort.valueSI)) {
      issues.push(`frame ${index}: invalid inputEffort`);
    }
    frame.jointReactionsByLink.forEach((byLink) =>
      byLink.forEach((reaction) => {
        if (
          reaction.length !== 2 ||
          !Number.isFinite(reaction[0]) ||
          !Number.isFinite(reaction[1])
        ) {
          issues.push(`frame ${index}: invalid reaction ${JSON.stringify(reaction)}`);
        }
      })
    );
  });
  expect(issues.slice(0, 5)).toEqual([]);
}

describe('force analysis production fixtures', () => {
  it('analyzes the loopless welded mechanism that blanked Safari Analyze', () => {
    const { mechanism } = buildMechanismFixture(LOOPLESS_WELDED_MECHANISM);
    expect(mechanism.isMechanismValid()).toBe(true);
    expect(mechanism.dof).toBe(1);
    expect(mechanism.requiredLoops).toEqual([]);
    expect(() => expectForceAnalysis(mechanism, 'static')).not.toThrow();
    expect(() => expectForceAnalysis(mechanism, 'dynamic')).not.toThrow();
  });

  it('analyzes every timestep of the complex welded mechanism', () => {
    const { mechanism } = buildMechanismFixture(COMPLEX_WELDED_MECHANISM);
    expect(mechanism.isMechanismValid()).toBe(true);
    expect(mechanism.dof).toBe(1);
    expect(() => expectForceAnalysis(mechanism, 'static')).not.toThrow();
    expect(() => expectForceAnalysis(mechanism, 'dynamic')).not.toThrow();
  });

  it('analyzes the supplied legacy force URL', () => {
    const { mechanism } = buildMechanismFixture(LEGACY_FORCE_MECHANISM);
    expect(mechanism.isMechanismValid()).toBe(true);
    expect(() => expectForceAnalysis(mechanism, 'static')).not.toThrow();
    expect(() => expectForceAnalysis(mechanism, 'dynamic')).not.toThrow();
  });

  // Representative built-in templates (revolute, slider, six-bar, cylinder);
  // every template's static and dynamic forces are also compared against Exudyn
  // in oracle.spec.ts.
  for (const templateID of ['4-Bar', 'Slider_Crank', 'Watt_I', 'Cylinder_Boom'] as const) {
    it(`analyzes every timestep of the ${templateID} built-in template`, () => {
      const { mechanism } = buildMechanismFixture(TEMPLATE_LINKAGES[templateID]);
      expect(mechanism.isMechanismValid()).toBe(true);
      expect(mechanism.dof).toBe(1);
      expect(() => expectForceAnalysis(mechanism, 'static')).not.toThrow();
      expect(() => expectForceAnalysis(mechanism, 'dynamic')).not.toThrow();
    });
  }
});
