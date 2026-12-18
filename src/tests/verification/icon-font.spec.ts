import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The app ships only the Material Icons it draws (`webfonts/build.py`), so an
 * icon missing from that subset shows up as its name in letters: `play_arrow`
 * where the triangle should be. This reads every icon name the source can
 * hand a `mat-icon` and holds the font to it.
 *
 * What counts as a name is deliberately loose -- any quoted string, anywhere,
 * that the full font spells as an icon, plus the text of every `mat-icon` --
 * because a name usually travels through a field (`icon: 'tune'`) before it
 * reaches a template. A few words that are icons by coincidence ('start',
 * 'center') cost a few hundred bytes; a missed icon costs a broken button.
 *
 * A name built at run time (`'arrow_' + side`) cannot be seen here. Write the
 * whole name in the source.
 *
 * `npm run icon-font` rewrites the list and rebuilds the font.
 */
const ROOT = resolve(__dirname, '../../..');
const ALL_ICONS = new Set(lines(readFileSync(join(ROOT, 'webfonts/ligatures.txt'), 'utf8')));
const SHIPPED = join(ROOT, 'src/fonts/material-icons.names.txt');
const USED = join(ROOT, 'webfonts/icons-used.txt');

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Source a reader can be shown: the app and the gallery, not specs or test helpers. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    if (!/\.(ts|html)$/.test(entry.name) || /\.spec\.ts$/.test(entry.name)) return [];
    return [path];
  });
}

interface Reading {
  icons: Set<string>;
  /** A `mat-icon` whose text is not an icon at all, as `file: text`. */
  strangers: string[];
}

function readIcons(): Reading {
  const icons = new Set<string>();
  const strangers: string[] = [];
  const files = [...sourceFiles(join(ROOT, 'src/app')), ...sourceFiles(join(ROOT, 'src/stories'))];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const [, single, double, back] of text.matchAll(
      /'([a-z0-9_]+)'|"([a-z0-9_]+)"|`([a-z0-9_]+)`/g
    )) {
      const word = single ?? double ?? back;
      if (ALL_ICONS.has(word)) icons.add(word);
    }
    for (const [, attributes, body] of text.matchAll(
      /<mat-icon\b([^>]*)>([^<]*)<\/mat-icon\s*>/g
    )) {
      const word = body.trim();
      if (attributes.includes('svgIcon') || !word || word.includes('{{')) continue;
      if (ALL_ICONS.has(word)) icons.add(word);
      else strangers.push(`${file.slice(ROOT.length + 1)}: ${word}`);
    }
  }
  return { icons, strangers };
}

describe('the Material Icons subset', () => {
  const { icons, strangers } = readIcons();
  const used = [...icons].sort();

  it('is asked only for icons the font has', () => {
    expect(strangers).toEqual([]);
  });

  it('holds every icon the source names (run `npm run icon-font` if not)', () => {
    if (process.env['PMKS_WRITE_ICON_NAMES']) {
      writeFileSync(USED, used.map((name) => `${name}\n`).join(''));
      return;
    }
    expect(lines(readFileSync(SHIPPED, 'utf8'))).toEqual(used);
  });
});
