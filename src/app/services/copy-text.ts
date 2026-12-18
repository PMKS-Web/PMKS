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
export async function copyText(text: string): Promise<boolean> {
  if (await viaClipboardApi(text)) return true;
  return viaScratchField(text);
}

async function viaClipboardApi(text: string): Promise<boolean> {
  const clipboard = globalThis.navigator?.clipboard;
  if (typeof clipboard?.writeText !== 'function') return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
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
  scratch.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    scratch.remove();
    before?.focus?.();
  }
}
