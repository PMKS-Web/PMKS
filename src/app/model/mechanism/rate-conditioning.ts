/**
 * A rank test in column-normalized units, before differentiating a pose.
 *
 * Written as plain loops over typed arrays rather than `reduce` and `forEach`:
 * it runs at every sample a live chart draws, and the callbacks were most of
 * the cost of a drag in Kinematic Analysis. The arithmetic and its order are
 * the ones the callbacks did, so the answer is the same to the bit.
 *
 * Each basis vector is visited only where it is not zero. A loop equation names
 * a few links, so most of every column is zero and most of every basis vector
 * stays zero, and a zero entry changes nothing: its product is a signed zero,
 * the dot product starts at +0 and so can never be -0, and a signed zero added
 * to it leaves it exactly as it was. Left out of the update, a zero can at most
 * keep the other sign of zero in the remainder, which no later product, norm or
 * comparison can see.
 */
export function regularRateMatrix(rows: number[][]): boolean {
  const width = rows[0]?.length ?? 0;
  if (width === 0) return true;
  const height = rows.length;
  if (height < width) return false;
  const basis: { vector: Float64Array; support: Int32Array }[] = [];
  const raw = new Array<number>(height);
  for (let column = 0; column < width; column++) {
    for (let i = 0; i < height; i++) raw[i] = rows[i][column];
    const size = Math.hypot(...raw);
    if (!Number.isFinite(size) || size === 0) return false;
    const remainder = new Float64Array(height);
    for (let i = 0; i < height; i++) remainder[i] = raw[i] / size;
    for (let pass = 0; pass < 2; pass++) {
      for (const { vector, support } of basis) {
        let along = 0;
        for (let k = 0; k < support.length; k++) {
          const i = support[k];
          along = along + vector[i] * remainder[i];
        }
        for (let k = 0; k < support.length; k++) {
          const i = support[k];
          remainder[i] -= along * vector[i];
        }
      }
    }
    const remaining = Math.hypot(...remainder);
    // A true change point has no unique differentiated solution. The solved
    // trajectory can supply a branch limit instead; a round-off pivot cannot.
    if (remaining < 1e-8) return false;
    let count = 0;
    for (let i = 0; i < height; i++) {
      remainder[i] = remainder[i] / remaining;
      if (remainder[i] !== 0) count++;
    }
    const support = new Int32Array(count);
    for (let i = 0, k = 0; i < height; i++) if (remainder[i] !== 0) support[k++] = i;
    basis.push({ vector: remainder, support });
  }
  return true;
}
