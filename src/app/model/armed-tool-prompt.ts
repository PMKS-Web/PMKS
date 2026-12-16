import { gridStates } from './utils';

/**
 * What an armed canvas tool asks the reader to do next, in one sentence.
 *
 * One wording for the two places that say it: the status strip under a
 * desktop canvas, and the prompt that stands in for the sheet's handle on a
 * phone, where there is no strip. A touch reader has no Escape key and no
 * cursor, so the touch wording names the gesture instead and leaves the way
 * out to the prompt's own Cancel button.
 *
 * Starting a link or a cylinder takes either gesture: a drag from the first
 * point to the second, or two separate presses (#396).
 */
export function armedToolPrompt(
  grid: gridStates,
  touch: boolean,
  dragging = false
): string | undefined {
  const tap = touch ? 'Tap' : 'Click';
  const sentence = ((): string | undefined => {
    switch (grid) {
      case gridStates.pickLinkStart:
        return touch
          ? 'Drag across the grid to draw a link'
          : 'Drag across the grid to draw a link, or click its two ends';
      case gridStates.createJointFromGrid:
        return dragging ? 'Release to finish the link' : `${tap} where the link ends`;
      case gridStates.createJointFromJoint:
        return dragging
          ? 'Release to finish the link'
          : touch
            ? 'Drag from the joint, or tap where the link ends'
            : `${tap} where the link ends`;
      case gridStates.createJointFromLink:
        return dragging
          ? 'Release to finish the link'
          : touch
            ? 'Drag from the link, or tap where the link ends'
            : `${tap} where the link ends`;
      case gridStates.pickCylinderStart:
        return touch
          ? 'Drag across the grid to place a cylinder'
          : 'Drag across the grid to place a cylinder, or click its two ends';
      case gridStates.createCylinder:
        return dragging
          ? 'Release to place the cylinder'
          : touch
            ? 'Drag to set length, or tap where the cylinder ends'
            : `${tap} where the cylinder ends`;
      case gridStates.placeInSlot:
        return `${tap} a link to place the joint in a slot`;
      case gridStates.createForce:
        return `${tap} to set the force direction`;
      default:
        return undefined;
    }
  })();
  if (!sentence) return undefined;
  return touch ? sentence : `${sentence} · Esc to cancel`;
}
