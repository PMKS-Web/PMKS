/**
 * Put text on the clipboard and answer whether it actually got there.
 *
 * The answer is the point. Share Project used to fire a copy and say "Link
 * copied" whatever happened, so a reader whose browser refused went off to
 * paste a link they did not have.
 *
 * The clipboard API comes first: it is the one modern browsers mean to keep,
 * and it says when it refuses (no secure context, a denied permission, a
 * document without focus). `execCommand('copy')` is the fallback for browsers
 * without it, and its own `false` counts as a refusal too.
 */
export async function copyText(
  text: string,
  options?: { shouldFallback?: () => boolean }
): Promise<boolean> {
  try {
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.writeText === 'function') {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Access to the clipboard itself may be blocked as well as the write.
  }
  if (options?.shouldFallback && !options.shouldFallback()) return false;
  return viaScratchField(text);
}

function viaScratchField(text: string): boolean {
  const scratch = document.createElement('textarea');
  scratch.value = text;
  scratch.setAttribute('readonly', '');
  // Off screen rather than hidden: a field that is not rendered cannot hold a
  // selection, and a copy with nothing selected copies nothing.
  scratch.style.position = 'fixed';
  scratch.style.left = '-9999px';
  const before = document.activeElement as HTMLElement | null;
  document.body.appendChild(scratch);
  try {
    scratch.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    scratch.remove();
    before?.focus?.();
  }
}
