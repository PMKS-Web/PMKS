import { armedToolPrompt } from './armed-tool-prompt';
import { gridStates } from './utils';

describe('armedToolPrompt', () => {
  it('tells touch users to release while actively dragging a link or cylinder', () => {
    expect(armedToolPrompt(gridStates.createJointFromGrid, true, true)).toBe(
      'Release to finish the link'
    );
    expect(armedToolPrompt(gridStates.createJointFromJoint, true, true)).toBe(
      'Release to finish the link'
    );
    expect(armedToolPrompt(gridStates.createCylinder, true, true)).toBe(
      'Release to place the cylinder'
    );
  });

  it('offers drag-or-tap wording on touch when attaching from a joint or cylinder', () => {
    expect(armedToolPrompt(gridStates.createJointFromJoint, true, false)).toContain('Drag');
    expect(armedToolPrompt(gridStates.createJointFromJoint, true, false)).toContain('tap');
    expect(armedToolPrompt(gridStates.createCylinder, true, false)).toContain('Drag');
  });

  it('keeps Escape hint on desktop pointers', () => {
    expect(armedToolPrompt(gridStates.pickLinkStart, false)).toContain('Esc to cancel');
    expect(armedToolPrompt(gridStates.waiting, false)).toBeUndefined();
  });
});
