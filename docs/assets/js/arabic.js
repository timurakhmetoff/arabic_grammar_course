/**
 * arabic.js — Arabic text utilities for the course.
 *
 * Core job: colour Arabic diacritics (tashkeel) red WITHOUT breaking the
 * cursive joining of the letters they sit on.
 *
 * Two rendering strategies:
 *
 *  1. "span"    — every run of combining marks is wrapped in
 *                 <span class="diacritic">. Modern Blink (Chrome/Edge) and
 *                 Gecko (Firefox) shape text across inline-element boundaries
 *                 when only the colour changes, so joining is preserved.
 *
 *  2. "overlay" — layered text. The same box holds three copies of the text:
 *                 base  : full vocalised text, all red (selectable, a11y)
 *                 knock : marks stripped, painted in the background colour
 *                         with a hairline stroke — erases the red letters
 *                 top   : marks stripped, ink colour
 *                 Marks have zero advance width, so the letters of all three
 *                 layers coincide and only the red marks remain visible.
 *
 * Why not just spans? Tested in headless Chrome and Edge (scripts/shaping-check.py):
 * span-wrapping keeps the joins intact, but Blink paints each grapheme
 * cluster (letter + its marks) in the *letter's* colour, so the red is
 * silently dropped (Gecko reportedly honours it; untested). The overlay works in every engine,
 * so it is the default; `detectRenderMode()` falls back to spans only if the
 * font gives marks a non-zero advance (which would misalign the layers).
 * The module is UMD so the same code runs in the browser and under Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArabicText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Combining marks we colour: U+064B–U+065F (tanween, harakat, shadda,
   *  sukun, maddah-above, hamza marks …) and U+0670 (dagger/superscript alif). */
  var MARK_CLASS = '\\u064B-\\u065F\\u0670';
  var MARK_RE = new RegExp('[' + MARK_CLASS + ']');
  var MARKS_G = new RegExp('[' + MARK_CLASS + ']+', 'g');

  /** Arabic-script code points (letters, marks, Arabic punctuation, tatweel). */
  var AR_CHAR = '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
  /**
   * A run of Arabic words. Spaces and ASCII sentence punctuation (: . , ; ! ? / - –)
   * BETWEEN Arabic words are absorbed into the run, so a whole Arabic phrase
   * such as a parsing formula «الْعِلْمُ: مُبْتَدَأٌ. نَافِعٌ: خَبَرٌ» becomes ONE
   * right-to-left isolate. Otherwise each fragment would be isolated separately
   * and laid out left-to-right inside the English paragraph, scrambling the
   * reading order. Parentheses and quotes are excluded (pairs would break),
   * and trailing punctuation stays outside the run.
   */
  var AR_RUN_G = new RegExp('[' + AR_CHAR + ']+(?:[ \\u00A0:.,;!?/\\-\\u2013\\u2014]+[' + AR_CHAR + ']+)*', 'g');
  var AR_TEST = new RegExp('[' + AR_CHAR + ']');

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Decompose alif-maddah (U+0622) into alif + CGJ + combining maddah
   * (U+0627 U+034F U+0653) so the maddah can be coloured like every other
   * mark. The COMBINING GRAPHEME JOINER is essential: without it the shaping
   * engine re-composes alif+maddah into the precomposed آ glyph, whose advance
   * width differs from bare alif, and the overlay layers drift apart.
   * Hamza seats (أ إ ؤ ئ) are left alone: hamza is a consonant, not a vowel.
   */
  var CGJ = '͏';
  function normalize(text) {
    return String(text).replace(/آ/g, 'ا' + CGJ + 'ٓ');
  }

  /** Undo normalize() for clipboard / plain-text use. */
  function denormalize(text) {
    return String(text).replace(/ا͏ٓ/g, 'آ').replace(/͏/g, '');
  }

  function isMark(ch) { return MARK_RE.test(ch); }
  function hasArabic(text) { return AR_TEST.test(text); }
  function hasDiacritics(text) { return MARK_RE.test(text); }

  function stripDiacritics(text, replacement) {
    return normalize(text).replace(MARKS_G, replacement || '');
  }

  /**
   * Text for the overlay's bare (ink) layers. Same as stripDiacritics, except
   * that a dagger alif (U+0670) directly after a NON-JOINING letter is kept:
   * fonts such as Calibri give it a real advance width there (measured:
   * ذٰلِكَ is 4.2px wider than ذلك at 28.8px), so removing it would make the
   * layers drift. In that position the dagger therefore renders in ink, not red.
   */
  var NON_JOINING = 'اأإآٱدذرزوؤة';
  function bareLayerText(text, replacement) {
    var src = normalize(text);
    var out = '';
    var prevBase = '';
    for (var i = 0; i < src.length; i++) {
      var ch = src.charAt(i);
      if (MARK_RE.test(ch)) {
        if (ch === 'ٰ' && NON_JOINING.indexOf(prevBase) >= 0) out += ch;
        else if (replacement) out += replacement;
        continue;
      }
      if (ch !== '͏') prevBase = ch;
      out += ch;
    }
    return out;
  }

  /**
   * Wrap each run of consecutive combining marks in a span.
   * Returns an HTML string; all other characters are HTML-escaped.
   *   "كَتَبَ" → "ك<span class="diacritic">َ</span>ت<span …>َ</span>ب<span …>َ</span>"
   * Consecutive marks (e.g. shadda + fatha) share one span so the engine sees
   * the minimum number of boundaries.
   */
  function wrapDiacritics(text, className) {
    var cls = className || 'diacritic';
    var src = normalize(text);
    var out = '';
    var last = 0;
    MARKS_G.lastIndex = 0;
    var m;
    while ((m = MARKS_G.exec(src)) !== null) {
      out += escapeHtml(src.slice(last, m.index));
      out += '<span class="' + cls + '">' + m[0] + '</span>';
      last = m.index + m[0].length;
    }
    out += escapeHtml(src.slice(last));
    return out;
  }

  /**
   * Render an Arabic string as HTML according to the chosen mode.
   * opts.block     — true for block-level (sentences), false for inline words
   * opts.mode      — 'span' | 'overlay'
   * opts.className — extra class(es) for the outer element
   */
  function renderArabic(text, opts) {
    opts = opts || {};
    var mode = opts.mode || 'span';
    var tag = opts.block ? 'div' : 'span';
    var cls = 'ar' + (opts.block ? ' ar-block' : ' ar-inline') + (opts.className ? ' ' + opts.className : '');

    if (mode === 'overlay') {
      var bare = escapeHtml(bareLayerText(text, opts.stripWith));
      return '<' + tag + ' class="' + cls + ' ar-stack" lang="ar" dir="rtl">' +
        // 1. full vocalised text, red — the selectable, accessible layer
        '<span class="ar-stack__base">' + escapeHtml(normalize(text)) + '</span>' +
        // 2. knockout: bare letters + hairline stroke in the background colour,
        //    erasing the red letters (and their anti-aliased edges) only
        '<span class="ar-stack__knock" aria-hidden="true">' + bare + '</span>' +
        // 3. bare letters in ink
        '<span class="ar-stack__top" aria-hidden="true">' + bare + '</span>' +
        '</' + tag + '>';
    }
    return '<' + tag + ' class="' + cls + '" lang="ar" dir="rtl">' + wrapDiacritics(text) + '</' + tag + '>';
  }

  /**
   * For prose that mixes English and Arabic: find each Arabic run inside an
   * already-HTML-escaped string (tags allowed) and render it as inline Arabic.
   * Tags are skipped so attributes are never touched.
   */
  function wrapArabicRunsInHtml(html, mode) {
    return String(html).split(/(<[^>]+>)/).map(function (part) {
      if (part.charAt(0) === '<') return part;
      return part.replace(AR_RUN_G, function (run) {
        // The run was HTML-escaped upstream; Arabic chars are never escaped,
        // and the run regex cannot contain '&', so it is safe to re-render.
        return renderArabic(run, { mode: mode, block: false });
      });
    }).join('');
  }

  /**
   * Browser-only: the overlay technique requires that removing the marks
   * does not change the width of the text (marks must have zero advance in
   * the active font). Measure vocalised vs bare samples; if any differ, the
   * layers would drift apart, so fall back to span mode (joins stay intact,
   * colour may be ignored by Blink, but the text is never garbled).
   */
  var PROBES = ['مُحَمَّدٌ', 'يَسْتَخْدِمُونَ', 'بِسْمِ ٱللَّهِ', 'الْمُعَلِّمَةُ', 'لِلطُّلَّابِ', 'الْقُرْآنُ', 'هٰذَا كِتَابٌ', 'ذٰلِكَ', 'أُولٰئِكَ'];
  function detectRenderMode(doc) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    if (!doc || !doc.body) return 'overlay';
    var box = doc.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;';
    var html = '';
    PROBES.forEach(function (s) {
      html += '<span class="ar ar-probe" lang="ar" dir="rtl">' + escapeHtml(normalize(s)) + '</span>';
      html += '<span class="ar ar-probe" lang="ar" dir="rtl">' + escapeHtml(bareLayerText(s)) + '</span>';
    });
    box.innerHTML = html;
    doc.body.appendChild(box);
    var probes = box.querySelectorAll('.ar-probe');
    var drift = false;
    for (var i = 0; i < probes.length; i += 2) {
      var a = probes[i].getBoundingClientRect().width;
      var b = probes[i + 1].getBoundingClientRect().width;
      if (Math.abs(a - b) > 0.5) { drift = true; break; }
    }
    doc.body.removeChild(box);
    return drift ? 'span' : 'overlay';
  }

  return {
    MARK_CLASS: MARK_CLASS,
    escapeHtml: escapeHtml,
    normalize: normalize,
    denormalize: denormalize,
    isMark: isMark,
    hasArabic: hasArabic,
    hasDiacritics: hasDiacritics,
    stripDiacritics: stripDiacritics,
    bareLayerText: bareLayerText,
    wrapDiacritics: wrapDiacritics,
    renderArabic: renderArabic,
    wrapArabicRunsInHtml: wrapArabicRunsInHtml,
    detectRenderMode: detectRenderMode
  };
});
