# Webfonts

The app serves its own fonts (`src/fonts/`, declared in `src/styles/_fonts.scss`) instead of
loading them from Google Fonts, so that a phone opening PMKS talks to one server and downloads
only the icons the app draws.

- **Material Icons** is cut down by `npm run icon-font`. The icon-font spec
  (`src/tests/verification/icon-font.spec.ts`) lists every icon name in the source into
  `icons-used.txt`, and `build.py` subsets `source/MaterialIcons-Regular.woff2` to those icons.
  CI runs the same spec without writing, so an icon added without a rebuild fails the tests
  instead of showing up as its name in letters. Source: Google Fonts, Material Icons v145
  (Apache License 2.0).
- **Roboto** is copied as Google serves it: one variable file per script, each with the
  `unicode-range` Google gives it, so only the scripts a page draws are downloaded. Source:
  Google Fonts, Roboto v51 (SIL Open Font License 1.1).

To update either font, replace the file and rerun `npm run icon-font` (for the icons) or
copy the new Roboto files and `unicode-range`s into `_fonts.scss`.
