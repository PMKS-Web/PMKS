/** A private window may refuse storage. In that case the hint can appear again. */
export function readFlag(key: string, expected?: string): boolean {
  try {
    const value = localStorage.getItem(key);
    return expected === undefined ? value !== null : value === expected;
  } catch {
    return false;
  }
}

export function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, 'true');
  } catch {
    // The hint can appear again.
  }
}
