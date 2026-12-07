/**
 * Whether this is a Safari tab on an iPhone or iPad: the one browser whose
 * status bar and floating address bar stand over the screen around the page,
 * in bands painted the page root's color (#396).
 *
 * No browser says so through an API, so it is read from the user agent. Every
 * other browser on iOS is WebKit too, and says which it is with a token of its
 * own; an app's built-in browser leaves out `Safari/`. Brave copies Safari's
 * string exactly, so it is taken for Safari, which costs it only a fade.
 */
export function hasSafariBars(userAgent: string): boolean {
  if (!/\b(iPhone|iPad|iPod)\b/.test(userAgent) || !/\bSafari\//.test(userAgent)) return false;
  return !OTHER_IOS_BROWSERS.test(userAgent);
}

/** The tokens the other iOS browsers add to WebKit's string. */
const OTHER_IOS_BROWSERS = /\b(CriOS|FxiOS|EdgiOS|OPiOS|OPT|GSA|DuckDuckGo|Ddg|YaBrowser)\//;
