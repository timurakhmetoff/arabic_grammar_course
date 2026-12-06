# Arabic Grammar Course

A static, dependency-free Arabic grammar course (CEFR A1–C2) for GitHub Pages. Every Arabic word is fully vocalised, with the diacritics rendered in red. See [CURRICULUM.md](CURRICULUM.md) for the syllabus.

## Run locally

```bash
npm run serve        # http://localhost:8080  (Node ≥ 18, no install step)
npm run check        # content validation + unit tests
npm run check:shaping  # optional: browser rendering test (needs Python + Pillow + Chrome/Edge)
```

Opening `docs/index.html` straight from disk will not work, because browsers block `fetch()` on `file://`.

## Deploy

Push to `main`. `.github/workflows/pages.yml` validates the content and publishes `docs/`. One-time setup: **Settings → Pages → Source: GitHub Actions**. Alternatively, choose "Deploy from a branch → main → /docs": no build step is needed.

## Layout

```
docs/                         ← the published site
  index.html
  assets/css/main.css
  assets/js/arabic.js         ← red-diacritic renderer (UMD; also used by tests)
  assets/js/markdown.js       ← tiny Markdown subset for lesson prose
  assets/js/app.js            ← router, i18n, rendering, progress, theme
  content/                    ← language-neutral: Arabic + structure
    syllabus.json             ← levels, lesson order, ready/planned status
    references.json
    lessons/a1/*.json         ← sections, Arabic examples, transliteration, tables
  locales/                    ← everything a translator touches
    index.json                ← available UI languages (+ text direction)
    en/ui.json                ← interface strings
    en/syllabus.json          ← level and lesson titles/summaries
    en/lessons/a1/*.json      ← explanations, translations, grammar notes
  tests/shaping.html          ← visual/automated ligature test page
scripts/
  validate-content.mjs        ← structure + vocalisation linter
  test.mjs                    ← unit tests (node:test)
  shaping-check.py            ← headless-browser pixel tests
  serve.mjs
```

## Adding a language

1. Add `{ "code": "fr", "name": "Français", "dir": "ltr" }` to `docs/locales/index.json`.
2. Create `docs/locales/fr/ui.json`, `syllabus.json` and `lessons/<level>/<id>.json`, using the same keys as `en/`.

Anything missing falls back to the default locale, per file and per key, and the lesson page shows a notice. `npm run validate` lists untranslated lessons and missing UI keys. The route is `#/fr/…`; a right-to-left UI language just needs `"dir": "rtl"`.

## Adding a lesson

1. Set its status to `"ready"` in `content/syllabus.json`.
2. Create `content/lessons/<level>/<id>.json` (sections → examples `{id, ar, tl}`, optional tables).
3. Create `locales/en/lessons/<level>/<id>.json` (title, summary, intro, per-section body/after, per-example `tr` + `note`, takeaways).
4. Run `npm run validate`. It enforces 4–5 examples per section and checks that every Arabic letter, including Arabic quoted inside the English prose, carries its vowel sign.

## How the red diacritics work (and why not plain `<span>`s)

Tested in headless Chrome and Edge:

* Wrapping each mark in `<span class="diacritic">` **keeps the letters joined**, but Blink paints a whole grapheme cluster (letter + marks) in the letter's colour. So **the red is silently ignored** in Chrome and Edge. (Firefox reportedly does; not tested here, since no Firefox was available.)
* The site therefore uses a **three-layer overlay** in every browser:
  1. **base:** the full vocalised text, coloured red. This is the layer that is selected, copied and read by screen readers;
  2. **knockout:** the same text without marks, in the background colour with a 1.2px stroke, which erases the red letters and their anti-aliased edges;
  3. **top:** the text without marks, in ink colour.

  Marks have zero advance width, so all three layers line up exactly and only the red marks show.
* Two typographic details make the layers line up:
  * Discretionary ligatures are disabled (`liga`, `dlig`, `clig`), so the bare layer can't form ligatures such as the Allah ligature that the vocalised layer doesn't. The required lam-alif ligature is unaffected.
  * آ is stored as alif + CGJ + combining maddah, so the maddah can be red without the engine re-composing it into a wider glyph. Copying restores آ.
* **Known trade-off:** after a non-joining letter, Calibri gives the dagger alif a real advance width (ذٰلِكَ), so it is kept in the ink layer and appears black there. Everywhere else it is red.
* At start-up, `ArabicText.detectRenderMode()` checks that removing the marks doesn't change text width in the active font. If it does, the app falls back to span mode. You can force a mode with `?render=span` or `?render=overlay`.

`npm run check:shaping` checks these points in Chrome and Edge, at 1x and 2x, in light and dark themes:

* **Alignment:** the overlay is pixel-aligned with plain text (0 px tolerance beyond 1px anti-aliasing).
* **Colour:** the marks are red.
* **No fringe:** no red leaks around the letters.
* **Negative control:** a deliberately broken renderer is detected.

## Typography

Arabic uses `font-family: 'Calibri', 'Noto Sans Arabic', 'Segoe UI', 'Geeza Pro', 'Arial', sans-serif`, at 1.5–1.8rem with `line-height: 2.2`. Current Windows/Office versions of Calibri include Arabic glyphs. macOS, Linux and Android don't ship Calibri, so they fall back to Noto Sans Arabic, which is loaded from Google Fonts. One deviation: inline Arabic inside English paragraphs uses `line-height: 1.7`, so that sentences containing an Arabic word don't get very uneven line spacing. Example sentences and tables use 2.2.
