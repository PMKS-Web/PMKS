"""Cut the Material Icons font down to the icons PMKS draws.

The whole font is 125 kB and holds about 2,200 icons; the app draws under two
hundred. Every icon is a ligature (the text `play_arrow` inside a `mat-icon`
becomes the glyph), so the subset keeps the letters, the icon glyphs, and only
the ligature rules that end on a glyph it kept.

Run through `npm run icon-font`, which first has the icon-font spec write
`icons-used.txt` from the source, then runs this. Writes:

- `ligatures.txt`: every icon the full font has, which the spec reads to tell
  an icon name from any other string.
- `src/fonts/material-icons.woff2`: the subset the app loads.
- `src/fonts/material-icons.names.txt`: the icons the subset was cut for,
  each checked against the subset itself. The spec compares the source
  against this file, so a new icon without a rebuild fails the tests rather
  than showing its name.
"""

from __future__ import annotations

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "source" / "MaterialIcons-Regular.woff2"
LIGATURES = HERE / "ligatures.txt"
USED = HERE / "icons-used.txt"
FONTS = HERE.parent / "src" / "fonts"
OUT = FONTS / "material-icons.woff2"
NAMES = FONTS / "material-icons.names.txt"


def ligatures(font: TTFont) -> dict[str, str]:
    """Each icon name the font spells, mapped to the glyph it becomes."""
    letters = {glyph: chr(code) for code, glyph in font.getBestCmap().items()}
    found: dict[str, str] = {}
    for lookup in font["GSUB"].table.LookupList.Lookup:
        for table in lookup.SubTable:
            for first, rules in getattr(table, "ligatures", {}).items():
                for rule in rules:
                    name = letters[first] + "".join(letters[part] for part in rule.Component)
                    found[name] = rule.LigGlyph
    return found


def write_lines(path: Path, lines: list[str]) -> None:
    path.write_text("".join(f"{line}\n" for line in lines))


def main() -> int:
    every = ligatures(TTFont(SOURCE))
    if "--ligatures" in sys.argv[1:]:
        # Keep previously known names while scanning source, so an icon removed
        # from a replacement font is still picked up and rejected by the subset
        # step below rather than silently dropped.
        previous = (
            {line.strip() for line in LIGATURES.read_text().splitlines() if line.strip()}
            if LIGATURES.exists()
            else set()
        )
        write_lines(LIGATURES, sorted(previous | set(every)))
        return 0
    if not USED.exists():
        write_lines(LIGATURES, sorted(every))
        print(f"Wrote {LIGATURES.name}; run `npm run icon-font` to list the icons in use.")
        return 0

    used = sorted({line.strip() for line in USED.read_text().splitlines() if line.strip()})
    missing = [name for name in used if name not in every]
    if missing:
        print(f"Not icons in Material Icons: {', '.join(missing)}", file=sys.stderr)
        return 1
    write_lines(LIGATURES, sorted(every))

    options = subset.Options()
    options.flavor = "woff2"
    # The font spells its icons with `rlig`; `liga` is listed for safety.
    options.layout_features = ["rlig", "liga"]
    # Off, or the closure would bring back every icon that the kept letters spell.
    options.layout_closure = False
    options.name_IDs = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    letters = sorted(set("".join(used)))
    subsetter.populate(glyphs=[every[name] for name in used], unicodes=[ord(c) for c in letters])
    # Keep the source's timestamp, so the same icons always give the same bytes.
    font = TTFont(SOURCE, recalcTimestamp=False)
    subsetter.subset(font)

    FONTS.mkdir(parents=True, exist_ok=True)
    font.save(OUT)
    # A kept glyph keeps every name that spells it (`radio_button_on` comes
    # with `radio_button_checked`), so the subset may spell a few more.
    absent = sorted(set(used) - set(ligatures(TTFont(OUT))))
    if absent:
        print(f"The subset lost: {', '.join(absent)}", file=sys.stderr)
        return 1
    write_lines(NAMES, used)
    print(f"{len(used)} icons, {OUT.stat().st_size / 1024:.1f} kB -> {OUT.relative_to(HERE.parent)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
