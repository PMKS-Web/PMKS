import { CreationStroke } from './creation-stroke';

describe('CreationStroke', () => {
  it('finishes the part only when it travelled and the gesture is open', () => {
    const stroke = new CreationStroke();
    stroke.begin();
    expect(stroke.live).toBe(true);
    expect(stroke.release(true, true)).toBe(true);
    expect(stroke.live).toBe(false);

    stroke.begin();
    expect(stroke.release(false, true)).toBe(false);
    stroke.begin();
    expect(stroke.release(true, false)).toBe(false);
  });

  it('says a press on its own joint that did not travel, once', () => {
    const stroke = new CreationStroke();
    const miss = vi.fn();
    stroke.begin(miss);
    expect(stroke.release(false, true)).toBe(false);
    expect(miss).toHaveBeenCalledTimes(1);

    stroke.begin();
    stroke.release(false, true);
    expect(miss).toHaveBeenCalledTimes(1);
  });

  it('says nothing when a drag from its own joint draws the part', () => {
    const stroke = new CreationStroke();
    const miss = vi.fn();
    stroke.begin(miss);
    expect(stroke.release(true, true)).toBe(true);
    expect(miss).not.toHaveBeenCalled();
  });

  it('says nothing when the stroke was dropped before its release', () => {
    const stroke = new CreationStroke();
    const miss = vi.fn();
    stroke.begin(miss);
    stroke.drop();
    expect(stroke.release(false, true)).toBe(false);
    expect(miss).not.toHaveBeenCalled();
  });

  it('commits on both tap and drag when begun with commitOnTap', () => {
    const stroke = new CreationStroke();
    stroke.begin(undefined, true);
    expect(stroke.live).toBe(true);
    expect(stroke.release(false, true)).toBe(true);
    expect(stroke.live).toBe(false);

    stroke.begin(undefined, true);
    expect(stroke.release(true, true)).toBe(true);

    stroke.begin(undefined, true);
    expect(stroke.release(false, false)).toBe(false);
  });
});
