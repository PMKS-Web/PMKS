export interface ForceHitGeometry {
  startRadius: number;
  endRadius: number;
  handleSize: number;
  shaftWidth: number;
}

/**
 * Hit targets and readable tip handle size (in SVG model units) for a force.
 * Touch gets 48px fingertip circles on both endpoints (24px on fine pointers),
 * capped to 45% of the arrow length so the endpoints never swallow each other
 * on short arrows while staying at least 20px across.
 */
export function computeForceHitGeometry(
  force: {
    startCoord: { x: number; y: number };
    endCoord: { x: number; y: number };
    visualWidth: number;
  },
  forceScale: number,
  zoom: number,
  isTouch: boolean
): ForceHitGeometry {
  const scaleWithZoom = (px: number) => (zoom > 0 ? px / zoom : 0);
  const desired = scaleWithZoom(isTouch ? 24 : 12);
  const floor = scaleWithZoom(10);
  const length = Math.hypot(
    force.endCoord.x - force.startCoord.x,
    force.endCoord.y - force.startCoord.y
  );
  const capped = Math.max(floor, Math.min(desired, length * 0.45));
  const modelHandle = 0.1 * forceScale;
  return {
    startRadius: Math.max(0.09 * forceScale, capped),
    endRadius: Math.max(0.12 * forceScale, capped),
    handleSize: isTouch ? Math.max(modelHandle, scaleWithZoom(10)) : modelHandle,
    shaftWidth: force.visualWidth * forceScale + scaleWithZoom(isTouch ? 24 : 10),
  };
}
