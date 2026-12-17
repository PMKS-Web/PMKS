import { drawDepths } from '../../model/draw-order';
import { Joint } from '../../model/joint';
import { RiderDraw, SliderMark, WeldPlate } from '../../services/slider-mark.service';

/** One thing to draw in the slider layer, and how deep in the stack it sits. */
export interface SlotStackItem {
  key: string;
  depth: number;
  kind: 'block' | 'plate' | 'rider';
  mark: SliderMark;
  /** Set for a rider; the link this item draws. */
  rider?: RiderDraw;
  /** Set for a plate; the fused rider-and-block outline this item draws. */
  plate?: WeldPlate;
}

/** What the canvas knows about a mark that decides whether this layer draws it. */
export interface SlotStackContext {
  /** Drawn inside a cylinder's skin instead, so not here at all. */
  skinned: (mark: SliderMark) => boolean;
  /** Its plate is painted in a cylinder member's place in the skin's stack. */
  platePainted: (mark: SliderMark) => boolean;
  /** Schematic paints no fused bodies. */
  schematic: boolean;
}

/**
 * Everything in the slider layer, deepest first.
 *
 * A block is above the carrier it slides in; a link is above the block it is
 * pinned to. Emitting each assembly as a unit — block, then its riders — can
 * only honor those two while no link is ever both a carrier and a rider, and
 * the Scotch yoke's yoke is exactly that. It also put one assembly's block
 * over another's rider whenever the two shared a link, which is what a pair
 * of dangling blocks on one bar looks like. Ordering by depth is the same two
 * rules, applied to the chain rather than to a layer number.
 */
export function slotStackOf(
  joints: Joint[],
  marks: SliderMark[],
  context: SlotStackContext
): SlotStackItem[] {
  const depths = drawDepths(joints);
  const items: SlotStackItem[] = [];
  for (const mark of marks) {
    if (context.skinned(mark)) continue;
    const blockDepth = depths.block.get(mark.id) ?? 1;
    items.push({ key: `${mark.id}:block`, depth: blockDepth, kind: 'block', mark });
    // A plate holding a cylinder member is painted in that member's place in
    // the skin's stack instead (S18), so this layer draws the block alone.
    // Schematic paints no fused bodies, so a painted plate's riders stay here.
    const plate = context.platePainted(mark) && !context.schematic ? undefined : mark.plate;
    if (plate) {
      items.push({
        key: `${mark.id}:plate`,
        depth: depths.link.get(plate.links[0]?.id ?? '') ?? blockDepth + 1,
        kind: 'plate',
        mark,
        plate,
      });
    }
    for (const rider of mark.riders) {
      items.push({
        key: `${mark.id}:${rider.link.id}`,
        depth: depths.link.get(rider.link.id) ?? blockDepth + 1,
        kind: 'rider',
        mark,
        rider,
      });
    }
  }
  return items.sort((a, b) => a.depth - b.depth);
}
