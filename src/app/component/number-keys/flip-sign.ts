/**
 * The same number with its sign turned over: a leading minus taken off, or
 * put on. Whatever else the field holds is left for its own validation, so a
 * half-typed value flips as it stands and an empty one starts with a minus.
 */
export function flipSign(value: string): string {
  const trimmed = value.trimStart();
  if (trimmed.startsWith('-') || trimmed.startsWith('−')) return trimmed.slice(1);
  return `-${trimmed}`;
}
