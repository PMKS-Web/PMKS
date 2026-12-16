/**
 * Browsers can deny access to localStorage itself or refuse individual reads
 * and writes. Use defaults on a failed read and keep changes in memory on a failed write.
 */
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The setting still applies for this visit.
  }
}
